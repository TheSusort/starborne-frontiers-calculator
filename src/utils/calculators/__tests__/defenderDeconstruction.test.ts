import { describe, expect, it } from 'vitest';
import { calculateDamageReduction } from '../../autogear/statResolution';
import {
    EMPTY_DECONSTRUCTION_FORM,
    critFactor,
    deconstructHit,
    skillFactor,
    sum,
    type BuffDebuff,
} from '../damageDeconstruction';
import {
    EMPTY_DEFENDER_FORM,
    attackAtCritDamage,
    critDamageAtAttack,
    deconstructDefendedHit,
    tradeOffCurve,
    CRIT_DAMAGE_CAP,
    type DefenderDeconstructionForm,
} from '../defenderDeconstruction';

const buff = (value: number): BuffDebuff => ({ value, description: 'test' });

const TRUE = {
    attack: 18_500,
    critDamage: 175,
    skill: 240,
    attackBuffs: [buff(30), buff(-10)],
    outgoingBuffs: [buff(15)],
    incomingBuffs: [buff(20)],
    pen: 25,
    defenseBuffs: [buff(40), buff(-10)],
    defense: 9_200,
};

/** The forward chain, built from the shared factors, as the attacker would see it. */
const forwardHit = (isCrit: boolean, t = TRUE) => {
    const factor = skillFactor({
        attackBuffs: t.attackBuffs,
        skillAttackPercent: t.skill,
        outgoingDamageBuffs: t.outgoingBuffs,
        incomingDamageBuffs: t.incomingBuffs,
    });
    const undefended = t.attack * critFactor(isCrit, t.critDamage) * factor;
    const effective = t.defense * (1 + sum(t.defenseBuffs) / 100) * (1 - t.pen / 100);
    return undefended * (1 - calculateDamageReduction(effective) / 100);
};

const defenderForm = (
    over: Partial<DefenderDeconstructionForm> = {}
): DefenderDeconstructionForm => ({
    ...EMPTY_DEFENDER_FORM,
    observedHit: forwardHit(true),
    defense: TRUE.defense,
    defenseBuffs: TRUE.defenseBuffs,
    incomingDamageBuffs: TRUE.incomingBuffs,
    skillAttackPercent: TRUE.skill,
    defensePenetration: TRUE.pen,
    attackBuffs: TRUE.attackBuffs,
    outgoingDamageBuffs: TRUE.outgoingBuffs,
    ...over,
});

const ok = (r: ReturnType<typeof deconstructDefendedHit>) => {
    if (r.state !== 'ok') throw new Error(`expected ok, got ${r.state}`);
    return r;
};

