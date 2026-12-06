/**
 * Abyssal Corson's "ignores Defenders and all targeting changing effects" on BOTH his active and
 * his charged skill, built through the simulator's real board path (`simulateBattle`): he still
 * strikes the front-most non-defender through Taunt, Provoke, Concentrate Fire and Stealth.
 * Every scenario runs with Corson on either side.
 *
 * Validity control: the same Corson with the "all targeting changing effects" clause removed from
 * his skill text IS steered by each effect, so a pass cannot come from a board that never steers.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setRateGateRng, resetRateGateRng } from '../../calculators/rateAccumulator';
import {
    simulateBattle,
    type BattlePlacement,
    type BattleResult,
} from '../../calculators/battleSimulator';
import { npcShip } from '../../../constants/bountyBosses';
import { FOCUS_ID } from '../__testutils__/realKitBoard';
import type { Ship } from '../../../types/ship';
import type { ShipTypeName } from '../../../constants/shipTypes';
import type { Position } from '../../../types/encounters';

beforeEach(() => setRateGateRng(() => 0.999999));
afterEach(() => resetRateGateRng());

type Side = 'player' | 'enemy';
const SIDES: Side[] = ['player', 'enemy'];
const ROUNDS = 4;

const STEALTH_SELF = 'This Unit gains <unit-skill>Stealth</unit-skill> for 5 turns.';
const TAUNT_SELF = 'This Unit gains <unit-skill>Taunt</unit-skill> for 5 turns.';
const PROVOKE_FRONT = 'This Unit applies <unit-skill>Provoke</unit-skill> for 1 turn.';
const CONCENTRATE_BACK = 'This Unit applies <unit-skill>Concentrate Fire</unit-skill> for 5 turns.';
const IDLE = 'This Unit gains <unit-skill>Speed Up I</unit-skill> for 1 turn.';

const dummy = (
    id: string,
    type: ShipTypeName,
    activeSkillText: string,
    speed: number,
    activeTarget = 'front'
): Ship => ({
    id,
    name: id,
    rarity: 'legendary',
    faction: 'MPL',
    type,
    baseStats: {
        hp: 1e12,
        attack: 0,
        defence: 0,
        hacking: 10_000,
        security: 0,
        crit: 0,
        critDamage: 0,
        speed,
    },
    equipment: {},
    implants: {},
    refits: [],
    affinity: 'antimatter',
    activeSkillText,
    activeTarget,
    activePattern: 'Pattern-Base',
    chargeSkillCharge: 0,
});

const place = (ship: Ship, position: Position): BattlePlacement => ({
    ship,
    position,
    statOverrides: {
        attack: ship.baseStats.attack,
        crit: 0,
        critDamage: 0,
        defensePenetration: 0,
        hacking: ship.baseStats.hacking,
        defence: ship.baseStats.defence,
        hp: ship.baseStats.hp,
        speed: ship.baseStats.speed,
    },
});

const corsonShip = (withClause: boolean): Ship => {
    const real = npcShip('corson', 135)!;
    if (withClause) return real;
    const strip = (t?: string) => t?.replace(' and all targeting changing effects', '');
    return {
        ...real,
        activeSkillText: strip(real.activeSkillText),
        chargeSkillText: strip(real.chargeSkillText),
        baseStats: { ...real.baseStats, hp: 1e12, speed: 1 },
    };
};

interface Scenario {
    /** The opposing board; `[0]` is the victim the attack should pick (front-most non-defender). */
    wanted: { ship: Ship; position: Position };
    /** The unit the effect pulls the attack toward instead. */
    lure: { ship: Ship; position: Position };
    /** Corson's own side: Corson at the front, plus any allies behind him. */
    allies?: { ship: Ship; position: Position }[];
}

