import { describe, expect, it } from 'vitest';
import type { GearPiece } from '../../../types/gear';
import { expectedUpgrade } from '../expectedUpgrade';
import { simulateUpgrade } from '../potentialCalculator';

const piece = (overrides: Partial<GearPiece>): GearPiece => ({
    id: 'p',
    slot: 'sensor',
    level: 0,
    stars: 5,
    rarity: 'legendary',
    mainStat: { name: 'attack', value: 8, type: 'percentage' },
    subStats: [
        { name: 'crit', value: 7, type: 'percentage' },
        { name: 'hp', value: 6, type: 'percentage' },
        { name: 'speed', value: 4, type: 'flat' },
        { name: 'hacking', value: 7, type: 'flat' },
    ],
    setBonus: 'ATTACK',
    ...overrides,
});

const totals = (p: GearPiece) => {
    const sums: Record<string, number> = {};
    for (const s of [p.mainStat!, ...p.subStats]) {
        const key = `${s.name}:${s.type}`;
        sums[key] = (sums[key] ?? 0) + s.value;
    }
    return sums;
};

describe('expectedUpgrade', () => {
    it.each<[string, Partial<GearPiece>]>([
        ['legendary', {}],
        ['epic', { rarity: 'epic', subStats: piece({}).subStats.slice(0, 3) }],
        ['half-levelled epic', { rarity: 'epic', level: 8, subStats: piece({}).subStats.slice(1) }],
    ])('matches the average of many simulated upgrades (%s)', (_, overrides) => {
        const start = piece(overrides);
        const runs = 20000;
        const average: Record<string, number> = {};
        for (let i = 0; i < runs; i++) {
            for (const [key, value] of Object.entries(totals(simulateUpgrade(start).piece))) {
                average[key] = (average[key] ?? 0) + value / runs;
            }
        }
        const expected = totals(expectedUpgrade(start));
        expect(Object.keys(expected).sort()).toEqual(Object.keys(average).sort());
        for (const [key, value] of Object.entries(expected)) {
            // Flat attack, defence and HP roll in the hundreds, so allow for their wider spread.
            expect(Math.abs(value - average[key])).toBeLessThan(Math.max(0.25, value * 0.15));
        }
    });

    it.each<[string, Partial<GearPiece>]>([
        ['level 16', { level: 16 }],
        ['2 stars', { stars: 2 }],
        ['uncommon', { rarity: 'uncommon' }],
        ['no main stat', { mainStat: null }],
    ])('returns a piece it cannot upgrade as it is (%s)', (_, overrides) => {
        const start = piece(overrides);
        expect(expectedUpgrade(start)).toBe(start);
    });
});
