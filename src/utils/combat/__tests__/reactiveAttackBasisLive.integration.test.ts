/**
 * An out-of-turn repair or shield sized from attack reads the owner's attack as it stands when it
 * resolves (`liveOwnAttackOf`), not the attack of the owner's last turn. Zenith's "At the start of
 * each round this Unit gains a shield equal to 25% of its attack" is the shipped case.
 *
 * The opponent acts after the holder in round 1 and lands Attack Down III (-45%) on it, so the
 * holder's own turn never saw the debuff. The round-2 start-of-round shield must: 0.55 x attack.
 * Both arms differ ONLY in the opponent's payload (Attack Down III vs an inert marker).
 *
 * The holder's own standing passive attack modifier (a skill-editor "+50% Attack" modifier) joins
 * the same additive percentage term, from round 1: 1.5 x attack, then (1 + 0.5 - 0.45) x attack.
 */
import { describe, it, expect } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus } from '../events';
import type { Ability } from '../../../types/abilities';
import type { ParsedBuffEffects } from '../../../types/calculator';
import { bareEnemy } from '../__testutils__/bareRosterFixture';

const ATTACK = 10_000;

let idc = 0;
const ab = (p: Partial<Ability> & Pick<Ability, 'type' | 'config'>): Ability => ({
    id: `rab${++idc}`,
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    ...p,
});

const marker = (buffName: string, parsedEffects: ParsedBuffEffects): Ability =>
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

const DOWN = () => marker('Attack Down III', { attack: -45 });
const INERT = () => marker('Inert Marker', {});

const roundShield = (): Ability =>
    ab({
        type: 'shield',
        target: 'self',
        trigger: 'start-of-round',
        config: { type: 'shield', pct: 100, basis: 'attack' },
    });

const attackModifier = (): Ability =>
    ab({
        type: 'modifier',
        target: 'self',
        config: { type: 'modifier', channel: 'attack', value: 50, isMultiplicative: false },
    });

const stats = (speed: number) => ({
    attack: ATTACK,
    crit: 0,
    critDamage: 0,
    defence: 0,
    hp: 1_000_000_000,
    speed,
});

const BASE = {
    crit: 0,
    critDamage: 0,
    defensePenetration: 0,
    chargeCount: 0,
    selfBuffs: [],
    enemyDebuffs: [],
    hasChargedSkill: false,
    startCharged: false,
    affinityDamageModifier: 0,
    affinityCritCap: 100,
    affinityCritPenalty: 0,
    numRounds: 2,
    healTargetId: 'attacker',
    mode: 'healing',
} satisfies Partial<CombatEngineInput>;

const shieldsOf = (bus: ReturnType<typeof createEventBus>, granterId: string): number[] => {
    const amounts: number[] = [];
    bus.on('shield-applied', (e) => {
        if (e.granterId === granterId) amounts.push(e.amount);
    });
    return amounts;
};

/** The focus holds the shield; the slower enemy debuffs it. Shields in round order. */
const playerShields = (debuff: Ability, passive: Ability[] = [roundShield()]): number[] => {
    const bus = createEventBus();
    const amounts = shieldsOf(bus, 'attacker');
    runCombat({
        ...BASE,
        ...stats(200),
        bus,
        shipSkills: { slots: [{ slot: 'passive', abilities: passive }] },
        enemyAttackers: bareEnemy({
            stats: stats(50),
            shipSkills: { slots: [{ slot: 'active', abilities: [debuff] }] },
        }),
    });
    return amounts;
};

/** An enemy holds the shield; the slower focus debuffs it. Shields in round order. */
const enemyShields = (debuff: Ability, passive: Ability[] = [roundShield()]): number[] => {
    const bus = createEventBus();
    const amounts = shieldsOf(bus, 'e1');
    runCombat({
        ...BASE,
        ...stats(50),
        bus,
        shipSkills: { slots: [{ slot: 'active', abilities: [debuff] }] },
        enemyAttackers: [
            {
                id: 'e1',
                stats: stats(200),
                chargeCount: 0,
                startCharged: false,
                shipSkills: { slots: [{ slot: 'passive', abilities: passive }] },
            },
        ],
    });
    return amounts;
};

describe.each([
    ['player side', playerShields],
    ['enemy side', enemyShields],
] as const)('an attack-scaled start-of-round shield (%s)', (_side, shields) => {
    it('reads an Attack Down landed after the holder’s turn', () => {
        expect(shields(INERT())).toEqual([ATTACK, ATTACK]);
        const [first, second] = shields(DOWN());
        expect(first).toBe(ATTACK);
        expect(second).toBeCloseTo(ATTACK * 0.55, 6);
    });

    it('folds the holder’s standing passive attack modifier into the same additive term', () => {
        const passive = () => [roundShield(), attackModifier()];
        expect(shields(INERT(), passive())).toEqual([ATTACK * 1.5, ATTACK * 1.5]);
        const [first, second] = shields(DOWN(), passive());
        expect(first).toBe(ATTACK * 1.5);
        expect(second).toBeCloseTo(ATTACK * 1.05, 6);
    });
});
