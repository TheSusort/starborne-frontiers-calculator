// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DamageDeconstructionPage from '../DamageDeconstructionPage';

// The crown's count-up is animation timing; the tests read the value it settles on.
vi.mock('../../../hooks/useCountUp', () => ({ useCountUp: (value: number) => value }));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ ships: [], getShipById: () => undefined }),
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

const renderPage = () =>
    render(
        <MemoryRouter>
            <DamageDeconstructionPage />
        </MemoryRouter>
    );

const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(cleanup);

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
