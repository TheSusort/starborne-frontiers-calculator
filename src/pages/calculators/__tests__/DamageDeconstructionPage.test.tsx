// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import DamageDeconstructionPage from '../DamageDeconstructionPage';

// The crown's count-up is animation timing; the tests read the value it settles on.
vi.mock('../../../hooks/useCountUp', () => ({ useCountUp: (value: number) => value }));
// recharts' ResponsiveContainer needs it; jsdom has no layout, so the chart draws nothing.
vi.stubGlobal(
    'ResizeObserver',
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    }
);
const fleet = vi.hoisted((): { ship: unknown } => ({ ship: undefined }));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ ships: [], getShipById: () => fleet.ship }),
}));
vi.mock('../../../hooks/useThemeColors', () => ({
    useThemeColors: () => ({
        gridStroke: '#000',
        text: '#fff',
        textSecondary: '#999',
        primary: '#f80',
        bg: '#111',
    }),
}));
vi.mock('../../../hooks/useShipsData', () => ({
    useShipsData: () => ({ ships: [], loading: false, error: null }),
}));
vi.mock('../../../utils/ship/statsCalculator', () => ({
    calculateTotalStats: () => ({ final: { attack: 1, critDamage: 1, defence: 7000.4 } }),
}));
vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ getGearPiece: () => undefined }),
}));
vi.mock('../../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ getEngineeringStatsForShipType: () => undefined }),
}));
// Sidebar imports /favicon.ico?url, which Vitest cannot resolve.
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/seo/Seo', () => ({ default: () => null }));

const LocationProbe = () => <div data-testid="search">{useLocation().search}</div>;

const renderPage = (url = '/') =>
    render(
        <MemoryRouter initialEntries={[url]}>
            <DamageDeconstructionPage />
            <LocationProbe />
        </MemoryRouter>
    );

const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
    cleanup();
    fleet.ship = undefined;
});

describe('DamageDeconstructionPage crown', () => {
    it('asks for attack and skill % first, even with an observed hit typed', () => {
        renderPage();
        type('Observed hit', '99999');
        expect(screen.getByTestId('deconstruction-prompt').textContent).toBe(
            'Fill in attack and skill %'
        );
        expect(screen.queryByTestId('deconstruction-error')).toBeNull();
    });

    it('asks for the observed hit once the attack is filled in', () => {
        renderPage();
        type('Attack', '8000');
        type('Skill %', '150');
        expect(screen.getByTestId('deconstruction-prompt').textContent).toBe(
            'Enter the damage you saw'
        );
        expect(screen.getByText('Building the hit')).toBeTruthy();
    });

    it('shows the estimated defence live, with no calculate button', async () => {
        renderPage();
        type('Attack', '8000');
        type('Skill %', '150');
        type('Observed hit', '6000');
        expect(screen.queryByRole('button', { name: /calculate/i })).toBeNull();
        // 12,000 undefended, 50% reduction: defence equals the curve constant (3,500).
        await waitFor(() =>
            expect(screen.getByTestId('deconstruction-crown-value').textContent).toBe('3,500')
        );
        expect(screen.getAllByText('50.00%')).toHaveLength(2);
        expect(screen.queryByText('Unbuffed reduction')).toBeNull();
    });

    it('shows the unbuffed reduction only when pen is set', () => {
        renderPage();
        type('Attack', '8000');
        type('Skill %', '150');
        type('Observed hit', '6000');
        type('Defence pen %', '20');
        expect(screen.getByText('Unbuffed reduction')).toBeTruthy();
    });

    it('replaces the crown with an error, and says how far over, when the hit is too high', () => {
        renderPage();
        type('Attack', '8000');
        type('Skill %', '150');
        type('Observed hit', '15000');
        expect(screen.queryByTestId('deconstruction-crown-value')).toBeNull();
        const error = screen.getByTestId('deconstruction-error');
        expect(error.textContent).toContain("can't be explained by defence");
        expect(error.textContent).toContain('3,000');
        expect(screen.getByText('Building the hit')).toBeTruthy();
    });

    it('replaces the crown with a message when pen leaves nothing to invert', () => {
        renderPage();
        type('Attack', '8000');
        type('Skill %', '150');
        type('Observed hit', '6000');
        type('Defence pen %', '100');
        expect(screen.queryByTestId('deconstruction-crown-value')).toBeNull();
        const error = screen.getByTestId('deconstruction-error');
        expect(error.textContent).toContain('Defence pen must be below 100%');
        expect(screen.getByText('Building the hit')).toBeTruthy();
    });
});

