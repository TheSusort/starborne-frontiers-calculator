import { dotFlagsOf } from '../dotFlags';
import { Ability, ShipSkills, Skill } from '../../types/abilities';
import { DoTApplicationConfig, DoTType, SecondaryDamage } from '../../types/calculator';
import { dotStackCount } from '../combat/state';
import {
    ConditionContext,
    conditionsMet,
    scaledBonus,
    anyOfGroupIndices,
} from './evaluateConditions';

/** Folded passive-modifier deltas, in the same units as the DPS buff totals (percentage points). */
export interface ModifierTotals {
    attack: number;
    crit: number;
    critDamage: number;
    outgoingDamage: number;
    /** Sum of every `outgoingDamageSeparate` modifier, percentage points. It joins the Out. Damage
     *  sum; read the channel's doc (`ModifierChannel`) for why it is kept apart until then. */
    outgoingDamageSeparate: number;
    dotDamage: number;
    detonationDamage: number;
    bombSplashDamage: number;
    defence: number;
    defensePenetration: number;
    hp: number;
}

/**
 * Sum the values of all active `modifier` abilities into stat buckets. A modifier is
 * "active" when its conditions are met for the given context. Channels map to buckets
 * 1:1 except `defense` → `defence` (spelling). `outgoingHeal` and `incomingDamage`
 * have no DPS bucket and are ignored. Returns all-zero totals when nothing applies.
 */
export function modifierTotalsFromAbilities(
    abilities: Ability[],
    ctx: ConditionContext
): ModifierTotals {
    const totals: ModifierTotals = {
        attack: 0,
        crit: 0,
        critDamage: 0,
        outgoingDamage: 0,
        outgoingDamageSeparate: 0,
        dotDamage: 0,
        detonationDamage: 0,
        bombSplashDamage: 0,
        defence: 0,
        defensePenetration: 0,
        hp: 0,
    };
    for (const ability of abilities) {
        if (ability.type !== 'modifier' || ability.config.type !== 'modifier') continue;
        // Bare scaling-source conditions scale, never gate (see gateConditions). For
        // parser-emitted pure-scaling modifiers (value 0) this is outcome-identical
        // (gate-off vs 0+0); it matters for editor-built flat-value + scaling modifiers,
        // where the flat part applies unconditionally.
        if (!conditionsMet(gateConditions(ability), ctx)) continue;
        // `isMultiplicative` is intentionally ignored: these deltas are summed into the
        // same additive-percentage buff totals as the buff path (calculateBuffTotals).
        // Additive: flat config value + per-condition scaled bonus (capped). A pure
        // scaling modifier (e.g. "7.5% defPen per buff, up to 45%") has value 0 and a
        // scaling rule; a flat modifier has no scaling.
        const { channel } = ability.config;
        const amount = ability.config.value + (ability.scaling ? scaledBonus(ability, ctx) : 0);
        switch (channel) {
            case 'attack':
                totals.attack += amount;
                break;
            case 'crit':
                totals.crit += amount;
                break;
            case 'critDamage':
                totals.critDamage += amount;
                break;
            case 'outgoingDamage':
                totals.outgoingDamage += amount;
                break;
            case 'outgoingDamageSeparate':
                totals.outgoingDamageSeparate += amount;
                break;
            case 'dotDamage':
                totals.dotDamage += amount;
                break;
            case 'detonationDamage':
                totals.detonationDamage += amount;
                break;
            case 'bombSplashDamage':
                totals.bombSplashDamage += amount;
                break;
            case 'defense':
                totals.defence += amount;
                break;
            case 'defensePenetration':
                totals.defensePenetration += amount;
                break;
            case 'hp':
                totals.hp += amount;
                break;
            // 'outgoingHeal' | 'incomingDamage' have no DPS bucket — ignore.
        }
    }
    return totals;
}

/**
 * Sub-project I, PR I4b — split `dotDamage`-channel modifier abilities into (a) abilities
 * whose gate is a name-specific enemy-status condition (Wildfire's "when an enemy has
 * Scorching Radiation… for every N% crit power" bonus) and (b) everything else. Layer 2 (I1)
 * name-gates a `dotDamage` modifier the same way it gates any other channel — via a GATE
 * condition (`gateConditions`, post scaling-index strip so the paired `self-crit-power`
 * scaling condition never disqualifies it) whose subject is `enemy-debuff`/`enemy-buff` AND
 * carries a `buffName`.
 *
 * WHY THE SPLIT: `modifierTotalsFromAbilities` folds every dotDamage-channel ability against
 * ONE ctx (today, the cast-time primary target's `modifierCtx`) — correct for an
 * UNCONDITIONAL dotDamage source (Decimation set gear) but wrong for a per-victim-gated one
 * (Wildfire), whose gate must be re-evaluated per TICK against the ticking victim's OWN
 * live status (see `PlayerRoundCtx.victimGatedDotDamage` / `tickDoTs` in engine.ts). Callers
 * feed `unconditional` into the normal `effectiveDamageStatsOf` fold (baking `outgoingDotPct` as
 * before) and stash `conditional` + the cast-time ctx for later per-victim resolution.
 * Empty `conditional` (the overwhelming common case — every non-Wildfire-shaped ship) is a
 * byte-identical no-op: `unconditional` is the full original list.
 */
