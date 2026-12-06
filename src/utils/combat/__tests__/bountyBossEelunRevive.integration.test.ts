/**
 * Abyssal Eelun's charged "The Boss revives Beleth, grants a Shield equal to 11% of its Max HP to
 * all allies, and gives one extra end of round action to all other allies". The revive resolves
 * first in written order: a dead Beleth comes back at full HP before the cast's shield and extra
 * action are handed out, so she gets both. A living Beleth is left alone, and a revived Beleth can
 * die again. Every board runs with the kit on the player side and on the enemy side.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { parseReviveNamedAlly } from '../../skillTextParser';
import { bossShip, npcShip, npcShipId } from '../../../constants/bountyBosses';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import {
    boardInput,
    hitKit,
    NO_KIT,
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import { parsePattern, parseTarget } from '../../targetingParser';
import type { CombatActor } from '../state';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];

const EELUN_HP = 1_000_000;
const BELETH_HP = 300_000;
const SHIELD = Math.round(EELUN_HP * 0.11);

const eelun = (): BoardUnit => ({
    id: 'eelun',
    kit: buildShipAbilities(bossShip('eelun', 33)!),
    position: 'M4',
    speed: 300,
    hp: EELUN_HP,
    hacking: 1e6,
    chargeCount: 3,
    startCharged: true,
    pattern: parsePattern('Pattern-All'),
    target: parseTarget('all'),
});

const beleth = (): BoardUnit => ({
    id: 'beleth',
    shipId: npcShipId('beleth', 135),
    kit: buildShipAbilities(npcShip('beleth', 135)!),
    position: 'M3',
    speed: 100,
    hp: BELETH_HP,
    pattern: parsePattern('Pattern-Support-All'),
    target: parseTarget('all-allies'),
});

/** Hits every unit on the other side once per round, before Eelun acts. */
const sweeper = (attack: number): BoardUnit => ({
    id: 'sweeper',
    kit: hitKit(100),
    position: 'M1',
    speed: 500,
    attack,
    hp: 1e12,
    pattern: parsePattern('Pattern-All'),
    target: parseTarget('all'),
});

const idle = (id = 'idle'): BoardUnit => ({ id, kit: NO_KIT, position: 'B3', speed: 2, hp: 1e12 });

type Ev<T extends CombatEvent['type']> = Extract<CombatEvent, { type: T }>;
const ofType = <T extends CombatEvent['type']>(events: CombatEvent[], type: T): Ev<T>[] =>
    events.filter((e): e is Ev<T> => e.type === type);

const run = (placement: Placement, opponent: BoardUnit, rounds: number) => {
    const carrier = eelun();
    const ally = beleth();
    const { input, id } = boardInput(
        placement,
        carrier,
        [ally],
        [opponent, ...(opponent.id === 'idle' ? [] : [idle()])],
        rounds
    );
    const bus = createEventBus();
    const events: CombatEvent[] = [];
    for (const type of [
        'turn-started',
        'skill-fired',
        'ship-destroyed',
        'ship-revived',
        'shield-applied',
        'charge-changed',
    ] as const)
        bus.on(type, (e: CombatEvent) => events.push(e));
    let actors: CombatActor[] = [];
    const hpAtRevive: number[] = [];
    bus.on('ship-revived', (e) => {
        hpAtRevive.push(actors.find((a) => a.id === e.actorId)?.currentHp ?? NaN);
    });
    runCombat({ ...input, bus, __testTapActors: (all) => (actors = all) });
    return {
        events,
        hpAtRevive,
        e: id(carrier),
        b: id(ally),
        actor: (actorId: string) => actors.find((a) => a.id === actorId)!,
    };
};

describe('parseReviveNamedAlly', () => {
    it('reads the named unit from the real Lv33 charged text and ignores cheat-death wording', () => {
        const text = bossShip('eelun', 33)!.chargeSkillText!;
        expect(parseReviveNamedAlly(text).map((r) => r.addId)).toEqual(['beleth']);
        expect(parseReviveNamedAlly('This unit revives with 30% HP once.')).toEqual([]);
    });
});

describe.each(SIDES)('Eelun revives Beleth, kit on the %s side', (placement) => {
    it('a dead Beleth returns at full HP with the cast shield and an end-of-round action', () => {
        // The sweep kills Beleth (300k HP) and leaves Eelun (1M HP) standing.
        const r = run(placement, sweeper(400_000), 1);
        expect(ofType(r.events, 'ship-destroyed').map((d) => d.actorId)).toEqual([r.b]);
        const revived = ofType(r.events, 'ship-revived');
        expect(revived.map((v) => v.actorId)).toEqual([r.b]);
        expect(r.hpAtRevive).toEqual([BELETH_HP]);
        expect(r.actor(r.b).destroyedRound).toBeUndefined();
        const shield = ofType(r.events, 'shield-applied')
            .filter((s) => s.granterId === r.e)
            .flatMap((s) => s.perTarget ?? [])
            .find((t) => t.targetId === r.b);
        expect(shield?.amount).toBe(SHIELD);
        const turns = ofType(r.events, 'turn-started').filter((t) => t.round === 1);
        const castAt = turns.findIndex((t) => t.actorId === r.e);
        expect(turns.slice(castAt + 1).some((t) => t.actorId === r.b)).toBe(true);
    });

    it('a living Beleth is left alone', () => {
        const r = run(placement, idle(), 1);
        expect(ofType(r.events, 'ship-revived')).toEqual([]);
        expect(ofType(r.events, 'ship-destroyed')).toEqual([]);
        expect(r.actor(r.b).currentHp).toBe(BELETH_HP);
    });

    it('a revived Beleth dies again: a second death and the ally-death charge grant again', () => {
        const r = run(placement, sweeper(450_000), 2);
        expect(ofType(r.events, 'ship-destroyed').filter((d) => d.actorId === r.b)).toHaveLength(2);
        expect(r.actor(r.b).timesDestroyed).toBe(2);
        // Eelun reaches round 2's first death with a spent charge pool (the revive cast reset it),
        // so the grant is visible: it lands between Beleth's second death and Eelun's next cast.
        const secondDeath = r.events.findIndex(
            (ev, idx) =>
                ev.type === 'ship-destroyed' &&
                ev.actorId === r.b &&
                r.events.findIndex((x) => x.type === 'ship-destroyed' && x.actorId === r.b) < idx
        );
        const nextCast = r.events.findIndex(
            (ev, idx) => idx > secondDeath && ev.type === 'skill-fired' && ev.actorId === r.e
        );
        const grant = r.events
            .slice(secondDeath, nextCast)
            .filter(
                (ev) =>
                    ev.type === 'charge-changed' &&
                    ev.actorId === r.e &&
                    ev.reason === 'manip' &&
                    ev.newCharge > ev.oldCharge
            );
        expect(grant).toHaveLength(1);
    });
});
