// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { BoardUnavailableError } from '../../../services/arcadeService';
import type { AssaultLeaderboardEntry } from '../../../utils/arcade/leaderboardRows';
import type { LeaderboardSource } from '../arcadeBoards';
import { GameOverLeaderboard } from '../GameOverLeaderboard';
import { ASSAULT_LAYOUT } from '../leaderboardLayouts';
import { useArcadeLeaderboard } from '../useArcadeLeaderboard';

const runnerRows = vi.fn();
vi.mock('../../../contexts/AuthProvider', () => ({
    useAuth: () => ({ user: null, guestUserId: null }),
}));
vi.mock('../../../services/arcadeService', async () => ({
    ...(await vi.importActual<typeof import('../../../services/arcadeService')>(
        '../../../services/arcadeService'
    )),
    getArcadeLeaderboard: (...a: unknown[]) => runnerRows(...a),
}));
vi.mock('../../../hooks/useShipsData', () => ({ useShipsData: () => ({ ships: [] }) }));

const row = (username: string): AssaultLeaderboardEntry => ({
    rank: 1,
    username,
    bestScore: 900,
    isMe: false,
    ship: null,
    isGuest: false,
    sector: 3,
    kills: 41,
});

type Source = LeaderboardSource<AssaultLeaderboardEntry>;

const fetchRows = vi.fn();
/** A new object on every call, as an inline `board` would be. */
const board = (): Source => ({
    id: 'assault',
    fetchRows: (limit) => fetchRows(limit),
    layout: ASSAULT_LAYOUT,
});

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
    fetchRows.mockReset();
    runnerRows.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

describe('useArcadeLeaderboard', () => {
    it('fetches the runner board by default', async () => {
        runnerRows.mockResolvedValue([{ ...row('Run'), distance: 1, credits: 2 }]);
        const { result } = renderHook(() => useArcadeLeaderboard(5));
        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        expect(runnerRows).toHaveBeenCalledWith(5);
        expect(result.current).toMatchObject({ loading: false, failed: false, unavailable: false });
    });

    it('fetches a given board once per refresh key, whatever the identity of its object', async () => {
        fetchRows.mockResolvedValue([row('Ace')]);
        const { result, rerender } = renderHook(
            ({ refreshKey }) => useArcadeLeaderboard(20, refreshKey, board()),
            { initialProps: { refreshKey: 0 } }
        );
        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        rerender({ refreshKey: 0 });
        await act(async () => {});
        expect(fetchRows).toHaveBeenCalledTimes(1);
        rerender({ refreshKey: 1 });
        await waitFor(() => expect(fetchRows).toHaveBeenCalledTimes(2));
        expect(runnerRows).not.toHaveBeenCalled();
    });

    it('never shows one board the rows of another', async () => {
        runnerRows.mockResolvedValue([{ ...row('Run'), distance: 1, credits: 2 }]);
        fetchRows.mockReturnValue(new Promise(() => {}));
        const runner: Source = { ...board(), id: 'runner', fetchRows: runnerRows };
        const { result, rerender } = renderHook(
            ({ source }) => useArcadeLeaderboard(20, 0, source),
            { initialProps: { source: runner } }
        );
        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        rerender({ source: board() });
        expect(result.current.rows).toEqual([]);
        expect(result.current.loading).toBe(true);
    });

    it('does not hold one missing board against another', async () => {
        fetchRows.mockRejectedValue(new BoardUnavailableError('nf'));
        runnerRows.mockReturnValue(new Promise(() => {}));
        const runner: Source = { ...board(), id: 'runner', fetchRows: runnerRows };
        const { result, rerender } = renderHook(
            ({ source }) => useArcadeLeaderboard(20, 0, source),
            { initialProps: { source: board() } }
        );
        await waitFor(() => expect(result.current.unavailable).toBe(true));
        rerender({ source: runner });
        expect(result.current.unavailable).toBe(false);
    });

    it('reports a missing board as unavailable, not failed, and recovers on retry', async () => {
        fetchRows.mockRejectedValueOnce(new BoardUnavailableError('nf'));
        const { result } = renderHook(() => useArcadeLeaderboard(20, 0, board()));
        await waitFor(() => expect(result.current.unavailable).toBe(true));
        expect(result.current.failed).toBe(false);
        expect(consoleError).not.toHaveBeenCalled();
        fetchRows.mockResolvedValue([row('Ace')]);
        act(() => result.current.retry());
        await waitFor(() => expect(result.current.unavailable).toBe(false));
        expect(result.current.rows).toHaveLength(1);
    });

    it('reports any other error as failed', async () => {
        fetchRows.mockRejectedValue(new Error('boom'));
        const { result } = renderHook(() => useArcadeLeaderboard(20, 0, board()));
        await waitFor(() => expect(result.current.failed).toBe(true));
        expect(result.current.unavailable).toBe(false);
        expect(consoleError).toHaveBeenCalled();
    });
});

describe('GameOverLeaderboard', () => {
    it('shows the given board', async () => {
        fetchRows.mockResolvedValue([row('Ace')]);
        render(<GameOverLeaderboard board={board()} refreshKey={0} />);
        await screen.findByText('Ace');
        expect(screen.getByText('Sector 3 \u00b7 41 kills')).toBeTruthy();
    });

    it('renders nothing for a missing board', async () => {
        fetchRows.mockRejectedValue(new BoardUnavailableError('nf'));
        const { container } = render(<GameOverLeaderboard board={board()} refreshKey={0} />);
        await waitFor(() => expect(container.innerHTML).toBe(''));
    });
});
