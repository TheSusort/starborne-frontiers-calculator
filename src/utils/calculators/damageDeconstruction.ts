import { calculateDamageReduction } from '../autogear/scoring';
import { defenseForDamageReduction } from '../autogear/statResolution';
import { composeIncomingFactor } from '../combat/victimDamage';

export interface BuffDebuff {
    value: number;
    description: string;
}

export interface DamageDeconstructionForm {
    actualDamage: number;
    shipAttack: number;
    attackBuffs: BuffDebuff[];
    skillAttackPercent: number;
    isCrit: boolean;
    critDamagePercent: number;
    defensePenetration: number;
    outgoingDamageBuffs: BuffDebuff[];
    enemyDefenseBuffs: BuffDebuff[];
    enemyIncomingDamageBuffs: BuffDebuff[];
}

export const EMPTY_DECONSTRUCTION_FORM: DamageDeconstructionForm = {
    actualDamage: 0,
    shipAttack: 0,
    attackBuffs: [],
    skillAttackPercent: 0,
    isCrit: false,
    critDamagePercent: 0,
    defensePenetration: 0,
    outgoingDamageBuffs: [],
    enemyDefenseBuffs: [],
    enemyIncomingDamageBuffs: [],
};

export type HitStepKey = 'attack' | 'attackBuffs' | 'skill' | 'crit' | 'outgoing' | 'incoming';

export interface HitStep {
    key: HitStepKey;
    label: string;
    /** What this step multiplies by (1 for the starting attack). */
    factor: number;
    /** The hit after this step. */
    after: number;
    /** A multiplier of exactly 1 changes nothing. The starting attack is never skipped. */
    skipped: boolean;
}

export type SolveKey = 'reduction' | 'hit' | 'pen' | 'defence';

export interface SolveCard {
    key: SolveKey;
    label: string;
    value: number;
    /** How the card follows from the one before it. */
    op: string;
}

interface Chain {
    steps: HitStep[];
    /** The hit with no defence at all. */
    undefended: number;
}

export type Deconstruction =
    | { state: 'incomplete' }
    | ({ state: 'no-observed' } & Chain)
    | ({ state: 'over'; observed: number; over: number } & Chain)
    /** Pen of 100% or more, or defence buffs summing to -100% or less, leave nothing to invert. */
    | ({ state: 'invalid-modifiers' } & Chain)
    | ({
          state: 'ok';
          observed: number;
          /** How much of the undefended hit defence removed. */
          eaten: number;
          damageReduction: number;
          /** The reduction the estimated base defence gives alone, without pen or buffs. */
          baseDamageReduction: number;
          enemyDefense: number;
          /** Pen or a defence buff is in play, so the unbuffed reduction differs. */
          hasModifiers: boolean;
          solve: SolveCard[];
      } & Chain);

export const sum = (list: readonly BuffDebuff[]) => list.reduce((s, b) => s + b.value, 0);

/** The multipliers of the forward chain. Both deconstruction modes read them from here. */
export const attackBuffFactor = (attackBuffSum: number) => 1 + attackBuffSum / 100;
export const skillPercentFactor = (skillAttackPercent: number) => skillAttackPercent / 100;
export const critFactor = (isCrit: boolean, critDamagePercent: number) =>
    isCrit ? 1 + critDamagePercent / 100 : 1;
export const outgoingFactor = (outgoingSum: number) => 1 + outgoingSum / 100;
export const incomingFactor = (incomingSum: number) => composeIncomingFactor(incomingSum);

export interface SkillFactorInputs {
    attackBuffs: readonly BuffDebuff[];
    skillAttackPercent: number;
    outgoingDamageBuffs: readonly BuffDebuff[];
    incomingDamageBuffs: readonly BuffDebuff[];
}

/** Everything between attack and the defence step except crit. */
export const skillFactor = (inputs: SkillFactorInputs): number =>
    attackBuffFactor(sum(inputs.attackBuffs)) *
    skillPercentFactor(inputs.skillAttackPercent) *
    outgoingFactor(sum(inputs.outgoingDamageBuffs)) *
    incomingFactor(sum(inputs.incomingDamageBuffs));

const trimmed = (n: number, digits = 2) => String(Number(n.toFixed(digits)));

export const formatCount = (n: number): string =>
    Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '-';

/** Works a hit seen in battle back to the defence that explains it. */
export const deconstructHit = (form: DamageDeconstructionForm): Deconstruction => {
    const attackBuffSum = sum(form.attackBuffs);
    const outgoingSum = sum(form.outgoingDamageBuffs);
    const defenseBuffSum = sum(form.enemyDefenseBuffs);

    const factors: [HitStepKey, string, number][] = [
        ['attackBuffs', 'Attack buffs', attackBuffFactor(attackBuffSum)],
        ['skill', 'Skill', skillPercentFactor(form.skillAttackPercent)],
        ['crit', 'Crit', critFactor(form.isCrit, form.critDamagePercent)],
        ['outgoing', 'Outgoing damage', outgoingFactor(outgoingSum)],
        ['incoming', 'Enemy incoming', incomingFactor(sum(form.enemyIncomingDamageBuffs))],
    ];
    let running = form.shipAttack;
    const steps: HitStep[] = [
        { key: 'attack', label: 'Attack', factor: 1, after: running, skipped: false },
    ];
    for (const [key, label, factor] of factors) {
        running *= factor;
        steps.push({ key, label, factor, after: running, skipped: factor === 1 });
    }
    const undefended = running;

    if (!Number.isFinite(undefended) || undefended <= 0) return { state: 'incomplete' };

    const observed = form.actualDamage;
    const chain = { steps, undefended };
    if (!(observed > 0)) return { state: 'no-observed', ...chain };
    if (observed >= undefended) {
        return { state: 'over', observed, over: observed - undefended, ...chain };
    }

    // Inverting divides by both of these; at or below zero there is no defence to recover.
    const penDivisor = 1 - form.defensePenetration / 100;
    const buffDivisor = 1 + defenseBuffSum / 100;
    if (!(penDivisor > 0) || !(buffDivisor > 0)) return { state: 'invalid-modifiers', ...chain };

    const damageReduction = (1 - observed / undefended) * 100;
    const effectiveDefense = defenseForDamageReduction(damageReduction);
    const beforePen = effectiveDefense / penDivisor;
    const baseDefense = beforePen / buffDivisor;

    const hasPen = form.defensePenetration > 0;
    const solve: SolveCard[] = [
        {
            key: 'reduction',
            label: 'Damage reduction',
            value: damageReduction,
            op: `1 − ${formatCount(observed)} ÷ ${formatCount(undefended)}`,
        },
        {
            key: 'hit',
            label: 'Defence you hit',
            value: effectiveDefense,
            op: 'from the defence curve',
        },
    ];
    if (hasPen) {
        solve.push({
            key: 'pen',
            label: 'Before your pen',
            value: beforePen,
            op: `÷ (1 − ${trimmed(form.defensePenetration)}%)`,
        });
    }
    solve.push({
        key: 'defence',
        label: 'Their defence',
        value: baseDefense,
        op:
            defenseBuffSum !== 0
                ? `÷ (1 ${defenseBuffSum > 0 ? '+' : '−'} ${trimmed(Math.abs(defenseBuffSum))}%) defence buffs`
                : 'nothing to remove',
    });

    return {
        state: 'ok',
        observed,
        eaten: undefended - observed,
        damageReduction,
        baseDamageReduction: calculateDamageReduction(baseDefense),
        enemyDefense: baseDefense,
        hasModifiers: hasPen || defenseBuffSum !== 0,
        solve,
        ...chain,
    };
};