const run = (
    corsonSide: Side,
    sc: Scenario,
    withClause: boolean
): { result: BattleResult; wantedId: string; lureId: string; corsonId: string } => {
    const corson = place(corsonShip(withClause), 'M4');
    const corsonTeam = [corson, ...(sc.allies ?? []).map((a) => place(a.ship, a.position))];
    const opp = [place(sc.wanted.ship, sc.wanted.position), place(sc.lure.ship, sc.lure.position)];
    const input =
        corsonSide === 'player'
            ? { playerTeam: corsonTeam, enemyTeam: opp, rounds: ROUNDS }
            : { playerTeam: opp, enemyTeam: corsonTeam, rounds: ROUNDS };
    const oppSide: Side = corsonSide === 'player' ? 'enemy' : 'player';
    const id = (team: Side, i: number, ship: Ship) =>
        team === 'player' ? (i === 0 ? FOCUS_ID : `p:${ship.id}:${i}`) : `e:${ship.id}:${i}`;
    return {
        result: simulateBattle(input),
        corsonId: id(corsonSide, 0, corson.ship),
        wantedId: id(oppSide, 0, opp[0].ship),
        lureId: id(oppSide, 1, opp[1].ship),
    };
};

/** Each of Corson's turns, and whether it fired the charged skill. */
const corsonTurns = (result: BattleResult, corsonId: string) =>
    result.combatLog.flatMap((r) =>
        r.turns
            .filter((t) => t.actorId === corsonId)
            .map((t) => ({
                round: r.round,
                charged: t.chargeMax > 0 && t.chargeBefore >= t.chargeMax,
            }))
    );

const damageIn = (result: BattleResult, round: number, id: string): number =>
    result.rounds.find((r) => r.round === round)?.ships.find((s) => s.actorId === id)
        ?.damageTaken ?? 0;

const stealthed = dummy('wanted', 'ATTACKER', STEALTH_SELF, 200);
const plainWanted = dummy('wanted', 'ATTACKER', IDLE, 200);

const SCENARIOS: Record<string, Scenario> = {
    'a defender at the front': {
        wanted: { ship: dummy('wanted', 'ATTACKER', IDLE, 200), position: 'M3' },
        lure: { ship: dummy('lure', 'DEFENDER', IDLE, 200), position: 'M4' },
    },
    'a Taunt on a unit behind': {
        wanted: { ship: plainWanted, position: 'M4' },
        lure: { ship: dummy('lure', 'ATTACKER', TAUNT_SELF, 200), position: 'M1' },
    },
    'a Provoke on Corson from a unit behind': {
        wanted: { ship: plainWanted, position: 'M4' },
        lure: { ship: dummy('lure', 'ATTACKER', PROVOKE_FRONT, 200), position: 'M1' },
    },
    'a Concentrate Fire on a unit behind': {
        wanted: { ship: plainWanted, position: 'M4' },
        lure: { ship: dummy('lure', 'ATTACKER', IDLE, 200), position: 'M1' },
        allies: [
            {
                ship: dummy('marker', 'ATTACKER', CONCENTRATE_BACK, 200, 'back'),
                position: 'M1',
            },
        ],
    },
    'the front-most non-defender Stealthed': {
        wanted: { ship: stealthed, position: 'M4' },
        lure: { ship: dummy('lure', 'ATTACKER', IDLE, 200), position: 'M1' },
    },
};

describe.each(SIDES)('Abyssal Corson targeting, on the %s side', (corsonSide) => {
    describe.each(Object.entries(SCENARIOS))('%s', (_name, sc) => {
        it('hits the wanted unit on his active and his charged skill, never the lure', () => {
            const { result, wantedId, lureId, corsonId } = run(corsonSide, sc, true);
            const turns = corsonTurns(result, corsonId);
            expect(turns.some((t) => t.charged)).toBe(true);
            expect(turns.some((t) => !t.charged)).toBe(true);
            for (const { round } of turns) {
                expect(damageIn(result, round, wantedId)).toBeGreaterThan(0);
                expect(damageIn(result, round, lureId)).toBe(0);
            }
        });
    });

    describe.each(Object.entries(SCENARIOS).filter(([n]) => n !== 'a defender at the front'))(
        'validity control, %s',
        (_name, sc) => {
            it('without the clause the same board steers him onto the lure', () => {
                const { result, lureId, corsonId } = run(corsonSide, sc, false);
                const first = corsonTurns(result, corsonId)[0];
                expect(damageIn(result, first.round, lureId)).toBeGreaterThan(0);
            });
        }
    );
});
