import { useCallback, useState, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
    LocalEncounterNote,
    ShipPosition,
    Position,
    SharedShipPosition,
} from '../types/encounters';
import { supabase } from '../config/supabase';
import { useActiveProfile, PROFILE_SWITCH_EVENT } from '../contexts/ActiveProfileProvider';
import { useShips } from '../contexts/ShipsContext';
import { StorageKey } from '../constants/storage';
import { isSupabaseSyncEnabled } from '../utils/syncUtils';
import { useStorage } from './useStorage';
import { useNotification } from './useNotification';

interface RawEncounterFormation {
    note_id: string;
    position: string;
    ship_id: string;
    sort_order: number | null;
}

interface RawEncounterNote {
    id: string;
    user_id: string;
    name: string;
    description: string | null;
    is_public: boolean;
    created_at: string;
    updated_at: string;
    encounter_formations: RawEncounterFormation[];
}

const transformEncounterNote = (data: RawEncounterNote): LocalEncounterNote => {
    return {
        id: data.id,
        name: data.name,
        description: data.description || '',
        isPublic: data.is_public,
        formation: data.encounter_formations.map((f) => ({
            shipId: f.ship_id,
            position: f.position as Position,
            ...(f.sort_order != null ? { sortOrder: f.sort_order } : {}),
        })),
        createdAt: new Date(data.created_at).getTime(),
    };
};