describe('DamageDeconstructionPage defender mode', () => {
    const toDefender = () => fireEvent.click(screen.getByRole('button', { name: 'Defender' }));

    it('switches to the defender sidebar and writes the mode to the URL', () => {
        renderPage();
        expect(screen.queryByLabelText('Non-crit hit (same skill)')).toBeNull();
        toDefender();
        expect(screen.getByLabelText('Non-crit hit (same skill)')).toBeTruthy();
        expect(screen.getByTestId('search').textContent).toBe('?mode=defender');
        fireEvent.click(screen.getByRole('button', { name: 'Attacker' }));
        expect(screen.getByLabelText('Attack')).toBeTruthy();
        expect(screen.getByTestId('search').textContent).toBe('');
    });

    it('keeps each mode form when switching', () => {
        renderPage();
        type('Attack', '8000');
        toDefender();
        type('Defence', '3500');
        fireEvent.click(screen.getByRole('button', { name: 'Attacker' }));
        expect(screen.getByLabelText<HTMLInputElement>('Attack').value).toBe('8000');
        toDefender();
        expect(screen.getByLabelText<HTMLInputElement>('Defence').value).toBe('3500');
    });

    it('opens in defender mode from the URL and asks for the skill % first', () => {
        renderPage('/?mode=defender');
        expect(screen.getByTestId('deconstruction-prompt').textContent).toBe('Fill in the skill %');
    });

    it('shows attack times crit multiplier for a lone crit, with a crit damage slider', () => {
        renderPage('/?mode=defender');
        type('Defence', '3500');
        type('Skill %', '100');
        type('Observed hit', '6000');
        // 50% reduction: 12,000 undefended, all of it attack x crit multiplier.
        expect(screen.getByTestId('deconstruction-crown-value').textContent).toBe('12,000');
        // The crown caption and the last solve card.
        expect(screen.getAllByText('Attack × crit multiplier')).toHaveLength(2);
        expect(screen.getByTestId('tradeoff-readout').textContent).toBe(
            'At 4,800 attack → 150% crit damage'
        );
        fireEvent.change(screen.getByRole('slider', { name: 'Crit damage' }), {
            target: { value: '100' },
        });
        expect(screen.getByTestId('tradeoff-readout').textContent).toBe(
            'At 6,000 attack → 100% crit damage'
        );
    });

    it('solves attack and crit damage from a crit and a non-crit, and snaps the slider', () => {
        renderPage('/?mode=defender');
        type('Defence', '3500');
        type('Skill %', '100');
        type('Observed hit', '6000');
        type('Non-crit hit (same skill)', '3000');
        expect(screen.getByTestId('deconstruction-crown-value').textContent).toBe('6,000');
        expect(screen.getByText('100.0%')).toBeTruthy();
        expect(screen.getByTestId('tradeoff-readout').textContent).toBe(
            'At 6,000 attack → 100% crit damage'
        );
    });

    it('rejects a non-crit hit that is not below the crit', () => {
        renderPage('/?mode=defender');
        type('Skill %', '100');
        type('Observed hit', '3000');
        type('Non-crit hit (same skill)', '3000');
        expect(screen.getByTestId('deconstruction-error').textContent).toContain(
            "can't be the same skill"
        );
    });

    it('fills your defence from ?shipId and keeps the mode when the id is cleared', async () => {
        fleet.ship = { id: 'abc', baseStats: {}, equipment: {}, refits: [], implants: {} };
        renderPage('/?mode=defender&shipId=abc');
        expect(screen.getByLabelText<HTMLInputElement>('Defence').value).toBe('7000');
        await waitFor(() =>
            expect(screen.getByTestId('search').textContent).toBe('?mode=defender')
        );
    });
});
