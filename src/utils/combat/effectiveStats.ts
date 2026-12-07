import { Ability, ShipSkills } from '../../types/abilities';
import { buildRoundContext } from '../abilities/roundContext';
import { SelectedGameBuff } from '../../types/calculator';
import {
    modifierTotalsFromAbilities,
    partitionDotDamageAbilities,
} from '../abilities/applyAbilities';
import type { ConditionContext } from '../abilities/evaluateConditions';
import { toSimBuffs, toDotAndPenModifiers } from '../calculators/dpsBuffHelpers';
import { affinityScaledHacking } from '../calculators/affinityUtils';
import { StatusEngine } from './statusEngine';
import { AppliedDotStats, CombatActor } from './state';
import {
    calculateBuffTotals,
    strongestPerFamily,
    flatDefence,
    payloadToSelectedBuff,
    shadowedDelta,
    shadowedOutgoingDelta,
    FOLD_SHADOW_CHANNELS,
    OUTGOING_CHANNELS,
} from './buffTotals';
import {
    opposingDefencePctOf,
    selfAuraBuffs,
    selfBuffNamesForOwners,
    victimOwnEnemyFamilies,
} from './triggers';

// ---------------------------------------------------------------------------
// This module exposes TWO effective-stat accessors with deliberately different
// fold semantics — pick by consumer:
//
//   • effectiveStatsOf  (STATUS mode) — folds TWO layers (scheduled self-buffs +
//     timed ability statuses) straight from the StatusEngine. Used by the
//     speed/turn-order path. `hp` is base pass-through; `crit` is left UNCAPPED
//     (the consumer applies the affinity cap).
//
//   • effectiveDamageStatsOf  (DAMAGE mode) — folds FOUR layers (the two above +
//     gated active auras + the firing-skill modifier channel) given RESOLVED
//     ingredients, because aura-gating/timed-application has side effects that
//     must stay in the turn loop (it cannot re-resolve them here). `hp` is base
//     pass-through here too; `crit` is still UNCAPPED (consumer caps it).
//
// Max HP is static for the whole fight in BOTH modes (owner ruling D, #658): `hpBuff` is
// summed into the totals but never applied to `hp`. `maxHpStaticTripwire.test.ts` is the
// census proving no status, modifier or gear effect produces an HP-stat change.
//
// Both share the arithmetic in calculateBuffTotals (buffTotals.ts). The
// hacking/security fold pipeline lives here too — see `liveDebuffLandingChance`.
// ---------------------------------------------------------------------------

export interface EffectiveStats {
    attack: number;
    defence: number;
    /** crit + critBuff, BEFORE the affinity cap (cappedCrit stays at the consumer — it needs
     *  affinity context the snapshot doesn't carry). */
    crit: number;
    critDamage: number;
    /** Base only — defensePenetration BUFFS fold via toDotAndPenModifiers, NOT through
     *  foldActorBuffTotals, so a consumer must add the pen-buff term separately. */
    defensePenetration: number;
    /** Base max HP — static for the fight (see the module header); `hpBuff` is not applied. */
    hp: number;
    speed: number;
    hacking: number; // base + hackingBuff (flat-additive)
    security: number; // base + securityBuff (flat-additive)
}

/**
 * The SELF-sourced buff lists `foldActorBuffTotals` folds into its totals: the scheduled
 * self-buffs (expanded through `selfBuffLookup`), the timed `'self'` ability statuses and, only
 * when `includeAuras` is set, the aura/accumulating `'self'` statuses (`selfAuraBuffs`).
 *
 * WHY IT IS ITS OWN FUNCTION. A cross-store shadowing consumer must compare an enemy-applied
 * family against THE VERY LIST the totals were built from — `shadowedDelta` subtracts the self
 * contribution when the enemy tier wins, so a list that merely resembles the folded one removes a
 * term the totals never held. Sharing the construction makes that impossible to get wrong; two
 * hand-kept copies would drift the first time either source gains a layer. The fold and the
 * shadowing comparison both read `allSelfSourced`, which is reduced by `strongestPerFamily`.
 */
function selfSourcedBuffs(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actorId: string,
    includeAuras = false
): {
    scheduledSelfBuffs: SelectedGameBuff[];
    timedEffects: SelectedGameBuff[];
    auraEffects: SelectedGameBuff[];
} {
    const scheduledSelfBuffs = statusEngine.snapshot(actorId).activeSelfBuffs.flatMap((ab) => {
        const bufs = selfBuffLookup.get(ab.buffName) ?? [];
        return ab.stacks !== undefined
            ? ab.stacks > 0
                ? bufs.map((b) => ({ ...b, stacks: ab.stacks! }))
                : []
            : bufs;
    });
    const timedEffects = statusEngine
        .timedAbilityStatuses('self', actorId)
        .map((s) => payloadToSelectedBuff(s.payload));
    const auraEffects = includeAuras ? selfAuraBuffs(statusEngine, actorId) : [];
    return { scheduledSelfBuffs, timedEffects, auraEffects };
}

