import React from 'react';

export type WaterfallTone = 'neutral' | 'gain' | 'loss' | 'total' | 'carry' | 'skipped';

export interface WaterfallRow {
    key: string;
    label: string;
    /** Quiet text under the label. */
    detail?: string;
    /** Where the bar starts on the shared scale. */
    from: number;
    /** Where the bar ends. Less than `from` draws a bar running leftwards from `from`. */
    to: number;
    /** Text at the right end of the row. */
    valueLabel: string;
    tone: WaterfallTone;
    /** Also draws a hatched part from `to` up to here, for the share of a total that was lost. */
    lossTo?: number;
}

interface WaterfallLadderProps {
    rows: readonly WaterfallRow[];
    /** The value at the right edge of the track. Defaults to the largest `from` or `to`. */
    scaleMax?: number;
    /** Also draws the part from 0 to `from` of each gain and loss row, faintly. */
    showCarry?: boolean;
    /** Names the chart for assistive tech. */
    label: string;
}

const HATCH =
    '[background-image:repeating-linear-gradient(135deg,rgb(248_113_113/0.9)_0_3px,transparent_3px_6px)] shadow-[inset_0_0_0_1px_rgb(248_113_113)]';

const BAR: Record<WaterfallTone, string> = {
    neutral: 'bg-theme-text-secondary',
    gain: 'bg-rarity-uncommon',
    loss: HATCH,
    total: 'bg-primary',
    carry: 'bg-theme-text-secondary/30',
    skipped: 'bg-theme-text-secondary/30',
};

const VALUE: Record<WaterfallTone, string> = {
    neutral: 'text-theme-text',
    gain: 'text-rarity-uncommon',
    loss: 'text-red-300',
    total: 'text-primary',
    carry: 'text-theme-text-secondary',
    skipped: 'text-theme-text-secondary',
};

const pct = (n: number, scale: number) => `${Math.max(0, Math.min(100, (n / scale) * 100))}%`;

/** Rows of bars drawn on one shared scale, each starting where the one before it ended, so a
 *  total can be read as a running sum. */
export const WaterfallLadder: React.FC<WaterfallLadderProps> = ({
    rows,
    scaleMax,
    showCarry = false,
    label,
}) => {
    const largest = Math.max(
        1e-9,
        ...rows.filter((r) => r.tone !== 'skipped').flatMap((r) => [r.from, r.to, r.lossTo ?? 0])
    );
    const scale = scaleMax && scaleMax > 0 ? scaleMax : largest;

    return (
        <ol aria-label={label} className="space-y-1">
            {rows.map((row) => {
                const lo = Math.min(row.from, row.to);
                const hi = Math.max(row.from, row.to);
                const step = row.tone === 'gain' || row.tone === 'loss';
                if (row.tone === 'skipped') {
                    return (
                        <li
                            key={row.key}
                            className="flex items-center justify-between gap-3 border border-dashed border-dark-border/60 px-3 py-1 text-[0.6875rem] text-theme-text-secondary"
                        >
                            <span className="truncate">{row.label}</span>
                            <span>skipped</span>
                        </li>
                    );
                }
                return (
                    <li
                        key={row.key}
                        className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-x-3 border border-dark-border/60 bg-dark/40 px-3 py-2 sm:grid-cols-[minmax(0,10rem)_1fr_6rem]"
                    >
                        <div className="min-w-0">
                            <div className="truncate text-sm text-theme-text">{row.label}</div>
                            {row.detail && (
                                <div className="truncate font-numeric text-[0.6875rem] tabular-nums text-theme-text-secondary">
                                    {row.detail}
                                </div>
                            )}
                        </div>
                        <div className="relative h-3 bg-dark-border/40">
                            {showCarry && step && row.from > 0 && (
                                <div
                                    className={`absolute inset-y-0 left-0 ${BAR.carry}`}
                                    style={{ width: pct(Math.min(row.from, row.to), scale) }}
                                />
                            )}
                            <div
                                className={`absolute inset-y-0 transition-[left,width] duration-700 ease-out motion-reduce:transition-none ${BAR[row.tone]}`}
                                style={{ left: pct(lo, scale), width: pct(hi - lo, scale) }}
                            />
                            {row.lossTo !== undefined && row.lossTo > hi && (
                                <div
                                    className={`absolute inset-y-0 transition-[left,width] duration-700 ease-out motion-reduce:transition-none ${HATCH}`}
                                    style={{
                                        left: pct(hi, scale),
                                        width: pct(row.lossTo - hi, scale),
                                    }}
                                />
                            )}
                        </div>
                        <div
                            className={`text-right font-numeric text-sm tabular-nums ${VALUE[row.tone]}`}
                        >
                            {row.valueLabel}
                        </div>
                    </li>
                );
            })}
        </ol>
    );
};
