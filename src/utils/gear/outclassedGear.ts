import { GearPiece } from '../../types/gear';
import { Stat } from '../../types/stats';
import { isGearSlotName } from '../../constants/gearTypes';

const MAX_GEAR_LEVEL = 16;

export interface OutclassedPiece {
    piece: GearPiece;
    /** The pieces that beat it, best first. */
    betterPieces: GearPiece[];
}

const statKey = (stat: Stat) => `${stat.name}:${stat.type}`;

const subStatTotals = (piece: GearPiece): Map<string, number> => {
    const totals = new Map<string, number>();
    for (const stat of piece.subStats) {
        totals.set(statKey(stat), (totals.get(statKey(stat)) ?? 0) + stat.value);
    }
    return totals;
};

/**
 * Pieces in one bucket can be compared. Below max level a piece still gains random substats, so
 * only pieces with the same rarity and the same kinds of substats have the same future; at max
 * level what is on the piece is all there is.
 */
const bucketKey = (piece: GearPiece, mainStat: Stat): string => {
    const shared = [piece.slot, piece.setBonus, statKey(mainStat), piece.level];
    if (piece.level >= MAX_GEAR_LEVEL) return shared.join('|');
    return [...shared, piece.rarity, ...piece.subStats.map(statKey).sort()].join('|');
};

interface Comparable {
    piece: GearPiece;
    main: number;
    subs: Map<string, number>;
}

const isAtLeastAsGood = (a: Comparable, b: Comparable): boolean => {
    if (a.piece.stars < b.piece.stars || a.main < b.main) return false;
    for (const [key, value] of b.subs) {
        if ((a.subs.get(key) ?? -Infinity) < value) return false;
    }
    return true;
};

/** A strict order: of two identical pieces, only the later id is the lesser one. */
const beats = (a: Comparable, b: Comparable): boolean =>
    isAtLeastAsGood(a, b) && (!isAtLeastAsGood(b, a) || a.piece.id < b.piece.id);

const subTotal = (entry: Comparable) => [...entry.subs.values()].reduce((a, b) => a + b, 0);

/** A total order that never puts a piece before one that beats it. */
const bestFirst = (a: Comparable, b: Comparable): number =>
    b.piece.stars - a.piece.stars ||
    b.main - a.main ||
    subTotal(b) - subTotal(a) ||
    (a.piece.id < b.piece.id ? -1 : 1);

/**
 * Finds the pieces that at least `minBetter` other pieces in `pieces` beat: same slot, set, main
 * stat and level, and no stat lower. The order is transitive, so when every returned piece is
 * gone, each of them still has `minBetter` better pieces left.
 *
 * Implants and pieces without a main stat are never compared.
 */
export const findOutclassedGear = (
    pieces: readonly GearPiece[],
    minBetter: number
): OutclassedPiece[] => {
    const buckets = new Map<string, Comparable[]>();
    for (const piece of pieces) {
        if (!piece.mainStat || !isGearSlotName(piece.slot)) continue;
        const key = bucketKey(piece, piece.mainStat);
        const entry = { piece, main: piece.mainStat.value, subs: subStatTotals(piece) };
        const bucket = buckets.get(key);
        if (bucket) bucket.push(entry);
        else buckets.set(key, [entry]);
    }

    const result: OutclassedPiece[] = [];
    for (const bucket of buckets.values()) {
        if (bucket.length <= minBetter) continue;
        for (const candidate of bucket) {
            const better = bucket.filter((other) => other !== candidate && beats(other, candidate));
            if (better.length < minBetter) continue;
            better.sort(bestFirst);
            result.push({ piece: candidate.piece, betterPieces: better.map((b) => b.piece) });
        }
    }
    return result;
};
