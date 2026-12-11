import React from 'react';
import { Star } from 'lucide-react';
import { HexTile } from '../ui/HexTile';
import { RankStep, MAX_RANK, baseLevel, capLevel } from '../../utils/rankUpCalculator';
import { TIER_STYLE, fmt } from './tierStyle';

interface TierRowProps {
    rank: number;
    /** Ships of this rank in the pool (finished rank-6 ships excluded). */
    owned: number;
    step: RankStep | undefined;
    /** Ships of this rank made by the rank-ups one tier down. */
    madeFromBelow: number;
    /** Shown when this tier is what stops one more ship. */
    shortfall?: string;
}

const Stars: React.FC<{ rank: number }> = ({ rank }) => (
    <div className="flex gap-0.5" aria-label={`${rank} of ${MAX_RANK} stars`}>
        {Array.from({ length: MAX_RANK }, (_, i) => (
            <Star
                key={i}
                size={11}
                strokeWidth={1.5}
                className={i < rank ? TIER_STYLE[rank].text : 'text-dark-border'}
                fill={i < rank ? 'currentColor' : 'none'}
                aria-hidden
            />
        ))}
    </div>
);

/** One rank of the tower: the rank emblem, what the plan feeds into it (owned ships, mainframes,
 *  ships made one rank down) as a proportional bar, and the XP bits it costs. */
export const TierRow: React.FC<TierRowProps> = ({
    rank,
    owned,
    step,
    madeFromBelow,
    shortfall,
}) => {
    const style = TIER_STYLE[rank];
    const isTop = rank === MAX_RANK;
    const count = step?.count ?? 0;
    const ownedUsed = step ? step.existingBases + step.shipsAsFodder : 0;
    const mainframes = step?.mainframesUsed ?? 0;
    const total = ownedUsed + mainframes + madeFromBelow;
    const active = count > 0;
    const below = TIER_STYLE[Math.max(1, rank - 1)];

    const segments = [
        { key: 'owned', value: ownedUsed, style: { backgroundColor: style.color } },
        {
            key: 'mainframes',
            value: mainframes,
            style: {
                backgroundImage: `repeating-linear-gradient(135deg, ${style.color} 0 3px, transparent 3px 6px)`,
                boxShadow: `inset 0 0 0 1px ${style.color}`,
            },
        },
        {
            key: 'made',
            value: madeFromBelow,
            style: { backgroundColor: below.color, opacity: 0.55 },
        },
    ].filter((s) => s.value > 0);

    const action = isTop
        ? `${fmt(count)} levelled ${baseLevel(rank)} to ${capLevel(rank)}`
        : `${fmt(count)} rank-up${count === 1 ? '' : 's'} to rank ${rank + 1}`;

    return (
        <div
            className={`relative grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 border px-4 py-3 transition-colors duration-300 sm:grid-cols-[11rem_1fr_8rem] ${
                shortfall
                    ? 'border-red-400/60 bg-red-500/[0.06] shadow-[0_6px_24px_-8px_rgba(248,113,113,0.45)]'
                    : active
                      ? 'border-dark-border bg-dark-lighter/70'
                      : 'border-dark-border/60 bg-dark/40'
            }`}
            data-testid={`rank-tier-${rank}`}
        >
            <div className={`flex items-center gap-3 ${active || shortfall ? '' : 'opacity-60'}`}>
                <div className="h-11 w-10 shrink-0">
                    <HexTile rimClassName={style.rim} faceClassName="bg-dark">
                        <span
                            className={`flex h-full w-full items-center justify-center font-[Orbitron] text-base font-bold ${style.text}`}
                        >
                            {rank}
                        </span>
                    </HexTile>
                </div>
                <div className="min-w-0">
                    <div className="font-secondary text-sm uppercase tracking-[0.14em] text-theme-text">
                        Rank {rank}
                    </div>
                    <Stars rank={rank} />
                    <div className="mt-0.5 text-xs tabular-nums text-theme-text-secondary">
                        Lv {baseLevel(rank)}-{capLevel(rank)} · own {fmt(owned)}
                    </div>
                </div>
            </div>

            <div className="col-span-2 min-w-0 sm:col-span-1">
                {active ? (
                    <>
                        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                            <span className="text-theme-text">{action}</span>
                            <span className="text-xs tabular-nums text-theme-text-secondary">
                                {fmt(total)} ship{total === 1 ? '' : 's'} in
                            </span>
                        </div>
                        <div
                            className="flex h-2.5 w-full gap-px overflow-hidden bg-dark-border/50"
                            role="img"
                            aria-label={`${fmt(ownedUsed)} owned, ${fmt(mainframes)} mainframes, ${fmt(madeFromBelow)} made from rank ${rank - 1}`}
                        >
                            {segments.map((s) => (
                                <div
                                    key={s.key}
                                    className="h-full transition-[flex-grow] duration-700 ease-out motion-reduce:transition-none"
                                    style={{ ...s.style, flexGrow: s.value, flexBasis: 0 }}
                                />
                            ))}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs tabular-nums text-theme-text-secondary">
                            {ownedUsed > 0 && <span>{fmt(ownedUsed)} owned</span>}
                            {mainframes > 0 && <span>{fmt(mainframes)} mainframes</span>}
                            {madeFromBelow > 0 && (
                                <span>
                                    {fmt(madeFromBelow)} from rank {rank - 1}
                                </span>
                            )}
                        </div>
                    </>
                ) : (
                    <div className="text-sm text-theme-text-secondary/70">Not needed</div>
                )}
                {shortfall && (
                    <div className="mt-2 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-red-300">
                        <span className="relative flex h-2 w-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60 motion-reduce:animate-none" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-red-400" />
                        </span>
                        {shortfall}
                    </div>
                )}
            </div>

            <div
                className={`col-start-2 row-start-1 text-right sm:col-start-auto sm:row-start-auto ${active ? '' : 'opacity-40'}`}
            >
                <div className="font-[Orbitron] text-sm tabular-nums text-theme-text">
                    {active ? fmt(step?.bits ?? 0) : '-'}
                </div>
                <div className="text-[0.7rem] uppercase tracking-[0.14em] text-theme-text-secondary">
                    XP bits
                </div>
            </div>
        </div>
    );
};
