// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ShipForm } from '../ShipForm';
import type { Ship } from '../../../types/ship';

vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: vi.fn() }),
}));
vi.mock('../../../hooks/useShipsData', () => ({
    useShipsData: () => ({ fetchSingleShip: vi.fn() }),
}));

const ship = {
    id: 'ship-1',
    name: 'Aegis',
    faction: 'ATLAS_SYNDICATE',
    type: 'ATTACKER',
    rarity: 'legendary',
    baseStats: {},
    equipment: { weapon: 'worn' },
    implants: { implant_major: 'fitted' },
    refits: [{ id: 'r1', stats: [{ id: 's1', name: 'attack', value: 5, type: 'percentage' }] }],
} as unknown as Ship;

describe('ShipForm', () => {
    it('removing a refit does not submit the form', () => {
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        const onSubmit = vi.fn();
        render(<ShipForm editingShip={ship} onSubmit={onSubmit} />);
        fireEvent.click(screen.getByRole('button', { name: 'Delete refit' }));
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('leaves gear and implants out of a save of an existing ship', () => {
        const onSubmit = vi.fn<(saved: Ship) => void>();
        render(<ShipForm editingShip={ship} onSubmit={onSubmit} />);
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
        const [saved] = onSubmit.mock.calls[0];
        expect(saved).not.toHaveProperty('equipment');
        expect(saved).not.toHaveProperty('implants');
    });
});
