import { dotFlagsOf } from '../dotFlags';
import {
    Ability,
    AbilityTarget,
    AbilityTrigger,
    LIVE_TRIGGERS,
    ShipSkills,
    SkillSlot,
} from '../../types/abilities';
import { matchesRoleCategory } from '../../constants/shipTypes';
import type { ShipTypeName, ShipRoleCategory } from '../../constants/shipTypes';
import type { FactionName } from '../../constants/factions';
import {
    DoTType,
    EnemyBaseClass,
    ParsedBuffEffects,
    SelectedGameBuff,
} from '../../types/calculator';
import type { AffinityName } from '../../types/ship';
import { PERSISTENT_STACKING_BUFFS } from '../../constants/persistentStackingBuffs';
import { isPersistentByName } from '../../constants/oneShotPersistentBuffs';
import { conditionsMet, groupConditions } from '../abilities/evaluateConditions';
import { enemySelectorKind, type EnemySelectorKind } from '../abilities/abilityTargetSide';
import { buildRoundContext, dotReadings } from '../abilities/roundContext';
import { drawKeyed, makeRateGate } from '../calculators/rateAccumulator';
import { getAffinityMatchup } from '../calculators/affinityUtils';
import {
    toEnemyDotModifier,
    toSelfDefenseModifier,
    toSimBuffs,
} from '../calculators/dpsBuffHelpers';
import {
    calculateBuffTotals,
    expandEnemyDebuffs,
    incomingHealFactor,
    payloadToSelectedBuff,
    expandBuffEntry,
    familiesOf,
    shadowedDelta,
    strongestPerFamily,
    type FamilyMap,
    type ShadowChannel,
} from './buffTotals';
// Call-time-safe cycle: debuffImmunity imports selfBuffNamesForOwners from this module and we
// import targetCarriesBlockDebuff back. Both are used only inside function bodies (never at
// top-level evaluation), so there is no initialization-order hazard.
// eslint-disable-next-line import/no-cycle
import {
    targetCarriesBlockDebuff,
    emitBlockDebuffResist,
    dotResistLabel,
    dotFamilyLabel,
} from './debuffImmunity';
// eslint-disable-next-line import/no-cycle
import { recipientCarriesBlockBuff } from './blockBuffBuffs';
// Call-time-safe cycle (same shape as blockBuffBuffs.ts above): barrierRecharging imports
// selfBuffNamesForOwners from this module and we import holdsBarrierRecharging back. Both are
// used only inside function bodies, so there is no initialization-order hazard.
// eslint-disable-next-line import/no-cycle
import { holdsBarrierRecharging, BARRIER_RECHARGING } from './barrierRecharging';
import { BARRIER_BUFFS } from './barrierBuffs';
import {
    resolveSupportRecipients,
    narrowByFaction,
    narrowByRecipientFilter,
    allyHpFraction,
} from './supportRecipients';
import {
    accumulatorDurationCutCandidates,
    bombDurationCutCandidates,
    shortenTimedBurstsOnVictim,
} from './bombCountdown';
import { durationChangedEvent } from './durationChangeLog';
import { liveGateConditions } from './abilityStatusGating';
import { leaderScaledAttack } from './preFight/types';
import {
    CombatEvent,
    CombatEventBus,
    CombatEventType,
    ShieldApplyAccumulator,
    type StatusDuration,
} from './events';
import {
    CombatActor,
    ActiveDoTStack,
    PendingBomb,
    appliedDotStatsOf,
    carriedDebuffEntries,
    dotCleanseCandidates,
    dotDurationCutCandidates,
    shortenDotDurations,
} from './state';
import {
    ActiveAbilityStatus,
    ActiveBuff,
    AbilityStatusPayload,
    DEFAULT_ENEMY_TARGET,
    RegisteredAbilityStatus,
    StatusEngine,
    deriveFamilyKey,
} from './statusEngine';
// Type-only import (erased at runtime) → no circular-import cycle even though playerTurn.ts
// imports buildActorConditionContext/ReactiveAbility from this module.
import type { PlayerActorRuntime, PlayerRoundCtx, HealingRuntimeCtx, RateGate } from './playerTurn';
import type { InflictionStats } from './effectiveStats';
import { MARKED_STATUS, type ActorTargetingStatus } from './positionalBinding';
import { extendsDotFrom } from './dotDurationExtension';
import { immuneToEnemyStatus } from './controlImmunity';
import { immuneToDot } from './dotImmunity';

/** The trigger values the engine consumes — defined next to AbilityTrigger in
 *  types/abilities.ts (so UI consumers don't import the engine for one constant)
 *  and re-exported here for the machinery's callers. `start-of-round` maps onto
 *  the `round-started` event (one per round, before any turn — see the
 *  AbilityTrigger doc note). */
export { LIVE_TRIGGERS };

/** A death by DIRECT damage: neither a DoT tick (`byDirectDamage: false`) nor a bomb burst or
 *  splash, which arrives stamped `byDirectDamage: true` with `byDetonation`. The one rule behind
 *  `Ability.triggerRequiresDirectDeath` on `on-destroyed` and `on-enemy-destroyed`, and behind the
 *  killer-targeted `on-destroyed` reactions (#519). */
const isDirectDeath = (e: { byDirectDamage?: boolean; byDetonation?: boolean }): boolean =>
    e.byDirectDamage === true && e.byDetonation !== true;

/**
 * The lineage rule (owner ruling, measured in game 2026-10-06): a passive never fires on an event
 * that its OWN earlier firing caused, directly or through other reactions, and it still fires once
 * for each separate event (siblings are not capped). APEX hits an enemy Purifier holding Bombs and
 * lands two debuffs → Purifier's on-damaged passive cleanses them → Grif ("When an enemy cleanses
 * a debuff") hits Purifier → Purifier's passive does NOT cleanse again. On Purifier's own turn his
 * active cleanses → Grif hits him → his passive cleanses: a new chain, rooted in his cast, with his
 * passive not yet in it. Different passives in one chain still wake each other (ruling 66): AEGIS
 * cleansing after Grif's hit wakes Pestilence.
 *
 * Every intent carries its `reactionAncestry` — the `reactionKey`s of the firings that caused it —
 * stamped by `registerReactiveListeners`' enqueue wrapper, which also drops an intent whose own key
 * is already in it. An event emitted after the resolving intent has returned (a post-round death
 * drain, the Stasis settlement after a drain) starts a fresh lineage, as it starts a fresh
 * `chainDepth`.
 *
 * The key is the CLAUSE, not the parsed ability: one sentence the parser splits into several
 * abilities is one passive firing. For a ship's own skill text, every ability in one slot answering
 * the same trigger is one clause, `owner:ship:<slot>:<trigger>` — Provider's damage and Crit Rate
 * Down II are one, and so are Nuqtu's Terran Bolster III and Core Charge I grants. Two clauses on
 * different triggers are different keys, so one can wake the other: Warden's on-hit Corrosion I
 * wakes her own "when this Unit inflicts a debuff" Out. Damage Down II (user + Solid Clouds dev,
 * 2026-10-02, quoted in `Ability.procScope`'s doc). Each gear-set bonus or implant keys on its own
 * effect, `owner:equipment:<equipmentEffectId>`; two copies of one implant are two effects.
 */
export function reactionKey(intent: Pick<Intent, 'ownerId' | 'ability' | 'sourceSlot'>): string {
    return intent.ability.source === 'equipment'
        ? `${intent.ownerId}:equipment:${intent.ability.equipmentEffectId ?? intent.ability.id}`
        : `${intent.ownerId}:ship:${intent.sourceSlot}:${intent.ability.trigger}`;
}

/** Times each ability has granted under one (clause, triggering event) pair, per run. */
const grantOccurrences = new WeakMap<object, Map<string, number>>();

/** Names the one firing of a reaction clause that granted a buff (`buff-applied.grantKey`): the
 *  clause (`reactionKey`) answering one triggering event. Every recipient and every parsed ability
 *  of that firing shares it; the same ability granting again for the same event (a per-stack
 *  trigger enqueued once per stack) is a further firing. */
function reactiveGrantKey(
    intent: Intent,
    ctx: Pick<IntentExecContext, 'statusEngine' | 'reactionFiringId'>
): string {
    const pair = `${reactionKey(intent)}@${intent.eventSeq ?? `f${ctx.reactionFiringId}`}`;
    let counts = grantOccurrences.get(ctx.statusEngine);
    if (!counts) {
        counts = new Map();
        grantOccurrences.set(ctx.statusEngine, counts);
    }
    const abilityKey = `${pair}|${intent.ability.id}`;
    const n = counts.get(abilityKey) ?? 0;
    counts.set(abilityKey, n + 1);
    return `${pair}#${n}`;
}

/**
 * A NON-GAME safety net on a chain of reactions. The game has no chain limit (owner ruling R91):
 * the lineage rule above is what ends every loop, because a chain can only grow while every
 * firing in it is a different clause (`reactionKey`), so its depth is bounded by the number of
 * reactive clauses on the board. This constant exists only so an engine defect cannot hang a
 * simulation, and sits far above any chain a real board produces. A reaction to a cast or a phase
 * event has depth 0; a reaction to something a reaction did has its cause's depth + 1. An intent
 * deeper than this is dropped, not thrown. `reactionChainCap.integration.test.ts` pins that the
 * fingerprint battles and the loop boards stay well under it.
 */
export const MAX_REACTION_CHAIN_DEPTH = 64;

/** TEST-ONLY probe of reaction chains, written by the engine's drain and the enqueue wrapper: the
 *  deepest chain depth an executed intent had, how many intents the depth cap dropped, and how many
 *  the lineage rule dropped. Reset it before a run. */
export const reactionChainProbe = { maxDepth: 0, dropped: 0, lineageDropped: 0 };

/** Ability types the executor knows how to follow up (see executeIntent). These reactive
 *  types are routed through the trigger machinery; any other type carrying a live trigger
 *  stays on the on-cast path (not-simulated follow-up payloads — e.g. control from a
 *  bomb-detonate reactive). heal/shield/cleanse are routed too; they DO anything only
 *  when the executor has a healing ctx. The engine anchors `healTarget` in every mode (#415),
 *  so a DPS run supplies `ctx.healing` and these branches are LIVE there; the guard only
 *  still bites for standalone (unit-test) contexts that supply no healing ctx.
 *  `damage` (Grif's on-enemy-cleansed "75% Damage that cannot critically hit")
 *  is reactive ONLY when its trigger is in LIVE_TRIGGERS. SAFETY: `on-cast` is NOT a live
 *  trigger, so every normal on-cast damage ability stays on the cast path — only damage
 *  abilities carrying a live trigger route reactively. */
export type ReactiveAbilityType =
    | 'buff'
    | 'debuff'
    | 'dot'
    | 'charge'
    | 'heal'
    | 'shield'
    | 'cleanse'
    | 'extra-action'
    | 'damage'
    | 'counter' // counter-attack reactive; parsed by parseCounterAbilities
    | 'purge' // purge can be reactive — Sefuba on-enemy-purged chain
    | 'remove-self-buff' // Overload lifecycle: reactive self-buff removal (on kill/repair/debuff)
    | 'convert-dot' // Belladonna's ally-Corrosion→Acidic-Decay conversion
    | 'stat-gain' // Prophet's permanent shield-pen gain on an ally's resist (#591)
    | 'extend-status'; // Ripper's ally buff extension on an own-cast debuff landing

/** Runtime mirror of ReactiveAbilityType for the partition check. */
const REACTIVE_ABILITY_TYPES: readonly ReactiveAbilityType[] = [
    'buff',
    'debuff',
    'dot',
    'charge',
    'heal',
    'shield',
    'cleanse',
    'extra-action',
    'damage',
    'counter',
    'purge', // purge can be reactive — Sefuba on-enemy-purged chain
    'remove-self-buff', // Overload lifecycle: reactive self-buff removal
    'convert-dot', // Belladonna's ally-Corrosion→Acidic-Decay conversion
    'stat-gain', // Prophet's permanent shield-pen gain on an ally's resist (#591)
    'extend-status', // Ripper's ally buff extension on an own-cast debuff landing
];

/** A reactive ability registered as a listener, paired with its source slot
 *  (for parity with the timed-status sourceSlot bookkeeping). */
export interface ReactiveAbility {
    ability: Ability;
    sourceSlot: SkillSlot;
}

/** A queued follow-up execution. Listeners push these; the engine drains them.
 *  `ownerId` is the actor (either side) whose reactive ability fired — the executor
 *  routes charge/buff/debuff/dot follow-ups against THIS owner's runtime (its charges,
 *  its landing gates, its sourceId, its last-turn ctx for bombs). */
export interface Intent {
    ability: Ability;
    sourceSlot: SkillSlot;
    ownerId: string;
    /** Event context captured by the listener at enqueue time (per-event intents).
     *  `counterTargetId`: the attacking enemy's actor id for "on that enemy"
     *  counter-inflictions (Warden, Guardian's ally-Provoke) — the executor's debuff
     *  branch routes the application to THIS enemy's per-target store. `on-enemy-repaired`
     *  also stamps this with the REPAIRER's id (Ruiner's Bomb).
     *  `damagedAllyId`: the DAMAGED ally's actor id (on-ally-attacked) — the heal and
     *  buff branches route an 'ally'-target payload to exactly this recipient
     *  (Cultivator's repair, Refine/Graphite's grants) instead of the default. Generic
     *  "route reactive ally-support here" field: also carries the inflicting/victim ally
     *  for debuff-event reactions (Oleander's on-ally-debuff-inflicted RoT grant routes to
     *  the inflicting ally; Hayyan's on-ally-debuffed repair routes to the debuffed ally).
     *  `fromPurgeEvent`: depth-1 purge chain guard — a purge triggered by a
     *  purge-performed event does not re-emit purge-performed, so no listener on any ship hears
     *  it. Stricter than the lineage rule (`reactionKey`), which would let a DIFFERENT passive
     *  answer it; kept pending a ruling. */
    /** Reaction-chain depth (`MAX_REACTION_CHAIN_DEPTH`): 0 for a reaction to a cast or phase
     *  event, the resolving intent's depth + 1 for one woken while an intent resolved. Stamped by
     *  `registerReactiveListeners`' enqueue wrapper; absent reads as 0. */
    chainDepth?: number;
    /** The `reactionKey`s of the reactive firings that caused this intent, oldest first: empty for
     *  a reaction to a cast, phase or tick event; the resolving intent's ancestry plus its own key
     *  for one woken while an intent resolved. Stamped by `registerReactiveListeners`' enqueue
     *  wrapper, which drops an intent whose own key is already here (the lineage rule — see
     *  `reactionKey`). Absent reads as empty. */
    reactionAncestry?: readonly string[];
    /** The incoming sub-attack whose reaction chain this intent belongs to (`setHitRoot`): the
     *  cast sub-attack that set the chain off, or the first hit a root-less reaction landed (a
     *  round-start proc). Stamped by `registerReactiveListeners`' enqueue wrapper from the root in
     *  scope; absent for a reaction to a phase event that has not hit anyone. Read through
     *  `claimHitRoot` when this intent's resolution lands a hit. */
    hitRoot?: string;
    /** The cast sub-attack index `hitRoot` names, when it names one: which hit of a multi-hit
     *  skill this intent's chain belongs to. Read by `castHitSuffix`. */
    hitSubAttack?: number;
    /** Which bus event woke this intent, as a run-wide increasing number: every listener of one
     *  emitted event stamps the same value, and a later event a larger one. The engine's drain
     *  resolves the intents of the earliest event first, owner by owner in turn order (ruling 39).
     *  Absent reads as 0. */
    eventSeq?: number;
    /** The owner was in Stasis or Disabled when the event that woke this intent happened. A
     *  passive is off while its ship is stasised or disabled, and that is judged when the event
     *  happens (a hit lands), not when the reaction drains: a hit that takes Stasis 1 → 0 still
     *  draws no reaction (R79), while a later hit in the same chain, landing after the Stasis is
     *  gone, does. The engine's drain drops an intent stamped here as it drops one whose owner is
     *  blocked when it drains. Absent reads as false. */
    ownerTurnBlockedAtEvent?: true;
    /** This intent answers a Bomb's detonation (`bomb-detonated`). A Bomb's detonation and its
     *  splash resolve before any other reaction (owner ruling R126), so the engine's drain takes
     *  these intents ahead of every other queued one. Absent reads as false. */
    answersBombDetonation?: true;
    eventCtx?: {
        counterTargetId?: string;
        damagedAllyId?: string;
        fromPurgeEvent?: boolean;
        /** The sub-attack that raised the triggering event.
         *  Stamped by the OUTGOING listeners (`on-crit`, `on-deal-damage`) from
         *  `ability-performed.subAttackIndex`, AND by the INCOMING ones (`on-attacked`,
         *  `on-ally-attacked`) from `attacked.subAttackIndex` — the incoming stamp is what makes
         *  `oncePerAttackGuardKey` reset between the attacker's consecutive attacks instead of
         *  collapsing all N into one. Undefined for triggers with no attack identity
         *  (start-of-round / end-of-round) — those keep per-turn gating, which is correct for them.
         *  Read by `passesProcChanceGate`'s memo key, so `procScope:'per-attack'` means per
         *  sub-attack rather than per turn.
         *  Undefined on `on-debuff-inflicted` too — its `debuff-applied` / `dot-applied` events
         *  carry no sub-attack index. Insidiousness, that trigger's proc, rolls per debuff landed
         *  with one success per SKILL CAST (`procScope:'per-debuff'`; per hit of a multi-hit
         *  skill, via `Intent.hitSubAttack`). */
        subAttackIndex?: number;
        /** `attacked.reactiveHitId` of the triggering hit, stamped by `on-attacked` /
         *  `on-ally-attacked`: a counter's or proc's hit is its own attack (`attackKeyOf`). */
        reactiveHitId?: number;
        /** Stamped by the `on-debuff-inflicted` and `on-enemy-debuff-inflicted` listeners when
         *  the triggering infliction was landed by a REACTION (`e.reactive`) rather than by a
         *  cast: `firingId` is that reaction firing's `reactionFiringId`, and `duringTurnOf` is the
         *  actor whose turn was active when it fired — the caster of the skill that set the
         *  reaction off (the owner itself, or e.g. the enemy whose attack woke an on-attacked
         *  reaction). Undefined `duringTurnOf`: no turn was active (round start / end of round).
         *  Absent for a cast's own inflictions. Also stamped by `on-enemy-debuff-resisted` from
         *  the resisted infliction. Read by `rootCastKey`. */
        inflictionReaction?: { firingId?: number; duringTurnOf?: string };
        /** The actor whose application landed (or, for `on-enemy-debuff-resisted`, was resisted
         *  as) the triggering debuff/DoT — the event's `sourceId`. Stamped by the
         *  `on-enemy-debuff-inflicted` and `on-enemy-debuff-resisted` listeners; also by
         *  `on-enemy-destroyed`, with the killer (the victim itself for a death with no killer). When
         *  no `inflictionReaction` is stamped the infliction is that actor's own cast, so
         *  `rootCastKey` keys the cast on it. */
        inflictorId?: string;
        /** The action an ally's death happened in (`deathActionInScope`); `oncePerRootCast` on
         *  `on-ally-destroyed` keys on it. Absent for a death outside any action. */
        deathAction?: string;
        /** The damage of the triggering event, used by a reactive heal/shield to scale off
         *  that hit rather than the owner's max HP. Two consumers: `basis:'damage-dealt'`
         *  (ability-performed — damage the owner DEALT, e.g. Bloodthirst) and
         *  `basis:'damage-taken'` (attacked — damage the owner TOOK, e.g. Adaptive
         *  Plating). Both are PER SUB-ATTACK, not per turn: the stamp is the slice one
         *  sub-attack dealt to this victim (see `attacked.damage`'s doc in `events.ts`), and a damage-taken
         *  reactive rolls once per incoming hit — which is the intended granularity, not an
         *  over-fire to be capped. Adaptive Plating carries `oncePerRound` because its own game
         *  text says "limited to once per round"; a reactive whose text says no such thing
         *  (Bloodthirst) rolls on every sub-attack.
         *  Each direction prefers the FUNNEL's own figure over the pre-funnel `damage`, falling
         *  back to `damage` only on the non-positional paths (a DPS run is positional and takes
         *  the funnel branch). The two directions read DIFFERENT funnel figures, deliberately:
         *  damage-dealt takes `ability-performed.deliveredDamage`, which INCLUDES a Protection
         *  cascade's redirected chunk (the attacker dealt it); damage-taken takes
         *  `attacked.takenDamage`, which EXCLUDES it (the protector took it, not the owner).
         *  Both exclude a DoT-transformed portion. */
        triggerDamage?: number;
        /** The triggering hit's crit outcome (on-attacked -> attacked.didCrit), read by the
         *  reactive cleanse executor to pick `critCount` over `count` (Reactive Ward). */
        didCrit?: boolean;
        /** The triggering hit was a primary-target hit on the owner (on-attacked ->
         *  attacked.isPrimaryTarget, see its doc). Stalwart's counter gates on this. */
        isPrimaryTarget?: boolean;
        /** True when the triggering hit reduced the owner's SHIELD pool (absorbed > 0).
         *  Sourced at the `attacked` emit and copied here by the on-attacked listener. Nyxen's
         *  counter gates on this (`requireShieldHit`). */
        shieldWasHit?: boolean;
        /** The actor ids repaired by an on-own-repair-to-ally event, INCLUDING THE CASTER
         *  when the repair reached it. The buff branch fans an 'ally'-target grant out to
         *  exactly these recipients (Font of Power -> every repaired ship).
         *
         *  ⚠️ Self-inclusive since #444. Owner, 2026-08-31: *"font of power procs on all heals,
         *  including self heals"* — so a healer that heals the whole team, itself included, rolls
         *  the implant for ITSELF too, and a repair that reaches only the caster rolls at all.
         *  The shipped implant text still reads "when applying repair to another ally"; the
         *  ruling is from observed play and overrides it. */
        repairedRecipientIds?: string[];
        /** The repair event an on-own-repair-to-ally intent answers, as that event's `eventSeq`.
         *  A Chimei over-repair redirect's own repair keeps the seq of the repair whose waste it
         *  redirected, so the redirect and its parent are one repair event. `passesProcChanceGate`
         *  draws one proc verdict per (owner, ability, repair event) and replays it for every
         *  intent of that event (owner ruling R169: Font of Power rolls once for a repair plus its
         *  redirect, and a success reaches every recipient of both). */
        repairEventSeq?: number;
        /** The repairing actor's id (heal-performed.casterId), captured by the on-enemy-repaired
         *  listener. Used by the charge branch as the per-source key for an `everyNthEvent` gate
         *  AND as the single-target for "decrease THAT enemy's charge" (Zosimos). ALSO used to
         *  key the debuff branch's oncePerRoundPerEnemy cap (Ruiner). */
        repairerId?: string;
        /** The recipients of an on-enemy-repaired heal-performed event
         *  (heal-performed.targets — every healed enemy, unfiltered). Read by a
         *  `repairedRecipientTargeted` debuff (Amartya's "on that defender" Defense Shred),
         *  which fans out to EACH of these instead of routing to the repairer. Mirrors
         *  repairedRecipientIds/shieldRecipientIds but for the OPPOSING side. */
        repairedEnemyIds?: string[];
        /** The DISTINCT enemies an ally's crit-ing attack actually critically hit
         *  (ability-performed.critVictimIds), stamped by the on-ally-crit listener. Read by the
         *  reactive `damage` branch so a "deals X% damage to that enemy" rider (Sentinel) fans out
         *  to EVERY enemy the ally crit rather than routing the whole proc onto the cast's
         *  SELECTED anchor — which, in an AoE, is frequently a victim that never crit. Mirrors
         *  repairedEnemyIds' fan-out shape. Never empty when present. */
        critVictimIds?: string[];
        /** Every enemy the owner's damaging sub-attack struck (ability-performed.victimIds, else
         *  its lone `targetId`), stamped by the on-deal-damage listener. Read by
         *  `dealtVictimRoleGateMet`: "after damaging a Debuffer or Supporter" asks whether ANY ship
         *  the attack hit has that role. Never empty when present. */
        dealtVictimIds?: string[];
        /** The primary targets of the owner's damaging sub-attack (ability-performed
         *  .primaryVictimIds, else its lone `targetId`), stamped by the on-deal-damage listener. A
         *  reactive DoT rider (Burner's Inferno) lands on EACH of these, each with its own landing
         *  check. Never empty when present. */
        primaryVictimIds?: string[];
        /** The clipped overheal carried from an own-repair-to-ally event, summed across EVERY
         *  recipient of the triggering repair — THE CASTER INCLUDED. Read by an `overheal`-basis
         *  reactive heal/shield to scale off the wasted amount rather than the owner's max HP.
         *  Aggregate fallback used when no per-recipient breakdown is present (legacy
         *  single-target callers).
         *
         *  ⚠️ SELF-INCLUSIVE, and that is a RULING, not an implementation detail. Owner,
         *  2026-08-31: Chimei's redirect "is fed by all heal targets, himself included", and a
         *  ship that over-repairs ITSELF while healing the team does earn Abundant Renewal's
         *  shield. `94515b6e` had briefly filtered the caster out on the reading that the clauses
         *  say "a damaged ALLY"; both consumers were re-ruled the other way. */
        overhealAmount?: number;
        /** Per-recipient clipped over-repair (heal-performed.perTarget entries with overheal > 0),
         *  keyed by recipient id and INCLUDING the caster's own entry (see overhealAmount). When
         *  present, an `overheal`-basis reactive shield (Abundant Renewal) grants EACH
         *  over-repaired recipient a shield scaled off ITS OWN overheal and lands on that
         *  recipient — the AoE-repair routing that supersedes the single-target overhealAmount +
         *  healing.targetId fallback.
         *
         *  Named for RECIPIENTS, not allies, precisely because the caster is one of them. Its
         *  non-self sibling `repairedRecipientIds` is a different question (who did this repair reach?)
         *  with a different, still-non-self answer. */
        overhealByRecipient?: Record<string, number>;
        /** The recipients of an `on-shield-applied` event (shield-applied.recipientIds — the
         *  actors whose pool grew). The reaction's buff/effect targets EXACTLY these, mirroring
         *  repairedRecipientIds: an `ally`/`all-allies`-target grant fans out to the shield recipients
         *  rather than the owner/whole team (Resonating Fury — buff every recipient of the cast). */
        shieldRecipientIds?: string[];
        /** True when this intent is the owner's OWN death reaction (a self-scoped
         *  `on-destroyed` enqueue — Martyrdom's killer-Disable, Salvation's self-destruct
         *  heal). The dead-owner drain gate skips every reactive whose owner is already
         *  destroyed EXCEPT these: a self-death reaction is born of the death itself and
         *  must still resolve, whereas a stale listener firing on some LATER event (e.g. a
         *  dead Curator reacting to an enemy charge rounds after dying) is suppressed. */
        fromOwnDeath?: boolean;
        /** The owner's HP% right after the hit that woke this intent, when the triggering event
         *  is a hit on the owner itself. The drain gate's self-HP reading prefers it over live
         *  HP, so every intent of one reaction judges the same HP. */
        ownerHpPctAtHit?: number;
        /** This ability's proc verdict, already drawn when the debuff that woke it landed
         *  (`debuff-applied.preDecidedProcs`, owner ruling R149). `passesProcChanceGate` spends it
         *  instead of drawing. Absent → the gate draws as usual. */
        preDecidedProc?: boolean;
        /** The recipient ids ACTUALLY cleansed by the owner's OWN cleanse-performed
         *  event (cleanse-performed.targets — a subset of the cleanse's targeted recipients,
         *  only those with a real removal). The `on-own-cleanse` listener stamps this so an
         *  `ally`-target reactive repair (Cultivator's "that ally") fans out to exactly these ids
         *  via `reactiveRecipients`, instead of the default heal target. Mirrors
         *  repairedRecipientIds/shieldRecipientIds. A `self`-target reaction (Morao) ignores it. */
        cleansedAllyIds?: string[];
        /** Pestilence: the enemy ids ACTUALLY cleansed by an OPPOSING actor's
         *  cleanse-performed event (cleanse-performed.targets — the recipients whose debuffs were
         *  really removed). The `on-enemy-cleansed` listener stamps this so Pestilence's reactive
         *  `dot` ability (target 'all-enemies') fans Corrosion II out over EXACTLY those enemies
         *  ("on all cleansed enemies"), instead of the single-victim fallback (a NO-OP). Mirrors
         *  the own-side `cleansedAllyIds` above. Ignored by non-dot cleanse reactors (Grif's damage
         *  proc routes via counterTargetId). */
        cleansedEnemyIds?: string[];
        /** Hemlock: the adjacent-ally ids a Corrosion SPREAD landed Corrosion
         *  I on (corrosion-spread.affectedIds), stamped by the on-corrosion-spread listener. Read
         *  ONLY for its `.length` by the reactive heal executor's `spread-affected-count` scaling
         *  ("repairs 5% per enemy affected"); Hemlock's heal is self-target so the ids themselves
         *  are never routed. Mirrors repairedEnemyIds' count-only use. */
        spreadAffectedIds?: string[];
        /** Sefuba: the number of buffs the triggering purge removed (purge-performed.count),
         *  stamped by the on-enemy-purged listener. Read by the reactive heal executor's
         *  `purged-buff-count` scaling (a repair "for each buff removed"). */
        purgedBuffCount?: number;
        /** The ACTUAL victim id (dot-applied.targetId) of the ally's DoT
         *  application, captured by the on-ally-debuff-inflicted dot-applied listener. Read by
         *  the convert-dot executor to resolve the correct CombatActor (via ctx.actorById) whose
         *  entries to retag — NOT the fixed ctx-level `corrosionEntries`, which is side-biased to
         *  the PLAYER's single opposing focus and would be wrong for an ENEMY owner's ally
         *  hitting a PLAYER actor.
         *  Absent for the debuff-applied branch of the same trigger
         *  (Oleander's buff grant doesn't need a victim — it routes via damagedAllyId only). */
        victimId?: string;
        /** The debuffed enemy's actor id (debuff-applied.targetId / dot-applied.targetId),
         *  stamped by the on-debuff-inflicted and on-other-ally-debuff-inflicted listeners. The
         *  reactive `damage`, `debuff` and `dot` branches read it after `counterTargetId` so the
         *  proc lands on the enemy that was actually debuffed — Insidiousness's hit, Warden's
         *  Out. Damage Down II, Ripper's Inferno II. A DEDICATED field rather than reusing
         *  `victimId`: that one is the `adjacent-enemies` splash anchor (on-bomb-detonated), and
         *  reusing it would newly re-anchor any adjacent-enemies ability reached via this
         *  trigger. Self-target consumers (APEX/Butcher/Torcher/Prospect/Yuyan riders, Hemlock's
         *  charge, Pestilence's cleanse) ignore it. */
        debuffVictimId?: string;
        /** How many debuffs `debuffVictimId` carried the moment the triggering debuff landed,
         *  that debuff included (`debuffCountOf`).
         *  Stamped by the `on-enemy-debuff-inflicted` listener: its "if that enemy has 3 or more
         *  debuffs on a debuff infliction" gate (APEX's Block Shield) is read on THAT infliction,
         *  not at drain time, when the cast's later landings would already be counted. */
        debuffVictimDebuffCount?: number;
        /** How many debuffs the enemy an `on-enemy-destroyed` intent's death names (`victimId`)
         *  carried as it died (`debuffCountOf`). Read by
         *  the `killed-enemy-had-debuff` gate (Meiying's "destroying an enemy with a debuff"). */
        killedEnemyDebuffCount?: number;
        /** The triggering infliction's `debuffInflictedReactionChain` (events.ts), stamped by
         *  the on-debuff-inflicted and on-enemy-debuff-inflicted listeners. The debuff and dot
         *  executors extend it with the reacting ability's own id when that ability rides one of
         *  those two triggers, so the chain a follow-up infliction carries names every reaction
         *  that led to it. */
        debuffInflictedReactionChain?: readonly string[];
        /** The DoT type of the ally's application (dot-applied.dotType), captured
         *  alongside victimId. The convert-dot executor gates on this === cfg.fromDotType so an
         *  ally's Inferno (or any other DoT) never converts under a Corrosion-only ability. */
        dotType?: DoTType;
        /** The landed entry's `appliedSeq` (dot-applied.appliedSeq), captured alongside
         *  victimId: the convert-dot executor converts a stack of THAT entry only. */
        dotAppliedSeq?: number;
    };
}

/** Whether an ability is reactive (routed through the trigger machinery): a
 *  buff/debuff/dot/charge/heal/shield/cleanse/extra-action/damage ability whose trigger is
 *  in the live set. Anything else stays on the on-cast path. SAFETY: `on-cast` is not a live
 *  trigger, so a normal on-cast damage ability is NOT reactive and stays on the cast path —
 *  only a damage ability carrying a live trigger (e.g. Grif's on-enemy-cleansed) routes here. */
function isReactiveAbility(ability: Ability): boolean {
    if (!LIVE_TRIGGERS.has(ability.trigger)) return false;
    return (REACTIVE_ABILITY_TYPES as readonly string[]).includes(ability.config.type);
}

/**
 * Partition the input ShipSkills ONCE at setup into:
 *  - `castSkills`: everything except live-trigger buff/debuff/dot/charge/heal/shield/cleanse/
 *    extra-action/damage abilities. Feeds every on-cast pipeline (status registration loop +
 *    runPlayerTurn). SAFETY: a normal on-cast `damage` ability is NOT live-triggered, so it
 *    stays here — only a damage ability carrying a live trigger routes to reactiveAbilities.
 *  - `reactiveAbilities`: the excluded abilities, in slot/text order — fixed
 *    registration order = fixed execution order (determinism).
 */
export function partitionReactiveAbilities(shipSkills: ShipSkills): {
    castSkills: ShipSkills;
    reactiveAbilities: ReactiveAbility[];
} {
    const reactiveAbilities: ReactiveAbility[] = [];
    const castSkills: ShipSkills = {
        slots: shipSkills.slots.map((slot) => {
            const keptAbilities: Ability[] = [];
            for (const ability of slot.abilities) {
                if (isReactiveAbility(ability)) {
                    reactiveAbilities.push({ ability, sourceSlot: slot.slot });
                } else {
                    keptAbilities.push(ability);
                }
            }
            return { ...slot, abilities: keptAbilities };
        }),
    };
    return { castSkills, reactiveAbilities };
}

/**
 * Register each owner's reactive abilities as bus listeners. Listener bodies are
 * PURE: they only `enqueue` an intent — never mutate combat state. Match
 * guards are per OWNER so a team ship's reactive ability keys on ITS OWN events:
 *
 * RULING (2026-09-30): "an ally" in skill text includes the caster itself; only an explicit
 * "another/other ally" excludes it. `on-ally-debuff-inflicted`, `on-ally-debuffed`, `on-ally-crit`,
 * `on-ally-attacked` and `on-ally-purged` fire on the owner's own qualifying action/state below.
 * `on-ally-crit-dot` (Crocus names "another ally"), `on-other-ally-debuff-inflicted` (Provider
 * names "another ally") and `on-ally-destroyed` (a destroyed ship cannot take its own reaction)
 * are carved out and keep excluding the owner via `isSameSideAlly`.
 *
 *  - on-crit → ability-performed where actorId === ownerId; enqueues once PER ATTACK, never per
 *    target. Every emitter is per-sub-attack, so ONE enqueue per event implements this
 *    on every path: the POSITIONAL path's own sub-attack `deliveredDamage`, or (every other
 *    per-sub-attack emitter) that event's `damage`, which is already this sub-attack's own share.
 *    Exception: the CAST-SCOPED fallback emits (engine.ts's nothing-landed and enemy
 *    0-damage sites) publish `e.damage` as the cast total (`dap.damage`), not a share — harmless
 *    while both carry 0, but not "already a share" like the rest.
 *  - on-debuff-inflicted → debuff-applied | dot-applied with `sourceId === ownerId`.
 *    Cardinality follows the LANDING, which is once per SUB-ATTACK for a direct debuff clause,
 *    not once per cast: an N-hit cast that lands its clause every hit enqueues N times. A
 *    dot-applied enqueues once per stack it landed (`dotInflictions`, R28), and so do the three
 *    sibling infliction triggers below; the crit-DoT triggers stay once per event.
 *    `triggerStatusFilter` narrows it to one status family (`passesStatusFilter` — Lingshe's
 *    "inflicts a Bomb"); `triggerSourceSlotFilter` to the inflicting ability's slot
 *    (`passesSourceSlotFilter` — Ripper's "with its active or charged skills").
 *  - on-ally-debuff-inflicted → debuff-applied OR dot-applied where the source is same-side
 *    (not opposing) — owner included, see the ruling above. For the PLAYER registration this is
 *    any PLAYER's infliction; for the ENEMY registration this is any enemy actor's infliction. A
 *    reaction whose OWN trigger is on-ally-debuff-inflicted cannot re-wake this same listener off
 *    its own output — the guard lives in this listener's own debuff-applied/dot-applied handlers
 *    below; `executeIntent`'s `debuff` branch and `landDotOn` only SET the brand it reads.
 *  - on-other-ally-debuff-inflicted → debuff-applied OR dot-applied where the source is a
 *    same-side ally EXCLUDING the owner (`isSameSideAlly`) — Provider's "another ally" text, see
 *    the ruling above. Stamps eventCtx.debuffVictimId with the debuff's own victim so a damage
 *    clause and a debuff clause riding this trigger both land on "that enemy". Two ships on this
 *    trigger answering each other are ended by the lineage rule (`reactionKey`).
 *  - on-enemy-debuff-inflicted → debuff-applied OR dot-applied whose TARGET is opposing, any
 *    inflictor (APEX — R16). Stamps debuffVictimId plus that enemy's debuff count at the landing
 *    (debuffVictimDebuffCount), and the inflictor + reaction stamp `rootCastKey` reads; shares
 *    on-debuff-inflicted's reaction-chain self-guard.
 *  - on-ally-debuffed → debuff-applied where the TARGET is same-side (not opposing) — owner
 *    included, see the ruling above; the ally counterpart of on-debuffed (Hayyan). Does NOT
 *    subscribe to dot-applied, matching on-debuffed's scoping.
 *  - on-ally-crit-dot → dot-applied with viaCrit from any OTHER same-side actor (opposing sources
 *    excluded, own casts excluded) — carved out of the ruling above, see there. A Bomb landing
 *    never fires it: a Bomb is not a damage-over-time effect.
 *  - on-ally-critically-repaired → the OWNER's OWN heal-performed (casterId === ownerId) with
 *    >= 1 critting draw (Hermes). The recipient may be the owner itself — owner ruling
 *    2026-08-31, #446. One enqueue per qualifying cast.
 *  - on-any-ally-critically-repaired → heal-performed, any caster, with >= 1 critting recipient on
 *    the owner's side (not opposing) — owner included, see the ruling above (Pallas). One enqueue
 *    per qualifying cast.
 *  - on-own-repair-to-ally → the OWNER's OWN repair — the on-ally-critically-repaired twin
 *    WITHOUT the crit filter (Font of Power). NAME IS A MISNOMER since #444 (kept because the
 *    string is a persisted `Ability.trigger` value). Qualifying is SHAPE-SCOPED: a buff reaction
 *    on ANY recipient including the caster alone; an `overheal`-basis reaction on any waste,
 *    the caster's own included; anything else on >= 1 non-self recipient — owner rulings
 *    2026-08-31. Subscribes to
 *    BOTH heal-performed (cast repairs) and, since #434, reactive-heal-performed (repairs
 *    performed from a live trigger — a start-of-round passive repair, an on-ally-damaged
 *    reaction repair). Stamps eventCtx.repairedRecipientIds (every recipient, caster included)
 *    so the buff branch fans the grant out to exactly those ships, plus
 *    overhealAmount/overhealByRecipient for
 *    an `overheal`-basis reaction. One enqueue per qualifying repair. On the reactive arm an
 *    ability never observes its OWN output (the #435 redirect must not redirect itself); every
 *    other observer still does.
 *  - on-ally-crit → a same-side actor's ability-performed with critting hits — owner included, see
 *    the ruling above: fires once per critting ability-performed — i.e. once per critting
 *    SUB-ATTACK, and ONCE for an AoE footprint however many victims it crit, never per (hit,
 *    victim) pair; every opposing actor is excluded (a walked enemy attacker emits
 *    ability-performed too, but its crit is never an ally crit). Also a same-side actor's critting
 *    reactive-damage-performed (a passive proc or counter, ruling 53), once per critting hit.
 *  - start-of-round → round-started (global — every owner's start-of-round fires once per round)
 *  - end-of-round → round-ended (global — every owner's end-of-round fires once per round)
 *  - on-charged-cast → skill-fired where actorId === ownerId && slot === 'charged' (self-scoped;
 *    fires when THIS OWNER performs its CHARGED skill — Spearhead). One enqueue per cast.
 *  - on-bomb-detonated → bomb-detonated (global)
 *  - on-own-echoing-burst-detonated → accumulator-detonated where actorId === ownerId and the
 *    holder opposes the owner (APPLIER-scoped: an Echoing Burst THIS owner applied burst on an
 *    enemy — Valkyrie's dual repair; #345). Stamps victimId + triggerDamage.
 *  - on-stasis-applied → control-applied where effect === 'stasis' && casterId === ownerId
 *    (Defiant: the OWNER's OWN Stasis application — own-cast scoped). One enqueue per application.
 *  - on-attacked → attacked where targetId === ownerId (target-scoped; fires when THIS OWNER is
 *    attacked). Per-HIT — the engine emits one event per hit. The ability's triggerCritFilter
 *    discriminates on the hit's own crit outcome: 'crit' → critting hits only,
 *    'non-crit' → non-critting only, absent → every hit. Each enqueued intent is per-event (not
 *    the shared const): eventCtx captures the attacker for "on that enemy" counter routing.
 *  - on-ally-attacked → attacked where the target is same-side (not opposing) — per hit; critFilter
 *    + roleFilter applied. Fires when ANY same-side actor is hit — owner included, see the ruling
 *    above; an opposing-side target is never an ally. triggerCritFilter discriminates on the
 *    hit's own crit outcome (same contract as on-attacked);
 *    roleFilter (Graphite) matches the DAMAGED ally's role category via the optional roleOf lookup.
 *    requireDamagedAllyStatus (#363 Fuying) requires the DAMAGED ally to be holding a named
 *    status ("when an ally IN Stealth … is directly damaged") via the optional statusNamesOf
 *    lookup; an ally whose statuses cannot be read never satisfies it (conservative, mirroring
 *    roleFilter rather than requireDamagedAllyAdjacent's helper-absent-allows rule).
 *  - on-destroyed → ship-destroyed where actorId === ownerId (self-scoped; mirrors on-attacked's
 *    target-scoped guard). One enqueue per destruction event.
 *  - on-ally-destroyed → ship-destroyed where the actor is a same-side ally (not opposing, not
 *    self) — carved out of the ruling above, see there (Harvester's text carries no "another"
 *    qualifier, but a destroyed ship cannot take the extra-action grant regardless).
 *  - on-attack-cast → the owner's own cast that dealt damage, enqueued at its turn-ended (see the
 *    listener).
 *  - on-enemy-destroyed → ship-destroyed where isOpposing(actorId)
 *    (any opposing-side actor — for players: the enemy attackers; for enemy owners: any player
 *    actor).
 *  - on-enemy-repaired → heal-performed where isOpposing(casterId)
 *    (any opposing-side actor's repair cast). One enqueue per cast. Stamps repairerId (the
 *    caster) AND repairedEnemyIds (e.targets, unfiltered) — Ruiner's Bomb routes to the
 *    former (counterTargetId), Amartya's Defense Shred fans out over the latter.
 *  - on-enemy-cleansed → cleanse-performed where isOpposing(casterId)
 *    (any opposing-side actor's cleanse cast). One enqueue per cast.
 *  - on-enemy-dot-damage → dot-ticked where isOpposing(targetId) (Anemone's
 *    self-heal reacting to ANY opposing actor taking a DoT tick, any dotType). One enqueue per
 *    tick. Stamps eventCtx.victimId = the tick's target (dummy-sink convention) — inert for
 *    Anemone's self-target heal (reactiveRecipients never reads victimId for target==='self').
 *  - on-own-cleanse → cleanse-performed where casterId === ownerId (Cultivator's
 *    ally-repair, Morao's self-repair + Defense Up II). Self-scoped — the OWN-cleanse counterpart
 *    of on-enemy-cleansed. Stamps eventCtx.cleansedAllyIds = e.targets (the actually-cleansed
 *    recipients) so an 'ally'-target reaction fans out to exactly those ids (reactiveRecipients);
 *    a 'self'-target reaction ignores it. One enqueue per qualifying (>= 1 real removal) cast.
 *  - on-enemy-buffed → buff-applied where isOpposing(actorId) (Nuqtu's Terran Bolster III
 *    grant and, at refit 2, her Core Charge I stack, "when an enemy gains a buff"). actorId is
 *    the buff RECIPIENT (events.ts), so this fires once per opposing-side buff application.
 *    Self-target — no eventCtx capture needed.
 *  - on-ally-taunt-gained → buff-applied where !isOpposing(actorId) and buffName === 'Taunt'
 *    (Nifo's Core Charge grant). Owner included. No eventCtx capture: the grant reaches its own
 *    pattern-scoped target.
 *  - on-hp-threshold-crossed → hp-changed where targetId === ownerId and the event is a
 *    DOWNWARD crossing of N (oldPct >= N > newPct), N read from the ability's self
 *    hp-threshold condition (trigger CONFIG — executeIntent scrubs it from the drain-time
 *    gate). No threshold configured → dormant. Self-scoped, per-event (no listener state);
 *    a heal-up re-arms naturally and oncePerCombat (buff/heal) caps re-fires.
 *
 * REGISTRATION ORDER (determinism): the FOCUS/attacker owner is registered FIRST, then team
 * owners in input order; within an owner, slot/text order (the per-owner reactiveAbilities are
 * already in slot/text order from partitionReactiveAbilities). Fixed registration order = fixed
 * listener-fire order = fixed intent-enqueue order.
 *
 * The debuff-inflicted trigger family (on-debuff-inflicted, on-ally-debuff-inflicted,
 * on-other-ally-debuff-inflicted, on-enemy-debuff-inflicted, on-ally-debuffed) additionally gates on
 * `ra.ability.triggerApplicationFilter` via `passesApplicationFilter` below — see that function's
 * doc for what counts as an inflict vs an apply.
 */

/**
 * How many debuff inflictions one `dot-applied` is: one per STACK it landed (owner ruling R28 —
 * each DoT stack is its own debuff, `dotStackCount`). Snakeroot's one "2 stacks of Corrosion" on B
 * is two inflictions, so it wakes a per-debuff reaction twice. The listeners that react per
 * debuff inflicted enqueue this many times (a `debuff-applied` is one); a reaction's own once-per
 * cap still applies at execution (APEX's shield fires once for the whole cast).
 */
/**
 * Reactive grants with no written duration that last until purged (owner ruling R51): Isha and
 * Nayra's round-start Affinity Overrides persist through every turn and are granted again at each
 * round start. Their "removed after attacking / being attacked" buff text is overridden by the
 * ruling. Every other duration-less reactive grant keeps the 1-turn window.
 */
const UNTIL_PURGED_GRANTS: ReadonlySet<string> = new Set([
    'Offensive Affinity Override',
    'Defensive Affinity Override',
]);

/** The 0..1 crit chance of a repair that is not a cast (reactive repairs and both engine leech
 *  procs), from the healer's LIVE crit stats: an always-crit healer crits at 1 whatever lowers its
 *  crit; otherwise its live crit rate, clamped to 0..1. */
export function healCritRateOf(stats: { crit: number; alwaysCrits: boolean }): number {
    return stats.alwaysCrits ? 1 : Math.min(1, Math.max(0, stats.crit / 100));
}

/**
 * Draw the crit for ONE reactive repair and return its multiplier (1 when it does not crit).
 *
 * A repair fired from a reactive/passive trigger crits on its HEALER's crit rate and crit power,
 * exactly like a cast repair (Hayyan's "repairs the ally for 6%" and Salvation's purge repair both
 * crit in game). The draw comes from the healer's own `${ownerId}:reactive-heal-crit` stream —
 * separate from its damage-crit and cast-heal-crit streams, so adding it shifts no other draw —
 * kept combat-lifetime in `procChanceGates`. One draw per repair, shared by every recipient, as a
 * cast repair does. The caller decides WHICH repairs are eligible (see the executor's heal branch).
 */
export function rollReactiveHealCrit(
    ownerId: string,
    ctx: Pick<IntentExecContext, 'procChanceGates' | 'healCritStatsFor'>
): { didCrit: boolean; multiplier: number } {
    const stats = ctx.healCritStatsFor?.(ownerId);
    if (!stats || !ctx.procChanceGates) return { didCrit: false, multiplier: 1 };
    const rate = healCritRateOf(stats);
    const key = `${ownerId}:reactive-heal-crit`;
    let gate = ctx.procChanceGates.get(key);
    if (!gate) {
        gate = makeRateGate(key);
        ctx.procChanceGates.set(key, gate);
    }
    const didCrit = gate(rate);
    return { didCrit, multiplier: didCrit ? 1 + stats.critDamage / 100 : 1 };
}

/** Identity of ONE DoT-conversion roll (Belladonna): the converter's ability, the victim, the
 *  applier whose DoT landed, and the DoT type. Shared by the cast path, which may draw the roll
 *  at the landing (`preDecidedConversions`), and the convert-dot executor, which spends it. */
export function dotConversionKey(
    converterId: string,
    abilityId: string,
    victimId: string,
    applierId: string,
    dotType: string
): string {
    return `${converterId}:${abilityId}:${victimId}:${applierId}:${dotType}`;
}

/**
 * Draw one DoT-conversion roll: the chance is `pctPerPoint`% per point of the CONVERTER's live
 * stat (Belladonna: 1% per 10 Hacking), from the converter's own `${id}:convert` stream, gate
 * kept combat-lifetime in `procChanceGates` under `${ownerId}:${abilityId}`.
 */
export function drawDotConversion(
    ownerId: string,
    abilityId: string,
    cfg: Extract<Ability['config'], { type: 'convert-dot' }>,
    ctx: Pick<IntentExecContext, 'procChanceGates' | 'effectiveStatsFor'>
): boolean {
    const hacking = ctx.effectiveStatsFor?.(ownerId)?.hacking ?? 0;
    const convertRate = Math.min(1, (cfg.chanceFromStat.pctPerPoint * hacking) / 100);
    const convertKey = `${ownerId}:${abilityId}`;
    let convertGate = ctx.procChanceGates?.get(convertKey);
    if (ctx.procChanceGates && !convertGate) {
        // Keyed by owner + purpose — see passesProcChanceGate.
        convertGate = makeRateGate(`${ownerId}:convert`);
        ctx.procChanceGates.set(convertKey, convertGate);
    }
    return convertGate ? convertGate(convertRate) : convertRate >= 1;
}

function dotInflictions(e: { stacks: number }): number {
    return Math.max(0, e.stacks);
}

/**
 * Whether a landed debuff/DoT satisfies a reactive ability's `triggerApplicationFilter` — the
 * split between a status whose source text says "inflicts" and one whose source says "applies"
 * (#593; the user's general rule: a reaction's own verb decides which of the two it sees).
 * `application` is the landed event's own stamp of its source's verb:
 *  - `debuff-applied`: the debuff config's `application`, which also decides how it lands
 *    ('apply' = no hacking-vs-security roll — Provoke, Concentrate Fire, Disable).
 *  - `dot-applied`: the DoT config's `application` — set only where the text says "applies" (the
 *    Burner gear set's Inferno, which lands on the affinity check alone, like an applied debuff).
 * An event with no `application` counts as an inflict (a ship DoT, which the parser never stamps
 * — debuffApplicationFilterTripwire.test.ts's ship-DoT census pins that none is apply-worded — or a
 * debuff shape predating #592, matching the `application === 'apply'` landing branches in
 * playerTurn.ts and this file's reactive debuff executor).
 *
 * `filter === undefined` (a clause with no "inflict"/"apply" verb of its own — Firewall's
 * "when debuffed") takes neither reading and passes unconditionally.
 */
export function passesApplicationFilter(
    filter: 'inflict' | 'apply' | undefined,
    application: 'inflict' | 'apply' | undefined
): boolean {
    if (filter === undefined) return true;
    const inflicted = application !== 'apply';
    return filter === 'inflict' ? inflicted : !inflicted;
}

/**
 * Whether a landed status satisfies a reactive ability's `triggerStatusFilter` (see that field's
 * doc in types/abilities.ts). The caller derives `landedFamily` from the event it holds:
 * `dotFamilyLabel(e.dotType)` (tierless) for a `dot-applied`; `deriveFamilyKey(e.buffName)
 * .familyKey` for a `debuff-applied`, which strips a Roman tier suffix but returns a
 * Bomb/Corrosion/Inferno-prefixed name whole (that field's doc states what this means). Exact,
 * case-sensitive compare: the parser writes the same capitalised family names `dotFamilyLabel`
 * produces. Absent filter → every landed status passes.
 */
function passesStatusFilter(filter: string | undefined, landedFamily: string): boolean {
    return filter === undefined || filter === landedFamily;
}

/**
 * Whether a landed status satisfies a reactive ability's `triggerSourceSlotFilter` (see that
 * field's doc in types/abilities.ts): the event's `sourceSlot` stamp must be one of the listed
 * slots. Absent filter → every landing passes; a present filter never passes an unstamped event.
 */
function passesSourceSlotFilter(
    filter: readonly ('active' | 'charged')[] | undefined,
    sourceSlot: SkillSlot | undefined
): boolean {
    if (filter === undefined) return true;
    return sourceSlot !== undefined && (filter as readonly SkillSlot[]).includes(sourceSlot);
}

/**
 * Whether a counter-attack's hit wakes `ability`. Every reaction other than a counter hears it. A
 * counter does only when it is a "directly damaged as a primary target" one: in game (owner ruling
 * R92), Stalwart A hits Stalwart B → B counters → A counters back → B does not counter again. Other
 * counters (Centurion, Nyxen) never answer a counter (#163) — unruled for them.
 */
function counterAnswersCounters(ability: Ability): boolean {
    return ability.config.type !== 'counter' || ability.config.requirePrimaryTarget === true;
}

export function registerReactiveListeners(args: {
    bus: CombatEventBus;
    perOwner: { ownerId: string; reactiveAbilities: ReactiveAbility[] }[];
    enqueue: (intent: Intent) => void;
    /** True for any actor on the side OPPOSING this listener set's owners. The engine
     *  passes a per-call predicate: the PLAYER registration passes the enemy-side
     *  predicate (opposing = enemy-side); the ENEMY registration passes its negation
     *  (opposing = player-side). This per-call approach ensures an enemy owner's
     *  opposing/ally reactions route against the correct side. */
    isOpposing: (actorId: string) => boolean;
    /** Damaged-ally role lookup for role-filtered ally-damage reactions (Graphite).
     *  Returns the actor's ShipTypeName or undefined (manual actor / no ship picked).
     *  Optional: DPS-mode runs and unit fixtures omit it. */
    roleOf?: (actorId: string) => ShipTypeName | undefined;
    /** Bulwark: same-side ids adjacent to an owner (living, owner excluded; non-positional
     *  → all living same-side allies). Used to gate requireDamagedAllyAdjacent reactions. Optional:
     *  DPS/unit fixtures omit it (→ treat any ally as adjacent). */
    adjacentAllyIdsFor?: (ownerId: string) => string[];
    /** #363 (Fuying): live SELF-status names held by an actor, keyed by actor id and
     *  side-agnostic (the same read `selfBuffNamesForOwners` performs for either team) — gates
     *  `requireDamagedAllyStatus` reactions against the DAMAGED ally. Optional: DPS/unit fixtures
     *  omit it, and its absence makes the gate FAIL (never fire), mirroring `roleOf`'s
     *  unknown-never-matches contract rather than `adjacentAllyIdsFor`'s absent-allows one — a
     *  status gate that silently opened would restore the very defect it exists to fix. */
    statusNamesOf?: (actorId: string) => string[];
    /** How many debuffs an actor carries right now (`actorDebuffCount`) — the count an "N or
     *  more debuffs" gate reads on a cast. Side-agnostic. Read by the `on-enemy-debuff-inflicted` listener to stamp
     *  `debuffVictimDebuffCount`; absent (unit fixtures) → no stamp. */
    debuffCountOf?: (actorId: string) => number;
    /** #363: living same-side ids on `ownerId`'s ACTIVE support-pattern footprint — the
     *  owner's own cell included whenever its pattern covers it (every non-`Not-Self` support
     *  pattern does), which is what lets an owner's OWN shield-destroyed still self-react.
     *  Gates the `patternScoped` reactive family on the AFFECTED-ALLY axis
     *  (`affectedAllyOutsideActivePattern` below). Side-agnostic by key: the engine resolves the
     *  owner's own side, so one closure serves both registrations.
     *
     *  Two distinct answers, deliberately NOT collapsed (the `lowestHpAllyIdFor` lesson — a
     *  missing delegate and a delegate's real "nothing" answer must not be the same value):
     *   - The DELEGATE IS ABSENT (this arg omitted: DPS-less unit fixtures) → no positional view
     *     was supplied at all, so "within the active pattern" cannot be AFFIRMED and the gate is
     *     NOT satisfied. Conservative, mirroring `statusNamesOf`/`roleOf` rather than
     *     `adjacentAllyIdsFor`'s absent-allows rule: a pattern gate that silently opened wherever
     *     the resolver is unwired would restore the very defect it exists to close.
     *   - The delegate RETURNS `undefined` → a real answer: this owner has no active SUPPORT
     *     pattern (or the board is non-positional), so there is no footprint to be inside and
     *     nothing to narrow by. Pass-through, the same handling `footprintFilteredRecipients`
     *     gives the same resolver — and required by the owner ruling recorded at
     *     `supportRecipients.ts` ("`undefined` means DO NOT NARROW … do not split it into two
     *     outcomes", 2026-08-21). A fixture that wants the legacy team-wide reach must therefore
     *     supply `() => undefined` explicitly, which is a real answer rather than an omission. */
    footprintAllyIdsFor?: (ownerId: string) => string[] | undefined;
    /** Owner effective max HP resolver — gates Tenacity's incoming-damage-fraction
     *  filter. Optional: absent → the filter is skipped (no Tenacity in scope). */
    maxHpOf?: (ownerId: string) => number;
    /** Owner live self-HP% — stamped onto an intent woken by a hit on its owner
     *  (`eventCtx.ownerHpPctAtHit`). Optional: absent → the drain gate reads live HP. */
    selfHpPctOf?: (ownerId: string) => number;
    /** Owner live Stasis/Disable — stamped onto every intent as `ownerTurnBlockedAtEvent`.
     *  Optional: absent → never stamped. */
    isTurnBlockedOf?: (ownerId: string) => boolean;
}): void {
    const {
        bus: rawBus,
        perOwner,
        enqueue: enqueueRaw,
        isOpposing,
        roleOf,
        adjacentAllyIdsFor,
        statusNamesOf,
        debuffCountOf,
        footprintAllyIdsFor,
        maxHpOf,
        selfHpPctOf,
        isTurnBlockedOf,
    } = args;
    // Every listener below records which event it is answering (`Intent.eventSeq`,
    // `Intent.answersBombDetonation`).
    const bus: Pick<CombatEventBus, 'on'> = {
        on: (type, listener) =>
            rawBus.on(type, (e) => {
                const outerSeq = listeningEventSeq;
                const outerEvent = listeningEvent;
                listeningEventSeq = seqOfEvent(e);
                listeningEvent = e;
                try {
                    listener(e);
                } finally {
                    listeningEventSeq = outerSeq;
                    listeningEvent = outerEvent;
                }
            }),
    };
    // An intent woken while another resolves is one step deeper in its chain (`Intent.chainDepth`)
    // and inherits its lineage (`Intent.reactionAncestry`); a passive already in that lineage
    // does not fire (`reactionKey`).
    const enqueue = (intent: Intent): void => {
        const reactionAncestry = resolvingIntent
            ? [...(resolvingIntent.reactionAncestry ?? []), reactionKey(resolvingIntent)]
            : [];
        if (reactionAncestry.includes(reactionKey(intent))) {
            reactionChainProbe.lineageDropped++;
            return;
        }
        // A reaction to a hit on its owner judges the owner's HP gate at that hit, once for the
        // whole reaction (Makoli: "When directly damaged while below 40% HP ... repairs 20% ...
        // and inflicts Disable" — her repair must not lift her above 40% before the Disable half
        // is judged).
        const hitOnOwner =
            listeningEvent?.type === 'attacked' && listeningEvent.targetId === intent.ownerId;
        const ownerHpPctAtHit = hitOnOwner ? selfHpPctOf?.(intent.ownerId) : undefined;
        enqueueRaw({
            ...intent,
            ...(ownerHpPctAtHit !== undefined
                ? { eventCtx: { ...intent.eventCtx, ownerHpPctAtHit } }
                : {}),
            chainDepth: resolvingIntent ? (resolvingIntent.chainDepth ?? 0) + 1 : 0,
            reactionAncestry,
            ...(isTurnBlockedOf?.(intent.ownerId) ? { ownerTurnBlockedAtEvent: true } : {}),
            eventSeq: listeningEventSeq ?? 0,
            ...(listeningEvent?.type === 'bomb-detonated' ? { answersBombDetonation: true } : {}),
            ...(currentHitRoot !== undefined ? { hitRoot: currentHitRoot } : {}),
            ...(currentHitSubAttack !== undefined ? { hitSubAttack: currentHitSubAttack } : {}),
        });
    };
    // Same-side ally, OWNER EXCLUDED — for a trigger whose skill text names "another/other
    // ally", or whose subject structurally cannot be the owner (a destroyed ship cannot take the
    // reaction it would grant itself). See the 2026-09-30 "an ally includes the caster" ruling in
    // the trigger doc block above: this helper is the carve-out, not the default. Side-agnostic:
    // `isOpposing` is supplied per registration, so the enemy-side registration resolves its own
    // side's allies with no mirrored branch.
    const isSameSideAlly = (actorId: string, ownerId: string): boolean =>
        !isOpposing(actorId) && actorId !== ownerId;
    /**
     * #363 — "within the active pattern" on the AFFECTED-ALLY axis.
     *
     * A reactive clause that names the pattern scopes its TRIGGER, not its recipient: "when an
     * ally WITHIN THE ACTIVE PATTERN is directly damaged / has their shield destroyed …". So the
     * unit whose damage/shield-loss is being watched must itself stand on the owner's support
     * footprint. Owner-ruled 2026-08-22, as a FAMILY rule — no ship is named here.
     *
     * Opt-in on `patternScoped === true`, which the parser already sets from the clause's own
     * words. Every other reactive short-circuits on the first line and never even consults the
     * resolver, so this is inert for them and costs them nothing.
     *
     * The gate must inspect the AFFECTED ally (the one whose hit set the passive off), NOT the
     * reaction's recipient. Where the recipient IS the affected ally (AEGIS's
     * `on-ally-shield-destroyed` grants, Cultivator's `on-ally-attacked` repair) the two questions
     * coincide; where it is not — Fuying's `on-ally-attacked` Stasis targets the ENEMY, which is
     * never on her own side's footprint at all — a recipient-side check could never scope it.
     * `affectedAllyOutsideActivePattern` below reads the affected ally.
     *
     * Reads only — the listener stays enqueue-only. Fallbacks: see `footprintAllyIdsFor`'s doc.
     */
    const affectedAllyOutsideActivePattern = (
        ability: ReactiveAbility['ability'],
        ownerId: string,
        affectedId: string
    ): boolean => {
        if (ability.patternScoped !== true) return false; // opt-in: every other reactive untouched
        if (footprintAllyIdsFor === undefined) return true; // no positional view → not satisfied
        const footprint = footprintAllyIdsFor(ownerId);
        if (footprint === undefined) return false; // no active support pattern → nothing to narrow
        return !footprint.includes(affectedId);
    };
    for (const { ownerId, reactiveAbilities } of perOwner) {
        for (const ra of reactiveAbilities) {
            const intent: Intent = { ability: ra.ability, sourceSlot: ra.sourceSlot, ownerId };
            switch (ra.ability.trigger) {
                case 'on-crit':
                    bus.on('ability-performed', (e) => {
                        if (e.actorId !== ownerId) return;
                        // A reaction written in the active or charged skill's own text answers
                        // that slot's crits only; a passive-slot reaction answers any slot's.
                        if (
                            ra.sourceSlot !== 'passive' &&
                            e.sourceSlot !== undefined &&
                            e.sourceSlot !== ra.sourceSlot
                        )
                            return;
                        // PER ATTACK, NOT PER TARGET (locked game rule, user-verified in-game
                        // 2026-08-08): a multi-hit skill is N consecutive FULL-WALK attacks, so the
                        // reaction fires N times; an AoE footprint is ONE attack, so it fires ONCE
                        // however many victims crit and heals MORE through the AMOUNT, not the count.
                        //
                        // ONE enqueue per event implements both halves: every emitter EXCEPT the
                        // engine's cast-scoped fallbacks (named below) is per-sub-attack, and on
                        // those `critHits` means the same thing — the critting VICTIMS within THIS
                        // ONE sub-attack.
                        //
                        // The CAST-SCOPED emitters are the engine's fallbacks, and one enqueue is
                        // right for each: the nothing-landed site (engine.ts) can
                        // only carry critPairs 0 (no sub-attack had a victim, and critPairs
                        // increments only inside the per-victim loop). The enemy 0-damage site
                        // (engine.ts) is reached only when a damage ability actually fired
                        // (the deferred payload only exists when deferAbilityPerformedToEngine &&
                        // hasDamageAbility) AND the cast's total damage is 0. For a PARSED kit that
                        // means a multiplier-0 damage ability, and parseHitCount only assigns
                        // hits > 1 on an explicit "attacks N times" phrase — so critHits <= 1 holds
                        // for every ship in docs/ship-skills.csv today, but that is a CORPUS
                        // property, not a structural guarantee: the ability editor exposes
                        // multiplier and hits independently, so a hand-authored multiplier-0,
                        // hits:3 ability would carry critHits > 1 through this same fallback.
                        const critted = (e.critHits ?? 0) > 0 || e.didCrit === true;
                        if (!critted) return;
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                // What this sub-attack actually DELIVERED — post-crit,
                                // post-amplification, post-victim-defence, including a Protection
                                // cascade's redirected chunk and excluding a DoT-transformed
                                // portion. This is the locked `basis:'damage-dealt'` value
                                // (Bloodthirst). Present only on the interleaved positional path,
                                // which is the only path with a funnel to differ from; every other
                                // per-sub-attack emitter falls back to the pre-funnel `damage` it
                                // publishes, which is already this sub-attack's own share.
                                // The CAST-SCOPED fallback emits are the exception — there
                                // `damage` is the cast total, not a share — but harmlessly, since
                                // they carry 0.
                                triggerDamage: e.deliveredDamage ?? e.damage,
                                // Carry this sub-attack's identity to the drain, which runs
                                // after the sub-attack has finished, so it cannot ask the
                                // engine which sub-attack it is in.
                                subAttackIndex: e.subAttackIndex,
                                // The enemies this sub-attack actually CRIT. Without
                                // it an 'enemy'-target reactive debuff ("when this Unit critically
                                // hits, it inflicts X on that enemy" — Enforcer) had no routed
                                // victim at all and the debuff executor fell through to
                                // `ctx.enemy.id`, the vestigial DPS sink, so the debuff never
                                // reached the enemy the cast just crit. Same defect the comment at
                                // the debuff executor documents for `on-debuff-inflicted`; this is
                                // the self-subject half of the pair whose ALLY half (`on-ally-crit`
                                // below) stamps these victims too.
                                //
                                // Stamped ONLY when the event actually carries victims — i.e. from
                                // the POSITIONAL deferred emit. The sibling's `?? [e.targetId]`
                                // fallback is deliberately NOT copied: a victimless infliction is a
                                // NO-OP, so a victimless stamp has nothing true to say.
                                // Deliberately NOT `counterTargetId`: that field is a "retaliate
                                // against a named counterparty" channel whose consumers (the
                                // `counter` executor, the hp/shield-basis reactive) BAIL when it is
                                // absent, and on-crit has no counterparty — stamping it would flip
                                // those from no-op to firing. Team-symmetric: both sides' positional
                                // apply emits through the same `emitDeferredAbilityPerformed`.
                                //
                                // Scoped to `debuff` intents (same shape as the `on-destroyed`
                                // listener below, which stamps `counterTargetId` only for the
                                // purge/debuff/damage reaction kinds that need a counterparty).
                                // The reactive `damage` executor ALSO reads `critVictimIds`, where
                                // it fans a rider out over every crit victim; on-crit riders route
                                // to the first living opposing actor instead, and
                                // subAttackProcGates.integration.test.ts locks that cardinality
                                // ("an AoE footprint is one attack … the rider hits once", R3).
                                // Re-pointing on-crit DAMAGE is a separate behaviour change with
                                // its own locked test, so it is deliberately out of scope here.
                                ...(ra.ability.config.type === 'debuff' &&
                                e.critVictimIds &&
                                e.critVictimIds.length > 0
                                    ? { critVictimIds: e.critVictimIds }
                                    : {}),
                            },
                        });
                    });
                    break;
                case 'on-deal-damage':
                    bus.on('ability-performed', (e) => {
                        // Fires on the OWNER's own damage-dealing attack. runPlayerTurn emits one
                        // ability-performed per SUB-ATTACK: a multi-hit skill is N consecutive
                        // full-walk attacks, so this fires N times, once
                        // per sub-attack that DELIVERED damage. An AoE footprint is ONE attack and
                        // fires once however many victims it hits. Riders: Burner's Inferno,
                        // Warpstrike's duration-reduction, Zeolite's purge. There is no
                        // once-per-turn guard, and adding one would be wrong — per-sub-attack IS
                        // the intended cardinality (pinned by
                        // perSubAttackEvents.integration.test.ts). The while-debuffed requirement
                        // is an ability condition (self-debuff), enforced at drain via
                        // gateConditions.
                        if (e.actorId !== ownerId) return;
                        // Gate on what the sub-attack actually DELIVERED, not on the
                        // pre-funnel display number. `e.damage` is playerTurn's `directDamage`,
                        // computed once per cast against the anchor's defence profile and never
                        // shown the incoming funnel at all. So a sub-attack fully shaved by an
                        // incoming-block proc, or fully deferred into a DoT by a transform, still
                        // carried a positive `damage` and still fired its riders off a hit that
                        // landed for nothing.
                        //
                        // `deliveredDamage` (events.ts) is the post-funnel number. Per funnel
                        // leg, what counts as delivered:
                        //   - DoT transform          NO  (engine.ts subtracts transformedToDot)
                        //   - incoming-block shave   NO  (engine.ts shaves before the number
                        //                                is even recorded)
                        //   - shield absorption      YES (incomingRecorded is captured at
                        //                                engine.ts, before the shield/HP split —
                        //                                a shield-soaked hit is still on-screen damage)
                        //   - Protection redirect    YES (positionalApply.ts adds the diverted
                        //                                chunk back — that hit did land, just on
                        //                                someone else)
                        //   - Barrier nullification  YES (engine.ts books it as delivered anyway)
                        // So only a DoT transform or an incoming-block shave silences these riders.
                        // A shield-soaked, Barrier-nullified, or Protection-redirected hit still
                        // fires them.
                        //
                        // It is emitted ONLY on the interleaved positional path, so the `??` chain
                        // leaves every NON-positional path unchanged: such a path has no funnel, so
                        // its two bases cannot disagree. A DPS run is positional and takes the
                        // `deliveredDamage` basis like any other. Riders affected: Burner (Inferno),
                        // Warpstrike (duration-reduction), Zeolite (purge). Pinned by
                        // onDealDamageDeliveredBasis.integration.test.ts.
                        if ((e.deliveredDamage ?? e.damage ?? 0) <= 0) return;
                        // Capture the owner's own attack target, and the sub-attack's primary
                        // targets, so a reactive DoT rider (Burner's on-deal-damage Inferno) lands
                        // on every primary target actually hit — the real positional victims —
                        // instead of the ctx-level fallback, which is a NO-OP.
                        // A roster-less run is not constructible (the normalization boundary refuses
                        // an absent/empty roster), so a DPS run routes the rider to the real victim.
                        // Non-DoT riders (Warpstrike duration-reduction) ignore victimId, so this is
                        // inert there.
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                victimId: e.targetId,
                                dealtVictimIds:
                                    e.victimIds && e.victimIds.length > 0
                                        ? e.victimIds
                                        : [e.targetId],
                                primaryVictimIds:
                                    e.primaryVictimIds && e.primaryVictimIds.length > 0
                                        ? e.primaryVictimIds
                                        : [e.targetId],
                                // See the on-crit listener above.
                                subAttackIndex: e.subAttackIndex,
                            },
                        });
                    });
                    break;
                case 'on-charged-cast':
                    bus.on('skill-fired', (e) => {
                        // Self-scoped: THIS owner performed its CHARGED skill. The skill-fired
                        // event carries slot:'active'|'charged' (events.ts). Team-agnostic —
                        // enemy actors run the same turn path and emit skill-fired too; the
                        // ownerId guard self-scopes per registered owner. One enqueue per cast.
                        if (e.actorId === ownerId && e.slot === 'charged') enqueue(intent);
                    });
                    break;
                case 'on-attack-cast': {
                    // Self-scoped, once per OWN cast that is an attack, after the cast resolves
                    // (Mamma Maglienza: "after attacking"). `skill-fired` opens the cast before
                    // anything resolves, so it only arms the bracket; an `ability-performed` of
                    // the owner carrying damage marks the cast as an attack (a non-damage cast
                    // emits none with damage > 0; a hit a Barrier or shield soaks still counts —
                    // it was thrown); `turn-ended` closes the bracket and enqueues. An extra
                    // action is its own turn bracket, so it is its own cast. Reactive damage
                    // (counters, procs) rides `reactive-damage-performed` and never marks it.
                    let castOpen = false;
                    let castAttacked = false;
                    bus.on('skill-fired', (e) => {
                        if (e.actorId !== ownerId) return;
                        castOpen = true;
                        castAttacked = false;
                    });
                    bus.on('ability-performed', (e) => {
                        if (castOpen && e.actorId === ownerId && (e.damage ?? 0) > 0)
                            castAttacked = true;
                    });
                    bus.on('turn-ended', (e) => {
                        if (e.actorId !== ownerId) return;
                        const fire = castOpen && castAttacked;
                        castOpen = false;
                        castAttacked = false;
                        if (fire) enqueue(intent);
                    });
                    break;
                }
                case 'on-enemy-charged-cast':
                    bus.on('skill-fired', (e) => {
                        // Opposing-scoped mirror of on-charged-cast. Team-agnostic: player
                        // registration's isOpposing = enemy side; enemy registration's = player
                        // side. Capture the casting enemy as the reaction target via the existing
                        // counterTargetId field so the purge/debuff executors route onto THAT
                        // enemy (zero executor change). Self-effects (FrontLine shield) ignore it.
                        if (isOpposing(e.actorId) && e.slot === 'charged')
                            enqueue({
                                ...intent,
                                eventCtx: { ...intent.eventCtx, counterTargetId: e.actorId },
                            });
                    });
                    break;
                case 'on-debuff-inflicted':
                    bus.on('debuff-applied', (e) => {
                        // `inDebuffInflictedReactionChain` breaks a self-chain: Warden's "when this
                        // Unit inflicts a Debuff → Out. Damage Down II" follow-up is ITSELF a debuff
                        // and must not re-wake this listener. It is a special case of the lineage
                        // rule (`reactionKey`), which the enqueue wrapper also applies; it stays
                        // for listener-level fixtures. The guard skips only
                        // the abilities already in the infliction's reaction chain, so the owner's
                        // OTHER on-debuff-inflicted abilities still see a reactive infliction
                        // (Insidiousness on Warden's Out. Damage Down II), and debuffs from
                        // other reactive triggers (on-crit's Crit Shred feeding an
                        // on-debuff-inflicted charge) chain here like cast inflictions.
                        // The debuffed enemy rides along as `debuffVictimId` so the reactive
                        // damage branch (Insidiousness) hits the enemy this infliction actually
                        // landed on rather than falling through to the first living opposing
                        // actor. Every other consumer of this trigger ignores the field.
                        // `passesApplicationFilter`: Warden's own clause reads "inflicts" (filter
                        // 'inflict') so her Provoke-only active (an apply) does not wake this
                        // listener — only her inflicted Corrosion does. Yuyan's sibling clause
                        // reads "applying" (filter 'apply') and is gated the other way.
                        // `e.targetId !== ownerId`: a debuff a unit puts on ITSELF is not one it
                        // inflicts or applies.
                        if (
                            e.sourceId === ownerId &&
                            e.targetId !== ownerId &&
                            !inDebuffInflictedReactionChain(
                                e.debuffInflictedReactionChain,
                                ra.ability.id
                            ) &&
                            passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            ) &&
                            passesStatusFilter(
                                ra.ability.triggerStatusFilter,
                                deriveFamilyKey(e.buffName).familyKey
                            ) &&
                            passesSourceSlotFilter(ra.ability.triggerSourceSlotFilter, e.sourceSlot)
                        )
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    debuffVictimId: e.targetId,
                                    debuffInflictedReactionChain: e.debuffInflictedReactionChain,
                                    ...inflictionReactionCtx(e),
                                },
                            });
                    });
                    bus.on('dot-applied', (e) => {
                        // The same self-chain guard as the debuff-applied arm above: a DoT an
                        // on-debuff-inflicted reaction lands (Ripper's Inferno II) never re-wakes
                        // that reaction, and still reaches the owner's other abilities on this
                        // trigger. One enqueue per stack landed (`dotInflictions`).
                        if (
                            e.sourceId === ownerId &&
                            !inDebuffInflictedReactionChain(
                                e.debuffInflictedReactionChain,
                                ra.ability.id
                            ) &&
                            passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            ) &&
                            passesStatusFilter(
                                ra.ability.triggerStatusFilter,
                                dotFamilyLabel(e.dotType)
                            ) &&
                            passesSourceSlotFilter(ra.ability.triggerSourceSlotFilter, e.sourceSlot)
                        )
                            for (let i = 0; i < dotInflictions(e); i++)
                                enqueue({
                                    ...intent,
                                    eventCtx: {
                                        ...intent.eventCtx,
                                        debuffVictimId: e.targetId,
                                        debuffInflictedReactionChain:
                                            e.debuffInflictedReactionChain,
                                        ...inflictionReactionCtx(e),
                                    },
                                });
                    });
                    break;
                case 'on-ally-debuff-inflicted':
                    bus.on('debuff-applied', (e) => {
                        // Owner included, see the ruling in the trigger doc block above — so this
                        // fires on the owner's OWN debuff cast too, alongside on-debuff-inflicted.
                        // Every opposing actor is still excluded (an opposing actor is never an
                        // ally). `viaAllyDebuffInflictedReaction` + `sourceId === ownerId` breaks a
                        // SELF-chain: an on-ally-debuff-inflicted reaction whose own application is
                        // itself a qualifying infliction must not re-enter this listener. Keyed per
                        // (owner, trigger), so it also silences the owner's OTHER abilities on this
                        // trigger — stricter than the lineage rule (`reactionKey`), which covers the
                        // self-chain on its own; kept pending a ruling (the corrosionToAcidicDecay
                        // Belladonna case chains fine — her convert-dot executor never emits a new
                        // debuff-applied/dot-applied, so it never reaches this guard at all). A
                        // two-ship ping-pong (A's reaction waking B's, B's waking A's back) is ended
                        // by the lineage rule.
                        // Oleander's own clause reads "inflicts" (filter 'inflict' —
                        // passesApplicationFilter) so an ally's applied Concentrate Fire gives her
                        // nothing; only an ally's inflicted debuff charges her Charged Skill.
                        if (
                            !isOpposing(e.sourceId) &&
                            !(e.sourceId === ownerId && e.viaAllyDebuffInflictedReaction) &&
                            passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        )
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    damagedAllyId: e.sourceId,
                                    // The inflicting ally's cast is the root, for
                                    // `Ability.oncePerRootCast`.
                                    inflictorId: e.sourceId,
                                    ...inflictionReactionCtx(e),
                                },
                            });
                    });
                    bus.on('dot-applied', (e) => {
                        // Team DoT applications emit dot-applied with the team sourceId — an ally
                        // DoT infliction triggers this listener exactly as an ally debuff does. Same
                        // self-chain guard as the debuff-applied arm above. One enqueue per stack
                        // landed (`dotInflictions`) — Belladonna's `convert-dot` included: each new
                        // stack takes its own conversion roll.
                        if (
                            !isOpposing(e.sourceId) &&
                            !(e.sourceId === ownerId && e.viaAllyDebuffInflictedReaction) &&
                            passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        ) {
                            for (let i = 0; i < dotInflictions(e); i++)
                                enqueue({
                                    ...intent,
                                    eventCtx: {
                                        ...intent.eventCtx,
                                        damagedAllyId: e.sourceId,
                                        inflictorId: e.sourceId,
                                        ...inflictionReactionCtx(e),
                                        // Belladonna's convert-dot executor needs the
                                        // actual victim, DoT type and entry of THIS
                                        // application.
                                        victimId: e.targetId,
                                        dotType: e.dotType,
                                        ...(e.appliedSeq !== undefined
                                            ? { dotAppliedSeq: e.appliedSeq }
                                            : {}),
                                    },
                                });
                        }
                    });
                    break;
                case 'on-other-ally-debuff-inflicted':
                    // Owner-EXCLUDED sibling of on-ally-debuff-inflicted (Provider — #590): the
                    // skill text says "another/other ally", so isSameSideAlly (not !isOpposing)
                    // is the gate. eventCtx.debuffVictimId carries the debuff's own victim
                    // ("that enemy") — read by both the reactive `damage` executor's
                    // counterTargetId-then-debuffVictimId fallback and the `debuff` executor's
                    // identical fallback, so a damage clause and a debuff clause riding this same
                    // trigger both land on the enemy the ally's debuff actually hit.
                    //
                    // Two Providers answer each other under the lineage rule (`reactionKey`, owner
                    // ruling 2026-10-06): A's skill inflicts → B answers → A answers B's debuff
                    // (A's passive is not yet in that chain) → B, already in it, stops.
                    bus.on('debuff-applied', (e) => {
                        // Provider's own clause reads "inflicts" (filter 'inflict') — an ally's
                        // applied Provoke does not wake this listener; passesApplicationFilter's
                        // doc covers the undefined-filter and undefined-`e.application` defaults.
                        if (
                            isSameSideAlly(e.sourceId, ownerId) &&
                            passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        )
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    debuffVictimId: e.targetId,
                                    inflictorId: e.sourceId,
                                    ...inflictionReactionCtx(e),
                                },
                            });
                    });
                    bus.on('dot-applied', (e) => {
                        // An ally's DoT landing counts as a debuff inflicted per stack landed
                        // (`dotInflictions`) — same guard as the debuff-applied arm above (an
                        // applied DoT — Burner's Inferno — does not; see passesApplicationFilter's
                        // doc).
                        if (
                            isSameSideAlly(e.sourceId, ownerId) &&
                            passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        )
                            for (let i = 0; i < dotInflictions(e); i++)
                                enqueue({
                                    ...intent,
                                    eventCtx: {
                                        ...intent.eventCtx,
                                        debuffVictimId: e.targetId,
                                        inflictorId: e.sourceId,
                                        ...inflictionReactionCtx(e),
                                    },
                                });
                    });
                    break;
                case 'on-enemy-debuff-inflicted': {
                    // VICTIM-scoped, inflictor-agnostic (R16, APEX): any debuff or DoT landing on
                    // an opposing actor, whoever inflicted it — the owner, an ally, anyone. One
                    // enqueue per debuff landed: one per `debuff-applied`, one per stack of a
                    // `dot-applied` (`dotInflictions`). The landed enemy rides along as
                    // `debuffVictimId` (a debuff reaction lands "on that enemy"), with its debuff
                    // count as of THAT landing — the k-th of a DoT's n stacks reads the count less
                    // the n−1−k stacks after it, so "3 or more debuffs" fires on the stack that
                    // brings the enemy to 3, not on all of them. The self-chain guard is
                    // `on-debuff-inflicted`'s, a special case of the lineage rule (`reactionKey`):
                    // Block Shield landing never wakes Block Shield, while the owner's OTHER
                    // reactions on this trigger still see it. The inflictor and the reaction stamp
                    // ride along so `Ability.oncePerRootCast` can name the cast that set it off.
                    const onLanded = (
                        e: {
                            sourceId: string;
                            targetId: string;
                            application?: 'inflict' | 'apply';
                            debuffInflictedReactionChain?: readonly string[];
                            reactive?: true;
                            duringTurnOf?: string;
                            reactionFiringId?: number;
                        },
                        inflictions: number
                    ): void => {
                        if (
                            !isOpposing(e.targetId) ||
                            inDebuffInflictedReactionChain(
                                e.debuffInflictedReactionChain,
                                ra.ability.id
                            ) ||
                            !passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        )
                            return;
                        const count = debuffCountOf?.(e.targetId);
                        for (let k = 0; k < inflictions; k++) {
                            const countAtK =
                                count === undefined ? undefined : count - (inflictions - 1 - k);
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    debuffVictimId: e.targetId,
                                    debuffInflictedReactionChain: e.debuffInflictedReactionChain,
                                    inflictorId: e.sourceId,
                                    ...inflictionReactionCtx(e),
                                    ...(countAtK !== undefined
                                        ? { debuffVictimDebuffCount: countAtK }
                                        : {}),
                                },
                            });
                        }
                    };
                    bus.on('debuff-applied', (e) => onLanded(e, 1));
                    bus.on('dot-applied', (e) => onLanded(e, dotInflictions(e)));
                    break;
                }
                case 'on-enemy-dot-stacks-crossed': {
                    // VICTIM-scoped, inflictor-agnostic (Snakeroot, R43/R43b/R90/R112): count the
                    // DoT stacks INFLICTED on each enemy this combat and fire once for every
                    // multiple of `everyDotStacks` a landing passes (3 → 9 at step 4 is two). The
                    // count is cumulative — expiry and cleanse never lower it — and only landed
                    // stacks reach it: a resisted stack emits no landing event. Each enemy is
                    // counted on its own.
                    const step =
                        ra.ability.config.type === 'damage'
                            ? ra.ability.config.everyDotStacks
                            : undefined;
                    const inflictedSoFar = new Map<string, number>();
                    const onStacksAdded = (targetId: string, added: number): void => {
                        if (!step || added <= 0 || !isOpposing(targetId)) return;
                        const before = inflictedSoFar.get(targetId) ?? 0;
                        const after = before + added;
                        inflictedSoFar.set(targetId, after);
                        const crossed = Math.floor(after / step) - Math.floor(before / step);
                        for (let k = 0; k < crossed; k++)
                            enqueue({
                                ...intent,
                                eventCtx: { ...intent.eventCtx, debuffVictimId: targetId },
                            });
                    };
                    // A Bomb is not a damage-over-time effect (owner ruling R112): its stacks
                    // never count. A Toxic Overflow spread's Corrosion lands through
                    // `dot-applied` too, so its `corrosion-spread` announcement adds nothing.
                    bus.on('dot-applied', (e) => {
                        if (e.dotType !== 'bomb') onStacksAdded(e.targetId, e.stacks);
                    });
                    break;
                }
                case 'on-ally-crit-dot':
                    bus.on('dot-applied', (e) => {
                        // Owner-excluded (Crocus's "another ally") — see the trigger doc block's
                        // on-ally-crit-dot entry. One enqueue per qualifying infliction EVENT.
                        // A Bomb is not a damage-over-time effect, so a critical Bomb never fires
                        // it.
                        if (
                            e.viaCrit &&
                            e.dotType !== 'bomb' &&
                            isSameSideAlly(e.sourceId, ownerId)
                        ) {
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    // Capture the ally's ACTUAL victim so the reactive `dot`
                                    // executor lands "on that enemy" (the positional victim the
                                    // ally hit), not the ctx-level fallback (a NO-OP).
                                    victimId: e.targetId,
                                    dotType: e.dotType,
                                },
                            });
                        }
                    });
                    break;
                case 'on-self-crit-dot':
                    bus.on('dot-applied', (e) => {
                        // Wisteria: self-subject sibling of on-ally-crit-dot above — THIS unit's
                        // OWN crit-cast DoT infliction (sourceId === ownerId), not an ally's, of
                        // the family its clause names (`triggerStatusFilter`: "inflicts Corrosion
                        // with a critical hit" → Corrosion only). One enqueue per qualifying
                        // infliction event.
                        if (
                            e.viaCrit &&
                            e.sourceId === ownerId &&
                            passesStatusFilter(
                                ra.ability.triggerStatusFilter,
                                dotFamilyLabel(e.dotType)
                            )
                        ) {
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    // Land the injected DoT on the SAME enemy this cast just hit
                                    // (the reactive `dot` executor's victimId seam), not the
                                    // ctx-level fallback (a NO-OP).
                                    victimId: e.targetId,
                                    dotType: e.dotType,
                                },
                            });
                        }
                    });
                    break;
                case 'on-ally-critically-repaired':
                    // A reactive repair that crit (`reactive-heal-performed.critHits`) is a crit
                    // repair for this listener too; a reaction that repairs and crits is ended by
                    // the lineage rule (`reactionKey`), not here.
                    bus.on('reactive-heal-performed', (e) => {
                        if (e.casterId === ownerId && (e.critHits ?? 0) >= 1) enqueue(intent);
                    });
                    bus.on('heal-performed', (e) => {
                        // The OWNER's own crit repair (Hermes: "when it critically repairs an
                        // ally"): own cast and >= 1 critting draw. One enqueue per qualifying
                        // cast.
                        //
                        // #446, owner ruling 2026-08-31: a critical SELF-repair procs it too — no
                        // non-self recipient requirement. Same ruling as Font of Power's (#444),
                        // asked separately rather than induced from it. `casterId === ownerId` is
                        // NOT part of that ruling and stays: this is the owner's OWN repair, not
                        // any ally's.
                        if (e.casterId === ownerId && (e.critHits ?? 0) >= 1) {
                            enqueue(intent);
                        }
                    });
                    break;
                case 'on-any-ally-critically-repaired':
                    // A reactive repair's crit counts too (`reactive-heal-performed.perTarget`
                    // carries `didCrit` on every recipient of a crit repair); the lineage rule
                    // (`reactionKey`) ends a crit-repair reaction that itself repairs and crits.
                    bus.on('reactive-heal-performed', (e) => {
                        if (
                            e.perTarget.some(
                                (pt) => pt.didCrit === true && !isOpposing(pt.targetId)
                            )
                        ) {
                            enqueue(intent);
                        }
                    });
                    bus.on('heal-performed', (e) => {
                        // Pallas: "after an ally is critically repaired" — any caster's repair that
                        // crit on a ship of the owner's side, the owner included. Keyed on the
                        // RECIPIENT's side: an opposing healer's crit lands on its own side and
                        // never qualifies. One enqueue per qualifying cast.
                        const critOnOwnSide = e.perTarget
                            ? e.perTarget.some(
                                  (pt) => pt.didCrit === true && !isOpposing(pt.targetId)
                              )
                            : (e.critHits ?? 0) >= 1 && !isOpposing(e.casterId);
                        if (critOnOwnSide) enqueue(intent);
                    });
                    break;
                case 'on-own-repair-to-ally': {
                    // The OWNER's own repair (Font of Power). One enqueue per qualifying
                    // repair, one proc-gate roll per repair event (a redirect's repair shares its
                    // parent's — `eventCtx.repairEventSeq`); the buff grant fans out to every
                    // repaired recipient via eventCtx.repairedRecipientIds, the caster included.
                    //
                    // ⚠️ The trigger's NAME is a misnomer since #444 — "to-ally" no longer
                    // qualifies anything. It is deliberately NOT renamed: the string is an
                    // `Ability.trigger` value and ability configs can be persisted, where a
                    // renamed key would read back as an unmatched trigger and fail SILENTLY.
                    //
                    // WHAT QUALIFIES IS SHAPE-SCOPED, and each shape's rule is a different kind of
                    // claim — do not "harmonize" them:
                    //  - buff (Font of Power): ANY recipient, the caster alone included. Owner
                    //    ruling 2026-08-31, "procs on all heals, including self heals" (#444).
                    //  - `overheal` basis (Abundant Renewal, Chimei's redirect): sized by what the
                    //    repair WASTED, so it needs waste — the caster's own included (#442). An
                    //    enqueue is a proc-gate roll, so a repair that wasted nothing must not
                    //    burn one. That requirement is ENGINEERING, not a ruling.
                    //  - anything else (none exists today): >= 1 non-self recipient.
                    const cfgType = intent.ability.config.type;
                    const sizedByOverheal =
                        (cfgType === 'heal' || cfgType === 'shield') &&
                        intent.ability.config.basis === 'overheal';
                    const enqueueForOwnRepair = (
                        casterId: string,
                        perTarget: { targetId: string; overheal?: number }[],
                        aggregateOverheal: number,
                        repairEventSeq: number
                    ) => {
                        if (casterId !== ownerId) return;
                        // Every recipient, the caster included (#444). Non-empty whenever the
                        // repair landed on anyone, which is what keeps the buff branch off its
                        // no-recipients fallthrough to `ctx.playerIds` — see the NOTE there.
                        const repaired = perTarget.map((pt) => pt.targetId);
                        const reachedAnAlly = repaired.some((t) => t !== ownerId);
                        if (
                            repaired.length === 0 ||
                            (!reachedAnAlly &&
                                !(cfgType === 'buff') &&
                                !(sizedByOverheal && aggregateOverheal > 0))
                        ) {
                            return;
                        }
                        // Per-recipient clipped over-repair, THE CASTER INCLUDED (owner ruling
                        // 2026-08-31 — see the eventCtx field docs). Drives Abundant Renewal's
                        // per-recipient shield; absent (legacy single-target emit with no
                        // perTarget) -> the executor falls back to the aggregate overhealAmount +
                        // healing.targetId.
                        const overhealByRecipient: Record<string, number> = {};
                        for (const pt of perTarget) {
                            if ((pt.overheal ?? 0) > 0) {
                                overhealByRecipient[pt.targetId] = pt.overheal as number;
                            }
                        }
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                // Who the repair REACHED — a different question from what it
                                // wasted, and self-inclusive since #444. Font of Power's grant
                                // list.
                                repairedRecipientIds: repaired,
                                repairEventSeq,
                                overhealAmount: aggregateOverheal,
                                ...(Object.keys(overhealByRecipient).length > 0
                                    ? { overhealByRecipient }
                                    : {}),
                            },
                        });
                    };
                    bus.on('heal-performed', (e) => {
                        const perTarget =
                            e.perTarget ?? e.targets.map((targetId) => ({ targetId }));
                        // A cast heal can be self-inclusive and multi-recipient (`target:
                        // 'all-allies'` hands the caster its own side, itself included —
                        // playerTurn.ts), and per the 2026-08-31 rulings the caster's own wasted
                        // share counts. So this is the cast's TOTAL waste, unfiltered — which is
                        // also what the legacy no-`perTarget` emit's raw aggregate already was.
                        // The reactive arm below computes it the same way.
                        const aggregateOverheal = e.perTarget
                            ? e.perTarget.reduce((sum, pt) => sum + (pt.overheal ?? 0), 0)
                            : (e.overheal ?? 0);
                        enqueueForOwnRepair(
                            e.casterId,
                            perTarget,
                            aggregateOverheal,
                            listeningEventSeq ?? 0
                        );
                    });
                    // #434: a repair performed from a LIVE TRIGGER is still a repair this owner
                    // performed — owner ruling 2026-08-30, posed as Cultivator's on-ally-damaged
                    // passive repair with Font of Power and Abundant Renewal equipped: both fire.
                    //
                    // CHAIN SAFETY. This is the SECOND subscriber to an event whose emit site
                    // requires each new one to re-establish termination for itself (the Ruiner
                    // precedent at the `case 'on-enemy-repaired'` listener below). The argument:
                    //  1. Only a `type: 'heal'` reaction re-emits reactive-heal-performed. A
                    //     `shield` reaction emits shield-applied (which grants BUFFS, not shields,
                    //     so it cannot chain back here); a `buff` reaction emits nothing.
                    //  2. A heal<->heal cycle therefore needs two DISTINCT heal-type abilities on
                    //     this trigger.
                    //  3. The corpus has exactly one (Chimei's R2 redirect, #435), and the guard
                    //     below excludes an ability from its OWN output — which kills the only
                    //     cycle that exists, the length-1 self-loop.
                    //  4. The lineage rule (`reactionKey`) ends any future second one; the guard
                    //     below is its special case for this listener.
                    //
                    // The guard is deliberately SELF-exclusion and not an emit suppression: owner
                    // ruling 2026-08-30 is that the redirect's own over-repair is still shielded by
                    // Abundant Renewal and still reaches Font of Power. Only a SECOND redirect is
                    // forbidden. Suppressing the emit (the fromPurgeEvent pattern) would blind
                    // those observers too.
                    //
                    // The redirect's repair is part of the repair whose waste it redirected (owner
                    // ruling R169), so it carries that repair's `repairEventSeq` rather than its
                    // own: Font of Power answers both with one roll.
                    bus.on('reactive-heal-performed', (e) => {
                        if (e.casterId === ownerId && e.sourceAbilityId === intent.ability.id) {
                            return;
                        }
                        const redirectedFrom =
                            resolvingIntent?.ownerId === e.casterId &&
                            resolvingIntent.ability.trigger === 'on-own-repair-to-ally'
                                ? resolvingIntent.eventCtx?.repairEventSeq
                                : undefined;
                        enqueueForOwnRepair(
                            e.casterId,
                            e.perTarget,
                            // SELF-INCLUSIVE, mirroring the cast arm — see the eventCtx docs.
                            e.perTarget.reduce((sum, pt) => sum + (pt.overheal ?? 0), 0),
                            redirectedFrom ?? listeningEventSeq ?? 0
                        );
                    });
                    break;
                }
                case 'on-shield-applied':
                    bus.on('shield-applied', (e) => {
                        // Granter-scoped (the event keys on the acting granter): THIS owner
                        // applied a shield (Resonating Fury). One enqueue per CAST -> one proc-gate
                        // roll; the grant fans out to every RESOLVED recipient via
                        // eventCtx.shieldRecipientIds (mirrors on-own-repair-to-ally/repairedRecipientIds).
                        //
                        // #418: the rule is NOT "every recipient whose pool GREW" — a grant onto a
                        // saturated pool resolves onto its recipient and lists it, so this
                        // reaction fires there too.
                        // The 0-recipient guard below stays defensive-only: the engine cannot build
                        // such an event, since a recipient is listed exactly when the emit gate opens.
                        if (e.granterId !== ownerId) return;
                        if (e.recipientIds.length === 0) return;
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                shieldRecipientIds: e.recipientIds,
                            },
                        });
                    });
                    break;
                case 'on-ally-crit':
                    bus.on('ability-performed', (e) => {
                        // A same-side actor's critting attack — owner included, see the ruling in
                        // the trigger doc block above. Every opposing actor is excluded: an
                        // opposing crit is NOT an ally crit, even though a walked enemy emits
                        // ability-performed too.
                        if (isOpposing(e.actorId)) return;
                        // ONE enqueue per ATTACK that crit, NOT one per critting (hit, victim)
                        // pair. The corpus clauses all read "when an ally critically hits an enemy,
                        // this Unit <does X>" — X is a single reaction to the attack: Hermes gains
                        // 1 charge, Howler cleanses 1 debuff from the ally, Sentinel repairs the
                        // ally once. A 3-victim AoE that crits twice is still ONE ally crit.
                        //
                        // "ATTACK" here means SUB-ATTACK: a `hits: N`
                        // skill is N consecutive full-walk attacks emitting N ability-performed
                        // events, so an ally critting on 2 of 3 sub-attacks fires this TWICE. The
                        // (hit, victim) collapse is what this one-enqueue-per-event shape guards: a
                        // single-hit 3-victim AoE that crits two victims still fires ONCE. Both
                        // halves are pinned by perSubAttackEvents.integration.test.ts. SELF-target
                        // riders (Hermes's charge) behave the SAME as ally-routed ones (Hermes's
                        // Everliving Regeneration grant to the critting ally): `on-ally-crit` is
                        // NOT in PER_HIT_REACTIVE_TRIGGERS, so oncePerAttackGuardKey does not
                        // collapse them across sub-attacks. This one-enqueue-per-event shape is
                        // the whole collapse, and it is enough. Locked by
                        // hermesOncePerAttack.integration.test.ts.
                        if (!e.didCrit && (e.critHits ?? 0) === 0) return;
                        // The enemies actually crit. `critVictimIds` is present only on the
                        // POSITIONAL deferred emit; the single-target inline emit omits it, where
                        // `targetId` IS the sole possible crit victim — hence the fallback.
                        const critVictimIds =
                            e.critVictimIds && e.critVictimIds.length > 0
                                ? e.critVictimIds
                                : [e.targetId];
                        // Stamp the crit-ing ally via damagedAllyId (Howler) so an 'ally'-target
                        // reactive (cleanse/buff/heal — Sentinel's repair) lands on
                        // THAT ally, mirroring the on-ally-debuffed/on-ally-purged siblings. ALSO
                        // stamp the crit VICTIMS so an 'enemy'-target reactive damage hits "that
                        // enemy" — every enemy the ally crit (Sentinel's 60% lands on each), NOT
                        // the cast's selected anchor, which in an AoE may never have crit at all.
                        // `counterTargetId` stays stamped (first crit victim) as the single-victim
                        // channel every other consumer already reads.
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                damagedAllyId: e.actorId,
                                counterTargetId: critVictimIds[0],
                                critVictimIds,
                            },
                        });
                    });
                    // An ally's PASSIVE damage crits count too (owner ruling 53): a critting
                    // counter-attack or reactive proc — Nyxen's counter, Chakara's round-start hit —
                    // wakes the same reaction, once per critting hit, routed to that hit's victim.
                    // Sentinel's own proc cannot crit, so his reaction never re-wakes itself.
                    bus.on('reactive-damage-performed', (e) => {
                        if (isOpposing(e.sourceId) || e.didCrit !== true) return;
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                damagedAllyId: e.sourceId,
                                counterTargetId: e.targetId,
                                critVictimIds: [e.targetId],
                            },
                        });
                    });
                    break;
                case 'start-of-round':
                    bus.on('round-started', () => enqueue(intent));
                    break;
                case 'start-of-turn':
                    bus.on('turn-started', (e) => {
                        // Self-scoped: THIS owner's own turn began. turn-started fires once per
                        // actor (both sides run the same turn path), so the ownerId guard scopes
                        // it per registered owner — team-agnostic, like on-charged-cast.
                        if (e.actorId === ownerId) enqueue(intent);
                    });
                    break;
                case 'end-of-turn':
                    bus.on('turn-ended', (e) => {
                        // Self-scoped: THIS owner's own turn ended. turn-ended fires once per
                        // actor (engine.ts), so the ownerId guard scopes it per owner — mirror
                        // of start-of-turn (which rides turn-started).
                        if (e.actorId === ownerId) enqueue(intent);
                    });
                    break;
                case 'end-of-round':
                    // Global, like start-of-round: every round-ended enqueues this owner's intent
                    // (Rhodium's end-of-round purge). Gating handled in the executor.
                    bus.on('round-ended', () => enqueue(intent));
                    break;
                case 'on-bomb-detonated':
                    // Demolisher: stamp the bomb VICTIM's id + the burst's own damage into
                    // eventCtx so the reactive `damage` executor's `adjacent-enemies`
                    // branch can anchor its fan-out on the bombed enemy (NOT the owner)
                    // and scale the splash off the bomb's own payout rather than the owner's
                    // attack; the charge executor removes the charges from that same enemy.
                    // Both fields are existing eventCtx channels (on-attacked already
                    // stamps them for the counter-routing / damage-taken-basis consumers) — this
                    // listener is just a second writer, gated by its own distinct event type.
                    bus.on('bomb-detonated', (e) => {
                        // Only react to a bomb that exploded on an ENEMY (opposing this owner) —
                        // the corpus clauses are "When a Bomb explodes on an enemy…". Without
                        // this, an own-side bomb burst (e.g. an enemy's Bomb on a player ally)
                        // would fire the splash and mis-resolve the anchor against the wrong
                        // roster (adjacentOpposingIdsFor falls back to the FULL opposing roster
                        // when the anchor isn't found there). Mirrors the isOpposing guard every
                        // sibling on-enemy-* case above uses.
                        if (!isOpposing(e.victimId)) return;
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                victimId: e.victimId,
                                triggerDamage: e.damage,
                            },
                        });
                    });
                    break;
                case 'on-self-bomb-detonated':
                    // Lingshe: DETONATOR-scoped — fires only when THIS owner ACTIVELY caused the
                    // burst ("When this Unit detonates a Bomb it gains Stealth"). The
                    // `detonatorId` field names the detonating caster (detonate()/positional
                    // detonate → the caster; reduceBombsOnVictim → the countdown-reduce caster) and
                    // is UNDEFINED for a natural countdown-0 expiry, which nobody detonates. Keys off
                    // `detonatorId`, NOT `actorId` (the bomb's original applier) — so a bomb Lingshe
                    // detonates that some OTHER ship applied still grants her Stealth, and a bomb
                    // SHE applied that expires naturally (or another ship detonates) does not.
                    // Team-symmetric: any owner registered on either side gates identically.
                    bus.on('bomb-detonated', (e) => {
                        if (e.detonatorId === ownerId) enqueue(intent);
                    });
                    break;
                case 'on-own-echoing-burst-detonated':
                    // #345 (Valkyrie): APPLIER-scoped — fires only when an Echoing Burst THIS
                    // owner applied detonates, and only on an opposing holder ("When an Echoing
                    // Burst explodes on an ENEMY …"). Rides its own `accumulator-detonated` event,
                    // so a Bomb burst can never reach it.
                    //
                    // Keys off `actorId` (the accumulator's applier), unlike the sibling
                    // `on-self-bomb-detonated`, which keys off `detonatorId`. A timed expiry has
                    // no detonator, so applier-scope is the only reading of "her own burst".
                    //
                    // The `isOpposing` guard is what excludes an ally-side burst: a SECOND
                    // Valkyrie's Echoing Burst detonating on one of the owner's own ships is not
                    // "on an enemy" — and being a different applier, it fails the actorId check
                    // too. Team-symmetric: `isOpposing` resolves relative to the registered owner.
                    //
                    // Stamps the burst payout as `triggerDamage`: the repair's basis is
                    // `damage-dealt` ("repair 5% of damage dealt"), which reads exactly that
                    // channel — the same lane the on-bomb-detonated listener stamps for
                    // Demolisher's splash. `victimId` is stamped for symmetry with that listener
                    // (no corpus consumer routes off it here — the repair goes to the owner's own
                    // side, self + lowest-HP ally).
                    bus.on('accumulator-detonated', (e) => {
                        if (e.actorId !== ownerId) return;
                        if (!isOpposing(e.victimId)) return;
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                victimId: e.victimId,
                                triggerDamage: e.damage,
                            },
                        });
                    });
                    break;
                case 'on-stasis-applied':
                    bus.on('control-applied', (e) => {
                        // Defiant: the OWNER's OWN Stasis application (own-cast scoped). The
                        // existing `shield` follow-up applies the grant — no new executor branch.
                        if (e.effect === 'stasis' && e.casterId === ownerId) enqueue(intent);
                    });
                    break;
                case 'on-attacked':
                    bus.on('attacked', (e) => {
                        // Target-scoped: fires when THIS OWNER is attacked. Per-HIT — the engine
                        // emits one event per hit. The ability's triggerCritFilter discriminates
                        // on the hit's own crit outcome:
                        // 'crit' → critting hits only, 'non-crit' → non-critting only,
                        // absent → every hit. The intent is per-EVENT (not the shared const):
                        // eventCtx captures the attacker for "on that enemy" counter routing.
                        if (e.targetId !== ownerId) return;
                        if (e.notDirectDamage) return;
                        if (e.fromCounter && !counterAnswersCounters(ra.ability)) return;
                        const filter = ra.ability.triggerCritFilter;
                        if (filter === 'crit' && !e.didCrit) return;
                        if (filter === 'non-crit' && e.didCrit) return;
                        // "directly damaged as a primary target" (Stalwart's buff): a covered hit
                        // of an area pattern does not count.
                        if (ra.ability.triggerPrimaryTargetOnly && e.isPrimaryTarget !== true)
                            return;
                        // What the owner actually TOOK from this hit — owner ruling 2026-09-03,
                        // the basis for BOTH consumers below. `?? e.damage` serves a hand-built
                        // event only. Read `attacked.takenDamage`'s doc in `events.ts`.
                        const taken = e.takenDamage ?? e.damage;
                        const fracGate = ra.ability.requireIncomingDamageFracOfMaxHp;
                        if (fracGate !== undefined) {
                            const maxHp = maxHpOf?.(ownerId);
                            if (taken === undefined || !maxHp || taken <= fracGate * maxHp) return;
                        }
                        enqueue({
                            ...intent,
                            eventCtx: {
                                counterTargetId: e.attackerId,
                                didCrit: e.didCrit,
                                triggerDamage: taken,
                                isPrimaryTarget: e.isPrimaryTarget,
                                shieldWasHit: e.shieldWasHit,
                                // Which of the attacker's consecutive attacks this hit
                                // belonged to. Read ONLY by `oncePerAttackGuardKey` — the per-hit
                                // cardinality this trigger fans out at is unchanged (and correct:
                                // incoming effects resolve per hit, R2).
                                subAttackIndex: e.subAttackIndex,
                                reactiveHitId: e.reactiveHitId,
                            },
                        });
                    });
                    break;
                case 'on-debuffed':
                    // Self-scoped: fires when THIS owner receives a debuff — a timed debuff, or a
                    // DoT once per stack landed (`dotInflictions`, R26/R28: every stack is a
                    // debuff, and an incoming effect rolls once per occurrence, so Firewall's proc
                    // is drawn per stack). Firewall's implant text ("when debuffed") names no verb,
                    // so it carries no triggerApplicationFilter and both arms pass it
                    // unconditionally (passesApplicationFilter's doc).
                    bus.on('debuff-applied', (e) => {
                        if (
                            e.targetId !== ownerId ||
                            !passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        )
                            return;
                        // A verdict drawn at the landing (Firewall, R149) rides to the executor.
                        const preDecidedProc = e.preDecidedProcs?.[ra.ability.id];
                        enqueue(
                            preDecidedProc === undefined
                                ? intent
                                : { ...intent, eventCtx: { preDecidedProc } }
                        );
                    });
                    bus.on('dot-applied', (e) => {
                        if (
                            e.targetId !== ownerId ||
                            !passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        )
                            return;
                        for (let i = 0; i < dotInflictions(e); i++) {
                            const preDecidedProc = e.preDecidedProcsPerStack?.[i]?.[ra.ability.id];
                            enqueue(
                                preDecidedProc === undefined
                                    ? intent
                                    : { ...intent, eventCtx: { preDecidedProc } }
                            );
                        }
                    });
                    break;
                case 'on-ally-debuffed': {
                    // Victim-scoped: a debuff landed on a same-side unit (Hayyan) — owner
                    // included, see the ruling in the trigger doc block above. A timed debuff
                    // fires once, a DoT once per stack landed (`dotInflictions`, R26/R28). Route
                    // the reactive repair to that unit via damagedAllyId. Excludes every opposing
                    // actor. Hayyan's own clause reads "inflicted" (filter 'inflict' —
                    // passesApplicationFilter) so an enemy applying Provoke, or the Burner set's
                    // applied Inferno, to her ally gives her nothing.
                    const onAllyDebuffed = (
                        e: {
                            sourceId: string;
                            targetId: string;
                            application?: 'inflict' | 'apply';
                            reactive?: true;
                            duringTurnOf?: string;
                            reactionFiringId?: number;
                        },
                        times: number
                    ) => {
                        if (
                            isOpposing(e.targetId) ||
                            !passesApplicationFilter(
                                ra.ability.triggerApplicationFilter,
                                e.application
                            )
                        )
                            return;
                        for (let i = 0; i < times; i++)
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    damagedAllyId: e.targetId,
                                    // The debuffed ally is the victim and the inflictor's cast the
                                    // root, for `Ability.oncePerRootCast`.
                                    debuffVictimId: e.targetId,
                                    inflictorId: e.sourceId,
                                    ...inflictionReactionCtx(e),
                                },
                            });
                    };
                    bus.on('debuff-applied', (e) => onAllyDebuffed(e, 1));
                    bus.on('dot-applied', (e) => onAllyDebuffed(e, dotInflictions(e)));
                    break;
                }
                case 'on-ally-shield-destroyed':
                    bus.on('shield-destroyed', (e) => {
                        // Victim-scoped: a same-side unit's shield pool was fully depleted (AEGIS).
                        // "an ally within the Active pattern" INCLUDES the owner itself — AEGIS's
                        // support pattern is centered on itself and its active shields itself, so a
                        // destroyed SELF shield must self-react (grant + cleanse on AEGIS). Hence
                        // same-side (self OR ally) via !isOpposing, NOT isSameSideAlly (which
                        // excludes the owner). Opposing victims never route here. The footprint
                        // filter (footprintFilteredRecipients) keeps it pattern-scoped, and the
                        // owner sits in its own pattern's origin cell. Route the grant/cleanse to
                        // that unit via damagedAllyId (reused from on-ally-debuffed/on-ally-crit).
                        if (isOpposing(e.victimId)) return;
                        // #363: the clause scopes its TRIGGER — the unit whose shield was
                        // destroyed must stand on the owner's own support footprint. The owner's
                        // cell is part of that footprint for every non-`Not-Self` support pattern,
                        // so the self-reaction the comment above describes is preserved.
                        if (affectedAllyOutsideActivePattern(ra.ability, ownerId, e.victimId)) {
                            return;
                        }
                        enqueue({
                            ...intent,
                            eventCtx: { ...intent.eventCtx, damagedAllyId: e.victimId },
                        });
                    });
                    break;
                case 'on-debuff-resisted':
                    bus.on('debuff-resisted', (e) => {
                        // Self-scoped on the RESISTER. `debuff-resisted` carries targetId = the
                        // unit that resisted (either side: cast-side, reactive-side, and the
                        // Block-Debuff auto-resist all emit it). Route the inflictor
                        // (e.sourceId) as counterTargetId so a damage reaction (Vindicator's
                        // on-resist HP proc) retaliates against THAT enemy. When the resist carries
                        // no source, enqueue the bare intent — buff consumers (Lockdown) are
                        // source-agnostic and still fire; a source-requiring damage reaction no-ops
                        // downstream (triggers.ts damage branch). all-allies recipient routing
                        // happens in the buff executor.
                        if (e.targetId !== ownerId) return;
                        // Roll-only (#591): a Block-Debuff auto-resist or an affinity-disadvantage
                        // `apply` draws no hacking-vs-security gate, so it is not a resist the
                        // RESISTER's own reactions see — Prophet's R2+ extra action, Vindicator's
                        // HP-basis retaliation, and the Lockdown implant's Buff Protection grant
                        // all gate on the roll.
                        if (e.viaLandingRoll !== true) return;
                        enqueue(
                            e.sourceId !== undefined
                                ? {
                                      ...intent,
                                      eventCtx: {
                                          ...intent.eventCtx,
                                          counterTargetId: e.sourceId,
                                          // Carries the attack identity to the drain, which runs
                                          // once per turn and cannot ask the engine which
                                          // sub-attack it is in. Without it Vindicator's proc fell
                                          // to the `'x'` key and a 2-hit enemy cast that it
                                          // resisted TWICE retaliated once — #413 wired this on the
                                          // sibling `on-enemy-debuff-resisted` listener but not
                                          // here, leaving the family rule half-applied.
                                          subAttackIndex: e.subAttackIndex,
                                      },
                                  }
                                : intent
                        );
                    });
                    break;
                case 'on-own-debuff-resisted':
                    bus.on('debuff-resisted', (e) => {
                        // Inflictor-scoped mirror of on-debuff-resisted above: fires when a debuff
                        // THIS unit inflicted (e.sourceId === ownerId) is resisted by its target.
                        // Route the resister (e.targetId) as counterTargetId so a reaction could
                        // target them; Ravager's Hacking Module Overdrive grant is self-target and
                        // ignores this, but future inflictor-side reactions may need it.
                        if (e.sourceId !== ownerId) return; // inflictor-scoped (the mirror)
                        enqueue(
                            e.targetId !== undefined
                                ? {
                                      ...intent,
                                      eventCtx: {
                                          ...intent.eventCtx,
                                          counterTargetId: e.targetId,
                                          // "A sub-attack is a separate attack, in the same turn,
                                          // in ALL the scenarios" (owner, 2026-08-28) — so this
                                          // listener threads the identity like both siblings. INERT
                                          // for the corpus today: its only consumer is Ravager,
                                          // which is single-hit, and Enforcer (the one multi-hit
                                          // ship) has no inflictor-scoped reaction. Wired for the
                                          // rule, not for a ship.
                                          subAttackIndex: e.subAttackIndex,
                                      },
                                  }
                                : intent
                        );
                    });
                    break;
                case 'on-enemy-debuff-resisted':
                    bus.on('debuff-resisted', (e) => {
                        // #413 Xcellence: "When an enemy resists a debuff infliction". The subject
                        // is the RESISTER and the object carries no possessive, so this is scoped on
                        // the resister's SIDE and is deliberately blind to `e.sourceId` — an ally's
                        // debuff being resisted procs it exactly like the owner's own does. That is
                        // the whole defect this trigger exists to fix: she was wired to
                        // `on-own-debuff-resisted`, which drops every ally-inflicted resist.
                        //
                        // Team-symmetric by construction: `isOpposing` is the owner's own view of
                        // the board, so an enemy-side Xcellence watches the PLAYER roster resist.
                        if (!isOpposing(e.targetId)) return;
                        // Roll-only (locked ruling). A Block-Debuff auto-resist and an
                        // affinity-disadvantage `apply` both short-circuit WITHOUT drawing the
                        // hacking-vs-security gate, and a resist that was never rolled is not a
                        // resist this reaction sees. The flag is stamped at each decision site and
                        // travels on the event — see `debuff-resisted.viaLandingRoll` for why it
                        // must never be re-derived here.
                        if (e.viaLandingRoll !== true) return;
                        // The RESISTER is the retaliation target: the damage hits each enemy that
                        // resisted (owner ruling, 2026-08-28). Note this is the opposite routing
                        // from `on-debuff-resisted`, which retaliates at the INFLICTOR — there the
                        // owner is the one who resisted, here the owner is a bystander.
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                counterTargetId: e.targetId,
                                // The cast the resisted infliction belongs to, for
                                // `Ability.oncePerRootCast` (`rootCastKey`).
                                ...(e.sourceId !== undefined ? { inflictorId: e.sourceId } : {}),
                                ...inflictionReactionCtx(e),
                                // Carries the attack identity to the drain, which runs once per
                                // turn and cannot ask the engine which sub-attack it is in. Absent
                                // on the non-positional path (its debuff loop resolves the whole
                                // cast in one call), where the guard key falls back to `'x'` and
                                // the proc stays turn-collapsed.
                                subAttackIndex: e.subAttackIndex,
                            },
                        });
                    });
                    break;
                case 'on-ally-debuff-resisted':
                    bus.on('debuff-resisted', (e) => {
                        // Prophet (#591): "When an ally resists a debuff infliction from an
                        // enemy" — BOTH ends are scoped, unlike every sibling above. The resister
                        // (e.targetId) must be same-side, owner INCLUDED — "an ally" includes the
                        // caster, unlike on-enemy-debuff-resisted's opposing scope.
                        if (isOpposing(e.targetId)) return;
                        // The inflictor (e.sourceId) must be OPPOSING — only an enemy's infliction
                        // counts. An undefined source (a display-only resist with no attributable
                        // inflictor) can never satisfy "from an enemy".
                        if (e.sourceId === undefined || !isOpposing(e.sourceId)) return;
                        // Roll-only — same viaLandingRoll gate as on-enemy-debuff-resisted: a
                        // Block-Debuff auto-resist or an affinity-disadvantage `apply` draws no
                        // roll and must not proc.
                        if (e.viaLandingRoll !== true) return;
                        // Self-target grant (the owner's own bonus) — no eventCtx capture needed.
                        // One enqueue per resisted debuff, matching debuff-resisted's existing
                        // per-debuff cardinality.
                        enqueue(intent);
                    });
                    break;
                case 'on-ally-attacked':
                    bus.on('attacked', (e) => {
                        // Same-side scoped: fires when ANY same-side actor is hit — per HIT
                        // (the engine emits one event per hit) — owner included, see the
                        // ruling in the trigger doc block above; only every opposing actor is
                        // excluded. triggerCritFilter discriminates on the hit's own crit outcome,
                        // same contract as on-attacked. roleFilter (Graphite) matches the DAMAGED
                        // ally's role category; an unknown role never matches (conservative — a manual actor
                        // with no ship picked keeps role-filtered reactions dormant rather than
                        // inflating numbers); an EMPTY filter array is treated as absent (any
                        // ally), not never-match.
                        if (isOpposing(e.targetId)) return;
                        if (e.notDirectDamage) return;
                        if (e.fromCounter && !counterAnswersCounters(ra.ability)) return;
                        const filter = ra.ability.triggerCritFilter;
                        if (filter === 'crit' && !e.didCrit) return;
                        if (filter === 'non-crit' && e.didCrit) return;
                        const roles = ra.ability.roleFilter;
                        if (
                            roles &&
                            roles.length > 0 &&
                            !matchesRoleCategory(roleOf?.(e.targetId), roles)
                        ) {
                            return;
                        }
                        // Bulwark: fire only when the DAMAGED ally is adjacent to this owner. A
                        // ship is never adjacent to itself, so the explicit `e.targetId ===
                        // ownerId` check below rejects the owner's own hit even though
                        // on-ally-attacked otherwise includes the owner (the ruling above).
                        // `adjacentAllyIdsFor` is optional — a registration that omits it (the
                        // Bulwark implant in a non-positional mode) has no delegate to exclude the
                        // owner on its own, so this explicit check is what covers that case; a
                        // registration that DOES supply the delegate never returns the owner from
                        // it either, so the two checks agree. Pure read (listener stays
                        // enqueue-only).
                        if (ra.ability.requireDamagedAllyAdjacent) {
                            if (e.targetId === ownerId) return;
                            if (
                                adjacentAllyIdsFor &&
                                !adjacentAllyIdsFor(ownerId).includes(e.targetId)
                            ) {
                                return;
                            }
                        }
                        // #363 Fuying R3/R4: fire only when the DAMAGED ally is currently holding
                        // the named status ("when an ally IN Stealth … is directly damaged").
                        // Being hit does not consume Stealth (owner-ruled), so the live read at
                        // reaction time is the whole rule — no snapshot, no pre/post-hit ordering,
                        // and no cap: every qualifying hit reacts, because the clause names none.
                        // EXACT name match, so 'Attack Up I' is never satisfied by 'Attack Up II'.
                        // Helper absent → the gate FAILS (unlike requireDamagedAllyAdjacent above,
                        // which allows) — see statusNamesOf's contract. Pure read; the listener
                        // stays enqueue-only.
                        const requiredStatus = ra.ability.requireDamagedAllyStatus;
                        if (
                            requiredStatus !== undefined &&
                            !(statusNamesOf?.(e.targetId) ?? []).includes(requiredStatus)
                        ) {
                            return;
                        }
                        // #363: "…within the active pattern…" — the DAMAGED ally must stand
                        // on the owner's own support footprint. Family-wide, opt-in on
                        // `patternScoped`; see affectedAllyOutsideActivePattern.
                        if (affectedAllyOutsideActivePattern(ra.ability, ownerId, e.targetId)) {
                            return;
                        }
                        // Per-event intent: counterTargetId routes counter-inflictions to the
                        // attacker (Guardian's Provoke); damagedAllyId routes 'ally'-target
                        // payloads to exactly the hit ally (Cultivator/Refine/Graphite).
                        enqueue({
                            ...intent,
                            eventCtx: {
                                counterTargetId: e.attackerId,
                                damagedAllyId: e.targetId,
                                // See the on-attacked listener — read only by
                                // `oncePerAttackGuardKey`.
                                subAttackIndex: e.subAttackIndex,
                                reactiveHitId: e.reactiveHitId,
                            },
                        });
                    });
                    break;
                case 'on-destroyed':
                    bus.on('ship-destroyed', (e) => {
                        // Self-scoped: THIS owner was destroyed (mirrors on-crit's own-id scoping).
                        // Killer-targeted reactions (Faust's PURGE, Martyrdom's DEBUFF, Paracelsus's
                        // HP-scaled retaliation DAMAGE) fire only on a direct death
                        // (`isDirectDeath`) and route to the killer (counterTargetId = e.killerId). Salvation's
                        // self-destruct HEAL (and any other on-destroyed reaction) fires on ANY
                        // death, unchanged.
                        if (e.actorId !== ownerId) return;
                        // "Upon being destroyed by direct damage" on any payload (Paracelsus's
                        // Everliving Regeneration II grant): see `isDirectDeath`.
                        if (ra.ability.triggerRequiresDirectDeath && !isDirectDeath(e)) return;
                        // fromOwnDeath: marks this as the owner's OWN death reaction so the
                        // dead-owner drain gate (executeIntent) lets it through even though the
                        // owner is now destroyed (Martyrdom's killer-Disable, Salvation's heal,
                        // Paracelsus's retaliation).
                        if (
                            ra.ability.config.type === 'purge' ||
                            ra.ability.config.type === 'debuff' ||
                            ra.ability.config.type === 'damage'
                        ) {
                            if (!isDirectDeath(e)) return;
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    counterTargetId: e.killerId,
                                    fromOwnDeath: true,
                                },
                            });
                        } else {
                            enqueue({
                                ...intent,
                                eventCtx: { ...intent.eventCtx, fromOwnDeath: true },
                            });
                        }
                    });
                    break;
                case 'on-ally-destroyed':
                    bus.on('ship-destroyed', (e) => {
                        // Owner-excluded (a destroyed ship cannot take the extra-action grant) —
                        // see the trigger doc block's on-ally-destroyed entry.
                        if (!isSameSideAlly(e.actorId, ownerId)) return;
                        // The action that destroyed it, for `oncePerRootCast` (see the
                        // on-enemy-destroyed stamp below).
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                inflictorId: e.killerId ?? e.actorId,
                                deathAction: deathActionInScope(),
                                ...inflictionReactionCtx(e),
                            },
                        });
                    });
                    break;
                case 'on-enemy-destroyed':
                    bus.on('ship-destroyed', (e) => {
                        // Opposing-scoped: fires when any opposing-side actor is destroyed.
                        // For the player call: the enemy attackers.
                        // For the enemy call: any player actor. One enqueue per destruction event.
                        // Meiying: stamp victimId = the slain actor so (a) an
                        // `adjacent-enemies`-target
                        // debuff twin (Stasis) can anchor its fan-out on the KILLED enemy's own
                        // neighbours (the debuff executor's adjacent-enemies branch below), and
                        // (b) the drain-time `killed-enemy-had-debuff` condition can read the
                        // slain unit's OWN debuff store (recordDestroyed runs before this event
                        // fires and never clears it) rather than the fight-wide enemy-debuff
                        // count. An ability with `oncePerRootCast` also reads `inflictorId` and
                        // the infliction-reaction stamp, through `passesOncePerRootCastGate`;
                        // every other on-enemy-destroyed ability ignores the stamped fields it
                        // has no use for.
                        //
                        // An owner-worded kill clause ("upon destroying an enemy" — Meiying,
                        // Valiant, Gallant …; `triggerKillerScope`) fires only on a death the
                        // owner dealt: `killerId` names the lethal attacker, or a Bomb's applier;
                        // a DoT-tick batch names nobody. The slain enemy's debuff count (named
                        // debuffs + DoT entries) is read HERE, at the death, because the death
                        // itself consumes its Bombs before the reaction drains.
                        if (!isOpposing(e.actorId)) return;
                        if (ra.ability.triggerKillerScope === 'owner' && e.killerId !== ownerId)
                            return;
                        // "On kill, the Boss clears Pressing Onslaught": see `isDirectDeath`.
                        if (ra.ability.triggerRequiresDirectDeath && !isDirectDeath(e)) return;
                        const killedDebuffs = debuffCountOf?.(e.actorId);
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                victimId: e.actorId,
                                // The action that destroyed it, for `oncePerRootCast`: the
                                // killer's cast, or the reaction the death landed in. A death
                                // with no killer (a DoT tick) is keyed on the victim's own turn.
                                inflictorId: e.killerId ?? e.actorId,
                                ...inflictionReactionCtx(e),
                                ...(killedDebuffs !== undefined
                                    ? { killedEnemyDebuffCount: killedDebuffs }
                                    : {}),
                            },
                        });
                    });
                    break;
                case 'on-enemy-repaired': {
                    // Opposing-scoped. Capture the repairer id so the charge branch can (a)
                    // count repairs per source for an everyNthEvent gate and (b) target THAT
                    // enemy. Harmless for Zosimos's self-gain intent (it ignores repairerId).
                    // ALSO stamp counterTargetId = the repairer (Ruiner's Bomb
                    // routes here like every other "on that enemy" counter-infliction — the
                    // debuff branch's existing `counterTargetId` route picks
                    // this up for free) and repairedEnemyIds = the healed set (Amartya's "that
                    // defender" Defense Shred fans out to every healed enemy instead).
                    const onEnemyRepair = (casterId: string, targets: string[]) => {
                        if (!isOpposing(casterId)) return;
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                repairerId: casterId,
                                counterTargetId: casterId,
                                repairedEnemyIds: targets,
                            },
                        });
                    };
                    bus.on('heal-performed', (e) => onEnemyRepair(e.casterId, e.targets));
                    // A REACTIVE repair is still "an enemy performing a repair" (Ruiner's Bomb).
                    // Reactive heals emit `reactive-heal-performed`, never `heal-performed`, so
                    // this second subscription is what lets these riders see the reaction-healers
                    // (Heliodor's on-damaged self-repair, Cultivator's on-ally-damaged repair),
                    // which repair many times a round and never via heal-performed.
                    //
                    // CHAIN SAFETY. Sansi's rider is itself a repair ("When an enemy is directly
                    // repaired, limited to 3 times per round, this Unit repairs 5% ..."), so it
                    // emits reactive-heal-performed and wakes the other side's on-enemy-repaired
                    // listeners, an opposing Sansi's included. Two things bound that cycle:
                    //  1. The lineage rule (`reactionKey`, R86): a clause already in an intent's
                    //     `reactionAncestry` is dropped, so Sansi A -> Sansi B -> Sansi A ends
                    //     before A repairs a second time in one chain.
                    //  2. Her `maxPerRound` (3) caps her firings across separate chains.
                    // `sansiMirrorRepairChain.integration.test.ts` pins (1) on a mirror board.
                    // The other riders here (Ruiner's Bomb and Overload, Zosimos's charge, Nayra's
                    // debuff, Amartya's Defense Shred, Synaptic Resonance's Speed Up) do not
                    // repair, so they cannot extend a chain through this event.
                    bus.on('reactive-heal-performed', (e) =>
                        onEnemyRepair(
                            e.casterId,
                            e.perTarget.map((pt) => pt.targetId)
                        )
                    );
                    break;
                }
                case 'on-enemy-dot-damage':
                    bus.on('dot-ticked', (e) => {
                        // Anemone: opposing-scoped reaction to an ENEMY-side actor taking a DoT
                        // TICK (any dotType). One enqueue per STACK that ticked (owner ruling R45:
                        // each DoT stack is its own damage-over-time effect, so 3 Corrosion stacks
                        // and 1 Inferno are four repairs); `e.stacks` is the tick group's summed
                        // ticking stacks. Stamp victimId = the tick's real target — Anemone's
                        // heal is SELF-target, so `reactiveRecipients` resolves it to
                        // [intent.ownerId] regardless (target==='self' branch never reads
                        // victimId); the stamp exists for parity with the sibling cases and for any
                        // future non-self consumer of this trigger.
                        if (isOpposing(e.targetId))
                            for (let i = 0; i < Math.max(0, e.stacks); i++)
                                enqueue({
                                    ...intent,
                                    eventCtx: { ...intent.eventCtx, victimId: e.targetId },
                                });
                    });
                    break;
                case 'on-enemy-cleansed': {
                    // Opposing-scoped: any opposing-side actor's cleanse — a cast one
                    // (`cleanse-performed`) or one its passive performs (`reactive-cleanse-
                    // performed`: Nuqtu's start-of-turn, Purifier's on-damaged, AEGIS, Hermes,
                    // Howler). A duration cut (`mode: 'reduce-duration'` — Heliodor) removes
                    // nothing and is not a cleanse.
                    const onEnemyCleanse = (casterId: string, targets: string[]) => {
                        if (!isOpposing(casterId)) return;
                        // Grif's damage reaction hits EACH cleansed enemy once per cast (owner
                        // ruling 2026-09-30): one enqueue per DISTINCT id in e.targets, routed via
                        // counterTargetId so the damage branch's single-victim resolution lands on
                        // that specific cleansed enemy — the cleanser itself only when it was among
                        // the cleansed (a cleanse that touches the caster and an ally hits both).
                        // `new Set` collapses a target listed twice (a cast with two cleanse
                        // abilities that both cleanse the same enemy) to one hit — one hit per
                        // cleansed enemy per cast, not per removed debuff.
                        if (ra.ability.config.type === 'damage') {
                            for (const targetId of new Set(targets)) {
                                enqueue({
                                    ...intent,
                                    eventCtx: {
                                        ...intent.eventCtx,
                                        counterTargetId: targetId,
                                    },
                                });
                            }
                            return;
                        }
                        // Every other on-enemy-cleansed consumer (Pestilence's dot, Arum's debuff,
                        // Larkspur/Yarrow's self buff) fires ONCE per cast: single enqueue stamped
                        // with counterTargetId = the cleanser and cleansedEnemyIds = e.targets (the
                        // enemies whose debuffs were actually removed) so a reactive `dot` ability
                        // (target 'all-enemies') fans Corrosion II out over ALL cleansed enemies —
                        // mirrors on-own-cleanse's cleansedAllyIds.
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                counterTargetId: casterId,
                                cleansedEnemyIds: targets,
                            },
                        });
                    };
                    bus.on('cleanse-performed', (e) => onEnemyCleanse(e.casterId, e.targets ?? []));
                    bus.on('reactive-cleanse-performed', (e) => {
                        if (e.mode === 'reduce-duration') return;
                        onEnemyCleanse(
                            e.casterId,
                            e.perTarget.map((t) => t.targetId)
                        );
                    });
                    break;
                }
                case 'on-enemy-buffed': {
                    // One trigger per skill action that grants buffs, however many recipients or
                    // buffs it covers: an active or charged cast (the grants a granter's own turn
                    // raises, outside any reaction), or one named firing — a reaction clause, a
                    // passive's per-turn gain, a passive riding the cast (R175), a combat-start
                    // grant (`buff-applied.grantKey`).
                    // A gain that names neither is its own trigger.
                    let turnSeq = 0;
                    let turnActor: string | undefined;
                    let lastCastSeq = -1;
                    const seenActions = new Set<string>();
                    bus.on('turn-started', (e) => {
                        turnSeq++;
                        turnActor = e.actorId;
                    });
                    bus.on('turn-ended', () => {
                        turnActor = undefined;
                    });
                    bus.on('buff-applied', (e) => {
                        // Opposing-scoped: any opposing-side actor RECEIVING a timed buff
                        // (e.actorId is the recipient — events.ts). For the player call: an
                        // enemy attacker gaining a self-buff. For the enemy call: a player actor
                        // gaining one. Nuqtu's self-cleanse + Terran Bolster III are both
                        // self-target — no eventCtx capture needed.
                        if (!isOpposing(e.actorId)) return;
                        if (e.grantKey !== undefined) {
                            if (seenActions.has(e.grantKey)) return;
                            seenActions.add(e.grantKey);
                        } else if (
                            e.reactive !== true &&
                            turnActor === (e.granterId ?? e.actorId)
                        ) {
                            if (lastCastSeq === turnSeq) return;
                            lastCastSeq = turnSeq;
                        }
                        enqueue(intent);
                    });
                    break;
                }
                case 'on-enemy-taunt-gained':
                    bus.on('buff-applied', (e) => {
                        // Opposing-scoped AND buff-name-filtered mirror
                        // of on-enemy-buffed — Amartya's "When an enemy defender gains Taunt, this
                        // Unit inflicts 2 stacks of Exposed on that defender" needs the Taunt-
                        // specific gate (on-enemy-buffed fires for ANY buff, unfiltered).
                        // Stamp counterTargetId = e.actorId (the defender that GAINED Taunt — the
                        // buff-applied recipient), NOT victimId: Exposed builds as a `type:'debuff'`
                        // ability (mirrors its sibling Defense Shred), and the debuff executor
                        // (executeIntent, cfg.type === 'debuff') routes single-target "on that
                        // enemy" reactions via eventCtx.counterTargetId — it never reads
                        // eventCtx.victimId (that field is consumed only by the dot/convert-dot
                        // branches). counterTargetId is exactly the field on-enemy-repaired/
                        // on-enemy-cleansed/on-enemy-charged-cast already use for this same
                        // single-recipient routing shape — without it the debuff executor has no
                        // target at all and NO-OPS.
                        if (isOpposing(e.actorId) && e.buffName === 'Taunt')
                            enqueue({
                                ...intent,
                                eventCtx: { ...intent.eventCtx, counterTargetId: e.actorId },
                            });
                    });
                    break;
                case 'on-ally-taunt-gained':
                    bus.on('buff-applied', (e) => {
                        // Same-side, owner included ("an ally" includes self), and filtered on
                        // the Taunt name — Nifo's "When an ally gains Taunt". The grant's
                        // recipients come from its own target, so no eventCtx is stamped.
                        if (!isOpposing(e.actorId) && e.buffName === 'Taunt') enqueue(intent);
                    });
                    break;
                case 'on-own-cleanse':
                    bus.on('cleanse-performed', (e) => {
                        // Self-scoped: THIS owner performed the cleanse (Cultivator/Morao). Stamp
                        // cleansedAllyIds = e.targets (the actually-cleansed recipient ids,
                        // unfiltered) so an 'ally'-target repair (Cultivator's "that ally") fans
                        // out to exactly those recipients via reactiveRecipients; a 'self'-target
                        // repair/buff (Morao) routes to the owner regardless and ignores it. One
                        // enqueue per qualifying cast (cleanse-performed is already suppressed
                        // when 0 debuffs were removed on both sides — see events.ts).
                        if (e.casterId === ownerId)
                            enqueue({
                                ...intent,
                                eventCtx: { ...intent.eventCtx, cleansedAllyIds: e.targets },
                            });
                    });
                    break;
                case 'on-own-shield-strip':
                    bus.on('shield-stripped', (e) => {
                        // Self-scoped: THIS owner stripped an enemy's
                        // shield (Laika). Laika's own reactive shield ability is target:'self'
                        // (reactiveRecipients routes self-target to [intent.ownerId] regardless
                        // of eventCtx — mirrors on-enemy-buffed/Nuqtu's bare enqueue), so no
                        // eventCtx stamp is needed to route the recipient; this case exists
                        // purely to GATE the fire to casts that ACTUALLY stripped shield (the
                        // charged skill only — the active skill's cleanse+damage never reaches
                        // stripShieldPct/emits shield-stripped, see events.ts's jsdoc).
                        if (e.casterId === ownerId) enqueue(intent);
                    });
                    break;
                case 'on-corrosion-spread':
                    bus.on('corrosion-spread', (e) => {
                        // Hemlock: Corrosion spread at end of round (the Toxic Overflow mechanic).
                        // Opposing-scoped on the SOURCE: the spread
                        // originates from a unit OPPOSING this owner, so the affected units are the
                        // owner's enemies — "repairs 5% per ENEMY affected" (this is also what makes
                        // it team-symmetric: an enemy-side Hemlock heals off a player-side spread).
                        // Hemlock's heal is target:'self' (reactiveRecipients routes it to [ownerId]
                        // regardless), so the affected ids are stamped ONLY for the executor's
                        // spread-affected-count scaling to read `.length` — never for recipient
                        // routing. One enqueue per spread event. Skip when no allies were affected
                        // (empty spread) — a zero-count heal would fire and needlessly touch the
                        // reactive pipeline; "per enemy affected" of nothing is nothing.
                        if (isOpposing(e.sourceId) && e.affectedIds.length > 0)
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    spreadAffectedIds: e.affectedIds,
                                },
                            });
                    });
                    break;
                case 'on-enemy-purged':
                    bus.on('purge-performed', (e) => {
                        // Self-scoped on the caster: THIS owner purged an enemy (Sefuba).
                        // Route counterTargetId = e.targetId so Sefuba's chain "purges 1 extra
                        // buff" re-purges the SAME victim (victim-routing); it fires once per
                        // victim. fromPurgeEvent guards the chain purge from re-emitting → depth-1,
                        // so the extra buff adds nothing to the repair and wakes nothing.
                        // A repair is wave-wide: ONE per purge cast, on the wave's lead event,
                        // scaled by every buff the wave removed (`purge-performed.waveTotal`)
                        // — "for each buff removed" counts the triggering purges only.
                        if (e.casterId !== ownerId) return;
                        const isRepair = ra.ability.config.type === 'heal';
                        if (isRepair && e.waveLead === false) return;
                        enqueue({
                            ...intent,
                            eventCtx: {
                                ...intent.eventCtx,
                                counterTargetId: e.targetId,
                                fromPurgeEvent: true,
                                purgedBuffCount: isRepair ? (e.waveTotal ?? e.count) : e.count,
                            },
                        });
                    });
                    break;
                case 'on-ally-purged':
                    bus.on('purge-performed', (e) => {
                        // Victim-scoped: a buff was purged from a same-side unit (Salvation) —
                        // owner included, see the ruling in the trigger doc block above. Route
                        // the heal to that unit via damagedAllyId; fromPurgeEvent guards any
                        // chained purge.
                        if (!isOpposing(e.targetId))
                            enqueue({
                                ...intent,
                                eventCtx: {
                                    ...intent.eventCtx,
                                    damagedAllyId: e.targetId,
                                    fromPurgeEvent: true,
                                },
                            });
                    });
                    break;
                case 'on-cheat-death-activated':
                    bus.on('cheat-death-activated', (e) => {
                        // Self-scoped: fires when THIS OWNER's own Cheat Death intercept saves
                        // it (Yazid's "when Cheat Death activates" follow-on). Pure — enqueue
                        // only; the executor's once-per-combat cap (oncePerCombat config flag +
                        // oncePerCombatFired Set) keeps the repair to once per battle.
                        if (e.actorId === ownerId) enqueue(intent);
                    });
                    break;
                case 'on-hp-threshold-crossed':
                    bus.on('hp-changed', (e) => {
                        // Self-scoped downward crossing: fires when THIS OWNER's HP crosses below
                        // N (N from the ability's self hp-threshold condition — trigger CONFIG,
                        // not a drain-time gate; executeIntent scrubs it). Per-event check
                        // oldPct >= N > newPct: no listener state — a heal-up re-arms naturally,
                        // oncePerCombat caps re-fires. Other actors' crossings are ignored.
                        if (e.targetId !== ownerId) return;
                        const n = ra.ability.conditions.find(
                            (c) =>
                                c.subject === 'hp-threshold' &&
                                c.hpSubject === 'self' &&
                                c.hpComparator === 'below'
                        )?.hpPercent;
                        if (n === undefined) return; // no threshold configured → dormant
                        if (!(e.oldPct >= n && e.newPct < n)) return;
                        enqueue({ ...intent });
                    });
                    break;
                default:
                    // Non-live triggers are never registered (filtered at partition time).
                    break;
            }
        }
    }
}

/** Drain-time engine context the executor reads + mutates. State mutation happens
 *  ONLY here (listeners enqueue, the executor mutates). OWNER-ROUTED: per-intent
 *  owner-specific values (charges, landing gates, sourceId, bomb
 *  effective-attack/affinity) come from `runtimes.get(intent.ownerId)` and
 *  `lastTurnCtxByActor.get(intent.ownerId)` — NOT from a single attacker.
 *
 *  ⚠️ DELETING A FIELD HERE: `tsc` is NOT a completeness proof for this type (#342). Test fixtures
 *  build their ctx with a CAST — both `as unknown as IntentExecContext` and a plain
 *  `as IntentExecContext` — and BOTH forms suppress excess-property checking, so a fixture that
 *  keeps setting a deleted field compiles clean forever and nothing will ever say so.
 *
 *  Enumerate BOTH cast FORMS before trusting a grep:
 *  `grep -rl "as IntentExecContext\|as unknown as IntentExecContext" src`.
 *
 *  So when you delete a field from this interface: GREP the fixtures for the field name as well as
 *  running `tsc`. Scope the grep — `enemyHp` is still a live field on `CombatEngineInput`, which is
 *  exactly why a blanket tree-wide tripwire on the name would block legitimate code rather than
 *  catch a survivor. Prefer a typed factory (`Partial<IntentExecContext>` argument, cast INSIDE the
 *  helper) over a fresh double cast in any new fixture — that keeps the compiler's grip on the
 *  property names at no runtime cost. */
export interface IntentExecContext {
    round: number;
    statusEngine: StatusEngine;
    bus: CombatEventBus;
    /** Combat-log attribution (reactive stamping): the actorId whose turn was active when
     *  the engine began draining this reactive intent. Every event the executor emits is
     *  stamped `reactive:true` + `duringTurnOf` (this id) + `triggerActorId` (this id — the
     *  active-turn actor provoked the reaction) so a later log builder nests the reaction
     *  under the triggering turn, not the reactor's own turn. Undefined when no turn was
     *  active (round-1 start-of-round reactive, post-round death drain) → events carry
     *  `reactive:true` with an undefined `duringTurnOf`. */
    duringTurnOf?: string;
    /** This reactive-intent resolution's id, unique per combat (the engine numbers every
     *  `executeIntent` call). Stamped as `reactionFiringId` on each debuff / DoT the resolution
     *  lands, so a consumer can tell one reaction firing from another. Absent in unit ctxs. */
    reactionFiringId?: number;
    corrosionEntries: ActiveDoTStack[];
    infernoEntries: ActiveDoTStack[];
    pendingBombs: PendingBomb[];
    /** Generic (absolute per-tick) DoT entries, for the drain-time `dotReadings`. Optional:
     *  absent → `[]`, so the derived family map is `{}`. */
    genericDoTEntries?: ActiveDoTStack[];
    /** Player actor runtimes keyed by owner id ('attacker' + every walked team id). The
     *  executor resolves the intent's owner from this map for per-owner landing gates,
     *  charge caps, etc. A missing owner is a bug (throws — see executeIntent). */
    runtimes: Map<string, PlayerActorRuntime>;
    /** Delegate for ally-charge grants — the engine's own `grantAllyCharges` closure, threaded
     *  here so the executor does not need to re-implement the per-actor cap loop. The closure
     *  already iterates `allPlayerActors` with the correct chargeCount guard. The optional
     *  `emitBus` overrides the captured outer bus for the `charge-changed` emission — the executor
     *  passes `ctx.bus` (the reactive stamping wrapper) so the change brands `reactive`/`duringTurnOf`
     *  and the log nests it under the triggering turn. */
    grantAllyCharges: (
        amount: number,
        opts?: { recipientIds?: string[]; emitBus?: CombatEventBus }
    ) => void;
    /** Delegate for enemy-targeted charge removal — the engine's own `removeEnemyCharges`
     *  closure, threaded here so the executor does not re-implement the per-actor floor loop.
     *  Subtracts from every OPPOSING-side actor (floored at 0), skipping chargeLossImmune actors
     *  and chargeCount-0 actors. The closure flips to the opposing side internally. The optional
     *  `applierAffinity` enforces the Charge Manipulation affinity gate (skip targets with affinity
     *  advantage over the applier); omit it to disable the gate. The optional `emitBus` stamps the
     *  `charge-changed` when called during a reactive intent — see grantAllyCharges. */
    removeEnemyCharges: (
        amount: number | 'all',
        applierAffinity?: AffinityName,
        emitBus?: CombatEventBus
    ) => void;
    /** Delegate for single-target charge removal — the engine's own `removeChargesFrom` closure.
     *  Subtracts from ONE actor by id (floored at 0), skipping chargeLossImmune / chargeCount-0
     *  actors. Used for "decrease THAT enemy's charge" (Zosimos), routed by eventCtx.repairerId.
     *  Same optional `applierAffinity` charge-manip gate as removeEnemyCharges, and the same
     *  optional `emitBus`. */
    removeChargesFrom: (
        targetId: string,
        amount: number | 'all',
        applierAffinity?: AffinityName,
        emitBus?: CombatEventBus
    ) => void;
    /** Delegate for a reactive extra-action grant. The executor passes the granter's
     *  id, the granting ability id, and oncePerRound; the engine decides Path A (splice into the
     *  current round's live queue via the round-scoped cursor) vs Path B (buffer for the next
     *  round when there is no live queue — the post-round enemy-death case). */
    grantExtraAction: (
        granterId: string,
        abilityId: string,
        oncePerRound: boolean,
        endOfRound: boolean,
        recipients?: 'self' | 'other-allies'
    ) => void;
    /** Same-side ally/recipient id order for the current drain side: player team ids when
     *  draining the player side; enemy attacker ids when draining the enemy side. Sourced from
     *  sideCtx.recipientIds — used for ally/all-allies buff recipients (deterministic application). */
    playerIds: string[];
    /** The drain OWNER's opposing roster: the enemy side for a player drain, the player side for
     *  an enemy drain. The owner's `enemy-buff` gate sources its UNION self-buff names from here. Optional on this type for the direct callers that build a drain ctx by hand; no
     *  `runCombat` run leaves it empty. Every `simulateDPS` run carries a real enemy too, whose
     *  self-buff union is empty for the synthesized stand-in — an emptiness of CONTENT, not of
     *  roster: the normalization boundary throws on an absent/empty roster. */
    enemyAttackerIds?: string[];
    /** When supplied, filters `enemyAttackerIds` to living opposing actors for the drain-time
     *  `enemy-buff` gate (Graphite start-of-round Stealth check). Absent → all ids pass through. */
    isActorAlive?: (actorId: string) => boolean;
    /** Actor id → ship name, for the live `ally-on-team` roster check (Isha/Nayra's
     *  reciprocal Override gate). Present ONLY in the team-sim (battle sim). Absent (single-ship
     *  DPS / healing / any caller without ship names) → `ally-on-team` keeps its manual
     *  assume-met fallback. */
    nameByActorId?: Map<string, string>;
    /** Per-actor last-turn ctx (effectiveAttack for bombs). Undefined for an
     *  owner that has not acted this run (faster enemy, round 1) → bomb follow-ups skip. */
    lastTurnCtxByActor: Map<string, PlayerRoundCtx>;
    /** #396: an actor's OWN named self-sourced statuses (`victimSelfBuffs`) — the own half of the
     *  two heal channels `liveHealChannelPct` reads live, and the side of its cross-store family
     *  comparison. Engine-populated; it cannot be derived here because this ctx carries no
     *  `selfBuffLookup`. Absent (unit fixtures, DPS mode) → that helper's published-ctx fallback. */
    selfNamedBuffsFor?: (actorId: string) => SelectedGameBuff[];
    /** An actor's live defence stat (`liveOwnDefenceOf`) — the defence basis of a reactive
     *  repair, read when the repair resolves. Engine-populated: it needs `selfBuffLookup`, which
     *  this ctx does not carry. Absent (unit fixtures) → the owner's last turn ctx, then its base
     *  defence. */
    liveOwnDefenceFor?: (actor: CombatActor) => number;
    /** An applier's defence for an "N% of the applying unit's Defense" grant (`applierDefenceOf`),
     *  with its scheduled buffs and standing passive defence. Absent on hand-built contexts. */
    applierDefenceFor?: (actor: CombatActor) => number;
    /** The owner's attack, Out. DoT % and bomb modifiers frozen onto a DoT or Bomb it inflicts
     *  (owner ruling 2026-12-06: the stats at the time of infliction). Engine-populated: its
     *  cast's figures for a reaction to that cast, else live (`liveInflictionStatsOf`). Absent on
     *  hand-built contexts → the owner's last turn ctx. */
    inflictionStatsFor?: (ownerId: string) => InflictionStats | undefined;
    /** An actor's live attack stat (`liveOwnAttackOf`) — the attack basis of a reactive repair
     *  or shield, read when it resolves. Engine-populated, for the same reason. Absent (unit
     *  fixtures) → the owner's last turn ctx, then its pre-buff attack sheet. */
    liveOwnAttackFor?: (actor: CombatActor) => number;
    /** Last reactive-damage amount each owner dealt this drain cycle. A reactive shield
     *  on the same trigger with basis 'damage-dealt' but no eventCtx.triggerDamage (on-enemy-
     *  charged-cast stamps only counterTargetId) falls back to this owner-keyed amount. */
    reactiveDealtByOwner?: Map<string, number>;
    enemyType?: EnemyBaseClass;
    /** Record a resisted enemy application onto the round's resisted list (the engine
     *  routes it to pendingResisted or the last attacker turn). */
    recordResisted: (resisted: ActiveBuff) => void;
    /** Healing-mode runtime ctx. Present ONLY in healing mode; the SAME shared
     *  instance the player turns use (credit/applyHealToTarget/grantShieldToTarget close
     *  over the live target). When undefined, the heal/shield/cleanse executor branches
     *  are inert (not-simulated follow-up). */
    healing?: HealingRuntimeCtx;
    /** Combat-lifetime "once per battle" guard. Owned by the engine OUTSIDE the
     *  round loop (alongside cheatDeathConsumed) so it persists across rounds. A heal whose
     *  config carries `oncePerCombat` records `${ownerId}:${abilityId}` here on its first
     *  fire and is skipped on every later fire — Yazid's on-cheat-death-activated 60% repair
     *  fires at most ONCE per combat. Absent in unit tests that exercise unbounded follow-ups. */
    oncePerCombatFired?: Set<string>;
    /** Per-(owner, ability, source) event counter for `everyNthEvent` gates. Combat-lifetime,
     *  keyed `${ownerId}:${abilityId}:${repairerId}`. Engine-populated; absent in DPS/unit mode
     *  → an everyNthEvent ability never fires (no counter to advance).
     *  Shared across both drain sides (like oncePerCombatFired); the per-(owner,ability,repairer)
     *  key makes cross-side collisions impossible by construction. */
    repairCountBySource?: Map<string, number>;
    /** Combat-lifetime per-ability proc-chance gates (e.g. Bloodthirst's 12% chance).
     *  Keyed `${ownerId}:${abilityId}`; the RateGate fires with the proc's probability on
     *  each reactive draw of the same ability so the proc lands at its true frequency. */
    procChanceGates?: Map<string, RateGate>;
    /** DoT-conversion rolls a cast already drew at its landing, keyed by `dotConversionKey` (owner
     *  ruling R76: Belladonna's same-cast conversion counts for her Acidic Decay gate): one roll
     *  per landed stack, in landing order. The convert-dot executor spends the first instead of
     *  drawing. Absent → every roll is drawn. */
    preDecidedConversions?: Map<string, boolean[]>;
    /** Owner ruling R149 — Firewall's Block Debuff takes effect the moment its proc lands, though
     *  its grant resolves at the drain. `pendingBlockDebuffGrants` counts, per wearer, the procs
     *  drawn at a landing whose grant has not resolved yet: a later debuff's landing treats the
     *  wearer as holding Block Debuff while it is above 0, and `passesProcChanceGate` takes one
     *  off as it spends a successful verdict. `decideBlockDebuffAtLanding` draws those verdicts
     *  for a landed debuff and returns them for its `debuff-applied` (`preDecidedProcs`). Both
     *  live in engine.ts; absent (unit contexts) → Firewall resolves at the drain alone. */
    pendingBlockDebuffGrants?: Map<string, number>;
    decideBlockDebuffAtLanding?: (victimId: string) => Record<string, boolean> | undefined;
    /** Live self-HP% per owner (0..100) for drain-time hp-threshold gates: each owner's own
     *  current/max HP, both sides. A caller that supplies no closure at all (unit contexts) falls
     *  back to 100 in buildDrainContext. */
    selfHpPctFor?: (ownerId: string) => number;
    /** Quixilver R2: owner's shield pool is at or above max HP. Optional — absent (every test
     *  fixture, DPS mode) → buildDrainContext leaves selfShieldFull false, so a drain gate on
     *  this subject is simply not met. */
    selfShieldFullFor?: (ownerId: string) => boolean;
    /** Whether `ownerId` has the lowest Speed among the player team (ties → all qualify),
     *  feeding the `lowest-speed-ally` gate at drain time. Computed once by the engine (Speed
     *  is static turn-order in this sim). Absent → buildDrainContext defaults the gate to true
     *  (lone-actor DPS assumption). */
    isLowestSpeedAllyFor?: (ownerId: string) => boolean;
    /** Same-side ids adjacent to `ownerId` on the board (living, owner excluded), feeding the
     *  `adjacent-allies` buff target. Engine-populated per side. Absent / undefined → the
     *  recipient resolver falls back to ctx.playerIds (all same-side allies). */
    adjacentAllyIdsFor?: (ownerId: string) => string[];
    /** Demolisher bomb-splash: OPPOSING-side ids adjacent to `anchorId` on
     *  the board (living, anchor excluded), feeding the `adjacent-enemies` reactive-damage
     *  target. Distinct from `adjacentAllyIdsFor` (which is bound to the DRAIN side, i.e. the
     *  owner's OWN side — correct for an 'adjacent-allies' buff, but wrong here: the anchor is
     *  the bombed enemy, on the side OPPOSITE the owner). Engine-populated per drain side as the
     *  OPPOSING side's `adjacentAllyIdsFor` (mirrors `livingOpposingActorIds`'s same-direction
     *  wiring). Absent / no anchor → the executor treats the fan-out as empty (never a stand-in
     *  victim). */
    adjacentOpposingIdsFor?: (anchorId: string) => string[];
    /** Living ally ids on the owner's ACTIVE support pattern footprint (reactives). Absent when
     *  non-positional or the owner has no support pattern → legacy team-wide routing. */
    footprintAllyIdsFor?: (ownerId: string) => string[] | undefined;
    /** #363 (Fuying): actor id → faction, for the recipient FACTION intersection applied to a
     *  reactive `factionFilter`'d ally scope, in `footprintFilteredRecipients`. Side-agnostic by
     *  key (mirrors the cast-path `PlayerTurnArgs.factionOf`) — an ENEMY-side owner's grant scopes
     *  to its own side's matching allies with no mirrored branch. `undefined` for an actor whose
     *  faction is unknown, which NEVER matches a filter (conservative). Absent entirely (unit-test
     *  ctx / no factions supplied) → no faction narrowing at all. */
    factionOf?: (id: string) => FactionName | undefined;
    /** The `'lowest-hp-ally'` selector, resolved by the ENGINE (it owns live HP and
     *  buff-aware max HP) over the OWNER's OWN side — the lowest currentHp/maxHp living same-side
     *  ally, owner EXCLUDED, ties broken by source order. `undefined` means NO recipient (the
     *  owner is the only living candidate; "the OTHER ally" is nobody, never a self-target).
     *
     *  REQUIRED, not optional, unlike this context's other delegates: every other reader in this
     *  file goes through `ctx.foo?.(...)`, where a missing delegate and a delegate that
     *  legitimately answers "nothing to do" are both
     *  `undefined` and indistinguishable — fine for gates with a safe inert default, wrong here,
     *  because `undefined` is ALSO this selector's real "nobody to heal" answer. A context built
     *  without the field (a second engine entry point, a refactor that splits this literal) would
     *  silently no-op every `'lowest-hp-ally'` consumer (Valkyrie's Echoing Burst repair,
     *  Volk's passive repair) rather than fail loudly, matching the class `resolveSupportRecipients`
     *  already throws on for the cast path. Requiring the field turns that class into a `tsc`
     *  compile error at the one production call site (`engine.ts`) instead of a runtime miss, which
     *  is strictly better than a throw. A context that has no live-HP view at all (DPS mode,
     *  healing-less unit tests) must supply `() => undefined` explicitly — that is a real answer
     *  ("this context can never resolve a recipient"), not an accidental omission. */
    lowestHpAllyIdFor: (ownerId: string) => string | undefined;
    /** Whether `ownerId` was hit by a direct attack this round, feeding the
     *  `not-hit-this-round` gate at drain time. Engine-populated from the combat-wide
     *  hitThisRound Set. Absent → buildDrainContext defaults the gate to false (DPS /
     *  not-yet-hit → "not hit" ⇒ met). */
    wasHitThisRoundFor?: (ownerId: string) => boolean;
    /** The owner's current own-turn counter (CombatActor.turnsTaken). Engine-populated;
     *  absent in DPS mode → defaults 0 (every-n-turns inert). */
    turnsTakenFor?: (ownerId: string) => number;
    /** Number of enemies damaged by `ownerId`'s most recent cast this round, feeding the
     *  `enemies-hit-this-cast` gate at drain time (Berserker's Marauder Rage, drained via the
     *  on-deal-damage reactive trigger). Engine-populated from the per-turn footprint size.
     *  The delegate itself may return `undefined` for an owner with no
     *  recorded footprint (no cast yet this combat) — that footprint is UNKNOWN, not "hit
     *  exactly one enemy", so `number | undefined` here lets buildDrainContext's absent-subject
     *  guard leave the gate unresolved instead of defaulting to a fabricated 1. Absent
     *  DELEGATE (no function at all — DPS mode / fixtures) is unaffected: the optional-chain
     *  call below already answers `undefined` in that case. */
    enemiesHitThisCastFor?: (ownerId: string) => number | undefined;
    /** Apply a full mitigated/crit-eligible reactive damage hit from `ownerId` against
     *  `victimId` (Judge/Chakara/Incinerator/Rhodium start-of-round/end-of-round, Grif's
     *  on-enemy-cleansed, FrontLine's on-enemy-charged-cast). `abilityId` keys the dedicated
     *  reactive-damage crit gate; `noCrit` (Grif/Rhodium "cannot critically hit") skips the roll
     *  entirely. Mirrors `applyCounterAttack`'s mitigated/crit walk. It reduces the resolved
     *  victim's HP and books the intake per victim (engine.ts's applyReactiveDamage). Absent → the damage
     *  branch is inert (unit fixtures / DPS mode w/o delegate). `allowDeadOwner` (Paracelsus)
     *  lets an on-destroyed retaliation fire even though its owner is already
     *  stamped destroyedRound — the reaction is BORN of that same death. `opts` (Demolisher
     *  bomb-splash): `flatBasis` (present) computes `raw` as a straight
     *  `flatBasis × multiplier/100` copy — no owner-attack basis, no defense mitigation, no crit
     *  roll (deliberately no affinity re-application either — see engine.ts's applyReactiveDamage
     *  doc for the full rationale). `ignoresDefense` (without `flatBasis`) is the non-flat
     *  generality path: the normal attack-basis/crit walk runs, but the victim's Defense term is
     *  bypassed (defence: 0). Both undefined → the plain attack-basis/crit walk. */
    applyReactiveDamage?: (
        ownerId: string,
        victimId: string,
        abilityId: string,
        multiplier: number,
        hits: number,
        noCrit: boolean,
        hpBasisPct?: number,
        /** Xcellence on-resist: sibling of hpBasisPct — basis is the owner's
         *  CURRENT SHIELD instead of max HP. Mutually exclusive with hpBasisPct in the corpus. */
        shieldBasisPct?: number,
        allowDeadOwner?: boolean,
        opts?: ReactiveDamageOpts
        // Returns the mitigated/credited amount + crit flag so the caller can surface the proc in
        // the combat log (reactive-damage-performed); void/0 when the proc was guarded (dead
        // victim, non-positive) or the delegate is absent (unit fixtures).
    ) => ReactiveHitOutcome | void;
    /** Emit the log-only consequence twins that `applyReactiveDamage`/`applyCounterAttack`
     *  buffered while applying their hit — a Lifeline `shield-applied-log`, a
     *  `shield-destroyed-log`, a `cheat-death-log`. Called right AFTER the proc's own
     *  `reactive-damage-performed` row so the consequences nest under the attack that caused them
     *  instead of printing above it. Absent on unit fixtures (the engine never buffers there), so
     *  the call is a no-op. */
    flushConsequenceLogs?: () => void;
    /** Apply a full mitigated/crit counter walk from `ownerId` to `attackerId`.
     *  `abilityId` keys the dedicated counter crit-gate. The hit raises an `attacked` marked
     *  `fromCounter` (see `counterAnswersCounters` for which counters answer it).
     *  Returns the mitigated/credited amount + crit flag so the caller can surface the proc in
     *  the combat log (reactive-damage-performed); void/0 when the counter was guarded (dead
     *  owner/attacker, self-hit, non-positive) or the delegate is absent (unit fixtures). */
    applyCounterAttack?: (
        ownerId: string,
        attackerId: string,
        abilityId: string,
        multiplier: number,
        hits: number,
        /** The owner is already destroyed but may still counter (`deadOwnerMayResolve`). */
        allowDeadOwner?: boolean
    ) => ReactiveHitOutcome | void;
    /** Once-per-attack counter guard. Keyed `ownerId:abilityId:subAttackIndex` — see the counter
     *  branch's SCOPE NOTE. Cleared at each actor turn-start (engine) so the per-hit `attacked`
     *  events of ONE sub-attack collapse to a
     *  single counter, while each sub-attack of a `hits: N` cast counters on its own and a later
     *  turn counters again. Absent → no guard (the counter branch is inert without the engine
     *  ctx). */
    counterFiredThisTurn?: Set<string>;
    /** Per-actor-turn once-per-attack guard for SELF-scoped reactive buff/charge
     *  riders. Keyed `ownerId:abilityId:subAttackIndex`, cleared at each actor turn-start
     *  (engine) — mirroring
     *  `counterFiredThisTurn`. The per-hit / per-victim reactive triggers (on-attacked,
     *  on-ally-attacked) enqueue one intent per hit per victim; a
     *  SELF-target buff/charge must land only ONCE for that whole attack. Ally/enemy-routed
     *  reactions (Sentinel damage, Howler/Cultivator/Graphite ally heal) are per-victim by design,
     *  and reactive HEALS/SHIELDS scale per hit (Isha/Adaptive Plating) — neither is keyed here
     *  (see oncePerAttackGuardKey + the heal branch). Absent → no guard (unit ctxs without the
     *  engine keep firing per intent). */
    reactionFiredThisAttack?: Set<string>;
    /** Proc verdict cache for scoped proc abilities. `procScope:'per-attack'`: keyed
     *  `ownerId:abilityId:subAttackIndex` → the single roll's outcome. `procScope:'per-debuff'`
     *  (Insidiousness): keyed per root-cast cap — see `perDebuffProcVictims`. An
     *  on-own-repair-to-ally proc (Font of Power): keyed per repair event
     *  (`eventCtx.repairEventSeq`). The map is cleared at each actor turn-start (engine) beside
     *  `reactionFiredThisAttack`.
     *
     *  Named `…ThisSubAttack` deliberately: keying on `ownerId:abilityId` alone would make it a
     *  per-TURN cache, replaying sub-attack #1's verdict for all N of a `hits: N` skill.
     *  `procScope` keeps the value name `'per-attack'`: with the index in the key it is accurate,
     *  because a sub-attack IS an attack (R1).
     *
     *  Distinct from `reactionFiredThisAttack`: this is not a suppression guard but a memo, so
     *  EVERY qualifying event in the sub-attack still executes against its own victim under one
     *  shared pass/fail. Absent (unit ctxs) → per-event draws. */
    procDecisionThisSubAttack?: Map<string, boolean>;
    /** Resolve the opposing actor carrying the most buffs (Rhodium's enemy-most-buffs purge).
     *  Per-side: a player owner scans the enemy roster, an enemy owner scans the player roster.
     *  Returns undefined when no opposing actor carries a buff at all (and for an empty roster)
     *  → the executor NO-OPS. Optional — absent in unit-test ctxs that don't drive most-buffs
     *  purges. */
    enemyWithMostBuffs?: (ownerId: string) => string | undefined;
    /** Resolve any actor's RAW affinity by id (from the combat-wide allActorsById map).
     *  Used by the reactive `apply`-debuff branch to re-resolve landing vs the ACTUAL target's
     *  affinity instead of the applier's precomputed-vs-representative static disadvantage flag.
     *  Optional — absent in unit-test ctxs (→ landsTimedEnemyApplication falls back to the static
     *  flag, which is the same answer for a single-opponent fixture). */
    affinityOf?: (actorId: string) => AffinityName | undefined;
    /** The LIVE debuff-landing chance (0..1) for `ownerId`'s infliction against
     *  `victimId` — the applier's effective hacking vs THAT victim's effective security, with the
     *  two actors' own affinity matchup applied. The reactive path's landing roll must be measured
     *  against the enemy it is actually inflicting on ("an enemy shoots Flamel; Flamel's passive
     *  inflicts Speed Down + Stasis on IT"), not against `PlayerActorRuntime.liveDebuffLandingChance`
     *  — a chance the owner computed for ITS OWN turn target on some earlier turn.
     *
     *  Engine-populated from the same combat-wide `allActorsById` map `affinityOf`/`actorById` use.
     *  Returns undefined when either id does not resolve. Optional — absent in unit-test ctxs, where
     *  every consumer falls back to the cached-chance chain. */
    liveDebuffLandingChanceFor?: (ownerId: string, victimId: string) => number | undefined;
    /** Any actor's CURRENT effective attack (base folded with its live buffs), for a reactive
     *  that must snapshot the owner's attack before the owner has taken a turn this run and so has
     *  no `lastTurnCtxByActor` entry. The reactive bomb applier is the only consumer: a faster
     *  enemy healing in round 1 wakes Ruiner's Bomb before Ruiner's first cast, and the bomb bakes
     *  its `damagePerStack` at application. Absent (unit-test ctxs) → that pre-first-turn bomb is
     *  skipped, the pre-2026-07-31 behaviour. */
    effectiveAttackFor?: (actorId: string) => number | undefined;
    /** Resolve ANY actor (either side, from the combat-wide actor map) by id.
     *  Used by the convert-dot executor to locate the ACTUAL victim of an ally's DoT infliction
     *  (eventCtx.victimId) so it retags the right entries — team-symmetric (works for a real enemy
     *  attacker hit by a player ally and for a real player actor hit by an enemy ally).
     *  Mirrors `affinityOf`'s allActorsById source. Optional — absent in unit-test ctxs
     *  that don't exercise convert-dot. */
    actorById?: (actorId: string) => CombatActor | undefined;
    /** Apply a forced Bomb or Echoing Burst burst against `victim` through the engine's
     *  per-victim `applyVictimDamage` sink — the same funnel a natural detonation uses, so
     *  Barrier immunity, the Cheat-Death intercept, `recordDestroyed`/`ship-destroyed` and
     *  incoming-block/Lifeline all apply. `sourceId` is the ORIGINAL applier (attribution),
     *  never the actor that forced the burst. Consumed by the `reduce-duration` branch, which
     *  shrinks `PendingBomb.countdown` and `PendingAccumulator.roundsRemaining` alongside the
     *  statusEngine debuffs (both are debuffs; one driven to 0 bursts — owner ruling R113).
     *  Absent (unit-test ctxs) → the Bomb / Echoing Burst cut helpers (bombCountdown.ts) fall
     *  back to a bare shield-then-HP debit. */
    forceDetonateBomb?: (
        victim: CombatActor,
        sourceId: string,
        damage: number,
        bomb: boolean
    ) => void;
    /** Resolve ANY actor's ship role (Ship.type) by id, either side — the SAME `roleByActorId` map
     *  (side-agnostic by key) Meatshield's defense-substitution and Graphite's `roleFilter`
     *  reaction-time check already consume. Used by the reactive `purge` branch to re-check an
     *  `enemy-type` gate (scrubbed from the generic drain gate above) against the REAL victim of an
     *  on-deal-damage purge (Zeolite: "When this Unit deals damage to a defender …"),
     *  team-symmetrically. Optional — absent in unit-test ctxs that don't drive it (an
     *  `enemy-type`-gated purge with no `roleOf` reads `undefined` → matchesRoleCategory always
     *  false → conservative no-op).
     *
     *  ALSO read by `recipientFilter.notRole` ("non-defender allies", Chimei R2) in
     *  `footprintFilteredRecipients`. Sharing this one map keeps the RECIPIENT axis and the
     *  TRIGGER axis from ever disagreeing about an actor's role. Note the two differ in what an
     *  absent reader means: a `roleFilter` gate with no `roleOf` never FIRES, while a `notRole`
     *  recipient axis with no `roleOf` reaches NOBODY — both conservative, both "excluded". */
    roleOf?: (actorId: string) => ShipTypeName | undefined;
    /** Live (buff-folded) hacking/critDamage for `actorId`, either side. Used by
     *  the convert-dot executor to compute the conversion chance (hacking) and the paired
     *  crit-power extend chance (critDamage). Optional — absent in unit-test ctxs that don't
     *  exercise convert-dot. */
    effectiveStatsFor?: (actorId: string) => { hacking: number; critDamage: number } | undefined;
    /** Live crit rate / crit power for `actorId`, either side, folded the way an attack thrown
     *  outside the turn loop reads its owner (`effectiveOutgoingStatsOf`), plus the always-crit
     *  flag. Feeds the reactive-repair crit draw (`rollReactiveHealCrit`). Absent → a reactive
     *  repair never crits (unit-test ctxs that do not exercise heal crits). */
    healCritStatsFor?: (
        actorId: string
    ) => { crit: number; critDamage: number; alwaysCrits: boolean } | undefined;
    /** Id of the round's first real (non-Stasis/Disable-skipped) activator. */
    firstActivatorId?: string;
    /** Id of the sole living actor on the drain owner's side (recomputed each drain),
     *  or undefined when !=1 actor is alive. Drives the `last-standing` gate (Last Stand). */
    lastStandingId?: string;
    /** Whether `ownerId` is the front-most living unit of its own side in its row, read live
     *  (`self-front-of-row`). Absent → the gate is not met. */
    isFrontOfRowFor?: (ownerId: string) => boolean;
    /** The living opposing actors in `ownerId`'s row, front-most first (`own-row-front-enemy`).
     *  Empty when the row holds none. */
    ownRowEnemiesFor?: (ownerId: string) => string[];
    /** "it destroys itself" (`selfDestruct` on a damage config): the owner's lethal self-hit,
     *  read the rule at `SELF_DESTRUCT_MAX_HP_MULTIPLE` (engine.ts). */
    selfDestruct?: (ownerId: string) => void;
    /** Doomsayer: living opposing actor with the greatest live effective attack. */
    enemyWithHighestAttack?: (ownerId: string) => string | undefined;
    /** Chakara: living opposing actor with the greatest live effective speed.
     *  Resolved LIVE per owner (unlike enemyWithMostBuffs, no purge co-occurs with it, so no
     *  onceByOwner memo is needed). Optional — absent in unit-test ctxs that don't drive it. */
    enemyWithHighestSpeed?: (ownerId: string) => string | undefined;
    /** Fenri: living opposing actor with the greatest live effective defence (ties → board
     *  position). Resolved LIVE per owner. Optional — absent in unit-test ctxs that don't drive it. */
    enemyWithHighestDefense?: (ownerId: string) => string | undefined;
    /** Judge/Incinerator: LIVING opposing-actor ids for an 'all-enemies' reactive
     *  DAMAGE proc. The executor enumerates these and re-checks the ability's per-victim enemy
     *  conditions (hp-threshold / enemy-debuff) against EACH victim's own live state. Optional —
     *  ABSENT in unit-test ctxs, where resolveAoEReactiveDamageVictims returns [] (no-op, never a
     *  stand-in victim).
     *  Player owner → living enemy attackers; enemy owner → living players. */
    livingOpposingActorIds?: (ownerId: string) => string[];
    /** Synthesized enemy debuff/DoT NAMES for a victim (the same
     *  enemyDebuffNamesForTarget synthesis buildTurnArgs uses — control/marker debuff names +
     *  base DoT-type names). Feeds the per-victim `enemy-debuff` name-gate (Incinerator's "with
     *  Inferno"). Optional — absent in unit-test ctxs (→ [] per victim). */
    enemyDebuffNamesFor?: (victimId: string) => string[];
    /** A victim's max HP (engine.ts's `maxHpOf`, static for the fight) — the
     *  denominator for the per-victim hp-threshold gate (Judge's "<50% HP"). Optional — absent
     *  in unit-test ctxs. */
    recipientMaxHpFor?: (victimId: string) => number;
    /** Bulwark: per-(owner,ability) once-per-round consume set (reset each round in engine). */
    oncePerRoundConsumed?: Set<string>;
    /** Sansi: per-(owner,ability) fire COUNT this round — the numeric generalization
     *  of oncePerRoundConsumed, backing Ability.maxPerRound. Incremented on each successful reactive
     *  fire; the gate blocks once the count reaches the cap. Reset each round in the engine (shared
     *  across both sides, like oncePerRoundConsumed). Absent → no cap is ever enforced. */
    perRoundFireCounts?: Map<string, number>;
    /** Prophet (#591): adds `pct` percentage points to `ownerId`'s LIVE, per-fight,
     *  PERMANENTLY-stacking shield-penetration bonus — not a status, never removed. Engine-owned
     *  (a bare per-actor accumulator alongside `lastTurnCtxByActor`, outside the round loop so it
     *  survives every round); `attackerShieldPenOf` (engine.ts) is the sole read site, adding this
     *  on top of the actor's static base. Side-agnostic — the same accumulator serves either side,
     *  so an enemy-side Prophet stacks identically. Absent → the stat-gain branch is inert (unit
     *  fixtures / DPS mode). */
    addShieldPenBonus?: (ownerId: string, pct: number) => void;
    /** Synaptic Resonance (R153): arms `pct` additive crit-power points on `ownerId`'s NEXT crit.
     *  Engine-owned, side-agnostic. Absent → the `nextCritPower` stat-gain is inert. */
    armNextCritPower?: (ownerId: string, pct: number) => void;
}

/** Build the drain-time condition context from CURRENT engine state. This is a
 *  drain-time snapshot (documented): self-buff names from the status engine, the
 *  current landed-debuff count approximation, DoT container lengths, enemyType, and
 *  the caller's enemyHpPct reading. Drain has no per-hit crit outcome,
 *  so crit-gated conditions are evaluated with effectiveCritRate 0 (treated as
 *  not-crit at drain time). */
/**
 * Build a ConditionContext for ONE actor (`ownerId`, either side) from the status engine + the shared
 * enemy state. Reused by the drain-time gate (buildDrainContext) and by the player-turn aura/accum
 * resolver (an ally-cast aura sitting on a recipient is gated by its CASTER's context —
 * the resolver maps casterId → this ctx). The `selfBuffNames` come from that owner's snapshot, so
 * each actor's gate reads ITS OWN active buffs + the shared enemy state. `effectiveCritRate`
 * defaults to 0 (drain-time has no per-round crit folding); callers with a per-round crit rate
 * pass it explicitly.
 *
 * `includeAbilitySelfNames` additionally pulls the owner's ABILITY-SOURCED timed self
 * statuses (snapshot() excludes these because they carry payloads) into the gate's selfBuffNames.
 * Timed-only is deliberate: it mirrors the local `priorAbilitySelfNames` in playerTurn.ts, which
 * also collects timed statuses and not persistent ones. The player-turn caster-ctx resolver sets
 * it so a FOREIGN caster's ability self-buffs (e.g. a team ship's self-granted gate buff) are
 * visible to its own aura's gate. The drain path sets it too, so drain-time `self-buff` gates see
 * ability-granted self-buffs (e.g. Cloaking's Stealth lighting up the Ambush implant).
 *
 * KNOWN UNDERCOUNT (golden-locked, do not "fix" casually): `landedEnemyDebuffCount` comes from
 * `snapshot().activeEnemyDebuffs`, which — UNLIKE the now-symmetric self-buff side above — still
 * EXCLUDES payload-carrying ABILITY-sourced enemy debuffs. So an `enemy-debuff gte N` threshold
 * gate (Asphyxiator etc.) undercounts at drain time and for foreign-caster auras: ability-applied
 * statuses don't increment the tally. This is an intentional drain-time approximation, and the
 * golden drain fixtures are hand-built around it. There is deliberately no
 * `includeAbilityEnemyNames` analogue to the self-side switch: turning it on would change drain
 * gating and churn every locked golden. Tracked as a backlog item in
 * docs/skill-model-coverage.archived-2026-06-12.md §6.
 */
export function buildActorConditionContext(
    statusEngine: StatusEngine,
    ownerId: string,
    shared: {
        /** DoT stacks on the unit the enemy subjects ask about — `dotReadings`. */
        corrosionStacks: number;
        infernoStacks: number;
        bombStacks: number;
        enemyType?: EnemyBaseClass;
        /** Passed through as-is to `buildRoundContext` below — absent means no enemy/victim
         *  reading exists this round (no phantom is invented). Every existing caller still supplies
         *  a real number; only `playerTurn.ts`'s foreign-caster aura ctx forwards the turn-local
         *  absent value. */
        enemyHpPct?: number;
        effectiveCritRate?: number;
        includeAbilitySelfNames?: boolean;
        /** Self HP% (0..100). Default 100 (DPS-assumption). Populated by buildDrainContext. */
        selfHpPct?: number;
        /** Active buff names on the enemy. Default [] (DPS-assumption). Populated by
         *  buildDrainContext. */
        enemyBuffNames?: string[];
        /** The owner fights on the ENEMY side. Its count of debuffs it has landed then excludes
         *  the side-wide scheduled bucket (the DPS calculator's picks), which only the player side
         *  puts on the enemy. Default false. */
        ownerIsEnemySide?: boolean;
        /** Active debuff names on self. Default [] (DPS-assumption). Populated by
         *  buildDrainContext. */
        selfDebuffNames?: string[];
        /** Debuffs on self (`actorDebuffCount`). Absent → the count of `selfDebuffNames`.
         *  Populated by buildDrainContext. */
        selfDebuffCount?: number;
        /** Owner has the lowest Speed among its player team. Default true (lone-actor /
         *  DPS assumption). Populated by buildDrainContext. */
        isLowestSpeedAlly?: boolean;
        /** Quixilver R2: owner's shield pool is at or above max HP. Default false (DPS mode /
         *  no shield). Populated by buildDrainContext from the engine's selfShieldFullFor delegate. */
        selfShieldFull?: boolean;
        /** Malvex charged Barrier: the owner's TARGET has a shield. Default false. NOT populated
         *  by buildDrainContext — a reaction has no "the cast's primary target" at all, and the
         *  only corpus consumer of
         *  `enemy-shield` is an on-cast charged-slot grant that never reaches executeIntent. The
         *  field is threaded here so a future reactive consumer only needs an IntentExecContext
         *  delegate, not another hand-enumerated layer. */
        enemyShielded?: boolean;
        /** Forwarded verbatim to `buildRoundContext`'s `noOpposingVictim` (see that
         *  function's doc for the full rationale). Default false/omitted preserves every
         *  existing caller's behaviour (`enemyDebuffCount`/`enemyDotCount`/`enemyShielded` stay
         *  resolvable). This wrapper serves THREE structurally different call sites, which is why
         *  the flag lives on `shared` rather than being hard-coded here — each caller alone knows
         *  whether IT has an opposing victim this evaluation:
         *   - `playerTurn.ts`'s `foreignCasterCtx` (a foreign ally's aura/accum gate, evaluated
         *     against the ACTING actor's current turn) sets this to the acting actor's own
         *     `!hasVictim` — the aura is being asked to apply against THIS turn's target.
         *   - `engine.ts`'s `seedPassiveTimedStatuses` (combat-start passive seeding) leaves this
         *     unset/false — at combat start there is always a real opposing roster (a roster-less
         *     run is structurally impossible), just with zero debuffs/DoTs/shield
         *     on it yet, which are real `0`/`false` answers, not an absent subject.
         *   - `buildDrainContext` (reactive drain-time) leaves this unset/false DELIBERATELY: at
         *     drain time `enemy-debuff`/`enemy-dot-count`/`enemy-shield` read a persistent
         *     per-owner store (`snapshot(ownerId)`, `corrosionEntries`/etc.) that answers about the
         *     opposing SIDE this owner has been engaging, not a single per-cast resolved victim —
         *     there is no "this reactive event's victim" concept threaded into `IntentExecContext`
         *     the way `enemy` is threaded through a cast-time turn, and manufacturing one here
         *     would either be a guess or require new plumbing. Forcing
         *     it `true` unconditionally would also risk silently breaking a real `gte`-gated
         *     reactive ability that legitimately reads a nonzero count today — an unmeasured
         *     regression, not a fix. See `enemyShielded`'s own doc above: buildDrainContext never
         *     populates it anyway, so this path already answers a real (if usually-empty) `false`
         *     for `enemy-shield` today and continues to. */
        noOpposingVictim?: boolean;
        /** Owner was hit by a direct attack this round. Default false. Populated by
         *  buildDrainContext. */
        wasHitThisRound?: boolean;
        /** Owner took the round's first real turn. Default false. Populated by
         *  buildDrainContext. */
        firstActivator?: boolean;
        /** Owner is the sole living actor on its side. Default false. Populated by
         *  buildDrainContext. */
        lastStanding?: boolean;
        /** The owner is the front-most living unit of its side in its row. Default false.
         *  Populated by buildDrainContext. */
        frontOfRow?: boolean;
        /** Owner's own-turn counter (CombatActor.turnsTaken). Default 0 (DPS-assumption).
         *  Populated by buildDrainContext. */
        turnsTaken?: number;
        /** Number of enemies damaged by the owner's most recent cast this round. Absent (no cast
         *  yet / DPS mode / no delegate) rather than a fabricated 1 — see
         *  `enemiesHitThisCastFor`'s own comment at its engine.ts declaration for what is and
         *  is not fixed. Populated by buildDrainContext from the engine's per-actor
         *  enemiesHitThisCastFor delegate — REQUIRED for a passive-sourced timed self-buff gated
         *  on this subject (Berserker's Marauder Rage) to actually re-evaluate on-cast instead of
         *  only at the one-time combat-start seed (see seedPassiveTimedStatuses). */
        enemiesHitThisCast?: number;
        /** Generic DoT stacks at drain time (`dotReadings`). Default 0 (no generic DoT tracked
         *  by this caller). Folded into `enemyDotCount` alongside corrosion/inferno. */
        genericStacks?: number;
        /** Echoing Burst accumulators on the unit asked about (`dotReadings`). Default 0. Each
         *  is one debuff in `enemyDebuffCount` (owner ruling R109), never in `enemyDotCount`. */
        accumulatorCount?: number;
        /** Live per-family DoT stack counts (Belladonna's "3+ Acidic Decay" gate) at
         *  drain time. Default undefined — every family reads 0 via
         *  ConditionContext.enemyDotFamilyCounts' own fallback. */
        enemyDotFamilyCounts?: Record<string, number>;
        /** Living same-team ally ship names for `ally-on-team` (Isha/Nayra reciprocal
         *  Override gate). Default undefined → manual assume-met fallback (single-ship DPS / no
         *  roster). Populated by buildDrainContext when the engine has a name map (team-sim). */
        allyTeamNames?: string[];
    }
) {
    const snap = statusEngine.snapshot(ownerId);
    const scheduled = snap.activeSelfBuffs.filter((ab) => ab.stacks === undefined || ab.stacks > 0);
    const selfBuffNames = scheduled.map((ab) => ab.buffName);
    // Ability-sourced self statuses are payload-carrying → excluded from snapshot(); add their
    // names so a caster's self-granted gate buffs are visible to its own aura/accum gate.
    const abilitySelf = shared.includeAbilitySelfNames
        ? statusEngine.timedAbilityStatuses('self', ownerId)
        : [];
    for (const s of abilitySelf) selfBuffNames.push(s.active.buffName);
    return buildRoundContext({
        selfBuffNames,
        selfBuffCount: buffStackCountWithLedger(statusEngine, ownerId, [
            ...scheduled,
            ...abilitySelf,
        ]),
        landedEnemyDebuffCount: shared.ownerIsEnemySide
            ? 0
            : namedDebuffCount(snap.activeEnemyDebuffs),
        corrosionStacks: shared.corrosionStacks,
        infernoStacks: shared.infernoStacks,
        bombStacks: shared.bombStacks,
        genericStacks: shared.genericStacks,
        accumulatorCount: shared.accumulatorCount,
        enemyDotFamilyCounts: shared.enemyDotFamilyCounts,
        effectiveCritRate: shared.effectiveCritRate ?? 0,
        enemyType: shared.enemyType,
        enemyHpPct: shared.enemyHpPct,
        selfHpPct: shared.selfHpPct,
        enemyBuffNames: shared.enemyBuffNames,
        selfDebuffNames: shared.selfDebuffNames,
        selfDebuffCount: shared.selfDebuffCount,
        isLowestSpeedAlly: shared.isLowestSpeedAlly,
        selfShieldFull: shared.selfShieldFull,
        enemyShielded: shared.enemyShielded,
        wasHitThisRound: shared.wasHitThisRound,
        firstActivator: shared.firstActivator,
        lastStanding: shared.lastStanding,
        frontOfRow: shared.frontOfRow,
        turnsTaken: shared.turnsTaken,
        enemiesHitThisCast: shared.enemiesHitThisCast,
        allyTeamNames: shared.allyTeamNames,
        noOpposingVictim: shared.noOpposingVictim,
        // NOT populated here: the live counts the CAST path (playerTurn.ts `liveCountCtx`)
        // supplies — adjacency and destroyed-unit counts. Withholding them leaves a reactive-path
        // condition on those subjects on its manual `manualCount ?? 1` fallback. No reactive GATE
        // reads them: a reactive one would need `shared` to carry the same readings from
        // engine.ts's buildTurnArgs. A reactive proc's DAMAGE reads the destroyed-enemy modifier
        // through its own live count (`reactivePassiveOutgoingPct` in engine.ts), which folds
        // `enemy-destroyed` only; `ally-destroyed` is not folded on the reactive path.
    });
}

/** How a reactive intent's conditions split at drain time. */
interface DrainGateSplit {
    /** What still gates GLOBALLY, against the owner's drain-time context. */
    kept: Ability['conditions'];
    /** What a BRANCH owes a re-check against the target it actually resolves (`perVictimOk`).
     *  Empty → nothing to re-check. */
    perVictim: Ability['conditions'];
}

const NO_CONDITIONS: Ability['conditions'] = [];

/** The branch-dispatch type — `config.type`, NOT `ability.type`: every branch in `executeIntent`
 *  switches on `intent.ability.config.type` (as does the adjacent on-crit listener), so a gate
 *  decision keyed on `ability.type` could in principle name a shape no branch handles. */
function dispatchType(intent: Intent): Ability['config']['type'] {
    return intent.ability.config.type;
}

/** ONE precedence chain producing BOTH halves of the drain gate, so the two can never drift.
 *
 *  A condition dropped from `kept` is a PROMISE that something else re-checks it: dropping without
 *  re-checking turns a gate that was merely dead into one that is always-on, which is worse. Each
 *  arm below therefore states, for every subject it drops, WHERE the re-check happens — either
 *  through `perVictim` (the generic `perVictimOk` route in `executeIntent`) or via a NAMED dedicated
 *  re-check inside the branch. `kept` and `perVictim` are disjoint and both hold elements of
 *  `intent.ability.conditions` itself, never copies.
 *
 *  Why one function and not two independent predicates: the arms are a CHAIN — an earlier arm
 *  returns before a later one is reached. A separately written "what got scrubbed" filter cannot see
 *  that precedence, so it DOUBLE-GATES every shape that matches an earlier arm while also carrying a
 *  later arm's subject (the condition stays in `kept` AND is re-checked per target), and it
 *  OVER-COLLECTS the earlier arms' own drops into the per-target route, where they mean something
 *  else entirely (see each arm's `perVictim: NO_CONDITIONS` note). Deriving both halves inside the
 *  same chain makes both failures impossible by construction.
 *
 *  ⚠️ KNOWN LIMITATION — SPLITTING A CONDITION OUT OF AN OR-RUN CHANGES THE GATE'S BOOLEAN SHAPE,
 *  not just its membership.
 *  MECHANISM: `conditionsMet` (src/utils/abilities/evaluateConditions.ts) does NOT evaluate a flat
 *  AND. It calls `groupConditions`, which collects CONSECUTIVE `anyOf` conditions into one OR-run
 *  and gives every non-`anyOf` condition its own singleton group, then requires
 *  `groups.every((g) => g.some(conditionMet))`. Position in the array is therefore load-bearing, and
 *  removing one element re-groups everything around it. Both halves here are then ANDed (the `kept`
 *  gate must pass AND the branch's per-target re-check must pass), so:
 *    • PULLING AN `anyOf` MEMBER OUT OF A RUN → the gate newly BLOCKS. `[self-buff X (anyOf),
 *      hp-threshold enemy below-50% (anyOf)]` is ONE group, i.e. `X or below-50%`. After the split
 *      `kept = [X]` → `X`, `perVictim = [below-50%]` → `below-50%`, and the two are ANDed:
 *      `X and below-50%`. An ability that fired on either now needs both.
 *    • PULLING A NON-`anyOf` CONDITION OUT FROM BETWEEN TWO RUNS → the gate newly FIRES.
 *      `[A (anyOf), B (anyOf), H (hp-threshold enemy below-50%, not anyOf), C (anyOf), D (anyOf)]`
 *      is `(A|B) and H and (C|D)`. Scrubbing H makes A,B,C,D consecutive, so `kept` collapses into
 *      the single run `A|B|C|D`; with the re-check the net gate is `(A|B|C|D) and H` — strictly
 *      WEAKER than the original, e.g. A alone now passes where it previously also needed C or D.
 *  REACHABILITY: parser-UNREACHABLE — `skillTextParser` never sets `anyOf` on an `hp-threshold`, so
 *  no shipped kit and no golden fixture can reach it. But it IS authorable in the in-app ability
 *  editor, so it is not hypothetical.
 *  WHAT A REAL FIX NEEDS: preserve OR-run boundaries across the split instead of partitioning a flat
 *  set — e.g. move a whole `anyOfGroupIndices` run together, or carry group identity into `perVictim`
 *  so each half re-groups the way the author wrote it. DELIBERATELY NOT ATTEMPTED: it changes
 *  which conditions gate where, so it needs an owner ruling on the intended semantics and its own
 *  tests. */
/** An on-deal-damage reaction's `enemy-type` conditions ("after damaging a debuffer or supporter",
 *  Zeolite's "When this Unit deals damage to a defender") name the role of a ship the attack HIT.
 *  They never gate globally — the fight-wide `ctx.enemyType` scalar describes no actor and is
 *  undefined for an enemy-owned reaction — and are checked by `dealtVictimRoleGateMet` instead.
 *  `perVictimOk` must not take them either: its per-victim ctx carries that same undefined
 *  `enemyType`, so they would always block. */
function splitDrainGateConditions(intent: Intent): DrainGateSplit {
    const split = splitDrainGateConditionsByShape(intent);
    if (!liftsEnemyRoleGate(intent)) return split;
    return {
        kept: split.kept.filter((c) => c.subject !== 'enemy-type'),
        perVictim: split.perVictim,
    };
}

/** Triggers whose reactive DEBUFF names its recipient by role ("When an enemy defender is
 *  directly repaired / gains Taunt, … on that defender" — Amartya). The `enemy-type` condition is
 *  lifted off the global gate and re-checked against each recipient in the debuff branch. */
const RECIPIENT_ROLE_DEBUFF_TRIGGERS: ReadonlySet<Ability['trigger']> = new Set([
    'on-enemy-repaired',
    'on-enemy-taunt-gained',
]);

/** Whether `intent`'s `enemy-type` conditions are judged per struck/receiving ship rather than
 *  globally: on-deal-damage (`dealtVictimRoleGateMet`), and a debuff on a
 *  `RECIPIENT_ROLE_DEBUFF_TRIGGERS` trigger (the debuff branch's per-recipient check). */
function liftsEnemyRoleGate(intent: Intent): boolean {
    return (
        intent.ability.trigger === 'on-deal-damage' ||
        (dispatchType(intent) === 'debuff' &&
            RECIPIENT_ROLE_DEBUFF_TRIGGERS.has(intent.ability.trigger))
    );
}

/** True when an on-deal-damage reaction's `enemy-type` conditions hold for at least ONE ship its
 *  sub-attack struck (`eventCtx.dealtVictimIds`), judged by that ship's role via `ctx.roleOf`
 *  (owner ruling R21: Shashou's "after damaging a debuffer or supporter" fires once if any struck
 *  enemy has the role). Each victim is judged on its own by `victimRoleMatches`. No
 *  `enemy-type` condition, or a trigger other than on-deal-damage → true. */
function dealtVictimRoleGateMet(intent: Intent, ctx: IntentExecContext): boolean {
    if (intent.ability.trigger !== 'on-deal-damage') return true;
    const roleConditions = enemyRoleConditionsOf(intent.ability);
    if (roleConditions.length === 0) return true;
    const victims =
        intent.eventCtx?.dealtVictimIds ??
        (intent.eventCtx?.victimId !== undefined ? [intent.eventCtx.victimId] : []);
    return victims.some((victimId) => victimRoleMatches(roleConditions, victimId, ctx));
}

/** The ability's `enemy-type` conditions that name a role. */
function enemyRoleConditionsOf(ability: Ability): Ability['conditions'] {
    return ability.conditions.filter(
        (c) => c.subject === 'enemy-type' && c.requiredEnemyType !== undefined
    );
}

/** True when ONE opposing ship satisfies `roleConditions`, judged by its own role via
 *  `ctx.roleOf`. The conditions combine as `conditionsMet` does (an `anyOf` run is one OR-group,
 *  every group must hold). A ship with no role (the DPS calculator's synthesized enemy) reads the
 *  fight-wide `ctx.enemyType` instead — the configured class there, absent in battle — and with
 *  neither it never matches. Empty `roleConditions` → true. */
function victimRoleMatches(
    roleConditions: Ability['conditions'],
    victimId: string,
    ctx: IntentExecContext
): boolean {
    const role = ctx.roleOf?.(victimId);
    return groupConditions(roleConditions).every((group) =>
        group.some((c) => {
            const matches =
                role !== undefined
                    ? matchesRoleCategory(role, [
                          c.requiredEnemyType!.toUpperCase() as ShipRoleCategory,
                      ])
                    : ctx.enemyType === c.requiredEnemyType;
            return c.negate ? !matches : matches;
        })
    );
}

function splitDrainGateConditionsByShape(intent: Intent): DrainGateSplit {
    // The self hp-threshold on an on-hp-threshold-crossed ability is TRIGGER CONFIG (the listener
    // read N from it), NOT a drain-time gate. The crossing already proved the threshold; re-gating
    // at drain time would WRONGLY BLOCK the reaction when an earlier reactive heal in the intent
    // queue lifted the owner back above N before this intent drains.
    // `perVictim: NO_CONDITIONS` is DELIBERATE: that self condition is re-checked NOWHERE, on
    // purpose — it stopped being a gate. Handing it to `perVictimOk` would re-instate exactly the
    // block this arm exists to prevent, because `buildPerVictimConditionCtx` inherits `selfHpPct`
    // from the owner's base ctx, so the per-target re-check evaluates it identically to the global
    // gate it just bypassed.
    if (intent.ability.trigger === 'on-hp-threshold-crossed') {
        return {
            kept: intent.ability.conditions.filter(
                (c) => !(c.subject === 'hp-threshold' && c.hpSubject === 'self')
            ),
            perVictim: NO_CONDITIONS,
        };
    }
    // An enemy-oriented `hp-threshold` gate is re-evaluated PER RESOLVED TARGET by the branch
    // below, so it must not also gate globally: drain-time `enemyHpPct` is ABSENT (there is no
    // fight-wide enemy-HP reading at all), so gating an AoE on it would either block everything or
    // false-pass the whole footprint.
    // Only an ENEMY/target-oriented hp-threshold is dropped: a SELF one keeps gating normally
    // (buildShipAbilities.ts's re-target never attaches target:'all-enemies' for a self-only
    // hp-threshold — see that file's matching narrowing).
    // RE-CHECKED IN, one site per resolution site — every one of these is load-bearing, because a
    // dropped condition with no re-check is an ALWAYS-ON gate:
    //   `damage` — all-enemies via `resolveAoEReactiveDamageVictims`; the single-target paths via
    //              the `perVictimOk` filter on `victimIds`; the hp/shield-basis path (which returns
    //              before `victimIds` exists) via `perVictimOk(sourceId)`.
    //   `debuff` — `perVictimOk(applicationTargetId)` inside the application loop (NOT on
    //              `counterTargetId`, which the on-crit route never stamps).
    //   `purge`  — `perVictimOk(targetId)`.
    // EVERY OTHER SHAPE KEEPS ITS ENEMY GATE GLOBAL — and NOT because it resolves no opposing
    // victim. Several plainly do: the `counter` branch resolves its victim from
    // `eventCtx.counterTargetId`, and the `dot` / `convert-dot` branches land on a real victim via
    // `landDotOn`. All three are enemy-facing. The real reason they are left out is the OTHER half
    // of this function's promise: NO PER-TARGET RE-CHECK SITE EXISTS IN THOSE BRANCHES YET. Adding
    // them here without one would not fix a dead gate, it would make that gate ALWAYS-ON — strictly
    // worse than today, where a non-self `hp-threshold` on a `counter` / `dot` / `convert-dot` reads
    // an ABSENT `enemyHpPct` and `conditionMet` refuses that reading before the comparator switch
    // — so the gate is unresolvable rather than evaluated against a stale constant, and is
    // therefore dead-but-FAILS-CLOSED: unfixed, never over-firing.
    // SO: ADDING A SHAPE TO THE `dt === …` TEST BELOW IS ONLY SAFE ONCE THAT SHAPE'S BRANCH CALLS
    // `perVictimOk` (or a named dedicated re-check) on the target it actually resolves. Do not
    // "tidy" `dot`, `convert-dot` or `counter` into the list because they look enemy-facing —
    // enemy-facing with no re-check is exactly the dangerous combination. The genuinely
    // ally/self-facing shapes (`buff`, `heal`, `shield`, `cleanse`) resolve no opposing victim at
    // all, so for them the question does not arise either way.
    // ARM ORDERING: an `on-hp-threshold-crossed` intent takes an earlier arm and never reaches
    // here — such an intent's non-self hp-threshold stays in `kept`
    // (still gating globally, dead on a positional run) and, because that arm returned
    // `perVictim: NO_CONDITIONS`, is NOT also re-checked per target. Single gate, not two.
    const dt = dispatchType(intent);
    if (dt === 'damage' || dt === 'debuff' || dt === 'purge') {
        // `enemy-debuff` is dropped for `damage` + `all-enemies` ONLY, re-checked by
        // `resolveAoEReactiveDamageVictims`. The ASYMMETRY with
        // `hp-threshold` (dropped for `debuff` / `purge` / single-target `damage` too) IS
        // DELIBERATE — do not "tidy" the two into one set. `buildPerVictimConditionCtx` populates
        // `enemyDebuffNames` unconditionally, which converts the undefined-sentinel →
        // owner-scoped-`enemyDebuffCount` fallback (see evaluateConditions' `enemy-debuff` case)
        // into a NAME match, which is not behaviour-preserving in the safe direction: such a gate can
        // newly FIRE (the victim carries the name while the owner-scoped count is 0), not merely
        // newly block. Widening it is its own change with its own tests.
        // `on-enemy-debuff-inflicted` (APEX's Block Shield: "if that enemy has 3 or more debuffs
        // on a debuff infliction") reads the count on the enemy just inflicted, as of that
        // landing (`debuffVictimDebuffCount`), re-checked by the `debuff` branch's `perVictimOk`.
        const dropEnemyDebuff =
            (dt === 'damage' && intent.ability.target === 'all-enemies') ||
            (dt === 'debuff' && intent.ability.trigger === 'on-enemy-debuff-inflicted');
        const isPerVictim = (c: Ability['conditions'][number]): boolean =>
            (c.subject === 'hp-threshold' && c.hpSubject !== 'self') ||
            (dropEnemyDebuff && c.subject === 'enemy-debuff');
        const perVictim = intent.ability.conditions.filter(isPerVictim);
        if (perVictim.length > 0) {
            return { kept: intent.ability.conditions.filter((c) => !isPerVictim(c)), perVictim };
        }
    }
    return { kept: intent.ability.conditions, perVictim: NO_CONDITIONS };
}

/** The conditions that still gate a reactive intent GLOBALLY at drain time (the `kept` half). */
function scrubDrainGateConditions(intent: Intent): Ability['conditions'] {
    return splitDrainGateConditions(intent).kept;
}

/** Exactly the conditions a branch owes a per-resolved-target re-check — the OTHER half of the same
 *  split, so it can never disagree with what `scrubDrainGateConditions` removed. Empty → the branch
 *  has nothing to re-check. */
function perVictimEnemyConditions(intent: Intent): Ability['conditions'] {
    return splitDrainGateConditions(intent).perVictim;
}

function buildDrainContext(ctx: IntentExecContext, ownerId: string, intent?: Intent) {
    const ownerActor = ctx.actorById?.(ownerId);
    // Owner-aware drain gate: self-buff names come from the OWNER's snapshot so each
    // owner's reactive follow-up is gated against ITS OWN active buffs + the shared enemy state.
    // `includeAbilitySelfNames` is now TRUE at drain time so the gate ALSO sees ability-sourced
    // timed self statuses (which snapshot() excludes because they carry payloads) — this lets a
    // drain-time `self-buff` gate fire off an ability-granted self-buff (e.g. Cloaking's Stealth
    // satisfying the Ambush implant's Stealth gate). This is a GENERAL broadening — it applies to
    // ANY drain-path ability gated on a `self-buff` whose buff is ability-sourced (skill-parsed
    // self-buff gates too, not just the Ambush registry entry); Ambush is merely the first consumer.
    // Verified golden-neutral: zero `.snap` drift across the full suite, since no LIVE fixture pairs
    // such a status with a drain-time self-buff gate. (The enemy-debuff side stays snapshot-only —
    // see buildActorConditionContext doc.)
    const drain = buildActorConditionContext(ctx.statusEngine, ownerId, {
        includeAbilitySelfNames: true,
        ownerIsEnemySide: ownerActor?.side === 'enemy',
        // Live DoT stack counts + per-family map (Belladonna's "3+ Acidic Decay" gate) at drain
        // time. `ctx.genericDoTEntries` is optional (test fixtures may omit it).
        ...dotReadings(ctx),
        enemyType: ctx.enemyType,
        // NO fight-wide enemy-HP reading. Enemy-HP gates that CAN be re-checked per resolved
        // target already are (`perVictimOk`, see splitDrainGateConditions); the rest are honestly
        // unresolvable. Do not reintroduce a scalar here.
        // Live self-HP% for drain-time hp-threshold gates: the engine reads each owner's own
        // current/max HP, both sides. The `?? 100` fallback is for callers with no closure.
        // A reaction to a hit on its owner reads the HP stamped at that hit
        // (`eventCtx.ownerHpPctAtHit`) instead.
        selfHpPct: intent?.eventCtx?.ownerHpPctAtHit ?? ctx.selfHpPctFor?.(ownerId) ?? 100,
        // Names only — never folded, no double-fold: the drain owner's `enemy-buff` gate
        // reads the UNION of its opposing side's self-buffs; its `self-debuff` gate reads its OWN
        // enemy-applied debuffs (per-target store keyed by ownerId). Both read EMPTY on a DPS run
        // — an emptiness of CONTENT, not of roster: every `simulateDPS` run carries a real enemy
        // (the normalization boundary refuses a roster-less run), the synthesized stand-in holds
        // no self-buffs, and nothing debuffs the player actors. Same reading as
        // `IntentExecContext.enemyAttackerIds` above.
        enemyBuffNames: selfBuffNamesForOwners(
            ctx.statusEngine,
            (ctx.enemyAttackerIds ?? []).filter((id) => ctx.isActorAlive?.(id) ?? true)
        ),
        selfDebuffNames: ownerDebuffNamesFor(ctx.statusEngine, ownerId),
        // Named debuffs plus every DoT stack on the owner (R22) — absent without an actor reader.
        ...(ownerActor ? { selfDebuffCount: actorDebuffCount(ctx.statusEngine, ownerActor) } : {}),
        // Live lowest-speed-ally gate (Chakara). Default true → DPS / no-delegate
        // paths keep the lone-actor assumption.
        isLowestSpeedAlly: ctx.isLowestSpeedAllyFor?.(ownerId) ?? true,
        selfShieldFull: ctx.selfShieldFullFor?.(ownerId) ?? false,
        // Live not-hit-this-round gate (Alacrity). Default false → DPS / no-delegate
        // paths read "not hit" ⇒ met.
        wasHitThisRound: ctx.wasHitThisRoundFor?.(ownerId) ?? false,
        // Live first-activator gate (Doomsayer). Default false → DPS / no-delegate
        // paths read "not first" ⇒ not met.
        firstActivator: ctx.firstActivatorId === ownerId,
        // Live last-standing gate (Last Stand). lastStandingId is undefined unless EXACTLY
        // one same-side actor is alive → DPS / no-delegate paths read "not alone" ⇒ not met.
        lastStanding: ctx.lastStandingId === ownerId,
        // Live "first in the row" gate (Torpedo). No delegate → not met.
        frontOfRow: ctx.isFrontOfRowFor?.(ownerId) ?? false,
        // Every-n-turns gate (Chrono Reaver). Default 0 → DPS / no-delegate
        // paths read 0 (the evaluator's t<=0 guard blocks ALL periods at turn 0, so
        // every-n-turns is never met).
        turnsTaken: ctx.turnsTakenFor?.(ownerId) ?? 0,
        // Live enemies-hit-this-cast gate (Berserker's Marauder Rage). No `?? 1` default anywhere
        // on this path — the delegate itself (engine.ts) returns `undefined` when
        // `enemiesHitThisCastByActor` has no entry for `ownerId`. That happens
        // for two genuinely different reasons, both meaning the footprint is UNKNOWN rather than
        // "hit exactly one enemy": (1) no delegate was supplied at all (DPS mode / a test fixture
        // that omits engine wiring), and (2) a delegate IS wired but this owner has not yet had a
        // turn (focus/team/enemy) recorded this combat — e.g. a round-1 start-of-round drain
        // firing before turn 1 resolves, or a reactive draining for this owner off another
        // actor's earlier action before this owner has taken its own first turn. Either way the
        // gate is unresolvable rather than answered by a number describing no cast. Tygr's
        // `gte 2` and Berserker's `gte 3` are unaffected — a fabricated 1 already failed both.
        enemiesHitThisCast: ctx.enemiesHitThisCastFor?.(ownerId),
        // Live same-team ally ship names (Isha/Nayra reciprocal Override gate). Only when
        // the engine supplied a name map (team-sim). `playerIds` is the drain owner's OWN side; a
        // TEAM-MEMBERSHIP name list excludes the owner's own name by construction (Isha/Nayra name
        // each other, never themselves) — a separate rule from the "an ally" trigger-scope ruling
        // above, which this gate does not use. Keep only living members, and map ids → names.
        // Absent map → undefined → assume-met fallback.
        allyTeamNames: ctx.nameByActorId
            ? ctx.playerIds
                  .filter((id) => id !== ownerId && (ctx.isActorAlive?.(id) ?? true))
                  .map((id) => ctx.nameByActorId?.get(id))
                  .filter((n): n is string => n !== undefined)
            : undefined,
    });
    // "Any enemy with N or more debuffs" (Asphyxiator's round-start gain) reads the most-debuffed
    // living opponent, counting every named debuff, DoT stack and Echoing Burst on it (R88/R109).
    // No opposing roster reader (a hand-built ctx) leaves the owner-scoped reading as it was.
    const opposing = (ctx.livingOpposingActorIds?.(ownerId) ?? [])
        .map((id) => ctx.actorById?.(id))
        .filter((a): a is CombatActor => a !== undefined);
    if (opposing.length === 0 || drain.enemyDebuffCount === undefined) return drain;
    return {
        ...drain,
        enemyDebuffCount: Math.max(...opposing.map((a) => actorDebuffCount(ctx.statusEngine, a))),
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// NAMES-ONLY status exposure — for the player-side `enemy-buff` /
// `self-debuff` condition gates. These read buff/debuff NAMES from the status
// engine WITHOUT folding any effect. Effects are folded exactly once elsewhere
// (snapshot()'s active lists + activeAbilityStatuses/timedAbilityStatuses); these
// helpers add ONLY names to a condition context, so there is no double-fold.
//
// Payload-exclusion rule: ability-sourced statuses carry a payload and are
// excluded from snapshot() (the `!s.payload` guards). To surface their names we
// pull them from timedAbilityStatuses/activeAbilityStatuses (which DO return
// payload-carriers) — names only, never re-applying the payload effect.
// ─────────────────────────────────────────────────────────────────────────────

// Neutral resolver for the names-only aura/accum reads: a status's own conditions are evaluated
// against a NAMES-ONLY round context. It deliberately supplies no enemy-HP or target-stat
// reading, so any such gate here is UNRESOLVABLE rather than silently satisfied by a full-HP
// phantom — this ctx has no victim. It is a names-existence approximation: an
// "enemy has a buff" / "self has a debuff" gate only needs to know the status is present.
//
// `noOpposingVictim: true` is EXPLICIT, not incidental — this constant already passes
// literal `0`s for every DoT stack count, which `buildRoundContext` would otherwise sum into a real
// (satisfiable-by-`eq 0`) `enemyDebuffCount`/`enemyDotCount` of exactly 0, and default
// `enemyShielded` to a real `false`. `tsc` cannot flag a missing optional field, and a call site
// that "looks obviously zero, obviously fine" is exactly the shape this class of bug hides in.
// This ctx has no victim, so it must say so explicitly rather than relying on its zeroed inputs
// to happen to produce the same answer.
const NEUTRAL_NAMES_CTX = buildRoundContext({
    selfBuffNames: [],
    landedEnemyDebuffCount: 0,
    corrosionStacks: 0,
    infernoStacks: 0,
    bombStacks: 0,
    effectiveCritRate: 0,
    noOpposingVictim: true,
});

/** Union of self-buff NAMES held by the given owners (e.g. all enemy attackers).
 *  Scheduled non-payload buffs come from snapshot().activeSelfBuffs; payload-carrying
 *  ability self statuses (timed window-persisting + aura/accum) come from the
 *  ability-status reads. Used to populate `enemyBuffNames` for any actor's
 *  `enemy-buff` gate: a player actor sees the enemy attackers, an enemy actor sees
 *  the player team — the engine passes the correct opposing owner ids; this function
 *  just unions self-buff names for whatever owner ids it's given. Aggregation choice:
 *  UNION across all the given owners (the condition is
 *  conceptually "does an enemy have a buff", not "does THIS enemy" — the simplest
 *  correct interpretation for multi-enemy healing mode). De-duplicated. */
export function selfBuffNamesForOwners(statusEngine: StatusEngine, ownerIds: string[]): string[] {
    const names = new Set<string>();
    for (const ownerId of ownerIds) {
        const snap = statusEngine.snapshot(ownerId);
        for (const ab of snap.activeSelfBuffs) {
            if (ab.stacks === undefined || ab.stacks > 0) names.add(ab.buffName);
        }
        for (const s of statusEngine.timedAbilityStatuses('self', ownerId)) {
            names.add(s.active.buffName);
        }
        for (const s of statusEngine.activeAbilityStatuses(
            'self',
            () => NEUTRAL_NAMES_CTX,
            ownerId
        )) {
            names.add(s.active.buffName);
        }
    }
    return [...names];
}

/** The remaining turns of every timed status `actorId` holds: its self-buff store and its
 *  per-victim debuff store, both scheduled and ability-sourced entries (`snapshot` plus
 *  `timedAbilityStatuses`, which together cover each timed map). Only finite numeric windows are
 *  reported — the `'recurring'` and `'permanent'` sentinels and a hit-counted status's Infinity
 *  have no countdown. A pure read. */
export function timedStatusDurations(
    statusEngine: StatusEngine,
    actorId: string
): { buffs: StatusDuration[]; debuffs: StatusDuration[] } {
    const finite = (rows: ActiveBuff[]): StatusDuration[] =>
        rows.flatMap((ab) =>
            typeof ab.turnsRemaining === 'number' && Number.isFinite(ab.turnsRemaining)
                ? [{ buffName: ab.buffName, turnsRemaining: ab.turnsRemaining }]
                : []
        );
    const self = statusEngine.snapshot(actorId);
    const enemy = statusEngine.snapshot(undefined, actorId);
    return {
        buffs: finite([
            ...self.activeSelfBuffs,
            ...statusEngine.timedAbilityStatuses('self', actorId).map((s) => s.active),
        ]),
        debuffs: finite([
            ...enemy.activeEnemyDebuffs,
            ...statusEngine.timedAbilityStatuses('enemy', undefined, actorId).map((s) => s.active),
        ]),
    };
}

/** Count of DISTINCT owners (out of the given owner ids) currently
 *  holding the named self-buff. Reads the SAME three sources as {@link selfBuffNamesForOwners}
 *  (scheduled activeSelfBuffs + timed ability statuses + aura/accum ability statuses) but per
 *  OWNER rather than as a deduped name union — this is what lets Selenite's "10% more direct
 *  damage for every enemy with Stealth" tell 1 stealthed enemy from N, which a name union
 *  cannot. Each owner counts at most once even if the buff is present via multiple sources. */
export function countOwnersWithSelfBuff(
    statusEngine: StatusEngine,
    ownerIds: string[],
    buffName: string
): number {
    let count = 0;
    for (const ownerId of ownerIds) {
        if (ownerHoldsSelfBuff(statusEngine, ownerId, buffName)) count += 1;
    }
    return count;
}

/** Does `ownerId` currently hold the named self-buff? Reads the SAME three sources as
 *  {@link selfBuffNamesForOwners} (scheduled snapshot self-buffs + timed ability statuses +
 *  aura/accumulating ability statuses), which is what makes it correct for a payload-less
 *  marker like Stealth — such a status carries no `parsedEffects` to look for, only a name.
 *  Shared with {@link countOwnersWithSelfBuff} so the per-recipient reader used by
 *  `Ability.recipientFilter`'s `hasStatus` axis cannot drift from the counting one. */
export function ownerHoldsSelfBuff(
    statusEngine: StatusEngine,
    ownerId: string,
    buffName: string
): boolean {
    const snap = statusEngine.snapshot(ownerId);
    return (
        snap.activeSelfBuffs.some(
            (ab) => ab.buffName === buffName && (ab.stacks === undefined || ab.stacks > 0)
        ) ||
        statusEngine
            .timedAbilityStatuses('self', ownerId)
            .some((s) => s.active.buffName === buffName) ||
        statusEngine
            .activeAbilityStatuses('self', () => NEUTRAL_NAMES_CTX, ownerId)
            .some((s) => s.active.buffName === buffName)
    );
}

/** Total STACK count of a single named self-buff held by `ownerId`, aggregated across the SAME
 *  three sources as {@link selfBuffNamesForOwners} (scheduled snapshot self-buffs + timed ability
 *  statuses + aura/accum ability statuses). This is the stacks-aware sibling of the name-only
 *  reads: consumers that need the count (Protection damage-transfer's per-stack fraction) cannot
 *  use `snapshot().activeSelfBuffs` alone — that surfaces only SCHEDULED (non ability-sourced)
 *  buffs on the 'attacker' owner, so an aura-granted Protection (Meatshield) or any
 *  non-'attacker' owner's Protection would be invisible (the trap documented at the Cheat-Death
 *  detection site in engine.ts). A single status instance lands in EXACTLY ONE of the three
 *  sources (payload-carrying statuses are excluded from snapshot; timed and aura/accum live in
 *  disjoint maps), so summing across all three does not double-count. A stackless entry counts as
 *  1; a seeded-but-inert (stacks === 0) entry counts as 0. */
export function selfBuffStacksForOwner(
    statusEngine: StatusEngine,
    ownerId: string,
    buffName: string
): number {
    let total = 0;
    for (const ab of statusEngine.snapshot(ownerId).activeSelfBuffs) {
        if (ab.buffName === buffName && (ab.stacks === undefined || ab.stacks > 0))
            total += ab.stacks ?? 1;
    }
    for (const s of statusEngine.timedAbilityStatuses('self', ownerId)) {
        if (
            s.active.buffName === buffName &&
            (s.active.stacks === undefined || s.active.stacks > 0)
        )
            total += s.active.stacks ?? 1;
    }
    for (const s of statusEngine.activeAbilityStatuses('self', () => NEUTRAL_NAMES_CTX, ownerId)) {
        if (
            s.active.buffName === buffName &&
            (s.active.stacks === undefined || s.active.stacks > 0)
        )
            total += s.active.stacks ?? 1;
    }
    // The per-owner stack LEDGER, folded last and clamped here rather than at the write.
    // It is what makes an AURA-granted count mutable at all: an aura reports its STATIC
    // `payload.stacks` and `auraSelfMaps` is written only at construction, so a stolen
    // Meatshield stack shows up here and nowhere else. Signed, so it also carries the
    // ACQUIRED stacks of a thief that holds no grant of its own (a Pallas), which contributes
    // nothing to any of the three store reads above.
    //
    // CLAMPED AT THE TOTAL, not per term: a delta more negative than the stores hold reads as 0
    // rather than dragging a sum negative and cancelling another owner's stacks downstream.
    return Math.max(0, total + statusEngine.selfBuffStackAdjustment(ownerId, buffName));
}

/** How many stacks one held status entry is: a live `active.stacks` counts that many (0 for a
 *  seeded-but-inert accumulating entry); otherwise an ability status counts its payload's declared
 *  stacks and a scheduled entry counts 1. The one per-entry rule behind every buff COUNT
 *  (`buffStackCount`) and every named-debuff COUNT (`namedDebuffCount`). */
function statusEntryStackCount(e: ActiveBuff | ActiveAbilityStatus): number {
    const active = 'active' in e ? e.active : e;
    if (active.stacks !== undefined) return Math.max(0, active.stacks);
    return Math.max(1, ('payload' in e ? e.payload.stacks : undefined) ?? 1);
}

/** How many buffs a list of held buff entries is: one per STACK, not one per entry or name (owner
 *  ruling R37, the buff-side mirror of R26 — Core Charge I ×4 is 4 buffs), per
 *  `statusEntryStackCount`. Every buff COUNT ("for each buff on the enemy", "for each buff on
 *  itself", "3 or more buffs", "the enemy with the most buffs") reads through this — or
 *  `actorBuffCount` for a stored actor; presence and NAME reads stay on the deduped name lists. */
export function buffStackCount(entries: readonly (ActiveBuff | ActiveAbilityStatus)[]): number {
    return entries.reduce((n, e) => n + statusEntryStackCount(e), 0);
}

/** `buffStackCount` of `entries` held by `ownerId`, with the per-owner stack ledger folded in per
 *  NAME and clamped at 0: a stolen Protection stack is one buff fewer on the victim and one buff
 *  more on a thief, including a thief with no entry of that name in `entries`. The one rule behind
 *  every owner-keyed buff COUNT (`actorBuffCount`, the `selfBuffCount` subject). */
export function buffStackCountWithLedger(
    statusEngine: StatusEngine,
    ownerId: string,
    entries: readonly (ActiveBuff | ActiveAbilityStatus)[]
): number {
    const byName = new Map<string, number>();
    const add = (name: string, n: number): void => {
        byName.set(name, (byName.get(name) ?? 0) + n);
    };
    for (const e of entries) add(('active' in e ? e.active : e).buffName, buffStackCount([e]));
    for (const name of statusEngine.selfBuffStackAdjustmentNames(ownerId)) add(name, 0);
    let total = 0;
    for (const [name, n] of byName)
        total += Math.max(0, n + statusEngine.selfBuffStackAdjustment(ownerId, name));
    return total;
}

/** How many buffs `ownerId` carries right now (`buffStackCountWithLedger`), across the SAME three
 *  sources as {@link selfBuffNamesForOwners}. */
export function actorBuffCount(statusEngine: StatusEngine, ownerId: string): number {
    return buffStackCountWithLedger(statusEngine, ownerId, [
        ...statusEngine.snapshot(ownerId).activeSelfBuffs,
        ...statusEngine.timedAbilityStatuses('self', ownerId),
        ...statusEngine.activeAbilityStatuses('self', () => NEUTRAL_NAMES_CTX, ownerId),
    ]);
}

/** Enemy-debuff NAMES carried in the per-TARGET store keyed by `targetId` (an actor's
 *  OWN debuffs). Scheduled non-payload debuffs come from snapshot(_, targetId).activeEnemyDebuffs;
 *  payload-carrying ability debuffs (timed + aura/accum) come from the ability-status reads
 *  keyed by the same target. Used to populate `selfDebuffNames` for an actor (either side) whose own
 *  enemy-applied debuffs live under its id (the heal target / tank). De-duplicated. */
export function ownerDebuffNamesFor(statusEngine: StatusEngine, targetId: string): string[] {
    const names = new Set<string>();
    const snap = statusEngine.snapshot(undefined, targetId);
    for (const ab of snap.activeEnemyDebuffs) {
        if (ab.stacks === undefined || ab.stacks > 0) names.add(ab.buffName);
    }
    for (const s of statusEngine.timedAbilityStatuses('enemy', undefined, targetId)) {
        names.add(s.active.buffName);
    }
    for (const s of statusEngine.activeAbilityStatuses(
        'enemy',
        () => NEUTRAL_NAMES_CTX,
        undefined,
        targetId
    )) {
        names.add(s.active.buffName);
    }
    return [...names];
}

/** `s.active` with its stack count made explicit (`statusEntryStackCount`) when the entry holds
 *  more than its one implicit stack — an unspent timed entry carries its declared count on the
 *  payload only. For a list of plain `ActiveBuff`s that a debuff count later reads. */
export function activeWithStacks(s: ActiveAbilityStatus): ActiveBuff {
    const n = statusEntryStackCount(s);
    return s.active.stacks === undefined && n === 1 ? s.active : { ...s.active, stacks: n };
}

/** How many debuffs a list of landed named-debuff entries is: one per STACK (owner rulings R73,
 *  R88 — a stackable debuff's stacks are separate debuffs: 3 Defense Shred stacks are 3, Amartya's
 *  2 Exposed stacks are 2), per `statusEntryStackCount`. A debuff that overwrites rather than
 *  stacks holds one stack. The named half of every debuff COUNT; DoT stacks and Echoing Burst
 *  accumulators are the other half (`carriedDebuffEntries`). Pass the full ability status where
 *  one exists: an unspent timed entry carries its stack count on the payload only. */
export function namedDebuffCount(entries: readonly (ActiveBuff | ActiveAbilityStatus)[]): number {
    return entries.reduce((n, e) => n + statusEntryStackCount(e), 0);
}

/** How many named debuffs `targetId` carries: each distinct named debuff (`ownerDebuffNamesFor`'s
 *  three sources) counted per stack (`namedDebuffCount`). A name held in more than one source
 *  counts its largest entry once. */
export function ownerDebuffCount(statusEngine: StatusEngine, targetId: string): number {
    const byName = new Map<string, number>();
    const add = (name: string, n: number): void => {
        byName.set(name, Math.max(byName.get(name) ?? 0, n));
    };
    for (const ab of statusEngine.snapshot(undefined, targetId).activeEnemyDebuffs)
        add(ab.buffName, namedDebuffCount([ab]));
    for (const s of statusEngine.timedAbilityStatuses('enemy', undefined, targetId))
        add(s.active.buffName, namedDebuffCount([s]));
    for (const s of statusEngine.activeAbilityStatuses(
        'enemy',
        () => NEUTRAL_NAMES_CTX,
        undefined,
        targetId
    ))
        add(s.active.buffName, namedDebuffCount([s]));
    let total = 0;
    for (const n of byName.values()) total += n;
    return total;
}

/** How many debuffs `actor` carries right now: its named debuffs (`ownerDebuffCount`) plus every
 *  DoT stack and Echoing Burst accumulator it carries (`carriedDebuffEntries`) — the same sum a
 *  cast's "N or more debuffs" gate reads for a struck enemy. */
export function actorDebuffCount(statusEngine: StatusEngine, actor: CombatActor): number {
    return ownerDebuffCount(statusEngine, actor.id) + carriedDebuffEntries(actor);
}

/**
 * Cleanses up to `count` debuffs from `actorId` — the one removal both cleanse executors (cast and
 * reactive) call. The pool is every debuff `actorDebuffCount` counts: its named debuffs, each DoT
 * stack it carries (owner ruling R27) and each Echoing Burst accumulator (`dotCleanseCandidates`),
 * taken NEWEST APPLIED FIRST across both kinds (owner ruling 2026-10-04: Attack Down and 2
 * Corrosion stacks, "cleanses 1 debuff" → whichever was inflicted last goes). A typed cleanse
 * (`debuffType`, Nyxen's "cleanses 2 Bomb" / "2 damage over time debuffs") skips the named
 * debuffs: `'bomb'` draws on Bomb stacks and Echoing Burst accumulators, `'dot'` on Corrosion,
 * Inferno and generic DoT stacks only (owner ruling R112), then takes the newest. `actor` absent
 * (a hand-built ctx without an actor reader) → named debuffs only. Returns how many were removed.
 *
 * `keep` ("cleanses all but 5 debuffs") turns the amount into `held - keep`, where `held` counts
 * every debuff the holder carries, unremovable ones included; the pool still offers removable
 * debuffs only, so an unremovable debuff stays and the holder may end above `keep`.
 */
export function cleanseDebuffs(
    statusEngine: StatusEngine,
    actorId: string,
    actor: CombatActor | undefined,
    count: number | 'all',
    debuffType?: 'bomb' | 'dot',
    keep?: number
): number {
    const amount =
        keep === undefined
            ? count
            : Math.max(
                  0,
                  (actor
                      ? actorDebuffCount(statusEngine, actor)
                      : ownerDebuffCount(statusEngine, actorId)) - keep
              );
    return statusEngine.cleanse(
        actorId,
        amount,
        actor ? dotCleanseCandidates(actor, debuffType) : [],
        debuffType === undefined
    );
}

/** The two heal channels an enemy-applied debuff can move, as additive percentage POINTS (-50
 *  means -50%). One named shape rather than hand-written copies of the same object literal: it is
 *  `victimOwnEnemyHealModifiers`'s return and `liveHealChannelPct`'s channel key (#367). The heal
 *  pair reaches `runPlayerTurn` as part of `enemyAppliedFamilies`, not as a shape of its own —
 *  see that arg's doc for why a family map rather than summed percentages. */
export interface EnemyAppliedHealModifiers {
    /** `Inc. Repair Down/Up` — repairs LANDING on this actor. */
    incomingHealPct: number;
    /** `Out. Repair Down` — repairs this actor PERFORMS. */
    outgoingHealPct: number;
}

/** Enemy-APPLIED heal-channel modifiers carried by `victimId` in its OWN per-victim enemy store
 *  (#367). Returns additive percentage points for the two channels an enemy debuff can move:
 *  `incomingHealPct` (`Inc. Repair Down/Up` — repairs LANDING on this actor) and
 *  `outgoingHealPct` (`Out. Repair Down` — repairs this actor PERFORMS).
 *
 *  PAYLOAD CHANNELS ONLY, deliberately — the two per-victim ability stores (timed, where every
 *  corpus applier lands, and aura/accumulating). The SCHEDULED channel is excluded for two
 *  reasons: (1) `upsertBuff` is hardcoded to the global `__enemy__` key, so the per-victim
 *  scheduled store is empty in every run today; (2) reading the GLOBAL `__enemy__` bucket here —
 *  as `victimEnemyBuffs` does for the DAMAGE channel — would be actively WRONG for this purpose:
 *  for a PLAYER victim that bucket holds the debuffs the PLAYER side inflicted on ENEMIES, so a
 *  player ship would have its own team's inflicted `Inc. Repair Down` applied to itself. Do not
 *  "unify" this with `victimEnemyBuffs` without re-reading that function's jsdoc.
 *
 *  ⚠️ THAT REASONING IS ABOUT A PLAYER VICTIM ONLY, AND IT LEAVES A RESIDUAL GAP. For an ENEMY
 *  victim the global `__enemy__` bucket is exactly the right source — it holds the debuffs the
 *  player side inflicted on enemies, which is what an enemy victim's own incoming-repair channel
 *  should read — and this function does not read it. So an `Inc. Repair Down` ticked by hand in the
 *  calculator's ENEMY-DEBUFF PICKER still has NO arithmetic effect on an enemy's repairs: exactly
 *  the symptom #367 was filed for, surviving on the scheduled channel because `upsertBuff` is
 *  hardcoded to `DEFAULT_ENEMY_TARGET` (statusEngine.ts) and no actor carries that id, so the
 *  per-victim read below finds nothing. Deliberately NOT fixed here — reading the global bucket
 *  needs a victim-side condition (enemy victims only) that the DAMAGE channel's helper does not
 *  have either, and getting it wrong re-introduces the player-side self-debuff bug above. Filed as
 *  a follow-up; the two payload channels below are the ones #367 fixed.
 *
 *  TIER SHADOWING IS INHERITED, NOT IMPLEMENTED. `applyTimedAbilityStatus` already family-keys
 *  and tier-upserts (`deriveFamilyKey`), so an `Inc. Repair Down I` is already absent from the
 *  store whenever an `Inc. Repair Down II` is live. The fold is therefore a plain additive sum,
 *  which is the locked game rule (spec R1: same-family statuses overwrite by highest tier, then
 *  survivors add).
 *
 *  ⚠️ THIS SCALAR READER IS NOT THE TURN LOOP'S SOURCE (#396). The plain sum below adds an
 *  enemy-applied instance to whatever the actor's own self store contributes, and highest-tier-wins
 *  is the GENERAL rule across that boundary too — the standing justification ("only one
 *  `Inc. Repair Down` can stand today") is about reachability, not arithmetic. So `buildTurnArgs`
 *  passes `victimOwnEnemyFamilies` instead, and `runPlayerTurn` shadows the two heal channels
 *  exactly as it shadows the two outgoing ones. What this reader supplies is the RAW enemy-side
 *  total, which `liveHealChannelPct` needs as the un-shadowed input to its own comparison.
 *
 *  Team-agnostic: the enemy store is keyed by targetId regardless of which side the victim is on,
 *  so this reads a player-inflicted debuff on an enemy ship identically.
 *
 *  Carries the same NEUTRAL-ctx approximation as `victimEnemyBuffs`/`ownerDebuffNamesFor` on the
 *  aura/accumulating branch. It does not bite here: every corpus status in these two channels
 *  (`Inc. Repair Down I/II/III`, `Out. Repair Down II`) is TIMED, and the timed channel is gated
 *  at application time, before this read. Verified against `docs/ship-skills.csv` (2026-08-23):
 *  EVERY corpus occurrence of these statuses carries an explicit "for N turns" — there is no
 *  permanent or stacking variant to fall into the aura arm. That includes the appliers that
 *  inflict reactively rather than from a damage clause (Sansi on being hit, Nayra on an enemy
 *  repairing). */
export function victimOwnEnemyHealModifiers(
    statusEngine: StatusEngine,
    victimId: string
): EnemyAppliedHealModifiers {
    let incomingHealPct = 0;
    let outgoingHealPct = 0;
    const fold = (s: ActiveAbilityStatus): void => {
        const { parsedEffects, stacks } = s.payload;
        incomingHealPct += (parsedEffects.incomingHeal ?? 0) * stacks;
        outgoingHealPct += (parsedEffects.outgoingHeal ?? 0) * stacks;
    };
    for (const s of statusEngine.timedAbilityStatuses('enemy', undefined, victimId)) fold(s);
    for (const s of statusEngine.activeAbilityStatuses(
        'enemy',
        () => NEUTRAL_NAMES_CTX,
        undefined,
        victimId
    ))
        fold(s);
    return { incomingHealPct, outgoingHealPct };
}

/** The channels the TURN LOOP shadows across the store boundary: #389's two outgoing-damage
 *  channels, #367's two heal channels (#396), and #398's three damage-path stat channels.
 *
 *  WHY `crit`/`critDamage`/`security` ARE HERE (#398). The DAMAGE fold consumes them:
 *  `dmgStats.totals.critBuff` becomes `effectiveCrit` (the per-hit crit roll),
 *  `dmgStats.critDamage` is the crit multiplier, and `dmgStats.security` is the basis for
 *  security-scaled damage (Prophet's "damage equal to 50x its security" — the owner ruled that
 *  Security Down is ONE stat with BOTH effects, so it must cut that damage as well as raising how
 *  easily debuffs land). None of the three reaches the damage path via `foldActorBuffTotals`,
 *  which `effectiveDamageStatsOf` never calls — so this is a genuinely SECOND fold site for them,
 *  not a duplicate of the status-mode one.
 *
 *  WHY `speed` AND `hacking` ARE DELIBERATELY ABSENT. The turn fold never consumes speed (turn
 *  order reads `effectiveSpeedOf` → `foldSpeedBuffPct` live), and debuff landing runs solely
 *  through `liveDebuffLandingChance`. Both fold via `foldActorBuffTotals` instead
 *  (`FOLD_SHADOW_CHANNELS`); adding them here would be inert at best and a double-count at worst.
 *
 *  WHY `defense` IS HERE. The actor's own defence is the basis of defence-scaled damage and
 *  heals (`dmgStats.defence`). A Defense Down an opponent landed sits in the actor's enemy-side
 *  store, which the own-side fold never reads. As a VICTIM the same debuff is read separately on
 *  the per-victim path (`victimIncomingModifiers`) — a different quantity (mitigation).
 *
 *  `incomingDamage` meets only on that per-victim path — a victim's incoming-damage debuff is
 *  not something the acting actor's own turn fold consumes. */
export const TURN_SHADOW_CHANNELS = [
    'attack',
    'outgoingDamage',
    'incomingHeal',
    'outgoingHeal',
    'crit',
    'critDamage',
    'security',
    'defense',
] as const satisfies readonly ShadowChannel[];

/** Enemy-APPLIED statuses carried by `victimId` in its OWN per-victim enemy store, reduced to the
 *  STRONGEST instance per named family (#389 for the two outgoing-damage channels; #396 generalised
 *  it to every channel with a cross-store meeting point, which for THIS reader's consumer — the
 *  turn loop — adds the two heal channels of #367).
 *
 *  WHY IT EXISTS. The attacker's outgoing fold (`effectiveDamageStatsOf`) folds ONLY self-sourced
 *  stores — scheduled self-buffs, timed/aura `'self'` ability statuses, and the actor's own
 *  modifier abilities. An `Attack Down` the DEFENDER applied lands in the attacker's ENEMY-side
 *  per-victim store, which that fold never reads — so without THIS reader the debuff would land
 *  and change nothing. `parsedEffects.attack` and `parsedEffects.outgoingDamage` have no other
 *  reader on the enemy store (`toEnemyModifiers` extracts `defense` + `incomingDamage`;
 *  `exposedIncomingPct` reads its own channel).
 *
 *  RETURNS FAMILIES, NOT A SUM, and that is the whole point of the shape. The owner ruling
 *  (spec §5) is that the strongest instance of a named family wins across the self/enemy boundary,
 *  so the consumer needs the per-family breakdown to compare against the actor's own instances —
 *  a pre-summed scalar could only ever be added, which is the outcome the ruling rules out.
 *  `buffTotals.shadowedOutgoingDelta` does that comparison.
 *
 *  PAYLOAD CHANNELS ONLY, deliberately — the two per-victim ability stores (timed, where every
 *  corpus applier lands, and aura/accumulating). The SCHEDULED channel is excluded for the SAME
 *  reason spelled out at length on `victimOwnEnemyHealModifiers` above: `upsertBuff` is hardcoded
 *  to the GLOBAL `__enemy__` key, and for a PLAYER actor that bucket holds the debuffs the PLAYER
 *  side inflicted on ENEMIES — reading it here would make a player ship suppress its own attack
 *  with its own team's inflicted `Attack Down`. Do NOT "unify" this with `victimEnemyBuffs`, which
 *  reads that bucket deliberately for a per-VICTIM purpose where the global read is the accepted
 *  approximation.
 *
 *  RESIDUAL GAP, inherited and identical to the heal twin's: an `Attack Down` ticked by hand in the
 *  calculator's ENEMY-DEBUFF PICKER writes only that global bucket, so it has no arithmetic
 *  effect on an enemy's outgoing damage.
 *
 *  Team-agnostic: the enemy store is keyed by targetId regardless of which side the victim is on,
 *  and the caller (`buildTurnArgs`) runs for every acting actor on both sides — so an enemy-applied
 *  `Attack Down` on a PLAYER attacker reads identically. Verified by an independent pre-existing
 *  fixture: `simGolden`'s `healing` board has an ENEMY inflict `Attack Down II` on the player tank.
 *
 *  Carries the same NEUTRAL-ctx approximation as the heal twin on the aura/accumulating branch. It
 *  does not bite: verified against `docs/ship-skills.csv` (2026-08-25), every corpus occurrence of
 *  `Attack Down I/II/III` and `Out. Damage Down I/II/III` carries an explicit "for N turns", so
 *  all of them are TIMED — gated at application time, before this read — and none falls into the
 *  approximated aura arm. */
export function victimOwnEnemyFamilies(
    statusEngine: StatusEngine,
    victimId: string,
    channels: readonly ShadowChannel[] = TURN_SHADOW_CHANNELS
): FamilyMap {
    const payloads: SelectedGameBuff[] = [];
    for (const s of statusEngine.timedAbilityStatuses('enemy', undefined, victimId))
        payloads.push(payloadToSelectedBuff(s.payload));
    for (const s of statusEngine.activeAbilityStatuses(
        'enemy',
        () => NEUTRAL_NAMES_CTX,
        undefined,
        victimId
    ))
        payloads.push(payloadToSelectedBuff(s.payload));
    return familiesOf(payloads, channels);
}

/**
 * One heal channel's percentage-point total for `actorId`, as it stands NOW — for any repair that
 * reads a ship's channel outside that ship's own turn computation (a repair landing on it, a leech
 * or reactive repair it performs).
 *
 * THREE TERMS, all read at call time:
 *   - the actor's pre-fight baseline (`preFightPct`: squad leaders);
 *   - its OWN statuses on the channel (`ownNamedBuffs`: scheduled self-buffs, timed and aura
 *     `'self'` statuses — `victimSelfBuffs`), summed the way `runPlayerTurn` sums them;
 *   - the ENEMY-APPLIED families on the channel (#367), as the post-shadowing DELTA against those
 *     own statuses (#396: highest tier wins per named family whichever side applied it).
 *
 * WHY NOT THE PUBLISHED TURN CTX. `lastTurnCtxByActor` is written only at an actor's own turn, and
 * a timed status ticks at its holder's Post-Turn, AFTER that publish. So a ctx can carry a self-buff
 * that has since expired (Meatshield's `Inc. Repair Up III` running out on a turn he does not
 * re-grant it), or miss an enemy debuff a slower applier landed after it. Reading the stores
 * directly is right at every moment. `ownHealChannelFreshness.test.ts` pins the Meatshield case;
 * `enemyAppliedIncomingRepair.test.ts` the enemy half.
 *
 * NOT for an actor reading its OWN current turn's totals — those are computed in `runPlayerTurn`
 * from the cast's own condition context.
 *
 * WITHOUT `ownNamedBuffs` (a caller that has no `selfBuffLookup`) the own half falls back to the
 * published `ctx`: its total minus the enemy-applied portion it published, plus today's enemy
 * delta; before the actor's first turn, the pre-fight baseline plus the enemy delta. That caller
 * also loses the shadowing comparison — every applied family wins uncontested.
 */
export function liveHealChannelPct(
    statusEngine: StatusEngine,
    actorId: string,
    channel: keyof EnemyAppliedHealModifiers,
    /** The actor's PUBLISHED last-turn ctx, or undefined before its first turn. Read only when
     *  `ownNamedBuffs` is absent. */
    ctx: PlayerRoundCtx | undefined,
    /** The pre-fight baseline for this channel (the actor's `preFight` value, or 0). */
    preFightPct: number,
    /** The actor's OWN named self-sourced statuses (`victimSelfBuffs(...)`). */
    ownNamedBuffs?: SelectedGameBuff[]
): number {
    const shadowChannel: ShadowChannel =
        channel === 'incomingHealPct' ? 'incomingHeal' : 'outgoingHeal';
    const applied = victimOwnEnemyFamilies(statusEngine, actorId, [shadowChannel]);
    const live =
        shadowedDelta(applied, ownNamedBuffs ?? [], [shadowChannel]).delta[shadowChannel] ?? 0;
    if (ownNamedBuffs !== undefined) {
        const own = calculateBuffTotals(toSimBuffs(ownNamedBuffs));
        const ownPct = channel === 'incomingHealPct' ? own.incomingHealBuff : own.outgoingHealBuff;
        return preFightPct + ownPct + live;
    }
    if (ctx === undefined) return preFightPct + live;
    const stale =
        channel === 'incomingHealPct'
            ? ctx.enemyAppliedIncomingHealPct
            : ctx.enemyAppliedOutgoingHealPct;
    return ctx[channel] - (stale ?? 0) + live;
}

// DEFAULT_ENEMY_TARGET is imported from statusEngine.ts — single source of truth.

/** Returns the full per-victim enemy-debuff SET as SelectedGameBuff effects, folding BOTH
 *  channels:
 *  - scheduled (__enemy__ global auras/manual — upsertBuff is hardcoded to '__enemy__')
 *  - ability (payload, per-victim — timed + aura/accum keyed by targetId)
 *  Reads the same three sources as ownerDebuffNamesFor, with ONE deliberate difference: the
 *  scheduled source is keyed to the GLOBAL '__enemy__' store (because upsertBuff is hardcoded to
 *  write there) — NOT per-victim like ownerDebuffNamesFor's snapshot(undefined, targetId). The two
 *  ability sources ARE per-victim (keyed by targetId). If upsertBuff ever becomes per-victim aware,
 *  revisit the scheduled key here. Import-cycle safe: expandEnemyDebuffs + payloadToSelectedBuff
 *  come from ./buffTotals (leaf module), not from ./playerTurn (which imports triggers.ts).
 *
 *  APPROXIMATION NOTE: the aura/accumulating branch — `activeAbilityStatuses('enemy',
 *  () => NEUTRAL_NAMES_CTX, ...)` — deliberately mirrors `ownerDebuffNamesFor`'s names read: it
 *  applies a NEUTRAL gating ctx (full HP, no debuffs, default context) and NO per-round landing
 *  re-roll. This differs from the aggregate `roundEnemyDebuffs` fold in `playerTurn.ts`,
 *  which applies a per-round re-roll (`isApply ? !affinityDisadvantage : roundDebuffLanded()`,
 *  dropping resisted entries) and uses the real gating context. Consequently, for aura/accumulating
 *  enemy debuffs that carry stat effects (`defense`/`incomingDamage`), the per-victim modifier
 *  returned here is an APPROXIMATION that may diverge from what the aggregate would produce.
 *  This is an accepted approximation: it is internally consistent with the names reader (which
 *  Stasis relies on), and Stasis — the primary aura/accum enemy debuff in the current
 *  model — carries empty parsedEffects so no modifier divergence occurs in practice. The timed
 *  ability channel is NOT approximated (landing is gated at application time, before this read). */
export function victimEnemyBuffs(
    statusEngine: StatusEngine,
    targetId: string,
    enemyDebuffLookup: Map<string, SelectedGameBuff[]>,
    /** The acting turn's ALREADY-GATED scheduled enemy effects
     *  (`PlayerTurnResult.scheduledEnemyEffects`). The raw `__enemy__` bucket read below has no
     *  landing gate BY DESIGN (it is the status engine's unconditional store). On a positional run
     *  damage is credited per victim through this function, where the raw read would let a
     *  RESISTED scheduled debuff modify damage anyway — while `RoundData.activeEnemyDebuffs`
     *  correctly reports it as never-landed. Passing the turn's decision in makes both consumers
     *  read ONE draw. Omitted (undefined) → the raw read, which is what every non-positional path
     *  and every unit fixture does. */
    scheduledEffects?: SelectedGameBuff[]
): SelectedGameBuff[] {
    const scheduled =
        scheduledEffects ??
        expandEnemyDebuffs(
            statusEngine.snapshot(undefined, DEFAULT_ENEMY_TARGET).activeEnemyDebuffs,
            enemyDebuffLookup
        );
    return [...scheduled, ...victimAbilityEnemyBuffs(statusEngine, targetId)];
}

/** The ability-channel half of `victimEnemyBuffs`: the timed and aura/accumulating enemy statuses
 *  keyed by `targetId`, from every applier. Per-victim on both teams. Read `victimEnemyBuffs`' doc
 *  for the aura channel's NEUTRAL-ctx approximation. Undefined `targetId` reads the side-wide
 *  `DEFAULT_ENEMY_TARGET` store, as the status engine does. */
export function victimAbilityEnemyBuffs(
    statusEngine: StatusEngine,
    targetId: string | undefined
): SelectedGameBuff[] {
    const timed = statusEngine
        .timedAbilityStatuses('enemy', undefined, targetId)
        .map((s) => payloadToSelectedBuff(s.payload));
    const active = statusEngine
        .activeAbilityStatuses('enemy', () => NEUTRAL_NAMES_CTX, undefined, targetId)
        .map((s) => payloadToSelectedBuff(s.payload));
    return [...timed, ...active];
}

/** The `Inc. DoT Damage Up` % a victim carries right now, from TIMED ability-applied statuses,
 *  one instance per family (highest tier wins). Added to the applier's `PlayerRoundCtx.incomingDotPct` at
 *  every tick and detonation of a DoT on this victim. A timed status was gated once, when it was
 *  applied, so its presence in the store means it landed. Two channels are not read here and are
 *  baked into the applier's `incomingDotPct` at its cast instead:
 *   - scheduled (UI-picked) enemy debuffs: their store is side-wide, not per victim, so a read
 *     keyed by a player-side victim would apply the enemy-debuff picks to the player's own ships;
 *   - aura/accumulating statuses: they re-roll their landing each round at the cast, and the
 *     store does not record that outcome, so only the cast's landed fold can honour a resist. */
export function victimIncomingDotDamagePct(
    statusEngine: StatusEngine,
    targetId: string | undefined
): number {
    const timed = statusEngine
        .timedAbilityStatuses('enemy', undefined, targetId)
        .map((s) => payloadToSelectedBuff(s.payload));
    return toEnemyDotModifier(strongestPerFamily(timed));
}

/** Friendly twin of victimEnemyBuffs: a victim's OWN self-/ally-granted buffs, across all
 *  three channels — scheduled self-buffs (snapshot(victimId).activeSelfBuffs, expanded via
 *  selfBuffLookup), timed ability statuses, and aura/accumulating ability statuses. Used by
 *  the engine's per-victim incoming fold (victimIncomingModifiers) to source friendly
 *  Inc. Damage Down/Up. Team-agnostic: 'self'-side statuses are keyed by the actor's own id
 *  (same read selfBuffNamesForOwners uses for either team). The aura/accumulating channel
 *  carries the same NEUTRAL-ctx approximation noted on victimEnemyBuffs; the live ship sources
 *  (Makoli/Salvation/Shelter/Refine/Battlecry) are TIMED and not approximated.
 *  Returns one instance per named family (`strongestPerFamily`). */
export function victimSelfBuffs(
    statusEngine: StatusEngine,
    victimId: string,
    selfBuffLookup: Map<string, SelectedGameBuff[]>
): SelectedGameBuff[] {
    const scheduled = statusEngine
        .snapshot(victimId)
        .activeSelfBuffs.flatMap((ab) =>
            expandBuffEntry(ab, selfBuffLookup.get(ab.buffName) ?? [])
        );
    const timed = statusEngine
        .timedAbilityStatuses('self', victimId)
        .map((s) => payloadToSelectedBuff(s.payload));
    return strongestPerFamily([...scheduled, ...timed, ...selfAuraBuffs(statusEngine, victimId)]);
}

/** An actor's OWN aura and accumulating self statuses (Centurion's Core Charge stacks, an
 *  always-active passive buff), read at the NEUTRAL ctx — the third self channel, which the
 *  status-mode `foldActorBuffTotals` leaves out. Shared by `victimSelfBuffs` and the opt-in
 *  third layer of `foldActorBuffTotals`, so the two read one list. */
export function selfAuraBuffs(statusEngine: StatusEngine, actorId: string): SelectedGameBuff[] {
    return statusEngine
        .activeAbilityStatuses('self', () => NEUTRAL_NAMES_CTX, actorId)
        .map((s) => payloadToSelectedBuff(s.payload));
}

/**
 * The percentage points an OPPONENT-applied Defense Down (or any opponent-applied `defense`
 * status) moves `actorId`'s own defence stat by: its per-victim enemy store on the `defense`
 * channel, shadowed against `selfFolded` (highest tier wins per named family, whichever side
 * applied it). Add it to the same percentage term the self fold built.
 *
 * `selfFolded` MUST be the exact list the caller's own defence percentage was folded from —
 * `shadowedDelta` subtracts the self contribution when the enemy tier wins.
 *
 * Read `liveOwnDefenceOf` (effectiveStats.ts) for which readers take this delta and which must
 * not (mitigation already reads the same store through `victimIncomingModifiers`).
 */
export function opposingDefencePctOf(
    statusEngine: StatusEngine,
    actorId: string,
    selfFolded: SelectedGameBuff[]
): number {
    return (
        shadowedDelta(victimOwnEnemyFamilies(statusEngine, actorId, ['defense']), selfFolded, [
            'defense',
        ]).delta.defense ?? 0
    );
}

/**
 * The defence an "N% of the applying unit's Defense" grant (Terran Guard) snapshots from its
 * applier: base x (1 + the applier's own percentage defence buffs, all three self channels, plus
 * an opponent-applied Defense Down via `opposingDefencePctOf`, plus its standing passive
 * "+N% defense" `standingDefencePct`). Flat defence is left out, so a re-cast never compounds on
 * the applier's own previous grant.
 */
export function applierDefenceOf(
    statusEngine: StatusEngine,
    applier: CombatActor,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    standingDefencePct: number
): number {
    const self = victimSelfBuffs(statusEngine, applier.id, selfBuffLookup);
    const pct =
        toSelfDefenseModifier(self) +
        opposingDefencePctOf(statusEngine, applier.id, self) +
        standingDefencePct;
    // eslint-disable-next-line no-restricted-syntax -- base defence scaled by the applier's live percentage defence term
    return applier.stats.defence * (1 + pct / 100);
}

/** Resolve a `defenceFlatPctOfCaster` sentinel into a concrete `defenceFlat` from the applier's
 *  defence (`applierDefenceOf`). Effects without the sentinel come back unchanged. */
export function pinApplierDefence(
    effects: ParsedBuffEffects,
    applierDefence: () => number
): ParsedBuffEffects {
    const pct = effects.defenceFlatPctOfCaster;
    return pct === undefined
        ? effects
        : { ...effects, defenceFlat: applierDefence() * (pct / 100) };
}

/** The id of the actor that applied an active 'Provoke' debuff to `actorId`, or undefined
 *  if `actorId` carries no Provoke or the Provoke was applied without a caster identity.
 *  Provoke is a debuff ON the provoked attacker, so it lives in that actor's own enemy-side
 *  per-target store. Single entry expected (family-overwrite keys on 'Provoke'); the casterId
 *  is the provoker, mapped to a living opposing actor by resolvePositionalTarget. */
export function provokerOf(statusEngine: StatusEngine, actorId: string): string | undefined {
    for (const s of statusEngine.timedAbilityStatuses('enemy', undefined, actorId)) {
        if (s.active.buffName === 'Provoke' && s.casterId !== undefined) return s.casterId;
    }
    for (const s of statusEngine.activeAbilityStatuses(
        'enemy',
        () => NEUTRAL_NAMES_CTX,
        undefined,
        actorId
    )) {
        if (s.active.buffName === 'Provoke' && s.casterId !== undefined) return s.casterId;
    }
    return undefined;
}

/** Per-actor forced-targeting/stealth status, read from the status engine for the given
 *  actor ids. Stealth/Taunt are self-buffs (selfBuffNamesForOwners); Concentrate Fire is a
 *  debuff on the focus target (ownerDebuffNamesFor). Read-half only — no applier wiring this
 *  phase. Several taunters are ordered by the attacker's normal targeting
 *  (`resolvePositionalTarget`), not by when each taunt landed. `roleOf` supplies each actor's
 *  ship role for the `defender` flag; an actor without a role reads as a non-defender. */
export function buildForcedTargetingStatus(
    statusEngine: StatusEngine,
    actorIds: string[],
    roleOf?: (id: string) => ShipTypeName | undefined
): Map<string, ActorTargetingStatus> {
    const map = new Map<string, ActorTargetingStatus>();
    for (const id of actorIds) {
        const selfNames = selfBuffNamesForOwners(statusEngine, [id]);
        const debuffNames = ownerDebuffNamesFor(statusEngine, id);
        map.set(id, {
            stealthed: selfNames.includes('Stealth'),
            taunting: selfNames.includes('Taunt'),
            concentrated: debuffNames.includes('Concentrate Fire'),
            marked: debuffNames.includes(MARKED_STATUS),
            defender: matchesRoleCategory(roleOf?.(id), ['DEFENDER']),
        });
    }
    return map;
}

/** Per debuff name, how many of `actors` hold it (a unit counts once per name), read from the
 *  same store as {@link buildForcedTargetingStatus}. Feeds `ConditionContext.enemyDebuffHolderCounts`. */
export function debuffHolderCounts(
    statusEngine: StatusEngine,
    actors: readonly { id: string }[]
): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const { id } of actors) {
        for (const name of new Set(ownerDebuffNamesFor(statusEngine, id))) {
            counts[name] = (counts[name] ?? 0) + 1;
        }
    }
    return counts;
}

function payloadFromConfig(cfg: {
    buffName: string;
    stacks: number;
    parsedEffects: ParsedBuffEffects;
    application?: 'inflict' | 'apply';
}): AbilityStatusPayload {
    return {
        buffName: cfg.buffName,
        stacks: cfg.stacks,
        parsedEffects: cfg.parsedEffects,
        ...(cfg.application ? { application: cfg.application } : {}),
    };
}

/**
 * Resolve the recipient id list for a reactive heal/shield/cleanse intent (the `purge` branch
 * resolves its own single target and never calls this).
 * 'ally'-target: prefers eventCtx.cleansedAllyIds (fans out over EVERY actually-cleansed ally —
 * Cultivator's "that ally"), then eventCtx.damagedAllyId (the ally that was hit),
 * falling back to fallbackTargetId (the heal target). 'all-allies': fans out to every same-side
 * id (ctx.playerIds). 'adjacent-allies': ctx.adjacentAllyIdsFor, falling back to ctx.playerIds.
 * 'lowest-hp-ally': the engine-resolved selector (see below). Anything else
 * (self, enemy, …): the owner only.
 *
 * ⚠️ `'ally'` HERE IS NOT `'ally'` ON THE CAST PATH, and the difference is intended.
 * `recipientsFor` (playerTurn.ts) resolves a cast-slot `'ally'` to the caster's whole own
 * side narrowed by its support footprint — identically to `'all-allies'`. This function keeps the
 * single-recipient meaning, because a reactive clause names a SPECIFIC ally that the triggering
 * event identified ("repairs THAT ally", "cleanses 1 debuff from that ally"), not a footprint. So
 * the heal-vs-cleanse target distinction the parser still emits is a no-op on the cast path and
 * load-bearing here. (Third meaning, for completeness: the standing-leech proc's `'ally'` arm in
 * engine.ts is the player heal anchor, or nobody for an enemy owner — see its OPEN RESIDUAL block.)
 *
 * Note the knock-on: `cleansedAllyIds` comes from `cleanse-performed.targets`, which a cast
 * `'ally'` cleanse fills with every footprint ally that actually lost a debuff, so a "repairs that
 * ally" passive fans out over all of them rather than one. Cultivator is the kit that carries both
 * a plain-`'ally'` cast cleanse and an `'ally'` `on-own-cleanse` repair; Hayyan has the same
 * passive but its cast cleanse is `'all-allies'`, so it fans out either way. Pinned end-to-end,
 * both placements, by `plainAllyCleanseFootprintReach.integration.test.ts`.
 *
 * The OPPOSING-side twin of that knock-on is `cleansedEnemyIds` (stamped from the same
 * `cleanse-performed.targets` on `on-enemy-cleansed`): Pestilence's "inflicts Corrosion II
 * on all cleansed enemies" lands on every ally an opposing plain-`'ally'` cleanse touched.
 */
export function reactiveRecipients(
    intent: Intent,
    ctx: IntentExecContext,
    fallbackTargetId: string
): string[] {
    // Resolved by the engine (it owns live HP), side-relative to the OWNER.
    // Undefined → no recipient (Pallas's "the OTHER ally" with nobody else alive).
    //
    // Returns EARLY, above `footprintFilteredRecipients`, for two reasons that point the same way:
    // a named selector is never narrowed by the support footprint, and the footprint filter's
    // `resolveSupportRecipients` THROWS on this target by design. Without this arm the variant
    // falls into the trailing "anything else" bucket and resolves to `[intent.ownerId]` — the
    // caster, the one recipient its text forbids.
    if (intent.ability.target === 'lowest-hp-ally') {
        // The delegate is REQUIRED on IntentExecContext — no `?.` needed, and none wanted: a
        // missing delegate is a caller bug, not a legitimate "nobody to heal" answer.
        const rid = ctx.lowestHpAllyIdFor(intent.ownerId);
        return rid === undefined ? [] : [rid];
    }
    const base =
        intent.ability.target === 'ally'
            ? intent.eventCtx?.cleansedAllyIds?.length
                ? intent.eventCtx.cleansedAllyIds
                : [intent.eventCtx?.damagedAllyId ?? fallbackTargetId]
            : intent.ability.target === 'all-allies'
              ? ctx.playerIds
              : intent.ability.target === 'adjacent-allies'
                ? (ctx.adjacentAllyIdsFor?.(intent.ownerId) ?? ctx.playerIds)
                : [intent.ownerId];
    return footprintFilteredRecipients(intent, ctx, base);
}

/**
 * Intersect reactive support recipients with the owner's active support footprint.
 *
 * A reactive ability is passive-sourced, and a ship's targeting pattern governs its CAST, not its
 * passives (user-verified 2026-07-31 via Volk — see `Ability.patternScoped`). So the footprint
 * applies only to the abilities whose own clause names the pattern: Graphite's "adds N charges to
 * the charged skill of all allies within the active pattern", AEGIS's and Cultivator's ally-scoped
 * triggers. Everything else reaches any same-side ally.
 *
 * ⚠️ A TEXT-NAMED ally selector never gets here at all, and `patternScoped` is not what keeps it
 * out. `'lowest-hp-ally'` is not footprint-scoped on ANY slot (user-confirmed 2026-08-20):
 * the ability's own text names which ally it reaches, so a pattern cannot narrow it even if the
 * ability also carried `patternScoped`. Each of the three callers therefore resolves it and returns
 * ABOVE this function — `reactiveRecipients`, the reactive charge branch, and the reactive buff
 * branch — and each passes an already-resolved single id, never the selector. This function is NOT
 * a second line of defence for them: its `patternScoped !== true` early return would hand a
 * selector-targeted ability back its whole `baseRecipients` (every same-side ally), and only a
 * selector ability that ALSO set `patternScoped` would reach `resolveSupportRecipients` and hit its
 * by-design throw. So the three early returns are the guarantee; if you add a fourth caller, resolve
 * the selector there too.
 *
 * AEGIS/Cultivator caveat, resolved by #363: in their wording the pattern scopes the
 * TRIGGER ("when an ally within the active pattern is …"), not the recipient. Narrowing their
 * recipients here was an approximation of that — an exact one, as it happens, because both
 * abilities target the affected ally itself, so `baseRecipients` is `[damagedAllyId]` and
 * intersecting it with the footprint answers precisely the trigger question. The gate ALSO
 * lives where the clause puts it (`affectedAllyOutsideActivePattern`, in the listener), reading the
 * SAME footprint resolver, so the two layers agree by construction. This filter is not redundant:
 * it is what scopes the abilities whose clause names the pattern for their RECIPIENTS
 * (Graphite's ally charge grant) and it stays the only line of defence for any future
 * pattern-scoped reactive whose recipient is not the affected ally.
 */
export function footprintFilteredRecipients(
    intent: Intent,
    ctx: IntentExecContext,
    baseRecipients: string[]
): string[] {
    // #363: the recipient FACTION scope narrows regardless of pattern-scoping — a
    // `factionFilter`'d ally scope on a reactive ability is not gated on `patternScoped` (that
    // flag governs footprint narrowing only), so both early-return branches below still apply it.
    const factionFilter = intent.ability.factionFilter;
    // `recipientFilter` (the recipient's own live STATE — held status / role / HP) narrows on the
    // same terms and for the same reason, so it is applied on ALL THREE branches. This is where
    // Chimei's R2 lands: both of its clauses are reactive (`end-of-round` Stealth grant,
    // `start-of-round` repair), so they never touch the cast-path seam.
    // A destroyed ship receives nothing (`isAliveTarget`), whichever event named it.
    const living = baseRecipients.filter((id) => ctx.isActorAlive?.(id) ?? true);
    const stateFiltered = narrowByRecipientFilter(living, intent.ability.recipientFilter, {
        holdsStatus: (id, buffName) => ownerHoldsSelfBuff(ctx.statusEngine, id, buffName),
        roleOf: ctx.roleOf,
        // Buff-aware max HP where the healing ctx supplies one (requirement (b) on
        // `lowestHpAllyRecipients`) — the shared reader, not a hand-rolled currentHp/stats.hp.
        hpFractionOf: (id) => allyHpFraction({ id, healing: ctx.healing }),
        nameOf: (id) => ctx.nameByActorId?.get(id),
    });
    if (intent.ability.patternScoped !== true) {
        return narrowByFaction(stateFiltered, factionFilter, ctx.factionOf);
    }
    const footprint = ctx.footprintAllyIdsFor?.(intent.ownerId);
    if (footprint === undefined) {
        return narrowByFaction(stateFiltered, factionFilter, ctx.factionOf);
    }
    return resolveSupportRecipients({
        target: intent.ability.target,
        casterId: intent.ownerId,
        baseRecipients: stateFiltered,
        footprintAllyIds: footprint,
        factionFilter,
        factionOf: ctx.factionOf,
    });
}

/** Whether `abilityId` already reacted somewhere in an infliction's `debuffInflictedReactionChain`
 *  (events.ts) — the on-debuff-inflicted listener's self-chain guard. An unchained infliction (a
 *  cast, or a reaction on any other trigger) is in no ability's chain. */
function inDebuffInflictedReactionChain(
    chain: readonly string[] | undefined,
    abilityId: string
): boolean {
    return chain?.includes(abilityId) === true;
}

/** The `debuffInflictedReactionChain` an infliction carries when `intent` lands it: the
 *  triggering infliction's chain plus this ability, for an ability riding `on-debuff-inflicted`
 *  or `on-enemy-debuff-inflicted`; nothing for any other trigger. Spread into the reactive `debuff-applied` / `dot-applied`. */
function debuffInflictedReactionChainStamp(intent: Intent): {
    debuffInflictedReactionChain?: readonly string[];
} {
    if (
        intent.ability.trigger !== 'on-debuff-inflicted' &&
        intent.ability.trigger !== 'on-enemy-debuff-inflicted'
    )
        return {};
    return {
        debuffInflictedReactionChain: [
            ...(intent.eventCtx?.debuffInflictedReactionChain ?? []),
            intent.ability.id,
        ],
    };
}

/** `reactionFiringId` for a debuff / DoT this resolution lands — see that event field's doc. */
function reactionFiringStamp(ctx: IntentExecContext): { reactionFiringId?: number } {
    return ctx.reactionFiringId !== undefined ? { reactionFiringId: ctx.reactionFiringId } : {};
}

/** The `on-debuff-inflicted` listener's `eventCtx.inflictionReaction` for an infliction event:
 *  present only when a reaction landed it (see that field's doc). */
function inflictionReactionCtx(e: {
    reactive?: true;
    duringTurnOf?: string;
    reactionFiringId?: number;
}): { inflictionReaction?: { firingId?: number; duringTurnOf?: string } } {
    if (e.reactive !== true) return {};
    return {
        inflictionReaction: { firingId: e.reactionFiringId, duringTurnOf: e.duringTurnOf },
    };
}

/** A skill cast's identity: its caster's `turnsTaken`, so an extra action is a cast of its own. */
function castKeyOf(ctx: IntentExecContext, casterId: string): string {
    return `cast:${casterId}:${ctx.turnsTakenFor?.(casterId) ?? 0}`;
}

/** One reaction firing's identity (`reactionFiringId`). */
function reactionFiringKey(reaction: { firingId?: number }): string {
    return `reaction:${reaction.firingId ?? 'unstamped'}`;
}

/** The SKILL CAST that set an infliction off, whoever cast it (user, 2026-10-02):
 *  - A cast's own infliction (no `reaction` stamp): `inflictorId`'s cast.
 *  - An infliction a reaction landed during an actor's turn: THAT actor's cast. An enemy's attack
 *    waking an on-attacked Corrosion I, which wakes an Out. Damage Down II, is that enemy's one
 *    cast.
 *  - An infliction a reaction landed with no turn active (round start / end of round): that
 *    reaction firing stands as its own cast. Every Toxic Overflow spread of one round's
 *    end-of-round pass shares ONE firing id (engine.ts `toxicSpreaders` loop), so the round's
 *    spreads together are one cast, apart from the skill cast that applied the Toxic Overflow:
 *    two holders spreading at the same round end charge Hemlock and Oleander +1 each, not +2
 *    (owner ruling, measured in game 2026-10-07). */
function rootCastKey(
    ctx: IntentExecContext,
    inflictorId: string,
    reaction: { firingId?: number; duringTurnOf?: string } | undefined
): string {
    if (!reaction) return castKeyOf(ctx, inflictorId);
    return reaction.duringTurnOf !== undefined
        ? castKeyOf(ctx, reaction.duringTurnOf)
        : reactionFiringKey(reaction);
}

/** A multi-hit skill counts each hit as its own action for every once-per-cast cap (owner ruling
 *  R166): Enforcer's three hits each land a Defense Shred, and Provider answers each. Appended to
 *  a cast key, it splits the cast by the hit whose chain the intent belongs to
 *  (`Intent.hitSubAttack`). The first hit — and every single-hit skill — keeps the bare cast
 *  key, so nothing outside a multi-hit skill's later hits moves. */
function castHitSuffix(intent: Intent): string {
    const hit = intent.hitSubAttack ?? 0;
    return hit > 0 ? `:hit-${hit}` : '';
}

/** The cap a `procScope:'per-debuff'` intent's success counts against: the root cast
 *  (`rootCastKey`; on this owner-only trigger a cast's inflictions are the owner's), split per
 *  hit of a multi-hit skill (`castHitSuffix`). A reaction's debuff counts against the cast that
 *  set the reaction off, so the owner's own charged setting off its Out. Damage Down II shares the
 *  owner's cast cap. */
function perDebuffProcCap(intent: Intent, ctx: IntentExecContext): string {
    return (
        rootCastKey(ctx, intent.ownerId, intent.eventCtx?.inflictionReaction) +
        castHitSuffix(intent)
    );
}

/** Once-per-root-cast gate backing `Ability.oncePerRootCast` (see that field's doc). Returns false
 *  when this (owner, ability) — and, for `'per-victim'`, this `victimId` — already fired under the
 *  root cast of the triggering event (`rootCastKey`); otherwise marks it consumed and returns
 *  true. Call it where the reaction is known to fire — after every condition the branch checks —
 *  so a skipped fire never spends the slot. The mark lives in the per-round `oncePerRoundConsumed`
 *  set: a cast never spans a round, and a reaction firing id is unique for the whole run.
 *  Pass-through when the ability carries no `oncePerRootCast`. */
function passesOncePerRootCastGate(
    intent: Intent,
    ctx: IntentExecContext,
    victimId: string | undefined
): boolean {
    const scope = intent.ability.oncePerRootCast;
    if (scope === undefined) return true;
    const deathAction = intent.eventCtx?.deathAction;
    const root =
        deathAction !== undefined
            ? `death:${deathAction}`
            : rootCastKey(
                  ctx,
                  intent.eventCtx?.inflictorId ?? intent.ownerId,
                  intent.eventCtx?.inflictionReaction
              );
    const key =
        `${intent.ownerId}:${intent.ability.id}:root-${root}${castHitSuffix(intent)}` +
        (scope === 'per-victim' ? `:${victimId ?? ''}` : '');
    if (ctx.oncePerRoundConsumed?.has(key)) return false;
    ctx.oncePerRoundConsumed?.add(key);
    return true;
}

/**
 * The `procScope:'per-debuff'` gate (Insidiousness — see that field's doc for the rule). Every
 * debuff the owner inflicts draws its own roll; once a roll under a root cast's cap has
 * succeeded, the cast's other debuffs do not draw (R131). The success hits EVERY enemy the cast
 * debuffed (R158): the victim of the successful roll, every enemy whose earlier roll failed, and
 * each enemy a later debuff of the cast reaches, once each. Returns the enemies this intent's
 * proc hits (empty → no hit), or `undefined` when there is no verdict map (unit ctxs), where the
 * caller falls back to `passesProcChanceGate`'s per-event draws. A `procChance` of 1 or more
 * succeeds without drawing and still takes the cap. Draws from the owner's shared proc
 * sub-stream, as `passesProcChanceGate` does.
 */
function perDebuffProcVictims(
    intent: Intent,
    ctx: IntentExecContext,
    victimId: string
): string[] | undefined {
    const memo = ctx.procDecisionThisSubAttack;
    if (!memo) return undefined;
    const gateKey = `${intent.ownerId}:${intent.ability.id}`;
    const capKey = `${gateKey}:per-cast-cap:${perDebuffProcCap(intent, ctx)}`;
    const victimKey = (id: string) => `${capKey}:victim:${id}`;
    if (memo.get(capKey) === true) {
        if (memo.get(victimKey(victimId)) === true) return [];
        memo.set(victimKey(victimId), true);
        return [victimId];
    }
    const pc = intent.ability.procChance;
    let verdict = true;
    if (pc !== undefined && pc > 0 && pc < 1) {
        let gate = ctx.procChanceGates?.get(gateKey);
        if (ctx.procChanceGates && !gate) {
            gate = makeRateGate(`${intent.ownerId}:proc`);
            ctx.procChanceGates.set(gateKey, gate);
        }
        verdict = !gate || gate(pc);
    }
    if (!verdict) {
        if (!memo.has(victimKey(victimId))) memo.set(victimKey(victimId), false);
        return [];
    }
    memo.set(capKey, true);
    const hit = [victimId];
    const prefix = `${capKey}:victim:`;
    for (const [key, hitAlready] of [...memo]) {
        if (!key.startsWith(prefix) || hitAlready) continue;
        const earlier = key.slice(prefix.length);
        if (earlier === victimId) continue;
        memo.set(key, true);
        hit.push(earlier);
    }
    memo.set(victimKey(victimId), true);
    return hit;
}

/**
 * Per-(owner,ability) proc-chance gate, shared by the heal/shield and damage reactive branches.
 * Pass-through when procChance is undefined / <=0 / >=1, or when the gate map is absent (unit-test
 * contexts). Do NOT hoist the call above the type-branch dispatch — the heal/shield branch must keep
 * its `!ctx.healing` early-return BEFORE consulting the gate (else the gate desyncs in non-healing
 * passes). Branch-local by design.
 */
function passesProcChanceGate(intent: Intent, ctx: IntentExecContext): boolean {
    // Drawn at the landing that woke this reaction (R149): spend it, never draw a second roll.
    const preDecided = intent.eventCtx?.preDecidedProc;
    if (preDecided !== undefined) {
        if (preDecided) spendPendingBlockDebuff(ctx.pendingBlockDebuffGrants, intent.ownerId);
        return preDecided;
    }
    const pc = intent.ability.procChance;
    if (pc === undefined || pc <= 0 || pc >= 1) return true;
    const gateKey = `${intent.ownerId}:${intent.ability.id}`;
    // An on-own-repair-to-ally intent draws one verdict per repair event, replayed for every
    // intent of that event (`eventCtx.repairEventSeq`, R169).
    const repairEventSeq = intent.eventCtx?.repairEventSeq;
    if (repairEventSeq !== undefined) {
        const repairMemo = ctx.procDecisionThisSubAttack;
        const repairKey = `${gateKey}:repair-event:${repairEventSeq}`;
        const replayed = repairMemo?.get(repairKey);
        if (replayed !== undefined) return replayed;
        const verdict = drawProcVerdict(intent.ownerId, intent.ability.id, pc, ctx.procChanceGates);
        repairMemo?.set(repairKey, verdict);
        return verdict;
    }
    // procScope:'per-attack': one roll for the whole attack. The verdict is memoized per
    // (owner, ability) and replayed for every later event this attack, so every event of one
    // attack shares ONE roll and all-or-none holds across its footprint. (`'per-debuff'` —
    // Insidiousness — has its own gate, `perDebuffProcVictims`.) Opt-in by design — this gate
    // is shared with the heal/shield/buff/debuff branches, and memoizing unconditionally would
    // silently convert every other proc ability (Adaptive Plating, Smokescreen, Ambush,
    // Bloodthirst, Reactive Ward, Tenacity) to per-turn.
    const memo =
        intent.ability.procScope === 'per-attack' ? ctx.procDecisionThisSubAttack : undefined;
    // One verdict per SUB-ATTACK. The gate/stream key stays `${owner}:${ability}` — that is the
    // owner's shared "proc" sub-stream and fragmenting it would re-roll cross-actor locality — but
    // the MEMO key carries the sub-attack, so attacks #2..#N draw afresh instead of replaying #1's
    // verdict. An event with no sub-attack identity (start-of-round / end-of-round, or one of the
    // two cast-scoped engine fallbacks — nothing-landed / enemy 0-damage) keys 'x' and keeps
    // exactly today's per-turn behaviour. The non-positional inline emit also stamps a real index
    // on every real cast, so it does not fall into this bucket. NOTE `on-attacked` /
    // `on-ally-attacked` are NOT in the 'x' bucket either — their listeners stamp the index off
    // `attacked.subAttackIndex`, which `emitAttacked` always populates.
    const memoKey = `${gateKey}:${attackKeyOf(intent.eventCtx)}`;
    const cached = memo?.get(memoKey);
    if (cached !== undefined) return cached;
    const verdict = drawProcVerdict(intent.ownerId, intent.ability.id, pc, ctx.procChanceGates);
    memo?.set(memoKey, verdict);
    return verdict;
}

/** One draw of an owner's proc-chance ability from the gate `passesProcChanceGate` draws from, so
 *  a verdict drawn ahead of the drain (engine.ts's `decideBlockDebuffAtLanding`) takes the same
 *  place in the same stream. No gate map (unit-test contexts) → true. */
export function drawProcVerdict(
    ownerId: string,
    abilityId: string,
    procChance: number,
    gates: Map<string, RateGate> | undefined
): boolean {
    if (!gates) return true;
    const gateKey = `${ownerId}:${abilityId}`;
    let gate = gates.get(gateKey);
    if (!gate) {
        // Keyed by owner + purpose, NOT the finer-grained map key — every
        // proc-chance ability on this owner shares the owner's "proc" sub-stream, which is
        // enough for cross-actor locality (this task's invariant) without re-litigating
        // per-ability draw order within one actor.
        gate = makeRateGate(`${ownerId}:proc`);
        gates.set(gateKey, gate);
    }
    return gate(procChance);
}

/** Whether `wearerId` has a Block Debuff proc drawn at a landing whose grant has not resolved yet
 *  — a debuff landing on it now is blocked (IntentExecContext.pendingBlockDebuffGrants). */
export function blockDebuffPendingOn(
    pending: ReadonlyMap<string, number> | undefined,
    wearerId: string
): boolean {
    return (pending?.get(wearerId) ?? 0) > 0;
}

function spendPendingBlockDebuff(pending: Map<string, number> | undefined, wearerId: string): void {
    const left = (pending?.get(wearerId) ?? 0) - 1;
    if (left > 0) pending?.set(wearerId, left);
    else pending?.delete(wearerId);
}

/** Once-per-round gate, shared by the damage/heal/shield executors (the debuff branch
 *  keeps its own inline split — its check must precede the stateful procChance gate for
 *  Bulwark). Returns false if this (owner, ability) already fired its
 *  once-per-round effect this round; otherwise marks it consumed and returns true. Pass-through
 *  (always true, no marking) when the ability is not oncePerRound. Call AFTER
 *  passesProcChanceGate in the damage/heal/shield branches, so a failed proc never burns the
 *  round's slot. That ordering is load-bearing, not cosmetic: Adaptive Plating (shield) carries
 *  BOTH a procChance and oncePerRound, and Bloodthirst (heal) carries a procChance. */
function passesOncePerRoundGate(intent: Intent, ctx: IntentExecContext): boolean {
    if (!intent.ability.oncePerRound) return true;
    const onceKey = `${intent.ownerId}:${intent.ability.id}`;
    if (ctx.oncePerRoundConsumed?.has(onceKey)) return false;
    ctx.oncePerRoundConsumed?.add(onceKey);
    return true;
}

/** Numeric per-round cap (Sansi's "limited to 3 times per Round") — the counting
 *  generalization of passesOncePerRoundGate. Returns false once this (owner, ability) has already
 *  fired `maxPerRound` times this round; otherwise increments the count and returns true.
 *  Pass-through (always true, no counting) when the ability has no maxPerRound. Call AFTER the
 *  proc/once-per-round gates so a blocked fire never advances the count. */
function passesMaxPerRoundGate(intent: Intent, ctx: IntentExecContext): boolean {
    const cap = intent.ability.maxPerRound;
    if (cap === undefined) return true;
    const key = `${intent.ownerId}:${intent.ability.id}`;
    const fired = ctx.perRoundFireCounts?.get(key) ?? 0;
    if (fired >= cap) return false;
    ctx.perRoundFireCounts?.set(key, fired + 1);
    return true;
}

/** Once-per-cast gate backing `Ability.oncePerCast` (see that field's doc). Returns false when
 *  this (owner, ability) — and, for `'per-victim'`, this `victimId` — already fired during the
 *  owner's current cast; otherwise marks it consumed and returns true. The cast is the owner's
 *  `turnsTaken` (every own turn, extra actions included, advances it), and the mark lives in the
 *  per-round `oncePerRoundConsumed` set: a cast never spans a round. Pass-through when the ability
 *  carries no `oncePerCast`. */
function passesOncePerCastGate(intent: Intent, ctx: IntentExecContext, victimId?: string): boolean {
    const scope = intent.ability.oncePerCast;
    if (scope === undefined) return true;
    const cast = ctx.turnsTakenFor?.(intent.ownerId) ?? 0;
    const key =
        `${intent.ownerId}:${intent.ability.id}:cast:${cast}${castHitSuffix(intent)}` +
        (scope === 'per-victim' ? `:${victimId ?? ''}` : '');
    if (ctx.oncePerRoundConsumed?.has(key)) return false;
    ctx.oncePerRoundConsumed?.add(key);
    return true;
}

/**
 * Execute one drained follow-up intent against the engine context. Dispatches on
 * the ability's config type (the ONLY state mutator in the trigger machinery):
 *  - charge → cap-bumped attacker charges (no-op when chargeCount === 0).
 *  - buff (self) → timed application (duration ?? 1; reactive buffs bypass aura
 *    classification — their duration decides) + buff-applied. NOTE: a persistent
 *    stacking buffName (see persistentStackingBuffs) is routed inside statusEngine to
 *    the persistent-stack map instead — it accumulates a stack and ignores duration.
 *  - debuff (enemy) → drain-time condition gate, then landing draw: landed →
 *    timed application + debuff-applied (chainable); resisted → resisted list +
 *    debuff-resisted. NOTE: a persistent stacking buffName lands as an accumulating
 *    stack (duration ?? 1 is irrelevant — statusEngine routes it persistent by name).
 *  - dot → landing draw, then append to the enemy DoT containers + dot-applied
 *    (chainable). Bombs need effectiveAttack; skipped with a note when undefined.
 *  - heal/shield → gated on a healing ctx (ctx.healing), which #415 makes present in
 *    EVERY engine mode (DPS included) rather than healing mode only: credit the owner's bucket
 *    + route the consumption/pool to the target. A reactive heal crits on its owner's crit
 *    rate and crit power (`rollReactiveHealCrit`; shields never crit). DELIBERATELY emits NO heal-performed
 *    (a reactive heal must not re-trigger heal listeners — chain guard). Absent (standalone
 *    unit contexts) → silent skip.
 *  - cleanse → same ctx.healing gate, same #415 correction: credit cleanseCount.
 *    Absent → silent skip.
 *  - any other type → skipped silently (not-simulated follow-up payloads).
 * Intents that emit events (debuff/dot) chain through the listeners again. heal/shield/
 * cleanse emit nothing, so they never chain.
 *
 * Condition gating applies to EVERY branch, not just debuff: reclassified
 * start-of-round buffs carry real co-gates (Sustainer `self-debuff eq 0`,
 * Asphyxiator `enemy-debuff gte 3`, Nayra `ally-on-team`), and a gated charge/dot
 * follow-up must respect its gate too. The gate is built ONCE against the drain
 * context (CURRENT engine state) and evaluated up front. A failed gate is a silent
 * skip — NOT a resist (a condition-gated skip mirrors the cast path's "application
 * skipped" semantics; no resisted record is produced).
 */
/** The CombatEvent `type` tags whose variant intersects ReactiveStamp (events.ts). Exported
 *  solely so `stampedEventTypeCensus.test.ts` can compile-time-check this list against the
 *  CombatEvent union itself — see that file for how the check works and why it cannot be
 *  expressed as a plain runtime assertion (ReactiveStamp's fields are all optional, so
 *  `Extract<CombatEvent, ReactiveStamp>` structurally matches every variant regardless of
 *  whether it was actually intersected with `& ReactiveStamp`). */
export type StampedEventType =
    | 'ability-performed'
    | 'charge-changed'
    | 'heal-performed'
    | 'shield-applied'
    | 'reactive-damage-performed'
    | 'reactive-heal-performed'
    | 'reactive-cleanse-performed'
    | 'buff-applied'
    | 'buff-expired'
    | 'debuff-applied'
    | 'debuff-resisted'
    | 'dot-applied'
    | 'control-applied'
    | 'cleanse-performed'
    | 'purge-performed'
    | 'ship-destroyed'
    | 'cheat-death-activated'
    | 'steal-performed'
    | 'shield-stripped'
    | 'corrosion-spread'
    | 'shield-destroyed'
    | 'shield-destroyed-log'
    | 'shield-applied-log'
    | 'cheat-death-log'
    | 'reversed-repair-log'
    | 'bomb-splash-log'
    | 'purge-attempt-log'
    | 'cleanse-attempt-log'
    | 'status-duration-changed-log'
    | 'countdown-changed-log'
    | 'status-outclassed-log';

/** Forces the array literal passed to it to contain every member of `T` exactly once — a
 *  missing or duplicated tag is a compile error, not a silent gap. Standard TS
 *  exhaustive-tuple idiom: `U extends T[]` keeps every element a valid `T`; the conditional
 *  collapses the parameter to `never` (so no literal type-checks against it) unless `U`'s own
 *  members already cover the whole of `T`. */
function exhaustiveArrayOf<T extends string>() {
    return function <U extends readonly T[]>(
        array: U & ([T] extends [U[number]] ? unknown : never)
    ): U {
        return array;
    };
}

const REACTIVE_STAMPED_EVENT_TYPE_LIST = exhaustiveArrayOf<StampedEventType>()([
    'ability-performed',
    'heal-performed',
    'shield-applied',
    'buff-applied',
    'buff-expired',
    'debuff-applied',
    'debuff-resisted',
    'dot-applied',
    'control-applied',
    'cleanse-performed',
    'purge-performed',
    'ship-destroyed',
    'cheat-death-activated',
    // Reactive charge changes (Liberator's on-enemy-death "all allies add charge",
    // Zosimos's on-repair removal, etc.) flow through grantAllyCharges/removeEnemyCharges/
    // removeChargesFrom when those delegates are called with `ctx.bus` (the stamping wrapper)
    // during a reactive intent. Branding the emission `reactive` keeps the log builder from
    // treating the charge-changed as a NON-reactive turn entry (a trigger candidate) and nests
    // it under the triggering turn instead. On-turn charge emissions use the captured outer bus
    // (unstamped) → unchanged.
    'charge-changed',
    // #2 log visibility: drain-time reactive damage/heal/cleanse procs emit these events so the
    // combat log can surface them (they deliberately emit no ability-performed/heal-performed/
    // cleanse-performed). Emitted through ctx.bus during a reactive intent → stamped duringTurnOf
    // so they nest under the triggering turn. `-damage` has no combat subscriber; `-heal` has one
    // (on-enemy-repaired — a reactive repair is still an enemy repairing), which cannot chain
    // because no on-enemy-repaired rider heals; `-cleanse` has one (on-enemy-cleansed), whose
    // chains the lineage rule ends (`reactionKey`). See the events.ts notes before adding another
    // subscriber to any of the three.
    'reactive-damage-performed',
    'reactive-heal-performed',
    'reactive-cleanse-performed',
    // Census sweep (#466 follow-up, stampedEventTypeCensus.test.ts): the remaining
    // CombatEvent variants that intersect ReactiveStamp per events.ts but were missing from
    // this list. 'steal-performed' is the one PR #466 shipped without adding here (its own
    // events.ts doc already promised "Carries ReactiveStamp anyway so a future reactive
    // EMITTER nests correctly"); the rest predate it. None of these currently emit through
    // `ctx.bus` inside `executeIntent` below — their production emit sites (playerTurn.ts,
    // engine.ts, lethalHp.ts) all close over the engine's raw, unwrapped bus, so today's
    // combat log is unaffected either way. They are added so this list keeps its own
    // contract (every ReactiveStamp-intersecting tag is here) rather than only the ones a
    // reactive path happens to reach yet.
    'steal-performed',
    'shield-stripped',
    'corrosion-spread',
    'shield-destroyed',
    'shield-destroyed-log',
    'shield-applied-log',
    'cheat-death-log',
    'reversed-repair-log',
    'bomb-splash-log',
    'purge-attempt-log',
    'cleanse-attempt-log',
    'status-duration-changed-log',
    'countdown-changed-log',
    'status-outclassed-log',
]);

const REACTIVE_STAMPED_EVENT_TYPES: ReadonlySet<CombatEventType> = new Set<StampedEventType>(
    REACTIVE_STAMPED_EVENT_TYPE_LIST
);

/** Wrap a bus so every reactive-capable event emitted through it is branded with
 *  `reactive:true` + `duringTurnOf` + `triggerActorId`. Used ONLY for the lifetime of a single
 *  reactive-intent resolution (executeIntent builds a fresh wrapper per call from the underlying
 *  bus, so nothing needs clearing and re-entrant drains are independent). On-turn (cast-path)
 *  emissions never pass through this wrapper, so they stay unstamped. An already-stamped event
 *  (re-entrant reaction emitting through a second wrapper) keeps its original stamp — the inner
 *  wrapper does not overwrite an existing `reactive` flag. */
function makeReactiveStampingBus(bus: CombatEventBus, duringTurnOf?: string): CombatEventBus {
    // The union members that carry a ReactiveStamp — selected by their `type` tags (the
    // ReactiveStamp fields are all-optional, so Extract<…, ReactiveStamp> matches the whole
    // union; selecting by tag picks exactly the stamp-carrying variants).
    type StampedEvent = Extract<CombatEvent, { type: StampedEventType }>;
    return {
        on: bus.on.bind(bus),
        emit(event: CombatEvent) {
            if (!REACTIVE_STAMPED_EVENT_TYPES.has(event.type) || 'reactive' in event) {
                bus.emit(event);
                return;
            }
            // The Set membership above guarantees `event` is a stamp-carrying member; narrow to
            // it so the spread + stamp fields type-check (the broad union includes members that
            // forbid `reactive`).
            const stamped: StampedEvent = {
                ...(event as StampedEvent),
                reactive: true,
                duringTurnOf,
                triggerActorId: duringTurnOf,
            };
            bus.emit(stamped);
        },
    };
}

/**
 * A row attack on the owner's own row (`own-row-front-enemy`, the Torpedo's blast): the front-most
 * living opposing actor there takes the full hit, every other one in the row half of it, each only
 * if it passes `perVictimOk`. With `selfDestruct` the owner then destroys itself, whether or not
 * the row held anyone.
 */
function resolveOwnRowBlast(
    intent: Intent,
    ctx: IntentExecContext,
    cfg: Extract<Ability['config'], { type: 'damage' }>,
    allowDeadOwner: boolean,
    perVictimOk: (victimId: string) => boolean
): void {
    const [primary, ...covered] = ctx.ownRowEnemiesFor?.(intent.ownerId) ?? [];
    const victims = primary === undefined ? [] : [primary, ...covered];
    for (const victimId of victims) {
        // The ability's enemy-state conditions are judged per struck ship.
        if (!perVictimOk(victimId)) continue;
        const outcome = ctx.applyReactiveDamage?.(
            intent.ownerId,
            victimId,
            intent.ability.id,
            cfg.multiplier,
            cfg.hits ?? 1,
            cfg.noCrit ?? false,
            undefined,
            undefined,
            allowDeadOwner,
            {
                ignoresDefense: cfg.ignoresDefense === true,
                ...(victimId === primary ? {} : { splash: true }),
            }
        );
        emitReactiveDamageLog(ctx, intent.ownerId, victimId, outcome);
    }
    if (cfg.selfDestruct) ctx.selfDestruct?.(intent.ownerId);
}

/** How a reactive damage proc is thrown, beyond its multiplier (`applyReactiveDamage`).
 *  `flatBasis`: a flat copy of an already-resolved figure (Demolisher's Bomb splash).
 *  `ignoresDefense`: the victim's Defense term is bypassed. `splash`: the victim is covered by a
 *  row/AoE footprint rather than its anchor, so the hit lands at half damage and is not a
 *  primary-target hit (`roleScaleFor` in positionalApply.ts is the cast-path rule). */
export interface ReactiveDamageOpts {
    ignoresDefense?: boolean;
    flatBasis?: number;
    splash?: boolean;
}

/** What a reactive damage hit reports back: the hit as thrown (`dealt`) and what its victim took
 *  (`taken` — after its incoming-block proc and any Protection split). The log row reads `taken`
 *  when present. */
export interface ReactiveHitOutcome {
    dealt: number;
    didCrit: boolean;
    protectionSplit?: true;
    taken?: number;
    /** The hit became a DoT on its victim and landed nothing directly. */
    convertedToDot?: true;
}

/** Emit the `reactive-damage-performed` event for a proc that actually dealt damage.
 *  `ctx.bus` is the reactive stamping wrapper (when present) → the event is branded `duringTurnOf`
 *  so the combat log nests it under the triggering turn. Its one combat listener is
 *  `on-ally-crit`, for a critting proc (ruling 53). Inert when the proc was guarded (void /
 *  dealt <= 0) or no bus is wired (unit fixtures). */
function emitReactiveDamageLog(
    ctx: IntentExecContext,
    ownerId: string,
    victimId: string,
    outcome: ReactiveHitOutcome | void
): void {
    if (ctx.bus && outcome && outcome.dealt > 0) {
        ctx.bus.emit({
            type: 'reactive-damage-performed',
            sourceId: ownerId,
            targetId: victimId,
            round: ctx.round,
            amount: outcome.convertedToDot ? 0 : (outcome.taken ?? outcome.dealt),
            didCrit: outcome.didCrit,
            ...(outcome.convertedToDot ? { convertedToDot: true as const } : {}),
        });
    }
    // The attack row now exists (or the proc was guarded and buffered nothing) — release any
    // consequence twins the application above raised, so they nest UNDER this attack rather than
    // printing before it. Unconditional: a guarded proc has an empty buffer, making this a no-op.
    ctx.flushConsequenceLogs?.();
}

/** Reactive triggers that fan a single ATTACK into multiple `attacked` events — one per
 *  hit and per AoE victim. A SELF-scoped fixed-state rider (buff/charge) on one of these must
 *  apply only ONCE for the whole attack; per-victim ally / enemy routing legitimately fires per
 *  event, and reactive HEALS/SHIELDS scale per hit (see the heal branch's scope note) so they are
 *  excluded too.
 *
 *  `on-ally-crit` is deliberately NOT in this set. Two independent facts make the guard both
 *  unnecessary and actively wrong for it:
 *   1. UNNECESSARY. Its listener enqueues AT MOST ONCE per `ability-performed`, so the per-hit /
 *      per-AoE-victim over-fire this guard exists to stop is already impossible. An AoE footprint
 *      is ONE attack, one event, one grant.
 *   2. WRONG. The guard is cleared per actor TURN, but a `hits: N` skill is N consecutive
 *      full-walk attacks emitting N events, so the guard would collapse a 3-sub-attack ally crit
 *      into a single Hermes charge instead of three. The locked cardinality is once per critting
 *      SUB-ATTACK, which leaving the trigger out achieves — one fire per event — without
 *      threading a sub-attack index onto the guard key, which would be strictly worse (two
 *      DIFFERENT allies critting in one turn both carry index 0 and would collapse).
 *  Both halves are locked by `hermesOncePerAttack.integration.test.ts`.
 *
 *  The triggers listed here genuinely fan one attack into many events and keep the guard. */
const PER_HIT_REACTIVE_TRIGGERS: ReadonlySet<AbilityTrigger> = new Set<AbilityTrigger>([
    'on-attacked',
    'on-ally-attacked',
]);

/** Returns the once-per-attack guard key `ownerId:abilityId:subAttackIndex` when this intent is a SELF-target
 *  rider on a per-hit reactive trigger (an on-attacked / on-ally-attacked buff or charge), else
 *  undefined — meaning "not guarded". Only `target: 'self'` qualifies: ally-routed grants
 *  (damagedAllyId — Cultivator/Graphite/Howler/Sentinel repair) and enemy-routed damage (Sentinel)
 *  must stay per-victim, so they never key here. Cross-referenced by the charge and buff branches
 *  only. `on-ally-crit` is deliberately NOT in the set — see {@link PER_HIT_REACTIVE_TRIGGERS}.
 *
 *  The key carries the ATTACKER's sub-attack index. One attack fans into one `attacked` per
 *  hit per victim and the rider must collapse across those — but a `hits: N` attack is N
 *  consecutive attacks (R1) and must NOT collapse across those, and `reactionFiredThisAttack` is
 *  cleared only at actor turn-start.
 *
 *  Safe here in a way it is not for `on-ally-crit`, where two DIFFERENT critting allies both carry
 *  index 0: adding a component to a key can only SPLIT keys, never merge them. In practice the
 *  `?? 'x'` fallback below is dead for any real `attacked` event: `emitAttacked` always stamps a
 *  defined index (the caller's own sub-attack index, or — when the caller omits it — the per-hit
 *  loop index as a fallback), on every path, positional or not. It only matters for a hand-built
 *  fixture whose intent carries no `eventCtx` at all. */
/** The attack identity an incoming-hit guard keys on: a counter's or proc's own hit id when the
 *  triggering hit was one (`attacked.reactiveHitId`), else the cast's sub-attack index, else 'x'
 *  (no attack identity — start/end of round, hand-built intents). */
function attackKeyOf(eventCtx: Intent['eventCtx']): string | number {
    if (eventCtx?.reactiveHitId !== undefined) return `r${eventCtx.reactiveHitId}`;
    return eventCtx?.subAttackIndex ?? 'x';
}

function oncePerAttackGuardKey(intent: Intent): string | undefined {
    return intent.ability.target === 'self' && PER_HIT_REACTIVE_TRIGGERS.has(intent.ability.trigger)
        ? `${intent.ownerId}:${intent.ability.id}:${attackKeyOf(intent.eventCtx)}`
        : undefined;
}

/** A per-VICTIM ConditionContext for an 'all-enemies' reactive damage proc. Clones
 *  the owner's drain-time context (so every non-per-victim field — self-buffs, enemy type, etc. —
 *  stays owner-scoped) and overrides ONLY the two per-victim reads the AoE conditions consult:
 *  `enemyHpPct` = the victim's own live HP% (Judge's "<50% HP"), and `enemyDebuffNames` = the
 *  victim's own synthesized debuff/DoT names (Incinerator's "with Inferno"). The name synthesis is
 *  the ENGINE's own `enemyDebuffNamesFor` (== buildTurnArgs's enemyDebuffNamesForTarget) so a
 *  per-victim name-gate reads exactly the names an on-cast gate would. */
function buildPerVictimConditionCtx(
    ctx: IntentExecContext,
    ownerId: string,
    victim: CombatActor
): ReturnType<typeof buildDrainContext> {
    const base = buildDrainContext(ctx, ownerId);
    // Per-victim HP% from the victim's own live currentHp/maxHp — but ONLY when the engine tracks a
    // real max HP for this victim (`recipientMaxHpFor`, engine.ts's `maxHpOf`). Otherwise fall
    // back to `base.enemyHpPct` rather than dividing by 0, which would read a spurious 0% and
    // always fire.
    //
    // WHAT REACHES THAT FALLBACK: the arm is CORPUS-INERT — no shape the suite can build reaches
    // it. The two ways in are (a) an `IntentExecContext` with no `recipientMaxHpFor` resolver — the
    // engine always supplies one (engine.ts's drain ctx), so this needs a hand-built ctx; and (b) a
    // resolved victim whose tracked max HP is 0, which the `MIN_TARGETABLE_MAX_HP` floor rules out
    // for an ENEMY victim but NOT for a player one (the focus `hp` input and a walked team ship's
    // `walk.stats.hp` are unfloored, and DPS-mode callers default `hp` to 0) — that needs an
    // enemy-owned `all-enemies` damage proc carrying a per-victim enemy condition, which no shipped
    // enemy kit pairs with a 0-max-HP player victim.
    //
    // A victim with a known max HP reports ITS OWN live HP%. Otherwise there is no reading:
    // `base.enemyHpPct` is absent, so the gate is unresolvable rather than answered by a number
    // about nobody.
    const maxHp = ctx.recipientMaxHpFor?.(victim.id) ?? 0;
    const enemyHpPct =
        maxHp > 0 ? Math.max(0, Math.min(100, (100 * victim.currentHp) / maxHp)) : base.enemyHpPct;
    return {
        ...base,
        enemyHpPct,
        // Populate the OPT-IN name array so a `buffName`-carrying enemy-debuff condition matches by
        // name (see ConditionContext.enemyDebuffNames sentinel doc). Absent resolver → [] (a real
        // "no debuffs" signal — the name-gate correctly evaluates to 0).
        enemyDebuffNames: ctx.enemyDebuffNamesFor?.(victim.id) ?? [],
    };
}

/** The living opposing victims for an 'all-enemies' reactive DAMAGE proc, filtered
 *  by the ability's PER-VICTIM enemy conditions (Judge: hp-threshold <50%; Incinerator: enemy-debuff
 *  Inferno). Each surviving victim's own live HP% + synthesized debuff names are re-checked via
 *  conditionsMet against a per-victim ConditionContext. Falls back to [] (no-op) when the roster
 *  resolver is absent (unit-test ctx) — NEVER the vestigial dummy. */
function resolveAoEReactiveDamageVictims(intent: Intent, ctx: IntentExecContext): string[] {
    const roster = ctx.livingOpposingActorIds?.(intent.ownerId) ?? [];
    // The SAME set `splitDrainGateConditions` removed from the global gate for this intent — read
    // from the shared helper rather than re-stated here, so this re-check and the scrub cannot drift
    // (for this shape — damage + all-enemies — that set is the non-self hp-thresholds AND the
    // enemy-debuffs; see that arm's `dropEnemyDebuff` note).
    const perVictim = perVictimEnemyConditions(intent);
    return roster.filter((victimId) => {
        if (perVictim.length === 0) return true;
        const victim = ctx.actorById?.(victimId);
        if (!victim) return false;
        return conditionsMet(perVictim, buildPerVictimConditionCtx(ctx, intent.ownerId, victim));
    });
}

/**
 * #399 — which of the reactive charge executor's arms a `type: 'charge'` ability's `target`
 * routes to. A total `Record<AbilityTarget, …>` for the same reason `abilityTargetSide.ts` exists:
 * the key set is DERIVED from `AbilityTarget`, so `tsc` rejects a new variant until somebody
 * classifies it here. A hand-written `===` chain would let a new `AbilityTarget` member compile
 * happily and silently fall through to `'owner-gain'` below.
 *
 * The arms:
 *   - each SELECTOR target resolves to ONE opposing actor;
 *   - `enemy` / `all-enemies` remove from the enemy the triggering event names (the repairer on
 *     `on-enemy-repaired`, the bombed enemy on `on-bomb-detonated`), else bulk-remove from every
 *     opposing actor;
 *   - `lowest-hp-ally` bumps the one lowest-HP ally;
 *   - `ally` / `all-allies` bump every same-side actor;
 *   - everything else — `self`, `adjacent-allies`, and (deliberately) the enemy-adjacency targets
 *     `adjacent-enemies` / `target-and-adjacent-enemies` — falls to the OWNER-ONLY gain arm.
 *     `playerTurn.ts`'s cast-path classification (`isEnemyTarget`) treats the adjacency pair as
 *     enemy-side for the CHARGE-POOL total; this reactive drain deliberately does not follow suit
 *     — widening it is a separate, unmeasured question.
 */
/**
 * #407: the selector arms are DERIVED from `EnemySelectorKind` rather than re-listed, so this
 * union and `ABILITY_TARGET_SELECTOR` (abilityTargetSide.ts) cannot disagree about which targets
 * are selectors — both are total `Record`s over `AbilityTarget`, but nothing would force them to
 * AGREE if the selector list were hand-written twice. A new `EnemySelectorKind` widens this union
 * automatically, and the `switch` in `executeIntent` fails to compile until it is handled.
 */
type SelectorChargeKind = `selector-${EnemySelectorKind}`;

type ChargeTargetKind =
    SelectorChargeKind | 'enemy-bulk' | 'lowest-hp-ally' | 'ally-bulk' | 'owner-gain' | 'none';

/**
 * #407: the VALUE side of the same derivation — the map's three selector entries are computed from
 * `ABILITY_TARGET_SELECTOR` instead of written out, so the two classifications cannot disagree
 * about which targets are selectors.
 *
 * Throws rather than falling back if handed a non-selector target. That can only happen if somebody
 * reclassifies one of these three in `abilityTargetSide.ts` while leaving this map alone — i.e.
 * exactly the drift this derivation exists to prevent — and a loud module-load failure is the right
 * answer to it. Same "loud, not silently inherited" idiom as `selectorEnemyIdFor`'s `never` default
 * in engine.ts. Cross-checked from the other direction by
 * `chargeTargetKindDerivation.test.ts`.
 */
function selectorChargeKind(target: AbilityTarget): SelectorChargeKind {
    const kind = enemySelectorKind(target);
    if (kind === null) {
        throw new Error(
            `selectorChargeKind: '${target}' is not classified as an enemy selector by ` +
                `ABILITY_TARGET_SELECTOR — CHARGE_TARGET_KIND and abilityTargetSide.ts disagree`
        );
    }
    return `selector-${kind}`;
}

/** Exported for `chargeTargetKindDerivation.test.ts`, which cross-checks it against
 *  `ABILITY_TARGET_SELECTOR`. Not used outside this module in production. */
export const CHARGE_TARGET_KIND: Record<AbilityTarget, ChargeTargetKind> = {
    self: 'owner-gain',
    ally: 'ally-bulk',
    'all-allies': 'ally-bulk',
    'lowest-hp-ally': 'lowest-hp-ally',
    // KNOWN GAP, deliberately unwidened here — see the doc comment above.
    'adjacent-allies': 'owner-gain',
    enemy: 'enemy-bulk',
    'all-enemies': 'enemy-bulk',
    // KNOWN GAP, deliberately unwidened here — see the doc comment above.
    'adjacent-enemies': 'owner-gain',
    'target-and-adjacent-enemies': 'owner-gain',
    // #407: derived, not written out — see `selectorChargeKind` above.
    'enemy-most-buffs': selectorChargeKind('enemy-most-buffs'),
    'enemy-highest-attack': selectorChargeKind('enemy-highest-attack'),
    'enemy-highest-speed': selectorChargeKind('enemy-highest-speed'),
    'enemy-highest-defense': selectorChargeKind('enemy-highest-defense'),
    // The target exists for the blast alone; a charge clause on it is a no-op, never an
    // owner-only gain.
    'own-row-front-enemy': 'none',
};

/** `Intent.eventSeq` bookkeeping: the number each emitted event object got, the next number to
 *  hand out, and the event whose listeners are running right now. One table for both sides'
 *  registrations, so the same event carries the same number on either side. */
const eventSeqByEvent = new WeakMap<object, number>();
let nextEventSeq = 1;
let listeningEventSeq: number | undefined;
/** The number the next event to reach a reactive listener will get: every intent woken from now on
 *  carries an `eventSeq` at least this large. */
export function eventSeqWatermark(): number {
    return nextEventSeq;
}
let listeningEvent: CombatEvent | undefined;
const seqOfEvent = (e: object): number => {
    let seq = eventSeqByEvent.get(e);
    if (seq === undefined) {
        seq = nextEventSeq++;
        eventSeqByEvent.set(e, seq);
    }
    return seq;
};

/** The intent `executeIntent` is resolving right now; undefined between resolutions. The engine
 *  is synchronous, so every listener a resolution wakes enqueues while this is set. Read only by
 *  `registerReactiveListeners`' enqueue wrapper. */
let resolvingIntent: Intent | undefined;

/**
 * The incoming sub-attack whose reaction chain is resolving right now (owner ruling R92, in game
 * 2026-10-06): a "when directly damaged as a primary target" trigger fires at most once per
 * victim per sub-attack, counting every reaction that sub-attack sets off. Ripper crits Stalwart →
 * Stalwart counters Ripper and Sentinel's on-crit hit strikes Stalwart → no second counter, because
 * the counter and Sentinel's hit belong to Ripper's one sub-attack even though neither caused the
 * other (so the lineage rule, `reactionKey`, cannot see it).
 *
 * The engine sets it for each cast sub-attack (`setHitRoot`); every intent enqueued while it is set
 * carries it (`Intent.hitRoot`), and `executeIntent` restores it while that intent resolves, so a
 * reaction's hit and everything that hit wakes stay in the same chain. A reaction with no root
 * (round start, end of round) roots the chain at its own first hit (`claimHitRoot`).
 */
let currentHitRoot: string | undefined;
/** The cast sub-attack index `currentHitRoot` names, when it names one (`Intent.hitSubAttack`). */
let currentHitSubAttack: number | undefined;

/** Engine-side: the root for the cast sub-attack now resolving (and that sub-attack's index), or
 *  undefined outside a turn. */
export function setHitRoot(root: string | undefined, subAttackIndex?: number): void {
    currentHitRoot = root;
    currentHitSubAttack = root === undefined ? undefined : subAttackIndex;
}

/** The turn-start phase (Bomb detonations and the reactions they wake) in scope, which opens no
 *  cast chain: a death in it belongs to this phase of the acting unit's turn, not to the killer's
 *  latest cast. Undefined outside it. */
let currentTurnStartPhase: string | undefined;

/** Engine-side: name the turn-start phase now resolving, or clear it with undefined. */
export function setTurnStartPhase(phase: string | undefined): void {
    currentTurnStartPhase = phase;
}

/** The action a death happening now belongs to: its cast chain, else the turn-start phase in
 *  scope, else undefined (round boundaries). `oncePerRootCast` on `on-ally-destroyed` groups
 *  deaths by it. */
function deathActionInScope(): string | undefined {
    return currentHitRoot ?? currentTurnStartPhase;
}

/** The reaction chain in scope right now (see `currentHitRoot`), or undefined. */
export function hitRootInScope(): string | undefined {
    return currentHitRoot;
}

/** The root a reactive hit landing now belongs to — see `currentHitRoot`. With none in scope the
 *  hit roots its own chain: `mint()` names it, and the resolving intent keeps it for the rest of
 *  its resolution. */
export function claimHitRoot(mint: () => string): string {
    if (currentHitRoot !== undefined) return currentHitRoot;
    const root = mint();
    if (resolvingIntent) {
        currentHitRoot = root;
        currentHitSubAttack = undefined;
    }
    return root;
}

export function executeIntent(intent: Intent, rawCtx: IntentExecContext): void {
    const outer = resolvingIntent;
    const outerRoot = currentHitRoot;
    const outerSubAttack = currentHitSubAttack;
    resolvingIntent = intent;
    currentHitRoot = intent.hitRoot;
    currentHitSubAttack = intent.hitSubAttack;
    try {
        resolveIntent(intent, rawCtx);
    } finally {
        resolvingIntent = outer;
        currentHitRoot = outerRoot;
        currentHitSubAttack = outerSubAttack;
    }
}

/** A destroyed owner's intent that still resolves: its own death reaction, or any reaction in the
 *  chain it died in (R117) — see the dead-owner gate in `resolveIntent`. */
function deadOwnerMayResolve(owner: { destroyedInHitRoot?: string }, intent: Intent): boolean {
    return (
        intent.eventCtx?.fromOwnDeath === true ||
        (intent.hitRoot !== undefined && intent.hitRoot === owner.destroyedInHitRoot)
    );
}

function resolveIntent(intent: Intent, rawCtx: IntentExecContext): void {
    // Brand every reactive-capable event this resolution emits with duringTurnOf/triggerActorId
    // (combat-log attribution). The wrapped bus is local to THIS call — on-turn emissions never
    // route through it, so non-reactive events stay unstamped; nested/re-entrant drains each
    // build their own wrapper (no shared state to clear).
    // Some unit-test ctxs omit the bus entirely (they exercise non-emitting branches); only
    // wrap when a real bus is present so those calls keep working untouched.
    const ctx: IntentExecContext = rawCtx.bus
        ? { ...rawCtx, bus: makeReactiveStampingBus(rawCtx.bus, rawCtx.duringTurnOf) }
        : rawCtx;
    const cfg = intent.ability.config;

    // Resolve the firing owner's runtime (its charges, landing gates, sourceId, last-turn
    // ctx). A missing owner is impossible (the engine builds the map from the exact owner ids
    // it registered listeners for) — throw naming the bug rather than silently misrouting.
    const owner = ctx.runtimes.get(intent.ownerId);
    if (!owner) {
        throw new Error(
            `executeIntent: no runtime for intent ownerId '${intent.ownerId}' — the reactive ` +
                `listener registration and the runtimes map are out of sync`
        );
    }

    // Dead-owner gate (combat-sim finding #1): a DESTROYED owner's stale reactives are
    // suppressed — a listener that fired on a LATER event (e.g. a dead Curator reacting to an
    // enemy charge rounds after dying) must not resolve. `destroyedRound` is the canonical
    // aliveness signal (state.recordDestroyed). Two exemptions:
    //  - the owner's OWN death reaction (eventCtx.fromOwnDeath, stamped by the self-scoped
    //    on-destroyed listener): Martyrdom's killer-Disable and Salvation's self-destruct heal;
    //  - every reaction in the chain the owner died in ("all reactions trigger before a ship
    //    dies", R117): Warden killed by a hit still inflicts Corrosion I on the attacker,
    //    Stalwart still counters, Heliodor still repairs her allies. `destroyedInHitRoot` is the
    //    chain in scope at the death; an intent of that same chain carries it as `hitRoot`.
    // Single, team-symmetric gate: the one drain feeds both sides, so this covers enemy-owner
    // reactives identically. Listeners only ENQUEUE (pure), so a skip leaves no partial state.
    if (owner.actor.destroyedRound !== undefined && !deadOwnerMayResolve(owner.actor, intent))
        return;
    // R141: a debuff landing on a ship that is destroyed (the hit that inflicted it killed it)
    // wakes no other ship's reaction — Provider does not answer Enforcer's crit Defense Shred on
    // the enemy his hit just destroyed. The dying ship's own reactions are the dead-owner gate's
    // business above, so the owner is excluded here.
    const debuffVictimId = intent.eventCtx?.debuffVictimId;
    if (
        debuffVictimId !== undefined &&
        debuffVictimId !== intent.ownerId &&
        ctx.isActorAlive?.(debuffVictimId) === false
    )
        return;

    // The drain-time gate conditions, with every subject a branch re-checks per resolved target
    // scrubbed out (see `scrubDrainGateConditions` for each arm and its re-check site). One
    // filtered const feeds BOTH the gate AND the status's conditions (the status-object exclusion
    // is hygiene only — timed statuses never re-evaluate conditions post-application).
    const scrubbedConditions = scrubDrainGateConditions(intent);

    // Drain-time condition gate against CURRENT engine state — one gate for every branch,
    // built against the OWNER's snapshot. liveGateConditions neutralizes
    // non-derivable-on-non-live subjects to 'always'; manual conditions keep literal gating
    // (manualCount). A failed gate is a silent skip (no resisted record).
    const gateConditions = liveGateConditions(scrubbedConditions);
    const baseDrainCtx = buildDrainContext(ctx, intent.ownerId, intent);
    // The re-check `scrubDrainGateConditions` promised: evaluate the scrubbed enemy-oriented
    // conditions against ONE resolved target's own live state.
    //
    // A target with no resolvable actor — a unit-test ctx with no `actorById`, or an id naming
    // nobody — falls back to `baseDrainCtx`, the same context the global gate uses;
    // `buildPerVictimConditionCtx` makes the same fallback internally when `recipientMaxHpFor`
    // returns 0. The `undefined` arm is unreachable from the `debuff` and `purge` branches: an
    // unresolved target is a NO-OP before this gate is consulted.
    const perVictimGate = perVictimEnemyConditions(intent);
    const perVictimOk = (targetId: string | undefined): boolean => {
        if (perVictimGate.length === 0) return true;
        const victim = targetId !== undefined ? ctx.actorById?.(targetId) : undefined;
        if (!victim) return conditionsMet(perVictimGate, baseDrainCtx);
        const victimCtx = buildPerVictimConditionCtx(ctx, intent.ownerId, victim);
        return conditionsMet(
            perVictimGate,
            intent.ability.trigger === 'on-enemy-debuff-inflicted'
                ? {
                      ...victimCtx,
                      enemyDebuffCount:
                          intent.eventCtx?.debuffVictimId === victim.id &&
                          intent.eventCtx.debuffVictimDebuffCount !== undefined
                              ? intent.eventCtx.debuffVictimDebuffCount
                              : actorDebuffCount(ctx.statusEngine, victim),
                  }
                : victimCtx
        );
    };
    // Meiying: the `killed-enemy-had-debuff` gate is keyed to the SPECIFIC
    // victim THIS on-enemy-destroyed intent carries (eventCtx.victimId, stamped by the listener
    // above), not the fight-wide owner-scoped context buildDrainContext returns — so it is folded
    // in here as a targeted override rather than threaded through buildDrainContext's owner-only
    // signature. Reads what the slain actor carried as it died (`killedEnemyDebuffCount`,
    // `actorDebuffCount` — ruling 8: a DoT is a debuff); without that stamp, its
    // named debuffs now. No victimId (every other reactive trigger, or DPS mode) → false.
    // Explicitly gated on trigger==='on-enemy-destroyed' — other
    // triggers (on-deal-damage, on-bomb-detonated, on-own-echoing-burst-detonated,
    // on-ally-crit-dot, on-self-crit-dot, on-enemy-dot-damage, on-ally-debuff-inflicted) also
    // stamp eventCtx.victimId, but with different semantics (the current cast's target, not a
    // killed unit); without this guard their victimId would be misread here as "the enemy this
    // trigger just killed".
    const drainCtx =
        intent.ability.trigger === 'on-enemy-destroyed' && intent.eventCtx?.victimId !== undefined
            ? {
                  ...baseDrainCtx,
                  killedEnemyHadDebuff:
                      (intent.eventCtx.killedEnemyDebuffCount ??
                          ownerDebuffNamesFor(ctx.statusEngine, intent.eventCtx.victimId).length) >
                      0,
              }
            : baseDrainCtx;
    if (!conditionsMet(gateConditions, drainCtx)) return;
    if (!dealtVictimRoleGateMet(intent, ctx)) return;

    if (cfg.type === 'stat-gain') {
        // Prophet (#591): a permanent, stacking per-fight bonus — no once-per-round/proc-chance
        // gate (the ability carries none; every qualifying resist counts). Self-target by
        // construction (the owner's own bonus), so no recipient resolution is needed. Absent
        // delegate (unit fixtures / DPS mode) → inert, matching every other engine-owned
        // accumulator in this file.
        if (cfg.stat === 'nextCritPower') ctx.armNextCritPower?.(intent.ownerId, cfg.pct);
        else ctx.addShieldPenBonus?.(intent.ownerId, cfg.pct);
        return;
    }

    if (cfg.type === 'extend-status') {
        // A reactive duration extension (Ripper R2: "… and all allies active buffs are extended
        // by 1 turn", riding his on-debuff-inflicted reaction). Only the BUFF kind is reactive:
        // a debuff extension rides the cast path, which owns the hit footprint it extends over.
        if (cfg.statusKind !== 'buff') return;
        if (!passesOncePerCastGate(intent, ctx)) return;
        const movedOn = new Map<string, number>();
        for (const rid of reactiveRecipients(intent, ctx, intent.ownerId)) {
            if (!(ctx.isActorAlive?.(rid) ?? true)) continue;
            movedOn.set(rid, ctx.statusEngine.extendAllBuffsDuration(rid, cfg.turns, cfg.buffName));
        }
        if (movedOn.size > 0 && ctx.bus) {
            ctx.bus.emit(
                durationChangedEvent(intent.ownerId, ctx.round, movedOn, cfg.turns, 'buffs')
            );
        }
        return;
    }

    if (cfg.type === 'charge') {
        if (!passesOncePerRoundGate(intent, ctx)) return;
        // A SELF-target charge on a per-hit reactive trigger (on-attacked /
        // on-ally-attacked) collapses to +1 per attack. undefined key → not guarded (enemy/ally
        // charges, and every on-ally-crit rider — see PER_HIT_REACTIVE_TRIGGERS).
        const chargeGuardKey = oncePerAttackGuardKey(intent);
        if (chargeGuardKey && ctx.reactionFiredThisAttack?.has(chargeGuardKey)) return;
        if (!passesOncePerRootCastGate(intent, ctx, intent.eventCtx?.debuffVictimId)) return;
        // Dispatch by the total `CHARGE_TARGET_KIND` lookup (declared above `executeIntent`) —
        // see that Record's doc comment for why, and for what each arm below does (#399).
        const chargeKind = CHARGE_TARGET_KIND[intent.ability.target];
        // The removal arms below pass `cfg.amount` straight through, `'all'` included. The GAIN
        // arms read this instead: `'all'` is empty-the-pool and a gain has no pool to empty, so
        // it is dropped rather than guessed at a count — see the `charge` config's doc comment in
        // types/abilities.ts.
        const gainAmount = cfg.amount === 'all' ? undefined : cfg.amount;
        switch (chargeKind) {
            // #399: each SELECTOR target names exactly ONE opposing actor, resolved at
            // drain time. Routing them through `removeEnemyCharges` would strip charges off every
            // enemy the clause never named; letting them fall through would land on the owner-only
            // GAIN arm below, so the caster would gain a charge and no enemy would lose one.
            // Resolved through the SAME ctx delegates the reactive damage and debuff
            // branches use (see the `enemy-most-buffs` / `enemy-highest-speed` resolution below and
            // the `enemy-highest-attack` one in the debuff branch), so every route agrees on
            // WHICH enemy a selector names.
            //
            // `everyNthEvent` is deliberately NOT handled here: it is keyed to
            // `eventCtx.repairerId` ("every second repair, decrease THAT enemy's charge" —
            // Zosimos), and a selector target names its own victim rather than inheriting one from
            // the event. The two are mutually exclusive by construction.
            //
            // HAND-AUTHORED ONLY: `parseChargeRemoval` hardcodes target:'enemy', so no corpus skill
            // text reaches this arm today.
            case 'selector-most-buffs':
            case 'selector-highest-attack':
            case 'selector-highest-speed':
            case 'selector-highest-defense': {
                const selectedId =
                    chargeKind === 'selector-most-buffs'
                        ? ctx.enemyWithMostBuffs?.(intent.ownerId)
                        : chargeKind === 'selector-highest-attack'
                          ? ctx.enemyWithHighestAttack?.(intent.ownerId)
                          : chargeKind === 'selector-highest-defense'
                            ? ctx.enemyWithHighestDefense?.(intent.ownerId)
                            : ctx.enemyWithHighestSpeed?.(intent.ownerId);
                // Unresolved (no living candidate, or the delegate is absent) → NO-OP, matching
                // the purge branch. It must NEVER fall through to the
                // owner-gain arm below: that would turn "remove a charge from one enemy" into "give
                // the caster a charge".
                if (selectedId === undefined) return;
                ctx.removeChargesFrom(selectedId, cfg.amount, owner.attackerAffinity, ctx.bus);
                return;
            }
            case 'enemy-bulk': {
                // A repair-driven removal names the REPAIRER (Zosimos: "removes 1 charge from the
                // enemy's charged skill for every repair they perform"), stamped as
                // `eventCtx.repairerId` by the on-enemy-repaired listener — never the whole board.
                if (intent.ability.trigger === 'on-enemy-repaired') {
                    const repairerId = intent.eventCtx?.repairerId;
                    if (!repairerId) return;
                    // every-Nth-event gate: count per (owner, ability, repairer); only act on
                    // the Nth repair. Unset → every repair.
                    if (intent.ability.everyNthEvent) {
                        if (!ctx.repairCountBySource) return;
                        const key = `${intent.ownerId}:${intent.ability.id}:${repairerId}`;
                        const n = (ctx.repairCountBySource.get(key) ?? 0) + 1;
                        ctx.repairCountBySource.set(key, n);
                        if (n % intent.ability.everyNthEvent !== 0) return; // not the Nth repair yet
                    }
                    ctx.removeChargesFrom(repairerId, cfg.amount, owner.attackerAffinity, ctx.bus);
                    return;
                }
                // A Bomb-driven removal names the enemy the Bomb exploded on (Demolisher: "When a
                // Bomb explodes on an enemy, this Unit removes 2 charges from the enemy's charged
                // skill"), stamped as `eventCtx.victimId` by the on-bomb-detonated listener.
                if (intent.ability.trigger === 'on-bomb-detonated') {
                    const bombedId = intent.eventCtx?.victimId;
                    if (!bombedId) return;
                    ctx.removeChargesFrom(bombedId, cfg.amount, owner.attackerAffinity, ctx.bus);
                    return;
                }
                // Any other trigger: "the enemy" = bulk all-opposing.
                // Selector enemy-targets ('enemy-most-buffs'/'enemy-highest-attack'/
                // 'enemy-highest-speed') are matched ABOVE this arm — see the #399 block.
                ctx.removeEnemyCharges(cfg.amount, owner.attackerAffinity, ctx.bus);
                return;
            }
            // The named selector bumps exactly ONE same-side ally — the engine resolves it
            // (live HP), owner EXCLUDED. Handled ahead of the ally/all-allies arm below, and
            // deliberately NOT routed through `footprintFilteredRecipients`: a named selector is
            // never footprint-narrowed, and that helper's `resolveSupportRecipients` throws on this
            // target by design. `undefined` (owner is the only living candidate) returns without
            // granting anything — falling through to the owner-only gain below would be the
            // self-target the variant forbids.
            case 'lowest-hp-ally': {
                // Required delegate — see IntentExecContext.lowestHpAllyIdFor's doc comment.
                const rid = ctx.lowestHpAllyIdFor(intent.ownerId);
                if (rid !== undefined && gainAmount !== undefined) {
                    ctx.grantAllyCharges(gainAmount, { recipientIds: [rid], emitBus: ctx.bus });
                }
                return;
            }
            // Charge follow-up routes by the ability's target: ally/all-allies bumps
            // EVERY same-side actor (per-actor cap, skip chargeCount 0); self bumps the owner only.
            case 'ally-bulk': {
                if (gainAmount === undefined) return;
                ctx.grantAllyCharges(gainAmount, {
                    recipientIds: footprintFilteredRecipients(intent, ctx, ctx.playerIds),
                    emitBus: ctx.bus,
                });
                return;
            }
            // self, adjacent-allies, adjacent-enemies, target-and-adjacent-enemies — see the
            // `CHARGE_TARGET_KIND` doc comment for why these fall to the owner-only gain below.
            case 'owner-gain':
                break;
            case 'none':
                return;
            default: {
                const exhaustive: never = chargeKind;
                throw new Error(
                    `executeIntent charge branch: unhandled ChargeTargetKind ${String(exhaustive)}`
                );
            }
        }
        // Owner-only charge gain, capped as on the cast path; no-op when chargeCount 0.
        if (owner.actor.chargeCount === 0 || gainAmount === undefined) return;
        if (chargeGuardKey) ctx.reactionFiredThisAttack?.add(chargeGuardKey);
        const oldChargeManip = owner.actor.charges;
        owner.actor.charges = Math.min(owner.actor.charges + gainAmount, owner.actor.chargeCount);
        if (owner.actor.charges !== oldChargeManip) {
            ctx.bus.emit({
                type: 'charge-changed',
                actorId: owner.actor.id,
                round: ctx.round,
                oldCharge: oldChargeManip,
                newCharge: owner.actor.charges,
                reason: 'manip',
            });
        }
        return;
    }

    if (cfg.type === 'buff') {
        // A SELF-target reactive buff on a per-hit trigger (on-attacked /
        // on-ally-attacked) applies once per attack — one attack fans into one `attacked` per hit
        // per victim, but the self-buff must land only once. Checked FIRST (before the
        // once-per-combat/per-ally consumes below) so a collapsed duplicate burns no other cap;
        // the key is consumed only once the buff actually applies (after all gates). undefined key
        // → not guarded (ally/all-allies grants stay per-victim/per-hit, and on-ally-crit riders
        // are collapsed by their LISTENER instead — see PER_HIT_REACTIVE_TRIGGERS).
        const buffGuardKey = oncePerAttackGuardKey(intent);
        if (buffGuardKey && ctx.reactionFiredThisAttack?.has(buffGuardKey)) return;
        // "Once per battle" buff grant (Tycho/Shelter/Los Barrier): same combat-lifetime
        // Set as the heal executor's cap (heal branch below), keyed owner+ability. A key
        // present here means this owner+ability already granted this battle → silent skip.
        if (cfg.oncePerCombat) {
            const key = `${intent.ownerId}:${intent.ability.id}`;
            if (ctx.oncePerCombatFired?.has(key)) return;
            ctx.oncePerCombatFired?.add(key);
        }
        // "once per ally per round" cap (Oleander's RoT-to-ally grant). A DEDICATED
        // flag — not the plain oncePerRound gate above, which has no gate in THIS branch today
        // (adding one there would newly cap every other reactive buff and drift goldens). Keyed
        // on (owner, ability, damagedAllyId) so a DIFFERENT ally still procs this round.
        // NOTE: consumes the cap BEFORE the procChance gate below. Inert today (Oleander's grant
        // has no procChance), but if a future oncePerRoundPerAlly ability ALSO carries a
        // procChance, move this below passesProcChanceGate so a failed proc does not burn the cap
        // (matching the plain oncePerRound "mark only on a successful proc" contract).
        if (intent.ability.oncePerRoundPerAlly) {
            const key = `${intent.ownerId}:${intent.ability.id}:${intent.eventCtx?.damagedAllyId ?? ''}`;
            if (ctx.oncePerRoundConsumed?.has(key)) return;
            ctx.oncePerRoundConsumed?.add(key);
        }
        // procChance gate for reactive buff grants (Ambush 5-16%, Alacrity 12-20%).
        // De-Morgan pass-through — true when procChance is undefined/≤0/≥1, so a procChance-less
        // buff grant is never gated. Mirrors the heal/shield + damage branches. Keys on
        // `${ownerId}:${ability.id}` via ctx.procChanceGates.
        if (!passesProcChanceGate(intent, ctx)) return;
        if (!passesOncePerRootCastGate(intent, ctx, intent.eventCtx?.debuffVictimId)) return;
        // Consume the once-per-attack slot now that the self-buff WILL apply.
        if (buffGuardKey) ctx.reactionFiredThisAttack?.add(buffGuardKey);
        // Reactive buffs bypass the aura-by-passive-slot classification — their own
        // duration decides; a duration-less buff defaults to a 1-turn window. Two duration-less
        // kinds take Infinity instead (never ticks out, still purgeable):
        //  - a HIT-COUNTED buff: its hit count, not a turn window, is what expires it (a 1-turn
        //    default would silently cap a multi-hit Barrier at one turn);
        //  - an `UNTIL_PURGED_GRANTS` name (Isha/Nayra's Affinity Overrides, owner ruling R51).
        const duration =
            typeof cfg.duration === 'number'
                ? cfg.duration
                : cfg.hits !== undefined || UNTIL_PURGED_GRANTS.has(cfg.buffName)
                  ? Infinity
                  : 1;
        // A `'recurring'` stacking grant (Nuqtu's Core Charge I, Lionheart's round-start
        // Protection) is NOT duration-less: its stacks add up per trigger, capped, and are kept —
        // they bank in the accumulating store instead of the 1-turn window above. Keyed on
        // `'recurring'` alone. Persistent-by-name statuses keep their own door in
        // `applyTimedAbilityStatus`.
        const banksStacks = cfg.duration === 'recurring' && !isPersistentByName(cfg.buffName);
        // Recipients: an ally-damage reaction grant ('ally' target + eventCtx naming the
        // damaged ally — Graphite's "grants the ally Repair Over Time III") lands on EXACTLY
        // that ally; granting all playerIds would put the HoT on the whole team and inflate
        // healing numbers. Otherwise the target rule holds: self → [ownerId];
        // ally/all-allies → every player id (the FIXED playerIds order). The status carries
        // casterId = ownerId so its gate evaluates against the caster's ctx even when it
        // lives on another recipient.
        const isAllyTarget =
            intent.ability.target === 'ally' || intent.ability.target === 'all-allies';
        // The named selector grants to exactly ONE same-side ally — engine-resolved from
        // live HP, owner EXCLUDED, `undefined` → nobody. Resolved BESIDE the chain below rather
        // than inside it, because it must bypass `footprintFilteredRecipients` on both counts: a
        // named selector is never footprint-narrowed, and that helper's `resolveSupportRecipients`
        // throws on this target by design. Un-armed, the variant fell through the whole chain to
        // the trailing `[intent.ownerId]` — a self-grant, the one answer its text forbids.
        // Required delegate — see IntentExecContext.lowestHpAllyIdFor's doc comment.
        const selectorRecipientId =
            intent.ability.target === 'lowest-hp-ally'
                ? ctx.lowestHpAllyIdFor(intent.ownerId)
                : undefined;
        const recipients =
            intent.ability.target === 'lowest-hp-ally'
                ? selectorRecipientId === undefined
                    ? []
                    : [selectorRecipientId]
                : footprintFilteredRecipients(
                      intent,
                      ctx,
                      intent.ability.target === 'adjacent-allies'
                          ? (ctx.adjacentAllyIdsFor?.(intent.ownerId) ?? ctx.playerIds)
                          : // An on-shield-applied reaction (Resonating Fury) fans an ally/all-allies
                            // grant out to EXACTLY the recipients of the triggering shield cast — the same
                            // event-derived recipient routing as repairedRecipientIds (Font of Power), keyed on
                            // eventCtx.shieldRecipientIds. The recipients are same-side by construction (a
                            // shield to oneself or an ally), so the granter itself appears here iff it
                            // self-shielded — no extra ally filtering needed.
                            isAllyTarget && intent.eventCtx?.shieldRecipientIds?.length
                            ? intent.eventCtx.shieldRecipientIds
                            : // NOTE: repairedRecipientIds/damagedAllyId stay scoped to target === 'ally'
                              // (NOT isAllyTarget) on purpose — only shield routing accepts all-allies.
                              // Do not "harmonize" these to isAllyTarget; it would broaden Font of Power /
                              // on-ally-attacked recipients and drift goldens.
                              intent.ability.target === 'ally' &&
                                intent.eventCtx?.repairedRecipientIds?.length
                              ? intent.eventCtx.repairedRecipientIds
                              : intent.ability.target === 'ally' && intent.eventCtx?.damagedAllyId
                                ? [intent.eventCtx.damagedAllyId]
                                : isAllyTarget
                                  ? ctx.playerIds
                                  : [intent.ownerId]
                  );
        // Caster-attack snapshot. A buff carrying the `attackFlatPctOfCaster` sentinel ("N% of
        // the caster's attack") freezes a concrete `attackFlat` from the CASTER's live attack at
        // grant time (`liveOwnAttackFor`). One value for all recipients → the shared hoisted
        // payload stays correct.
        const pinPct = cfg.parsedEffects.attackFlatPctOfCaster;
        let buffCfg = cfg;
        if (pinPct !== undefined) {
            // A hand-built ctx without the live read falls back to the caster's last turn, then
            // to its pre-buff attack sheet.
            const casterAttack =
                ctx.liveOwnAttackFor?.(owner.actor) ??
                ctx.lastTurnCtxByActor.get(intent.ownerId)?.effectiveAttack ??
                leaderScaledAttack(owner.attack, owner.actor.preFight);
            buffCfg = {
                ...cfg,
                parsedEffects: {
                    ...cfg.parsedEffects,
                    attackFlat: casterAttack * (pinPct / 100),
                },
            };
        }
        // Applier-defence snapshot (Terran Guard), at the moment of the grant.
        buffCfg = {
            ...buffCfg,
            parsedEffects: pinApplierDefence(
                buffCfg.parsedEffects,
                () =>
                    ctx.applierDefenceFor?.(owner.actor) ??
                    applierDefenceOf(ctx.statusEngine, owner.actor, new Map(), 0)
            ),
        };
        // The status object is identical for every recipient — hoist it above the loop.
        // Only the applyTimedAbilityStatus recipientId argument varies per iteration.
        const status: Extract<RegisteredAbilityStatus, { kind: 'timed' }> = {
            payload: payloadFromConfig(buffCfg),
            side: 'self',
            sourceSlot: intent.sourceSlot,
            conditions: gateConditions,
            casterId: intent.ownerId,
            recipients,
            kind: 'timed',
            duration,
            ...(cfg.hits !== undefined ? { hits: cfg.hits } : {}),
            ...(intent.ability.equipmentEffectId !== undefined
                ? { equipmentEffectId: intent.ability.equipmentEffectId }
                : {}),
        };
        const grantKey = reactiveGrantKey(intent, ctx);
        for (const rid of recipients) {
            if (recipientCarriesBlockBuff(ctx.statusEngine, rid)) continue; // Block Buff: silent skip
            // Barrier Recharging gates TWO different grants for a recipient already under the
            // lockout, for two different reasons:
            //   - BARRIER_BUFFS arm: the status's own literal text, "Cannot be granted Barrier".
            //     Scoped to BARRIER_BUFFS names — it blocks Barrier specifically, not buffs in
            //     general (that is Block Buff's job, handled above).
            //   - BARRIER_RECHARGING arm: re-application of the lockout itself. This is NOT
            //     stated by the game text — "Cannot be reduced. Unremovable" says nothing about
            //     a fresh grant — but it is required to make the text's "Cannot be reduced" mean
            //     anything at all. Without this arm, Quixilver's every-turn re-fire would beat
            //     `familyApplicationWins` (a fresh duration of 3 always beats a decayed
            //     turnsRemaining of 1 or 2) and refresh the lockout back to 3 forever, so allies
            //     would receive exactly ONE Barrier for the whole shield-full streak instead of
            //     one every 3 turns. Owner-approved reading (2026-08-05): "cannot be reduced" ==
            //     "cannot be re-armed while still held" — a real 3-turn cooldown that decays to
            //     zero and then allows a fresh grant, not a permanent one-shot lock.
            // Either way the recipient is silently skipped — no status, no event, no log.
            if (
                (BARRIER_BUFFS.has(cfg.buffName) || cfg.buffName === BARRIER_RECHARGING) &&
                holdsBarrierRecharging(ctx.statusEngine, rid)
            ) {
                continue;
            }
            const capped = ctx.statusEngine.selfBuffAtCap(rid, cfg.buffName);
            // #590 R1 buff side: see `status-outclassed-log`. A stack bank is not family-tiered,
            // so only the timed write is checked, and before it lands.
            const heldEffect = banksStacks
                ? undefined
                : ctx.statusEngine.outclassingStatusName('self', cfg.buffName, rid);
            if (banksStacks) {
                ctx.statusEngine.addSelfAccumulatingStacks(rid, status.payload, cfg.stacks, {
                    maxStacks: cfg.maxStacks ?? (cfg.isStackable ? undefined : cfg.stacks),
                    casterId: intent.ownerId,
                });
            } else {
                ctx.statusEngine.applyTimedAbilityStatus(ctx.round, status, rid);
            }
            if (capped) continue;
            if (heldEffect !== undefined) {
                ctx.bus.emit({
                    type: 'status-outclassed-log',
                    sourceId: intent.ownerId,
                    targetId: rid,
                    round: ctx.round,
                    effect: cfg.buffName,
                    heldEffect,
                    side: 'buff',
                });
                continue;
            }
            ctx.bus.emit({
                type: 'buff-applied',
                actorId: rid,
                granterId: intent.ownerId,
                round: ctx.round,
                buffName: cfg.buffName,
                duration: banksStacks ? 'recurring' : duration,
                grantKey,
            });
        }
        // Co-granted buffs (Last Stand's Barrier + Block Debuff) — applied in the
        // SAME application as the primary (the single proc gate above already passed). Reuses
        // the SAME recipients/gate; each extra carries its own duration. Absent → no-op loop.
        // NOTE: extras use their raw parsedEffects and do NOT receive the `attackFlatPctOfCaster`
        // pin applied to the primary above — fine for the current attack-less control buffs
        // (Barrier/Block Debuff); a future attack-scaled co-buff would need pin handling here.
        //
        // INVARIANT — a co-granted buff CANNOT be hit-counted. The `additionalBuffs` element type
        // (types/abilities.ts) has no `hits` field, so there is nothing to thread and `extraStatus`
        // below is complete as written. If `hits` is ever added to that element type, it MUST be
        // threaded here in the same `...(x !== undefined ? { hits: x } : {})` shape the primary
        // status uses above — and `duration` must become Infinity when it is present, exactly as
        // the primary's does. Omitting either would put a one-shot into the timed store with no
        // charge (permanent, since a durationless co-grant defaults to a real turn window) or with
        // a charge the turn window silently outraces. Last Stand grants Barrier as its PRIMARY
        // (cfg.buffName, handled above) with Block Debuff as the co-grant
        // (alsoGrantBuffNames: ['Block Debuff']) — so today NO corpus co-grant is Barrier. This
        // invariant guards the day one is: Barrier is the one buff name a co-grant could plausibly
        // want hit-counted, so it is the first place a "for N hits" Barrier would try to land.
        for (const extra of cfg.additionalBuffs ?? []) {
            const extraStatus: Extract<RegisteredAbilityStatus, { kind: 'timed' }> = {
                payload: payloadFromConfig({
                    buffName: extra.buffName,
                    stacks: extra.stacks,
                    parsedEffects: extra.parsedEffects,
                }),
                side: 'self',
                sourceSlot: intent.sourceSlot,
                conditions: gateConditions,
                casterId: intent.ownerId,
                recipients,
                kind: 'timed',
                duration: extra.duration,
                ...(intent.ability.equipmentEffectId !== undefined
                    ? { equipmentEffectId: intent.ability.equipmentEffectId }
                    : {}),
            };
            for (const rid of recipients) {
                if (recipientCarriesBlockBuff(ctx.statusEngine, rid)) continue; // Block Buff: silent skip
                // #590 R1 buff side: see `status-outclassed-log`.
                const extraHeld = ctx.statusEngine.outclassingStatusName(
                    'self',
                    extra.buffName,
                    rid
                );
                ctx.statusEngine.applyTimedAbilityStatus(ctx.round, extraStatus, rid);
                if (extraHeld !== undefined) {
                    ctx.bus.emit({
                        type: 'status-outclassed-log',
                        sourceId: intent.ownerId,
                        targetId: rid,
                        round: ctx.round,
                        effect: extra.buffName,
                        heldEffect: extraHeld,
                        side: 'buff',
                    });
                    continue;
                }
                ctx.bus.emit({
                    type: 'buff-applied',
                    actorId: rid,
                    granterId: intent.ownerId,
                    round: ctx.round,
                    buffName: extra.buffName,
                    duration: extra.duration,
                    grantKey,
                });
            }
        }
        return;
    }

    if (cfg.type === 'debuff') {
        // Once-per-round gate (Bulwark) — check consumed BEFORE drawing the proc gate,
        // so a failed roll never locks the round (mirrors the incoming-block invariant).
        const onceKey = `${intent.ownerId}:${intent.ability.id}`;
        if (intent.ability.oncePerRound && ctx.oncePerRoundConsumed?.has(onceKey)) return;
        // Proc-chance gate for reactive debuff appliers (Bulwark). Pass-through when procChance
        // is undefined, so an applier that sets none (Martyrdom/Warden) is unaffected.
        if (!passesProcChanceGate(intent, ctx)) return;
        // Mark consumed ONLY after a successful proc (before the landing roll — "once per round"
        // is per attempt, matching the spec's read). NOTE: marked before the enemy-highest-attack
        // no-target no-op below; harmless today because no ability is both `oncePerRound` AND
        // `enemy-highest-attack` (Bulwark is oncePerRound+counterTarget; Doomsayer is neither). If
        // a future ability combines them, move this mark below the target-resolution guard so a
        // no-living-target round doesn't burn the charge.
        if (intent.ability.oncePerRound) ctx.oncePerRoundConsumed?.add(onceKey);
        if (cfg.oncePerCombat) {
            if (ctx.oncePerCombatFired?.has(onceKey)) return;
            ctx.oncePerCombatFired?.add(onceKey);
        }
        // "once per round per enemy" cap (Ruiner's Bomb-on-repair). A DEDICATED
        // flag — not the plain oncePerRound gate above, which caps once per round OVERALL — so a
        // DIFFERENT enemy repairing still procs even if one enemy already consumed the cap this
        // round. Keyed on (owner, ability, repairerId), mirroring the buff branch's
        // oncePerRoundPerAlly. Consumed BEFORE the procChance gate above already ran (Ruiner's
        // Bomb has no procChance today; see oncePerRoundPerAlly's NOTE for the ordering caveat).
        if (intent.ability.oncePerRoundPerEnemy) {
            const key = `${intent.ownerId}:${intent.ability.id}:${intent.eventCtx?.repairerId ?? ''}`;
            if (ctx.oncePerRoundConsumed?.has(key)) return;
            ctx.oncePerRoundConsumed?.add(key);
        }

        const status: Extract<RegisteredAbilityStatus, { kind: 'timed' }> = {
            payload: payloadFromConfig(cfg),
            side: 'enemy',
            sourceSlot: intent.sourceSlot,
            conditions: gateConditions,
            casterId: intent.ownerId,
            kind: 'timed',
            duration: typeof cfg.duration === 'number' ? cfg.duration : 1,
        };
        // Counter-infliction routing: an intent whose eventCtx names the
        // attacking enemy ("on that enemy" — Warden) lands on THAT enemy's per-target
        // store. Default (no eventCtx) → the singular default enemy store.
        // Target resolution — enemy-highest-attack global selector (Doomsayer) else the
        // counter-infliction route (Bulwark/Warden), which resolves via counterTargetId.
        //
        // `debuffVictimId` is the second half of that seam: `on-debuff-inflicted` stamps the enemy
        // the triggering infliction landed on under THAT field and never stamps counterTargetId, so
        // without it Warden's "when this Unit inflicts a Debuff, it inflicts Out. Damage Down II"
        // never reaches the real enemy. Same priority order the reactive `damage` branch uses:
        // counterTargetId first, debuffVictimId second.
        const selectsOwnTarget =
            intent.ability.target === 'enemy-highest-attack' ||
            intent.ability.target === 'enemy-highest-defense';
        const counterTargetId =
            intent.ability.target === 'enemy-highest-attack'
                ? ctx.enemyWithHighestAttack?.(intent.ownerId)
                : intent.ability.target === 'enemy-highest-defense'
                  ? ctx.enemyWithHighestDefense?.(intent.ownerId)
                  : (intent.eventCtx?.counterTargetId ?? intent.eventCtx?.debuffVictimId);
        // No living selected enemy → no-op (don't fall back to the default enemy).
        if (selectsOwnTarget && counterTargetId === undefined) return;
        // Amartya's recipient-targeted repair reaction fans the debuff out to
        // EVERY repaired enemy from the triggering heal-performed event ("that defender"
        // distributes across a multi-target heal) — mirrors the buff branch's repairedRecipientIds
        // fan-out, but for enemy-side recipients. Distinct from Ruiner's REPAIRER-targeted Bomb
        // (same on-enemy-repaired trigger, same event), which stays on the singular
        // counterTargetId route below (an empty list falls back to it defensively).
        // Meiying: `adjacent-enemies` fan-out for a REACTIVE debuff. Anchors on the SLAIN enemy
        // (eventCtx.victimId, stamped by the on-enemy-destroyed listener), mirrors the damage
        // branch's adjacent-enemies resolution exactly: `ctx.adjacentOpposingIdsFor` resolves the
        // anchor's own-side neighbours within the OPPOSING roster (team-symmetric), excluding the
        // anchor itself. No anchor → empty, never falls back to the default enemy.
        //
        // `critVictimIds` is the crit route — "when this Unit (or an ally) critically
        // hits an enemy, it inflicts X on that enemy". "That enemy" is EVERY enemy the attack
        // crit, so this fans out rather than taking a single id; an AoE that crit two of three
        // victims debuffs exactly those two. Checked BEFORE the singular `counterTargetId` for the
        // same reason the reactive `damage` branch checks it first: the `on-ally-crit` listener
        // stamps BOTH, and this is the more specific of the two. Ranked BELOW the explicit-target
        // routes above and skipped for `enemy-highest-attack`, whose selector result rides
        // `counterTargetId` and must win over any incidental stamp.
        const applicationTargetIds: (string | undefined)[] =
            intent.ability.repairedRecipientTargeted && intent.eventCtx?.repairedEnemyIds?.length
                ? intent.eventCtx.repairedEnemyIds
                : intent.ability.target === 'all-enemies' && cfg.oncePerCombat
                  ? (ctx.livingOpposingActorIds?.(intent.ownerId) ?? [])
                  : intent.ability.target === 'adjacent-enemies'
                    ? intent.eventCtx?.victimId !== undefined
                        ? (ctx.adjacentOpposingIdsFor?.(intent.eventCtx.victimId) ?? [])
                        : []
                    : !selectsOwnTarget && intent.eventCtx?.critVictimIds !== undefined
                      ? intent.eventCtx.critVictimIds
                      : [counterTargetId];
        // The recipient's role, lifted off the global gate by `liftsEnemyRoleGate` (Amartya's
        // "on that defender"), is asked of each recipient on its own.
        const recipientRoleConditions = RECIPIENT_ROLE_DEBUFF_TRIGGERS.has(intent.ability.trigger)
            ? enemyRoleConditionsOf(intent.ability)
            : NO_CONDITIONS;
        for (const applicationTargetId of applicationTargetIds) {
            // A victimless infliction is a NO-OP — the rule the reactive damage
            // branch also states above its selector arms.
            if (applicationTargetId === undefined) continue;
            if (!victimRoleMatches(recipientRoleConditions, applicationTargetId, ctx)) continue;
            // The enemy-oriented gate scrubbed from the global check is re-evaluated
            // against the target THIS application actually lands on — PER fanned-out target, so a
            // route that resolves several enemies (critVictimIds / adjacent-enemies /
            // repairedEnemyIds) gates each one on its own live HP rather than on one representative.
            //
            // It must sit HERE and not on `counterTargetId` above: the `on-crit` listener stamps
            // ONLY `critVictimIds` for a debuff intent and deliberately never `counterTargetId`
            // (see that listener's "Deliberately NOT `counterTargetId`" note), so `counterTargetId`
            // is undefined on the very route this gate exists for — checking it there would fall
            // back to `baseDrainCtx` and leave the gate dead.
            // `applicationTargetIds` is the resolution the loop actually applies to, so it is the
            // only place every route has a real target in hand.
            if (!perVictimOk(applicationTargetId)) continue;
            const debuffTargetId = applicationTargetId;
            // A control-immune target is never attempted (`controlImmunityBlocks`).
            if (
                immuneToEnemyStatus(
                    ctx.actorById?.(debuffTargetId),
                    cfg.buffName,
                    cfg.parsedEffects
                )
            )
                continue;
            // #590 R1: a weaker same-family debuff onto a target already holding a stronger one
            // is never attempted — no roll, no landing, no resist. Checked before Block Debuff so
            // an outclassed reactive application is skipped rather than surfacing as a
            // Block-Debuff resist (the whole clause behaves as absent; only the log-only
            // `status-outclassed-log` records it).
            const heldEffect = ctx.statusEngine.outclassingStatusName(
                'enemy',
                cfg.buffName,
                undefined,
                debuffTargetId
            );
            if (heldEffect !== undefined) {
                ctx.bus.emit({
                    type: 'status-outclassed-log',
                    sourceId: intent.ownerId,
                    targetId: debuffTargetId,
                    round: ctx.round,
                    effect: cfg.buffName,
                    heldEffect,
                    side: 'debuff',
                });
                continue;
            }
            if (!passesOncePerRootCastGate(intent, ctx, debuffTargetId)) continue;
            // Block Debuff: a target carrying Block Debuff auto-resists the whole application —
            // one resist, no landing roll drawn (the same rule the DoT branch keeps per DoT). A
            // Firewall proc drawn at an earlier landing whose grant is still to resolve counts (R149).
            const blockDebuffPending = (): boolean =>
                blockDebuffPendingOn(ctx.pendingBlockDebuffGrants, debuffTargetId);
            const blockedByImmunity =
                targetCarriesBlockDebuff(
                    ctx.statusEngine,
                    debuffTargetId,
                    ctx.actorById?.(debuffTargetId)
                ) || blockDebuffPending();
            // #413: `cfg.application` is the sole input `owner.landsTimedEnemyApplication` uses to
            // pick its arm: `'apply'` resolves on affinity and draws nothing, anything else calls
            // `debuffLandingGate`. So this reads the arm choice rather than re-deciding the
            // outcome, and it is false on the immunity arm, which draws nothing either.
            const drewLandingRoll = !blockedByImmunity && cfg.application !== 'apply';
            // Each stack of "inflicts N stacks of X" rolls its own landing (owner ruling R48, the
            // R30 mirror for non-DoT statuses): Amartya's 2 stacks of Defense Shred land 0, 1 or
            // 2, and every failed stack is its own resist. Each draw is the OWNER's landing gate
            // (its hacking-vs-security / affinity disadvantage), NOT a global one — a team ship's
            // debuff lands at ITS landing chance — and per TARGET (per-victim landing). The
            // SECOND argument resolves an 'apply' debuff's landing vs the ACTUAL target's
            // affinity, not the applier's precomputed-vs-representative static flag. `affinityOf`
            // is absent in unit-test ctxs → undefined target affinity → static fallback.
            // The THIRD closes the other half of the same per-target seam: the 'inflict' arm draws
            // against THIS victim's security (owner hacking vs `debuffTargetId` security, affinity
            // matchup applied) rather than the owner's cached `liveDebuffLandingChance`, which is
            // its own turn TARGET's security from an unrelated earlier turn. Undefined delegate
            // (unit ctxs) → the closure's `?? liveDebuffLandingChance ?? 1` chain.
            const attempted = Math.max(1, status.payload.stacks ?? 1);
            let landed = 0;
            // Each landed stack's Firewall verdicts, drawn as it lands (R149) and carried on its
            // `debuff-applied`; a proc there blocks the stacks after it, which roll nothing.
            const landedProcs: (Record<string, boolean> | undefined)[] = [];
            let blockedStacks = 0;
            if (!blockedByImmunity) {
                for (let i = 0; i < attempted; i++) {
                    if (blockDebuffPending()) {
                        blockedStacks = attempted - i;
                        break;
                    }
                    if (
                        owner.landsTimedEnemyApplication(
                            cfg.application,
                            ctx.affinityOf?.(debuffTargetId),
                            ctx.liveDebuffLandingChanceFor?.(intent.ownerId, debuffTargetId)
                        )
                    ) {
                        landed += 1;
                        landedProcs.push(ctx.decideBlockDebuffAtLanding?.(debuffTargetId));
                    }
                }
            }
            const resists = blockedByImmunity ? 1 : attempted - landed - blockedStacks;
            if (landed > 0) {
                // ONE application carrying the landed stacks: a second 1-stack application of a
                // payload without `isStackable` would refresh to 1 rather than add (see
                // `applyTimedAbilityStatus`'s re-application rule).
                ctx.statusEngine.applyTimedAbilityStatus(
                    ctx.round,
                    landed === attempted
                        ? status
                        : { ...status, payload: { ...status.payload, stacks: landed } },
                    undefined,
                    applicationTargetId
                );
            }
            // Discrete infliction events, one per landed stack (R28: a reaction to a debuff being
            // inflicted is woken once per stack; a capped reaction such as APEX's
            // `oncePerRootCast` shield then decides whether it fires). sourceId = the
            // owner so the application is chainable. Mark the event when THIS reaction is itself
            // an on-debuff-inflicted follow-up (Warden's Out. Damage Down II — the reaction chain)
            // or an on-(other-)ally-debuff-inflicted follow-up (the brands), so the reaction cannot
            // re-trigger itself (bounded, no generation-cap throw) — see events.ts's doc on each
            // field for its scope. Other reactive debuffs (on-crit/on-attacked) stay unmarked →
            // still chain.
            for (let i = 0; i < landed; i++) {
                ctx.bus.emit({
                    type: 'debuff-applied',
                    sourceId: intent.ownerId,
                    targetId: debuffTargetId,
                    round: ctx.round,
                    buffName: cfg.buffName,
                    application: cfg.application,
                    sourceSlot: intent.sourceSlot,
                    ...debuffInflictedReactionChainStamp(intent),
                    ...reactionFiringStamp(ctx),
                    ...(intent.ability.trigger === 'on-ally-debuff-inflicted'
                        ? { viaAllyDebuffInflictedReaction: true as const }
                        : {}),
                    ...(landedProcs[i] !== undefined ? { preDecidedProcs: landedProcs[i] } : {}),
                });
            }
            // Roll resists first (their gate was drawn), then the stacks a Block Debuff proc on
            // an earlier stack stopped (no gate drawn).
            for (let i = 0; i < resists + blockedStacks; i++) {
                const viaRoll = i < resists && drewLandingRoll;
                // A persistent-stacking name (would have landed as a never-expiring stack)
                // surfaces its resisted display row as 'permanent', not its turn count.
                const turnsRemaining: ActiveBuff['turnsRemaining'] = PERSISTENT_STACKING_BUFFS.has(
                    cfg.buffName
                )
                    ? 'permanent'
                    : status.duration;
                ctx.recordResisted({ buffName: cfg.buffName, turnsRemaining });
                ctx.bus.emit({
                    type: 'debuff-resisted',
                    // sourceId = the inflictor so an on-debuff-resisted reaction (Vindicator)
                    // can route retaliation back at it.
                    sourceId: intent.ownerId,
                    ...reactionFiringStamp(ctx),
                    ...(viaRoll ? { viaLandingRoll: true as const } : {}),
                    // The RESOLVED target the debuff was aimed at (enemy-highest-attack /
                    // counter-infliction route) — so the combat log names the ship that resisted
                    // ("src → <that ship>: X resisted"). Always a real actor: an unresolved target
                    // never reaches this loop body at all.
                    targetId: debuffTargetId,
                    round: ctx.round,
                    buffName: cfg.buffName,
                    // The REACHABLE multi-hit resist path. Enforcer inflicts nothing directly —
                    // but its passive inflicts Defense Shred
                    // ON CRIT, and a 3-hit cast can crit on several sub-attacks, so one turn really
                    // does produce several separate resists against the same victim. The intent
                    // already carries the identity (the `on-crit` listener stamps it from
                    // `ability-performed.subAttackIndex`); without passing it on, an on-resist
                    // reaction collapses them into one proc.
                    ...(intent.eventCtx?.subAttackIndex !== undefined
                        ? { subAttackIndex: intent.eventCtx.subAttackIndex }
                        : {}),
                });
            }
        }
        return;
    }

    if (cfg.type === 'dot') {
        if (cfg.stacks <= 0 || cfg.tier <= 0) return;
        // "once per round per enemy" (Ruiner's Bomb-on-repair) — the same dedicated cap the
        // sibling `debuff` branch enforces, keyed identically on (owner, ability, repairerId) so
        // a DIFFERENT repairing enemy still procs. Needed here since 2026-07-31: Ruiner's Bomb
        // builds as a real dot now, and would otherwise re-plant on every repair the same enemy
        // performs in a round. No shipped reactive dot sets `oncePerRound`/`procChance`, so only
        // this flag is consulted (mirror the debuff branch's ordering if that changes).
        if (intent.ability.oncePerRoundPerEnemy) {
            const key = `${intent.ownerId}:${intent.ability.id}:${intent.eventCtx?.repairerId ?? ''}`;
            if (ctx.oncePerRoundConsumed?.has(key)) return;
            ctx.oncePerRoundConsumed?.add(key);
        }
        // Push the DoT stack onto ONE resolved victim's containers + emit the discrete
        // dot-applied. Owner-routed: entries are stamped with the firing owner's id so
        // the per-entry tick attributes to the applier, and every entry freezes the owner's
        // figures at infliction (`inflictionStatsFor`). Shared by the single-victim path below
        // and the Pestilence multi-recipient fan-out above (identical per-victim landing).
        // `stacks` is how many of the DoT's stacks landed (`landedStacksOn`).
        const landDotOn = (
            victim: CombatActor | undefined,
            victimId: string,
            { stacks, procs }: { stacks: number; procs: (Record<string, boolean> | undefined)[] }
        ): void => {
            // The pushed entry's `appliedSeq`, carried on the landing event.
            let appliedSeq: number | undefined;
            // The owner's figures now (owner ruling 2026-12-06: a DoT or Bomb keeps the stats it
            // was inflicted with). A hand-built ctx without the resolver falls back to the owner's
            // last turn ctx.
            const inflicted = ctx.inflictionStatsFor?.(intent.ownerId);
            const appliedStats = inflicted ? appliedDotStatsOf(inflicted) : undefined;
            // Viral: a DoT from the owner's active or charged skill lasts longer; a bomb never.
            const duration =
                cfg.duration +
                (extendsDotFrom(intent.sourceSlot, intent.ability)
                    ? ctx.statusEngine.dotDurationExtensionFor(intent.ownerId)
                    : 0);
            if (cfg.dotType === 'corrosion') {
                (victim?.corrosionEntries ?? ctx.corrosionEntries).push({
                    stacks,
                    tier: cfg.tier,
                    remainingRounds: duration,
                    sourceId: intent.ownerId,
                    appliedSeq: (appliedSeq = ctx.statusEngine.nextAppliedSeq()),
                    ...(appliedStats ? { appliedStats } : {}),
                    ...dotFlagsOf(cfg),
                });
            } else if (cfg.dotType === 'inferno') {
                const appliedAttack =
                    inflicted?.effectiveAttack ??
                    ctx.lastTurnCtxByActor.get(intent.ownerId)?.effectiveAttack ??
                    ctx.effectiveAttackFor?.(intent.ownerId);
                (victim?.infernoEntries ?? ctx.infernoEntries).push({
                    stacks,
                    tier: cfg.tier,
                    remainingRounds: duration,
                    sourceId: intent.ownerId,
                    appliedSeq: (appliedSeq = ctx.statusEngine.nextAppliedSeq()),
                    ...(appliedAttack !== undefined ? { appliedAttack } : {}),
                    ...(appliedStats ? { appliedStats } : {}),
                    ...dotFlagsOf(cfg),
                });
            } else if (cfg.dotType === 'bomb') {
                // A bomb freezes the owner's attack and detonation and splash modifiers at
                // infliction. Without the resolver: the owner's last turn ctx, then its live
                // attack before its first turn, with no modifiers.
                const effectiveAttack =
                    inflicted?.effectiveAttack ??
                    ctx.lastTurnCtxByActor.get(intent.ownerId)?.effectiveAttack ??
                    ctx.effectiveAttackFor?.(intent.ownerId);
                if (effectiveAttack === undefined) return;
                (victim?.pendingBombs ?? ctx.pendingBombs).push({
                    countdown: Math.max(1, cfg.duration),
                    damagePerStack: effectiveAttack * (cfg.tier / 100),
                    stacks,
                    tier: cfg.tier,
                    sourceId: intent.ownerId,
                    detonationDamageModifier: inflicted?.detonationDamageModifier ?? 0,
                    splashModifier: inflicted?.splashModifier ?? 0,
                    appliedSeq: (appliedSeq = ctx.statusEngine.nextAppliedSeq()),
                });
            }
            // Discrete infliction event — sourceId = the owner so the application is chainable
            // and feeds the debuff-inflicted listeners' dot-applied arms. Marked per trigger
            // exactly as the sibling `debuff` branch marks its debuff-applied: without the mark,
            // an owner's own reactive DoT (this landDotOn call) would re-wake the very reaction
            // that queued it, for listener-level fixtures that bypass the lineage rule
            // (`reactionKey`), which ends that loop in a real run.
            ctx.bus.emit({
                type: 'dot-applied',
                sourceId: intent.ownerId,
                targetId: victimId,
                round: ctx.round,
                dotType: cfg.dotType,
                stacks,
                tier: cfg.tier,
                ...(appliedSeq !== undefined ? { appliedSeq } : {}),
                ...(cfg.application !== undefined ? { application: cfg.application } : {}),
                sourceSlot: intent.sourceSlot,
                ...debuffInflictedReactionChainStamp(intent),
                ...reactionFiringStamp(ctx),
                ...(intent.ability.trigger === 'on-ally-debuff-inflicted'
                    ? { viaAllyDebuffInflictedReaction: true as const }
                    : {}),
                ...(procs.some((p) => p !== undefined) ? { preDecidedProcsPerStack: procs } : {}),
            });
        };

        // A DoT that failed its landing check surfaces as a resist, like the sibling `debuff`
        // branch's failure arm, so the combat log shows it. `viaLandingRoll` follows that branch's
        // `drewLandingRoll`: an 'apply' DoT (Burner) fails on affinity alone and draws no roll, so
        // it must not proc an on-resist reaction (#413); an inflicted DoT drew and failed one. The
        // sub-attack index rides along for the same reason the debuff branch passes it.
        const emitFailedDotLanding = (victimId: string): void =>
            emitBlockDebuffResist(
                ctx.bus,
                intent.ownerId,
                victimId,
                ctx.round,
                dotResistLabel(cfg.dotType, cfg.tier),
                cfg.application !== 'apply',
                intent.eventCtx?.subAttackIndex,
                ctx.reactionFiringId
            );

        /** How many of the DoT's stacks land on `victimId`: one landing check per stack (owner
         *  ruling R30), each through the owner's gate exactly as a single stack's — the first is
         *  the draw a 1-stack DoT always took, and each later stack draws after it. A failed stack
         *  surfaces as its own resist. Each landed stack draws the victim's Firewall at once, and
         *  a proc blocks the stacks after it, which draw nothing (R161, R122). */
        const landedStacksOn = (
            victimId: string
        ): { stacks: number; procs: (Record<string, boolean> | undefined)[] } => {
            const procs: (Record<string, boolean> | undefined)[] = [];
            for (let i = 0; i < cfg.stacks; i++) {
                if (blockDebuffPendingOn(ctx.pendingBlockDebuffGrants, victimId)) {
                    emitBlockDebuffResist(
                        ctx.bus,
                        intent.ownerId,
                        victimId,
                        ctx.round,
                        dotResistLabel(cfg.dotType, cfg.tier),
                        false,
                        intent.eventCtx?.subAttackIndex,
                        ctx.reactionFiringId
                    );
                    continue;
                }
                if (
                    owner.landsTimedEnemyApplication(
                        cfg.application,
                        ctx.affinityOf?.(victimId),
                        ctx.liveDebuffLandingChanceFor?.(intent.ownerId, victimId)
                    )
                )
                    procs.push(ctx.decideBlockDebuffAtLanding?.(victimId));
                else emitFailedDotLanding(victimId);
            }
            return { stacks: procs.length, procs };
        };

        // Pestilence: a reactive DoT whose ability targets 'all-enemies' and whose triggering
        // event stamped cleansedEnemyIds fans out over EVERY cleansed enemy ("inflicts
        // Corrosion II … on all cleansed enemies"), keyed off the reactive event's actual cleansed
        // ids — NOT the single-victim fallback (a NO-OP).
        //
        // THE LANDING DRAW IS INSIDE THE LOOP. There is no single "the enemy" for a fan-out to
        // measure itself against, so each recipient draws its own gate at its OWN
        // hacking-vs-security chance — exactly what the sibling `debuff` branch does ("One draw
        // PER TARGET, matching the established per-victim precedent"), one per stack
        // (`landedStacksOn`). So the loop is NOT RNG-free.
        //
        // The immunity check runs BEFORE the draw (see the loop body), so a Block-Debuff victim
        // auto-resists, emits its `blockDebuffResist` unconditionally, and consumes NO gate draw.
        // That ordering matches both siblings: the `debuff` branch's `&&` short-circuit and the
        // single-victim DoT path's early return.
        const cleansedEnemyIds = intent.eventCtx?.cleansedEnemyIds;
        if (
            intent.ability.target === 'all-enemies' &&
            cleansedEnemyIds &&
            cleansedEnemyIds.length > 0
        ) {
            for (const cid of cleansedEnemyIds) {
                const victim = ctx.actorById?.(cid);
                const victimId = victim?.id ?? cid;
                // A DoT-immune victim is never attempted (`immuneToDot`).
                if (immuneToDot(victim, cfg.dotType)) continue;
                // IMMUNITY BEFORE THE DRAW, aligned with BOTH siblings. The sibling `debuff`
                // branch folds immunity into its landing condition via an `&&` short-circuit, and
                // the single-victim DoT path below returns before its draw — so the engine's rule
                // is "a Block-Debuff victim auto-resists and no gate is drawn for it". Drawing
                // first would make this the only site of its kind AND let a block-carrying victim
                // consume draws it should not, shifting the owner's gate schedule.
                if (
                    targetCarriesBlockDebuff(ctx.statusEngine, victimId) ||
                    blockDebuffPendingOn(ctx.pendingBlockDebuffGrants, victimId)
                ) {
                    // #413: no gate is drawn on this arm (that is the point of the note above), so
                    // this resist must not proc an on-resist reaction.
                    emitBlockDebuffResist(
                        ctx.bus,
                        intent.ownerId,
                        victimId,
                        ctx.round,
                        dotResistLabel(cfg.dotType, cfg.tier),
                        false,
                        undefined,
                        ctx.reactionFiringId
                    );
                    continue;
                }
                // The timed-debuff landing path, shared — see the single-victim draw below.
                const landed = landedStacksOn(victimId);
                if (landed.stacks > 0) landDotOn(victim, victimId, landed);
            }
            return;
        }

        // Resolve the REAL victim (same seam the convert-dot branch uses): a reactive DoT must
        // land on the enemy the triggering event carries (e.g. on-ally-crit-dot → "on that
        // enemy", the ally's actual victim). When no victim is threaded at all the whole
        // application is a NO-OP (the guard below).
        // A victim id that resolves to no ACTOR still lands, on the ctx-level containers keyed by
        // that id: a unit-test ctx has no `actorById` delegate to resolve the object with.
        //
        // `counterTargetId` is the second half of that seam: the COUNTER-INFLICTION route ("on
        // that enemy" / "on its attacker" / "on any enemy performing a repair") that on-attacked
        // and on-enemy-repaired stamp instead of victimId — the same field the sibling `debuff`
        // branch falls back to. Without it Warden/Shepherd's Corrosion and Ruiner's Bomb never
        // reach the real enemy at all.
        //
        // `debuffVictimId` is the third: `on-debuff-inflicted` stamps the enemy the triggering
        // infliction landed on under that field only (Ripper's "it also inflicts Inferno II" lands
        // on the enemy his debuff just hit) — the same counterTargetId-then-debuffVictimId order
        // the sibling `debuff` branch reads.
        //
        // An `on-deal-damage` rider (Burner's Inferno) instead lands on EVERY primary target of
        // the sub-attack that dealt the damage (`eventCtx.primaryVictimIds`, owner ruling R110):
        // the anchor alone for a single-target or ordinary area attack, every struck enemy for a
        // whole-battlefield pattern. Each recipient goes through the full per-victim landing below
        // (once-per-cast gate, Block Debuff, its own landing check).
        const routedVictimId =
            intent.eventCtx?.victimId ??
            intent.eventCtx?.counterTargetId ??
            intent.eventCtx?.debuffVictimId;
        // Victimless → NO-OP, so no container push and NO `dot-applied`.
        if (routedVictimId === undefined) return;
        const recipientIds =
            intent.ability.trigger === 'on-deal-damage' &&
            intent.eventCtx?.primaryVictimIds &&
            intent.eventCtx.primaryVictimIds.length > 0
                ? intent.eventCtx.primaryVictimIds
                : [routedVictimId];
        // A cast-scoped rider fires once for the whole recipient set; only the per-victim scope
        // is spent per recipient inside the loop.
        if (intent.ability.oncePerCast === 'cast' && !passesOncePerCastGate(intent, ctx)) return;
        for (const recipientId of recipientIds) {
            if (
                intent.ability.oncePerCast === 'per-victim' &&
                !passesOncePerCastGate(intent, ctx, recipientId)
            )
                continue;
            const victim = ctx.actorById?.(recipientId);
            // A unit-test ctx without an `actorById` delegate cannot resolve the object but still
            // knows the id — keep using it rather than inventing a target.
            const victimId = victim?.id ?? recipientId;
            // A DoT-immune victim is never attempted (`immuneToDot`).
            if (immuneToDot(victim, cfg.dotType)) continue;
            // Block Debuff: an immune target auto-resists this reactive DoT — block
            // it AND emit a resist event. Placed AFTER the inert-DoT guard above so a
            // zero-stack/tier DoT doesn't surface a spurious resist.
            if (
                targetCarriesBlockDebuff(ctx.statusEngine, victimId) ||
                blockDebuffPendingOn(ctx.pendingBlockDebuffGrants, victimId)
            ) {
                // #413: block path — no landing gate drawn, so no on-resist proc.
                emitBlockDebuffResist(
                    ctx.bus,
                    intent.ownerId,
                    victimId,
                    ctx.round,
                    dotResistLabel(cfg.dotType, cfg.tier),
                    false,
                    undefined,
                    ctx.reactionFiringId
                );
                continue;
            }
            // Lands through the SAME path as a timed debuff (`owner.landsTimedEnemyApplication`,
            // the sibling `debuff` branch's gate), keyed on the DoT's own verb (owner ruling,
            // 2026-10-01):
            //  - 'apply' (the Burner gear set's "Applies Inferno") — the affinity check against
            //    THIS victim only, no hacking-vs-security roll and no draw;
            //  - anything else — one draw per stack of the OWNER's landing gate at THIS victim's
            //    hacking-vs-security chance (a team ship's DoT lands at ITS rate), not the owner's
            //    cached turn-target chance: a reactive DoT lands on the enemy the triggering
            //    event carries. An undefined chance (unit ctxs, a read before the owner's first
            //    turn) falls back to the owner's cached chance, then 1, inside the gate.
            const landed = landedStacksOn(victimId);
            if (landed.stacks > 0) landDotOn(victim, victimId, landed);
        }
        return;
    }

    // Belladonna: "When an ally inflicts Corrosion, chance (1%/10 Hacking) to
    // convert it into <buffName> of the same level; upon converting, extend the new entry N
    // turns at crit-power chance." Team-symmetric: `owner` is Belladonna (either side); the
    // victim is resolved via eventCtx.victimId (the ally's ACTUAL target) — the same seam the
    // `dot` branch above uses, so a reactive DoT lands on the real positional victim (a Belladonna
    // reacting on the OPPOSING side to her OWN ally's cast must land on that ally's real victim,
    // which can be a real player actor in the enemy-owner case).
    if (cfg.type === 'convert-dot') {
        // Gate 0: only the fromDotType this event carries (Corrosion) converts.
        if (intent.eventCtx?.dotType !== cfg.fromDotType) return;
        const allyId = intent.eventCtx?.damagedAllyId;
        const victim = intent.eventCtx?.victimId
            ? ctx.actorById?.(intent.eventCtx.victimId)
            : undefined;
        // No victim resolver / id (unit-test ctx without actorById, or a listener that somehow
        // fired without a captured victim) → not-simulated follow-up, no-op.
        if (!allyId || !victim) return;
        // The landed entry this stack belongs to: the one the landing event names
        // (`dotAppliedSeq`), still holding an unconverted stack. Without that stamp (a
        // hand-built event), the newest unconverted entry from this ally. Corrosion the victim
        // held before this landing is never converted by it.
        const pool: ActiveDoTStack[] =
            cfg.fromDotType === 'corrosion'
                ? victim.corrosionEntries
                : cfg.fromDotType === 'inferno'
                  ? victim.infernoEntries
                  : victim.genericDoTEntries;
        const seq = intent.eventCtx?.dotAppliedSeq;
        const landed = pool.findLast(
            (e) =>
                e.sourceId === allyId &&
                e.family === undefined &&
                e.stacks > 0 &&
                (seq === undefined || e.appliedSeq === seq)
        );
        // Gate 1: the conversion roll, one per stack landed. A roll the caster's cast already
        // drew at the landing, for a same-cast count gate (`preDecidedConversions`, one queued
        // roll per stack), is spent here instead of drawn again. The queued roll belongs to THIS
        // stack, so it is spent before the landed-entry check: a stack whose entry is gone discards
        // its roll rather than leaving it for the next stack.
        const decisionKey = dotConversionKey(
            intent.ownerId,
            intent.ability.id,
            victim.id,
            allyId,
            cfg.fromDotType
        );
        const queued = ctx.preDecidedConversions?.get(decisionKey);
        const preDecided = queued?.shift();
        if (queued && queued.length === 0) ctx.preDecidedConversions?.delete(decisionKey);
        if (!landed) return;
        const converts =
            preDecided ?? drawDotConversion(intent.ownerId, intent.ability.id, cfg, ctx);
        if (!converts) return;
        const ownerStats = ctx.effectiveStatsFor?.(intent.ownerId);
        const convertKey = `${intent.ownerId}:${intent.ability.id}`;
        // Retag ONE stack of that entry — tier/remainingRounds/appliedSeq untouched ("of the same
        // level"); only family + unremovable change (family feeds enemyDotFamilyCounts and the
        // charge gate; unremovable survives Cheat-Death + DoT cleanse). A multi-stack entry
        // splits: the converted stack becomes its own one-stack entry beside it.
        let converted: ActiveDoTStack;
        if (landed.stacks === 1) {
            converted = landed;
        } else {
            landed.stacks -= 1;
            converted = { ...landed, stacks: 1 };
            pool.splice(pool.indexOf(landed) + 1, 0, converted);
        }
        converted.family = cfg.buffName;
        converted.unremovable = true;
        // Gate 2: the paired crit-power-chance duration extension (folded from
        // parseCritPowerExtend — the standalone extend-dot for this row is suppressed in
        // buildShipAbilities to avoid double-applying it). A SEPARATE keyed gate so its own
        // accumulator schedule doesn't share draws with the conversion gate above.
        if (cfg.extendTurns && cfg.extendChanceFromCritPower) {
            const critPowerFactor = Math.min(1, (ownerStats?.critDamage ?? 0) / 100);
            const extendKey = `${convertKey}:extend`;
            let extendGate = ctx.procChanceGates?.get(extendKey);
            if (ctx.procChanceGates && !extendGate) {
                // Keyed by owner + purpose — see passesProcChanceGate above.
                extendGate = makeRateGate(`${intent.ownerId}:extend`);
                ctx.procChanceGates.set(extendKey, extendGate);
            }
            const extends_ = extendGate ? extendGate(critPowerFactor) : critPowerFactor >= 1;
            if (extends_) converted.remainingRounds += cfg.extendTurns;
        }
        return;
    }

    if (cfg.type === 'heal' || cfg.type === 'shield') {
        if (!ctx.healing) return; // healing mode off → not-simulated follow-up
        const healing = ctx.healing; // local binding preserves narrowing inside the closure below
        // SCOPE NOTE: reactive HEALS/SHIELDS are deliberately NOT collapsed to once per
        // attack. Unlike a fixed buff (Everliving Regeneration — discrete state), a reactive
        // repair/shield scales or crit-filters PER HIT (Isha's non-crit 3% / crit 6% on-attacked
        // heal; Adaptive Plating's shield off each hit's damage taken), so every hit legitimately
        // contributes its own share. Collapsing here would drop hits 2..N. The guard applies only
        // to the buff and charge branches.
        // Once-per-combat cap: a flagged repair (Yazid's on-cheat-death-activated 60%
        // repair) fires AT MOST ONCE per combat. The Set is engine-owned (combat lifetime), so
        // a key present here means this owner+ability already fired this battle → silent skip.
        if (cfg.oncePerCombat) {
            const key = `${intent.ownerId}:${intent.ability.id}`;
            if (ctx.oncePerCombatFired?.has(key)) return;
            ctx.oncePerCombatFired?.add(key);
        }
        if (!passesProcChanceGate(intent, ctx)) return;
        if (!passesOncePerRoundGate(intent, ctx)) return;
        if (!passesOncePerRootCastGate(intent, ctx, intent.eventCtx?.debuffVictimId)) return;
        // Sansi: numeric per-round cap ("limited to 3 times per Round"). Checked
        // AFTER the proc/once-per-round gates so a blocked fire never burns a charge; a
        // no-maxPerRound heal passes through.
        if (!passesMaxPerRoundGate(intent, ctx)) return;
        // Sansi: reactive event-count scaling — "repairs 5% FOR EVERY enemy
        // repaired". The effective % is `scaling.perUnit × count`, where count is the number of
        // enemies repaired by the triggering heal-performed event (eventCtx.repairedEnemyIds —
        // stamped by the on-enemy-repaired listener from the REAL repaired-actor ids, so in a
        // positional team battle this counts the actual multi-enemy repair).
        // Undefined countSource → 1×.
        // Hemlock: the sibling count-source — "repairs 5% PER enemy affected".
        // count = the number of adjacent allies the Corrosion spread landed Corrosion I on
        // (eventCtx.spreadAffectedIds, stamped by the on-corrosion-spread listener from the real
        // affected-actor ids), so a positional multi-ally spread heals proportionally.
        // Sefuba: a repair "for each buff removed" — count = the triggering purge's
        // removed count (eventCtx.purgedBuffCount, stamped by the on-enemy-purged listener).
        // Eelun Naphula: "for each other living ally" — the owner's living same-side allies, the
        // owner excluded, counted now rather than read off the event.
        const eventCountMultiplier =
            intent.ability.scaling?.countSource === 'repaired-enemy-count'
                ? (intent.eventCtx?.repairedEnemyIds?.length ?? 0)
                : intent.ability.scaling?.countSource === 'spread-affected-count'
                  ? (intent.eventCtx?.spreadAffectedIds?.length ?? 0)
                  : intent.ability.scaling?.countSource === 'purged-buff-count'
                    ? (intent.eventCtx?.purgedBuffCount ?? 0)
                    : intent.ability.scaling?.countSource === 'other-living-ally-count'
                      ? ctx.playerIds.filter(
                            (id) => id !== intent.ownerId && (ctx.isActorAlive?.(id) ?? true)
                        ).length
                      : undefined;
        // The per-unit rate for a count-scaled heal is scaling.perUnit (== the parsed base pct);
        // for a plain heal it is cfg.pct. A zero count grants nothing.
        const effectivePct =
            eventCountMultiplier !== undefined
                ? intent.ability.scaling!.perUnit * eventCountMultiplier
                : cfg.pct;
        // The heal fold MIRRORS the cast path: owner healModifier × owner outgoingHeal ×
        // recipient incomingHeal — so a reactive repair (e.g. Yazid's Cheat-Death 60%) scales with
        // the recipient's Incoming Repair (Everliving Regeneration) just like a cast repair, and
        // crits on the owner's crit rate and crit power (`rollReactiveHealCrit`). Shield stays
        // basis×pct (shields aren't repairs — no heal-modifier channels).
        // If the cast-path fold in playerTurn.ts (heal block) changes, revisit this mirror.
        //
        // #367: BOTH channels go through `liveHealChannelPct`, which reads them as they stand NOW
        // (pre-fight baseline + own statuses + enemy-applied delta): a reactive repair fires at a
        // moment the owner did not choose — a round tail, an incoming hit — when its published
        // turn ctx can be out of date. The ctx is passed only for a drain ctx built without
        // `selfNamedBuffsFor` (the helper's fallback). A NON-self recipient gets the identical
        // treatment from the engine's `recipientIncomingHealPct`, which calls the same helper.
        const ownerCtx = ctx.lastTurnCtxByActor.get(intent.ownerId);
        const ownerOutgoing = liveHealChannelPct(
            ctx.statusEngine,
            intent.ownerId,
            'outgoingHealPct',
            ownerCtx,
            owner.actor.preFight?.outgoingHeal ?? 0,
            ctx.selfNamedBuffsFor?.(intent.ownerId)
        );
        const incomingPctFor = (rid: string): number =>
            rid === intent.ownerId
                ? liveHealChannelPct(
                      ctx.statusEngine,
                      intent.ownerId,
                      'incomingHealPct',
                      ownerCtx,
                      owner.actor.preFight?.incomingHeal ?? 0,
                      ctx.selfNamedBuffsFor?.(intent.ownerId)
                  )
                : healing.recipientIncomingHealPct(rid);
        // #435 (Chimei R2): an `overheal` basis with an EXPLICIT `lowest-hp-ally` target opts out
        // of Abundant Renewal's per-ally fan-out below. Her clause is the opposite shape — ONE
        // repair, on the lowest current HP% ally, sized from the SUM of everything the triggering
        // repair wasted (owner ruling R4, 2026-08-30). Abundant Renewal carries target 'ally' and
        // is unaffected.
        const overhealToLowestHpAlly =
            cfg.basis === 'overheal' && intent.ability.target === 'lowest-hp-ally';
        // R4: the sum across the triggering repair — everything it wasted, on EVERY recipient,
        // the CASTER INCLUDED. Owner ruling 2026-08-31: the redirect "is fed by all heal targets,
        // himself included", so a cast that lands cleanly on damaged allies and wastes only her
        // own share still redirects, sized by that share. Prefers the per-recipient breakdown;
        // falls back to the aggregate for a legacy single-target emit that carries no perTarget.
        const overhealSum = (() => {
            const byRecipient = intent.eventCtx?.overhealByRecipient;
            if (byRecipient && Object.keys(byRecipient).length > 0) {
                return Object.values(byRecipient).reduce((sum, v) => sum + v, 0);
            }
            return intent.eventCtx?.overhealAmount ?? 0;
        })();
        // Non-target-hp bases are owner-scoped → resolve ONCE. For 'target-hp' the basis is the
        // RECIPIENT's max HP, which differs per recipient for all-allies/self reactive heals, so
        // it must be resolved per recipient inside the loop (below). nonTargetHpBasis is unused
        // for the target-hp case.
        const nonTargetHpBasis =
            cfg.basis === 'attack'
                ? // Live at resolve time, like the defence basis below: an Attack Up or Down that
                  // landed or expired since the owner's turn moves this repair (`liveOwnAttackOf`).
                  (ctx.liveOwnAttackFor?.(owner.actor) ??
                  ownerCtx?.effectiveAttack ??
                  leaderScaledAttack(owner.attack, owner.actor.preFight))
                : cfg.basis === 'defense'
                  ? // Live at resolve time, not the owner's cached turn ctx: a Defense Down that
                    // landed or expired since its turn moves this repair (`liveOwnDefenceOf`).
                    (ctx.liveOwnDefenceFor?.(owner.actor) ??
                    ownerCtx?.effectiveDefence ??
                    owner.defence)
                  : cfg.basis === 'damage-dealt' || cfg.basis === 'damage-taken'
                    ? // Reactive damage-dealt (e.g. Bloodthirst on-crit) / damage-taken (e.g.
                      // Adaptive Plating on-attacked): scale off the triggering hit's damage
                      // captured in eventCtx.triggerDamage — the damage DEALT for damage-dealt,
                      // the damage TAKEN (the on-attacked hit's e.damage) for damage-taken. Falls
                      // back to 0 when no triggering damage is present (non-crit path or missing
                      // context) — a damage-scaled reactive with no damage context grants nothing.
                      (intent.eventCtx?.triggerDamage ??
                      // On-enemy-charged-cast doesn't stamp triggerDamage; a
                      // damage-dealt shield falls back to the sibling reactive-damage proc's
                      // actual dealt amount (stamped in applyReactiveDamage). damage-dealt
                      // ONLY — damage-taken has no sibling-proc dealt amount to fall back to.
                      (cfg.basis === 'damage-dealt'
                          ? ctx.reactiveDealtByOwner?.get(intent.ownerId)
                          : undefined) ??
                      0)
                    : cfg.basis === 'overheal'
                      ? // Reactive overheal. Abundant Renewal (on-own-repair-to-ally) scales off the
                        // clipped over-repair captured in eventCtx.overhealAmount by the listener.
                        // #435: an explicit lowest-hp-ally target takes the SUM instead (R4).
                        // Falls back to 0 when no overheal context is present — an overheal-scaled
                        // reactive with no over-repair grants nothing.
                        overhealToLowestHpAlly
                          ? overhealSum
                          : (intent.eventCtx?.overhealAmount ?? 0)
                      : owner.hp;
        // Per-ally overheal routing (Abundant Renewal): when the triggering AoE repair supplied a
        // per-ally over-repair breakdown, an `overheal`-basis shield grants EACH over-repaired ally
        // a shield scaled off ITS OWN overheal and lands on that ally. Absent (legacy single-target
        // emit) → fall back to the aggregate overhealAmount routed to healing.targetId below.
        const overhealByRecipient =
            cfg.basis === 'overheal' && !overhealToLowestHpAlly
                ? intent.eventCtx?.overhealByRecipient
                : undefined;
        // Recipients: an 'ally'-target heal prefers eventCtx.cleansedAllyIds, then
        // eventCtx.damagedAllyId (an ally-damage reaction repairs THAT ally), then the healing
        // target. The per-ally overheal map (when present) supersedes all of that, so an AoE
        // overheal shield fans out to every over-repaired ally.
        //
        // ⚠️ NOT single-target. (1) A cast `'ally'` cleanse fans out over the caster's support
        // footprint, so `cleansedAllyIds` — read from `cleanse-performed.targets` — can carry
        // SEVERAL ids, and Cultivator's "repairs that ally" repairs each of them. (2) This branch
        // has no anchor-only pool gate, so a resolved recipient that is NOT the heal target
        // genuinely gains HP.
        const recipients =
            // #435 R4: a zero-sum redirect (the triggering repair wasted NOTHING, on any
            // recipient — every one of them absorbed its whole share) must resolve nobody rather
            // than healing someone for 0. The caster's own waste counts toward that sum, so a
            // repair that over-repaired ONLY the caster is not zero and DOES redirect. This embodies two principles. (1) The ability's contract:
            // per overRepairRedirect.test.ts, a redirect with nothing to redirect applies
            // to nobody. (2) The engine's idiom that zero-magnitude events are not events, adopted
            // at these sites: `burn > 0` gates the reversal log (engine.ts), and `healSum > 0` gates the
            // `reactive-heal-performed` emit below (the `cfg.type === 'heal' && ... && healSum > 0`
            // guard). That emit is already independently gated this way and therefore cannot fire
            // whether or not this zero-sum guard exists. (Incidentally,
            // a raw-0 apply would also populate zero-valued entries in per-round healing maps, but
            // that is unverified and not the reason for this guard.) Scoped to the redirect arm only:
            // Abundant Renewal's own zero-grant edge case (pre-existing, legacy aggregate fallback
            // with no per-ally map) is untouched.
            overhealToLowestHpAlly && overhealSum <= 0
                ? []
                : overhealByRecipient && Object.keys(overhealByRecipient).length > 0
                  ? Object.keys(overhealByRecipient)
                  : reactiveRecipients(intent, ctx, healing.targetId);
        // Collect the per-recipient outcome so we emit ONE shield-applied per reactive
        // shield (NOT per recipient). #418: the accumulator carries the gross attempt too, so the
        // emit gate is "the grant resolved onto someone", not "someone's pool grew".
        const shieldAcc = new ShieldApplyAccumulator();
        // #2 log visibility: accumulate the reactive HEAL's per-recipient raw repair so we can emit
        // ONE reactive-heal-performed after the loop (the executor emits no heal-performed).
        const healPerTarget: {
            targetId: string;
            amount: number;
            overheal?: number;
            didCrit?: boolean;
        }[] = [];
        let healSum = 0;
        // The repair's crit, drawn ONCE for every recipient (`rollReactiveHealCrit`). Every repair
        // can crit (R155) whatever it is sized off, a hit it delivered or took included; only the
        // ability's own `noCrit` stops it. A repair sized off an over-repair is the exception: it
        // "doesn't scale a second time", so that basis never draws. A Repair Over Time tick has its
        // own path and never crits.
        const healCanCrit =
            cfg.type === 'heal' && !cfg.noCrit && cfg.basis !== 'overheal' && recipients.length > 0;
        const healCrit = healCanCrit
            ? rollReactiveHealCrit(intent.ownerId, ctx)
            : { didCrit: false, multiplier: 1 };
        for (const rid of recipients) {
            // Skip DEAD recipients from the gross credit: an `all-allies` ON-DESTROYED heal
            // (Salvation) fires when its OWN caster is destroyed, but `recipients =
            // ctx.playerIds` still includes that dead caster — inflating gross
            // directHeal/shield by one phantom share.
            //
            // ⚠️ There is NO downstream `rid === ctx.healing.targetId` guard. The loop applies to
            // `ctx.healing.recipientActor(rid)`, so every resolved recipient's own pool is touched,
            // not just the anchor's. What keeps a dead recipient out is THIS `continue` and nothing
            // else — it protects the applied figures as well as the gross ones. Do not remove it on
            // the grounds that a downstream guard covers it.
            //
            // An `rid` may have NO runtime entry (an unwalked legacy team actor). A MISSING
            // runtime is treated as ALIVE — credit it. Only a runtime that EXISTS with
            // currentHp <= 0 is skipped.
            const recipientHp = ctx.runtimes.get(rid)?.actor.currentHp;
            if (recipientHp !== undefined && recipientHp <= 0) continue;
            const basisValue =
                cfg.basis === 'target-hp'
                    ? ctx.healing.recipientMaxHp(rid)
                    : overhealByRecipient
                      ? // Per-ally over-repair (Abundant Renewal AoE routing): scale off THIS ally's
                        // own clipped excess, not the aggregate.
                        (overhealByRecipient[rid] ?? 0)
                      : nonTargetHpBasis;
            // #367: the INCOMING factor goes through `incomingHealFactor` (floored at 0 — doc in
            // `buffTotals.ts`), the same helper the `playerTurn` consumption sites use, because
            // routing `incomingPctFor` through `liveHealChannelPct` above lets this site see an
            // ENEMY-APPLIED reduction. The OUTGOING factor is deliberately left unfloored — it is
            // unfloored at every one of its sites, and clamping one site would rebuild exactly the
            // partial tripwire (see the helper's ⚠️ note).
            // #449, owner ruling 2026-09-01, closing the epic's last open question: an
            // over-repair redirect "doesn't scale a second time, as the original cast will be
            // affected by heal modifier".
            //
            // An `overheal` basis is the CLIPPED EXCESS of a repair that had already been scaled
            // by its caster's channels — so folding them again here is a double-count, not a
            // fold: a +30% healer inflated the waste by 30%, and this line inflated the transfer
            // by another 30%. The CASTER-side factors (`healModifier`, Out. Repair and the
            // Nourishment / Vivacious amp below) are therefore skipped for that basis.
            //
            // Scoped by BASIS, not by target: the argument is about where the basis came from, so
            // it holds for any repair sized off an over-repair, not only the `lowest-hp-ally`
            // shape. Abundant Renewal never had the problem — it is a `shield`, and the shield arm
            // below folds nothing at all.
            //
            // THE RECIPIENT-SIDE FACTORS STAY, and that is not an oversight. `incomingHealFactor`
            // and Exuberance's amp belong to the ship RECEIVING this repair, which is a different
            // ship from the one whose over-repair supplied the basis — its own incoming channel
            // has never touched this amount, so applying it is a first application, not a second.
            const sizedFromAnOverRepair = cfg.basis === 'overheal';
            let raw =
                cfg.type === 'heal'
                    ? basisValue *
                      (effectivePct / 100) *
                      (sizedFromAnOverRepair ? 1 : 1 + owner.healModifier / 100) *
                      (sizedFromAnOverRepair ? 1 : 1 + ownerOutgoing / 100) *
                      incomingHealFactor(incomingPctFor(rid))
                    : basisValue * (effectivePct / 100);
            if (cfg.type === 'heal' && healCrit.didCrit) raw *= healCrit.multiplier;
            // Caster-side heal amplification (Nourishment / Vivacious Repair) — HEAL case ONLY.
            // Neither implant's text limits it to skill casts, so a passive repair onto an ally is
            // boosted exactly as the cast path's `healAmpPctFor` boosts a cast repair. Rolls the
            // owner's proc gates ONCE per recipient; both HP%s are read live (see the ctx doc).
            if (cfg.type === 'heal' && !sizedFromAnOverRepair)
                raw *= 1 + (healing.casterHealAmpPct?.(intent.ownerId, rid) ?? 0) / 100;
            // Recipient-side incoming-heal amplification (Exuberance) — HEAL case ONLY (NOT
            // shields). Rolls the recipient's combat-lifetime gate ONCE per applied repair
            // (0 → no amplification).
            if (cfg.type === 'heal')
                raw *= 1 + (healing.recipientIncomingHealAmpPct?.(rid) ?? 0) / 100;
            if (cfg.type === 'heal') {
                // #434: hold the entry so the clipped excess can be attached once
                // applyHealToTarget has run below — `applied` does not exist yet at push time,
                // and the emit needs the pair together.
                const healEntry: {
                    targetId: string;
                    amount: number;
                    overheal?: number;
                    didCrit?: boolean;
                } = {
                    targetId: rid,
                    amount: raw,
                    ...(healCrit.didCrit ? { didCrit: true } : {}),
                };
                healPerTarget.push(healEntry);
                healSum += raw;
                // Apply to the RESOLVED recipient's own pool, mirroring the reactive
                // SHIELD branch below, which also resolves recipientActor.
                const recipientActor = ctx.healing.recipientActor(rid);
                // R10′ (#362): the owner's gross `directHeal` credit moved below the apply so a
                // reversed reactive repair books nothing on its owner. An UNRESOLVABLE recipient
                // still credits gross, unchanged — nothing landed, so nothing was reversed.
                const applied = recipientActor
                    ? ctx.healing.applyHealToTarget(raw, recipientActor, intent.ownerId)
                    : undefined;
                if (applied === undefined) {
                    ctx.healing.credit(intent.ownerId, 'directHeal', raw);
                } else if (!applied.reversed) {
                    ctx.healing.credit(intent.ownerId, 'directHeal', raw);
                    ctx.healing.credit(intent.ownerId, 'effectiveHeal', applied.consumed);
                    ctx.healing.credit(intent.ownerId, 'overheal', applied.overheal);
                    // #434: mirror the figure onto the emitted event. Present only when > 0,
                    // matching heal-performed.perTarget. A REVERSED repair (#362) wastes
                    // nothing — it damages — so this arm is deliberately the only one that sets
                    // it, exactly like the `overheal` credit above it.
                    if (applied.overheal > 0) healEntry.overheal = applied.overheal;
                    // Recipient axis: mirror where the repair LANDED — every recipient whose pool
                    // this loop actually touched, not just the anchor. Gated on
                    // `perRecipientApply` to keep a legacy run's `perRecipient` empty.
                    if (ctx.healing.perRecipientApply) {
                        ctx.healing.creditRecipient?.(rid, 'directHeal', raw);
                        ctx.healing.creditRecipient?.(rid, 'effectiveHeal', applied.consumed);
                        ctx.healing.creditRecipient?.(rid, 'overheal', applied.overheal);
                    }
                    // Source axis (#383): the reacting owner performed this repair. Without it the
                    // done axis credits NOBODY — `reactive-heal-performed` is deliberately absent
                    // from the Simulator's assembled-event allowlist and the executor emits no
                    // `heal-performed`. Same gate, same gross `raw`, same not-reversed branch as
                    // the recipient credit above.
                    if (ctx.healing.perRecipientApply) {
                        ctx.healing.creditPerformed?.(intent.ownerId, raw);
                    }
                }
            } else {
                ctx.healing.credit(intent.ownerId, 'shield', raw);
                // Route per-recipient (mirrors the cast path in
                // playerTurn.ts); an unresolvable recipient is credited but not pool-applied.
                const recipientActor = ctx.healing.recipientActor(rid);
                if (recipientActor) {
                    shieldAcc.add(rid, ctx.healing.grantShieldToTarget(raw, recipientActor));
                }
            }
        }
        // Deliberately NO heal-performed emission from the executor (a reactive heal must
        // not re-trigger the cast-repair listeners — chain guard). Its observers subscribe to
        // `reactive-heal-performed` instead.
        //
        // Shield IS the one exception — we DO emit shield-applied here (ONE per reactive
        // shield, keyed on the owner, listing every RESOLVED recipient). This is intentional, NOT
        // the deliberate no-heal-performed re-emit above: shield-applied drives Resonating Fury,
        // which grants a BUFF (not a shield), so it cannot chain back into another shield-applied.
        //
        // #418: gated on the GROSS attempt, so a reactive grant onto a SATURATED pool still emits
        // (amount 0, clip in `overshield`) — same rule as the two cast sites and as the gross
        // `healSum > 0` gate on the reactive HEAL emit below. A grant that applied nothing at all
        // (dead recipient, zero magnitude) is still silenced.
        if (cfg.type === 'shield' && shieldAcc.shouldEmit) {
            ctx.bus.emit({
                type: 'shield-applied',
                granterId: intent.ownerId,
                recipientIds: shieldAcc.recipientIds,
                round: ctx.round,
                amount: shieldAcc.amount,
                ...shieldAcc.overshieldFields,
                perTarget: shieldAcc.perTarget,
            });
        }
        // #2 log visibility: a reactive HEAL emits reactive-heal-performed (NOT heal-performed —
        // that would re-trigger the REPAIRER'S OWN on-repair listeners and loop). It now has TWO
        // combat subscribers: on-enemy-repaired, whose riders never heal → no chain; and, since
        // #434, on-own-repair-to-ally, which re-subscribes to this same event so a repair
        // performed from a LIVE TRIGGER also reaches Font of Power/Abundant Renewal. That
        // listener carries its own termination argument (self-exclusion guard on its own output,
        // a special case of the lineage rule `reactionKey`) — chain-safety still holds, but it is argued there, not
        // here. Any FUTURE subscriber to this event must re-establish termination for itself the
        // same way; do not assume it from this comment. Stamped duringTurnOf via ctx.bus so it
        // nests under the triggering turn.
        //
        // A repair that repaired NOTHING must not open a combat-log row — symmetric with the
        // shield branch above, which already emits only when a recipient actually gained pool.
        // `healSum` is the gross across recipients (the very number this event carries as
        // `amount`), so this suppresses exactly the genuinely-zero case: a `damage-dealt` basis on
        // a sub-attack that delivered nothing (a DoT transform, a full soak), a zero-count
        // event-scaled repair. A repair that lands but fully overheals still emits — the gross was
        // real, only the target was full.
        //
        // NOT LOG-ONLY — the knock-on is deliberate. `reactive-heal-performed` has the same TWO
        // combat subscribers as above — `on-enemy-repaired` and, since #434,
        // `on-own-repair-to-ally` — so suppressing the emit also means a zero-gross
        // repair no longer COUNTS AS A REPAIR for `on-enemy-repaired`'s own riders specifically:
        // Ruiner's Bomb debuff and Overload self-buff, Zosimos's charge removal, Amartya's Defense
        // Shred. That was adjudicated correct — a repair that restored nothing is not an enemy
        // "performing a repair" in any sense those riders are meant to punish — but it is a
        // behaviour change beyond the log, not a display tweak. Do not re-derive this gate as
        // presentational and move it into buildCombatLog.
        if (cfg.type === 'heal' && healPerTarget.length > 0 && healSum > 0 && ctx.bus) {
            ctx.bus.emit({
                type: 'reactive-heal-performed',
                casterId: intent.ownerId,
                round: ctx.round,
                amount: healSum,
                perTarget: healPerTarget,
                ...(healCrit.didCrit ? { critHits: 1 } : {}),
                sourceAbilityId: intent.ability.id,
            });
        }
        return;
    }

    if (cfg.type === 'cleanse') {
        const mode = cfg.mode ?? 'remove';
        if (mode === 'reduce-duration') {
            // No shipped duration-reduction ability sets procChance (deterministic), so the gate
            // is pass-through and never advances — safe to consult regardless of healing mode.
            if (!passesProcChanceGate(intent, ctx)) return;
            // Pure status mutation — does NOT require healing mode. self-target → [ownerId].
            // Falls back to ownerId when healing is absent (e.g. Warpstrike in non-healing sim).
            const fallback = ctx.healing?.targetId ?? intent.ownerId;
            const recipients = reactiveRecipients(intent, ctx, fallback);
            let affected = 0;
            const reducePerTarget: { targetId: string; count: number }[] = [];
            const durationTurns = cfg.durationTurns ?? 1;
            for (const rid of recipients) {
                // A recipient with no resolvable actor (a hand-built unit-test ctx) has no DoT or
                // Bomb containers; only its named debuffs are reached.
                const victim = ctx.actorById?.(rid);
                let n: number;
                if (cfg.count === 'all') {
                    // Heliodor/Pestilence's "reduces the duration of all active Debuffs … by 1
                    // turn": every named debuff and every DoT entry (`shortenDotDurations`).
                    n = ctx.statusEngine.reduceAllDebuffsDuration(rid, durationTurns);
                    if (victim) n += shortenDotDurations(victim, durationTurns);
                    // A Bomb and an Echoing Burst are debuffs too (user-verified 2026-07-31:
                    // Heliodor's cut detonating the Bomb II Ruiner planted on it; owner ruling
                    // R113 for Echoing Burst). One driven to 0 detonates through the per-victim
                    // sink, credited to its applier; those driven to 0 together go off in order of
                    // application (owner ruling R115) — `shortenTimedBurstsOnVictim`.
                    if (victim) {
                        n += shortenTimedBurstsOnVictim(
                            victim,
                            durationTurns,
                            ctx.round,
                            ctx.bus,
                            intent.ownerId,
                            ctx.forceDetonateBomb
                        );
                    }
                } else {
                    // Warpstrike's "reduces a random active debuff's duration by 1 turn" (owner
                    // ruling R35): ONE debuff, picked at random over the named debuffs, every DoT
                    // and Bomb stack and every Echoing Burst accumulator — see
                    // `reduceRandomDebuffDuration`. A Bomb or Echoing Burst cut to 0 detonates
                    // (owner ruling R113). The pick draws from its own keyed sub-stream, so it
                    // moves no other gate's draws.
                    const stacks = victim
                        ? [
                              ...dotDurationCutCandidates(victim),
                              ...accumulatorDurationCutCandidates(
                                  victim,
                                  ctx.round,
                                  ctx.bus,
                                  ctx.forceDetonateBomb
                              ),
                              ...bombDurationCutCandidates(
                                  victim,
                                  ctx.round,
                                  ctx.bus,
                                  intent.ownerId,
                                  ctx.forceDetonateBomb
                              ),
                          ]
                        : [];
                    n = ctx.statusEngine.reduceRandomDebuffDuration(
                        rid,
                        durationTurns,
                        () => drawKeyed(`${rid}:debuff-duration-pick`),
                        stacks
                    );
                }
                if (n > 0) reducePerTarget.push({ targetId: rid, count: n });
                affected += n;
            }
            ctx.healing?.credit(intent.ownerId, 'cleanseCount', affected);
            // Log visibility for Heliodor's "reduces the duration of all active Debuffs … by 1
            // turn": reuses reactive-cleanse-performed, flagged `mode: 'reduce-duration'` so the
            // renderer says "-N turn" rather than "cleansed N" and the on-enemy-cleansed listener
            // ignores it (a duration cut removes nothing). When nothing was shrunk the log-only
            // `cleanse-attempt-log` records the attempt instead, matching the remove twin.
            if (reducePerTarget.length > 0 && ctx.bus) {
                ctx.bus.emit({
                    type: 'reactive-cleanse-performed',
                    casterId: intent.ownerId,
                    round: ctx.round,
                    perTarget: reducePerTarget,
                    mode: 'reduce-duration',
                    durationTurns,
                });
            } else if (recipients.length > 0 && ctx.bus) {
                ctx.bus.emit({
                    type: 'cleanse-attempt-log',
                    casterId: intent.ownerId,
                    targetIds: [...recipients],
                    round: ctx.round,
                    mode: 'reduce-duration',
                    durationTurns,
                });
            }
            return;
        }
        // remove mode — keep the !ctx.healing return BEFORE the proc gate (gate-desync rule;
        // see passesProcChanceGate doc). If reordered, a healing-mode-off pass would consume a
        // gate tick the healing-on pass does not, desynchronizing the proc stream across sims.
        if (!ctx.healing) return; // healing mode off → not-simulated follow-up
        if (!passesProcChanceGate(intent, ctx)) return;
        // "once per round" cap (Nuqtu's self-cleanse). Mirrors the heal/shield branch's
        // ordering (procChance, THEN oncePerRound). Every other cleanse ability leaves
        // `oncePerRound` unset and passes through.
        if (!passesOncePerRoundGate(intent, ctx)) return;
        // ctx.playerIds is the SAME-SIDE ally id order (sideCtx.recipientIds) — side-correct for
        // both player and enemy reactive drains. ctx.statusEngine is the live store. Mirrors the
        // reactive heal branch's recipient resolution: an 'ally'-target cleanse prefers the
        // eventCtx.damagedAllyId (an ally-damage reaction cleanses THAT ally) over the heal target;
        // 'all-allies' fans out to every same-side id; self → the owner.
        const recipients = reactiveRecipients(intent, ctx, ctx.healing.targetId);
        const count = intent.eventCtx?.didCrit && cfg.critCount != null ? cfg.critCount : cfg.count;
        let removed = 0;
        const cleansePerTarget: { targetId: string; count: number }[] = [];
        for (const rid of recipients) {
            const n = cleanseDebuffs(
                ctx.statusEngine,
                rid,
                ctx.actorById?.(rid),
                count,
                cfg.debuffType,
                cfg.keep
            );
            if (n > 0) cleansePerTarget.push({ targetId: rid, count: n });
            removed += n;
        }
        // Credit the ACTUAL removed count, not the nominal cfg.count.
        ctx.healing.credit(intent.ownerId, 'cleanseCount', removed);
        // Surface the reaction via reactive-cleanse-performed (NOT cleanse-performed, which drives
        // the owner's own on-own-cleanse listeners). buildCombatLog renders it, stamped
        // duringTurnOf via ctx.bus so it nests under the triggering turn, and the opposing
        // side's on-enemy-cleansed reactions hear it, a chained one included (ruling 66; the
        // lineage rule `reactionKey` ends the chain). Only emitted when a debuff was actually
        // removed; a cleanse that removed nothing logs the log-only `cleanse-attempt-log`.
        if (cleansePerTarget.length > 0 && ctx.bus) {
            ctx.bus.emit({
                type: 'reactive-cleanse-performed',
                casterId: intent.ownerId,
                round: ctx.round,
                perTarget: cleansePerTarget,
            });
        } else if (recipients.length > 0 && ctx.bus) {
            ctx.bus.emit({
                type: 'cleanse-attempt-log',
                casterId: intent.ownerId,
                targetIds: [...recipients],
                round: ctx.round,
            });
        }
        return;
    }

    if (cfg.type === 'remove-self-buff') {
        // NOTE: cfg.scope is presently descriptive metadata only — the engine always removes the
        // named family from ALL self stores via removeSelfBuffByName, so scope:'all' is the only
        // behavior today (a future editor must NOT assume narrower scopes are wired here).
        ctx.statusEngine.removeSelfBuffByName(intent.ownerId, cfg.buffName);
        return;
    }

    if (cfg.type === 'counter') {
        // A live counter-attack — the owner hits its attacker back via the engine's full
        // mitigated/crit walk (applyCounterAttack). Its `attacked` carries `fromCounter`; which
        // counters answer it is `counterAnswersCounters`.
        //
        // GATE ORDERING (intentional DEVIATION from the `damage` branch's proc→once-per-round
        // first): the CHEAP, NON-CONSUMING boolean gates run FIRST (primary-target, shield-hit,
        // attacker presence, once-per-attack), and the CONSUMING gates (proc-chance, once-per-round)
        // run LAST. `passesOncePerRoundGate` CONSUMES its slot only when it returns true; running it
        // before the cheap gates would let a counter that is then suppressed (wrong-target hit /
        // already-fired-this-attack) burn a once-per-round slot it never used. Putting it last means
        // it is only ever consulted for a counter that WILL fire on this event.
        if (cfg.requirePrimaryTarget && intent.eventCtx?.isPrimaryTarget !== true) return;
        if (cfg.requireShieldHit && intent.eventCtx?.shieldWasHit !== true) return;
        const attackerId = intent.eventCtx?.counterTargetId;
        if (!attackerId) return;
        // Once-per-ATTACK: all per-hit `attacked` events of ONE attack collapse to a single counter,
        // but each of a `hits: N` cast's N sub-attacks counters on its own. The guard set is cleared
        // at every actor turn-start (engine), so a separate later turn counters again. Absent (unit
        // ctxs without the engine) → no guard.
        //
        // SCOPE NOTE: the engine emits one `ability-performed` and one `attacked` per SUB-ATTACK,
        // and R1 locks a `hits: N` skill as N consecutive FULL attacks. A counter is an
        // INCOMING-triggered reaction, so a victim of a 3-hit cast counters three times; keyed on
        // turn alone it would counter once.
        //
        // Hence the sub-attack token, mirroring the sibling rider guard `oncePerAttackGuardKey`
        // down to its `?? 'x'` fallback. Adding a component
        // can only SPLIT keys, never merge them, so this can never collapse two counters a
        // turn-scoped guard would keep apart. The fallback is dead for any real `attacked` event —
        // `emitAttacked` stamps a defined index on every path (the positional caller's own
        // sub-attack index; the non-positional caller's per-hit loop index, which IS the sub-attack
        // index there since it passes the whole cast in one call) — and matters only to a hand-built
        // fixture whose intent carries no `eventCtx`, where it reproduces the old turn-scoped
        // collapse.
        //
        // R4: the identity component is `counterGroupId ?? ability.id`. Centurion's one passive
        // clause synthesizes a self `on-attacked` AND an adjacent-ally `on-ally-attacked` ability;
        // per-victim `attacked` emission lets an AoE covering the owner and an adjacent ally wake
        // both inside ONE sub-attack, which is two retaliations for one incoming attack. The two
        // share a group id, so they collapse here. Counters with no group id keep deduping on
        // their own ability id, so unrelated counters on one ship stay independent.
        const counterIdentity = cfg.counterGroupId ?? intent.ability.id;
        const key = `${intent.ownerId}:${counterIdentity}:${attackKeyOf(intent.eventCtx)}`;
        if (ctx.counterFiredThisTurn?.has(key)) return;
        // Consuming gates LAST (see ordering note above).
        if (!passesProcChanceGate(intent, ctx)) return;
        if (!passesOncePerRoundGate(intent, ctx)) return;
        ctx.counterFiredThisTurn?.add(key);
        const outcome = ctx.applyCounterAttack?.(
            intent.ownerId,
            attackerId,
            intent.ability.id,
            cfg.multiplier,
            cfg.hits ?? 1,
            deadOwnerMayResolve(owner.actor, intent)
        );
        emitReactiveDamageLog(ctx, intent.ownerId, attackerId, outcome);
        return;
    }

    if (cfg.type === 'damage') {
        const perDebuffVictims =
            intent.ability.procScope === 'per-debuff'
                ? perDebuffProcVictims(intent, ctx, intent.eventCtx?.debuffVictimId ?? '')
                : undefined;
        const procPasses =
            perDebuffVictims !== undefined
                ? perDebuffVictims.length > 0
                : passesProcChanceGate(intent, ctx);
        if (!procPasses) return;
        // HP/Shield-basis reactive (Vindicator on-resist HP / Xcellence on-resist Shield):
        // REQUIRES a routed retaliation target (counterTargetId) and has no fallback — you cannot
        // retaliate against no-one.
        //
        // FREQUENCY: one proc per retaliation target, PER ATTACK — the family ruling for
        // on-resist reactions (user, 2026-08-28): multiple debuffs resisted by the same enemy in
        // ONE attack collapse to one proc, each DIFFERENT enemy resisting in that attack procs on
        // its own, and a debuffer resisted on two SEPARATE attacks in one turn procs twice. An
        // ability carrying `oncePerRootCast` is capped further (Xcellence: once per root cast per
        // resister, owner ruling 2026-10-06).
        //
        // The guard is `counterFiredThisTurn` (cleared at every actor turn-start) keyed with the
        // triggering event's `subAttackIndex`, exactly like the sibling counter guard above — the
        // two together give per-turn × per-sub-attack × per-target, which is "per attack".
        // Deliberately NOT `oncePerRoundConsumed`, whose per-round lifetime would make the key
        // per-ROUND and collapse two separate attacks in one round into a single proc (#413).
        //
        // `?? 'x'` is the turn-collapsed fallback for an event that carries no attack identity:
        // the non-positional cast path, whose debuff loop resolves the whole cast in one
        // call, and hand-built fixture intents carrying no eventCtx.
        if (cfg.hpBasisPct !== undefined || cfg.shieldBasisPct !== undefined) {
            const sourceId = intent.eventCtx?.counterTargetId;
            if (sourceId === undefined) return;
            // This path RETURNS before `victimIds` is resolved below, so it needs its own
            // re-check of the scrubbed enemy-oriented gate — otherwise a scrub with no matching
            // re-check would leave the gate always-on here. `sourceId` (the routed inflictor) IS
            // this path's resolved target. Placed BEFORE the once-per-round key is consumed so a
            // blocked gate does not burn the round's charge.
            if (!perVictimOk(sourceId)) return;
            if (!passesOncePerRootCastGate(intent, ctx, sourceId)) return;
            const onceKey = `${intent.ownerId}:${intent.ability.id}:${sourceId}:${attackKeyOf(
                intent.eventCtx
            )}`;
            if (ctx.counterFiredThisTurn?.has(onceKey)) return;
            ctx.counterFiredThisTurn?.add(onceKey);
            const hpOutcome = ctx.applyReactiveDamage?.(
                intent.ownerId,
                sourceId,
                intent.ability.id,
                cfg.multiplier, // inert on this path — the engine reads hpBasisPct/shieldBasisPct, not multiplier, when set
                cfg.hits ?? 1,
                cfg.noCrit ?? false,
                cfg.hpBasisPct,
                // Xcellence: shieldBasisPct sibling of hpBasisPct — mutually
                // exclusive in the corpus (no row sets both).
                cfg.shieldBasisPct,
                // A dead owner's reaction that passed the dead-owner gate above (Paracelsus's
                // on-destroyed retaliation, or a reaction in the chain it died in) still lands.
                deadOwnerMayResolve(owner.actor, intent)
            );
            emitReactiveDamageLog(ctx, intent.ownerId, sourceId, hpOutcome);
            return;
        }
        // NOTE (the same ordering caveat the `debuff` branch flags on its own
        // `oncePerRound` mark): this consumes the round's charge, and `passesProcChanceGate` at the
        // top of this branch has already DRAWN, both ABOVE the `perVictimOk` filter on `victimIds`
        // below. So for an ability that is `oncePerRound`/`procChance` AND carries an enemy gate
        // scrubbed by `splitDrainGateConditions`, a proc the gate then blocks still burns the
        // charge and the draw. NOT MOVED, deliberately: the check needs the RESOLVED victim set,
        // and `victimIds`
        // is resolved by the selector chain below. Hoisting that chain above these gates would also
        // hoist its own early `return`s (the `enemy-most-buffs` / `enemy-highest-speed` selectors
        // resolving nothing) past both the draw and the mark, changing ordering for abilities with NO
        // enemy gate — i.e. for the entire shipped corpus; and `passesProcChanceGate` is shared with
        // the hp/shield-basis path above, which resolves a DIFFERENT target (`counterTargetId`), so
        // the draw cannot follow the chain either without moving Vindicator's/Xcellence's draw too.
        // Harmless today: no corpus ability combines a scrubbed enemy gate with either flag (the only
        // corpus ability with a non-self hp-threshold on this branch is Judge, which takes the
        // `all-enemies` path and is filtered inside `resolveAoEReactiveDamageVictims`), and the
        // hp/shield-basis path above already places ITS re-check before its own key consumption. If
        // a future ability combines them, extract the selector chain into a pure resolver and gate on
        // it before these two lines — and re-pin the golden boards, since that moves an RNG draw.
        if (!passesOncePerRoundGate(intent, ctx)) return;
        if (intent.ability.target === 'own-row-front-enemy') {
            resolveOwnRowBlast(
                intent,
                ctx,
                cfg,
                deadOwnerMayResolve(owner.actor, intent),
                perVictimOk
            );
            return;
        }
        // Reactive direct-damage proc (Grif's on-enemy-cleansed 75% no-crit, FrontLine's
        // on-enemy-charged-cast 80%, Judge/Chakara/Incinerator/Rhodium's
        // start-of-round/end-of-round passives) runs the SAME defense-mitigated,
        // crit-eligible pipeline as an on-cast hit (ctx.applyReactiveDamage, mirroring the
        // `counter` branch's applyCounterAttack). `noCrit` (Grif/Rhodium "cannot critically hit")
        // is honored BY THE FLAG, not by executor limitation — a non-flagged ability
        // (Judge/Chakara/Incinerator/FrontLine) can crit.
        //
        // Resolve the reactive damage victim SET. Single-selector targets
        // (enemy-most-buffs, Rhodium) resolve one living opposing actor via the ctx resolvers —
        // mirrors the debuff branch's enemy-highest-attack resolution.
        // Everything else keeps the pre-existing eventCtx-routed counterparty (FrontLine's
        // charging enemy, Grif's cleansing enemy) else the first living opposing actor
        // (Judge/Chakara/Incinerator's start-of-round/end-of-round triggers, which have no specific
        // triggering counterparty). A selector that resolves nothing is a NO-OP — it never falls
        // back to a stand-in victim, and neither does the living-roster arm below when the roster
        // is empty: every reactive branch agrees on that rule.
        // `multiplier` is a raw percentage like the cast path
        // (e.g. 75 for "75% damage"); `hits` folds into the mitigation call the same way
        // applyCounterAttack folds a counter's hit count. Emits NO event → no chain.
        const tgt = intent.ability.target;
        let victimIds: (string | undefined)[];
        if (tgt === 'enemy-most-buffs') {
            const id = ctx.enemyWithMostBuffs?.(intent.ownerId);
            if (id === undefined) return;
            victimIds = [id];
        } else if (tgt === 'enemy-highest-speed') {
            const id = ctx.enemyWithHighestSpeed?.(intent.ownerId);
            if (id === undefined) return;
            victimIds = [id];
        } else if (tgt === 'all-enemies') {
            // Judge/Incinerator: a per-victim-CONDITIONAL AoE — enumerate the
            // living opposing roster and keep only the victims whose OWN live state satisfies the
            // ability's per-victim enemy conditions (hp-threshold <50% / enemy-debuff Inferno). The
            // once-per-round gate above already fired ONCE for the whole proc (all victims share it).
            victimIds = resolveAoEReactiveDamageVictims(intent, ctx);
        } else if (tgt === 'adjacent-enemies') {
            // Demolisher bomb-splash: anchor on the BOMB VICTIM
            // (eventCtx.victimId, stamped by the on-bomb-detonated listener above) rather than
            // `counterTargetId` — the splash must land on the bombed enemy's own
            // adjacent enemies, not "an enemy of the owner". `ctx.adjacentOpposingIdsFor` (NOT
            // `adjacentAllyIdsFor`, which is bound to the OWNER's own drain side — wrong
            // direction here: the anchor is on the side OPPOSITE the owner) resolves the
            // anchor's OWN-side neighbours within the OPPOSING roster — team-symmetric (a player
            // owner reads the enemy roster and vice versa) and excludes the anchor itself. No
            // anchor (a damage-type ability reached via some OTHER trigger, or a fixture that
            // never stamped victimId) → empty, never a stand-in victim.
            const anchorId = intent.eventCtx?.victimId;
            victimIds =
                anchorId !== undefined ? (ctx.adjacentOpposingIdsFor?.(anchorId) ?? []) : [];
        } else if (intent.eventCtx?.critVictimIds !== undefined) {
            // Sentinel's on-ally-crit "deals 60% damage to that enemy": "that enemy" is EVERY
            // enemy the ally critically hit, so fan out over the crit-victim set rather than
            // taking the single counterTargetId below (which is only the FIRST of them). Checked
            // before counterTargetId because the on-ally-crit listener stamps both — this clause
            // is the more specific of the two.
            //
            // TWO listeners stamp `critVictimIds`: the `on-ally-crit` listener stamps it
            // unconditionally, and the `on-crit` listener stamps it ONLY for `debuff` intents. So
            // THIS damage branch sees it exclusively from `on-ally-crit`, and an on-crit DAMAGE
            // rider routes to the first living opposing actor. That cardinality is locked
            // by subAttackProcGates.integration.test.ts ("an AoE footprint is one attack … the
            // rider hits once", R3); re-pointing on-crit damage is a separate behaviour change.
            victimIds = intent.eventCtx.critVictimIds;
        } else if (intent.eventCtx?.counterTargetId !== undefined) {
            // The trigger stamped the retaliation target (reflect/revenge, FrontLine's
            // on-enemy-charged-cast, …) — route there directly.
            victimIds = [intent.eventCtx.counterTargetId];
        } else if (intent.eventCtx?.debuffVictimId !== undefined) {
            // Insidiousness (on-debuff-inflicted): route to the enemy this infliction actually
            // landed on. Without it the trigger falls through to the fallback below and always
            // hits opposing[0], so an AoE debuffer dumps every proc onto enemy slot 1.
            victimIds = [intent.eventCtx.debuffVictimId];
        } else {
            // No specific triggering enemy (start/end-of-round, on-deal-damage). Route to a real
            // living opposing actor.
            // `livingOpposingActorIds` can hand back [] — it filters out actors carrying a
            // `destroyedRound` — and an empty list is a NO-OP. The DPS page supplies a real,
            // positioned enemy; the normalization boundary REFUSES an absent/empty roster, and its
            // `MIN_TARGETABLE_MAX_HP` floor (`withTargetableHp` in normalizeRoster.ts) makes every
            // supplied member hittable, so a roster made only of 0-max-HP pressure sources cannot
            // be constructed. What is LEFT is the DESTROYED-roster case: every opposing actor
            // already carries a `destroyedRound`, so the filter empties the list. No claim is made
            // here about whether a shipped run reaches it — it no-ops either way.
            const opposing = ctx.livingOpposingActorIds?.(intent.ownerId) ?? [];
            // An empty living roster is a NO-OP, matching the selector arms above.
            if (opposing.length === 0) return;
            victimIds = [opposing[0]];
        }
        // A per-debuff proc's success hits the enemies the gate named (see `perDebuffProcVictims`).
        if (perDebuffVictims !== undefined && intent.eventCtx?.debuffVictimId !== undefined) {
            victimIds = perDebuffVictims;
        }
        // The all-enemies path already filtered per victim via
        // `resolveAoEReactiveDamageVictims`; the single-target paths (debuffVictimId / first living
        // opposing actor) did not, so filter them here. Filtering the already-filtered
        // all-enemies list again would be harmless but redundant — skip it so the two paths stay
        // one-to-one with their resolution sites.
        if (intent.ability.target !== 'all-enemies') {
            victimIds = victimIds.filter((id) => perVictimOk(id));
        }
        // flatBasis (the flat bomb-damage basis) must apply ONLY to the
        // bomb-splash — gate it on the actual trigger, not merely on eventCtx.triggerDamage
        // being present. triggerDamage is also stamped by on-crit/on-attacked listeners for
        // OTHER mechanics (basis:'damage-dealt'/'damage-taken' reactive heals/shields), so an
        // adjacent-enemies damage ability reached via one of those triggers would otherwise
        // silently pick up a flat-copy basis it was never meant to have. Demolisher's splash is
        // the only adjacent-enemies damage ability today, and it fires from on-bomb-detonated.
        const flatBasis =
            intent.ability.trigger === 'on-bomb-detonated'
                ? intent.eventCtx?.triggerDamage
                : undefined;
        for (const victimId of victimIds) {
            if (victimId === undefined) continue;
            if (!passesOncePerRootCastGate(intent, ctx, victimId)) continue;
            if (intent.ability.procScope === 'per-attack') {
                // procScope:'per-attack': ONE hit per victim per attack, for the same reason.
                // The key carries the SUB-ATTACK too. `reactionFiredThisAttack` is cleared
                // only at actor turn-start, so without the index a victim would be suppressed for
                // sub-attacks #2..#N of a multi-hit cast, collapsing three attacks into one hit.
                // Every real cast carries an index — the positional deferred emit and the
                // non-positional inline emit both stamp one — so a single-attack cast keys ':0',
                // not ':x'. The 'x' bucket is for the events
                // with no attack identity at all (start-of-round / end-of-round triggers, the
                // cast-scoped engine fallbacks, hand-built fixture intents with no eventCtx), where
                // per-turn dedupe remains the correct reading.
                const firedKey = `${intent.ownerId}:${intent.ability.id}:${victimId}:${attackKeyOf(intent.eventCtx)}`;
                if (ctx.reactionFiredThisAttack?.has(firedKey)) continue;
                ctx.reactionFiredThisAttack?.add(firedKey);
            }
            const outcome = ctx.applyReactiveDamage?.(
                intent.ownerId,
                victimId,
                intent.ability.id,
                cfg.multiplier,
                cfg.hits ?? 1,
                cfg.noCrit ?? false,
                undefined, // hpBasisPct — inert on this path (the hpBasisPct/shieldBasisPct branch above returns early)
                undefined, // shieldBasisPct — inert on this path, same reason
                deadOwnerMayResolve(owner.actor, intent), // allowDeadOwner
                // flatBasis/ignoresDefense are ONLY ever non-inert for
                // Demolisher's splash (the sole ability carrying cfg.ignoresDefense===true AND
                // reachable via a trigger — on-bomb-detonated — that stamps eventCtx.triggerDamage;
                // every other reactive `damage` ability either has cfg.ignoresDefense undefined
                // OR fires from a trigger that never stamps triggerDamage, so this object is a
                // no-op passenger for them).
                {
                    ignoresDefense: cfg.ignoresDefense === true,
                    flatBasis,
                }
            );
            emitReactiveDamageLog(ctx, intent.ownerId, victimId, outcome);
        }
        return;
    }

    if (cfg.type === 'extra-action') {
        // Reactive extra-action bridge: hand the grant to the engine, which decides
        // Path A (splice into the live round queue — during-turn deaths) vs Path B (buffer for
        // the next round — post-round enemy death, no live queue). The owner is the GRANTER (the
        // ship whose death-triggered passive fired): Sokol/Liberator gain the extra turn, not the
        // dead enemy. The engine's processExtraActionGrants enforces oncePerRound + the backstop.
        ctx.grantExtraAction(
            intent.ownerId,
            intent.ability.id,
            cfg.oncePerRound,
            cfg.endOfRound ?? false,
            cfg.recipients
        );
        return;
    }

    if (cfg.type === 'purge') {
        // Target: enemy-most-buffs (Rhodium) → the opposing actor with the most buffs; an
        // on-deal-damage purge (Zeolite: "When this Unit deals damage to a defender it purges 1
        // buff from that enemy") → EACH ship the sub-attack struck (AoE rulings 1–2), each judged
        // on its own role; else the routed attacker/killer (counterTargetId — set by
        // on-attacked/on-destroyed, and by on-enemy-purged for Sefuba's chain victim-routing).
        // Nothing resolved → NO-OP.
        const targetIds: (string | undefined)[] =
            intent.ability.target === 'enemy-most-buffs'
                ? [ctx.enemyWithMostBuffs?.(intent.ownerId)]
                : intent.ability.trigger === 'on-deal-damage'
                  ? (intent.eventCtx?.dealtVictimIds ?? [intent.eventCtx?.victimId])
                  : [intent.eventCtx?.counterTargetId ?? intent.eventCtx?.victimId];
        // On on-deal-damage `splitDrainGateConditions` lifts the `enemy-type` condition off the
        // global gate; it is re-checked here against each ship the purge lands on. On any other
        // trigger it still gates globally, so it is not re-read here.
        const roleConditions =
            intent.ability.trigger === 'on-deal-damage'
                ? enemyRoleConditionsOf(intent.ability)
                : NO_CONDITIONS;
        /** `blocked`: the affinity disadvantage alone stopped a purge that had buffs to take. */
        const removals: { targetId: string; removed: number; blocked: boolean }[] = [];
        for (const targetId of targetIds) {
            // Reachable: Rhodium's end-of-round purge in any round where no enemy carries a buff
            // (`mostBuffsAmong` returns undefined there, `engine.ts`). Its `damage` half on the
            // same trigger and target returns on undefined too, so both halves agree.
            if (targetId === undefined) continue;
            // As in the debuff branch — re-check against the real routed target.
            if (!perVictimOk(targetId)) continue;
            if (!victimRoleMatches(roleConditions, targetId, ctx)) continue;
            // A purge-immune ship is never purged (`CombatActor.purgeImmune`), and gets no
            // attempt row either.
            if (ctx.actorById?.(targetId)?.purgeImmune === true) continue;
            // A purge lands like an 'apply' debuff: nothing at an affinity disadvantage. Infinite
            // Hacking (`alwaysLandsDebuffs`) does not lift that for a purge (owner 2026-12-05).
            const purger = ctx.actorById?.(intent.ownerId);
            const disadvantaged =
                getAffinityMatchup(purger?.affinity, ctx.affinityOf?.(targetId)) === 'disadvantage';
            removals.push({
                targetId,
                removed: disadvantaged ? 0 : ctx.statusEngine.purge(targetId, cfg.count),
                blocked: disadvantaged && ctx.statusEngine.removableBuffCount(targetId) > 0,
            });
        }
        // Emit purge-performed UNLESS this purge was itself triggered by a purge (depth-1
        // guard). Every victim is purged first, so each event carries the wave's total. Attempt
        // rows follow `purge-attempt-log`'s contract (events.ts).
        if (!intent.eventCtx?.fromPurgeEvent) {
            const waveTotal = removals.reduce((sum, x) => sum + x.removed, 0);
            let waveLead = true;
            let logged = false;
            for (const { targetId, removed, blocked } of removals) {
                if (blocked) {
                    ctx.bus.emit({
                        type: 'purge-attempt-log',
                        casterId: intent.ownerId,
                        targetIds: [targetId],
                        round: ctx.round,
                        reason: 'affinity',
                    });
                    logged = true;
                    continue;
                }
                if (removed <= 0) continue;
                logged = true;
                ctx.bus.emit({
                    type: 'purge-performed',
                    casterId: intent.ownerId,
                    targetId,
                    count: removed,
                    round: ctx.round,
                    waveTotal,
                    waveLead,
                });
                waveLead = false;
            }
            if (!logged && removals.length > 0) {
                ctx.bus.emit({
                    type: 'purge-attempt-log',
                    casterId: intent.ownerId,
                    targetIds: removals.map((x) => x.targetId),
                    round: ctx.round,
                    reason: 'nothing-to-remove',
                });
            }
        }
        return;
    }

    // Any other type (control/...) → not-simulated follow-up; skip.
}
