import { describe, it, expect } from 'vitest';
import {
    effectiveStatsOf,
    foldActorBuffTotals,
    effectiveDamageStatsOf,
    effectiveOutgoingStatsOf,
    liveDebuffLandingChance,
} from '../effectiveStats';
import { foldSpeedBuffPct } from '../engine';
import { createStatusEngine, RegisteredAbilityStatus } from '../statusEngine';
import { SelectedGameBuff } from '../../../types/calculator';
import { CombatActor } from '../state';
import { calculateBuffTotals } from '../playerTurn';
import { toSimBuffs, toDotAndPenModifiers } from '../../calculators/dpsBuffHelpers';
import { modifierTotalsFromAbilities } from '../../abilities/applyAbilities';
import { Ability } from '../../../types/abilities';
import type { ConditionContext } from '../../abilities/evaluateConditions';
import { emptyPreFightModifiers } from '../preFight';

// Helper: build a timed status (mirrors effectiveSpeed.test.ts pattern)
const timedStatus = (
    buffName: string,
    parsedEffects: SelectedGameBuff['parsedEffects'],
    duration = 5
): Extract<RegisteredAbilityStatus, { kind: 'timed' }> => ({
    payload: { buffName, stacks: 1, parsedEffects },
    side: 'self',
    sourceSlot: 'active',
    duration,
    conditions: [],
    kind: 'timed',
});

interface BuildHarnessOptions {
    base: {
        attack: number;
        crit: number;
        critDamage: number;
        defensePenetration: number;
        defence: number;
        hp: number;
        speed: number;
        hacking?: number;
        security?: number;
    };
    selfBuffs: Array<{ stat: keyof SelectedGameBuff['parsedEffects']; value: number }>;
}

function buildHarness({ base, selfBuffs }: BuildHarnessOptions) {
    // Build SelectedGameBuff entries for scheduled self-buffs
    const selectedGameBuffs: SelectedGameBuff[] = selfBuffs.map((b, i) => ({
        id: `test-buff-${i}`,
        buffName: `Test Buff ${b.stat} ${i}`,
        stacks: 1,
        parsedEffects: { [b.stat]: b.value },
        isStackable: false,
    }));

    const eng = createStatusEngine({
        selfBuffs: selectedGameBuffs,
        enemyDebuffs: [],
    });

    // selfBuffLookup maps buffName → [SelectedGameBuff]
    const selfBuffLookup = new Map<string, SelectedGameBuff[]>();
    for (const buf of selectedGameBuffs) {
        selfBuffLookup.set(buf.buffName, [buf]);
    }

    eng.beginRound(1);

    const actor: CombatActor = {
        id: 'attacker',
        side: 'player',
        kind: 'attacker',
        stats: {
            attack: base.attack,
            crit: base.crit,
            critDamage: base.critDamage,
            defensePenetration: base.defensePenetration,
            shieldPenetration: 0,
            defence: base.defence,
            hp: base.hp,
            speed: base.speed,
            hacking: base.hacking,
            security: base.security,
        },
        currentHp: base.hp,
        shieldPool: 0,
        charges: 0,
        chargeCount: 0,
        corrosionEntries: [],
        infernoEntries: [],
        genericDoTEntries: [],
        pendingBombs: [],
        pendingAccumulators: [],
        turnsTaken: 0,
        chargeLossImmune: false,
    };

    return { statusEngine: eng, selfBuffLookup, actor };
}

