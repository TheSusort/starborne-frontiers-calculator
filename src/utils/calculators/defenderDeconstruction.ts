import { calculateDamageReduction } from '../autogear/statResolution';
import { composeIncomingFactor } from '../damageComposition';
import {
    formatCount,
    skillFactor as skillFactorOf,
    sum,
    type BuffDebuff,
} from './damageDeconstruction';

export interface DefenderDeconstructionForm {
    /** The main hit you took. */
    observedHit: number;
    observedIsCrit: boolean;
    /** A second hit from the same skill that did not crit. 0 = not entered. */
    nonCritHit: number;
    defense: number;
    defenseBuffs: BuffDebuff[];
    incomingDamageBuffs: BuffDebuff[];
    /** Your crit-only damage reduction, e.g. Hardened's 5% per set. Applies to crits alone. */
    critDamageReduction: number;
    skillAttackPercent: number;
    /** The attacker's assumed defence penetration. */
    defensePenetration: number;
    attackBuffs: BuffDebuff[];
    outgoingDamageBuffs: BuffDebuff[];
}

export const EMPTY_DEFENDER_FORM: DefenderDeconstructionForm = {
    observedHit: 0,
    observedIsCrit: true,
    nonCritHit: 0,
    defense: 0,
    defenseBuffs: [],
    incomingDamageBuffs: [],
    critDamageReduction: 0,
    skillAttackPercent: 0,
    defensePenetration: 0,
    attackBuffs: [],
    outgoingDamageBuffs: [],
};

export type DefenderSolveKey = 'defence' | 'hit' | 'reduction' | 'undefended' | 'result';

export interface DefenderSolveCard {
    key: DefenderSolveKey;
    label: string;
    value: number;
    /** How the card follows from the one before it. */
    op: string;
}

export type DefendedHit =
    | { state: 'incomplete' }
    | { state: 'no-observed' }
    /** Attack or outgoing buffs summing to -100% or less zero the hit: nothing to invert. */
    | { state: 'invalid-modifiers' }
    | { state: 'noncrit-too-big'; observed: number; nonCrit: number }
    | {
          state: 'ok';
          kind: 'crit-only' | 'two-hit' | 'non-crit';
          observed: number;
          /** Your defence after your buffs and the attacker's pen. */
          effectiveDefense: number;
          damageReduction: number;
          /** The main hit with no defence at all. */
          undefended: number;
          /** Everything between attack and defence except crit. */
          skillFactor: number;
          /** How much more of a crit lands than of a non-crit, from crit-only reductions alone. */
          critIncomingRatio: number;
          /** Attack × crit multiplier. Crit-only and two-hit. */
          critProduct?: number;
          /** The attacker's attack. Non-crit and two-hit. */
          attack?: number;
          /** Two-hit: the ratio of the two hits, independent of defence, pen and buffs. */
          critDamage?: number;
          /** Crit-only with a base attack: the most crit damage that keeps attack at or above it. */
          maxCritDamage?: number;
          /** A base attack was given and the attacker would have to sit under it. */
          belowBaseAttack: boolean;
          solve: DefenderSolveCard[];
      };

const trimmed = (n: number, digits = 2) => String(Number(n.toFixed(digits)));

const signed = (n: number) => `${n > 0 ? '+' : '−'} ${trimmed(Math.abs(n))}%`;

/** The crit damage % the attacker needs at a given attack to land the observed crit. */
export const critDamageAtAttack = (critProduct: number, attack: number) =>
    (critProduct / attack - 1) * 100;

/** The attack the attacker needs at a given crit damage % to land the observed crit. */
export const attackAtCritDamage = (critProduct: number, critDamage: number) =>
    critProduct / (1 + critDamage / 100);

/** The highest crit damage % the trade-off curve plots. */
export const CRIT_DAMAGE_CAP = 400;

/**
 * The attack / crit damage curve of one crit. The attack domain runs from the attack that needs
 * `maxCritDamage` up to the attack that needs none. A base attack never widens it: an ungeared
 * base sits far below any real attacker and would squash the curve into one corner.
 */
export const tradeOffCurve = (
    critProduct: number,
    opts: { maxCritDamage?: number; points?: number } = {}
): { attack: number; critDamage: number }[] => {
    const { maxCritDamage = CRIT_DAMAGE_CAP, points = 60 } = opts;
    const low = attackAtCritDamage(critProduct, maxCritDamage);
    const high = critProduct;
    const count = Math.max(2, Math.floor(points));
    return Array.from({ length: count }, (_, i) => {
        const attack = low + ((high - low) * i) / (count - 1);
        return { attack, critDamage: critDamageAtAttack(critProduct, attack) };
    });
};

