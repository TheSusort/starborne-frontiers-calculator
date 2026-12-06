/**
 * Abyssal Corson (Lv 135) on his real built kit: "While this unit is alive, all other allies take
 * 40% less damage" and the start-of-combat Provoke. Every scenario runs with Corson on either side.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { bossShip, npcShip } from '../../../constants/bountyBosses';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import {
    boardInput,
    hitKit,
    NO_KIT,
    FOCUS_ID,
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import { parsePattern, parseTarget } from '../../targetingParser';
import { checkInvariants } from '../audit/invariants';
import { buildAuditTrail, type BattleResult } from '../../calculators/battleSimulator';
import type { CombatActor } from '../state';
import type { ShipSkills } from '../../../types/abilities';
import type { AffinityName } from '../../../types/ship';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];

type Ev<T extends CombatEvent['type']> = Extract<CombatEvent, { type: T }>;

const TYPES = [
    'attacked',
    'dot-ticked',
    'hit-incoming-factor',
    'debuff-applied',
    'ship-destroyed',
] as const;

const capture = (input: CombatEngineInput): CombatEvent[] => {
    const bus = createEventBus();
    const events: CombatEvent[] = [];
    for (const type of TYPES) bus.on(type, (e) => events.push(e));
    runCombat({ ...input, bus });
    return events;
};

const ofType = <T extends CombatEvent['type']>(events: CombatEvent[], type: T): Ev<T>[] =>
    events.filter((e): e is Ev<T> => e.type === type);

const passiveOnly = (kit: ShipSkills): ShipSkills => ({
    slots: [{ slot: 'active', abilities: [] }, ...kit.slots.filter((s) => s.slot === 'passive')],
});

const corsonKit = (): ShipSkills => passiveOnly(buildShipAbilities(npcShip('corson', 135)!));

/** Thermal has the affinity edge over Corson's chemical, so his start-of-combat Provoke never
 *  lands on this attacker and it keeps its own targeting. */
const attackerAffinity: AffinityName = 'thermal';

const rowAttacker = (kit: ShipSkills): BoardUnit => ({
    id: 'thrower',
    kit,
    position: 'M1',
    speed: 300,
    attack: 1000,
    hacking: 10_000,
    security: 0,
    affinity: attackerAffinity,
    target: parseTarget('row-most'),
    pattern: parsePattern('Pattern-Row'),
});

const corrosionKit = (): ShipSkills => ({
    slots: [
        {
            slot: 'active',
            abilities: [
                {
                    id: 'probe-corrosion',
                    type: 'dot',
                    target: 'enemy',
                    trigger: 'on-cast',
                    conditions: [],
                    config: { type: 'dot', dotType: 'corrosion', tier: 6, stacks: 1, duration: 3 },
                },
            ],
        },
    ],
});

const corson = (position: BoardUnit['position'], extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id: 'corson',
    kit: corsonKit(),
    position,
    speed: 1,
    hp: 1e12,
    affinity: 'chemical',
    ...extra,
});

const sitri = (position: BoardUnit['position'], extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id: 'sitri',
    kit: NO_KIT,
    position,
    speed: 1,
    hp: 1e12,
    affinity: 'chemical',
    ...extra,
});

/** `units[0]` is the carrier of the board; the rest are its allies. */
const run = (
    placement: Placement,
    units: BoardUnit[],
    attacker: BoardUnit,
    rounds = 1,
    tweak?: (input: CombatEngineInput, id: (u: BoardUnit) => string) => void
) => {
    const [carrier, ...allies] = units;
    const { input, id } = boardInput(placement, carrier, allies, [attacker], rounds);
    tweak?.(input, id);
    return { events: capture(input), id };
};

const firstHit = (events: CombatEvent[], victimId: string) =>
    ofType(events, 'attacked').find((e) => e.targetId === victimId)!.takenDamage!;
const firstTick = (events: CombatEvent[], victimId: string) =>
    ofType(events, 'dot-ticked').find((e) => e.targetId === victimId)!.damage;

