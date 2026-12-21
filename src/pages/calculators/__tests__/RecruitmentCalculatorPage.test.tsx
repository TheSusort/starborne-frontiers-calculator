// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useEffect, useState } from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RecruitmentCalculatorPage from '../RecruitmentCalculatorPage';
import {
    calculateProbabilityOfAllShipsAfterPulls,
    calculateRecruitmentResults,
    calculateShipProbability,
} from '../../../utils/recruitmentCalculator';
import type { Ship } from '../../../types/ship';
import type { RarityName } from '../../../constants/rarities';

const makeShip = (name: string, rarity: RarityName): Ship =>
    ({
        id: name,
        name,
        rarity,
        affinity: 'thermal',
        faction: 'XAOC',
        type: 'Attacker',
        baseStats: {},
        equipment: {},
        implants: {},
    }) as unknown as Ship;

const SHIPS = [
    makeShip('Aurora', 'legendary'),
    makeShip('Borealis', 'legendary'),
    makeShip('Cirrus', 'legendary'),
    makeShip('Dune', 'epic'),
    makeShip('Ember', 'epic'),
    makeShip('Flint', 'rare'),
    makeShip('Gale', 'rare'),
    makeShip('Haze', 'uncommon'),
    makeShip('Isle', 'common'),
];

vi.mock('../../../hooks/useShipsData', () => ({
    useShipsData: () => ({ ships: SHIPS, loading: false, error: null }),
}));
// Sidebar imports /favicon.ico?url, which Vitest cannot resolve.
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/seo/Seo', () => ({ default: () => null }));
// The crown's count-up is animation timing; the tests read the value it settles on. Like the real
// hook, a fresh mount shows its own value at once and a changed value shows the old one for a
// render, so `shownByCountUp` records every value a mounted counter ever displays.
const shownByCountUp = vi.hoisted(() => ({ values: [] as number[] }));
vi.mock('../../../hooks/useCountUp', () => ({
    useCountUp: (value: number) => {
        const [shown, setShown] = useState(value);
        useEffect(() => setShown(value), [value]);
        shownByCountUp.values.push(shown);
        return value;
    },
}));
// Recharts needs ResizeObserver, which jsdom lacks; the crown does not depend on the drawing.
vi.mock('../../../components/calculator/BeaconOddsChart', () => ({ BeaconOddsChart: () => null }));

const renderPage = () =>
    render(
        <MemoryRouter>
            <RecruitmentCalculatorPage />
        </MemoryRouter>
    );

const crown = () => screen.getByTestId('recruit-crown-value').textContent;
const addTarget = (name: string) => {
    fireEvent.change(screen.getByPlaceholderText('Add a ship…'), { target: { value: name } });
    fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
};
const setBeacons = (
    counts: Partial<Record<'Public' | 'Specialist' | 'Expert' | 'Elite', number>>
) =>
    Object.entries(counts).forEach(([label, n]) =>
        fireEvent.change(screen.getByLabelText(label), { target: { value: String(n) } })
    );
const percent = (p: number) => `${Math.round(p * 100)}%`;

afterEach(cleanup);

