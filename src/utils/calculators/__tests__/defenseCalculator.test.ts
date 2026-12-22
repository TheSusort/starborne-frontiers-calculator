import { describe, it, expect } from 'vitest';
import { computeBuffedStats, defenseBuffTotals } from '../defenseCalculator';
import type { ParsedBuffEffects, SelectedGameBuff } from '../../../types/calculator';
import { calculateEffectiveHP } from '../../autogear/statResolution';

const hp = 50000;
const defence = 8000;

describe('computeBuffedStats — incoming damage composition (#673)', () => {
    const baseEHP = calculateEffectiveHP(hp, defence);

    it('a buff-only channel keeps 1 / (1 + buff)', () => {
        const r = computeBuffedStats(hp, defence, 0, {
            defenseBuff: 0,
            incomingDamageBuff: -20,
            securityBuff: 0,
        });
        expect(r.effectiveHP).toBeCloseTo(baseEHP / 0.8, 6);
    });

    it('floors the incoming factor at 0.30 instead of diverging', () => {
        // Inc. Damage Down III (-45) + 4 Warding Screen (-20) + another -20 = -85.
        const r = computeBuffedStats(hp, defence, 0, {
            defenseBuff: 0,
            incomingDamageBuff: -85,
            securityBuff: 0,
        });
        expect(r.effectiveHP).toBeCloseTo(baseEHP / 0.3, 6);
    });

    it('binds the floor on the buff x crit-reduction product', () => {
        // 0.5 * 0.4 = 0.2 -> floored to 0.30.
        const r = computeBuffedStats(
            hp,
            defence,
            0,
            { defenseBuff: 0, incomingDamageBuff: -50, securityBuff: 0 },
            60
        );
        expect(r.effectiveHP).toBeCloseTo(baseEHP / 0.3, 6);
    });

    it('applies crit reduction as a divisor with no buffs', () => {
        const r = computeBuffedStats(hp, defence, 0, undefined, 35);
        expect(r.effectiveHP).toBeCloseTo(baseEHP / 0.65, 6);
    });
});

describe('defenseBuffTotals', () => {
    const buff = (
        id: string,
        buffName: string,
        parsedEffects: ParsedBuffEffects,
        stacks = 1
    ): SelectedGameBuff => ({ id, buffName, stacks, parsedEffects, isStackable: stacks > 1 });

    it('sums different buffs, each times its stacks', () => {
        expect(
            defenseBuffTotals([
                buff('a', 'Defense Up II', { defense: 30 }),
                buff('b', 'Overload', { defense: -10 }, 2),
                buff('c', 'Inc. Damage Down I', { incomingDamage: -15 }),
                buff('d', 'Legion Discipline II', { attack: 15, security: 15 }),
            ])
        ).toEqual({ defenseBuff: 10, incomingDamageBuff: -15, securityBuff: 15 });
    });

    it('counts the same buff from two sources once', () => {
        expect(
            defenseBuffTotals([
                buff('charge', 'Legion Discipline II', { security: 15 }),
                buff('passive', 'Legion Discipline II', { security: 15 }),
            ]).securityBuff
        ).toBe(15);
    });

    it('counts only the highest tier of a family, in either order', () => {
        const low = buff('low', 'Defense Up I', { defense: 15 });
        const high = buff('high', 'Defense Up III', { defense: 45 });
        expect(defenseBuffTotals([low, high]).defenseBuff).toBe(45);
        expect(defenseBuffTotals([high, low]).defenseBuff).toBe(45);
    });
});
