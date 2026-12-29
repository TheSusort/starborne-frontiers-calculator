import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthProvider';
import { BoardUnavailableError } from '../../services/arcadeService';
import type { ArcadeLeaderboardEntry, LeaderboardEntry } from '../../utils/arcade/leaderboardRows';
import { RUNNER_BOARD, type LeaderboardSource } from './arcadeBoards';

export interface ArcadeLeaderboardState<E extends LeaderboardEntry = ArcadeLeaderboardEntry> {
    rows: E[];
    loading: boolean;
    failed: boolean;
    /** The database lacks this board; not a failure, the UI shows nothing. */
    unavailable: boolean;
    retry: () => void;
}

type RowSource<E extends LeaderboardEntry> = Pick<LeaderboardSource<E>, 'id' | 'fetchRows'>;

/**
 * Fetches a leaderboard, the runner's unless `board` is given; refetches when `refreshKey`, the
 * viewer or the board's id changes, or on `retry`.
 */
export function useArcadeLeaderboard<E extends LeaderboardEntry>(
    limit: number,
    refreshKey: number,
    board: RowSource<E>
): ArcadeLeaderboardState<E>;
export function useArcadeLeaderboard(limit?: number, refreshKey?: number): ArcadeLeaderboardState;
export function useArcadeLeaderboard<E extends LeaderboardEntry>(
    limit = 20,
    refreshKey = 0,
    board: RowSource<E> = RUNNER_BOARD as unknown as RowSource<E>
): ArcadeLeaderboardState<E> {
    const { user, guestUserId } = useAuth();
    const viewerId = user?.id ?? guestUserId;
    const { id: boardId, fetchRows } = board;
    const fetchRowsRef = useRef(fetchRows);
    /** The rows and the board they belong to, so one game's rows never show on another's board. */
    const [loaded, setLoaded] = useState<{ boardId: string; rows: E[] }>({ boardId, rows: [] });
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    /** The id of the board the database last turned out to lack. */
    const [missingId, setMissingId] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        fetchRowsRef.current = fetchRows;
    }, [fetchRows]);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setFailed(false);
        fetchRowsRef
            .current(limit)
            .then((rows) => {
                if (cancelled) return;
                setLoaded({ boardId, rows });
                setMissingId(null);
            })
            .catch((error) => {
                const missing = error instanceof BoardUnavailableError;
                if (!missing) console.error('Error loading arcade leaderboard:', error);
                if (cancelled) return;
                setMissingId(missing ? boardId : null);
                setFailed(!missing);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [limit, refreshKey, viewerId, boardId, attempt]);

    return {
        rows: loaded.boardId === boardId ? loaded.rows : [],
        loading,
        failed,
        unavailable: missingId === boardId,
        retry: () => setAttempt((a) => a + 1),
    };
}