/** Every list `selfSourcedBuffs` returned, in one array reduced to one instance per named family
 *  (`strongestPerFamily`) — the self side a shadowing comparison must be handed (see
 *  `foldActorBuffTotals`). */
const allSelfSourced = (lists: ReturnType<typeof selfSourcedBuffs>): SelectedGameBuff[] =>
    strongestPerFamily([...lists.scheduledSelfBuffs, ...lists.timedEffects, ...lists.auraEffects]);

/**
 * The Reflect percentage `actorId` holds from a Reflect status (Reflect I/II/III), read from the
 * same self-sourced lists the buff fold reads, auras included. One family, so the strongest tier
 * stands alone (`strongestPerFamily`). 0 when it holds none.
 */
export function heldReflectPct(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actorId: string
): number {
    const held = allSelfSourced(selfSourcedBuffs(statusEngine, selfBuffLookup, actorId, true));
    return held.reduce((max, b) => Math.max(max, b.parsedEffects.reflectPct ?? 0), 0);
}

/**
 * Sum an actor's live self-buff totals from the same two sources foldSpeedBuffPct uses
 * (scheduled self-buffs + timed ability statuses, via `selfSourcedBuffs`). Generalizes
 * foldSpeedBuffPct to the full calculateBuffTotals shape.
 *
 * `includeAuras` adds the third self channel — aura and accumulating statuses at the NEUTRAL ctx
 * (`selfAuraBuffs`). `effectiveOutgoingStatsOf` sets it because an attack thrown outside the turn
 * loop has no cast to gate those statuses against (the turn loop folds them itself for damage);
 * `liveDebuffLandingChance` sets it because no other fold feeds hacking or security to the roll.
 */
export function foldActorBuffTotals(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actorId: string,
    opts: { includeAuras?: boolean } = {}
): ReturnType<typeof calculateBuffTotals> {
    const lists = selfSourcedBuffs(statusEngine, selfBuffLookup, actorId, opts.includeAuras);
    const self = allSelfSourced(lists);
    const own = calculateBuffTotals(toSimBuffs(self));
    // #398 — THIRD SOURCE: this actor's OWN per-victim ENEMY store, i.e. the debuffs the opposing
    // side applied TO it. Without it, `Crit Rate Down`, `Crit Power Down`, `Speed Down`,
    // `Hacking Down` and `Security Down` land in that store, display, tick down and change
    // NOTHING, because the other two sources here are both self-sided.
    //
    // FIVE CHANNELS ONLY (`FOLD_SHADOW_CHANNELS`), and the narrowness is the whole safety
    // argument: those five are the ones that had NO enemy-store reader anywhere. Every other
    // channel already has one (`victimOwnEnemyFamilies` on the outgoing pair,
    // `toEnemyModifiers` on defense/incomingDamage, `victimOwnEnemyHealModifiers` on the heal
    // pair), so projecting any of them here would DOUBLE-COUNT — and
    // `effectiveStatsOf(...).attack`/`.defence` are read all over engine.ts, where a
    // silent doubling would be near-impossible to attribute.
    //
    // SHADOWED, NOT SUMMED. The locked rule is highest tier wins per named family REGARDLESS of
    // which side applied it, so an enemy `Speed Down II` (-50) meeting the actor's own
    // `Speed Down I` (-20) resolves to -50 — not -70, and not -20.
    //
    // THE SELF LIST MUST BE WHAT THIS FOLD CONSUMED, or `shadowedDelta`'s subtraction removes a
    // contribution the totals never held. `self` is the exact list folded above.
    //
    // Team-agnostic for free: the enemy store is keyed by victim id regardless of side, so this
    // reads a player-inflicted debuff on an enemy ship identically. Both side arms are pinned in
    // `enemyAppliedStatChannels.test.ts`.
    const { delta: enemyDelta } = shadowedDelta(
        victimOwnEnemyFamilies(statusEngine, actorId, FOLD_SHADOW_CHANNELS),
        self,
        FOLD_SHADOW_CHANNELS
    );
    return {
        ...own,
        critBuff: own.critBuff + (enemyDelta.crit ?? 0),
        critDamageBuff: own.critDamageBuff + (enemyDelta.critDamage ?? 0),
        speedBuff: own.speedBuff + (enemyDelta.speed ?? 0),
        hackingBuff: own.hackingBuff + (enemyDelta.hacking ?? 0),
        securityBuff: own.securityBuff + (enemyDelta.security ?? 0),
    };
}

export function effectiveStatsOf(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actor: CombatActor
): EffectiveStats {
    const t = foldActorBuffTotals(statusEngine, selfBuffLookup, actor.id);
    const s = actor.stats;
    const security = (s.security ?? 0) + t.securityBuff;
    return {
        // base × (1 + (attack buffs + squad-leader attack %)/100) + attackFlatBuff (R200).
        attack:
            s.attack * (1 + (t.attackBuff + (actor.preFight?.attackPct ?? 0)) / 100) +
            t.attackFlatBuff,
        defence: s.defence * (1 + t.defenceBuff / 100) + flatDefence(t, security),
        crit: s.crit + t.critBuff,
        critDamage: s.critDamage + t.critDamageBuff,
        defensePenetration: s.defensePenetration,
        hp: s.hp,
        speed: s.speed * (1 + t.speedBuff / 100),
        hacking: (s.hacking ?? 0) + t.hackingBuff,
        security,
    };
}

