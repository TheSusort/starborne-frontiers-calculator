// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ChronoReaverCalculatorPage from '../ChronoReaverCalculatorPage';

// The crown's count-up is animation timing; the tests read the value it settles on.
vi.mock('../../../hooks/useCountUp', () => ({ useCountUp: (value: number) => value }));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ ships: [], getShipById: () => undefined }),
}));
vi.mock('../../../components/ship/ShipSelector', () => ({ ShipSelector: () => null }));
vi.mock('../../../components/ship/ShipSkillList', () => ({ ShipSkillList: () => null }));
// Sidebar imports /favicon.ico?url, which Vitest cannot resolve.
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/seo/Seo', () => ({ default: () => null }));

const renderPage = () =>
    render(
        <MemoryRouter>
            <ChronoReaverCalculatorPage />
        </MemoryRouter>
    );

const crown = () => screen.getByTestId('chrono-crown-value').textContent;
const setField = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
const lanes = () => screen.getAllByTestId('chrono-lane');
const laneNames = () => lanes().map((l) => l.getAttribute('data-ship'));

/** Adds a second ship and gives it the 3 charges / 120 / 400% Heliodor-like numbers. */
const addFastShip = (active = '120', charged = '400') => {
    fireEvent.click(screen.getByRole('button', { name: /add ship/i }));
    // The new ship is the selected one, so its fields are showing.
    setField('Charges required', '3');
    setField('Active %', active);
    setField('Charged %', charged);
};

afterEach(cleanup);

describe('ChronoReaverCalculatorPage crown', () => {
    it('shows rounds per charged skill with the no-Chrono baseline', async () => {
        renderPage();
        await waitFor(() => expect(crown()).toContain('4.0'));
        expect(crown()).toContain('rounds');
        expect(screen.getByText(/Per charged skill/)).toHaveTextContent('Ship 1');
        expect(screen.getByTestId('chrono-crown-sub')).toHaveTextContent(
            'down from 5.0 without Chrono'
        );
        // 4 charges / 150 / 350%, 20 rounds, Legendary.
        expect(screen.getByTestId('chrono-crown-figures')).toHaveTextContent('+5.3%');
        expect(screen.getByTestId('chrono-crown-figures')).toHaveTextContent('200%');
        expect(screen.getByTestId('chrono-crown-figures')).toHaveTextContent('3 of 10');
    });

    it('crowns the ship that charges in the fewest rounds, not the one added first', async () => {
        renderPage();
        addFastShip();
        await waitFor(() => expect(crown()).toContain('3.3'));
        expect(screen.getByText(/Per charged skill/)).toHaveTextContent('Ship 2');
        expect(screen.getByTestId('chrono-crown-sub')).toHaveTextContent(
            'down from 4.0 without Chrono'
        );
        expect(screen.getByTestId('chrono-crown-figures')).toHaveTextContent('+7.4%');
        expect(screen.getByTestId('chrono-crown-figures')).toHaveTextContent('204%');
    });

    it('says the ship never charges instead of showing a number', () => {
        renderPage();
        setField('Charges required', '20');
        setField('Rounds', '5');
        expect(crown()).toBe('Never charges in 5 rounds');
    });

    it('prints a negative damage gain with a minus sign, never "+-"', () => {
        renderPage();
        setField('Active %', '300');
        setField('Charged %', '100');
        const figures = screen.getByTestId('chrono-crown-figures').textContent ?? '';
        expect(figures).toMatch(/[−-]\d+\.\d%/);
        expect(figures).not.toContain('+-');
        expect(figures).not.toContain('+−');
        expect(lanes()[0].textContent).not.toContain('+-');
    });

    it('shows a placeholder instead of NaN when both skill percentages are 0', () => {
        renderPage();
        setField('Active %', '0');
        setField('Charged %', '0');
        expect(screen.getByTestId('chrono-crown-figures').textContent).not.toContain('NaN');
        expect(lanes()[0].textContent).not.toContain('NaN');
        expect(screen.getByTestId('chrono-crown-figures')).toHaveTextContent('—');
    });

    it('does not say "down from" when Chrono makes no difference to the frequency', () => {
        renderPage();
        setField('Rounds', '5');
        const sub = screen.getByTestId('chrono-crown-sub');
        expect(sub).not.toHaveTextContent('down from');
        expect(sub).toHaveTextContent('same as without Chrono');
    });

    it('hides the "down from" line and the ghost row when Chrono is None', () => {
        renderPage();
        expect(screen.getByTestId('chrono-ghost')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'None' }));
        expect(screen.queryByTestId('chrono-crown-sub')).toBeNull();
        expect(screen.queryByTestId('chrono-ghost')).toBeNull();
        expect(screen.queryByText(/without Chrono/)).toBeNull();
    });
});