export const useEncounterNotes = () => {
    const { addNotification } = useNotification();
    const { activeProfileId, profilesLoading } = useActiveProfile();
    const { ships } = useShips();
    const [loading, setLoading] = useState(true);
    // A read that finishes after the active profile changed is stale and writes nothing.
    const activeProfileIdRef = useRef(activeProfileId);
    useEffect(() => {
        activeProfileIdRef.current = activeProfileId;
    }, [activeProfileId]);

    // Use useStorage for encounters
    const { data: encounters, setData: setEncounters } = useStorage<LocalEncounterNote[]>({
        key: StorageKey.ENCOUNTERS,
        defaultValue: [],
    });

    const loadEncounters = useCallback(async () => {
        // Signed out, the profiles never load, so only a signed-in read waits for them.
        if (activeProfileId && profilesLoading) return;
        if (activeProfileIdRef.current !== activeProfileId) return;
        try {
            setLoading(true);
            if (activeProfileId && isSupabaseSyncEnabled()) {
                const { data, error } = await supabase
                    .from('encounter_notes')
                    .select(
                        `
                    *,
                    encounter_formations (*)
                `
                    )
                    .eq('user_id', activeProfileId);

                if (error) throw error;
                if (activeProfileIdRef.current !== activeProfileId) return;

                const transformedEncounters = data.map(transformEncounterNote);
                void setEncounters(transformedEncounters);
            }
        } catch (error) {
            console.error('Error loading encounters:', error);
            addNotification('error', 'Failed to load encounters');
        } finally {
            if (activeProfileIdRef.current === activeProfileId) setLoading(false);
        }
    }, [activeProfileId, profilesLoading, addNotification, setEncounters]);

    // Initial load and reload on auth changes
    useEffect(() => {
        void loadEncounters();
    }, [loadEncounters]);

    // Clear encounter notes (in-memory + localStorage) on signout so
    // they don't leak across accounts.
    useEffect(() => {
        const handleSignOut = () => {
            void setEncounters([]);
        };
        window.addEventListener('app:signout', handleSignOut);
        return () => {
            window.removeEventListener('app:signout', handleSignOut);
        };
    }, [setEncounters]);

    // Only clear on profile switch: the new id has not rendered yet, and the load effect reads
    // it once it has.
    useEffect(() => {
        const handleProfileSwitch = () => {
            activeProfileIdRef.current = null;
            void setEncounters([]);
        };
        window.addEventListener(PROFILE_SWITCH_EVENT, handleProfileSwitch);
        return () => {
            window.removeEventListener(PROFILE_SWITCH_EVENT, handleProfileSwitch);
        };
    }, [setEncounters]);

    // Ensure encounter formations are properly initialized
    useEffect(() => {
        if (encounters.length > 0) {
            const updatedEncounters = encounters.map((encounter) => ({
                ...encounter,
                formation: encounter.formation || [],
            }));

            if (JSON.stringify(updatedEncounters) !== JSON.stringify(encounters)) {
                void setEncounters(updatedEncounters);
            }
        }
    }, [encounters, setEncounters]);

    const addEncounter = useCallback(
        async (encounter: Omit<LocalEncounterNote, 'id' | 'createdAt'>) => {
            const tempId = `encounter-${uuidv4()}`;
            const now = Date.now();

            // Create optimistic encounter
            const optimisticEncounter: LocalEncounterNote = {
                ...encounter,
                id: tempId,
                createdAt: now,
                formation: encounter.formation || [],
            };

            // Optimistic update
            void setEncounters((prev) => [...prev, optimisticEncounter]);

            if (!activeProfileId) return optimisticEncounter;
            if (!isSupabaseSyncEnabled()) return optimisticEncounter;

            try {
                // Create encounter note
                const { data: noteData, error: noteError } = await supabase
                    .from('encounter_notes')
                    .insert({
                        user_id: activeProfileId,
                        name: encounter.name,
                        description: encounter.description,
                        is_public: encounter.isPublic,
                    })
                    .select()
                    .single();

                if (noteError) throw noteError;

                // Create formation records
                const formationRecords = encounter.formation.map(
                    (pos: ShipPosition | SharedShipPosition) => {
                        if ('shipId' in pos) {
                            return {
                                note_id: noteData.id,
                                position: pos.position,
                                ship_id: pos.shipId,
                                sort_order: pos.sortOrder ?? null,
                            };
                        } else {
                            const ship = ships.find(
                                (s) => s.name === (pos as SharedShipPosition).shipName
                            );
                            if (!ship) {
                                throw new Error(
                                    `Ship with name ${(pos as SharedShipPosition).shipName} not found`
                                );
                            }
                            return {
                                note_id: noteData.id,
                                position: (pos as SharedShipPosition).position,
                                ship_id: ship.id,
                                sort_order: (pos as SharedShipPosition).sortOrder ?? null,
                            };
                        }
                    }
                );

                const { error: formationError } = await supabase
                    .from('encounter_formations')
                    .insert(formationRecords);

                if (formationError) throw formationError;

                await loadEncounters();
                addNotification('success', 'Encounter added successfully');
            } catch (error) {
                // Revert optimistic update on error
                void setEncounters((prev) => prev.filter((e) => e.id !== tempId));
                console.error('Error adding encounter:', error);
                addNotification('error', 'Failed to add encounter');
                throw error;
            }
        },
        [activeProfileId, loadEncounters, addNotification, ships, setEncounters]
    );

    const updateEncounter = useCallback(
        async (encounter: LocalEncounterNote) => {
            // Create updated encounter with ensured formation
            const updatedEncounter = {
                ...encounter,
                formation: encounter.formation || [],
            };

            // Optimistic update
            void setEncounters((prev) =>
                prev.map((e) => (e.id === encounter.id ? updatedEncounter : e))
            );

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                // Update encounter note
                const { error: noteError } = await supabase
                    .from('encounter_notes')
                    .update({
                        name: encounter.name,
                        description: encounter.description,
                        is_public: encounter.isPublic,
                    })
                    .eq('id', encounter.id)
                    .eq('user_id', activeProfileId);

                if (noteError) throw noteError;

                // Delete existing formations
                const { error: deleteError } = await supabase
                    .from('encounter_formations')
                    .delete()
                    .eq('note_id', encounter.id);

                if (deleteError) throw deleteError;

                // Other players cannot read this player's ships, so a public formation carries
                // the ship names itself.
                const formationRecords = encounter.formation.map((pos: ShipPosition) => {
                    return {
                        note_id: encounter.id,
                        position: pos.position,
                        ship_id: pos.shipId,
                        ship_name: encounter.isPublic
                            ? (ships.find((s) => s.id === pos.shipId)?.name ?? null)
                            : null,
                        sort_order: pos.sortOrder ?? null,
                    };
                });

                const { error: formationError } = await supabase
                    .from('encounter_formations')
                    .insert(formationRecords);

                if (formationError) throw formationError;

                await loadEncounters();
                addNotification('success', 'Encounter updated successfully');
            } catch (error) {
                // Revert optimistic update on error
                await loadEncounters();
                console.error('Error updating encounter:', error);
                addNotification('error', 'Failed to update encounter');
                throw error;
            }
        },
        [activeProfileId, loadEncounters, addNotification, ships, setEncounters]
    );

    const deleteEncounter = useCallback(
        async (encounterId: string) => {
            // Optimistic update
            void setEncounters((prev) => prev.filter((e) => e.id !== encounterId));

            if (!activeProfileId) return;
            if (!isSupabaseSyncEnabled()) return;

            try {
                const { error } = await supabase
                    .from('encounter_notes')
                    .delete()
                    .eq('id', encounterId)
                    .eq('user_id', activeProfileId);

                if (error) throw error;

                // We don't need to reload here as the optimistic update already removed it
                addNotification('success', 'Encounter deleted successfully');
            } catch (error) {
                // Revert optimistic update on error
                await loadEncounters();
                console.error('Error deleting encounter:', error);
                addNotification('error', 'Failed to delete encounter');
                throw error;
            }
        },
        [activeProfileId, loadEncounters, addNotification, setEncounters]
    );

    return {
        encounters,
        loading,
        addEncounter,
        updateEncounter,
        deleteEncounter,
    };
};