/**
 * An actor's live defence STAT, read at call time: base x (1 + every self-sourced percentage
 * defence buff, all three self channels, + an opponent-applied Defense Down) + flat defence.
 * Owner ruling: Defense Down lowers the defence stat, so everything computed from the holder's
 * defence drops with it, whichever side applied it. The opponent's term (`opposingDefencePctOf`)
 * joins the same percentage term, as the turn loop's `extras.defenceBuff += delta.defense` does.
 *
 * FOR readers of the holder's defence as a value: a "highest Defense" selector, the logged stat
 * sheet, a reactive repair's defence basis, a Protection protector's chunk mitigation.
 *
 * NOT FOR a hit's mitigation on its direct victim: `victimIncomingModifiers` (engine.ts) already
 * folds the victim's enemy store into `defenceModifierPct`, so reading this there counts the
 * debuff twice. NOT FOR the turn loop, which folds the delta itself. `effectiveStatsOf` leaves
 * the enemy store out for that reason (`foldActorBuffTotals`).
 *
 * Aura and accumulating self statuses are read at the NEUTRAL ctx (`selfAuraBuffs`), as
 * `effectiveOutgoingStatsOf` reads them. `standingDefencePct` is the ship's standing passive
 * "+N% defense" (engine.ts `standingDefencePctOf`, the same term a hit's mitigation adds); it
 * joins the same percentage term.
 */
export function liveOwnDefenceOf(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actor: CombatActor,
    standingDefencePct: number
): number {
    const t = foldActorBuffTotals(statusEngine, selfBuffLookup, actor.id, { includeAuras: true });
    // The exact list the fold above consumed, so the shadowing subtracts only what it holds.
    const self = allSelfSourced(selfSourcedBuffs(statusEngine, selfBuffLookup, actor.id, true));
    const pct =
        t.defenceBuff + opposingDefencePctOf(statusEngine, actor.id, self) + standingDefencePct;
    const s = actor.stats;
    return s.defence * (1 + pct / 100) + flatDefence(t, (s.security ?? 0) + t.securityBuff);
}

/**
 * An actor's live attack STAT, read at call time: the attack an out-of-turn hit carries
 * (`effectiveOutgoingStatsOf`). FOR every reader of a ship's attack as a value outside its own
 * cast: highest-attack targeting, an attack comparison (Giant Slayer), an attack-sized reactive
 * repair, shield or bomb, the stat sheet. NOT FOR the turn loop, which folds the delta itself.
 */
export function liveOwnAttackOf(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actor: CombatActor,
    standingAttackModifiers: readonly Ability[]
): number {
    return effectiveOutgoingStatsOf(
        statusEngine,
        selfBuffLookup,
        actor,
        [],
        standingAttackModifiers
    ).attack;
}

/** A ship's figures at the moment it inflicts a DoT or Bomb, frozen on the stack for its whole
 *  duration (owner ruling 2026-12-06). */
export interface InflictionStats extends AppliedDotStats {
    detonationDamageModifier: number;
    splashModifier: number;
}

/** One provenance of DoT-channel modifiers for `liveInflictionStatsOf`: the applier itself, or
 *  one ally whose "all allies" aura reaches it. `sourceCritPower` is that source's live crit
 *  power: a victim-gated `dotDamage` bonus scales by its SOURCE's crit power (Wildfire's team
 *  aura), never the recipient's. */
export interface DotModifierSource {
    abilities: readonly Ability[];
    sourceCritPower: number;
}

/**
 * An actor's live `InflictionStats`, for a DoT or Bomb it inflicts outside its own cast (a Burner
 * proc on a counter, Ruiner's Bomb on an enemy repair). The same folds the turn loop's
 * `effectiveDamageStatsOf` makes for these channels: the named self statuses (all three self
 * channels, strongest per family) plus every source's modifiers (`standingDotModifiersOf` for the
 * applier, the allies' aura modifiers; each already filtered for turn-blocked owners) gated at
 * `outOfTurnModifierCtx`. Attack is `liveOwnAttackOf`.
 *
 * Victim-gated `dotDamage` modifiers (Wildfire) leave the fold and become `victimGatedDotDamage`
 * entries, one per source, re-gated against the ticking victim at each tick (`victimDotMult`,
 * engine.ts). `incomingDotPct` is the victim-side Inc. DoT Damage Up the applier baked at its last
 * cast: it is not the applier's own stat.
 */
