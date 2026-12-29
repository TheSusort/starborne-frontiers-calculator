import React from 'react';
import type { LeaderboardEntry } from '../../utils/arcade/leaderboardRows';
import { ArcadeLeaderboard } from './ArcadeLeaderboard';
import { RUNNER_BOARD, type LeaderboardSource } from './arcadeBoards';
import { useArcadeLeaderboard } from './useArcadeLeaderboard';

/** A leaderboard with its own fetch, for a game-over panel; the runner's unless `board` is given.
 *  Renders nothing while the database lacks the board. */
export function GameOverLeaderboard<E extends LeaderboardEntry>(props: {
    refreshKey: number;
    board: LeaderboardSource<E>;
}): React.ReactElement | null;
export function GameOverLeaderboard(props: { refreshKey: number }): React.ReactElement | null;
export function GameOverLeaderboard<E extends LeaderboardEntry>({
    refreshKey,
    board = RUNNER_BOARD as unknown as LeaderboardSource<E>,
}: {
    refreshKey: number;
    board?: LeaderboardSource<E>;
}) {
    const { rows, loading, failed, unavailable, retry } = useArcadeLeaderboard(
        20,
        refreshKey,
        board
    );
    return (
        <ArcadeLeaderboard
            rows={rows}
            loading={loading}
            failed={failed}
            unavailable={unavailable}
            onRetry={retry}
            layout={board.layout}
        />
    );
}
