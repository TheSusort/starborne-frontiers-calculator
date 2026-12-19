import { describe, it, expect } from 'vitest';
import { calculateDamageReduction } from '../../autogear/scoring';
import { composeIncomingFactor } from '../../combat/victimDamage';
import {
    deconstructHit,
    EMPTY_DECONSTRUCTION_FORM,
    type DamageDeconstructionForm,
} from '../damageDeconstruction';

const form = (over: Partial<DamageDeconstructionForm> = {}): DamageDeconstructionForm => ({
    ...EMPTY_DECONSTRUCTION_FORM,
    shipAttack: 8000,
    skillAttackPercent: 150,
    ...over,
});

/** The hit a defender with `defence` takes, built forward from the same inputs. */
const hitAgainst = (f: DamageDeconstructionForm, defence: number): number => {
    const sum = (l: { value: number }[]) => l.reduce((s, b) => s + b.value, 0);
    let atk = f.shipAttack * (1 + sum(f.attackBuffs) / 100) * (f.skillAttackPercent / 100);
    if (f.isCrit) atk *= 1 + f.critDamagePercent / 100;
    atk *= 1 + sum(f.outgoingDamageBuffs) / 100;
    atk *= composeIncomingFactor(sum(f.enemyIncomingDamageBuffs));
    const effective =
        defence * (1 + sum(f.enemyDefenseBuffs) / 100) * (1 - f.defensePenetration / 100);
    return atk * (1 - calculateDamageReduction(effective) / 100);
};

const ok = (f: DamageDeconstructionForm) => {
    const r = deconstructHit(f);
    if (r.state !== 'ok') throw new Error(`expected ok, got ${r.state}`);
    return r;
};

