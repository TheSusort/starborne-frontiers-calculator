// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { ShipsProvider, useShips } from '../ShipsContext';
import { supabase } from '../../config/supabase';
import { fakeSupabase, type Op } from '../../__tests__/services/fakeSupabase';
import type { Ship } from '../../types/ship';

vi.mock('../../config/supabase', () => ({ supabase: { from: vi.fn() } }));
// One stable spy: the provider refetches whenever `addNotification` changes identity.
const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: notify }),
}));
vi.mock('../ActiveProfileProvider', () => ({
    useActiveProfile: () => ({ activeProfileId: 'user-1', profilesLoading: false }),
    PROFILE_SWITCH_EVENT: 'app:profile:switch',
}));

const row = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    name: id,
    rarity: 'legendary',
    faction: 'ATLAS_SYNDICATE',
    type: 'SUPPORTER',
    user_id: 'user-1',
    ship_base_stats: {},
    ship_equipment: [],
    ship_implants: [],
    ship_refits: [],
    ship_templates: { image_key: '', active_skill_text: 'x', active_target: 'enemy' },
    ...overrides,
});

const stat = (id: string, value: number) => ({ id, name: 'attack', value, type: 'percentage' });

const mount = async (rows: ReturnType<typeof row>[]) => {
    const ops = fakeSupabase({ ships: rows });
    const view = renderHook(() => useShips(), {
        wrapper: ({ children }: { children: React.ReactNode }) => (
            <ShipsProvider>{children}</ShipsProvider>
        ),
    });
    await waitFor(() => expect(view.result.current.ships).toHaveLength(rows.length));
    ops.length = 0;
    return { ops, view };
};

const on = (ops: Op[], table: string) => ops.filter((op) => op.table === table);
const UUID = /^[0-9a-f]{8}-/;

beforeEach(() => {
    localStorage.clear();
});

describe('addShip', () => {
    it('inserts the ship, its refits and stats under the ids it keeps locally', async () => {
        const { ops, view } = await mount([row('other')]);
        let added!: Ship;
        await act(async () => {
            added = await view.result.current.addShip({
                name: 'New',
                baseStats: {},
                equipment: {},
                implants: {},
                refits: [{ id: '', stats: [{ name: 'attack', value: 5, type: 'percentage' }] }],
            } as unknown as Omit<Ship, 'id'>);
        });

        const local = view.result.current.ships.find((s) => s.name === 'New')!;
        expect(added.id).toBe(local.id);
        expect(local.refits[0].id).toMatch(UUID);
        expect(on(ops, 'ships')[0].payload).toMatchObject({ id: local.id });
        expect(on(ops, 'ship_base_stats')[0].payload).toMatchObject({ ship_id: local.id });
        expect(on(ops, 'ship_refits')[0].payload).toEqual({
            id: local.refits[0].id,
            ship_id: local.id,
        });
        expect(on(ops, 'ship_refit_stats')[0].payload).toMatchObject({
            id: local.refits[0].stats[0].id,
            refit_id: local.refits[0].id,
        });
    });
});

