import React from 'react';
import { Chip } from '../ui/Chip';
import { Image } from '../ui/Image';
import type { LeaderboardEntry } from '../../utils/arcade/leaderboardRows';

/** A ship name's portrait, or null when no ship template has that name. */
export type PortraitFor = (name: string) => string | null;

export const YouChip: React.FC = () => <Chip variant="accent">YOU</Chip>;

/** Marks a guest (anonymous) player's row; guest names are a separate namespace from usernames. */
export const GuestTag: React.FC = () => (
    <span className="text-[10px] font-semibold tracking-wider text-theme-text-secondary">
        GUEST
    </span>
);

/** The ship of a best-score run: a round pilot portrait when the name resolves, and the name. */
export const ShipTag: React.FC<{ ship: string; portraitFor: PortraitFor; className?: string }> = ({
    ship,
    portraitFor,
    className = '',
}) => {
    const portrait = portraitFor(ship);
    return (
        <span
            className={`inline-flex min-w-0 max-w-full items-center gap-1.5 text-xs text-theme-text-secondary ${className}`}
        >
            {portrait && (
                <Image
                    src={portrait}
                    alt=""
                    fallback={null}
                    className="h-5 w-5 shrink-0 overflow-hidden rounded-full border border-dark-border"
                    imageClassName="h-full w-full object-cover"
                />
            )}
            <span className="truncate" title={ship}>
                {ship}
            </span>
        </span>
    );
};

/** A table row's pilot: the name with its tags, and the flown ship under it. */
export const PilotCell: React.FC<{
    entry: LeaderboardEntry;
    portraitFor: PortraitFor;
    shipClassName?: string;
}> = ({ entry, portraitFor, shipClassName }) => (
    <span className="flex min-w-0 max-w-full flex-col items-start gap-0.5">
        <span className="inline-flex min-w-0 max-w-full items-center gap-2">
            <span className={`truncate ${entry.isMe ? 'font-semibold' : ''}`}>
                {entry.username}
            </span>
            {entry.isGuest && <GuestTag />}
            {entry.isMe && <YouChip />}
        </span>
        {entry.ship && (
            <ShipTag ship={entry.ship} portraitFor={portraitFor} className={shipClassName} />
        )}
    </span>
);

/** A table row's score, and below `sm` the run's `detail` under it. */
export const ScoreCell: React.FC<{ score: number; detail: string }> = ({ score, detail }) => (
    <span className="flex flex-col items-end">
        <span className="tabular-nums">{score.toLocaleString()}</span>
        <span className="text-xs tabular-nums text-theme-text-secondary sm:hidden">{detail}</span>
    </span>
);
