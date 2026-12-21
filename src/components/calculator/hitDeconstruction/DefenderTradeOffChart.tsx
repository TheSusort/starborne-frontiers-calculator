import React, { useEffect, useMemo, useState } from 'react';
import {
    CartesianGrid,
    Line,
    LineChart,
    ReferenceArea,
    ReferenceDot,
    ReferenceLine,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { RangeSlider } from '../../ui/RangeSlider';
import { BaseChart, ChartTooltip, LINE_CHART_MARGIN, chartLineDefaults } from '../../ui/charts';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { formatCount } from '../../../utils/calculators/damageDeconstruction';
import {
    CRIT_DAMAGE_CAP as MAX_CRIT_DAMAGE,
    attackAtCritDamage,
    tradeOffCurve,
} from '../../../utils/calculators/defenderDeconstruction';

const DEFAULT_CRIT_DAMAGE = 150;
const CHART_HEIGHT = 320;

interface DefenderTradeOffChartProps {
    /** Attack × crit multiplier of the observed crit. */
    critProduct: number;
    /** The picked attacker's level 60 attack. */
    baseAttack?: number;
    /** Two hits: the attack and crit damage they solve. */
    solved?: { attack: number; critDamage: number };
}

const clampCrit = (n: number) => Math.max(0, Math.min(MAX_CRIT_DAMAGE, n));

/** Every attack / crit damage pair that lands the observed crit, with a slider to read one off. */
export const DefenderTradeOffChart: React.FC<DefenderTradeOffChartProps> = ({
    critProduct,
    baseAttack,
    solved,
}) => {
    const colors = useThemeColors();
    const [critDamage, setCritDamage] = useState(DEFAULT_CRIT_DAMAGE);

    const solvedCrit = solved?.critDamage;
    useEffect(() => {
        if (solvedCrit !== undefined) setCritDamage(clampCrit(solvedCrit));
    }, [solvedCrit]);

    const data = useMemo(
        () => tradeOffCurve(critProduct, { maxCritDamage: MAX_CRIT_DAMAGE }),
        [critProduct]
    );
    const low = data[0].attack;
    const high = data[data.length - 1].attack;
    const markerAttack = attackAtCritDamage(critProduct, critDamage);
    // Drawn only when it falls on the plotted range; outside it the crown's warning speaks.
    const hasBase = baseAttack !== undefined && baseAttack > low && baseAttack <= high;

    return (
        <div className="space-y-3">
            <p
                className="font-numeric text-lg tabular-nums text-theme-text"
                data-testid="tradeoff-readout"
                aria-live="polite"
            >
                At <span className="text-primary">{formatCount(markerAttack)}</span> attack →{' '}
                <span className="text-primary">{Math.round(critDamage)}%</span> crit damage
            </p>
            <RangeSlider
                label="Crit damage"
                min={0}
                max={MAX_CRIT_DAMAGE}
                value={critDamage}
                onChange={setCritDamage}
            />
            <BaseChart height={CHART_HEIGHT}>
                <LineChart data={data} margin={LINE_CHART_MARGIN}>
                    <CartesianGrid strokeDasharray="3 3" stroke={colors.gridStroke} />
                    <XAxis
                        type="number"
                        dataKey="attack"
                        domain={['dataMin', 'dataMax']}
                        tickFormatter={(v: number) => formatCount(v)}
                        tick={{ fill: colors.text }}
                        label={{
                            value: 'Attack',
                            position: 'insideBottom',
                            offset: -8,
                            fill: colors.text,
                        }}
                    />
                    <YAxis
                        type="number"
                        domain={[0, MAX_CRIT_DAMAGE]}
                        allowDataOverflow
                        tick={{ fill: colors.text }}
                        label={{
                            value: 'Crit damage (%)',
                            angle: -90,
                            position: 'insideLeft',
                            fill: colors.text,
                        }}
                    />
                    <Tooltip
                        content={
                            <ChartTooltip
                                labelFormatter={(label) => `${formatCount(Number(label))} attack`}
                                formatter={(value) => `${Math.round(Number(value))}% crit damage`}
                            />
                        }
                    />
                    {hasBase && (
                        <ReferenceArea
                            x1={low}
                            x2={baseAttack}
                            fill="#ef4444"
                            fillOpacity={0.12}
                            ifOverflow="hidden"
                        />
                    )}
                    {hasBase && (
                        <ReferenceLine
                            x={baseAttack}
                            stroke="#ef4444"
                            strokeDasharray="4 4"
                            label={{
                                value: 'level 60 base',
                                position: 'top',
                                fill: colors.textSecondary,
                                fontSize: 11,
                            }}
                        />
                    )}
                    <Line
                        type="monotone"
                        dataKey="critDamage"
                        name="Crit damage"
                        stroke={colors.primary}
                        isAnimationActive={false}
                        {...chartLineDefaults(colors.primary)}
                    />
                    {solved && (
                        <ReferenceDot
                            x={solved.attack}
                            y={solved.critDamage}
                            r={9}
                            fill="none"
                            stroke="#60a5fa"
                            strokeWidth={2}
                            ifOverflow="hidden"
                        />
                    )}
                    <ReferenceDot
                        x={markerAttack}
                        y={critDamage}
                        r={5}
                        fill={colors.primary}
                        stroke={colors.bg}
                        strokeWidth={2}
                        ifOverflow="hidden"
                    />
                </LineChart>
            </BaseChart>
            {hasBase && (
                <p className="text-[0.6875rem] text-theme-text-secondary">
                    Left of the level 60 base is shaded: gear only adds attack, so the attacker
                    probably sits to the right.
                </p>
            )}
        </div>
    );
};