describe('effectiveStatsOf — characterization vs piecemeal formulas', () => {
    it('reproduces attack/speed folds and passes through unbuffed stats', () => {
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 1000,
                crit: 10,
                critDamage: 50,
                defensePenetration: 0,
                defence: 200,
                hp: 5000,
                speed: 100,
                hacking: 120,
                security: 80,
            },
            selfBuffs: [
                { stat: 'attack', value: 50 },
                { stat: 'speed', value: 30 },
            ],
        });
        const eff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
        expect(eff.attack).toBe(1000 * (1 + 50 / 100)); // 1500
        expect(eff.speed).toBe(100 * (1 + 30 / 100)); // 130 — must match effectiveSpeedOf
        expect(eff.defence).toBe(200);
        expect(eff.crit).toBe(10);
        expect(eff.critDamage).toBe(50);
        expect(eff.hp).toBe(5000);
        expect(eff.hacking).toBe(120); // base pass-through (no fold in A1a)
        expect(eff.security).toBe(80);
    });

    it('treats undefined hacking/security as 0', () => {
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 1000,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                defence: 0,
                hp: 1,
                speed: 50,
            },
            selfBuffs: [],
        });
        const eff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
        expect(eff.hacking).toBe(0);
        expect(eff.security).toBe(0);
    });

    it('foldActorBuffTotals folds speedBuff to the summed buff percentage', () => {
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 1000,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                defence: 0,
                hp: 1,
                speed: 100,
            },
            selfBuffs: [{ stat: 'speed', value: 30 }],
        });
        expect(foldActorBuffTotals(statusEngine, selfBuffLookup, actor.id).speedBuff).toBe(30);
        // foldSpeedBuffPct delegates to foldActorBuffTotals, so parity still holds
        expect(foldSpeedBuffPct(statusEngine, selfBuffLookup, actor.id)).toBe(30);
    });

    it('folds timed ability statuses (attack + speed) via timedAbilityStatuses path', () => {
        const eng = createStatusEngine({ selfBuffs: [], enemyDebuffs: [] });
        const attackStatus = timedStatus('Attack Up I', { attack: 40 });
        const speedStatus = timedStatus('Speed Up II', { speed: 30 });
        eng.registerAbilityStatuses([attackStatus, speedStatus], 'ship-1');
        eng.beginRound(1);
        eng.applyTimedAbilityStatus(1, attackStatus, 'ship-1');
        eng.applyTimedAbilityStatus(1, speedStatus, 'ship-1');

        const actor: CombatActor = {
            id: 'ship-1',
            side: 'player',
            kind: 'attacker',
            stats: {
                attack: 1000,
                crit: 10,
                critDamage: 50,
                defensePenetration: 0,
                shieldPenetration: 0,
                defence: 200,
                hp: 5000,
                speed: 100,
            },
            currentHp: 5000,
            shieldPool: 0,
            charges: 0,
            chargeCount: 0,
            corrosionEntries: [],
            infernoEntries: [],
            genericDoTEntries: [],
            pendingBombs: [],
            pendingAccumulators: [],
            turnsTaken: 0,
            chargeLossImmune: false,
        };

        const emptyLookup = new Map<string, SelectedGameBuff[]>();
        const eff = effectiveStatsOf(eng, emptyLookup, actor);
        expect(eff.attack).toBe(1000 * (1 + 40 / 100)); // 1400
        expect(eff.speed).toBe(100 * (1 + 30 / 100)); // 130
    });

    it('hp is a pure pass-through (never folded with buffs)', () => {
        // Max HP is static for the fight (ruling D, #658; maxHpStaticTripwire.test.ts): an
        // hp-carrying status sums into hpBuff but effectiveStatsOf returns s.hp unchanged.
        const eng = createStatusEngine({ selfBuffs: [], enemyDebuffs: [] });
        const hpStatus = timedStatus('HP Shield I', { hp: 25 });
        eng.registerAbilityStatuses([hpStatus], 'ship-2');
        eng.beginRound(1);
        eng.applyTimedAbilityStatus(1, hpStatus, 'ship-2');

        const actor: CombatActor = {
            id: 'ship-2',
            side: 'player',
            kind: 'attacker',
            stats: {
                attack: 100,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                shieldPenetration: 0,
                defence: 0,
                hp: 10000,
                speed: 50,
            },
            currentHp: 10000,
            shieldPool: 0,
            charges: 0,
            chargeCount: 0,
            corrosionEntries: [],
            infernoEntries: [],
            genericDoTEntries: [],
            pendingBombs: [],
            pendingAccumulators: [],
            turnsTaken: 0,
            chargeLossImmune: false,
        };

        const emptyLookup = new Map<string, SelectedGameBuff[]>();
        const eff = effectiveStatsOf(eng, emptyLookup, actor);
        // hp is always the base stat — effectiveStatsOf returns s.hp directly.
        expect(eff.hp).toBe(10000);
    });

    it('crit and critDamage are additive (not multiplicative)', () => {
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 100,
                crit: 10,
                critDamage: 50,
                defensePenetration: 0,
                defence: 0,
                hp: 1,
                speed: 50,
            },
            selfBuffs: [
                { stat: 'crit', value: 25 },
                { stat: 'critDamage', value: 100 },
            ],
        });
        const eff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
        expect(eff.crit).toBe(35); // 10 + 25 additive
        expect(eff.critDamage).toBe(150); // 50 + 100 additive
    });

    // A2: hacking/security buff-fold tests
    it('folds a hacking buff flat-additively onto base hacking', () => {
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 100,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                defence: 0,
                hp: 1,
                speed: 50,
                hacking: 200,
                security: 100,
            },
            selfBuffs: [{ stat: 'hacking', value: 40 }],
        });
        const eff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
        expect(eff.hacking).toBe(240); // 200 + 40 flat
        expect(eff.security).toBe(100); // unchanged
    });

    it('folds a security buff flat-additively onto base security', () => {
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 100,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                defence: 0,
                hp: 1,
                speed: 50,
                hacking: 200,
                security: 100,
            },
            selfBuffs: [{ stat: 'security', value: 20 }],
        });
        const eff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
        expect(eff.hacking).toBe(200); // unchanged
        expect(eff.security).toBe(120); // 100 + 20 flat
    });

    it('folds hacking + security buffs together (undefined base treated as 0)', () => {
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 100,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                defence: 0,
                hp: 1,
                speed: 50,
                // hacking/security intentionally absent → undefined → treated as 0
            },
            selfBuffs: [
                { stat: 'hacking', value: 40 },
                { stat: 'security', value: 20 },
            ],
        });
        const eff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
        expect(eff.hacking).toBe(40); // 0 + 40
        expect(eff.security).toBe(20); // 0 + 20
    });
});

