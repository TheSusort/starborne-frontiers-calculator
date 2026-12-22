import type { GearPiece } from '../../types/gear';
import type { Stat } from '../../types/stats';
import type { StarRank } from '../../constants/bounties';
import type { RarityName } from '../../constants/rarities';
import { SHIP_TYPES, ShipTypeName } from '../../constants/shipTypes';
import { GEAR_SLOT_ORDER, GearSlotName, isGearSlotName } from '../../constants/gearTypes';
import {
    FilterStat,
    SELL_FILTER_RARITIES,
    SELL_FILTER_SETS,
    SELL_FILTER_STARS,
    SELL_FILTER_STATS,
} from '../../constants/sellFilter';
import { gearSellPrice } from '../bountyCredits';
import { calculateRoleScore } from '../autogear/priorityScore';
import { expectedUpgrade } from './expectedUpgrade';
import { getRoleStatsWithPiece } from './roleSlotCoverage';

const ROLES = Object.keys(SHIP_TYPES) as ShipTypeName[];
const MAX_FILTERS = 8;

/**
 * One setting of the game's gear filter. A piece must match every category: one of the picked
 * slots, stars, rarities, sets and main stats, and ALL the picked substats. An empty category
 * matches everything.
 */
export interface SellFilter {
    slots: GearSlotName[];
    stars: number[];
    rarities: RarityName[];
    sets: string[];
    mainStats: FilterStat[];
    subStats: FilterStat[];
}

export interface PlannedFilter {
    filter: SellFilter;
    /** The useless pieces it sells that no earlier filter in the plan sells. */
    sells: GearPiece[];
    /** The pieces worth keeping that it would sell too, never a protected one. */
    mistakes: GearPiece[];
    /** What selling both brings in. */
    credits: number;
    /** Choices to pick in the game. */
    taps: number;
}

export interface SellPlan {
    /** Pieces the game can sell while levelled and equipped gear is hidden. */
    spareCount: number;
    uselessCount: number;
    filters: PlannedFilter[];
}

export interface ScoredPiece {
    piece: GearPiece;
    /** Two scores per role, see `scoreForRole`, for the piece as expected at level 16. */
    scores: number[];
}

export interface SellPlanOptions {
    equippedIds: ReadonlySet<string>;
    /** Pieces no filter may match, e.g. those in a loadout. */
    protectedIds: ReadonlySet<string>;
    /** How many of the best pieces to keep for each slot and role. */
    keepPerRole: number;
    /** Pieces worth keeping that a filter may catch, as a share of the useless ones it sells. */
    mistakeShare: number;
}

export const filterStat = (stat: Stat): FilterStat => `${stat.name}:${stat.type}`;

/**
 * The role's own score, and that score times speed. Most role formulas leave speed out, but acting
 * earlier helps any ship, so the second one finds the best mix of speed and the role's stats: a
 * percent more speed is worth as much as a percent more of the score.
 */
const scoreForRole = (piece: GearPiece, role: ShipTypeName): number[] => {
    const stats = getRoleStatsWithPiece(piece, role);
    const score = calculateRoleScore(role, stats);
    return [score, score * stats.speed];
};

export const scoreGear = (inventory: readonly GearPiece[]): ScoredPiece[] =>
    inventory
        .filter((piece) => isGearSlotName(piece.slot))
        .map((piece) => {
            const upgraded = expectedUpgrade(piece);
            return { piece, scores: ROLES.flatMap((role) => scoreForRole(upgraded, role)) };
        });

const groupBy = <T>(items: readonly T[], keyOf: (item: T) => string): T[][] => {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const key = keyOf(item);
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
    }
    return [...groups.values()];
};

/**
 * The ids of the best pieces by each score: `keepPerRole` for each slot, and one for each set and
 * slot. The second rule is there because the score only sees a set's stats, and sets such as Boost
 * and Leech have none.
 */
export const findGearToKeep = (gear: readonly ScoredPiece[], keepPerRole: number): Set<string> => {
    const keep = new Set<string>();
    const keepBest = (group: ScoredPiece[], count: number) => {
        group[0].scores.forEach((_, i) => {
            [...group]
                .sort((a, b) => b.scores[i] - a.scores[i] || (a.piece.id < b.piece.id ? -1 : 1))
                .slice(0, count)
                .forEach(({ piece }) => keep.add(piece.id));
        });
    };
    groupBy(gear, ({ piece }) => piece.slot).forEach((group) => keepBest(group, keepPerRole));
    groupBy(gear, ({ piece }) => `${piece.slot}|${piece.setBonus}`).forEach((group) =>
        keepBest(group, 1)
    );
    return keep;
};

