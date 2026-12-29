import React, { useMemo } from 'react';
import { DataTable, Column } from '../ui/tables/DataTable';
import { Button } from '../ui/Button';
import { PodiumCard } from '../ui/PodiumCard';
import type { ArcadeLeaderboardEntry, LeaderboardEntry } from '../../utils/arcade/leaderboardRows';
import { useShipPortraits } from './ships/useShipPortraits';
import { GuestTag, ShipTag, YouChip, type PortraitFor } from './LeaderboardCells';
import { RANK_KEY, RUNNER_LAYOUT, type LeaderboardLayout } from './leaderboardLayouts';
import { isGapRow, splitPodium, withGapRows, type LeaderboardViewRow } from './leaderboardRowsView';

const MEDAL_COLORS: Record<number, string> = {
    1: '#facc15', // gold (yellow-400)
    2: '#d1d5db', // silver (gray-300)
    3: '#d97706', // bronze (amber-600)
};

/** Podium slots left to right, as indexes into the podium entries: #2, #1, #3. */
const PODIUM_SLOT_ORDER = [1, 0, 2];

/** Row identity: a guest name may equal an account username. */
const entryKey = (e: LeaderboardEntry): string =>
    `${e.rank}-${e.isGuest ? 'g' : 'u'}-${e.username}`;

interface PodiumProps<E extends LeaderboardEntry> {
    entries: E[];
    portraitFor: PortraitFor;
    detail: (entry: E) => string;
}

const Podium = <E extends LeaderboardEntry>({ entries, portraitFor, detail }: PodiumProps<E>) => {
    // One ship on the podium reserves the subtitle slot on every card so the tops stay level.
    const anyShip = entries.some((e) => e.ship);
    return (
        <div className="mx-auto grid w-full max-w-2xl grid-cols-3 items-end gap-2 sm:gap-3">
            {PODIUM_SLOT_ORDER.map((index) => {
                const entry = entries[index];
                if (!entry) return <div key={`empty-${index}`} aria-hidden="true" />;
                return (
                    <PodiumCard
                        key={entryKey(entry)}
                        rank={entry.rank}
                        title={entry.username}
                        value={entry.bestScore.toLocaleString()}
                        detail={detail(entry)}
                        accentColor={MEDAL_COLORS[entry.rank] ?? MEDAL_COLORS[index + 1]}
                        raised={index === 0}
                        badge={
                            entry.isMe || entry.isGuest ? (
                                <span className="flex items-center gap-1">
                                    {entry.isGuest && <GuestTag />}
                                    {entry.isMe && <YouChip />}
                                </span>
                            ) : undefined
                        }
                        subtitle={
                            anyShip ? (
                                entry.ship ? (
                                    <ShipTag
                                        ship={entry.ship}
                                        portraitFor={portraitFor}
                                        className="justify-center"
                                    />
                                ) : null
                            ) : undefined
                        }
                    />
                );
            })}
        </div>
    );
};

/** The layout's columns, with a row of skipped ranks showing an ellipsis under the rank alone. */
const withGapCells = <E extends LeaderboardEntry>(
    columns: Column<E>[]
): Column<LeaderboardViewRow<E>>[] =>
    columns.map((column) => ({
        ...column,
        render: (row, index) => {
            if (isGapRow(row)) return column.key === RANK_KEY ? '\u2026' : '';
            return column.render?.(row, index);
        },
    }));

const OWN_ROW_CLASSES =
    'border-b-transparent [&>td]:bg-primary/15 [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md';

const rowClassName = <E extends LeaderboardEntry>(r: LeaderboardViewRow<E>): string => {
    if (isGapRow(r)) return 'text-theme-text-secondary hover:!bg-transparent';
    return r.isMe ? OWN_ROW_CLASSES : '';
};

interface BoardProps<E extends LeaderboardEntry> {
    rows: E[];
    loading: boolean;
    failed: boolean;
    /** The database lacks this board: it renders nothing. */
    unavailable?: boolean;
    onRetry: () => void;
}

/** A game's global board. Without a `layout` it is the runner's. */
export function ArcadeLeaderboard<E extends LeaderboardEntry>(
    props: BoardProps<E> & { layout: LeaderboardLayout<E> }
): React.ReactElement | null;
export function ArcadeLeaderboard(
    props: BoardProps<ArcadeLeaderboardEntry>
): React.ReactElement | null;
export function ArcadeLeaderboard<E extends LeaderboardEntry>({
    rows,
    loading,
    failed,
    unavailable = false,
    onRetry,
    layout = RUNNER_LAYOUT as unknown as LeaderboardLayout<E>,
}: BoardProps<E> & { layout?: LeaderboardLayout<E> }) {
    const portraitFor = useShipPortraits();
    const columns = useMemo(() => withGapCells(layout.columns(portraitFor)), [layout, portraitFor]);

    const { podium, tableRows } = useMemo(() => {
        const split = splitPodium(rows);
        return {
            podium: split.podium,
            tableRows: withGapRows(split.rest, split.podium[split.podium.length - 1]?.rank),
        };
    }, [rows]);

    if (unavailable) return null;

    if (failed) {
        return (
            <div className="space-y-2">
                <p className="text-sm text-red-400">Could not load the leaderboard.</p>
                <Button variant="secondary" size="sm" onClick={onRetry}>
                    Retry
                </Button>
            </div>
        );
    }

    const table = (
        <DataTable
            data={tableRows}
            columns={columns}
            loading={loading && rows.length === 0}
            emptyMessage="No scores yet. Be the first."
            getRowKey={(r, i) => (isGapRow(r) ? `gap-${i}` : entryKey(r))}
            rowClassName={rowClassName}
        />
    );

    if (rows.length === 0) return table;

    return (
        <div className="space-y-3">
            <Podium entries={podium} portraitFor={portraitFor} detail={layout.podiumDetail} />
            {tableRows.length > 0 && table}
        </div>
    );
}
