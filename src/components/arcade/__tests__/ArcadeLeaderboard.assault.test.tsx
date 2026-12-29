// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AssaultLeaderboardEntry } from '../../../utils/arcade/leaderboardRows';
import { ArcadeLeaderboard } from '../ArcadeLeaderboard';
import { ASSAULT_LAYOUT } from '../leaderboardLayouts';

vi.mock('../../../hooks/useShipsData', () => ({
    useShipsData: () => ({ ships: [{ name: 'Nayra', imageKey: 'nayra_key' }] }),
}));
vi.mock('../../ui/Image', () => ({
    Image: ({ src, alt }: { src: string; alt?: string }) => <img src={src} alt={alt} />,
}));

const row = (
    rank: number,
    username: string,
    extra: Partial<AssaultLeaderboardEntry> = {}
): AssaultLeaderboardEntry => ({
    rank,
    username,
    bestScore: 5_000_000 - rank * 1000,
    isMe: false,
    ship: null,
    isGuest: false,
    sector: null,
    kills: null,
    ...extra,
});

const board = (
    rows: AssaultLeaderboardEntry[],
    extra: { failed?: boolean; unavailable?: boolean } = {}
) => (
    <ArcadeLeaderboard
        rows={rows}
        loading={false}
        failed={false}
        onRetry={() => {}}
        layout={ASSAULT_LAYOUT}
        {...extra}
    />
);

const rows = [
    row(1, 'Ace', { sector: 9, kills: 1204, isGuest: true }),
    row(2, 'Bee'),
    row(3, 'Cee', { sector: 4 }),
    row(4, 'Dee', { ship: 'Nayra', sector: 3, kills: 88, isGuest: true }),
    row(5, 'Eve'),
    row(41, 'Me', { sector: 1, kills: 6, isMe: true }),
];

const cellsOf = (username: string) =>
    Array.from(screen.getByText(username).closest('tr')!.querySelectorAll('td'));

describe('ArcadeLeaderboard with the Assault layout', () => {
    it('has the columns rank, pilot, ship, sector and score', () => {
        render(board(rows));
        expect(screen.getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual([
            '#',
            'Pilot',
            'Ship',
            'Sector',
            'Score',
        ]);
        const cells = cellsOf('Dee');
        expect(cells[0].textContent).toBe('#4');
        expect(cells[2].textContent).toBe('Nayra');
        expect(cells[2].querySelector('img')!.getAttribute('src')).toBe('nayra_key_Portrait.jpg');
        expect(cells[3].textContent).toBe('3');
        expect(cells[4].textContent).toContain('4,996,000');
    });

    it('moves ship and sector out of their columns below sm', () => {
        render(board(rows));
        const cells = cellsOf('Dee');
        expect(cells.map((c) => c.classList.contains('hidden'))).toEqual([
            false,
            false,
            true,
            true,
            false,
        ]);
        const narrow = (cell: Element) => cell.querySelector('.sm\\:hidden')!.textContent;
        expect(narrow(cells[1])).toBe('Nayra');
        expect(narrow(cells[4])).toBe('Sector 3 \u00b7 88 kills');
    });

    it('shows a dash for a row without a ship or sector', () => {
        render(board(rows));
        const cells = cellsOf('Eve');
        expect(cells[2].textContent).toBe('\u2013');
        expect(cells[3].textContent).toBe('\u2013');
    });

    it('shows the run on the podium, and the tags everywhere', () => {
        render(board(rows));
        const card = (name: string) =>
            within(screen.getByText(name).closest('.card') as HTMLElement);
        expect(card('Ace').getByText('Sector 9 \u00b7 1,204 kills')).toBeTruthy();
        expect(card('Ace').getByText('GUEST')).toBeTruthy();
        expect(card('Cee').getByText('Sector 4 \u00b7 \u2013 kills')).toBeTruthy();
        expect(cellsOf('Dee')[1].textContent).toContain('GUEST');
        expect(cellsOf('Me')[1].textContent).toContain('YOU');
    });

    it('marks the ranks skipped before the own row', () => {
        render(board(rows));
        const gap = screen.getByText('\u2026').closest('tr')!;
        expect(gap.textContent).toBe('\u2026');
        expect(gap.nextElementSibling).toBe(screen.getByText('Me').closest('tr'));
    });

    it('renders nothing while the board is unavailable', () => {
        const { container } = render(board([], { unavailable: true }));
        expect(container.innerHTML).toBe('');
    });
});