/** The categories where any picked value matches, with their values in the game's order. */
const CATEGORIES: { values: readonly unknown[]; valueOf: (piece: GearPiece) => unknown }[] = [
    { values: GEAR_SLOT_ORDER, valueOf: (piece) => piece.slot },
    { values: SELL_FILTER_STARS, valueOf: (piece) => piece.stars },
    { values: SELL_FILTER_RARITIES, valueOf: (piece) => piece.rarity },
    { values: SELL_FILTER_SETS, valueOf: (piece) => piece.setBonus },
    {
        values: SELL_FILTER_STATS.map((stat) => stat.value),
        valueOf: (piece) => piece.mainStat && filterStat(piece.mainStat),
    },
];

interface Candidate {
    piece: GearPiece;
    useless: boolean;
    /** No filter may match it, whatever share of good pieces is allowed. */
    untouchable: boolean;
    /** Per category the index of its value; one past the end when the game does not list it. */
    values: number[];
    subStats: Set<FilterStat>;
}

/** What matching a piece worth keeping costs of the allowed mistakes, more than any filter has. */
const UNTOUCHABLE_COST = 1e9;
const mistakeCost = ({ untouchable }: Candidate) => (untouchable ? UNTOUCHABLE_COST : 1);

interface Selection {
    /** Per category and value: whether pieces with it are matched. */
    allowed: boolean[][];
    subStats: FilterStat[];
    useless: number;
    good: number;
    taps: number;
}

/**
 * The best filter this search finds for the pieces that have `subStats`: it starts with everything
 * matched and drops the values that catch the most good pieces per useless one, then takes back
 * what fits, then drops values that sell too little to be worth a tap.
 */
const searchFilter = (
    all: readonly Candidate[],
    subStats: FilterStat[],
    mistakeShare: number,
    minPerTap: number
): Selection | null => {
    const pool = all.filter((c) => subStats.every((stat) => c.subStats.has(stat)));
    const byValue = CATEGORIES.map(({ values }) =>
        Array.from({ length: values.length + 1 }, () => [] as number[])
    );
    pool.forEach((c, i) => c.values.forEach((value, cat) => byValue[cat][value].push(i)));

    const allowed = byValue.map((values) => values.map(() => true));
    // Categories that reject the piece. It is matched at 0, and one category away at 1.
    const rejections = new Uint8Array(pool.length);
    // Pieces that dropping or adding a value would remove or bring in.
    const useless = byValue.map((values) => values.map(() => 0));
    const good = byValue.map((values) => values.map(() => 0));
    const total = { useless: 0, good: 0 };

    const count = (i: number, sign: 1 | -1) => {
        const { useless: isUseless, values } = pool[i];
        const counts = isUseless ? useless : good;
        const amount = isUseless ? sign : sign * mistakeCost(pool[i]);
        if (rejections[i] === 0) {
            total[isUseless ? 'useless' : 'good'] += amount;
            values.forEach((value, cat) => (counts[cat][value] += amount));
        } else if (rejections[i] === 1) {
            const cat = values.findIndex((value, c) => !allowed[c][value]);
            counts[cat][values[cat]] += amount;
        }
    };
    const setAllowed = (cat: number, value: number, next: boolean) => {
        byValue[cat][value].forEach((i) => count(i, -1));
        allowed[cat][value] = next;
        byValue[cat][value].forEach((i) => {
            rejections[i] += next ? -1 : 1;
            count(i, 1);
        });
    };
    /** The value with the highest rating among those that `rate` gives one. */
    const pick = (rate: (cat: number, value: number) => number | null) => {
        let best: { cat: number; value: number; rating: number } | null = null;
        for (let cat = 0; cat < allowed.length; cat++) {
            for (let value = 0; value < allowed[cat].length; value++) {
                const rating = rate(cat, value);
                if (rating !== null && (!best || rating > best.rating)) {
                    best = { cat, value, rating };
                }
            }
        }
        return best;
    };
    const repeat = (rate: Parameters<typeof pick>[0], next: boolean) => {
        for (let found = pick(rate); found; found = pick(rate)) {
            setAllowed(found.cat, found.value, next);
        }
    };

    pool.forEach((_, i) => count(i, 1));

    repeat(
        (cat, value) =>
            total.good > mistakeShare * total.useless && allowed[cat][value] && good[cat][value]
                ? good[cat][value] / (useless[cat][value] + 1)
                : null,
        false
    );
    repeat(
        (cat, value) =>
            !allowed[cat][value] &&
            useless[cat][value] > 0 &&
            total.good + good[cat][value] <= mistakeShare * (total.useless + useless[cat][value])
                ? useless[cat][value]
                : null,
        true
    );
    // Whether leaving the category empty would match more pieces. If not, it costs no taps.
    const narrows = (cat: number) =>
        allowed[cat].some((ok, value) => !ok && useless[cat][value] + good[cat][value] > 0);
    repeat(
        (cat, value) =>
            allowed[cat][value] &&
            useless[cat][value] > 0 &&
            useless[cat][value] < Math.min(minPerTap, total.useless) &&
            narrows(cat) &&
            total.good - good[cat][value] <= mistakeShare * (total.useless - useless[cat][value])
                ? -useless[cat][value]
                : null,
        false
    );
    // Neither picks that sell nothing nor categories that keep nothing out are worth a tap. Dropping
    // the picks of one category can leave another with nothing to keep out, hence the loop.
    let changed: boolean;
    do {
        changed = false;
        allowed.forEach((values, cat) => {
            if (values.every(Boolean)) return;
            const isNeeded = narrows(cat);
            values.forEach((ok, value) => {
                if (isNeeded ? !ok || useless[cat][value] > 0 : ok) return;
                setAllowed(cat, value, !isNeeded);
                changed = true;
            });
        });
    } while (changed);

    if (total.useless === 0 || total.good > mistakeShare * total.useless) return null;
    const picks = allowed.map((values) =>
        values.every(Boolean) ? 0 : values.filter(Boolean).length
    );
    return {
        allowed,
        subStats,
        useless: total.useless,
        good: total.good,
        taps: picks.reduce((sum, count) => sum + count, subStats.length),
    };
};

