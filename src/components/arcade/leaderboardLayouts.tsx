import type { Column } from '../ui/tables/DataTable';
import type {
    ArcadeLeaderboardEntry,
    AssaultLeaderboardEntry,
    LeaderboardEntry,
} from '../../utils/arcade/leaderboardRows';
import { formatAssaultRun, formatDistance, formatRunStats, NO_VALUE } from './bestRunSource';
import { PilotCell, ScoreCell, ShipTag, type PortraitFor } from './LeaderboardCells';

/** What a game's board shows of a run beside its rank, pilot and score. */
export interface LeaderboardLayout<E extends LeaderboardEntry> {
    /** The line under a podium card's score; an empty string shows none. */
    podiumDetail: (entry: E) => string;
    columns: (portraitFor: PortraitFor) => Column<E>[];
}

/** Column key of the rank, the one cell a row of skipped ranks fills. */
export const RANK_KEY = 'rank';

const rankColumn: Column<LeaderboardEntry> = {
    key: RANK_KEY,
    label: '#',
    render: (r) => <span className="tabular-nums">#{r.rank}</span>,
};

/** A column of its own from `sm` up; below it, the run's detail shows under the score instead. */
const WIDE_ONLY = 'hidden sm:table-cell';

export const RUNNER_LAYOUT: LeaderboardLayout<ArcadeLeaderboardEntry> = {
    podiumDetail: (e) => formatRunStats(e.distance, e.credits),
    columns: (portraitFor) => [
        rankColumn,
        {
            key: 'username',
            label: 'Pilot',
            render: (r) => <PilotCell entry={r} portraitFor={portraitFor} />,
        },
        {
            key: 'bestScore',
            label: 'Score',
            align: 'right',
            render: (r) => (
                <ScoreCell score={r.bestScore} detail={formatRunStats(r.distance, r.credits)} />
            ),
        },
        {
            key: 'distance',
            label: 'Distance',
            align: 'right',
            className: WIDE_ONLY,
            render: (r) => <span className="tabular-nums">{formatDistance(r.distance)}</span>,
        },
        {
            key: 'credits',
            label: 'Credits',
            align: 'right',
            className: WIDE_ONLY,
            render: (r) => (
                <span className="tabular-nums">{r.credits?.toLocaleString() ?? NO_VALUE}</span>
            ),
        },
    ],
};

export const ASSAULT_LAYOUT: LeaderboardLayout<AssaultLeaderboardEntry> = {
    podiumDetail: (e) => formatAssaultRun(e.sector, e.kills),
    columns: (portraitFor) => [
        rankColumn,
        {
            key: 'username',
            label: 'Pilot',
            render: (r) => (
                <PilotCell entry={r} portraitFor={portraitFor} shipClassName="sm:hidden" />
            ),
        },
        {
            key: 'ship',
            label: 'Ship',
            className: WIDE_ONLY,
            render: (r) =>
                r.ship ? <ShipTag ship={r.ship} portraitFor={portraitFor} /> : NO_VALUE,
        },
        {
            key: 'sector',
            label: 'Sector',
            align: 'right',
            className: WIDE_ONLY,
            render: (r) => <span className="tabular-nums">{r.sector ?? NO_VALUE}</span>,
        },
        {
            key: 'bestScore',
            label: 'Score',
            align: 'right',
            render: (r) => (
                <ScoreCell score={r.bestScore} detail={formatAssaultRun(r.sector, r.kills)} />
            ),
        },
    ],
};
