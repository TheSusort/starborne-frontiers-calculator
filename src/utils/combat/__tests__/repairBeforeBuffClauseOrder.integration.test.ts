/**
 * Written clause order across a repair: a self buff written AFTER a repair clause does not exist
 * yet while that cast's repair is sized (Makoli's charged: "repairs 7% of its max HP with
 * additional repair equal to 120% of its defense, grants Defense Up II and Terran Guard II").
 * The buff still lands on the cast, so the next hit on the caster and the caster's next repair
 * both see it. A buff written BEFORE the repair boosts that same repair.
 *
 * The repairer's repair is purely defence-scaled (0% max HP), so it reads exactly its defence:
 * DEFENCE without Defense Up II, 1.3 x DEFENCE with it. Hermes's recipient-filtered Cheat Death,
 * which reads HP before the repair lands, is pinned by hermesCheatDeathPerRecipient.
 */
import { describe, it, expect } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus } from '../events';
import type { Ability } from '../../../types/abilities';
import { bareEnemy, BARE_ENEMY_ID } from '../__testutils__/bareRosterFixture';

const DEFENCE = 10_000;

let idc = 0;
const ab = (p: Partial<Ability> & Pick<Ability, 'type' | 'config'>): Ability => ({
    id: `rbb${++idc}`,
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    ...p,
});

const repair = (): Ability =>
    ab({ type: 'heal', config: { type: 'heal', pct: 100, basis: 'defense' } });

const defenseUp = (): Ability =>
    ab({
        type: 'buff',
        config: {
            type: 'buff',
            buffName: 'Defense Up II',
            parsedEffects: { defense: 30 },
            stacks: 1,
            isStackable: false,
            duration: 2,
        },
    });

const hit = (): Ability =>
    ab({ type: 'damage', target: 'enemy', config: { type: 'damage', multiplier: 100 } });

type Kit = 'repair-then-buff' | 'buff-then-repair' | 'repair-only' | 'repair-buff-repair';
const kit = (k: Kit): Ability[] =>
    k === 'repair-then-buff'
        ? [repair(), defenseUp()]
        : k === 'buff-then-repair'
          ? [defenseUp(), repair()]
          : k === 'repair-buff-repair'
            ? [repair(), defenseUp(), repair()]
            : [repair()];

const stats = (speed: number, attack = 0) => ({
    attack,
    crit: 0,
    critDamage: 0,
    defence: DEFENCE,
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
    healTargetId: 'attacker',
    mode: 'healing',
} satisfies Partial<CombatEngineInput>;

/** The focus repairs itself each round; the bare enemy does nothing. Repairs in cast order. */
const playerRepairs = (k: Kit): number[] => {
    const bus = createEventBus();
    const amounts: number[] = [];
    bus.on('heal-performed', (e) => {
        if (e.casterId === 'attacker') amounts.push(e.amount);
    });
    runCombat({
        ...BASE,
        ...stats(200),
        numRounds: 2,
        bus,
        shipSkills: { slots: [{ slot: 'active', abilities: kit(k) }] },
        enemyAttackers: bareEnemy({ stats: { ...stats(50), defence: 0 } }),
    });
    return amounts;
};

/** An enemy repairs itself each round; the focus does nothing. Repairs in cast order. */
const enemyRepairs = (k: Kit): number[] => {
    const bus = createEventBus();
    const amounts: number[] = [];
    bus.on('heal-performed', (e) => {
        if (e.casterId === 'e1') amounts.push(e.amount);
    });
    runCombat({
        ...BASE,
        ...stats(50),
        numRounds: 2,
        bus,
        shipSkills: { slots: [] },
        enemyAttackers: [
            {
                id: 'e1',
                stats: stats(200),
                chargeCount: 0,
                startCharged: false,
                shipSkills: { slots: [{ slot: 'active', abilities: kit(k) }] },
            },
        ],
    });
    return amounts;
};

/** The focus casts first; the enemy then hits it. What the enemy's hit dealt to the focus. */
const hitOnPlayerRepairer = (k: Kit): number => {
    const result = runCombat({
        ...BASE,
        ...stats(200),
        numRounds: 1,
        shipSkills: { slots: [{ slot: 'active', abilities: kit(k) }] },
        enemyAttackers: bareEnemy({
            stats: { ...stats(50, 20_000), defence: 0 },
            shipSkills: { slots: [{ slot: 'active', abilities: [hit()] }] },
        }),
    });
    return result.rounds[0].perTargetDealt?.[BARE_ENEMY_ID]?.attacker ?? NaN;
};

/** The enemy casts first; the focus then hits it. What the focus's hit dealt to the enemy. */
const hitOnEnemyRepairer = (k: Kit): number => {
    const result = runCombat({
        ...BASE,
        ...stats(50, 20_000),
        numRounds: 1,
        shipSkills: { slots: [{ slot: 'active', abilities: [hit()] }] },
        enemyAttackers: [
            {
                id: 'e1',
                stats: stats(200),
                chargeCount: 0,
                startCharged: false,
                shipSkills: { slots: [{ slot: 'active', abilities: kit(k) }] },
            },
        ],
    });
    return result.rounds[0].perTargetDealt?.attacker?.e1 ?? NaN;
};

describe.each([
    ['player side', playerRepairs, hitOnPlayerRepairer],
    ['enemy side', enemyRepairs, hitOnEnemyRepairer],
] as const)('a buff written after a repair (%s)', (_side, repairs, hitOnRepairer) => {
    it('does not boost that cast’s repair, and boosts the next one', () => {
        const [first, second] = repairs('repair-then-buff');
        expect(first).toBeCloseTo(DEFENCE, 6);
        expect(second).toBeCloseTo(DEFENCE * 1.3, 6);
    });

    it('written before the repair, it boosts that same repair', () => {
        expect(repairs('buff-then-repair')[0]).toBeCloseTo(DEFENCE * 1.3, 6);
    });

    it('a buff a later repair reads lands inline, so the later repair has it', () => {
        // No per-clause stat fold: both repairs of the cast read the same defence
        // (`landsAfterSupportClauses`; supportClauseOrderCorpus keeps the shape off shipped kits).
        // The cast's two repairs report as one amount.
        expect(repairs('repair-buff-repair')[0]).toBeCloseTo(2 * DEFENCE * 1.3, 6);
    });

    it('still protects the caster against the next hit that round', () => {
        const unbuffed = hitOnRepairer('repair-only');
        const after = hitOnRepairer('repair-then-buff');
        expect(after).toBeLessThan(unbuffed);
        expect(after).toBeCloseTo(hitOnRepairer('buff-then-repair'), 6);
    });
});
