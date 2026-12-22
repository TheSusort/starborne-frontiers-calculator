import { useCallback, useState, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { WishlistEntry } from '../types/wishlist';
import { supabase } from '../config/supabase';
import { useActiveProfile, PROFILE_SWITCH_EVENT } from '../contexts/ActiveProfileProvider';
import { StorageKey } from '../constants/storage';
import { isSupabaseSyncEnabled } from '../utils/syncUtils';
import { moveWishlistEntry, moveWishlistGroup } from '../utils/wishlist/moveWishlistEntry';
import { insertWishlistEntries } from '../utils/wishlist/groupWishlistEntries';
import { useStorage } from './useStorage';

export const useGearWishlist = () => {
    const { activeProfileId, profilesLoading } = useActiveProfile();
    const [loading, setLoading] = useState(true);
    // A read that finishes after the active profile changed is stale and writes nothing.
    const activeProfileIdRef = useRef(activeProfileId);
    useEffect(() => {
        activeProfileIdRef.current = activeProfileId;
    }, [activeProfileId]);

    // Counts edits, so a read that was already under way does not undo one.
    const editCountRef = useRef(0);

    const { data: entries, setData: setEntries } = useStorage<WishlistEntry[]>({
        key: StorageKey.GEAR_WISHLIST,
        defaultValue: [],
    });

    const loadEntries = useCallback(async () => {
        // Signed out, the profiles never load, so only a signed-in read waits for them.
        if (activeProfileId && profilesLoading) return;
        if (activeProfileIdRef.current !== activeProfileId) return;
        const editsBefore = editCountRef.current;
        try {
            setLoading(true);
            if (activeProfileId) {
                const { data, error } = await supabase
                    .from('gear_wishlists')
                    .select('entries')
                    .eq('user_id', activeProfileId)
                    .single();

                // PGRST116 = "no rows returned" — user has no wishlist row yet, that's fine
                if (error && error.code !== 'PGRST116') throw error;
                if (activeProfileIdRef.current !== activeProfileId) return;
                if (data && editCountRef.current === editsBefore) {
                    void setEntries(data.entries as WishlistEntry[]);
                }
            }
        } catch (error) {
            console.error('Error loading gear wishlist:', error);
        } finally {
            if (activeProfileIdRef.current === activeProfileId) setLoading(false);
        }
    }, [activeProfileId, profilesLoading, setEntries]);

    useEffect(() => {
        void loadEntries();
    }, [loadEntries]);

    // Clear on sign-out so wishlist doesn't leak across accounts
    useEffect(() => {
        const handleSignOut = () => void setEntries([]);
        window.addEventListener('app:signout', handleSignOut);
        return () => window.removeEventListener('app:signout', handleSignOut);
    }, [setEntries]);

    // Only clear on profile switch: the new id has not rendered yet, and the load effect reads
    // it once it has.
    useEffect(() => {
        const handleProfileSwitch = () => {
            activeProfileIdRef.current = null;
            void setEntries([]);
        };
        window.addEventListener(PROFILE_SWITCH_EVENT, handleProfileSwitch);
        return () => window.removeEventListener(PROFILE_SWITCH_EVENT, handleProfileSwitch);
    }, [setEntries]);

    const upsertToSupabase = useCallback(
        async (updatedEntries: WishlistEntry[]) => {
            if (!activeProfileId || !isSupabaseSyncEnabled()) return;
            const { error } = await supabase.from('gear_wishlists').upsert(
                {
                    user_id: activeProfileId,
                    entries: updatedEntries,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'user_id' }
            );
            if (error) throw error;
        },
        [activeProfileId]
    );

    /** Writes `updatedEntries` optimistically. A refused write is rolled back and the list read
     *  again, since a read under way during the edit was discarded. After a newer edit or a profile
     *  switch there is nothing of this edit left to undo. */
    const commit = useCallback(
        async (updatedEntries: WishlistEntry[]) => {
            const previous = entries;
            const editNumber = (editCountRef.current += 1);
            void setEntries(updatedEntries);
            try {
                await upsertToSupabase(updatedEntries);
            } catch (error) {
                if (
                    editCountRef.current === editNumber &&
                    activeProfileIdRef.current === activeProfileId
                ) {
                    void setEntries(previous);
                    void loadEntries();
                }
                throw error;
            }
        },
        [activeProfileId, entries, loadEntries, setEntries, upsertToSupabase]
    );

    /** Adds `added` and removes `replaceIds` in one write; placement is `insertWishlistEntries`'. */
    const addEntries = useCallback(
        async (added: Omit<WishlistEntry, 'id'>[], replaceIds: string[] = []) => {
            const newEntries = added.map((entry) => ({ ...entry, id: uuidv4() }));
            await commit(insertWishlistEntries(entries, newEntries, replaceIds));
        },
        [commit, entries]
    );

    const addEntry = useCallback(
        (entry: Omit<WishlistEntry, 'id'>) => addEntries([entry]),
        [addEntries]
    );

    const updateEntry = useCallback(
        (updated: WishlistEntry) => commit(entries.map((e) => (e.id === updated.id ? updated : e))),
        [commit, entries]
    );

    const deleteEntry = useCallback(
        (id: string) => commit(entries.filter((e) => e.id !== id)),
        [commit, entries]
    );

    const moveEntry = useCallback(
        async (id: string, offset: -1 | 1) => {
            const updatedEntries = moveWishlistEntry(entries, id, offset);
            if (updatedEntries !== entries) await commit(updatedEntries);
        },
        [commit, entries]
    );

    const moveGroup = useCallback(
        async (group: string, offset: -1 | 1) => {
            const updatedEntries = moveWishlistGroup(entries, group, offset);
            if (updatedEntries !== entries) await commit(updatedEntries);
        },
        [commit, entries]
    );

    return {
        entries,
        loading,
        addEntry,
        addEntries,
        updateEntry,
        deleteEntry,
        moveEntry,
        moveGroup,
    };
};