describe('RecruitmentCalculatorPage crown', () => {
    it('asks for a ship when there are no targets', () => {
        renderPage();
        expect(crown()).toBe('Pick a ship');
    });

    it('shows the fewest pulls for 90% when no beacons are entered', async () => {
        renderPage();
        addTarget('Aurora');
        const results = calculateRecruitmentResults([SHIPS[0]], SHIPS, [], 'or');
        const fewest = Math.min(...results.map((r) => r.pullsFor90Percent));
        await waitFor(() => expect(crown()).toBe(fewest.toLocaleString('en')));
        expect(screen.getByText('Elite pulls for 90%')).toBeTruthy();
    });

    it('combines every beacon you own as one minus the product of missing', async () => {
        renderPage();
        addTarget('Aurora');
        setBeacons({ Elite: 8, Expert: 60 });
        const pElite = calculateShipProbability(SHIPS[0], 'elite', SHIPS);
        const pExpert = calculateShipProbability(SHIPS[0], 'expert', SHIPS);
        const expected = 1 - Math.pow(1 - pElite, 8) * Math.pow(1 - pExpert, 60);
        await waitFor(() => expect(crown()).toBe(percent(expected)));
        expect(screen.getByText('spending all 68 beacons you own')).toBeTruthy();
    });

    it('skips beacon types with none owned', async () => {
        renderPage();
        addTarget('Aurora');
        setBeacons({ Elite: 8 });
        const pElite = calculateShipProbability(SHIPS[0], 'elite', SHIPS);
        await waitFor(() => expect(crown()).toBe(percent(1 - Math.pow(1 - pElite, 8))));
    });

    it('uses the best single beacon for all of them with two targets', async () => {
        renderPage();
        addTarget('Aurora');
        addTarget('Borealis');
        fireEvent.click(screen.getByRole('button', { name: 'All of them' }));
        setBeacons({ Elite: 8, Expert: 60 });
        const chance = (beacon: 'elite' | 'expert', n: number) =>
            calculateProbabilityOfAllShipsAfterPulls([SHIPS[0], SHIPS[1]], beacon, SHIPS, n);
        const best = Math.max(chance('elite', 8), chance('expert', 60));
        const combinedWrong = 1 - (1 - chance('elite', 8)) * (1 - chance('expert', 60));
        expect(percent(best)).not.toBe(percent(combinedWrong));
        await waitFor(() => expect(crown()).toBe(percent(best)));
    });

    it('lists a beacon that cannot drop the target as one dimmed line', () => {
        renderPage();
        addTarget('Aurora');
        expect(screen.getByText(/Public can.t drop this ship/)).toBeTruthy();
    });

    it('does not count across units when the crown switches from pulls to a chance', async () => {
        renderPage();
        // A counter that survived the switch would show the old pull count for a render.
        addTarget('Aurora');
        await waitFor(() => expect(crown()).not.toMatch(/%$/));
        shownByCountUp.values.length = 0;
        setBeacons({ Elite: 8 });
        await waitFor(() => expect(crown()).toMatch(/%$/));
        expect(new Set(shownByCountUp.values).size).toBe(1);
    });

    it('does not claim owned beacons when none of them can drop all of the targets', async () => {
        renderPage();
        addTarget('Aurora');
        addTarget('Borealis');
        fireEvent.click(screen.getByRole('button', { name: 'All of them' }));
        setBeacons({ Public: 40 });
        await waitFor(() => expect(crown()).toBe('0%'));
        expect(screen.queryByText(/from your Elite beacons/)).toBeNull();
        expect(screen.getByText(/none of your beacons can drop all of these/i)).toBeTruthy();
    });

    it('labels the per-pull odds as any-target in all mode only', () => {
        renderPage();
        addTarget('Aurora');
        addTarget('Borealis');
        expect(screen.queryAllByText(/any target/i)).toHaveLength(0);
        fireEvent.click(screen.getByRole('button', { name: 'All of them' }));
        // The crown figure and every droppable beacon row.
        expect(screen.getAllByText(/any target/i).length).toBeGreaterThanOrEqual(2);
    });
});

describe('RecruitmentCalculatorPage event rate input', () => {
    const rateInput = () => {
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /^Event/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Aurora' }));
        return screen.getByLabelText<HTMLInputElement>('Rate Change (%)');
    };

    it('keeps the rate within 0 to 100', () => {
        const input = rateInput();
        fireEvent.change(input, { target: { value: '250' } });
        expect(input.value).toBe('100');
        fireEvent.change(input, { target: { value: '-5' } });
        expect(input.value).toBe('0');
    });

    it('can be cleared and typed again', () => {
        const input = rateInput();
        fireEvent.change(input, { target: { value: '50' } });
        fireEvent.change(input, { target: { value: '' } });
        expect(input.value).toBe('');
        fireEvent.change(input, { target: { value: '30' } });
        expect(input.value).toBe('30');
    });
});
