import React from 'react';
import type { BossPattern, ContractKind } from '../../../../utils/arcade/assault/types';

const solid = { fill: 'currentColor', stroke: 'none' } as const;

const PATTERN_ART: Record<BossPattern, React.ReactNode> = {
    spiral: (
        <path d="M16 16c0-2 3-2.5 4 0 1.4 3.4-1.6 6.4-5 6-5-.6-7-6-4.6-10.2 2.8-4.8 9.6-5.6 13.2-1.8 2 2 2.9 4.6 2.8 7.2" />
    ),
    volley: <path d="M5 9h12M11 16h16M5 23h12" />,
    curtain: (
        <g {...solid}>
            {[7, 16, 25].flatMap((x) =>
                [7, 16, 25].map(
                    (y) =>
                        // The gap to fly through.
                        !(x === 25 && y === 16) && (
                            <circle key={`${x}-${y}`} cx={x} cy={y} r="2.6" />
                        )
                )
            )}
        </g>
    ),
    bloom: (
        <>
            <circle cx="16" cy="16" r="2.6" {...solid} />
            <path d="M16 5a11 11 0 0 1 9.5 5.5M26.9 17.5a11 11 0 0 1-7 8.8M13 26.6a11 11 0 0 1-7.8-8.1M5.7 12a11 11 0 0 1 6.3-6.3" />
        </>
    ),
    sweep: (
        <>
            <path d="M4 24L25 7" strokeWidth="4" />
            <path d="M14 27c6 0 11-4.5 12.5-10.5M26.5 16.5l2.3 4M26.5 16.5l-4 2.5" />
        </>
    ),
    crossfire: (
        <>
            <circle cx="16" cy="16" r="8" />
            <path d="M16 3v8M16 21v8M3 16h8M21 16h8" />
        </>
    ),
    summon: <path d="M16 4l4.5 8.5h-9zM7 17l4.5 8.5h-9zM25 17l4.5 8.5h-9z" {...solid} />,
};

const CONTRACT_ART: Record<ContractKind, React.ReactNode> = {
    swarm: (
        <path d="M16 3l4 7.5h-8zM8 12.5l4 7.5H4zM24 12.5l4 7.5h-8zM16 21l4 7.5h-8z" {...solid} />
    ),
    storm: <path d="M18.5 3L7 18h7.5L12 29l13-16.5h-8z" {...solid} />,
    elite: (
        <>
            <path d="M16 4l3.6 7.6 8.4 1-6.2 5.7 1.7 8.2L16 22.4l-7.5 4.1 1.7-8.2L4 12.6l8.4-1z" />
            <circle cx="16" cy="16" r="2.4" {...solid} />
        </>
    ),
    bare: (
        <>
            <path d="M16 3.5l10 3.8v8.2c0 6-4 10.3-10 13-6-2.7-10-7-10-13V7.3z" />
            <path d="M18 4l-4 8 4.5 4-4.5 5 2 7" />
        </>
    ),
};

const Mark: React.FC<{ className?: string; children: React.ReactNode }> = ({
    className = '',
    children,
}) => (
    <svg
        viewBox="0 0 32 32"
        aria-hidden="true"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
    >
        {children}
    </svg>
);

/** The mark of a boss's attack, drawn in the current colour. */
export const PatternEmblem: React.FC<{ pattern: BossPattern; className?: string }> = ({
    pattern,
    className,
}) => <Mark className={className}>{PATTERN_ART[pattern]}</Mark>;

/** The mark of a contract, drawn in the current colour. */
export const ContractEmblem: React.FC<{ kind: ContractKind; className?: string }> = ({
    kind,
    className,
}) => <Mark className={className}>{CONTRACT_ART[kind]}</Mark>;
