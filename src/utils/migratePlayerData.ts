import { SupabaseClient } from '@supabase/supabase-js';
import { v4 as uuidv4 } from 'uuid';
import { supabase as defaultSupabase } from '../config/supabase';
import { StorageKey, inventoryCacheKey } from '../constants/storage';
import { Ship } from '../types/ship';
import { GearPiece } from '../types/gear';
import { LocalEncounterNote } from '../types/encounters';
import { Loadout, TeamLoadout } from '../types/loadout';
import { EngineeringStats } from '../types/stats';
import { WishlistEntry } from '../types/wishlist';
import { AutogearTeam } from '../types/autogearTeam';
import { getFromIndexedDB, setInIndexedDB } from '../hooks/useStorage';
import {
    engineeringRecords,
    upsertEngineeringStats,
    pruneEngineeringStatsNotNamed,
    readAllRows,
} from '../services/userDataService';
import { tryEncodeGearStats } from './gear/statsCodec';
import { normaliseShipFields } from './ship/normaliseShipFields';
import { normaliseGearFields } from './gear/normaliseGearFields';

interface MigrationResult {
    ships: Ship[];
    inventory: GearPiece[];
    encounters: LocalEncounterNote[];
    loadouts: Loadout[];
    teamLoadouts: TeamLoadout[];
    engineeringStats: EngineeringStats;
    wishlistEntries: WishlistEntry[];
    autogearTeams: AutogearTeam[];
    /** Gear the player owns that `inventory` leaves out, so the sync must not remove it. */
    unreadGearIds?: string[];
}

/**
 * Checks if a string is a valid UUID
 */
const isUuid = (id: string): boolean => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(id);
};

/**
 * Ensures a string is a valid UUID by either validating it or creating a replacement
 */
const ensureValidUuid = (id: string | undefined): string => {
    if (!id) return uuidv4();

    // Validate that it matches the UUID format
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(id) ? id : uuidv4();
};

/**
 * Rewrites every gear id in a slot -> gear id record through the migration map.
 * Ship equipment, ship implants and both kinds of loadout all hold gear ids in
 * this shape, and every one of them is a foreign key to `inventory_items(id)`
 * once the data reaches Supabase.
 */
const remapGearIds = <T extends Partial<Record<string, string>>>(
    equipment: T | undefined,
    gearIdMap: Map<string, string>
): T => {
    const remapped: Partial<Record<string, string>> = { ...equipment };
    for (const [slot, gearId] of Object.entries(remapped)) {
        if (gearId && gearIdMap.has(gearId)) {
            remapped[slot] = gearIdMap.get(gearId);
        }
    }
    return remapped as T;
};

/**
 * Migrates all local data from string IDs to UUIDs while preserving relationships
 * This function is called when a user signs up for the first time
 *
 * @param activeProfileId - The profile the migrated inventory cache belongs to
 */
