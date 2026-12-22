// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TeamLoadoutCard } from '../TeamLoadoutCard';
import type { Ship } from '../../../types/ship';
import type { GearPiece } from '../../../types/gear';

const { equip, notify } = vi.hoisted(() => ({ equip: vi.fn(), notify: vi.fn() }));
vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ equipMultipleGear: equip }),
}));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: notify }),
}));
vi.mock('../LoadoutCard', () => ({ LoadoutCard: () => null }));

const ship = (id: string) => ({ id, name: id, equipment: {} }) as Ship;
const shipLoadouts = [
    { position: 1, shipId: 'a', equipment: { weapon: 'a-saved' } },
    { position: 2, shipId: 'b', equipment: { weapon: 'b-saved' } },
];

const equipTeam = async (ships: Ship[]) => {
    render(
        <TeamLoadoutCard
            teamLoadout={{ id: 't', name: 'Team', createdAt: 1, shipLoadouts }}
            ships={ships}
            availableGear={[]}
            getGearPiece={(id) => ({ id }) as GearPiece}
            onUpdate={vi.fn()}
            onEdit={vi.fn()}
            onDelete={vi.fn()}
        />
    );
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Equip team loadout' }));
    });
};

beforeEach(() => {
    equip.mockReset();
    notify.mockReset();
});

describe('equipping a team loadout', () => {
    it('moves no gear for a ship that is gone', async () => {
        await equipTeam([ship('b')]);
        expect(equip.mock.calls).toEqual([['b', [{ slot: 'weapon', gearId: 'b-saved' }]]]);
        expect(screen.getByText(/1 ship is no longer in your\s+fleet/)).toBeTruthy();
    });

    it('claims no success when equipping fails', async () => {
        equip.mockRejectedValue(new Error('down'));
        await equipTeam([ship('a'), ship('b')]);
        expect(equip).toHaveBeenCalledTimes(1);
        expect(notify).not.toHaveBeenCalledWith('success', expect.anything());
    });
});
