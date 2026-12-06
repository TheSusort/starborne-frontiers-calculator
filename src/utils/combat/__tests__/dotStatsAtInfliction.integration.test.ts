/**
 * A DoT or Bomb keeps its applier's stats from the moment it was inflicted (owner ruling
 * 2026-12-06), for a reaction outside the applier's turn too:
 *   - a reactive Bomb reads the applier's attack AT INFLICTION, an Attack Down landed after its
 *     last turn included, and its standing passive detonation modifier;
 *   - a reactive Inferno ticks even before the applier's first turn, and keeps the Out. DoT % it
 *     was inflicted with;
 *   - a DoT a reaction to the applier's own cast inflicts carries that cast's figures.
 * Each arm differs from its control ONLY in the one payload named.
 */
import { describe, it, expect } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus } from '../events';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { ParsedBuffEffects } from '../../../types/calculator';

const STAT = 10_000;

let idc = 0;
const ab = (p: Partial<Ability> & Pick<Ability, 'type' | 'config'>): Ability => ({
    id: `dsi${++idc}`,
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    ...p,
});

const debuff = (buffName: string, parsedEffects: ParsedBuffEffects) =>
    ab({
        type: 'debuff',
        config: {
            type: 'debuff',
            buffName,
            parsedEffects,
            stacks: 1,
            isStackable: false,
            duration: 20,
            application: 'apply',
        },
    });

/** "When attacked, inflicts <DoT> on the attacker" — applied, so no landing roll. */
const counterDot = (dotType: 'bomb' | 'inferno', tier: number): Ability =>
    ab({
        type: 'dot',
        trigger: 'on-attacked',
        config: { type: 'dot', dotType, tier, stacks: 1, duration: 2, application: 'apply' },
    });

// A real hit (the opponent has 100 attack): a zero-damage attack does not count as attacking.
const hit = (): Ability => ab({ type: 'damage', config: { type: 'damage', multiplier: 100 } });

const extraAction = (): Ability =>
    ab({
        type: 'extra-action',
        target: 'self',
        config: { type: 'extra-action', oncePerRound: true },
    });

const selfBuff = (buffName: string, parsedEffects: ParsedBuffEffects): Ability =>
    ab({
        type: 'buff',
        target: 'self',
        config: {
            type: 'buff',
            buffName,
            parsedEffects,
            stacks: 1,
            isStackable: false,
            duration: 5,
        },
    });

const standingDetonation = (): Ability =>
    ab({
        type: 'modifier',
        target: 'self',
        config: {
            type: 'modifier',
            channel: 'detonationDamage',
            value: 50,
            isMultiplicative: false,
        },
    });

const BASE = {
    crit: 0,
    critDamage: 0,
    defensePenetration: 0,
    selfBuffs: [],
    enemyDebuffs: [],
    startCharged: false,
    affinityDamageModifier: 0,
    affinityCritCap: 100,
    affinityCritPenalty: 0,
    hp: 1_000_000_000,
    healTargetId: 'attacker',
    mode: 'healing',
} satisfies Partial<CombatEngineInput>;

const stats = (speed: number, attack: number) => ({
    attack,
    crit: 0,
    critDamage: 0,
    defence: 0,
    hp: 1_000_000_000,
    speed,
});

/** Runs the holder (STAT attack) against an opponent casting `opponentActive` on it, and returns
 *  what the holder's DoTs and Bombs did to the opponent. */
