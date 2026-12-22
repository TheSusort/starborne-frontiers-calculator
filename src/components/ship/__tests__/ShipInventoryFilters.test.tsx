// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GEAR_SLOT_ORDER, IMPLANT_SLOT_ORDER } from '../../../constants/gearTypes';
import type { Ship } from '../../../types/ship';

const gear = vi.hoisted(() => ({ loading: false, inventory: [] as { id: string }[] }));
vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ ...gear, getGearPiece: () => undefined }),
}));
vi.mock('../../../hooks/useLoadouts', () => ({
    useLoadouts: () => ({ loadouts: [], addLoadout: vi.fn() }),
}));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: vi.fn() }),
}));
vi.mock('../../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ getEngineeringStatsForShipType: () => undefined }),
}));
vi.mock('../../../contexts/AuthProvider', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../ShipComparisonPanel', () => ({ ShipComparisonPanel: () => null }));
vi.mock('../ShipCard', () => ({
    ShipCard: ({ ship }: { ship: Ship }) => <div data-testid="ship">{ship.name}</div>,
}));
// Sidebar imports /favicon.ico?url, which the test environment cannot load.
vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));

import { ShipInventory } from '../ShipInventory';

const filled = (slots: string[], empty?: string) =>
    Object.fromEntries(slots.map((slot) => [slot, slot === empty ? undefined : `id-${slot}`]));

const ship = (name: string, emptyGear?: string, emptyImplant?: string) =>
    ({
        id: name,
        name,
        rarity: 'legendary',
        faction: 'TERRAN_COMBINE',
        type: 'ATTACKER',
        baseStats: {},
        refits: [],
        equipment: filled(GEAR_SLOT_ORDER, emptyGear),
        implants: filled(IMPLANT_SLOT_ORDER, emptyImplant),
    }) as unknown as Ship;

const ships = [ship('Full'), ship('No hull', 'hull'), ship('No major', undefined, 'implant_major')];
const deletedHull = ship('Deleted hull');
deletedHull.equipment.hull = 'id-deleted';
const shown = () => screen.queryAllByTestId('ship').map((el) => el.textContent);
const count = () => screen.getByTestId('ship-count').parentElement?.textContent;
const noop = vi.fn();
const inventoryOf = (fleet: Ship[]) => (
    <ShipInventory
        ships={fleet}
        onRemove={noop}
        onEdit={noop}
        onEquipGear={noop}
        onRemoveGear={noop}
        onLockEquipment={noop}
        onUnequipAll={noop}
        availableGear={[]}
    />
);
const filterBy = (label: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Filters and sorting' }));
    fireEvent.click(screen.getByLabelText(label));
};

describe('ShipInventory filters', () => {
    beforeEach(() => {
        localStorage.clear();
        window.scrollTo = vi.fn();
        gear.loading = false;
        gear.inventory = [...GEAR_SLOT_ORDER, ...IMPLANT_SLOT_ORDER].map((slot) => ({
            id: `id-${slot}`,
        }));
    });

    it.each([
        ['Empty gear slot', 'No hull'],
        ['Empty implant slot', 'No major'],
    ])('"%s" keeps only ships with one, and counts them against the fleet', (label, name) => {
        render(inventoryOf(ships));
        expect(count()).toBe('3 ships');
        filterBy(label);
        expect(shown()).toEqual([name]);
        expect(count()).toBe('1 of 3 ships');
    });

    it('counts a slot holding a deleted piece as empty', () => {
        render(inventoryOf([...ships, deletedHull]));
        filterBy('Empty gear slot');
        expect(shown().sort()).toEqual(['Deleted hull', 'No hull']);
    });

    it.each([
        ['is loading', true, [{ id: 'id-first-batch' }]],
        ['has not loaded', false, []],
    ])('goes by the ids alone while the gear %s', (_, loading, inventory) => {
        Object.assign(gear, { loading, inventory });
        render(inventoryOf([...ships, deletedHull]));
        filterBy('Empty gear slot');
        expect(shown()).toEqual(['No hull']);
    });

    it('shows the last page left when the list shrinks below the open one', () => {
        const fleet = Array.from({ length: 49 }, (_, i) => ship(`Ship ${i}`, 'hull'));
        const { rerender } = render(inventoryOf(fleet));
        filterBy('Empty gear slot');
        fireEvent.click(screen.getByRole('button', { name: '2' }));
        expect(shown()).toHaveLength(1);

        const [last] = shown();
        rerender(inventoryOf(fleet.map((s) => (s.name === last ? ship(s.name) : s))));
        expect(shown()).toHaveLength(48);
    });
});
