import { useCallback, useState, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Loadout, TeamLoadout } from '../types/loadout';
import { GearSlotName } from '../constants';
import {
    transformLoadout,
    transformTeamLoadout,
    type RawTeamLoadout,
} from '../services/loadoutReads';
import { supabase } from '../config/supabase';
import { useActiveProfile, PROFILE_SWITCH_EVENT } from '../contexts/ActiveProfileProvider';
import { StorageKey } from '../constants/storage';
import { isSupabaseSyncEnabled } from '../utils/syncUtils';
import { useStorage } from './useStorage';
import { useNotification } from './useNotification';

const DUPLICATE_GEAR = 'Invalid team loadout: Duplicate gear pieces detected';

/** A loadout's slots that hold a piece; an empty one can be `undefined` or ''. */
const filledSlots = (equipment: Partial<Record<string, string>>): [string, string][] =>
    Object.entries(equipment).filter((entry): entry is [string, string] => !!entry[1]);

interface TeamEquipmentRow {
    ship_id: string | null;
    slot: string | null;
    gear_id: string | null;
}

const sameEquipmentRow = (a: TeamEquipmentRow, b: TeamEquipmentRow): boolean =>
    a.ship_id === b.ship_id && a.slot === b.slot && a.gear_id === b.gear_id;