const run = (
    side: 'player' | 'enemy',
    speeds: { holder: number; opponent: number },
    holder: { active?: Ability[]; passive: Ability[] },
    opponentActive: Ability[]
) => {
    const bus = createEventBus();
    const holderId = side === 'player' ? 'attacker' : 'e1';
    const opponentId = side === 'player' ? 'e1' : 'attacker';
    const bombs: number[] = [];
    const ticks: { round: number; damage: number }[] = [];
    const detonations: { round: number; damage: number }[] = [];
    bus.on('dot-detonated', (e) => {
        if (e.targetId === opponentId) detonations.push({ round: e.round, damage: e.damage });
    });
    bus.on('bomb-detonated', (e) => {
        if (e.actorId === holderId) bombs.push(e.damage);
    });
    bus.on('dot-ticked', (e) => {
        if (e.targetId === opponentId && e.dotType === 'inferno')
            ticks.push({ round: e.round, damage: e.damage });
    });
    const holderSkills: ShipSkills = {
        slots: [
            { slot: 'active', abilities: holder.active ?? [] },
            { slot: 'passive', abilities: holder.passive },
        ],
    };
    const opponentSkills: ShipSkills = { slots: [{ slot: 'active', abilities: opponentActive }] };
    const common = { ...BASE, chargeCount: 0, hasChargedSkill: false, numRounds: 3, bus };
    const holderStats = stats(speeds.holder, STAT);
    const opponentStats = stats(speeds.opponent, 100);
    if (side === 'player') {
        runCombat({
            ...common,
            ...holderStats,
            shipSkills: holderSkills,
            enemyAttackers: [
                {
                    id: 'e1',
                    stats: opponentStats,
                    chargeCount: 0,
                    startCharged: false,
                    shipSkills: opponentSkills,
                },
            ],
        });
    } else {
        runCombat({
            ...common,
            ...opponentStats,
            shipSkills: opponentSkills,
            enemyAttackers: [
                {
                    id: 'e1',
                    stats: holderStats,
                    chargeCount: 0,
                    startCharged: false,
                    shipSkills: holderSkills,
                },
            ],
        });
    }
    return { bombs, ticks, detonations };
};

