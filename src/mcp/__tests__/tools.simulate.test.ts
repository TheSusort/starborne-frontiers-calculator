import { describe, it, expect, vi } from 'vitest';
import { fetchEngineeringStats, fetchGearByIds, fetchShips } from '../../services/fleetReads';
import { runSeedSet } from '../../utils/simulator/seededRuns';
import { runStatSweep, sweepSteps } from '../../utils/simulator/statSweep';
import { analyseSweep } from '../../utils/simulator/sweepAnalysis';
import type { PairedDelta } from '../../utils/simulator/deltaStats';
import {
    DEFAULT_RUNS_PER_STEP,
    MAX_BATTLES,
    MAX_SWEEP_POINTS,
    buildBattleInput,
    type BoardData,
    type BoardInput,
} from '../simBoards';
import { battleLog, simulateBattle, sweepStat } from '../tools/simulate';
import { findShipTemplates } from '../tools/ships';
import { bossShip } from '../../constants/bountyBosses';
import { McpToolError, type McpToolContext } from '../types';
import { AUTH_USER, STRANGER, call, ctxOver } from './fixtures';
import { simTables as tables, vsAtlas } from './simFixtures';

/** Everything `buildBattleInput` needs, read the same way the tool's own `loadBoardData` does —
 *  reused here rather than exported from `tools/simulate.ts` only for this test. */
async function loadBoardDataForTest(board: BoardInput, ctx: McpToolContext): Promise<BoardData> {
    const templateNames = (board.enemy ?? []).flatMap((cell) =>
        'template' in cell ? [cell.template] : []
    );
    const [ships, engineering, templates] = await Promise.all([
        fetchShips(ctx.db, AUTH_USER),
        fetchEngineeringStats(ctx.db, AUTH_USER),
        templateNames.length > 0
            ? findShipTemplates(ctx.db, templateNames)
            : Promise.resolve(new Map()),
    ]);
    const placedIds = new Set(
        [...board.player, ...(board.enemy ?? [])].flatMap((cell) =>
            'ship_id' in cell ? [cell.ship_id] : []
        )
    );
    const gearIds = ships
        .filter((ship) => placedIds.has(ship.id))
        .flatMap((ship) => [...Object.values(ship.equipment), ...Object.values(ship.implants)])
        .filter((id): id is string => Boolean(id));
    const gear = await fetchGearByIds(ctx.db, AUTH_USER, gearIds);
    return {
        ships,
        templates,
        gearById: new Map(gear.map((piece) => [piece.id, piece])),
        engineering: engineering ?? { stats: [] },
    };
}

const pairedDelta = ({ mean, se, n, distinguishable }: PairedDelta) => ({
    mean,
    se,
    n,
    distinguishable,
});

interface BattleOut {
    runs: number;
    outcome: { player_wins: number; enemy_wins: number; win_rate: number };
    seeds: { seed: number; winner: 'player' | 'enemy'; rounds: number }[];
    ships: {
        side: string;
        position: string;
        name: string;
        damage_dealt: number;
        damage_taken: number;
        healing_done: number;
    }[];
    unsimulated: unknown[];
}

/** A battle's output with the ship names removed, to compare two boards that differ only in
 *  which of your ships sits at a position. */
const withoutNames = (out: unknown) => {
    const battle = out as BattleOut;
    return { ...battle, ships: battle.ships.map(({ name: _name, ...rest }) => rest) };
};

// Every real leader line is simulated, so the unsimulated-list tests use a synthetic
// Marauders leader whose one line carries a condition the pass does not model.
const { UNMODELLED_TEXT } = vi.hoisted(() => ({
    UNMODELLED_TEXT: '+25% direct damage while below 50% HP',
}));
vi.mock('../../constants/squadLeaders', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../constants/squadLeaders')>();
    return {
        ...actual,
        SQUAD_LEADERS: {
            ...actual.SQUAD_LEADERS,
            MARAUDERS: [
                ...actual.SQUAD_LEADERS.MARAUDERS,
                {
                    name: 'Test Unsimulated',
                    rarity: 'rare',
                    stages: [
                        [],
                        [
                            {
                                kind: 'modifier',
                                target: 'all-allies',
                                channel: 'outgoingDamage',
                                value: 25,
                                condition: { text: 'while below 50% HP' },
                                text: UNMODELLED_TEXT,
                            },
                        ],
                        [],
                    ],
                },
            ],
        },
    };
});