describe('ChronoReaverCalculatorPage lanes', () => {
    it('orders lanes by rounds per charged skill, not by damage', () => {
        renderPage();
        // Charges sooner than Ship 1 but hits far softer.
        addFastShip('20', '40');
        expect(laneNames()).toEqual(['Ship 2', 'Ship 1']);
        expect(lanes()[0]).toHaveAttribute('data-best', 'true');
        expect(lanes()[1]).toHaveAttribute('data-best', 'false');
    });

    it('reorders when a ship stops charging', () => {
        renderPage();
        addFastShip();
        setField('Charges required', '20');
        expect(laneNames()).toEqual(['Ship 1', 'Ship 2']);
    });

    it('marks landed and wasted procs and charged rounds in the track', () => {
        renderPage();
        const lane = lanes()[0];
        expect(lane.querySelectorAll('[data-proc="landed"]')).toHaveLength(7);
        expect(lane.querySelectorAll('[data-proc="wasted"]')).toHaveLength(3);
        expect(lane.querySelectorAll('[data-action="charged"]')).toHaveLength(5);
        expect(lane.querySelectorAll('[data-ghost-charged]')).toHaveLength(4);
    });

    it('shows the round numbers on hover and focus', () => {
        renderPage();
        const lane = lanes()[0];
        const round2 = within(lane).getByTestId('chrono-round-2');
        fireEvent.mouseEnter(round2);
        expect(screen.getByRole('tooltip')).toHaveTextContent(/Round 2/);
        expect(screen.getByRole('tooltip')).toHaveTextContent('Charges 1 → 3');
        expect(screen.getByRole('tooltip')).toHaveTextContent('Damage 150%');
        expect(screen.getByRole('tooltip')).toHaveTextContent('Total 300%');
        fireEvent.mouseLeave(round2);
        expect(screen.queryByRole('tooltip')).toBeNull();
        fireEvent.focus(within(lane).getByTestId('chrono-round-5'));
        expect(screen.getByRole('tooltip')).toHaveTextContent(/Round 5/);
    });

    it('links a focused round to its details through aria-describedby', () => {
        renderPage();
        const round2 = within(lanes()[0]).getByTestId('chrono-round-2');
        expect(round2).not.toHaveAttribute('aria-describedby');
        fireEvent.focus(round2);
        const id = round2.getAttribute('aria-describedby');
        expect(id).toBeTruthy();
        const described = document.getElementById(id as string);
        expect(described).toHaveTextContent('Charges 1 → 3');
    });

    it('gives every round of every lane a distinct tooltip id', () => {
        renderPage();
        addFastShip();
        const ids = new Set<string>();
        for (const lane of lanes()) {
            const round = within(lane).getByTestId('chrono-round-2');
            fireEvent.focus(round);
            ids.add(round.getAttribute('aria-describedby') as string);
            fireEvent.blur(round);
        }
        expect(ids.size).toBe(2);
    });
});

describe('ChronoReaverCalculatorPage sidebar', () => {
    it('shares one rounds input across ships', () => {
        renderPage();
        addFastShip();
        setField('Rounds', '10');
        for (const lane of lanes()) {
            expect(lane.querySelectorAll('[data-testid^="chrono-round-"]')).toHaveLength(10);
        }
    });

    it('collapses the other ships to a one-line summary', () => {
        renderPage();
        addFastShip();
        expect(screen.getByText('4 charges · Legendary · 150 / 350%')).toBeInTheDocument();
        // Only the selected ship has editable fields.
        expect(screen.getAllByLabelText('Charges required')).toHaveLength(1);
        fireEvent.click(screen.getByText('4 charges · Legendary · 150 / 350%'));
        expect(screen.getByLabelText('Charges required')).toHaveValue(4);
    });

    it('removes a ship', () => {
        renderPage();
        addFastShip();
        fireEvent.click(screen.getAllByRole('button', { name: /remove/i })[0]);
        expect(lanes()).toHaveLength(1);
    });
});
