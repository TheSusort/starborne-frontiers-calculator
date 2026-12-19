import React from 'react';
import { formatSpeed, SpeedBounds, SpeedVerdict } from '../../utils/calculators/speedCalculator';

interface SpeedBandProps {
    /** The speed range being aimed for; `null` is no limit. */
    target: SpeedBounds;
    /** The base speeds that reach it, unrounded. */
    base: SpeedBounds;
    multiplier: number;
    /** The picked ship's base speed, drawn as a marker when set. */
    ship?: { speed: number; verdict: SpeedVerdict } | null;
}

const WIDTH = 600;
const PAD = 28;
const TARGET_Y = 34;
const BAND_H = 22;
const BASE_Y = 112;

const PRIMARY = 'rgb(var(--color-primary))';
const GAIN = '#a3e635';
const LOSS = '#f87171';

const MOTION = 'transition-all duration-700 ease-out motion-reduce:transition-none';

/** The target speed band over the base speed band on one shared axis, joined by a funnel that
 *  shows the multiplier between them. */
export const SpeedBand: React.FC<SpeedBandProps> = ({ target, base, multiplier, ship }) => {
    const finite = [target.min, target.max, base.min, base.max, ship?.speed ?? null].filter(
        (n): n is number => n !== null
    );
    const rawLo = Math.min(...finite);
    const rawHi = Math.max(...finite);
    const span = Math.max(rawHi - rawLo, rawHi * 0.1, 1);
    const lo = Math.max(0, rawLo - span * 0.35);
    const hi = rawHi + span * 0.35;
    const x = (n: number) => PAD + ((n - lo) / (hi - lo)) * (WIDTH - 2 * PAD);

    const band = (b: SpeedBounds) => {
        const left = b.min === null ? PAD : x(b.min);
        const right = b.max === null ? WIDTH - PAD : x(b.max);
        return { left, right: Math.max(right, left + 1.5) };
    };
    const t = band(target);
    const s = band(base);
    const markerColor = ship?.verdict.status === 'fits' ? GAIN : LOSS;

    return (
        <div className="overflow-x-auto">
            <svg
                viewBox={`0 0 ${WIDTH} 182`}
                className="min-w-[34rem] w-full"
                role="img"
                aria-label="Target speed band and the base speed band that reaches it"
            >
                <text x={PAD} y={14} className="fill-theme-text-secondary" fontSize={12}>
                    TARGET SPEED
                </text>
                <text
                    x={PAD}
                    y={BASE_Y + BAND_H + 38}
                    className="fill-theme-text-secondary"
                    fontSize={12}
                >
                    BASE SPEED
                </text>

                <polygon
                    points={`${t.left},${TARGET_Y + BAND_H} ${t.right},${TARGET_Y + BAND_H} ${s.right},${BASE_Y} ${s.left},${BASE_Y}`}
                    fill={PRIMARY}
                    fillOpacity={0.12}
                />
                <text
                    x={(t.left + t.right + s.left + s.right) / 4}
                    y={(TARGET_Y + BAND_H + BASE_Y) / 2 + 4}
                    textAnchor="middle"
                    className="fill-theme-text font-numeric"
                    fontSize={13}
                >
                    {`÷ ${formatSpeed(multiplier)}`}
                </text>

                <rect
                    className={MOTION}
                    style={{ x: t.left, width: t.right - t.left }}
                    y={TARGET_Y}
                    height={BAND_H}
                    fill={PRIMARY}
                    fillOpacity={0.35}
                    stroke={PRIMARY}
                    strokeDasharray={target.min === null || target.max === null ? '4 3' : undefined}
                />
                <rect
                    className={MOTION}
                    style={{ x: s.left, width: s.right - s.left }}
                    y={BASE_Y}
                    height={BAND_H}
                    fill={GAIN}
                    fillOpacity={0.3}
                    stroke={GAIN}
                    strokeDasharray={base.min === null || base.max === null ? '4 3' : undefined}
                />

                {target.min !== null && (
                    <text
                        x={t.left}
                        y={TARGET_Y - 6}
                        textAnchor="middle"
                        className="fill-theme-text font-numeric"
                        fontSize={12}
                    >
                        {formatSpeed(target.min)}
                    </text>
                )}
                {target.max !== null && (
                    <text
                        x={t.right}
                        y={TARGET_Y - 6}
                        textAnchor="middle"
                        className="fill-theme-text font-numeric"
                        fontSize={12}
                    >
                        {formatSpeed(target.max)}
                    </text>
                )}
                {base.min !== null && (
                    <text
                        x={s.left}
                        y={BASE_Y + BAND_H + 16}
                        textAnchor="middle"
                        className="fill-theme-text font-numeric"
                        fontSize={12}
                    >
                        {formatSpeed(base.min)}
                    </text>
                )}
                {base.max !== null && (
                    <text
                        x={s.right}
                        y={BASE_Y + BAND_H + 16}
                        textAnchor="middle"
                        className="fill-theme-text font-numeric"
                        fontSize={12}
                    >
                        {formatSpeed(base.max)}
                    </text>
                )}

                {ship && (
                    <g data-testid="speed-ship-marker">
                        <line
                            x1={x(ship.speed)}
                            x2={x(ship.speed)}
                            y1={BASE_Y - 8}
                            y2={BASE_Y + BAND_H + 6}
                            stroke={markerColor}
                            strokeWidth={2.5}
                        />
                        <polygon
                            points={`${x(ship.speed) - 5},${BASE_Y - 14} ${x(ship.speed) + 5},${BASE_Y - 14} ${x(ship.speed)},${BASE_Y - 6}`}
                            fill={markerColor}
                        />
                    </g>
                )}
            </svg>
        </div>
    );
};
