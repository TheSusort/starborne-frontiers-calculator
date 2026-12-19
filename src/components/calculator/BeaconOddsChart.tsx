import React, { useMemo } from 'react';
import {
    CartesianGrid,
    Line,
    LineChart,
    ReferenceDot,
    ReferenceLine,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { BaseChart } from '../ui/charts/BaseChart';
import { ChartTooltip } from '../ui/charts/ChartTooltip';
import { LINE_CHART_MARGIN } from '../ui/charts/lineChartDefaults';
import type { BeaconType } from '../../utils/recruitmentCalculator';
import { formatChance, stackMarkerLabels } from '../../utils/calculators/recruitmentSummary';
import { BEACON_COLOR, BEACON_NAME } from './beaconStyle';

export interface OddsCurve {
    beaconType: BeaconType;
    /** Chance (0-1) at each pull count in `pulls`, same length and order. */
    chances: number[];
    pullsFor90: number;
}

export interface OwnedMarker {
    beaconType: BeaconType;
    owned: number;
    ownedChance: number;
}

interface BeaconOddsChartProps {
    /** Ascending whole pull counts, starting at 1; the last is the axis maximum. */
    pulls: number[];
    curves: OddsCurve[];
    /** Where the player's own beacon counts sit; kept apart from `curves` so a changed count does
     *  not rebuild the plotted data. */
    markers: OwnedMarker[];
}

const AXIS = { fill: '#9ca3af', fontSize: 11 } as const;
const GUIDE = '#9ca3af';
const LABEL_GAP = 8;
const LABEL_LINE_HEIGHT = 16;
/** Room above the plot for one 12px label line sitting `LABEL_GAP` above a dot at 100%. */
const LABEL_TOP_MARGIN = 24;

const formatPercent = (p: number) => `${Math.round(p * 100)}%`;

const logTicks = (max: number): number[] => {
    const ticks: number[] = [];
    for (let t = 1; t <= max; t *= 10) ticks.push(t);
    return ticks;
};

/** One odds curve per beacon on a log pulls axis, with dashed 90% and 99% guides, a dot where each
 *  curve crosses 90% and a ringed marker at the number of beacons owned. */
export const BeaconOddsChart: React.FC<BeaconOddsChartProps> = ({
    pulls,
    curves,
    markers: owned,
}) => {
    const max = pulls[pulls.length - 1] ?? 1;
    const data = useMemo(
        () =>
            pulls.map((n, i) => {
                const row: Record<string, number> = { n };
                for (const c of curves) row[c.beaconType] = c.chances[i];
                return row;
            }),
        [pulls, curves]
    );
    const summary = curves
        .map((c) => `${BEACON_NAME[c.beaconType]} reaches 90% after ${c.pullsFor90} pulls`)
        .join('; ');
    const markers = owned.filter((c) => c.owned > 0 && c.owned <= max);
    const labelLevels = stackMarkerLabels(markers.map((c) => c.owned));
    // A marker near 100% puts its label above the plot area, so the top margin holds the whole
    // label stack: the first label sits 8px above the dot and each level adds a line.
    const topMargin =
        markers.length > 0
            ? LABEL_TOP_MARGIN + LABEL_LINE_HEIGHT * Math.max(...labelLevels)
            : LINE_CHART_MARGIN.top;

    return (
        <div role="img" aria-label={`Odds by number of pulls. ${summary}.`}>
            <BaseChart height={300}>
                <LineChart data={data} margin={{ ...LINE_CHART_MARGIN, top: topMargin, right: 40 }}>
                    <CartesianGrid stroke="#374151" strokeOpacity={0.5} vertical={false} />
                    <XAxis
                        dataKey="n"
                        type="number"
                        scale="log"
                        domain={[1, max]}
                        allowDataOverflow
                        ticks={logTicks(max)}
                        tick={AXIS}
                        tickFormatter={(v: number) => v.toLocaleString('en')}
                        stroke="#374151"
                        label={{
                            value: 'pulls',
                            position: 'insideBottom',
                            offset: -6,
                            fill: GUIDE,
                            fontSize: 11,
                        }}
                        height={40}
                    />
                    <YAxis
                        domain={[0, 1]}
                        ticks={[0, 0.25, 0.5, 0.75, 1]}
                        tick={AXIS}
                        tickFormatter={formatPercent}
                        stroke="#374151"
                        width={44}
                    />
                    {[0.9, 0.99].map((level) => (
                        <ReferenceLine
                            key={level}
                            y={level}
                            stroke={GUIDE}
                            strokeDasharray="4 4"
                            strokeOpacity={0.6}
                            label={{
                                value: formatPercent(level),
                                position: 'right',
                                fill: GUIDE,
                                fontSize: 11,
                            }}
                        />
                    ))}
                    <Tooltip
                        content={
                            <ChartTooltip
                                labelFormatter={(label) =>
                                    `${Number(label).toLocaleString('en')} pulls`
                                }
                                formatter={(value, name) =>
                                    `${name}: ${(Number(value) * 100).toFixed(1)}%`
                                }
                            />
                        }
                    />
                    {curves.map((c) => (
                        <Line
                            key={c.beaconType}
                            dataKey={c.beaconType}
                            name={BEACON_NAME[c.beaconType]}
                            type="monotone"
                            stroke={BEACON_COLOR[c.beaconType]}
                            strokeWidth={2.5}
                            dot={false}
                            activeDot={{ r: 5 }}
                            isAnimationActive={false}
                        />
                    ))}
                    {curves.map((c) => (
                        <ReferenceDot
                            key={`${c.beaconType}-90`}
                            x={c.pullsFor90}
                            y={0.9}
                            r={3}
                            fill={BEACON_COLOR[c.beaconType]}
                            stroke="none"
                            ifOverflow="hidden"
                        />
                    ))}
                    {markers.map((c, i) => (
                        <ReferenceDot
                            key={`${c.beaconType}-own`}
                            x={c.owned}
                            y={c.ownedChance}
                            r={6}
                            fill="#111827"
                            stroke={BEACON_COLOR[c.beaconType]}
                            strokeWidth={2.5}
                            ifOverflow="hidden"
                            label={{
                                value: `${BEACON_NAME[c.beaconType]} · your ${c.owned.toLocaleString('en')}: ${formatChance(c.ownedChance)}`,
                                position: 'top',
                                offset: LABEL_GAP + labelLevels[i] * LABEL_LINE_HEIGHT,
                                fill: BEACON_COLOR[c.beaconType],
                                fontSize: 12,
                                fontWeight: 600,
                            }}
                        />
                    ))}
                </LineChart>
            </BaseChart>
        </div>
    );
};
