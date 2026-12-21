// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLoadouts } from '../useLoadouts';
import { fakeSupabase } from '../../__tests__/services/fakeSupabase';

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

const mount = async () => {
    const ops = fakeSupabase({
        team_loadouts: [{ id: 't1', team_loadout_ships: [], team_loadout_equipment: [] }],
        // Served to the insert's `single()`.
        loadouts: [{ id: 'l1', user_id: 'user-1', loadout_equipment: [] }],
    });
    const view = renderHook(() => useLoadouts());
    await act(async () => {});
    ops.length = 0;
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

        ops.length = 0;
        await act(async () => {
            await view.result.current.updateTeamLoadout('t1', team);
        });
        expect(rowsFor(ops, 'team_loadout_equipment').map((r) => r.gear_id)).toEqual(['w1', 'w2']);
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