describe('deconstructHit', () => {
    it('recovers the defence a hit was built from', () => {
        const f = form({
            isCrit: true,
            critDamagePercent: 150,
            defensePenetration: 20,
            attackBuffs: [{ value: 20, description: 'Attack Up' }],
            outgoingDamageBuffs: [{ value: 10, description: '' }],
            enemyDefenseBuffs: [{ value: -30, description: 'Defense Down' }],
            enemyIncomingDamageBuffs: [{ value: 15, description: 'Exposed' }],
        });
        const r = ok({ ...f, actualDamage: hitAgainst(f, 10640) });
        expect(r.enemyDefense).toBeCloseTo(10640, 0);
        expect(r.hasModifiers).toBe(true);
    });

    it('recovers the defence with no modifiers at all', () => {
        const f = form();
        const r = ok({ ...f, actualDamage: hitAgainst(f, 4000) });
        expect(r.enemyDefense).toBeCloseTo(4000, 0);
        expect(r.hasModifiers).toBe(false);
        expect(r.baseDamageReduction).toBeCloseTo(r.damageReduction, 6);
    });

    it('reports the unbuffed reduction from the recovered base defence', () => {
        const f = form({ defensePenetration: 20 });
        const r = ok({ ...f, actualDamage: hitAgainst(f, 10000) });
        expect(r.baseDamageReduction).toBeCloseTo(calculateDamageReduction(10000), 1);
        expect(r.baseDamageReduction).toBeGreaterThan(r.damageReduction);
    });

    it('builds the steps in order, ending at the undefended hit', () => {
        const f = form({
            isCrit: true,
            critDamagePercent: 150,
            attackBuffs: [{ value: 20, description: '' }],
            outgoingDamageBuffs: [{ value: 10, description: '' }],
            enemyIncomingDamageBuffs: [{ value: 15, description: '' }],
        });
        const r = ok({ ...f, actualDamage: 16850 });
        expect(r.steps.map((s) => s.key)).toEqual([
            'attack',
            'attackBuffs',
            'skill',
            'crit',
            'outgoing',
            'incoming',
        ]);
        expect(r.steps.map((s) => Math.round(s.after))).toEqual([
            8000, 9600, 14400, 36000, 39600, 45540,
        ]);
        expect(r.undefended).toBeCloseTo(45540, 6);
        expect(r.eaten).toBeCloseTo(45540 - 16850, 6);
    });

    it('marks a step whose multiplier is one as skipped', () => {
        const r = ok({ ...form(), skillAttackPercent: 100, actualDamage: 3000 });
        const skipped = r.steps.filter((s) => s.skipped).map((s) => s.key);
        expect(skipped).toEqual(['attackBuffs', 'skill', 'crit', 'outgoing', 'incoming']);
        expect(r.steps[0].skipped).toBe(false);
    });

    it('does not apply crit damage unless the hit was a crit', () => {
        const r = ok({ ...form({ critDamagePercent: 150 }), actualDamage: 3000 });
        expect(r.steps.find((s) => s.key === 'crit')?.skipped).toBe(true);
        expect(r.undefended).toBeCloseTo(12000, 6);
    });

    it('lets the incomplete-input state win over every other state', () => {
        expect(deconstructHit(form({ skillAttackPercent: 0, actualDamage: 99999 })).state).toBe(
            'incomplete'
        );
        expect(deconstructHit(form({ shipAttack: 0, actualDamage: 0 })).state).toBe('incomplete');
    });

    it('prompts for the observed hit when it is empty or zero', () => {
        const r = deconstructHit(form({ actualDamage: 0 }));
        expect(r.state).toBe('no-observed');
        if (r.state === 'no-observed') expect(r.steps).toHaveLength(6);
    });

    it('errors, with how far over, when the hit is at or above the undefended hit', () => {
        const over = deconstructHit(form({ actualDamage: 15000 }));
        expect(over.state).toBe('over');
        if (over.state === 'over') {
            expect(over.over).toBeCloseTo(3000, 6);
            expect(over.undefended).toBeCloseTo(12000, 6);
            expect(over.steps).toHaveLength(6);
        }
        expect(deconstructHit(form({ actualDamage: 12000 })).state).toBe('over');
    });

    it('rejects pen at or above 100%, which has no defence to invert', () => {
        for (const pen of [100, 120]) {
            const r = deconstructHit(form({ defensePenetration: pen, actualDamage: 5000 }));
            expect(r.state).toBe('invalid-modifiers');
            if (r.state === 'invalid-modifiers') expect(r.steps).toHaveLength(6);
        }
    });

    it('rejects a defence-buff sum at or below -100%', () => {
        for (const value of [-100, -150]) {
            const r = deconstructHit(
                form({ enemyDefenseBuffs: [{ value, description: '' }], actualDamage: 5000 })
            );
            expect(r.state).toBe('invalid-modifiers');
        }
    });

    it('still inverts, finitely, just inside the pen bound', () => {
        const r = ok(form({ defensePenetration: 99, actualDamage: 5000 }));
        expect(Number.isFinite(r.enemyDefense)).toBe(true);
    });

    it('lets the incomplete, no-observed and over states win over invalid modifiers', () => {
        const bad = { defensePenetration: 100 };
        expect(deconstructHit(form({ ...bad, shipAttack: 0, actualDamage: 5000 })).state).toBe(
            'incomplete'
        );
        expect(deconstructHit(form({ ...bad, actualDamage: 0 })).state).toBe('no-observed');
        expect(deconstructHit(form({ ...bad, actualDamage: 15000 })).state).toBe('over');
    });

    it('drops the pen card at zero pen, and names the defence buffs only when there are some', () => {
        const none = ok({ ...form(), actualDamage: 5000 });
        expect(none.solve.map((c) => c.key)).toEqual(['reduction', 'hit', 'defence']);
        expect(none.solve[2].op).not.toMatch(/Defense|buff|debuff/i);
        const pen = ok({ ...form({ defensePenetration: 20 }), actualDamage: 5000 });
        expect(pen.solve.map((c) => c.key)).toEqual(['reduction', 'hit', 'pen', 'defence']);
        const buff = ok({
            ...form({ enemyDefenseBuffs: [{ value: -30, description: '' }] }),
            actualDamage: 5000,
        });
        expect(buff.solve.map((c) => c.key)).toEqual(['reduction', 'hit', 'defence']);
        expect(buff.solve[2].op).toContain('30%');
    });

    it('chains the solve cards into the final defence', () => {
        const f = form({
            defensePenetration: 20,
            enemyDefenseBuffs: [{ value: -30, description: '' }],
        });
        const r = ok({ ...f, actualDamage: hitAgainst(f, 10640) });
        const v = Object.fromEntries(r.solve.map((c) => [c.key, c.value]));
        expect(v.pen).toBeCloseTo(v.hit / 0.8, 6);
        expect(v.defence).toBeCloseTo(v.pen / 0.7, 6);
        expect(v.defence).toBeCloseTo(r.enemyDefense, 6);
    });
});
