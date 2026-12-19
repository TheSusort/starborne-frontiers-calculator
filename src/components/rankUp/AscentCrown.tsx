import React from 'react';
import { MeterBar } from '../ui/MeterBar';
import { ResultCrown } from '../ui/ResultCrown';
import { AlertPulse } from '../ui/AlertPulse';
import { useCountUp } from '../../hooks/useCountUp';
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
        <ResultCrown
            value={Math.round(shown)}
            testId="rankup-achievable"
            caption={`Ship${achievable === 1 ? '' : 's'} to rank 6 · level 60`}
            sub={alreadyDone > 0 ? `plus ${fmt(alreadyDone)} already there` : undefined}
            alert={
                <>
                    <div>
                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs uppercase tracking-[0.14em] text-theme-text-secondary">
                            <span>XP bits spent</span>
                            <span className="font-numeric normal-case tracking-normal tabular-nums text-theme-text">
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
                            {bitsLimit ? <AlertPulse>Bits are the limit</AlertPulse> : <span />}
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
                </>
            }
        />
    );
};
