/**
 * Abyssal Mamma Maglienza (Lv 33) and the Abyssal Capo (Lv 135) on their real built kits (#519):
 * Purging Blaze's trailing purge resolves after the damage and both Infernos on every ship in
 * the row, and Arc-Retribution Nexus disables the killer of a direct-damage death only.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat } from '../engine';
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
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import { parsePattern, parseTarget } from '../../targetingParser';
import { emptyPreFightModifiers } from '../preFight/types';
import { checkInvariants } from '../audit/invariants';
import { buildAuditTrail, type BattleResult } from '../../calculators/battleSimulator';
import type { ShipSkills } from '../../../types/abilities';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];

type Ev<T extends CombatEvent['type']> = Extract<CombatEvent, { type: T }>;

const runEvents = (input: Parameters<typeof runCombat>[0]): CombatEvent[] => {
    const bus = createEventBus();
    const events: CombatEvent[] = [];
    const capture = (e: CombatEvent) => events.push(e);
    for (const type of [
        'debuff-applied',
        'dot-applied',
        'purge-performed',
        'ship-destroyed',
        'skill-fired',
        'attacked',
    ] as const) {
        bus.on(type, capture);
    }
    runCombat({ ...input, bus });
    return events;
};

const ofType = <T extends CombatEvent['type']>(events: CombatEvent[], type: T): Ev<T>[] =>
    events.filter((e): e is Ev<T> => e.type === type);

const buffer = (id: string, position: BoardUnit['position']): BoardUnit => ({
    id,
    position,
    speed: 500,
    security: 0,
    hp: 1e12,
    kit: {
        slots: [
            {
                slot: 'active',
                abilities: [
                    {
                        id: `self-up-${id}`,
                        type: 'buff',
                        target: 'self',
                        trigger: 'on-cast',
                        conditions: [],
                        config: {
                            type: 'buff',
                            buffName: 'Attack Up I',
                            duration: 5,
                            stacks: 1,
                            isStackable: false,
                            parsedEffects: {},
                        },
                    },
                ],
            },
        ],
    },
});

describe.each(SIDES)('Purging Blaze, Mamma on the %s side', (placement) => {
    const activeOnly = (): ShipSkills => {
        const kit = buildShipAbilities(bossShip('maglienza', 33)!);
        return { ...kit, slots: kit.slots.filter((s) => s.slot === 'active') };
    };

    it('purges 1 buff from every ship in the row, after the damage and both Infernos', () => {
        const mamma: BoardUnit = {
            id: 'mamma',
            kit: activeOnly(),
            position: 'M1',
            speed: 300,
            attack: 1000,
            hacking: 10_000,
            target: parseTarget('row-most'),
            pattern: parsePattern('Pattern-Row'),
        };
        const victims = [buffer('v1', 'M1'), buffer('v2', 'M2')];
        const { input, id } = boardInput(placement, mamma, [], victims, 1);
        const events = runEvents(input);
        const mammaId = id(mamma);
        for (const victim of victims) {
            const victimId = id(victim);
            const indexOf = (pred: (e: CombatEvent) => boolean) => events.findIndex(pred);
            const hit = indexOf(
                (e) => e.type === 'attacked' && e.attackerId === mammaId && e.targetId === victimId
            );
            const infernos = events
                .map((e, i) =>
                    e.type === 'dot-applied' && e.sourceId === mammaId && e.targetId === victimId
                        ? i
                        : -1
                )
                .filter((i) => i >= 0);
            const purge = indexOf(
                (e) => e.type === 'purge-performed' && e.targetId === victimId && e.count > 0
            );
            expect(hit).toBeGreaterThanOrEqual(0);
            expect(infernos.length).toBeGreaterThanOrEqual(1);
            expect(purge).toBeGreaterThan(hit);
            expect(purge).toBeGreaterThan(Math.max(...infernos));
        }
    });

    it("spares a victim with the affinity advantage despite Mamma's infinite Hacking", () => {
        const mamma: BoardUnit = {
            id: 'mamma',
            kit: activeOnly(),
            position: 'M1',
            speed: 300,
            attack: 1000,
            hacking: 10_000,
            affinity: 'electric',
            target: parseTarget('row-most'),
            pattern: parsePattern('Pattern-Row'),
        };
        const chemical: BoardUnit = { ...buffer('chem', 'M1'), affinity: 'chemical' };
        const electric: BoardUnit = { ...buffer('elec', 'M2'), affinity: 'electric' };
        const { input, id } = boardInput(placement, mamma, [], [chemical, electric], 1);
        const purged = (victim: BoardUnit) =>
            ofType(runEvents(input), 'purge-performed').some(
                (e) => e.targetId === id(victim) && e.count > 0
            );
        expect(purged(electric)).toBe(true);
        expect(purged(chemical)).toBe(false);
    });
});

describe.each(SIDES)('Arc-Retribution Nexus, Abyssal Capo on the %s side', (placement) => {
    const capoKit = (): ShipSkills => buildShipAbilities(npcShip('capo', 135)!);
    const capo = (): BoardUnit => ({
        id: 'capo',
        kit: capoKit(),
        position: 'M1',
        speed: 1,
        hp: 100,
        hacking: 10_000,
        chargeCount: 2,
    });
    const anchor = (): BoardUnit => ({
        id: 'anchor',
        kit: NO_KIT,
        position: 'M2',
        speed: 1,
        hp: 1e12,
    });
    const killerAt = (kit: ShipSkills): BoardUnit => ({
        id: 'killer',
        kit,
        position: 'M1',
        speed: 300,
        attack: 1_000_000,
        security: 0,
        target: parseTarget('row-most'),
        pattern: parsePattern('Pattern-Row'),
    });

    it('a direct kill disables the killer', () => {
        const c = capo();
        const killer = killerAt(hitKit(100));
        const { input, id } = boardInput(placement, c, [anchor()], [killer], 4);
        const events = runEvents(input);
        const disables = ofType(events, 'debuff-applied').filter(
            (e) => e.targetId === id(killer) && e.buffName === 'Disable'
        );
        expect(disables).toHaveLength(1);
        expect(ofType(events, 'debuff-applied').filter((e) => e.buffName === 'Stasis')).toEqual([]);
    });

    it('a bomb death disables nobody', () => {
        const c = capo();
        const bomber = killerAt({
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
                                tier: 100,
                                stacks: 1,
                                duration: 1,
                            },
                        },
                    ],
                },
            ],
        });
        bomber.hacking = 10_000;
        const { input, id } = boardInput(placement, c, [anchor()], [bomber], 4);
        const events = runEvents(input);
        const death = ofType(events, 'ship-destroyed').find((e) => e.actorId === id(c));
        expect(death).toMatchObject({ byDetonation: true });
        expect(ofType(events, 'debuff-applied').filter((e) => e.buffName === 'Disable')).toEqual(
            []
        );
    });
});

// ── Incoming-damage composition on a boss victim ────────────────────────────────────────

const TAKEN_TYPES = ['attacked', 'dot-ticked', 'hit-incoming-factor'] as const;

const captureAll = (input: Parameters<typeof runCombat>[0]): CombatEvent[] => {
    const bus = createEventBus();
    const events: CombatEvent[] = [];
    for (const type of TAKEN_TYPES) bus.on(type, (e) => events.push(e));
    runCombat({ ...input, bus });
    return events;
};

const passiveOnly = (kit: ShipSkills): ShipSkills => ({
    slots: [{ slot: 'active', abilities: [] }, ...kit.slots.filter((s) => s.slot === 'passive')],
});

const reductionPassive = (...pcts: number[]): ShipSkills => ({
    slots: [
        { slot: 'active', abilities: [] },
        {
            slot: 'passive',
            abilities: pcts.map((pct, i) => ({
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
});

const livingAlly = (id: string, position: BoardUnit['position']): BoardUnit => ({
    id,
    kit: NO_KIT,
    position,
    speed: 1,
    hp: 1e12,
});

const rowAttacker = (kit: ShipSkills): BoardUnit => ({
    id: 'thrower',
    kit,
    position: 'M1',
    speed: 300,
    attack: 1000,
    hacking: 10_000,
    security: 0,
    target: parseTarget('row-most'),
    pattern: parsePattern('Pattern-Row'),
});

const infernoKit = (): ShipSkills => ({
    slots: [
        {
            slot: 'active',
            abilities: [
                {
                    id: 'probe-inferno',
                    type: 'dot',
                    target: 'enemy',
                    trigger: 'on-cast',
                    conditions: [],
                    config: { type: 'dot', dotType: 'inferno', tier: 15, stacks: 1, duration: 3 },
                },
            ],
        },
    ],
});

const ALLY_CELLS: BoardUnit['position'][] = ['M2', 'M3', 'M4'];

/** The first direct hit the victim TOOK, and its first DoT tick, with `living` allies beside it. */
const runVictim = (
    placement: Placement,
    victimKit: ShipSkills,
    opts: {
        living?: number;
        boss?: boolean;
        attacker?: ShipSkills;
        preFight?: BoardUnit['preFight'];
    }
) => {
    const victim: BoardUnit = {
        id: 'victim',
        kit: victimKit,
        position: 'M1',
        speed: 1,
        hp: 1e12,
        ...(opts.boss ? { isBoss: true } : {}),
        ...(opts.preFight ? { preFight: opts.preFight } : {}),
    };
    const allies = ALLY_CELLS.slice(0, opts.living ?? 0).map((cell, i) =>
        livingAlly(`ally-${i}`, cell)
    );
    const attacker = rowAttacker(opts.attacker ?? hitKit(100));
    const { input, id } = boardInput(placement, victim, allies, [attacker], 3);
    const events = captureAll(input);
    const victimId = id(victim);
    const hit = ofType(events, 'attacked').find((e) => e.targetId === victimId);
    const tick = ofType(events, 'dot-ticked').find((e) => e.targetId === victimId);
    const factor = ofType(events, 'hit-incoming-factor').find((e) => e.victimId === victimId);
    return { events, hit: hit?.takenDamage, tick: tick?.damage, factor: factor?.factor };
};

