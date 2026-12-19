import type { SelectedGameBuff } from '../../types/calculator';
import type { WaterfallRow } from '../../components/ui/charts/WaterfallLadder';

/** Final speed is base × (1 + total% / 100). The total is the sum of every buff's speed effect
 *  times its stacks. */
export const totalSpeedModifier = (buffs: readonly SelectedGameBuff[]): number =>
    buffs.reduce((sum, b) => sum + (b.parsedEffects.speed ?? 0) * b.stacks, 0);

export const calculateFinalSpeed = (baseSpeed: number, totalModifier: number): number =>
    baseSpeed * (1 + totalModifier / 100);

/** Two decimals with trailing zeros dropped: 120, 120.5, 111.11. */
export const formatSpeed = (n: number): string => String(Number(n.toFixed(2)));

export interface SpeedLadderRow extends WaterfallRow {
    /** The signed change this row adds to the running total (0 on the base and final rows). */
    delta: number;
}

export interface SpeedLadder {
    rows: SpeedLadderRow[];
    final: number;
    /** The largest running value, the right edge of the shared scale. */
    scaleMax: number;
    /** The modifiers remove all speed (total at or below -100%). */
    cancelled: boolean;
}

const signed = (n: number): string => `${n >= 0 ? '+' : '-'}${formatSpeed(Math.abs(n))}`;

/** A ladder from base speed through each buff that has a speed effect (in the given order) to
 *  the final speed. Positions are clamped to zero so a speed cancelled below nothing still
 *  draws; `delta` and `valueLabel` keep the true figures. */
export const buildSpeedLadder = (
    baseSpeed: number,
    buffs: readonly SelectedGameBuff[]
): SpeedLadder => {
    const clamp = (n: number) => Math.max(0, n);
    const rows: SpeedLadderRow[] = [
        {
            key: 'base',
            label: 'Base speed',
            from: 0,
            to: clamp(baseSpeed),
            valueLabel: formatSpeed(baseSpeed),
            tone: 'neutral',
            delta: 0,
        },
    ];

    let running = baseSpeed;
    let scaleMax = clamp(baseSpeed);
    for (const buff of buffs) {
        const effect = buff.parsedEffects.speed;
        if (!effect) continue;
        const delta = (baseSpeed * effect * buff.stacks) / 100;
        const next = running + delta;
        rows.push({
            key: buff.id,
            label: buff.buffName,
            detail: `${effect > 0 ? '+' : ''}${effect}%${buff.stacks > 1 ? ` × ${buff.stacks}` : ''}`,
            from: clamp(running),
            to: clamp(next),
            valueLabel: signed(delta),
            tone: delta >= 0 ? 'gain' : 'loss',
            delta,
        });
        running = next;
        scaleMax = Math.max(scaleMax, clamp(running));
    }

    const modifier = totalSpeedModifier(buffs);
    const final = calculateFinalSpeed(baseSpeed, modifier);
    rows.push({
        key: 'final',
        label: 'Final speed',
        from: 0,
        to: clamp(final),
        valueLabel: formatSpeed(final),
        tone: 'total',
        delta: 0,
    });

    return { rows, final, scaleMax, cancelled: 1 + modifier / 100 <= 0 };
};

export interface SpeedBounds {
    min: number | null;
    max: number | null;
}

export type BaseSpeedRange =
    | {
          kind: 'range';
          multiplier: number;
          /** Unrounded bounds; `null` is no limit on that side. */
          exact: SpeedBounds;
          /** Whole-number bounds that, multiplied back, stay inside the target. */
          whole: SpeedBounds;
      }
    | { kind: 'empty'; multiplier: number; exact: SpeedBounds }
    | { kind: 'cancelled' }
    | { kind: 'inverted' };

// Absorbs float noise so a bound that is whole in exact arithmetic (135 / 1.35) is not pushed
// to the next integer.
const EPSILON = 1e-9;

/** The base speeds that reach a target range at a given total modifier. A `null` target side is
 *  no limit. The whole-number range rounds the minimum up and the maximum down, so every whole
 *  base in it lands inside the target. */
export const calculateBaseSpeedRange = (
    targetMin: number | null,
    targetMax: number | null,
    totalModifier: number
): BaseSpeedRange => {
    const multiplier = 1 + totalModifier / 100;
    if (multiplier <= 0) return { kind: 'cancelled' };
    if (targetMin !== null && targetMax !== null && targetMin > targetMax) {
        return { kind: 'inverted' };
    }

    const exact: SpeedBounds = {
        min: targetMin === null ? null : targetMin / multiplier,
        max: targetMax === null ? null : targetMax / multiplier,
    };
    const whole: SpeedBounds = {
        min: exact.min === null ? null : Math.ceil(exact.min - EPSILON),
        max: exact.max === null ? null : Math.floor(exact.max + EPSILON),
    };
    if (whole.min !== null && whole.max !== null && whole.min > whole.max) {
        return { kind: 'empty', multiplier, exact };
    }
    return { kind: 'range', multiplier, exact, whole };
};

export interface SpeedVerdict {
    status: 'fits' | 'slow' | 'fast';
    /** How far outside the nearest bound, 0 when it fits. */
    gap: number;
}

/** Whether a ship's base speed sits inside the unrounded base range. */
export const judgeBaseSpeed = (baseSpeed: number, exact: SpeedBounds): SpeedVerdict => {
    if (exact.min !== null && baseSpeed < exact.min - EPSILON) {
        return { status: 'slow', gap: exact.min - baseSpeed };
    }
    if (exact.max !== null && baseSpeed > exact.max + EPSILON) {
        return { status: 'fast', gap: baseSpeed - exact.max };
    }
    return { status: 'fits', gap: 0 };
};
