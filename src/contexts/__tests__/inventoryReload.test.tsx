// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { InventoryProvider, useInventory } from '../InventoryProvider';
import { fakeSupabase } from '../../__tests__/services/fakeSupabase';
import { fetchInventory } from '../../services/fleetReads';
import type { GearPiece } from '../../types/gear';

const { notify, cache } = vi.hoisted(() => ({
    notify: vi.fn(),
    cache: { items: [] as unknown[] },
}));

vi.mock('../../config/supabase', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: notify }),
}));
vi.mock('../ActiveProfileProvider', () => ({
    useActiveProfile: () => ({
        activeProfileId: '44444444-4444-4444-8444-444444444444',
        profilesLoading: false,
    }),
    PROFILE_SWITCH_EVENT: 'app:profile:switch',
}));
vi.mock('../../hooks/useStorage', async () => {
    const { useCallback, useState } = await import('react');
    return {
        removeFromIndexedDB: vi.fn(() => Promise.resolve()),
        clearIndexedDBStorage: vi.fn(() => Promise.resolve()),
        useStorage: () => {
            const [data, set] = useState<unknown[]>(cache.items);
            const setData = useCallback((next: unknown[]) => {
                set(next);
                return Promise.resolve();
            }, []);
            return { data, setData };
        },
    };
});
vi.mock('../../services/fleetReads', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../services/fleetReads')>()),
    fetchInventory: vi.fn(),
}));

const piece = (id: string): GearPiece => ({
    id,
    slot: 'weapon',
    level: 0,
    stars: 5,
    rarity: 'epic',
    mainStat: { name: 'attack', value: 100, type: 'flat' },
    subStats: [],
    setBonus: 'ATTACK',
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
    <InventoryProvider>{children}</InventoryProvider>
);

const fetchMock = vi.mocked(fetchInventory);

const mount = async (cloud: GearPiece[], cached: GearPiece[] = []) => {
    cache.items = cached;
    fetchMock.mockResolvedValue(cloud);
    const ops = fakeSupabase({ inventory_items: [{ id: 'cloud-row' }] });
    const view = renderHook(() => useInventory(), { wrapper });
    await waitFor(() => expect(view.result.current.inventory).toHaveLength(cloud.length));
    await settle();
    return { view, ops };
};

/** Lets effects triggered by the last state change start whatever they would start. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('InventoryProvider cloud reads', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
    });

    it('reads the cloud inventory once on a first load without a cache', async () => {
        await mount([piece('a'), piece('b')]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('reads the cloud inventory once when a cache is present', async () => {
        await mount([piece('a'), piece('b')], [piece('a')]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not read the whole inventory again after deleting a piece', async () => {
        const { view } = await mount([piece('a'), piece('b')]);
        fetchMock.mockClear();
        await act(() => view.result.current.deleteGearPiece('a'));
        await settle();
        expect(view.result.current.inventory.map((p) => p.id)).toEqual(['b']);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('stores a new piece under the id it is shown with', async () => {
        const { view, ops } = await mount([piece('a')]);
        fetchMock.mockClear();
        let resolved: GearPiece | undefined;
        await act(async () => {
            const { id: _id, ...draft } = piece('x');
            resolved = await view.result.current.addGear(draft);
        });
        await settle();
        // The fake records `insert(...).select()` as a select, so the payload identifies it.
        const insert = ops.find((op) => op.table === 'inventory_items' && op.payload);
        const added = view.result.current.inventory.find((p) => p.id !== 'a');
        expect(added).toBeDefined();
        expect(resolved?.id).toBe(added?.id);
        expect((insert?.payload as { id?: string } | undefined)?.id).toBe(added?.id);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('tells whether the last read failed, also when cached gear is shown', async () => {
        const { view } = await mount([piece('a')], [piece('a')]);
        expect(view.result.current.loadFailed).toBe(false);

        vi.spyOn(console, 'error').mockImplementation(() => {});
        fetchMock.mockRejectedValueOnce(new Error('offline'));
        await act(() => view.result.current.loadInventory());
        expect(view.result.current.inventory).toHaveLength(1);
        expect(view.result.current.loadFailed).toBe(true);

        await act(() => view.result.current.loadInventory());
        expect(view.result.current.loadFailed).toBe(false);
    });
});