describe('cross-mode round trip', () => {
    it('attacker mode recovers the defence the forward chain used', () => {
        const result = deconstructHit({
            ...EMPTY_DECONSTRUCTION_FORM,
            actualDamage: forwardHit(true),
            shipAttack: TRUE.attack,
            attackBuffs: TRUE.attackBuffs,
            skillAttackPercent: TRUE.skill,
            isCrit: true,
            critDamagePercent: TRUE.critDamage,
            defensePenetration: TRUE.pen,
            outgoingDamageBuffs: TRUE.outgoingBuffs,
            enemyDefenseBuffs: TRUE.defenseBuffs,
            enemyIncomingDamageBuffs: TRUE.incomingBuffs,
        });
        if (result.state !== 'ok') throw new Error(result.state);
        expect(result.enemyDefense / TRUE.defense).toBeCloseTo(1, 6);
    });

    it('defender mode recovers attack from a non-crit hit', () => {
        const r = ok(
            deconstructDefendedHit(
                defenderForm({ observedHit: forwardHit(false), observedIsCrit: false })
            )
        );
        expect(r.kind).toBe('non-crit');
        expect(r.attack! / TRUE.attack).toBeCloseTo(1, 6);
    });

    it('defender mode recovers attack and crit damage from two hits', () => {
        const r = ok(deconstructDefendedHit(defenderForm({ nonCritHit: forwardHit(false) })));
        expect(r.kind).toBe('two-hit');
        expect(r.attack! / TRUE.attack).toBeCloseTo(1, 6);
        expect(r.critDamage! / TRUE.critDamage).toBeCloseTo(1, 6);
        expect(r.critProduct! / (TRUE.attack * (1 + TRUE.critDamage / 100))).toBeCloseTo(1, 6);
    });

    it('defender mode recovers attack x crit multiplier from a crit alone', () => {
        const r = ok(deconstructDefendedHit(defenderForm()));
        expect(r.kind).toBe('crit-only');
        expect(r.attack).toBeUndefined();
        expect(r.critProduct! / (TRUE.attack * (1 + TRUE.critDamage / 100))).toBeCloseTo(1, 6);
    });

    it('the curve passes through the true point and the two functions invert each other', () => {
        const r = ok(deconstructDefendedHit(defenderForm()));
        const k = r.critProduct!;
        expect(critDamageAtAttack(k, TRUE.attack)).toBeCloseTo(TRUE.critDamage, 4);
        expect(attackAtCritDamage(k, TRUE.critDamage) / TRUE.attack).toBeCloseTo(1, 8);
        expect(attackAtCritDamage(k, critDamageAtAttack(k, 15_000))).toBeCloseTo(15_000, 6);
        const points = tradeOffCurve(k);
        for (const p of points) {
            expect(attackAtCritDamage(k, p.critDamage)).toBeCloseTo(p.attack, 6);
        }
    });
});

describe('two-hit crit damage', () => {
    it('does not move when defence, pen and buffs change', () => {
        const nonCrit = forwardHit(false);
        const base = ok(deconstructDefendedHit(defenderForm({ nonCritHit: nonCrit })));
        const changed = ok(
            deconstructDefendedHit(
                defenderForm({
                    nonCritHit: nonCrit,
                    defense: 3_000,
                    defensePenetration: 60,
                    defenseBuffs: [buff(-50)],
                    attackBuffs: [buff(80)],
                    outgoingDamageBuffs: [],
                    incomingDamageBuffs: [buff(-30)],
                })
            )
        );
        expect(changed.critDamage).toBeCloseTo(base.critDamage!, 10);
        expect(changed.attack).not.toBeCloseTo(base.attack!, 0);
    });
});

describe('states', () => {
    it('incomplete without a skill percentage, ahead of every other state', () => {
        expect(deconstructDefendedHit({ ...EMPTY_DEFENDER_FORM })).toEqual({ state: 'incomplete' });
        expect(
            deconstructDefendedHit(
                defenderForm({ skillAttackPercent: 0, outgoingDamageBuffs: [buff(-100)] })
            )
        ).toEqual({ state: 'incomplete' });
    });

    it('no-observed without a hit, ahead of invalid modifiers', () => {
        expect(deconstructDefendedHit(defenderForm({ observedHit: 0 }))).toEqual({
            state: 'no-observed',
        });
        expect(
            deconstructDefendedHit(
                defenderForm({ observedHit: 0, outgoingDamageBuffs: [buff(-100)] })
            )
        ).toEqual({ state: 'no-observed' });
    });

    it.each<[string, Partial<DefenderDeconstructionForm>]>([
        ['attack buffs', { attackBuffs: [buff(-60), buff(-40)] }],
        ['outgoing buffs', { outgoingDamageBuffs: [buff(-100)] }],
    ])('invalid-modifiers for %s', (_name, over) => {
        expect(deconstructDefendedHit(defenderForm(over))).toEqual({ state: 'invalid-modifiers' });
    });

    it('invalid-modifiers comes ahead of noncrit-too-big', () => {
        expect(
            deconstructDefendedHit(
                defenderForm({ nonCritHit: 1e9, outgoingDamageBuffs: [buff(-100)] })
            )
        ).toEqual({ state: 'invalid-modifiers' });
    });

    it('noncrit-too-big when the non-crit hit is not below the crit', () => {
        const hit = forwardHit(true);
        expect(deconstructDefendedHit(defenderForm({ nonCritHit: hit }))).toEqual({
            state: 'noncrit-too-big',
            observed: hit,
            nonCrit: hit,
        });
        expect(deconstructDefendedHit(defenderForm({ nonCritHit: hit + 1 })).state).toBe(
            'noncrit-too-big'
        );
    });

    it('ignores the non-crit hit when the main hit is not a crit', () => {
        const r = ok(
            deconstructDefendedHit(
                defenderForm({ observedIsCrit: false, observedHit: 1_000, nonCritHit: 5_000 })
            )
        );
        expect(r.kind).toBe('non-crit');
    });
});