export function partitionDotDamageAbilities(abilities: Ability[]): {
    unconditional: Ability[];
    conditional: Ability[];
} {
    const unconditional: Ability[] = [];
    const conditional: Ability[] = [];
    for (const ability of abilities) {
        const isNameGatedDotDamage =
            ability.type === 'modifier' &&
            ability.config.type === 'modifier' &&
            ability.config.channel === 'dotDamage' &&
            gateConditions(ability).some(
                (c) => (c.subject === 'enemy-debuff' || c.subject === 'enemy-buff') && !!c.buffName
            );
        (isNameGatedDotDamage ? conditional : unconditional).push(ability);
    }
    return { unconditional, conditional };
}

/** The skill in the slot matching the round's action, or undefined if absent. */
export function selectFiringSkill(
    shipSkills: ShipSkills,
    action: 'active' | 'charged'
): Skill | undefined {
    return shipSkills.slots.find((s) => s.slot === action);
}

/**
 * Damage inputs for a firing skill: the first `damage` ability's multiplier and
 * hit count (default 1), plus the ability itself for conditional scaling. When
 * there is no damage ability, contributes nothing (multiplier 0, hits 1).
 */
export function damageInputsFromSkill(skill: Skill | undefined): {
    multiplier: number;
    hits: number;
    scalingAbility?: Ability;
    noCrit: boolean;
} {
    const damage = skill?.abilities.find((a) => a.type === 'damage');
    if (!damage || damage.config.type !== 'damage') {
        return { multiplier: 0, hits: 1, scalingAbility: undefined, noCrit: false };
    }
    return {
        multiplier: damage.config.multiplier,
        hits: damage.config.hits ?? 1,
        scalingAbility: damage,
        noCrit: damage.config.noCrit ?? false,
    };
}

/**
 * Does this ship bank charges and have something to spend them on?
 *
 * THE single derivation of `hasChargedSkill`, which gates the entire charge cadence
 * (`advanceChargeCadence` no-ops when it is false). It must be asked identically on all three
 * actor paths — player focus, walked `team`, and enemy — because the same ship can occupy any
 * of them and its kit does not change with placement.
 *
 * "Something to spend them on" is ANY ability in the charged slot, not specifically a damage
 * one: a charged skill that only heals, shields, buffs or cleanses is a real charged skill and
 * banks charges like any other. The enemy path used to additionally require a damage ability
 * with `multiplier > 0` — a holdover from when enemies were damage-only stat blocks — which
 * silently disabled the charge cadence for every support enemy in the corpus.
 *
 * `shipSkills` is undefined for a manually-entered flat stat card, which has no charged slot
 * and therefore no charged skill.
 */
export function hasUsableChargedSkill(
    shipSkills: ShipSkills | undefined,
    chargeCount: number
): boolean {
    if (!shipSkills || chargeCount < 1) return false;
    return (selectFiringSkill(shipSkills, 'charged')?.abilities.length ?? 0) > 0;
}

/** First `additional-damage` ability mapped to a SecondaryDamage, or undefined. */
export function secondaryFromSkill(skill: Skill | undefined): SecondaryDamage | undefined {
    const additional = skill?.abilities.find((a) => a.type === 'additional-damage');
    if (!additional || additional.config.type !== 'additional-damage') return undefined;
    return { stat: additional.config.stat, pct: additional.config.pct };
}

/** All `dot` abilities mapped to DoT application entries. */
export function dotsFromSkill(skill: Skill | undefined): DoTApplicationConfig {
    if (!skill) return [];
    const config: DoTApplicationConfig = [];
    for (const ability of skill.abilities) {
        if (ability.type !== 'dot' || ability.config.type !== 'dot') continue;
        config.push({
            id: ability.id,
            type: ability.config.dotType,
            tier: ability.config.tier,
            stacks: ability.config.stacks,
            duration: ability.config.duration,
            ...dotFlagsOf(ability.config),
            ...(ability.target === 'adjacent-enemies' ||
            ability.target === 'target-and-adjacent-enemies'
                ? { splashTarget: ability.target }
                : {}),
        });
    }
    return config;
}

/** Cast-time `charge` abilities on the skill. Reactive charge grants (start-of-round,
 *  on-enemy-destroyed, etc.) are partitioned out of castSkills — mirroring
 *  controlAbilitiesFromSkill so the cast path never double-fires them. */