describe.each(SIDES)('Abyssal Corson ally damage reduction, on the %s side', (placement) => {
    const control = (kit: ShipSkills) => {
        const s = sitri('M1');
        const { events, id } = run(placement, [s], rowAttacker(kit), 3);
        const struck = ofType(events, 'attacked').find((e) => e.targetId === id(s));
        const ticked = ofType(events, 'dot-ticked').find((e) => e.targetId === id(s));
        return { hit: struck?.takenDamage ?? 0, tick: ticked?.damage ?? 0 };
    };

    it('an ally beside a living Corson takes 0.6 of a direct hit', () => {
        const ctl = control(hitKit(100)).hit;
        const s = sitri('M1');
        const { events, id } = run(placement, [s, corson('M2')], rowAttacker(hitKit(100)));
        expect(ctl).toBeGreaterThan(0);
        expect(firstHit(events, id(s)) / ctl).toBeCloseTo(0.6, 6);
    });

    it('an ally beside a living Corson takes 0.6 of a DoT tick', () => {
        const ctl = control(corrosionKit()).tick;
        const s = sitri('M1');
        const { events, id } = run(placement, [s, corson('M2')], rowAttacker(corrosionKit()), 3);
        expect(ctl).toBeGreaterThan(0);
        expect(firstTick(events, id(s)) / ctl).toBeCloseTo(0.6, 6);
    });

    it('Corson himself takes the full hit and the full tick', () => {
        const ctlHit = control(hitKit(100)).hit;
        const ctlTick = control(corrosionKit()).tick;
        const c = corson('M1');
        const hit = run(placement, [c, sitri('M2')], rowAttacker(hitKit(100)));
        expect(firstHit(hit.events, hit.id(c)) / ctlHit).toBeCloseTo(1, 6);
        const tick = run(placement, [c, sitri('M2')], rowAttacker(corrosionKit()), 3);
        expect(firstTick(tick.events, tick.id(c)) / ctlTick).toBeCloseTo(1, 6);
    });

    it('a cast that kills Corson still gives its other victims 0.6; the next cast gives 1', () => {
        const ctl = control(hitKit(100)).hit;
        const doomed = corson('M1', { hp: 1 });
        const s = sitri('M2');
        const { events, id } = run(placement, [s, doomed], rowAttacker(hitKit(100)), 2);
        const sitriHits = ofType(events, 'attacked').filter((e) => e.targetId === id(s));
        const corsonDeath = ofType(events, 'ship-destroyed').find((e) => e.actorId === id(doomed));
        expect(corsonDeath).toBeDefined();
        expect(sitriHits.length).toBeGreaterThanOrEqual(2);
        expect(sitriHits[0].takenDamage! / ctl).toBeCloseTo(0.6, 6);
        expect(sitriHits[1].takenDamage! / ctl).toBeCloseTo(1, 6);
    });

    it('stacks outside the 70% floor on a victim already at it', () => {
        const floored: ShipSkills = {
            slots: [
                { slot: 'active', abilities: [] },
                {
                    slot: 'passive',
                    abilities: [40, 40].map((pct, i) => ({
                        id: `flat-reduction-${i}`,
                        type: 'incoming-reduction' as const,
                        target: 'self' as const,
                        trigger: 'on-cast' as const,
                        conditions: [],
                        config: {
                            type: 'incoming-reduction' as const,
                            scope: 'direct' as const,
                            condition: 'always' as const,
                            pct,
                            critFamily: false,
                        },
                    })),
                },
            ],
        };
        const ctl = control(hitKit(100)).hit;
        const s = sitri('M1', { kit: floored });
        const { events, id } = run(placement, [s, corson('M2')], rowAttacker(hitKit(100)));
        expect(firstHit(events, id(s)) / ctl).toBeCloseTo(0.3 * 0.6, 6);
        const result = {
            rounds: [],
            outcome: { winner: 'enemy', lastRound: 1 },
            roster: [],
            combatLog: [],
            audit: buildAuditTrail(events),
        } as unknown as BattleResult;
        expect(checkInvariants(result)).toEqual([]);
    });
});

describe.each(SIDES)('Corson dying at his own turn start, on the %s side', (placement) => {
    const bombKit = (): ShipSkills => ({
        slots: [
            {
                slot: 'active',
                abilities: [
                    {
                        id: 'probe-bomb',
                        type: 'dot',
                        target: 'enemy',
                        trigger: 'on-cast',
                        conditions: [],
                        config: {
                            type: 'dot',
                            dotType: 'bomb',
                            tier: 1000,
                            stacks: 1,
                            duration: 1,
                        },
                    },
                ],
            },
        ],
    });

    /** Damage the ally beside Corson has taken by its round-2 turn, when his Bomb detonated at
     *  his own turn start and killed him: the splash reaches the ally in that same phase. */
    const splashTaken = (carrier: BoardUnit): number => {
        const ally = sitri('M1');
        const bomber: BoardUnit = {
            id: 'bomber',
            kit: bombKit(),
            position: 'M1',
            speed: 500,
            attack: 1000,
            hacking: 1e6,
            security: 0,
            affinity: attackerAffinity,
            target: parseTarget('front'),
            pattern: parsePattern('Pattern-Base'),
        };
        const { input, id } = boardInput(placement, carrier, [ally], [bomber], 2);
        let actors: CombatActor[] = [];
        const bus = createEventBus();
        const events: CombatEvent[] = [];
        bus.on('ship-destroyed', (e) => events.push(e));
        let hpAtAllyTurn: number | undefined;
        bus.on('turn-started', (e) => {
            if (e.round === 2 && e.actorId === id(ally))
                hpAtAllyTurn = actors.find((a) => a.id === e.actorId)!.currentHp;
        });
        runCombat({
            ...input,
            bus,
            __testTapActors: (a) => {
                actors = a;
            },
        });
        expect(ofType(events, 'ship-destroyed').map((e) => e.actorId)).toContain(id(carrier));
        return 1e12 - hpAtAllyTurn!;
    };

    it('the splash of his own Bomb reaches the adjacent ally unreduced', () => {
        const control = splashTaken(corson('M2', { hp: 1, speed: 400, kit: NO_KIT }));
        const dying = splashTaken(corson('M2', { hp: 1, speed: 400 }));
        expect(control).toBeGreaterThan(0);
        expect(dying / control).toBeCloseTo(1, 6);
    });
});