export function liveInflictionStatsOf(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actor: CombatActor,
    standingAttackModifiers: readonly Ability[],
    dotModifierSources: readonly DotModifierSource[],
    incomingDotPct: number
): InflictionStats {
    const named = toDotAndPenModifiers(
        allSelfSourced(selfSourcedBuffs(statusEngine, selfBuffLookup, actor.id, true))
    );
    const ctx = outOfTurnModifierCtx(statusEngine, actor);
    const split = dotModifierSources.map((src) => ({
        src,
        parts: partitionDotDamageAbilities([...src.abilities]),
    }));
    const mod = modifierTotalsFromAbilities(
        split.flatMap((e) => e.parts.unconditional),
        ctx
    );
    // `enemyDebuffNames: []` opts the entry into name matching; the tick swaps in the victim's.
    const victimGatedDotDamage = split
        .filter((e) => e.parts.conditional.length > 0)
        .map((e) => ({
            abilities: e.parts.conditional,
            ctx: { ...ctx, enemyDebuffNames: [], selfCritPower: e.src.sourceCritPower },
        }));
    return {
        effectiveAttack: liveOwnAttackOf(
            statusEngine,
            selfBuffLookup,
            actor,
            standingAttackModifiers
        ),
        outgoingDotPct: named.dotDamageModifier + mod.dotDamage,
        incomingDotPct,
        ...(victimGatedDotDamage.length > 0 ? { victimGatedDotDamage } : {}),
        detonationDamageModifier: named.detonationDamageModifier + mod.detonationDamage,
        splashModifier: mod.bombSplashDamage,
    };
}

/** The ship's PASSIVE-slot modifiers on the DoT, detonation and bomb-splash channels, victim-gated
 *  `dotDamage` included (`liveInflictionStatsOf` splits it out). Equipment (Decimation) rides this
 *  slot. */
export function standingDotModifiersOf(skills: ShipSkills | undefined): Ability[] {
    const passive = (skills?.slots.find((sl) => sl.slot === 'passive')?.abilities ?? []).filter(
        (a) =>
            a.type === 'modifier' &&
            a.config.type === 'modifier' &&
            (a.config.channel === 'dotDamage' ||
                a.config.channel === 'detonationDamage' ||
                a.config.channel === 'bombSplashDamage')
    );
    return passive;
}

/** The ship's PASSIVE-slot self modifiers on the `attack` channel: the standing part of the turn
 *  loop's layer 4 (`effectiveDamageStatsOf`'s `modifierAbilities`). Firing-slot modifiers belong
 *  to their own cast. `standingAttackModifierCorpus.test.ts` pins the shipped kits that carry one. */
export function standingAttackModifiersOf(skills: ShipSkills | undefined): Ability[] {
    return (skills?.slots.find((sl) => sl.slot === 'passive')?.abilities ?? []).filter(
        (a) =>
            a.type === 'modifier' &&
            a.target === 'self' &&
            a.config.type === 'modifier' &&
            a.config.channel === 'attack'
    );
}

/** The gate ctx for a modifier read outside the turn loop: no cast, no victim, nothing landed;
 *  only the owner's live HP, shield state and own status names are real. */
function outOfTurnModifierCtx(statusEngine: StatusEngine, actor: CombatActor): ConditionContext {
    return buildRoundContext({
        selfHpPct: actor.stats.hp > 0 ? (100 * actor.currentHp) / actor.stats.hp : 100,
        selfBuffNames: selfBuffNamesForOwners(statusEngine, [actor.id]),
        landedEnemyDebuffCount: 0,
        corrosionStacks: 0,
        infernoStacks: 0,
        bombStacks: 0,
        effectiveCritRate: 0,
        noOpposingVictim: true,
        selfShielded: actor.shieldPool > 0,
        selfShieldFull: actor.stats.hp > 0 && actor.shieldPool >= actor.stats.hp,
    });
}

/** What an attack THROWN OUTSIDE THE TURN LOOP needs from its owner. */
export interface EffectiveOutgoingStats {
    /** Effective attack — base × (1 + attackBuff%) + attackFlat, with the shadowed enemy-applied
     *  `Attack Down` delta and the standing passive `attack` modifiers folded into the same
     *  additive percentage term the turn loop uses. */
    attack: number;
    /** The `outgoingDamage` channel in percentage points: the owner's OWN self-sourced total PLUS
     *  the shadowed enemy-applied `Out. Damage Down` delta. Feeds `victimHitDamageParts`'
     *  `outgoingDamageBuffPct` directly. */
    outgoingDamageBuffPct: number;
    /** base crit + critBuff (enemy `Crit Rate Down` shadowed in), UNCAPPED — the consumer applies
     *  the affinity cap against its victim. */
    crit: number;
    /** base crit power + critDamageBuff (enemy `Crit Power Down` shadowed in). */
    critDamage: number;
    /** base defence penetration + every self-sourced penetration buff (Core Charge's +1% per
     *  stack), i.e. the effective penetration a hit carries. */
    defensePenetration: number;
    /** The squad-leader outgoing bonus (R199), the one direct-hit factor that multiplies OUTSIDE
     *  the Out. Damage buff sum, as the cast path's `outgoingSeparateFactor` (playerTurn.ts). 1
     *  when it does not apply. */
    outgoingSeparateFactor: number;
}