/** A Marauders leader whose stage-2 effect the simulator does not model. */
const UNMODELLED_LEADER = { faction: 'MARAUDERS', name: 'Test Unsimulated', stage: 2 };

describe('simulate_battle', () => {
    it('runs 20 battles by default and reports both sides', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(simulateBattle, vsAtlas('s1'), ctx)) as BattleOut;

        expect(out.runs).toBe(20);
        const { player_wins, enemy_wins } = out.outcome;
        expect(player_wins + enemy_wins).toBe(20);
        expect(out.outcome).not.toHaveProperty('draws');
        expect(out.ships.map((s) => [s.side, s.position, s.name])).toEqual([
            ['player', 'T1', 'Geared'],
            ['enemy', 'T1', 'Atlas'],
        ]);
        expect(out.ships[0].damage_dealt).toBeGreaterThan(0);
        expect(out.unsimulated).toEqual([]);
    });

    it('fights a bounty boss encounter: the boss on its anchor cell and its adds on theirs', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(
            simulateBattle,
            {
                player: [{ position: 'T1', ship_id: 's1' }],
                enemy_boss: { bounty: 'colosso', level: 33 },
                runs: 2,
            },
            ctx
        )) as BattleOut;

        expect(
            out.ships.filter((s) => s.side === 'enemy').map((s) => [s.position, s.name])
        ).toEqual([
            ['T1', 'Abyssal Major Grand'],
            ['T3', 'Abyssal General Colosso'],
            ['M1', 'Abyssal Major Grand'],
            ['M2', 'Abyssal Major Grand'],
            ['B1', 'Abyssal Major Grand'],
        ]);
        expect(out.ships.find((s) => s.side === 'enemy')!.damage_dealt).toBeGreaterThan(0);
    });

    it('lists each fight in the seed set, winner and length matching the aggregate counts', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(
            simulateBattle,
            vsAtlas('s1', { runs: 5, seed: 10 }),
            ctx
        )) as BattleOut;

        expect(out.seeds.map((s) => s.seed)).toEqual([10, 11, 12, 13, 14]);
        for (const s of out.seeds) {
            expect(['player', 'enemy']).toContain(s.winner);
            expect(s.rounds).toBeGreaterThan(0);
        }
        const counted = { player: 0, enemy: 0 };
        for (const s of out.seeds) counted[s.winner]++;
        expect(counted).toEqual({
            player: out.outcome.player_wins,
            enemy: out.outcome.enemy_wins,
        });
    });

    it('is reproducible for the same seed', async () => {
        const { ctx } = ctxOver(tables());
        const raw = vsAtlas('s1', { runs: 5, seed: 42 });

        expect(await call(simulateBattle, raw, ctx)).toEqual(await call(simulateBattle, raw, ctx));
    });

    it('reads gear: a geared ship fights exactly as a bare ship with the same final attack', async () => {
        const { ctx } = ctxOver(tables());

        // 2000 base + the 3000 weapon, against a bare 5000.
        const geared = await call(simulateBattle, vsAtlas('s1'), ctx);
        const base5000 = await call(simulateBattle, vsAtlas('s3'), ctx);
        const bare = await call(simulateBattle, vsAtlas('s2'), ctx);

        expect(withoutNames(geared)).toEqual(withoutNames(base5000));
        expect(withoutNames(bare)).not.toEqual(withoutNames(geared));
    });

    it('reads gear stats afresh on every call', async () => {
        const first = ctxOver(tables({ weaponAttack: 3000 }));
        const second = ctxOver(tables({ weaponAttack: 500 }));

        const before = await call(simulateBattle, vsAtlas('s1'), first.ctx);
        const after = await call(simulateBattle, vsAtlas('s1'), second.ctx);

        expect(withoutNames(before)).toEqual(
            withoutNames(await call(simulateBattle, vsAtlas('s3'), first.ctx))
        );
        expect(withoutNames(after)).not.toEqual(withoutNames(before));
    });

    it('lists the effects of your squad leader the simulator does not model', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(
            simulateBattle,
            vsAtlas('m1', { player_leader: UNMODELLED_LEADER }),
            ctx
        )) as BattleOut;

        expect(out.unsimulated).toEqual([{ ship: 'Marauder', texts: [UNMODELLED_TEXT] }]);
    });

    it("lists the effects of the enemy's squad leader the simulator does not model", async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(
            simulateBattle,
            {
                player: [{ position: 'T1', ship_id: 's2' }],
                enemy: [{ position: 'T1', ship_id: 'm2' }],
                enemy_leader: UNMODELLED_LEADER,
            },
            ctx
        )) as BattleOut;

        expect(out.unsimulated).toEqual([{ ship: 'Other Marauder', texts: [UNMODELLED_TEXT] }]);
    });

    it('refuses a profile that is not one of yours', async () => {
        const { ctx } = ctxOver(tables());

        await expect(
            call(simulateBattle, vsAtlas('s1', { profile_id: STRANGER }), ctx)
        ).rejects.toEqual(new McpToolError('not one of your profiles'));
    });

    it('accepts 50 runs and rejects 51', () => {
        expect(simulateBattle.input.safeParse(vsAtlas('s1', { runs: 50 })).success).toBe(true);
        expect(simulateBattle.input.safeParse(vsAtlas('s1', { runs: 51 })).success).toBe(false);
    });

    it('reports the same figures the engine itself produces for this input', async () => {
        const { ctx } = ctxOver(tables());
        const raw = vsAtlas('s1', { runs: 3, seed: 42 });
        const board = simulateBattle.input.parse(raw);

        const { input, getGearPiece } = buildBattleInput(
            board,
            await loadBoardDataForTest(board, ctx)
        );
        const aggregate = runSeedSet(input, board.seed, board.runs, getGearPiece);

        const out = (await call(simulateBattle, raw, ctx)) as BattleOut;

        // The geared ship (~5000 attack) and the Atlas template (3000 attack, 180% hit) deal
        // different damage to each other, so this board actually exercises damage_taken.
        expect(out.ships[0].damage_dealt).not.toBe(out.ships[0].damage_taken);
        expect(out.ships.some((ship) => ship.damage_taken > 0)).toBe(true);

        expect(out.runs).toBe(aggregate.count);
        expect(out.outcome).toEqual({
            player_wins: aggregate.wins.player,
            enemy_wins: aggregate.wins.enemy,
            win_rate: aggregate.wins.player / aggregate.count,
            mean_rounds: aggregate.meanRounds,
            median_rounds: aggregate.medianRounds,
        });
        const correctShips = aggregate.roster.map((entry) => {
            const totals = aggregate.perActorMean[entry.actorId];
            return {
                side: entry.side,
                position: entry.position,
                name: entry.name,
                damage_dealt: Math.round(totals?.damageDealt ?? 0),
                damage_taken: Math.round(totals?.damageTaken ?? 0),
                healing_done: Math.round(totals?.healingDone ?? 0),
            };
        });
        expect(out.ships).toEqual(correctShips);

        // Mutation check for the mapping above: a build that reported damage_taken from
        // totals.damageDealt (dealt and taken differ on this board, asserted earlier) would
        // produce this shape, and this assertion is what would have gone red against it.
        const mutantShips = aggregate.roster.map((entry) => {
            const totals = aggregate.perActorMean[entry.actorId];
            return {
                side: entry.side,
                position: entry.position,
                name: entry.name,
                damage_dealt: Math.round(totals?.damageDealt ?? 0),
                damage_taken: Math.round(totals?.damageDealt ?? 0),
                healing_done: Math.round(totals?.healingDone ?? 0),
            };
        });
        expect(mutantShips).not.toEqual(correctShips);
        expect(out.ships).not.toEqual(mutantShips);
    });
});