// ---------------------------------------------------------------------------
// effectiveDamageStatsOf — characterization tests (A1b)
// ---------------------------------------------------------------------------

describe('effectiveDamageStatsOf — four-layer fold characterization', () => {
    // Shared base stats used across both tests.
    const base = {
        attack: 2000,
        defence: 500,
        crit: 15,
        critDamage: 150,
        hp: 10000,
        security: 0,
        defensePenetration: 10,
        castPenBonus: 5,
    };

    it('reproduces four-layer fold for attack/defence/crit/critDamage/hp/pen/dot with concrete fixtures', () => {
        // --- Layer 1: scheduledTotals (scheduled self-buffs via toSimBuffs) ---
        const scheduledBuffs: SelectedGameBuff[] = [
            {
                id: 'sched-1',
                buffName: 'Attack Up',
                stacks: 1,
                parsedEffects: {
                    attack: 30,
                    outgoingDamage: 10,
                    defensePenetration: 7,
                    dotDamage: 4,
                },
                isStackable: false,
            },
            {
                id: 'sched-2',
                buffName: 'Defence Up',
                stacks: 1,
                parsedEffects: { defense: 20 },
                isStackable: false,
            },
        ];
        const scheduledTotals = calculateBuffTotals(toSimBuffs(scheduledBuffs));

        // --- Layer 2+3: abilitySelfEffects (timed ability statuses + gated auras) ---
        const abilitySelfEffects: SelectedGameBuff[] = [
            {
                id: 'abl-1',
                buffName: 'Crit Up',
                stacks: 1,
                parsedEffects: { crit: 20, critDamage: 50 },
                isStackable: false,
            },
            {
                id: 'abl-2',
                buffName: 'Pen Up',
                stacks: 1,
                parsedEffects: { defensePenetration: 15, dotDamage: 25 },
                isStackable: false,
            },
            {
                id: 'abl-3',
                buffName: 'HP Up',
                stacks: 1,
                parsedEffects: { hp: 10 },
                isStackable: false,
            },
        ];

        // --- Layer 4: modifierAbilities (modifier-type abilities, conditions pass) ---
        // A modifier ability with no conditions always passes conditionsMet([]).
        const modifierAbilities: Ability[] = [
            {
                id: 'mod-1',
                type: 'modifier',
                target: 'self',
                trigger: 'on-cast',
                conditions: [],
                config: { type: 'modifier', channel: 'attack', value: 25, isMultiplicative: false },
            },
            {
                id: 'mod-2',
                type: 'modifier',
                target: 'self',
                trigger: 'on-cast',
                conditions: [],
                config: {
                    type: 'modifier',
                    channel: 'defensePenetration',
                    value: 8,
                    isMultiplicative: false,
                },
            },
        ];
        // A ConditionContext with empty/default values so all conditionsMet([]) pass trivially.
        const modifierCtx: ConditionContext = {
            selfBuffNames: [],
            selfDebuffNames: [],
            enemyBuffNames: [],
            enemyDebuffCount: 0,
            effectiveCritRate: 0,
            adjacentAllyCount: 0,
            enemyAdjacentCount: 0,
            enemyDestroyedCount: 0,
            selfHpPct: 100,
            enemyHpPct: 100,
        };

        const dmg = effectiveDamageStatsOf({
            base,
            selfNamedBuffs: [...scheduledBuffs, ...abilitySelfEffects],
            extras: calculateBuffTotals([]),
            modifierAbilities,
            modifierCtx,
        });

        // --- Compute expectations inline exactly as playerTurn.ts does ---
        const abilityTotals = calculateBuffTotals(toSimBuffs(abilitySelfEffects));
        const mod = modifierTotalsFromAbilities(modifierAbilities, modifierCtx);
        const dotPen = toDotAndPenModifiers([...scheduledBuffs, ...abilitySelfEffects]);

        const attackBuff = scheduledTotals.attackBuff + abilityTotals.attackBuff + mod.attack;
        const defenceBuff = scheduledTotals.defenceBuff + abilityTotals.defenceBuff + mod.defence;
        const critBuff = scheduledTotals.critBuff + abilityTotals.critBuff + mod.crit;
        const critDamageBuff =
            scheduledTotals.critDamageBuff + abilityTotals.critDamageBuff + mod.critDamage;

        expect(dmg.attack).toBe(base.attack * (1 + attackBuff / 100));
        expect(dmg.defence).toBe(base.defence * (1 + defenceBuff / 100));
        // crit: UNCAPPED (base + total crit buff)
        expect(dmg.crit).toBe(base.crit + critBuff);
        expect(dmg.critDamage).toBe(base.critDamage + critDamageBuff);
        // Max HP is static for the fight (ruling D, #658): the 'HP Up' fixture above moves nothing.
        expect(dmg.hp).toBe(base.hp);

        // effectivePen = base defPen + cast pen bonus + modifier defPen + dotPen defPenBuff
        const expectedPen =
            base.defensePenetration +
            base.castPenBonus +
            mod.defensePenetration +
            dotPen.defensePenetrationBuff;
        expect(dmg.effectivePen).toBe(expectedPen);

        // selfDotDamageModifier comes from toDotAndPenModifiers(scheduled + ability self effects, [])
        expect(dmg.selfDotDamageModifier).toBe(dotPen.dotDamageModifier);

        // totals.outgoingDamageBuff = scheduled + ability + mod.outgoingDamage
        const expectedOutgoingDamage =
            scheduledTotals.outgoingDamageBuff +
            abilityTotals.outgoingDamageBuff +
            mod.outgoingDamage;
        expect(dmg.totals.outgoingDamageBuff).toBe(expectedOutgoingDamage);

        // Full calculateBuffTotals shape is present on totals
        expect(dmg.totals).toHaveProperty('attackBuff');
        expect(dmg.totals).toHaveProperty('critBuff');
        expect(dmg.totals).toHaveProperty('critDamageBuff');
        expect(dmg.totals).toHaveProperty('defenceBuff');
        expect(dmg.totals).toHaveProperty('hpBuff');
        expect(dmg.totals).toHaveProperty('outgoingHealBuff');
        expect(dmg.totals).toHaveProperty('incomingHealBuff');
        expect(dmg.totals).toHaveProperty('speedBuff');
    });

    it('with empty abilitySelfEffects + empty modifiers, attack matches base * (1 + scheduledAttackBuff/100)', () => {
        // This is the "status-mode" agreement test: when no ability layer or modifier layer
        // is present, effectiveDamageStatsOf.attack reduces to base.attack * (1 + scheduled/100),
        // the same formula effectiveStatsOf uses.
        const scheduledBuffs: SelectedGameBuff[] = [
            {
                id: 'sched-only',
                buffName: 'Simple Attack Up',
                stacks: 1,
                parsedEffects: { attack: 40 },
                isStackable: false,
            },
        ];
        const scheduledTotals = calculateBuffTotals(toSimBuffs(scheduledBuffs));

        const modifierCtx: ConditionContext = {
            selfBuffNames: [],
            selfDebuffNames: [],
            enemyBuffNames: [],
            enemyDebuffCount: 0,
            effectiveCritRate: 0,
            adjacentAllyCount: 0,
            enemyAdjacentCount: 0,
            enemyDestroyedCount: 0,
            selfHpPct: 100,
            enemyHpPct: 100,
        };

        const dmg = effectiveDamageStatsOf({
            base,
            selfNamedBuffs: scheduledBuffs,
            extras: calculateBuffTotals([]),
            modifierAbilities: [],
            modifierCtx,
        });

        // With no ability or modifier layers, only scheduledTotals contributes.
        expect(dmg.attack).toBe(base.attack * (1 + scheduledTotals.attackBuff / 100));
        // mod.defensePenetration and dotPen.defensePenetrationBuff are both zero when those layers
        // are empty — this proves the pen formula reduces to base-only (not the full 4-source form).
        expect(dmg.effectivePen).toBe(base.defensePenetration + base.castPenBonus);
        expect(dmg.selfDotDamageModifier).toBe(0);
        expect(dmg.totals.outgoingDamageBuff).toBe(scheduledTotals.outgoingDamageBuff);
    });
});