describe('base attack', () => {
    it('non-crit: below base only when the solved attack is under it', () => {
        const form = defenderForm({ observedHit: forwardHit(false), observedIsCrit: false });
        expect(ok(deconstructDefendedHit(form, TRUE.attack + 1_000)).belowBaseAttack).toBe(true);
        expect(ok(deconstructDefendedHit(form, TRUE.attack - 1_000)).belowBaseAttack).toBe(false);
        expect(ok(deconstructDefendedHit(form)).belowBaseAttack).toBe(false);
        expect(ok(deconstructDefendedHit(form, 0)).belowBaseAttack).toBe(false);
    });

    it('two-hit: judged on the solved attack', () => {
        const form = defenderForm({ nonCritHit: forwardHit(false) });
        expect(ok(deconstructDefendedHit(form, TRUE.attack + 1)).belowBaseAttack).toBe(true);
        expect(ok(deconstructDefendedHit(form, TRUE.attack - 1)).belowBaseAttack).toBe(false);
    });

    it('crit-only: caps crit damage at K / base - 1', () => {
        const form = defenderForm();
        const k = ok(deconstructDefendedHit(form)).critProduct!;
        const r = ok(deconstructDefendedHit(form, 12_000));
        expect(r.belowBaseAttack).toBe(false);
        expect(r.maxCritDamage).toBeCloseTo((k / 12_000 - 1) * 100, 8);
        expect(r.maxCritDamage!).toBeGreaterThan(0);
    });

    it('crit-only: K under the base attack is below base, with no negative cap', () => {
        const form = defenderForm();
        const k = ok(deconstructDefendedHit(form)).critProduct!;
        const r = ok(deconstructDefendedHit(form, k * 2));
        expect(r.belowBaseAttack).toBe(true);
        expect(r.maxCritDamage).toBe(0);
    });

    it('crit-only without a base attack has no cap', () => {
        expect(ok(deconstructDefendedHit(defenderForm())).maxCritDamage).toBeUndefined();
    });
});

describe('zero effective defence', () => {
    const plain = (over: Partial<DefenderDeconstructionForm>) =>
        ok(
            deconstructDefendedHit({
                ...EMPTY_DEFENDER_FORM,
                observedHit: 1_000,
                observedIsCrit: false,
                defense: 3_500,
                skillAttackPercent: 100,
                ...over,
            })
        );

    it('100% pen leaves nothing to undo: the hit is the attack', () => {
        expect(plain({ defensePenetration: 100 }).attack).toBeCloseTo(1_000, 8);
        expect(plain({ defensePenetration: 150 }).effectiveDefense).toBe(0);
    });

    it('defence buffs at -100% do the same', () => {
        expect(plain({ defenseBuffs: [buff(-100)] }).attack).toBeCloseTo(1_000, 8);
    });
});