/** Works a hit you took back to the attack (and crit damage) that explains it. */
export const deconstructDefendedHit = (
    form: DefenderDeconstructionForm,
    baseAttack?: number
): DefendedHit => {
    if (!(form.skillAttackPercent > 0)) return { state: 'incomplete' };

    const observed = form.observedHit;
    if (!(observed > 0)) return { state: 'no-observed' };

    const defenseBuffSum = sum(form.defenseBuffs);
    const pen = form.defensePenetration;
    // Defence is never divided by here: pen of 100% or more just leaves zero defence to undo.
    if (!(sum(form.attackBuffs) > -100) || !(sum(form.outgoingDamageBuffs) > -100)) {
        return { state: 'invalid-modifiers' };
    }

    if (form.observedIsCrit && form.nonCritHit > 0 && form.nonCritHit >= observed) {
        return { state: 'noncrit-too-big', observed, nonCrit: form.nonCritHit };
    }

    const factor = skillFactorOf(form);
    const afterBuffs = form.defense * (1 + defenseBuffSum / 100);
    const effectiveDefense = Math.max(0, afterBuffs * (1 - pen / 100));
    // Crit-only reductions compose with the incoming channel the way the combat engine does
    // (`composeIncomingFactor` with crit parts), and do NOT cancel in the two-hit ratio.
    const incomingSum = sum(form.incomingDamageBuffs);
    const critIncomingRatio =
        composeIncomingFactor(incomingSum, {
            passivePct: 0,
            separatePcts: form.critDamageReduction ? [form.critDamageReduction] : [],
        }) / composeIncomingFactor(incomingSum);
    const damageReduction = calculateDamageReduction(effectiveDefense);
    const undefendedOf = (hit: number) => hit / (1 - damageReduction / 100);
    const undefended = undefendedOf(observed);
    const undefendedNonCrit = form.nonCritHit > 0 ? undefendedOf(form.nonCritHit) : undefined;

    const twoHit = form.observedIsCrit && form.nonCritHit > 0;
    const kind = !form.observedIsCrit ? 'non-crit' : twoHit ? 'two-hit' : 'crit-only';
    const hasBase = baseAttack !== undefined && baseAttack > 0;

    let critProduct: number | undefined;
    let attack: number | undefined;
    let critDamage: number | undefined;
    let maxCritDamage: number | undefined;
    let belowBaseAttack = false;

    if (kind === 'non-crit') {
        attack = undefended / factor;
    } else if (kind === 'two-hit') {
        critProduct = undefended / factor / critIncomingRatio;
        attack = (undefendedNonCrit ?? 0) / factor;
        critDamage = (observed / critIncomingRatio / form.nonCritHit - 1) * 100;
    } else {
        critProduct = undefended / factor / critIncomingRatio;
    }

    if (hasBase) {
        if (attack !== undefined) belowBaseAttack = attack < baseAttack;
        else if (critProduct !== undefined) {
            belowBaseAttack = critProduct < baseAttack;
            maxCritDamage = Math.max(0, critDamageAtAttack(critProduct, baseAttack));
        }
    }

    const hasBuffs = defenseBuffSum !== 0;
    const hasPen = pen > 0;
    const hitOp =
        hasBuffs || hasPen
            ? [
                  hasBuffs ? `${signed(defenseBuffSum)} defence buffs` : '',
                  hasPen ? `− ${trimmed(pen)}% pen` : '',
              ]
                  .filter(Boolean)
                  .join(', ')
            : 'no buffs or pen';
    const resultIsProduct = critProduct !== undefined && attack === undefined;
    // Two hits: attack comes from the non-crit, so the chain walks the non-crit hit.
    const chainHit = kind === 'two-hit' ? form.nonCritHit : observed;
    const chainUndefended = kind === 'two-hit' ? (undefendedNonCrit ?? 0) : undefended;

    const solve: DefenderSolveCard[] = [
        { key: 'defence', label: 'Your defence', value: form.defense, op: 'what you entered' },
        { key: 'hit', label: 'Defence they hit', value: effectiveDefense, op: hitOp },
        {
            key: 'reduction',
            label: 'Damage reduction',
            value: damageReduction,
            op: 'from the defence curve',
        },
        {
            key: 'undefended',
            label: kind === 'two-hit' ? 'Their undefended non-crit' : 'Their undefended hit',
            value: chainUndefended,
            op: `${formatCount(chainHit)} ÷ (1 − ${trimmed(damageReduction)}%)`,
        },
        {
            key: 'result',
            label: resultIsProduct ? 'Attack × crit multiplier' : 'Attacker attack',
            value: (resultIsProduct ? critProduct : attack) ?? 0,
            op:
                resultIsProduct && critIncomingRatio !== 1
                    ? `÷ ${trimmed(factor, 4)} skill, buffs and modifiers, ÷ ${trimmed(critIncomingRatio, 4)} crit reduction`
                    : `÷ ${trimmed(factor, 4)} skill, buffs and modifiers`,
        },
    ];

    return {
        state: 'ok',
        kind,
        observed,
        effectiveDefense,
        damageReduction,
        undefended,
        skillFactor: factor,
        critIncomingRatio,
        critProduct,
        attack,
        critDamage,
        maxCritDamage,
        belowBaseAttack,
        solve,
    };
};
