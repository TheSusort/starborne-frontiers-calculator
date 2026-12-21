// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLoadouts } from '../useLoadouts';
import { fakeSupabase, type Op } from '../../__tests__/services/fakeSupabase';

const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('../../config/supabase', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../useNotification', () => ({ useNotification: () => ({ addNotification: notify }) }));
vi.mock('../../contexts/ActiveProfileProvider', () => ({
    useActiveProfile: () => ({ activeProfileId: 'user-1', profilesLoading: false }),
    PROFILE_SWITCH_EVENT: 'app:profile:switch',
}));

const half = { weapon: 'w1', hull: undefined, generator: '' };
const team = [
    { position: 1, shipId: 's1', equipment: { weapon: 'w1', hull: undefined } },
    { position: 2, shipId: 's2', equipment: { weapon: 'w2', hull: undefined } },
] as never;

/** `refuse` makes the matching statement fail once the hook has mounted. */
const mount = async (refuse: (op: Op) => boolean = () => false) => {
    let mounted = false;
    const ops = fakeSupabase(
        {
            team_loadouts: [{ id: 't1', team_loadout_ships: [], team_loadout_equipment: [] }],
            // Served to the insert's `single()`.
            loadouts: [{ id: 'l1', user_id: 'user-1', loadout_equipment: [] }],
            team_loadout_equipment: [
                { team_loadout_id: 't1', ship_id: 's1', slot: 'weapon', gear_id: 'w1' },
                { team_loadout_id: 't1', ship_id: 's1', slot: 'hull', gear_id: null },
            ],
        },
        { failOn: (op) => mounted && refuse(op) }
    );
    const view = renderHook(() => useLoadouts());
    await act(async () => {});
    ops.length = 0;
    mounted = true;
    return { ops, view };
};

const rowsFor = (ops: Awaited<ReturnType<typeof mount>>['ops'], table: string) =>
    ops.find((op) => op.table === table && op.payload)?.payload as { gear_id: string }[];

beforeEach(() => {
    localStorage.clear();
    notify.mockClear();
});

describe('saving loadouts with empty slots', () => {
    it('sends no empty slot for a single loadout', async () => {
        const { ops, view } = await mount();
        await act(async () => {
            await view.result.current
                .addLoadout({ name: 'n', shipId: 's1', equipment: half })
                .catch(() => {});
        });
        expect(rowsFor(ops, 'loadout_equipment')?.map((r) => r.gear_id)).toEqual(['w1']);
    });

    it('does not count two empty slots as duplicate gear, and sends neither', async () => {
        const { ops, view } = await mount();
        await act(async () => {
            await view.result.current.addTeamLoadout({ name: 't', shipLoadouts: team });
        });
        expect(rowsFor(ops, 'team_loadout_equipment').map((r) => r.gear_id)).toEqual(['w1', 'w2']);
    });

    it('writes a loadout before it deletes the slots that were emptied', async () => {
        const { ops, view } = await mount();
        await act(() => view.result.current.updateLoadout('l1', half));

        expect(ops.map((op) => [op.kind, op.payload ?? op.filters])).toEqual([
            ['upsert', [{ loadout_id: 'l1', slot: 'weapon', gear_id: 'w1' }]],
            [
                'delete',
                [
                    { column: 'loadout_id', values: ['l1'] },
                    { column: 'slot', values: ['weapon'], negated: true },
                ],
            ],
        ]);
        expect(ops[0].onConflict).toBe('loadout_id,slot');
    });

    it('clears a loadout saved without any gear', async () => {
        const { ops, view } = await mount();
        await act(() => view.result.current.updateLoadout('l1', { weapon: undefined }));

        expect(ops.map((op) => [op.kind, op.filters])).toEqual([
            ['delete', [{ column: 'loadout_id', values: ['l1'] }]],
        ]);
    });

    it('adds the new rows of a team before it deletes the replaced ones', async () => {
        const { ops, view } = await mount();
        await act(() => view.result.current.updateTeamLoadout('t1', team));

        const writes = ops.filter((op) => op.kind !== 'select');
        expect(writes.map((op) => `${op.kind} ${op.table}`)).toEqual([
            'upsert team_loadout_ships',
            'insert team_loadout_equipment',
            'delete team_loadout_equipment',
            'delete team_loadout_ships',
        ]);
        expect(writes[0].onConflict).toBe('team_loadout_id,position');
        // The stored w1 row is already right, so only w2 is new and only the empty hull goes.
        expect(rowsFor(ops, 'team_loadout_equipment').map((r) => r.gear_id)).toEqual(['w2']);
        expect(writes[2].filters?.map((f) => f.values[0])).toEqual(['t1', 's1', 'hull', null]);
        expect(writes[3].filters?.at(-1)).toEqual({
            column: 'position',
            values: ['0', '1'],
            negated: true,
        });
    });

    it('deletes nothing when writing the new gear is refused', async () => {
        const { ops, view } = await mount((op) => op.kind === 'upsert' || op.kind === 'insert');
        await act(async () => {
            await expect(view.result.current.updateLoadout('l1', half)).rejects.toBeTruthy();
            await expect(view.result.current.updateTeamLoadout('t1', team)).rejects.toBeTruthy();
        });

        expect(ops.map((op) => op.kind)).not.toContain('delete');
        expect(notify).toHaveBeenCalledWith('error', 'Failed to update loadout');
        expect(notify).toHaveBeenCalledWith('error', 'Failed to update team loadout');
    });

    it('tells the player about duplicate gear', async () => {
        const { view } = await mount();
        const twice = [
            { position: 1, shipId: 's1', equipment: { weapon: 'w1' } },
            { position: 2, shipId: 's2', equipment: { weapon: 'w1' } },
        ];
        await act(async () => {
            await expect(view.result.current.updateTeamLoadout('t1', twice)).rejects.toThrow();
        });
        expect(notify).toHaveBeenCalledWith('error', expect.stringContaining('Duplicate'));
    });
});