describe.each(SIDES)('Abyssal Corson aura on the boss, on the %s side', (placement) => {
    // Sentinel's no-crit taps, 7.5% penetration: Eelun (Defense Down III, 45% off her defence)
    // takes 3,201 and Corson 3,820. Without the aura the ratio would be 1.397.
    const EELUN_DEFENCE_DOWN = 0.55;
    it('Eelun takes 0.6 of what the same hit would deal without Corson, ratio 0.838', () => {
        const eelunShip = bossShip('eelun', 33)!;
        const eelun = (extra: Partial<BoardUnit> = {}): BoardUnit => ({
            id: 'eelun',
            kit: passiveOnly(buildShipAbilities(eelunShip)),
            position: 'M1',
            speed: 1,
            hp: 1e12,
            defence: eelunShip.baseStats.defence * EELUN_DEFENCE_DOWN,
            isBoss: true,
            ...extra,
        });
        const corsonShip = npcShip('corson', 135)!;
        const withPen = (input: CombatEngineInput, id: (u: BoardUnit) => string) => {
            void id;
            if (placement === 'enemy') input.defensePenetration = 7.5;
            else for (const e of input.enemyAttackers) e.stats.defensePenetration = 7.5;
        };
        const e = eelun();
        // Neutral affinities, so the ratio isolates defence and the aura.
        const c = corson('M2', {
            defence: corsonShip.baseStats.defence,
            affinity: undefined,
        });
        const attacker = { ...rowAttacker(hitKit(100)), attack: 9000, affinity: undefined };
        const together = run(placement, [e, c], attacker, 1, withPen);
        const eelunHit = firstHit(together.events, together.id(e));
        const corsonHit = firstHit(together.events, together.id(c));
        expect(eelunHit / corsonHit / (0.838 / 1)).toBeGreaterThan(0.995);
        expect(eelunHit / corsonHit / (0.838 / 1)).toBeLessThan(1.005);

        const soloEelun = eelun();
        const alone = run(placement, [soloEelun], attacker, 1, withPen);
        expect(eelunHit / firstHit(alone.events, alone.id(soloEelun))).toBeCloseTo(0.6, 6);
    });
});

describe.each(SIDES)(
    "Abyssal Corson's start-of-combat Provoke, Corson on the %s side",
    (placement) => {
        const realCorson = (): BoardUnit => ({
            id: 'corson',
            kit: passiveOnly(buildShipAbilities(npcShip('corson', 135)!)),
            position: 'M1',
            speed: 1,
            hp: 1e12,
            hacking: 250,
            affinity: 'chemical',
        });
        const decoy = (): BoardUnit => ({
            id: 'decoy',
            kit: NO_KIT,
            position: 'M4',
            speed: 1,
            hp: 1e12,
        });
        const hunter = (affinity: AffinityName, ignoresProvoke = false) => {
            const unit: BoardUnit = {
                id: 'hunter',
                kit: hitKit(100),
                position: 'M1',
                speed: 300,
                attack: 1000,
                security: 1_000_000,
                affinity,
                target: parseTarget('front'),
                pattern: parsePattern('Pattern-Base'),
            };
            const tweak = (input: CombatEngineInput, id: (u: BoardUnit) => string) => {
                if (!ignoresProvoke) return;
                if (id(unit) === FOCUS_ID) input.ignoresProvoke = true;
                else for (const e of input.enemyAttackers) e.ignoresProvoke = true;
            };
            return { unit, tweak };
        };
        const play = (affinity: AffinityName, ignoresProvoke = false) => {
            const { unit, tweak } = hunter(affinity, ignoresProvoke);
            const c = realCorson();
            const d = decoy();
            const { events, id } = run(placement, [c, d], unit, 1, tweak);
            const provoked = ofType(events, 'debuff-applied').some(
                (e) => e.buffName === 'Provoke' && e.targetId === id(unit)
            );
            const struck = ofType(events, 'attacked')
                .filter((e) => e.attackerId === id(unit))
                .map((e) => e.targetId);
            return { provoked, struck, corsonId: id(c), decoyId: id(d) };
        };

        it.each<AffinityName>(['chemical', 'antimatter'])(
            'lands on a %s ship with security far above his hacking, which then targets him',
            (affinity) => {
                const r = play(affinity);
                expect(r.provoked).toBe(true);
                expect(r.struck[0]).toBe(r.corsonId);
            }
        );

        it('never lands on a thermal ship, which keeps its own target', () => {
            const r = play('thermal');
            expect(r.provoked).toBe(false);
            expect(r.struck[0]).toBe(r.decoyId);
        });

        it('a provoked ship that ignores Provoke does not target him', () => {
            const r = play('chemical', true);
            expect(r.struck[0]).toBe(r.decoyId);
        });
    }
);
