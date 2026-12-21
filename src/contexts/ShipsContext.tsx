import React, {
    createContext,
    useContext,
    useCallback,
    useState,
    useEffect,
    useMemo,
    useRef,
} from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useNotification } from '../hooks/useNotification';
import { supabase } from '../config/supabase';
import {
    GearSlotName,
    ImplantSlotName,
    isGearSlotName,
    isImplantSlotName,
} from '../constants/gearTypes';
import { Ship, Refit } from '../types/ship';
import { normaliseShipFields } from '../utils/ship/normaliseShipFields';
import { fetchShips } from '../services/fleetReads';
import { useStorage } from '../hooks/useStorage';
import { StorageKey } from '../constants/storage';
import { isSupabaseSyncEnabled } from '../utils/syncUtils';
import { useActiveProfile, PROFILE_SWITCH_EVENT } from './ActiveProfileProvider';

interface ShipsContextType {
    ships: Ship[];
    loading: boolean;
    /** Whether `ships` is the active profile's fleet: true for a signed-out player (whose fleet
     *  is local storage) and, for a signed-in profile, once a fetch for the active profile
     *  has finished, failed or not. False in between, when `ships` may be empty only because it has not
     *  arrived yet. It does not cover auth itself: a session still resolving reads as signed
     *  out here. */
    fleetLoaded: boolean;
    error: string | null;
    editingShip: Ship | undefined;
    setEditingShip: (ship: Ship | undefined) => void;
    getShipName: (id: string) => string | undefined;
    getShipById: (id: string) => Ship | undefined;
    addShip: (newShip: Omit<Ship, 'id'>) => Promise<Ship>;
    updateShip: (id: string, updates: Partial<Ship>) => Promise<void>;
    deleteShip: (id: string) => Promise<void>;
    equipGear: (shipId: string, slot: GearSlotName, gearId: string) => Promise<void>;
    /** Equips gear and, optionally, implants onto one ship in a single ship write. The passed
     *  gear slots are merged over the ship's existing equipment — a slot left out of
     *  `gearAssignments` keeps whatever it already held, matching the DB path (which only
     *  deletes/upserts the slots it's given). Every assigned piece is taken off whichever other
     *  ship in the fleet wore it. Safe to call once per ship back-to-back without an intervening
     *  render (e.g. a team loadout's one call per ship): every writer in this context reads and
     *  writes through `localShipsRef`, so each call sees the previous call's result. */
    equipMultipleGear: (
        shipId: string,
        gearAssignments: { slot: GearSlotName; gearId: string }[],
        implantAssignments?: { slot: ImplantSlotName; gearId: string }[]
    ) => Promise<void>;
    removeGear: (shipId: string, slot: GearSlotName) => Promise<void>;
    equipImplant: (shipId: string, slot: ImplantSlotName, gearId: string) => Promise<void>;
    removeImplant: (shipId: string, slot: ImplantSlotName) => Promise<void>;
    lockEquipment: (shipId: string, locked: boolean) => Promise<void>;
    toggleEquipmentLock: (shipId: string) => Promise<void>;
    toggleStarred: (shipId: string) => Promise<void>;
    validateGearAssignments: () => void;
    unequipAllEquipment: (shipId: string) => Promise<void>;
    getShipFromGearId: (gearId: string) => Ship | undefined;
    gearToShipMap: Map<string, string>;
    setData: (data: Ship[] | ((prev: Ship[]) => Ship[])) => Promise<void>;
    loadShips: () => Promise<void>;
}

type TemplateRow = {
    name: string;
    active_skill_text: string | null;
    charge_skill_text: string | null;
    charge_skill_charge: number | null;
    first_passive_skill_text: string | null;
    second_passive_skill_text: string | null;
    third_passive_skill_text: string | null;
    active_target: string | null;
    active_pattern: string | null;
    charged_target: string | null;
    charged_pattern: string | null;
};

/** `refits` with an id on every refit and stat. An id is kept only where `prior` already holds it
 *  (a stat's within the same refit); anything else is new and gets a fresh one. Refit and stat
 *  ids are generated here, not by the database, so local state and the rows always agree. */
const withRefitIds = (refits: Refit[], prior: Refit[] = []): Refit[] =>
    refits.map((refit) => {
        const known = refit.id ? prior.find((r) => r.id === refit.id) : undefined;
        const knownStatIds = new Set(known?.stats.map((stat) => stat.id).filter(Boolean));
        return {
            ...refit,
            id: known ? refit.id : uuidv4(),
            stats: refit.stats.map((stat) => ({
                ...stat,
                id: stat.id && knownStatIds.has(stat.id) ? stat.id : uuidv4(),
            })),
        };
    });

