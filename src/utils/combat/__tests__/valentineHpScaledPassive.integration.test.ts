/**
 * Valentine's passive scales with his OWN missing HP, linearly from full HP to 40% HP remaining
 * (owner ruling): +30% direct damage and 30% damage reduction at 40% HP or lower. Built from the
 * card text inline (no reference data), run through `runCombat` on BOTH sides. Only each actor's
 * first direct hit is read, so the hit (or a leech) changing HP cannot contaminate the reading.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { runCombat, CombatEngineInput } from '../engine';
import { createEventBus, CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { parsePattern, parseTarget } from '../../targetingParser';
import type { ShipSkills } from '../../../types/abilities';
import type { Ship } from '../../../types/ship';
import type { CombatActor } from '../state';

type EnemyAttacker = NonNullable<CombatEngineInput['enemyAttackers']>[number];

const PASSIVE =
    'This Unit deals up to <unit-damage>30% more direct damage</unit-damage> as its HP decreases, with the maximum effect at 40% HP remaining.<br /><br />This Unit gains up to <unit-damage>30% damage reduction</unit-damage> as its HP decreases, with the maximum effect at 40% HP remaining.';

const mkShip = (over: Partial<Ship>): Ship =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ({ ...({} as any), refits: [{}, {}, {}, {}], ...over }) as Ship;

const VALENTINE: ShipSkills = buildShipAbilities(
    mkShip({
        activeSkillText: 'This Unit deals <unit-damage>170% damage</unit-damage>.',
        firstPassiveSkillText: PASSIVE,
    })
);
const PLAIN: ShipSkills = buildShipAbilities(
    mkShip({ activeSkillText: 'This Unit deals <unit-damage>100% damage</unit-damage>.' })
);
const NO_SKILLS: ShipSkills = { slots: [{ slot: 'active', abilities: [] }] };

const MAX_HP = 1000;
const LEVELS = [1, 0.7, 0.4, 0.2];
const OUT_RATIO = [1, 1.15, 1.3, 1.3];
const IN_RATIO = [1, 0.85, 0.7, 0.7];

const enemy = (
    id: string,
    skills: ShipSkills,
    over: { attack?: number; hp?: number; speed?: number } = {}
): EnemyAttacker => ({
    id,
    stats: {
        attack: over.attack ?? 0,
        crit: 0,
        critDamage: 0,
        defence: 0,
        hp: over.hp ?? 1e9,
        speed: over.speed ?? 10,
        security: 0,
    },
    chargeCount: 0,
    startCharged: false,
    position: 'M4',
    target: parseTarget('front'),
    pattern: parsePattern('Pattern-Base'),
    shipSkills: skills,
});

const base = (over: Partial<CombatEngineInput>): CombatEngineInput => ({
    enemyAttackers: [],
    attack: 0,
    crit: 0,
    critDamage: 0,
    defensePenetration: 0,
    chargeCount: 0,
    shipSkills: NO_SKILLS,
    numRounds: 1,
    selfBuffs: [],
    enemyDebuffs: [],
    hasChargedSkill: false,
    startCharged: false,
    affinityDamageModifier: 0,
    affinityCritCap: 100,
    affinityCritPenalty: 0,
    defence: 0,
    hp: 1e9,
    hacking: 0,
    security: 0,
    mode: 'battle',
    position: 'M4',
    target: parseTarget('front'),
    pattern: parsePattern('Pattern-Base'),
    speed: 100,
    ...over,
});

type Side = 'player' | 'enemy';
/** Player-side focus actor id is 'attacker'; the enemy-side Valentine / attacker ids below. */
const VAL_ID = { player: 'attacker', enemy: 'enemy-valentine' } as const;
const OTHER_ID = { player: 'enemy-plain', enemy: 'attacker' } as const;

/** One round-1 run with Valentine at `hpFrac` of max HP; returns the first direct hit `actorId`
 *  lands on `targetId`. `valentineHits`: Valentine attacks (outgoing) or is attacked (incoming). */
