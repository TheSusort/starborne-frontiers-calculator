// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { ShipDetailsPage } from '../ShipDetailsPage';
import { GearPage } from '../GearPage';
import type { GearPiece } from '../../../types/gear';
import type { Ship } from '../../../types/ship';

const ship = {
    id: 'ship-1',
    name: 'Aegis',
    rarity: 'legendary',
    faction: 'ATLAS_SYNDICATE',
    type: 'ATTACKER',
    affinity: 'thermal',
    baseStats: { hp: 1000, attack: 100, crit: 10 },
    equipment: { weapon: 'worn' },
    implants: {},
    refits: [],
} as unknown as Ship;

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

const { calls, ctx, inv } = vi.hoisted(() => {
    const calls: string[] = [];
    const record = (name: string) =>
        vi.fn((...args: unknown[]) => {
            calls.push([name, ...args.filter((a) => typeof a === 'string')].join(' '));
            return Promise.resolve();
        });
    return {
        calls,
        ctx: {
            updateShip: record('updateShip'),
            deleteShip: record('deleteShip'),
            equipGear: record('equipGear'),
            removeGear: record('removeGear'),
            equipImplant: record('equipImplant'),
            removeImplant: record('removeImplant'),
            unequipAllEquipment: record('unequipAllEquipment'),
            toggleEquipmentLock: record('toggleEquipmentLock'),
        },
        inv: { deleteGearPiece: record('deleteGearPiece') },
    };
});

vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({
        ...ctx,
        ships: [ship, { ...ship, id: 'ship-2', name: 'Bastion' }],
        loading: false,
        fleetLoaded: true,
        getShipFromGearId: (id: string) => (id === 'worn' ? ship : undefined),
    }),
}));
vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({
        ...inv,
        inventory: [piece('worn'), piece('free')],
        loading: false,
        getGearPiece: () => undefined,
    }),
}));
vi.mock('../../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ getEngineeringStatsForShipType: () => undefined }),
}));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: vi.fn() }),
}));
vi.mock('../../../hooks/useLoadouts', () => ({
    useLoadouts: () => ({ loadouts: [], addLoadout: vi.fn() }),
}));
vi.mock('../../../contexts/TutorialContext', () => ({
    useTutorial: () => ({ startGroup: vi.fn(), hasCompletedGroup: () => true }),
}));
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/ship/ShipForm', () => ({
    ShipForm: ({ editingShip }: { editingShip?: Ship }) => <p>editing {editingShip?.name}</p>,
}));
vi.mock('../../../components/ship/ShipShowcase', () => ({ ShipShowcase: () => null }));
vi.mock('../../../components/ship/ShipSkills', () => ({ ShipSkills: () => null }));
vi.mock('../../../components/stats/StatDistributionChart', () => ({
    StatDistributionChart: () => null,
}));
vi.mock('../../../components/ship/ShipCard', () => ({
    ShipCard: (props: {
        onEquipGear: (shipId: string, slot: string, gearId: string) => void;
        onRemoveGear: (shipId: string, slot: string) => void;
        onRemove: (id: string) => void;
        onEdit: () => void;
    }) => (
        <>
            <button onClick={props.onEdit}>edit</button>
            <button onClick={() => props.onEquipGear('ship-1', 'weapon', 'free')}>equip</button>
            <button onClick={() => props.onRemoveGear('ship-1', 'weapon')}>unequip</button>
            <button onClick={() => props.onRemove('ship-1')}>remove ship</button>
        </>
    ),
}));
vi.mock('../../../components/gear/GearInventory', () => ({
    GearInventory: ({ onRemove }: { onRemove: (id: string) => void }) => (
        <>
            <button onClick={() => onRemove('worn')}>delete worn</button>
            <button onClick={() => onRemove('free')}>delete free</button>
        </>
    ),
}));
vi.mock('../../../components/gear/GearPieceForm', () => ({ GearPieceForm: () => null }));
vi.mock('../../../components/gear/CalibrationModal', () => ({ CalibrationModal: () => null }));

const mount = (page: React.ReactNode) =>
    render(
        <HelmetProvider>
            <MemoryRouter initialEntries={['/ships/ship-1']}>
                <Link to="/ships/ship-2">next ship</Link>
                <Routes>
                    <Route path="/ships/:shipId" element={page} />
                    <Route path="/ships" element={<p>ship list</p>} />
                </Routes>
            </MemoryRouter>
        </HelmetProvider>
    );

beforeEach(() => {
    calls.length = 0;
});

describe('ShipDetailsPage', () => {
    // `updateShip` writes the ship row, its stats, implants and refits, never its equipment.
    it('equips and unequips through the writers that store equipment', () => {
        mount(<ShipDetailsPage />);
        fireEvent.click(screen.getByText('equip'));
        fireEvent.click(screen.getByText('unequip'));
        expect(calls).toEqual(['equipGear ship-1 weapon free', 'removeGear ship-1 weapon']);
        expect(ship.equipment).toEqual({ weapon: 'worn' });
    });

    it('drops the open edit form when the page moves to another ship', () => {
        window.scrollTo = vi.fn();
        mount(<ShipDetailsPage />);
        fireEvent.click(screen.getByText('edit'));
        expect(screen.getByText('editing Aegis')).toBeTruthy();
        fireEvent.click(screen.getByText('next ship'));
        expect(screen.getByText('Bastion Details')).toBeTruthy();
        expect(screen.queryByText('editing Aegis')).toBeNull();
    });

    it('asks before deleting the ship', async () => {
        mount(<ShipDetailsPage />);
        fireEvent.click(screen.getByText('remove ship'));
        expect(calls).toEqual([]);
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() => expect(screen.getByText('ship list')).toBeTruthy());
        expect(calls).toEqual(['unequipAllEquipment ship-1', 'deleteShip ship-1']);
    });
});

describe('GearPage deleting a piece', () => {
    it('warns about an equipped piece and empties the slot before the delete', async () => {
        mount(<GearPage />);
        fireEvent.click(screen.getByText('delete worn'));
        expect(screen.getByText(/currently equipped/)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() => expect(calls).toHaveLength(2));
        expect(calls).toEqual(['removeGear ship-1 weapon', 'deleteGearPiece worn']);
    });

    it('gives the piece back to its ship when the delete is refused', async () => {
        inv.deleteGearPiece.mockImplementationOnce(() => Promise.reject(new Error('in a loadout')));
        mount(<GearPage />);
        fireEvent.click(screen.getByText('delete worn'));
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() =>
            expect(calls).toEqual(['removeGear ship-1 weapon', 'equipGear ship-1 weapon worn'])
        );
    });

    it('deletes a free piece without touching any ship', async () => {
        mount(<GearPage />);
        fireEvent.click(screen.getByText('delete free'));
        expect(screen.queryByText(/currently equipped/)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() => expect(calls).toEqual(['deleteGearPiece free']));
    });
});