describe('effectiveDamageStatsOf — dotDamage modifier folds into selfDotDamageModifier', () => {
    const base = {
        attack: 2000,
        defence: 500,
        crit: 15,
        critDamage: 150,
        hp: 10000,
        security: 0,
        defensePenetration: 10,
        castPenBonus: 5,
    };

    it('a dotDamage modifier ability raises selfDotDamageModifier (feeds outgoingDotPct)', () => {
        const modifierAbilities: Ability[] = [
            {
                id: 'decimation',
                type: 'modifier',
                target: 'self',
                trigger: 'on-cast',
                conditions: [],
                config: {
                    type: 'modifier',
                    channel: 'dotDamage',
                    value: 30,
                    isMultiplicative: false,
                },
            },
        ];

        const modifierCtx: ConditionContext = {
            selfBuffNames: [],
            selfDebuffNames: [],
            enemyBuffNames: [],
            enemyDebuffCount: 0,
            effectiveCritRate: 0,
            adjacentAllyCount: 0,
            enemyAdjacentCount: 0,
            enemyDestroyedCount: 0,
            selfHpPct: 100,
            enemyHpPct: 100,
        };

        const dmg = effectiveDamageStatsOf({
            base,
            selfNamedBuffs: [],
            extras: calculateBuffTotals([]),
            modifierAbilities,
            modifierCtx,
        });

        expect(dmg.selfDotDamageModifier).toBe(30);
    });
});

