// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { GearPiece } from '../../../types/gear';

const state = vi.hoisted(() => ({
    gearToShipMap: new Map<string, string>(),
    shipsLoading: false,
    loadoutsLoading: false,
    shipsError: null as string | null,
    loadFailed: false,
    loadouts: [] as unknown[],
    teamLoadouts: [] as unknown[],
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

import { GearCleanupTab } from '../GearCleanupTab';

/** Pieces of one kind that differ only in crit, so each one beats those with a lower number. */
const piece = (crit: number, overrides: Partial<GearPiece> = {}): GearPiece => ({
    id: `crit-${crit}`,
    slot: 'sensor',
    level: 0,
    stars: 6,
    rarity: 'legendary',
    mainStat: { name: 'attack', value: 10, type: 'percentage' },
    subStats: [{ name: 'crit', value: crit, type: 'percentage' }],
    setBonus: 'ATTACK',
    ...overrides,
});

const show = (inventory: GearPiece[], keep = '1') => {
    render(<GearCleanupTab inventory={inventory} />);
    fireEvent.click(screen.getByRole('button', { name: keep }));
};
const status = () => screen.getByRole('status').textContent;

describe('GearCleanupTab', () => {
    beforeEach(() => {
        state.gearToShipMap = new Map();
        state.shipsLoading = false;
        state.loadoutsLoading = false;
        state.shipsError = null;
        state.loadFailed = false;
        state.loadouts = [];
        state.teamLoadouts = [];
    });

    it('lists a beaten piece next to the best piece that beats it', () => {
        show([piece(3), piece(9), piece(6)]);
        expect(status()).toBe('2 of 3 spare pieces can go');
        const rows = screen.getAllByRole('row', { name: /crit/i }).map((row) => row.textContent);
        expect(rows).toEqual(['Crit Rate3%9%', 'Crit Rate6%9%']);
    });

    it('lists fewer pieces when more better ones should be kept', () => {
        show([piece(3), piece(6), piece(9)], '2');
        expect(status()).toBe('1 of 3 spare pieces can go');
        fireEvent.click(screen.getByRole('button', { name: '3' }));
        expect(status()).toBe('0 of 3 spare pieces can go');
        expect(screen.getByText(/try keeping fewer/i)).toBeTruthy();
    });

    it.each<[string, () => GearPiece[]]>([
        [
            'equipped',
            () => {
                state.gearToShipMap = new Map([['crit-9', 'ship']]);
                return [piece(3), piece(9)];
            },
        ],
        ['calibrated', () => [piece(3), piece(9, { calibration: { shipId: 'ship' } })]],
        [
            'in a loadout',
            () => {
                state.loadouts = [{ equipment: { sensor: 'crit-9' } }];
                return [piece(3), piece(9)];
            },
        ],
        [
            'in a team loadout',
            () => {
                state.teamLoadouts = [{ shipLoadouts: [{ equipment: { sensor: 'crit-9' } }] }];
                return [piece(3), piece(9)];
            },
        ],
    ])('does not count a piece that is %s, as better or as spare', (_, setUp) => {
        show(setUp());
        expect(status()).toBe('0 of 1 spare pieces can go');
    });

    it.each(['shipsLoading', 'loadoutsLoading'] as const)('lists nothing during %s', (flag) => {
        state[flag] = true;
        render(<GearCleanupTab inventory={[piece(3), piece(9), piece(6)]} />);
        expect(screen.queryByRole('status')).toBeNull();
        expect(screen.queryByRole('row')).toBeNull();
    });

    it.each<[string, () => void]>([
        ['ships', () => void (state.shipsError = 'offline')],
        ['loadouts', () => void (state.loadFailed = true)],
    ])('lists nothing when the %s could not be read', (_, fail) => {
        fail();
        render(<GearCleanupTab inventory={[piece(3), piece(9), piece(6)]} />);
        expect(screen.queryByRole('row')).toBeNull();
        expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy();
    });

    it('drops a slot filter that has no pieces left', () => {
        const hull = { slot: 'hull' };
        show([piece(3), piece(9), piece(4, hull), piece(5, hull), piece(8, hull)]);
        fireEvent.click(screen.getByText('All slots'));
        fireEvent.click(screen.getByText('Sensors (1)'));
        expect(status()).toBe('1 of 5 spare pieces can go');
        fireEvent.click(screen.getByRole('button', { name: '2' }));
        expect(screen.getByRole('heading').textContent).toMatch(/Hull$/);
        expect(screen.getByText('All slots')).toBeTruthy();
    });

    it('filters by slot', () => {
        const hull = { slot: 'hull' };
        show([piece(3), piece(9), piece(4, hull), piece(5, hull), piece(8, hull)]);
        expect(status()).toBe('3 of 5 spare pieces can go');
        fireEvent.click(screen.getByText('All slots'));
        fireEvent.click(screen.getByText('Hull (2)'));
        expect(status()).toBe('2 of 5 spare pieces can go');
    });
});