export const migratePlayerData = async (
    activeProfileId: string | null
): Promise<MigrationResult> => {
    // ID mapping from old ID to new UUID
    const shipIdMap = new Map<string, string>();
    const gearIdMap = new Map<string, string>();

    // Load data from localStorage
    const loadLocalData = <T>(key: string, isArray: boolean = true): T => {
        try {
            const data = localStorage.getItem(key);
            if (data) {
                return JSON.parse(data) as T;
            }
            // Return appropriate default type
            return (isArray ? [] : {}) as unknown as T;
        } catch (error) {
            console.error(`Error loading data from localStorage for ${key}:`, error);
            return (isArray ? [] : {}) as unknown as T;
        }
    };

    // Load all relevant data. See `normaliseShipFields` — a stored ship is a trust boundary (#568).
    const ships = loadLocalData<Ship[]>(StorageKey.SHIPS).map(normaliseShipFields);
    // Gear is cached in IndexedDB, not localStorage; a player who has never
    // signed in holds it under the unscoped key.
    const inventory: GearPiece[] = ((await getFromIndexedDB(inventoryCacheKey(null))) ?? []).map(
        normaliseGearFields
    );
    const encounters = loadLocalData<LocalEncounterNote[]>(StorageKey.ENCOUNTERS);
    const loadouts = loadLocalData<Loadout[]>(StorageKey.LOADOUTS);
    const teamLoadouts = loadLocalData<TeamLoadout[]>(StorageKey.TEAM_LOADOUTS);
    const engineeringStats = loadLocalData<EngineeringStats>(StorageKey.ENGINEERING_STATS, false);
    const wishlistEntries = loadLocalData<WishlistEntry[]>(StorageKey.GEAR_WISHLIST);
    const autogearTeams = loadLocalData<AutogearTeam[]>(StorageKey.AUTOGEAR_TEAMS);

    // Step 1: Create ID mappings for ships and gear
    // Migrate ships IDs and build mapping
    const migratedShips = ships.map((ship) => {
        // Only migrate non-UUID IDs
        if (!isUuid(ship.id)) {
            const newId = uuidv4();
            shipIdMap.set(ship.id, newId);
            return { ...ship, id: newId };
        }
        return ship;
    });

    // Migrate inventory IDs and build mapping. `calibration.shipId` is a ship
    // reference living inside a gear piece, so it follows the ship mapping built
    // above or the calibration is dropped for want of a matching ships row.
    const migratedInventory = inventory.map((item) => {
        const calibratedShipId = item.calibration?.shipId;
        const migrated =
            calibratedShipId && shipIdMap.has(calibratedShipId)
                ? {
                      ...item,
                      calibration: { shipId: shipIdMap.get(calibratedShipId) as string },
                  }
                : item;

        // Only migrate non-UUID IDs
        if (!isUuid(migrated.id)) {
            const newId = uuidv4();
            gearIdMap.set(migrated.id, newId);
            return { ...migrated, id: newId };
        }
        return migrated;
    });

    // Step 2: Update equipment references in ships
    const updatedShips = migratedShips.map((ship) => {
        const updatedEquipment = remapGearIds(ship.equipment, gearIdMap);
        const updatedImplants = remapGearIds(ship.implants, gearIdMap);

        const updatedRefits =
            ship.refits?.map((refit) => {
                return {
                    ...refit,
                    id: ensureValidUuid(refit.id),
                    stats: (refit.stats || []).map((stat) => ({
                        ...stat,
                        id: stat.id ? ensureValidUuid(stat.id) : uuidv4(),
                    })),
                };
            }) || [];

        return {
            ...ship,
            equipment: updatedEquipment,
            implants: updatedImplants,
            refits: updatedRefits,
        };
    });

    // Step 3: Update ship references in encounter notes
    const updatedEncounters = encounters.map((encounter) => {
        const updatedFormation = encounter.formation.map((position) => ({
            ...position,
            shipId: shipIdMap.has(position.shipId)
                ? (shipIdMap.get(position.shipId) as string)
                : position.shipId,
        }));

        return {
            ...encounter,
            formation: updatedFormation,
            id: isUuid(encounter.id) ? encounter.id : uuidv4(),
        };
    });

    // Step 3b: Update ship references in saved autogear teams
    const updatedAutogearTeams = autogearTeams.map((team) => ({
        ...team,
        id: isUuid(team.id) ? team.id : uuidv4(),
        shipIds: team.shipIds.map((id) => shipIdMap.get(id) ?? id),
    }));

    // Step 4: Update loadouts
    const updatedLoadouts = loadouts.map((loadout) => {
        // Update shipId reference
        let updatedShipId = loadout.shipId;
        if (shipIdMap.has(loadout.shipId)) {
            updatedShipId = shipIdMap.get(loadout.shipId) as string;
        }

        const updatedEquipment = remapGearIds(loadout.equipment, gearIdMap);

        return {
            ...loadout,
            id: isUuid(loadout.id) ? loadout.id : uuidv4(),
            shipId: updatedShipId,
            equipment: updatedEquipment,
        };
    });

    // Step 5: Update team loadouts
    const updatedTeamLoadouts = teamLoadouts.map((teamLoadout) => {
        const updatedShipLoadouts = teamLoadout.shipLoadouts.map((shipLoadout) => {
            // Update shipId reference
            let updatedShipId = shipLoadout.shipId;
            if (shipIdMap.has(shipLoadout.shipId)) {
                updatedShipId = shipIdMap.get(shipLoadout.shipId) as string;
            }

            const updatedEquipment = remapGearIds(shipLoadout.equipment, gearIdMap);

            return {
                ...shipLoadout,
                shipId: updatedShipId,
                equipment: updatedEquipment,
            };
        });

        return {
            ...teamLoadout,
            id: isUuid(teamLoadout.id) ? teamLoadout.id : uuidv4(),
            shipLoadouts: updatedShipLoadouts,
        };
    });

    // Step 6: Save all updated data back — the inventory to its IndexedDB
    // cache, everything else to localStorage
    localStorage.setItem(StorageKey.SHIPS, JSON.stringify(updatedShips));
    localStorage.setItem(StorageKey.ENCOUNTERS, JSON.stringify(updatedEncounters));
    localStorage.setItem(StorageKey.LOADOUTS, JSON.stringify(updatedLoadouts));
    localStorage.setItem(StorageKey.TEAM_LOADOUTS, JSON.stringify(updatedTeamLoadouts));
    localStorage.setItem(StorageKey.ENGINEERING_STATS, JSON.stringify(engineeringStats));
    localStorage.setItem(StorageKey.AUTOGEAR_TEAMS, JSON.stringify(updatedAutogearTeams));
    await setInIndexedDB(inventoryCacheKey(activeProfileId), migratedInventory);

    // Return the migrated data for further processing
    return {
        ships: updatedShips,
        inventory: migratedInventory,
        encounters: updatedEncounters,
        loadouts: updatedLoadouts,
        teamLoadouts: updatedTeamLoadouts,
        engineeringStats,
        wishlistEntries,
        autogearTeams: updatedAutogearTeams,
    };
};