export function chargeAbilitiesFromSkill(skill: Skill | undefined): Ability[] {
    return skill?.abilities.filter((a) => a.type === 'charge' && a.trigger === 'on-cast') ?? [];
}

/** Cast-time `control` abilities on the skill (e.g. Defiant's charged Stasis inflict). The control
 *  effect itself is simulated via the parallel named-status path (Overload excepted); the cast path
 *  additionally emits `control-applied` so reactions fire. Filters to `trigger === 'on-cast'`
 *  (mirrors extraActionsFromSkill) so a reactive or annotation-only control ability can't
 *  over-emit `control-applied` from the cast path. */
export function controlAbilitiesFromSkill(skill: Skill | undefined): Ability[] {
    return skill?.abilities.filter((a) => a.type === 'control' && a.trigger === 'on-cast') ?? [];
}

/** `detonate-dot` abilities on the skill, as {dotType, powerPct} pairs. SP-E: dotType widened to
 *  the full DoTType (generic never appears here — no skill config produces a generic detonation —
 *  but the underlying Ability config carries DoTType, so this collection must accept it too). */
export function detonationsFromSkill(
    skill: Skill | undefined
): { dotType: DoTType; powerPct: number }[] {
    if (!skill) return [];
    const out: { dotType: DoTType; powerPct: number }[] = [];
    for (const ability of skill.abilities) {
        if (ability.config.type === 'detonate-dot') {
            out.push({ dotType: ability.config.dotType, powerPct: ability.config.powerPct });
        }
    }
    return out;
}

/**
 * The conditions that act as GATES for an ability: all of them EXCEPT a bare
 * scaling-source condition — the one at `scaling.conditionIndex` with no explicit
 * `countComparator`. That condition exists to SCALE the bonus (scaledBonus reads
 * its raw count); the base effect fires regardless. Meiying: "dealing 190% damage,
 * and when attacking a Supporter, it additionally deals 90%" — the 190% hits
 * everyone, only the +90% is Supporter-gated. A scaling condition WITH a
 * countComparator (e.g. "if the enemy has 3+ debuffs…") is deliberately both
 * scaler and gate (the count-threshold invariant: comparator gates, raw count
 * scales). When the scaling source is one member of an anyOf OR-group (Rikra's
 * "to enemies affected by Taunt OR Provoke"), the WHOLE group is stripped from the gate
 * so the base damage still fires unconditionally — the group only scales the bonus.
 * A lone scaling condition is its own singleton group → filters just that one index,
 * identical to the previous behavior for every existing single-condition scaling.
 *
 * Exported so a reachability census can ask the question the GATE asks. Counting
 * `ability.conditions` instead is a structural proxy for a different question: it counts every
 * conditioned damage ability, and almost all of them are scalers that never drop (Gallant's
 * "115%, increased to 135% against Defenders"). `gatedDamageStasisReach.corpus.test.ts` holds
 * the census both predicates disagree about.
 */
export function gateConditions(ability: Ability): Ability['conditions'] {
    const idx = ability.scaling?.conditionIndex;
    if (idx == null) return ability.conditions;
    const scalingCond = ability.conditions[idx];
    if (!scalingCond || scalingCond.countComparator != null) return ability.conditions;
    const groupIdxs = new Set(anyOfGroupIndices(ability.conditions, idx));
    return ability.conditions.filter((_, i) => !groupIdxs.has(i));
}

/**
 * Hard condition gate for the firing skill's payload abilities, walked in ARRAY
 * ORDER (the parser emits in skill-text order — the game's execution order).
 * An ability whose GATE conditions fail contributes nothing this round (dropped
 * from the returned skill); a bare scaling-source condition only scales, never
 * gates (see gateConditions). A kept `dot` ability raises an enemy-debuff
 * overlay by its stacks (`dotStackCount`) so LATER abilities in the same cast see
 * them — "Inflicts 2 stacks of Corrosion. Deals 90% +30% per debuff" resolves like
 * the game. `ctxFor` records each ability's positional context so
 * scaling (scaledBonus) uses the counts as of that ability's position.
 *
 * Covers the firing-skill payload path only; modifier and extend-dot abilities
 * keep their own firing+passive gating. Buff/debuff abilities gate dynamically in
 * the combat engine (src/utils/combat/engine.ts + abilityStatusGating.ts) — timed
 * at application, auras per-round — not statically at conversion.
 *
 * `resolveGate` lets the caller decide an ability's gate itself — the combat engine's reading of a
 * self gain's gate over the enemies its cast strikes. It returns the context the gate passes under
 * (which `ctxFor` then records, so a count read off the gate's first condition — a charge gain's
 * scale — reads the enemy that qualified), `null` when the gate fails, or `undefined` to leave the
 * ability to the default rule: its gate against its positional context.
 */
