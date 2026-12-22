// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SpeedCalculatorPage from '../SpeedCalculatorPage';
import type { SelectedGameBuff } from '../../../types/calculator';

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
// Picking "Valk" selects a ship whose fitted speed is 120.
vi.mock('../../../utils/ship/statsCalculator', () => ({
    calculateTotalStats: () => ({ final: { speed: 120 } }),
}));
vi.mock('../../../components/ship/ShipSelector', () => ({
    ShipSelector: ({ onSelect }: { onSelect: (ship: unknown) => void }) => (
        <>
            <button onClick={() => onSelect({ id: 'valk', name: 'Valk', baseStats: {} })}>
                pick Valk
            </button>
            <button
                onClick={() =>
                    onSelect({
                        id: 'stalwart',
                        name: 'Stalwart',
                        baseStats: {},
                        chargeSkillText:
                            'This Unit grants <unit-skill>Legion Discipline II</unit-skill> to all allies for 1 turn.',
                        firstPassiveSkillText:
                            'When this Unit is directly damaged, it gains <unit-skill>Legion Discipline II</unit-skill> for 3 turns.',
                    })
                }
            >
                pick Stalwart
            </button>
        </>
    ),
}));
// Sidebar imports /favicon.ico?url, which Vitest cannot resolve.
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/seo/Seo', () => ({ default: () => null }));

const speedBuff = (id: string, speed: number): SelectedGameBuff => ({
    id,
    buffName: id,
    stacks: 1,
    parsedEffects: { speed },
    isStackable: false,
});

// The real picker is a large searchable list; a stub that adds fixed buffs is enough to drive
// the page's total modifier.
vi.mock('../../../components/calculator/GameBuffPicker', () => ({
    GameBuffPicker: ({
        value,
        onChange,
    }: {
        value: SelectedGameBuff[];
        onChange: (b: SelectedGameBuff[]) => void;
    }) => (
        <>
            <output data-testid="picked-buffs">{value.map((b) => b.buffName).join(', ')}</output>
            <button onClick={() => onChange([speedBuff('Haste', 35)])}>add +35</button>
            <button onClick={() => onChange([speedBuff('Stasis', -100)])}>add -100</button>
        </>
    ),
}));

const renderPage = () =>
    render(
        <MemoryRouter>
            <SpeedCalculatorPage />
        </MemoryRouter>
    );

const crown = () => screen.getByTestId('speed-crown-value').textContent;
const toBaseMode = () => fireEvent.click(screen.getByRole('button', { name: 'Base needed' }));
const setTarget = (label: 'Minimum' | 'Maximum', value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(cleanup);

describe('SpeedCalculatorPage crown', () => {
    it('shows the final speed', async () => {
        renderPage();
        expect(crown()).toBe('120');
        fireEvent.click(screen.getByText('add +35'));
        await waitFor(() => expect(crown()).toBe('162'));
    });

    it('counts a buff the ship gains from two skills once', () => {
        renderPage();
        fireEvent.click(screen.getByText('pick Stalwart'));
        expect(screen.getByTestId('picked-buffs').textContent).toBe('Legion Discipline II');
        // Speed 120 with one +10%, not two.
        expect(crown()).toBe('132');
    });

    it('says the modifiers cancel all speed instead of showing a number', () => {
        renderPage();
        fireEvent.click(screen.getByText('add -100'));
        expect(crown()).toBe('Modifiers cancel all speed');
        toBaseMode();
        expect(crown()).toBe('Modifiers cancel all speed');
    });

    it('shows the whole-number base range inside the target', () => {
        renderPage();
        fireEvent.click(screen.getByText('add +35'));
        toBaseMode();
        setTarget('Minimum', '150');
        setTarget('Maximum', '170');
        expect(crown()).toBe('112 – 125');
        expect(screen.getByTestId('speed-crown-value').querySelector('[title]')).toHaveAttribute(
            'title',
            expect.stringContaining('111.11')
        );
    });

    it('treats an empty field as no limit', () => {
        renderPage();
        fireEvent.click(screen.getByText('add +35'));
        toBaseMode();
        setTarget('Minimum', '150');
        setTarget('Maximum', '');
        expect(crown()).toBe('112+');
        setTarget('Minimum', '');
        setTarget('Maximum', '170');
        expect(crown()).toBe('up to 125');
    });

    it('reports a target that no whole base speed fits', () => {
        renderPage();
        fireEvent.click(screen.getByText('add +35'));
        toBaseMode();
        setTarget('Minimum', '150');
        setTarget('Maximum', '151');
        expect(crown()).toBe('No whole base speed fits');
    });

    it('reports a minimum above the maximum', () => {
        renderPage();
        toBaseMode();
        setTarget('Minimum', '200');
        setTarget('Maximum', '150');
        expect(crown()).toBe('Minimum is above maximum');
    });

    it('reports a negative target instead of reading it as no limit', () => {
        renderPage();
        toBaseMode();
        setTarget('Maximum', '-1');
        expect(crown()).toBe('Target speeds must be 0 or more');
        setTarget('Maximum', '');
        expect(crown()).toBe('100+');
    });

    it("judges the ship marker on the ship's own speed, not an edited base speed", () => {
        renderPage();
        fireEvent.click(screen.getByText('pick Valk'));
        fireEvent.change(screen.getByLabelText('Base speed'), { target: { value: '200' } });
        toBaseMode();
        // Target 100–150 with no buffs: Valk at 120 fits; the edited 200 would be 50 too fast.
        expect(screen.getByTestId('speed-ship-verdict').textContent).toContain('fits');
        expect(screen.getByTestId('speed-ship-verdict').textContent).toContain('120');
    });

    it('keeps the buffs when the mode changes', () => {
        renderPage();
        fireEvent.click(screen.getByText('add +35'));
        toBaseMode();
        setTarget('Minimum', '135');
        setTarget('Maximum', '270');
        expect(crown()).toBe('100 – 200');
    });
});
