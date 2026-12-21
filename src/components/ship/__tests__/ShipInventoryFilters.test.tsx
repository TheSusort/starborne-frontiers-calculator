// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GEAR_SLOT_ORDER, IMPLANT_SLOT_ORDER } from '../../../constants/gearTypes';
import type { Ship } from '../../../types/ship';

vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ getGearPiece: () => undefined }),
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
const shown = () => screen.queryAllByTestId('ship').map((el) => el.textContent);
const count = () => screen.getByTestId('ship-count').parentElement?.textContent;

describe('ShipInventory filters', () => {
    beforeEach(() => {
        localStorage.clear();
        window.scrollTo = vi.fn();
        const noop = vi.fn();
        render(
            <ShipInventory
                ships={ships}
                onRemove={noop}
                onEdit={noop}
                onEquipGear={noop}
                onRemoveGear={noop}
                onLockEquipment={noop}
                onUnequipAll={noop}
                availableGear={[]}
            />
        );
    });

    it.each([
        ['Empty gear slot', 'No hull'],
        ['Empty implant slot', 'No major'],
    ])('"%s" keeps only ships with one, and counts them against the fleet', (label, name) => {
        expect(count()).toBe('3 ships');
        fireEvent.click(screen.getByRole('button', { name: 'Filters and sorting' }));
        fireEvent.click(screen.getByLabelText(label));
        expect(shown()).toEqual([name]);
        expect(count()).toBe('1 of 3 ships');
    });
});