describe.each(SIDES)('Abyssal Mamma, per-ally reduction, victim on the %s side', (placement) => {
    const mamma = () => passiveOnly(buildShipAbilities(bossShip('maglienza', 33)!));
    const control = runVictim(placement, NO_KIT, { boss: true }).hit!;

    it.each([
        [3, 0.1],
        [2, 0.4],
        [1, 0.7],
        [0, 1],
    ])('a direct hit with %i allies alive deals %f of an unreduced one', (living, ratio) => {
        const { hit } = runVictim(placement, mamma(), { living, boss: true });
        expect(control).toBeGreaterThan(0);
        expect(hit! / control).toBeCloseTo(ratio, 6);
    });

    it('does not reduce a DoT tick, which keeps only the 50% DoT reduction', () => {
        const ctl = runVictim(placement, NO_KIT, {
            boss: true,
            attacker: infernoKit(),
        }).tick!;
        const none = runVictim(placement, mamma(), {
            boss: true,
            attacker: infernoKit(),
        }).tick!;
        const three = runVictim(placement, mamma(), {
            boss: true,
            living: 3,
            attacker: infernoKit(),
        }).tick!;
        expect(ctl).toBeGreaterThan(0);
        expect(none / ctl).toBeCloseTo(0.5, 6);
        expect(three / ctl).toBeCloseTo(0.5, 6);
    });
});

