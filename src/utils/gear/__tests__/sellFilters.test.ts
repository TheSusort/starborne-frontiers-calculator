import { describe, expect, it } from 'vitest';
import type { GearPiece } from '../../../types/gear';
import type { Stat } from '../../../types/stats';
import { SELL_FILTER_SETS } from '../../../constants/sellFilter';
import { GEAR_SLOT_ORDER } from '../../../constants/gearTypes';
import { SLOT_MAIN_STATS } from '../../../constants/stats';
import { SUBSTAT_RANGES } from '../../../constants/statValues';
import { calculateMainStatValue } from '../mainStatValueFetcher';
import {
    findGearToKeep,
    planSellFilters,
    scoreGear,
    SellFilter,
    SellPlan,
    SellPlanOptions,
} from '../sellFilters';

/** mulberry32: the same inventory on every run. */
const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const ROLLS = Object.entries(SUBSTAT_RANGES).flatMap(([name, types]) =>
    Object.entries(types).map(([type, ranges]) => ({ name, type, ranges }))
);

const makeInventory = (count: number, seed = 1): GearPiece[] => {
    const random = seeded(seed);
    const from = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    return Array.from({ length: count }, (_, i) => {
        const slot = from(GEAR_SLOT_ORDER);
        const rarity = from(['rare', 'epic', 'epic', 'epic', 'legendary', 'legendary'] as const);
        const stars = from([3, 4, 5, 5, 5, 5, 6]);
        const level = random() < 0.1 ? 16 : 0;
        const name = from(SLOT_MAIN_STATS[slot]);
        const isFlat =
            ['weapon', 'hull', 'generator'].includes(slot) ||
            ['hacking', 'security', 'speed'].includes(name);
        const type = isFlat ? 'flat' : 'percentage';
        const subStats: Stat[] = [];
        while (subStats.length < { rare: 2, epic: 3, legendary: 4 }[rarity]) {
            const roll = from(ROLLS);
            if (subStats.some((s) => s.name === roll.name && s.type === roll.type)) continue;
            const { min, max } = roll.ranges[rarity];
            const value = min + Math.floor(random() * (max - min + 1));
            subStats.push({ name: roll.name, type: roll.type, value } as Stat);
        }
        return {
            id: `g${i}`,
            slot,
            level,
            stars,
            rarity,
            mainStat: { name, type, value: calculateMainStatValue(name, type, stars, level) },
            subStats,
            setBonus: from(SELL_FILTER_SETS),
        } as GearPiece;
    });
};

/** The game's filter, written out plainly: each category must match, substats must all be there. */
const gameSelects = (filter: SellFilter, piece: GearPiece): boolean => {
    const oneOf = (picked: readonly unknown[], value: unknown) =>
        picked.length === 0 || picked.includes(value);
    const main = piece.mainStat && `${piece.mainStat.name}:${piece.mainStat.type}`;
    return (
        oneOf(filter.slots, piece.slot) &&
        oneOf(filter.stars, piece.stars) &&
        oneOf(filter.rarities, piece.rarity) &&
        oneOf(filter.sets, piece.setBonus) &&
        oneOf(filter.mainStats, main) &&
        filter.subStats.every((key) => piece.subStats.some((s) => `${s.name}:${s.type}` === key))
    );
};

const none = new Set<string>();
const plan = (inventory: GearPiece[], options: Partial<SellPlanOptions> = {}): SellPlan =>
    planSellFilters(scoreGear(inventory), {
        equippedIds: none,
        protectedIds: none,
        keepPerRole: 10,
        mistakeShare: 0,
        ...options,
    });
const soldIds = ({ filters }: SellPlan) =>
    filters.flatMap((f) => [...f.sells, ...f.mistakes].map((p) => p.id));
/** What the player sells by using the filters one after the other. */
const sellInGame = (inventory: GearPiece[], { filters }: SellPlan) =>
    inventory.filter(
        (piece) => piece.level === 0 && filters.some(({ filter }) => gameSelects(filter, piece))
    );

const inventory = makeInventory(6000);

