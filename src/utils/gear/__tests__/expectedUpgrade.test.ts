import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GearPiece } from '../../../types/gear';
import { SUBSTAT_RANGES } from '../../../constants/statValues';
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

/** mulberry32: the same rolls on every run. */
const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

afterEach(() => vi.restoreAllMocks());

describe('expectedUpgrade', () => {
    it.each<[string, Partial<GearPiece>]>([
        ['legendary', {}],
        ['epic', { rarity: 'epic', subStats: piece({}).subStats.slice(0, 3) }],
        ['half-levelled epic', { rarity: 'epic', level: 8, subStats: piece({}).subStats.slice(1) }],
    ])('matches the average of many simulated upgrades (%s)', (_, overrides) => {
        vi.spyOn(Math, 'random').mockImplementation(seeded(1));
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

    it('weighs the second new substat of rare gear over what the first can be', () => {
        const start = piece({
            rarity: 'rare',
            level: 8,
            subStats: [
                { name: 'crit', value: 4, type: 'percentage' },
                { name: 'speed', value: 3, type: 'flat' },
            ],
        });
        // The chance of each new substat, by listing both draws.
        const names = { hp: ['flat', '%'], attack: ['flat'], defence: ['flat', '%'] };
        const all: Record<string, string[]> = {
            ...names,
            hacking: ['flat'],
            security: ['flat'],
            critDamage: ['%'],
        };
        let hpFlat = 0;
        for (const [first, types] of Object.entries(all)) {
            for (const type of types) {
                const chance = 1 / 6 / types.length;
                if (first === 'hp' && type === 'flat') {
                    hpFlat += chance;
                    continue;
                }
                const namesLeft = types.length === 1 ? 5 : 6;
                const hpTypesLeft = first === 'hp' ? 1 : 2;
                hpFlat += chance / namesLeft / hpTypesLeft;
            }
        }
        const { min, max } = SUBSTAT_RANGES.hp.flat.rare;
        expect(totals(expectedUpgrade(start))['hp:flat']).toBeCloseTo((hpFlat * (min + max)) / 2);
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