describe.each(SIDES)(
    'Abyssal Mamma, per-ally reduction in one cast, victim on the %s side',
    (placement) => {
        const mamma = () => passiveOnly(buildShipAbilities(bossShip('maglienza', 33)!));
        const control = runVictim(placement, NO_KIT, { boss: true }).hit!;

        // Owner ruling 2026-12-06: the count is the allies alive when the attack began, so an ally
        // the same cast kills still counts for Mamma, whichever cell it hits first.
        it.each([
            ['M1', 'M2', 0.4],
            ['M2', 'M1', 0.4],
        ] as const)(
            'a row cast that kills the ally on %s still counts it when it hits Mamma on %s: factor %f',
            (allyCell, mammaCell, ratio) => {
                const victim: BoardUnit = {
                    id: 'victim',
                    kit: mamma(),
                    position: mammaCell,
                    speed: 1,
                    hp: 1e12,
                    isBoss: true,
                };
                const doomed: BoardUnit = { ...livingAlly('doomed', allyCell), hp: 1 };
                const survivor = livingAlly('survivor', 'M3');
                const { input, id } = boardInput(
                    placement,
                    victim,
                    [doomed, survivor],
                    [rowAttacker(hitKit(100))],
                    1
                );
                const events = captureAll(input);
                const hit = ofType(events, 'attacked').find((e) => e.targetId === id(victim))!;
                expect(hit.takenDamage! / control).toBeCloseTo(ratio, 6);
            }
        );
    }
);

describe.each(SIDES)('Non-defence reduction cap, victim on the %s side', (placement) => {
    const control = runVictim(placement, NO_KIT, { boss: true }).hit!;

    it('a boss with summed reductions past 70% takes less than 0.30 of a hit', () => {
        const { hit, factor } = runVictim(placement, reductionPassive(40, 40), { boss: true });
        expect(hit! / control).toBeCloseTo(0.2, 6);
        expect(factor).toBeCloseTo(0.2, 6);
    });

    it('a boss with no incoming-reduction ability is uncapped too', () => {
        const preFight = { ...emptyPreFightModifiers(), incomingDamage: -80 };
        const { hit } = runVictim(placement, NO_KIT, { boss: true, preFight });
        expect(hit! / control).toBeCloseTo(0.2, 6);
    });

    it('a non-boss with the same reductions still floors at 0.30', () => {
        const { hit } = runVictim(placement, reductionPassive(40, 40), { boss: false });
        expect(hit! / control).toBeCloseTo(0.3, 6);
    });

    it('the audit invariant holds on the boss and still holds on a floored non-boss', () => {
        for (const boss of [true, false]) {
            const { events } = runVictim(placement, reductionPassive(40, 40), { boss });
            const result = {
                rounds: [],
                outcome: { winner: 'enemy', lastRound: 3 },
                roster: [],
                combatLog: [],
                audit: buildAuditTrail(events),
            } as unknown as BattleResult;
            expect(checkInvariants(result)).toEqual([]);
        }
    });
});
