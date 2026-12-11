/**
 * Rank-up planner: how many ships can reach rank 6 / level 60 from a pool of ships, XP bits and
 * mainframes.
 *
 * Game rules (measured in game, 2026-12):
 * - Ranking up from rank r to r+1 (r = 1..5) consumes one base ship of rank r plus r fodder of
 *   rank r. A rank-r mainframe stands in for one rank-r fodder ship; it can never be the base.
 * - Rarity and fodder level do not matter.
 * - A rank-r ship lives between level `baseLevel(r)` and `10 * r`; ranking up levels the base to
 *   `10 * r` and charges the XP bits for the levels it still lacks. A freshly ranked ship sits at
 *   the next rank's base level. Rank 6 is levelled 50 → 60 with bits alone.
 */

export type FodderRank = 1 | 2 | 3 | 4 | 5;
export type Mainframes = Record<FodderRank, number>;

export interface PoolShip {
    rank: number;
    level: number;
}

export const MAX_RANK = 6;
export const MAX_LEVEL = 60;
export const FODDER_RANKS: readonly FodderRank[] = [1, 2, 3, 4, 5];

/** XP bits to take a ship from its rank's base level to `10 * rank`, indexed by rank. The rank-5
 *  figure is derived from the band growth factor (every other band is read from the game). */
export const BAND_BITS: Record<number, number> = {
    1: 5_727,
    2: 15_130,
    3: 37_440,
    4: 92_590,
    5: 228_900,
    6: 566_240,
};

/** Exact in-game cost of each level from 50 to 60 (index 0 = 50 → 51). */
const RANK_SIX_LEVEL_BITS = [
    36_430, 39_880, 43_660, 47_800, 52_330, 57_290, 62_720, 68_660, 75_170, 82_300,
];

/** Per-level cost growth: each level costs ~9.48% more than the one before. Used only to split a
 *  band below rank 6 for a ship part-way through it. */
const LEVEL_GROWTH = 1.0948;

export const baseLevel = (rank: number): number => (rank <= 1 ? 1 : 10 * (rank - 1));
export const capLevel = (rank: number): number => 10 * rank;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const modelLevelCost = (level: number) => Math.pow(LEVEL_GROWTH, level - 50);

/** XP bits a rank-`rank` ship at `level` still needs to reach its rank's cap level. */
export const remainingBandBits = (rank: number, level: number): number => {
    const from = clamp(Math.floor(level), baseLevel(rank), capLevel(rank));
    const to = capLevel(rank);
    if (rank === MAX_RANK) {
        let sum = 0;
        for (let l = from; l < to; l++) sum += RANK_SIX_LEVEL_BITS[l - 50];
        return sum;
    }
    if (from === baseLevel(rank)) return BAND_BITS[rank];
    let part = 0;
    let whole = 0;
    for (let l = baseLevel(rank); l < to; l++) {
        const c = modelLevelCost(l);
        whole += c;
        if (l >= from) part += c;
    }
    return Math.round((BAND_BITS[rank] * part) / whole);
};

export interface RankStep {
    /** Rank the ships start at (6 = levelling 50 → 60). */
    rank: number;
    /** Ships that go through this step: rank-ups to `rank + 1`, or levelling at rank 6. */
    count: number;
    /** Of those, how many are ships already at this rank (the rest are made at lower ranks). */
    existingBases: number;
    mainframesUsed: number;
    shipsAsFodder: number;
    bits: number;
}

export interface RankUpPlan {
    target: number;
    bitsNeeded: number;
    /** Rank-1 ships missing to make `target`; 0 when the pool covers it. */
    rankOneShortfall: number;
    /** One entry per rank, rank 6 first. */
    steps: RankStep[];
}

export interface RankUpResult {
    /** Ships that can reach rank 6 / level 60 with the given bits. */
    achievable: number;
    /** Ships already at rank 6 / level 60, left out of the pool. */
    alreadyDone: number;
    plan: RankUpPlan;
    /** What one more ship would need on top of the inputs. */
    next: { bitsShort: number; shipsShort: number };
}

/** The rank-up pool from a fleet: common and uncommon ships, one entry per copy (the import
 *  folds identical ships into one record with a `copies` count). */
export const fleetPool = (
    ships: { rarity: string; rank?: number; level?: number; copies?: number }[]
): PoolShip[] =>
    ships
        .filter((s) => s.rarity === 'common' || s.rarity === 'uncommon')
        .flatMap((s) =>
            Array.from({ length: Math.max(1, s.copies ?? 1) }, () => ({
                rank: s.rank ?? 1,
                level: s.level ?? 1,
            }))
        );

const isDone = (s: PoolShip) => s.rank >= MAX_RANK && s.level >= MAX_LEVEL;

/** Ships grouped by rank, each group ordered highest level first (cheapest base first). */
const groupByRank = (ships: PoolShip[]): Map<number, number[]> => {
    const groups = new Map<number, number[]>();
    for (let r = 1; r <= MAX_RANK; r++) groups.set(r, []);
    for (const s of ships) {
        const rank = clamp(Math.floor(s.rank), 1, MAX_RANK);
        groups.get(rank)!.push(clamp(Math.floor(s.level), baseLevel(rank), capLevel(rank)));
    }
    for (const levels of groups.values()) levels.sort((a, b) => b - a);
    return groups;
};

const buildPlan = (
    target: number,
    groups: Map<number, number[]>,
    mainframes: Mainframes
): RankUpPlan => {
    const steps: RankStep[] = [];
    let bitsNeeded = 0;
    let need = target;

    for (let rank = MAX_RANK; rank >= 1; rank--) {
        const levels = groups.get(rank)!;
        const fodderNeeded = rank === MAX_RANK ? 0 : need * rank;

        const existingBases = Math.min(need, levels.length);
        let bits = 0;
        for (let i = 0; i < existingBases; i++) bits += remainingBandBits(rank, levels[i]);
        bits += (need - existingBases) * BAND_BITS[rank];

        const mainframesUsed =
            rank === MAX_RANK ? 0 : Math.min(fodderNeeded, mainframes[rank as FodderRank] ?? 0);
        const shipsAsFodder = Math.min(
            fodderNeeded - mainframesUsed,
            levels.length - existingBases
        );
        const missing = need - existingBases + (fodderNeeded - mainframesUsed - shipsAsFodder);

        steps.push({ rank, count: need, existingBases, mainframesUsed, shipsAsFodder, bits });
        bitsNeeded += bits;
        need = missing;
    }

    return { target, bitsNeeded, rankOneShortfall: need, steps };
};

export const calculateRankUps = (
    ships: PoolShip[],
    bits: number,
    mainframes: Mainframes
): RankUpResult => {
    const pool = ships.filter((s) => !isDone(s));
    const alreadyDone = ships.length - pool.length;
    const groups = groupByRank(pool);
    const fits = (k: number) => {
        const p = buildPlan(k, groups, mainframes);
        return p.rankOneShortfall === 0 && p.bitsNeeded <= bits;
    };

    // Feasibility is monotone in k and no plan can finish more ships than the pool holds.
    let lo = 0;
    let hi = pool.length;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (fits(mid)) lo = mid;
        else hi = mid - 1;
    }

    const nextPlan = buildPlan(lo + 1, groups, mainframes);
    return {
        achievable: lo,
        alreadyDone,
        plan: buildPlan(lo, groups, mainframes),
        next: {
            bitsShort: Math.max(0, nextPlan.bitsNeeded - bits),
            shipsShort: nextPlan.rankOneShortfall,
        },
    };
};
