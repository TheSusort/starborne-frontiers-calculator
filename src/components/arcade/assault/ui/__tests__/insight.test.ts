import { describe, expect, it } from 'vitest';
import type { AssaultResult, RunStats } from '../../../../../utils/arcade/assault/types';
import { runInsight } from '../insight';

/** A run whose numbers call for no remark. */
const STATS: RunStats = {
    salvos: 40,
    bestSalvo: 5,
    rolls: 30,
    reflects: 25,
    counters: 3,
    abilities: 9,
    readySeconds: 20,
    readySince: 0,
    contracts: 1,
    lastHit: 'shot',
};
const result = (
    stats: Partial<RunStats> = {},
    over: Partial<AssaultResult> = {}
): AssaultResult => ({
    score: 100000,
    sector: 4,
    kills: 200,
    grazes: 12,
    bestMultiplier: 6,
    bossesDown: 3,
    seconds: 400,
    stats: { ...STATS, ...stats },
    ...over,
});

describe('runInsight', () => {
    it('names what ended the run and the ability left unused', () => {
        const run = result({ lastHit: 'beam', readySince: 31.2 });
        expect(runInsight(run, { ability: 'stasis' })).toBe(
            'A beam circle ended the run. Your Stasis Field had been ready for 31 seconds.'
        );
        expect(runInsight(run)).toBe(
            'A beam circle ended the run. Your ability had been ready for 31 seconds.'
        );
    });

    it('counts a long wait in minutes', () => {
        expect(runInsight(result({ readySince: 130 }))).toContain('for 2 minutes');
    });

    it.each([
        [{ salvos: 0 }, 'never fired a missile'],
        [{ rolls: 0, reflects: 0 }, 'never rolled'],
        [{ abilities: 0, readySeconds: 90 }, 'never used'],
        [{ rolls: 40, reflects: 5 }, 'Only 5 shots came back from 40 rolls'],
        [{ counters: 0 }, 'You turned back 25 shots'],
        [{ bestSalvo: 2 }, 'Your best salvo took 2'],
        [{ readySeconds: 200 }, 'sat ready for 3 minutes'],
        [{ contracts: 0 }, 'without a contract'],
        [{ counters: 7 }, 'You countered 7 times'],
        [{ bestSalvo: 8 }, 'fine shooting'],
    ] as [Partial<RunStats>, string][])('says something about %j', (stats, expected) => {
        expect(runInsight(result(stats))).toContain(expected);
    });

    it('asks nothing of a run too short to judge', () => {
        const run = result(
            { salvos: 0, rolls: 0, reflects: 0, abilities: 0, contracts: 0, readySeconds: 0 },
            { seconds: 15, sector: 1 }
        );
        expect(runInsight(run)).toBe(
            'Enemy fire ended the run. A roll at the last instant throws shots back at whoever fired them.'
        );
    });

    it.each(['shot', 'beam', 'lightning', 'rock', 'spar', 'ram'] as const)(
        'has an ending and a remedy for %s that fit the panel',
        (lastHit) => {
            const line = runInsight(result({ lastHit })) ?? '';
            expect(line).toMatch(/ended the run\. \S/);
            expect(line.length).toBeLessThan(130);
        }
    );

    it('blames nobody for a run the player ended', () => {
        expect(runInsight(result({ readySince: 40 }), { retired: true })).toBe(
            'Your ability had been ready for 40 seconds.'
        );
        expect(runInsight(result(), { retired: true })).toBeNull();
        expect(runInsight(result({ lastHit: null }))).toBeNull();
    });
});
