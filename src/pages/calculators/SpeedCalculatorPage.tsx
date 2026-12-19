import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalculatorLayout, PageLayout, SegmentedControl } from '../../components/ui';
import { Input } from '../../components/ui/Input';
import { AlertPulse } from '../../components/ui/AlertPulse';
import { ResultCrown } from '../../components/ui/ResultCrown';
import { WaterfallLadder } from '../../components/ui/charts/WaterfallLadder';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';
import { useShips } from '../../contexts/ShipsContext';
import { useInventory } from '../../contexts/InventoryProvider';
import { useEngineeringStats } from '../../hooks/useEngineeringStats';
import { useCountUp } from '../../hooks/useCountUp';
import { calculateTotalStats } from '../../utils/ship/statsCalculator';
import { Ship } from '../../types/ship';
import { ShipSelector } from '../../components/ship/ShipSelector';
import { SelectedGameBuff } from '../../types/calculator';
import { GameBuffPicker } from '../../components/calculator/GameBuffPicker';
import { SpeedBand } from '../../components/calculator/SpeedBand';
import { buildSkillBuffAutoFill, mergeAutoFill } from '../../utils/calculators/skillBuffAutoFill';
import {
    BaseSpeedRange,
    buildSpeedLadder,
    calculateBaseSpeedRange,
    formatSpeed,
    judgeBaseSpeed,
    SpeedBounds,
    totalSpeedModifier,
} from '../../utils/calculators/speedCalculator';

type Mode = 'final' | 'base';

const MODE_OPTIONS = [
    { value: 'final', label: 'Final speed' },
    { value: 'base', label: 'Base needed' },
] as const;

const BIG = 'text-[clamp(4rem,10vw,6rem)]';
const MEDIUM = 'text-[clamp(2.75rem,7vw,4.5rem)]';
const MESSAGE = 'text-[clamp(1.5rem,3.5vw,2.25rem)] !leading-tight';

