import { DefenseBuffTotals, SelectedGameBuff } from '../../types/calculator';
import { calculateDamageReduction, calculateEffectiveHP } from '../autogear/scoring';
import { expectedIncomingFactor } from '../damageComposition';
import { ENEMY_CRIT_RATE } from '../../constants/simulation';
import { strongestPerFamily } from '../combat/buffTotals';
import { toSelfDefenseModifier, toSelfIncomingDamageModifier } from './dpsBuffHelpers';

/** The defensive totals of everything one ship holds, one instance per buff family
 *  (`strongestPerFamily`). Pass every source in one list: totals of separate lists do not add. */
export function defenseBuffTotals(buffs: SelectedGameBuff[]): DefenseBuffTotals {
    const held = strongestPerFamily(buffs);
    return {
        defenseBuff: toSelfDefenseModifier(held),
        incomingDamageBuff: toSelfIncomingDamageModifier(held),
        securityBuff: held.reduce((sum, b) => sum + (b.parsedEffects.security ?? 0) * b.stacks, 0),
    };
}

/**
 * `critDamageReduction` is the ship's `damageReduction` stat (crit hits only); callers that have
 * no such stat leave it at 0. The incoming buff channel and the crit reduction share ONE
 * composition, so the 70% non-defence floor binds on their product.
 */
export function computeBuffedStats(
    hp: number,
    defense: number,
    security: number,
    buffTotals?: DefenseBuffTotals,
    critDamageReduction: number = 0
): { buffedDefense: number; damageReduction: number; effectiveHP: number; buffedSecurity: number } {
    const defenseBuff = buffTotals?.defenseBuff ?? 0;
    const incomingDamageBuff = buffTotals?.incomingDamageBuff ?? 0;
    const securityBuff = buffTotals?.securityBuff ?? 0;

    const buffedDefense = defense * (1 + defenseBuff / 100);
    const damageReduction = calculateDamageReduction(buffedDefense);
    const baseEHP = calculateEffectiveHP(hp, buffedDefense);
    // negative incomingDamageBuff means less incoming damage → more effective HP
    const effectiveHP =
        baseEHP / expectedIncomingFactor(incomingDamageBuff, critDamageReduction, ENEMY_CRIT_RATE);
    const buffedSecurity = security + securityBuff;

    return { buffedDefense, damageReduction, effectiveHP, buffedSecurity };
}