/**
 * #395 — DAMAGE-mode outgoing stats for an attack thrown OUTSIDE the turn loop: a counter-attack
 * and a reactive proc (`applyCounterAttack` / `applyReactiveDamage` in engine.ts). It is the ONE
 * owner-side read those hits take — attack, outgoing channel, crit, crit power and penetration
 * all come from the same three self lists; the separate outgoing factor comes from the owner's
 * `preFight` and its `separateModifiers`.
 *
 * THREE self channels, not the status-mode two: scheduled, timed AND the aura/accumulating
 * statuses (`selfAuraBuffs`), because the cast path folds all three (`abilitySelfEffects`) and a
 * retaliation must carry what the owner's own cast carries — Centurion's Core Charge stacks are
 * accumulating. The aura channel is read at the NEUTRAL ctx (a reactive hit has no cast to gate
 * against), the same approximation `victimSelfBuffs` documents.
 *
 * WHY A THIRD ACCESSOR. Those two paths cannot use `effectiveDamageStatsOf`: that one wants
 * RESOLVED ingredients the turn loop owns (gated auras, the firing skill's modifier channel,
 * `scheduledTotals`), and a reactive hit has no cast of its own to resolve them from. So they used
 * `effectiveStatsOf` (STATUS mode) — which folds only self-sourced layers and exposes no outgoing
 * channel at all — plus a hardcoded `outgoingDamageBuffPct: 0`. Two things were therefore missing
 * from every retaliation and every proc:
 *
 *   • the enemy-APPLIED half of both channels (#389's fix, which landed only on the centralised
 *     applied-damage path). An enemy's `Attack Down III` on the owner lands in the owner's
 *     per-victim ENEMY store, which `foldActorBuffTotals` does not read on these two channels;
 *   • the owner's OWN `Out. Damage Up`, dropped outright by the hardcoded 0 — so Grif's team-wide
 *     `Out. Damage Up III` reached an ally's ordinary attacks but not its retaliation, while
 *     `Attack Up III` from the same cast reached both.
 *
 * THE TWO ARE ONE FIX, not two. `shadowedDelta` enforces highest-tier-wins by SUBTRACTING the
 * owner's own same-family contribution when the enemy tier wins, which is sound only if that
 * contribution is in the total. It always was on `attack`; on `outgoingDamage` the total was 0, so
 * shadowing there would have removed a term that was never added.
 *
 * NOT FOR THE TURN LOOP. `runPlayerTurn` folds the same delta itself, into the `extras` it hands
 * `effectiveDamageStatsOf` (see its `enemyAppliedDelta` block); calling this there
 * would double-count. Every other reader of a ship's attack as a value reads `liveOwnAttackOf`,
 * which delegates here: Attack Down lowers the attack stat whichever side applied it (owner ruling
 * 2026-12-06), as Defense Down lowers defence (`liveOwnDefenceOf`).
 *
 * Team-agnostic for free, for the same reason `foldActorBuffTotals` is: the per-victim enemy store
 * is keyed by the holder's id regardless of side, and both call sites run for a player or an enemy
 * owner identically. The store axis and the side axis are independent — see
 * `enemyStoreChannelCoverage.test.ts`.
 */
export function effectiveOutgoingStatsOf(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actor: CombatActor,
    /** The owner's own `outgoingDamageSeparate` modifiers (`separateOutgoingModifiersOf`). */
    separateModifiers: readonly Ability[],
    /** The owner's standing passive `attack` modifiers (`standingAttackModifiersOf`), already
     *  filtered for a turn-blocked owner. They join the attack percentage term, as the turn loop's
     *  layer 4 does, gated at `outOfTurnModifierCtx`. */
    standingAttackModifiers: readonly Ability[]
): EffectiveOutgoingStats {
    const t = foldActorBuffTotals(statusEngine, selfBuffLookup, actor.id, { includeAuras: true });
    const selfLists = allSelfSourced(
        selfSourcedBuffs(statusEngine, selfBuffLookup, actor.id, true)
    );
    // The self list is EXACTLY what `foldActorBuffTotals` summed above, so `shadowedDelta`'s
    // subtraction can only ever remove a contribution the totals actually hold.
    const { attackPct, outgoingDamagePct } = shadowedOutgoingDelta(
        victimOwnEnemyFamilies(statusEngine, actor.id, OUTGOING_CHANNELS),
        selfLists
    );
    const s = actor.stats;
    return {
        // Same shape as `effectiveStatsOf.attack`, with the delta added to the SAME additive
        // percentage term — mirroring the turn loop's `extras.attackBuff += delta.attack` rather
        // than post-multiplying, which would compound instead of adding.
        attack:
            s.attack *
                (1 +
                    (t.attackBuff +
                        attackPct +
                        (actor.preFight?.attackPct ?? 0) +
                        standingAttackPct(statusEngine, standingAttackModifiers, actor)) /
                        100) +
            t.attackFlatBuff,
        // Arcane Siege joins the sum, gated on the owner's LIVE shield pool (`ModifierChannel`).
        outgoingDamageBuffPct:
            t.outgoingDamageBuff +
            outgoingDamagePct +
            separateOutgoingPct(statusEngine, separateModifiers, actor),
        crit: s.crit + t.critBuff,
        critDamage: s.critDamage + t.critDamageBuff,
        defensePenetration:
            s.defensePenetration + toDotAndPenModifiers(selfLists).defensePenetrationBuff,
        outgoingSeparateFactor: 1 + (actor.preFight?.outgoingDamage ?? 0) / 100,
    };
}