describe.each(['player', 'enemy'] as const)('DoTs inflicted out of turn (%s side)', (side) => {
    // Round 1: the holder acts, then the slower opponent casts on it and the holder's counter
    // Bomb lands on the opponent once that cast resolves.
    const fastHolder = { holder: 200, opponent: 50 };
    const counterBomb = counterDot('bomb', 100);

    it('a reactive Bomb reads an Attack Down landed after the applier’s turn', () => {
        const [inert] = run(side, fastHolder, { passive: [counterBomb] }, [
            debuff('Inert Marker', {}),
            hit(),
        ]).bombs;
        const [down] = run(side, fastHolder, { passive: [counterBomb] }, [
            debuff('Attack Down III', { attack: -45 }),
            hit(),
        ]).bombs;
        expect(inert).toBeGreaterThan(0);
        expect(down / inert).toBeCloseTo(0.55, 6);
    });

    it('a reactive Bomb carries the applier’s standing passive detonation modifier', () => {
        const [without] = run(side, fastHolder, { passive: [counterBomb] }, [hit()]).bombs;
        const [withMod] = run(side, fastHolder, { passive: [counterBomb, standingDetonation()] }, [
            hit(),
        ]).bombs;
        expect(without).toBeGreaterThan(0);
        expect(withMod / without).toBeCloseTo(1.5, 6);
    });

    it('a DoT a reaction to the applier’s own cast inflicts carries that cast’s figures', () => {
        // Round 1: the holder's active hits with a cast-only +50% DoT modifier, and its
        // on-deal-damage Inferno II lands from the post-turn drain; the slower opponent's turn
        // start ticks it.
        const dealDamageInferno = ab({
            type: 'dot',
            trigger: 'on-deal-damage',
            config: {
                type: 'dot',
                dotType: 'inferno',
                tier: 30,
                stacks: 1,
                duration: 2,
                application: 'apply',
            },
        });
        const castDotMod = ab({
            type: 'modifier',
            target: 'self',
            config: { type: 'modifier', channel: 'dotDamage', value: 50, isMultiplicative: false },
        });
        const round1Tick = (active: Ability[]) =>
            run(side, fastHolder, { active, passive: [dealDamageInferno] }, []).ticks.find(
                (t) => t.round === 1
            )?.damage;
        expect(round1Tick([hit()])).toBeCloseTo(STAT * 0.3, 6);
        expect(round1Tick([hit(), castDotMod])).toBeCloseTo(STAT * 0.3 * 1.5, 6);
    });

    it('a DoT a reaction to the first hit of a multi-hit cast inflicts carries that cast’s figures', () => {
        // Hit 1's reactions drain before hit 2 lands, inside the turn: both on-deal-damage
        // Infernos carry the cast-only +50%.
        const twoHits = ab({
            type: 'damage',
            config: { type: 'damage', multiplier: 100, hits: 2 },
        });
        const dealDamageInferno = ab({
            type: 'dot',
            trigger: 'on-deal-damage',
            config: {
                type: 'dot',
                dotType: 'inferno',
                tier: 30,
                stacks: 1,
                duration: 2,
                application: 'apply',
            },
        });
        const castDotMod = ab({
            type: 'modifier',
            target: 'self',
            config: { type: 'modifier', channel: 'dotDamage', value: 50, isMultiplicative: false },
        });
        const { ticks } = run(
            side,
            fastHolder,
            { active: [twoHits, castDotMod], passive: [dealDamageInferno] },
            []
        );
        expect(ticks.find((t) => t.round === 1)?.damage).toBeCloseTo(2 * STAT * 0.3 * 1.5, 6);
    });

    it('a reactive DoT counts a passive DoT bonus gated on the applier’s own status', () => {
        // Round 1: the holder's active grants it Focus Marker, then the slower opponent's hit
        // lands the counter Inferno II; the opponent's round-2 turn start ticks it.
        const counter = counterDot('inferno', 30);
        const gatedMod = ab({
            type: 'modifier',
            target: 'self',
            conditions: [{ subject: 'self-buff', derivable: true, buffName: 'Focus Marker' }],
            config: { type: 'modifier', channel: 'dotDamage', value: 50, isMultiplicative: false },
        });
        const round2Tick = (buffName: string) =>
            run(
                side,
                fastHolder,
                { active: [selfBuff(buffName, {})], passive: [counter, gatedMod] },
                [hit()]
            ).ticks.find((t) => t.round === 2)?.damage;
        expect(round2Tick('Inert Up')).toBeCloseTo(STAT * 0.3, 6);
        expect(round2Tick('Focus Marker')).toBeCloseTo(STAT * 0.3 * 1.5, 6);
    });

    it('a detonation of the detonator’s own Inferno keeps the Out. DoT % it was inflicted with', () => {
        // The holder's active: a +50% DoT modifier on its odd turns only, a hit, detonate Inferno,
        // then Inferno II. Round 1 inflicts a stack at +50% (own-stack protection keeps it);
        // round 2 detonates it without the modifier, at the stack's frozen +50%.
        const dotMod = (oddTurnsOnly: boolean) =>
            ab({
                type: 'modifier',
                target: 'self',
                conditions: oddTurnsOnly
                    ? [{ subject: 'every-n-turns', derivable: true, period: 2, offset: 1 }]
                    : [],
                config: {
                    type: 'modifier',
                    channel: 'dotDamage',
                    value: 50,
                    isMultiplicative: false,
                },
            });
        const detonate = ab({
            type: 'damage',
            config: { type: 'detonate-dot', dotType: 'inferno', powerPct: 100 },
        });
        const inferno = ab({
            type: 'dot',
            config: {
                type: 'dot',
                dotType: 'inferno',
                tier: 30,
                stacks: 1,
                duration: 3,
                application: 'apply',
            },
        });
        const round2Detonation = (oddTurnsOnly: boolean) =>
            run(
                side,
                fastHolder,
                { active: [dotMod(oddTurnsOnly), hit(), detonate, inferno], passive: [] },
                []
            ).detonations.find((d) => d.round === 2)?.damage;
        const always = round2Detonation(false);
        expect(always).toBeGreaterThan(0);
        expect(round2Detonation(true)).toBeCloseTo(always!, 6);
    });

    // Round 1: the faster opponent hits the holder, and the counter Inferno II (30% of attack)
    // lands on it before the holder has acted.
    const slowHolder = { holder: 50, opponent: 200 };
    const counterInferno = counterDot('inferno', 30);

    it('a reactive Inferno before the applier’s first turn carries its victim-gated DoT bonus', () => {
        // "+50% DoT damage to enemies with Scorch Marker", re-gated against the ticking victim:
        // the opponent grants itself the marker, hits, and its extra action's turn start ticks.
        const victimGated = ab({
            type: 'modifier',
            target: 'self',
            conditions: [{ subject: 'enemy-buff', derivable: true, buffName: 'Scorch Marker' }],
            config: { type: 'modifier', channel: 'dotDamage', value: 50, isMultiplicative: false },
        });
        const round1Tick = (buffName: string) =>
            run(side, slowHolder, { passive: [counterInferno, victimGated] }, [
                selfBuff(buffName, {}),
                hit(),
                extraAction(),
            ]).ticks.find((t) => t.round === 1)?.damage;
        expect(round1Tick('Inert Up')).toBeCloseTo(STAT * 0.3, 6);
        expect(round1Tick('Scorch Marker')).toBeCloseTo(STAT * 0.3 * 1.5, 6);
    });

    it('a reactive Inferno ticks before the applier’s first turn', () => {
        // The opponent's extra action starts a second turn in round 1, which ticks the Inferno.
        const { ticks } = run(side, slowHolder, { passive: [counterInferno] }, [
            hit(),
            extraAction(),
        ]);
        expect(ticks.find((t) => t.round === 1)?.damage).toBeCloseTo(STAT * 0.3, 6);
    });

    it('a reactive Inferno keeps the Out. DoT % it was inflicted with', () => {
        // The holder's round-1 active grants itself +50% Out. DoT after the Inferno landed; the
        // opponent's round-2 turn start ticks it at the infliction figure.
        const round2Tick = (active: Ability[]) =>
            run(side, slowHolder, { active, passive: [counterInferno] }, [hit()]).ticks.find(
                (t) => t.round === 2
            )?.damage;
        expect(round2Tick([selfBuff('Inert Up', {})])).toBeCloseTo(STAT * 0.3, 6);
        expect(round2Tick([selfBuff('Out. DoT Damage Up', { dotDamage: 50 })])).toBeCloseTo(
            STAT * 0.3,
            6
        );
    });
});