describe('liveDebuffLandingChance — reproduces the static landing formula with no buffs (holistic review #3)', () => {
    // The OLD static formula every adapter baked at its input boundary:
    //   clamp(hacking * (1 + affinityDamageModifier/100) - security, 0, 100) / 100
    // This locks DIRECTLY (not via a turn-driven run) that liveDebuffLandingChance reduces to it
    // when no hacking/security buffs are active — the reproduction invariant the DPS / battle-sim /
    // healing adapters all rely on for byte-identical neutral goldens.
    const staticFormula = (hacking: number, security: number, affMod: number): number =>
        Math.min(100, Math.max(0, hacking * (1 + affMod / 100) - security)) / 100;

    // Build an attacker + defender on a SINGLE no-buff status engine (no folds occur for either,
    // so effectiveStatsOf returns the raw base hacking/security).
    const buildPair = (attackerHacking: number, defenderSecurity: number) => {
        const eng = createStatusEngine({ selfBuffs: [], enemyDebuffs: [] });
        eng.beginRound(1);
        const mkActor = (
            id: string,
            stats: { hacking?: number; security?: number }
        ): CombatActor => ({
            id,
            side: id === 'attacker' ? 'player' : 'enemy',
            kind: id === 'attacker' ? 'attacker' : 'enemy',
            stats: {
                attack: 0,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                shieldPenetration: 0,
                defence: 0,
                hp: 1,
                speed: 100,
                ...stats,
            },
            currentHp: 1,
            shieldPool: 0,
            charges: 0,
            chargeCount: 0,
            corrosionEntries: [],
            infernoEntries: [],
            genericDoTEntries: [],
            pendingBombs: [],
            pendingAccumulators: [],
            turnsTaken: 0,
            chargeLossImmune: false,
        });
        return {
            eng,
            attacker: mkActor('attacker', { hacking: attackerHacking }),
            defender: mkActor('enemy', { security: defenderSecurity }),
        };
    };

    const cases: Array<{ hacking: number; security: number; affMod: number }> = [
        { hacking: 200, security: 100, affMod: 0 }, // ceiling-clamped (1.0)
        { hacking: 200, security: 150, affMod: 0 }, // partial (0.5)
        { hacking: 50, security: 100, affMod: 0 }, // floor-clamped (0)
        { hacking: 200, security: 230, affMod: 25 }, // affinity advantage flips a resist into a partial
        { hacking: 200, security: 150, affMod: -25 }, // affinity disadvantage lowers the chance
    ];

    for (const { hacking, security, affMod } of cases) {
        it(`hacking ${hacking} / security ${security} / affMod ${affMod}`, () => {
            const { eng, attacker, defender } = buildPair(hacking, security);
            const live = liveDebuffLandingChance(eng, new Map(), attacker, defender, affMod);
            expect(live).toBe(staticFormula(hacking, security, affMod));
        });
    }

    // A.2: base-LESS actors are self-sufficient — liveDebuffLandingChance defaults a missing
    // hacking base to 200 and a missing security base to 100 INSIDE the function (the values
    // the old static formula baked), so it is the single landing-chance producer with no need
    // for a base-presence ternary at the caller.
    const buildBaselessPair = () => {
        const eng = createStatusEngine({ selfBuffs: [], enemyDebuffs: [] });
        eng.beginRound(1);
        const mkActor = (id: string): CombatActor => ({
            id,
            side: id === 'attacker' ? 'player' : 'enemy',
            kind: id === 'attacker' ? 'attacker' : 'enemy',
            stats: {
                attack: 0,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                shieldPenetration: 0,
                defence: 0,
                hp: 1,
                speed: 100,
                // hacking/security intentionally absent → 200/100 defaults inside the fn
            },
            currentHp: 1,
            shieldPool: 0,
            charges: 0,
            chargeCount: 0,
            corrosionEntries: [],
            infernoEntries: [],
            genericDoTEntries: [],
            pendingBombs: [],
            pendingAccumulators: [],
            turnsTaken: 0,
            chargeLossImmune: false,
        });
        return { eng, attacker: mkActor('attacker'), defender: mkActor('enemy') };
    };

    it('base-less attacker + base-less defender (neutral, no buffs) → clamp(200-100)/100 = 1.0', () => {
        const { eng, attacker, defender } = buildBaselessPair();
        const live = liveDebuffLandingChance(eng, new Map(), attacker, defender, 0);
        expect(live).toBe(1.0);
    });

    it('base-less attacker with self Hacking Down −120 → clamp((200−120)−100)/100 = 0', () => {
        const eng = createStatusEngine({ selfBuffs: [], enemyDebuffs: [] });
        eng.beginRound(1);
        // A self "Hacking Down" −120 timed status folds via foldActorBuffTotals onto the
        // 200 default → effHacking 80; defender's 100 default → clamp(80-100,0,100)/100 = 0.
        const hackingDown = timedStatus('Hacking Down', { hacking: -120 });
        eng.registerAbilityStatuses([hackingDown], 'attacker');
        eng.applyTimedAbilityStatus(1, hackingDown, 'attacker');
        const mkActor = (id: string): CombatActor => ({
            id,
            side: id === 'attacker' ? 'player' : 'enemy',
            kind: id === 'attacker' ? 'attacker' : 'enemy',
            stats: {
                attack: 0,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                shieldPenetration: 0,
                defence: 0,
                hp: 1,
                speed: 100,
            },
            currentHp: 1,
            shieldPool: 0,
            charges: 0,
            chargeCount: 0,
            corrosionEntries: [],
            infernoEntries: [],
            genericDoTEntries: [],
            pendingBombs: [],
            pendingAccumulators: [],
            turnsTaken: 0,
            chargeLossImmune: false,
        });
        const live = liveDebuffLandingChance(
            eng,
            new Map(),
            mkActor('attacker'),
            mkActor('enemy'),
            0
        );
        expect(live).toBe(0);
    });

    it("a durationless self status carrying security on the DEFENDER's side lowers the landing chance", () => {
        const { eng, attacker, defender } = buildBaselessPair();
        const securityAura: RegisteredAbilityStatus = {
            payload: { buffName: 'Security Up III', stacks: 1, parsedEffects: { security: 50 } },
            side: 'self',
            sourceSlot: 'passive',
            conditions: [],
            kind: 'aura',
        };
        eng.registerAbilityStatuses([securityAura], defender.id);
        // Defaults: hacking 200 vs security 100 + 50 held → (200 - 150) / 100.
        expect(liveDebuffLandingChance(eng, new Map(), attacker, defender, 0)).toBe(0.5);
    });
});