interface LogOut {
    seed: number;
    outcome: { winner: string; rounds: number };
    ships: BattleOut['ships'];
    unsimulated: unknown[];
    log: string;
}

describe('battle_log', () => {
    it('returns one fight with its full log, every line naming a roster ship', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(battleLog, vsAtlas('s1', { seed: 7 }), ctx)) as LogOut;

        expect(out.seed).toBe(7);
        expect(['player', 'enemy']).toContain(out.outcome.winner);
        expect(out.outcome.rounds).toBeGreaterThan(0);
        expect(out.ships.map((s) => [s.side, s.position, s.name])).toEqual([
            ['player', 'T1', 'Geared'],
            ['enemy', 'T1', 'Atlas'],
        ]);
        expect(out.log.startsWith('=== ROUND 1\n')).toBe(true);
        expect(out.log).toContain('P.Geared@T1');
        expect(out.log).toContain('E.Atlas@T1');
        // A raw engine actor id in place of a label means the roster and the log disagree.
        const lineShape =
            /^(=== ROUND \d+|-- TURN [PE]\..+?@[TMB][1-4] .*|\s+(\[start\] |\[end\] )?[a-z-]+ [PE]\..+?@[TMB][1-4].*)$/;
        for (const line of out.log.split('\n').filter(Boolean)) {
            expect(line).toMatch(lineShape);
        }
        // `lineShape`'s trailing `.*` on the target-list branch lets a raw engine id through
        // after the first labelled target — this catches that case directly.
        expect(out.log).not.toMatch(/(^|[ ,>])(p:|e:|attacker\b)/m);
    });

    it('is the same fight simulate_battle reports for one run of that seed', async () => {
        const { ctx } = ctxOver(tables());
        // A longer fight (Atlas buffed to 200000 hp) so the seeds below diverge; the control
        // assertion at the end of this test proves they do.
        const board = {
            ...vsAtlas('s1'),
            enemy: [
                {
                    position: 'T1',
                    template: 'Atlas',
                    variant: 'r0',
                    stat_overrides: { hp: 200000 },
                },
            ],
        };

        const logs: LogOut[] = [];
        for (const seed of [1, 2, 3]) {
            const log = (await call(battleLog, { ...board, seed }, ctx)) as LogOut;
            const sim = (await call(
                simulateBattle,
                { ...board, seed, runs: 1 },
                ctx
            )) as BattleOut & { outcome: { mean_rounds: number } };

            expect(log.ships).toEqual(sim.ships);
            expect(log.outcome.rounds).toBe(sim.outcome.mean_rounds);
            expect(log.unsimulated).toEqual(sim.unsimulated);
            expect(sim.seeds[0]).toEqual({
                seed,
                winner: log.outcome.winner,
                rounds: log.outcome.rounds,
            });
            logs.push(log);
        }

        // Control: proves the three seeds above are not secretly the same fight.
        expect(new Set(logs.map((l) => JSON.stringify(l.ships))).size).toBeGreaterThan(1);
    });

    it('lists squad-leader effects the simulator does not model', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(
            battleLog,
            vsAtlas('m1', { player_leader: UNMODELLED_LEADER }),
            ctx
        )) as LogOut;

        expect(out.unsimulated).toEqual([{ ship: 'Marauder', texts: [UNMODELLED_TEXT] }]);
    });

    it('takes no runs', () => {
        expect(battleLog.input.safeParse(vsAtlas('s1', { runs: 2 })).success).toBe(false);
    });
});

