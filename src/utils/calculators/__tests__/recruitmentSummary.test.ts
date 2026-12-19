import { describe, it, expect } from 'vitest';
import {
    BeaconOdds,
    combinedChance,
    formatChance,
    sampleLogPulls,
    sortBeaconsByPullsFor90,
    stackMarkerLabels,
    summariseCrown,
} from '../recruitmentSummary';

describe('formatChance', () => {
    it('never rounds an uncertain chance to 0% or 100%', () => {
        expect(formatChance(0.0004)).toBe('<0.1%');
        expect(formatChance(0.016)).toBe('1.6%');
        expect(formatChance(0.56)).toBe('56%');
        expect(formatChance(0.998)).toBe('>99%');
        expect(formatChance(1)).toBe('100%');
    });
});

describe('stackMarkerLabels', () => {
    it('lifts a label whose marker sits too close to another on the log axis', () => {
        // 8 and 60 are under a decade apart; 400 is far enough from 8 to share its line.
        expect(stackMarkerLabels([8, 60, 400])).toEqual([0, 1, 0]);
    });

    it('keeps well-separated markers on one line, whatever order they come in', () => {
        expect(stackMarkerLabels([10000, 10, 300])).toEqual([0, 0, 0]);
    });
});

const odds = (over: Partial<BeaconOdds> & Pick<BeaconOdds, 'beaconType'>): BeaconOdds => ({
    probability: 0.01,
    pullsFor90Percent: 230,
    pullsFor99Percent: 459,
    owned: 0,
    ownedChance: 0,
    ...over,
});

const elite = odds({
    beaconType: 'elite',
    probability: 0.04,
    pullsFor90Percent: 57,
    pullsFor99Percent: 113,
    owned: 8,
    ownedChance: 0.279,
});
const expert = odds({
    beaconType: 'expert',
    probability: 0.004,
    pullsFor90Percent: 575,
    pullsFor99Percent: 1149,
    owned: 60,
    ownedChance: 0.214,
});
const specialist = odds({
    beaconType: 'specialist',
    probability: 0.000608,
    pullsFor90Percent: 3786,
    pullsFor99Percent: 7572,
    owned: 400,
    ownedChance: 0.216,
});
const publicBeacon = odds({
    beaconType: 'public',
    probability: 0,
    pullsFor90Percent: Infinity,
    pullsFor99Percent: Infinity,
});

describe('combinedChance', () => {
    it('is one minus the product of each beacon missing', () => {
        const chance = combinedChance([elite, expert, specialist]);
        expect(chance).toBeCloseTo(1 - 0.721 * 0.786 * 0.784, 10);
        expect(Math.round(chance * 100)).toBe(56);
    });

    it('skips beacons with none owned', () => {
        const unowned = odds({ beaconType: 'public', owned: 0, ownedChance: 0.9 });
        expect(combinedChance([elite, unowned])).toBeCloseTo(0.279, 10);
    });

    it('is zero when nothing is owned', () => {
        expect(combinedChance([odds({ beaconType: 'elite' })])).toBe(0);
    });
});

describe('sortBeaconsByPullsFor90', () => {
    it('puts fewest pulls first and beacons that cannot drop last', () => {
        const sorted = sortBeaconsByPullsFor90([specialist, publicBeacon, elite, expert]);
        expect(sorted.map((b) => b.beaconType)).toEqual([
            'elite',
            'expert',
            'specialist',
            'public',
        ]);
    });
});

describe('summariseCrown', () => {
    const beacons = [publicBeacon, specialist, expert, elite];

    it('asks for a ship when there are no targets', () => {
        expect(summariseCrown({ beacons, targetCount: 0, mode: 'or' }).kind).toBe('noTargets');
    });

    it('says nothing can drop the targets when every beacon is infinite', () => {
        const none = [publicBeacon, { ...publicBeacon, beaconType: 'elite' as const }];
        expect(summariseCrown({ beacons: none, targetCount: 1, mode: 'or' }).kind).toBe(
            'cannotDrop'
        );
    });

    it('combines every owned beacon in any mode', () => {
        const s = summariseCrown({ beacons, targetCount: 3, mode: 'or' });
        expect(s).toMatchObject({ kind: 'combined', totalOwned: 468, best: 'elite' });
        if (s.kind === 'combined') expect(Math.round(s.chance * 100)).toBe(56);
    });

    it('combines for a single target even when the mode is all', () => {
        expect(summariseCrown({ beacons, targetCount: 1, mode: 'and' }).kind).toBe('combined');
    });

    it('falls back to the best single beacon in all mode with 2+ targets', () => {
        const s = summariseCrown({ beacons, targetCount: 2, mode: 'and' });
        expect(s).toMatchObject({ kind: 'bestSingle', beaconType: 'elite', chance: 0.279 });
    });

    it('shows the fewest pulls for 90% when no beacons are owned', () => {
        const unowned = beacons.map((b) => ({ ...b, owned: 0, ownedChance: 0 }));
        expect(summariseCrown({ beacons: unowned, targetCount: 1, mode: 'or' })).toEqual({
            kind: 'pulls90',
            pulls: 57,
            best: 'elite',
        });
    });

    it('has its own shape in all mode when none of the owned beacons can drop the targets', () => {
        const s = summariseCrown({
            beacons: [
                { ...publicBeacon, owned: 5 },
                { ...specialist, owned: 0 },
                { ...elite, owned: 0 },
            ],
            targetCount: 2,
            mode: 'and',
        });
        expect(s).toEqual({ kind: 'ownedCannotDrop', best: 'elite' });
    });

    it('never picks a beacon that cannot drop as the best', () => {
        const s = summariseCrown({
            beacons: [{ ...publicBeacon, owned: 5 }, specialist],
            targetCount: 1,
            mode: 'or',
        });
        expect(s).toMatchObject({ kind: 'combined', best: 'specialist' });
    });
});

describe('sampleLogPulls', () => {
    it('runs from 1 to the maximum, ascending and unique, with the extra points', () => {
        const pts = sampleLogPulls(1000, [199, 200]);
        expect(pts[0]).toBe(1);
        expect(pts[pts.length - 1]).toBe(1000);
        expect(pts).toContain(199);
        expect(pts).toContain(200);
        expect(pts).toEqual([...new Set(pts)].sort((a, b) => a - b));
    });

    it('drops extra points outside the range', () => {
        expect(sampleLogPulls(50, [0, 51, 7])).not.toContain(51);
    });
});