// ---------------------------------------------------------------------------
// attackFlat additive fold — D-PR10 Task 3
// ---------------------------------------------------------------------------

describe('attackFlat additive fold — adds AFTER the percentage term', () => {
    it('effectiveStatsOf: base 1000 + 20% Attack buff + attackFlat 300 → 1500', () => {
        // Register two self-buffs: a +20% attack (parsedEffects.attack) and an
        // attackFlat:300 buff (parsedEffects.attackFlat). Both are scheduled
        // self-buffs routed through foldActorBuffTotals → effectiveStatsOf.
        const { statusEngine, selfBuffLookup, actor } = buildHarness({
            base: {
                attack: 1000,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                defence: 0,
                hp: 1,
                speed: 50,
            },
            selfBuffs: [
                { stat: 'attack', value: 20 },
                { stat: 'attackFlat', value: 300 },
            ],
        });
        const eff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
        // 1000 * 1.20 + 300 = 1500
        expect(eff.attack).toBeCloseTo(1500);
    });

    it('effectiveDamageStatsOf: base 1000 + scheduledAttackBuff 20 + abilitySelfEffects attackFlat 300 → 1500', () => {
        // Layer 1: scheduled totals carry attackBuff=20 (no flat)
        const scheduledBuffs: SelectedGameBuff[] = [
            {
                id: 'sched-atk',
                buffName: 'Attack Up',
                stacks: 1,
                parsedEffects: { attack: 20 },
                isStackable: false,
            },
        ];
        // Layer 2+3: ability self-effects carry attackFlat=300
        const abilitySelfEffects: SelectedGameBuff[] = [
            {
                id: 'abl-flat',
                buffName: 'Flat Attack Boost',
                stacks: 1,
                parsedEffects: { attackFlat: 300 },
                isStackable: false,
            },
        ];

        const modifierCtx: ConditionContext = {
            selfBuffNames: [],
            selfDebuffNames: [],
            enemyBuffNames: [],
            enemyDebuffCount: 0,
            effectiveCritRate: 0,
            adjacentAllyCount: 0,
            enemyAdjacentCount: 0,
            enemyDestroyedCount: 0,
            selfHpPct: 100,
            enemyHpPct: 100,
        };

        const base = {
            attack: 1000,
            defence: 0,
            crit: 0,
            critDamage: 0,
            hp: 1,
            security: 0,
            defensePenetration: 0,
            castPenBonus: 0,
        };

        const dmg = effectiveDamageStatsOf({
            base,
            selfNamedBuffs: [...scheduledBuffs, ...abilitySelfEffects],
            extras: calculateBuffTotals([]),
            modifierAbilities: [],
            modifierCtx,
        });
        // 1000 * (1 + 20/100) + 300 = 1000 * 1.20 + 300 = 1500
        expect(dmg.attack).toBeCloseTo(1500);
    });
});