/**
 * Gear rows one delete removes. Every row removed also makes Postgres look for it in the ship and
 * loadout tables that reference it, so a larger batch risks the statement timeout.
 */
const GEAR_DELETE_BATCH_SIZE = 100;

/**
 * Every gear id stored for the user when the read starts, or null when they could not all be read.
 * The pages are separate requests, so each one stops at the newest `created_at` found up front:
 * otherwise gear another session adds between two pages could turn up in a later one.
 */
const readStoredGearIds = async (
    userId: string,
    client: SupabaseClient
): Promise<string[] | null> => {
    try {
        const { data: newest, error } = await client
            .from('inventory_items')
            .select('created_at')
            .eq('user_id', userId)
            .order('created_at', { ascending: false, nullsFirst: false })
            .limit(1);
        if (error) throw error;
        const newestCreatedAt = newest?.[0]?.created_at as string | null | undefined;
        if (!newestCreatedAt) return [];

        const rows = await readAllRows<{ id: string }>(
            'inventory_items',
            'id',
            (query) => query.eq('user_id', userId).lte('created_at', newestCreatedAt),
            ['id'],
            client
        );
        return rows.map((row) => row.id);
    } catch (error) {
        console.error('Error reading stored gear:', error);
        return null;
    }
};

/**
 * Deletes the stored gear that `ownedIds` does not name. The references to it on ships and in
 * loadouts go with it (`ON DELETE CASCADE`), so `ownedIds` must name everything the player owns.
 * Ids are compared in lower case because Postgres returns every uuid that way.
 */
const deleteGearNotOwned = async (
    userId: string,
    storedIds: string[],
    ownedIds: string[],
    client: SupabaseClient
): Promise<void> => {
    const owned = new Set(ownedIds.map((id) => id?.toLowerCase()));
    const sold = storedIds.filter((id) => !owned.has(id.toLowerCase()));
    for (let i = 0; i < sold.length; i += GEAR_DELETE_BATCH_SIZE) {
        const { error } = await client
            .from('inventory_items')
            .delete()
            .eq('user_id', userId)
            .in('id', sold.slice(i, i + GEAR_DELETE_BATCH_SIZE));
        if (error) throw error;
    }
};

/**
 * Creates Supabase records from migrated local data when a user signs up
 * Should be called after successful authentication for a new user
 * @param userId - The Supabase user ID
 * @param migrationResult - The result from migratePlayerData
 * @param isRetry - Whether this is a retry attempt
 */
