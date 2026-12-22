// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { GearPiece } from '../../../types/gear';

const state = vi.hoisted(() => ({
    inventory: [] as unknown[],
    inventoryLoading: false,
    syncing: false,
    inventoryFailed: false,
    gearToShipMap: new Map<string, string>(),
    shipsLoading: false,
    loadoutsLoading: false,
    shipsError: null as string | null,
    loadFailed: false,
    loadouts: [] as unknown[],
    teamLoadouts: [] as unknown[],
}));

vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({
        inventory: state.inventory,
        loading: state.inventoryLoading,
        syncing: state.syncing,
        loadFailed: state.inventoryFailed,
    }),
}));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({
        gearToShipMap: state.gearToShipMap,
        loading: state.shipsLoading,
        error: state.shipsError,
    }),
}));
vi.mock('../../../hooks/useLoadouts', () => ({
    useLoadouts: () => ({
        loadouts: state.loadouts,
        teamLoadouts: state.teamLoadouts,
        loading: state.loadoutsLoading,
        loadFailed: state.loadFailed,
    }),
}));
// Sidebar imports /favicon.ico?url, which the test environment cannot load.
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));

import { SellFiltersTab } from '../SellFiltersTab';

/** Uncommon gear gains no substats, so it stays worse than the strong pieces for every role. */
const weapon = (id: string, overrides: Partial<GearPiece> = {}): GearPiece => ({
    id,
    slot: 'weapon',
    level: 0,
    stars: 4,
    rarity: 'uncommon',
    mainStat: { name: 'attack', value: 50, type: 'flat' },
    subStats: [
        { name: 'attack', value: 4, type: 'percentage' },
        { name: 'hp', value: 4, type: 'percentage' },
        { name: 'speed', value: 3, type: 'flat' },
    ],
    setBonus: 'ATTACK',
    ...overrides,
});
const weak = (count: number) => Array.from({ length: count }, (_, i) => weapon(`weak-${i}`));
const strong = Array.from({ length: 10 }, (_, i) =>
    weapon(`strong-${i}`, {
        stars: 6,
        rarity: 'legendary',
        subStats: [
            { name: 'attack', value: 7, type: 'percentage' },
            { name: 'hp', value: 7, type: 'percentage' },
            { name: 'defence', value: 7, type: 'percentage' },
            { name: 'speed', value: 5, type: 'flat' },
        ],
    })
);

const renderTab = (inventory: GearPiece[]) => {
    state.inventory = inventory;
    render(<SellFiltersTab />);
};
const status = () => screen.getByRole('status').textContent;

describe('SellFiltersTab', () => {
    beforeEach(() => {
        state.inventoryLoading = false;
        state.syncing = false;
        state.inventoryFailed = false;
        state.gearToShipMap = new Map();
        state.shipsLoading = false;
        state.loadoutsLoading = false;
        state.shipsError = null;
        state.loadFailed = false;
        state.loadouts = [];
        state.teamLoadouts = [];
    });

    it('lists the choices to pick and what the filter sells', () => {
        renderTab([...weak(100), ...strong]);
        // Every weapon is of one set, so the ten strong ones cover each rule for what to keep.
        expect(status()).toBe('100 of 110 pieces of spare gear can go, for 315,000 credits');
        expect(screen.getAllByRole('heading', { name: /^Filter/ })).toHaveLength(1);
        const picks = screen.getAllByRole('definition').map((dd) => dd.textContent);
        expect(picks).toHaveLength(6);
        expect(picks.filter((text) => text !== 'Leave empty')).toHaveLength(1);
        expect(picks.some((text) => text === '4 stars' || text === 'Uncommon')).toBe(true);
    });

    it('sells less when more pieces should be kept', () => {
        // Six strong pieces are enough to keep five, but not ten.
        renderTab([...weak(15), ...strong.slice(0, 6)]);
        expect(status()).toMatch(/^0 of 21 pieces/);
        fireEvent.click(screen.getByRole('button', { name: '5' }));
        expect(status()).toMatch(/^15 of 21 pieces/);
    });

    it.each<[string, () => GearPiece[]]>([
        [
            'in a loadout',
            () => {
                state.loadouts = [{ equipment: { weapon: 'weak-0' } }];
                return weak(100);
            },
        ],
        [
            'in a team loadout',
            () => {
                state.teamLoadouts = [{ shipLoadouts: [{ equipment: { weapon: 'weak-0' } }] }];
                return weak(100);
            },
        ],
        [
            'calibrated',
            () => [weapon('weak-0', { calibration: { shipId: 'ship' } }), ...weak(100).slice(1)],
        ],
    ])('sells nothing that would take a piece %s with it', (_, setUp) => {
        renderTab([...setUp(), ...strong]);
        expect(status()).toMatch(/^0 of 110 pieces/);
        expect(screen.getByText(/try keeping fewer/i)).toBeTruthy();
        fireEvent.click(screen.getByLabelText('Allow up to 2% good pieces'));
        expect(status()).toMatch(/^0 of 110 pieces/);
    });

    it('leaves equipped gear out, since it is hidden in the game', () => {
        state.gearToShipMap = new Map([['weak-0', 'ship']]);
        renderTab([...weak(100), ...strong]);
        expect(status()).toMatch(/^99 of 109 pieces/);
    });

    it('lists the good pieces a filter catches when a few are allowed', () => {
        // Nine strong pieces leave the tenth place to a weak one.
        renderTab([...weak(100), ...strong.slice(0, 9)]);
        expect(status()).toMatch(/^0 of 109 pieces/);
        fireEvent.click(screen.getByLabelText('Allow up to 2% good pieces'));
        expect(status()).toMatch(/^100 of 109 pieces/);
        expect(screen.getByText(/includes 1 piece worth keeping/i)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Show pieces' }));
        expect(screen.getByText('Attack Weapon, 4 stars, Uncommon')).toBeTruthy();
        expect(screen.getByText('Attack 50, Attack 4%, HP 4%, Speed 3')).toBeTruthy();
    });

    it('clears the ticks when the filters change', () => {
        renderTab([...weak(100), ...strong]);
        const tick = () => screen.getByLabelText<HTMLInputElement>('Done');
        fireEvent.click(tick());
        expect(tick().checked).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: '5' }));
        expect(tick().checked).toBe(false);
    });

    it.each(['inventoryLoading', 'syncing', 'shipsLoading', 'loadoutsLoading'] as const)(
        'lists nothing during %s',
        (flag) => {
            state[flag] = true;
            renderTab([...weak(100), ...strong]);
            expect(screen.queryByRole('status')).toBeNull();
            expect(screen.queryByRole('heading')).toBeNull();
        }
    );

    it.each<[string, () => void]>([
        ['gear', () => void (state.inventoryFailed = true)],
        ['ships', () => void (state.shipsError = 'offline')],
        ['loadouts', () => void (state.loadFailed = true)],
    ])('lists nothing when the %s could not be read', (_, fail) => {
        fail();
        renderTab([...weak(100), ...strong]);
        expect(screen.queryByRole('heading')).toBeNull();
        expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy();
    });
});