function firstHit(side: Side, hpFrac: number, valentineHits: boolean): number {
    const val = VAL_ID[side];
    const other = OTHER_ID[side];
    const attackerId = valentineHits ? val : other;
    const targetId = valentineHits ? other : val;
    // The attacker is the fast, strong one; the victim is passive and slow so nothing it does
    // lands before the measured hit.
    const valSkills = VALENTINE; // carries the passive either way; as the victim he acts last
    const otherSkills = valentineHits ? NO_SKILLS : PLAIN;
    const attackerAttack = 1000;

    let input: CombatEngineInput;
    if (side === 'player') {
        input = base({
            shipSkills: valSkills,
            attack: valentineHits ? attackerAttack : 0,
            hp: MAX_HP,
            speed: valentineHits ? 150 : 10,
            enemyAttackers: [
                enemy(other, otherSkills, {
                    attack: valentineHits ? 0 : attackerAttack,
                    speed: valentineHits ? 10 : 150,
                }),
            ],
        });
    } else {
        input = base({
            shipSkills: otherSkills,
            attack: valentineHits ? 0 : attackerAttack,
            speed: valentineHits ? 10 : 150,
            enemyAttackers: [
                enemy(val, valSkills, {
                    attack: valentineHits ? attackerAttack : 0,
                    hp: MAX_HP,
                    speed: valentineHits ? 150 : 10,
                }),
            ],
        });
    }

    const bus = createEventBus();
    let amount: number | undefined;
    // Outgoing reads what the cast delivered; incoming reads what the victim actually TOOK
    // (`ability-performed.damage` is pre-funnel and blind to the victim's reduction).
    bus.on('ability-performed', (e: Extract<CombatEvent, { type: 'ability-performed' }>) => {
        if (
            valentineHits &&
            amount === undefined &&
            e.round === 1 &&
            e.abilityType === 'damage' &&
            e.actorId === attackerId &&
            e.targetId === targetId
        ) {
            amount = e.deliveredDamage ?? e.damage;
        }
    });
    bus.on('attacked', (e: Extract<CombatEvent, { type: 'attacked' }>) => {
        if (
            !valentineHits &&
            amount === undefined &&
            e.round === 1 &&
            e.attackerId === attackerId &&
            e.targetId === targetId
        ) {
            amount = e.takenDamage;
        }
    });
    runCombat({
        ...input,
        bus,
        __testTapActors: (all: CombatActor[]) => {
            const v = all.find((a) => a.id === val);
            if (!v) throw new Error(`Valentine (${val}) missing from the roster`);
            v.currentHp = v.stats.hp * hpFrac;
        },
    });
    if (amount === undefined) throw new Error(`no round-1 hit from ${attackerId} on ${targetId}`);
    return amount;
}

beforeEach(() => {
    setupKeyedRng(12345);
});

describe.each<Side>(['player', 'enemy'])('Valentine HP-scaled passive, %s side', (side) => {
    it('outgoing: direct damage ratio 1 : 1.15 : 1.30 : 1.30 across 100/70/40/20% HP', () => {
        const hits = LEVELS.map((f) => firstHit(side, f, true));
        expect(hits[0]).toBeGreaterThan(0);
        // Each assertion can fail: the baseline differs strictly from the scaled levels.
        expect(hits[1]).toBeGreaterThan(hits[0]);
        expect(hits[2]).toBeGreaterThan(hits[1]);
        LEVELS.forEach((_, i) => expect(hits[i] / hits[0]).toBeCloseTo(OUT_RATIO[i], 4));
    });

    it('incoming: damage taken ratio 1 : 0.85 : 0.70 : 0.70 across 100/70/40/20% HP', () => {
        const hits = LEVELS.map((f) => firstHit(side, f, false));
        expect(hits[0]).toBeGreaterThan(0);
        expect(hits[1]).toBeLessThan(hits[0]);
        expect(hits[2]).toBeLessThan(hits[1]);
        LEVELS.forEach((_, i) => expect(hits[i] / hits[0]).toBeCloseTo(IN_RATIO[i], 4));
    });
});
