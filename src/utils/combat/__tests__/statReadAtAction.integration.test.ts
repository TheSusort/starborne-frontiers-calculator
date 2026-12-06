/**
 * A ship's stat is read at the moment of the action (owner ruling 2026-12-06):
 *   - "the enemy with the highest attack" sees an Attack Down already on the board (`liveAttackOf`);
 *   - an "N% of the caster's attack" grant made outside the caster's turn reads its attack then,
 *     Attack Down included, not the attack of its last turn;
 *   - an "N% of the applying unit's Defense" grant (Terran Guard) counts the applier's standing
 *     passive "+N% defense", on the cast path and on a reaction.
 * Each arm differs from its control ONLY in the one payload named.
 */
import { describe, it, expect } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus } from '../events';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { ParsedBuffEffects } from '../../../types/calculator';
import type { Position } from '../../../types/encounters';
import { bareEnemy } from '../__testutils__/bareRosterFixture';

const STAT = 10_000;

let idc = 0;
const ab = (p: Partial<Ability> & Pick<Ability, 'type' | 'config'>): Ability => ({
    id: `sra${++idc}`,
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    ...p,
});

const debuff = (buffName: string, parsedEffects: ParsedBuffEffects, target: Ability['target']) =>
    ab({
        type: 'debuff',
        target,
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

const selfBuff = (
    buffName: string,
    parsedEffects: ParsedBuffEffects,
    trigger: Ability['trigger'] = 'on-cast'
): Ability =>
    ab({
        type: 'buff',
        target: 'self',
        trigger,
        config: {
            type: 'buff',
            buffName,
            parsedEffects,
            stacks: 1,
            isStackable: false,
            duration: 5,
        },
    });

const roundShield = (basis: 'attack' | 'defense'): Ability =>
    ab({
        type: 'shield',
        target: 'self',
        trigger: 'start-of-round',
        config: { type: 'shield', pct: 100, basis },
    });

const standingDefence = (): Ability =>
    ab({
        type: 'modifier',
        target: 'self',
        config: { type: 'modifier', channel: 'defense', value: 50, isMultiplicative: false },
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

const stats = (speed: number, attack: number, defence: number) => ({
    attack,
    crit: 0,
    critDamage: 0,
    defence,
    hp: 1_000_000_000,
    speed,
});

describe('highest-attack targeting reads Attack Down', () => {
    const enemyAt = (id: string, position: Position, attack: number) => ({
        id,
        position,
        stats: { attack, crit: 0, critDamage: 0, speed: 5 },
        chargeCount: 0,
        startCharged: false,
        shipSkills: { slots: [{ slot: 'active' as const, abilities: [] }] },
    });

    /** Round 1's active puts `payload` on the front enemy (10,000 attack); round 2's charged skill
     *  marks the enemy with the highest attack. The back enemy has 8,000. */
    const markedId = (payload: Ability): string | undefined => {
        const bus = createEventBus();
        let marked: string | undefined;
        bus.on('debuff-applied', (e) => {
            if (e.buffName === 'Probe Mark') marked ??= e.targetId;
        });
        const skills: ShipSkills = {
            slots: [
                { slot: 'active', abilities: [payload] },
                {
                    slot: 'charged',
                    abilities: [debuff('Probe Mark', {}, 'enemy-highest-attack')],
                },
            ],
        };
        runCombat({
            ...BASE,
            attack: 1000,
            defence: 0,
            speed: 100,
            chargeCount: 1,
            hasChargedSkill: true,
            numRounds: 2,
            bus,
            shipSkills: skills,
            enemyAttackers: [enemyAt('front', 'M4', STAT), enemyAt('back', 'M1', 8_000)],
        });
        return marked;
    };

    it('picks the back enemy once Attack Down III drops the front one below it', () => {
        expect(markedId(debuff('Inert Marker', {}, 'enemy'))).toBe('front');
        expect(markedId(debuff('Attack Down III', { attack: -45 }, 'enemy'))).toBe('back');
    });
});

/** Shields the holder grants itself, in round order. `holderPassive` / `holderActive` are its
 *  slots; the slower opponent casts `opponentActive` on it. */
const holderShields = (
    side: 'player' | 'enemy',
    holder: { passive: Ability[]; active: Ability[] },
    opponentActive: Ability[]
): number[] => {
    const bus = createEventBus();
    const holderId = side === 'player' ? 'attacker' : 'e1';
    const amounts: number[] = [];
    bus.on('shield-applied', (e) => {
        if (e.granterId === holderId) amounts.push(e.amount);
    });
    const holderSkills: ShipSkills = {
        slots: [
            { slot: 'active', abilities: holder.active },
            { slot: 'passive', abilities: holder.passive },
        ],
    };
    const opponentSkills: ShipSkills = { slots: [{ slot: 'active', abilities: opponentActive }] };
    const common = { ...BASE, chargeCount: 0, hasChargedSkill: false, numRounds: 2, bus };
    if (side === 'player') {
        runCombat({
            ...common,
            ...stats(200, STAT, STAT),
            shipSkills: holderSkills,
            enemyAttackers: bareEnemy({ stats: stats(50, 0, 0), shipSkills: opponentSkills }),
        });
    } else {
        runCombat({
            ...common,
            ...stats(50, 0, 0),
            shipSkills: opponentSkills,
            enemyAttackers: [
                {
                    id: 'e1',
                    stats: stats(200, STAT, STAT),
                    chargeCount: 0,
                    startCharged: false,
                    shipSkills: holderSkills,
                },
            ],
        });
    }
    return amounts;
};

describe.each(['player', 'enemy'] as const)('grants sized from the caster (%s side)', (side) => {
    it('an out-of-turn "100% of the caster’s attack" grant reads Attack Down at the grant', () => {
        // Round 1: the holder acts, then the slower opponent lands Attack Down III (-45) on it,
        // then the holder's end-of-round grant pins attackFlat from its attack AT THAT MOMENT:
        // 5,500. Round 2's attack shield reads 10,000 x 0.55 + 5,500.
        const holder = {
            active: [],
            passive: [
                roundShield('attack'),
                selfBuff('Caster Pin', { attackFlatPctOfCaster: 100 }, 'end-of-round'),
            ],
        };
        const [, inert] = holderShields(side, holder, [debuff('Inert Marker', {}, 'enemy')]);
        expect(inert).toBe(STAT * 2);
        const [, down] = holderShields(side, holder, [
            debuff('Attack Down III', { attack: -45 }, 'enemy'),
        ]);
        expect(down).toBeCloseTo(STAT * 0.55 * 2, 6);
    });

    it('a cast Terran Guard counts the applier’s standing passive defence', () => {
        // Round 1's active grants defenceFlat = 100% of the applier's defence; with a standing
        // +50% that is 15,000. Round 2's defence shield reads 15,000 + 15,000.
        const terranGuard = selfBuff('Probe Guard', { defenceFlatPctOfCaster: 100 });
        const without = holderShields(
            side,
            { active: [terranGuard], passive: [roundShield('defense')] },
            []
        );
        expect(without[1]).toBe(STAT * 2);
        const withStanding = holderShields(
            side,
            { active: [terranGuard], passive: [roundShield('defense'), standingDefence()] },
            []
        );
        expect(withStanding[1]).toBe(STAT * 1.5 * 2);
    });

    it('a reactive Terran Guard counts the applier’s standing passive defence', () => {
        const terranGuard = selfBuff(
            'Probe Guard',
            { defenceFlatPctOfCaster: 100 },
            'end-of-round'
        );
        const without = holderShields(
            side,
            { active: [], passive: [roundShield('defense'), terranGuard] },
            []
        );
        expect(without[1]).toBe(STAT * 2);
        const withStanding = holderShields(
            side,
            { active: [], passive: [roundShield('defense'), terranGuard, standingDefence()] },
            []
        );
        expect(withStanding[1]).toBe(STAT * 1.5 * 2);
    });
});

describe.each(['player', 'enemy'] as const)(
    'an out-of-turn read gates a passive on the holder’s live HP (%s side)',
    (side) => {
        // The holder (100,000 HP) has a standing "+50% attack while above 50% HP". Its
        // start-of-round shield is 100% of its attack: round 1 at full HP reads 15,000. The
        // opponent's round-1 hit (`opponentAttack`) takes it below half or leaves it above, and
        // round 2's shield reads 10,000 or 15,000.
        const roundTwoShield = (opponentAttack: number): number | undefined => {
            const bus = createEventBus();
            const holderId = side === 'player' ? 'attacker' : 'e1';
            const amounts: number[] = [];
            bus.on('shield-applied', (e) => {
                if (e.granterId === holderId) amounts.push(e.amount);
            });
            const holderSkills: ShipSkills = {
                slots: [
                    { slot: 'active', abilities: [] },
                    {
                        slot: 'passive',
                        abilities: [
                            roundShield('attack'),
                            ab({
                                type: 'modifier',
                                target: 'self',
                                conditions: [
                                    {
                                        subject: 'hp-threshold',
                                        derivable: true,
                                        hpSubject: 'self',
                                        hpComparator: 'above',
                                        hpPercent: 50,
                                    },
                                ],
                                config: {
                                    type: 'modifier',
                                    channel: 'attack',
                                    value: 50,
                                    isMultiplicative: false,
                                },
                            }),
                        ],
                    },
                ],
            };
            const opponentSkills: ShipSkills = {
                slots: [
                    {
                        slot: 'active',
                        abilities: [
                            ab({ type: 'damage', config: { type: 'damage', multiplier: 100 } }),
                        ],
                    },
                ],
            };
            const holder = { ...stats(200, STAT, 0), hp: 100_000 };
            const opponent = stats(50, opponentAttack, 0);
            const common = { ...BASE, chargeCount: 0, hasChargedSkill: false, numRounds: 2, bus };
            if (side === 'player') {
                runCombat({
                    ...common,
                    ...holder,
                    shipSkills: holderSkills,
                    enemyAttackers: bareEnemy({ stats: opponent, shipSkills: opponentSkills }),
                });
            } else {
                runCombat({
                    ...common,
                    ...opponent,
                    shipSkills: opponentSkills,
                    enemyAttackers: [
                        {
                            id: 'e1',
                            stats: holder,
                            chargeCount: 0,
                            startCharged: false,
                            shipSkills: holderSkills,
                        },
                    ],
                });
            }
            expect(amounts[0]).toBeCloseTo(STAT * 1.5, 6);
            return amounts[1];
        };

        it('the passive counts above the threshold and not below it', () => {
            // 15,000 of shield absorbs first: a 30,000 hit leaves 85% HP, a 100,000 hit 15%.
            expect(roundTwoShield(30_000)).toBeCloseTo(STAT * 1.5, 6);
            expect(roundTwoShield(100_000)).toBeCloseTo(STAT, 6);
        });
    }
);
