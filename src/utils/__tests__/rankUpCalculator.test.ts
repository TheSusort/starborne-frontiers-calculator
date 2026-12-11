import { describe, expect, it } from 'vitest';
import {
    BAND_BITS,
    calculateRankUps,
    fleetPool,
    Mainframes,
    PoolShip,
    remainingBandBits,
} from '../rankUpCalculator';

const NO_MF: Mainframes = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
const mf = (patch: Partial<Mainframes>): Mainframes => ({ ...NO_MF, ...patch });
const ships = (n: number, rank: number, level: number): PoolShip[] =>
    Array.from({ length: n }, () => ({ rank, level }));
const LOTS = 1e12;
const R5_TO_60 = BAND_BITS[5] + BAND_BITS[6];

describe('remainingBandBits', () => {
    it('charges the whole band from the base level', () => {
        expect(remainingBandBits(1, 1)).toBe(5_727);
        expect(remainingBandBits(4, 30)).toBe(92_590);
        expect(remainingBandBits(6, 50)).toBe(566_240);
    });

    it('charges only the levels left at rank 6, from the exact table', () => {
        expect(remainingBandBits(6, 55)).toBe(57_290 + 62_720 + 68_660 + 75_170 + 82_300);
        expect(remainingBandBits(6, 60)).toBe(0);
    });

    it('charges a partial share of a lower band', () => {
        const partial = remainingBandBits(2, 15);
        expect(partial).toBeGreaterThan(0);
        expect(partial).toBeLessThan(BAND_BITS[2]);
        expect(remainingBandBits(2, 20)).toBe(0);
    });
});

describe('fleetPool', () => {
    it('keeps common and uncommon ships and expands copies', () => {
        const pool = fleetPool([
            { rarity: 'common', rank: 2, level: 10, copies: 3 },
            { rarity: 'uncommon', rank: 5, level: 44 },
            { rarity: 'rare', rank: 1, level: 1, copies: 9 },
        ]);
        expect(pool).toEqual([
            { rank: 2, level: 10 },
            { rank: 2, level: 10 },
            { rank: 2, level: 10 },
            { rank: 5, level: 44 },
        ]);
    });
});

describe('calculateRankUps', () => {
    it('finishes a rank-5 ship with five rank-5 mainframes and exact bits', () => {
        const r = calculateRankUps(ships(1, 5, 40), R5_TO_60, mf({ 5: 5 }));
        expect(r.achievable).toBe(1);
        expect(r.plan.bitsNeeded).toBe(R5_TO_60);
    });

    it('is bits-limited one bit short, and says how many bits are missing', () => {
        const r = calculateRankUps(ships(1, 5, 40), R5_TO_60 - 1, mf({ 5: 5 }));
        expect(r.achievable).toBe(0);
        expect(r.next).toEqual({ bitsShort: 1, shipsShort: 0 });
    });

    it('uses ships as fodder when there are no mainframes', () => {
        const r = calculateRankUps(ships(6, 5, 40), LOTS, NO_MF);
        expect(r.achievable).toBe(1);
        const r5 = r.plan.steps.find((s) => s.rank === 5)!;
        expect(r5).toMatchObject({ count: 1, existingBases: 1, shipsAsFodder: 5 });
    });

    it('prefers mainframes over ships for fodder', () => {
        const r = calculateRankUps(ships(6, 5, 40), LOTS, mf({ 5: 5 }));
        const r5 = r.plan.steps.find((s) => s.rank === 5)!;
        expect(r5).toMatchObject({ mainframesUsed: 5, shipsAsFodder: 0 });
    });

    it('needs 720 rank-1 ships for one ship from scratch', () => {
        expect(calculateRankUps(ships(720, 1, 1), LOTS, NO_MF).achievable).toBe(1);
        const short = calculateRankUps(ships(719, 1, 1), LOTS, NO_MF);
        expect(short.achievable).toBe(0);
        expect(short.next.shipsShort).toBe(1);
    });

    it('picks the most-levelled ship as the base', () => {
        const r = calculateRankUps(
            [
                { rank: 6, level: 50 },
                { rank: 6, level: 59 },
            ],
            82_300,
            NO_MF
        );
        expect(r.achievable).toBe(1);
    });

    it('leaves finished ships out of the pool', () => {
        const r = calculateRankUps([{ rank: 6, level: 60 }], LOTS, NO_MF);
        expect(r).toMatchObject({ achievable: 0, alreadyDone: 1 });
    });

    it('returns zero for an empty pool; mainframes never replace the base', () => {
        // The rank-5 base must be a ship: 5 × 4 × 3 × 2 rank-1 ships under it.
        const r = calculateRankUps([], LOTS, mf({ 5: 100 }));
        expect(r.achievable).toBe(0);
        expect(r.next.shipsShort).toBe(120);
    });

    it('counts multiple ships across ranks with mainframes', () => {
        // k=1: 1 base + 5 fodder at rank 5, 4 of them mainframes → 2 rank-5 ships, made from
        // 2 rank-4 bases + 8 rank-4 mainframes. k=2: 8 rank-5 ships → 8 bases + 32 fodder at
        // rank 4, but 12 ships + 12 mainframes cover only 24.
        const r = calculateRankUps(ships(12, 4, 30), LOTS, mf({ 4: 12, 5: 4 }));
        expect(r.achievable).toBe(1);
        expect(r.plan.steps.find((s) => s.rank === 4)).toMatchObject({
            count: 2,
            existingBases: 2,
            mainframesUsed: 8,
            shipsAsFodder: 0,
        });
    });
});