interface SweepOut {
    current_value: number;
    unsimulated: unknown[];
    points: {
        value: number;
        is_reference: boolean;
        team_damage: number;
        delta?: { team_damage: { distinguishable: boolean } };
    }[];
}

const sweep = (extra = {}) => ({
    ...vsAtlas('s1'),
    target: { side: 'player', position: 'T1' },
    stat: 'attack',
    from: 1000,
    to: 9000,
    step: 4000,
    runs_per_step: 3,
    ...extra,
});

describe('sweep_stat', () => {
    it("measures from the target's current value, which is one of the points", async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(sweepStat, sweep(), ctx)) as SweepOut;

        // 2000 base + 3000 weapon.
        expect(out.current_value).toBe(5000);
        const reference = out.points.filter((p) => p.is_reference);
        expect(reference.map((p) => p.value)).toEqual([5000]);
        expect(out.points.filter((p) => !p.is_reference).every((p) => p.delta)).toBe(true);
    });

    it('is not vacuous: team damage moves across the steps', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(sweepStat, sweep(), ctx)) as SweepOut;

        expect(new Set(out.points.map((p) => p.team_damage)).size).toBeGreaterThan(1);
    });

    it('sweeps a stat on a boss, addressed at its anchor cell', async () => {
        const { ctx } = ctxOver(tables());
        const { enemy: _enemy, ...base } = sweep({
            target: { side: 'enemy', position: 'T3' },
            stat: 'defence',
            from: 10000,
            to: 30000,
            step: 20000,
            runs_per_step: 1,
        });

        const out = (await call(
            sweepStat,
            { ...base, enemy_boss: { bounty: 'colosso', level: 33 } },
            ctx
        )) as SweepOut;

        expect(out.current_value).toBe(bossShip('colosso', 33)!.baseStats.defence);
    });

    it('sweeps a stat on an enemy ship', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(
            sweepStat,
            sweep({ target: { side: 'enemy', position: 'T1' } }),
            ctx
        )) as SweepOut;

        // The Atlas template's attack, not the player ship's 5000.
        expect(out.current_value).toBe(3000);
        expect(out.points.filter((p) => p.is_reference).map((p) => p.value)).toEqual([3000]);
        expect(out.points.map((p) => p.value)).toEqual([1000, 3000, 5000, 9000]);
    });

    it('lists squad-leader effects the simulator does not model', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(
            sweepStat,
            sweep({
                player: [{ position: 'T1', ship_id: 'm1' }],
                player_leader: UNMODELLED_LEADER,
            }),
            ctx
        )) as SweepOut;

        expect(out.unsimulated).toEqual([{ ship: 'Marauder', texts: [UNMODELLED_TEXT] }]);
    });

    it('reports no unsimulated effects without a squad leader', async () => {
        const { ctx } = ctxOver(tables());

        const out = (await call(sweepStat, sweep(), ctx)) as SweepOut;

        expect(out.unsimulated).toEqual([]);
    });

    it('rejects a target position with no ship', async () => {
        const { ctx } = ctxOver(tables());

        await expect(
            call(sweepStat, sweep({ target: { side: 'player', position: 'B4' } }), ctx)
        ).rejects.toEqual(new McpToolError('No player ship at B4.'));
    });

    it('rejects more than 10 requested steps as a tool error', async () => {
        const { ctx } = ctxOver(tables());

        await expect(
            call(sweepStat, sweep({ from: 1000, to: 11000, step: 1000 }), ctx)
        ).rejects.toEqual(
            new McpToolError('a sweep runs at most 10 steps, not counting the current value')
        );
    });

    it('does not count the current value against the step limit', async () => {
        const { ctx } = ctxOver(tables());

        // Ten grid points, none of them the current 5000, at the default runs per step.
        const { runs_per_step: _omitted, ...rest } = sweep({ from: 1100, to: 10100, step: 1000 });
        const out = (await call(sweepStat, rest, ctx)) as SweepOut;

        expect(out.points).toHaveLength(11);
        expect(out.points.filter((p) => p.is_reference).map((p) => p.value)).toEqual([5000]);
    });

    it('fits a full default sweep under the battle cap', () => {
        expect((MAX_SWEEP_POINTS + 1) * DEFAULT_RUNS_PER_STEP).toBeLessThanOrEqual(MAX_BATTLES);
    });

    it('defaults to 10 runs per step, and accepts 20 but not 21', () => {
        const { runs_per_step: _omitted, ...rest } = sweep();
        expect(sweepStat.input.parse(rest).runs_per_step).toBe(10);
        expect(sweepStat.input.safeParse(sweep({ runs_per_step: 20 })).success).toBe(true);
        expect(sweepStat.input.safeParse(sweep({ runs_per_step: 21 })).success).toBe(false);
    });

    it('reports the same points the engine itself produces for this input', async () => {
        const { ctx } = ctxOver(tables());
        const raw = sweep({ runs_per_step: 3 });
        const board = sweepStat.input.parse(raw);

        const { input, getGearPiece } = buildBattleInput(
            board,
            await loadBoardDataForTest(board, ctx)
        );
        const team = board.target.side === 'player' ? input.playerTeam : input.enemyTeam;
        const placement = team.find((candidate) => candidate.position === board.target.position)!;
        const current = placement.statOverrides![board.stat]!;
        const steps = sweepSteps(board.stat, board.from, board.to, board.step, current);
        const sweepResult = runStatSweep(
            input,
            board.target,
            board.stat,
            steps,
            board.seed,
            board.runs_per_step,
            getGearPiece
        );
        const points = analyseSweep(sweepResult);

        const out = (await call(sweepStat, raw, ctx)) as SweepOut;

        expect(out.current_value).toBe(current);
        expect(out.points).toEqual(
            points.map((point) => ({
                value: point.value,
                is_reference: point.isReference,
                win_rate: point.winRate,
                mean_rounds: point.meanRounds,
                team_damage: Math.round(point.playerDamage),
                ...(point.deltas && {
                    delta: {
                        win_rate: pairedDelta(point.deltas.winRate),
                        mean_rounds: pairedDelta(point.deltas.meanRounds),
                        team_damage: pairedDelta(point.deltas.playerDamage),
                    },
                }),
            }))
        );
        // At least one non-reference point carries a full delta series.
        expect(points.some((point) => point.deltas)).toBe(true);
    });
});
