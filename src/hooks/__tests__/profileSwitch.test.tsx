// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useGearWishlist } from '../useGearWishlist';
import { useLoadouts } from '../useLoadouts';
import { useEncounterNotes } from '../useEncounterNotes';
import { StorageKey } from '../../constants/storage';

const { profile, notify, requests, upserts } = vi.hoisted(() => {
    const profile: { id: string | null; loading: boolean } = { id: null, loading: false };
    const requests: {
        table: string;
        userId: unknown;
        respond: (data: unknown, error?: Error) => void;
    }[] = [];
    const upserts: { result: () => Promise<{ error: Error | null }> } = {
        result: () => Promise.resolve({ error: null }),
    };
    return { profile, requests, upserts, notify: vi.fn() };
});

// Every select stays pending until a test answers it.
vi.mock('../../config/supabase', () => ({
    supabase: {
        from: (table: string) => {
            let userId: unknown;
            let respond!: (value: { data: unknown; error: Error | null }) => void;
            const response = new Promise((resolve) => (respond = resolve));
            const chain = {
                select: () => chain,
                eq: (_: string, value: unknown) => {
                    userId = value;
                    requests.push({
                        table,
                        userId,
                        respond: (data, error) => respond({ data, error: error ?? null }),
                    });
                    return chain;
                },
                single: () => chain,
                upsert: () => upserts.result(),
                then: (resolve: (value: unknown) => unknown) => response.then(resolve),
            };
            return chain;
        },
    },
}));
vi.mock('../useNotification', () => ({ useNotification: () => ({ addNotification: notify }) }));
vi.mock('../../contexts/ShipsContext', () => ({ useShips: () => ({ ships: [] }) }));
vi.mock('../../contexts/ActiveProfileProvider', () => ({
    useActiveProfile: () => ({
        activeProfileId: profile.id,
        profilesLoading: profile.loading,
    }),
    PROFILE_SWITCH_EVENT: 'app:profile:switch',
}));

/** The provider dispatches the switch before the new id has rendered. */
const switchTo = async (id: string, rerender: () => void) => {
    await act(async () => {
        window.dispatchEvent(new CustomEvent('app:profile:switch'));
    });
    profile.id = id;
    await act(async () => rerender());
};

/** Answers every matching read, or only the `nth` one. */
const answer = async (
    table: string,
    userId: string,
    data: unknown,
    error?: Error,
    nth?: number
) => {
    await act(async () => {
        requests
            .filter((r) => r.table === table && r.userId === userId)
            .filter((_, i) => nth === undefined || i === nth)
            .forEach((r) => r.respond(data, error));
    });
};

const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? '[]') as unknown[];

const rows = {
    gear_wishlists: { entries: [{ id: 'wish-a' }] },
    loadouts: [{ id: 'loadout-a', loadout_equipment: [] }],
    team_loadouts: [],
    encounter_notes: [{ id: 'note-a', encounter_formations: [] }],
};

beforeEach(() => {
    localStorage.clear();
    requests.length = 0;
    upserts.result = () => Promise.resolve({ error: null });
    profile.id = 'a';
    profile.loading = false;
});