describe('updateShip refits', () => {
    const withRefits = () =>
        row('a', {
            ship_refits: [
                { id: 'r1', ship_refit_stats: [stat('s1', 1), stat('s2', 2)] },
                { id: 'r2', ship_refit_stats: [stat('s3', 3)] },
            ],
        });

    it('deletes only the removed refit and stat, after writing the rest', async () => {
        const { ops, view } = await mount([withRefits()]);
        const [r1] = view.result.current.ships[0].refits;
        await act(() =>
            view.result.current.updateShip('a', {
                refits: [{ ...r1, stats: [r1.stats[0]] }],
            })
        );

        const writes = ops.filter((op) => op.table.startsWith('ship_refit'));
        expect(writes.map((op) => [op.table, op.kind, op.filters])).toEqual([
            ['ship_refit_stats', 'update', [{ column: 'id', values: ['s1'] }]],
            [
                'ship_refit_stats',
                'delete',
                [
                    { column: 'id', values: ['s2'] },
                    { column: 'refit_id', values: ['r1'] },
                ],
            ],
            ['ship_refit_stats', 'delete', [{ column: 'refit_id', values: ['r2'] }]],
            [
                'ship_refits',
                'delete',
                [
                    { column: 'id', values: ['r2'] },
                    { column: 'ship_id', values: ['a'] },
                ],
            ],
        ]);
    });

    it('inserts a new refit once, however often the ship is saved', async () => {
        const { ops, view } = await mount([row('a')]);
        const save = () =>
            act(() =>
                view.result.current.updateShip('a', {
                    refits: view.result.current.ships[0].refits,
                })
            );
        await act(() =>
            view.result.current.updateShip('a', {
                refits: [{ id: '', stats: [{ name: 'attack', value: 5, type: 'percentage' }] }],
            })
        );
        const [refit] = view.result.current.ships[0].refits;
        expect(refit.id).toMatch(UUID);
        await save();

        expect(on(ops, 'ship_refits').map((op) => op.kind)).toEqual(['insert']);
        expect(on(ops, 'ship_refit_stats').map((op) => op.kind)).toEqual(['insert', 'update']);
        expect(on(ops, 'ship_refits')[0].payload).toEqual({ id: refit.id, ship_id: 'a' });
    });
});

describe('updateShip implants', () => {
    const wearers = () => [
        row('a', { ship_implants: [{ slot: 'implant_major', id: 'old' }] }),
        row('b', { ship_implants: [{ slot: 'implant_major', id: 'taken' }] }),
    ];

    const moves = (ops: Op[]) =>
        on(ops, 'ship_implants').map((op) => [op.kind, op.onConflict, op.payload ?? op.filters]);

    it('moves an implant from its wearer in the write that places it', async () => {
        const { ops, view } = await mount(wearers());
        await act(() =>
            view.result.current.updateShip('a', { implants: { implant_major: 'taken' } })
        );

        expect(moves(ops)).toEqual([
            [
                'delete',
                undefined,
                [
                    { column: 'ship_id', values: ['a'] },
                    { column: 'id', values: ['taken'], negated: true },
                ],
            ],
            ['upsert', 'id', [{ ship_id: 'a', slot: 'implant_major', id: 'taken' }]],
        ]);
        expect(view.result.current.ships.find((s) => s.id === 'b')!.implants).toEqual({});
    });

    it('moves a single equipped implant the same way', async () => {
        const { ops, view } = await mount(wearers());
        await act(() => view.result.current.equipImplant('a', 'implant_major', 'taken'));

        expect(moves(ops)).toEqual([
            [
                'delete',
                undefined,
                [
                    { column: 'ship_id', values: ['a'] },
                    { column: 'slot', values: ['implant_major'] },
                ],
            ],
            ['upsert', 'id', { ship_id: 'a', slot: 'implant_major', id: 'taken' }],
        ]);
        expect(view.result.current.ships.find((s) => s.id === 'b')!.implants).toEqual({});
    });

    it('writes no implant rows when the implants are unchanged', async () => {
        const { ops, view } = await mount(wearers());
        await act(() =>
            view.result.current.updateShip('a', { implants: { implant_major: 'old' } })
        );

        expect(on(ops, 'ship_implants')).toEqual([]);
    });
});

describe('load errors', () => {
    it('clears the error once a later load succeeds', async () => {
        const offline = () => {
            throw new Error('offline');
        };
        vi.mocked(supabase.from).mockImplementation(offline);
        const view = renderHook(() => useShips(), {
            wrapper: ({ children }: { children: React.ReactNode }) => (
                <ShipsProvider>{children}</ShipsProvider>
            ),
        });
        await waitFor(() => expect(view.result.current.error).toBe('offline'));

        // A refused delete reloads the fleet.
        fakeSupabase({ ships: [row('a')] });
        vi.mocked(supabase.from).mockImplementationOnce(offline);
        // Not awaited inside `act`: the storage write resolves only once state updates flush.
        act(() => {
            view.result.current.deleteShip('a').catch(() => {});
        });
        await waitFor(() => expect(view.result.current.ships).toHaveLength(1));
        expect(view.result.current.error).toBeNull();
    });
});