/**
 * The same DoT inflicted on the cast and by a counter, with nothing changed in between, ticks the
 * same: the out-of-turn fold (`liveInflictionStatsOf`) carries every layer the cast carries. The
 * holder's active inflicts Inferno I (15%) on the opponent in each round; the opponent's round-1
 * hit wakes its counter Inferno II (30%). Round 2's ticks read two cast stacks and the counter
 * stack, so tier 30 equals tier 15.
 */
describe.each(['player', 'enemy'] as const)(
    'cast and counter DoTs tick alike (%s side)',
    (side) => {
        const castInferno = ab({
            type: 'dot',
            config: {
                type: 'dot',
                dotType: 'inferno',
                tier: 15,
                stacks: 1,
                duration: 3,
                application: 'apply',
            },
        });
        const counterInferno = ab({
            type: 'dot',
            trigger: 'on-attacked',
            config: {
                type: 'dot',
                dotType: 'inferno',
                tier: 30,
                stacks: 1,
                duration: 3,
                application: 'apply',
            },
        });
        const dotMod = (target: Ability['target'], value: number): Ability =>
            ab({
                type: 'modifier',
                target,
                config: { type: 'modifier', channel: 'dotDamage', value, isMultiplicative: false },
            });
        const heldStatus = ab({
            type: 'buff',
            target: 'self',
            trigger: 'start-of-round',
            config: {
                type: 'buff',
                buffName: 'Probe DoT Up',
                parsedEffects: { dotDamage: 30 },
                stacks: 1,
                isStackable: false,
                duration: 5,
            },
        });
        const scheduled = {
            id: 'sched',
            buffName: 'Out. DoT Damage Up',
            stacks: 1,
            parsedEffects: { dotDamage: 20 },
            isStackable: false,
        };

        /** Round-2 Inferno ticks on the opponent, by tier. */
        const round2 = (layers: {
            status?: boolean;
            standing?: boolean;
            aura?: boolean;
            scheduled?: boolean;
        }) => {
            const bus = createEventBus();
            const opponentId = side === 'player' ? 'e1' : 'attacker';
            const byTier = new Map<number, number>();
            bus.on('dot-ticked', (e) => {
                if (e.targetId === opponentId && e.dotType === 'inferno' && e.round === 2)
                    byTier.set(e.tier ?? 0, e.damage);
            });
            const holderSkills: ShipSkills = {
                slots: [
                    { slot: 'active', abilities: [castInferno] },
                    {
                        slot: 'passive',
                        abilities: [
                            counterInferno,
                            ...(layers.status ? [heldStatus] : []),
                            ...(layers.standing ? [dotMod('self', 10)] : []),
                        ],
                    },
                ],
            };
            const allySkills: ShipSkills = {
                slots: [
                    { slot: 'active', abilities: [] },
                    { slot: 'passive', abilities: layers.aura ? [dotMod('all-allies', 40)] : [] },
                ],
            };
            const opponentSkills: ShipSkills = { slots: [{ slot: 'active', abilities: [hit()] }] };
            const common = { ...BASE, chargeCount: 0, hasChargedSkill: false, numRounds: 2, bus };
            const opponent = {
                id: 'e1',
                stats: stats(100, 100),
                chargeCount: 0,
                startCharged: false,
                shipSkills: opponentSkills,
            };
            if (side === 'player') {
                runCombat({
                    ...common,
                    ...stats(200, STAT),
                    selfBuffs: layers.scheduled ? [scheduled] : [],
                    shipSkills: holderSkills,
                    enemyAttackers: [opponent],
                    teamActors: [
                        {
                            id: 't1',
                            speed: 10,
                            chargeCount: 0,
                            startCharged: false,
                            selfBuffs: [],
                            enemyDebuffs: [],
                            walk: {
                                shipSkills: allySkills,
                                stats: {
                                    ...stats(10, 0),
                                    defensePenetration: 0,
                                    hacking: 0,
                                    security: 0,
                                },
                                affinityDamageModifier: 0,
                                affinityCritCap: 100,
                                affinityCritPenalty: 0,
                                hasChargedSkill: false,
                            },
                        },
                    ],
                });
            } else {
                runCombat({
                    ...common,
                    ...stats(100, 100),
                    shipSkills: opponentSkills,
                    enemyAttackers: [
                        {
                            id: 'e1',
                            stats: stats(200, STAT),
                            chargeCount: 0,
                            startCharged: false,
                            shipSkills: holderSkills,
                        },
                        {
                            id: 'e2',
                            stats: stats(10, 0),
                            chargeCount: 0,
                            startCharged: false,
                            shipSkills: allySkills,
                        },
                    ],
                });
            }
            return { cast: byTier.get(15), counter: byTier.get(30) };
        };

        const all = { status: true, standing: true, aura: true, scheduled: side === 'player' };

        it('every layer reaches both, so the counter stack ticks like two cast stacks', () => {
            const { cast, counter } = round2(all);
            const outPct = 30 + 10 + 40 + (all.scheduled ? 20 : 0);
            expect(cast).toBeCloseTo(2 * STAT * 0.15 * (1 + outPct / 100), 6);
            expect(counter).toBeCloseTo(cast!, 6);
        });

        it.each(['status', 'standing', 'aura', 'scheduled'] as const)(
            'NON-VACUITY: dropping the %s layer changes the tick',
            (layer) => {
                if (!all[layer]) return;
                const { counter } = round2(all);
                expect(round2({ ...all, [layer]: false }).counter).toBeLessThan(counter!);
            }
        );
    }
);