const isMatch = (candidate: Candidate, { allowed, subStats }: Selection): boolean =>
    candidate.values.every((value, cat) => allowed[cat][value]) &&
    subStats.every((stat) => candidate.subStats.has(stat));

/** Drops the substats when the other categories alone keep within the allowed mistakes. */
const withoutNeedlessSubStats = (
    selection: Selection,
    left: readonly Candidate[],
    mistakeShare: number
): Selection => {
    if (selection.subStats.length === 0) return selection;
    const wider = { ...selection, subStats: [] };
    const matched = left.filter((c) => isMatch(c, wider));
    const useless = matched.filter((c) => c.useless).length;
    const good = matched.reduce((sum, c) => (c.useless ? sum : sum + mistakeCost(c)), 0);
    if (good > mistakeShare * useless) return selection;
    return { ...wider, useless, good, taps: selection.taps - selection.subStats.length };
};

const toFilter = ({ allowed, subStats }: Selection): SellFilter => {
    const [slots, stars, rarities, sets, mainStats] = allowed.map((values, cat) =>
        values.every(Boolean) ? [] : CATEGORIES[cat].values.filter((_, i) => values[i])
    );
    return { slots, stars, rarities, sets, mainStats, subStats } as SellFilter;
};

const sellPrice = ({ stars, rarity }: GearPiece) =>
    (SELL_FILTER_STARS as readonly number[]).includes(stars)
        ? gearSellPrice(stars as StarRank, rarity)
        : 0;

/**
 * A short list of in-game filters that sell useless gear, to be used in order with levelled and
 * equipped gear hidden. Every useless piece leaves the best pieces as they were, so selling them
 * does not change what `findGearToKeep` keeps.
 */
export const planSellFilters = (
    gear: readonly ScoredPiece[],
    { equippedIds, protectedIds, keepPerRole, mistakeShare }: SellPlanOptions
): SellPlan => {
    const best = findGearToKeep(gear, keepPerRole);
    let left: Candidate[] = gear
        .filter(({ piece }) => piece.level === 0 && !equippedIds.has(piece.id))
        .map(({ piece }) => {
            const values = CATEGORIES.map((category) => {
                const index = category.values.indexOf(category.valueOf(piece));
                return index === -1 ? category.values.length : index;
            });
            const isListed = values.every((value, cat) => value < CATEGORIES[cat].values.length);
            const untouchable = !isListed || protectedIds.has(piece.id);
            return {
                piece,
                useless: !untouchable && !best.has(piece.id),
                untouchable,
                values,
                subStats: new Set(piece.subStats.map(filterStat)),
            };
        });

    const spareCount = left.length;
    const uselessCount = left.filter((c) => c.useless).length;
    const minSold = Math.max(10, spareCount * 0.004);
    const minPerTap = spareCount / 600;
    const subStatChoices: FilterStat[][] = [[], ...SELL_FILTER_STATS.map(({ value }) => [value])];
    const worth = (selection: Selection) => selection.useless - minPerTap * selection.taps;

    const filters: PlannedFilter[] = [];
    while (filters.length < MAX_FILTERS) {
        let found: Selection | null = null;
        for (const subStats of subStatChoices) {
            const next = searchFilter(left, subStats, mistakeShare, minPerTap);
            if (next && next.useless >= minSold && (!found || worth(next) > worth(found))) {
                found = next;
            }
        }
        if (!found) break;
        const selection = withoutNeedlessSubStats(found, left, mistakeShare);
        const caught = left.filter((c) => isMatch(c, selection));
        left = left.filter((c) => !isMatch(c, selection));
        filters.push({
            filter: toFilter(selection),
            sells: caught.filter((c) => c.useless).map((c) => c.piece),
            mistakes: caught.filter((c) => !c.useless).map((c) => c.piece),
            credits: caught.reduce((sum, c) => sum + sellPrice(c.piece), 0),
            taps: selection.taps,
        });
    }
    return { spareCount, uselessCount, filters };
};