const sameImplants = (a: Ship['implants'] = {}, b: Ship['implants'] = {}): boolean =>
    Object.keys({ ...a, ...b }).every((key) => {
        const slot = key as ImplantSlotName;
        return (a[slot] || undefined) === (b[slot] || undefined);
    });

const ShipsContext = createContext<ShipsContextType | undefined>(undefined);

export const ShipsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [editingShip, setEditingShip] = useState<Ship | undefined>();
    const { addNotification } = useNotification();
    const { activeProfileId, profilesLoading } = useActiveProfile();
    const [isMigrating, setIsMigrating] = useState(false);
    const [fetchedForProfileId, setFetchedForProfileId] = useState<string | null>(null);
    // A fetch that finishes after the active profile changed is stale: it neither writes ships nor
    // settles `fetchedForProfileId`.
    const activeProfileIdRef = useRef(activeProfileId);
    useEffect(() => {
        activeProfileIdRef.current = activeProfileId;
    }, [activeProfileId]);
    const [localShips, setLocalShips] = useState<Ship[]>([]);
    // Every writer reads and writes the ships array through this ref instead of the `localShips`
    // render closure. Two writers called back-to-back with no render in between (e.g. one
    // `equipMultipleGear` call per ship in a team loadout) each hold the SAME closure, so a
    // second writer built from `localShips` would overwrite the first writer's result rather
    // than build on it (#560). The ref is updated synchronously by `setShips`, never in an
    // effect, so it is never a render behind.
    const localShipsRef = useRef<Ship[]>([]);

    // ship_templates rows already fetched this session, by ship name; null = no row exists.
    const templateCacheRef = useRef<Map<string, TemplateRow | null>>(new Map());

    const setShips = useCallback((next: Ship[]) => {
        localShipsRef.current = next;
        setLocalShips(next);
    }, []);

    // Use useStorage for ships
    const { data: storageShips, setData: setStorageShips } = useStorage<Ship[]>({
        key: StorageKey.SHIPS,
        defaultValue: [],
    });

    // `useStorage` casts parsed JSON straight to `Ship[]` with no runtime check — see
    // `normaliseShipFields` for what a stored ship can carry. Normalised on every read rather
    // than written back: it's idempotent, so nothing drifts by leaving storage as-is until a
    // writer (e.g. `commitShips`) persists the normalised value anyway (#568).
    const normalisedStorageShips = useMemo(
        () => storageShips.map(normaliseShipFields),
        [storageShips]
    );

    // A writer's full commit: local state, ref and persisted storage together, so no call site
    // can update one without the others.
    const commitShips = useCallback(
        (next: Ship[]) => {
            setShips(next);
            void setStorageShips(next);
        },
        [setShips, setStorageShips]
    );

    // Memoized gear-to-ship mapping for O(1) lookups
    const gearToShipMap = useMemo(() => {
        const map = new Map<string, string>();
        localShips.forEach((ship) => {
            Object.entries({ ...ship.equipment, ...ship.implants }).forEach(([_, gearId]) => {
                if (gearId) {
                    map.set(gearId, ship.id);
                }
            });
        });
        return map;
    }, [localShips]);

    // Synchronize local state with storage, enriching skill text from templates for unauthenticated users
    useEffect(() => {
        if (!normalisedStorageShips) return;

        // Authenticated path: loadShips() handles enrichment via the ship_templates join
        if (activeProfileId) {
            setShips(normalisedStorageShips);
            return;
        }

        // Unauthenticated path: every ship whose name has a ship_templates row takes that row's
        // skill text and targeting, whether or not the stored ship already carries any, so a
        // template refresh reaches signed-out players. Same precedence as `fleetReads`: the
        // template value wins and a null template field is undefined. Each name is fetched
        // once per session; later storage writes reuse the cache.
        const cache = templateCacheRef.current;
        const overlay = (ships: Ship[]): Ship[] =>
            ships.map((ship) => {
                const t = cache.get(ship.name);
                if (!t) return ship;
                return {
                    ...ship,
                    activeSkillText: t.active_skill_text ?? undefined,
                    chargeSkillText: t.charge_skill_text ?? undefined,
                    chargeSkillCharge: t.charge_skill_charge ?? undefined,
                    firstPassiveSkillText: t.first_passive_skill_text ?? undefined,
                    secondPassiveSkillText: t.second_passive_skill_text ?? undefined,
                    thirdPassiveSkillText: t.third_passive_skill_text ?? undefined,
                    activeTarget: t.active_target ?? undefined,
                    activePattern: t.active_pattern ?? undefined,
                    chargedTarget: t.charged_target ?? undefined,
                    chargedPattern: t.charged_pattern ?? undefined,
                };
            });

        const uncachedNames = [
            ...new Set(normalisedStorageShips.map((s) => s.name).filter((n) => !cache.has(n))),
        ];
        // The stored ships (with whatever templates are cached) show at once; the request
        // only refines their text, so a slow or failed one never hides the fleet.
        setShips(overlay(normalisedStorageShips));
        if (uncachedNames.length === 0) return;

        const controller = new AbortController();
        void supabase
            .from('ship_templates')
            .select(
                'name, active_skill_text, charge_skill_text, charge_skill_charge, first_passive_skill_text, second_passive_skill_text, third_passive_skill_text, active_target, active_pattern, charged_target, charged_pattern'
            )
            .in('name', uncachedNames)
            .abortSignal(controller.signal)
            .then(
                ({ data }) => {
                    if (controller.signal.aborted || !data) return;
                    // A name with no row is cached as null so it is not asked for again.
                    uncachedNames.forEach((n) => cache.set(n, null));
                    (data as TemplateRow[]).forEach((t) => cache.set(t.name, t));
                    setShips(overlay(normalisedStorageShips));
                },
                () => {
                    // Network failure: the stored ships are already shown; a later storage
                    // change retries the uncached names.
                }
            );

        return () => {
            controller.abort();
        };
    }, [normalisedStorageShips, activeProfileId, setShips]);

    const loadShips = useCallback(async () => {
        // Skip loading if we're in the middle of migration
        if (isMigrating) return;

        try {
            setLoading(true);
            if (activeProfileId) {
                const transformedShips = await fetchShips(supabase, activeProfileId);
                if (activeProfileIdRef.current !== activeProfileId) return;

                setShips(transformedShips);
                // Update storage directly instead of using syncToStorage
                await setStorageShips(transformedShips);
            }
        } catch (error) {
            console.error('Error loading ships:', error);
            addNotification('error', 'Failed to load ships');
            setError(error instanceof Error ? error.message : 'Failed to load ships');
        } finally {
            if (activeProfileIdRef.current === activeProfileId) {
                setLoading(false);
                setFetchedForProfileId(activeProfileId);
            }
        }
    }, [activeProfileId, addNotification, setShips, setStorageShips, isMigrating]);

    // Initial load and reload on auth/profile changes
    useEffect(() => {
        if (activeProfileId !== null && !profilesLoading) {
            void loadShips();
        }
    }, [activeProfileId, profilesLoading, loadShips]);

    useEffect(() => {
        const handleSignOut = () => {
            // Only clear data if we're not in the middle of migration
            if (!isMigrating) {
                // Clear through useStorage so localStorage is wiped too —
                // otherwise a refresh re-hydrates the signed-out user's ships.
                void setStorageShips([]);
            }
        };

        window.addEventListener('app:signout', handleSignOut);
        return () => {
            window.removeEventListener('app:signout', handleSignOut);
        };
    }, [setStorageShips, isMigrating]);

    // Reset in-memory ship state when the active profile changes.
    // The activeProfileId-keyed loadShips effect will refetch automatically.
    useEffect(() => {
        const onSwitch = () => {
            // Also clear storage so the storageShips→localShips sync effect doesn't
            // repopulate localShips with the previous profile's data before loadShips
            // fires for the new profile.
            commitShips([]);
        };
        window.addEventListener(PROFILE_SWITCH_EVENT, onSwitch);
        return () => window.removeEventListener(PROFILE_SWITCH_EVENT, onSwitch);
    }, [commitShips]);

    // Listen for migration start/end events
    useEffect(() => {
        const handleMigrationStart = () => {
            setIsMigrating(true);
        };

        const handleMigrationEnd = () => {
            setIsMigrating(false);
        };

        window.addEventListener('app:migration:start', handleMigrationStart);
        window.addEventListener('app:migration:end', handleMigrationEnd);

        return () => {
            window.removeEventListener('app:migration:start', handleMigrationStart);
            window.removeEventListener('app:migration:end', handleMigrationEnd);
        };
    }, []);

    // Ensure equipment is properly initialized for all ships
    useEffect(() => {
        if (localShips.length > 0) {
            const updatedShips = localShips.map((ship) => ({
                ...ship,
                equipment: ship.equipment || {},
            }));
            if (JSON.stringify(updatedShips) !== JSON.stringify(localShips)) {
                commitShips(updatedShips);
            }
        }
    }, [localShips, commitShips]);

    // Reads the ref, so a lookup issued right after a writer (no re-render yet) sees that
    // writer's result. `localShips` stays a dependency anyway: consumers memoize on these
    // lookups' identity, and a lookup that never changes identity leaves them holding the
    // result they computed against the list before ships loaded.
    const getShipName = useCallback(
        (id: string) => localShipsRef.current.find((ship) => ship.id === id)?.name,
        // eslint-disable-next-line react-hooks/exhaustive-deps -- identity must follow localShips
        [localShips]
    );

    const getShipById = useCallback(
        (id: string) => localShipsRef.current.find((ship) => ship.id === id),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- identity must follow localShips
        [localShips]
    );

    const addShip = useCallback(
        async (newShip: Omit<Ship, 'id'>) => {
            const tempId = uuidv4();

            const optimisticShip: Ship = {
                ...newShip,
                id: tempId,
                refits: withRefitIds(newShip.refits),
            };
            commitShips([...localShipsRef.current, optimisticShip]);

            if (!activeProfileId) return optimisticShip;
            if (!isSupabaseSyncEnabled()) return optimisticShip;

            try {
                // Create ship record
                const shipData = {
                    id: tempId,
                    user_id: activeProfileId,
                    name: newShip.name,
                    type: newShip.type,
                    faction: newShip.faction,
                    rarity: newShip.rarity,
                    affinity: newShip.affinity,
                    equipment_locked: newShip.equipmentLocked,
                    starred: newShip.starred,
                    copies: newShip.copies || 1,
                };

                const { error: shipError } = await supabase.from('ships').insert(shipData);

                if (shipError) {
                    console.error('Error inserting ship:', shipError);
                    throw shipError;
                }

                // Create base stats
                const { error: statsError } = await supabase.from('ship_base_stats').insert({
                    ship_id: tempId,
                    hp: newShip.baseStats.hp,
                    attack: newShip.baseStats.attack,
                    defence: newShip.baseStats.defence,
                    hacking: newShip.baseStats.hacking,
                    security: newShip.baseStats.security,
                    crit: newShip.baseStats.crit,
                    crit_damage: newShip.baseStats.critDamage,
                    speed: newShip.baseStats.speed,
                    heal_modifier: newShip.baseStats.healModifier,
                    hp_regen: newShip.baseStats.hpRegen,
                    shield: newShip.baseStats.shield,
                });

                if (statsError) {
                    console.error('Error inserting base stats:', statsError);
                    throw statsError;
                }

                // Create refits
                for (const refit of optimisticShip.refits) {
                    const { error: refitsError } = await supabase
                        .from('ship_refits')
                        .insert({ id: refit.id, ship_id: tempId });

                    if (refitsError) {
                        console.error('Error inserting refit:', refitsError);
                        throw refitsError;
                    }

                    for (const stat of refit.stats) {
                        const { error: refitStatsError } = await supabase
                            .from('ship_refit_stats')
                            .insert({
                                id: stat.id,
                                refit_id: refit.id,
                                name: stat.name,
                                value: stat.value,
                                type: stat.type,
                            });

                        if (refitStatsError) {
                            console.error('Error inserting refit stats:', refitStatsError);
                            throw refitStatsError;
                        }
                    }
                }

                return optimisticShip;
            } catch (error) {
                // Revert optimistic update on error
                commitShips(localShipsRef.current.filter((s) => s.id !== tempId));
                console.error('Error adding ship:', error);
                addNotification('error', 'Failed to add ship');
                throw error;
            }
        },
        [activeProfileId, addNotification, commitShips]
    );

    const updateShip = useCallback(
        async (id: string, updates: Partial<Ship>) => {
            const previous = localShipsRef.current.find((ship) => ship.id === id);
            const priorRefits = previous?.refits ?? [];
            const refits = updates.refits && withRefitIds(updates.refits, priorRefits);
            const implants =
                updates.implants && previous && !sameImplants(previous.implants, updates.implants)
                    ? updates.implants
                    : undefined;
            const implantIds = Object.values(implants ?? {}).filter(Boolean);

            // Optimistic update. An implant has one wearer, so it leaves every other ship.
            const updatedShips = localShipsRef.current.map((ship) => {
                if (ship.id === id) return { ...ship, ...updates, ...(refits && { refits }) };
                const kept = Object.entries(ship.implants ?? {}).filter(
                    ([, gearId]) => !implantIds.includes(gearId)
                );
                if (kept.length === Object.keys(ship.implants ?? {}).length) return ship;
                return { ...ship, implants: Object.fromEntries(kept) };
            });
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Update ship record
                const { error: shipError } = await supabase
                    .from('ships')
                    .update({
                        name: updates.name,
                        type: updates.type,
                        faction: updates.faction,
                        rarity: updates.rarity,
                        affinity: updates.affinity,
                        equipment_locked: updates.equipmentLocked,
                        starred: updates.starred,
                    })
                    .eq('id', id)
                    .eq('user_id', activeProfileId);

                if (shipError) throw shipError;

                // Update base stats if provided
                if (updates.baseStats) {
                    const { error: statsError } = await supabase
                        .from('ship_base_stats')
                        .update({
                            hp: updates.baseStats.hp,
                            attack: updates.baseStats.attack,
                            defence: updates.baseStats.defence,
                            hacking: updates.baseStats.hacking,
                            security: updates.baseStats.security,
                            crit: updates.baseStats.crit,
                            crit_damage: updates.baseStats.critDamage,
                            speed: updates.baseStats.speed,
                            heal_modifier: updates.baseStats.healModifier,
                            hp_regen: updates.baseStats.hpRegen,
                            shield: updates.baseStats.shield,
                        })
                        .eq('ship_id', id);

                    if (statsError) throw statsError;
                }

                // Update implants if they changed
                if (implants) {
                    // `ship_implants.id` is the implant's own id and the primary key, so a
                    // wearer's row must go before this ship can insert it.
                    if (implantIds.length > 0) {
                        const { error: donorError } = await supabase
                            .from('ship_implants')
                            .delete()
                            .in('id', implantIds);
                        if (donorError) throw donorError;
                    }

                    // Delete existing implants for this ship
                    const { error: deleteImplantsError } = await supabase
                        .from('ship_implants')
                        .delete()
                        .eq('ship_id', id);

                    if (deleteImplantsError) throw deleteImplantsError;

                    // Insert new implants
                    const implantEntries = Object.entries(implants).filter(([_, gearId]) => gearId);
                    if (implantEntries.length > 0) {
                        const { error: insertImplantsError } = await supabase
                            .from('ship_implants')
                            .insert(
                                implantEntries.map(([slot, gearId]) => ({
                                    ship_id: id,
                                    slot,
                                    id: gearId,
                                }))
                            );

                        if (insertImplantsError) throw insertImplantsError;
                    }
                }

                if (refits) {
                    // Everything that stays is written before anything is deleted.
                    for (const refit of refits) {
                        const prior = priorRefits.find((r) => r.id === refit.id);
                        if (!prior) {
                            const { error: refitError } = await supabase
                                .from('ship_refits')
                                .insert({ id: refit.id, ship_id: id });
                            if (refitError) throw refitError;
                        }

                        for (const stat of refit.stats) {
                            const fields = {
                                name: stat.name,
                                value: stat.value,
                                type: stat.type,
                            };
                            const { error: statError } = prior?.stats.some((s) => s.id === stat.id)
                                ? await supabase
                                      .from('ship_refit_stats')
                                      .update(fields)
                                      .eq('id', stat.id)
                                : await supabase
                                      .from('ship_refit_stats')
                                      .insert({ id: stat.id, refit_id: refit.id, ...fields });
                            if (statError) throw statError;
                        }
                    }

                    // Only rows this ship held before the save and no longer lists are deleted.
                    for (const prior of priorRefits) {
                        const kept = refits.find((r) => r.id === prior.id);
                        if (!kept) continue;
                        const removedStatIds = prior.stats
                            .map((stat) => stat.id)
                            .filter((statId) => statId && !kept.stats.some((s) => s.id === statId));
                        if (removedStatIds.length === 0) continue;
                        const { error: statError } = await supabase
                            .from('ship_refit_stats')
                            .delete()
                            .in('id', removedStatIds)
                            .eq('refit_id', prior.id);
                        if (statError) throw statError;
                    }

                    const removedRefitIds = priorRefits
                        .map((refit) => refit.id)
                        .filter((refitId) => refitId && !refits.some((r) => r.id === refitId));
                    if (removedRefitIds.length > 0) {
                        const { error: statsError } = await supabase
                            .from('ship_refit_stats')
                            .delete()
                            .in('refit_id', removedRefitIds);
                        if (statsError) throw statsError;

                        const { error: refitsError } = await supabase
                            .from('ship_refits')
                            .delete()
                            .in('id', removedRefitIds)
                            .eq('ship_id', id);
                        if (refitsError) throw refitsError;
                    }
                }
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error updating ship:', error);
                addNotification('error', 'Failed to update ship');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const deleteShip = useCallback(
        async (id: string) => {
            // Optimistic update
            const updatedShips = localShipsRef.current.filter((ship) => ship.id !== id);
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Delete ship record (this will cascade delete related records)
                const { error } = await supabase
                    .from('ships')
                    .delete()
                    .eq('id', id)
                    .eq('user_id', activeProfileId);

                if (error) throw error;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error deleting ship:', error);
                addNotification('error', 'Failed to delete ship');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const equipGear = useCallback(
        async (shipId: string, slot: GearSlotName, gearId: string) => {
            // Optimistic update
            const updatedShips = localShipsRef.current.map((ship) => {
                if (ship.id === shipId) {
                    return {
                        ...ship,
                        equipment: {
                            ...ship.equipment,
                            [slot]: gearId,
                        },
                    };
                }
                // For all other ships, remove this gear if it's equipped
                const equipment = { ...ship.equipment };
                Object.entries(equipment).forEach(([key, value]) => {
                    if (value === gearId && isGearSlotName(key)) {
                        equipment[key] = undefined;
                    }
                });
                return {
                    ...ship,
                    equipment,
                };
            });
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Delete existing equipment
                const { error: deleteError } = await supabase
                    .from('ship_equipment')
                    .delete()
                    .eq('gear_id', gearId);

                if (deleteError) throw deleteError;

                // Update equipment in database
                const { error } = await supabase
                    .from('ship_equipment')
                    .upsert({
                        ship_id: shipId,
                        slot,
                        gear_id: gearId,
                    })
                    .eq('ship_id', shipId)
                    .eq('slot', slot);

                if (error) throw error;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error equipping gear:', error);
                addNotification('error', 'Failed to equip gear');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const equipMultipleGear = useCallback(
        async (
            shipId: string,
            gearAssignments: { slot: GearSlotName; gearId: string }[],
            implantAssignments: { slot: ImplantSlotName; gearId: string }[] = []
        ) => {
            const implantIds = implantAssignments.map(({ gearId }) => gearId);
            let targetImplants: Partial<Record<ImplantSlotName, string>> = {};

            // Optimistic update
            const updatedShips = localShipsRef.current.map((ship) => {
                if (ship.id === shipId) {
                    // For the target ship, set all the new gear assignments and merge the
                    // assigned implants over the ones it already wears
                    targetImplants = implantAssignments.reduce(
                        (acc, { slot, gearId }) => ({ ...acc, [slot]: gearId }),
                        { ...ship.implants }
                    );
                    // Merged over the ship's existing equipment, so a slot left out of
                    // gearAssignments (or an implants-only write, where it's empty) keeps
                    // whatever it already held — matching the DB path below, which only
                    // deletes/upserts the slots it's given. An assigned piece leaves any other
                    // slot it held here, as the DB's delete-by-gear_id does.
                    const assignedGearIds = new Set(gearAssignments.map(({ gearId }) => gearId));
                    const keptEquipment = { ...ship.equipment };
                    Object.entries(keptEquipment).forEach(([key, value]) => {
                        if (value && assignedGearIds.has(value) && isGearSlotName(key)) {
                            keptEquipment[key] = undefined;
                        }
                    });
                    return {
                        ...ship,
                        equipment: gearAssignments.reduce(
                            (acc, { slot, gearId }) => ({ ...acc, [slot]: gearId }),
                            keptEquipment
                        ),
                        implants: targetImplants,
                    };
                }
                // For all other ships, remove any gear or implant that's being equipped
                const equipment = { ...ship.equipment };
                gearAssignments.forEach(({ gearId }) => {
                    Object.entries(equipment).forEach(([key, value]) => {
                        if (value === gearId && isGearSlotName(key)) {
                            equipment[key] = undefined;
                        }
                    });
                });
                const implants = { ...ship.implants };
                Object.entries(implants).forEach(([key, value]) => {
                    if (value && implantIds.includes(value) && isImplantSlotName(key)) {
                        delete implants[key];
                    }
                });
                return {
                    ...ship,
                    equipment,
                    implants,
                };
            });
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                if (implantIds.length > 0) {
                    // `ship_implants.id` is the implant's own id, so a donor's row must go before
                    // the target can insert it; the target's own rows are cleared too, or a
                    // replaced implant stays in its slot.
                    const { error: donorError } = await supabase
                        .from('ship_implants')
                        .delete()
                        .in('id', implantIds);
                    if (donorError) throw donorError;

                    const { error: clearError } = await supabase
                        .from('ship_implants')
                        .delete()
                        .eq('ship_id', shipId);
                    if (clearError) throw clearError;

                    const implantRows = Object.entries(targetImplants)
                        .filter(([, gearId]) => gearId)
                        .map(([slot, gearId]) => ({ ship_id: shipId, slot, id: gearId }));
                    if (implantRows.length > 0) {
                        const { error: insertError } = await supabase
                            .from('ship_implants')
                            .insert(implantRows);
                        if (insertError) throw insertError;
                    }
                }

                if (gearAssignments.length === 0) return;

                // Delete existing equipment for all gear being equipped
                const gearIds = gearAssignments.map(({ gearId }) => gearId);
                const { error: deleteError } = await supabase
                    .from('ship_equipment')
                    .delete()
                    .in('gear_id', gearIds);

                if (deleteError) throw deleteError;

                // Update equipment in database
                const { error } = await supabase
                    .from('ship_equipment')
                    .upsert(
                        gearAssignments.map(({ slot, gearId }) => ({
                            ship_id: shipId,
                            slot,
                            gear_id: gearId,
                        }))
                    )
                    .eq('ship_id', shipId);

                if (error) throw error;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error equipping multiple gear:', error);
                addNotification('error', 'Failed to equip multiple gear');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const removeGear = useCallback(
        async (shipId: string, slot: GearSlotName) => {
            // Optimistic update
            const updatedShips = localShipsRef.current.map((ship) =>
                ship.id === shipId
                    ? {
                          ...ship,
                          equipment: {
                              ...ship.equipment,
                              [slot]: undefined,
                          },
                      }
                    : ship
            );
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Remove equipment from database
                const { error } = await supabase
                    .from('ship_equipment')
                    .delete()
                    .eq('ship_id', shipId)
                    .eq('slot', slot);

                if (error) throw error;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error removing gear:', error);
                addNotification('error', 'Failed to remove gear');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const equipImplant = useCallback(
        async (shipId: string, slot: ImplantSlotName, gearId: string) => {
            // Optimistic update: the implant leaves whichever slot currently holds it, on any ship.
            const updatedShips = localShipsRef.current.map((ship) => {
                const implants = { ...ship.implants };
                Object.entries(implants).forEach(([key, value]) => {
                    if (value === gearId && isImplantSlotName(key)) {
                        delete implants[key];
                    }
                });
                if (ship.id === shipId) {
                    implants[slot] = gearId;
                }
                return { ...ship, implants };
            });
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // `ship_implants.id` is the implant's own id and the primary key, so the row of the
                // ship that wears it now must go before the insert.
                const { error: donorError } = await supabase
                    .from('ship_implants')
                    .delete()
                    .eq('id', gearId);

                if (donorError) throw donorError;

                // Delete existing implant in this slot for this ship
                const { error: deleteError } = await supabase
                    .from('ship_implants')
                    .delete()
                    .eq('ship_id', shipId)
                    .eq('slot', slot);

                if (deleteError) throw deleteError;

                // Insert new implant
                const { error: insertError } = await supabase.from('ship_implants').insert({
                    ship_id: shipId,
                    slot,
                    id: gearId,
                });

                if (insertError) throw insertError;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error equipping implant:', error);
                addNotification('error', 'Failed to equip implant');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const removeImplant = useCallback(
        async (shipId: string, slot: ImplantSlotName) => {
            // Optimistic update
            const updatedShips = localShipsRef.current.map((ship) => {
                if (ship.id === shipId) {
                    const implants = { ...ship.implants };
                    delete implants[slot];
                    return {
                        ...ship,
                        implants,
                    };
                }
                return ship;
            });
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Remove implant from database
                const { error } = await supabase
                    .from('ship_implants')
                    .delete()
                    .eq('ship_id', shipId)
                    .eq('slot', slot);

                if (error) throw error;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error removing implant:', error);
                addNotification('error', 'Failed to remove implant');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const lockEquipment = useCallback(
        async (shipId: string, locked: boolean) => {
            // Optimistic update
            const updatedShips = localShipsRef.current.map((ship) =>
                ship.id === shipId
                    ? {
                          ...ship,
                          equipmentLocked: locked,
                      }
                    : ship
            );
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Update lock state
                const { error } = await supabase
                    .from('ships')
                    .update({ equipment_locked: locked })
                    .eq('id', shipId)
                    .eq('user_id', activeProfileId);

                if (error) throw error;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error updating equipment lock:', error);
                addNotification('error', 'Failed to update equipment lock');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const validateGearAssignments = useCallback(() => {
        // This function is used to validate gear assignments across ships
        // It's called when gear is moved between ships to ensure no conflicts
        const gearAssignments = new Map<string, string>(); // gearId -> shipId
        const updatedShips = [...localShipsRef.current];

        // First pass: collect all gear assignments
        updatedShips.forEach((ship) => {
            Object.entries(ship.equipment).forEach(([_, gearId]) => {
                if (gearId) {
                    gearAssignments.set(gearId, ship.id);
                }
            });
        });

        // Second pass: validate and fix conflicts
        updatedShips.forEach((ship) => {
            Object.entries(ship.equipment).forEach(([slot, gearId]) => {
                if (gearId && isGearSlotName(slot)) {
                    const assignedShipId = gearAssignments.get(gearId);
                    if (assignedShipId && assignedShipId !== ship.id) {
                        // Remove conflicting gear
                        ship.equipment[slot] = undefined;
                    }
                }
            });
        });

        commitShips(updatedShips);
    }, [commitShips]);

    const unequipAllEquipment = useCallback(
        async (shipId: string) => {
            // Optimistic update
            const updatedShips = localShipsRef.current.map((ship) =>
                ship.id === shipId
                    ? {
                          ...ship,
                          equipment: {},
                      }
                    : ship
            );
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Remove all equipment from database
                const { error } = await supabase
                    .from('ship_equipment')
                    .delete()
                    .eq('ship_id', shipId);

                if (error) throw error;
            } catch (error) {
                // Revert optimistic update on error
                await loadShips();
                console.error('Error removing all equipment:', error);
                addNotification('error', 'Failed to remove all equipment');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const toggleEquipmentLock = useCallback(
        async (shipId: string) => {
            const ship = localShipsRef.current.find((s) => s.id === shipId);
            if (!ship) throw new Error('Ship not found');
            await lockEquipment(shipId, !ship.equipmentLocked);
        },
        [lockEquipment]
    );

    const toggleStarred = useCallback(
        async (shipId: string) => {
            const ship = localShipsRef.current.find((s) => s.id === shipId);
            if (!ship) throw new Error('Ship not found');

            const newStarred = !ship.starred;

            // Optimistic update
            const updatedShips = localShipsRef.current.map((s) =>
                s.id === shipId ? { ...s, starred: newStarred } : s
            );
            commitShips(updatedShips);

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                const { error } = await supabase
                    .from('ships')
                    .update({ starred: newStarred })
                    .eq('id', shipId)
                    .eq('user_id', activeProfileId);

                if (error) throw error;
            } catch (error) {
                await loadShips();
                console.error('Error updating starred state:', error);
                addNotification('error', 'Failed to update starred state');
                throw error;
            }
        },
        [activeProfileId, loadShips, addNotification, commitShips]
    );

    const getShipFromGearId = useCallback(
        (gearId: string) => {
            const shipId = gearToShipMap.get(gearId);
            return shipId ? localShipsRef.current.find((s) => s.id === shipId) : undefined;
        },
        [gearToShipMap]
    );

    return (
        <ShipsContext.Provider
            value={{
                ships: localShips,
                loading,
                fleetLoaded: activeProfileId === null || fetchedForProfileId === activeProfileId,
                error,
                editingShip,
                setEditingShip,
                getShipName,
                getShipById,
                addShip,
                updateShip,
                deleteShip,
                equipGear,
                equipMultipleGear,
                removeGear,
                equipImplant,
                removeImplant,
                lockEquipment,
                toggleEquipmentLock,
                toggleStarred,
                validateGearAssignments,
                unequipAllEquipment,
                getShipFromGearId,
                gearToShipMap,
                setData: setStorageShips,
                loadShips,
            }}
        >
            {children}
        </ShipsContext.Provider>
    );
};

export const useShips = () => {
    const context = useContext(ShipsContext);
    if (context === undefined) {
        throw new Error('useShips must be used within a ShipsProvider');
    }
    return context;
};
