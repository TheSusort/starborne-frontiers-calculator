import React, { useId } from 'react';
import { TIER_STYLE, fmt } from './tierStyle';

interface FlowConnectorProps {
    /** Rank the ships leave; they arrive at `fromRank + 1`. */
    fromRank: number;
    /** Rank-ups that carry ships across this gap. */
    count: number;
}

const HEIGHT = 64;

/** The stream between two tiers of the rank-up tower: strands that rise from the lower tier's
 *  colour into the upper tier's, more of them the more ships cross, with the rank-up count on a
 *  plate in the middle. An idle gap is one faint dashed line. */
export const FlowConnector: React.FC<FlowConnectorProps> = ({ fromRank, count }) => {
    const gradientId = useId();
    const strands = count > 0 ? Math.min(14, Math.max(2, Math.ceil(Math.log2(count + 1)) * 2)) : 0;
    const spread = Math.min(46, 8 + strands * 3);

    return (
        <div className="relative" style={{ height: HEIGHT }} aria-hidden={count === 0}>
            <svg
                className="absolute inset-0 h-full w-full overflow-visible"
                viewBox={`0 0 100 ${HEIGHT}`}
                preserveAspectRatio="none"
            >
                <defs>
                    <linearGradient id={gradientId} x1="0" y1="1" x2="0" y2="0">
                        <stop offset="0%" style={{ stopColor: TIER_STYLE[fromRank].color }} />
                        <stop offset="100%" style={{ stopColor: TIER_STYLE[fromRank + 1].color }} />
                    </linearGradient>
                </defs>
                {strands === 0 ? (
                    <line
                        x1="50"
                        y1={HEIGHT}
                        x2="50"
                        y2="0"
                        className="stroke-dark-border"
                        strokeWidth="1"
                        strokeDasharray="2 4"
                        vectorEffect="non-scaling-stroke"
                    />
                ) : (
                    Array.from({ length: strands }, (_, i) => {
                        const t = strands === 1 ? 0.5 : i / (strands - 1);
                        const xBottom = 50 - spread + t * spread * 2;
                        const xTop = 50 - spread * 0.55 + t * spread * 1.1;
                        const d = `M ${xBottom} ${HEIGHT} C ${xBottom} ${HEIGHT * 0.45}, ${xTop} ${HEIGHT * 0.55}, ${xTop} 0`;
                        return (
                            <g key={i}>
                                <path
                                    d={d}
                                    fill="none"
                                    stroke={`url(#${gradientId})`}
                                    strokeOpacity="0.3"
                                    strokeWidth="1"
                                    vectorEffect="non-scaling-stroke"
                                />
                                <path
                                    d={d}
                                    fill="none"
                                    stroke={`url(#${gradientId})`}
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    vectorEffect="non-scaling-stroke"
                                    className="rankup-stream"
                                    style={{ animationDelay: `${-((i * 0.37) % 1.4)}s` }}
                                />
                            </g>
                        );
                    })
                )}
            </svg>
            {count > 0 && (
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border border-dark-border bg-dark/90 px-2.5 py-0.5 font-[Orbitron] text-xs tabular-nums tracking-wider text-theme-text shadow-[0_4px_14px_rgba(0,0,0,0.45)]">
                    <span className="text-theme-text-secondary">&times;</span>
                    {fmt(count)}
                    <span className="sr-only">
                        {' '}
                        rank-ups from rank {fromRank} to rank {fromRank + 1}
                    </span>
                </div>
            )}
        </div>
    );
};