describe('planSellFilters', () => {
    it('sells a good share of the useless gear and nothing worth keeping', () => {
        const result = plan(inventory);
        const keep = findGearToKeep(scoreGear(inventory), 10);
        const sold = sellInGame(inventory, result);
        expect(sold.map((p) => p.id).sort()).toEqual(soldIds(result).sort());
        expect(sold.filter((p) => keep.has(p.id))).toEqual([]);
        expect(result.filters.length).toBeLessThanOrEqual(8);
        expect(sold.length).toBeGreaterThan(result.uselessCount * 0.2);
    });

    it('lists the good pieces it catches, within the allowed share for each filter', () => {
        const result = plan(inventory, { mistakeShare: 0.02 });
        const keep = findGearToKeep(scoreGear(inventory), 10);
        const sold = sellInGame(inventory, result);
        expect(sold.map((p) => p.id).sort()).toEqual(soldIds(result).sort());
        const mistakes = result.filters.flatMap((f) => f.mistakes.map((p) => p.id));
        expect(mistakes.length).toBeGreaterThan(0);
        expect(mistakes.sort()).toEqual(
            sold
                .map((p) => p.id)
                .filter((id) => keep.has(id))
                .sort()
        );
        for (const { sells, mistakes: caught } of result.filters) {
            expect(caught.length).toBeLessThanOrEqual(sells.length * 0.02);
        }
    });

    it.each([0, 0.02])('never sells protected pieces (mistake share %s)', (mistakeShare) => {
        const wouldSell = soldIds(plan(inventory, { mistakeShare }));
        const protectedIds = new Set(wouldSell.filter((_, i) => i % 200 === 0));
        const result = plan(inventory, { protectedIds, mistakeShare });
        expect(sellInGame(inventory, result).filter((p) => protectedIds.has(p.id))).toEqual([]);
        expect(soldIds(result).length).toBeGreaterThan(0);
    });

    it('leaves out equipped and levelled gear, which is hidden in the game', () => {
        const equippedIds = new Set(soldIds(plan(inventory)).slice(0, 100));
        const result = plan(inventory, { equippedIds });
        expect(soldIds(result).filter((id) => equippedIds.has(id))).toEqual([]);
        const spare = inventory.filter((p) => p.level === 0).length;
        expect(result.spareCount).toBe(spare - 100);
    });

    it.each([0, 0.02])(
        'never selects a piece without a choice in the game (%s)',
        (mistakeShare) => {
            const odd = inventory.map((p, i) =>
                i % 97 === 0
                    ? { ...p, setBonus: 'SOMETHING_NEW' }
                    : i % 101 === 0
                      ? { ...p, mainStat: null }
                      : p
            );
            const result = plan(odd, { mistakeShare });
            const sold = sellInGame(odd, result);
            expect(sold.length).toBeGreaterThan(0);
            expect(sold.filter((p) => p.setBonus === 'SOMETHING_NEW' || !p.mainStat)).toEqual([]);
        }
    );

    it('gives the same plan whatever order the inventory is in', () => {
        const reversed = plan([...inventory].reverse());
        expect(reversed.filters.map((f) => f.filter)).toEqual(
            plan(inventory).filters.map((f) => f.filter)
        );
    });

    it('keeps the same gear after the useless pieces are sold', () => {
        const sold = new Set(soldIds(plan(inventory)));
        const rest = inventory.filter((p) => !sold.has(p.id));
        expect([...findGearToKeep(scoreGear(rest), 10)].sort()).toEqual(
            [...findGearToKeep(scoreGear(inventory), 10)].sort()
        );
    });

    it('counts taps as the choices to pick, and leaves needless categories empty', () => {
        for (const { filter, taps, sells } of plan(inventory).filters) {
            const categories = Object.entries(filter) as [keyof SellFilter, unknown[]][];
            expect(taps).toBe(categories.reduce((sum, [, picked]) => sum + picked.length, 0));
            for (const [category, picked] of categories) {
                if (picked.length === 0) continue;
                const without = { ...filter, [category]: [] };
                const spare = inventory.filter((p) => p.level === 0);
                const matched = spare.filter((p) => gameSelects(without, p)).length;
                expect(matched, category).toBeGreaterThan(sells.length);
            }
        }
    });

    it('has no filters when there is nothing to spare', () => {
        expect(plan([])).toEqual({ spareCount: 0, uselessCount: 0, filters: [] });
        expect(plan(inventory.slice(0, 40)).filters).toEqual([]);
    });
});

describe('findGearToKeep', () => {
    it('keeps the best piece of a set the score cannot see', () => {
        const base: GearPiece = {
            id: '',
            slot: 'weapon',
            level: 0,
            stars: 6,
            rarity: 'legendary',
            mainStat: { name: 'attack', type: 'flat', value: 100 },
            subStats: [{ name: 'attack', type: 'percentage', value: 7 }],
            setBonus: 'ATTACK',
        };
        const strong = Array.from({ length: 200 }, (_, i) => ({ ...base, id: `a${i}` }));
        const boost = [6, 5, 4].map((value, i): GearPiece => ({
            ...base,
            id: `boost${i}`,
            stars: 5,
            setBonus: 'BOOST',
            subStats: [{ name: 'attack', type: 'percentage', value }],
        }));
        const keep = findGearToKeep(scoreGear([...strong, ...boost]), 5);
        expect(boost.map((p) => keep.has(p.id))).toEqual([true, false, false]);
    });

    it.each(['ATTACKER', 'DEBUFFER', 'DEFENDER_SECURITY'] as const)(
        'keeps the best mix of speed and the stats of a role that does not score speed (%s)',
        (role) => {
            const stat = { ATTACKER: 'attack', DEBUFFER: 'hacking', DEFENDER_SECURITY: 'security' }[
                role
            ];
            const type = role === 'ATTACKER' ? 'percentage' : 'flat';
            const piece = (id: string, subStats: [string, string, number][]): GearPiece => ({
                id,
                slot: 'weapon',
                level: 16,
                stars: 6,
                rarity: 'legendary',
                mainStat: { name: 'attack', type: 'flat', value: 1000 },
                subStats: subStats.map(
                    ([name, statType, value]) => ({ name, type: statType, value }) as Stat
                ),
                setBonus: null,
            });
            const slow = Array.from({ length: 30 }, (_, i) =>
                piece(`slow${i}`, [
                    [stat, type, 12],
                    ['hp', 'flat', 100],
                ])
            );
            // Faster than the mix, so a ranking on speed alone would not tell them apart.
            const onlyFast = Array.from({ length: 30 }, (_, i) =>
                piece(`fast${i}`, [['speed', 'flat', 15]])
            );
            const mix = piece('mix', [
                [stat, type, 11],
                ['speed', 'flat', 14],
            ]);
            const keep = findGearToKeep(scoreGear([...slow, ...onlyFast, mix]), 5);
            expect(keep.has('mix')).toBe(true);
        }
    );
});