export function gateFiringAbilities(
    skill: Skill | undefined,
    baseCtx: ConditionContext,
    resolveGate?: (
        ability: Ability,
        gate: Ability['conditions'],
        ctx: ConditionContext
    ) => ConditionContext | null | undefined
): { gatedSkill: Skill | undefined; ctxFor: Map<string, ConditionContext> } {
    const ctxFor = new Map<string, ConditionContext>();
    if (!skill) return { gatedSkill: undefined, ctxFor };
    let overlay = 0;
    const kept: Ability[] = [];
    for (const ability of skill.abilities) {
        // SP-4d: `enemyDebuffCount` is optional now — an absent reading means no opposing victim
        // exists this round, and the overlay (this cast's own earlier DoT applications) must not
        // manufacture a defined count out of that absence. `undefined + overlay` would be `NaN`,
        // which happens to be comparator-safe too (every comparator is false against it, same as
        // `undefined`), but staying `undefined` keeps the representation honest and matches every
        // other absent-subject arm in this rung.
        const ctx =
            overlay > 0 && baseCtx.enemyDebuffCount !== undefined
                ? { ...baseCtx, enemyDebuffCount: baseCtx.enemyDebuffCount + overlay }
                : baseCtx;
        ctxFor.set(ability.id, ctx);
        const gate = gateConditions(ability);
        const resolved = resolveGate?.(ability, gate, ctx);
        if (resolved === null) continue;
        if (resolved !== undefined) ctxFor.set(ability.id, resolved);
        else if (!conditionsMet(gate, ctx)) continue;
        kept.push(ability);
        if (ability.config.type === 'dot') overlay += dotStackCount([ability.config]);
    }
    return { gatedSkill: { ...skill, abilities: kept }, ctxFor };
}

/** An extra-action grant collected from a (pre-gated) skill. The engine re-inserts
 *  the recipients (the granting actor by default, see `recipients`) into the round's
 *  remaining turn queue once per descriptor, enforcing oncePerRound per granter per round. */
export interface ExtraActionGrant {
    abilityId: string;
    oncePerRound: boolean;
    /** "end of round" grant (Harvester): drains after the normal speed pool. */
    endOfRound: boolean;
    /** A chainable grant (see the `extra-action` config's `chains`). */
    chains?: boolean;
    /** Who takes the turn (see the `extra-action` config's `recipients`). Absent = the granter. */
    recipients?: 'self' | 'other-allies';
}

/** `extra-action` abilities on the skill that fire on cast. Conditions are already
 *  hard-gated by gateFiringAbilities (failing entries were dropped); non-on-cast
 *  triggers (annotation-only seams: on-kill/ally-destroyed texts are disqualified at
 *  parse time, but a manually-configured one must not fire on cast) are skipped. */
export function extraActionsFromSkill(skill: Skill | undefined): ExtraActionGrant[] {
    if (!skill) return [];
    const out: ExtraActionGrant[] = [];
    for (const ability of skill.abilities) {
        if (ability.config.type !== 'extra-action') continue;
        if (ability.trigger !== 'on-cast') continue;
        out.push({
            abilityId: ability.id,
            oncePerRound: ability.config.oncePerRound,
            endOfRound: ability.config.endOfRound ?? false,
            ...(ability.config.chains ? { chains: true } : {}),
            ...(ability.config.recipients === 'other-allies'
                ? { recipients: 'other-allies' as const }
                : {}),
        });
    }
    return out;
}

/** The bounty-add ids the skill's on-cast `summon` abilities re-arm, in ability order. */
export function summonsFromSkill(skill: Skill | undefined): string[] {
    if (!skill) return [];
    return skill.abilities.flatMap((ability) =>
        ability.config.type === 'summon' && ability.trigger === 'on-cast'
            ? [ability.config.addId]
            : []
    );
}

/** The bounty-add ids the skill's on-cast `revive-ally` abilities re-arm, in ability order. */
export function revivesFromSkill(skill: Skill | undefined): string[] {
    if (!skill) return [];
    return skill.abilities.flatMap((ability) =>
        ability.config.type === 'revive-ally' && ability.trigger === 'on-cast'
            ? [ability.config.addId]
            : []
    );
}

/** `accumulate-detonate` abilities on the skill, as {turns, pct} pairs (e.g. Echoing Burst). */
export function accumulatorsFromSkill(skill: Skill | undefined): { turns: number; pct: number }[] {
    if (!skill) return [];
    const out: { turns: number; pct: number }[] = [];
    for (const ability of skill.abilities) {
        if (ability.config.type === 'accumulate-detonate') {
            out.push({ turns: ability.config.turns, pct: ability.config.pct });
        }
    }
    return out;
}