export const syncMigratedDataToSupabase = async (
    userId: string,
    migrationResult: MigrationResult,
    client?: SupabaseClient
) => {
    // Use provided client or import default (avoids circular dependencies)
    const supabase = client ?? defaultSupabase;
    const {
        ships,
        inventory,
        encounters,
        loadouts,
        teamLoadouts,
        engineeringStats,
        wishlistEntries,
        autogearTeams,
        unreadGearIds = [],
    } = migrationResult;

    const BATCH_SIZE = 500;

    // Gear pieces whose stats could not be encoded, so no inventory_items row
    // exists for them. ship_equipment, ship_implants, loadout_equipment and
    // team_loadout_equipment all FK to inventory_items(id), so their records
    // must be filtered against this or the insert violates the constraint and
    // aborts every step after it. Function-scoped because the inventory step
    // and those writers are in different blocks.
    const skippedGearIds = new Set<string>();
    const gearIdIsUsable = (gearId: string): boolean => !skippedGearIds.has(gearId);

    // Null when the read failed; empty when there is no gear to sync. Neither removes any gear.
    let storedGearIds: string[] | null = [];

    try {
        // First, ensure we have a user record
        const { data: existingUser } = await supabase
            .from('users')
            .select('*')
            .eq('id', userId)
            .single();

        if (!existingUser) {
            // Get user details from auth to create the user record
            const { data: authUser } = await supabase.auth.getUser();

            // Create the user record
            const { error: userError } = await supabase.from('users').insert({
                id: userId,
                email: authUser.user?.email,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            });

            if (userError) {
                console.error('Error creating user record:', userError);
                throw userError;
            }
        }

        // Step 1: Upload inventory items
        if (inventory.length > 0) {
            // Filter invalid inventory items first
            const validInventory = inventory.filter((item) => !!item.id);

            if (validInventory.length > 0) {
                // Read before any write, so gear another session adds meanwhile is never removed.
                storedGearIds = await readStoredGearIds(userId, supabase);

                // Process inventory in batches to avoid timeouts

                // Clear calibration on all existing inventory items before upserting
                // (avoids FK issues when ships are deleted/re-inserted in Step 2)
                const { error: clearCalibrationError } = await supabase
                    .from('inventory_items')
                    .update({ calibration_ship_id: null })
                    .eq('user_id', userId)
                    .not('calibration_ship_id', 'is', null);

                if (clearCalibrationError) throw clearCalibrationError;

                // Encoded up front, before the batched writes: one unencodable
                // piece would otherwise abort the whole migration part-way, and
                // its dependent records need to be filtered out below.
                // calibration_ship_id is intentionally omitted here to avoid FK
                // issues during upsert; Step 2b sets it after ships exist.
                const inventoryRecords = validInventory.flatMap((item) => {
                    const stats = tryEncodeGearStats({
                        mainStat: item.mainStat,
                        subStats: item.subStats || [],
                    });
                    if (!stats) {
                        skippedGearIds.add(item.id);
                        return [];
                    }
                    return [
                        {
                            id: item.id,
                            user_id: userId,
                            slot: item.slot,
                            level: item.level,
                            stars: item.stars,
                            rarity: item.rarity,
                            set_bonus: item.setBonus,
                            stats,
                        },
                    ];
                });

                for (let i = 0; i < inventoryRecords.length; i += BATCH_SIZE) {
                    const batch = inventoryRecords.slice(i, i + BATCH_SIZE);

                    // Upsert inventory items
                    const { error: inventoryError } = await supabase
                        .from('inventory_items')
                        .upsert(batch, { onConflict: 'id' });

                    if (inventoryError) throw inventoryError;
                }
            }
        }

        // Step 2: Upload ships
        if (ships.length > 0) {
            // Filter out invalid ships
            const validShips = ships.filter((ship) => !!ship.id);

            if (validShips.length > 0) {
                // First, get existing ships to preserve equipment_locked state
                const { data: existingShips } = await supabase
                    .from('ships')
                    .select('id, equipment_locked, starred, type')
                    .eq('user_id', userId);

                const existingShipsMap = new Map(
                    existingShips?.map((ship) => [
                        ship.id,
                        {
                            equipmentLocked: ship.equipment_locked,
                            starred: ship.starred,
                            type: ship.type,
                        },
                    ]) || []
                );

                // find any deleted ships
                const deletedShips = existingShips?.filter(
                    (ship) => !validShips.some((s) => s.id === ship.id)
                );

                // delete any deleted ships in batches
                if (deletedShips && deletedShips.length > 0) {
                    const deletedShipIds = deletedShips.map((ship) => ship.id);
                    for (let i = 0; i < deletedShipIds.length; i += BATCH_SIZE) {
                        const batchIds = deletedShipIds.slice(i, i + BATCH_SIZE);
                        const { error: deleteShipsError } = await supabase
                            .from('ships')
                            .delete()
                            .in('id', batchIds);
                        if (deleteShipsError) throw deleteShipsError;
                    }
                }

                // Prepare batch of ship records with preserved equipment_locked state
                const shipRecords = validShips.map((ship) => ({
                    id: ship.id,
                    user_id: userId,
                    name: ship.name,
                    rarity: ship.rarity,
                    faction: ship.faction,
                    type: existingShipsMap.get(ship.id)?.type ?? ship.type,
                    affinity: ship.affinity,
                    equipment_locked:
                        existingShipsMap.get(ship.id)?.equipmentLocked ?? ship.equipmentLocked,
                    starred: existingShipsMap.get(ship.id)?.starred ?? ship.starred,
                    copies: ship.copies,
                    rank: ship.rank,
                    level: ship.level,
                }));

                // Upsert ships
                const { error: shipsError } = await supabase
                    .from('ships')
                    .upsert(shipRecords, { onConflict: 'id' });

                if (shipsError) throw shipsError;

                // Prepare batch of ship base stats
                const baseStatsRecords = validShips.map((ship) => ({
                    ship_id: ship.id,
                    hp: ship.baseStats.hp,
                    attack: ship.baseStats.attack,
                    defence: ship.baseStats.defence,
                    hacking: ship.baseStats.hacking,
                    security: ship.baseStats.security,
                    crit: ship.baseStats.crit,
                    crit_damage: ship.baseStats.critDamage,
                    speed: ship.baseStats.speed,
                    heal_modifier: ship.baseStats.healModifier,
                    hp_regen: ship.baseStats.hpRegen || 0,
                    shield: ship.baseStats.shield || 0,
                    defense_penetration: ship.baseStats.defensePenetration || 0,
                    shield_penetration: ship.baseStats.shieldPenetration || 0,
                }));

                // Upsert base stats
                const { error: baseStatsError } = await supabase
                    .from('ship_base_stats')
                    .upsert(baseStatsRecords, { onConflict: 'ship_id' });

                if (baseStatsError) throw baseStatsError;

                // Delete existing refits and their stats before inserting new ones
                const shipIds = validShips.map((ship) => ship.id);
                // Delete in batches to avoid issues with large arrays
                for (let i = 0; i < shipIds.length; i += BATCH_SIZE) {
                    const batchIds = shipIds.slice(i, i + BATCH_SIZE);
                    const { error: deleteRefitsError } = await supabase
                        .from('ship_refits')
                        .delete()
                        .in('ship_id', batchIds);

                    if (deleteRefitsError) throw deleteRefitsError;
                }

                // Collect all refits with valid IDs
                const refitRecords = validShips.flatMap((ship) =>
                    (ship.refits || [])
                        .filter((refit) => !!refit.id)
                        .map((refit) => ({
                            id: refit.id,
                            ship_id: ship.id,
                        }))
                );

                // Insert refits in batches
                for (let i = 0; i < refitRecords.length; i += BATCH_SIZE) {
                    const batch = refitRecords.slice(i, i + BATCH_SIZE);
                    if (batch.length > 0) {
                        const { error: refitsError } = await supabase
                            .from('ship_refits')
                            .insert(batch);

                        if (refitsError) throw refitsError;
                    }
                }

                // Collect all refit stats
                const refitStatsRecords = validShips.flatMap((ship) =>
                    (ship.refits || [])
                        .filter((refit) => !!refit.id)
                        .flatMap((refit) =>
                            (refit.stats || []).map((stat) => ({
                                refit_id: refit.id,
                                name: stat.name,
                                value: stat.value,
                                type: stat.type,
                            }))
                        )
                );

                // Insert refit stats in batches
                for (let i = 0; i < refitStatsRecords.length; i += BATCH_SIZE) {
                    const batch = refitStatsRecords.slice(i, i + BATCH_SIZE);
                    if (batch.length > 0) {
                        const { error: refitStatsError } = await supabase
                            .from('ship_refit_stats')
                            .insert(batch);

                        if (refitStatsError) throw refitStatsError;
                    }
                }

                // Implant records - filter out undefined gear IDs
                const implantRecords = validShips.flatMap((ship) =>
                    Object.entries(ship.implants || {})
                        .filter(([, gearId]) => !!gearId && gearIdIsUsable(gearId))
                        .map(([slot, gearId]) => ({
                            ship_id: ship.id,
                            slot,
                            id: gearId,
                        }))
                );

                // Delete all implants in batches
                for (let i = 0; i < shipIds.length; i += BATCH_SIZE) {
                    const batchIds = shipIds.slice(i, i + BATCH_SIZE);
                    const { error: deleteImplantsError } = await supabase
                        .from('ship_implants')
                        .delete()
                        .in('ship_id', batchIds);

                    if (deleteImplantsError) throw deleteImplantsError;
                }

                // Insert implants in batches
                for (let i = 0; i < implantRecords.length; i += BATCH_SIZE) {
                    const batch = implantRecords.slice(i, i + BATCH_SIZE);
                    if (batch.length > 0) {
                        const { error: implantError } = await supabase
                            .from('ship_implants')
                            .insert(batch);

                        if (implantError) throw implantError;
                    }
                }

                // Equipment records - filter out undefined gear IDs
                const equipmentRecords = validShips.flatMap((ship) =>
                    Object.entries(ship.equipment || {})
                        .filter(([, gearId]) => !!gearId && gearIdIsUsable(gearId))
                        .map(([slot, gearId]) => ({
                            ship_id: ship.id,
                            slot,
                            gear_id: gearId,
                        }))
                );

                // Delete existing equipment in batches
                for (let i = 0; i < shipIds.length; i += BATCH_SIZE) {
                    const batchIds = shipIds.slice(i, i + BATCH_SIZE);
                    const { error: deleteEquipmentError } = await supabase
                        .from('ship_equipment')
                        .delete()
                        .in('ship_id', batchIds);

                    if (deleteEquipmentError) throw deleteEquipmentError;
                }

                // Insert equipment in batches
                for (let i = 0; i < equipmentRecords.length; i += BATCH_SIZE) {
                    const batch = equipmentRecords.slice(i, i + BATCH_SIZE);
                    if (batch.length > 0) {
                        const { error: equipmentError } = await supabase
                            .from('ship_equipment')
                            .insert(batch);

                        if (equipmentError) throw equipmentError;
                    }
                }
            }
        }

        // Step 2b: Update calibration_ship_id on inventory items (deferred from Step 1 due to FK dependency on ships)
        if (inventory.length > 0) {
            // Build set of valid ship IDs to avoid FK violations
            const validShipIds = new Set(ships.map((s) => s.id));
            const calibratedItems = inventory.filter(
                (item) =>
                    !!item.id &&
                    !!item.calibration?.shipId &&
                    validShipIds.has(item.calibration.shipId)
            );
            for (let i = 0; i < calibratedItems.length; i += BATCH_SIZE) {
                const batch = calibratedItems.slice(i, i + BATCH_SIZE);
                for (const item of batch) {
                    const { error: calibrationError } = await supabase
                        .from('inventory_items')
                        .update({ calibration_ship_id: item.calibration!.shipId })
                        .eq('id', item.id);
                    if (calibrationError) {
                        console.error(
                            'Error updating calibration_ship_id:',
                            calibrationError,
                            item.id
                        );
                    }
                }
            }
        }

        // Step 3: Upload encounter notes
        if (encounters.length > 0) {
            // Filter valid encounters
            const validEncounters = encounters.filter((note) => !!note.id);

            if (validEncounters.length > 0) {
                try {
                    // Prepare encounter notes batch
                    const encounterRecords = validEncounters.map((note) => ({
                        id: note.id,
                        user_id: userId,
                        name: note.name,
                        description: note.description,
                        is_public: note.isPublic,
                    }));

                    // Batch insert encounter notes
                    const { error: notesError } = await supabase
                        .from('encounter_notes')
                        .insert(encounterRecords);

                    if (notesError) {
                        console.error('Error inserting encounter notes:', notesError);
                        throw notesError;
                    }

                    // Wait a short delay to ensure notes are inserted properly
                    await new Promise((resolve) => setTimeout(resolve, 500));

                    // First, verify which ship IDs actually exist in the database
                    const { data: existingShips } = await supabase
                        .from('ships')
                        .select('id')
                        .eq('user_id', userId);

                    // Create a set of valid ship IDs for fast lookup
                    const validShipIds = new Set(existingShips?.map((ship) => ship.id) || []);

                    // Prepare formations batch, filtering out invalid shipIds
                    const formationRecords = validEncounters.flatMap((note) =>
                        (note.formation || [])
                            .filter((pos) => !!pos.shipId && validShipIds.has(pos.shipId))
                            .map((pos) => ({
                                note_id: note.id,
                                position: pos.position,
                                ship_id: pos.shipId,
                                sort_order: pos.sortOrder ?? null,
                            }))
                    );

                    // Batch insert formations
                    if (formationRecords.length > 0) {
                        // Insert formations one by one to handle potential errors more gracefully
                        for (const formation of formationRecords) {
                            try {
                                const { error: formationError } = await supabase
                                    .from('encounter_formations')
                                    .insert(formation);

                                if (formationError) {
                                    console.error(
                                        'Error inserting individual encounter formation:',
                                        formationError,
                                        formation
                                    );
                                    // Continue with the next formation instead of failing completely
                                }
                            } catch (formationError) {
                                console.error(
                                    'Exception inserting individual encounter formation:',
                                    formationError
                                );
                                // Continue with the next formation
                            }
                        }
                    }
                } catch (error) {
                    console.error('Error migrating encounters:', error);
                    // Continue with other migrations instead of halting completely
                }
            }
        }

        // Step 4: Upload loadouts
        if (loadouts.length > 0) {
            // Filter valid loadouts
            const validLoadouts = loadouts.filter((loadout) => !!loadout.id && !!loadout.shipId);

            if (validLoadouts.length > 0) {
                try {
                    // Prepare loadouts batch
                    const loadoutRecords = validLoadouts.map((loadout) => ({
                        id: loadout.id,
                        user_id: userId,
                        name: loadout.name,
                        ship_id: loadout.shipId,
                        created_at: new Date(loadout.createdAt).toISOString(),
                    }));

                    // Batch insert loadouts
                    const { error: loadoutsError } = await supabase
                        .from('loadouts')
                        .insert(loadoutRecords);

                    if (loadoutsError) {
                        console.error('Error inserting loadouts:', loadoutsError);
                        throw loadoutsError;
                    }

                    // Wait a short delay to ensure loadouts are inserted properly
                    await new Promise((resolve) => setTimeout(resolve, 500));

                    // Prepare loadout equipment batch
                    const loadoutEquipmentRecords = validLoadouts.flatMap((loadout) =>
                        Object.entries(loadout.equipment || {})
                            .filter(([, gearId]) => !!gearId && gearIdIsUsable(gearId))
                            .map(([slot, gearId]) => ({
                                loadout_id: loadout.id,
                                slot,
                                gear_id: gearId,
                            }))
                    );

                    // Batch insert loadout equipment
                    if (loadoutEquipmentRecords.length > 0) {
                        // Insert in smaller batches to prevent errors
                        const batchSize = 50;
                        for (let i = 0; i < loadoutEquipmentRecords.length; i += batchSize) {
                            const batch = loadoutEquipmentRecords.slice(i, i + batchSize);
                            const { error: loadoutEquipmentError } = await supabase
                                .from('loadout_equipment')
                                .insert(batch);

                            if (loadoutEquipmentError) {
                                console.error(
                                    'Error inserting loadout equipment batch:',
                                    loadoutEquipmentError,
                                    batch
                                );
                                throw loadoutEquipmentError;
                            }
                        }
                    }
                } catch (error) {
                    console.error('Error migrating loadouts:', error);
                    // Continue with other migrations instead of halting completely
                }
            }
        }

        // Step 5: Upload team loadouts
        if (teamLoadouts.length > 0) {
            // Filter valid team loadouts
            const validTeamLoadouts = teamLoadouts.filter((loadout) => !!loadout.id);

            if (validTeamLoadouts.length > 0) {
                try {
                    // Prepare team loadouts batch
                    const teamLoadoutRecords = validTeamLoadouts.map((teamLoadout) => ({
                        id: teamLoadout.id,
                        user_id: userId,
                        name: teamLoadout.name,
                        created_at: new Date(teamLoadout.createdAt).toISOString(),
                    }));

                    // Batch insert team loadouts
                    const { error: teamLoadoutsError } = await supabase
                        .from('team_loadouts')
                        .insert(teamLoadoutRecords);

                    if (teamLoadoutsError) {
                        console.error('Error inserting team loadouts:', teamLoadoutsError);
                        throw teamLoadoutsError;
                    }

                    // Wait a short delay to ensure team loadouts are inserted properly
                    await new Promise((resolve) => setTimeout(resolve, 500));

                    // Prepare team loadout ships batch - filter valid shipIds
                    const teamShipRecords = validTeamLoadouts.flatMap((teamLoadout) =>
                        (teamLoadout.shipLoadouts || [])
                            .filter((ship) => !!ship.shipId)
                            .map((ship, index) => ({
                                team_loadout_id: teamLoadout.id,
                                position: index,
                                ship_id: ship.shipId,
                            }))
                    );

                    // Batch insert team loadout ships
                    if (teamShipRecords.length > 0) {
                        // Insert in smaller batches to prevent errors
                        const batchSize = 50;
                        for (let i = 0; i < teamShipRecords.length; i += batchSize) {
                            const batch = teamShipRecords.slice(i, i + batchSize);
                            const { error: teamShipsError } = await supabase
                                .from('team_loadout_ships')
                                .insert(batch);

                            if (teamShipsError) {
                                console.error(
                                    'Error inserting team loadout ships batch:',
                                    teamShipsError,
                                    batch
                                );
                                throw teamShipsError;
                            }
                        }
                    }

                    // Wait another short delay
                    await new Promise((resolve) => setTimeout(resolve, 500));

                    // Prepare team loadout equipment batch - filter valid shipIds and gearIds
                    const teamEquipmentRecords = validTeamLoadouts.flatMap((teamLoadout) =>
                        (teamLoadout.shipLoadouts || [])
                            .filter((ship) => !!ship.shipId)
                            .flatMap((ship) =>
                                Object.entries(ship.equipment || {})
                                    .filter(([, gearId]) => !!gearId && gearIdIsUsable(gearId))
                                    .map(([slot, gearId]) => ({
                                        team_loadout_id: teamLoadout.id,
                                        ship_id: ship.shipId,
                                        slot,
                                        gear_id: gearId,
                                    }))
                            )
                    );

                    // Batch insert team loadout equipment
                    if (teamEquipmentRecords.length > 0) {
                        // Insert in smaller batches to prevent errors
                        const batchSize = 50;
                        for (let i = 0; i < teamEquipmentRecords.length; i += batchSize) {
                            const batch = teamEquipmentRecords.slice(i, i + batchSize);
                            const { error: teamEquipmentError } = await supabase
                                .from('team_loadout_equipment')
                                .insert(batch);

                            if (teamEquipmentError) {
                                console.error(
                                    'Error inserting team loadout equipment batch:',
                                    teamEquipmentError,
                                    batch
                                );
                                throw teamEquipmentError;
                            }
                        }
                    }
                } catch (error) {
                    console.error('Error migrating team loadouts:', error);
                    // Continue with other migrations instead of halting completely
                }
            }
        }

        // Step 6: Upload tutorial completed groups
        try {
            if (typeof localStorage === 'undefined') {
                // Skip tutorial migration in Node.js (CLI scripts)
            } else {
                const tutorialStored = localStorage.getItem('tutorial_completed_groups');
                if (tutorialStored) {
                    const tutorialGroups: string[] = JSON.parse(tutorialStored);
                    if (tutorialGroups.length > 0) {
                        // Merge with any existing Supabase data (union)
                        const { data: userData } = await supabase
                            .from('users')
                            .select('tutorial_completed_groups')
                            .eq('id', userId)
                            .single();

                        const remoteGroups: string[] = userData?.tutorial_completed_groups || [];
                        const merged = [...new Set([...remoteGroups, ...tutorialGroups])];

                        await supabase
                            .from('users')
                            .update({ tutorial_completed_groups: merged })
                            .eq('id', userId);
                    }
                }
            }
        } catch (error) {
            console.error('Error migrating tutorial completed groups:', error);
        }

        // Step 7: Upload engineering stats
        if (engineeringStats?.stats && engineeringStats.stats.length > 0) {
            try {
                // No prune follows this path, so removing what the local section no longer
                // names is this step's job — after the write, never before it.
                const statsRecords = engineeringRecords(userId, engineeringStats);
                await upsertEngineeringStats(userId, statsRecords, supabase);
                await pruneEngineeringStatsNotNamed(userId, statsRecords, supabase);
            } catch (error) {
                console.error('Error migrating engineering stats:', error);
                // Continue instead of halting completely
            }
        }

        // Step 8: Upload gear wishlist (merge local + remote to avoid overwriting cloud entries)
        try {
            if (wishlistEntries.length > 0) {
                const { data: remoteData } = await supabase
                    .from('gear_wishlists')
                    .select('entries')
                    .eq('user_id', userId)
                    .single();

                const remoteEntries: WishlistEntry[] = remoteData?.entries || [];
                const remoteIds = new Set(remoteEntries.map((e: WishlistEntry) => e.id));
                const merged = [
                    ...remoteEntries,
                    ...wishlistEntries.filter((e) => !remoteIds.has(e.id)),
                ];

                const { error: wishlistError } = await supabase.from('gear_wishlists').upsert(
                    {
                        user_id: userId,
                        entries: merged,
                        updated_at: new Date().toISOString(),
                    },
                    { onConflict: 'user_id' }
                );
                if (wishlistError) throw wishlistError;
            }
        } catch (error) {
            console.error('Error migrating gear wishlist:', error);
        }

        // Step 9: Upload saved autogear teams
        try {
            if (autogearTeams.length > 0) {
                const teamRecords = autogearTeams.map((team) => ({
                    id: team.id,
                    user_id: userId,
                    name: team.name,
                    ship_ids: team.shipIds,
                    created_at: new Date(team.createdAt).toISOString(),
                }));

                // Upsert one team at a time: `(user_id, name)` is a unique constraint
                // that upsert can't resolve via onConflict: 'id', so a single name
                // collision would otherwise fail the whole batch statement and take
                // every other team in it down too.
                for (const team of teamRecords) {
                    try {
                        const { error: teamsError } = await supabase
                            .from('autogear_teams')
                            .upsert(team, { onConflict: 'id' });

                        if (teamsError) {
                            console.error(
                                'Error upserting individual autogear team during migration:',
                                teamsError,
                                team
                            );
                            // Continue with the next team instead of failing completely
                        }
                    } catch (teamError) {
                        console.error(
                            'Exception upserting individual autogear team during migration:',
                            teamError
                        );
                        // Continue with the next team
                    }
                }
            }
        } catch (error) {
            // Non-fatal, matching every other step here: a name collision with an
            // existing remote team must not abort the rest of the migration.
            console.error('Error migrating autogear teams:', error);
        }

        // Step 10: Remove the gear the player no longer has. It runs only once the gear and ships
        // are written, and a failure leaves extra gear behind that the next sync retries.
        let soldGearLeft = storedGearIds === null;
        if (storedGearIds) {
            const ownedIds = [...inventory.map((item) => item.id), ...unreadGearIds];
            try {
                await deleteGearNotOwned(userId, storedGearIds, ownedIds, supabase);
            } catch (error) {
                console.error('Error removing sold gear:', error);
                soldGearLeft = true;
            }
        }

        return { success: true, soldGearLeft };
    } catch (error) {
        console.error('Error syncing migrated data to Supabase:', error);
        return { success: false, error };
    }
};