describe('profile switch', () => {
    it('drops a wishlist that arrives for the previous profile', async () => {
        const view = renderHook(() => useGearWishlist());
        await switchTo('b', view.rerender);
        await answer('gear_wishlists', 'b', null);
        await answer('gear_wishlists', 'a', rows.gear_wishlists);

        expect(view.result.current.entries).toEqual([]);
        expect(stored(StorageKey.GEAR_WISHLIST)).toEqual([]);
        expect(view.result.current.loading).toBe(false);
        expect(requests.filter((r) => r.userId === 'a')).toHaveLength(1);
    });

    it('keeps a wishlist edit made while a read is under way', async () => {
        const view = renderHook(() => useGearWishlist());
        await act(() => view.result.current.addEntry({ slot: 'weapon' } as never));
        await answer('gear_wishlists', 'a', rows.gear_wishlists);

        expect(view.result.current.entries).toEqual([expect.objectContaining({ slot: 'weapon' })]);
    });

    it('reads the wishlist again after a refused edit, since the read under way was dropped', async () => {
        const view = renderHook(() => useGearWishlist());
        upserts.result = () => Promise.resolve({ error: new Error('down') });
        await act(() =>
            expect(view.result.current.addEntry({ slot: 'weapon' } as never)).rejects.toThrow()
        );
        await answer('gear_wishlists', 'a', { entries: [{ id: 'late' }] }, undefined, 0);
        expect(view.result.current.entries).toEqual([]);
        await answer('gear_wishlists', 'a', rows.gear_wishlists, undefined, 1);

        expect(view.result.current.entries).toEqual([{ id: 'wish-a' }]);
    });

    it('does not roll a refused edit back into the next profile', async () => {
        localStorage.setItem(StorageKey.GEAR_WISHLIST, JSON.stringify([{ id: 'wish-a' }]));
        const view = renderHook(() => useGearWishlist());
        let refuse!: () => void;
        upserts.result = () =>
            new Promise((resolve) => (refuse = () => resolve({ error: new Error('down') })));
        let edit!: Promise<void>;
        act(() => {
            edit = view.result.current.addEntry({ slot: 'weapon' } as never);
            edit.catch(() => {});
        });
        await switchTo('b', view.rerender);
        await act(async () => {
            refuse();
            await edit.catch(() => {});
        });

        expect(view.result.current.entries).toEqual([]);
        expect(stored(StorageKey.GEAR_WISHLIST)).toEqual([]);
    });

    it('keeps the local wishlist when the profile has no cloud row', async () => {
        localStorage.setItem(StorageKey.GEAR_WISHLIST, JSON.stringify([{ id: 'local' }]));
        const view = renderHook(() => useGearWishlist());
        await answer('gear_wishlists', 'a', null);

        expect(view.result.current.entries).toEqual([{ id: 'local' }]);
    });

    it('waits for the profiles before reading', async () => {
        profile.loading = true;
        const view = renderHook(() => useGearWishlist());
        expect(requests).toHaveLength(0);
        profile.loading = false;
        await act(async () => view.rerender());
        expect(requests).toHaveLength(1);
    });

    it('settles a signed-out player, whose profiles never finish loading', async () => {
        profile.id = null;
        profile.loading = true;
        const wishlist = renderHook(() => useGearWishlist());
        const loadouts = renderHook(() => useLoadouts());
        await waitFor(() => expect(wishlist.result.current.loading).toBe(false));
        expect(loadouts.result.current.loading).toBe(false);
    });

    it('drops loadouts that arrive for the previous profile', async () => {
        const view = renderHook(() => useLoadouts());
        await switchTo('b', view.rerender);
        await answer('loadouts', 'b', []);
        await answer('team_loadouts', 'b', []);
        await answer('loadouts', 'a', rows.loadouts);
        await answer('team_loadouts', 'a', rows.team_loadouts);

        expect(view.result.current.loadouts).toEqual([]);
        expect(stored(StorageKey.LOADOUTS)).toEqual([]);
        expect(view.result.current.loading).toBe(false);
    });

    it('ignores a loadout read that fails for the previous profile', async () => {
        const view = renderHook(() => useLoadouts());
        await switchTo('b', view.rerender);
        await answer('loadouts', 'b', []);
        await answer('team_loadouts', 'b', []);
        await answer('loadouts', 'a', null, new Error('offline'));

        expect(view.result.current.loadFailed).toBe(false);
    });

    it('reports a loadout read that fails for the current profile', async () => {
        const view = renderHook(() => useLoadouts());
        await answer('loadouts', 'a', null, new Error('offline'));

        expect(view.result.current.loadFailed).toBe(true);
    });

    it('drops encounter notes that arrive for the previous profile', async () => {
        const view = renderHook(() => useEncounterNotes());
        await switchTo('b', view.rerender);
        await answer('encounter_notes', 'b', []);
        await answer('encounter_notes', 'a', rows.encounter_notes);

        expect(view.result.current.encounters).toEqual([]);
        expect(stored(StorageKey.ENCOUNTERS)).toEqual([]);
        expect(view.result.current.loading).toBe(false);
    });
});