// ---------------------------------------------------------------------------
// effectiveOutgoingStatsOf — #395's third accessor
// ---------------------------------------------------------------------------
/**
 * The arithmetic the two engine sites that throw an attack OUTSIDE the turn loop
 * (`applyCounterAttack`, `applyReactiveDamage`) depend on. `reactiveOutgoingFold.test.ts` drives
 * those two paths end-to-end; this suite pins the fold itself, including the two things an
 * end-to-end fixture cannot reach cleanly: the `attackFlat` term, and the claim that the result
 * does not depend on which SIDE the owner is on.
 */
describe('effectiveOutgoingStatsOf — the two outgoing-damage channels', () => {
    /** An actor + status engine with BOTH stores seeded for the actor.
     *
     *  ⚠️ The id must be `'attacker'`: `createStatusEngine({ selfBuffs })` schedules its self-buffs
     *  onto the DEFAULT player-side carrier, and `foldActorBuffTotals` reads them back via
     *  `snapshot(actorId).activeSelfBuffs`. Any other id leaves the SELF half of every fixture
     *  below empty — which reads exactly like the enemy half working and the self half being
     *  dropped, i.e. it silently inverts what these tests claim to measure. */
    const outgoingHarness = (opts: {
        side?: 'player' | 'enemy';
        attack: number;
        selfBuffs?: SelectedGameBuff[];
        enemyApplied?: SelectedGameBuff[];
    }) => {
        const selfBuffs = opts.selfBuffs ?? [];
        const eng = createStatusEngine({ selfBuffs, enemyDebuffs: [] });
        const selfBuffLookup = new Map<string, SelectedGameBuff[]>();
        for (const b of selfBuffs) selfBuffLookup.set(b.buffName, [b]);
        eng.beginRound(1);
        const actor = {
            id: 'attacker',
            side: opts.side ?? 'player',
            kind: 'attacker',
            stats: {
                attack: opts.attack,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                shieldPenetration: 0,
                defence: 0,
                hp: 1_000,
                speed: 100,
                hacking: 0,
                security: 0,
            },
            currentHp: 1_000,
            shieldPool: 0,
        } as unknown as CombatActor;
        // The per-victim ENEMY store, keyed by the HOLDER's id — the store the two engine sites
        // never read before #395.
        for (const b of opts.enemyApplied ?? []) {
            eng.applyTimedAbilityStatus(
                1,
                {
                    payload: {
                        buffName: b.buffName,
                        stacks: b.stacks,
                        parsedEffects: b.parsedEffects,
                    },
                    side: 'enemy',
                    sourceSlot: 'active',
                    duration: 5,
                    conditions: [],
                    kind: 'timed',
                },
                undefined,
                actor.id
            );
        }
        return { eng, selfBuffLookup, actor };
    };

    /** One named family instance. The TIER SUFFIX is load-bearing: `deriveFamilyKey` reads it, and
     *  it is what decides which side of the store boundary wins under shadowing. */
    const buff = (
        buffName: string,
        parsedEffects: SelectedGameBuff['parsedEffects']
    ): SelectedGameBuff => ({
        id: `b-${buffName}`,
        buffName,
        stacks: 1,
        parsedEffects,
        isStackable: false,
    });

    it('with neither store populated it equals the status-mode attack and a zero channel', () => {
        const { eng, selfBuffLookup, actor } = outgoingHarness({ attack: 10_000 });
        const out = effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []);
        expect(out.attack).toBeCloseTo(effectiveStatsOf(eng, selfBuffLookup, actor).attack);
        expect(out.attack).toBeCloseTo(10_000);
        expect(out.outgoingDamageBuffPct).toBe(0);
    });

    it("folds the owner's OWN outgoing total — the channel the hardcoded 0 used to drop", () => {
        const { eng, selfBuffLookup, actor } = outgoingHarness({
            attack: 10_000,
            selfBuffs: [buff('Out. Damage Up III', { outgoingDamage: 30 })],
        });
        expect(
            effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []).outgoingDamageBuffPct
        ).toBe(30);
    });

    it('folds an enemy-APPLIED Attack Down into the same additive term, not as a second factor', () => {
        const { eng, selfBuffLookup, actor } = outgoingHarness({
            attack: 10_000,
            selfBuffs: [buff('Attack Up III', { attack: 30 })],
            enemyApplied: [buff('Attack Down III', { attack: -60 })],
        });
        // ADDITIVE: 10,000 × (1 + (30 − 60)/100) = 7,000. Post-multiplying the delta instead
        // (10,000 × 1.30 × 0.40) would give 5,200 — a compounding that the turn loop does not do.
        expect(effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []).attack).toBeCloseTo(
            7_000
        );
    });

    it('keeps attackFlat OUTSIDE the percentage term', () => {
        const { eng, selfBuffLookup, actor } = outgoingHarness({
            attack: 1_000,
            selfBuffs: [buff('Combat Preparation', { attackFlat: 300 })],
            enemyApplied: [buff('Attack Down II', { attack: -50 })],
        });
        // 1,000 × (1 − 0.50) + 300 = 800. Folding the flat term inside the multiplier would
        // give (1,000 + 300) × 0.50 = 650.
        expect(effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []).attack).toBeCloseTo(
            800
        );
    });

    it('SHADOWS same-family halves across the store boundary (highest tier wins, never sums)', () => {
        const { eng, selfBuffLookup, actor } = outgoingHarness({
            attack: 10_000,
            selfBuffs: [buff('Attack Down I', { attack: -20 })],
            enemyApplied: [buff('Attack Down III', { attack: -60 })],
        });
        // -60 wins outright: 4,000. A sum (-80) gives 2,000; own-wins (-20) gives 8,000.
        expect(effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []).attack).toBeCloseTo(
            4_000
        );
    });

    it('a WEAKER enemy tier does not raise the owner past its own instance', () => {
        const { eng, selfBuffLookup, actor } = outgoingHarness({
            attack: 10_000,
            selfBuffs: [buff('Out. Damage Down III', { outgoingDamage: -60 })],
            enemyApplied: [buff('Out. Damage Down I', { outgoingDamage: -20 })],
        });
        // The owner's own III already stands; the enemy's I loses, so the channel stays at -60.
        expect(
            effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []).outgoingDamageBuffPct
        ).toBeCloseTo(-60);
    });

    it('is SIDE-AGNOSTIC: the fold never consults `actor.side`', () => {
        // Both stores are keyed by the HOLDER's id, never by its side — the same property that
        // makes `foldActorBuffTotals` team-agnostic. So the honest instrument is ONE seeded
        // harness read twice with only `actor.side` flipped: two separate harnesses would differ
        // in their engines too, and could agree for the wrong reason.
        const { eng, selfBuffLookup, actor } = outgoingHarness({
            attack: 10_000,
            selfBuffs: [buff('Out. Damage Up III', { outgoingDamage: 30 })],
            enemyApplied: [buff('Attack Down III', { attack: -60 })],
        });
        const asPlayer = effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []);
        const asEnemy = effectiveOutgoingStatsOf(
            eng,
            selfBuffLookup,
            {
                ...actor,
                side: 'enemy',
            } as unknown as CombatActor,
            [],
            []
        );
        // Non-vacuous: both stores are populated and both channels moved off their defaults, so
        // this is not 10,000 === 10,000 with a zero channel on each side.
        expect(asPlayer.attack).toBeCloseTo(4_000);
        expect(asPlayer.outgoingDamageBuffPct).toBe(30);
        expect(asEnemy.attack).toBeCloseTo(asPlayer.attack);
        expect(asEnemy.outgoingDamageBuffPct).toBe(asPlayer.outgoingDamageBuffPct);
    });
});

