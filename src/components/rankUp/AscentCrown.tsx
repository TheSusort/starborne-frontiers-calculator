import React from 'react';
import { MeterBar } from '../ui/MeterBar';
import { useCountUp } from './useCountUp';
import { fmt, fmtCompact } from './tierStyle';

interface AscentCrownProps {
    achievable: number;
    alreadyDone: number;
    bitsUsed: number;
    bitsAvailable: number;
    bitsShort: number;
    shipsShort: number;
    hasShips: boolean;
}

/** The top of the rank-up tower: how many ships finish, the XP bits it takes against what the
 *  player has, and what one more ship would need. */
export const AscentCrown: React.FC<AscentCrownProps> = ({
    achievable,
    alreadyDone,
    bitsUsed,
    bitsAvailable,
    bitsShort,
    shipsShort,
    hasShips,
}) => {
    const shown = useCountUp(achievable);
    const usedPct = bitsAvailable > 0 ? (bitsUsed / bitsAvailable) * 100 : 0;
    const bitsLimit = bitsShort > 0 && shipsShort === 0;

    const needs = [
        shipsShort > 0 && `${fmt(shipsShort)} more rank 1 ship${shipsShort === 1 ? '' : 's'}`,
        bitsShort > 0 && `${fmtCompact(bitsShort)} more XP bits`,
    ].filter(Boolean);

    return (
        <section
            className="relative overflow-hidden border border-dark-border bg-dark-lighter/60 px-5 py-6 sm:px-8"
            aria-labelledby="rankup-crown-title"
        >
            <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgb(var(--color-primary)),transparent)]"
            />
            <div
                aria-hidden
                className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[36rem] -translate-x-1/2 bg-[radial-gradient(closest-side,rgb(var(--color-primary)/0.16),transparent)]"
            />

            <div className="relative grid gap-6 md:grid-cols-[auto_1fr] md:items-end">
                <div>
                    <h2 id="rankup-crown-title" className="sr-only">
                        Result
                    </h2>
                    <div
                        className="font-[Orbitron] text-[clamp(4rem,10vw,6rem)] font-bold leading-none tabular-nums text-primary"
                        data-testid="rankup-achievable"
                    >
                        {Math.round(shown)}
                    </div>
                    <p className="mt-2 font-secondary text-sm uppercase tracking-[0.18em] text-theme-text">
                        Ship{achievable === 1 ? '' : 's'} to rank 6 · level 60
                    </p>
                    {alreadyDone > 0 && (
                        <p className="mt-1 text-xs text-theme-text-secondary">
                            plus {fmt(alreadyDone)} already there
                        </p>
                    )}
                </div>

                <div className="space-y-4 md:pl-8">
                    <div>
                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs uppercase tracking-[0.14em] text-theme-text-secondary">
                            <span>XP bits spent</span>
                            <span className="font-[Orbitron] normal-case tracking-normal tabular-nums text-theme-text">
                                {fmtCompact(bitsUsed)}
                                <span className="text-theme-text-secondary">
                                    {' '}
                                    / {fmtCompact(bitsAvailable)}
                                </span>
                            </span>
                        </div>
                        <MeterBar
                            percentage={usedPct}
                            label="XP bits spent"
                            fillClassName="bg-primary"
                            className="!h-1.5 !rounded-none"
                        />
                        <div className="mt-1 flex items-center justify-between gap-3 text-xs tabular-nums text-theme-text-secondary">
                            {bitsLimit ? (
                                <span className="inline-flex items-center gap-2 font-semibold uppercase tracking-[0.12em] text-red-300">
                                    <span className="relative flex h-2 w-2">
                                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60 motion-reduce:animate-none" />
                                        <span className="relative inline-flex h-2 w-2 rounded-full bg-red-400" />
                                    </span>
                                    Bits are the limit
                                </span>
                            ) : (
                                <span />
                            )}
                            <span>{fmt(Math.max(0, bitsAvailable - bitsUsed))} left over</span>
                        </div>
                    </div>

                    <div className="border-t border-dark-border pt-3 text-sm">
                        {hasShips ? (
                            <p className="text-theme-text-secondary">
                                <span className="font-secondary uppercase tracking-[0.14em] text-theme-text">
                                    Next ship
                                </span>{' '}
                                needs <span className="text-red-300">{needs.join(' and ')}</span>.
                            </p>
                        ) : (
                            <p className="text-theme-text-secondary">
                                No common or uncommon ships found. Import your game data to fill the
                                tower.
                            </p>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
};