/** The owner's PASSIVE-slot self modifiers on the `outgoingDamageSeparate` channel — where
 *  `buildShipAbilitiesWithEquipment` puts implant abilities (Arcane Siege). Only this channel:
 *  `effectiveOutgoingStatsOf` also folds the standing `attack` modifiers (`standingAttackModifiersOf`) and no other modifier channel. A reactive proc also reads the
 *  ship's own passive `outgoingDamage` modifiers — see `reactiveOutgoingModifiersOf`. */
export function separateOutgoingModifiersOf(skills: ShipSkills | undefined): Ability[] {
    return (skills?.slots.find((sl) => sl.slot === 'passive')?.abilities ?? []).filter(
        (a) =>
            a.type === 'modifier' &&
            a.target === 'self' &&
            a.config.type === 'modifier' &&
            a.config.channel === 'outgoingDamageSeparate'
    );
}

/** The sum of `standingAttackModifiers`, percentage points, at `outOfTurnModifierCtx`. */
function standingAttackPct(
    statusEngine: StatusEngine,
    standingAttackModifiers: readonly Ability[],
    actor: CombatActor
): number {
    if (standingAttackModifiers.length === 0) return 0;
    return modifierTotalsFromAbilities(
        [...standingAttackModifiers],
        outOfTurnModifierCtx(statusEngine, actor)
    ).attack;
}

/** The sum of `separateModifiers`, percentage points, at `outOfTurnModifierCtx` — a hit thrown
 *  outside the turn loop has no cast to gate against, and Arcane Siege's only condition is
 *  `self-shield`. `reactiveSeparateOutgoingSubjects.test.ts` fails over the corpus the day an
 *  `outgoingDamageSeparate` modifier gates on another subject. */
function separateOutgoingPct(
    statusEngine: StatusEngine,
    separateModifiers: readonly Ability[],
    actor: CombatActor
): number {
    if (separateModifiers.length === 0) return 0;
    return modifierTotalsFromAbilities(
        [...separateModifiers],
        outOfTurnModifierCtx(statusEngine, actor)
    ).outgoingDamageSeparate;
}

/** True for an actor whose debuffs land whatever the affinity matchup (`alwaysLandsDebuffs`,
 *  owner ruling 2026-11-11: infinite Hacking beats affinity). An `apply` debuff's
 *  affinity-disadvantage resist asks this before resisting. Purges, duration extension, buff
 *  steals and charge manipulation keep their affinity gate (purge: owner ruling 2026-12-05). */
export const landsDespiteAffinity = (
    actor: { alwaysLandsDebuffs?: boolean } | undefined
): boolean => actor?.alwaysLandsDebuffs === true;

/**
 * Live debuff-LANDING chance (0..1) for one acting actor against one target, recomputed
 * from current effective stats. Mirrors the dpsSimulator setup formula exactly,
 * but live + with the affinity modifier applied IN the engine:
 *
 *   effHacking = affinityScaledHacking(hacking + hackingBuff, affinityModifier)
 *   effSec     = security + securityBuff        // NO affinity on security
 *   chance     = clamp(effHacking - effSec, 0, 100) / 100
 *
 * This is the SINGLE landing-chance producer: self-sufficient for base-less
 * actors. A missing hacking base defaults to 200 and a missing security base to 100 — the same
 * defaults `dpsSimulator` applies (`input.hacking ?? 200` / `input.enemySecurity ?? 100`) — so no
 * caller needs a base-presence ternary. The fold is reproduced directly via foldActorBuffTotals
 * (NOT effectiveStatsOf, which coerces a missing base to 0 for ALL its readers), so a base-PRESENT
 * actor resolves to base + hackingBuff.
 *
 * Affinity is applied ONCE here, so callers must pass the RAW matchup modifier
 * (`computeAffinityModifiers().damageModifier` — one number covering the damage AND hacking
 * clauses, see its doc), never a pre-baked landing scalar.
 *
 * An `alwaysLandsDebuffs` attacker ("infinite Hacking") lands at 1 against anyone. Its `apply`
 * debuffs also ignore the affinity matchup; that arm reads the flag at its own decision sites
 * (`landsDespiteAffinity`).
 */
export function liveDebuffLandingChance(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    attacker: CombatActor,
    defender: CombatActor,
    affinityModifier: number
): number {
    if (attacker.alwaysLandsDebuffs === true) return 1;
    // Durationless held statuses count too (`includeAuras`): a banked stack of Enrage Hacking III
    // (Eelun Naphula) is flat hacking the roll must see.
    const atk = foldActorBuffTotals(statusEngine, selfBuffLookup, attacker.id, {
        includeAuras: true,
    });
    const def = foldActorBuffTotals(statusEngine, selfBuffLookup, defender.id, {
        includeAuras: true,
    });
    /* eslint-disable no-restricted-syntax -- base hacking/security fed into the fold: the live buff totals are added on the next lines */
    const baseHacking = attacker.stats.hacking ?? 200;
    const baseSecurity = defender.stats.security ?? 100;
    /* eslint-enable no-restricted-syntax */
    const effHacking = affinityScaledHacking(baseHacking + atk.hackingBuff, affinityModifier);
    const effSec = baseSecurity + def.securityBuff;
    return Math.min(100, Math.max(0, effHacking - effSec)) / 100;
}