export const useLoadouts = () => {
    const { addNotification } = useNotification();
    const { activeProfileId, profilesLoading } = useActiveProfile();
    const [loading, setLoading] = useState(true);
    /** The last read failed, so `loadouts` and `teamLoadouts` may be missing entries. */
    const [loadFailed, setLoadFailed] = useState(false);
    // A read that finishes after the active profile changed is stale and writes nothing.
    const activeProfileIdRef = useRef(activeProfileId);
    useEffect(() => {
        activeProfileIdRef.current = activeProfileId;
    }, [activeProfileId]);

    // Use useStorage for loadouts
    const { data: loadouts, setData: setLoadouts } = useStorage<Loadout[]>({
        key: StorageKey.LOADOUTS,
        defaultValue: [],
    });

    // Use useStorage for team loadouts
    const { data: teamLoadouts, setData: setTeamLoadouts } = useStorage<TeamLoadout[]>({
        key: StorageKey.TEAM_LOADOUTS,
        defaultValue: [],
    });

    const loadLoadouts = useCallback(async () => {
        // Signed out, the profiles never load, so only a signed-in read waits for them.
        if (activeProfileId && profilesLoading) return;
        if (activeProfileIdRef.current !== activeProfileId) return;
        try {
            setLoading(true);
            setLoadFailed(false);

            if (activeProfileId && isSupabaseSyncEnabled()) {
                const { data: loadoutData, error: loadoutError } = await supabase
                    .from('loadouts')
                    .select(
                        `
                    *,
                    loadout_equipment (*)
                `
                    )
                    .eq('user_id', activeProfileId);

                if (loadoutError) throw loadoutError;

                const { data: teamLoadoutData, error: teamLoadoutError } = await supabase
                    .from('team_loadouts')
                    .select(
                        `
                    *,
                    team_loadout_ships (*),
                    team_loadout_equipment (*)
                `
                    )
                    .eq('user_id', activeProfileId);

                if (teamLoadoutError) throw teamLoadoutError;
                if (activeProfileIdRef.current !== activeProfileId) return;

                // Update both Supabase and localStorage through useStorage
                void setLoadouts(loadoutData.map(transformLoadout));
                void setTeamLoadouts(teamLoadoutData.map(transformTeamLoadout));
            }
        } catch (error) {
            console.error('Error loading loadouts:', error);
            if (activeProfileIdRef.current !== activeProfileId) return;
            setLoadFailed(true);
            addNotification('error', 'Failed to load loadouts');
        } finally {
            if (activeProfileIdRef.current === activeProfileId) setLoading(false);
        }
    }, [activeProfileId, profilesLoading, addNotification, setLoadouts, setTeamLoadouts]);

    useEffect(() => {
        void loadLoadouts();
    }, [loadLoadouts]);

    // Clear loadouts + team loadouts (in-memory + localStorage) on signout
    // so they don't leak across accounts.
    useEffect(() => {
        const handleSignOut = () => {
            void setLoadouts([]);
            void setTeamLoadouts([]);
        };
        window.addEventListener('app:signout', handleSignOut);
        return () => {
            window.removeEventListener('app:signout', handleSignOut);
        };
    }, [setLoadouts, setTeamLoadouts]);

    // Only clear on profile switch: the new id has not rendered yet, and the load effect reads
    // it once it has.
    useEffect(() => {
        const handleProfileSwitch = () => {
            activeProfileIdRef.current = null;
            void setLoadouts([]);
            void setTeamLoadouts([]);
        };
        window.addEventListener(PROFILE_SWITCH_EVENT, handleProfileSwitch);
        return () => {
            window.removeEventListener(PROFILE_SWITCH_EVENT, handleProfileSwitch);
        };
    }, [setLoadouts, setTeamLoadouts]);

    const addLoadout = useCallback(
        async (loadout: Omit<Loadout, 'id' | 'createdAt'>) => {
            const timestamp = Date.now();

            // Create a new loadout with a temporary ID for optimistic UI updates
            const newLoadout: Loadout = {
                id: uuidv4(),
                name: loadout.name,
                shipId: loadout.shipId,
                equipment: { ...loadout.equipment },
                createdAt: timestamp,
            };

            // Optimistically update UI
            void setLoadouts((prev) => [...prev, newLoadout]);

            // If user is not authenticated, we're done (data is already saved to localStorage)
            if (!activeProfileId) {
                addNotification('success', 'Loadout added');
                return newLoadout.id;
            }
            if (!isSupabaseSyncEnabled()) {
                addNotification('success', 'Loadout added');
                return newLoadout.id;
            }

            // Otherwise, sync with Supabase
            try {
                // Create loadout record
                const { data: loadoutData, error: loadoutError } = await supabase
                    .from('loadouts')
                    .insert({
                        user_id: activeProfileId,
                        name: loadout.name,
                        ship_id: loadout.shipId,
                    })
                    .select()
                    .single();

                if (loadoutError) throw loadoutError;

                // Create equipment records
                const equipmentRecords = filledSlots(loadout.equipment).map(([slot, gearId]) => ({
                    loadout_id: loadoutData.id,
                    slot,
                    gear_id: gearId,
                }));

                const { error: equipmentError } = await supabase
                    .from('loadout_equipment')
                    .insert(equipmentRecords);

                if (equipmentError) throw equipmentError;

                // Update local state with the server-generated ID
                void setLoadouts((prev) =>
                    prev.map((item) =>
                        item.id === newLoadout.id
                            ? {
                                  ...item,
                                  id: loadoutData.id,
                                  createdAt: new Date(loadoutData.created_at as string).getTime(),
                              }
                            : item
                    )
                );

                addNotification('success', 'Loadout added');
                return loadoutData.id; // Return the server-generated ID
            } catch (error) {
                console.error('Error adding loadout:', error);
                // Revert optimistic update
                void setLoadouts((prev) => prev.filter((item) => item.id !== newLoadout.id));
                addNotification('error', 'Failed to add loadout');
                throw error;
            }
        },
        [activeProfileId, addNotification, setLoadouts]
    );

    const updateLoadout = useCallback(
        async (
            id: string,
            equipment: Partial<Record<GearSlotName, string>>,
            updates?: { name?: string; shipId?: string }
        ) => {
            // Create backup of current state for potential rollback
            const originalLoadouts = [...loadouts];

            // Optimistically update UI
            void setLoadouts((prev) =>
                prev.map((loadout) =>
                    loadout.id === id
                        ? {
                              ...loadout,
                              equipment: { ...equipment },
                              ...(updates?.name !== undefined && { name: updates.name }),
                              ...(updates?.shipId !== undefined && { shipId: updates.shipId }),
                          }
                        : loadout
                )
            );

            // If user is not authenticated, we're done (data already saved to localStorage)
            if (!activeProfileId) {
                addNotification('success', 'Loadout updated');
                return;
            }
            if (!isSupabaseSyncEnabled()) {
                addNotification('success', 'Loadout updated');
                return;
            }

            // Otherwise, sync with Supabase
            try {
                // Update loadout metadata if provided
                if (updates?.name !== undefined || updates?.shipId !== undefined) {
                    const updateData: Record<string, string> = {};
                    if (updates.name !== undefined) updateData.name = updates.name;
                    if (updates.shipId !== undefined) updateData.ship_id = updates.shipId;

                    const { error: updateError } = await supabase
                        .from('loadouts')
                        .update(updateData)
                        .eq('id', id);

                    if (updateError) throw updateError;
                }

                // What stays is written before anything is deleted, so a failure in between
                // never leaves the stored loadout missing gear.
                const filled = filledSlots(equipment);
                if (filled.length > 0) {
                    const { error: upsertError } = await supabase.from('loadout_equipment').upsert(
                        filled.map(([slot, gearId]) => ({
                            loadout_id: id,
                            slot,
                            gear_id: gearId,
                        })),
                        { onConflict: 'loadout_id,slot' }
                    );
                    if (upsertError) throw upsertError;
                }

                const emptied = supabase.from('loadout_equipment').delete().eq('loadout_id', id);
                const { error: deleteError } = await (filled.length > 0
                    ? emptied.not('slot', 'in', `(${filled.map(([slot]) => slot).join(',')})`)
                    : emptied);
                if (deleteError) throw deleteError;

                addNotification('success', 'Loadout updated');
            } catch (error) {
                console.error('Error updating loadout:', error);
                // Revert optimistic update
                void setLoadouts(originalLoadouts);
                addNotification('error', 'Failed to update loadout');
                throw error;
            }
        },
        [activeProfileId, loadouts, addNotification, setLoadouts]
    );

    const deleteLoadout = useCallback(
        async (id: string) => {
            // Create backup of current state for potential rollback
            const originalLoadouts = [...loadouts];

            // Optimistically update UI
            void setLoadouts((prev) => prev.filter((loadout) => loadout.id !== id));

            // If user is not authenticated, we're done (data already saved to localStorage)
            if (!activeProfileId) {
                addNotification('success', 'Loadout deleted');
                return;
            }
            if (!isSupabaseSyncEnabled()) {
                addNotification('success', 'Loadout deleted');
                return;
            }

            // Otherwise, sync with Supabase
            try {
                const { error } = await supabase
                    .from('loadouts')
                    .delete()
                    .eq('id', id)
                    .eq('user_id', activeProfileId);

                if (error) throw error;

                addNotification('success', 'Loadout deleted');
            } catch (error) {
                console.error('Error deleting loadout:', error);
                // Revert optimistic update
                void setLoadouts(originalLoadouts);
                addNotification('error', 'Failed to delete loadout');
                throw error;
            }
        },
        [activeProfileId, loadouts, addNotification, setLoadouts]
    );

    const validateTeamLoadout = useCallback((shipLoadouts: TeamLoadout['shipLoadouts']) => {
        const usedGear = new Set<string>();

        for (const loadout of shipLoadouts) {
            for (const [, gearId] of filledSlots(loadout.equipment)) {
                if (usedGear.has(gearId)) {
                    return false;
                }
                usedGear.add(gearId);
            }
        }

        return true;
    }, []);

    const addTeamLoadout = useCallback(
        async (teamLoadout: Omit<TeamLoadout, 'id' | 'createdAt'>) => {
            if (!validateTeamLoadout(teamLoadout.shipLoadouts)) {
                addNotification('error', DUPLICATE_GEAR);
                throw new Error(DUPLICATE_GEAR);
            }

            const timestamp = Date.now();

            // Create a new team loadout with a temporary ID for optimistic UI updates
            const newTeamLoadout: TeamLoadout = {
                id: uuidv4(),
                name: teamLoadout.name,
                shipLoadouts: [...teamLoadout.shipLoadouts],
                createdAt: timestamp,
            };

            // Optimistically update UI
            void setTeamLoadouts((prev) => [...prev, newTeamLoadout]);

            // If user is not authenticated, we're done (data already saved to localStorage)
            if (!activeProfileId) {
                addNotification('success', 'Team loadout added');
                return newTeamLoadout.id;
            }
            if (!isSupabaseSyncEnabled()) {
                addNotification('success', 'Team loadout added');
                return newTeamLoadout.id;
            }

            // Otherwise, sync with Supabase
            try {
                // Create team loadout record
                const { data: teamLoadoutData, error: teamLoadoutError } = await supabase
                    .from('team_loadouts')
                    .insert({
                        user_id: activeProfileId,
                        name: teamLoadout.name,
                    })
                    .select()
                    .single();

                if (teamLoadoutError) throw teamLoadoutError;

                // Create ship records
                const shipRecords = teamLoadout.shipLoadouts.map((loadout, index) => ({
                    team_loadout_id: teamLoadoutData.id,
                    position: index,
                    ship_id: loadout.shipId,
                }));

                const { error: shipError } = await supabase
                    .from('team_loadout_ships')
                    .insert(shipRecords);

                if (shipError) throw shipError;

                // Create equipment records
                const equipmentRecords = teamLoadout.shipLoadouts.flatMap((loadout) =>
                    filledSlots(loadout.equipment).map(([slot, gearId]) => ({
                        team_loadout_id: teamLoadoutData.id,
                        ship_id: loadout.shipId,
                        slot,
                        gear_id: gearId,
                    }))
                );

                const { error: equipmentError } = await supabase
                    .from('team_loadout_equipment')
                    .insert(equipmentRecords);

                if (equipmentError) throw equipmentError;

                // Fetch the complete team loadout with all relations
                const { data: completeTeamLoadout, error: fetchError } = await supabase
                    .from('team_loadouts')
                    .select(
                        `
                        *,
                        team_loadout_ships (*),
                        team_loadout_equipment (*)
                    `
                    )
                    .eq('id', teamLoadoutData.id)
                    .single();

                if (fetchError) throw fetchError;

                // Update local state with the complete data from Supabase
                void setTeamLoadouts((prev) =>
                    prev.map((item) =>
                        item.id === newTeamLoadout.id
                            ? transformTeamLoadout(completeTeamLoadout as RawTeamLoadout)
                            : item
                    )
                );

                addNotification('success', 'Team loadout added');
                return teamLoadoutData.id; // Return the server-generated ID
            } catch (error) {
                console.error('Error adding team loadout:', error);
                // Revert optimistic update
                void setTeamLoadouts((prev) =>
                    prev.filter((item) => item.id !== newTeamLoadout.id)
                );
                addNotification('error', 'Failed to add team loadout');
                throw error;
            }
        },
        [activeProfileId, addNotification, setTeamLoadouts, validateTeamLoadout]
    );

    const updateTeamLoadout = useCallback(
        async (
            id: string,
            shipLoadouts: TeamLoadout['shipLoadouts'],
            updates?: { name?: string }
        ) => {
            if (!validateTeamLoadout(shipLoadouts)) {
                addNotification('error', DUPLICATE_GEAR);
                throw new Error(DUPLICATE_GEAR);
            }

            // Create backup of current state for potential rollback
            const originalTeamLoadouts = [...teamLoadouts];

            // Optimistically update UI
            void setTeamLoadouts((prev) =>
                prev.map((teamLoadout) =>
                    teamLoadout.id === id
                        ? {
                              ...teamLoadout,
                              shipLoadouts: [...shipLoadouts],
                              ...(updates?.name !== undefined && { name: updates.name }),
                          }
                        : teamLoadout
                )
            );

            // If user is not authenticated, we're done (data already saved to localStorage)
            if (!activeProfileId) {
                addNotification('success', 'Team loadout updated');
                return;
            }
            if (!isSupabaseSyncEnabled()) {
                addNotification('success', 'Team loadout updated');
                return;
            }

            // Otherwise, sync with Supabase
            try {
                // Update team loadout name if provided
                if (updates?.name !== undefined) {
                    const { error: updateError } = await supabase
                        .from('team_loadouts')
                        .update({ name: updates.name })
                        .eq('id', id);

                    if (updateError) throw updateError;
                }

                const { data: storedEquipment, error: storedError } = await supabase
                    .from('team_loadout_equipment')
                    .select('ship_id, slot, gear_id')
                    .eq('team_loadout_id', id);

                if (storedError) throw storedError;

                // As in `updateLoadout`: write what stays, then delete.
                const shipRecords = shipLoadouts.map((loadout, index) => ({
                    team_loadout_id: id,
                    position: index,
                    ship_id: loadout.shipId,
                }));

                if (shipRecords.length > 0) {
                    const { error: shipError } = await supabase
                        .from('team_loadout_ships')
                        .upsert(shipRecords, { onConflict: 'team_loadout_id,position' });
                    if (shipError) throw shipError;
                }

                // The equipment table has no unique key to upsert on, so rows are compared.
                const equipmentRecords = shipLoadouts.flatMap((loadout) =>
                    filledSlots(loadout.equipment).map(([slot, gearId]) => ({
                        team_loadout_id: id,
                        ship_id: loadout.shipId,
                        slot,
                        gear_id: gearId,
                    }))
                );
                const stored = (storedEquipment ?? []) as TeamEquipmentRow[];
                const added = equipmentRecords.filter(
                    (row) => !stored.some((other) => sameEquipmentRow(row, other))
                );
                const removed = stored.filter(
                    (row) => !equipmentRecords.some((other) => sameEquipmentRow(row, other))
                );

                if (added.length > 0) {
                    const { error: equipmentError } = await supabase
                        .from('team_loadout_equipment')
                        .insert(added);
                    if (equipmentError) throw equipmentError;
                }

                for (const row of removed) {
                    let statement = supabase
                        .from('team_loadout_equipment')
                        .delete()
                        .eq('team_loadout_id', id);
                    for (const column of ['ship_id', 'slot', 'gear_id'] as const) {
                        const value = row[column];
                        statement =
                            value === null
                                ? statement.is(column, null)
                                : statement.eq(column, value);
                    }
                    const { error: removeError } = await statement;
                    if (removeError) throw removeError;
                }

                const ships = supabase
                    .from('team_loadout_ships')
                    .delete()
                    .eq('team_loadout_id', id);
                const { error: deleteShipsError } = await (shipRecords.length > 0
                    ? ships.not(
                          'position',
                          'in',
                          `(${shipRecords.map((ship) => ship.position).join(',')})`
                      )
                    : ships);
                if (deleteShipsError) throw deleteShipsError;

                // Fetch the complete team loadout with all relations
                const { data: completeTeamLoadout, error: fetchError } = await supabase
                    .from('team_loadouts')
                    .select(
                        `
                        *,
                        team_loadout_ships (*),
                        team_loadout_equipment (*)
                    `
                    )
                    .eq('id', id)
                    .single();

                if (fetchError) throw fetchError;

                // Update local state with the complete data from Supabase
                void setTeamLoadouts((prev) =>
                    prev.map((item) =>
                        item.id === id
                            ? transformTeamLoadout(completeTeamLoadout as RawTeamLoadout)
                            : item
                    )
                );

                addNotification('success', 'Team loadout updated');
            } catch (error) {
                console.error('Error updating team loadout:', error);
                // Revert optimistic update
                void setTeamLoadouts(originalTeamLoadouts);
                addNotification('error', 'Failed to update team loadout');
                throw error;
            }
        },
        [activeProfileId, teamLoadouts, addNotification, setTeamLoadouts, validateTeamLoadout]
    );

    const deleteTeamLoadout = useCallback(
        async (id: string) => {
            // Create backup of current state for potential rollback
            const originalTeamLoadouts = [...teamLoadouts];

            // Optimistically update UI
            void setTeamLoadouts((prev) => prev.filter((teamLoadout) => teamLoadout.id !== id));

            // If user is not authenticated, we're done (data already saved to localStorage)
            if (!activeProfileId) {
                addNotification('success', 'Team loadout deleted');
                return;
            }
            if (!isSupabaseSyncEnabled()) {
                addNotification('success', 'Team loadout deleted');
                return;
            }

            // Otherwise, sync with Supabase
            try {
                const { error } = await supabase
                    .from('team_loadouts')
                    .delete()
                    .eq('id', id)
                    .eq('user_id', activeProfileId);

                if (error) throw error;

                addNotification('success', 'Team loadout deleted');
            } catch (error) {
                console.error('Error deleting team loadout:', error);
                // Revert optimistic update
                void setTeamLoadouts(originalTeamLoadouts);
                addNotification('error', 'Failed to delete team loadout');
                throw error;
            }
        },
        [activeProfileId, teamLoadouts, addNotification, setTeamLoadouts]
    );

    return {
        loadouts,
        loading,
        loadFailed,
        addLoadout,
        updateLoadout,
        deleteLoadout,
        teamLoadouts,
        addTeamLoadout,
        updateTeamLoadout,
        deleteTeamLoadout,
    };
};