/** An input that is empty means no limit. */
const parseLimit = (raw: string): number | null => {
    if (raw.trim() === '') return null;
    const n = parseFloat(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
};

const formatModifier = (n: number) => `${n >= 0 ? '+' : '-'}${formatSpeed(Math.abs(n))}%`;

const rangeText = ({ min, max }: SpeedBounds): string => {
    if (min !== null && max !== null) return `${formatSpeed(min)} – ${formatSpeed(max)}`;
    if (min !== null) return `${formatSpeed(min)}+`;
    if (max !== null) return `up to ${formatSpeed(max)}`;
    return 'Any';
};

const sizeFor = (text: string) => (text.length <= 6 ? BIG : text.length <= 11 ? MEDIUM : MESSAGE);

const SpeedCalculatorPage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { getShipById } = useShips();
    const { getGearPiece } = useInventory();
    const { getEngineeringStatsForShipType } = useEngineeringStats();
    const shipInitialized = useRef(false);

    const getInitialSpeed = (): number => {
        const shipId = searchParams.get('shipId');
        if (shipId) {
            const ship = getShipById(shipId);
            if (ship) {
                const engineeringStats = ship.type
                    ? getEngineeringStatsForShipType(ship.type)
                    : undefined;
                const statsBreakdown = calculateTotalStats(
                    ship.baseStats,
                    ship.equipment || {},
                    getGearPiece,
                    ship.refits,
                    ship.implants,
                    engineeringStats,
                    ship.id
                );
                return Math.round(statsBreakdown.final.speed);
            }
        }
        return 120;
    };

    const getInitialShip = (): Ship | null => {
        const shipId = searchParams.get('shipId');
        if (shipId) {
            return getShipById(shipId) ?? null;
        }
        return null;
    };

    const [mode, setMode] = useState<Mode>('final');
    const [initialSpeed] = useState(getInitialSpeed);
    const [selectedShip, setSelectedShip] = useState<Ship | null>(getInitialShip);
    const [baseSpeed, setBaseSpeed] = useState<number>(initialSpeed);
    const [buffs, setBuffs] = useState<SelectedGameBuff[]>([]);
    const [targetMin, setTargetMin] = useState<number | null>(100);
    const [targetMax, setTargetMax] = useState<number | null>(150);

    // Clear shipId from URL after initialization
    useEffect(() => {
        if (shipInitialized.current) return;
        shipInitialized.current = true;
        if (searchParams.has('shipId')) {
            searchParams.delete('shipId');
            setSearchParams(searchParams, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    const handleShipSelect = (ship: Ship) => {
        const engineeringStats = ship.type ? getEngineeringStatsForShipType(ship.type) : undefined;
        const statsBreakdown = calculateTotalStats(
            ship.baseStats,
            ship.equipment || {},
            getGearPiece,
            ship.refits,
            ship.implants,
            engineeringStats,
            ship.id
        );
        setSelectedShip(ship);
        setBaseSpeed(Math.round(statsBreakdown.final.speed));
        const { selfBuffs } = buildSkillBuffAutoFill(ship);
        setBuffs((prev) => mergeAutoFill(prev, selfBuffs));
    };

    const totalModifier = totalSpeedModifier(buffs);
    const ladder = buildSpeedLadder(baseSpeed, buffs);
    const range = calculateBaseSpeedRange(targetMin, targetMax, totalModifier);
    const shownFinal = useCountUp(ladder.cancelled ? 0 : ladder.final);

    const modifierFigure = {
        label: 'Total modifier',
        value: formatModifier(totalModifier),
        tone: totalModifier >= 0 ? ('good' as const) : ('bad' as const),
    };

    const sidebar = (
        <>
            <SegmentedControl
                label="Mode"
                value={mode}
                options={MODE_OPTIONS}
                onChange={(v) => setMode(v as Mode)}
            />
            <ShipSelector selected={selectedShip} onSelect={handleShipSelect} variant="compact" />
            {mode === 'final' ? (
                <Input
                    label="Base speed"
                    type="number"
                    value={baseSpeed}
                    className="font-numeric tabular-nums"
                    onChange={(e) => setBaseSpeed(parseInt(e.target.value) || 0)}
                    min="0"
                    step="1"
                />
            ) : (
                <div className="space-y-3">
                    <h3 className="text-xs uppercase tracking-[0.16em] text-theme-text-secondary">
                        Target speed
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                        <Input
                            label="Minimum"
                            type="number"
                            min="0"
                            placeholder="No limit"
                            value={targetMin ?? ''}
                            className="font-numeric tabular-nums"
                            onChange={(e) => setTargetMin(parseLimit(e.target.value))}
                        />
                        <Input
                            label="Maximum"
                            type="number"
                            min="0"
                            placeholder="No limit"
                            value={targetMax ?? ''}
                            className="font-numeric tabular-nums"
                            onChange={(e) => setTargetMax(parseLimit(e.target.value))}
                        />
                    </div>
                    <p className="text-xs text-theme-text-secondary">
                        Leave a field empty for no limit on that side.
                    </p>
                </div>
            )}
            <GameBuffPicker
                label="Speed buffs"
                relevantStats={['speed']}
                noEffectLabel="No speed effect"
                value={buffs}
                onChange={setBuffs}
            />
        </>
    );

    return (
        <>
            <Seo {...SEO_CONFIG.speed} />
            <PageLayout
                title="Speed Calculator"
                description="Calculate ship speed with buffs and debuffs, or find the base speed needed to achieve target speeds."
            >
                <CalculatorLayout aside={sidebar} asideClassName="space-y-5">
                    {mode === 'final' ? (
                        <FinalSpeedResults
                            baseSpeed={baseSpeed}
                            totalModifier={totalModifier}
                            ladder={ladder}
                            shown={shownFinal}
                            modifierFigure={modifierFigure}
                        />
                    ) : (
                        <BaseNeededResults
                            range={range}
                            targetMin={targetMin}
                            targetMax={targetMax}
                            totalModifier={totalModifier}
                            ship={
                                selectedShip ? { name: selectedShip.name, speed: baseSpeed } : null
                            }
                            modifierFigure={modifierFigure}
                        />
                    )}
                </CalculatorLayout>
            </PageLayout>
        </>
    );
};

type Figure = { label: string; value: string; tone: 'good' | 'bad' };

const FinalSpeedResults: React.FC<{
    baseSpeed: number;
    totalModifier: number;
    ladder: ReturnType<typeof buildSpeedLadder>;
    shown: number;
    modifierFigure: Figure;
}> = ({ baseSpeed, totalModifier, ladder, shown, modifierFigure }) => {
    const text = ladder.cancelled ? 'Modifiers cancel all speed' : formatSpeed(shown);
    return (
        <>
            <ResultCrown
                testId="speed-crown-value"
                value={text}
                valueClassName={ladder.cancelled ? MESSAGE : sizeFor(text)}
                caption="Final speed"
                sub={
                    <span className="font-numeric tabular-nums">
                        {formatSpeed(baseSpeed)} × (1 {totalModifier >= 0 ? '+' : '−'}{' '}
                        {formatSpeed(Math.abs(totalModifier))}%) = {formatSpeed(ladder.final)}
                    </span>
                }
                figures={[{ label: 'Base speed', value: formatSpeed(baseSpeed) }, modifierFigure]}
            />
            <section aria-labelledby="speed-ladder-title" className="space-y-3">
                <h2
                    id="speed-ladder-title"
                    className="font-secondary text-sm uppercase tracking-[0.18em] text-theme-text"
                >
                    The speed ladder
                </h2>
                <WaterfallLadder
                    label="Speed from base to final"
                    rows={ladder.rows}
                    scaleMax={ladder.scaleMax}
                />
            </section>
        </>
    );
};

const BaseNeededResults: React.FC<{
    range: BaseSpeedRange;
    targetMin: number | null;
    targetMax: number | null;
    totalModifier: number;
    ship: { name: string; speed: number } | null;
    modifierFigure: Figure;
}> = ({ range, targetMin, targetMax, totalModifier, ship, modifierFigure }) => {
    const target = { min: targetMin, max: targetMax };
    let value = '';
    let message: string | null = null;
    if (range.kind === 'cancelled') message = 'Modifiers cancel all speed';
    else if (range.kind === 'inverted') message = 'Minimum is above maximum';
    else if (range.kind === 'empty') message = 'No whole base speed fits';
    else value = rangeText(range.whole);

    const exactText =
        range.kind === 'range' || range.kind === 'empty'
            ? `Exact: ${rangeText(range.exact)}`
            : undefined;
    const verdict =
        ship && (range.kind === 'range' || range.kind === 'empty')
            ? judgeBaseSpeed(ship.speed, range.exact)
            : null;

    return (
        <>
            <ResultCrown
                testId="speed-crown-value"
                value={<span title={exactText}>{message ?? value}</span>}
                valueClassName={message ? MESSAGE : sizeFor(value)}
                caption="Base speed needed"
                sub={
                    range.kind === 'empty'
                        ? `The target is too narrow: exact range ${rangeText(range.exact)}.`
                        : exactText
                }
                figures={[
                    { label: 'Target', value: rangeText(target) },
                    modifierFigure,
                    ...(range.kind === 'range' || range.kind === 'empty'
                        ? [
                              {
                                  label: 'Multiplier',
                                  value: `× ${formatSpeed(range.multiplier)}`,
                                  tone: undefined,
                              },
                          ]
                        : []),
                ]}
            />
            {(range.kind === 'range' || range.kind === 'empty') && (
                <section aria-labelledby="speed-band-title" className="space-y-3">
                    <h2
                        id="speed-band-title"
                        className="font-secondary text-sm uppercase tracking-[0.18em] text-theme-text"
                    >
                        The speed band
                    </h2>
                    <div className="card">
                        <SpeedBand
                            target={target}
                            base={range.exact}
                            multiplier={range.multiplier}
                            ship={ship && verdict ? { speed: ship.speed, verdict } : null}
                        />
                        {ship && verdict && (
                            <div
                                className="mt-2 flex flex-wrap items-center gap-x-3 text-sm"
                                data-testid="speed-ship-verdict"
                            >
                                <span className="text-theme-text-secondary">
                                    {ship.name} base speed{' '}
                                    <span className="font-numeric tabular-nums text-theme-text">
                                        {formatSpeed(ship.speed)}
                                    </span>
                                </span>
                                {verdict.status === 'fits' ? (
                                    <span className="text-xs font-semibold uppercase tracking-[0.12em] text-rarity-uncommon">
                                        fits
                                    </span>
                                ) : (
                                    <AlertPulse>
                                        {formatSpeed(verdict.gap)} too{' '}
                                        {verdict.status === 'slow' ? 'slow' : 'fast'}
                                    </AlertPulse>
                                )}
                            </div>
                        )}
                    </div>
                </section>
            )}
            {range.kind === 'cancelled' && (
                <p className="text-sm text-theme-text-secondary">
                    Total modifier is {formatModifier(totalModifier)}. Remove a slowing effect to
                    see a base speed.
                </p>
            )}
        </>
    );
};

export default SpeedCalculatorPage;
