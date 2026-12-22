// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ShipCard } from '../ShipCard';
import type { GearPiece } from '../../../types/gear';
import type { Ship } from '../../../types/ship';

vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ getGearPiece: () => undefined }),
}));
vi.mock('../../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ getEngineeringStatsForShipType: () => undefined }),
}));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: vi.fn() }),
}));
vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../gear/GearSlot', () => ({
    GearSlot: ({ slotKey, onSelect }: { slotKey: string; onSelect: (s: string) => void }) => (
        <button onClick={() => onSelect(slotKey)}>slot {slotKey}</button>
    ),
}));
vi.mock('../../gear/GearInventory', () => ({
    GearInventory: ({
        inventory,
        onEquip,
    }: {
        inventory: GearPiece[];
        onEquip: (gear: GearPiece) => void;
    }) => (
        <>
            {inventory.map((gear) => (
                <button key={gear.id} onClick={() => onEquip(gear)}>
                    pick {gear.id}
                </button>
            ))}
        </>
    ),
}));

const ship = (id: string, equipment: Ship['equipment'] = {}): Ship =>
    ({
        id,
        name: id,
        rarity: 'legendary',
        faction: 'ATLAS_SYNDICATE',
        type: 'ATTACKER',
        affinity: 'thermal',
        baseStats: { hp: 1000, attack: 100, crit: 10 },
        equipment,
        implants: {},
        refits: [],
    }) as unknown as Ship;

/** No `shipId`: cloud-loaded pieces carry none. */
const weapon = (id: string): GearPiece => ({
    id,
    slot: 'weapon',
    level: 0,
    stars: 5,
    rarity: 'epic',
    mainStat: { name: 'attack', value: 100, type: 'flat' },
    subStats: [],
    setBonus: 'ATTACK',
});

const target = ship('Target');
const wearer = ship('Wearer', { weapon: 'worn' });
/** A stored ship can lack both maps. */
const bare = { ...ship('Bare'), equipment: undefined, implants: undefined } as unknown as Ship;

const pick = (gearId: string) => {
    const onEquipGear = vi.fn();
    render(
        <MemoryRouter>
            <ShipCard
                ship={target}
                allShips={[bare, target, wearer]}
                hoveredGear={null}
                availableGear={[weapon('worn'), weapon('free')]}
                getGearPiece={() => undefined}
                onHoverGear={() => {}}
                onEquipGear={onEquipGear}
                onRemoveGear={() => {}}
                onUnequipAll={() => {}}
            />
        </MemoryRouter>
    );
    fireEvent.click(screen.getByText('slot weapon'));
    fireEvent.click(screen.getByText(`pick ${gearId}`));
    return onEquipGear;
};

describe('ShipCard equipping a piece another ship wears', () => {
    beforeEach(() => vi.clearAllMocks());

    it('asks before taking the piece, naming the ship that wears it', () => {
        const onEquipGear = pick('worn');
        expect(onEquipGear).not.toHaveBeenCalled();
        expect(screen.getByText(/This Weapon is currently equipped on Wearer/)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Move' }));
        expect(onEquipGear).toHaveBeenCalledWith('Target', 'weapon', 'worn');
    });

    it('equips a free piece straight away', () => {
        expect(pick('free')).toHaveBeenCalledWith('Target', 'weapon', 'free');
    });
});