describe('crit-only damage reduction (Hardened)', () => {
    // Attack 10,000, skill 100%, defence 3,500 (50% DR), crit damage 100%, one Hardened set:
    // the non-crit lands 5,000 and the crit 10,000 × 2 × 0.95 × 0.5 = 9,500.
    const form = (over: Partial<DefenderDeconstructionForm> = {}) => ({
        ...EMPTY_DEFENDER_FORM,
        observedHit: 9_500,
        nonCritHit: 5_000,
        defense: 3_500,
        skillAttackPercent: 100,
        critDamageReduction: 5,
        ...over,
    });

    it('two hits recover the true crit damage once the crit reduction is entered', () => {
        const r = ok(deconstructDefendedHit(form()));
        expect(r.critDamage).toBeCloseTo(100, 8);
        expect(r.attack).toBeCloseTo(10_000, 8);
        expect(r.critProduct).toBeCloseTo(20_000, 8);
    });

    it('without it the ratio under-reads crit damage', () => {
        expect(ok(deconstructDefendedHit(form({ critDamageReduction: 0 }))).critDamage).toBeCloseTo(
            90,
            8
        );
    });

    it('a crit alone is divided by the crit reduction too', () => {
        expect(ok(deconstructDefendedHit(form({ nonCritHit: 0 }))).critProduct).toBeCloseTo(
            20_000,
            8
        );
    });
});

describe('tradeOffCurve', () => {
    const k = 60_000;

    it('spans K / (1 + max) to K, evenly, with the default 400% cap', () => {
        const points = tradeOffCurve(k);
        expect(points).toHaveLength(60);
        expect(points[0].attack).toBeCloseTo(k / 5, 6);
        expect(points[0].critDamage).toBeCloseTo(400, 6);
        expect(points[59].attack).toBeCloseTo(k, 6);
        expect(points[59].critDamage).toBeCloseTo(0, 6);
        const step = points[1].attack - points[0].attack;
        expect(points[30].attack - points[29].attack).toBeCloseTo(step, 6);
    });

    it('honours max and point count', () => {
        const points = tradeOffCurve(k, { maxCritDamage: 100, points: 5 });
        expect(points).toHaveLength(5);
        expect(points[0].attack).toBeCloseTo(k / 2, 6);
    });

    it('defaults its cap to CRIT_DAMAGE_CAP', () => {
        expect(tradeOffCurve(k)[0].critDamage).toBeCloseTo(CRIT_DAMAGE_CAP, 6);
    });
});

describe('solve cards', () => {
    it('ends on the crit product for crit-only and the attack otherwise', () => {
        const crit = ok(deconstructDefendedHit(defenderForm()));
        expect(crit.solve.map((c) => c.key)).toEqual([
            'defence',
            'hit',
            'reduction',
            'undefended',
            'result',
        ]);
        expect(crit.solve[4].value).toBeCloseTo(crit.critProduct!, 6);
        const two = ok(deconstructDefendedHit(defenderForm({ nonCritHit: forwardHit(false) })));
        expect(two.solve[4].value).toBeCloseTo(two.attack!, 6);
    });

    it('chains: the undefended card divided by the skill factor is the result card', () => {
        for (const form of [
            defenderForm(),
            defenderForm({ critDamageReduction: 10 }),
            defenderForm({ nonCritHit: forwardHit(false) }),
            defenderForm({ observedHit: forwardHit(false), observedIsCrit: false }),
        ]) {
            const r = ok(deconstructDefendedHit(form));
            const critDivisor = r.kind === 'crit-only' ? r.critIncomingRatio : 1;
            expect(r.solve[3].value / r.skillFactor / critDivisor / r.solve[4].value).toBeCloseTo(
                1,
                8
            );
        }
    });

    it('says so when there are no buffs or pen', () => {
        const r = ok(
            deconstructDefendedHit(defenderForm({ defenseBuffs: [], defensePenetration: 0 }))
        );
        expect(r.solve[1].op).toBe('no buffs or pen');
        expect(r.solve[1].value).toBe(TRUE.defense);
    });
});
