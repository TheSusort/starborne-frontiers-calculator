import {
    assaultBoardExists,
    getArcadeLeaderboard,
    getAssaultLeaderboard,
    submitArcadeScore,
    submitAssaultScore,
} from '../../services/arcadeService';
import type { AssaultResult } from '../../utils/arcade/assault/types';
import type {
    ArcadeLeaderboardEntry,
    ArcadeSubmitResult,
    AssaultLeaderboardEntry,
    LeaderboardEntry,
} from '../../utils/arcade/leaderboardRows';
import type { RunResult } from '../../utils/arcade/types';
import { ASSAULT_LAYOUT, RUNNER_LAYOUT, type LeaderboardLayout } from './leaderboardLayouts';

/** Where a game's finished runs go; `R` is the game's run result. */
export interface ScoreTarget<R> {
    submit: (
        result: R,
        shipName: string | null,
        guestName?: string
    ) => Promise<ArcadeSubmitResult | null>;
    /** Resolves false while the database lacks the board; never rejects. Left out when the board
     *  is always there. */
    exists?: () => Promise<boolean>;
}

/** Where a game's board rows come from and how they show; `E` is the game's row. */
export interface LeaderboardSource<E extends LeaderboardEntry> {
    id: 'runner' | 'assault';
    fetchRows: (limit: number) => Promise<E[]>;
    layout: LeaderboardLayout<E>;
}

/** One arcade game's global board. */
export type ArcadeBoard<R, E extends LeaderboardEntry> = ScoreTarget<R> & LeaderboardSource<E>;

export const RUNNER_BOARD: ArcadeBoard<RunResult, ArcadeLeaderboardEntry> = {
    id: 'runner',
    submit: submitArcadeScore,
    fetchRows: getArcadeLeaderboard,
    layout: RUNNER_LAYOUT,
};

export const ASSAULT_BOARD: ArcadeBoard<AssaultResult, AssaultLeaderboardEntry> = {
    id: 'assault',
    submit: submitAssaultScore,
    fetchRows: getAssaultLeaderboard,
    exists: assaultBoardExists,
    layout: ASSAULT_LAYOUT,
};