export interface EffectiveDamageStats {
    attack: number;
    defence: number;
    /** crit + critBuffTotal, UNCAPPED. The consumer applies the affinity cap (cappedCrit). */
    crit: number;
    critDamage: number;
    /** Base max HP — static for the fight (see the module header); `hpBuff` is not applied. */
    hp: number;
    /** base + securityBuff, FLAT-additive and with NO affinity applied — the same fold
     *  `liveDebuffLandingChance` uses for `effSec`, so the caster's security means one thing
     *  everywhere. Exposed for the 'security' secondary-damage basis (#361, Prophet's
     *  "damage equal to 50x its security"). */
    security: number;
    /** base pen + castPenBonus + modifier pen + pen from scheduled and ability self-buffs. */
    effectivePen: number;
    /** Self Out. DoT from scheduled and ability self-buffs plus `mod.dotDamage`: the ctx's `outgoingDotPct`. */
    selfDotDamageModifier: number;
    /** mod.detonationDamage (stat-modifier abilities) + dotPen.detonationDamageModifier
     *  ("Out. Detonation Damage Up" scheduled and ability self-buffs) — outgoing detonation-burst multiplier delta
     *  (percentage points). */
    detonationDamageModifier: number;
    /** mod.bombSplashDamage — outgoing bomb-splash multiplier delta (percentage points). */
    bombSplashModifier: number;
    /** Full summed buff totals (named layers, extras and layer 4) — exposes outgoingDamage/heal channels for the turn loop. */
    totals: ReturnType<typeof calculateBuffTotals>;
}

/**
 * Damage-mode effective stats: folds the layers the damage path uses, given resolved
 * ingredients (the turn loop owns gating/application and side effects).
 *   layers 1+2+3 = selfNamedBuffs (scheduled self-buffs + timed and gated ability statuses),
 *     reduced to one instance per named family — highest tier wins; only DoTs and bombs stack
 *     (#667, `strongestPerFamily`)
 *   extras = non-named additive terms (squad-leader `preFight` attack % and heal channels,
 *     enemy-applied shadowing delta)
 *   layer 4 = modifierAbilities gated by modifierCtx
 */
export function effectiveDamageStatsOf(args: {
    base: {
        attack: number;
        defence: number;
        crit: number;
        critDamage: number;
        hp: number;
        /** 0 when the actor carries no security base — a base-less actor deals no
         *  security-scaled damage. Deliberately NOT the landing-roll default of 100, which is a
         *  defender-side convention for the hacking-vs-security comparison, not a damage basis. */
        security: number;
        defensePenetration: number;
        /** Per-cast penetration bonus (Charged Overdrive II). Never a standing stat: the caller
         *  passes it for the one cast it applies to. */
        castPenBonus: number;
    };
    /** Every NAMED own-side status this cast folds: scheduled self-buffs and ability statuses
     *  together. Reduced with `strongestPerFamily` inside, so a family held twice counts once.
     *  Defence penetration, DoT-damage and detonation-damage modifiers are read from the same
     *  reduced list. */
    selfNamedBuffs: SelectedGameBuff[];
    /** Non-named additive terms, in totals shape: the squad-leader `preFight` baseline and the
     *  enemy-applied shadowing delta. Never a named family, so never reduced. */
    extras: ReturnType<typeof calculateBuffTotals>;
    modifierAbilities: Ability[];
    modifierCtx: ConditionContext;
}): EffectiveDamageStats {
    const { base, selfNamedBuffs, extras, modifierAbilities, modifierCtx } = args;
    const named = strongestPerFamily(selfNamedBuffs);
    const own = calculateBuffTotals(toSimBuffs(named));
    const mod = modifierTotalsFromAbilities(modifierAbilities, modifierCtx);
    const dotPen = toDotAndPenModifiers(named);

    const totals: ReturnType<typeof calculateBuffTotals> = {
        attackBuff: own.attackBuff + extras.attackBuff + mod.attack,
        critBuff: own.critBuff + extras.critBuff + mod.crit,
        critDamageBuff: own.critDamageBuff + extras.critDamageBuff + mod.critDamage,
        outgoingDamageBuff:
            own.outgoingDamageBuff +
            extras.outgoingDamageBuff +
            mod.outgoingDamage +
            mod.outgoingDamageSeparate,
        defenceBuff: own.defenceBuff + extras.defenceBuff + mod.defence,
        hpBuff: own.hpBuff + extras.hpBuff + mod.hp,
        outgoingHealBuff: own.outgoingHealBuff + extras.outgoingHealBuff,
        incomingHealBuff: own.incomingHealBuff + extras.incomingHealBuff,
        speedBuff: own.speedBuff + extras.speedBuff,
        hackingBuff: own.hackingBuff + extras.hackingBuff,
        securityBuff: own.securityBuff + extras.securityBuff,
        attackFlatBuff: own.attackFlatBuff + extras.attackFlatBuff,
        defenceFlatBuff: own.defenceFlatBuff + extras.defenceFlatBuff,
        defencePerSecurityBuff: own.defencePerSecurityBuff + extras.defencePerSecurityBuff,
    };
    const security = base.security + totals.securityBuff;

    return {
        attack: base.attack * (1 + totals.attackBuff / 100) + totals.attackFlatBuff, // base × (1+%) + attackFlatBuff (absolute units)
        defence: base.defence * (1 + totals.defenceBuff / 100) + flatDefence(totals, security),
        crit: base.crit + totals.critBuff,
        critDamage: base.critDamage + totals.critDamageBuff,
        hp: base.hp,
        security,
        effectivePen:
            base.defensePenetration +
            base.castPenBonus +
            mod.defensePenetration +
            dotPen.defensePenetrationBuff,
        selfDotDamageModifier: dotPen.dotDamageModifier + mod.dotDamage,
        detonationDamageModifier: mod.detonationDamage + dotPen.detonationDamageModifier,
        bombSplashModifier: mod.bombSplashDamage,
        totals,
    };
}

