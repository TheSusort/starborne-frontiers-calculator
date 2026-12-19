import { describe, expect, it } from 'vitest';
import type { SelectedGameBuff } from '../../../types/calculator';
import {
    buildSpeedLadder,
    calculateBaseSpeedRange,
    calculateFinalSpeed,
    formatSpeed,
    judgeBaseSpeed,
    totalSpeedModifier,
} from '../speedCalculator';

const buff = (name: string, speed: number | undefined, stacks = 1): SelectedGameBuff => ({
    id: name,
    buffName: name,
    stacks,
    parsedEffects: speed === undefined ? {} : { speed },
    isStackable: stacks > 1,
});

describe('totalSpeedModifier / calculateFinalSpeed', () => {
    it('sums effect times stacks and ignores buffs without a speed effect', () => {
        const total = totalSpeedModifier([buff('a', 15, 2), buff('b', -10), buff('c', undefined)]);
        expect(total).toBe(20);
        expect(calculateFinalSpeed(100, total)).toBeCloseTo(120);
    });
});

describe('buildSpeedLadder', () => {
    const buffs = [
        buff('Haste', 30),
        buff('Slow', -20),
        buff('Noop', undefined),
        buff('Surge', 15, 2),
    ];

    it('starts at base, ends at final and skips buffs without a speed effect', () => {
        const { rows, final } = buildSpeedLadder(200, buffs);
        expect(rows.map((r) => r.key)).toEqual(['base', 'Haste', 'Slow', 'Surge', 'final']);
        expect(rows[0]).toMatchObject({ from: 0, to: 200, tone: 'neutral' });
        expect(rows.at(-1)).toMatchObject({ from: 0, to: final, tone: 'total' });
        expect(final).toBeCloseTo(200 * 1.4);
    });

    it('contributions add up to the final speed and chain from one row to the next', () => {
        const { rows, final } = buildSpeedLadder(200, buffs);
        const steps = rows.filter((r) => r.tone === 'gain' || r.tone === 'loss');
        const sum = 200 + steps.reduce((s, r) => s + r.delta, 0);
        expect(sum).toBeCloseTo(final);
        expect(steps[0].from).toBe(200);
        expect(steps[1].from).toBeCloseTo(steps[0].to);
        expect(steps[2].from).toBeCloseTo(steps[1].to);
        // 15% x 2 stacks of base 200
        expect(steps[2].delta).toBeCloseTo(60);
    });

    it('draws a loss leftwards and a gain rightwards', () => {
        const { rows } = buildSpeedLadder(200, buffs);
        const slow = rows.find((r) => r.key === 'Slow')!;
        const haste = rows.find((r) => r.key === 'Haste')!;
        expect(slow.tone).toBe('loss');
        expect(slow.to).toBeLessThan(slow.from);
        expect(haste.tone).toBe('gain');
        expect(haste.to).toBeGreaterThan(haste.from);
    });

    it('flags modifiers at or below -100% and never draws a negative position', () => {
        const result = buildSpeedLadder(100, [buff('Stasis', -120)]);
        expect(result.cancelled).toBe(true);
        for (const r of result.rows) {
            expect(r.from).toBeGreaterThanOrEqual(0);
            expect(r.to).toBeGreaterThanOrEqual(0);
        }
        expect(buildSpeedLadder(100, [buff('x', -100)]).cancelled).toBe(true);
        expect(buildSpeedLadder(100, [buff('x', -99)]).cancelled).toBe(false);
    });

    it('uses the largest running value as the scale', () => {
        const { scaleMax } = buildSpeedLadder(100, [buff('up', 50), buff('down', -30)]);
        expect(scaleMax).toBeCloseTo(150);
    });
});

describe('calculateBaseSpeedRange', () => {
    it('rounds the minimum up and the maximum down so the range lands inside the target', () => {
        const r = calculateBaseSpeedRange(150, 170, 35);
        if (r.kind !== 'range') throw new Error('expected a range');
        expect(r.exact.min).toBeCloseTo(111.11, 2);
        expect(r.exact.max).toBeCloseTo(125.93, 2);
        expect(r.whole).toEqual({ min: 112, max: 125 });
        expect(r.whole.min! * 1.35).toBeGreaterThanOrEqual(150);
        expect(r.whole.max! * 1.35).toBeLessThanOrEqual(170);
        // the naive roundings would escape the target
        expect(111 * 1.35).toBeLessThan(150);
        expect(126 * 1.35).toBeGreaterThan(170);
    });

    it('does not bump an exact whole bound past itself', () => {
        const r = calculateBaseSpeedRange(135, 270, 35);
        if (r.kind !== 'range') throw new Error('expected a range');
        expect(r.whole).toEqual({ min: 100, max: 200 });
    });

    it('reports a target that rounding empties', () => {
        // 150..151 at +35% is 111.11..111.85, with no whole number inside.
        const r = calculateBaseSpeedRange(150, 151, 35);
        expect(r.kind).toBe('empty');
        if (r.kind === 'empty') expect(r.exact.min).toBeCloseTo(111.11, 2);
        const fits = calculateBaseSpeedRange(150, 152, 35);
        expect(fits.kind).toBe('range');
    });

    it('treats null as no limit on that side', () => {
        const noMax = calculateBaseSpeedRange(150, null, 35);
        const noMin = calculateBaseSpeedRange(null, 170, 35);
        const open = calculateBaseSpeedRange(null, null, 35);
        if (noMax.kind !== 'range' || noMin.kind !== 'range' || open.kind !== 'range')
            throw new Error('expected ranges');
        expect(noMax.whole).toEqual({ min: 112, max: null });
        expect(noMin.whole).toEqual({ min: null, max: 125 });
        expect(open.whole).toEqual({ min: null, max: null });
    });

    it('rejects a multiplier at or below zero and a minimum above the maximum', () => {
        expect(calculateBaseSpeedRange(100, 150, -100).kind).toBe('cancelled');
        expect(calculateBaseSpeedRange(100, 150, -130).kind).toBe('cancelled');
        expect(calculateBaseSpeedRange(200, 150, 0).kind).toBe('inverted');
    });
});

describe('formatSpeed', () => {
    it('shows two decimals and drops trailing zeros', () => {
        expect(formatSpeed(120)).toBe('120');
        expect(formatSpeed(120.5)).toBe('120.5');
        expect(formatSpeed(111.1111)).toBe('111.11');
    });
});

describe('judgeBaseSpeed', () => {
    const exact = { min: 111.11, max: 125.93 };

    it('judges against the unrounded bounds', () => {
        expect(judgeBaseSpeed(112, exact)).toEqual({ status: 'fits', gap: 0 });
        // 111 is under the exact minimum even though it rounds to a nearby whole number
        const slow = judgeBaseSpeed(111, exact);
        expect(slow.status).toBe('slow');
        expect(slow.gap).toBeCloseTo(0.11, 2);
        const fast = judgeBaseSpeed(130, exact);
        expect(fast.status).toBe('fast');
        expect(fast.gap).toBeCloseTo(4.07, 2);
    });

    it('lets a ship sit exactly on a bound and ignores an open side', () => {
        expect(judgeBaseSpeed(100, { min: 100, max: 200 }).status).toBe('fits');
        expect(judgeBaseSpeed(200, { min: 100, max: 200 }).status).toBe('fits');
        expect(judgeBaseSpeed(1, { min: null, max: 50 }).status).toBe('fits');
        expect(judgeBaseSpeed(999, { min: 50, max: null }).status).toBe('fits');
    });
});