describe('squad-leader attack % in the status and outgoing folds (R200)', () => {
    it('adds to Attack Up III in both folds: base × 1.55, never 1.10 × 1.45', () => {
        const attackUp: SelectedGameBuff = {
            id: 'b-attack-up-3',
            buffName: 'Attack Up III',
            stacks: 1,
            parsedEffects: { attack: 45 },
            isStackable: false,
        };
        const eng = createStatusEngine({ selfBuffs: [attackUp], enemyDebuffs: [] });
        eng.beginRound(1);
        const selfBuffLookup = new Map([[attackUp.buffName, [attackUp]]]);
        const actor = {
            id: 'attacker',
            side: 'player',
            kind: 'attacker',
            stats: {
                attack: 10_000,
                crit: 0,
                critDamage: 0,
                defensePenetration: 0,
                shieldPenetration: 0,
                defence: 0,
                hp: 1_000,
                speed: 100,
                hacking: 0,
                security: 0,
            },
            currentHp: 1_000,
            shieldPool: 0,
            preFight: { ...emptyPreFightModifiers(), attackPct: 10 },
        } as unknown as CombatActor;
        expect(effectiveStatsOf(eng, selfBuffLookup, actor).attack).toBeCloseTo(15_500, 6);
        expect(effectiveOutgoingStatsOf(eng, selfBuffLookup, actor, [], []).attack).toBeCloseTo(
            15_500,
            6
        );
    });
});