/** Whether a reactive proc can answer `cond` for its owner's passive damage modifiers: the
 *  engine supplies each reading live at the hit (`reactivePassiveOutgoingPct`) — the
 *  destroyed-enemy count, the VICTIM's debuff names for a name-gated `enemy-debuff`
 *  ("to enemies afflicted with Inferno"), and the VICTIM's role class for `enemy-type`
 *  ("100% more direct damage to Defenders"). A modifier gated on anything else is left out, never
 *  folded against a guessed reading.
 *
 *  `enemy-type` is folded for every ship with such a passive modifier, including a gear or implant
 *  damage proc of a ship whose refit passive reads "deals 30% more damage when hitting a
 *  defender" (Zeolite): that passive applies to its reactive procs (owner ruling 2026-11-16).
 *  `reactiveOutgoingModifierSubjects.test.ts` censuses only ships whose KIT holds a reactive
 *  damage ability, so it does not enumerate equipment procs; `zeoliteDefenderProc.test.ts` pins
 *  that case. */
export function reactiveHitAnswers(cond: Ability['conditions'][number]): boolean {
    return (
        cond.subject === 'enemy-destroyed' ||
        cond.subject === 'enemy-type' ||
        (cond.subject === 'enemy-debuff' && cond.buffName !== undefined)
    );
}

/** `reactiveHitAnswers` plus the owner's own status names and buff count (`self-buff`,
 *  `self-debuff`), which the engine reads live at the hit for `reactiveCritPenModifiersOf`. */
export function reactiveCritPenAnswers(cond: Ability['conditions'][number]): boolean {
    return (
        reactiveHitAnswers(cond) || cond.subject === 'self-buff' || cond.subject === 'self-debuff'
    );
}

/**
 * The ship's OWN passive-slot self modifiers on the crit, crit-power and defence-penetration
 * channels that a counter and a reactive damage proc (a gear or implant proc included) fold into
 * their crit rate, crit power and penetration, each gated live against the hit's victim and the
 * owner (owner ruling 2026-12-06): Lodolite's "10% more critical damage to defenders", Thresh's
 * "7.5% defense penetration for each buff it has". A gear-set or implant modifier on these
 * channels (`source: 'equipment'`) is included too (owner ruling 2026-12-07).
 */
export function reactiveCritPenModifiersOf(skills: ShipSkills | undefined): Ability[] {
    return (skills?.slots.find((sl) => sl.slot === 'passive')?.abilities ?? []).filter(
        (a) =>
            a.type === 'modifier' &&
            a.target === 'self' &&
            a.config.type === 'modifier' &&
            (a.config.channel === 'crit' ||
                a.config.channel === 'critDamage' ||
                a.config.channel === 'defensePenetration') &&
            a.conditions.every(reactiveCritPenAnswers)
    );
}

/**
 * The ship's OWN passive-slot self modifiers on the `outgoingDamage` channel that a reactive
 * damage proc (a start-of-round or end-of-round hit, an on-crit proc) adds to its Out. Damage
 * term — Judge's "20% more direct damage for each destroyed enemy" reaches his start-of-round hit
 * (owner's Mamma fight, #519: 27,943 in game), and Incinerator's "30% more direct damage to
 * enemies afflicted with Inferno" reaches his end-of-round hit (owner ruling 2026-11-13).
 * Equipment modifiers are not included, and neither are counters and reflected hits: no
 * measurement covers them.
 */
export function reactiveOutgoingModifiersOf(skills: ShipSkills | undefined): Ability[] {
    return (skills?.slots.find((sl) => sl.slot === 'passive')?.abilities ?? []).filter(
        (a) =>
            a.type === 'modifier' &&
            a.target === 'self' &&
            a.source !== 'equipment' &&
            a.config.type === 'modifier' &&
            a.config.channel === 'outgoingDamage' &&
            a.conditions.every(reactiveHitAnswers)
    );
}
