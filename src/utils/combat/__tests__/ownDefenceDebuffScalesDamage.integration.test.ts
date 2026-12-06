/**
 * A unit's OWN Defense Down lowers the defence its defence-scaled damage reads ("additional
 * damage equal to 200% of its Defense"), whichever side inflicted it and whichever side hits.
 *
 * A Defense Down an opponent landed sits in the holder's enemy-side store; the own-side fold
 * (`effectiveDamageStatsOf`) never read it, so the hit scaled from the undebuffed defence while
 * the same debuff already lowered the holder's mitigation as a victim. Defense Up (own-side) was
 * always folded.
 *
 * Both arms of each case differ ONLY in the debuffer's payload (Defense Down III vs an inert
 * marker). The hitter's attack is 0 and the victim's defence 0, so the hit is exactly
 * 200% x the hitter's effective defence.
 *
 * The same defence feeds defence-scaled repairs ("repairs ... equal to 100% of its defense"): the
 * repair cases hold a purely defence-scaled repair (0% max HP) so the ratio is exactly 0.55.
 */
import { describe, it, expect } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus } from '../events';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { ParsedBuffEffects } from '../../../types/calculator';
import { bareEnemy, BARE_ENEMY_ID } from '../__testutils__/bareRosterFixture';

const DEFENCE = 10_000;

let idc = 0;
const ab = (p: Partial<Ability> & Pick<Ability, 'type' | 'config'>): Ability => ({
    id: `odd${++idc}`,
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

const defenceHit = (): Ability[] => [
    ab({ type: 'damage', config: { type: 'damage', multiplier: 100 } }),
    ab({
        type: 'additional-damage',
        config: { type: 'additional-damage', stat: 'defense', pct: 200 },
    }),
];

const DOWN = () => marker('Defense Down III', { defense: -45 });
const INERT = () => marker('Inert Marker', {});

const stats = (speed: number) => ({
    attack: 0,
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
    numRounds: 1,
    healTargetId: 'attacker',
    mode: 'healing',
} satisfies Partial<CombatEngineInput>;

/** The focus ("attacker", a player) hits the enemy; the enemy acts first and debuffs the focus. */
const playerHits = (debuff: Ability): number => {
    const skills: ShipSkills = { slots: [{ slot: 'active', abilities: defenceHit() }] };
    const result = runCombat({
        ...BASE,
        ...stats(50),
        shipSkills: skills,
        enemyAttackers: bareEnemy({
            stats: { ...stats(200), hp: 1_000_000_000, defence: 0 },
            shipSkills: { slots: [{ slot: 'active', abilities: [debuff] }] },
        }),
    });
    return result.rounds[0].perTargetDealt?.attacker?.[BARE_ENEMY_ID] ?? NaN;
};

/** An enemy hits the focus; the focus acts first and debuffs the enemy. */
const enemyHits = (debuff: Ability): number => {
    const result = runCombat({
        ...BASE,
        ...stats(200),
        defence: 0,
        shipSkills: { slots: [{ slot: 'active', abilities: [debuff] }] },
        enemyAttackers: [
            {
                id: 'e1',
                stats: stats(50),
                chargeCount: 0,
                startCharged: false,
                shipSkills: { slots: [{ slot: 'active', abilities: defenceHit() }] },
            },
        ],
    });
    // The focus's HP is not the measure: read what the enemy dealt through the log of its hit.
    const dealt = result.rounds[0].perTargetDealt?.e1?.attacker;
    return dealt ?? NaN;
};

describe("a unit's own Defense Down lowers its defence-scaled damage", () => {
    it('player side: Defense Down III on the hitter cuts its hit to 0.55x', () => {
        expect(playerHits(INERT())).toBe(2 * DEFENCE);
        expect(playerHits(DOWN())).toBeCloseTo(2 * DEFENCE * 0.55, 6);
    });

    it('enemy side: Defense Down III on the hitter cuts its hit to 0.55x', () => {
        expect(enemyHits(INERT())).toBe(2 * DEFENCE);
        expect(enemyHits(DOWN())).toBeCloseTo(2 * DEFENCE * 0.55, 6);
    });
});

const defenceRepair = (): Ability[] => [
    ab({
        type: 'heal',
        target: 'self',
        config: { type: 'heal', pct: 100, basis: 'defense' },
    }),
];

/** The focus repairs itself from its defence; the enemy acts first and debuffs the focus. */
const playerRepairs = (debuff: Ability): number => {
    const bus = createEventBus();
    const amounts: number[] = [];
    bus.on('heal-performed', (e) => {
        if (e.casterId === 'attacker') amounts.push(e.amount);
    });
    runCombat({
        ...BASE,
        ...stats(50),
        bus,
        shipSkills: { slots: [{ slot: 'active', abilities: defenceRepair() }] },
        enemyAttackers: bareEnemy({
            stats: { ...stats(200), defence: 0 },
            shipSkills: { slots: [{ slot: 'active', abilities: [debuff] }] },
        }),
    });
    return amounts.reduce((a, b) => a + b, 0);
};

/** An enemy repairs itself from its defence; the focus acts first and debuffs the enemy. */
const enemyRepairs = (debuff: Ability): number => {
    const bus = createEventBus();
    const amounts: number[] = [];
    bus.on('heal-performed', (e) => {
        if (e.casterId === 'e1') amounts.push(e.amount);
    });
    runCombat({
        ...BASE,
        ...stats(200),
        defence: 0,
        bus,
        shipSkills: { slots: [{ slot: 'active', abilities: [debuff] }] },
        enemyAttackers: [
            {
                id: 'e1',
                stats: stats(50),
                chargeCount: 0,
                startCharged: false,
                shipSkills: { slots: [{ slot: 'active', abilities: defenceRepair() }] },
            },
        ],
    });
    return amounts.reduce((a, b) => a + b, 0);
};

describe("a unit's own Defense Down lowers its defence-scaled repairs", () => {
    it('player side: Defense Down III on the repairer cuts its repair to 0.55x', () => {
        expect(playerRepairs(INERT())).toBe(DEFENCE);
        expect(playerRepairs(DOWN())).toBeCloseTo(DEFENCE * 0.55, 6);
    });

    it('enemy side: Defense Down III on the repairer cuts its repair to 0.55x', () => {
        expect(enemyRepairs(INERT())).toBe(DEFENCE);
        expect(enemyRepairs(DOWN())).toBeCloseTo(DEFENCE * 0.55, 6);
    });
});
