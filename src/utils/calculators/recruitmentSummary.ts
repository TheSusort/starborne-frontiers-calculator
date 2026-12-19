import type { BeaconType } from '../recruitmentCalculator';

/** One beacon's numbers for the current targets. `ownedChance` comes from the same per-beacon
 *  function the page uses for inventory chance (pity and rate-ups included). */
export interface BeaconOdds {
    beaconType: BeaconType;
    /** Chance per pull; 1 / this is the "1 in N" figure. */
    probability: number;
    pullsFor90Percent: number;
    pullsFor99Percent: number;
    owned: number;
    ownedChance: number;
}

/** A beacon whose 90% point is infinite cannot drop the targets. */
export const canDrop = (b: Pick<BeaconOdds, 'pullsFor90Percent'>): boolean =>
    Number.isFinite(b.pullsFor90Percent);

/** The chance of at least one target across every beacon type owned: each beacon type is an
 *  independent set of pulls, so it is `1 - Π(1 - chance)`. Beacons with none owned are skipped. */
export const combinedChance = (beacons: readonly BeaconOdds[]): number =>
    1 -
    beacons
        .filter((b) => b.owned > 0)
        .reduce((miss, b) => miss * (1 - Math.min(1, Math.max(0, b.ownedChance))), 1);

/** Fewest pulls for 90% first; beacons that cannot drop the targets go last. */
export const sortBeaconsByPullsFor90 = <T extends Pick<BeaconOdds, 'pullsFor90Percent'>>(
    beacons: readonly T[]
): T[] =>
    [...beacons].sort((a, b) => {
        const aOk = canDrop(a);
        const bOk = canDrop(b);
        if (aOk !== bOk) return aOk ? -1 : 1;
        return aOk ? a.pullsFor90Percent - b.pullsFor90Percent : 0;
    });

export type CrownSummary =
    | { kind: 'noTargets' }
    | { kind: 'cannotDrop' }
    /** Chance across everything owned. `best` is the beacon with the fewest pulls for 90%. */
    | { kind: 'combined'; chance: number; totalOwned: number; best: BeaconType }
    /** All mode with 2+ targets: the best single owned beacon's own chance. */
    | { kind: 'bestSingle'; chance: number; beaconType: BeaconType; best: BeaconType }
    /** All mode with 2+ targets: beacons are owned, but none of them can drop the targets. */
    | { kind: 'ownedCannotDrop'; best: BeaconType }
    | { kind: 'pulls90'; pulls: number; best: BeaconType };

interface SummariseInput {
    beacons: readonly BeaconOdds[];
    targetCount: number;
    mode: 'or' | 'and';
}

/** Decides what the crown shows. Combining beacons is only a product of independent chances for
 *  "any of the targets", so "all of them" with several targets reports the best single beacon. */
export const summariseCrown = ({ beacons, targetCount, mode }: SummariseInput): CrownSummary => {
    if (targetCount === 0) return { kind: 'noTargets' };
    const droppable = sortBeaconsByPullsFor90(beacons).filter(canDrop);
    if (droppable.length === 0) return { kind: 'cannotDrop' };
    const best = droppable[0].beaconType;

    const owned = beacons.filter((b) => b.owned > 0);
    if (owned.length === 0) {
        return { kind: 'pulls90', pulls: droppable[0].pullsFor90Percent, best };
    }

    if (mode === 'and' && targetCount >= 2) {
        const pick = owned
            .filter(canDrop)
            .reduce<BeaconOdds | null>(
                (top, b) => (!top || b.ownedChance > top.ownedChance ? b : top),
                null
            );
        return pick
            ? { kind: 'bestSingle', chance: pick.ownedChance, beaconType: pick.beaconType, best }
            : { kind: 'ownedCannotDrop', best };
    }

    return {
        kind: 'combined',
        chance: combinedChance(beacons),
        totalOwned: owned.reduce((sum, b) => sum + b.owned, 0),
        best,
    };
};

/** Whole pull counts from 1 to `max`, spaced evenly on a log axis, plus `extra` points (such as a
 *  pity threshold and the pull before it, so the jump to 100% stays vertical). */
export const sampleLogPulls = (
    max: number,
    extra: readonly number[] = [],
    steps = 120
): number[] => {
    const top = Math.max(1, Math.floor(max));
    const points = new Set<number>([1, top]);
    for (let i = 0; i <= steps; i++) {
        points.add(Math.min(top, Math.max(1, Math.round(Math.pow(top, i / steps)))));
    }
    for (const n of extra) {
        if (Number.isInteger(n) && n >= 1 && n <= top) points.add(n);
    }
    return [...points].sort((a, b) => a - b);
};

/** A chance (0-1) as the page shows it everywhere. A chance that is not certain never rounds up to
 *  100%, and a tiny one never rounds down to 0%. */
export const formatChance = (p: number): string => {
    if (p >= 1) return '100%';
    if (p <= 0) return '0%';
    const pct = p * 100;
    if (pct < 0.1) return '<0.1%';
    if (pct < 10) return `${pct.toFixed(1)}%`;
    if (pct > 99.5) return '>99%';
    return `${Math.round(pct)}%`;
};

/** Stacking level for each owned-count marker label, so labels of markers close together on the
 *  log axis sit one above another instead of overlapping. `minDecades` is how far apart (in powers
 *  of ten) two markers must be for their labels to share a line. */
export const stackMarkerLabels = (owned: readonly number[], minDecades = 1.3): number[] => {
    const order = owned
        .map((n, i) => ({ x: Math.log10(Math.max(1, n)), i }))
        .sort((a, b) => a.x - b.x);
    const levels = new Array<number>(owned.length).fill(0);
    const lastXAtLevel: number[] = [];
    for (const { x, i } of order) {
        let level = 0;
        while (lastXAtLevel[level] !== undefined && x - lastXAtLevel[level] < minDecades) level++;
        lastXAtLevel[level] = x;
        levels[i] = level;
    }
    return levels;
};
