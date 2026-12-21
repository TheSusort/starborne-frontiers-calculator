import { describe, it, expect } from 'vitest';
import {
    composeIncomingFactor,
    composeIncomingFactorWithBlock,
    composeDotReductionFactor,
    expectedIncomingFactor,
    mergeIncomingReductionParts,
} from '../damageComposition';

describe('expectedIncomingFactor', () => {
    it('is the plain buff channel when there is no crit reduction', () => {
        expect(expectedIncomingFactor(-20, 0, 100)).toBeCloseTo(0.8, 12);
        expect(expectedIncomingFactor(0, 0, 50)).toBe(1);
    });

    it('at a 100% crit rate applies the crit reduction in full', () => {
        expect(expectedIncomingFactor(0, 35, 100)).toBeCloseTo(0.65, 12);
    });

    it('at a 50% crit rate averages the non-crit and crit hit', () => {
        expect(expectedIncomingFactor(0, 40, 50)).toBeCloseTo(0.5 * 1 + 0.5 * 0.6, 12);
    });

    it('at a 0% crit rate ignores the crit reduction', () => {
        expect(expectedIncomingFactor(-10, 40, 0)).toBeCloseTo(0.9, 12);
    });

    it('floors each branch at the 70% non-defence cap', () => {
        expect(expectedIncomingFactor(-85, 40, 100)).toBeCloseTo(0.3, 12);
        expect(expectedIncomingFactor(-85, 0, 100)).toBeCloseTo(0.3, 12);
        // The floor binds on the product: 0.5 * 0.4 = 0.2 -> 0.3.
        expect(expectedIncomingFactor(-50, 60, 100)).toBeCloseTo(0.3, 12);
    });

    it('matches composeIncomingFactor on the crit branch', () => {
        expect(expectedIncomingFactor(-20, 35, 100)).toBe(
            composeIncomingFactor(-20, { passivePct: 0, separatePcts: [35] })
        );
    });
});

describe('composeIncomingFactorWithBlock (R202)', () => {
    it('equals the block as one more separate factor of the composition', () => {
        for (const parts of [
            { passivePct: 0, separatePcts: [20] },
            { passivePct: 65, separatePcts: [15] },
            { passivePct: 30, separatePcts: [] },
        ]) {
            expect(
                composeIncomingFactorWithBlock(composeIncomingFactor(-10, parts), 0.5)
            ).toBeCloseTo(
                composeIncomingFactor(-10, {
                    passivePct: parts.passivePct,
                    separatePcts: [...parts.separatePcts, 50],
                }),
                12
            );
        }
    });

    it('leaves a capped factor at the cap', () => {
        expect(composeIncomingFactorWithBlock(0.3, 0.5)).toBeCloseTo(0.3, 12);
    });

    it('adds the block into the victim implant reduction instead of multiplying it', () => {
        // Stealthed Voidshade (20%) wearer, Ironclad blocks 50%: implants sum to 70% → 0.30.
        const parts = { passivePct: 0, separatePcts: [], implantPct: 20 };
        const before = composeIncomingFactor(0, parts);
        expect(before).toBeCloseTo(0.8, 12);
        expect(composeIncomingFactorWithBlock(before, 0.5, parts)).toBeCloseTo(0.3, 12);
    });

    it('with an implant, equals the block joined into the implant sum', () => {
        for (const parts of [
            { passivePct: 0, separatePcts: [], implantPct: 12 },
            { passivePct: 25, separatePcts: [10], implantPct: 20 },
        ]) {
            expect(
                composeIncomingFactorWithBlock(composeIncomingFactor(-10, parts), 0.3, parts)
            ).toBeCloseTo(
                composeIncomingFactor(-10, { ...parts, implantPct: parts.implantPct + 30 }),
                12
            );
        }
    });

    it('with an implant, still floors at the cap', () => {
        const parts = { passivePct: 30, separatePcts: [], implantPct: 20 };
        const before = composeIncomingFactor(-20, parts);
        expect(composeIncomingFactorWithBlock(before, 0.5, parts)).toBeCloseTo(0.3, 12);
    });
});

describe('implant reductions add with each other (one category)', () => {
    it('two implants sum into one factor; a set or leader entry multiplies against them', () => {
        expect(
            composeIncomingFactor(0, { passivePct: 0, separatePcts: [], implantPct: 35 })
        ).toBeCloseTo(0.65, 12);
        expect(
            composeIncomingFactor(0, { passivePct: 0, separatePcts: [10], implantPct: 20 })
        ).toBeCloseTo(0.8 * 0.9, 12);
    });

    it('merge sums the implant bucket', () => {
        const merged = mergeIncomingReductionParts(
            { passivePct: 0, separatePcts: [], implantPct: 10 },
            { passivePct: 0, separatePcts: [5], implantPct: 15 }
        );
        expect(merged).toEqual({ passivePct: 0, separatePcts: [5], implantPct: 25 });
    });

    it('a DoT tick reads the implant bucket', () => {
        expect(
            composeDotReductionFactor({ passivePct: 20, separatePcts: [], implantPct: 30 })
        ).toBeCloseTo(0.8 * 0.7, 12);
    });
});

describe('an uncapped victim never takes a negative factor', () => {
    const uncapped = { passivePct: 120, separatePcts: [], uncapped: true as const };

    it('floors a passive sum past 100% at 0', () => {
        expect(composeIncomingFactor(0, uncapped)).toBe(0);
    });

    it('floors a buff channel past -100% at 0', () => {
        expect(composeIncomingFactor(-150, { ...uncapped, passivePct: 0 })).toBe(0);
    });

    it('floors the block-composed factor at 0', () => {
        expect(composeIncomingFactorWithBlock(-0.5, 0.2, { uncapped: true })).toBe(0);
    });
});
