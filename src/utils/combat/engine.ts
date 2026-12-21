import {
    CombatStatBlock,
    DoTType,
    EnemyBaseClass,
    SelectedGameBuff,
    TeamActorInput,
} from '../../types/calculator';
import type { ShipRoleCategory, ShipTypeName } from '../../constants/shipTypes';
import { matchesRoleCategory, roleBaseClass } from '../../constants/shipTypes';
import type { FactionName } from '../../constants/factions';
import {
    TOXIC_OVERFLOW,
    SPREAD_CORROSION_TIER,
    SPREAD_CORROSION_DURATION,
} from '../../constants/toxicOverflow';
import {
    Ability,
    AbilityConfig,
    AbilityTarget,
    Condition,
    IncomingHitContext,
    ShipSkills,
    SkillSlot,
} from '../../types/abilities';
import type { Position } from '../../types/encounters';
import type { AffinityName } from '../../types/ship';
import type { ParsedTarget, ParsedPattern } from '../targetingParser';
import { DEFAULT_BASE_PATTERN } from '../calculators/dpsEnemyPlacement';
import { makeRateGate, rollRateGate } from '../calculators/rateAccumulator';
import type { RoundData } from '../calculators/dpsSimulator';
import {
    toSelfDefenseModifier,
    toSelfIncomingDamageModifier,
    toSimBuffs,
} from '../calculators/dpsBuffHelpers';
import {
    affinityCappedCritRate,
    affinityModifiersWithOverrides,
    computeAffinityModifiers,
    getAffinityMatchup,
} from '../calculators/affinityUtils';
import { calculateDamageReduction } from '../autogear/priorityScore';
import {
    type ExtraActionGrant,
    hasUsableChargedSkill,
    modifierTotalsFromAbilities,
} from '../abilities/applyAbilities';
import { conditionsMet, scaledBonus, type ConditionContext } from '../abilities/evaluateConditions';
import { buildRoundContext } from '../abilities/roundContext';
import {
    isEnemyTarget,
    isAllEnemiesTarget,
    type EnemySelectorKind,
} from '../abilities/abilityTargetSide';
import { TITANITE_PLATING } from '../../constants/persistentStackingBuffs';
import { parseNpcShipId } from '../../constants/bountyBosses';
import { composeDotDamageFactor } from '../damageComposition';
import { ONE_SHOT_PERSISTENT_BUFFS } from '../../constants/oneShotPersistentBuffs';
import { rowOf } from '../targeting/board';
import { dotResistLabel, isBlockDebuff, targetCarriesBlockDebuff } from './debuffImmunity';
import { immuneToDot } from './dotImmunity';
import { recipientCarriesBlockBuff } from './blockBuffBuffs';
import { aliveTargetsOf, isAliveTarget, type AliveRoster } from './targetableActors';
import {
    foldActorBuffTotals,
    effectiveStatsOf,
    effectiveOutgoingStatsOf,
    liveOwnDefenceOf,
    liveOwnAttackOf,
    separateOutgoingModifiersOf,
    reactiveOutgoingModifiersOf,
    reactiveCritPenModifiersOf,
    standingAttackModifiersOf,
    standingDotModifiersOf,
    liveInflictionStatsOf,
    type InflictionStats,
    landsDespiteAffinity,
    liveDebuffLandingChance,
    heldReflectPct,
} from './effectiveStats';
import {
    ActiveDoTStack,
    AppliedDotStats,
    appliedDotStatsOf,
    ActorDamage,
    ActorHealing,
    CombatActor,
    PendingAccumulator,
    PendingBomb,
    createActor,
    reviveActor,
    destroyedCountOf,
    selectNextBySpeed,
    orderByTurnPriority,
    positionTurnRank,
    MAX_SELECTION_TICKS,
    emptyActorDamage,
    emptyActorHealing,
    dotStackCount,
    carriedDotStacks,
    carriedDebuffEntries,
    accumulatorBurstDamage,
    bombBurstDamage,
    gatherDirectHitIntoAccumulators,
} from './state';
import { spliceOut, walkTimedBurstsInApplicationOrder } from './bombCountdown';
import {
    ActiveBuff,
    AbilityStatusPayload,
    RegisteredAbilityStatus,
    StatusEngine,
    announceAccumGains,
    createStatusEngine,
    isIndependentInstance,
} from './statusEngine';
import { isPassivePerHitStatus, liveGateConditions } from './abilityStatusGating';
import {
    isPositional,
    resolvePositionalTargetCell,
    targetableEnemies,
    resolvesPositionalVictim,
    type PositionalActing,
} from './positionalBinding';
import { aimCellOf, unitsInRowFrontToBack, type CellOccupant } from './cellIndex';
import {
    applyPositionalDamage,
    damagedVictim,
    directlyDamagesVictim,
    hitReachedShield,
    loggedHitFigures,
    castFootprint,
    footprintVictims,
    isWholeBattlefieldPattern,
    type SubAttackBoundary,
    type VictimDamageOutcome,
    type AppliedVictimDamage,
    type SubAttackOutcome,
} from './positionalApply';
import type {
    AttackerDamageScalars,
    IncomingReductionParts,
    VictimDefenseProfile,
} from './victimDamage';
import {
    NO_INCOMING_REDUCTION,
    mergeIncomingReductionParts,
    victimHitDamageParts,
    victimDefenceMitigation,
    victimDefenceReductionPct,
    composeDotReductionFactor,
    composeIncomingFactor,
    composeIncomingFactorWithBlock,
    incomingFactorFloor,
} from './victimDamage';
import {
    incomingReductionPartsForHit,
    incomingBlockForIntake,
    conditionMet,
    allyScopedIncomingRecipients,
    addIncomingAbilityDeduped,
    withLiveAllyScopedOwners,
} from './incomingEffects';
import { reflectedDamageParts } from './damageReflection';
import { splashDamageForBomb } from './bombSplash';
import { detonateContainers, detonationDotStats, type DetonationRecipe } from './detonation';
import { outgoingAmplificationForHit } from './outgoingEffects';
import { healAmplificationForCast, incomingHealAmpForRecipient } from './healAmplification';
import { CHEAT_DEATH_BUFFS } from './cheatDeathBuffs';
import { BARRIER_BUFFS } from './barrierBuffs';
import { BARRIER_RECHARGING, holdsBarrierRecharging } from './barrierRecharging';
import { shieldAbsorb } from './shieldAbsorb';
import { thresholdShieldForHit } from './thresholdShield';
import { isStasis, STASIS_BUFFS } from './stasisBuffs';
import { isDisable } from './disableBuffs';
import { highestAttackAmong } from './highestAttack';
import { emitAttacked } from './emitAttacked';
import { emitPerVictimAttacked } from './emitPerVictimAttacked';
import { CombatEvent, CombatEventBus, ShieldApplyAccumulator, createEventBus } from './events';
import { resolveLethalHp } from './lethalHp';
import { reversedRepairsOn } from './reversedRepairs';
// `incomingHealFactor` lives in the `buffTotals` LEAF module precisely so every consumer of the
// incoming-repair channel shares ONE floored definition — read its doc for why a channel clamped
// at some of its sites and not others is worse than one clamped nowhere. The two per-victim leech
// procs below are its fifth and sixth call sites.
import {
    calculateBuffTotals,
    flatDefence,
    incomingHealFactor,
    familiesOf,
    shadowedDelta,
    ShadowChannel,
} from './buffTotals';
import { normalizeTeamActorsToWalked } from './teamActorWalk';
import { normalizeCombatRoster } from './normalizeRoster';
import { buildBuffDurationExtensionByOwner } from './buffDurationExtension';
import { buildDotDurationExtensionByOwner } from './dotDurationExtension';
import { isDamageClause, landsAfterSupportClauses } from './castClauseOrder';
import {
    CastNamesBeforeDamage,
    DeferredEnemyApplication,
    HealingRuntimeCtx,
    PlayerActorRuntime,
    PlayerRoundCtx,
    PassiveSlotHit,
    PlayerTurnResult,
    RateGate,
    RecipientGateReading,
    runPlayerTurn,
} from './playerTurn';
import {
    Intent,
    MAX_REACTION_CHAIN_DEPTH,
    reactionChainProbe,
    buildActorConditionContext,
    buildForcedTargetingStatus,
    debuffHolderCounts,
    countOwnersWithSelfBuff,
    blockDebuffPendingOn,
    dotConversionKey,
    drawDotConversion,
    drawProcVerdict,
    executeIntent,
    liveHealChannelPct,
    healCritRateOf,
    ownerDebuffNamesFor,
    actorBuffCount,
    actorDebuffCount,
    ownerDebuffCount,
    partitionReactiveAbilities,
    provokerOf,
    registerReactiveListeners,
    claimHitRoot,
    setHitRoot,
    setTurnStartPhase,
    hitRootInScope,
    eventSeqWatermark,
    selfBuffNamesForOwners,
    timedStatusDurations,
    selfBuffStacksForOwner,
    victimEnemyBuffs,
    victimIncomingDotDamagePct,
    victimOwnEnemyFamilies,
    victimSelfBuffs,
    applierDefenceOf,
    type ReactiveDamageOpts,
} from './triggers';
import { adjacentAllyIds } from './adjacency';
import { allyHpFraction, lowestHpAllyRecipients, narrowByFaction } from './supportRecipients';
import { consumeExposed, exposedIncomingPct } from './exposedStatus';
import { ROUND_SCOPED_STATUSES } from './roundScopedStatus';
import {
    HIT_MITIGATION_DOT_ROUNDS,
    consumeHitMitigation,
    holdsHitMitigation,
} from './hitMitigation';
import { holdsShieldConverter, consumeShieldConverter } from './shieldConverter';
import { holdsRoguesLiberty } from './rogueLiberty';
import { holdsToxicOverflow, toxicOverflowApplierOf } from './toxicOverflowStatus';
import { supportFootprintAllyIds } from './supportFootprint';
import type { PreFightCombatModifiers } from './preFight/types';
import { liveLeaderAttackPct } from './preFight/types';
import { protectionCascade, type RedirectBasis } from './protectionTransfer';

/** Tripwire for NON-chainable extra-action grants: a non-once-per-round grant whose conditions
 *  stay true re-fires on the extra turn it granted. Every non-chainable corpus grant is
 *  self-limited (charged-skill grants consume charges; passive grants are once per round), so a
 *  round needing more than this is a config/parser bug and the engine throws. Chainable grants
 *  (`ExtraActionGrant.chains`) never count toward it — see MAX_CHAINED_EXTRA_ACTIONS_PER_ROUND. */
const MAX_EXTRA_TURNS_PER_ROUND = 8;

/** Sim-safety limit, NOT a game rule: the game puts no limit on a chainable grant (Tithonus keeps
 *  taking actions while each one purges 4+ buffs, e.g. against enemies that regain a buff every
 *  time they are hit). Each actor takes at most this many chained extra actions per round; any
 *  further chainable grant that round is dropped silently, so the fight ends normally instead of
 *  looping forever. */
export const MAX_CHAINED_EXTRA_ACTIONS_PER_ROUND = 20;

/** §4.3: the id the side-wide scheduled-enemy-debuff bucket emits `buff-expired`
 *  under. NO actor carries it — the name is honest about what it is: an id for a bucket, not a
 *  claim that an actor exists. Attributing the expiry to one positioned enemy instead would
 *  silently describe only `enemyAttackers[0]`.
 *
 *  It stays RESERVED (see `reservedActorIds`): freeing the string would let a caller name a
 *  real enemy attacker 'enemy' and interleave its events with the bucket's under one id.
 *  Fenced in BOTH directions by `sentinelActorIdReservation.test.ts` — no actor may carry it,
 *  and no caller may claim it. */
export const SENTINEL_ENEMY_ACTOR_ID = 'enemy';

/** A self-destruct ("it destroys itself", Torpedo) hits its owner for this many times its max HP,
 *  credited to no one and not as direct damage (owner ruling 2026-11-16): "when an enemy is
 *  destroyed" passives fire on it, kill-owned ones do not. The owner always dies: its shield,
 *  Barrier, damage immunity and Cheat Death do not stop the self-hit (`selfDestruct` delegate). */
const SELF_DESTRUCT_MAX_HP_MULTIPLE = 10;

/** #396: the two channels `victimIncomingModifiers` combines across the self/enemy store boundary.
 *  Module-level so the array is not rebuilt per victim per hit. */
const VICTIM_INCOMING_CHANNELS = [
    'defense',
    'incomingDamage',
] as const satisfies readonly ShadowChannel[];

/**
 * Sum an actor's LIVE speed-buff percentage from the status engine (the authority
 * `effectiveSpeedOf` reads; pure read, no mutation). Folds the same two sources the per-actor buff
 * fold uses, keyed by owner id so it is correct for any actor on either side:
 *   1. Scheduled self-buffs: snapshot(actorId).activeSelfBuffs, each expanded via selfBuffLookup
 *      (accumulating buffs override their static stacks with the per-round count; 0 → dropped).
 *   2. Timed ability statuses: timedAbilityStatuses('self', actorId), each payload wrapped via
 *      payloadToSelectedBuff.
 * Both fold through toSimBuffs → calculateBuffTotals, summing only `.speedBuff`.
 *
 * Corpus scope: every corpus speed buff (Speed Up I/II/III, Speed Down I/II,
 * XAOC Swiftness I/II/III) is an UNCONDITIONAL timed status grant — there is NO conditional/
 * gated speed buff, NO always-active/aura speed buff, and NO standing speed modifier — so the
 * ctx-gated activeAbilityStatuses path and a ModifierChannel speed entry are intentionally
 * omitted. Returns a percentage (e.g. 30 for +30%); effective speed is uncapped.
 */
export function foldSpeedBuffPct(
    statusEngine: StatusEngine,
    selfBuffLookup: Map<string, SelectedGameBuff[]>,
    actorId: string
): number {
    return foldActorBuffTotals(statusEngine, selfBuffLookup, actorId).speedBuff;
}

/**
 * Which status store a cast buff/debuff ability registers into — the ONE classifier
 * `registerActorAbilityStatuses` routes on (exported so census tests ask the engine instead of
 * re-deriving it). Rules, in precedence order:
 *  - a hit-counted grant ("Barrier for 1 hit") is always `timed` — the aura and accumulating
 *    stores are unreachable by `consumeStatusHit`;
 *  - `stackTrigger` + `isStackable` → `accumulating`;
 *  - a Cheat-Death-family grant from a FIRING slot is `timed` (a cast-path persistent grant,
 *    duration Infinity — `castPathCheatDeath`);
 *  - a one-shot persistent name (`ONE_SHOT_PERSISTENT_BUFFS`: Quixilver's "gains Shield
 *    Converter", which states no duration) is `timed`, whatever its duration — its readers
 *    (`holdsShieldConverter`, `holdsChargedOverdriveII`) see the timed + persistent channel only,
 *    so an aura would be armed forever and never spent;
 *  - a `recurring`/absent duration → `aura`; a finite duration → `timed`.
 */
export function classifyCastStatus(
    slot: SkillSlot,
    cfg: Extract<AbilityConfig, { type: 'buff' | 'debuff' }>
): { kind: 'accumulating' | 'aura' | 'timed'; castPathCheatDeath: boolean } {
    const hitCounted = cfg.type === 'buff' && cfg.hits !== undefined;
    const accumulating = !hitCounted && !!cfg.stackTrigger && !!cfg.isStackable;
    const castPathCheatDeath =
        !accumulating &&
        CHEAT_DEATH_BUFFS.has(cfg.buffName) &&
        (slot === 'active' || slot === 'charged');
    const oneShotPersistent = !accumulating && ONE_SHOT_PERSISTENT_BUFFS.has(cfg.buffName);
    const isAura =
        !accumulating &&
        !castPathCheatDeath &&
        !hitCounted &&
        !oneShotPersistent &&
        (cfg.duration === 'recurring' || cfg.duration === undefined);
    return {
        kind: accumulating ? 'accumulating' : isAura ? 'aura' : 'timed',
        castPathCheatDeath,
    };
}

// Classify ONE actor's cast buff/debuff abilities into timed/aura/accumulating statuses
// and register them under the correct status-engine recipients. Returns the timed-by-slot
// lists (applied when that caster's slot fires).
//
// Classification (spec): accumulating (stackTrigger && isStackable) → accumulating maps,
// effect inclusion aura-gated; aura (recurring/undefined duration) → per-round effect gate;
// timed (finite duration) → gated at application. A finite-duration passive buff is timed (NOT
// an aura): it is a one-time combat-start window ("gains X for N turns"), seeded once in the
// round-1 loop and then decrementing on the owner's normal timed lifecycle.
//
// TARGET ROUTING: the binary side computation becomes recipient routing —
//   enemy/all-enemies → 'enemy' side (recipients ignored, enemy maps are singular);
//   self              → recipients [casterId] (the owner only);
//   ally/all-allies   → recipients = ALL player ids (`playerIds`, a FIXED source order
//                       [focusActorId, ...team ids in input order] — independent of which
//                       actor cast, so application order is deterministic).
// `casterId` (== this caster's ownerId) is stamped on every status so its gate evaluates
// against the caster's ctx even when the status lives on another recipient.
//
// AURA/ACCUMULATING fan-out: the engine fans these out by calling
// statusEngine.registerAbilityStatuses(...) ONCE PER RECIPIENT (keeping the statusEngine API
// stable). Each recipient gets its own per-owner aura/accum store entry carrying the same
// casterId. Timed statuses are NOT registered here — they apply lazily per recipient via
// applyTimedAbilityStatus at the firing site (playerTurn loops `status.recipients`).
//
// Per-caster cadence for ACCUMULATING statuses landed in #436: a share ticks on its GRANTER's
// casts, on whatever recipient's store it lives, and two granters of one buff on one recipient
// both accrue instead of the later registration replacing the earlier.
function registerActorAbilityStatuses(
    castSkills: ShipSkills,
    statusEngine: ReturnType<typeof createStatusEngine>,
    ownerId: string,
    // Same-side ally-recipient order for `ally`/`all-allies` cast buffs: player ids for player
    // actors, enemy attacker ids for enemy actors. Named `playerIds` historically; for enemy
    // actors the engine passes the enemy team's ids so cross-enemy buffs land on the enemy side.
    playerIds: string[],
    // Heal target id (healing mode) — the recipient a single-`ally`/`lowest-hp-ally`
    // Cheat-Death-family firing-slot grant narrows to (an authored-kit shape). Absent (DPS mode / no heal
    // target): the `'ally'` carve-out falls back to [ownerId], but the `'lowest-hp-ally'`
    // carve-out falls back to [] — the owner is the one answer that selector forbids (see the
    // fence's own comment at the recipients computation below). Irrelevant for every
    // non-carve-out status.
    healTargetId?: string,
    // #363: actor id → faction, for `factionFilter`'d ally scopes — consulted by the
    // aura/accumulating registration fan-out below. Optional: `narrowByFaction` treats an absent
    // reader the same as an absent filter, so a caller that supplies none keeps the un-narrowed
    // behaviour.
    factionOf?: (id: string) => FactionName | undefined,
    // Board-adjacency resolver over the owner's OWN side, for narrowing an `adjacent-allies`
    // AURA/ACCUMULATING fan-out. Those stores are registered here, at actor construction, and
    // never revisited, so unlike the timed statuses (which carry `allyScope` and are narrowed
    // against the live roster at application time) they have to be narrowed now. Optional: an
    // absent resolver leaves the roster-wide list unnarrowed, which is what every fixture that
    // omits it wants — the same contract `factionOf` above runs on.
    adjacentAllyIdsFor?: (ownerId: string) => string[]
): {
    timedSelfBySlot: Extract<RegisteredAbilityStatus, { kind: 'timed' }>[];
    timedEnemyBySlot: Extract<RegisteredAbilityStatus, { kind: 'timed' }>[];
} {
    // Aura/accumulating statuses to register, grouped per RECIPIENT owner id (the engine fans
    // them out with one registerAbilityStatuses call per recipient). Timed statuses are applied
    // lazily and tracked via timedSelfBySlot/timedEnemyBySlot — they carry recipients on the
    // status object for the per-recipient application loop in playerTurn.
    const byRecipient = new Map<string, RegisteredAbilityStatus[]>();
    const pushFor = (rid: string, status: RegisteredAbilityStatus) => {
        let list = byRecipient.get(rid);
        if (!list) {
            list = [];
            byRecipient.set(rid, list);
        }
        list.push(status);
    };
    const timedSelfBySlot: Extract<RegisteredAbilityStatus, { kind: 'timed' }>[] = [];
    const timedEnemyBySlot: Extract<RegisteredAbilityStatus, { kind: 'timed' }>[] = [];
    for (const slot of castSkills.slots) {
        // Intra-cast clause order: within ONE firing slot, a clause resolves after the clauses
        // before it, so a debuff or buff whose clause follows a damage-dealing clause is not yet
        // in the store while that cast's damage resolves ("deals X% damage AND inflicts Defense
        // Down", "deals 300% damage. After targeting a defender, gains Crit Power Up II").
        // `slot.abilities` IS clause order — buildShipAbilities sorts each slot by text position.
        // Only the two FIRING slots cast; a passive row has no damage clause to order against
        // (its statuses are seeded, or ride the cast's hits — `perHit` below), so the tracker
        // stays false there.
        const isFiringSlot = slot.slot === 'active' || slot.slot === 'charged';
        let sawDamageClause = false;
        /** The firing slot's DoT clauses written so far — see `afterDotClauseIds`. */
        const dotClauseIds: string[] = [];
        /** Index of the firing slot's last enemy infliction (a debuff or DoT on the enemy side) —
         *  see `beforeInflictClause`. -1 when it inflicts nothing. */
        const lastInflictIdx = isFiringSlot
            ? slot.abilities.reduce(
                  (last, a, i) =>
                      (a.config.type === 'dot' || a.config.type === 'debuff') &&
                      isEnemyTarget(a.target)
                          ? i
                          : last,
                  -1
              )
            : -1;
        for (const [abilityIdx, ability] of slot.abilities.entries()) {
            const cfg = ability.config;
            if (isFiringSlot && isDamageClause(ability)) sawDamageClause = true;
            if (isFiringSlot && cfg.type === 'dot') dotClauseIds.push(ability.id);
            if (cfg.type !== 'buff' && cfg.type !== 'debuff') continue;
            // #399: the store side comes from the ONE classifier (abilityTargetSide.ts), not a
            // local list. The list this replaced omitted the three selector targets, so a
            // buff/debuff with `target: 'enemy-highest-attack'` and a NON-live trigger was
            // misregistered on the CASTER's self store — invisible to every enemy-store reader.
            // Measured in `selectorTargetStoreSide.test.ts`; corpus-unreachable today (every
            // shipped selector-targeted infliction carries a LIVE trigger and is partitioned to
            // the reactive path before this loop), which is why nothing observable moves.
            //
            // #403 CLOSED the recipient axis for DEBUFF-typed clauses: `resolveDebuffRecipientIds`
            // (debuffRecipients.ts) now resolves the three selector targets through engine
            // `buildTurnArgs`'s `selectorEnemyIdFor` delegate, so a selector-targeted debuff lands
            // on the resolved highest-attack/most-buffed/fastest enemy instead of the cast anchor.
            // Residual, measured in `selectorTargetStoreSide.test.ts`'s RESIDUAL arm: a BUFF-typed
            // config aimed at an enemy matches no ability in playerTurn's `matchingAbility` lookup
            // (which filters `type === 'debuff'`), so THAT half still lands on the anchor. #407
            // closed it at the AUTHORING boundary instead of here (ruling R4) — the editor no
            // longer offers an enemy target to a buff-typed ability — and left this engine path
            // deliberately unchanged for the hand-edited-saved-data case. See the comment there.
            const side: 'self' | 'enemy' = isEnemyTarget(ability.target) ? 'enemy' : 'self';
            // Hit count ("Barrier for 1 hit"), captured as the VALUE rather than a flag so the
            // timed literal below can thread it without re-narrowing `cfg` back to the buff arm.
            // Only a buff config carries it — `hits` does not exist on the debuff arm.
            const hitCount = cfg.type === 'buff' ? cfg.hits : undefined;
            const hitCounted = hitCount !== undefined;
            // A hit-counted grant must never resolve to the ENEMY side either — `consumeStatusHit`
            // (statusEngine.ts) only spends from the per-actor SELF timed map (getSelfMap); the
            // enemy timed map is a completely separate store it never reads. `side` above is
            // 'enemy' for SEVEN targets now (#399 added the three selectors to the four pre-
            // existing enemy targets: 'enemy', 'all-enemies', and the two enemy-adjacency DEBUFF
            // scopes Vindicator/Asphyxiator) — but a hit-counted grant only ever exists on a
            // `buff`-typed config (`hits` is a buff-config field; see its declaration in
            // types/abilities.ts), and every corpus BUFF carrying `hits` is self-targeted ("for N
            // hit(s)": Malvex/Panon/Quixilver/Sansi Barrier). The ability editor cannot produce the
            // combination either — `AbilityCard.tsx`'s buff/debuff editor exposes no `hits` control
            // at all, and does not offer the three selector targets. So the throw below is
            // corpus-unreachable regardless of which/how-many targets classify as 'enemy', same
            // footing as the accumulating/aura guards just below and the persistent store's throw
            // in statusEngine.ts's applyTimedAbilityStatus. Thrown loudly here rather than left to
            // silently land a permanent, unspendable grant on the enemy side if a future parser or
            // editor change ever produces one.
            if (hitCounted && side === 'enemy') {
                throw new Error(
                    `registerActorAbilityStatuses: hit-counted buff '${cfg.buffName}' resolved to ` +
                        `the ENEMY side (ability.target '${ability.target}') — the enemy timed map ` +
                        `is unreachable by consumeStatusHit. Route it through the self side or extend ` +
                        `consumeStatusHit first.`
                );
            }
            // A hit-counted grant is never accumulating and never an aura — BOTH stores are
            // unreachable by `consumeStatusHit`, which only spends from the per-actor TIMED map.
            // Landing a hit-counted grant in either one would make it permanent and unspendable
            // (the known one-shot-in-an-unreachable-channel defect class). No corpus config
            // combines `hits` with `stackTrigger + isStackable` today; if one ever does, the hit
            // lifecycle wins and the stack accrual is what gets dropped, loudly here rather than
            // silently at the spend site.
            const classified = classifyCastStatus(slot.slot, cfg);
            const accumulating = classified.kind === 'accumulating';
            // Cheat-Death-family grants from a FIRING slot (Hermes/Hayyan charged skills) are
            // cast-path persistent grants, NOT always-on auras: they apply when the slot fires
            // (per-slot timed loop in playerTurn, gated by conditionsMet at cast time and by any
            // per-recipient `recipientFilter`) and never expire (duration Infinity; the intercept
            // consumes them via cheatDeathConsumed). Scoped to CHEAT_DEATH_BUFFS — other
            // firing-slot recurring buffs (Panon, Sansi, Sentinel, Oleander…) keep the aura model
            // (documented in coverage §5).
            const castPathCheatDeath = classified.castPathCheatDeath;
            // Player-side recipients (self vs ally/all-allies). Enemy-side statuses ignore this
            // (recipients are only consulted on the self side). Self → caster only; ally/all-allies
            // → every player actor (fixed source order). `playerIds` already includes the caster.
            // CARVE-OUT (castPathCheatDeath only): a single-`ally` grant narrows to the heal target,
            // fallback [ownerId] when no heal target; `all-allies` keeps every player (Hayyan, and
            // Hermes, whose per-recipient HP test rides `recipientFilter`). The global ally →
            // all-players rule for every OTHER cast-path buff is UNCHANGED.
            //
            // `'lowest-hp-ally'` joins BOTH ally arms. On the CARVE-OUT arm the match is
            // purely DEFENSIVE: the parser cannot produce a `'lowest-hp-ally'` Cheat Death (no
            // firing-slot Cheat Death text names an ally selector), and `castPathCheatDeath` is
            // keyed on the BUFF NAME, so nothing else can reach this arm with the variant either.
            // The match exists so the two single-ally flavours cannot diverge if a kit lands here.
            //
            // NO OWNER FALLBACK FOR THE SELECTOR. The `'ally'` flavour names the heal ANCHOR, and
            // `[ownerId]` is a sane stand-in for it when there is no anchor (DPS mode —
            // `healTargetId` is optional). The selector flavour names "the OTHER ally", so the
            // owner is the one answer it forbids: with no anchor to narrow to it resolves to
            // NOBODY, matching every other ally-scoped resolution site (`undefined` → empty
            // recipient list). An un-fenced `healTargetId ?? ownerId` here would be exactly the
            // self-grant this fence exists to prevent.
            //
            // KNOWN APPROXIMATION on the non-carve-out arm: this function runs at actor
            // CONSTRUCTION, before any HP has moved and before `healingCtx` exists, so there is no
            // live-HP view here to resolve the selector against — and the statuses it registers
            // (auras / accumulating / timed-recipient lists) outlive any single instant anyway, so
            // a setup-time snapshot would be a wrong answer dressed as a precise one. The variant
            // therefore inherits plain `'ally'`'s roster-wide fan-out, which over-applies exactly
            // as plain `'ally'` already does. What matters is that it must NOT fall through to the
            // trailing `[ownerId]`: a self-only grant is the one answer "the OTHER ally" forbids,
            // and that is what an un-armed variant would have got here.
            const rosterRecipients: string[] =
                side === 'enemy'
                    ? [] // enemy-side statuses have no player recipients; the timed-enemy application path never reads recipients
                    : castPathCheatDeath &&
                        (ability.target === 'ally' || ability.target === 'lowest-hp-ally')
                      ? healTargetId !== undefined
                          ? [healTargetId]
                          : ability.target === 'lowest-hp-ally'
                            ? [] // selector + no anchor → nobody; NEVER the owner (see above)
                            : [ownerId]
                      : ability.target === 'ally' ||
                          ability.target === 'all-allies' ||
                          ability.target === 'lowest-hp-ally' ||
                          // 'adjacent-allies' starts from the SAME whole-side roster and is then
                          // narrowed to board neighbours just below. It must NOT fall through to
                          // the `[ownerId]` arm, which would turn an adjacent grant into a
                          // self-grant — Centurion's charged Core Charge I would bank its 2
                          // stacks on Centurion, not hand them to his neighbours.
                          ability.target === 'adjacent-allies'
                        ? playerIds
                        : [ownerId];
            // Board-adjacency narrowing, applied to the roster-wide list above. Done HERE, once,
            // so it reaches every consumer of `recipients`: the aura/accumulating fan-out below,
            // the `timedSelfBySlot` array playerTurn's cast loop applies, AND the passive-slot
            // combat-start seed (`seedPassiveTimedStatuses`), which reads `status.recipients`
            // directly and has no other narrowing hook. `adjacentAllyIds` excludes the owner,
            // which is correct: "all adjacent allies" never includes the unit granting it.
            //
            // This resolver is a CONSTRUCTION-TIME snapshot of static board positions — it cannot
            // know who dies later. Timed statuses additionally carry `allyScope` and re-narrow
            // against the LIVE roster when they are applied (playerTurn), which drops a neighbour
            // destroyed since; intersecting twice is idempotent. Aura/accumulating stores have no
            // such second chance, but a standing store on a destroyed actor is inert anyway.
            const recipients: string[] =
                rosterRecipients.length > 0 &&
                ability.target === 'adjacent-allies' &&
                adjacentAllyIdsFor !== undefined
                    ? ((allowed) => rosterRecipients.filter((id) => allowed.has(id)))(
                          new Set(adjacentAllyIdsFor(ownerId))
                      )
                    : rosterRecipients;
            // A hit-counted grant is never an aura: an aura is re-evaluated per round against
            // its gate and has no consumable charge, so a durationless "Barrier for 1 hit" would
            // otherwise be permanent for as long as its gate held. (`hitCounted` is computed with
            // `accumulating` above — the other classification it has to lose to.)
            const isAura = classified.kind === 'aura';
            const payload: AbilityStatusPayload = {
                buffName: cfg.buffName,
                stacks: cfg.stacks,
                parsedEffects: cfg.parsedEffects,
                ...(cfg.type === 'debuff' ? { application: cfg.application } : {}),
                // Threads the config's isStackable flag through so the aura branch of
                // activeAbilityStatuses can tell a genuinely-stackable one-shot grant (Meatshield's
                // Protection) apart from the structural stacks:1 default every non-stackable buff
                // carries — only the former should surface a reported stack count.
                ...(cfg.isStackable ? { isStackable: true } : {}),
            };
            // `as const` keeps the literal types (side, sourceSlot) so the spread into
            // a union variant below doesn't widen them — runtime object is unchanged.
            // casterId/recipients carry the ally-routing decision on the status.
            const base = {
                payload,
                side,
                sourceSlot: slot.slot,
                conditions: liveGateConditions(ability.conditions),
                casterId: ownerId,
                recipients,
                // Provenance for the turn-block suppression — see `Ability.source`. Attached only
                // when the ability carries it, so a ship-skill status omits the key entirely.
                ...(ability.source ? { source: ability.source } : {}),
                ...(ability.equipmentEffectId !== undefined
                    ? { equipmentEffectId: ability.equipmentEffectId }
                    : {}),
                // #363 (Fuying): carry the recipient FACTION scope onto the status. `recipients`
                // above is the roster-wide ally fan-out; the faction intersection happens at
                // APPLICATION time in playerTurn (where the actor→faction map is in scope), not
                // here — this function runs at actor construction. Attached only when the ability
                // carries one; every other ship's status object omits the key entirely.
                ...(ability.factionFilter ? { factionFilter: ability.factionFilter } : {}),
                // Recipient STATE filter (held status / HP), narrowed at application time for the
                // same reason as factionFilter: it is a per-recipient LIVE reading. Attached only
                // when the ability carries one.
                ...(ability.recipientFilter ? { recipientFilter: ability.recipientFilter } : {}),
                // Board-adjacency scope, same shape and same reason as factionFilter above: the
                // roster-wide `recipients` is narrowed to LIVING board-neighbours at application
                // time, which is the only place a live roster exists. Attached only for
                // 'adjacent-allies'; every other status object omits the key entirely.
                ...(side === 'self' && ability.target === 'adjacent-allies'
                    ? { allyScope: 'adjacent-allies' as const }
                    : {}),
                // #531: mark the enemy-side statuses whose target covers the whole opposing board.
                // The aura/accumulating registration below has no victim id to key by (it runs at
                // actor construction, before any cast), so it writes into the singular
                // DEFAULT_ENEMY_TARGET bucket; statusEngine folds that bucket into a per-victim
                // read only for entries carrying this flag. Attached only when it is 'all'; every
                // other status object omits the key entirely (same rule as factionFilter).
                ...(side === 'enemy' && isAllEnemiesTarget(ability.target)
                    ? { enemyScope: 'all' as const }
                    : {}),
            } as const;
            let status: RegisteredAbilityStatus;
            if (accumulating) {
                // accumulating: stackTrigger is required and non-optional on this variant.
                status = {
                    ...base,
                    kind: 'accumulating',
                    stackTrigger: cfg.stackTrigger!,
                    maxStacks: cfg.maxStacks,
                };
            } else if (isAura) {
                // NOTE: persistent-stacking names (PERSISTENT_STACKING_BUFFS) should never
                // reach the aura arm with current data — their cast applications either carry
                // a stackTrigger (accumulating, climbs + caps there) or a reactive trigger
                // (partitioned out before this loop; the executor routes them to the
                // persistent map). If one ever lands here it would become a per-round
                // re-rolled aura and silently lose persistence — see persistentStackingBuffs.ts.
                status = { ...base, kind: 'aura' };
            } else {
                // timed: NOT accumulating, NOT aura. cfg.duration is a number here except for the
                // non-aura shapes `classifyCastStatus` lets through without one (Cheat-Death
                // family, hit-counted, one-shot persistent), each resolved below. A finite-duration
                // passive buff lands here too (seeded at combat start by the round-1 loop).
                // Cheat-Death-family firing-slot grants take Infinity (never decrements to 0:
                // Infinity − 1 === Infinity; expiry compares <= 0) → persists like Cheat Death;
                // clearRemovable on the intercept still wipes it (it's consumed anyway).
                status = {
                    ...base,
                    kind: 'timed',
                    duration: castPathCheatDeath
                        ? Infinity
                        : typeof cfg.duration !== 'number'
                          ? // No stated turn window, which reaches this arm only for a hit-counted
                            // grant (expires on the hit count alone) or a one-shot persistent name
                            // (the persistent store ignores duration — see `classifyCastStatus`).
                            // Same non-expiring-but-removable shape as TOXIC_OVERFLOW_DURATION.
                            Infinity
                          : cfg.duration,
                    ...(hitCount !== undefined ? { hits: hitCount } : {}),
                    // Clause-order stamp, both sides: a debuff written after the damage clause
                    // misses that cast's hit, and so does a self/ally buff ("deals 300% damage.
                    // After targeting a defender, gains Crit Power Up II"). Consumed by
                    // playerTurn's timed-enemy and timed-self application loops.
                    ...(sawDamageClause ? { afterDamageClause: true } : {}),
                    ...(isFiringSlot &&
                    side === 'self' &&
                    !ability.recipientFilter &&
                    landsAfterSupportClauses(slot.abilities, ability)
                        ? { afterSupportClause: true as const }
                        : {}),
                    // The same slot's DoT clauses written before this one — what its debuff-count
                    // gate reads as already inflicted (owner ruling R29, Crocus).
                    ...(dotClauseIds.length > 0 ? { afterDotClauseIds: [...dotClauseIds] } : {}),
                    // A self/ally buff written before an enemy infliction of the same firing slot
                    // is held when that infliction rolls (Rys's "gains Hacking Up III …, and
                    // inflicts Speed Down II").
                    ...(side === 'self' && abilityIdx < lastInflictIdx
                        ? { beforeInflictClause: true as const }
                        : {}),
                    // A passive status riding each hit of the owner's cast (see
                    // `isPassivePerHitStatus`) reacts to the damage, so it lands after it.
                    ...(isPassivePerHitStatus({
                        sourceSlot: slot.slot,
                        side,
                        trigger: ability.trigger,
                        conditions: ability.conditions,
                    })
                        ? { perHit: true as const, afterDamageClause: true }
                        : {}),
                };
                (side === 'self' ? timedSelfBySlot : timedEnemyBySlot).push(status);
            }
            // Enemy-side statuses register once (singular enemy maps); self-side aura/accum fan
            // out to every recipient store. Timed statuses are applied lazily (per recipient) at
            // the firing site, so we only group the NON-timed statuses for registration here —
            // but enemy timed statuses also flow through registerAbilityStatuses as before (it
            // ignores timed — they apply via applyTimedAbilityStatus). Keep the historical
            // behaviour by registering every status under each recipient (registerAbilityStatuses
            // only stores aura/accumulating internally; timed are no-ops there).
            if (side === 'enemy') {
                // Enemy side: single registration (recipientId irrelevant — enemy maps singular).
                // No faction narrowing here — an enemy-side status is a debuff on the OPPOSING
                // side, not an ally-scoped grant, so `factionFilter` (which only ever appears on
                // an ally-targeted buff) has nothing to intersect against on this branch.
                pushFor('enemy', status);
            } else {
                // `recipients` is the locally-computed list (always defined) — use it directly
                // rather than status.recipients (typed optional through the union).
                // #363: narrow to `ability.factionFilter` — the same semantics playerTurn.ts's
                // cast-path loop applies, intersecting AFTER the roster-wide fan-out computed
                // above. This affects the aura/accumulating stores this function actually
                // populates; the parallel `timedSelfBySlot` array built above still carries the
                // same `recipients` on the status object — its own consumers (playerTurn's cast
                // loop, seedPassiveTimedStatuses) apply the faction narrowing themselves at their
                // own application time. Board adjacency, unlike faction, is already folded into
                // `recipients` at its computation site above, so every consumer inherits it
                // without repeating it.
                for (const rid of narrowByFaction(recipients, ability.factionFilter, factionOf))
                    pushFor(rid, status);
            }
        }
    }
    // Fan out: one registerAbilityStatuses call per recipient owner (statusEngine API stable).
    // Enemy-side statuses were grouped under the sentinel key 'enemy'; their ownerId argument is
    // irrelevant (registerAbilityStatuses routes enemy-side statuses to the singular enemy maps).
    for (const [rid, statuses] of byRecipient) {
        statusEngine.registerAbilityStatuses(statuses, rid === 'enemy' ? ownerId : rid);
    }
    return { timedSelfBySlot, timedEnemyBySlot };
}

// ─────────────────────────────────────────────────────────────────────────────
// Combat-start seeding for PASSIVE-sourced finite (timed) self-statuses.
//
// The passive slot never fires as an action, so these would otherwise never apply; they
// are a one-time window from combat start ("gains X for N turns"), NOT a per-turn refresh.
// Apply once at round start, then the normal timed lifecycle (timedAbilityStatuses fold +
// decrementPlayer + clearRemovable) expires them and wipes them on death. Gated by
// conditionsMet for parity with the cast path (executeIntent).
function seedPassiveTimedStatuses(
    runtimes: PlayerActorRuntime[],
    statusEngine: ReturnType<typeof createStatusEngine>,
    bus: CombatEventBus,
    enemyType: EnemyBaseClass | undefined,
    round: number,
    // #363: actor id → faction, for `factionFilter`'d ally scopes (Fuying-shaped passive-slot
    // grant). Optional so test fixtures that omit it get the pre-#363 unnarrowed behaviour
    // (`narrowByFaction` treats an absent filter as absent regardless of this reader).
    factionOf?: (id: string) => FactionName | undefined
): void {
    for (const rt of runtimes) {
        const seedCtx = buildActorConditionContext(statusEngine, rt.actor.id, {
            ownerIsEnemySide: rt.actor.side === 'enemy',
            corrosionStacks: 0,
            infernoStacks: 0,
            bombStacks: 0,
            enemyHpPct: 100,
            enemyType, // `enemy-type` survives liveGateConditions, so omitting it would
            // wrongly skip an enemy-class-gated passive buff.
        });
        for (const status of rt.timedSelfBySlot) {
            if (status.sourceSlot !== 'passive') continue;
            // Applied by the owner's casts instead — see `RegisteredAbilityStatus.perHit`.
            if (status.perHit) continue;
            if (!conditionsMet(status.conditions, seedCtx)) continue;
            // recipients is populated by registerActorAbilityStatuses for every timed-by-slot
            // status; the [rt.actor.id] fallback only guards test fixtures that omit it.
            // #363: narrow to the status's own recipient FACTION scope — the same intersection
            // playerTurn.ts's cast-path loop applies, here for a passive-slot grant seeded at
            // combat start instead of a firing cast.
            for (const rid of narrowByFaction(
                status.recipients ?? [rt.actor.id],
                status.factionFilter,
                factionOf
            )) {
                // Barrier Recharging: same gate as the cast-path loop (playerTurn.ts) and the
                // reactive path (triggers.ts), for symmetry. Corpus-unreachable today — no
                // passive-slot grant currently applies Barrier Recharging before this seed runs
                // (Panon/Quixilver/Last Stand all grant it reactively, never as a round-1
                // passive seed) — but a future passive-slot Barrier/Barrier-Recharging grant
                // must not become the fifth silently-bypassed lockout channel.
                if (
                    (BARRIER_BUFFS.has(status.payload.buffName) ||
                        status.payload.buffName === BARRIER_RECHARGING) &&
                    holdsBarrierRecharging(statusEngine, rid)
                ) {
                    continue;
                }
                // #590 R1 buff side: see `status-outclassed-log`. Read before the write below.
                const heldEffect = statusEngine.outclassingStatusName(
                    'self',
                    status.payload.buffName,
                    rid
                );
                statusEngine.applyTimedAbilityStatus(round, status, rid);
                if (heldEffect !== undefined) {
                    bus.emit({
                        type: 'status-outclassed-log',
                        sourceId: status.casterId ?? rt.actor.id,
                        targetId: rid,
                        round,
                        effect: status.payload.buffName,
                        heldEffect,
                        side: 'buff',
                    });
                    continue;
                }
                bus.emit({
                    type: 'buff-applied',
                    actorId: rid,
                    granterId: status.casterId ?? rt.actor.id,
                    round,
                    buffName: status.payload.buffName,
                    duration: status.duration,
                    grantKey: `seed:${round}:${rt.actor.id}:${status.sourceSlot}`,
                });
            }
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Combat-start seeding for PASSIVE-sourced PRE-COMBAT shields.
//
// "At the start of combat, this Unit gains a Shield equal to N% of its Max HP" (Crucialis,
// FrontLine) — the parser tags these `type:'shield', trigger:'pre-combat'`. The cast path
// (runPlayerTurn's heal/shield loop) SKIPS pre-combat abilities, and this seam applies them
// exactly ONCE, before any round-1 turn — the same sequence point as
// seedPassiveTimedStatuses. Semantics mirror the squad-leader
// `startingShieldPctOfHp` seeding in createActor: silent (no shield-applied emission, no
// `granted` credit — a pre-fight pool, not a cast), basis = the actor's BASE max HP (post
// pre-fight stat passes; no round buffs exist yet), pool capped at max HP (locked H rule).
// Team-symmetric by construction: the engine calls this for both runtime collections.
// Conditions are ignored — every corpus clause is unconditional (verified ship-skills.csv);
// a future conditional pre-combat shield must add gating here.
function seedPreCombatShields(runtimes: PlayerActorRuntime[]): void {
    for (const rt of runtimes) {
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const ability of slot.abilities) {
                if (ability.trigger !== 'pre-combat') continue;
                const cfg = ability.config;
                if (cfg.type !== 'shield' || cfg.basis !== 'hp') continue;
                const maxHp = rt.actor.stats.hp;
                rt.actor.shieldPool = Math.min(
                    rt.actor.shieldPool + maxHp * (cfg.pct / 100),
                    maxHp
                );
            }
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Enemy PlayerActorRuntime builder
//
// Constructs a FULL PlayerActorRuntime for a healing-mode enemy attacker, mirroring
// the walked-team construction. The enemy walks runPlayerTurn bound to the heal target:
// its damage drains into the target, self-buffs land in its own owner
// store, debuffs/DoTs on the target's per-target store.
//
// Design decisions:
//   manual enemy:  A flat-card enemy (no shipSkills) gets a synthesized single-slot basic
//                  attack (100% multiplier, 1 hit, crit-eligible) so a skill-less enemy
//                  still attacks.
//   defence/hp:    The enemy's own stats, defaulting to 0 when the caller supplies none.
//                  `dpsSimulator` and `battleSimulator` both pass real values.
//   affinity:      The adapter's pre-resolved matchup (`affinityDamageModifier` /
//                  `affinityCritCap` / `affinityCritPenalty`); absent → neutral defaults
//                  (modifier 0, cap 100, penalty 0, no disadvantage).
//   selfBuffLookup / scheduledSelfBuffsBySource: Empty maps (walked-style: payload effects
//                  are self-contained).
//   enemyDebuffLookup: The engine's global map (same as walked-team actors).
//   status registration: registerActorAbilityStatuses registers any buff/debuff abilities
//                  the enemy's kit carries (no-op for damage-only shipSkills).
// ─────────────────────────────────────────────────────────────────────────────

/** Input shape for buildEnemyPlayerActorRuntime. Mirrors CombatEngineInput['enemyAttackers'][number]. */
export interface EnemyActorInput {
    id: string;
    stats: {
        attack: number;
        crit: number;
        critDamage: number;
        speed: number;
        defence?: number;
        hp?: number;
        /** Base hacking. Optional — flows onto the enemy CombatActor's stats.hacking
         *  (base for effectiveStatsOf.hacking, and the attacker term of
         *  `liveDebuffLandingChance`, which defaults a missing base to 200). */
        hacking?: number;
        /** Base security. Optional — flows onto the enemy CombatActor's stats.security
         *  (base for effectiveStatsOf.security, and the defender term of
         *  `liveDebuffLandingChance`, which defaults a missing base to 100). */
        security?: number;
        /** Defence penetration %. Optional — undefined treated as 0. Flows onto the enemy
         *  CombatActor's stats and runtime exactly as the player walk's does. */
        defensePenetration?: number;
        /** Shield penetration. Optional — flows onto the enemy CombatActor's
         *  stats.shieldPenetration, which `attackerShieldPenOf` resolves into the
         *  `shieldPenetrationPct` that reaches `shieldAbsorb` as `penPct`. */
        shieldPenetration?: number;
        /** Heal-modifier %. Folded into this enemy's own heal casts as
         *  `(1 + healModifier/100)`, team-symmetric with the player focus/walk paths. Optional —
         *  undefined treated as 0. */
        healModifier?: number;
    };
    chargeCount: number;
    startCharged: boolean;
    shipSkills?: ShipSkills;
    /** Pre-resolved affinity damage modifier (from computeAffinityModifiers). Default 0 (neutral). */
    affinityDamageModifier?: number;
    /** Pre-resolved crit cap (from computeAffinityModifiers). Default 100 (neutral). */
    affinityCritCap?: number;
    /** Pre-resolved crit penalty (from computeAffinityModifiers). Default 0 (neutral). */
    affinityCritPenalty?: number;
    /** Board position of this enemy. Consumed by isPositional/resolvePositionalTarget at the
     *  enemy-turn positional target-selection and footprint-apply sites. */
    position?: Position;
    /** Every board cell this actor occupies, anchor first (a multi-hex bounty boss). Absent →
     *  `position` only. */
    footprint?: readonly Position[];
    /** A bounty boss: its destruction defeats its whole side. */
    isBoss?: boolean;
    /** The ship this actor fields (`CombatActor.shipId`). */
    shipId?: string;
    /** Attacker ignores Taunt / Provoke forced targeting (`CombatActor.ignoresTaunt`). */
    ignoresTaunt?: boolean;
    ignoresProvoke?: boolean;
    /** Ship-wide stealth-targeting bypass. */
    ignoresStealth?: boolean;
    /** Attacker's direct hits do NOT break Stasis (Akula / Tygr). Gated at the break-mark
     *  site (§4.5 Akula exception). Optional — undefined treated as false. */
    doesntBreakStasis?: boolean;
    /** Conditional form of the flag above (Zenith). See CombatActor.stasisBreakExemptWhen. */
    stasisBreakExemptWhen?: Condition[];
    /** Attacker is immune to charge loss effects (Lev). Enemy-sourced charge removal is a
     *  no-op against actors with this flag set. Optional — undefined = false. */
    chargeLossImmune?: boolean;
    /** Pre-parsed targeting preference for this enemy. Consumed by the enemy-turn positional
     *  target selection AND the positional apply at the enemy damage site (threaded via
     *  enemyTargetById). */
    target?: ParsedTarget;
    /** Pre-parsed positional pattern for this enemy. Consumed by the positional apply at the
     *  enemy damage site (origin/covered footprint expansion; threaded via enemyPatternById). */
    pattern?: ParsedPattern;
    /** Pre-parsed charged-skill pattern when it differs from active; falls back to `pattern`. */
    chargedPattern?: ParsedPattern;
    /** Pre-parsed charged-skill TARGET selection when it differs from active; falls
     *  back to `target`. Drives BOTH the damage footprint anchor AND target-selection on a
     *  charge-firing turn (mirrors `chargedPattern`'s contract). */
    chargedTarget?: ParsedTarget;
    /** RAW affinity of this enemy attacker — the SAME affinity the adapter fed to
     *  computeAffinityModifiers to produce `affinityDamageModifier` above. Threaded onto the
     *  runtime's attackerAffinity (consumed by the positional apply path via
     *  positionalScalars.attackerAffinity → victimHitDamage's per-victim matchup recompute) +
     *  the CombatActor.affinity (consumed wherever a victim's own affinity is read). Absent →
     *  neutral default ('antimatter') downstream. */
    affinity?: AffinityName;
    /** Pre-fight combat-modifier baseline — squad-leader modifier
     *  channels for this enemy attacker. Absent → all folds inert. */
    preFight?: PreFightCombatModifiers;
    /** This enemy attacker's ship role (Ship.type), for role-filtered classification —
     *  today only Meatshield's defense-substitution "non-defender ally" gate (roleByActorId,
     *  matchesRoleCategory(..., ['DEFENDER'])). Mirrors TeamActorInput.role's contract: absent →
     *  the substitution gate treats an unknown role as dormant (no substitution) rather than
     *  assuming non-defender — consistent with Graphite's role-filtered reaction also staying
     *  dormant on an unknown role (matchesRoleCategory(undefined, ...) is always false). */
    role?: ShipTypeName;
    /** This enemy attacker's ship name, for the live `ally-on-team` roster check
     *  (Isha/Nayra reciprocal Override gate). Absent → not added to the name map → the gate
     *  falls back to assume-met. */
    name?: string;
    /** #363: this enemy attacker's faction, for `factionFilter`'d ally scopes (factionByActorId).
     *  Mirrors `role`'s contract: absent → unknown faction → never matches a filter
     *  (conservative), so an enemy-side Fuying's Tianchen grant reaches only the enemy allies
     *  whose faction the caller supplied. */
    faction?: FactionName;
}

/** Build a full PlayerActorRuntime for a healing-mode enemy attacker.
 *  Exported for unit-testing; called inside runCombat. The enemy-dispatch branch
 *  walks runPlayerTurn with this runtime, bound to the heal target. */
export function buildEnemyPlayerActorRuntime(
    e: EnemyActorInput,
    ctx: {
        statusEngine: StatusEngine;
        // Enemy-team recipient order (mirror of playerIds for player actors): the enemy ATTACKER
        // ids in input order. An enemy supporter's `ally`/`all-allies` cast buffs route to THIS
        // list so they land on the enemy team (raising other enemies' damage to the tank) instead
        // of leaking onto the player team.
        enemyIds: string[];
        enemyDebuffLookup: Map<string, SelectedGameBuff[]>;
        /** #363: actor id → faction (side-agnostic by key — the same map runCombat threads to
         *  the player-side registration calls), for this enemy's `factionFilter`'d ally scopes. */
        factionOf?: (id: string) => FactionName | undefined;
        /** Board-adjacency resolver over the ENEMY side — the mirror of the one runCombat
         *  threads to the player-side registration calls, so an enemy-side Centurion's
         *  aura/accumulating `adjacent-allies` grant narrows to ITS neighbours. Absent → no
         *  narrowing (the pre-existing behaviour every fixture that omits it expects). */
        adjacentAllyIdsFor?: (ownerId: string) => string[];
    }
): PlayerActorRuntime {
    const { statusEngine, enemyIds, enemyDebuffLookup, factionOf, adjacentAllyIdsFor } = ctx;

    // Manual flat-card enemy (no shipSkills): synthesize a single basic-attack active slot
    // (100% multiplier, 1 hit, crit-eligible) so a skill-less enemy still attacks on its turn.
    // A ship-backed enemy uses its real shipSkills. The synthesized ability is
    // on-cast/target-enemy → survives reactive partition.
    const sourceSkills: ShipSkills = e.shipSkills ?? {
        slots: [
            {
                slot: 'active',
                abilities: [
                    {
                        id: `${e.id}-basic`,
                        type: 'damage',
                        target: 'enemy',
                        trigger: 'on-cast',
                        conditions: [],
                        config: { type: 'damage', multiplier: 100, hits: 1 },
                    },
                ],
            },
        ],
    };

    // Partition reactive abilities out of castSkills (mirrors walked-team pattern).
    // Damage abilities are never reactive, so the synthesized basic stays in castSkills; a
    // ship-backed enemy's reactive abilities (if any) partition out as for a walked team actor.
    const { castSkills, reactiveAbilities } = partitionReactiveAbilities(sourceSkills);

    // Register this enemy actor's cast buff/debuff abilities (no-op for damage-only
    // shipSkills; safe to call defensively). Own ownerId = actor id. `enemyIds` is the
    // same-side ally-recipient order: an enemy supporter's `ally`/`all-allies` buff routes
    // onto the ENEMY team (aura/accum fan out per enemy store; timed carry `recipients` for
    // the per-recipient apply loop), so it folds into each enemy's own turn rather than
    // leaking onto the player team.
    const { timedSelfBySlot, timedEnemyBySlot } = registerActorAbilityStatuses(
        castSkills,
        statusEngine,
        e.id,
        enemyIds,
        undefined, // healTargetId: not applicable on the enemy side
        factionOf,
        adjacentAllyIdsFor
    );

    // Shared with the player focus and walked-team paths — see hasUsableChargedSkill. Deriving
    // this per-path is what let the enemy side drift into requiring a charged DAMAGE ability,
    // which disabled the charge cadence for every support enemy.
    const hasChargedSkill = hasUsableChargedSkill(e.shipSkills, e.chargeCount);

    const actor = createActor({
        id: e.id,
        side: 'enemy',
        kind: 'enemy',
        stats: {
            /* eslint-disable no-restricted-syntax -- builds the actor's base stats from the roster input; live reads fold buffs over these */
            attack: e.stats.attack,
            crit: e.stats.crit,
            critDamage: e.stats.critDamage,
            defensePenetration: e.stats.defensePenetration ?? 0,
            shieldPenetration: e.stats.shieldPenetration ?? 0,
            defence: e.stats.defence ?? 0,
            hp: e.stats.hp ?? 0,
            speed: e.stats.speed,
            // Base hacking/security — base for effectiveStatsOf and for
            // `liveDebuffLandingChance`'s attacker/defender terms.
            hacking: e.stats.hacking,
            security: e.stats.security,
            /* eslint-enable no-restricted-syntax */
        },
        chargeCount: e.chargeCount,
        startCharged: e.startCharged,
        position: e.position,
        footprint: e.footprint,
        isBoss: e.isBoss,
        shipId: e.shipId,
        ignoresTaunt: e.ignoresTaunt,
        ignoresProvoke: e.ignoresProvoke,
        ignoresStealth: e.ignoresStealth,
        doesntBreakStasis: e.doesntBreakStasis,
        stasisBreakExemptWhen: e.stasisBreakExemptWhen,
        chargeLossImmune: e.chargeLossImmune,
        alwaysCrits: e.shipSkills?.alwaysCrits,
        alwaysLandsDebuffs: e.shipSkills?.alwaysLandsDebuffs,
        controlImmune: e.shipSkills?.controlImmune,
        dotImmune: e.shipSkills?.dotImmune,
        damageImmune: e.shipSkills?.damageImmune,
        debuffImmune: e.shipSkills?.debuffImmune,
        purgeImmune: e.shipSkills?.purgeImmune,
        affinity: e.affinity,
        preFight: e.preFight,
    });

    // Resolved affinity fields — pre-computed by the adapter via computeAffinityModifiers
    // (enemy as attacker, heal target as defender). Absent → neutral defaults (damageMod 0,
    // cap 100, penalty 0).
    const resolvedDamageMod = e.affinityDamageModifier ?? 0;
    const resolvedCritCap = e.affinityCritCap ?? 100;
    const resolvedCritPenalty = e.affinityCritPenalty ?? 0;
    const affinityDisadvantage = resolvedDamageMod < 0;
    // Own gate instances — separate draw streams so this enemy's crit/heal-crit/debuff/extend
    // rolls are fully isolated from every other actor's deterministic schedule. Keyed by this
    // enemy's own id + purpose so, under the keyed test provider, its draws come
    // from a sub-stream no other actor shares; production (no keyed provider) is unaffected.
    const enemyActiveCritGate = makeRateGate(`${e.id}:active-crit`);
    const enemyChargedCritGate = makeRateGate(`${e.id}:charged-crit`);
    const enemyActiveHealCritGate = makeRateGate(`${e.id}:active-heal-crit`);
    const enemyChargedHealCritGate = makeRateGate(`${e.id}:charged-heal-crit`);
    const enemyDebuffLandingGate = makeRateGate(`${e.id}:landing`);
    const enemyExtendChanceGate = makeRateGate(`${e.id}:extend`);
    // The landing closure reads the runtime's LIVE per-target landing chance (set
    // each turn by runPlayerTurn) and falls back to the threaded scalar. It references `runtime`
    // (defined in the same const initializer); the arrow BODY runs only at turn time, well after
    // construction, so the self-reference is safe.
    const runtime: PlayerActorRuntime = {
        actor,
        focus: false,
        castSkills,
        reactiveAbilities,
        timedSelfBySlot,
        timedEnemyBySlot,
        hasChargedSkill,
        /* eslint-disable no-restricted-syntax -- builds the actor's base stat runtime from the roster input; live reads fold buffs over these */
        attack: e.stats.attack,
        crit: e.stats.crit,
        critDamage: e.stats.critDamage,
        defensePenetration: e.stats.defensePenetration ?? 0,
        defence: e.stats.defence ?? 0,
        /* eslint-enable no-restricted-syntax */
        hp: e.stats.hp ?? 0,
        // Fold the enemy's own heal-modifier (team symmetry with the player focus/walk
        // paths); was hard-coded 0 before F4. Undefined → 0.
        healModifier: e.stats.healModifier ?? 0,
        affinityDamageModifier: resolvedDamageMod,
        affinityCritCap: resolvedCritCap,
        affinityCritPenalty: resolvedCritPenalty,
        affinityDisadvantage,
        // RAW affinity — sourced from the SAME e.affinity the adapter fed to
        // computeAffinityModifiers for resolvedDamageMod, so the two never disagree. Positional
        // plumbing: read by victimHitDamage for per-victim re-resolution. Undefined →
        // neutral 'antimatter' default downstream.
        attackerAffinity: e.affinity,
        allyChargePerRound: undefined,
        activeCritGate: enemyActiveCritGate,
        chargedCritGate: enemyChargedCritGate,
        activeHealCritGate: enemyActiveHealCritGate,
        chargedHealCritGate: enemyChargedHealCritGate,
        debuffLandingGate: enemyDebuffLandingGate,
        extendChanceGate: enemyExtendChanceGate,
        landsTimedEnemyApplication: (
            application?: 'inflict' | 'apply',
            targetAffinity?: AffinityName,
            targetLandingChance?: number
        ): boolean =>
            application === 'apply'
                ? // Target-aware: when the ACTUAL target's affinity is supplied, re-resolve
                  // the applier's RAW affinity (e.affinity, same value fed to attackerAffinity) vs
                  // that target — an 'apply' lands UNLESS the applier is at a disadvantage. Absent
                  // (DPS/unit mode, single representative opponent) → the static flag, which
                  // equals the target-aware result there.
                  targetAffinity !== undefined
                    ? getAffinityMatchup(e.affinity, targetAffinity) !== 'disadvantage' ||
                      landsDespiteAffinity(actor)
                    : !affinityDisadvantage
                : // `targetLandingChance` is THIS victim's own hacking-vs-security chance,
                  // supplied by the reactive path (which knows the victim it is inflicting on).
                  // The `runtime.liveDebuffLandingChance` fallback serves the cast path, whose
                  // turn target IS the actor's own; a caller with no victim in hand falls all the
                  // way through to the neutral 1.
                  enemyDebuffLandingGate(
                      targetLandingChance ?? runtime.liveDebuffLandingChance ?? 1
                  ),
        selfBuffLookup: new Map(),
        scheduledSelfBuffsBySource: new Map(),
        enemyDebuffLookup,
    };
    return runtime;
}

/** De-dupe ActiveBuffs by buffName, keeping the first occurrence. Used to collapse the
 *  per-round enemy-effects union (multiple enemy attackers can carry the same status) so
 *  the UI shows each effect once per round. An independent instance (`isIndependentInstance`)
 *  is one entry per copy and is never collapsed, matching the player panels. */
function dedupeByBuffName(buffs: ActiveBuff[]): ActiveBuff[] {
    const seen = new Set<string>();
    const out: ActiveBuff[] = [];
    for (const b of buffs) {
        if (isIndependentInstance(b.buffName)) {
            out.push(b);
            continue;
        }
        if (seen.has(b.buffName)) continue;
        seen.add(b.buffName);
        out.push(b);
    }
    return out;
}

/** Merge a pre-tick DoT snapshot with the live (post-tick) container for display purposes.
 *  Live entries take precedence (they reflect the current state after the tick). Snapshot
 *  entries whose (sourceId, tier) key is absent from live are appended — those are the DoTs
 *  that ticked AND expired within this round (the tick-and-expire case: CodeRabbit finding). */
function mergeDoTsForDisplay(
    snapshot: Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[],
    live: Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[]
): Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[] {
    if (snapshot.length === 0) return live;
    const liveKeys = new Set(live.map((e) => `${e.sourceId}-${e.tier}`));
    const expiredOnly = snapshot.filter((e) => !liveKeys.has(`${e.sourceId}-${e.tier}`));
    return expiredOnly.length === 0 ? live : [...live, ...expiredOnly];
}

/** Assemble the per-round `EnemyRoundEffects[]` for the healing UI. Each enemy that acted
 *  (in `roundEnemyEffects`, keyed by actor id) keeps its de-duped self-buffs/debuffs; on top, the
 *  DoTs ACTIVE on the heal target this round are attributed to their applier via the stack
 *  `sourceId`, summed per type+tier (mirroring the DPS active-DoT display). A DoT-only enemy (no
 *  self-buffs/debuffs, so absent from `roundEnemyEffects`) gets a fresh entry appended so its DoTs
 *  still surface. NAMES/COUNTS ONLY for display — never folded into a sim value. */
function buildEnemyRoundEffects(
    roundEnemyEffects: Map<
        string,
        {
            selfBuffs: ActiveBuff[];
            debuffs: ActiveBuff[];
            resistedDebuffs: ActiveBuff[];
            resistedDots: EnemyDoTState[];
        }
    >,
    corrosionEntries: Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[],
    infernoEntries: Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[]
): EnemyRoundEffects[] {
    // Sum active stacks per source → type → tier, preserving first-seen source order.
    const dotsBySource = new Map<string, Map<string, EnemyDoTState>>();
    const accumulate = (
        type: DoTType,
        entries: Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[]
    ): void => {
        for (const e of entries) {
            let byKey = dotsBySource.get(e.sourceId);
            if (!byKey) {
                byKey = new Map();
                dotsBySource.set(e.sourceId, byKey);
            }
            const key = `${type}-${e.tier}`;
            const existing = byKey.get(key);
            if (existing) existing.stacks += e.stacks;
            else byKey.set(key, { type, tier: e.tier, stacks: e.stacks });
        }
    };
    accumulate('corrosion', corrosionEntries);
    accumulate('inferno', infernoEntries);

    // Merge resisted DoTs by type+tier, summing stacks — consistent with the landed `dots`
    // accumulate-by-type+tier semantics above so repeats collapse to one row.
    const mergeResistedDots = (dots: EnemyDoTState[]): EnemyDoTState[] => {
        const byKey = new Map<string, EnemyDoTState>();
        for (const d of dots) {
            const key = `${d.type}-${d.tier}`;
            const existing = byKey.get(key);
            if (existing) existing.stacks += d.stacks;
            else byKey.set(key, { ...d });
        }
        return Array.from(byKey.values());
    };

    const out: EnemyRoundEffects[] = [];
    const emitted = new Set<string>();
    // Enemies that acted (self-buffs/debuffs) first, in their acting order — each gains its DoTs.
    for (const [enemyId, e] of roundEnemyEffects) {
        emitted.add(enemyId);
        out.push({
            enemyId,
            selfBuffs: dedupeByBuffName(e.selfBuffs),
            debuffs: dedupeByBuffName(e.debuffs),
            dots: Array.from(dotsBySource.get(enemyId)?.values() ?? []),
            resistedDebuffs: dedupeByBuffName(e.resistedDebuffs),
            resistedDots: mergeResistedDots(e.resistedDots),
        });
    }
    // DoT-only enemies (active DoTs but no self-buffs/debuffs) appended in container order.
    for (const [sourceId, byKey] of dotsBySource) {
        if (emitted.has(sourceId)) continue;
        emitted.add(sourceId);
        out.push({
            enemyId: sourceId,
            selfBuffs: [],
            debuffs: [],
            dots: Array.from(byKey.values()),
            resistedDebuffs: [],
            resistedDots: [],
        });
    }
    return out;
}

function expireStacks(entries: ActiveDoTStack[]): void {
    for (let i = entries.length - 1; i >= 0; i--) {
        entries[i].remainingRounds -= 1;
        if (entries[i].remainingRounds <= 0) {
            entries.splice(i, 1);
        }
    }
}

// Step 6: one Bomb's step at its holder's turn start — its burst is detonation damage (same
// category as Step 2.95). The countdown drops by 1; at <= 0 it bursts: `emitBombDetonated` once
// per burst so reactive triggers observe its actorId, round, stacks and damage, then
// `creditDetonation`. Per-actor attribution: the burst (`bombBurstDamage`) is credited to the
// applier.
function processBombs(args: {
    bomb: PendingBomb;
    /** The container the walk bound; a burst splices the Bomb out of it. */
    bombs: PendingBomb[];
    emitBombDetonated?: (actorId: string, stacks: number, damage: number) => void;
    creditDetonation: (sourceId: string, damage: number) => void;
}): void {
    const { bomb, bombs } = args;
    bomb.countdown -= 1;
    if (bomb.countdown > 0) return;
    const burstDamage = bombBurstDamage(bomb);
    args.emitBombDetonated?.(bomb.sourceId, bomb.stacks, burstDamage);
    args.creditDetonation(bomb.sourceId, burstDamage);
    spliceOut(bombs, bomb);
}

/** The footprint of an `all-enemies` ability — every occupied cell of the opposing
 *  board, all at ORIGIN role (full damage; `resolveCells` special-cases shape 'all' and ignores
 *  the anchor's geometry entirely). Used by `passiveSlotPattern` for a passive-slot damage
 *  ability whose own `target` is `'all-enemies'` (Judge, Incinerator). */
const ALL_ENEMIES_PATTERN: ParsedPattern = {
    raw: 'all enemies',
    shape: 'all',
    range: 'all',
    modifiers: {},
};

// Step 6b: one Echoing Burst accumulator's step at its holder's turn start: its duration drops by
// 1, and at <= 0 it bursts for pct% of what it gathered (game-categorised as detonation damage).
// The gather happens as each direct hit lands on the holder (`gatherDirectHitIntoAccumulators`),
// and that damage already includes affinity, so no extra affinity multiplier is applied. The burst
// is credited to the accumulator's applier via `creditDetonation`.
//
// #345: `emitAccumulatorDetonated` is called once per burst, so an APPLIER-scoped reaction
// (Valkyrie's "when an Echoing Burst explodes on an enemy … repair 5% of damage dealt") observes
// her own burst. Emitted BEFORE `creditDetonation`, as for a Bomb; the reaction it enqueues drains
// later.
function processAccumulators(args: {
    acc: PendingAccumulator;
    /** The container the walk bound; a burst splices the accumulator out of it. */
    accs: PendingAccumulator[];
    emitAccumulatorDetonated?: (actorId: string, damage: number) => void;
    creditDetonation: (sourceId: string, damage: number) => void;
}): void {
    const { acc, accs } = args;
    acc.roundsRemaining -= 1;
    if (acc.roundsRemaining > 0) return;
    const damage = accumulatorBurstDamage(acc);
    args.emitAccumulatorDetonated?.(acc.sourceId, damage);
    args.creditDetonation(acc.sourceId, damage);
    spliceOut(accs, acc);
}

// Steps 4 & 5: Tick corrosion (scales with enemy HP, capped at 5000 dmg per 1%) and
// inferno (scales with the APPLIER's effective attack, no outgoing buff), then expire both
// stack sets. Per-actor attribution: each entry ticks with its applier's figures frozen at
// infliction (`ActiveDoTStack.appliedStats`; a hand-seeded entry falls back to `ctxFor`) —
// inferno uses the applier's attack, both use the DoT-damage factor `dotMultFor` resolves from
// them; corrosion stays enemy-HP-based. No affinity: a tick is not a direct hit. Damage is credited per applier via `credit`; the
// `dot-ticked` event carries the per-dotType SUMMED damage — one event per type, however many
// appliers contributed.
//
// `dotMultFor(ctx)` adds THIS call's ticking victim's own live terms (its Inc. DoT Damage Up, and
// any enemy-status-name-gated dotDamage modifier such as Wildfire's) at tick time (see
// `victimDotMult`). A call that doesn't pass it ticks at the ctx's own two sides alone.
/** DoT types `tickDoTs` handles as a per-round tick — everything except 'bomb' (bombs burst on a
 *  timed countdown via `processBombs`, a separate mechanism, never a per-round tick). Covers
 *  'generic' alongside 'corrosion'/'inferno'. */
type TickableDoTType = Exclude<DoTType, 'bomb'>;

export function tickDoTs(args: {
    corrosionEntries: ActiveDoTStack[];
    infernoEntries: ActiveDoTStack[];
    /** Absolute per-tick generic DoT entries (the Voron/Orel transform). */
    genericDoTEntries: ActiveDoTStack[];
    enemyHp: number;
    ctxFor: (sourceId: string) => PlayerRoundCtx | undefined;
    /** Called ONCE PER (dotType, tier) GROUP that ticked (corrosion/inferno split by tier so the
     *  combat log shows "corrosion I ×n" and "corrosion III ×m" on separate lines; generic emits a
     *  single tier-0 call). `stacks` = the summed ticking stacks for that group (only entries with a
     *  resolvable applier ctx are counted for corrosion/inferno; generic counts all). `tier` = the
     *  group's tier MAGNITUDE (corrosion 3/6/9, inferno 15/30/45; 0 for generic). */
    emitTicked: (dotType: TickableDoTType, damage: number, stacks: number, tier: number) => void;
    /**
     * @param damage        the tick's damage as the victim TAKES it — post `incomingDotFactor`.
     * @param preMitigation #358 ADDENDUM 3 (C2/C4): the same tick as THROWN. Two victim-side
     *        reductions are absent from it: this carrier's `incomingDotFactor` (Vortex Veil),
     *        and — for a generic DoT re-booking a `convertHitToSelfDot` deferral — the defence
     *        mitigation the original direct hit folded, recovered from the entry's
     *        `perTickPreMitigation`. Equal to `damage` for every tick that had neither.
     *        Callers that book a DAMAGE number must use `damage`; only the victim's
     *        "damage absorbed" (raw intake) axis reads this.
     */
    credit: (
        sourceId: string,
        dotType: TickableDoTType,
        damage: number,
        preMitigation: number,
        /** The entry's `dealtCreditId` when it carries one: DISPLAY attribution for a tick whose
         *  applier is not the actor that dealt the damage (a `convertHitToSelfDot` entry). Callers
         *  book display numbers under `dealtCreditId ?? sourceId` and mechanics under `sourceId`.
         *  Absent for every corrosion/inferno tick and every applied generic one. */
        dealtCreditId?: string,
        /** The entry's `convertedFromHit`: this tick re-books a direct hit the victim converted,
         *  so it is NOBODY's damage dealt and must proc no damage-dealt leech. Read that field's
         *  doc for the ruling. Absent/false on every applied DoT. */
        convertedFromHit?: boolean
    ) => void;
    /** Multiplier on this carrier's DoT ticks of the given type; the composition rule lives in
     *  `composeDotReductionFactor`. Absent → 1. */
    incomingDotFactor?: (dotType: TickableDoTType) => number;
    /** Multiplier on this carrier's generic (hit-converted) DoT ticks for its live Inc. DoT Damage
     *  Up, applied once at each tick like any DoT's incoming side. Absent → 1. */
    convertedDotDamageFactor?: () => number;
    /** Resolves the EFFECTIVE DoT-damage factor for one applier's ctx, given the
     *  ticking VICTIM (this tickDoTs call's whole entries list belongs to ONE victim, so the
     *  victim is fixed for the call; only the per-entry applier ctx varies). Defaults to
     *  `composeDotDamageFactor` over the ctx's own two sides when absent. Production call sites
     *  pass the engine's `victimDotMult` closure, which adds the victim's live terms. */
    dotMultFor?: (ctx: AppliedDotStats, dotType: 'corrosion' | 'inferno') => number;
}): void {
    const dotMultFor =
        args.dotMultFor ??
        ((ctx: AppliedDotStats) => composeDotDamageFactor(ctx.outgoingDotPct, ctx.incomingDotPct));
    // Per-(dotType,tier) tick group — the combat log shows each tier on its own line, so a mix of
    // e.g. Corrosion I and Corrosion III does not collapse into one summed line. `credits` keeps
    // the per-entry credit list IN ENTRY ORDER, so the grouping changes only the log-facing
    // `emitTicked` granularity, never who gets credited or in what order.
    interface TickGroup {
        sum: number;
        stacks: number;
        credits: Array<{ sourceId: string; d: number }>;
    }
    // Sum-then-emit for a whole DoT type, split by tier. Emits per tier ASCENDING (deterministic
    // log order, independent of entry order). Credits run in entry order across all tiers, exactly
    // as before, so total credited damage and RNG-free credit order are unchanged.
    const tickByTier = (
        dotType: 'corrosion' | 'inferno',
        entries: ActiveDoTStack[],
        damageOf: (e: ActiveDoTStack, ctx: AppliedDotStats) => number
    ): void => {
        const byTier = new Map<number, TickGroup>();
        const creditOrder: Array<{
            sourceId: string;
            dotType: 'corrosion' | 'inferno';
            d: number;
        }> = [];
        let total = 0;
        for (const e of entries) {
            // The applier's figures at infliction. `incomingDotPct` is victim-side (the debuffs
            // the applier's casts land), so it stays live: its latest turn's, once it has one. A
            // hand-seeded entry without figures reads that turn whole, and is skipped before the
            // applier has acted.
            const latest = args.ctxFor(e.sourceId);
            const ctx = e.appliedStats
                ? latest
                    ? { ...e.appliedStats, incomingDotPct: latest.incomingDotPct }
                    : e.appliedStats
                : latest;
            if (!ctx) continue;
            const d = damageOf(e, ctx);
            let g = byTier.get(e.tier);
            if (!g) {
                g = { sum: 0, stacks: 0, credits: [] };
                byTier.set(e.tier, g);
            }
            g.sum += d;
            g.stacks += e.stacks;
            creditOrder.push({ sourceId: e.sourceId, dotType, d });
            total += d;
        }
        if (total <= 0) return;
        const factor = args.incomingDotFactor?.(dotType) ?? 1;
        // #358 ADDENDUM 3: `d` (pre-`factor`) is the tick as THROWN; `d * factor` is what the
        // carrier takes after its own DoT-reduction ability. Both are handed over — see `credit`.
        for (const { sourceId, d } of creditOrder) args.credit(sourceId, dotType, d * factor, d);
        for (const tier of [...byTier.keys()].sort((a, b) => a - b)) {
            const g = byTier.get(tier)!;
            if (g.sum <= 0) continue;
            args.emitTicked(dotType, g.sum * factor, g.stacks, tier);
        }
    };

    // Step 4: Tick corrosion (scales with enemy HP, capped at 5000 dmg per 1%)
    const corrosionBaseHp = Math.min(args.enemyHp, 500_000);
    tickByTier(
        'corrosion',
        args.corrosionEntries,
        (e, ctx) => e.stacks * (e.tier / 100) * corrosionBaseHp * dotMultFor(ctx, 'corrosion')
    );

    // Step 5: Tick inferno (scales with each stack's own applier attack, `appliedAttack`)
    tickByTier(
        'inferno',
        args.infernoEntries,
        (e, ctx) =>
            e.stacks *
            (e.tier / 100) *
            (e.appliedAttack ?? ctx.effectiveAttack) *
            dotMultFor(ctx, 'inferno')
    );

    // Tick generic DoTs — an ABSOLUTE per-tick amount, independent of stats/HP, so no applier
    // figures are read.
    let genericSum = 0;
    let genericStacks = 0;
    const genericCredits: Array<{
        sourceId: string;
        d: number;
        pre: number;
        dealtCreditId?: string;
        convertedFromHit?: boolean;
    }> = [];
    const genericUp =
        args.genericDoTEntries.length > 0 ? (args.convertedDotDamageFactor?.() ?? 1) : 1;
    for (const e of args.genericDoTEntries) {
        const d = (e.perTickAmount ?? 0) * e.stacks * genericUp;
        // #358 ADDENDUM 3 (C4): a generic entry created by `convertHitToSelfDot` carries the
        // PRE-mitigation slice of the direct hit it deferred. `?? e.perTickAmount` covers every
        // other generic DoT, which folds no defence and so ticks the same amount on both axes.
        const pre = (e.perTickPreMitigation ?? e.perTickAmount ?? 0) * e.stacks * genericUp;
        genericCredits.push({
            sourceId: e.sourceId,
            d,
            pre,
            ...(e.dealtCreditId ? { dealtCreditId: e.dealtCreditId } : {}),
            ...(e.convertedFromHit ? { convertedFromHit: true } : {}),
        });
        genericSum += d;
        genericStacks += e.stacks;
    }
    if (genericSum > 0) {
        const factor = args.incomingDotFactor?.('generic') ?? 1;
        for (const { sourceId, d, pre, dealtCreditId, convertedFromHit } of genericCredits)
            args.credit(sourceId, 'generic', d * factor, pre, dealtCreditId, convertedFromHit);
        // Generic DoTs are untiered (absolute per-tick) → single tier-0 group.
        args.emitTicked('generic', genericSum * factor, genericStacks, 0);
    }

    // Expire DoT stacks after ticking
    expireStacks(args.corrosionEntries);
    expireStacks(args.infernoEntries);
    expireStacks(args.genericDoTEntries);
}

/** Damage-credit channels the standing-leech hook distinguishes (damage-leech spec §4). */
type LeechChannel = 'direct' | 'detonation' | 'corrosion' | 'inferno' | 'generic';

/** A team actor input as the ENGINE consumes it: the public TeamActorInput plus an
 *  optional `walk` bundle the adapter (simulateDPS) resolves when the actor carries
 *  shipSkills. With `walk` the actor runs the full runPlayerTurn pipeline; without it it
 *  stays the legacy scheduled-list source. The walk's per-actor rates are pre-derived by
 *  the adapter (same shape as the attacker's). */
export type TeamActorEngineInput = TeamActorInput & {
    walk?: {
        shipSkills: ShipSkills;
        stats: CombatStatBlock;
        affinityDamageModifier: number;
        affinityCritCap: number;
        affinityCritPenalty: number;
        hasChargedSkill: boolean;
        /** Caster heal-modifier stat (healing calc). Default 0. */
        healModifier?: number;
        /** RAW affinity of this team actor — the SAME affinity (TeamActorInput.affinity) the
         *  adapter fed to computeAffinityModifiers to produce `affinityDamageModifier` in this
         *  bundle, so the two never disagree. Threaded onto the runtime's attackerAffinity
         *  (consumed by the positional apply path via positionalScalars.attackerAffinity →
         *  victimHitDamage's per-victim matchup recompute) + the CombatActor.affinity (consumed
         *  wherever a victim's own affinity is read). Absent → neutral default ('antimatter')
         *  downstream. */
        affinity?: AffinityName;
    };
    /** Board position of this team actor. Consumed by isPositional/resolvePositionalTarget at
     *  the walked-team positional target-selection and footprint-apply sites. */
    position?: Position;
    /** Every board cell this actor occupies, anchor first (a multi-hex bounty boss). Absent →
     *  `position` only. */
    footprint?: readonly Position[];
    /** A bounty boss: its destruction defeats its whole side. */
    isBoss?: boolean;
    /** The ship this actor fields (`CombatActor.shipId`). */
    shipId?: string;
    /** Attacker ignores Taunt / Provoke forced targeting (`CombatActor.ignoresTaunt`). */
    ignoresTaunt?: boolean;
    ignoresProvoke?: boolean;
    /** Ship-wide stealth-targeting bypass. */
    ignoresStealth?: boolean;
    /** Attacker's direct hits do NOT break Stasis (Akula / Tygr). Gated at the break-mark
     *  site (§4.5 Akula exception). Optional — undefined treated as false. */
    doesntBreakStasis?: boolean;
    /** Conditional form of the flag above (Zenith). See CombatActor.stasisBreakExemptWhen. */
    stasisBreakExemptWhen?: Condition[];
    /** Attacker is immune to charge loss effects (Lev). Enemy-sourced charge removal is a
     *  no-op against actors with this flag set. Optional — undefined = false. */
    chargeLossImmune?: boolean;
    /** Pre-parsed targeting preference for this team actor. Consumed by the walked-team
     *  positional target selection AND the positional apply at the team damage site. */
    target?: ParsedTarget;
    /** Pre-parsed positional pattern for this team actor. Consumed by the positional
     *  apply at the team damage site (origin/covered footprint expansion). */
    pattern?: ParsedPattern;
    /** Pre-parsed charged-skill pattern when it differs from active; falls back to `pattern`. */
    chargedPattern?: ParsedPattern;
    /** Pre-parsed charged-skill TARGET selection when it differs from active; falls
     *  back to `target`. Drives BOTH the damage footprint anchor AND target-selection on a
     *  charge-firing turn (mirrors `chargedPattern`'s contract). */
    chargedTarget?: ParsedTarget;
    /** Pre-fight combat-modifier baseline — squad-leader modifier
     *  channels for this team actor. Absent → all folds inert. */
    preFight?: PreFightCombatModifiers;
};

/**
 * What kind of run this is — the engine's ONLY run-kind discriminator.
 *
 *  - `'dps'`     the focus's output is the report. The run ends when the focus itself dies
 *                (`isDpsMeasurementRun`, nothing left to measure). A real enemy's death ends the
 *                run through the side-wipe rule instead, in every mode — there is no
 *                target-death exit specific to dps runs.
 *  - `'healing'` heal/shield accounting is the report. The run continues past the focus's death.
 *  - `'battle'`  two-team battle. The squad fights on without its focus.
 *
 * Default `'dps'`. The default is a CONSTANT, not a derivation — that distinction is the whole
 * point of this type. Never infer a mode from a data field (`healTargetId`, roster emptiness).
 */
export type RunMode = 'dps' | 'healing' | 'battle';

export interface CombatEngineInput {
    attack: number;
    crit: number;
    critDamage: number;
    defensePenetration: number;
    /** Shield penetration for the focus attacker. Optional — defaults to 0 at the
     *  actor-construction site. `attackerShieldPenOf` resolves it into the
     *  `shieldPenetrationPct` that reaches `shieldAbsorb` as `penPct`. */
    shieldPenetration?: number;
    chargeCount: number;
    shipSkills: ShipSkills;
    numRounds: number;
    /** Scheduled (manual + team) buffs — statusEngine input. */
    selfBuffs: SelectedGameBuff[];
    enemyDebuffs: SelectedGameBuff[];
    /** Team ships as real speed-ordered actors. Their buff lists are keyed to
     *  their own turns via the status engine's teamSources, NOT merged into selfBuffs/
     *  enemyDebuffs (no-double-count). */
    teamActors?: TeamActorEngineInput[];
    hasChargedSkill: boolean;
    startCharged: boolean;
    affinityDamageModifier: number;
    affinityCritCap: number;
    affinityCritPenalty: number;
    defence: number;
    hp: number;
    /** Focus attacker's base hacking. Optional — base for effectiveStatsOf.hacking on the
     *  attacker actor, and the attacker term of `liveDebuffLandingChance`, which defaults a
     *  missing base to 200. */
    hacking?: number;
    /** Focus attacker's base security. Optional — base for effectiveStatsOf.security on the
     *  attacker actor. Threaded so the focus actor's own security (e.g. gear-folded via Code
     *  Guard) reaches both the per-turn stats-snapshot and the live debuff-landing recompute
     *  when the focus is the target of an enemy debuff, instead of silently defaulting. */
    security?: number;
    allyChargePerRound?: number;
    enemyType?: EnemyBaseClass;
    /** Attacker turn-order speed. Default 100. */
    speed?: number;
    /** Caster heal-modifier stat (healing calc). Default 0. */
    healModifier?: number;
    /** FOCUS actor's ship role (Ship.type) for role-filtered ally-damage reactions
     *  (Graphite's "when a Defender or Debuffer ally takes damage"). Team actors carry
     *  their own `role` on TeamActorInput. Absent (manual stats / no ship picked) →
     *  the focus actor never matches a role filter — the reaction stays dormant for
     *  hits on it (conservative; mirrors TeamActorInput.role's contract). */
    role?: ShipTypeName;
    /** FOCUS actor's ship name, for the live `ally-on-team` roster check (Isha/Nayra
     *  reciprocal Override gate). Absent → assume-met fallback. */
    name?: string;
    /** #363: FOCUS actor's faction, for `factionFilter`'d ally scopes (factionByActorId). Team
     *  actors carry their own `faction` on TeamActorInput. Absent (manual stats / no ship picked)
     *  → unknown faction → the focus never matches a faction filter (conservative). */
    faction?: FactionName;
    /** The player actor id that heals/shields route to and consume against. Must be a player
     *  actor id (focus or a team actor). Required by `mode: 'healing'`; optional under
     *  `mode: 'battle'` (battle mode otherwise anchors the heal target to the focus actor, and
     *  the heal pipeline stays active either way); forbidden under `mode: 'dps'`. */
    healTargetId?: string;
    /** See `RunMode`. Default `'dps'`. Validated against `healTargetId`: `mode: 'healing'`
     *  without `healTargetId` throws, and `healTargetId` with a mode other than `'healing'` or
     *  `'battle'` throws. */
    mode?: RunMode;
    /** Apply heals to EACH recipient's own actor (per-recipient application). This is the
     *  APPLICATION axis and nothing more: recipient CHOICE comes from the
     *  ability's own target on every run — a text-named worst-HP ally routes to that ally, and
     *  everything else routes over the caster's support PATTERN, which is the game's rule for every
     *  ship. The healing calculator sets this
     *  once it runs positionally; `mode: 'battle'` implies it too, so the battle sim is unaffected.
     *  Absent/false → heals apply only to `healTargetId` (single-target accounting). */
    perRecipientHealApply?: boolean;
    /** The opposing roster — REQUIRED on every run, and never empty (the boundary
     *  throws). Real ships carrying stats + `shipSkills`, positioned by `normalizeCombatRoster`
     *  when they arrive without a slot. A caller with no enemy to model synthesizes an inert one
     *  rather than passing `[]`; see `healingEngineAdapter.practiceTarget`.
     *  `defence` and `hp` are optional (default 0 for the bare-stat path); `dpsSimulator` and
     *  `battleSimulator` both supply real values. */
    enemyAttackers: {
        id: string;
        /** One definition — see `EnemyActorInput.stats`. */
        stats: EnemyActorInput['stats'];
        chargeCount: number;
        startCharged: boolean;
        shipSkills?: ShipSkills;
        /** Pre-resolved affinity damage modifier vs the heal target. Default 0 (neutral). */
        affinityDamageModifier?: number;
        /** Pre-resolved crit cap vs the heal target. Default 100 (neutral). */
        affinityCritCap?: number;
        /** Pre-resolved crit penalty vs the heal target. Default 0 (neutral). */
        affinityCritPenalty?: number;
        /** Board position of this enemy attacker. Consumed by isPositional/resolvePositionalTarget
         *  at the enemy-turn positional target-selection and footprint-apply sites. */
        position?: Position;
        /** Every board cell this actor occupies, anchor first (a multi-hex bounty boss). Absent →
         *  `position` only. */
        footprint?: readonly Position[];
        /** A bounty boss: its destruction defeats its whole side. */
        isBoss?: boolean;
        /** The ship this actor fields (`CombatActor.shipId`). */
        shipId?: string;
        /** Attacker ignores Taunt / Provoke forced targeting (`CombatActor.ignoresTaunt`). */
        ignoresTaunt?: boolean;
        ignoresProvoke?: boolean;
        /** Ship-wide stealth-targeting bypass. */
        ignoresStealth?: boolean;
        /** Attacker's direct hits do NOT break Stasis (Akula / Tygr). Gated at the break-mark
         *  site (§4.5 Akula exception). Optional — undefined treated as false. */
        doesntBreakStasis?: boolean;
        /** Conditional form of the flag above (Zenith). See CombatActor.stasisBreakExemptWhen. */
        stasisBreakExemptWhen?: Condition[];
        /** Attacker is immune to charge loss effects (Lev). Enemy-sourced charge removal is a
         *  no-op against actors with this flag set. Optional — undefined = false. */
        chargeLossImmune?: boolean;
        /** Pre-parsed targeting preference for this enemy attacker. Consumed by the enemy-turn
         *  positional target selection AND the positional apply at the enemy damage site
         *  (threaded via enemyTargetById). */
        target?: ParsedTarget;
        /** Pre-parsed positional pattern for this enemy attacker. Consumed by the positional
         *  apply at the enemy damage site (origin/covered footprint expansion; threaded via
         *  enemyPatternById). */
        pattern?: ParsedPattern;
        /** Pre-parsed charged-skill pattern when it differs from active; falls back to `pattern`. */
        chargedPattern?: ParsedPattern;
        /** Pre-parsed charged-skill TARGET selection when it differs from active; falls
         *  back to `target`. Drives BOTH the damage footprint anchor AND target-selection on a
         *  charge-firing turn (mirrors `chargedPattern`'s contract). */
        chargedTarget?: ParsedTarget;
        /** RAW affinity of this enemy attacker — the SAME affinity the adapter fed to
         *  computeAffinityModifiers for `affinityDamageModifier` above. Threaded onto the
         *  runtime's attackerAffinity, consumed by the positional apply path via
         *  positionalScalars.attackerAffinity → victimHitDamage's per-victim matchup recompute.
         *  Absent → neutral default ('antimatter') downstream. */
        affinity?: AffinityName;
        /** Pre-fight combat-modifier baseline — squad-leader modifier
         *  channels for this enemy attacker. Absent → all folds inert. */
        preFight?: PreFightCombatModifiers;
        /** This enemy attacker's ship role (Ship.type) — see EnemyActorInput.role's doc
         *  comment for the full contract (Meatshield defense-substitution's "non-defender ally"
         *  classification, side-agnostic via roleByActorId). */
        role?: ShipTypeName;
        /** This enemy attacker's ship name — see EnemyActorInput.name (live
         *  `ally-on-team` roster check). Absent → assume-met fallback. */
        name?: string;
        /** #363: this enemy attacker's faction — see EnemyActorInput.faction (factionByActorId,
         *  side-agnostic by key). Absent → unknown faction → never matches a filter. */
        faction?: FactionName;
    }[];
    /** Emit-only event tap. Listeners must not read or mutate combat state. */
    bus?: CombatEventBus;
    /** Board position of the focus attacker. Consumed by isPositional/resolvePositionalTarget at
     *  the focus positional target-selection and footprint-apply sites. */
    position?: Position;
    /** Every board cell this actor occupies, anchor first (a multi-hex bounty boss). Absent →
     *  `position` only. */
    footprint?: readonly Position[];
    /** A bounty boss: its destruction defeats its whole side. */
    isBoss?: boolean;
    /** The ship this actor fields (`CombatActor.shipId`). */
    shipId?: string;
    /** Attacker ignores Taunt / Provoke forced targeting (`CombatActor.ignoresTaunt`). */
    ignoresTaunt?: boolean;
    ignoresProvoke?: boolean;
    /** Ship-wide stealth-targeting bypass. */
    ignoresStealth?: boolean;
    /** Attacker's direct hits do NOT break Stasis (Akula / Tygr). Gated at the break-mark
     *  site (§4.5 Akula exception). Optional — undefined treated as false. */
    doesntBreakStasis?: boolean;
    /** Conditional form of the flag above (Zenith). See CombatActor.stasisBreakExemptWhen. */
    stasisBreakExemptWhen?: Condition[];
    /** Attacker is immune to charge loss effects (Lev). Enemy-sourced charge removal is a
     *  no-op against actors with this flag set. Optional — undefined = false. */
    chargeLossImmune?: boolean;
    /** Pre-parsed targeting preference for the focus attacker. Consumed by the focus positional
     *  target selection AND the positional apply at the focus damage site. */
    target?: ParsedTarget;
    /** Pre-parsed positional pattern for the focus attacker. Consumed by the positional
     *  apply at the focus damage site (origin/covered footprint expansion). */
    pattern?: ParsedPattern;
    /** Pre-parsed charged-skill pattern when it differs from active; falls back to `pattern`. */
    chargedPattern?: ParsedPattern;
    /** Pre-parsed charged-skill TARGET selection when it differs from active; falls
     *  back to `target`. Drives BOTH the damage footprint anchor AND target-selection on a
     *  charge-firing turn (mirrors `chargedPattern`'s contract). */
    chargedTarget?: ParsedTarget;
    /** RAW affinity of the focus attacker — the SAME affinity matchup the page resolved into the
     *  pre-resolved `affinityDamageModifier` above, so the two never disagree. Threaded onto the
     *  attacker runtime's attackerAffinity (consumed by the positional apply path via
     *  positionalScalars.attackerAffinity → victimHitDamage's per-victim matchup recompute) + the
     *  CombatActor.affinity (consumed wherever a victim's own affinity is read). Absent → neutral
     *  default ('antimatter') downstream. */
    affinity?: AffinityName;
    /** Pre-fight combat-modifier baseline — squad-leader modifier
     *  channels for the focus attacker. Absent → all folds inert. */
    preFight?: PreFightCombatModifiers;
    /** TEST-ONLY tap: receives the genuine `applyOutgoingToEnemy` closure
     *  once on the first round it is built, so unit tests can exercise the player→enemy victim
     *  wrapper against a hand-built enemy actor. Never set by production code; the closure runs the
     *  real applyVictimDamage path (no mocks).
     *  KEPT even though production callers exist: `applyOutgoingToEnemy.test.ts`
     *  behaviour #6 — the enemy-side sink records per-victim intake (incoming / shield-absorbed /
     *  barrier-absorbed into the victim's own bucket) — is unique coverage the
     *  positionalDamage integration test cannot observe (it only sees `ship-destroyed`). Inert
     *  (optional, never set in production). */
    __testTapApplyOutgoingToEnemy?: (
        fn: (damage: number, enemyVictim: CombatActor) => VictimDamageOutcome
    ) => void;
    /** TEST-ONLY tap: receives the full `allActors` roster once, right after actors
     *  are constructed, so unit tests can assert the plumbed base hacking/security on each actor
     *  directly, rather than through `liveDebuffLandingChance`'s roll. Never set by production
     *  code; inert when absent.
     *  IMPORTANT: the passed array and its CombatActors are LIVE references mutated by the run
     *  (currentHp, currentShield, etc.) — test callbacks must read any mutable values immediately
     *  in the callback, not after runCombat returns. Base stats (hacking, security, etc.) are
     *  never mutated, so existing base-stat assertions are safe to read post-run. */
    __testTapActors?: (actors: CombatActor[]) => void;
    /** TEST-ONLY tap: called for every cast turn the engine does NOT resolve positionally, with
     *  that turn's `directDamage + detonationDamage`. Such a turn struck nobody, so the figure
     *  must be 0 — nothing lands it (#657). `unappliedTurnDamage.test.ts` asserts that. */
    __testTapUnappliedTurnDamage?: (actorId: string, damage: number) => void;
    /** TEST-ONLY tap: receives the per-victim incoming-damage modifier reader
     *  (`victimIncomingModifiers`) once it is built in the round loop. Despite the field name, the
     *  closure sums BOTH the enemy-debuff term AND the victim's own friendly self-buff term. Unit
     *  tests capture the closure and call it with a victim id to assert per-actor modifier reads.
     *  Never set by production code; inert when absent. The closure is per-round-identical
     *  in behaviour (only the live status-engine state changes), so capturing it once is sufficient
     *  for a single-round test. NOTE: the tap reads LIVE statusEngine state at call time, which
     *  is fine for single-round tests (the state is fully settled after runCombat returns). */
    __testTapVictimEnemyModifiers?: (
        fn: (victimId: string) => {
            enemyDefenseModifier: number;
            incomingDamageModifier: number;
            /** #358 ADDENDUM 3: the victim-side half of `incomingDamageModifier`. */
            victimSideIncomingModifier: number;
        }
    ) => void;
    /** TEST TAP (inert in production): exposes the engine-local isStasised(actorId) reader so a
     *  test can assert per-victim Stasis detection for both directions. Mirrors
     *  __testTapVictimEnemyModifiers. Never set by production callers. */
    __testTapIsStasised?: (fn: (actorId: string) => boolean) => void;
    /** TEST-ONLY tap: receives the live `statusEngine` once it is built so a test can
     *  read an actor's settled self-buff / debuff state AFTER `runCombat` returns (e.g. to assert a
     *  cast-path purge removed an enemy's self-buffs). Never set by production code; inert when
     *  absent. The engine reference is LIVE — read it after the run when state is fully settled. */
    __testTapStatusEngine?: (engine: StatusEngine) => void;
    /** TEST-ONLY: disables the #590 R1 outclass pre-roll skip (a weaker same-family debuff onto a
     *  target already holding a stronger one is never attempted). For attributing a moved golden
     *  to the skip — rerun the SAME fixture with this true and diff. Never set by production
     *  code; inert (skip stays enabled) when absent. */
    __testDisableOutclassSkip?: boolean;
}

/** One round's healing accounting (healing mode only). `perActor` mirrors the round
 *  damage map. incomingDamage/shieldAbsorbed stay 0 until enemy attacks.
 *  targetHpPctStart/targetShieldStart are captured at the ROUND TOP (raw floats — the
 *  adapter owns any rounding). */
/** One enemy attacker's effects for a single round, attributed to its actor id.
 *  selfBuffs = the self-buffs active on that enemy this round; debuffs = the debuffs/DoTs it
 *  landed on the heal target. Both are de-duped by buffName WITHIN this enemy (so the same
 *  status from two attackers stays distinct per source). The UI resolves enemyId → the enemy
 *  attacker's ship name (or its manual label) for the per-enemy round overview. */
export interface EnemyRoundEffects {
    enemyId: string;
    selfBuffs: ActiveBuff[];
    debuffs: ActiveBuff[];
    /** Enemy-applied DoTs (Corrosion/Inferno) ACTIVE on the heal target this round, attributed to
     *  this enemy via the stack's `sourceId` (the applier's actor id), summed per type+tier. Mirrors
     *  the DPS `ActiveDoTState` `{ type, tier, stacks }` shape so the UI reuses the DPS DoT-label
     *  helper. A DoT shows for every round it is active on the target (across its duration), so a
     *  DoT-based enemy (Torcher/Belladonna) surfaces in the panel even with no self-buffs/debuffs.
     *  NAMES ONLY for display — never folded into any sim value. Empty when no DoTs are active. */
    dots: EnemyDoTState[];
    /** TIMED debuffs this enemy attacker ATTEMPTED to inflict on the heal target this round but
     *  that were RESISTED by the live hacking-vs-security landing roll.
     *  De-duped by buffName WITHIN this enemy. NAMES ONLY for display — never folded into any sim
     *  value. Empty when every attempted debuff landed (or the enemy attempted none). */
    resistedDebuffs: ActiveBuff[];
    /** DoTs this enemy attacker ATTEMPTED to inflict on the heal target this round when no stack
     *  of them landed (each stack rolls its own landing; a stack resisted beside a landed one shows
     *  only in the combat log). Summed per type+tier like `dots`. NAMES/COUNTS ONLY for display —
     *  never folded into any sim value. Empty when a stack landed (or the enemy attempted none). */
    resistedDots: EnemyDoTState[];
}

/** One enemy-applied DoT active on the heal target, attributed to its source enemy and summed per
 *  type+tier (mirrors the DPS `ActiveDoTState` shape, minus ticksRemaining which the panel omits). */
export interface EnemyDoTState {
    // Widened to DoTType (was 'corrosion' | 'inferno') for forward-compat with a future
    // generic-DoT healing-panel display; `accumulate` below is called only with 'corrosion'/
    // 'inferno' today (generic DoTs are not auto-applied from skill text).
    type: DoTType;
    tier: number;
    stacks: number;
}

/** The side-specific fields the reactive intent drain needs. Everything
 *  else in the executor ctx is shared across sides; only these differ between the player drain
 *  and the enemy drain. `recipientIds` becomes the executor's `playerIds` (same-side recipients). */
interface ReactiveSideCtx {
    runtimes: Map<string, PlayerActorRuntime>;
    recipientIds: string[];
    isLowestSpeedAllyFor: (ownerId: string) => boolean;
    grantAllyCharges: (
        amount: number,
        opts?: { recipientIds?: string[]; emitBus?: CombatEventBus }
    ) => void;
    /** Enemy-targeted charge removal for this drain side — bySide(side).removeEnemyCharges, which
     *  subtracts from the OPPOSING side (floored at 0, immune actors skipped). The optional
     *  `applierAffinity` enforces the Charge Manipulation affinity gate (skip affinity-advantaged
     *  targets); omit it to disable the gate. The optional `emitBus` stamps the `charge-changed`
     *  when called during a reactive intent (pass ctx.bus). */
    removeEnemyCharges: (
        amount: number | 'all',
        applierAffinity?: AffinityName,
        emitBus?: CombatEventBus
    ) => void;
    /** Single-target charge removal for this drain side — bySide(side).removeChargesFrom, which
     *  subtracts from ONE actor by id (floored at 0, immune actors skipped). Same optional
     *  `applierAffinity` charge-manip gate as removeEnemyCharges, and the same optional `emitBus`. */
    removeChargesFrom: (
        targetId: string,
        amount: number | 'all',
        applierAffinity?: AffinityName,
        emitBus?: CombatEventBus
    ) => void;
    /** Live self-HP% for a same-side drain owner (drain-time hp-threshold gates). Optional at the
     *  type level — absent/undefined → buildDrainContext defaults the gate to 100. runCombat
     *  always supplies it from bySide(side).selfHpPctFor: each owner's own live HP, both
     *  sides. */
    selfHpPctFor?: (ownerId: string) => number;
    /** Per-side most-buffs opposing-actor resolver (Rhodium). See IntentExecContext. */
    enemyWithMostBuffs?: (ownerId: string) => string | undefined;
    /** Doomsayer: per-side highest-attack opposing-actor resolver. See IntentExecContext. */
    enemyWithHighestAttack?: (ownerId: string) => string | undefined;
    /** Chakara: per-side highest-speed opposing-actor resolver. See
     *  IntentExecContext. Resolved LIVE (no onceByOwner memo) — unlike enemyWithMostBuffs,
     *  Chakara's co-located clause is a SELF-buff that never changes an enemy's speed. */
    enemyWithHighestSpeed?: (ownerId: string) => string | undefined;
    /** Fenri: per-side highest-defence opposing-actor resolver, resolved LIVE. See
     *  IntentExecContext. */
    enemyWithHighestDefense?: (ownerId: string) => string | undefined;
    /** Judge/Incinerator: LIVING opposing-actor ids for an 'all-enemies' reactive
     *  DAMAGE proc (per-victim-conditional AoE). Player side → living enemy attackers; enemy side
     *  → living player actors. See IntentExecContext. Resolved LIVE per drain (no memo). */
    livingOpposingActorIds?: (ownerId: string) => string[];
    /** Id of the round's first real activator (live value at drain-build time). */
    firstActivatorId?: string;
    /** Id of the sole living actor on this side, recomputed each drain (Last Stand). */
    lastStandingId?: string;
    /** Bulwark: per-round once-per-(owner,ability) consume set (shared across both sides). */
    oncePerRoundConsumed?: Set<string>;
    /** Sansi: per-round fire COUNT per (owner,ability) backing Ability.maxPerRound
     *  (shared across both sides, like oncePerRoundConsumed). */
    perRoundFireCounts?: Map<string, number>;
    /** Per-side adjacent-allies resolver (Fortifying Shroud). See IntentExecContext. */
    adjacentAllyIdsFor: (ownerId: string) => string[];
    /** Demolisher bomb-splash: OPPOSING-side adjacent-ids resolver — mirrors
     *  `livingOpposingActorIds`'s same-direction wiring (player drain → enemy roster, enemy drain
     *  → player roster), but narrowed to board-neighbours of the given anchor instead of the
     *  whole roster. See IntentExecContext. */
    adjacentOpposingIdsFor?: (anchorId: string) => string[];
    /** Per-side support footprint resolver (pattern-scoped reactive grants). See IntentExecContext. */
    footprintAllyIdsFor: (ownerId: string) => string[] | undefined;
    /** Every actor id on the side OPPOSING this drain's owners (player drain → enemy roster, enemy
     *  drain → player roster), dead included — the executor filters by `isActorAlive`. Feeds
     *  `IntentExecContext.enemyAttackerIds`, the roster a drain-time `enemy-buff` gate reads. */
    opposingIds: string[];
}

/** Per-victim incoming accounting bucket, keyed by victim actor id. Written in parallel with the
 *  heal-target scalars and surfaced per round as `RoundData.perActorIncoming`, which
 *  `battleSimulator`, `dpsSimulator`, `healingEngineAdapter` and `defenseSurvivabilitySim` all
 *  read. */
interface ActorIntake {
    incoming: number;
    /** #358 ADDENDUM 2, WIDENED BY ADDENDUM 3: the same intake with EVERY victim-side reduction
     *  taken back out — the raw damage THROWN at this victim. `incoming` is what got THROUGH, so it
     *  FALLS as a ship gets tankier, which made a tankier ship report a smaller headline (the whole
     *  reason this axis exists; "measured EHP" as a NAME is retired — addendum 3 C1).
     *
     *  WHAT COMES OUT, as of addendum 3: the defence-mitigation factor (every direct-damage caller
     *  folds it before the funnel sees it), the victim's own `Inc. Damage Down` family and its
     *  pre-fight incoming baseline, passive/gear reductions, `incomingDotFactor`
     *  (Vortex Veil), and the reflect channel's incoming-reduction. WHAT STAYS IN: attacker-side
     *  modifiers and enemy-APPLIED amplification (`Out. Damage Up`, `Exposed`), plus
     *  shield/Barrier absorption — those pools eat damage that ARRIVED.
     *
     *  SCALING, precisely: recorded at the same instant as `incoming` and scaled by the Protection
     *  retention fraction, but NOT by the incoming-block proc — a blocked hit was thrown in full
     *  (see the funnel's `damageRaw` comment for why that scaling was deliberately removed).
     *  `incomingRaw >= incoming` OVER A WINDOW SUM, with equality when the victim applies no reduction
     *  at all. NOT per round, and not per booking: the DoT transform books the full raw amount at
     *  THROW time, and the ticks that re-book the deferred slice carry `perTickPreMitigation: 0` while
     *  contributing real post damage — so an individual later round can legitimately read
     *  `incomingRaw < incoming`. Any test asserting the inequality must sum the window, or scope itself
     *  to paths with no transform (which is what `rawIntakeAxis.test.ts` does — see the scope note on
     *  its suite-health arm).
     *  A path that folds no defence AND meets no other victim-side reduction (a plain DoT tick, a
     *  bomb/detonation burst) books the identical amount on both — but a DoT tick on a Vortex Veil
     *  carrier does NOT, which is why the two axes are pinned separately per path in
     *  `rawIntakeAxis.test.ts`. */
    incomingRaw: number;
    shieldAbsorbed: number;
    barrierAbsorbed: number;
    /** Direct-hit damage nullified by `Shield Converter` and turned into Shield. Netted against
     *  `.incoming` for display the same way `barrierAbsorbed` is: the hit still ARRIVED (so the
     *  attacker keeps its damage-dealt credit and the #293 identity holds), but its effect was
     *  converted rather than applied. Records the FULL nullified amount even when the resulting
     *  shield gain was clamped at max HP — this figure explains the missing HP damage, not the
     *  shield delta. */
    convertedToShield: number;
}

export interface HealingRoundEngine {
    perActor: Map<string, ActorHealing>;
    targetHpPctStart: number;
    targetShieldStart: number;
    incomingDamage: number;
    /** #358 ADDENDUM 2: the heal target's per-round intake BEFORE defence mitigation. See
     *  `ActorIntake.incomingRaw`. */
    incomingDamageRaw: number;
    shieldAbsorbed: number;
    /** Per-round total fully blocked by an active Barrier (full damage immunity). Tracked
     *  separately from shieldAbsorbed (Barrier does not drain the shield pool). Surfaced through
     *  `healingEngineAdapter` (as `totalBarrierAbsorbed`, displayed by `HealerConfigCard`) and
     *  `defenseSurvivabilitySim` (as `breakdown.toBarrier`, displayed by `DefenseShipCard`). */
    barrierAbsorbed: number;
    /** Per-round direct-hit damage nullified by `Shield Converter` and turned into Shield, for the
     *  heal target. Netted against `incomingDamage` for display exactly as `barrierAbsorbed` is —
     *  the hit ARRIVED (the attacker keeps its damage-dealt credit) but was converted rather than
     *  applied. Surfaced so the intake breakdown's four terms close; without it a Shield Converter
     *  ship shows an unexplained residual. */
    convertedToShield: number;
    /** Per-actor incoming accounting bucket. The heal target's `incomingDamage`/`shieldAbsorbed`/
     *  `barrierAbsorbed` row totals above are sourced from this map's `healTarget.id` entry;
     *  the legacy per-round scalars it replaced were removed in the same change. Keyed by victim
     *  actor id. */
    perActorIncoming: Map<string, ActorIntake>;
    /** Per-RECIPIENT healing accounting, keyed by the actor a repair LANDED ON — the counterpart to
     *  `perActor`, which is keyed by the SOURCE that cast it. Populated only when
     *  `perRecipientApply` (or `mode: 'battle'`) is set; **empty otherwise** — a run without
     *  that flag never books a credit on this axis.
     *
     *  EVERY repair whose pool application succeeds is on this axis: the cast site
     *  (playerTurn.ts — BOTH arms, the player one and the `healEventOnly` enemy one), HoT ticks
     *  (playerTurn.ts `tickHot` — raw into the HOLDER's `hotHeal`), the per-victim standing and
     *  taken leeches (engine.ts, both via `creditLandedRepair`), and reactive repairs (triggers.ts).
     *  That completeness is load-bearing twice over: the healing report's
     *  `effectiveHealing`/`overheal` read this axis, and since #375 so does the Simulator's
     *  `healingReceived` (via `hp-snapshot.repairReceived`) — so a source that credited only
     *  `perActor` would silently vanish from both.
     *
     *  SIDE-AGNOSTIC, and that is the point (#375). This axis records where HP LANDED, which has no
     *  side to it — an enemy repairing an enemy ally is on it exactly like a player healer. That is
     *  a deliberate asymmetry with `perActor`, which is PLAYER-ONLY by design (E5 §4.1), and it is
     *  why `healingEngineAdapter` filters this axis through `playerRecipientIds` before reporting
     *  it. Do not "fix" an enemy key appearing here; filter it at the consumer.
     *
     *  `creditLandedRepair` is a `runCombat`-local closure, not an export — `tickHot` and the cast
     *  path (playerTurn.ts) and the reactive executor (triggers.ts) live in OTHER modules and cannot
     *  reach it, so each duplicates the `perRecipientApply` gate check inline instead of calling
     *  through. A future cross-module credit site has nothing to reach for either — it must add its
     *  own inline gate, the same way those do.
     *
     *  `shield` and `cleanseCount` are still SOURCE-ONLY and deliberately so — the shield pool lands
     *  per-recipient via `grantShieldToTarget`, but no recipient-side shield TOTAL is computed, and
     *  the healing report keeps both source-keyed to match.
     *
     *  THERE IS NOW A THIRD AXIS BESIDE THESE TWO (#383): `currentRoundSourceRepair`, keyed by the
     *  actor that PERFORMED a repair. It is what `hp-snapshot.repairPerformed` reports and what the
     *  Simulator's "Healing done" column reads. It exists as a SIBLING rather than as a widening of
     *  `perActor` precisely because `perActor` must stay player-only — read `creditPerformedRepair`
     *  for its contract, which is this one's twin in every respect but the one that matters: a HoT
     *  tick credits `perRecipient` and must NEVER credit the source axis (R2, #367).
     *
     *  ⚠️ For whoever extends this next: mirror a repair ONLY where its pool application actually
     *  happened. Several sources credit the source axis's raw bucket for recipients they never
     *  repair (a non-heal-target `all-allies` leech share), and mirroring those invents a landing.
     *  And every new credit MUST be gated on `perRecipientApply` — the shield-grant site
     *  (playerTurn.ts) has NO flag gate of its own, so an ungated
     *  `creditRecipient(rid, 'shield', …)` there would make the map non-empty on legacy runs and
     *  break the empty-otherwise guarantee above. */
    perRecipient: Map<string, ActorHealing>;
    /** Per-enemy effects this round: one entry per enemy attacker that produced an
     *  effect, carrying its own self-buffs + the debuffs it landed on the heal target. Surfaced
     *  for the UI's enemy-effects round overview, grouped/attributed by the source enemy ship.
     *  Empty for a bare/manual enemy with no effects. NAMES ONLY — never folded into a sim value. */
    enemyEffects: EnemyRoundEffects[];
    /** The HEAL TARGET's OWN active self-buffs this round, captured from the target actor's turn
     *  (PlayerTurnResult.activeSelfBuffs — comprehensive, so recurring/always-active buffs like
     *  Cheat Death / Everliving Regeneration are included). Empty when there is no heal target,
     *  the target never acted this round, or the target is destroyed. NAMES ONLY for the UI's
     *  round overview — never folded into any sim value. */
    healTargetBuffs: ActiveBuff[];
}

/**
 * Side-specific accounting hooks for {@link applyVictimDamage}. Everything keyed off the
 * `victim` (Barrier/shield/HP/Cheat-Death/recordDestroyed/hp-changed) lives in the shared
 * core; the per-direction intake accounting is injected here so the core stays
 * caller-agnostic. Both directions record into the same per-actor `perActorIncoming` map keyed
 * by the victim's id — a single `sink` serves BOTH enemy→player (tank intake) and
 * player→enemy (E1 symmetric surface) directions, since ids are globally unique across sides.
 */
interface DamageAccountingSink {
    /** today: intakeFor(victimId).incoming += amount */
    addIncoming: (amount: number, victimId: string) => void;
    /** #358 ADDENDUM 2: today: intakeFor(victimId).incomingRaw += amount */
    addIncomingRaw: (amount: number, victimId: string) => void;
    /** today: intakeFor(victimId).shieldAbsorbed += amount */
    addShieldAbsorbed: (amount: number, victimId: string) => void;
    /** today: intakeFor(victimId).barrierAbsorbed += amount */
    addBarrierAbsorbed: (amount: number, victimId: string) => void;
    /** today: intakeFor(victimId).convertedToShield += amount */
    addConvertedToShield: (amount: number, victimId: string) => void;
}
/**
 * Replaces a direct hit the victim just took with a generic self-DoT spread over `rounds` rounds,
 * returning the amount converted (for the caller's `transformedToDot`).
 *
 * The single home of the DEFERRAL accounting both transform steps in {@link applyVictimDamage}
 * share — the ability-based Voron/Orel `transform-incoming-to-dot` and the name-keyed
 * `Hit Mitigation` one-shot. The two steps differ only in where `rounds` comes from (the ability's
 * `turns` vs the status's fixed spread), and the accounting MUST NOT diverge between them:
 *  - the DoT is credited to the victim itself (`sourceId: victim.id`) on the MECHANICS axis, so
 *    the existing generic-DoT tick sites pick it up with no extra wiring. The DISPLAY axis is
 *    separate: `dealtCreditId: attackerId` (stamped a few lines below) attributes the tick's
 *    damage back to whoever threw the converted hit, so the attacker's on-screen number does not
 *    read 0 against a transforming victim — see `ActiveDoTStack.dealtCreditId`'s doc for the
 *    two-axis split;
 *  - `convertedFromHit: true` marks it as NOBODY's damage dealt, so its ticks pay a damage-dealt
 *    leech to neither the attacker nor the converter — read that field's doc for the ruling;
 *  - reversing the `.incoming` the funnel already recorded is what makes the battle sim's HP
 *    derivation (incoming − shield − barrier) net to zero real HP loss for this hit — the damage
 *    instead lands over time, each tick recording its own `.incoming`;
 *  - the RAW axis (`.incomingRaw`, "damage absorbed") is DELIBERATELY NOT reversed — see below;
 *  - the returned amount is what the caller reports as `transformedToDot`, and that is what drops
 *    the hit from the per-victim damage-taken credit AND suppresses its `attacked` signal.
 * Unlike the Barrier path this hit is DEFERRED, not nullified, so it is deliberately NOT booked as
 * barrier- or shield-absorbed: nothing absorbed it.
 *
 * CALLER CONTRACT — this helper cannot reach the caller's `damage` local, so every call site MUST
 * follow it with `damage = 0` of its own WHEN THE RETURN VALUE IS NON-ZERO (both do — the guard
 * below is the one case the return can be 0). Omitting that on a real conversion does not merely
 * mis-report: the `immediateDamage` capture a few lines below the call sites reads `damage`, so a
 * non-zero leftover would drain the victim's shield/HP for the full amount as well as spreading it
 * over the DoT — the hit landing twice. Neither existing call site's real-conversion path would
 * change, so no test would catch a regression there.
 *
 * Module-local rather than its own module: it is a private detail of the one funnel, and speaking
 * `DamageAccountingSink` (an engine-internal accounting seam) from outside would mean exporting
 * that interface purely to relocate these three statements.
 *
 * #358 ADDENDUM 3 (C4) — WHY ONLY ONE OF THE TWO AXES IS REVERSED.
 *
 * The two axes answer different questions, so a deferral moves them differently:
 *  • `.incoming` is what ARRIVED. Nothing arrived from this hit, so it is reversed and each tick
 *    books its own share as it lands. Unchanged.
 *  • `.incomingRaw` is what was THROWN ("damage absorbed", C2). The attack was thrown in full, at
 *    full size, at the instant this helper runs. A transform is a purely DEFENSIVE ability; it
 *    changes WHEN the damage lands, not whether it was thrown. So the raw booking the funnel made
 *    a few lines above STANDS, and the entry below carries `perTickPreMitigation: 0` so the ticks
 *    that re-book the slice do not count it a second time.
 *
 * TWO WRONG SHAPES THIS REPLACES, both measured on a Voron defender (5,000 defence, 20,000-attack
 * attacker, 5-round window) against a plain defender's 100,000:
 *  1. Reverse the raw axis and let the ticks re-book WITHOUT a pre-mitigation figure (the shipped
 *     addendum-2 behaviour): the slice migrated onto the post axis and the figure collapsed to
 *     **24,993** — a defensive ability quartering its own owner's headline.
 *  2. Reverse the raw axis and re-book WITH the pre-mitigation figure in lockstep: better, but the
 *     deferral runs past the end of the window, so the ticks scheduled for rounds 6-8 never fire
 *     and the figure lands at **60,000**. Still lower than the plain defender's, still an
 *     inversion — just a quieter one. A window edge must not decide whether a hit was thrown.
 * Booking at THROW time is edge-free by construction: **100,000**, exactly the plain defender's.
 *
 * `perTickPreMitigation: 0` is LOAD-BEARING and must stay an explicit 0, never omitted: the tick
 * reader is `e.perTickPreMitigation ?? e.perTickAmount`, and `??` does not fall through on 0. Drop
 * the field and every transformed hit is counted twice on the raw axis.
 *
 * GUARD: `rounds` traces back to a parsed skill row (the ability's `turns`) or a hand-coded
 * constant (Hit Mitigation's fixed 3) — the former is untrusted input. `detectTransformToDot`
 * already rejects a non-positive parse at the source, but this is the single shared choke point
 * for both call sites, so it defends independently: a non-positive `rounds` here would push
 * `perTickAmount: damage / rounds` = `Infinity` (or a poisoned negative) into `genericDoTEntries`,
 * silently corrupting every downstream tick and HP derivation that reads it. Treat it as a no-op
 * instead — convert nothing, leave the hit to resolve normally — rather than throwing: a
 * malformed skill row must not crash a simulation.
 */
function convertHitToSelfDot(
    victim: CombatActor,
    sink: DamageAccountingSink,
    damage: number,
    rounds: number,
    /** The status store's application-sequence source (`StatusEngine.nextAppliedSeq`). */
    nextAppliedSeq: () => number,
    /** Who threw the hit being converted. Omitted/empty (an aggregate intake with no single
     *  attacker) leaves `dealtCreditId` absent, and every display reader falls back to
     *  `sourceId`. */
    attackerId?: string,
    /** Folds this conversion into the DoT an earlier conversion of the SAME hit created, instead
     *  of adding a second DoT. `key` names the hit; `entries` remembers which DoT each key made.
     *  Only Protection-redirected chunks pass it (owner ruling 2026-10-22: Meatshield gains ONE
     *  DoT per direct hit on an ally, however many Protection stacks or protected allies that hit
     *  touches, carrying the summed damage). A remembered DoT that has already ticked, or was
     *  cleansed, starts a fresh one. */
    coalesce?: { key: string; entries: Map<string, ActiveDoTStack> }
): number {
    if (rounds <= 0) return 0;
    const sameHit = coalesce ? coalesce.entries.get(coalesce.key) : undefined;
    if (
        sameHit &&
        sameHit.remainingRounds === rounds &&
        victim.genericDoTEntries.includes(sameHit)
    ) {
        sameHit.perTickAmount = (sameHit.perTickAmount ?? 0) + damage / rounds;
        sink.addIncoming(-damage, victim.id);
        return damage;
    }
    victim.genericDoTEntries.push({
        stacks: 1,
        tier: 0,
        remainingRounds: rounds,
        appliedSeq: nextAppliedSeq(),
        // The MECHANICS axis stays on the victim: a converted hit buys the attacker no leech.
        // `dealtCreditId` carries the DISPLAY axis — read `ActiveDoTStack.dealtCreditId`'s doc.
        sourceId: victim.id,
        ...(attackerId ? { dealtCreditId: attackerId } : {}),
        // Owner ruling 2026-09-03: a converted tick is NOBODY's damage dealt, so it buys the
        // CONVERTER no leech either — read `ActiveDoTStack.convertedFromHit`'s doc. Set here
        // rather than inferred from `sourceId === victim.id` or from `dealtCreditId`, neither of
        // which identifies a conversion on its own.
        convertedFromHit: true,
        perTickAmount: damage / rounds,
        // #358 ADDENDUM 3 (C4): this slice's raw contribution was ALREADY booked, at full size, by
        // the funnel's `addIncomingRaw` a few lines above the call site — see the block comment.
        // An explicit 0 (never omitted: the reader is `?? perTickAmount`) stops the re-booking
        // ticks from counting it a second time.
        perTickPreMitigation: 0,
    });
    if (coalesce) {
        coalesce.entries.set(coalesce.key, victim.genericDoTEntries.at(-1) as ActiveDoTStack);
    }
    sink.addIncoming(-damage, victim.id);
    return damage;
}
/**
 * TEST-ONLY. Counts turns — on EITHER side — that resolved **NO VICTIM**: an actor whose parsed
 * target names nobody living on the opposing board, so `selectTurnTarget` returns `tgt: undefined`
 * and the turn runs with every victim-derived read absent (contract §B: "there is no enemy", never
 * "an enemy with neutral stats").
 *
 * ONE RULE, ONE COUNTER (#335). There is no per-side stand-in victim object on either side, so one
 * counter covers both: an actor that resolves nobody runs a no-victim turn, it does not fall back
 * to the heal target.
 *
 * WHAT IT IS NOT. It is not a credit counter — nothing is booked on a no-victim turn by construction
 * (the damage assembly is victim-fenced, so the cast deals literal 0). It counts SELECTIONS, so it
 * moves on turns that go on to do plenty (a supporter's buff/shield/heal still lands) as well as on
 * turns that do almost nothing.
 *
 * Module-level and NOT reset per run: `__resetNoVictimTurnCount` is the test's job. Vitest isolates
 * modules per test FILE, so each file reads only its own runs.
 */
let noVictimTurnCount = 0;
export function __getNoVictimTurnCount(): number {
    return noVictimTurnCount;
}
export function __resetNoVictimTurnCount(): void {
    noVictimTurnCount = 0;
}
/**
 * TEST-ONLY EXECUTABLE TRIPWIRE: A TURN NEVER BINDS A DEAD VICTIM — ON EITHER SIDE.
 *
 * The property is `resolvePositionalTarget`'s, not any one call site's: it builds its `byCell`
 * from actors with `position !== undefined && currentHp > 0` (positionalBinding.ts) and EVERY one
 * of its return paths draws from that map or returns null — Concentrate Fire, Taunt, Provoke, the
 * stealth filter and `selectTargets` all read it. So a resolved victim is alive by construction.
 *
 * Measured HERE, at `selectTurnTarget`, because that is the resolver's ONLY production consumer
 * and every turn site (focus, walked team, enemy) goes through it — so one instrument covers
 * every side (#346).
 *
 *  • `dead` counts turns that bound a victim with `currentHp <= 0`. Zero is the claim.
 *  • `resolved` counts turns that bound a victim at all, and exists so the zero above is not the
 *    repo's fixture-vacuity defect in counter form. Both are incremented from the same two lines,
 *    so a `dead: 0` alongside a `resolved: > 0` proves the instrument is wired to a live site —
 *    the reading `dummyReachability.test.ts` asserts.
 *
 * Deliberately NOT a `throw`: the state is unconstructible today, but a throw at a turn head would
 * turn a future reachability change into a crash in a user's browser rather than a red test.
 *
 * ⚠️ WHAT THESE COUNTS DO NOT SEE. They sit on the arm that returns a RESOLVED victim, so a
 * fabricated-fallback arm added ahead of them — a `?? healTarget` shape — would bind a
 * victim they never count, and both numbers would read as if nothing happened. That class has its
 * own pin, which does not rely on a counter at all:
 * `noVictimEnemyBindsNobody.integration.test.ts` asserts that an ally-targeted enemy cast's
 * enemy-facing half lands on NOBODY (mutation-verified against exactly that fallback). Keep the two
 * separate: this instrument answers "was a bound victim ever dead", that one answers "was a victim
 * ever fabricated".
 *
 * Module-level and NOT reset per run: `__resetResolvedVictimTurnCounts` is the test's job. Vitest
 * isolates modules per test FILE, so each file reads only its own runs.
 */
let resolvedVictimTurns = 0;
let deadVictimTurns = 0;
export function __getResolvedVictimTurnCounts(): { resolved: number; dead: number } {
    return { resolved: resolvedVictimTurns, dead: deadVictimTurns };
}
export function __resetResolvedVictimTurnCounts(): void {
    resolvedVictimTurns = 0;
    deadVictimTurns = 0;
}

/**
 * §4.5 — does a direct hit by `actor` break the Stasis it lands on, right now?
 *
 * Two exemption forms, and this is the ONLY place that knows both:
 *  - `doesntBreakStasis` — the static, unconditional flag (Akula, Tygr).
 *  - `stasisBreakExemptWhen` — a GATE re-read at every break-mark (Zenith: "when this Unit has a
 *    shield its attacks do not reduce Stasis"). The attacker's shield pool is live state, so the
 *    answer can differ between two hits of the same cast; baking it into a boolean at actor
 *    construction would exempt the ship for the whole fight.
 *
 * The gate ctx is NEUTRAL apart from `selfShielded` (same construction as triggers.ts's
 * NEUTRAL_NAMES_CTX): `parseStasisBreakExemption` emits no other subject, and
 * `stasisBreakExemptionSubjects.test.ts` fails over the whole corpus the day one appears — a
 * subject this ctx does not carry would read as unmet and silently un-exempt the ship.
 */
function attackBreaksStasis(actor: CombatActor): boolean {
    if (actor.doesntBreakStasis) return false;
    const gate = actor.stasisBreakExemptWhen;
    if (gate === undefined) return true;
    return !conditionsMet(
        gate,
        buildRoundContext({
            selfBuffNames: [],
            landedEnemyDebuffCount: 0,
            corrosionStacks: 0,
            infernoStacks: 0,
            bombStacks: 0,
            effectiveCritRate: 0,
            selfShielded: actor.shieldPool > 0,
        })
    );
}

/**
 * The acting attacker's targeting bypasses, read live at each targeting site: its static
 * `ignoresTaunt` / `ignoresProvoke`, the timed `Rogue's Liberty` (rogueLiberty.ts, both), its
 * static `ignoresStealth`, and a control-immune attacker's bypass of all three forced-targeting
 * statuses and Stealth (`CombatActor.controlImmune`).
 */
function targetingBypassesOf(
    statusEngine: StatusEngine,
    actor: CombatActor
): Pick<
    PositionalActing,
    'ignoresTaunt' | 'ignoresProvoke' | 'ignoresStealth' | 'ignoresConcentrateFire'
> {
    const controlImmune = actor.controlImmune === true;
    const liberty = controlImmune || holdsRoguesLiberty(statusEngine, actor.id);
    return {
        ignoresTaunt: actor.ignoresTaunt || liberty,
        ignoresProvoke: actor.ignoresProvoke || liberty,
        ignoresStealth: actor.ignoresStealth || controlImmune,
        ignoresConcentrateFire: controlImmune,
    };
}

/** The acting attacker's full targeting context, read live: its bypasses
 *  ({@link targetingBypassesOf}), the unit that Provoked it, and its id. */
function targetingActingOf(statusEngine: StatusEngine, actor: CombatActor): PositionalActing {
    return {
        ...targetingBypassesOf(statusEngine, actor),
        provokedBy: provokerOf(statusEngine, actor.id),
        attackerId: actor.id,
    };
}

/**
 * The combat-engine turn loop (combat-system.md §10). Each round seeds a per-actor action
 * pool (one pending action each) and repeatedly selects the unacted actor with the highest
 * CURRENT effective speed (selectNextBySpeed) until the pool drains — every actor takes one
 * turn (plus any extra-action grants): the focus attacker (default speed 100) runs the full
 * damage/buff/DoT-application pipeline, and each real actor — team ships and the positioned
 * `enemyAttackers` alike — takes its own turn, ticking on it the DoT containers it carries (DoTs
 * tick at the start of the afflicted ship's turn). An enemy faster than the focus attacker
 * therefore acts first and, carrying no DoTs yet in round 1, defers its first tick to round 2.
 * Every turn in the pool belongs to a ship on the board — there is no stand-in `enemy` actor. The
 * round's RoundData row is assembled after all turns; events are write-only taps that never read
 * or change a sim value.
 */
export function runCombat(rawInput: CombatEngineInput): {
    rounds: RoundData[];
    rawTotals: {
        corrosion: number;
        inferno: number;
        detonation: number;
        totalSecondary: number;
        totalConditional: number;
        /**
         * Total generic (absolute-per-tick) DoT damage the FOCUS DEALT across all rounds, like the
         * other rawTotals. Fed by `convertHitToSelfDot` — Voron/Orel's `transform-incoming-to-dot`
         * and the name-keyed Hit Mitigation one-shot — so it is nonzero when the focus hits a
         * victim that CONVERTS the hit, and the ticks are credited back to the focus through the
         * entry's `dealtCreditId`. The focus transforming a hit it TOOK does not reach here: that
         * is incoming damage, and the per-victim tick credit is gated to enemy victims.
         *
         * The APPLIED-debuff path never reaches it either — the skill-text parser emits no
         * `type:'generic'` debuff.
         *
         * `DPSSimulationSummary` has no row of its own for this: `dpsSimulator` folds the same
         * damage into the Direct total (see `RoundData.genericDamage`).
         */
        generic: number;
    };
    // There is deliberately NO `enemyOutcome` (`survived` / `roundsToKill` / `finalHpPct`) on this
    // shape: a single scalar cannot describe a multi-enemy roster without silently describing only
    // one member of it. A caller that wants an enemy's outcome taps `ship-destroyed` (as
    // `dpsSimulator` does) or reads `RoundData.perActorIncoming` — both are per-actor.
    /** Healing-mode accounting (additive — present ONLY when healTargetId is set). */
    healing?: { rounds: HealingRoundEngine[]; destroyedRound?: number };
} {
    /**
     * The ONE accommodation boundary. Everything below this line sees a fully positional
     * world — every actor has a slot and active targeting — regardless of how under-specified the
     * caller's input was. Rebinding to `input` means every existing `input.x` read below picks up
     * the normalized values with no further edits.
     *
     * Deliberately the FIRST statement: actor construction (`createActor`, ~line 1779) consumes
     * `input.position`, and `teamTargetById` / `enemyTargetById` consume the target axes.
     */
    const input = normalizeCombatRoster(rawInput);
    const {
        attack,
        crit,
        critDamage,
        defensePenetration,
        chargeCount,
        // shipSkills is intentionally NOT destructured here — the cast/reactive split below
        // rebinds `shipSkills` to the cast-only subset (partitionReactiveAbilities).
        // There are no `enemyDefense` / `enemyHp` / `enemySecurity` / `enemySpeed` fields on
        // `CombatEngineInput`: a victim's real HP/defence come from the positioned
        // `enemyAttackers` roster, per actor.
        numRounds,
        selfBuffs,
        enemyDebuffs,
        hasChargedSkill,
        startCharged,
        affinityDamageModifier,
        affinityCritCap,
        affinityCritPenalty,
        defence,
        hp,
        hacking,
        security,
        allyChargePerRound,
        enemyType,
        speed,
        bus: externalBus,
    } = input;

    // Every team actor walks: synthesize an empty-kit walk for any buff-only actor, so there is no
    // non-walked-team branch downstream. Single const → every downstream teamActors read
    // (teamCombatActors, teamRuntimeById, teamSources, lookups, hp/defence defaults) sees the
    // normalized roster.
    const teamActors = normalizeTeamActorsToWalked(input.teamActors ?? []);

    // Internal bus — always created. Reactive listeners attach here. When an
    // external bus is provided it is a pure WRITE-ONLY tap: each emit fans out to the
    // external bus FIRST (its listeners stay write-only, registered before the engine's
    // own reactive listeners), then to the internal bus. Everything that flowed through
    // `bus?` now flows through this unconditional `bus`.
    const internalBus = createEventBus();
    const bus: CombatEventBus = externalBus
        ? {
              on: internalBus.on,
              emit: (e) => {
                  externalBus.emit(e);
                  internalBus.emit(e);
              },
          }
        : internalBus;

    // Cast/reactive split. Live-trigger buff/debuff/dot/charge abilities are
    // EXCLUDED from every on-cast pipeline (the registration loop + runPlayerTurn) and
    // instead registered as reactive listeners in slot/text order. Everything else stays
    // on-cast — including any non-buff/debuff/dot/charge ability carrying a live trigger
    // value (the executor only supports those four types).
    const { castSkills: shipSkills, reactiveAbilities } = partitionReactiveAbilities(
        input.shipSkills
    );

    // Actors. The focus attacker (default speed 100) takes the first turn each round unless a real
    // actor outspeeds it. Every actor carries its OWN DoT containers and ticks them at the start of
    // its own turn; no actor holds a fight-wide container on another's behalf (`dotCarrierActors`
    // — what the round row REPORTS — is exactly the positioned enemy attackers). Speeds are
    // configurable per actor, so an enemy faster than the focus attacker acts before that
    // attacker's first DoT application and has nothing to tick in round 1 (lastAttackerCtx is
    // undefined on its round-1 turn), delaying the first tick to round 2.
    const attacker = createActor({
        id: 'attacker',
        side: 'player',
        kind: 'attacker',
        stats: {
            attack,
            crit,
            critDamage,
            defensePenetration,
            shieldPenetration: input.shieldPenetration ?? 0,
            defence,
            hp,
            speed: speed ?? 100,
            // Base hacking — base for effectiveStatsOf.hacking and the attacker term of
            // `liveDebuffLandingChance`.
            hacking,
            // Focus actor's own security — base for effectiveStatsOf.security (stats-snapshot
            // display) and the live debuff-landing recompute when the focus is targeted.
            security,
        },
        chargeCount,
        startCharged,
        position: input.position,
        footprint: input.footprint,
        isBoss: input.isBoss,
        shipId: input.shipId,
        ignoresTaunt: input.ignoresTaunt,
        ignoresProvoke: input.ignoresProvoke,
        ignoresStealth: input.ignoresStealth,
        doesntBreakStasis: input.doesntBreakStasis,
        stasisBreakExemptWhen: input.stasisBreakExemptWhen,
        chargeLossImmune: input.chargeLossImmune,
        alwaysCrits: input.shipSkills.alwaysCrits,
        alwaysLandsDebuffs: input.shipSkills.alwaysLandsDebuffs,
        controlImmune: input.shipSkills.controlImmune,
        dotImmune: input.shipSkills.dotImmune,
        damageImmune: input.shipSkills.damageImmune,
        debuffImmune: input.shipSkills.debuffImmune,
        purgeImmune: input.shipSkills.purgeImmune,
        affinity: input.affinity,
        preFight: input.preFight,
    });
    // NO enemy-side counterpart to the focus attacker is built here, deliberately. There is no
    // stand-in `enemy` actor and no fight-wide enemy scalar on `CombatEngineInput`: a victim's real
    // HP/defence/security/speed come from its own `enemyAttackers` roster entry. The literal
    // `'enemy'` exists only as `SENTINEL_ENEMY_ACTOR_ID` (see its doc) — an id for the side-wide
    // scheduled-debuff BUCKET, not an actor. Do not reintroduce a stand-in actor, or a scalar, to
    // describe "the enemy" fight-wide.

    // The reported actor. Internal — the DPS adapter's attacker. The engine core
    // keys on this, never on the literal 'attacker' (end-state rule, spec).
    const focusActorId = 'attacker';

    // The full player-id universe for ally-target routing: the focus actor FIRST,
    // then every team actor in INPUT ORDER. This order is FIXED (independent of which actor
    // casts an ally buff) so per-recipient application order is deterministic across the run.
    // For an attacker-only run this is just ['attacker'] → ally/all-allies collapse to the
    // owner. NOTE: it lists EVERY team actor, including one carrying no walked statuses — such an
    // actor is still a valid ally recipient of another actor's all-allies buff (status maps are
    // lazy-created per owner).
    const playerIds = [focusActorId, ...teamActors.map((t) => t.id)];

    // #363: actor id → faction, for `factionFilter`'d ally scopes (Fuying's Tianchen Stealth
    // grant). Side-agnostic BY KEY, exactly like roleByActorId/nameByActorId (built further
    // down): seeded from the focus actor, every walked team actor, and every enemy attacker, so
    // an ENEMY-side Fuying scopes to enemy Tianchen allies with no mirrored branch and no `side`
    // check. An actor absent from this map has an UNKNOWN faction and never matches a filter
    // (conservative) — the same contract roleByActorId/matchesRoleCategory already run on.
    // Populated by every caller that supplies factions — the healing team sim AND the DPS
    // calculator's team-actor mode alike, both of which have real casting allies a faction-scoped
    // grant needs to reach. Left empty only for a genuinely single-ship run (no picked ship, or a
    // manual actor/config with no faction data), where there is no ally to narrow anyway.
    //
    // Hoisted here (rather than built alongside roleByActorId/nameByActorId, its siblings) so it
    // exists BEFORE the attacker/team-actor `registerActorAbilityStatuses` calls and the
    // `buildEnemyPlayerActorRuntime` call below — all three now thread it through so the
    // aura/accumulating registration fan-out and the passive combat-start seed also honour
    // `factionFilter`, not just the timed cast-path loop in playerTurn.ts.
    const factionByActorId = new Map<string, FactionName>();
    if (input.faction) factionByActorId.set(focusActorId, input.faction);
    for (const t of teamActors) if (t.faction) factionByActorId.set(t.id, t.faction);
    for (const e of input.enemyAttackers ?? [])
        if (e.faction) factionByActorId.set(e.id, e.faction);
    const factionOf = (id: string): FactionName | undefined => factionByActorId.get(id);

    // Board-adjacency resolver for the REGISTRATION-time fan-out of aura/accumulating
    // `adjacent-allies` grants (Centurion's charged Core Charge I is the corpus instance).
    //
    // Why a second resolver rather than `sideCtx.adjacentAllyIdsFor`: that one is built from the
    // live `CombatActor` roster much further down, and the registration calls run before it
    // exists. This one reads the INPUT positions, which are static for the whole fight — the only
    // thing it cannot see is a neighbour dying later, and a standing aura/accum store on a dead
    // actor is inert anyway. Timed statuses do NOT use this: they carry `allyScope` and are
    // narrowed against the live roster at application time (playerTurn's per-slot loop), which is
    // strictly better where it is available.
    //
    // Hoisted alongside `factionOf` for the same reason and threaded to the same three callers,
    // so both sides narrow identically (an enemy Centurion's neighbours are enemy actors).
    const placementByActorId = new Map<string, CellOccupant>([
        [focusActorId, { position: input.position, footprint: input.footprint }],
        ...teamActors.map((t) => [t.id, { position: t.position, footprint: t.footprint }] as const),
        ...(input.enemyAttackers ?? []).map(
            (e) => [e.id, { position: e.position, footprint: e.footprint }] as const
        ),
    ]);
    /** `sideIds` is the owner's OWN side in fixed source order (playerIds / enemyIds). */
    const staticAdjacentAllyIdsFor = (sideIds: string[]) => (ownerId: string) =>
        adjacentAllyIds(
            ownerId,
            sideIds.map((id) => ({ id, ...placementByActorId.get(id) }))
        );

    // Team actors. Real speed-ordered actors carrying their own charge cadence;
    // they deal no damage and hold no DoTs/statuses (their buff grants sit on the attacker/
    // enemy via the status engine's per-source timed sets). For a WALKED team actor the real
    // combat stats come from the walk bundle (so the heal target's `currentHp` starts at its
    // true max HP — healing mode needs it); the only combat-actor `stats` reads in the engine
    // are turn-order speed (already real) and `currentHp`'s seeding from `stats.hp` (the heal
    // target). runPlayerTurn reads every stat from the RUNTIME, not the actor — so populating
    // real stats here changes no DPS behaviour. A LEGACY team actor (no walk) keeps the dummy
    // stats it always had.
    const teamCombatActors = teamActors.map((t) =>
        createActor({
            id: t.id,
            side: 'player',
            kind: 'team',
            stats: t.walk
                ? {
                      /* eslint-disable no-restricted-syntax -- builds the actor's base stats from the walked team-actor input; live reads fold buffs over these */
                      attack: t.walk.stats.attack,
                      crit: t.walk.stats.crit,
                      critDamage: t.walk.stats.critDamage,
                      defensePenetration: t.walk.stats.defensePenetration,
                      shieldPenetration: t.walk.stats.shieldPenetration ?? 0,
                      defence: t.walk.stats.defence,
                      hp: t.walk.stats.hp,
                      speed: t.speed,
                      hacking: t.walk.stats.hacking,
                      security: t.walk.stats.security,
                      /* eslint-enable no-restricted-syntax */
                  }
                : {
                      attack: 0,
                      crit: 0,
                      critDamage: 0,
                      defensePenetration: 0,
                      shieldPenetration: 0,
                      defence: 0,
                      hp: 1,
                      speed: t.speed,
                  },
            chargeCount: t.chargeCount,
            startCharged: t.startCharged,
            position: t.position,
            footprint: t.footprint,
            isBoss: t.isBoss,
            shipId: t.shipId,
            ignoresTaunt: t.ignoresTaunt,
            ignoresProvoke: t.ignoresProvoke,
            ignoresStealth: t.ignoresStealth,
            doesntBreakStasis: t.doesntBreakStasis,
            stasisBreakExemptWhen: t.stasisBreakExemptWhen,
            chargeLossImmune: t.chargeLossImmune,
            alwaysCrits: t.walk?.shipSkills.alwaysCrits,
            alwaysLandsDebuffs: t.walk?.shipSkills.alwaysLandsDebuffs,
            controlImmune: t.walk?.shipSkills.controlImmune,
            dotImmune: t.walk?.shipSkills.dotImmune,
            damageImmune: t.walk?.shipSkills.damageImmune,
            debuffImmune: t.walk?.shipSkills.debuffImmune,
            purgeImmune: t.walk?.shipSkills.purgeImmune,
            // RAW affinity rides on the walk bundle (set by the adapter from TeamActorInput.affinity
            // — the SAME source as the walk's affinityDamageModifier). Legacy (no walk) → undefined.
            affinity: t.walk?.affinity,
            preFight: t.preFight,
        })
    );

    // Per-team-actor parsed positional target. The team actor's `position`
    // already rides on its CombatActor (createActor above), but its parsed `target`
    // lives only on the TeamActorEngineInput — thread it to the team-turn call site by
    // id. Empty for every non-positional input (no team actor passes a target) → the
    // gated branch never fires and the legacy binding is used.
    const teamTargetById = new Map<string, ParsedTarget>();
    for (const t of teamActors) {
        if (t.target) {
            teamTargetById.set(t.id, t.target);
        }
    }

    // Per-team-actor parsed positional pattern, mirroring teamTargetById. The pattern
    // lives only on the TeamActorEngineInput — thread it to the team-turn call site by id for the
    // positional apply path. `normalizeCombatRoster` fills every team actor's target and pattern
    // before this runs, so both maps are fully populated for every caller.
    const teamPatternById = new Map<string, ParsedPattern>();
    for (const t of teamActors) {
        if (t.pattern) {
            teamPatternById.set(t.id, t.pattern);
        }
    }
    const teamChargedPatternById = new Map<string, ParsedPattern>();
    for (const t of teamActors) {
        const cp = t.chargedPattern ?? t.pattern;
        if (cp) teamChargedPatternById.set(t.id, cp);
    }
    // Per-team-actor parsed CHARGED target selection, mirroring teamChargedPatternById.
    // Falls back to the active `target` when unset (chargedTarget absent).
    const teamChargedTargetById = new Map<string, ParsedTarget>();
    for (const t of teamActors) {
        const ct = t.chargedTarget ?? t.target;
        if (ct) teamChargedTargetById.set(t.id, ct);
    }

    // Per-enemy-attacker parsed positional target (side-symmetric). The enemy's
    // `position` already rides on its CombatActor (buildEnemyPlayerActorRuntime → createActor),
    // but its parsed `target` lives only on the EnemyActorInput — thread it to the enemy-turn
    // call site by id, mirroring teamTargetById. `normalizeCombatRoster` fills a target for every
    // supplied enemy and throws on an empty roster, so this map holds one entry per enemy on
    // EVERY run and is never empty.
    const enemyTargetById = new Map<string, ParsedTarget>();
    for (const e of input.enemyAttackers ?? []) {
        if (e.target) {
            enemyTargetById.set(e.id, e.target);
        }
    }

    // Per-enemy-attacker parsed positional pattern, mirroring enemyTargetById /
    // teamPatternById. The pattern lives only on the EnemyActorInput — thread it to the enemy-turn
    // call site by id for the positional apply path. As with enemyTargetById above,
    // `normalizeCombatRoster` fills a pattern for every supplied enemy.
    const enemyPatternById = new Map<string, ParsedPattern>();
    for (const e of input.enemyAttackers ?? []) {
        if (e.pattern) {
            enemyPatternById.set(e.id, e.pattern);
        }
    }
    const enemyChargedPatternById = new Map<string, ParsedPattern>();
    for (const e of input.enemyAttackers ?? []) {
        const cp = e.chargedPattern ?? e.pattern;
        if (cp) enemyChargedPatternById.set(e.id, cp);
    }
    // Per-enemy-attacker parsed CHARGED target selection, mirroring
    // enemyChargedPatternById. Falls back to the active `target` when unset.
    const enemyChargedTargetById = new Map<string, ParsedTarget>();
    for (const e of input.enemyAttackers ?? []) {
        const ct = e.chargedTarget ?? e.target;
        if (ct) enemyChargedTargetById.set(e.id, ct);
    }

    // Deterministic event gates — replace Math.random / expected-value math so
    // identical inputs always produce identical output. Crit uses one gate PER
    // ACTION STREAM so the charged hit crits at exactly the crit rate regardless
    // of how the charge cadence aligns with the crit schedule (no aliasing).
    // Declared BEFORE the status engine so the landing hook can close over the
    // debuff-landing gate (timed enemy applications draw it once).
    const activeCritGate = makeRateGate(`${focusActorId}:active-crit`);
    const chargedCritGate = makeRateGate(`${focusActorId}:charged-crit`);
    // Heal crit gates: SEPARATE streams from the damage crit gates (drawing from those would
    // shift a heal-carrying ship's damage-crit schedule). Per-actor isolation.
    const activeHealCritGate = makeRateGate(`${focusActorId}:active-heal-crit`);
    const chargedHealCritGate = makeRateGate(`${focusActorId}:charged-heal-crit`);
    const debuffLandingGate = makeRateGate(`${focusActorId}:landing`);
    const extendChanceGate = makeRateGate(`${focusActorId}:extend`);

    // Affinity-based ('apply') debuffs always hit EXCEPT at an affinity disadvantage,
    // where they are resisted (combat-system.md hit-check). affinityDamageModifier is
    // -25 only on a disadvantage matchup. Constant for the whole run.
    const affinityDisadvantage = affinityDamageModifier < 0;

    // Landing decision for a TIMED enemy application (drawn ONCE at application time):
    // 'apply' (affinity-based) → lands unless at an affinity disadvantage, no gate draw;
    // 'inflict' (and unmarked) → draws the hacking-vs-security landing gate. Threaded
    // into the status engine for scheduled timed enemy upserts (sourceFired) and reused
    // by the engine for ability-sourced timed enemy applications below.
    // Reads the attacker runtime's LIVE per-target landing chance (set each turn by
    // runPlayerTurn). Only invoked at turn time (after attackerRuntime is defined below), so the
    // forward reference is safe. `?? 1` is a neutral guard for a read before the first turn.
    const landsTimedEnemyApplication = (
        application?: 'inflict' | 'apply',
        targetAffinity?: AffinityName,
        targetLandingChance?: number
    ): boolean =>
        application === 'apply'
            ? // Target-aware: when the ACTUAL target's affinity is supplied, re-resolve the
              // applier's RAW affinity (input.affinity, same value fed to attackerAffinity) vs that
              // target — an 'apply' lands UNLESS the applier is at a disadvantage. Absent
              // (DPS/unit mode, single representative opponent) → the static flag.
              targetAffinity !== undefined
                ? getAffinityMatchup(input.affinity, targetAffinity) !== 'disadvantage' ||
                  landsDespiteAffinity(attacker)
                : !affinityDisadvantage
            : // Per-victim chance when the caller knows its victim (the reactive path);
              // the cached turn-target chance otherwise (the cast path).
              debuffLandingGate(
                  targetLandingChance ?? attackerRuntime.liveDebuffLandingChance ?? 1
              );

    // Boost gear set: per-owner buff-duration extension. Built from the RAW ShipSkills (which
    // already carry the BOOST passive merged by buildShipAbilitiesWithEquipment at the page
    // level) BEFORE the status engine is constructed — the runtime-derived ability maps
    // (incomingAbilitiesById etc.) aren't built until much later. Covers all actors
    // team-agnostically: attacker + walked team allies + enemy attackers.
    const buffDurationExtensionByOwner = buildBuffDurationExtensionByOwner([
        { id: 'attacker', shipSkills: input.shipSkills },
        ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
        ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
    ]);
    // Viral gear set: per-owner DoT-duration extension, over the same actor set.
    const dotDurationExtensionByOwner = buildDotDurationExtensionByOwner([
        { id: 'attacker', shipSkills: input.shipSkills },
        ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
        ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
    ]);

    // Per-actor-id map of this actor's PASSIVE `all-allies`-
    // targeted `modifier` abilities (Lodolite's "+15% to enemies with Concentrate Fire/
    // Stealth", Panguan's "+40% to Stealthed allies"). Only PASSIVE-slot abilities are
    // gathered — an aura is a standing kit property, not tied to the owner's firing skill
    // this turn (mirrors how runPlayerTurn reads its OWN modifierAbilities from
    // firingSkill + passiveSkill, but a non-acting ally never has a "firing skill" this
    // round). Filtered to `target === 'all-allies'` — a `self`-targeted modifier already
    // lives only in its owner's own list and must not leak to teammates. Keyed by the SAME
    // actor set as `buffDurationExtensionByOwner` immediately above (attacker + walked team
    // + enemy attackers) so distribution covers both sides symmetrically. `buildTurnArgs`
    // below unions each acting actor's LIVING same-side allies (excluding itself, via
    // `sameSideLivingFor`) through this map every turn.
    const allAlliesModifierAbilitiesOf = (skills?: ShipSkills): Ability[] =>
        (skills?.slots.find((s) => s.slot === 'passive')?.abilities ?? []).filter(
            (a) => a.type === 'modifier' && a.target === 'all-allies'
        );
    const allAlliesModifierAbilitiesById = new Map<string, Ability[]>(
        [
            { id: 'attacker', shipSkills: input.shipSkills },
            ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
            ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
        ].map(({ id, shipSkills }) => [id, allAlliesModifierAbilitiesOf(shipSkills)] as const)
    );

    // Per-actor-id map of each actor's own `outgoingDamageSeparate` modifiers (Arcane Siege), for
    // the hits thrown outside the turn loop (`effectiveOutgoingStatsOf`). Same actor set as the
    // aura map above, both sides.
    const separateOutgoingModifiersById = new Map<string, Ability[]>(
        [
            { id: 'attacker', shipSkills: input.shipSkills },
            ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
            ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
        ].map(({ id, shipSkills }) => [id, separateOutgoingModifiersOf(shipSkills)] as const)
    );
    // Same actor set: each actor's own passive `outgoingDamage` modifiers a reactive proc reads.
    const reactiveOutgoingModifiersById = new Map<string, Ability[]>(
        [
            { id: 'attacker', shipSkills: input.shipSkills },
            ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
            ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
        ].map(({ id, shipSkills }) => [id, reactiveOutgoingModifiersOf(shipSkills)] as const)
    );
    // Same actor set: each actor's own passive crit, crit-power and penetration modifiers a
    // counter or reactive proc reads.
    const reactiveCritPenModifiersById = new Map<string, Ability[]>(
        [
            { id: 'attacker', shipSkills: input.shipSkills },
            ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
            ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
        ].map(({ id, shipSkills }) => [id, reactiveCritPenModifiersOf(shipSkills)] as const)
    );

    // Same actor set: each actor's standing passive `attack` modifiers an out-of-turn repair or
    // shield sized from attack reads (`liveOwnAttackOf`).
    const standingAttackModifiersById = new Map<string, Ability[]>(
        [
            { id: 'attacker', shipSkills: input.shipSkills },
            ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
            ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
        ].map(({ id, shipSkills }) => [id, standingAttackModifiersOf(shipSkills)] as const)
    );

    // Same actor set: each actor's passive DoT, detonation and bomb-splash modifiers, which a DoT
    // or Bomb it inflicts outside its cast freezes (`liveInflictionStatsOf`).
    const standingDotModifiersById = new Map<string, Ability[]>(
        [
            { id: 'attacker', shipSkills: input.shipSkills },
            ...teamActors.map((t) => ({ id: t.id, shipSkills: t.walk?.shipSkills })),
            ...(input.enemyAttackers ?? []).map((e) => ({ id: e.id, shipSkills: e.shipSkills })),
        ].map(({ id, shipSkills }) => [id, standingDotModifiersOf(shipSkills)] as const)
    );

    // Incremental status machine — replaces the precomputed computeBuffTimeline array.
    const statusEngine = createStatusEngine({
        selfBuffs,
        enemyDebuffs,
        // Team actors' buff lists keyed to their own turns (per-source timed sets).
        teamSources: teamActors.map((t) => ({
            sourceId: t.id,
            selfBuffs: t.selfBuffs,
            enemyDebuffs: t.enemyDebuffs,
        })),
        landsTimedEnemyApplication: (buff) => landsTimedEnemyApplication(buff.application),
        buffDurationExtensionFor: (casterId) => buffDurationExtensionByOwner.get(casterId) ?? 0,
        dotDurationExtensionFor: (ownerId) => dotDurationExtensionByOwner.get(ownerId) ?? 0,
        __testDisableOutclassSkip: input.__testDisableOutclassSkip,
    });

    // TEST-ONLY: expose the live status engine so a test can read settled self/enemy state after
    // the run (e.g. cast-path purge removal). Inert in production (field never set).
    input.__testTapStatusEngine?.(statusEngine);

    // Register the attacker's own buff/debuff abilities for in-loop application with live
    // condition gating. These flow from ShipSkills directly — the page does NOT feed converted
    // SelectedGameBuff arrays into the sim (no double-count). The attacker registers
    // FIRST; walked team actors register AFTER, in input order — fixed order = determinism.
    const { timedSelfBySlot, timedEnemyBySlot } = registerActorAbilityStatuses(
        shipSkills,
        statusEngine,
        'attacker',
        playerIds,
        // Heal target (healing mode) — narrows a single-`ally` Cheat-Death-family firing-slot
        // grant to the tank. Undefined in DPS mode → falls back to the caster.
        input.healTargetId,
        factionOf,
        staticAdjacentAllyIdsFor(playerIds)
    );

    // Lookup maps (moved from simulateDPS) — expand the snapshot's buff names back
    // into the underlying SelectedGameBuff effects.
    // Include team-actor buffs: their snapshot entries (applied on team turns) must
    // expand back to their underlying effects exactly like attacker-scheduled ones.
    const selfBuffLookup = new Map<string, SelectedGameBuff[]>();
    for (const b of [...selfBuffs, ...teamActors.flatMap((t) => t.selfBuffs)]) {
        const existing = selfBuffLookup.get(b.buffName) ?? [];
        selfBuffLookup.set(b.buffName, [...existing, b]);
    }
    // Each source's own self picks, keyed by the id `sourceFired` receives for it — see
    // `PlayerActorRuntime.scheduledSelfBuffsBySource`.
    const scheduledSelfBuffsBySource = new Map<string, SelectedGameBuff[]>([
        ['attacker', selfBuffs],
        ...teamActors.map((t) => [t.id, t.selfBuffs] as [string, SelectedGameBuff[]]),
    ]);
    const enemyDebuffLookup = new Map<string, SelectedGameBuff[]>();
    for (const b of [...enemyDebuffs, ...teamActors.flatMap((t) => t.enemyDebuffs)]) {
        const existing = enemyDebuffLookup.get(b.buffName) ?? [];
        enemyDebuffLookup.set(b.buffName, [...existing, b]);
    }

    // Attacker runtime — everything the focus actor's turns close over, built once.
    // The attacker carries the top-level inputs, the global merged lookups, and the
    // shared gates. Walked team runtimes come from TeamActorInput with their
    // own gate instances and empty lookups. The engine core keys on runtime/actor ids.
    const attackerRuntime: PlayerActorRuntime = {
        actor: attacker,
        focus: attacker.id === focusActorId,
        castSkills: shipSkills,
        reactiveAbilities,
        timedSelfBySlot,
        timedEnemyBySlot,
        hasChargedSkill,
        attack,
        crit,
        critDamage,
        defensePenetration,
        defence,
        hp,
        healModifier: input.healModifier ?? 0,
        affinityDamageModifier,
        affinityCritCap,
        affinityCritPenalty,
        affinityDisadvantage,
        // RAW focus affinity — sourced from the SAME input.affinity the page resolved into the
        // pre-resolved affinityDamageModifier above, so the two never disagree. Positional
        // plumbing: read by victimHitDamage for per-victim re-resolution. Undefined →
        // neutral 'antimatter' default downstream.
        attackerAffinity: input.affinity,
        allyChargePerRound,
        activeCritGate,
        chargedCritGate,
        activeHealCritGate,
        chargedHealCritGate,
        debuffLandingGate,
        extendChanceGate,
        landsTimedEnemyApplication,
        selfBuffLookup,
        scheduledSelfBuffsBySource,
        enemyDebuffLookup,
    };

    // Walked team runtimes. For each team input with a `walk` bundle, build a
    // PlayerActorRuntime so its real turns run the full runPlayerTurn pipeline. Each gets
    // its OWN gate instances (determinism isolation — its draws never interleave with the
    // attacker's or another team actor's), its own landing closure (its affinity disadvantage
    // + its landing gate + its chance), stats from the walk bundle, focus=false, and EMPTY
    // lookups (its walked statuses carry their effects in payloads — no scheduled-buff lookup
    // expansion). Registration order: attacker first (above), then team actors in input order
    // (the loop order here) — fixed order = determinism. The team combat actor (turn-order
    // carrier) is matched by index to its input.
    const teamRuntimeById = new Map<string, PlayerActorRuntime>();
    teamActors.forEach((t, i) => {
        if (!t.walk) return;
        const w = t.walk;
        const teamActor = teamCombatActors[i];
        // Cast/reactive split per walked actor. Reactive abilities are PARTITIONED here and
        // stored on the runtime; `reactivePerOwner` further down registers them per owner
        // without re-partitioning.
        const { castSkills: teamCastSkills, reactiveAbilities: teamReactive } =
            partitionReactiveAbilities(w.shipSkills);
        // Register this walked actor's cast buff/debuff abilities under its own owner id
        // (AFTER the attacker — see the registration-order note above).
        const teamTimed = registerActorAbilityStatuses(
            teamCastSkills,
            statusEngine,
            t.id,
            playerIds,
            // Same carve-out narrowing as the attacker — a walked healer's single-`ally`
            // Cheat-Death-family grant lands on the heal target.
            input.healTargetId,
            factionOf,
            staticAdjacentAllyIdsFor(playerIds)
        );
        const teamAffinityDisadvantage = w.affinityDamageModifier < 0;
        // Own gate instances — separate draw streams so a team actor's crit/landing/extend
        // rolls are isolated from the attacker's deterministic schedule. Keyed by this team
        // actor's own id + purpose — see the enemy/focus gates above for the
        // same convention.
        const teamActiveCritGate = makeRateGate(`${t.id}:active-crit`);
        const teamChargedCritGate = makeRateGate(`${t.id}:charged-crit`);
        const teamActiveHealCritGate = makeRateGate(`${t.id}:active-heal-crit`);
        const teamChargedHealCritGate = makeRateGate(`${t.id}:charged-heal-crit`);
        const teamDebuffLandingGate = makeRateGate(`${t.id}:landing`);
        const teamExtendChanceGate = makeRateGate(`${t.id}:extend`);
        // Reads this team actor's runtime LIVE per-target landing chance (set each
        // turn by runPlayerTurn). Invoked only at turn time (after `runtime` below is defined),
        // so the forward reference is safe. `?? 1` is a neutral guard for a pre-first-turn read.
        const teamLandsTimedEnemyApplication = (
            application?: 'inflict' | 'apply',
            targetAffinity?: AffinityName,
            targetLandingChance?: number
        ): boolean =>
            application === 'apply'
                ? // Target-aware (mirrors the attacker closure): when the ACTUAL target's affinity
                  // is supplied, re-resolve THIS team actor's RAW affinity (w.affinity) vs that
                  // target — an 'apply' lands UNLESS this actor is at a disadvantage. Absent
                  // (DPS/unit mode, single representative opponent) → the static flag.
                  targetAffinity !== undefined
                    ? getAffinityMatchup(w.affinity, targetAffinity) !== 'disadvantage' ||
                      landsDespiteAffinity(teamActor)
                    : !teamAffinityDisadvantage
                : // Mirrors the attacker closure — per-victim chance from the reactive
                  // path, cached turn-target chance for the cast path.
                  teamDebuffLandingGate(
                      targetLandingChance ?? runtime.liveDebuffLandingChance ?? 1
                  );
        const runtime: PlayerActorRuntime = {
            actor: teamActor,
            focus: teamActor.id === focusActorId, // always false today (focus = attacker)
            castSkills: teamCastSkills,
            reactiveAbilities: teamReactive, // stored here; registered by reactivePerOwner
            timedSelfBySlot: teamTimed.timedSelfBySlot,
            timedEnemyBySlot: teamTimed.timedEnemyBySlot,
            hasChargedSkill: w.hasChargedSkill,
            /* eslint-disable no-restricted-syntax -- builds the actor's base stat runtime from the walked team-actor input; live reads fold buffs over these */
            attack: w.stats.attack,
            crit: w.stats.crit,
            critDamage: w.stats.critDamage,
            defensePenetration: w.stats.defensePenetration,
            defence: w.stats.defence,
            /* eslint-enable no-restricted-syntax */
            hp: w.stats.hp,
            healModifier: w.healModifier ?? 0,
            affinityDamageModifier: w.affinityDamageModifier,
            affinityCritCap: w.affinityCritCap,
            affinityCritPenalty: w.affinityCritPenalty,
            affinityDisadvantage: teamAffinityDisadvantage,
            // RAW affinity — sourced from the SAME w.affinity (TeamActorInput.affinity) the adapter
            // fed to computeAffinityModifiers for w.affinityDamageModifier, so the two never
            // disagree. Positional plumbing: read by victimHitDamage. Undefined →
            // neutral 'antimatter' default downstream.
            attackerAffinity: w.affinity,
            allyChargePerRound: undefined, // attacker-only manual input
            activeCritGate: teamActiveCritGate,
            chargedCritGate: teamChargedCritGate,
            activeHealCritGate: teamActiveHealCritGate,
            chargedHealCritGate: teamChargedHealCritGate,
            debuffLandingGate: teamDebuffLandingGate,
            extendChanceGate: teamExtendChanceGate,
            landsTimedEnemyApplication: teamLandsTimedEnemyApplication,
            // Lookup asymmetry by design:
            //  - selfBuffLookup empty: scheduled SELF lists are attacker-granted (the attacker
            //    runtime owns them). A walked actor's self snapshot carries only payload entries
            //    (timedAbilityStatuses / activeAbilityStatuses fold those directly) — there are no
            //    scheduled SelectedGameBuff self-names to expand for this actor.
            //  - enemyDebuffLookup = the engine's GLOBAL map (global enemy picker + every team's
            //    manual enemyDebuffs): the enemy-side scheduled debuffs are SHARED across all
            //    player turns, so the team actor's own damage fold must expand them too. An empty
            //    map here silently zeroes those stat effects on the team's own turn (the attacker
            //    runtime holds the same global map, so attacker turns were already correct).
            selfBuffLookup: new Map(),
            scheduledSelfBuffsBySource: new Map(),
            enemyDebuffLookup,
        };
        teamRuntimeById.set(t.id, runtime);
    });

    // Whether ANY walked team actor exists — controls whether RoundData.teamDamage is set
    // (undefined for an attacker-only run).
    const hasWalkedTeam = teamRuntimeById.size > 0;

    // All player actors (attacker + team turn-order carriers) — the universe ally-charge grants
    // bump. Built once. Used by `actorsBySide`/`bySide` below.
    const allPlayerActors = [attacker, ...teamCombatActors];

    // Live effective speed for ANY actor on EITHER side — the turn loop orders by this, via
    // `selectNextBySpeed`. Effective speed =
    // baseSpeed × (1 + Σ speedBuff% / 100), where baseSpeed is the actor's construction-time
    // stats.speed and the speedBuff% is folded LIVE from the status engine so a Speed Up/Down
    // applied mid-combat is reflected. Two sources are summed (corpus scope:
    // every corpus speed buff — Speed Up I/II/III, Speed Down I/II, XAOC Swiftness I/II/III — is
    // an UNCONDITIONAL timed status grant; there is NO conditional/gated speed buff, NO
    // always-active/aura speed buff, and NO standing speed modifier, so the ctx-gated
    // activeAbilityStatuses path is intentionally omitted):
    //   1. Scheduled self-buffs: snapshot(id).activeSelfBuffs expanded via selfBuffLookup.
    //   2. Timed ability statuses: timedAbilityStatuses('self', id) payloads.
    // Both fold through toSimBuffs → calculateBuffTotals, taking only .speedBuff. snapshot(id)
    // and timedAbilityStatuses('self', id) are keyed by owner id, so this is correct for any
    // actor regardless of side. Effective speed is UNCAPPED (magnitude only orders turns).
    const effectiveSpeedOf = (actor: CombatActor): number =>
        effectiveStatsOf(statusEngine, selfBuffLookup, actor).speed;

    // All mutable state declared fresh on every call
    let totalCorrosionRaw = 0;
    let totalInfernoRaw = 0;
    // Total generic (absolute-per-tick) DoT damage; mirrors totalCorrosionRaw/totalInfernoRaw.
    // Its only production source is `convertHitToSelfDot` (Voron/Orel's
    // `transform-incoming-to-dot`, Hit Mitigation) — see `rawTotals.generic`'s doc.
    let totalGenericRaw = 0;
    let totalDetonationRaw = 0;
    let totalSecondaryRaw = 0;
    let totalConditionalRaw = 0;
    // The SIDE-WIDE reactive-drain DoT containers. Standalone and side-wide: nothing REPORTS
    // them (`dotCarrierActors` reads the positioned enemies' OWN containers) and nothing TICKS
    // them. They exist for exactly one reason: `executeIntent`'s `ctx.corrosionEntries` /
    // `ctx.infernoEntries` / `ctx.genericDoTEntries` / `ctx.pendingBombs`, which
    // `buildDrainContext` reads as the drain-time DoT-count condition scalars
    // (`dotReadings`, triggers.ts). So the containers stay — empty, but present, so
    // the scalars keep answering 0 rather than crashing.
    //
    // ⚠️ OPEN RESIDUAL, not pending work: the side-biased read in `buildDrainContext` has
    // never been retired and nothing is scheduled to retire it. Anyone picking it up owns the
    // read there, not these declarations.
    //
    // `landDotOn`'s `(victim?.corrosionEntries ?? ctx.corrosionEntries)` tail can still reach them
    // if a reactive intent resolves an id no actor carries. A VICTIMLESS infliction is a no-op, so
    // an unresolvable id is the only surviving route, and a DoT that lands here is stranded — it
    // never ticks and never expires.
    //
    // There is deliberately NO side-wide `pendingAccumulators` container: an accumulator lives on
    // its holder, and `dotReadings` reads the holder's own list when it has one.
    const corrosionEntries: ActiveDoTStack[] = [];
    const infernoEntries: ActiveDoTStack[] = [];
    const genericDoTEntries: ActiveDoTStack[] = [];
    const pendingBombs: PendingBomb[] = [];

    const roundData: RoundData[] = [];

    // Per-actor round-scoped context the enemy's DoT processing reads. Keyed by actor id;
    // every player turn sets its entry after runPlayerTurn. A DoT entry's tick resolves the
    // APPLIER's ctx (effectiveAttack for inferno; the two DoT-damage sides for both) via this map.
    // The focus actor's ctx feeds the row exactly as the old single `lastAttackerCtx` did. An
    // entry whose applier has not yet acted this run (faster-enemy round 1) has no ctx → skip.
    // `ctx.effectiveAttack` and `ctx.outgoingDotPct` are self-derived; `ctx.incomingDotPct` holds
    // only the side-wide scheduled enemy picks and the cast's landed auras — the ticking victim's
    // own Inc. DoT Damage Up is added at the tick (`victimDotMult`).
    const lastTurnCtxByActor = new Map<string, PlayerRoundCtx>();
    // Each actor's scheduled (input-level) enemy debuffs as its most recent turn LANDED them —
    // `PlayerTurnResult.scheduledEnemyEffects`, the gated list its own cast's damage read. A hit the
    // actor throws outside its turn (a counter, a reactive proc) reads this instead of the raw,
    // ungated `__enemy__` bucket, so a debuff whose landing roll failed never reaches it. Absent
    // until the actor's first turn: nothing has been rolled, so nothing has landed.
    const landedScheduledEnemyEffectsByActor = new Map<string, SelectedGameBuff[]>();
    // Per-actor count of enemies DAMAGED by that actor's most recent cast this round,
    // for the `enemies-hit-this-cast` gate at REACTIVE drain time (Berserker's Marauder Rage,
    // drained via the on-deal-damage trigger — a passive-sourced timed self-buff can otherwise
    // only be seeded once at combat start, before any cast has fired). Sourced from the SAME
    // `aoeVictimIds` footprint buildTurnArgs already computes for the AoE-purge fan-out —
    // the actor's own splash pattern from its resolved anchor position against the LIVE
    // opposing roster, known BEFORE runPlayerTurn returns (unlike the actual HP application,
    // which drivePositionalApply performs AFTER). Set at every turn-firing call site
    // (focus/team/enemy), mirroring lastTurnCtxByActor's per-turn update. An absent id (no cast
    // yet) makes the `enemiesHitThisCastFor` delegate below return `undefined` — footprint
    // UNKNOWN, never a fabricated 1. See that delegate's own comment.
    const enemiesHitThisCastByActor = new Map<string, number>();

    // --- Heal target resolution (data, not a mode switch) ---
    // Resolve the heal target up front (throw on an unknown id — it must name a player actor,
    // the focus or a team actor). This id does NOT decide which mode the engine runs in —
    // that is `input.mode` (see `RunMode` above and the explicitness guards below), which can
    // legally combine with `healTargetId` in `'battle'` runs too. Once resolved, `healTarget`
    // feeds the SHARED HealingRuntimeCtx (assembled a few lines down) that every runPlayerTurn
    // call shares: heals/shields consume against the live target and a per-round
    // HealingRoundEngine is built. Note `healTarget` can end up set even when this id is
    // absent — `'battle'` mode anchors it to the focus actor below — so its presence, not this
    // id, is what keeps the heal pipeline active.
    const healTargetId = input.healTargetId;
    const allPlayerActorsById = new Map<string, CombatActor>([
        [attacker.id, attacker],
        ...teamCombatActors.map((a) => [a.id, a] as const),
    ]);
    const explicitHealTarget = healTargetId ? allPlayerActorsById.get(healTargetId) : undefined;
    if (healTargetId && !explicitHealTarget) {
        throw new Error(`runCombat: healTargetId '${healTargetId}' is not a player actor`);
    }
    // The heal/shield pipeline runs whenever there is an EXPLICIT heal
    // focus (the healing calculator) OR a real positional team battle (the real-vs-real sim,
    // `battleSimulator`). Sim mode has no explicit focus, so anchor `healTarget` to the focus
    // actor there, which is what keeps healingCtx built and the enemy roster unlocked.
    // The anchor is an ACCOUNTING anchor, not a
    // recipient: a single-`ally` heal routes over the caster's support footprint and a
    // text-named worst-HP ally routes via `lowestHpAllyId`, on either side and in either mode —
    // neither reads this anchor.
    const runMode: RunMode = input.mode ?? 'dps';
    /** Whether the live adjacency / kill / target-buff counts (Panguan, Centurion, Judge, and the
     *  "buffs on the enemy" readers) are a MEASUREMENT on this run, or a question this run cannot
     *  ask.
     *
     *  `mode: 'dps'` is the single-ship DPS calculator: no board, and a synthetic enemy that
     *  exists only to be hit. Its "0 allies adjacent, 0 enemies destroyed, 0 buffs" is structurally
     *  permanent, not an observation — so the user's own manual count (`Condition.manualCount`,
     *  the number the skill editor's condition row asks for) is the only honest answer there, and
     *  handing the evaluator a live 0 would silently override it. Withholding the fields entirely
     *  is what routes those conditions back to that manual fallback; see ConditionContext's doc.
     *
     *  Gated on the MODE, never derived from a data field (roster emptiness, position presence) —
     *  see `RunMode`'s own note on why that distinction is the point of the type. */
    const liveCountsMeasurable = runMode !== 'dps';

    // Explicitness guards. These do NOT infer a mode — they refuse an input whose mode and data
    // disagree, which is the difference between validation and derivation.
    // Mirrors the engine's existing style (the enemyAttacker id-collision check below also
    // throws on bad input rather than silently deriving around it).
    if (input.healTargetId && runMode !== 'healing' && runMode !== 'battle') {
        throw new Error(
            `runCombat: healTargetId requires mode 'healing' or 'battle' (got '${runMode}')`
        );
    }
    if (runMode === 'healing' && !input.healTargetId) {
        throw new Error(`runCombat: mode 'healing' requires healTargetId`);
    }

    // Anchored to the focus in EVERY mode (#415). The
    // anchor's two jobs are separate flags below: it switches on the heal/shield/leech RUNTIME
    // (which a DPS run needs, so an attacker whose damage comes from a shield or leech basis shows
    // its real output) and it anchors the healing REPORT (which a DPS run has no use for).
    const healTarget = explicitHealTarget ?? attacker;

    /**
     * The healing RESULT BLOCK — NOT the runtime, which is `healTarget` above and is always
     * defined. A DPS run builds the full runtime (heal/shield/leech basis still resolves, so an
     * attacker whose damage comes from a shield or leech basis shows its real output) and emits NO
     * healing report: #415's ruling is that heal ACCOUNTING is unwanted there while a full engine
     * RUN is wanted. Also gates the dead-target turn skip, which is a healing/battle concept: see
     * the comment at that site.
     */
    const healReportActive = !!explicitHealTarget || runMode === 'battle';

    /**
     * A DPS MEASUREMENT run: one focus attacker whose output is the whole point. Load-bearing for
     * the focus-death exit — only here does the focus dying mean there is nothing left to report.
     * Healing and battle runs legitimately continue past it and pin that behaviour in tests.
     */
    const isDpsMeasurementRun = runMode === 'dps';

    // Enemy attackers. Offense actors that bombard the player side (healing/sim mode). The enemy
    // roster is built purely from their presence: no `healTargetId` is required — sim
    // mode supplies them under `mode: 'battle'` with no explicit heal focus.
    const enemyAttackerInputs = input.enemyAttackers ?? [];
    // There is NO "pure DPS mode" (an empty enemy roster) discriminator, because that shape is
    // unconstructible: `normalizeCombatRoster` — `runCombat`'s first statement — throws
    // `enemyAttackers is empty`. If a comment further down this file reads "pure DPS mode", it
    // describes a shape no caller can express; do not read it as a claim about a live path.
    //
    // Validate enemy attacker ids before building any actors: an id that duplicates another enemy
    // attacker, or collides with a reserved/player id (the focus actor, any team actor, or the
    // scheduled-debuff bucket's sentinel), would silently clobber a map entry (runtime lookup,
    // heal recipient, ctx) and corrupt the simulation.
    //
    // The sentinel stays reserved even though no actor carries it — see
    // `SENTINEL_ENEMY_ACTOR_ID`: freeing the string would let a caller name a real actor `'enemy'`
    // and interleave its events with the side-wide bucket's under one id. Both directions are
    // fenced by `sentinelActorIdReservation.test.ts`.
    const reservedActorIds = new Set<string>([SENTINEL_ENEMY_ACTOR_ID, ...playerIds]);
    // The sentinel reservation is SIDE-SYMMETRIC. A TEAM actor carrying the string interleaves its
    // events with the bucket's exactly as an enemy attacker would, so it is rejected the same way.
    // Not reachable from production: every `teamActors` id is minted from a user ship id
    // (`battleSimulator`'s `p:<shipId>:<i>`, the DPS page's ship ids), so this fences the
    // DIRECT-caller surface.
    // `focusActorId` is the literal `'attacker'`, so it cannot collide.
    for (const t of teamActors) {
        if (t.id === SENTINEL_ENEMY_ACTOR_ID) {
            throw new Error(
                `runCombat: teamActors[].id '${t.id}' collides with a reserved actor id`
            );
        }
    }
    const seenEnemyAttackerIds = new Set<string>();
    for (const e of enemyAttackerInputs) {
        if (reservedActorIds.has(e.id)) {
            throw new Error(
                `runCombat: enemyAttackers[].id '${e.id}' collides with a reserved or player actor id`
            );
        }
        if (seenEnemyAttackerIds.has(e.id)) {
            throw new Error(`runCombat: duplicate enemyAttackers[].id '${e.id}'`);
        }
        seenEnemyAttackerIds.add(e.id);
    }
    // Enemy-team recipient order (mirror of playerIds): enemy ATTACKER ids in input order. Equals
    // enemyAttackerActorIds but computable before the runtimes map.
    const enemyRecipientIds = enemyAttackerInputs.map((e) => e.id);
    // Build a full PlayerActorRuntime for each enemy attacker, in input order.
    // Each enemy gets its OWN gate instances (determinism isolation), reactive-partitioned
    // abilities, the adapter's pre-resolved affinity matchup, and its own defence/hp. The enemy
    // walks runPlayerTurn bound to the heal target — its damage drains into the target,
    // self-buffs land in its own owner store, debuffs/DoTs on the target's per-target store.
    // Manual flat-card enemies (no shipSkills) are handled inside the builder by synthesizing
    // a single 100%/1-hit basic-attack active slot.
    const enemyPlayerRuntimes: PlayerActorRuntime[] = enemyAttackerInputs.map((e) =>
        buildEnemyPlayerActorRuntime(e, {
            statusEngine,
            enemyIds: enemyRecipientIds,
            enemyDebuffLookup,
            factionOf,
            // Same resolver, the enemy side's roster — team symmetry for the adjacency scope.
            adjacentAllyIdsFor: staticAdjacentAllyIdsFor(enemyRecipientIds),
        })
    );
    const enemyAttackerActors = enemyPlayerRuntimes.map((r) => r.actor);
    const enemyAttackerActorIds = enemyAttackerActors.map((a) => a.id);
    const enemyPlayerRuntimeByActorId = new Map<string, PlayerActorRuntime>(
        enemyPlayerRuntimes.map((r) => [r.actor.id, r])
    );

    // Every enemy-side actor that can CARRY a DoT container, in board order — the
    // positioned enemy attackers, and nothing else. The RoundData DoT-state reporting fields read
    // this, and they must read the REAL victims' arrays: application and the per-victim tick both
    // target the positioned victim's own containers, so any side-wide stand-in container would
    // report 0/[] on every positional run while the real victim carried live stacks.
    //
    // The set is DISJOINT — a DoT lands on exactly one victim object — so aggregating across it
    // cannot double-count. Never empty: `normalizeCombatRoster` refuses an absent/empty roster.
    // Read LIVE (`a.corrosionEntries`, not a cached array) because the Cheat-Death
    // wipe REASSIGNS these properties rather than splicing them.
    //
    // A plain array, not a getter: `enemyAttackerActors` is never mutated after construction, so
    // the MEMBERSHIP is fixed for the run while each member's containers are still read live at
    // reporting time. A summon does not add actors: it re-arms a destroyed member in place
    // (`rearmDeadAdds`), whose containers `reviveActor` replaces with empty ones, and which
    // `dotCarrierReports` reads as live again because its `destroyedRound` is cleared.
    const dotCarrierActors: CombatActor[] = [...enemyAttackerActors];

    /**
     * Is this carrier's DoT container still LIVE state, or a corpse's frozen leftovers?
     *
     * Nothing clears a DoT container on death (`recordDestroyed` in state.ts only stamps
     * `destroyedRound` and emits), so a killed carrier keeps whatever stood on it until a summon
     * re-arms it (`reviveActor` empties them). Whether that
     * is real depends on ONE thing: does the carrier still take its turn and TICK?
     *
     * This predicate is therefore the enemy-side restriction of the ROUND LOOP'S OWN dead-skip —
     * deliberately derived from it rather than invented, so the two cannot drift into disagreement:
     * a destroyed POSITIONED enemy attacker is `continue`d before its DoT-tick prologue, so its
     * stacks are frozen forever: they deal nothing and never expire. Reporting them anyway would
     * sum a phantom into every remaining round's report, and that is what this excludes.
     *
     * The side-wide reactive `ctx.*` DoT containers are deliberately NOT members of
     * `dotCarrierActors`, so nothing reports them at all.
     *
     * The heal-target exemption in the round loop's predicate has no counterpart here: the heal
     * target is a player-side actor and never a member of `dotCarrierActors`.
     */
    const dotCarrierReports = (a: CombatActor): boolean => a.destroyedRound === undefined;

    // ── Unified roster seam ────────────────────────────────────────────────────
    // The canonical, side-agnostic actor set, named once. Order MATTERS: it drives
    // the per-round turn order — `roundActors` is assigned to it each round —
    // [team…, attacker, enemy attackers…]. Every member is a ship on the board; there is no
    // stand-in actor between the attacker and the roster. The id→actor map over the same set is
    // `allActorsById`, defined just below.
    const allActors: CombatActor[] = [...teamCombatActors, attacker, ...enemyAttackerActors];

    // TEST-ONLY: hand the full roster out once at construction so unit tests can assert the
    // plumbed base hacking/security on each actor. Inert in production (field never set).
    input.__testTapActors?.(allActors);

    // Combined id→actor map over the unified roster. Unlike allPlayerActorsById (attacker + team
    // only), this includes every enemy attacker, so a reactive granter on EITHER side resolves.
    // Used by grantExtraAction; the side-partitioned view is `actorsBySide`.
    const allActorsById = new Map<string, CombatActor>(allActors.map((a) => [a.id, a]));
    // Stamp the reaction chain each death happens in (`CombatActor.destroyedInHitRoot`).
    bus.on('ship-destroyed', (e) => {
        const dead = allActorsById.get(e.actorId);
        if (dead) dead.destroyedInHitRoot = hitRootInScope();
    });
    // Any own-side death, whatever its cause, primes every same-side actor's next active
    // (`CombatActor.allyDiedSinceActive`).
    bus.on('ship-destroyed', (e) => {
        const dead = allActorsById.get(e.actorId);
        if (!dead) return;
        for (const a of allActors)
            if (a.side === dead.side && a.id !== dead.id) a.allyDiedSinceActive = true;
    });

    // Squad-leader "+X% attack for each other alive <faction> ally" is LIVE. Each such actor's
    // `preFight` becomes an engine-owned copy whose `attackPct` includes the per-ally term for the
    // same-side allies of its own faction alive now (`liveLeaderAttackPct`), set here and redone
    // on every death and every revive. Every `preFight.attackPct` reader therefore sees the live
    // count; the caller's input block is never mutated.
    const leaderAllyAttackBase = new Map<string, PreFightCombatModifiers>();
    for (const a of allActors) {
        if (a.preFight && a.preFight.attackPctPerOtherFactionAlly !== 0) {
            leaderAllyAttackBase.set(a.id, a.preFight);
        }
    }
    const refreshLeaderAllyAttack = (): void => {
        for (const [id, base] of leaderAllyAttackBase) {
            const self = allActorsById.get(id);
            if (!self) continue;
            const faction = factionOf(id);
            const others =
                faction === undefined
                    ? 0
                    : allActors.filter(
                          (x) =>
                              x.side === self.side &&
                              x.id !== id &&
                              x.currentHp > 0 &&
                              x.destroyedRound === undefined &&
                              factionOf(x.id) === faction
                      ).length;
            self.preFight = { ...base, attackPct: liveLeaderAttackPct(base, others) };
        }
    };
    if (leaderAllyAttackBase.size > 0) {
        refreshLeaderAllyAttack();
        bus.on('ship-destroyed', refreshLeaderAllyAttack);
        bus.on('ship-revived', refreshLeaderAllyAttack);
    }

    /** Prophet (#591): each actor's LIVE, per-fight shield-penetration bonus — permanent and
     *  stacking, added on top of the static base at `attackerShieldPenOf`. Combat-wide (persists
     *  across every round, like `allActorsById`), keyed by actor id so it serves either side
     *  identically (team-symmetric). Never read directly outside `attackerShieldPenOf`/
     *  `addShieldPenBonus` below — every other attacker-pen call site in this file resolves
     *  through `attackerShieldPenOf`. */
    const shieldPenBonusByActorId = new Map<string, number>();
    const addShieldPenBonus = (ownerId: string, pct: number): void => {
        shieldPenBonusByActorId.set(ownerId, (shieldPenBonusByActorId.get(ownerId) ?? 0) + pct);
    };

    /** Synaptic Resonance (R153, R157): crit-power points armed on an actor's NEXT crit. A re-arm
     *  refreshes the pending amount; the first crit the actor lands spends it
     *  (`spendNextCritPower`) — a skill hit, a counter-attack, a reactive damage proc or a
     *  passive-slot hit. Keyed by actor id, so either side behaves identically. */
    const nextCritPowerByActorId = new Map<string, number>();
    const armNextCritPower = (ownerId: string, pct: number): void => {
        nextCritPowerByActorId.set(ownerId, pct);
    };
    const spendNextCritPower = (ownerId: string): number => {
        const pending = nextCritPowerByActorId.get(ownerId) ?? 0;
        if (pending > 0) nextCritPowerByActorId.delete(ownerId);
        return pending;
    };

    /** The landing chance the REACTIVE path needs — `ownerId`'s live effective hacking vs
     *  `victimId`'s live effective security, with the two actors' own affinity matchup applied.
     *
     *  WHY THIS EXISTS. A reactive inflict knows its victim (`debuffTargetId` / `victimId` in
     *  triggers.ts), and the roll must be priced against THAT victim, never against the owner's
     *  cached `PlayerActorRuntime.liveDebuffLandingChance` — a number the owner computed on ITS
     *  OWN turn for ITS OWN turn target. An enemy shoots Flamel; Flamel's passive inflicts Speed
     *  Down + Stasis on THAT enemy, so the roll is Flamel's hacking vs THAT ship's security. The
     *  cached value is also 0 for an owner whose ally-targeted cast resolved NO victim, which
     *  would auto-resist every reactive inflict that owner ever makes.
     *
     *  TEAM-SYMMETRIC BY CONSTRUCTION: both ids are looked up in the combat-wide `allActorsById`,
     *  so a player owner inflicting on an enemy and an enemy owner inflicting on a player take the
     *  identical path (the same reason `affinityOf`/`actorById` are wired from this map).
     *
     *  AFFINITY SCOPE, deliberately narrow: the base `computeAffinityModifiers` matchup, with no
     *  `forceOutgoingAdvantage` / defensive-override consultation. That matches the sibling reactive
     *  'apply' arm, which resolves `getAffinityMatchup(rawAffinity, targetAffinity)` and likewise
     *  ignores overrides — those are turn-scoped cast concepts, not reactive ones. The cast path's
     *  `affinityModsVsVictim` DOES honour them; the two are intentionally not unified here.
     *
     *  `selfBuffLookup` is the engine's GLOBAL buffName→effects expansion table — the same one
     *  `effectiveStatsOf` is called with for every actor elsewhere in this file (turn-order speed,
     *  Protection carrier defence), not the per-runtime map (which is empty for team/enemy actors
     *  by design).
     *
     *  RETURNS UNDEFINED for an id that is not in the map, which routes the caller to its own
     *  fallback.
     *
     *  THE RULE the `!victim` return encodes: an inflict aimed at nobody real must NOT be handed
     *  a stand-in's security. `liveDebuffLandingChance` reads `defender.stats.security ?? 100`,
     *  and against corpus hacking a security of 100 clamps the chance to 0, so a phantom defender
     *  would silently resist everything. No sentinel id is in `allActorsById`, so the generic
     *  `!victim` return covers that case. */
    const reactiveLandingChanceFor = (ownerId: string, victimId: string): number | undefined => {
        const owner = allActorsById.get(ownerId);
        const victim = allActorsById.get(victimId);
        if (!owner || !victim) return undefined;
        // Destructured under the name the LANDING path uses it as: the matchup's one modifier
        // covers the damage and hacking clauses alike (computeAffinityModifiers' doc).
        const { damageModifier: affinityModifier } = computeAffinityModifiers(
            owner.affinity ?? 'antimatter',
            victim.affinity ?? 'antimatter'
        );
        return liveDebuffLandingChance(
            statusEngine,
            selfBuffLookup,
            owner,
            victim,
            affinityModifier
        );
    };

    // THERE IS NO STAND-IN `enemy` ACTOR. Nothing is built for it: it is not a member of
    // `allActors` or `allActorsById`, not a turn-taker, not a player-offense sink, and not a DoT
    // carrier. The literal `'enemy'` exists ONLY as `SENTINEL_ENEMY_ACTOR_ID`, the id the
    // side-wide scheduled-debuff bucket emits `buff-expired` under.
    //
    // Do not reintroduce one to "keep its DoTs ticking" or to "give a cast a victim". There is no
    // per-side fallback victim on EITHER side, and an actor that resolves nobody runs a NO-VICTIM
    // turn (`noVictimTurnCount`) — that is the correct answer.
    //
    // ⚠️ There is deliberately no `hasPositionedEnemyRoster` predicate
    // (`enemyAttackerActors.some(isTargetableRosterMember)`), because it is CONSTANT TRUE below
    // the normalization boundary, by two independent guarantees that must BOTH hold:
    //   1. the roster is never empty — `normalizeCombatRoster` throws `enemyAttackers is empty`,
    //      and it is `runCombat`'s first statement;
    //   2. every member is positioned AND targetable — `placeSide` assigns a slot to each, and
    //      `withTargetableHp` floors max HP to `MIN_TARGETABLE_MAX_HP`. `false` from
    //      `isTargetableRosterMember` is therefore unreachable for an enemy actor.
    // The HP floor is ENEMY-SIDE ONLY by design, so the sibling predicate
    // `resolvesPositionalVictim` — which asks the same question about the PLAYER roster for an
    // enemy-side actor — is NOT constant and must not be collapsed alongside it.

    // NAMES-ONLY condition-context sources for `enemy-buff` / `self-debuff` gates.
    // These read buff/debuff NAMES from the status engine; they NEVER fold effects (effects
    // are folded exactly once via snapshot()/activeAbilityStatuses/timedAbilityStatuses), so
    // there is no double-fold. Recomputed per turn from CURRENT live state.
    //
    //  - PLAYER actor's `enemy-buff` gate → opposing side = the enemy attacker(s). Aggregation:
    //    UNION of every enemy attacker's self-buff names (the condition is "does an enemy have a
    //    buff", not "does THIS enemy"). NOT inert on a DPS run any more: every
    //    `simulateDPS` run supplies a real enemy, so this reads that enemy's self-buffs. It is
    //    empty in PRACTICE for a SYNTHESIZED enemy only because that actor carries no skills and
    //    so grants itself nothing — an emptiness of content, not of roster. There is no
    //    structurally-empty case: the boundary refuses an absent/empty roster,
    //    so the only way this list empties is every enemy DYING (`livingEnemyAttackerIds`).
    //  - PLAYER actor's `self-debuff` gate → its OWN enemy-applied debuffs (per-target store keyed
    //    by its id — the tank carries the enemy attacker's debuffs).
    //  - ENEMY actor's `enemy-buff` gate → opposing side = the player team (union of player
    //    self-buff names). `self-debuff` → its own per-target debuff store keyed by its id.
    const livingEnemyAttackerIds = (): string[] =>
        enemyAttackerActorIds.filter((id) => allActorsById.get(id)?.destroyedRound === undefined);
    const isActorAlive = (actorId: string): boolean =>
        allActorsById.get(actorId)?.destroyedRound === undefined;
    // Quixilver R2: shield pool at or above max HP. Reads `allActorsById` (both sides) and the
    // shared max-HP lookup, so it is team-symmetric by construction. Guards maxHp > 0 so a
    // fixture actor with no HP stat cannot report a "full" shield of zero.
    const isSelfShieldFull = (actorId: string): boolean => {
        const a = allActorsById.get(actorId);
        if (a === undefined) return false;
        const maxHp = maxHpOf(actorId);
        return maxHp > 0 && a.shieldPool >= maxHp;
    };
    const playerEnemyBuffNames = (): string[] =>
        selfBuffNamesForOwners(statusEngine, livingEnemyAttackerIds());
    const livingPlayerIds = (): string[] => playerIds.filter(isActorAlive);
    const enemyEnemyBuffNames = (): string[] =>
        selfBuffNamesForOwners(statusEngine, livingPlayerIds());
    // Count (not union) of opposing actors holding Stealth, for
    // Selenite's "10% more direct damage for every enemy with Stealth" count-scaling.
    // Same owner-id sourcing as the buff-NAME unions immediately above (team-symmetric).
    // A DPS run has enemy attackers, so this counts them; it reads 0
    // against the synthesized stand-in (no skills → it never gains Stealth). There is no
    // structurally-empty case — `livingEnemyAttackerIds()` empties only by DEATH.
    const playerStealthedEnemyCount = (): number =>
        countOwnersWithSelfBuff(statusEngine, livingEnemyAttackerIds(), 'Stealth');
    const enemyStealthedEnemyCount = (): number =>
        countOwnersWithSelfBuff(statusEngine, livingPlayerIds(), 'Stealth');
    // OWN-SIDE count of actors holding a shield pool, for Zenith's "for each ally with a shield"
    // damage scaling. The structural mirror of the stealth pair directly above, with two
    // differences that are the whole point of the subject:
    //  - it reads the actor's live `shieldPool`, not a named status (a shield is a pool, and no
    //    status name tracks it);
    //  - it counts the OWN side, the acting actor INCLUDED (owner ruling 2026-09-14) — Zenith
    //    shields itself every round, so its own pool floors the bonus.
    // ALIVE-gated on `destroyedRound` (the engine's canonical death signal, as
    // `isActorAlive`/`livingEnemyAttackerIds` use): a destroyed actor can still carry a residual
    // pool, and a corpse is nobody's shielded ally.
    const shieldedCountAmong = (ids: string[]): number =>
        ids.filter((id) => {
            const a = allActorsById.get(id);
            return a !== undefined && a.destroyedRound === undefined && a.shieldPool > 0;
        }).length;
    const playerShieldedAllyCount = (): number => shieldedCountAmong(playerIds);
    const enemyShieldedAllyCount = (): number => shieldedCountAmong(enemyAttackerActorIds);
    const ownerDebuffNames = (ownerId: string): string[] =>
        ownerDebuffNamesFor(statusEngine, ownerId);
    // NAMES on a resolved (real) opposing target for name-specific
    // `enemy-debuff` gates (Tygr's "to enemies with Stasis or Disable", Incinerator's "to
    // enemies afflicted with Inferno"). Control/marker debuff names come from the same
    // ownerDebuffNamesFor read used for selfDebuffNames above, keyed by the TARGET's id
    // (not the actor's). DoTs (Inferno/Corrosion/Bomb) carry no names of their own in the
    // status-engine's named stores — they are tracked as counted entry arrays only (see
    // roundContext.ts's landedEnemyDebuffCount fold) — so their base-type name is synthesized
    // here from entry-array presence on the target, matching the exact `buffName` strings
    // `enemyEffectConditions` extracts from the raw skill text (base type, no tier suffix —
    // verified empirically: Incinerator's "afflicted with Inferno" clause parses to
    // buffName:'Inferno', never 'Inferno III'). Called ONLY from buildTurnArgs, gated by the
    // same targetId guard (real/positional target) that already protects DPS parity below —
    // this function itself is side-agnostic (team-symmetric: works for a player actor's enemy
    // target or an enemy actor's player target).
    const enemyDebuffNamesForTarget = (target: CombatActor): string[] => [
        ...ownerDebuffNamesFor(statusEngine, target.id),
        ...(target.infernoEntries.length > 0 ? ['Inferno'] : []),
        ...(target.corrosionEntries.length > 0 ? ['Corrosion'] : []),
        ...(target.pendingBombs.length > 0 ? ['Bomb'] : []),
        // Generic DoTs have no single named type — synthesize a base "Damage over Time"
        // buff-name so an `enemy-debuff` name-gate can still see them.
        ...(target.genericDoTEntries.length > 0 ? ['Damage over Time'] : []),
        ...(target.pendingAccumulators.length > 0 ? ['Echoing Burst'] : []),
    ];
    // Per-VICTIM, per-TICK resolution of an applier's DoT-damage factor, through
    // `composeDotDamageFactor`. Outgoing side: the applier's `ctx.outgoingDotPct` plus any
    // victim-gated dotDamage bonus (a dealer-side "deals additional damage" modifier). Incoming
    // side: `ctx.incomingDotPct` plus the ticking victim's OWN live `Inc. DoT Damage Up`
    // (`victimIncomingDotDamagePct`, read fresh at the tick). Keyed by `victim.id` alone, so it
    // reads the same way for a player-side and an enemy-side victim.
    //
    // The gated bonus: `ctx.victimGatedDotDamage` (set by runPlayerTurn ONLY when the applier's
    // cast carried an enemy-status-name-gated dotDamage modifier — Wildfire's Scorching Radiation
    // crit-power bonus, either the applier's OWN or one distributed from an ally's "all allies
    // deal…" aura). Each entry's `abilities` re-fold against a ctx whose enemy-status fields are
    // swapped to `victim`'s OWN CURRENT live status (read fresh at TICK time via
    // `enemyDebuffNamesForTarget`/`selfBuffNamesForOwners` — deliberately NOT a pre-turn
    // snapshot: a DoT tick is a later, separate event from the cast that applied it, so
    // there is no anti-causality concern about it seeing that SAME cast's own debuff-
    // infliction, unlike the positional-apply delta). A LIST, not a single entry — the
    // applier's own entry (if any) keeps its own ctx (selfCritPower = the APPLIER's own crit
    // power); each distributed ally-aura entry carries the AURA
    // SOURCE's ctx (selfCritPower = the SOURCE's crit power — the locked rule for Wildfire's
    // team aura). Each entry's `enemyDebuffNames`/`enemyBuffNames` are independently
    // re-pointed at `victim` here, so every entry gates on the SAME victim's live status
    // regardless of whose ctx it originated from. Since the abilities were EXCLUDED from
    // the cast-time `outgoingDotPct` bake (see `partitionDotDamageAbilities`), each fresh fold is
    // ADDED directly — no base-ctx subtraction needed (contrast
    // `perVictimOutgoingDeltaPct`, which must subtract because its abilities stay baked
    // into the aggregate).
    const victimDotMult = (
        ctx: Pick<PlayerRoundCtx, 'outgoingDotPct' | 'incomingDotPct' | 'victimGatedDotDamage'>,
        victim: CombatActor,
        dotType: 'corrosion' | 'inferno'
    ): number => {
        const incomingPct =
            ctx.incomingDotPct + victimIncomingDotDamagePct(statusEngine, victim.id);
        const gated = ctx.victimGatedDotDamage;
        if (!gated || gated.length === 0) {
            return composeDotDamageFactor(ctx.outgoingDotPct, incomingPct);
        }
        let bonus = 0;
        for (const entry of gated) {
            if (entry.abilities.length === 0) continue;
            const victimBuffNames = selfBuffNamesForOwners(statusEngine, [victim.id]);
            const victimCtx: ConditionContext = {
                ...entry.ctx,
                ...(entry.ctx.enemyDebuffNames !== undefined
                    ? { enemyDebuffNames: enemyDebuffNamesForTarget(victim) }
                    : {}),
                enemyBuffNames: victimBuffNames,
                ...(entry.ctx.enemyBuffCount !== undefined
                    ? { enemyBuffCount: actorBuffCount(statusEngine, victim.id) }
                    : {}),
            };
            // A modifier naming one DoT family boosts only that family's ticks (Wildfire's
            // "additional Inferno damage").
            const forThisType = entry.abilities.filter(
                (a) =>
                    a.config.type !== 'modifier' ||
                    a.config.dotType === undefined ||
                    a.config.dotType === dotType
            );
            bonus += modifierTotalsFromAbilities(forThisType, victimCtx).dotDamage;
        }
        return composeDotDamageFactor(ctx.outgoingDotPct + bonus, incomingPct);
    };
    const isStasised = (actorId: string): boolean => ownerDebuffNames(actorId).some(isStasis);
    const isDisabled = (actorId: string): boolean => ownerDebuffNames(actorId).some(isDisable);
    /** Turn-blocked = cannot take its scheduled action this turn (Stasis OR Disable). Read by the
     *  turn-action gates, the reactive drain filter (drainQueue) and the incoming-hit ctx's
     *  `victimTurnBlocked` (Nebula Nullifier's "Stasis or Disable"). The Stasis-only break /
     *  immunity sites intentionally keep using isStasised — Disable never breaks. */
    const isTurnBlocked = (actorId: string): boolean => isStasised(actorId) || isDisabled(actorId);
    // A passive-slot AURA or accumulating status from a SHIP skill stops contributing while its
    // caster is turn-blocked — the status store reads this per call, so the aura vanishes the
    // instant the Stasis lands and returns the instant it is removed. See the setter's doc.
    statusEngine.setTurnBlockedReader(isTurnBlocked);
    statusEngine.setDestroyedReader((actorId) => !isActorAlive(actorId));
    /** Drop a turn-blocked owner's SHIP-PASSIVE entries from a passive-slot-derived list.
     *
     *  Every list this guards is built by walking `slot.slot === 'passive'` alone, so the only
     *  question left per entry is provenance: a gear-set bonus or implant effect keeps working
     *  while its holder is stasised or disabled, a ship's own passive skill does not (owner ruling
     *  2026-09-15). Read `Ability.source` for why provenance rides the entry rather than the slot.
     *  Applied at the READ, not at the build: a ship is not blocked when its lists are assembled. */
    const livePassiveEntries = <T extends { source?: 'equipment' }>(
        ownerId: string,
        entries: readonly T[]
    ): T[] =>
        isTurnBlocked(ownerId) ? entries.filter((e) => e.source === 'equipment') : (entries as T[]);
    /** Per-entry form of the same question, for a list whose entries do not all answer to the same
     *  owner. `isTurnBlocked` walks the whole status store, so callers on a per-hit path should
     *  reach for `livePassiveEntries` (one read for the list) wherever one owner covers it. */
    const passiveSuppressedFor = (ownerId: string, entry: { source?: 'equipment' }): boolean =>
        entry.source !== 'equipment' && isTurnBlocked(ownerId);
    /** An owner's `outgoingDamageSeparate` modifiers for a hit thrown outside the turn loop, with
     *  ship-passive entries dropped while it is turn-blocked (implants keep working). */
    const liveSeparateOutgoingModifiers = (ownerId: string): Ability[] =>
        livePassiveEntries(ownerId, separateOutgoingModifiersById.get(ownerId) ?? []);
    /** An owner's standing passive `attack` modifiers for a read outside the turn loop, with
     *  ship-passive entries dropped while it is turn-blocked. */
    const liveStandingAttackModifiers = (ownerId: string): Ability[] =>
        livePassiveEntries(ownerId, standingAttackModifiersById.get(ownerId) ?? []);
    /** An actor's live attack stat (`liveOwnAttackOf`): every reader of a ship's attack as a value
     *  (highest-attack targeting, an attack comparison, an attack-sized shield or bomb, the stat
     *  sheet). Attack Down lowers it whichever side applied it (owner ruling 2026-12-06). */
    const liveAttackOf = (actor: CombatActor): number =>
        liveOwnAttackOf(statusEngine, selfBuffLookup, actor, liveStandingAttackModifiers(actor.id));
    /** The Out. Damage % a reactive proc adds from its owner's own passive modifiers
     *  (`reactiveOutgoingModifiersOf`), each subject read live at the hit. The destroyed-enemy
     *  count is the cast path's (`buildTurnArgs`): opposing actors destroyed so far, withheld in
     *  DPS mode so the condition keeps its manual count. Debuff names are the victim's own. */
    const reactivePassiveOutgoingPct = (owner: CombatActor, victim: CombatActor): number => {
        const modifiers = livePassiveEntries(
            owner.id,
            reactiveOutgoingModifiersById.get(owner.id) ?? []
        );
        if (modifiers.length === 0) return 0;
        return modifierTotalsFromAbilities(modifiers, reactiveModifierCtx(owner, victim))
            .outgoingDamage;
    };
    /** The crit rate, crit power and penetration a counter or reactive proc adds from its owner's
     *  own passive modifiers (`reactiveCritPenModifiersOf`), gated at `reactiveModifierCtx`. */
    const reactivePassiveCritPen = (
        owner: CombatActor,
        victim: CombatActor
    ): { crit: number; critDamage: number; defensePenetration: number } => {
        const modifiers = livePassiveEntries(
            owner.id,
            reactiveCritPenModifiersById.get(owner.id) ?? []
        );
        if (modifiers.length === 0) return { crit: 0, critDamage: 0, defensePenetration: 0 };
        const t = modifierTotalsFromAbilities(modifiers, reactiveModifierCtx(owner, victim));
        return { crit: t.crit, critDamage: t.critDamage, defensePenetration: t.defensePenetration };
    };
    /** The gate ctx for an owner's passive modifiers on a reactive hit: the victim's debuff names
     *  and role class, the owner's own status names and buff count, all read live; nothing cast. */
    function reactiveModifierCtx(owner: CombatActor, victim: CombatActor): ConditionContext {
        return buildRoundContext({
            selfBuffNames: selfBuffNamesForOwners(statusEngine, [owner.id]),
            selfBuffCount: actorBuffCount(statusEngine, owner.id),
            selfDebuffNames: ownerDebuffNames(owner.id),
            selfDebuffCount: actorDebuffCount(statusEngine, owner),
            landedEnemyDebuffCount: 0,
            corrosionStacks: 0,
            infernoStacks: 0,
            bombStacks: 0,
            effectiveCritRate: 0,
            enemyDebuffNames: enemyDebuffNamesForTarget(victim),
            enemyType: roleClassOf(victim),
            ...(liveCountsMeasurable
                ? {
                      enemyDestroyedCount: destroyedCountOf(
                          [...allActorsById.values()].filter((a) => a.side !== owner.side)
                      ),
                  }
                : {}),
        });
    }

    /**
     * An actor's max HP: its post-prefight `stats.hp`, the same read for every actor on both
     * sides. Static for the whole fight (owner ruling D, #658) — no status, modifier or gear
     * effect moves max HP mid-fight, and Lionheart's pre-combat passive and squad leaders are
     * already folded into `stats.hp` before the actors are built. `maxHpStaticTripwire.test.ts`
     * is the census that keeps this true. An unknown id reads 0, and every denominator guards 0
     * (a DPS run defaults `hp` to 0).
     */
    const maxHpOf = (id: string): number => allActorsById.get(id)?.stats.hp ?? 0;

    /**
     * A victim's `enemy-type` class: its own role's class (`roleBaseClass`, so a Defender sub-role
     * reads 'Defender'); for a role-less victim, the class the caster's own turn falls back to —
     * the fight-wide `input.enemyType` when the victim is on the enemy side (the DPS calculator's
     * configured enemy), none for a player-side victim (an enemy caster's turn carries no
     * fight-wide class). Mirrors `RecipientGateReading.role` + the `TurnBindings.enemyTypeArg`
     * fallback the bound target's turn reads.
     */
    const roleClassOf = (victim: CombatActor): EnemyBaseClass | undefined => {
        const role = roleByActorId.get(victim.id);
        if (role) return roleBaseClass(role);
        return victim.side === 'enemy' ? enemyType : undefined;
    };

    /** Every actor fighting on `side`, dead or alive. */
    const rosterOfSide = (side: CombatActor['side']): CombatActor[] =>
        side === 'player' ? allPlayerActors : enemyAttackerActors;
    /** The board row a unit stands in for "its row": the row of the cell it casts from. */
    const ownRowOf = (a: CombatActor) => {
        const cell = aimCellOf(a);
        return cell === undefined ? undefined : rowOf(cell);
    };

    // ── Side-context bundle ────────────────────────────────────────────────────
    // ONE side-parameterized SideContext instead of hand-paired per-side closures.
    // `actorsBySide(side)` is the primitive; built once into cached
    // playerSide/enemySide objects so each field is a stable reference.
    //
    // Side asymmetry, deliberately: `lowestSpeedIds` keeps the `length === 0 → ∅` guard
    // (inert for the player side, which always has the attacker).
    type Side = CombatActor['side'];

    const actorsBySide = (side: Side): CombatActor[] =>
        side === 'player' ? allPlayerActors : enemyAttackerActors;

    interface SideContext {
        /** Bump every same-side actor's charges by `amount` (capped at each actor's own
         *  chargeCount; chargeCount 0 skipped — no charge skill to bank). The optional `emitBus`
         *  overrides the captured outer bus for the `charge-changed` emission — reactive callers
         *  pass the stamping wrapper (ctx.bus) so the change is branded `reactive`/`duringTurnOf`
         *  and the log nests it under the triggering turn; on-turn callers omit it (unstamped). */
        grantAllyCharges: (
            amount: number,
            opts?: { recipientIds?: string[]; emitBus?: CombatEventBus }
        ) => void;
        /** Subtract `amount` charges from every OPPOSING-side actor (floored at 0), skipping
         *  actors that are `chargeLossImmune` or have no charged skill (chargeCount 0). The
         *  subtractive mirror of grantAllyCharges; flips the side internally so callers pass
         *  THIS side's context (never pre-flipped). `amount: 'all'` empties each affected actor's
         *  pool instead of subtracting a count — see the `charge` config's doc comment in
         *  types/abilities.ts. Every skip and gate below applies to it unchanged.
         *
         *  Charge Manipulation affinity gate: when `applierAffinity` is supplied, an opposing
         *  actor with affinity ADVANTAGE over the applier (applier disadvantaged vs it) is SKIPPED
         *  ("Does not affect enemies with affinity advantage over the applying unit"). Undefined →
         *  no gate; antimatter/neutral matchups never skip.
         *  The optional `emitBus` overrides the captured outer bus for the `charge-changed`
         *  emission — see grantAllyCharges. */
        removeEnemyCharges: (
            amount: number | 'all',
            applierAffinity?: AffinityName,
            emitBus?: CombatEventBus
        ) => void;
        /** Single-target charge removal: subtract `amount` from ONE actor by id (floored at 0,
         *  chargeLossImmune / chargeCount-0 actors skipped), or empty its pool when `amount` is
         *  `'all'`. Used for "decrease THAT enemy's
         *  charge" (Zosimos), routed by eventCtx.repairerId. Does NOT require the opposing-side
         *  filter — the caller passes a known-opposing id. Same `applierAffinity` charge-manip gate
         *  as removeEnemyCharges: an affinity-advantaged target is skipped when the affinity is
         *  supplied. The optional `emitBus` overrides the captured outer bus — see grantAllyCharges. */
        removeChargesFrom: (
            targetId: string,
            amount: number | 'all',
            applierAffinity?: AffinityName,
            emitBus?: CombatEventBus
        ) => void;
        /** Same-side ids sharing the minimum LIVE effective speed (ties → all). Empty side → ∅ —
         *  a side is empty only once every member is DEAD, never because the caller supplied no
         *  roster. Recomputed per gate eval (speed is dynamic). */
        lowestSpeedIds: () => Set<string>;
        /** Live self-HP% of a same-side drain owner (hp-threshold gates): the owner's OWN
         *  current/max HP, on either side. Consumed by triggers.ts's drain-time `selfHpPct`
         *  gate. */
        selfHpPctFor?: (ownerId: string) => number;
        /** Same-side ids adjacent to `ownerId` on the board (living, owner excluded). Positional
         *  → board neighbours; non-positional (no positions wired) → all living same-side allies. */
        adjacentAllyIdsFor: (ownerId: string) => string[];
        /** Living ally ids on the owner's ACTIVE support pattern footprint. */
        footprintAllyIdsFor: (ownerId: string) => string[] | undefined;
    }

    const parsedPatternForActor = (a: CombatActor): ParsedPattern | undefined => {
        if (a.side === 'enemy') return enemyPatternById.get(a.id);
        if (a.kind === 'attacker') return input.pattern;
        return teamPatternById.get(a.id);
    };

    const buildSideContext = (side: Side): SideContext => {
        const actors = actorsBySide(side);
        return {
            grantAllyCharges: (
                amount: number,
                opts?: { recipientIds?: string[]; emitBus?: CombatEventBus }
            ): void => {
                const targets =
                    opts?.recipientIds !== undefined
                        ? actors.filter((a) => opts.recipientIds!.includes(a.id))
                        : actors;
                for (const a of targets) {
                    if (a.chargeCount <= 0) continue;
                    const oldCharge = a.charges;
                    a.charges = Math.min(a.charges + amount, a.chargeCount);
                    if (a.charges !== oldCharge) {
                        (opts?.emitBus ?? bus).emit({
                            type: 'charge-changed',
                            actorId: a.id,
                            round: currentRound,
                            oldCharge,
                            newCharge: a.charges,
                            reason: 'manip',
                        });
                    }
                }
            },
            // Enemy-targeted charge removal: subtract from each opposing actor, floored at 0,
            // skipping immune actors and those with no charged skill. Mirror of grantAllyCharges
            // but on the opposing side, and subtractive. `amount: 'all'` empties the pool of each
            // actor that clears the same skips/gates — it never widens WHO is affected.
            removeEnemyCharges: (
                amount: number | 'all',
                applierAffinity?: AffinityName,
                emitBus?: CombatEventBus
            ): void => {
                for (const a of actorsBySide(side === 'player' ? 'enemy' : 'player')) {
                    if (a.chargeCount <= 0 || a.chargeLossImmune) continue;
                    // Charge-manip affinity gate: skip an actor with affinity advantage over the
                    // applier (applier disadvantaged vs it). No-op when affinity undefined/neutral.
                    if (
                        applierAffinity &&
                        getAffinityMatchup(applierAffinity, a.affinity) === 'disadvantage'
                    )
                        continue;
                    const oldCharge = a.charges;
                    a.charges = amount === 'all' ? 0 : Math.max(0, a.charges - amount);
                    if (a.charges !== oldCharge) {
                        (emitBus ?? bus).emit({
                            type: 'charge-changed',
                            actorId: a.id,
                            round: currentRound,
                            oldCharge,
                            newCharge: a.charges,
                            reason: 'manip',
                        });
                    }
                }
            },
            // Single-target charge removal: subtract from ONE opposing actor (floored at 0,
            // immune actors skipped). Used for "decrease THAT enemy's charge" (Zosimos), routed
            // by eventCtx.repairerId. Mirror of removeEnemyCharges but one actor, not all.
            removeChargesFrom: (
                targetId: string,
                amount: number | 'all',
                applierAffinity?: AffinityName,
                emitBus?: CombatEventBus
            ): void => {
                const a = allActorsById.get(targetId);
                if (!a || a.chargeCount <= 0 || a.chargeLossImmune) return;
                // Charge-manip affinity gate: skip a target with affinity advantage over the
                // applier (applier disadvantaged vs it). No-op when affinity undefined/neutral.
                if (
                    applierAffinity &&
                    getAffinityMatchup(applierAffinity, a.affinity) === 'disadvantage'
                )
                    return;
                const oldCharge = a.charges;
                a.charges = amount === 'all' ? 0 : Math.max(0, a.charges - amount);
                if (a.charges !== oldCharge) {
                    (emitBus ?? bus).emit({
                        type: 'charge-changed',
                        actorId: a.id,
                        round: currentRound,
                        oldCharge,
                        newCharge: a.charges,
                        reason: 'manip',
                    });
                }
            },
            lowestSpeedIds: (): Set<string> => {
                if (actors.length === 0) return new Set<string>();
                const speeds = actors.map((a) => effectiveSpeedOf(a));
                const min = Math.min(...speeds);
                return new Set(actors.filter((_, i) => speeds[i] === min).map((a) => a.id));
            },
            // Every owner reads its OWN live HP, whichever slot and side it is on, over `maxHpOf`
            // — the cast-path selfHpPct's denominator too, so the gate flips at the same threshold
            // at cast vs drain time. An unresolvable owner or a zero max HP reads 100.
            selfHpPctFor: (ownerId: string): number => {
                const owner = allActorsById.get(ownerId);
                const maxHp = maxHpOf(ownerId);
                if (!owner || maxHp <= 0) return 100;
                return Math.max(0, Math.min(100, (owner.currentHp / maxHp) * 100));
            },
            adjacentAllyIdsFor: (ownerId: string): string[] => adjacentAllyIds(ownerId, actors),
            footprintAllyIdsFor: (ownerId: string): string[] | undefined => {
                const owner = allActorsById.get(ownerId);
                if (!owner) return undefined;
                return supportFootprintAllyIds({
                    pattern: parsedPatternForActor(owner),
                    anchor: owner.position,
                    sameSideLiving: actors.filter((a) => a.currentHp > 0),
                });
            },
        };
    };

    const playerSide = buildSideContext('player');
    const enemySide = buildSideContext('enemy');
    const bySide = (side: Side): SideContext => (side === 'player' ? playerSide : enemySide);

    // The per-round healing map. Rebound at the top of each round (in healing mode) so the
    // ctx's `credit` always writes into the CURRENT round's entries via this `let`.
    let currentRoundHealing = new Map<string, ActorHealing>();
    const healFor = (id: string): ActorHealing => {
        let h = currentRoundHealing.get(id);
        if (!h) {
            h = emptyActorHealing();
            currentRoundHealing.set(id, h);
        }
        return h;
    };
    // Recipient-keyed companion to `currentRoundHealing` (which is source-keyed). Rebound per
    // round in the same place, for the same reason.
    let currentRoundRecipientHealing = new Map<string, ActorHealing>();
    const recipientHealFor = (id: string): ActorHealing => {
        let h = currentRoundRecipientHealing.get(id);
        if (!h) {
            h = emptyActorHealing();
            currentRoundRecipientHealing.set(id, h);
        }
        return h;
    };
    /** #383: per-SOURCE repair total, keyed by the actor that PERFORMED the repair — the
     *  side-agnostic sibling of `currentRoundHealing`'s `perActor`, which is player-only by design
     *  (E5 §4.1) and must stay that way. A single gross number rather than an `ActorHealing`: the
     *  only consumer is `hp-snapshot.repairPerformed`, which reports the raw that arrived, and
     *  inventing effective/overheal buckets nobody reads would just be more to keep in sync.
     *  Rebound per round in the same place as its siblings, for the same reason. */
    let currentRoundSourceRepair = new Map<string, number>();
    // Per-round shield-granted accumulator (recipient actor id → total shield
    // actually added to its pool THIS round, post-cap delta). Mirrors `currentRoundHealing`'s
    // lifecycle: declared once here, captured by grantShieldToTarget's live closure, and rebound
    // fresh at the top of each round so it never accumulates across rounds. Surfaced as the
    // `granted` half of RoundData.perActorShield at the post-round push.
    let perActorShieldGranted = new Map<string, number>();
    // Reflect gear set: per-round reflected-thorns accumulator (ATTACKER actor id →
    // total reflected damage dealt back to it THIS round). Mirrors perActorShieldGranted's
    // lifecycle — declared once, written by the reflection block inside applyVictimDamage, and
    // rebound fresh each round so it never accumulates across rounds. Surfaced both as the
    // attacker's incoming (automatic via the sink) AND on RoundData.perActorReflected.
    let perActorReflected = new Map<string, number>();
    // Bomb-splash-on-death: per-round accumulator (adjacent-ally actor id → total splash damage
    // dealt to it THIS round by dying bombed allies). Mirrors perActorShieldGranted's lifecycle
    // (declared once, rebound fresh each round at ~3352, captured by the splash block in the death
    // seam). Surfaced as RoundData.perActorSplash at the post-round push (absent when empty).
    let perActorSplash = new Map<string, number>();
    // Per-victim skill-triggered detonation (positional): per-round accumulator (detonating
    // actor id → total detonation damage it dealt across footprint victims THIS round). Mirrors
    // perActorSplash's lifecycle (declared once, rebound fresh each round, captured by the
    // positional detonation loop). Sources the focus detonationDamage display row. Absent when
    // empty.
    let perActorDetonation = new Map<string, number>();
    // Per-round per-applier DoT-tick display tally (sourceId → {corrosion, inferno}). Populated
    // ONLY by the positional per-victim DoT-tick path; folded into the FOCUS actor's
    // corrosion/inferno display + raw totals at post-round assembly WITHOUT feeding cumulativeDamage
    // (the per-victim HP already lands via applyVictimDamage — exact mirror of perActorDetonation).
    // Empty on non-positional rounds.
    let perActorDot = new Map<string, { corrosion: number; inferno: number; generic: number }>();

    // #367: the incoming-repair % of a repair's RECIPIENT, read at the moment of the repair —
    // pre-fight baseline + its own self statuses + the enemy-applied delta, all live. The
    // arithmetic lives once, in `liveHealChannelPct` (read its doc), which the reactive-heal path
    // in triggers.ts calls for the same two channels.
    const recipientIncomingHealPct = (id: string): number =>
        liveHealChannelPct(
            statusEngine,
            id,
            'incomingHealPct',
            lastTurnCtxByActor.get(id),
            allActorsById.get(id)?.preFight?.incomingHeal ?? 0,
            // #396: the recipient's own named self statuses — the own half of the channel, and the
            // side the live enemy half is SHADOWED against. `victimSelfBuffs` is the same
            // three-channel read `victimIncomingModifiers` uses for the damage-side comparison —
            // scheduled (`selfBuffLookup`, i.e. the manual picker) plus the timed and aura
            // `'self'` ability statuses.
            victimSelfBuffs(statusEngine, id, selfBuffLookup)
        );

    // #447 — the OUTGOING-repair % of the ship PERFORMING a repair, the sibling of
    // `recipientIncomingHealPct` above: same helper, same freshness, the other channel.
    //
    // Owner ruling 2026-08-31: "leech is a full heal so it's affected by inc / outg heal". Every
    // cast, HoT and reactive repair folds this channel (`healing.test.ts`'s "fold order:
    // healModifier × outgoingHeal × incomingHeal"), and so do the two leech procs.
    //
    // UNFLOORED, deliberately — `incomingHealFactor` clamps its channel at 0 and the outgoing
    // factor is unclamped at every one of its sites (see the ⚠️ note on the helper in
    // `buffTotals.ts`).
    const performerOutgoingHealPct = (id: string): number =>
        liveHealChannelPct(
            statusEngine,
            id,
            'outgoingHealPct',
            lastTurnCtxByActor.get(id),
            allActorsById.get(id)?.preFight?.outgoingHeal ?? 0,
            victimSelfBuffs(statusEngine, id, selfBuffLookup)
        );

    // Heal target's live HP% (0..100) for `hpSubject:'target'` cast-time gates. Read at
    // the ACTING actor's turn start (pre-this-cast-heal): healTarget.currentHp already reflects
    // the turn-start DoT tick but not the cast's heal. Pre-#415, DPS mode had no `healTarget`, so
    // this always returned 100 there — a "below N" target gate always failed, inert by
    // construction. #415 anchors `healTarget` to the focus (the attacker, absent an explicit heal
    // target) in every mode, so DPS now reads this actor's real live HP% too. Defined here so
    // every player turn dispatch (attacker + walked team) reads the same denominator
    // (maxHpOf).
    const healTargetHpPctNow = (): number => {
        if (!healTarget) return 100;
        const maxHp = maxHpOf(healTarget.id);
        return maxHp > 0 ? (100 * Math.max(0, healTarget.currentHp)) / maxHp : 100;
    };

    // The healing rounds + first-destroyed-round seam. The detection needs the heal target to
    // actually take incoming damage — an enemy attack, or a reversed repair (#362).
    const healingRounds: HealingRoundEngine[] = [];
    // Backstop-only local: holds ONLY the post-round backstop's independent contribution
    // — the start-dead / no-`recordDestroyed` path where the heal target enters a round at
    // currentHp<=0 without ever being stamped by recordDestroyed. The normal
    // death round comes from the per-actor `healTarget.destroyedRound` field; this captures
    // only the case that field never sees.
    let backstopDestroyedRound: number | undefined;
    // Cheat Death consumption. A 'recurring'/always-active Cheat Death buff is
    // re-derived every round and is NOT stored in the StatusEngine's timed maps, so it cannot
    // be consumed by deleting it from a store (it would regenerate next round). Consumption is
    // therefore a per-actor ENGINE FLAG with combat lifetime: once an actor's intercept fires,
    // its id lands here and a SECOND lethal hit destroys it normally even though the recurring
    // buff is still in the snapshot. Declared OUTSIDE the round loop → persists across rounds.
    const cheatDeathConsumed = new Set<string>();
    // Lifeline (incoming-shield-grant): once-per-BATTLE fired flags, keyed `${victimId}:${abilityId}`.
    // Combat-lifetime (NOT reset per round) — the shield grant occurs at most once per combat.
    const thresholdShieldFired = new Set<string>();
    // Display-only: a spent Cheat Death keeps reappearing in the displayed buff list
    // for two reasons, depending on how it was granted. (1) Passive/aura grants (Tycho) are
    // re-derived from the persistent aura store every round and clearRemovable leaves auras
    // intact by design. (2) Active/charged cast-path grants (timed, Infinity) ARE deleted by
    // clearRemovable on consumption, but a slot that re-fires each round re-applies them. Either
    // way the chip would keep showing even though no further save is possible (consumption is the
    // flag above, not a permanent store removal). `cheatDeathConsumed` is combat-lifetime and
    // never re-armed (only ever .add'd / .has'd — see the intercept), so an actor present here
    // can never be saved again.
    //
    // We track the round the intercept fired (set alongside the flag) and hide the chip only in
    // rounds STRICTLY AFTER consumption: the consuming round still shows it (that round's chip
    // reflects the protection that was live and actually saved the unit), and every subsequent
    // round drops it. Pure display filter — does NOT touch save logic.
    const cheatDeathConsumedRound = new Map<string, number>();
    const hideSpentCheatDeath = (
        buffs: ActiveBuff[],
        ownerId: string,
        round: number
    ): ActiveBuff[] => {
        const consumedRound = cheatDeathConsumedRound.get(ownerId);
        return consumedRound !== undefined && round > consumedRound
            ? buffs.filter((b) => !CHEAT_DEATH_BUFFS.has(b.buffName))
            : buffs;
    };
    // Once-per-combat reactive repairs. Keyed `${ownerId}:${abilityId}`.
    // Declared OUTSIDE the round loop (combat lifetime, like cheatDeathConsumed) so a flagged
    // repair — Yazid's on-cheat-death-activated 60% repair — fires at most once per battle even
    // across rounds. Threaded into executeIntent's ctx; the executor checks/sets it.
    const oncePerCombatFired = new Set<string>();
    // Combat-lifetime per-(owner, ability, source) event counter for everyNthEvent gates.
    // Keyed `${ownerId}:${abilityId}:${repairerId}`; incremented on every qualifying enqueue-drain
    // and used to trigger removal only on the Nth event (e.g. Zosimos "every second repair").
    const repairCountBySource = new Map<string, number>();
    // Combat-lifetime proc-chance gates for equipment reactive procs. Keyed
    // `${ownerId}:${abilityId}`; each gate is a RateGate that fires with the ability's
    // procChance probability on each draw (random, like the crit/landing gates).
    const procChanceGates = new Map<string, RateGate>();
    // DoT-conversion rolls a cast drew at its landing for a same-cast count gate (R76), one per
    // landed stack, spent in order by the convert-dot executor
    // (`IntentExecContext.preDecidedConversions`). Cleared at each actor turn-start, after that
    // cast's reactions have drained.
    const preDecidedConversions = new Map<string, boolean[]>();
    // Firewall procs drawn at a landing whose Block Debuff grant has not resolved yet, per wearer
    // (`IntentExecContext.pendingBlockDebuffGrants`, R149). Cleared at each actor turn-start with
    // preDecidedConversions; a grant that never drains belongs to a ship that died.
    const pendingBlockDebuffGrants = new Map<string, number>();
    // Verdict cache for scoped proc abilities: procScope:'per-attack' keys it per sub-attack,
    // procScope:'per-debuff' (Insidiousness) per root-cast cap, an on-own-repair-to-ally proc
    // (Font of Power) per repair event — see each gate in triggers.ts.
    // Cleared at each actor turn-start beside reactionFiredThisAttack so a later turn rolls afresh.
    const procDecisionThisSubAttack = new Map<string, boolean>();
    // Numbers every reactive-intent resolution (`IntentExecContext.reactionFiringId`).
    let reactionFiringSeq = 0;
    // Dedicated crit-gate for counterattacks — a SEPARATE map, never any existing per-actor
    // crit gate, so it only ever creates keys for counter-carriers and draws no numbers from
    // another actor's stream.
    const counterCritGates = new Map<string, RateGate>();
    // Dedicated crit-gate for the reactive `damage` executor (Judge/Chakara/Incinerator/
    // Rhodium/Grif/FrontLine start-of-round/end-of-round/on-enemy-cleansed/on-enemy-charged-cast
    // procs). A NEW map, mirroring counterCritGates — keyed `${ownerId}:${abilityId}`, so it only
    // ever draws for ships carrying one of these abilities. `noCrit`-flagged abilities (Grif,
    // Rhodium) never touch this map at all (the `!noCrit &&` short-circuit in applyReactiveDamage
    // skips the roll entirely) — no gate is ever created for them, so they can never crit by
    // construction, independent of the RNG stream.
    const reactiveDamageCritGates = new Map<string, RateGate>();
    // The last reactive-damage `raw` each owner dealt, so a sibling reactive shield
    // enqueued on the SAME trigger (FrontLine's "Shield equal to 30% of the damage dealt")
    // can scale off the ACTUAL mitigated/crit amount rather than a flat attack approximation.
    // Written by applyReactiveDamage (below), read by the reactive-shield executor via the
    // exec ctx. Damage intent drains before the shield intent (enqueue order), so the value is
    // fresh when the shield reads it.
    const reactiveDealtByOwner = new Map<string, number>();

    // ═══════════════════════════════════════════════════════════════════════════════════════
    // Reactive extra-action timing analysis. Two death paths land an
    // extra-action grant in DIFFERENT rounds; the engine's grantExtraAction (below) dispatches
    // by whether the round-local turn queue is still being walked:
    //
    //  PATH A — during-turn deaths (on-destroyed self, on-ally-destroyed ally → Harvester).
    //    These fire from applyIncomingToTarget / the general death path, which run DURING an
    //    actor's turn. They are followed by the per-turn drainReactions (drain point (b))
    //    while the selection loop is still walking → the grant CAN bump the granter's pending
    //    count via processExtraActionGrants(granter, …), and the selection loop then re-picks the
    //    granter at its live speed-rank among the remaining actors (a same-round extra turn).
    //    `inTurnLoop` is true only while the loop body walks; the two drains OUTSIDE the loop
    //    (pre-loop and round-tail, named under Path B) see it false → Path B.
    //
    //  PATH B — out-of-turn-loop death (cross-round buffered grant). Fires when a death is
    //    reconciled while NO turn queue is live, which today means from either of the two drains
    //    that sit outside the selection loop:
    //      • drain point (a), the `round-started` drain, which runs BEFORE `inTurnLoop = true`; and
    //      • the `round-ended` drain at the round TAIL, which runs after the turn loop's `finally`
    //        has reset the flag — see that `finally`'s own comment.
    //    An extra-action grant arriving from either is buffered (inTurnLoop false →
    //    grantExtraAction pushes onto `pendingExtraActions`) and flushed at the top of the NEXT
    //    round, before that round's pre-loop drain and turn loop: the buffered granter's pending
    //    count is bumped one extra (respecting once-per-round via THAT round's extraActionFired
    //    set) → the on-kill extra action lands the round AFTER the kill is registered. Sibling
    //    NON-extra-action reactives on the same death are not buffered at all — they execute in the
    //    next generation of the same drain pass, so an on-enemy-destroyed CHARGE reactive
    //    (Liberator's "all allies add 1 charge") applies immediately and the charges carry into the
    //    next round → correct.
    //    ⚠️ PATH B IS REACHABLE, through the two drains named above, and shipped kits reach it:
    //    an end-of-round reactive `damage` proc (Incinerator's "at the end of the round, this
    //    unit deals 100% damage to all enemies with Inferno" — or Judge's "at the start of the
    //    round … to all enemies with less than 50% HP" on the other drain) that lands a kill
    //    emits ship-destroyed → the `on-enemy-destroyed` listener enqueues → drainQueue runs
    //    that intent in the SAME pass's next generation → a Sokol/Liberator `extra-action` grant
    //    reaches grantExtraAction with inTurnLoop false → Path B. Live on a multi-enemy board
    //    (the fight has to continue into the next round for the flush to land). Deaths DURING a
    //    turn still take Path A (positional applyOutgoingToEnemy → recordDestroyed inside the
    //    live queue).
    //
    // pendingExtraActions is COMBAT-lifetime (outside the round loop) so a kill reconciled at the
    // end of round R survives into round R+1's pool build. Each entry is flushed (and removed)
    // exactly once at the next round's start.
    // ═══════════════════════════════════════════════════════════════════════════════════════
    const pendingExtraActions: {
        granterId: string;
        abilityId: string;
        oncePerRound: boolean;
        endOfRound: boolean;
        recipients?: 'self' | 'other-allies';
    }[] = [];

    // Per-round set of actor ids that received a positive HP repair this round (C2b-3).
    // Cleared at each round top; read in buildTurnArgs for the target-repaired gate.
    const repairedThisRound = new Set<string>();

    // Actors hit by a direct attack this round (damage landed on shield or HP).
    // Mirrors repairedThisRound. Feeds the not-hit-this-round gate (Alacrity). Cleared each
    // round alongside repairedThisRound.
    const hitThisRound = new Set<string>();

    // Actors that cast their charged skill this round (`restore-allies`' gate). Cleared at each
    // round top.
    const chargedCastThisRound = new Set<string>();
    bus.on('skill-fired', (e) => {
        if (e.slot === 'charged') chargedCastThisRound.add(e.actorId);
    });

    // Once-per-attack guard. Cleared at every actor turn-start so all per-hit `attacked`
    // events of ONE sub-attack collapse to a single counter, while a separate later attack (a
    // different turn) counters again. NOT per-round. The key carries the triggering
    // event's sub-attack index, so a `hits: N` cast — N consecutive full attacks inside ONE turn
    // — draws N counters rather than collapsing into one.
    const counterFiredThisTurn = new Set<string>();

    // Sibling once-per-attack guard for SELF-scoped reactive buff/heal/charge riders on the
    // per-hit triggers (on-attacked / on-ally-attacked; see oncePerAttackGuardKey). Same
    // lifecycle as counterFiredThisTurn — cleared at every actor turn-start so a multi-hit / AoE
    // attack applies a self-rider once, while a later attack (a different turn) applies it again.
    const reactionFiredThisAttack = new Set<string>();

    // Installed per ROUND (below, where the deferral flags live — inside the `for (let r …)` body,
    // above the turn loop, so one install serves every turn of that round). Engine scope so the
    // healing ctx — built above the round loop — can route a reversal's consequence log through the
    // same buffer. Default is a direct emit: a reversal that somehow fires before the first round
    // installs one still logs, it just cannot be deferred (there is no window open to defer into).
    let emitConsequenceLog: (ev: CombatEvent) => void = (ev) => bus.emit(ev);
    // Installed per ROUND (below, next to `creditDealt`), for the same reason and by the same
    // pattern as `emitConsequenceLog` above: the reversal branch inside `applyHealToTarget` has to
    // book its burn on the round accumulators (`roundPerTargetDamage` / `roundPerTargetDealt`),
    // and those are declared fresh each round BELOW this ctx. Read through the binding at call
    // time; never copy its value into the healingCtx object literal.
    //
    // Default is a NO-OP, unlike emitConsequenceLog's default direct-emit: a reversal firing before
    // the first round installed one has no round accumulator to book into, so there is nothing
    // meaningful to fall back to.
    let bookReversalDamage: (
        victimId: string,
        applierId: string | undefined,
        amount: number
    ) => void = () => {};
    // Installed by the round loop beside `rearmDeadAdds` (it closes over the round's turn pools);
    // read through the binding at call time. No-op until the first round installs it.
    let reviveAllyHook: (casterId: string, addId: string) => void = () => {};
    // The SHARED healing ctx (built once; closures capture the live target + currentRoundHealing
    // through the `let`/the target reference). Constructed whenever `healTarget` is set — which
    // includes `'battle'` runs (battle mode anchors `healTarget` to the focus actor above), NOT
    // healing mode only. The ctx is therefore shared by both modes, and does NOT tell them apart
    // for ROUTING: recipient choice comes from the ability's target, never from the run mode.
    // `perRecipientApply` below is the one mode-derived axis, and it is APPLICATION
    // only — the healing calculator opts in explicitly, and a battle run always wants it.
    const healingCtx: HealingRuntimeCtx | undefined = healTarget
        ? {
              targetId: healTarget.id,
              reviveAlly: (casterId, addId) => reviveAllyHook(casterId, addId),
              perRecipientApply: (input.perRecipientHealApply ?? false) || runMode === 'battle',
              credit: (actorId, bucket, amount) => {
                  healFor(actorId)[bucket] += amount;
              },
              creditRecipient: (recipientId, bucket, amount) => {
                  recipientHealFor(recipientId)[bucket] += amount;
              },
              creditPerformed: (sourceId, amount) => {
                  currentRoundSourceRepair.set(
                      sourceId,
                      (currentRoundSourceRepair.get(sourceId) ?? 0) + amount
                  );
              },
              recipientMaxHp: maxHpOf,
              recipientIncomingHealPct,
              recipientIncomingHealAmpPct: (rid) =>
                  incomingHealAmpForRecipient(
                      incomingHealAmpAbilitiesOf(rid),
                      (abilityId, chance) =>
                          rollRateGate(procChanceGates, `${rid}:${abilityId}`, chance),
                      (role) => livingAdjacentAllyHasRole(rid, role)
                  ),
              casterHealAmpPct: (casterId, rid) => {
                  const amps = healAmpAbilitiesOf(casterId);
                  if (amps.length === 0) return 0;
                  return healAmplificationForCast(
                      amps,
                      { targetHpPct: selfHpPctOf(rid), selfHpPct: selfHpPctOf(casterId) },
                      (abilityId, chance) =>
                          rollRateGate(procChanceGates, `${casterId}:${abilityId}`, chance)
                  );
              },
              // `repairSourceId` (#362): the actor credited with this repair — the caster
              // for a cast repair, the applier for a HoT tick, the leeching actor for a leech.
              // Every call site is REQUIRED to supply it (the parameter is not optional, so
              // `tsc` reports an arity error at any site that forgets).
              //
              // Its ONE reader is R11's log row, which names it as `healerId` — DISPLAY ONLY (see
              // the reversal branch below and the `reversed-repair-log` doc comment in
              // `events.ts`). Do NOT wire it into damage/kill attribution: a reversed repair's
              // KILL credit belongs to the debuff's applier, not the healer (R7′).
              applyHealToTarget: (raw, victim, repairSourceId) => {
                  // Dead target → all overheal, and NO reversal: a corpse takes no reversed repair.
                  if (victim.currentHp <= 0) {
                      return { reversed: false, consumed: 0, overheal: raw };
                  }
                  // ── #362 Reversed Repairs ────────────────────────────────────────────────
                  // "Incoming repairs damage this unit instead" (Zosimos's charged skill).
                  //
                  // WHY THIS LINE. `raw` arriving here is already post-crit, post-healModifier,
                  // post-outgoingHealBuff and post-`incomingHealPct` — which is where
                  // `Inc. Repair Down` lives — and it is PRE-deficit-clamp (the clamp is three
                  // lines below). So three of the rulings are satisfied by POSITION alone and
                  // must not be recomputed here:
                  //   R3 — a target at full HP takes the FULL amount (pre-clamp),
                  //   R4 — the repair's crit carries into the burn (post-crit),
                  //   R6 — Inc. Repair Down applies FIRST and the reduced amount reverses.
                  // And because this closure is the ONLY line in the engine where HP goes up,
                  // R2 ("every repair, any source") is satisfied by position too: cast repairs,
                  // HoT ticks, leech self-repairs and reactive repairs all funnel through here.
                  // Shield GRANTS are not repairs and go through grantShieldToTarget, untouched.
                  const reversal = reversedRepairsOn(statusEngine, victim);
                  if (reversal) {
                      // R1: a raw HP burn at face value. No shield drain, no Protection redirect,
                      // no defence mitigation, no Barrier — `applyVictimDamage` owns all four and
                      // is deliberately NOT entered. R5 ("nothing reacts") follows from the same
                      // choice: no counterattack, no Reflect thorns, no incoming-leech proc, no
                      // on-damaged passives, because none of those live on this path. A kill by
                      // reversal likewise fires no bomb death-splash — the splash block is at the
                      // `applyVictimDamage` call site, gated on ITS `'destroyed'` outcome, and
                      // this path deliberately has no such block.
                      //
                      // NO `hp-changed` EMIT, DELIBERATELY (#362 fix-wave-2, M-2). `hp-changed` is
                      // the trigger `on-hp-threshold-crossed` subscribes to (`triggers.ts`, the
                      // "when this unit drops below N% HP" passives), so emitting one here would
                      // arm a reaction off the burn. R5 says NOTHING reacts to a reversal, and
                      // this is that ruling applied to the one reaction that does not live inside
                      // `applyVictimDamage` — every other one is fenced by simply not entering the
                      // funnel. Consistent, not an oversight: a player whose ship drops past 50%
                      // to a reversed repair does not get the low-HP passive, exactly as they get
                      // no counterattack, no Reflect and no on-damaged rider. The BAR still moves
                      // (the intake booking below is what the report reads); only the trigger is
                      // withheld. Do not "fix" this by emitting one without re-opening R5.
                      //
                      // `burn` clamps `raw` at 0: a reversal only ever REMOVES HP. The normal
                      // (non-reversed) path below floors its own effect at 0 via the deficit
                      // clamp (`Math.max(0, Math.min(raw, targetMaxHp - victim.currentHp))`), and
                      // this path owes that same guarantee — `incomingHealPct` is unclamped
                      // upstream, so `raw` can already be negative by the time it reaches here,
                      // and a negative `raw` here would silently RAISE `currentHp`, uncapped by
                      // max HP, with no log row and no booked amount.
                      const burn = victim.damageImmune === true ? 0 : Math.max(0, raw);
                      victim.currentHp = Math.max(0, victim.currentHp - burn);
                      // ── R7′ ATTRIBUTION: the APPLIER, never the healer ───────────────────────
                      // The damage AND the kill belong to the Zosimos that inflicted the status,
                      // exactly the way a DoT's damage and kills belong to whoever applied the DoT.
                      // `repairSourceId` (the healer whose repair was reversed) is deliberately NOT
                      // used for the damage credit or the kill below — only for the log row's
                      // `healerId`, which is DISPLAY ONLY (see the `emitConsequenceLog` call below).
                      // Naming the healer in the log does not put the healer back in the attribution
                      // path: `applierId` stays the sole `actorId`/`creditDealt`/`killerId` — R7′ is
                      // unaffected by a reader who merely SHOWS who cast the undone repair.
                      //
                      // ⚠️ AN EARLIER RULING SAID THE OPPOSITE and was RETRACTED by the owner. The
                      // healer did not choose this; it cast a repair. Crediting it damage — and a
                      // kill on its own ally — would put an enemy's debuff on a support ship's
                      // damage line and, worse, name a medic as its own team-mate's killer. If you
                      // are here because "the healer caused it", that is the argument that was
                      // already rejected: do not flip it back.
                      //
                      // `applierId` is undefined when the status came from the scheduled channel
                      // (a debuff hand-ticked in the calculator's enemy-debuff picker was never
                      // cast by anyone). NO FALLBACK TO THE HEALER — that is the very attribution
                      // R7′ rejects. No credit, and `killerId: undefined` on the death event, which
                      // `recordDestroyed` already tolerates (a DoT-tick batch has no killer either).
                      //
                      // `byDirectDamage: false` is REQUIRED, not merely defensible: `triggers.ts`
                      // gates the killer-targeted on-destroyed reactions (Faust's purge,
                      // Martyrdom, Paracelsus) on it, so a `true` here would make those triggers
                      // spend on a kill their owner never chose. It is also correct on its own
                      // terms — a reversed repair is not a hit, so the consumables that spend on a
                      // direct hit (Barrier charges, Ironclad's nth-hit counter) must not see one.
                      //
                      // R8: Cheat Death still intercepts, through the ONE shared death path the
                      // damage funnel uses — the only survival layer that reaches a reversed repair.
                      //
                      // The burn's numeric booking (R7′'s damage half) mirrors what the DoT tick
                      // path does — victim-keyed intake plus a per-applier dealt credit — and is
                      // written by `bookReversalDamage`, installed per round below.
                      //
                      // `currentRound`, `actingActorId` and `emitConsequenceLog` are engine-scope
                      // `let`s declared BELOW this ctx. Reading them at CALL time is safe (the run
                      // loop has long since assigned them); copying their values into the ctx
                      // literal at construction time would not be. Route through the bindings.
                      //
                      // `currentRound`, NOT the round loop's `r`: `r` is block-scoped to
                      // `for (let r = 1; …)` and is simply not in scope here — this ctx is built
                      // above the loop. `currentRound` is the engine-scope mirror maintained for
                      // exactly this reason ("so closures defined once outside the loop can stamp
                      // the correct round"), and the charge-changed emitters just above already
                      // read it the same way.
                      bookReversalDamage(victim.id, reversal.applierId, burn);
                      // R11: every reversal writes its own combat-log row, lethal or not. Without
                      // it a non-lethal reversal emits NOTHING — the player watches a repair land,
                      // achieve nothing, and HP drop, with no line connecting the three. Routed
                      // through `emitConsequenceLog` so a reversal firing inside a deferral window
                      // (a reactive repair during a positional apply does exactly that) nests under
                      // the attack that caused it instead of printing above it.
                      //
                      // `burn > 0` (#362 fix-wave-2, M-8): "every reversal" means every reversal
                      // that BURNED something. A 0-magnitude repair reverses into a 0-magnitude
                      // burn — `bookReversalDamage` already drops it on its own `amount <= 0`
                      // guard and `victim.currentHp` does not move — so a row here would announce
                      // "repairs reversed 0" for an event with no observable consequence. The gate
                      // is the same one the CAST path applies upstream (`healRawSum > 0` in
                      // playerTurn.ts silences a repair that resolved to nothing at all); this
                      // extends it to the channels that have no such upstream gate (HoT ticks,
                      // leech self-repairs, reactive repairs).
                      if (burn > 0) {
                          emitConsequenceLog({
                              type: 'reversed-repair-log',
                              victimId: victim.id,
                              ...(reversal.applierId !== undefined
                                  ? { applierId: reversal.applierId }
                                  : {}),
                              // `healerId` (#362 fix-wave-1): the repair's source, for DISPLAY only
                              // — see the guardrail above and the `reversed-repair-log` doc comment
                              // in `events.ts`. `repairSourceId` is always a real id here (the
                              // parameter is required at every `applyHealToTarget` call site), so
                              // this is unconditional, unlike `applierId` which the scheduled
                              // channel can leave undefined.
                              healerId: repairSourceId,
                              amount: burn,
                              round: currentRound,
                          });
                      }
                      resolveLethalHp(victim, {
                          round: currentRound,
                          statusEngine,
                          cheatDeathConsumed,
                          cheatDeathConsumedRound,
                          bus,
                          emitConsequenceLog,
                          actingActorId,
                          killerId: reversal.applierId,
                          byDirectDamage: false,
                      });
                      // Deliberately NOT `repairedThisRound.add(...)` — nothing was repaired, so
                      // the target-repaired gate must stay shut. (Unrelated to R9: Zosimos's own
                      // charge passive keys off an enemy CASTING a repair, upstream of this
                      // closure, and is untouched by any of this.)
                      //
                      // ── R10′: NOTHING books on the healer ────────────────────────────────────
                      // Not repairs cast, not effective healing, not overhealing. "We don't need
                      // to book it as anything other than damage from a debuff" — and that damage
                      // is booked above, on the applier.
                      //
                      // ⚠️ Do NOT surface it as the healer's OVERHEALING by returning
                      // `{consumed: 0, overheal: raw}` — a shape every call site credits. That
                      // books the raw as overheal AND leaves the call sites' gross
                      // `directHeal`/`hotHeal` credit standing. Hence the `{ reversed: true }` arm
                      // carrying no numbers at all: it makes every site fail to compile until it
                      // moves its gross credit below the call.
                      //
                      // This is also still why the naive `incomingHealPct: -200` sign flip fails:
                      // that fold is unclamped, so it books `consumed: 0` plus a NEGATIVE overheal
                      // — no damage, no healing, garbage statistics, green tests throughout.
                      return { reversed: true };
                  }
                  const targetMaxHp = maxHpOf(victim.id);
                  // The deficit is floored at 0 so a heal can never REDUCE HP, even on a target
                  // whose currentHp somehow stands above its max. Floor at 0 → consumed 0,
                  // overheal = raw (the whole heal is wasted, which is correct in that state).
                  const consumed = Math.max(0, Math.min(raw, targetMaxHp - victim.currentHp));
                  victim.currentHp += consumed;
                  // A repair that restores nothing (its target is at full HP) is still a repair
                  // (R133b): the target-repaired gate and the Zosimos charge clause read it.
                  if (raw > 0) repairedThisRound.add(victim.id);
                  return { reversed: false, consumed, overheal: raw - consumed };
              },
              grantShieldToTarget: (raw, victim = healTarget) => {
                  // dead → no-op. `gross: 0` (not `raw`) is the value that would keep a grant onto
                  // a CORPSE silent at #418's emit gate: a saturated pool and a dead recipient are
                  // both "granted 0", and only `gross` separates "the grant landed and was clipped"
                  // from "nothing was applied at all".
                  //
                  // ⚠️ It is correct but NOT test-observable, measured 2026-08-28: no emit site can
                  // reach this arm. `recipientsFor` never selects a dead ship on the two cast paths,
                  // and the reactive executor `continue`s on `recipientHp <= 0` before its shield
                  // branch. The one channel that DOES reach here — a damage-taken leech shield onto
                  // a fresh corpse — is the standing-leech site below, which emits no
                  // shield-applied by design. Mutating this to `gross: raw` reddens nothing.
                  // See the matching note in shieldAppliedEvent.test.ts before "fixing" a test for it.
                  if (victim.currentHp <= 0) return { granted: 0, gross: 0 };
                  const targetMaxHp = maxHpOf(victim.id);
                  // Capped at the recipient's max HP (`maxHpOf`, static for the fight). The cap is
                  // enforced at grant time only; an existing pool is never shrunk.
                  // Post-cap delta: record the REAL increase, not `raw`. A grant that
                  // exceeds the maxHP cap records only the portion that actually landed, so the
                  // surfaced `granted` matches the pool growth the UI shows.
                  const before = victim.shieldPool;
                  victim.shieldPool = Math.min(victim.shieldPool + raw, targetMaxHp);
                  const actualGranted = victim.shieldPool - before;
                  perActorShieldGranted.set(
                      victim.id,
                      (perActorShieldGranted.get(victim.id) ?? 0) + actualGranted
                  );
                  // H3.6: return the REAL pool growth so the cast path / reactive executor can
                  // build the shield-applied event's `amount`; #418 adds `gross` so those sites
                  // can gate the EMIT on the attempt rather than on the growth. `raw` can be
                  // negative in no shipped path, but Math.max keeps `gross` from ever reporting a
                  // grant that could not have happened.
                  return { granted: actualGranted, gross: Math.max(0, raw) };
              },
              playerIds,
              enemyIds: enemyRecipientIds,
              recipientActor: (id) => allActorsById.get(id),
          }
        : undefined;

    /**
     * The `'lowest-hp-ally'` selector, resolved SIDE-RELATIVE to `ownerId` — over the
     * owner's OWN roster on either side (locked team symmetry). Lowest currentHp/maxHp, owner
     * EXCLUDED, ties broken by source order; `undefined` when the owner is the only living
     * candidate ("the OTHER ally" is nobody, never a self-target).
     *
     * ONE ranking for the whole engine: this delegates to `lowestHpAllyRecipients`, the same
     * helper the cast path (`recipientsFor` in playerTurn) binds — a second hand-copied ranking is
     * the shape that produced the one-directional defects in #306. `allyHpFraction` over the
     * healing ctx supplies the buff-aware max HP the helper's doc requires, and both `playerIds`
     * and `enemyIds` are fixed source-order arrays, which is what makes the tie-break the
     * documented one.
     *
     * Feeds `IntentExecContext.lowestHpAllyIdFor` (reactives) and the standing-leech procs.
     * `undefined` without a healing ctx: there is no live HP view to rank over, and the consumers
     * answer "no recipient" rather than falling back to the owner. Pre-#415 this guard always
     * tripped in DPS mode (no `healTarget` meant no `healingCtx`); #415 anchors `healTarget` to the
     * focus in every mode, so `healingCtx` is now always built — DPS mode ranks a real
     * `lowest-hp-ally` recipient too, rather than defaulting to "no recipient".
     */
    const lowestHpAllyIdForOwner = (ownerId: string): string | undefined => {
        if (!healingCtx) return undefined;
        const ownerActor = allActorsById.get(ownerId);
        if (!ownerActor) return undefined;
        return lowestHpAllyRecipients({
            casterId: ownerId,
            candidateIds: ownerActor.side === 'enemy' ? healingCtx.enemyIds : healingCtx.playerIds,
            hpFractionOf: (id) => allyHpFraction({ id, healing: healingCtx }),
        })[0];
    };

    /**
     * Mirror ONE LANDED repair onto the RECIPIENT axis (`perRecipient`).
     *
     * The axis is defined as "keyed by the actor the repair LANDED ON", but until this change only
     * the direct cast-repair site (playerTurn.ts) credited it — HoT ticks, standing/taken leeches and
     * reactive repairs credited the SOURCE axis alone. That made the axis unusable as the report's
     * consumption basis: pointing `effectiveHealing`/`overheal` at it dropped every non-cast repair
     * (measured on the healing goldens: Magnolia's leech overheal 1258 → 0, the HoT scenario's
     * 2000 → 500, Isha's reactive effective 15000 → 0). Call this wherever a repair's pool
     * application succeeds, with the same RAW bucket the source axis used.
     *
     * ⚠️ GATED on `perRecipientApply` — the guarantee the axis doc leans on is that a legacy
     * single-target run leaves the map EMPTY. Ungated credits here would make it non-empty and
     * break that guarantee.
     *
     * Only call this where the pool application actually happened. Several sources credit the source
     * axis's RAW bucket for recipients they never repair (a non-heal-target `all-allies` leech share);
     * mirroring those would invent a landing that did not occur.
     */
    const creditLandedRepair = (
        recipientId: string,
        rawBucket: 'directHeal' | 'hotHeal',
        raw: number,
        consumed: number,
        overheal: number
    ): void => {
        if (!healingCtx?.perRecipientApply) return;
        healingCtx.creditRecipient?.(recipientId, rawBucket, raw);
        healingCtx.creditRecipient?.(recipientId, 'effectiveHeal', consumed);
        healingCtx.creditRecipient?.(recipientId, 'overheal', overheal);
    };

    /**
     * #383: mirror a repair onto the per-SOURCE axis (`currentRoundSourceRepair`), keyed by the
     * actor that PERFORMED it. The `runCombat`-local twin of `creditLandedRepair`, with the same
     * three rules — call it wherever a repair's pool application SUCCEEDS, with the same gross
     * `raw` the source bucket used, and only where the application actually happened.
     *
     * ⚠️ GATED on `perRecipientApply` for the same reason the landing axis is: the assembler tells
     * "not measured" (fall back to the `heal-performed` sum) from "measured, none performed" by
     * whether `hp-snapshot.repairPerformed` is present at all, and an ungated credit here would
     * make a legacy healing run look measured when it is not.
     *
     * ⚠️ A HoT TICK MUST NOT CALL THIS (locked ruling R2, #367). Ticking is not performing a
     * repair — the tick books `repairReceived` on its holder and credits no source. If you are
     * adding a credit inside `tickHot`, you are adding the wrong one.
     *
     * Like its twin, this is a closure and not an export: the cast path (playerTurn.ts) and the
     * reactive executor (triggers.ts) live in other modules and reach the same accumulator through
     * `healingCtx.creditPerformed`, which duplicates the flag check inline.
     */
    const creditPerformedRepair = (sourceId: string, raw: number): void => {
        if (!healingCtx?.perRecipientApply) return;
        healingCtx.creditPerformed?.(sourceId, raw);
    };

    // --- Reactive triggers ---
    // Intent queues (FIFO), one per side. Reactive listeners enqueue follow-up
    // executions; the engine drains them at the drain points. Pure listeners (enqueue only) keep
    // the contract that the executor is the ONLY state mutator.
    const intentQueues: Record<Side, Intent[]> = { player: [], enemy: [] };
    // Per-owner reactive listeners: the FOCUS/attacker owner FIRST, then every walked team owner
    // in input order (fixed order = deterministic enqueue order). Each owner's guards key on its
    // OWN events; the executor routes the follow-up to the owner's runtime. A team actor with no
    // walk has no reactive abilities → omitted.
    const reactivePerOwner: { ownerId: string; reactiveAbilities: typeof reactiveAbilities }[] = [
        { ownerId: 'attacker', reactiveAbilities },
        ...teamActors
            .filter((t) => teamRuntimeById.has(t.id))
            .map((t) => ({
                ownerId: t.id,
                reactiveAbilities: teamRuntimeById.get(t.id)!.reactiveAbilities,
            })),
    ];
    // Enemy-side actor ids: every enemy ATTACKER. They walk runPlayerTurn and
    // emit the full reactive event suite with side === 'enemy'; ally-scoped player listeners MUST
    // treat all of them as non-allies. `seenEnemyAttackerIds` is never empty — the normalization
    // boundary refuses an absent/empty roster.
    const isEnemySide = (actorId: string): boolean => seenEnemyAttackerIds.has(actorId);
    // Damaged-ally role lookup for role-filtered reactions (Graphite). Roles come from
    // ship data on the healing page (TeamActorInput.role / the focus actor's input.role);
    // built for ALL player actors for uniformity even though in healing mode only the heal
    // target is ever attacked. An actor without a role stays OFF the map → roleOf returns
    // undefined → role-filtered reactions stay dormant for hits on it (conservative).
    // Also seeded from enemyAttackers' own `role` (EnemyActorInput.role) — the map is
    // side-agnostic BY KEY (any actor id, either side). Consumed by Meatshield's
    // defense-substitution gate (via matchesRoleCategory) on EITHER side, and by Graphite's
    // player-only reaction.
    const roleByActorId = new Map<string, ShipTypeName>();
    if (input.role) roleByActorId.set(focusActorId, input.role);
    for (const t of teamActors) if (t.role) roleByActorId.set(t.id, t.role);
    for (const e of input.enemyAttackers ?? []) if (e.role) roleByActorId.set(e.id, e.role);
    // Actor id → ship name (mirrors roleByActorId, side-agnostic by key) for the live
    // `ally-on-team` roster check (Isha/Nayra reciprocal Override gate). Only populated when a
    // caller supplies ship names (team sim); left empty in single-ship DPS / manual runs → the
    // gate keeps its assume-met fallback. Threaded into executeIntent's IntentExecContext below.
    const nameByActorId = new Map<string, string>();
    if (input.name) nameByActorId.set(focusActorId, input.name);
    for (const t of teamActors) if (t.name) nameByActorId.set(t.id, t.name);
    for (const e of input.enemyAttackers ?? []) if (e.name) nameByActorId.set(e.id, e.name);
    // #363: `factionByActorId`/`factionOf` (actor id → faction, for `factionFilter`'d ally
    // scopes) is built further up this function, right after `playerIds` — it has to exist
    // BEFORE the attacker/team-actor `registerActorAbilityStatuses` calls and the
    // `buildEnemyPlayerActorRuntime` call, all of which consult it. See that construction site's
    // comment for the map's contract (side-agnostic by key, unknown-faction-never-matches).
    // Enemy-side reactive per-owner list: every enemy ATTACKER's own reactive
    // abilities (e.g. Chakara's start-of-round self Attack Up).
    const enemyReactivePerOwner = enemyPlayerRuntimes.map((rt) => ({
        ownerId: rt.actor.id,
        reactiveAbilities: rt.reactiveAbilities,
    }));
    // ONE bySide loop registers both sides. registerReactiveListeners holds NO module-level
    // state: it only attaches per-call `bus.on(...)` subscriptions closing over its args, so
    // registering per side independently is safe — a second call adds an independent listener set
    // without disturbing the other side's registration. The length-gate is a pure early-exit: an
    // empty `perOwner` array already makes registerReactiveListeners a no-op (its body is a
    // single `for (const {..} of perOwner)` loop), so a bare-stat-enemy run registers nothing on
    // the enemy side; the player side's `perOwner` always has the attacker, so its gate never
    // trips.
    const perOwnerBySide: Record<
        Side,
        { ownerId: string; reactiveAbilities: typeof reactiveAbilities }[]
    > = {
        player: reactivePerOwner,
        enemy: enemyReactivePerOwner,
    };
    for (const side of ['player', 'enemy'] as const) {
        const perOwner = perOwnerBySide[side];
        if (perOwner.length === 0) continue;
        registerReactiveListeners({
            bus,
            perOwner,
            enqueue: (intent) => intentQueues[side].push(intent),
            // Player registration: opposing = enemy-side (isEnemySide). Enemy registration:
            // opposing = player-side, its negation — a per-call `isOpposing`, so an
            // enemy owner's opposing/ally reactions route against the correct side.
            isOpposing: side === 'enemy' ? (id: string) => !isEnemySide(id) : isEnemySide,
            roleOf: (id) => roleByActorId.get(id),
            adjacentAllyIdsFor: (ownerId: string) =>
                bySide(isEnemySide(ownerId) ? 'enemy' : 'player').adjacentAllyIdsFor(ownerId),
            // #363: live self-status names for `requireDamagedAllyStatus` (Fuying's "when an ally
            // IN Stealth … is directly damaged"). The SAME closure serves both side
            // registrations: `selfBuffNamesForOwners` keys 'self'-side statuses by the actor's own
            // id and is side-agnostic (the read `isStealthed` and the targeting stealth-filter
            // already share), so an enemy-side Fuying gates on her enemy-side allies' Stealth with
            // no mirrored branch.
            statusNamesOf: (actorId: string) => selfBuffNamesForOwners(statusEngine, [actorId]),
            // A landed enemy's debuff count, read at the landing (`on-enemy-debuff-inflicted`).
            // Combat-wide map, so one closure serves both side registrations.
            debuffCountOf: (actorId: string) => {
                const a = allActorsById.get(actorId);
                return a ? actorDebuffCount(statusEngine, a) : 0;
            },
            // #363: the owner's ACTIVE support footprint, for the `patternScoped` reactive
            // family's affected-ally gate ("when an ally within the active pattern is directly
            // damaged / has their shield destroyed"). Threaded exactly like `adjacentAllyIdsFor`
            // above — one closure resolving the OWNER's own side, so an enemy-side owner gates on
            // its own side's footprint with no mirrored branch. It is the SAME resolver the
            // recipient-side narrowing (`footprintFilteredRecipients`) already consumes for these
            // abilities, so the two layers can never disagree about who is inside the pattern.
            footprintAllyIdsFor: (ownerId: string) =>
                bySide(isEnemySide(ownerId) ? 'enemy' : 'player').footprintAllyIdsFor(ownerId),
            // Owner max HP (`maxHpOf`, static for the fight) — gates Tenacity's >25% filter.
            // id-keyed and side-agnostic, so the same closure serves both side registrations.
            maxHpOf,
            // The same self-HP reading the drain gate uses, taken when a hit lands (A8).
            // Stasis/Disable when the event happens (`Intent.ownerTurnBlockedAtEvent`).
            isTurnBlockedOf: (ownerId: string) => isTurnBlocked(ownerId),
            selfHpPctOf: (ownerId: string) =>
                bySide(isEnemySide(ownerId) ? 'enemy' : 'player').selfHpPctFor?.(ownerId) ?? 100,
        });
    }

    /**
     * Owner ruling R76 (Belladonna): a DoT conversion counts for a count gate written after the
     * DoT in the SAME cast, so the conversion rolls are drawn at the landing rather than when the
     * reaction drains. For each living, not turn-blocked converter on `casterId`'s side (its
     * `convert-dot` on `on-ally-debuff-inflicted`, the owner included, matching `dotType`), draw
     * the roll each of the `stacks` landed stacks' reaction would draw — one per stack — and park
     * them in `preDecidedConversions` for the executor to spend in order. A repeat ask reads the
     * parked rolls and draws only the stacks not yet parked. Returns, per converter, the family
     * converted into and how many of the stacks convert.
     */
    const decideSameCastConversions = (
        casterId: string,
        victimId: string,
        dotType: DoTType,
        stacks: number
    ): { family: string; converted: number }[] => {
        const out: { family: string; converted: number }[] = [];
        for (const { ownerId, reactiveAbilities: owned } of [
            ...reactivePerOwner,
            ...enemyReactivePerOwner,
        ]) {
            if (isEnemySide(ownerId) !== isEnemySide(casterId)) continue;
            if (allActorsById.get(ownerId)?.destroyedRound !== undefined) continue;
            for (const { ability } of owned) {
                const cfg = ability.config;
                if (
                    cfg.type !== 'convert-dot' ||
                    passiveSuppressedFor(ownerId, ability) ||
                    ability.trigger !== 'on-ally-debuff-inflicted' ||
                    cfg.fromDotType !== dotType ||
                    ability.conditions.length > 0
                )
                    continue;
                const key = dotConversionKey(ownerId, ability.id, victimId, casterId, dotType);
                const rolls = preDecidedConversions.get(key) ?? [];
                while (rolls.length < stacks) {
                    rolls.push(
                        drawDotConversion(ownerId, ability.id, cfg, {
                            procChanceGates,
                            effectiveStatsFor: (id) => {
                                const actor = allActorsById.get(id);
                                return actor
                                    ? effectiveStatsOf(statusEngine, selfBuffLookup, actor)
                                    : undefined;
                            },
                        })
                    );
                }
                preDecidedConversions.set(key, rolls);
                const converted = rolls.slice(0, stacks).filter(Boolean).length;
                if (converted > 0) out.push({ family: cfg.buffName, converted });
            }
        }
        return out;
    };

    /**
     * Owner ruling R149: Firewall's Block Debuff takes effect at once — a proc on a skill's first
     * debuff blocks that same skill's later debuffs (and anything else landing on the wearer
     * before the grant resolves). So the proc is drawn HERE, as the debuff lands, not when the
     * reaction drains: one draw per landed debuff (R122), from the very gate the executor would
     * draw from (`drawProcVerdict`). A success counts in `pendingBlockDebuffGrants` until the
     * executor spends it and writes the grant, and every landing decision reads that count beside
     * the store. The grant itself stays on the drain, so the skill's own damage never sees it.
     *
     * Covers the wearer's `on-debuffed` self-grants of Block Debuff that carry a proc chance and
     * no gate. A wearer under Block Buff could not take the grant, so its success blocks nothing.
     * Returns the verdicts by ability id, for the landing's `debuff-applied` to carry
     * (`preDecidedProcs`); undefined when the wearer has none.
     */
    const decideBlockDebuffAtLanding = (wearerId: string): Record<string, boolean> | undefined => {
        const wearer = allActorsById.get(wearerId);
        if (!wearer || wearer.destroyedRound !== undefined) return undefined;
        let verdicts: Record<string, boolean> | undefined;
        for (const { ownerId, reactiveAbilities: owned } of [
            ...reactivePerOwner,
            ...enemyReactivePerOwner,
        ]) {
            if (ownerId !== wearerId) continue;
            for (const { ability } of owned) {
                const cfg = ability.config;
                const pc = ability.procChance;
                if (
                    ability.trigger !== 'on-debuffed' ||
                    ability.target !== 'self' ||
                    cfg.type !== 'buff' ||
                    !isBlockDebuff(cfg.buffName) ||
                    ability.conditions.length > 0 ||
                    ability.procScope !== undefined ||
                    passiveSuppressedFor(ownerId, ability)
                )
                    continue;
                // `passesProcChanceGate`'s pass-through chances never draw.
                const verdict =
                    pc === undefined || pc <= 0 || pc >= 1
                        ? true
                        : drawProcVerdict(ownerId, ability.id, pc, procChanceGates);
                (verdicts ??= {})[ability.id] = verdict;
                if (verdict && !recipientCarriesBlockBuff(statusEngine, wearerId)) {
                    pendingBlockDebuffGrants.set(
                        wearerId,
                        (pendingBlockDebuffGrants.get(wearerId) ?? 0) + 1
                    );
                }
            }
        }
        return verdicts;
    };

    // Owner-routed executor context: the executor resolves an intent's owner runtime
    // from this map for per-owner landing gates, charge caps, sourceId, bomb effective-attack.
    const runtimesById = new Map<string, PlayerActorRuntime>([
        ['attacker', attackerRuntime],
        ...teamRuntimeById,
    ]);

    // Every actor's runtime regardless of side. `runtimesById` is PLAYER-side only, which is the
    // right scope for owner-routed player accounting but the wrong one for any per-owner ABILITY
    // scan: a ship carries its kit onto whichever side it is placed. Used by the leech maps and
    // their procs below so an enemy's passive leech is registered and resolvable exactly like a
    // player's. Player entries win a key collision (the focus is keyed 'attacker', so there is
    // none in practice) — same precedence as `runtimeFor`.
    const allRuntimesById = new Map<string, PlayerActorRuntime>([
        ...enemyPlayerRuntimeByActorId,
        ...runtimesById,
    ]);

    // User-authored standing "+N% defense" passives per owner: unconditional, self-scoped
    // `defense` modifiers on a passive slot, added in the skill editor. They join the victim's
    // percentage defence channel (`victimIncomingModifiers`), so every hit the owner takes
    // mitigates on the raised defence. A parser-filled one (`autoFilled`) is skipped: the parser
    // mints none for a ship's own "+N% defense" text because the ship's stats already carry it
    // (#784), and a kit saved before that still holds one. A ship passive stops contributing
    // while its holder is turn-blocked (`livePassiveEntries`).
    interface StandingDefence {
        pct: number;
        source?: 'equipment';
    }
    const standingDefenceByOwner = new Map<string, StandingDefence[]>();
    for (const [ownerId, rt] of allRuntimesById) {
        const entries: StandingDefence[] = [];
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const a of slot.abilities) {
                const c = a.config;
                if (
                    c.type === 'modifier' &&
                    c.channel === 'defense' &&
                    a.target === 'self' &&
                    a.conditions.length === 0 &&
                    !a.scaling &&
                    a.autoFilled !== true
                ) {
                    entries.push({ pct: c.value, ...(a.source ? { source: a.source } : {}) });
                }
            }
        }
        if (entries.length > 0) standingDefenceByOwner.set(ownerId, entries);
    }
    const standingDefencePctOf = (ownerId: string): number =>
        livePassiveEntries(ownerId, standingDefenceByOwner.get(ownerId) ?? []).reduce(
            (sum, e) => sum + e.pct,
            0
        );

    // Passive-slot standing leeches per owner (damage-leech spec §4): X% of credited
    // damage repaired/shielded immediately at credit time. Scanned once at setup from each
    // runtime's reactive-partitioned castSkills (passive-slot heal/shield abilities are
    // on-cast, not reactive, so they remain here after partitioning). Healing mode only.
    interface StandingLeech {
        kind: 'heal' | 'shield';
        pct: number;
        target: AbilityTarget;
        noCrit: boolean;
        scope: 'all' | 'detonation';
        /** #447: the producing ability's id, stamped onto the repair event this entry emits so
         *  the `on-own-repair-to-ally` re-entrancy guard has its key. IN-MEMORY ONLY — never
         *  serialise it (`nextId()` runs off a never-reset module counter). */
        abilityId: string;
        /** Provenance for the turn-block suppression — see `livePassiveEntries`. */
        source?: 'equipment';
    }
    const standingLeeches = new Map<string, StandingLeech[]>();
    if (healTarget) {
        for (const [ownerId, rt] of allRuntimesById) {
            const entries: StandingLeech[] = [];
            for (const slot of rt.castSkills.slots) {
                if (slot.slot !== 'passive') continue;
                for (const a of slot.abilities) {
                    const c = a.config;
                    if ((c.type === 'heal' || c.type === 'shield') && c.basis === 'damage-dealt') {
                        entries.push({
                            kind: c.type,
                            pct: c.pct,
                            target: a.target,
                            noCrit: c.type === 'heal' ? (c.noCrit ?? false) : true,
                            scope: c.leechScope ?? 'all',
                            abilityId: a.id,
                            ...(a.source ? { source: a.source } : {}),
                        });
                    }
                }
            }
            if (entries.length > 0) standingLeeches.set(ownerId, entries);
        }
    }

    // Passive damage-taken abilities per owner (damage-leech spec §5): each enemy ATTACK on a
    // victim procs that victim's own abilities AFTER the attack's shield-first drain. Sibling
    // shape to the standing leeches above — scanned once at setup from every runtime, keyed by
    // owner id. The non-positional consumption site reads only the heal target's list (enemy
    // attacks land on the heal target in that model), so its behavior is unchanged; the
    // per-owner map prepares the per-victim positional path (Phase-5 follow-up). Healing mode only.
    interface TakenLeech {
        kind: 'heal' | 'shield';
        pct: number;
        noCrit: boolean;
        requiresHpDamage: boolean;
        /** Malvex "When directly damaged as a primary target": a covered hit of an area
         *  pattern does not proc it. */
        requirePrimaryTarget: boolean;
        /** #447 — see the sibling field on `StandingLeech`. */
        abilityId: string;
        /** Provenance for the turn-block suppression — see `livePassiveEntries`. */
        source?: 'equipment';
    }
    const takenLeechesByOwner = new Map<string, TakenLeech[]>();
    if (healTarget) {
        for (const [ownerId, rt] of allRuntimesById) {
            const entries: TakenLeech[] = [];
            for (const slot of rt.castSkills.slots) {
                if (slot.slot !== 'passive') continue;
                for (const a of slot.abilities) {
                    const c = a.config;
                    if ((c.type === 'heal' || c.type === 'shield') && c.basis === 'damage-taken') {
                        entries.push({
                            kind: c.type,
                            pct: c.pct,
                            noCrit: c.type === 'heal' ? (c.noCrit ?? false) : true,
                            requiresHpDamage: c.requiresHpDamage ?? false,
                            requirePrimaryTarget: c.requirePrimaryTarget ?? false,
                            abilityId: a.id,
                            ...(a.source ? { source: a.source } : {}),
                        });
                    }
                }
            }
            if (entries.length > 0) takenLeechesByOwner.set(ownerId, entries);
        }
    }

    // Per-actor victim-side incoming-effect abilities (incoming-reduction + incoming-block),
    // side-agnostic (a ship defends on either team). Built once from BOTH runtime maps; empty for
    // actors without the relevant equipment. Consumed today only by the %-reduction fold in the
    // positional path; incoming-block is collected here too for the later block task.
    const incomingAbilitiesById = new Map<string, Ability[]>();
    for (const rt of [...runtimesById.values(), ...enemyPlayerRuntimeByActorId.values()]) {
        if (incomingAbilitiesById.has(rt.actor.id)) continue; // dedupe if an actor is in both maps
        const incoming: Ability[] = [];
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const a of slot.abilities) {
                // #363: an ALLY-scoped incoming-reduction is NOT a self-effect, so it must not be
                // keyed onto its own carrier here. The second pass below is its sole authority —
                // it is the only place that applies the aura's footprint + faction narrowing, and
                // collecting it here too would hand the carrier an un-narrowed copy (Fuying is
                // Tianchen, so the faction filter would pass, and her Not-Self pattern's exclusion
                // of her own cell would be silently bypassed). Deliberately narrow to
                // 'incoming-reduction': every equipment/skill-text member of the other four
                // families is `target: 'self'`, so nothing else changes.
                if (a.config.type === 'incoming-reduction' && a.target === 'all-allies') continue;
                if (
                    a.config.type === 'incoming-reduction' ||
                    a.config.type === 'incoming-block' ||
                    a.config.type === 'incoming-shield-grant' ||
                    a.config.type === 'damage-reflection' ||
                    // Voron/Orel's reactive self-DoT transform, consumed at the
                    // applyVictimDamage funnel below (direct intake only).
                    a.config.type === 'transform-incoming-to-dot'
                ) {
                    incoming.push(a);
                }
            }
        }
        if (incoming.length) incomingAbilitiesById.set(rt.actor.id, incoming);
    }

    // #363 (Fuying): the corpus's first ALLY-scoped incoming reduction — "All Tianchen allies with
    // Stealth take 30% less direct damage". Every other member of this family reduces damage on the
    // CARRIER, so the map above has never needed to fan out: it keys each actor's OWN passive-slot
    // abilities, and the victim-side read (`incomingAbilitiesOf(victim.id)`) therefore never saw a
    // teammate's aura. An ally-scoped aura has to land on the RECIPIENTS' lists instead.
    //
    // Recipients = the carrier's living same-side roster, narrowed by the SAME shared composition
    // every other #363 site uses (`resolveSupportRecipients`: footprint first, then faction):
    //
    //  • FOOTPRINT — the aura carries `patternScoped`, OWNER-RULED 2026-08-22: a Stealthed Tianchen
    //    ally standing OUTSIDE Fuying's active pattern takes FULL damage. `footprintAllyIdsFor`
    //    returns `undefined` for a non-positional / non-support pattern, which per this codebase's
    //    convention means "do not narrow" — so a non-positional fixture still sees the aura.
    //  • FACTION — an actor whose faction is unknown never matches (conservative; the aura can only
    //    under-reach, never over-reach, when faction data is missing).
    //
    // ⚠️ There is NO owner exclusion here, and adding one would be a bug — see
    // `allyScopedIncomingRecipients`'s own doc comment (incomingEffects.ts) for the full owner-
    // inclusion argument; it owns this rule since it sits with the resolver. Short version: Fuying
    // falls out of her own aura's recipient set only because her Not-Self pattern omits her own
    // cell and `self-stealth` never holds true for her, not because of any hardcoded exclusion.
    //
    // The RECIPIENT SET is computed once: positions and patterns are fixed for the fight, and the
    // only dynamic input (which allies are still alive) cannot change an answer that matters — a
    // dead actor takes no damage, so its presence in or absence from the footprint is moot.
    //
    // The OWNER's liveness is emphatically NOT captured here. Each distributed entry records which
    // actor it came from in `allyScopedOwnerByRecipient`, and `incomingAbilitiesOf` filters dead
    // owners out on every read — see `withLiveAllyScopedOwners` for the owner ruling (the aura
    // stops when its carrier dies) and why the filter sits on the LIST accessor rather than inside
    // `incomingReductionPartsForHit`.
    //
    // recipientId → (abilityId → owner actor id). Keyed by ability id to MIRROR
    // `addIncomingAbilityDeduped`'s own id-keyed dedupe: whichever owner won the dedupe race is the
    // owner recorded, so the map can never disagree with the list it annotates.
    const allyScopedOwnerByRecipient = new Map<string, Map<string, string>>();
    for (const rt of [...runtimesById.values(), ...enemyPlayerRuntimeByActorId.values()]) {
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const a of slot.abilities) {
                // A reflect amplification (Nifo) rides the same fan-out: it answers to its
                // carrier's liveness and turn-block exactly as the reduction aura does.
                if (
                    a.config.type !== 'incoming-reduction' &&
                    a.config.type !== 'reflect-amplification'
                )
                    continue;
                if (a.target !== 'all-allies') continue; // self-scoped → handled by the pass above
                const ownerSide = rt.actor.side;
                const recipients = allyScopedIncomingRecipients({
                    ability: a,
                    ownerId: rt.actor.id,
                    livingSameSideIds: actorsBySide(ownerSide)
                        .filter((x) => x.currentHp > 0)
                        .map((x) => x.id),
                    footprintAllyIds: bySide(ownerSide).footprintAllyIdsFor(rt.actor.id),
                    factionOf,
                });
                for (const recipientId of recipients) {
                    const list = incomingAbilitiesById.get(recipientId) ?? [];
                    // #363 item 5: id-keyed dedupe (addIncomingAbilityDeduped) — an actor present
                    // in BOTH runtime maps would otherwise risk two DISTINCT Ability objects for
                    // the same underlying ability contributing twice and doubling the reduction.
                    // Object-identity dedupe (`list.includes(a)`) only caught the narrower case of
                    // the exact same object appearing twice.
                    addIncomingAbilityDeduped(list, a);
                    incomingAbilitiesById.set(recipientId, list);
                    // First writer wins, matching the dedupe above (a second owner offering an
                    // ability with the SAME id never made it into `list`, so it must not claim
                    // ownership of the entry that did).
                    const owners =
                        allyScopedOwnerByRecipient.get(recipientId) ?? new Map<string, string>();
                    if (!owners.has(a.id)) owners.set(a.id, rt.actor.id);
                    allyScopedOwnerByRecipient.set(recipientId, owners);
                }
            }
        }
    }
    // Reads the owner's CURRENT liveness AND turn-block on every call (this closure runs per hit),
    // so a carrier's aura stops protecting its allies the moment it dies or is stasised. Returns
    // the stored array BY REFERENCE for an actor with no ally-scoped entries and nothing
    // suppressed.
    // `incomingAbilitiesById` holds the #363 ALLY-SCOPED fan-out: a carrier's `all-allies`
    // incoming-reduction is written into every RECIPIENT's list, with the real owner recorded in
    // `allyScopedOwnerByRecipient`. So "is this passive suppressed" is the OWNER's question, not
    // the recipient's — the same axis `withLiveAllyScopedOwners` uses for the dead-owner filter
    // and the aura gate uses via `casterId`. Asking the recipient would both strip a stasised ship
    // of a teammate's protection and let a stasised carrier go on protecting.
    const incomingAbilitiesOf = (id: string): Ability[] => {
        const ownerByAbilityId = allyScopedOwnerByRecipient.get(id);
        const live = withLiveAllyScopedOwners(
            incomingAbilitiesById.get(id) ?? [],
            ownerByAbilityId,
            isActorAlive
        );
        // Common case: no ally-scoped entry, so every ability is this actor's own and ONE
        // `isTurnBlocked` read (a full status-store walk) answers for the whole list — and an
        // unsuppressed list comes back by reference. The per-entry path below is the rare one.
        if (ownerByAbilityId === undefined || ownerByAbilityId.size === 0) {
            return livePassiveEntries(id, live);
        }
        return live.filter((a) => !passiveSuppressedFor(ownerByAbilityId.get(a.id) ?? id, a));
    };

    // Per-actor recipient-side incoming-heal-amplification abilities (Exuberance),
    // side-agnostic (a ship can be a heal recipient on either team). Built once from BOTH runtime
    // maps; empty for actors without the relevant equipment. Read via
    // `incomingHealAmpAbilitiesOf` at the heal-apply fold, which hands the list to
    // `incomingHealAmpForRecipient` (healAmplification.ts) per recipient.
    //
    // The same walk collects the CASTER-side twin (Nourishment / Vivacious Repair:
    // `heal-amplification`), read via `healAmpAbilitiesOf` by the healing ctx's
    // `casterHealAmpPct` for repairs that do not come from a cast.
    const incomingHealAmpAbilitiesById = new Map<string, Ability[]>();
    const healAmpAbilitiesById = new Map<string, Ability[]>();
    for (const rt of [...runtimesById.values(), ...enemyPlayerRuntimeByActorId.values()]) {
        if (incomingHealAmpAbilitiesById.has(rt.actor.id) || healAmpAbilitiesById.has(rt.actor.id))
            continue; // dedupe if an actor is in both maps
        const heals: Ability[] = [];
        const amps: Ability[] = [];
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const a of slot.abilities) {
                if (a.config.type === 'incoming-heal-amplification') heals.push(a);
                if (a.config.type === 'heal-amplification') amps.push(a);
            }
        }
        if (heals.length) incomingHealAmpAbilitiesById.set(rt.actor.id, heals);
        if (amps.length) healAmpAbilitiesById.set(rt.actor.id, amps);
    }
    // A living ally of `role` stands on a cell adjacent to `id`, read now. Board adjacency is the
    // one `adjacentAllyIds` defines (destroyed ships never count).
    const livingAdjacentAllyHasRole = (id: string, role: ShipRoleCategory): boolean =>
        adjacentAllyIds(id, actorsBySide(isEnemySide(id) ? 'enemy' : 'player')).some((allyId) =>
            matchesRoleCategory(roleByActorId.get(allyId), [role])
        );
    const incomingHealAmpAbilitiesOf = (id: string): Ability[] =>
        livePassiveEntries(id, incomingHealAmpAbilitiesById.get(id) ?? []);
    const healAmpAbilitiesOf = (id: string): Ability[] =>
        livePassiveEntries(id, healAmpAbilitiesById.get(id) ?? []);

    // Per-actor attacker-side outgoing-amplification abilities (Menace/Giant Slayer),
    // side-agnostic (a ship amplifies on either team). Built once from BOTH runtime maps; empty for
    // actors without the relevant equipment. Consumed by the per-victim amplification hook on the
    // positional path.
    const outgoingAbilitiesById = new Map<string, Ability[]>();
    for (const rt of [...runtimesById.values(), ...enemyPlayerRuntimeByActorId.values()]) {
        if (outgoingAbilitiesById.has(rt.actor.id)) continue; // dedupe if an actor is in both maps
        const outgoing: Ability[] = [];
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const a of slot.abilities) {
                if (a.config.type === 'outgoing-amplification') {
                    outgoing.push(a);
                }
            }
        }
        if (outgoing.length) outgoingAbilitiesById.set(rt.actor.id, outgoing);
    }
    const outgoingAbilitiesOf = (id: string): Ability[] =>
        livePassiveEntries(id, outgoingAbilitiesById.get(id) ?? []);

    // "While this unit is alive, all other allies take N% less damage" (`ally-damage-reduction`):
    // carrier id → the percentage its side's OTHER units take less. Built from BOTH runtime maps
    // and keyed on the kit text, so either side can carry it.
    const allyDamageAuraByOwnerId = new Map<string, number>();
    for (const rt of [...runtimesById.values(), ...enemyPlayerRuntimeByActorId.values()]) {
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const a of slot.abilities) {
                if (a.config.type !== 'ally-damage-reduction') continue;
                allyDamageAuraByOwnerId.set(rt.actor.id, a.config.pct);
            }
        }
    }
    /** The actors alive when the current turn's cast began, or null outside a cast (start/end of
     *  round drains and the turn-start damage before the cast), where liveness is read live. Read by the reductions that count living allies
     *  (`allyDamageAuraFactorFor`, `livingAlliesOf`): a cast that kills an ally still counts it for
     *  every one of its victims, the next cast does not (owner rulings 2026-12-06, #519). Set at
     *  the start of each cast, cleared when the next turn is selected. */
    let aliveAtCastStart: ReadonlySet<string> | null = null;
    /** Freeze the living roster for the cast about to begin (`aliveAtCastStart`). Taken after the
     *  acting unit's turn-start damage, which reads liveness live. */
    const beginCastLiveness = (): void => {
        aliveAtCastStart = new Set(
            allActors.filter((a) => a.currentHp > 0 && isActorAlive(a.id)).map((a) => a.id)
        );
    };
    const countsAsAliveThisCast = (actorId: string): boolean =>
        aliveAtCastStart ? aliveAtCastStart.has(actorId) : isActorAlive(actorId);
    /** The product of `(1 - pct/100)` over every carrier on `victimId`'s side other than the victim
     *  that counts as alive. Its own factor outside the non-defence cap: see
     *  `IncomingReductionParts.livingAllyFactor`. */
    const allyDamageAuraFactorFor = (victimId: string): number => {
        if (allyDamageAuraByOwnerId.size === 0) return 1;
        const side = allActorsById.get(victimId)?.side;
        let factor = 1;
        for (const [ownerId, pct] of allyDamageAuraByOwnerId) {
            if (ownerId === victimId || allActorsById.get(ownerId)?.side !== side) continue;
            if (!countsAsAliveThisCast(ownerId) || isTurnBlocked(ownerId)) continue;
            factor *= Math.max(0, 1 - pct / 100);
        }
        return factor;
    };
    // Meatshield (R4 refit-active passive — APPROXIMATION): per-actor set of ids
    // carrying an active `defense-substitution` passive, side-agnostic (a carrier can be on
    // either team — mirrors incomingAbilitiesById/outgoingAbilitiesById above). Built once from
    // BOTH runtime maps; empty for actors without the ability → substitutedDefenceFor below is
    // a no-op.
    const defenseSubstitutionCarrierIds = new Set<string>();
    for (const rt of [...runtimesById.values(), ...enemyPlayerRuntimeByActorId.values()]) {
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            if (slot.abilities.some((a) => a.config.type === 'defense-substitution')) {
                defenseSubstitutionCarrierIds.add(rt.actor.id);
                break;
            }
        }
    }
    // FrontLine's "while it has an active shield, it gains 2500 defense": per-actor
    // flat conditional-defence bonus, keyed by owner id -> flat bonus points. Side-agnostic, built
    // once from BOTH runtime maps, mirroring defenseSubstitutionCarrierIds. The GATE
    // (hasShield(ownerId)) is deliberately NOT checked here — it must be re-evaluated fresh on
    // every substitutedDefenceFor call (hasShield reads the LIVE shieldPool), so the bonus appears
    // the instant the owner holds a shield and reverts the instant it is consumed/expires. Empty
    // for actors without the ability → substitutedDefenceFor's added term is 0 for everyone else.
    const conditionalDefenceBonusByActorId = new Map<string, number>();
    for (const rt of [...runtimesById.values(), ...enemyPlayerRuntimeByActorId.values()]) {
        for (const slot of rt.castSkills.slots) {
            if (slot.slot !== 'passive') continue;
            for (const a of slot.abilities) {
                if (
                    a.config.type === 'conditional-stat' &&
                    a.config.stat === 'defence' &&
                    a.config.condition === 'self-shield'
                ) {
                    conditionalDefenceBonusByActorId.set(rt.actor.id, a.config.flat);
                }
            }
        }
    }
    // Every ability each runtime carries, cast path AND reactive list. A Protection grant can sit
    // on either: Lionheart's round-start grant rides a live trigger, so `partitionReactiveAbilities`
    // moves it out of `castSkills`.
    const protectionScanRuntimes = [
        ...runtimesById.values(),
        ...enemyPlayerRuntimeByActorId.values(),
    ];
    const allAbilitiesOf = (rt: PlayerActorRuntime): Ability[] => [
        ...rt.castSkills.slots.flatMap((slot) => slot.abilities),
        ...rt.reactiveAbilities.map((r) => r.ability),
    ];
    // Ships whose Protection is consumable (Lionheart: "all Protection is removed" after a
    // redirect). Keyed on the ability CARRIER, so a stack another ship stole from him is not.
    const clearProtectionOnRedirectIds = new Set<string>(
        protectionScanRuntimes
            .filter((rt) =>
                allAbilitiesOf(rt).some(
                    (a) =>
                        a.config.type === 'buff' &&
                        a.config.buffName === 'Protection' &&
                        a.config.clearAllOnRedirect === true
                )
            )
            .map((rt) => rt.actor.id)
    );
    // Board-level Protection gate: true iff ANY ability on the board grants Protection, OR any
    // actor carries a SCHEDULED Protection self-buff (SelectedGameBuff — the DPS/Healing
    // Calculator's manual "active buffs" input, e.g. protectionAccum in tests; independent of any
    // ability). `selfBuffLookup` (built above from `[...selfBuffs, ...teamActors.flatMap(t =>
    // t.selfBuffs)]`) already indexes every scheduled self-buff by name, so re-using it here is
    // the cheapest correct check for that source. A board-level boolean (not a per-actor carrier
    // Set) is deliberate — Protection can be stolen/transferred onto a ship that carries no grant
    // of its own, and the boolean only asserts "Protection is possible here," which is the gate
    // protectorsFor needs. Scans every slot and the reactive list, since a grant need not be a
    // passive-slot aura.
    const hasAnyProtectionGrant =
        (selfBuffLookup.get('Protection')?.length ?? 0) > 0 ||
        protectionScanRuntimes.some((rt) =>
            allAbilitiesOf(rt).some(
                (a) => a.config.type === 'buff' && a.config.buffName === 'Protection'
            )
        );
    // Protection damage transfer (deferred mechanic, now consumed). A protector is any living
    // ally that holds >=1 Protection stack; it intercepts a fraction of its allies' direct
    // damage. Side-agnostic by construction (resolves allies via bySide), mirroring
    // defenseSubstitutionCarrierIds. Fastest-first ordering drives the multi-protector cascade.
    const protectorsFor = (victim: CombatActor): { actor: CombatActor; stacks: number }[] => {
        if (!hasAnyProtectionGrant) return [];
        // Protection coverage = ALL living same-side allies (no self-cover), independent of
        // board adjacency. `adjacentAllyIdsFor` narrows to hex-neighbours in positional
        // encounters, which would wrongly shrink coverage — genuinely adjacency-scoped
        // mechanics (Lionheart's pre-combat HP gift, Centurion) keep using it; Protection
        // does not. Behavior-identical to before in non-positional production.
        const allyIds = [...allActorsById.values()]
            .filter((a) => a.side === victim.side && a.currentHp > 0 && a.id !== victim.id)
            .map((a) => a.id);
        const out: { actor: CombatActor; stacks: number }[] = [];
        for (const id of allyIds) {
            if (id === victim.id) continue;
            const actor = allActorsById.get(id);
            if (!actor || actor.currentHp <= 0) continue;
            // Aggregate across ALL status sources (scheduled snapshot + timed + aura/accum ability
            // statuses) — NOT snapshot().activeSelfBuffs alone, which misses aura-granted Protection
            // (real Meatshield) and any non-'attacker' owner (the Cheat-Death-detection
            // trap documented below at the Barrier/Cheat-Death read sites).
            const stacks = selfBuffStacksForOwner(statusEngine, id, 'Protection');
            if (stacks > 0) out.push({ actor, stacks });
        }
        out.sort((a, b) => {
            const sa = effectiveStatsOf(statusEngine, selfBuffLookup, a.actor).speed;
            const sb = effectiveStatsOf(statusEngine, selfBuffLookup, b.actor).speed;
            if (sb !== sa) return sb - sa;
            // A position-less pair ranks equal (both Infinity); the stable sort keeps roster order.
            const pa = positionTurnRank(a.actor.position);
            const pb = positionTurnRank(b.actor.position);
            return pa === pb ? 0 : pa - pb;
        });
        return out;
    };
    // "Any direct damage dealt to a non-defender ally that is not transferred by Protection is
    // dealt as if that ally had this Unit's defense." Protection-as-damage-transfer is now
    // IMPLEMENTED (see `protectorsFor` above + the transfer block in `applyVictimDamage`, which
    // peels `redirectFraction × P` off a hit BEFORE this substitution is applied) — so this
    // function only ever substitutes for the NON-TRANSFERRED remainder of a living non-defender
    // ally's damage; the transferred portion is a separate hit re-mitigated on the protector's own
    // defence via `protectionCascade`. Called from EVERY defence-read site (defenseProfileOf, the
    // reactive read, the cast turn's bound-target read) so every attack type sees the same
    // mitigation — wiring it into only one path would silently diverge across attack types. The
    // one exception is a counter-attack, held out pending a ruling (see `reactiveHitInputs`).
    // `fallback` is the site's OWN pre-substitution defence value (raw stats, buffed/effective, or
    // a last-turn-ctx read — whichever that site already computed), so a victim with no applicable
    // carrier reads that value unchanged. The carrier shares its HANGAR defence (`stats.defence`,
    // which carries the pre-fight squad-leader and pre-combat passive folds): its own mid-fight
    // Defense Up/Down does not change the shared figure (game change, 2026-10). The victim's own
    // defence modifiers still apply on top at each site. Multi-carrier tie-break (no known
    // in-game dup case): the HIGHEST hangar defence among living, same-side carriers wins.
    const substitutedDefenceFor = (victim: CombatActor, fallback: number): number => {
        if (victim.currentHp <= 0) return fallback; // dead victims are never substituted
        // FrontLine's "while it has an active shield, it gains 2500 defense" — an
        // ADDITIVE flat bonus on top of whatever defence value this victim would otherwise read
        // (the substitution below, or the site's own fallback), gated live on hasShield(victim.id)
        // so it is re-evaluated fresh on every hit and reverts the instant the shield is consumed
        // or expires. `hasShield` is declared later in this closure (below) but is already
        // initialized by the time this function is actually CALLED (deep in the battle loop) —
        // same closure-ordering convention as every other helper this function reads.
        // Both defence channels below are SHIP passives — no equipment builder emits
        // `conditional-stat` or `defense-substitution`, pinned by
        // `turnBlockedDefenceChannels.test.ts` — so each is gated on its own owner being able to
        // act, with no provenance split to make (see `livePassiveEntries` for the general rule).
        const conditionalDefenceBonus = isTurnBlocked(victim.id)
            ? undefined
            : conditionalDefenceBonusByActorId.get(victim.id);
        const shieldDefenceBonus =
            conditionalDefenceBonus !== undefined && hasShield(victim.id)
                ? conditionalDefenceBonus
                : 0;
        // DEFENDER victims are never substituted (R4 text: "non-defender ally"). Substitution
        // requires PROVING the victim is a known non-defender role — an unknown/missing role
        // (no role data threaded for this actor) stays dormant (no substitution), matching the
        // codebase's established convention for this exact ambiguity: matchesRoleCategory(undefined,
        // ...) always returns false, so an unknown role can never satisfy "is a non-defender" here
        // either (mirrors Graphite's role-filtered reaction staying dormant on an unknown role —
        // see triggers.ts's forced-targeting/role-filter gates).
        const victimRole = roleByActorId.get(victim.id);
        if (!victimRole || matchesRoleCategory(victimRole, ['DEFENDER'])) {
            return fallback + shieldDefenceBonus;
        }
        let bestDefence: number | undefined;
        for (const carrierId of defenseSubstitutionCarrierIds) {
            if (carrierId === victim.id) continue; // a carrier never substitutes for itself
            // The CARRIER's passive is what substitutes, so it is the carrier's own turn-block
            // that switches it off — not the victim's.
            if (isTurnBlocked(carrierId)) continue;
            const carrier = allActorsById.get(carrierId);
            if (!carrier || carrier.currentHp <= 0 || carrier.side !== victim.side) continue;
            // eslint-disable-next-line no-restricted-syntax -- the carrier shares its hangar defence, not its buffed one
            const carrierDefence = carrier.stats.defence;
            if (bestDefence === undefined || carrierDefence > bestDefence) {
                bestDefence = carrierDefence;
            }
        }
        return (bestDefence ?? fallback) + shieldDefenceBonus;
    };

    // Is this actor currently Stealthed? Sibling to isStasised — reads the actor's active
    // self-buff names (snapshot + timed + active ability statuses). 'Stealth' is the buff name the
    // positional targeting stealth-filter also queries (triggers.ts buildForcedTargetingStatus).
    const isStealthed = (actorId: string): boolean =>
        selfBuffNamesForOwners(statusEngine, [actorId]).includes('Stealth');

    /** The attacker's squad-leader crit-damage modifier, percent: `outgoingCritDamage`, plus
     *  `outgoingCritDamageInStealth` while the attacker holds Stealth (Tianchao Cipher III). The
     *  one place both are read. */
    const leaderOutgoingCritDamagePct = (attackerId: string): number => {
        const pre = allActorsById.get(attackerId)?.preFight;
        if (!pre) return 0;
        const inStealth = pre.outgoingCritDamageInStealth;
        return (
            pre.outgoingCritDamage + (inStealth !== 0 && isStealthed(attackerId) ? inStealth : 0)
        );
    };

    // Does the given actor currently carry a live Corrosion or Inferno DoT
    // stack? (Anemone — "takes 25% less direct damage from enemies debuffed with a Damage
    // over Time effect", evaluated against the ATTACKER of an incoming hit.) Sibling to
    // isStealthed/isStasised; reads the DoT containers directly off the CombatActor.
    const attackerHasDot = (actorId: string): boolean => {
        const a = allActorsById.get(actorId);
        return !!a && (a.corrosionEntries.length > 0 || a.infernoEntries.length > 0);
    };
    // Does the given actor currently carry its own "Barrier Recharging"
    // self-status? (Panon — "gains 20% damage reduction from all sources when affected by
    // Barrier Recharging.") Local alias over barrierRecharging.ts's lookup, which is shared with
    // triggers.ts's Barrier-grant gate.
    const hasBarrierRecharging = (actorId: string): boolean =>
        holdsBarrierRecharging(statusEngine, actorId);
    // Does the given actor currently hold an active shield pool? (Malvex — "When this Unit has an
    // active shield, it gains 10% damage reduction.") Reads the live absorption pool directly off
    // the CombatActor, mirroring hasBarrierRecharging.
    const hasShield = (actorId: string): boolean =>
        (allActorsById.get(actorId)?.shieldPool ?? 0) > 0;
    // The given actor's own live HP% (0..100) at this instant, for
    // Tormenter's HP-proportional incoming-reduction scaling. Defaults 100 for an unresolvable
    // actor/zero max HP (inert — no reduction).
    const selfHpPctOf = (actorId: string): number => {
        const a = allActorsById.get(actorId);
        const maxHp = maxHpOf(actorId);
        if (!a || maxHp <= 0) return 100;
        return (100 * a.currentHp) / maxHp;
    };
    // The victim's own DoT reductions (Vortex Veil, Voron's passive) as one multiplier on a DoT
    // tick or detonation landing on it; the composition rule lives in `composeDotReductionFactor`.
    // A DoT has no single attacker, so the attacker-gated conditions read as unmet.
    const ownDotReductionFor = (victimId: string, dotType: TickableDoTType): number =>
        composeDotReductionFactor(
            incomingReductionPartsForHit(incomingAbilitiesOf(victimId), {
                didCrit: false,
                attackerStealthed: false,
                victimStealthed: isStealthed(victimId),
                victimTurnBlocked: isTurnBlocked(victimId),
                hitIndexThisRound: 0,
                dotType,
                attackerHasDot: false,
                victimHasBarrierRecharging: hasBarrierRecharging(victimId),
                victimHasShield: hasShield(victimId),
                selfHpPct: selfHpPctOf(victimId),
                attackerTauntedOrProvoked: false,
            })
        );
    /** The victim's factor on a detonation's damage: its `scope: 'detonation'` reductions alone
     *  (Mamma Maglienza, "50% less damage from DoTs and Detonations"). A Bomb or Echoing Burst
     *  burst and Bomb splash (a dying ship's splash, Demolisher's splash copy) take this factor; a
     *  detonate-DoT burst takes the stronger of it and the victim's DoT reduction for that family,
     *  never both (`detonatedDotFactor`). `bomb` marks a Bomb burst or Bomb splash, the only
     *  detonations a `bombOnly` reduction applies to. */
    const ownDetonationReductionFor = (victimId: string, bomb = false): number =>
        composeDotReductionFactor(
            incomingReductionPartsForHit(incomingAbilitiesOf(victimId), {
                didCrit: false,
                attackerStealthed: false,
                victimStealthed: isStealthed(victimId),
                victimTurnBlocked: isTurnBlocked(victimId),
                hitIndexThisRound: 0,
                attackerHasDot: false,
                victimHasBarrierRecharging: hasBarrierRecharging(victimId),
                victimHasShield: hasShield(victimId),
                selfHpPct: selfHpPctOf(victimId),
                attackerTauntedOrProvoked: false,
                detonation: true,
                bombDetonation: bomb,
            })
        );
    /** A DoT tick's factor: the victim's own DoT reductions, then an ally aura's factor
     *  (`allyDamageAuraFactorFor`). */
    const incomingDotReductionFor = (victimId: string, dotType: TickableDoTType): number =>
        ownDotReductionFor(victimId, dotType) * allyDamageAuraFactorFor(victimId);
    /** A detonation's factor: `ownDetonationReductionFor` times the ally aura's factor. */
    const incomingDetonationReductionFor = (victimId: string, bomb = false): number =>
        ownDetonationReductionFor(victimId, bomb) * allyDamageAuraFactorFor(victimId);
    /** A detonated DoT is both a DoT and a detonation; one "less damage from DoTs and
     *  Detonations" clause reduces it once, so the stronger of the two factors applies. */
    const detonatedDotFactor = (victimId: string, dotType: TickableDoTType): number =>
        Math.min(ownDotReductionFor(victimId, dotType), ownDetonationReductionFor(victimId)) *
        allyDamageAuraFactorFor(victimId);
    // Orel: does the given actor (the ATTACKER of an incoming hit) currently carry Taunt
    // (a self-buff it granted itself) or Provoke (a debuff placed on it by someone else)? Sibling
    // to attackerHasDot — same "evaluated against the attacker" shape, different status family.
    // An empty/unresolvable actorId (e.g. a DoT-tick batch with no single attacker) resolves via
    // selfBuffNamesForOwners([]) → [] → false, and provokerOf on a nonexistent id → undefined →
    // false — both branches degrade safely to "not gated" without a separate guard.
    const attackerTauntedOrProvoked = (actorId: string): boolean =>
        selfBuffNamesForOwners(statusEngine, [actorId]).includes('Taunt') ||
        provokerOf(statusEngine, actorId) !== undefined;

    /**
     * The victim-side reductions and the attacker's crit penalty for ONE direct hit
     * (#672 composition; read `composeIncomingFactor`). The squad-leader incoming baseline
     * and, on a crit, the victim's squad-leader crit term are separate factors; the
     * attacker's squad-leader crit term is returned apart because it is not a reduction the
     * victim owns and is never capped. Team-symmetric: reads only ids and the live state.
     */
    /** The victim's other living units on its own side right now. */
    const livingAlliesOf = (victimId: string): number => {
        const side = allActorsById.get(victimId)?.side;
        if (side === undefined) return 0;
        return actorsBySide(side).filter(
            (x) =>
                x.id !== victimId &&
                (aliveAtCastStart
                    ? aliveAtCastStart.has(x.id)
                    : x.currentHp > 0 && x.destroyedRound === undefined)
        ).length;
    };
    const hitReductionFor = (
        attackerId: string,
        victimId: string,
        didCrit: boolean,
        ctxOverrides: Partial<IncomingHitContext> = {}
    ): { parts: IncomingReductionParts; attackerCritPenaltyPct: number } => {
        const victimIncoming = incomingAbilitiesOf(victimId);
        // The ctx is only read by incoming-reduction abilities; skip building it when none exist.
        let kit: IncomingReductionParts = NO_INCOMING_REDUCTION;
        if (victimIncoming.some((a) => a.config.type === 'incoming-reduction')) {
            const ctx: IncomingHitContext = {
                didCrit,
                attackerStealthed: isStealthed(attackerId),
                victimStealthed: isStealthed(victimId),
                victimTurnBlocked: isTurnBlocked(victimId),
                hitIndexThisRound: 0, // read only by incoming-block
                attackerHasDot: attackerHasDot(attackerId),
                victimHasBarrierRecharging: hasBarrierRecharging(victimId),
                victimHasShield: hasShield(victimId),
                selfHpPct: selfHpPctOf(victimId),
                attackerTauntedOrProvoked: attackerTauntedOrProvoked(attackerId),
                victimLivingAllies: livingAlliesOf(victimId),
                ...ctxOverrides,
            };
            kit = incomingReductionPartsForHit(victimIncoming, ctx);
        }
        // Squad-leader data is benefit/penalty-phrased (−5 = takes 5% less), so negate. The
        // flat and crit terms are one source category, so they add into ONE factor
        // (`IncomingReductionParts`).
        const victimPre = allActorsById.get(victimId)?.preFight;
        const leaderPct =
            -(victimPre?.incomingDamage ?? 0) -
            (didCrit ? (victimPre?.incomingCritDamage ?? 0) : 0);
        const leader: number[] = leaderPct !== 0 ? [leaderPct] : [];
        const auraFactor = allyDamageAuraFactorFor(victimId);
        const withLeader =
            leader.length === 0
                ? kit
                : mergeIncomingReductionParts(kit, { passivePct: 0, separatePcts: leader });
        const composed =
            auraFactor === 1
                ? withLeader
                : mergeIncomingReductionParts(withLeader, {
                      passivePct: 0,
                      separatePcts: [],
                      livingAllyFactor: auraFactor,
                  });
        // A bounty boss is exempt from the non-defence cap, whatever its kit carries.
        const parts: IncomingReductionParts =
            allActorsById.get(victimId)?.isBoss === true
                ? { ...composed, uncapped: true }
                : composed;
        const attackerCritPenaltyPct = didCrit ? -leaderOutgoingCritDamagePct(attackerId) : 0;
        return { parts, attackerCritPenaltyPct };
    };

    // PER-VICTIM standing-leech proc for the POSITIONAL apply path.
    //
    // THIS IS THE ONLY STANDING-LEECH PROC (#374). It works by
    // running once per FOOTPRINT VICTIM (wired via drivePositionalApply's `onVictimResolved`),
    // leeching off THAT victim's already-role-scaled dealt damage — so origin victims contribute
    // full damage and covered victims contribute half automatically.
    //
    // `amount` IS ALREADY THE RULED BASIS; this proc does not translate it. The role scaling is
    // baked into the hit and survives the funnel, but the funnel is what decides the figure: the
    // firing-hit caller passes `incomingBooked + protectionRedirected`, NOT the hit as thrown (see
    // the basis block in `procLeechesForVictim` for the locked rule and the two directions'
    // deliberate disagreement). Every other channel — detonation, DoT tick, passive-slot instance
    // — likewise passes its own already-booked delivered figure. A new call site that hands this
    // proc a pre-funnel number reintroduces a leech off damage that never landed.
    //
    // The entry-level fold is pct → raw → healModifier → heal-crit draw; pool application goes
    // through the parametrized closures (applyHealToTarget(raw, actor, repairSourceId) /
    // grantShieldToTarget(raw, actor)), resolving each recipient's actor — so a covered enemy's
    // leech can repair the right ally, not just the heal target. Per #367 it also folds
    // the RECIPIENT'S incoming-repair channel, applied per `rid` inside the recipient loop (see the
    // block at that line).
    //
    // TARGET FLAVOURS. `'lowest-hp-ally'` applies to the SELECTED recipient's own pool. `'ally'`
    // answers with the player heal ANCHOR (`[healTarget.id]`) — deliberately NOT the same thing as
    // a cast's `'ally'`, which `recipientsFor` answers with the caster's support footprint. That
    // divergence is deliberate and recorded as an OPEN RESIDUAL at the `'ally'` arm below (with
    // the reasons it was not a drop-in); nothing is scheduled to close it, so do not read this
    // paragraph as a pending deletion. The tests that pin the
    // anchor-only behaviour are named, not line-numbered, in `leech.test.ts`: Test 3
    // "detonation scope: no leech on direct rounds; leech = burst × pct on the burst round" and
    // Test 8 "all-allies: directHeal credited once per recipient (playerIds order)".
    //
    // RECIPIENT RESOLUTION: via `allRuntimesById` (NOT allActorsById) — the focus attacker is
    // keyed 'attacker', not its real id. `self` → the acting owner; `ally` → the heal target;
    // `all-allies` → every player id. A recipient with no resolvable runtime actor is credited but
    // not pool-applied (an all-allies leech credits every ally's raw but touches only the pools it
    // can resolve).
    //
    // HEAL-CRIT-GATE CADENCE: this fires once per victim, so a heal-kind leech draws the owner's
    // `activeHealCritGate` ONCE PER VICTIM (an N-victim AoE makes N draws, in footprint order).
    // The perVictimLeech test pins the exact numbers.
    //
    // NO `dmg()`/cumulative accumulator write here (the per-victim apply already landed the HP
    // damage; the aggregate direct credit stays suppressed) → no double-count. Honors `scope` via
    // the `channel` argument: a detonation-scoped leech pays on the `'detonation'` channel (the
    // positional burst) and is skipped on every other channel that reaches this proc — the
    // positional firing hit (`direct`) and the positional DoT tick.
    //
    // Wired at the positional apply sites (grep the call sites for the current set): the firing
    // hit and the passive-slot damage instance route through `procLeechesForVictim`, and the DoT
    // ticks and the bomb/accumulator bursts pass their own `channel`.
    //
    // The INCOMING direction is a different proc (`procTakenLeechesPerVictim`). Every direct hit
    // reaches it — cast hits, the passive-slot instance, and counters, procs and Nosorog's reflect
    // through `landReactiveHit` (R36/R140). A bomb/accumulator burst is not direct damage and
    // does not.
    // A leech repair event's crit count: one per recipient whose repair crit, the field the
    // crit-repair listeners read on `reactive-heal-performed`.
    const leechCritHits = (perTarget: readonly { didCrit?: boolean }[]) => {
        const critHits = perTarget.filter((pt) => pt.didCrit === true).length;
        return critHits > 0 ? { critHits } : {};
    };
    // A non-cast repair's crit stats (both leech procs here, reactive repairs through
    // `healCritStatsFor`): the healer's LIVE crit rate and crit power — base plus every standing
    // self buff and enemy-applied crit debuff (`effectiveOutgoingStatsOf`) — and its always-crit
    // flag. A leech is a repair (#447), so it crits on the same numbers a reactive repair does.
    const healCritStatsOf = (
        actor: CombatActor
    ): { crit: number; critDamage: number; alwaysCrits: boolean } => {
        const o = effectiveOutgoingStatsOf(
            statusEngine,
            selfBuffLookup,
            actor,
            liveSeparateOutgoingModifiers(actor.id),
            liveStandingAttackModifiers(actor.id)
        );
        return { crit: o.crit, critDamage: o.critDamage, alwaysCrits: actor.alwaysCrits === true };
    };
    const procStandingLeechesPerVictim = (
        sourceId: string,
        amount: number,
        channel: LeechChannel
    ): void => {
        if (!healingCtx || amount <= 0) return;
        const entries = livePassiveEntries(sourceId, standingLeeches.get(sourceId) ?? []);
        if (entries.length === 0) return;
        const owner = allRuntimesById.get(sourceId);
        if (!owner) return;
        // A destroyed ship performs no repair: its DoTs still tick and burst (they outlive their
        // applier), but its standing leech pays nothing, so no repair row and no repair reaction.
        if (owner.actor.destroyedRound !== undefined) return;
        const ownerIsEnemy = owner.actor.side === 'enemy';
        // #424: proc-call scope (every entry, every recipient), not per entry — see the emit below.
        const shieldAcc = new ShieldApplyAccumulator();
        // #447: the HEAL twin of that accumulator, at the SAME scope, so an on-repair reaction sees
        // a leech repair exactly as `on-shield-applied` sees a leech shield. `healAbilityIds` is a
        // set because the emit is proc-call scoped while `sourceAbilityId` is per entry: it is
        // stamped only when one entry produced everything in this emit, which is every shipped
        // case (no hull carries two standing leeches) and is honest when one ever does.
        const healPerTarget: {
            targetId: string;
            amount: number;
            overheal?: number;
            didCrit?: boolean;
        }[] = [];
        const healAbilityIds = new Set<string>();
        let healSum = 0;
        for (const e of entries) {
            // BOTH conjuncts are load-bearing. This copy once kept only the first, which
            // degenerates "a detonation-scoped leech skips non-detonation channels" into "skips
            // everything" — the root cause of the whole four-instance leech-channel class. The
            // `channel` parameter is REQUIRED, not optional: an optional one lets a new call site
            // silently default and re-create the bug.
            if (e.scope === 'detonation' && channel !== 'detonation') continue;
            let raw = amount * (e.pct / 100);
            let didCrit = false;
            if (e.kind === 'heal') {
                raw *= 1 + owner.healModifier / 100;
                // #447 — THE LEECHER'S OUTGOING-REPAIR CHANNEL. Owner ruling 2026-08-31: a leech
                // is a full heal, so `Out. Repair Up` on the leeching ship raises it exactly as it
                // raises that ship's cast repairs. Owner-scoped, so it sits here beside
                // `healModifier` rather than in the per-recipient loop below, where the INCOMING
                // channel belongs (that one is the recipient's, and an `all-allies` leech lands on
                // a whole side of differently debuffed ships). Read live (`liveHealChannelPct`).
                raw *= 1 + performerOutgoingHealPct(sourceId) / 100;
                // One heal-crit draw PER VICTIM (this proc runs per footprint victim), on the
                // leecher's live crit stats (`healCritStatsOf`).
                if (!e.noCrit) {
                    const critStats = healCritStatsOf(owner.actor);
                    if (owner.activeHealCritGate(healCritRateOf(critStats))) {
                        raw *= 1 + critStats.critDamage / 100;
                        didCrit = true;
                    }
                }
            }
            // Recipient routing is SIDE-RELATIVE: "allies" means the owner's own side.
            //
            // `ally` (the single designated recipient) is the one arm with no enemy-side
            // equivalent, because it names the PLAYER HEAL ANCHOR — a player-only concept, not
            // "an ally" in any general sense. An enemy owner therefore resolves to NO recipient
            // rather than silently repairing a PLAYER: the same nothing it got before enemy
            // owners were registered at all.
            //
            // "No enemy-side equivalent" is NOT a statement about
            // single-recipient ally targeting in general. `lowest-hp-ally` — the selector the
            // ability's own TEXT names (Pallas, Volk, Valkyrie) — IS a single ally target with a
            // symmetric enemy-side answer, because it resolves over the OWNER's own roster on
            // either side. It gets its arm below; only the anchor-flavoured `ally` stays
            // player-only.
            //
            // ⚠️ OPEN RESIDUAL, with nothing scheduled to close it.
            // A plain `'ally'` in `recipientsFor` means the caster's support
            // footprint, on both sides. THIS proc's `ally` arm says "the player heal anchor,
            // nobody for an enemy owner", so the two DISAGREE. It is left alone deliberately,
            // for the reasons below:
            //   (a) the arm is CORPUS-DEAD. `standingLeeches` is built from passive-slot heal/shield
            //       abilities with basis `'damage-dealt'` that survive the reactive partition, and
            //       the whole corpus contributes exactly TWO, both `self`: Magnolia (heal 40%) and
            //       Valerian (heal 15%) — re-measured over all 149 rows of docs/ship-skills.csv.
            //       (Malvex and Quixilver do NOT belong here: those are
            //       `damage-taken` shields and live in the SIBLING map that feeds
            //       `procTakenLeechesPerVictim`, never here. Valkyrie's ally-facing leech is
            //       `on-own-echoing-burst-detonated` (`on-bomb-detonated` until #345 corrected the
            //       mechanism), hence reactive, and it carries `'lowest-hp-ally'` rather
            //       than a plain `'ally'` — so it would not reach this arm even if it did land in
            //       this map.) Neither ally-facing arm has a live entry today.
            //
            //       RE-MEASURED 2026-08-23 by a SECOND, independent method — every one of the 149
            //       CSV rows built through `buildShipAbilities` and split by
            //       `partitionReactiveAbilities`, enumerating what actually survives into
            //       `castSkills` rather than reading the text. Same answer: passive-slot
            //       `damage-dealt` heals are Magnolia (40%, self) and Valerian (15%, self), full
            //       stop. It also settles Valkyrie explicitly — her two entries come back as
            //       REACTIVE (`on-own-echoing-burst-detonated`, one `self` and one
            //       `lowest-hp-ally`), so they never enter this map and her repair is scaled by the
            //       reactive executor's own incoming-repair fold instead. The corpus's other
            //       `damage-dealt` heals (Iridium, Opal, Pallas, Tithonus) are all ACTIVE-slot and
            //       likewise never enter it.
            //   (b) aligning it needs a footprint route this proc has no access to — it holds no
            //       `supportRecipients` binding.
            //   (c) deleting the arm is NOT a drop-in: control would fall through to the final
            //       `[sourceId]` else-arm, i.e. a self-repair, which is a third answer and the wrong
            //       one.
            // So: no live behaviour rides on it, and closing it would be a separate change.
            const selectorRecipientId =
                e.target === 'lowest-hp-ally' ? lowestHpAllyIdForOwner(sourceId) : undefined;
            const recipients =
                e.target === 'lowest-hp-ally'
                    ? selectorRecipientId === undefined
                        ? []
                        : [selectorRecipientId]
                    : e.target === 'ally'
                      ? ownerIsEnemy
                          ? []
                          : [healTarget.id]
                      : e.target === 'all-allies'
                        ? ownerIsEnemy
                            ? healingCtx.enemyIds
                            : healingCtx.playerIds
                        : [sourceId];
            for (const rid of recipients) {
                // Resolve the recipient's live actor for the pool application (the pool closures
                // take an explicit victim). Runtime maps, not allActorsById: the focus is 'attacker'.
                const recipientActor = allRuntimesById.get(rid)?.actor;
                if (e.kind === 'heal') {
                    // #367 — THE RECIPIENT'S INCOMING-REPAIR CHANNEL. Owner ruling
                    // (2026-08-23): a leech self-repair IS a repair, so `Inc. Repair Down II` on a
                    // leeching ship halves its leech and an `Inc. Repair Up II` raises it. Before
                    // this line the fold above was `healModifier` + a heal-crit draw and nothing
                    // else, so the channel #367 wired into the cast, HoT and reactive paths reached
                    // every repair channel in the engine EXCEPT the leech ones.
                    //
                    // PER RECIPIENT, not per entry — hence inside this loop rather than beside the
                    // `healModifier` multiply above: the channel belongs to whoever the repair
                    // LANDS on, and an `all-allies` leech lands on a whole side of differently
                    // debuffed ships. `raw` stays the pre-channel amount for the next `rid`.
                    //
                    // HEAL KIND ONLY. A shield GRANT is not a repair (the same line #362 draws at
                    // `grantShieldToTarget`), so the `else` arm below is deliberately untouched.
                    //
                    // `recipientIncomingHealPct` wraps `liveHealChannelPct`, the ONE resolution of
                    // the channel, read live at the moment of the repair (its doc has the terms).
                    // `incomingHealFactor` floors the multiplier at 0 so a leech suppressed past
                    // -100% lands at 0 rather than crediting a negative gross repair.
                    //
                    // For a LEECHING ship a self-side Up arrives only from the calculator's buff
                    // picker, gear, or a pre-fight modifier: the corpus's one `Inc. Repair Up`
                    // (Meatshield's self-grant) is on a ship with no `damage` ability, and no ship
                    // grants one to an ally. `leechIsAFullHeal.test.ts` section 6 pins a timed one.
                    //
                    // THE LEECHER'S CASTER-SIDE AMP (Nourishment / Vivacious Repair) and THE
                    // RECIPIENT'S EXUBERANCE roll here too, once per recipient per proc, in the
                    // reactive repair's order: a leech is a repair (heal ruling 4, #447).
                    // `leechIsAFullHeal.test.ts` sections 9 and 11 pin them on both procs.
                    const scaled =
                        raw *
                        incomingHealFactor(recipientIncomingHealPct(rid)) *
                        (1 + (healingCtx.casterHealAmpPct?.(sourceId, rid) ?? 0) / 100) *
                        (1 + (healingCtx.recipientIncomingHealAmpPct?.(rid) ?? 0) / 100);
                    // R10′ (#362): the gross `directHeal` credit moved BELOW the apply so a
                    // reversed repair suppresses it too. An UNRESOLVABLE recipient still credits
                    // gross (unchanged) — nothing was applied there, so nothing was reversed.
                    const applied = recipientActor
                        ? healingCtx.applyHealToTarget(scaled, recipientActor, sourceId)
                        : undefined;
                    if (applied === undefined) {
                        healingCtx.credit(sourceId, 'directHeal', scaled);
                        // #447: an UNRESOLVABLE recipient still credits gross, so the repair
                        // happened as far as every other accounting surface is concerned — the
                        // event follows the credit, not the apply.
                        healPerTarget.push({ targetId: rid, amount: scaled });
                        healAbilityIds.add(e.abilityId);
                        healSum += scaled;
                    } else if (!applied.reversed) {
                        healingCtx.credit(sourceId, 'directHeal', scaled);
                        healingCtx.credit(sourceId, 'effectiveHeal', applied.consumed);
                        healingCtx.credit(sourceId, 'overheal', applied.overheal);
                        // Recipient axis — this per-victim path repairs whichever
                        // ally it resolved, so the landing id is `rid`, not the heal target.
                        creditLandedRepair(
                            rid,
                            'directHeal',
                            scaled,
                            applied.consumed,
                            applied.overheal
                        );
                        // Source axis (#383) — the LEECHING actor performed this repair, whoever it
                        // landed on. `sourceId`, not `rid`: an `all-allies` leech share repairs an
                        // ally, and the leecher is still the one who did it.
                        creditPerformedRepair(sourceId, scaled);
                        // #447: same shape as `heal-performed.perTarget` — raw amount, plus the
                        // CLIPPED EXCESS only when there is one, which is what an `overheal`-basis
                        // reaction (Abundant Renewal, Chimei's redirect) scales from.
                        healPerTarget.push({
                            targetId: rid,
                            amount: scaled,
                            ...(applied.overheal > 0 ? { overheal: applied.overheal } : {}),
                            ...(didCrit ? { didCrit: true } : {}),
                        });
                        healAbilityIds.add(e.abilityId);
                        healSum += scaled;
                    }
                    // A REVERSED repair (#362) accumulates nothing: it restored no HP, it damaged.
                    // Same rule the credits above follow.
                } else {
                    healingCtx.credit(sourceId, 'shield', raw);
                    // #424, sibling arm. CORPUS-DEAD TODAY and wired anyway. Measured 2026-08-29
                    // over all 149 CSV rows: the passive-slot `damage-dealt` entries that reach
                    // this map are Magnolia (heal 40%) and Valerian (heal 15%) — both HEALS, so
                    // nothing shipped enters this `else`. (#424's own text named FrontLine here;
                    // that is wrong. Her 30% damage-dealt shield is an ACTIVE-slot cast rider plus
                    // a reactive `on-enemy-charged` passive, and both of those already emit
                    // through their own accumulators.) It is wired regardless because leaving one
                    // of two sibling arms silent is the precise hand-copied-divergence shape #418
                    // was filed against — the next `damage-dealt` shield to ship must not have to
                    // rediscover this.
                    //
                    // ⚠️ ONE KNOWN GAP, live only if that ship ever ships. The owner's ruling is
                    // ONE ROLL PER ATTACK, and unlike the taken sibling this proc runs once per
                    // VICTIM, so an AoE would emit once per victim rather than once per attack.
                    // Closing that needs an attack-scoped accumulator threaded through
                    // `drivePositionalApply`'s walk, which is a new seam and deliberately not
                    // built for a dead arm. Single-target — every attack in the corpus that could
                    // reach here — is already exactly one emit.
                    if (recipientActor)
                        shieldAcc.add(rid, healingCtx.grantShieldToTarget(raw, recipientActor));
                }
            }
        }
        // #447: ONE repair event per proc call, keyed on the LEECHER. Owner ruling 2026-08-31 —
        // "leech is a full heal … on heal events etc." — so an on-repair reaction sees a leech.
        // Gated on `healSum > 0`, the same gate the reactive executor's own emit uses.
        //
        // WHY `reactive-heal-performed` AND NOT `heal-performed`: the latter is the CAST event, and
        // a leech is not a cast (the same line #424 drew for the shield twin, which emits
        // `shield-applied` with `uncast: true`). The heal twin needs no such flag —
        // `buildCombatLog`'s handler for this type attaches an entry and does NOT call
        // `consumePendingSkill`, so a leech row cannot steal the tag a cast row earned.
        //
        // TERMINATION. This event's own doc requires every new EMITTER, like every new subscriber,
        // to re-establish that it cannot loop. Its subscribers are `on-own-repair-to-ally`
        // (Font of Power, Abundant Renewal, Chimei's redirect) and `on-enemy-repaired` (Ruiner).
        //  1. A leech emit is driven by DAMAGE, so a cycle needs a path back from this event to
        //     damage dealt by the same actor.
        //  2. `on-own-repair-to-ally` carries no `damage` shape in the corpus (buff / shield /
        //     heal only), so those three reactions cannot deal damage and cannot re-enter here.
        //  3. `on-enemy-repaired` CAN: Ruiner applies a Bomb. That is the one real edge, and it is
        //     not synchronous — the bomb detonates on a LATER round, and its detonation damage
        //     re-enters this proc through the `'detonation'` channel. So the cycle is
        //     leech → bomb → (next round) detonation → leech, bounded by the fight's round count,
        //     by Ruiner's `oncePerRoundPerEnemy` cap on the bomb, and by the lineage rule
        //     (`reactionKey` in triggers.ts).
        //  4. A reaction's own repair emits this event from the EXECUTOR, not from here, and that
        //     path's guard (an ability never observes its own output, keyed on `sourceAbilityId`)
        //     is untouched by this emit.
        if (healSum > 0) {
            bus.emit({
                type: 'reactive-heal-performed',
                casterId: sourceId,
                round: currentRound,
                amount: healSum,
                perTarget: healPerTarget,
                ...leechCritHits(healPerTarget),
                ...(healAbilityIds.size === 1 ? { sourceAbilityId: [...healAbilityIds][0] } : {}),
            });
        }
        // ONE event per proc call, keyed on the LEECHER: it is the ship applying the shield, even
        // when an `all-allies` entry lands the pool on someone else. Same gross-attempt gate as
        // the cast sites (#418).
        if (shieldAcc.shouldEmit) {
            bus.emit({
                type: 'shield-applied',
                granterId: sourceId,
                recipientIds: shieldAcc.recipientIds,
                round: currentRound,
                amount: shieldAcc.amount,
                ...shieldAcc.overshieldFields,
                perTarget: shieldAcc.perTarget,
                // No cast behind this grant — see the field's doc in `events.ts`.
                uncast: true,
            });
        }
    };

    // PER-VICTIM damage-TAKEN leech proc for the POSITIONAL apply path, on BOTH SIDES.
    // THIS IS THE ONLY TAKEN-LEECH PROC (#374). It runs once per FOOTPRINT VICTIM, procing THAT
    // victim's OWN taken-leeches (takenLeechesByOwner.get(victim.id)) off the damage it actually
    // took, applying to the victim's OWN pool.
    //
    // ⚠️ NOT "the enemy branch (enemy→player)", which is what this block used to say. Its ONE call
    // site is `procLeechesForVictim`, and all three attack sites (focus / walked team / enemy)
    // route through that seam — so a PLAYER attacking an enemy procs that ENEMY victim's taken
    // leech, exactly as the enemy site procs a player victim's. The old wording described the
    // pre-#374 state, whose whole defect was that each side ran only one of its two leeches;
    // `leechFunnelBasis.integration.test.ts`'s team-symmetry block measures the enemy-victim arm.
    //
    // SEMANTICS, per victim:
    //   - Barrier carve-out: skip entirely if the victim was `barriered` (its hit was fully
    //     blocked — no damage taken, nothing to leech). Per victim via `outcome.barriered`.
    //   - requiresHpDamage (Quixilver): only fire an entry with requiresHpDamage when the hit
    //     dealt HP damage PAST shield — per victim via `outcome.shieldBefore > 0 &&
    //     outcome.hpDamage > 0`.
    //   - The leech is off `damageTaken` — the funnel's own recorded intake for this victim
    //     (`incomingBooked`, already covered-cell reduced), NOT the HP portion and NOT the hit as
    //     thrown. RULED (owner, 2026-09-03): "damage taken" is the number displayed ON THE VICTIM,
    //     so a Protection-redirected slice (the protector took it) and a DoT-transformed one (not
    //     taken yet — it re-books per tick) are both out. The caller does that translation; see
    //     the block in `procLeechesForVictim`, which is where this proc's ONE call site lives and
    //     where the dealt direction's differing basis is spelled out beside it.
    //   - Same heal/shield fold (pct → raw, healModifier, heal-crit gate/noCrit) and the same
    //     directHeal/effectiveHeal/overheal vs shield bucket split, credited to the victim.
    //
    // #367: a heal-kind leech here also folds the VICTIM'S INCOMING-REPAIR channel
    // (`incomingHealFactor(recipientIncomingHealPct)`) — the owner ruled a leech self-repair IS
    // a repair, so `Inc. Repair Down` reduces it.
    //
    // HEAL-CRIT-GATE CADENCE: this fires once per victim, so a heal-kind leech draws the
    // victim's `activeHealCritGate` ONCE PER VICTIM (matching procStandingLeechesPerVictim).
    const procTakenLeechesPerVictim = (
        victim: CombatActor,
        damageTaken: number,
        outcome: VictimDamageOutcome,
        /** The victim is a primary target of the hit — see `TakenLeech.requirePrimaryTarget`. */
        isPrimary: boolean
    ): void => {
        if (!healingCtx || damageTaken <= 0) return;
        // Barrier carve-out (per victim): a fully-blocked hit deals no damage taken.
        if (outcome.barriered) return;
        const entries = livePassiveEntries(victim.id, takenLeechesByOwner.get(victim.id) ?? []);
        if (entries.length === 0) return;
        const rt = allRuntimesById.get(victim.id);
        // #424: scoped to the whole proc call (all entries), not to one entry — see the emit
        // below for the one-roll-per-attack ruling that fixes this scope.
        const shieldAcc = new ShieldApplyAccumulator();
        // #447: the heal twin, same scope — see the sibling proc. CORPUS-DEAD like the heal fold
        // below (no ship repairs off damage TAKEN, measured 2026-08-23) and wired anyway, for the
        // reason #424 wired its own dead arm: one silent sibling is the hand-copied-divergence
        // shape that produced this whole class.
        const healPerTarget: {
            targetId: string;
            amount: number;
            overheal?: number;
            didCrit?: boolean;
        }[] = [];
        const healAbilityIds = new Set<string>();
        let healSum = 0;
        for (const e of entries) {
            // requiresHpDamage gate (per victim): shield present at hit start AND HP damage dealt.
            if (e.requiresHpDamage && !(outcome.shieldBefore > 0 && outcome.hpDamage > 0)) {
                continue;
            }
            if (e.requirePrimaryTarget && !isPrimary) continue;
            let raw = damageTaken * (e.pct / 100);
            let didCrit = false;
            if (e.kind === 'heal' && rt) {
                raw *= 1 + rt.healModifier / 100;
                // #447 — the outgoing-repair channel of the ship performing this repair, the
                // sibling of the fold in `procStandingLeechesPerVictim`. A damage-TAKEN leech
                // repairs its own owner, so performer and recipient coincide and both channels
                // read the same actor — they are still different channels, and a ship can carry
                // one without the other.
                raw *= 1 + performerOutgoingHealPct(victim.id) / 100;
                // One heal-crit draw PER VICTIM (this proc runs per footprint victim), on the
                // leecher's live crit stats (`healCritStatsOf`).
                if (!e.noCrit) {
                    const critStats = healCritStatsOf(rt.actor);
                    if (rt.activeHealCritGate(healCritRateOf(critStats))) {
                        raw *= 1 + critStats.critDamage / 100;
                        didCrit = true;
                    }
                }
            }
            if (e.kind === 'heal') {
                // #367 — the recipient's INCOMING-REPAIR channel, the sibling of the fold
                // in `procStandingLeechesPerVictim` (read its block for the ruling and the reuse
                // argument). A damage-TAKEN leech is a self-repair,
                // so the recipient is always `victim` and the channel is always its own — there is
                // no per-recipient loop to sit inside here, unlike the sibling.
                //
                // ⚠️ AND IT IS DEAD CODE FOR THE CURRENT ROSTER.
                // MEASURED 2026-08-23, not reasoned: all 149 rows of
                // `docs/ship-skills.csv` were built through `buildShipAbilities` and split by
                // `partitionReactiveAbilities`, and the passive-slot `basis: 'damage-taken'`
                // abilities that survive into `castSkills` — i.e. everything this map can hold —
                // are exactly MALVEX (15%) and QUIXILVER (25%), and BOTH are `shield`, which this
                // `e.kind === 'heal'` branch never reaches. Nothing in the gear/implant registry
                // adds one either: the only `damage-taken` entry there is Adaptive Plating, also a
                // shield, and also reactive (`on-attacked`) so it never lands in this map at all;
                // the one gear-set LEECH is `basis: 'damage-dealt'` and belongs to the sibling.
                // The same sweep also read the REACTIVE side of the partition, so the claim is not
                // "no cast-path one": NO ship in the corpus repairs for a share of the damage it
                // TAKES on any slot or trigger. The only `damage-taken` abilities anywhere are those
                // two shields.
                //
                // KEPT, NOT DELETED, and for a different reason than the aggregate arm's: this
                // proc's shield branch is very much alive (Malvex and Quixilver run through it
                // every fight), so the site is exercised — only the heal fork is not. A heal-kind
                // `damage-taken` leech is one CSV row away, and the fold has to be here when it
                // arrives, not discovered missing afterwards. `leechIsAFullHeal.test.ts` drives this
                // heal fork on both sides.
                //
                // A SEPARATE LOCAL, not another `raw *=`, for two reasons. (1) Shape parity with
                // the sibling, where the fold MUST be per-recipient. (2) The `raw *=` chain above
                // is gated on `rt` resolving, and this channel does not depend on a runtime at all
                // — folding it in there would silently skip it for a victim with no runtime entry.
                // Not a claim that the shield arm needed protecting: that arm never enters the
                // chain above either, since it is `e.kind === 'heal' && rt`.
                // The victim's own caster-side amp and Exuberance roll here as well, as in the
                // sibling proc — it is both the leecher and the recipient.
                const scaled =
                    raw *
                    incomingHealFactor(recipientIncomingHealPct(victim.id)) *
                    (1 + (healingCtx.casterHealAmpPct?.(victim.id, victim.id) ?? 0) / 100) *
                    (1 + (healingCtx.recipientIncomingHealAmpPct?.(victim.id) ?? 0) / 100);
                // R10′ (#362): every bucket, gross included, is booked BELOW the apply and only
                // when the repair was not reversed. This site always applies (the victim is
                // resolved), so there is no third case here.
                const applied = healingCtx.applyHealToTarget(scaled, victim, victim.id);
                if (!applied.reversed) {
                    healingCtx.credit(victim.id, 'directHeal', scaled);
                    healingCtx.credit(victim.id, 'effectiveHeal', applied.consumed);
                    healingCtx.credit(victim.id, 'overheal', applied.overheal);
                    // Recipient axis: a damage-TAKEN leech repairs its own owner, so
                    // source and recipient coincide here — the axes still differ in meaning.
                    creditLandedRepair(
                        victim.id,
                        'directHeal',
                        scaled,
                        applied.consumed,
                        applied.overheal
                    );
                    // Source axis (#383): same coincidence, same distinction — the victim repaired
                    // ITSELF off the damage it took, so it is credited on both axes.
                    creditPerformedRepair(victim.id, scaled);
                    // #447: accumulate for the repair event below. Reversed repairs (#362) fall
                    // outside this branch and contribute nothing — they restored no HP.
                    healPerTarget.push({
                        targetId: victim.id,
                        amount: scaled,
                        ...(applied.overheal > 0 ? { overheal: applied.overheal } : {}),
                        ...(didCrit ? { didCrit: true } : {}),
                    });
                    healAbilityIds.add(e.abilityId);
                    healSum += scaled;
                }
            } else {
                healingCtx.credit(victim.id, 'shield', raw);
                // #424: this site now EMITS. The H3.6 comment that stood here declared the
                // silence deliberate ("no shield-application CAST to key on"), and #424 measured
                // what that cost: a damage-taken leech grants a real pool and rolled NOTHING,
                // because `shield-applied` is what drives `on-shield-applied` — the RESONATING
                // FURY implant, which pairs with any hull. OWNER RULING 2026-08-29, from the
                // Quixilver example: a leech-granted shield IS "applying a shield", so the roll
                // happens on that hit. The "no cast to key on" premise was never the right
                // question — the granularity ruling is ONE ROLL PER ATTACK, and this proc runs
                // once per victim per attack, so the attack IS the unit and the accumulator
                // below is its scope.
                shieldAcc.add(victim.id, healingCtx.grantShieldToTarget(raw, victim));
            }
        }
        // #447: the repair event, same proc-call scope, same reasoning as the sibling proc's —
        // read the termination argument there, which covers this site too (its only extra edge is
        // that the leecher here is the ship being ATTACKED, and an attack is not something a
        // repair reaction can produce).
        if (healSum > 0) {
            bus.emit({
                type: 'reactive-heal-performed',
                // Self-repair: the victim converts the damage it took, so it is the performer.
                casterId: victim.id,
                round: currentRound,
                amount: healSum,
                perTarget: healPerTarget,
                ...leechCritHits(healPerTarget),
                ...(healAbilityIds.size === 1 ? { sourceAbilityId: [...healAbilityIds][0] } : {}),
            });
        }
        // ONE event per proc call, i.e. per attack on this victim — never one per entry. A hull
        // carrying two damage-taken shields converts one hit twice, and that is still a single
        // application of shield. Same accumulator, same gross-attempt gate (#418) as all three
        // cast sites: routing the rule through `ShieldApplyAccumulator` rather than a hand-copied
        // `if (granted > 0)` is the whole point of that class existing.
        if (shieldAcc.shouldEmit) {
            bus.emit({
                type: 'shield-applied',
                // A damage-taken leech is a SELF-shield: the victim converts the damage it took,
                // so it is both granter and recipient. Distinct victims of one AoE are distinct
                // GRANTERS and therefore correctly get one event each — the per-attack ruling is
                // per granter, and Resonating Fury is worn by a ship, not by the attack.
                granterId: victim.id,
                recipientIds: shieldAcc.recipientIds,
                round: currentRound,
                amount: shieldAcc.amount,
                ...shieldAcc.overshieldFields,
                perTarget: shieldAcc.perTarget,
                // No cast behind this grant — see the field's doc in `events.ts`.
                uncast: true,
            });
        }
    };

    // BOTH leech directions for one resolved victim, in one place. Every positional attack pays
    // out two independent passives: the ACTOR's damage-dealt standing leech and the VICTIM's
    // damage-taken leech. All three attack sites (focus / walked team / enemy) call exactly this.
    //
    // Deliberately a single helper rather than the two calls hand-written per site: writing them
    // out three times is the very shape that produced the bugs this seam fixes — the enemy site
    // procced only the taken direction and the two player sites only the standing one, so each
    // side ran just one of its two passive leeches. Duplicated call pairs drift; a single one
    // cannot.
    //
    // The two procs act on DISJOINT actors (an actor is never its own victim) and accumulate
    // additively into per-actor maps, so their relative order is not observable — it is fixed
    // here only so no site has to think about it.
    const procLeechesForVictim = (
        actorId: string,
        victim: CombatActor,
        damage: number,
        outcome: VictimDamageOutcome,
        /** The victim is a primary target of the hit — see `TakenLeech.requirePrimaryTarget`. */
        isPrimary: boolean
    ): void => {
        // ⚠️ NEITHER DIRECTION LEECHES OFF `damage`. That is the hit as THROWN — the seam hands it
        // down pre-cascade, pre-block, pre-transform — and both bases are funnel figures:
        //
        //  • `booked` (= `incomingBooked`) is what the funnel RECORDED for this victim. A
        //    Protection cascade moved a slice to a protector, an incoming-block proc shaved one,
        //    a Voron/Orel/Hit-Mitigation transform deferred the whole hit into a DoT — all three
        //    are already netted out of it. The transform's amount re-books per TICK on the DoT
        //    path, where the entry's `sourceId` keeps the basis on the victim.
        //  • The DEALT basis adds `protectionRedirected` back: the attacker dealt that chunk, it
        //    just landed on another row. LOCKED rule (owner, 2026-08-08): "% of damage dealt" is
        //    the final on-screen number, a redirect COUNTS, a DoT transform does not. This is the
        //    same figure `SubAttackOutcome.deliveredDamage` carries for Bloodthirst.
        //  • The TAKEN basis does NOT. RULED (owner, 2026-09-03): "damage taken" is the number
        //    displayed on the VICTIM, and the protector took the redirected slice.
        //
        // The two therefore differ by exactly `protectionRedirected`, which is why they are
        // computed here rather than folded into one shared amount.
        //
        // The `??` fallback keeps the pre-funnel shape for a caller that supplies no
        // `incomingBooked` — only test stubs of `applyToVictim`; the engine's own funnel always
        // sets it. Same expression `drivePositionalApply` uses for its own booking.
        const booked = outcome.incomingBooked ?? damage - (outcome.transformedToDot ?? 0);
        procStandingLeechesPerVictim(
            actorId,
            booked + (outcome.protectionRedirected ?? 0),
            'direct'
        );
        procTakenLeechesPerVictim(victim, booked, outcome, isPrimary);
    };

    // The id of the actor whose turn is CURRENTLY executing. Set once at the top of
    // each actor's turn (after the dead-actor skips, before any damage is applied), so the
    // DIRECT-damage wrappers can stamp the lethal attacker onto ship-destroyed.
    // NOT used by the DoT-tick batch path (no single killer → byDirectDamage:false).
    // Engine-scope (declared once) but rewritten every turn; the applyVictimDamage closures are
    // rebuilt per round and capture it by reference.
    let actingActorId: string | undefined;

    // The acting ship's cast figures, published by `runPlayerTurn` before its first hit: a DoT or
    // Bomb that a reaction to that cast inflicts freezes them (owner ruling 2026-12-06: the stats
    // at the time of infliction). Cleared at each turn start and once the cast's reactions have
    // drained, so any other infliction reads the live figures (`inflictionStatsFor`).
    let castInfliction: { actorId: string; stats: InflictionStats } | undefined;

    // Engine-scope mutable round tracker: updated at the top of each round so the
    // buildSideContext closures (defined once outside the loop) can stamp the correct
    // round onto charge-changed events without rebuilding their parent object each round.
    let currentRound = 0;

    // The match ends when one side has no living member — the game rule (owner,
    // 2026-08-18): "when there's no more enemies, the match will end mid round, after the turn
    // that kills the last opposing ship ends."
    //
    // READS THE ROSTERS, NOT `actorsBySide`. `actorsBySide` is defined as exactly these two
    // arrays, so the two formulations are the same set; the roster reading is kept because it
    // states the rule directly.
    //
    // KEYED ON `destroyedRound`, NOT ON `currentHp <= 0`. The rule is "the last opposing ship was
    // KILLED", and `recordDestroyed` stamps `destroyedRound` on exactly that event. The two
    // readings come apart on an actor that was NEVER ALIVE — one built with max hp 0, which starts
    // at `currentHp === 0` without ever having been destroyed. That shape is everywhere in the
    // fixture corpus: the focus attacker's `hp` is optional and most direct-engine fixtures omit
    // it (it was unobservable while nothing could kill the focus), and the 0-max-HP "pressure
    // source" roster is a deliberate non-positional trick. Reading `currentHp <= 0` as death
    // declared those sides wiped on turn 1 and ended 346 tests' runs after a single round.
    //
    // A never-alive side is therefore NOT a wipe, and the run continues exactly as before — which
    // is also the honest reading: nothing was killed.
    const sideDefeated = (actors: readonly CombatActor[]): boolean =>
        actors.every((a) => a.destroyedRound !== undefined) ||
        actors.some((a) => a.isBoss === true && a.destroyedRound !== undefined);
    const sideIsWiped = (): boolean =>
        sideDefeated(enemyAttackerActors) || sideDefeated(allPlayerActors);
    // A destroyed bounty boss defeats its side at the END OF THAT TURN (owner ruling, #519): the
    // round's remaining combat — the end-of-round reactives and the Toxic Overflow spread — does
    // not run, so nothing after the boss's turn can wipe the other side too. An ordinary wipe
    // keeps the round tail. `battleSimulator`'s outcome applies the same rule to the winner.
    const bossDestroyed = (): boolean =>
        [...enemyAttackerActors, ...allPlayerActors].some(
            (a) => a.isBoss === true && a.destroyedRound !== undefined
        );
    let matchOver = false;

    // §4.5 Stasis reductions owed by direct hits, keyed by victim id: one per hit that landed on
    // the victim while it was stasised (owner rulings 40 and 67 — every hit lowers Stasis by one,
    // whoever lands it, so two ships hitting a 2-turn Stasis before its holder's turn free it).
    // A hit queues its reduction; `settleStasisHits` spends every queued one at the tail of the
    // drain that follows the hit (`drainReactions`), so the reduction is in place before the next
    // ship acts. A reactive hit landing on the victim inside that drain spends the victim's queued
    // reductions first, so it meets the Stasis as it then stands. Whether the victim reacts to a
    // hit is judged when the hit lands (`Intent.ownerTurnBlockedAtEvent`), so the reduction's
    // timing never re-opens a reaction to the hit that broke the Stasis (stasis.test.ts (iii)).
    // The reduction is therefore immediate at turn granularity: a victim whose Stasis reaches 0
    // this way takes its own turn later in the same round.
    const stasisBreakPending = new Map<string, number>();
    /** Mints `attacked.reactiveHitId` — one id per counter-attack / reactive proc hit. */
    let reactiveHitSeq = 0;
    /**
     * Owner ruling R92 (in game 2026-10-06): a victim is a PRIMARY TARGET at most once per incoming
     * sub-attack, counting the whole reaction chain that sub-attack sets off (`setHitRoot` in
     * triggers.ts names the chain). Any aimed hit that damages the victim directly spends it — the
     * cast's hit on its anchor, a counter, a proc, Nosorog's reflect (R137); a covered hit of an
     * area pattern neither counts nor spends, and nor does a hit Protection moved wholly onto
     * protectors (R139, `directlyDamagesVictim`). A cast's hit is aimed at each of its
     * sub-attack's primary targets (`SubAttackOutcome.primaryVictimIds` — the anchor, or every
     * victim where `everyVictimIsPrimary` holds). The FIRST aimed hit on a victim in
     * a chain is the primary-target hit; Stalwart's counter and buff, Nosorog's reflect and
     * Malvex's damage-taken shield read that one answer. Keys are `victimId|root`; roots are
     * unique for the whole run.
     */
    const primaryHitsSpent = new Set<string>();
    /** The DoT each direct hit's Protection-redirected chunks were converted into, keyed by
     *  `protectionHitKey` — read `convertHitToSelfDot`'s `coalesce`. */
    const protectionDotByHit = new Map<string, ActiveDoTStack>();
    /** Names a root-less hit for `protectionHitKey` (a direct hit applied with no chain root). */
    let rootlessProtectionHitSeq = 0;
    /** Spends `victimId`'s primary-target allowance in chain `root`; true when it was unspent. */
    const spendPrimaryHit = (victimId: string, root: string): boolean => {
        const key = `${victimId}|${root}`;
        if (primaryHitsSpent.has(key)) return false;
        primaryHitsSpent.add(key);
        return true;
    };
    /** The acting turn's cast identity — the prefix of its sub-attacks' chain roots. */
    let castRootBase: string | undefined;
    let castRootSeq = 0;
    /** Chain root of the acting turn's sub-attack `subAttackIndex`. */
    const castHitRoot = (subAttackIndex: number): string =>
        `${castRootBase ?? 'cast:none'}:${subAttackIndex}`;
    /** Names the chain of a reactive hit that has no root in scope (a round-start proc). */
    let mintedHitRootSeq = 0;
    const mintHitRoot = (): string => `hit:${++mintedHitRootSeq}`;
    setHitRoot(undefined);
    /** Reduce `targetId`'s Stasis once per queued hit and clear the queue for it. */
    const spendStasisHits = (targetId: string): void => {
        const owed = stasisBreakPending.get(targetId);
        if (owed === undefined) return;
        stasisBreakPending.delete(targetId);
        for (let i = 0; i < owed; i++) {
            for (const name of STASIS_BUFFS) statusEngine.reduceTimedEnemyStatus(targetId, name);
        }
    };
    /** Spend every queued Stasis reduction (see `stasisBreakPending`). */
    const settleStasisHits = (): void => {
        for (const targetId of [...stasisBreakPending.keys()]) spendStasisHits(targetId);
    };
    // A fresh Stasis applied to a victim that still has reductions queued is weighed against the
    // ALREADY-REDUCED incumbent, as in game the hit reduced it on landing (#535). Spending them
    // here, before the family contest, keeps the arithmetic right in all three shapes. Incumbent
    // 2 + incoming 4: reduce to 1, challenger wins, 4. Incumbent 2 + incoming 2: reduce to 1,
    // challenger now wins on duration, 2. Incumbent 4 + incoming 2: reduce to 3, challenger loses,
    // 3. This is how a clause written AFTER a cast's damage meets the reduction its own hit owes.
    statusEngine.setBeforeTimedEnemyApplication((targetId, buffName) => {
        if (!isStasis(buffName)) return;
        spendStasisHits(targetId);
    });
    /**
     * Queue the §4.5 Stasis break for every victim one cast's hit marked, except a victim on which
     * a Stasis that SAME cast wrote is the one standing. Owner ruling: after a hit that also
     * inflicts Stasis, the standing Stasis is max(held − 1, new). A Stasis the cast already wrote
     * and that won its contest (written before the damage, onto a shorter or no Stasis) is the
     * "new" side and is never shortened by its own hit, so its mark is skipped. Every other mark
     * stands: it shortens the held Stasis at the tail of the drain that follows the cast
     * (`settleStasisHits`), or — when the cast's own Stasis is written after the damage — at the
     * apply seam above, which takes the turn off the held Stasis before the new one contests it.
     * Asked per victim, one rule for the aimed victim and every covered one.
     *
     * Reaches only cast-path writes (`castStasisStandsOn` is the cast's own record): a Stasis a
     * REACTIVE trigger lands on a victim of the same cast is not seen (#534).
     *
     * `markedVictims` lists a victim once per HIT that landed on it while stasised, so a victim
     * struck twice owes two reductions.
     */
    const resolveStasisBreaks = (
        markedVictims: Iterable<string>,
        castStasisStandsOn: (victimId: string) => boolean
    ): void => {
        for (const victimId of markedVictims) {
            if (castStasisStandsOn(victimId)) continue;
            stasisBreakPending.set(victimId, (stasisBreakPending.get(victimId) ?? 0) + 1);
        }
    };

    for (let r = 1; r <= numRounds; r++) {
        // Advance the status engine's round counter (per-round accumulating stacks
        // tick here, before any turn fires). Sources notify via sourceFired in turn.
        currentRound = r;
        statusEngine.beginRound(r);
        // Clear the per-round repaired set HERE (not at the round-started emit) so start-of-round
        // reactive heals fired by that emit correctly count toward THIS round (C2b-3).
        repairedThisRound.clear();
        hitThisRound.clear();
        chargedCastThisRound.clear();
        // Reset the reactive dealt-amount slot each round so a
        // basis:'damage-dealt' shield can never read a stale value from a previous round if its
        // paired reactive-damage proc is gated out (differing procChance/oncePerRound/condition)
        // and applyReactiveDamage never runs — the fallback read then correctly resolves to 0.
        reactiveDealtByOwner.clear();
        // Reset per round so a start-of-round reactive drain (round 2+) stamps duringTurnOf
        // as turn-less (undefined) rather than the previous round's last acting actor.
        actingActorId = undefined;
        castInfliction = undefined;

        // Forced-targeting/stealth lookup for a roster. Reads the status engine
        // for each actor's Concentrate Fire / Taunt / Stealth flags, and its role for the
        // defender flag, so resolvePositionalTarget can redirect, stealth-filter or skip defenders.
        const statusLookupFor = (roster: CombatActor[]) => {
            const m = buildForcedTargetingStatus(
                statusEngine,
                roster.map((a) => a.id),
                (id) => roleByActorId.get(id)
            );
            return (id: string) => m.get(id);
        };

        // Combat-start seeding (round 1) for PASSIVE-sourced finite (timed) self-statuses.
        // A combat-start passive has no struck enemy, so a player runtime's `enemy-type` gate
        // resolves against the FIGHT-WIDE `input.enemyType` scalar. Enemy-attacker runtimes face
        // the player side, which has no fight-wide class, so theirs resolves against undefined.
        if (r === 1) {
            // Both sides' owners are granted in turn order (`orderByTurnPriority`), so the grants
            // read in the same order whichever side an owner stands on.
            const seedQueue = orderByTurnPriority(
                [
                    ...[...runtimesById.values()].map((rt) => ({ rt, seedEnemyType: enemyType })),
                    ...enemyPlayerRuntimes.map((rt) => ({
                        rt,
                        seedEnemyType: undefined as EnemyBaseClass | undefined,
                    })),
                ].map((entry) => ({
                    ...entry,
                    speed: effectiveSpeedOf(entry.rt.actor),
                    side: entry.rt.actor.side,
                    position: entry.rt.actor.position,
                }))
            );
            for (const { rt, seedEnemyType } of seedQueue) {
                seedPassiveTimedStatuses([rt], statusEngine, bus, seedEnemyType, r, factionOf);
            }
            // One-time "at the start of combat" passive shields (Crucialis/FrontLine)
            // — seeded silently ONCE here, never on cast (the cast path skips pre-combat
            // abilities). Same both-collections call shape as the timed seeding above.
            seedPreCombatShields([...runtimesById.values()]);
            seedPreCombatShields(enemyPlayerRuntimes);
        }

        // Selection-based action pool (dynamic-speed turn order). Each living actor
        // holds a count of PENDING actions for the round (seeded 1 each; an extra-action grant
        // pushes +1). Team actors listed BEFORE the attacker so the input-order tiebreak yields
        // team → attacker → enemy attackers at equal speeds (selectNextBySpeed requirement — it feeds
        // orderByTurnPriority, whose final tiebreak is this input order). Enemy attackers
        // (healing mode) are appended last in `allActors`; selection reads each actor's LIVE
        // effective speed every step, so a Speed Up/Down applied mid-round reorders the remaining
        // unacted actors automatically (no re-sort hook). Dead actors keep their seeded pending=1
        // — the death-skip below consumes it via a plain `continue`.
        //
        // `allActors` IS the order — every member acts.
        const roundActors = allActors;
        const pending = new Map<string, number>(roundActors.map((a) => [a.id, 1]));
        const pendingOf = (id: string) => pending.get(id) ?? 0;

        // End-of-round action pool: "1 extra end of round action" grants (Harvester)
        // land here instead of `pending`. The selection closure drains `pending` (speed-positioned)
        // FIRST and only consults this pool once the normal pool is empty — so end-of-round extra
        // turns fire AFTER every normal-pool action for the round, regardless of the granter's
        // speed-rank. Seeded empty each round (no actor starts with an end-of-round action).
        const endOfRoundPending = new Map<string, number>();
        const endOfRoundPendingOf = (id: string) => endOfRoundPending.get(id) ?? 0;

        // --- Round accumulator, shared by the turn blocks and the post-round assembly.
        // Declared fresh each round (like the old scalar locals). Each actor writes into
        // its own entry; the post-round assembly derives row fields from the focus entry.
        // The helper `dmg(id)` lazily creates entries on first write — actors that never
        // produce damage in a round simply have no entry, keeping the map sparse.
        //
        // Per-actor secondary/conditional display sub-buckets (`ActorDamage`). Damage itself is
        // credited per victim: §4.5 — CREDIT vs INTAKE are COMPLEMENTARY, not redundant.
        // `creditDealt` → `perTargetDealt` is the CREDIT side: damage *dealt*, keyed by SOURCE id.
        // The `perActorIncoming`/`intakeFor` path below is the INTAKE side: damage *taken*, keyed
        // by VICTIM id, feeding healing-mode rows. They record different facts about the same hit
        // (who dealt it vs who took it); the engine does NOT merge them.
        const roundDamage = new Map<string, ActorDamage>();
        // Per-round per-victim positional damage accumulator (victim actor id → summed damage
        // dealt to it this round). Populated by the positional apply path's emitHit callback (all
        // three attack sites) — and, since #362, by `bookReversalDamage` below, the SECOND writer:
        // a Reversed Repairs burn writes this victim-keyed intake unconditionally, whether or not
        // the debuff's applier is known (see `bookReversalDamage`'s own comment for why an
        // unknown-applier burn still lands here). Stays EMPTY on a round with neither, so the
        // RoundData.perTargetDamage field is set only when non-empty.
        const roundPerTargetDamage = new Map<string, number>();
        // Per-attacker×victim dealt attribution channel — attacker id → victim id →
        // damage dealt THIS round. Mirrors EVERY `roundPerTargetDamage.set` write above with an
        // equal-amount entry keyed to that increment's CORRECT source-attacker (not always
        // `actingActorId` — reflect's source is the reflector, counter's is the counter owner,
        // etc; see the per-site comments at each write) — WITH ONE EXCEPTION, since #362: an
        // applier-less Reversed Repairs burn (the scheduled channel has no caster) writes
        // `roundPerTargetDamage` via `bookReversalDamage` but deliberately skips this map, the same
        // way a redirected DoT-tick chunk with no single attacker does at the Protection-redirect
        // site. Σ over victims for one attacker == that attacker's `damageDealt`; Σ over attackers
        // for one victim == `roundPerTargetDamage` for that victim MINUS any applier-less burns on
        // that victim — so `damageDealt`/`damageTaken` reconcile BY CONSTRUCTION once every site
        // mirrors correctly, short by exactly that one documented gap. Stays EMPTY when
        // roundPerTargetDamage is empty (non-positional rounds), so RoundData.perTargetDealt is set
        // only when non-empty.
        const roundPerTargetDealt = new Map<string, Map<string, number>>();
        const creditDealt = (attackerId: string, victimId: string, amount: number): void => {
            let byVictim = roundPerTargetDealt.get(attackerId);
            if (!byVictim) {
                byVictim = new Map<string, number>();
                roundPerTargetDealt.set(attackerId, byVictim);
            }
            byVictim.set(victimId, (byVictim.get(victimId) ?? 0) + amount);
        };
        // #362 R7′: book a Reversed Repairs burn on this round's accumulators. Reassigns the
        // engine-scope `let` declared above `healingCtx` (which is built before the round loop and
        // therefore cannot see `creditDealt`/`roundPerTargetDamage` directly) — never captured into
        // a copy, so the ctx's closure reads THIS round's accumulators at call time.
        //
        // ALL THREE channels, matching the DoT-tick path — which reaches them by routing
        // through `applyVictimDamage`, and which is the attribution shape R7′ names:
        //   1. `roundPerTargetDamage` — the victim-keyed per-round total (→ `RoundData.perTargetDamage`
        //      → `ShipRoundState.damageTaken`).
        //   2. `creditDealt`          — the per-applier dealt credit (→ `perTargetDealt` →
        //      `ShipRoundState.damageDealt`).
        //   3. `intakeFor(victim).incoming` — the per-victim INTAKE bucket (→ `perActorIncoming` →
        //      `ShipRoundState.incomingDamage` and, through `hpLost`, the HP BAR).
        //
        // (3) was missing for one revision and the omission was NOT cosmetic: `battleSimulator`
        // derives `hpPct` from `maxHp − hpLost + healed`, and `hpLost` accumulates
        // `incoming.incoming − shieldAbsorbed − barrierAbsorbed − convertedToShield` whenever the
        // victim has an intake entry this round (falling back to `damageTaken` only when it has
        // none). A victim that also took an ordinary attack therefore HAS an entry, and the burn
        // vanished from it — the bar read high by exactly the burn, every round, and a ship killed
        // by a reversal rendered as destroyed at a healthy HP%.
        //
        // TDZ NOTE: `intakeFor` is a `const` declared BELOW this assignment in the same round block.
        // Only the closure BODY names it, and the body cannot run until a turn does — long after
        // the whole round block has been evaluated. Same discipline as `creditDealt` above: read
        // through the binding at call time, never hoist a copy.
        //
        // An UNKNOWN applier writes the intake and skips the dealt credit — the same rule, and the
        // same wording, the Protection-redirect site uses for a redirected DoT-tick chunk with no
        // single attacker ("nothing to attribute there, so skip silently; the victim-keyed
        // roundPerTargetDamage write above is unaffected"). The victim demonstrably lost the HP
        // either way; inventing a dealer for it would be the fallback R7′ forbids.
        //
        // `ShipRoundState.damageDealt` / `damageTaken` and the DPS calculator's rows all derive
        // from `perTargetDealt`/`perTargetDamage`, which this writes.
        bookReversalDamage = (victimId, applierId, amount) => {
            if (amount <= 0) return;
            roundPerTargetDamage.set(victimId, (roundPerTargetDamage.get(victimId) ?? 0) + amount);
            // The HP the victim actually lost, on the same bucket an ordinary hit's HP portion
            // lands in. NO `shieldAbsorbed`/`barrierAbsorbed`/`convertedToShield` write: R1 says
            // the burn passes none of those layers, so all of `incoming` is HP loss by construction.
            intakeFor(victimId).incoming += amount;
            if (applierId !== undefined) creditDealt(applierId, victimId, amount);
        };
        // Per-victim direct-damage intake index (Ironclad nth-hit) + once-per-round block flags.
        const directIntakeIndex = new Map<string, number>();
        const blockOnceConsumed = new Set<string>(); // key `${victimId}:${abilityId}`
        const dmg = (id: string): ActorDamage => {
            let d = roundDamage.get(id);
            if (!d) {
                d = emptyActorDamage();
                roundDamage.set(id, d);
            }
            return d;
        };
        // Healing mode: rebind the per-round healing map (so `credit` writes into THIS round)
        // and snapshot the target's HP%/shield at the ROUND TOP — before any turn. Raw floats;
        // the adapter owns any rounding. No-op in DPS mode (currentRoundHealing stays unread).
        let targetHpPctStart = 0;
        let targetShieldStart = 0;
        // Per-round intake accounting (healing mode): per-actor incoming/shield/barrier buckets,
        // folded into this round's HealingRoundEngine entry at post-round assembly. Enemy attacker
        // turns add to these via the shield-first drain below (`sink` writes intakeFor()).
        // The heal target's row totals (incomingDamage/shieldAbsorbed/barrierAbsorbed) are read off
        // intakeFor(healTarget.id); barrierAbsorbed tracks the total fully blocked by an active
        // Barrier (full damage immunity), kept SEPARATE from shieldAbsorbed (Barrier does NOT drain
        // the shield pool) so the UI can attribute the blocked total to the Barrier, not the shield.
        // Fresh map each round; intakeFor() get-or-creates on first write.
        //
        // §4.5 — this is the INTAKE side (damage *taken*, keyed by VICTIM id); the
        // complementary CREDIT side is `perTargetDealt` (damage *dealt*,
        // keyed by SOURCE id). Complementary facts, not duplicates — see the note at `roundDamage`.
        const perActorIncoming = new Map<string, ActorIntake>();
        const intakeFor = (id: string): ActorIntake => {
            let entry = perActorIncoming.get(id);
            if (!entry) {
                entry = {
                    incoming: 0,
                    incomingRaw: 0,
                    shieldAbsorbed: 0,
                    barrierAbsorbed: 0,
                    convertedToShield: 0,
                };
                perActorIncoming.set(id, entry);
            }
            return entry;
        };
        // Enemy-effects accounting (healing mode): per-enemy self-buffs + the debuffs
        // each enemy lands on the heal target this round, surfaced for the UI's enemy-effects
        // round overview ATTRIBUTED to the source enemy ship. Keyed by the enemy actor id; an
        // entry is created the first time an enemy contributes an effect this round. De-duped by
        // buffName WITHIN each enemy at the post-round push. Empty for a bare/manual enemy → no UI rows.
        const roundEnemyEffects = new Map<
            string,
            {
                selfBuffs: ActiveBuff[];
                debuffs: ActiveBuff[];
                resistedDebuffs: ActiveBuff[];
                resistedDots: EnemyDoTState[];
            }
        >();
        // Display snapshot of the heal target's DoT containers, captured BEFORE the
        // tank's turn-start tickDoTs/expireStacks run.  Merged with the live containers
        // via mergeDoTsForDisplay at end-of-round so that short DoTs (e.g. duration 1)
        // that ticked AND expired in the same round (enemy faster than tank) still appear
        // in enemyEffects[].dots.  Only the display shape is snapshotted (sourceId, tier,
        // stacks); numeric ticking uses the live containers unchanged.  Starts empty
        // every round — mergeDoTsForDisplay's fast-path (snapshot.length === 0) means
        // rounds where the tank never acts (DPS mode, destroyed tank) fall back to live
        // containers automatically, preserving pre-fix behaviour.
        let tankDotSnapshot: {
            corrosion: Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[];
            inferno: Pick<ActiveDoTStack, 'sourceId' | 'tier' | 'stacks'>[];
        } = { corrosion: [], inferno: [] };
        // The heal target's OWN active self-buffs this round, captured from ITS turn result
        // (whichever branch processes it — focus, walked-team, or the dead-target synthesized
        // focus turn). PlayerTurnResult.activeSelfBuffs is comprehensive for the acting actor, so
        // it includes the target's recurring buffs (Cheat Death / Everliving Regeneration). Take
        // the LAST such turn if the target acts more than once; a destroyed target → []. Surfaced
        // to the UI's Heal Target round overview. NAMES ONLY — never folded into any sim value.
        let healTargetBuffs: ActiveBuff[] = [];
        // Shared incoming-damage intake (healing mode): drains the heal target shield-first
        // (pool before HP), reduces HP, records the destroyed round + emits ship-destroyed once,
        // and folds the totals into the victim's per-actor intake bucket (incoming / shieldAbsorbed
        // via the sink's intakeFor). Returns the
        // shield-before + the post-shield hpDamage the caller needs for any per-attack rider (the
        // taken-leech punch-through gate; hpDamage is 0 under Barrier so the leech reads 0). Both
        // the per-attack enemy intake (below) and the tank DoT-tick intake (turn-start) route
        // through here so the bleed accounting is identical.
        // `victim` defaults to the heal target — the legacy (non-positional) caller passes no
        // arg and so reads/mutates `healTarget!`. The positional enemy-turn path passes the
        // SELECTED player actor
        // so the enemy's incoming drains the actor its parsed target picked. The heal target's
        // death round is read back off its per-actor `destroyedRound` field (stamped by
        // recordDestroyed below) at the result site — no heal-target-gated scalar write here.
        // Shared damage-intake core: the side-specific accounting bits live on `sink`, while
        // everything keyed off `victim` (Barrier full-immunity, shield
        // drain, HP decrement, hp-changed) stays inline here. Kept inside
        // runCombat — it captures statusEngine/bus/r/maxHpOf/BARRIER_BUFFS/
        // selfBuffNamesForOwners for the Barrier check that lives in this closure. The
        // Cheat-Death intercept and recordDestroyed live in `resolveLethalHp` (lethalHp.ts);
        // this closure FORWARDS cheatDeathConsumed/cheatDeathConsumedRound/bus/statusEngine/r
        // to it as opts rather than capturing them for that purpose.
        //
        // DEFERRED REFLECT LOG EMIT. Reflect thorns fire from INSIDE
        // applyVictimDamage. On the POSITIONAL path they run DURING drivePositionalApply, BEFORE
        // the attacker's aggregate `ability-performed` is emitted (emitDeferredAbilityPerformed,
        // post-apply). Emitting the reflect's LOG-ONLY `reactive-damage-performed` inline there
        // would nest it under whatever non-reactive entry already exists in the attacker's turn
        // (e.g. a self charge-gain / self-buff the attacker's active cast emitted BEFORE the
        // attack), not under the attack. So while `deferReflectLogs` is set (⟺ inside
        // drivePositionalApply) we BUFFER the reflect rows and flush them right AFTER
        // emitDeferredAbilityPerformed creates the attack entry, so routeReaction nests them under
        // it. On every NON-deferred path (legacy non-positional apply, where runPlayerTurn already
        // emitted `ability-performed` BEFORE the apply) the flag is false → inline emit, and the
        // attack entry already exists to nest under. NO combat listener
        // subscribes to `reactive-damage-performed` → it can never chain.
        let deferReflectLogs = false;
        /**
         * The sub-attack currently being applied, or `undefined` outside a positional apply.
         * Set by `drivePositionalApply`'s
         * `applyToVictim` wrapper, which is the ONLY entry point into the funnel during a
         * positional cast, so every row the funnel buffers below can be stamped with the
         * sub-attack that raised it. Needed because the buffers fill during the WHOLE apply (all
         * N sub-attacks) but drain during emission: an untagged flush called once per sub-attack
         * would empty the entire buffer on the FIRST call and nest sub-attack 1..N-1's rows under
         * sub-attack 0's attack row.
         */
        let currentSubAttackIndex: number | undefined;
        /**
         * True while the funnel is applying a cast whose pattern is the whole battlefield
         * (`isWholeBattlefieldPattern` — `Pattern-All`, Curator). Protection skips such a hit —
         * its game text: "Damage is not redirected for skills that target the entire
         * battlefield." A whole-row hit (`Pattern-Row`) makes every victim primary but is NOT
         * whole-battlefield, so Protection still redirects it (#519). Set beside
         * `currentSubAttackIndex` by `drivePositionalApply`'s `applyToVictim` wrapper, so a
         * filtered-set passive hit ("all enemies with Inferno") never sets it.
         */
        let wholeBattlefieldHit = false;
        const pendingReflectLogs: {
            sourceId: string;
            targetId: string;
            amount: number;
            convertedToDot?: true;
            subAttack?: number;
        }[] = [];
        // Shared LOG-ONLY consequence-event buffer. Carries the log-only twins
        // `shield-destroyed-log` / `cheat-death-log` (NOT the real shield-destroyed /
        // cheat-death-activated events, which emit inline for their combat listeners). NO combat
        // listener subscribes to the twins, so buffering them cannot alter reaction timing.
        // Same defer-flush rationale as pendingReflectLogs above — twins emitted from INSIDE
        // applyVictimDamage during drivePositionalApply must wait until the attack entry exists
        // (post emitDeferredAbilityPerformed) so buildCombatLog's routeReaction nests them under
        // it instead of a preceding sibling entry in the attacker's turn.
        const pendingConsequenceLogs: { ev: CombatEvent; subAttack?: number }[] = [];
        // Flush the log-only consequence twins buffered by an application. Split out of
        // flushReflectLogs so the REACTIVE-damage path can flush consequences alone (it buffers no
        // reflect rows), after its own attack row exists — see `deferConsequenceLogs`.
        //
        // `subAttack` drains ONLY the rows raised by that sub-attack (plus any
        // untagged row, which can only come from a non-positional buffering path), so each
        // sub-attack's twins nest under ITS OWN attack row. Omitted ⟹ drain everything, which is
        // what every non-positional caller (triggers.ts's `ctx.flushConsequenceLogs`) wants and
        // what the positional path's post-loop sweep uses to guarantee nothing leaks into the
        // next turn.
        const flushConsequenceLogs = (subAttack?: number): void => {
            if (pendingConsequenceLogs.length === 0) return;
            const kept: typeof pendingConsequenceLogs = [];
            for (const row of pendingConsequenceLogs) {
                if (subAttack === undefined || row.subAttack === undefined) bus.emit(row.ev);
                else if (row.subAttack === subAttack) bus.emit(row.ev);
                else kept.push(row);
            }
            pendingConsequenceLogs.length = 0;
            pendingConsequenceLogs.push(...kept);
        };
        // A reactive-damage proc (Insidiousness, counters) applies its hit and only THEN emits its
        // own `reactive-damage-performed` log row (triggers.ts emitReactiveDamageLog). Consequence
        // twins raised DURING that application — a Lifeline `shield-applied-log`, a
        // `shield-destroyed-log` — would therefore print ABOVE the attack that caused them, and
        // routeReaction would nest them under whatever entry preceded it. While this flag is set
        // they buffer instead; triggers.ts flushes them via `ctx.flushConsequenceLogs` immediately
        // after the attack row is emitted, so cause precedes consequence.
        let deferConsequenceLogs = false;
        // Install the real emitter for this ROUND now that the deferral flags/buffer/sub-attack
        // index it reads all exist. (This block sits inside the round loop, above the turn loop —
        // the flags and buffer it closes over are per-round state, and every turn of the round
        // shares this one emitter.) Reassigns the engine-scope `let` declared above healingCtx —
        // never captured into a copy — so healingCtx's closures (built before the round loop)
        // read this round's live routing at call time, not the pre-round direct-emit default.
        emitConsequenceLog = (ev: CombatEvent) => {
            if (deferReflectLogs || deferConsequenceLogs)
                pendingConsequenceLogs.push({ ev, subAttack: currentSubAttackIndex });
            else bus.emit(ev);
        };
        // `subAttack` filters exactly as flushConsequenceLogs above — see its note.
        const flushReflectLogs = (subAttack?: number): void => {
            const kept: typeof pendingReflectLogs = [];
            for (const row of pendingReflectLogs) {
                if (
                    subAttack !== undefined &&
                    row.subAttack !== undefined &&
                    row.subAttack !== subAttack
                ) {
                    kept.push(row);
                    continue;
                }
                bus.emit({
                    type: 'reactive-damage-performed',
                    sourceId: row.sourceId,
                    targetId: row.targetId,
                    round: r,
                    amount: row.amount,
                    ...(row.convertedToDot ? { convertedToDot: true as const } : {}),
                    reactive: true,
                    duringTurnOf: actingActorId,
                    triggerActorId: actingActorId,
                });
            }
            pendingReflectLogs.length = 0;
            pendingReflectLogs.push(...kept);
            flushConsequenceLogs(subAttack);
        };
        /**
         * The `attacked` of a direct-damage reflect (Nosorog, R137), held until the hit that
         * provoked the reflect has emitted its own `attacked`: the attacker's reactions to the
         * bounce answer a later event than the reflector's reactions to that hit (R39). Each entry
         * keeps the chain root and the sub-attack it was raised in. Flushed after a cast
         * sub-attack's `attacked` step (`subAttack` filters exactly as `flushReflectLogs`), after a
         * counter's or proc's own `attacked` (`landReactiveHit`), and at the head of every reaction
         * drain, so none outlives the turn that raised it.
         */
        const pendingReflectedAttacked: { root: string; subAttack?: number; emit: () => void }[] =
            [];
        const flushReflectedAttacked = (subAttack?: number): void => {
            if (pendingReflectedAttacked.length === 0) return;
            const ready = pendingReflectedAttacked.filter(
                (row) =>
                    subAttack === undefined ||
                    row.subAttack === undefined ||
                    row.subAttack === subAttack
            );
            const kept = pendingReflectedAttacked.filter((row) => !ready.includes(row));
            pendingReflectedAttacked.length = 0;
            pendingReflectedAttacked.push(...kept);
            const outerRoot = hitRootInScope();
            for (const row of ready) {
                setHitRoot(row.root);
                row.emit();
            }
            setHitRoot(outerRoot);
        };
        const applyVictimDamage = (
            rawDamage: number,
            victim: CombatActor,
            sink: DamageAccountingSink,
            // Optional kill attribution stamped onto ship-destroyed. Direct-damage
            // wrappers pass { killerId: actingActorId, byDirectDamage: true }; the DoT-tick batch
            // passes { byDirectDamage: false } (no single killer). Read by the on-destroyed
            // reactive path (triggers.ts routes `counterTargetId: e.killerId`).
            cause?: {
                killerId?: string;
                byDirectDamage?: boolean;
                /** Acting attacker's effective shield penetration % (direct portion only). Default 0. */
                shieldPenetrationPct?: number;
                /** Portion of `rawDamage` that is bomb/detonation damage — drains shield in FULL, no pen. Default 0. */
                bombPortion?: number;
                /** True when THIS application is itself reflected thorns (Nosorog, the Reflect gear
                 *  set). The reflection block skips when set → no ping-pong (a reflected hit never
                 *  reflects). Otherwise a bounce is a direct hit like any other: Protection
                 *  redirects it and it spends Exposed and Titanite Plating (R162, R204). */
                isReflected?: boolean;
                /** True for a FLAT copy of an already-resolved burst (Demolisher's Bomb splash):
                 *  Bomb damage, not a direct hit, so no Protection redirect and no Exposed spend. */
                isSplashCopy?: boolean;
                /** Protection transfer: true when THIS application is a redirected Protection
                 *  chunk. The transfer block skips when set → a redirected chunk's own
                 *  cascade was already precomputed, so it never re-triggers (loop-safe). */
                isProtectionTransfer?: boolean;
                /** Set with `isProtectionTransfer`: names the direct hit this chunk was cut from
                 *  — the cast sub-attack (or reaction chain) root plus the attacker — so every
                 *  chunk of one hit converts into ONE protector DoT (`convertHitToSelfDot`'s
                 *  `coalesce`), however many Protection stacks or covered allies it spans. */
                protectionHitKey?: string;
                /** The victim-side factors the CALLER already folded into `rawDamage` for this
                 *  victim (defence and incoming composition) and the hit's crit outcome. Read ONLY
                 *  by the Protection transfer block, which divides by exactly these factors and
                 *  prices each protector's chunk on the protector's own. Absent → a hit kind that
                 *  folds no incoming composition: the block re-derives the defence factor and
                 *  applies no incoming factor on either ship. */
                redirectBasis?: RedirectBasis;
                /** #358: the amount the caller reduced to produce `rawDamage` for this
                 *  victim — pre-defence-mitigation, and pre EVERY other victim-side
                 *  reduction the caller applied: the `Inc. Damage Down` family, passive/gear
                 *  reductions, `incomingDotFactor`, the reflect channel's incoming-reduction.
                 *  Recorded on the victim's `.incomingRaw` axis alongside `.incoming`, scaled by
                 *  the Protection retention fraction but deliberately NOT by the incoming-block
                 *  proc (see the `damageRaw` block below — a blocked hit was still thrown in full).
                 *  ABSENT means "this path applies NO victim-side reduction whatsoever" (a plain
                 *  DoT tick, a bomb/detonation burst, the flat-basis reactive) and the funnel books
                 *  `rawDamage` on both axes. A DoT tick on a Vortex Veil carrier is NOT such a path
                 *  and must supply this — both tick sites do, and both are pinned (the heal-target
                 *  branch by `defenseSurvivabilitySim.test.ts` channel 6, the per-victim twin by
                 *  `rawIntakeAxis.test.ts` path 8).
                 *  Never reconstructed by dividing by `redirectBasis` — that is lossy and
                 *  undefined at a factor of 0. */
                preMitigationDamage?: number;
                /** The hit as THROWN, which a reflector reflects its percentage of (#678):
                 *  `victimHitDamageParts(...).reflectBase` for this victim. Every direct hit
                 *  (`byDirectDamage: true`, `bombPortion` 0) that is not a Protection chunk, a
                 *  splash copy or a bounce carries it; the funnel throws when one reaches a
                 *  reflector without it. Absent on bomb bursts and DoT ticks, which never
                 *  reflect. */
                reflectBase?: number;
                /** This hit is a primary-target hit (Nosorog's `requirePrimaryTarget` reflect
                 *  gate): a cast's hit on one of its sub-attack's primary targets
                 *  (`SubAttackOutcome.primaryVictimIds` — the anchor, or every victim where
                 *  `everyVictimIsPrimary` holds), or a counter's / proc's hit that was the first aimed
                 *  hit on this victim in its chain (`primaryHitsSpent`). False for a covered
                 *  footprint victim and for a later hit in the chain. Undefined reads as
                 *  true — the non-positional cast sites, which bind one victim. */
                isPrimaryTarget?: boolean;
                /** True only for a unit's own destruction (a self-destruct hit on itself): it
                 *  gets through the victim's `damageImmune` and Barrier. No other damage path
                 *  sets it. */
                bypassDamageImmunity?: boolean;
            }
            // AppliedVictimDamage, not VictimDamageOutcome: this funnel always sets
            // `incomingBooked`, so the booking sites below read it without a fallback.
        ): AppliedVictimDamage => {
            // TRIPWIRE: a direct hit that reaches a reflector without `cause.reflectBase` is a
            // damage path that skipped threading it, and throws rather than reflecting 0. A
            // zero-damage apply is no hit (a burst that gathered nothing stamps `bombPortion: 0`
            // like a direct hit does) and nothing reflects it.
            if (
                rawDamage > 0 &&
                cause?.byDirectDamage !== false &&
                !cause?.isReflected &&
                !cause?.isProtectionTransfer &&
                !cause?.isSplashCopy &&
                (cause?.bombPortion ?? 0) === 0 &&
                cause?.reflectBase === undefined &&
                (incomingAbilitiesOf(victim.id).some(
                    (a) => a.config.type === 'damage-reflection'
                ) ||
                    heldReflectPct(statusEngine, selfBuffLookup, victim.id) > 0)
            ) {
                throw new Error(
                    'reflect: direct hit reached a reflector without cause.reflectBase (#678)'
                );
            }
            // A hit may be reduced by proc block BEFORE it is recorded/absorbed. `damage`
            // becomes mutable so the block step can shave it; everything downstream (addIncoming,
            // shield drain, hp damage) operates on the post-block value.
            let damage = rawDamage;
            // #358 ADDENDUM 2: the raw (pre-defence) twin of `damage`. `??` — NOT `||` — so a
            // legitimately-zero pre-mitigation figure is honoured instead of falling through.
            let damageRaw = cause?.preMitigationDamage ?? rawDamage;
            // Barrier — FULL DAMAGE IMMUNITY (locked game rule). Hoisted ABOVE addIncoming (it's a
            // pure read of the victim's active self-buffs — no side effects to reorder) so the
            // block step below can gate on it: a fully-Barrier-immune intake must NOT roll
            // block nor advance the Ironclad nth-hit counter (Barrier already nullifies the hit).
            // While the victim carries an active BARRIER_BUFFS status, ALL incoming damage is fully
            // blocked: direct attacks, DoT ticks, AND bomb detonations (all three funnel here).
            // Precedence: Barrier sits strictly IN FRONT OF both the shield pool AND Cheat Death —
            // so a lethal-sized hit blocked by Barrier neither drains the shield nor triggers the
            // Cheat-Death intercept below. Lifecycle is EITHER duration-based (the normal timed
            // lifecycle) OR hit-counted (the grant's `hits`, spent on a direct hit at the absorb
            // site below) — see barrierBuffs.ts. The damage still "arrives" (the victim's bucket
            // .incoming increments below) but its effect is nullified; the blocked amount is
            // tracked SEPARATELY as the bucket's .barrierAbsorbed (NOT .shieldAbsorbed — Barrier
            // never touches the shield).
            // Detection mirrors the Cheat-Death check in lethalHp.ts (selfBuffNamesForOwners
            // aggregates snapshot + timed + active ability self statuses).
            // `CombatActor.damageImmune` rides the same branch as a Barrier that is never spent
            // (`damageImmuneHit`): full immunity from every source that funnels here.
            const damageImmuneHit =
                victim.damageImmune === true && cause?.bypassDamageImmunity !== true;
            const carriesBarrier =
                cause?.bypassDamageImmunity !== true &&
                (damageImmuneHit ||
                    selfBuffNamesForOwners(statusEngine, [victim.id]).some((n) =>
                        BARRIER_BUFFS.has(n)
                    ));
            // The victim-side factors in `damage`, as the Protection cascade reads them: the
            // caller's `cause.redirectBasis`, with a partial block folded into `incomingFactor`.
            let redirectBasis = cause?.redirectBasis;
            let blockOutcome: 'none' | 'partial' | 'full' = 'none';
            // Proc block on DIRECT damage only, when not fully Barrier-immune. Reduces the
            // hit before it is recorded/absorbed (silent reduction — no separate surface this PR).
            // Fully inert (no counter touch, no roll) when the victim has no incoming-block
            // ability. A Protection share is not direct damage to the protector (R139b), so it
            // rolls no block and does not advance the nth-hit counter.
            if (cause?.byDirectDamage && !cause.isProtectionTransfer && !carriesBarrier) {
                const blockAbilities = incomingAbilitiesOf(victim.id).filter(
                    (a) => a.config.type === 'incoming-block'
                );
                if (blockAbilities.length > 0) {
                    const idx = (directIntakeIndex.get(victim.id) ?? 0) + 1;
                    directIntakeIndex.set(victim.id, idx);
                    const blocked = incomingBlockForIntake(
                        blockAbilities,
                        {
                            didCrit: false,
                            attackerStealthed: false,
                            victimStealthed: isStealthed(victim.id),
                            victimTurnBlocked: isTurnBlocked(victim.id),
                            hitIndexThisRound: idx,
                            attackerHasDot: attackerHasDot(cause?.killerId ?? ''),
                            victimHasBarrierRecharging: hasBarrierRecharging(victim.id),
                            victimHasShield: hasShield(victim.id),
                            selfHpPct: selfHpPctOf(victim.id),
                            attackerTauntedOrProvoked: attackerTauntedOrProvoked(
                                cause?.killerId ?? ''
                            ),
                        },
                        (abilityId, chance) => {
                            const cfg = blockAbilities.find((b) => b.id === abilityId)?.config;
                            const onceKey = `${victim.id}:${abilityId}`;
                            // INVARIANT (keep this order): consumed-check BEFORE drawing the gate,
                            // and set consumed ONLY on a successful proc — else a failed early draw
                            // would wrongly lock the round.
                            if (
                                cfg?.type === 'incoming-block' &&
                                cfg.oncePerRound &&
                                blockOnceConsumed.has(onceKey)
                            ) {
                                return false;
                            }
                            let gate = procChanceGates.get(onceKey);
                            if (!gate) {
                                // Keyed by the blocking victim's own id + purpose —
                                // `victim.id` is the stable owner of this incoming-block ability.
                                gate = makeRateGate(`${victim.id}:proc`);
                                procChanceGates.set(onceKey, gate);
                            }
                            const proc = gate(chance);
                            if (proc && cfg?.type === 'incoming-block' && cfg.oncePerRound) {
                                blockOnceConsumed.add(onceKey);
                            }
                            return proc;
                        }
                    );
                    if (blocked >= 1) {
                        // A FULL block (Shadowguard) is outside the 70% cap: the hit deals 0.
                        damage = 0;
                        blockOutcome = 'full';
                    } else if (blocked > 0) {
                        blockOutcome = 'partial';
                        // A PARTIAL block (Ironclad) composes inside the cap (R202; read
                        // `composeIncomingFactorWithBlock`). `damage` carries the caller's composed
                        // factor, so it is rescaled from that factor to the blocked one, and the
                        // Protection cascade below divides by the blocked one. A basis-less hit
                        // folded no incoming composition: its factor reads as 1. A Bomb splash
                        // copy folded none of the victim's implant reduction either, so the
                        // block has no implant sum to join.
                        const before = redirectBasis?.incomingFactor ?? 1;
                        const victimParts = redirectBasis
                            ? hitReductionFor(
                                  cause?.killerId ?? '',
                                  victim.id,
                                  redirectBasis.didCrit
                              ).parts
                            : {};
                        const after = composeIncomingFactorWithBlock(
                            before,
                            blocked,
                            cause?.isSplashCopy
                                ? { ...victimParts, implantPct: undefined }
                                : victimParts
                        );
                        // A zero composed factor already zeroed the hit; it stays 0.
                        damage = before > 0 ? damage * (after / before) : 0;
                        if (redirectBasis) {
                            redirectBasis = { ...redirectBasis, incomingFactor: after };
                        }
                    }
                    // #358 ADDENDUM 3 (C2): `damageRaw` is NOT scaled by a block. An incoming-block
                    // proc is a VICTIM-SIDE reduction — the attack was thrown in full and the
                    // defender's ability ate part of it — so it does not shrink the "damage
                    // absorbed" axis, exactly like the defence term and the `Inc. Damage Down`
                    // term. Pinned by the per-channel direction test in
                    // `defenseSurvivabilitySim.test.ts`.
                }
            }
            // Protection damage transfer. A living ally holding Protection stacks intercepts a
            // fraction (10%/stack) of this victim's direct hit. The redirected chunk keeps the
            // ORIGINAL target's affinity/outgoing (both baked into `damage`) and is priced on the
            // PROTECTOR's own defence and incoming reductions — read `protectionCascade`.
            // Guards: direct damage only, and never a redirected application (loop-safe) or a Bomb
            // splash copy. Counters, reactive procs and every reflect bounce — a ship's and the
            // Reflect gear set's — are redirected (rulings 36, R162, R204). A Bomb is never redirected, nor a
            // DoT tick (R181): every Bomb burst, detonation burst, Echoing Burst and Bomb death
            // splash arrives stamped `bombPortion > 0`, so the holder takes it whole.
            // !carriesBarrier: Barrier sits strictly in front of every incoming-effect mechanism
            // (matches the incoming-block step and the transform step) — an invulnerable target
            // has no incoming hit for allies to soak.
            // !wholeBattlefieldHit: a Pattern-All cast is never redirected (see its doc), so it
            // also never triggers Lionheart's clear-on-redirect.
            //
            // How much of this hit a Protection cascade diverted to protectors. Deliberately
            // NOT folded into `incomingBooked` — that is the VICTIM's own booked intake, and the
            // chunk is already booked on each protector's row (the Σ perTargetDealt identity of
            // #293). Reported separately so a sub-attack can reconstruct the FULL amount the attack
            // delivered, which is the locked basis for damage-proportional effects (protector damage
            // + target remainder).
            // LOG-ONLY: the non-defence incoming factor this hit was priced with (see the
            // `hit-incoming-factor` doc in events.ts).
            if (redirectBasis) {
                bus.emit({
                    type: 'hit-incoming-factor',
                    ...(cause?.killerId !== undefined ? { attackerId: cause.killerId } : {}),
                    victimId: victim.id,
                    round: currentRound,
                    factor: redirectBasis.incomingFactor,
                    floor: incomingFactorFloor(
                        hitReductionFor(cause?.killerId ?? '', victim.id, redirectBasis.didCrit)
                            .parts
                    ),
                    block: blockOutcome,
                });
            }
            let protectionRedirected = 0;
            let protectionSplit = false;
            let fullyRedirected = false;
            if (
                cause?.byDirectDamage &&
                !carriesBarrier &&
                !cause.isProtectionTransfer &&
                !cause.isSplashCopy &&
                (cause.bombPortion ?? 0) === 0 &&
                !wholeBattlefieldHit &&
                damage > 0
            ) {
                const protectors = protectorsFor(victim);
                if (protectors.length > 0) {
                    // `damage` arrives ALREADY reduced by the caller's victim-side factors, and the
                    // cascade divides them back out (`P = damage / (targetMit × incoming)`) so a
                    // redirected chunk can be priced on the PROTECTOR's own. So both factors must be
                    // EXACTLY what the caller applied — anything else rescales `P` and skews every
                    // chunk. Every direct-hit caller that computes them (the positional cast, the
                    // passive-slot instance, counters, reactive procs, a direct reflect) hands them
                    // down as `cause.redirectBasis`. Re-deriving the defence factor here instead
                    // drops the attacker's defence PENETRATION and, per #358, an AURA-granted
                    // self-defence buff (`effectiveStatsOf(...).defence` folds only scheduled and
                    // timed self-buffs).
                    //
                    // The fallback below serves a basis-less direct hit: `substitutedDefenceFor`
                    // recovers a defense-substitution victim's CARRIER defence (Meatshield R4), and
                    // is a no-op pass-through to `victimDef` when no carrier applies.
                    const victimDef = effectiveStatsOf(
                        statusEngine,
                        selfBuffLookup,
                        victim
                    ).defence;
                    const targetDef = substitutedDefenceFor(victim, victimDef);
                    const basis = redirectBasis;
                    const targetMit =
                        basis?.defenceMitigation ??
                        (targetDef > 0 ? 1 - calculateDamageReduction(targetDef) / 100 : 1);
                    // Each ship prices its own part (owner-measured 2026-10-14; read
                    // `protectionCascade`): the protector's chunk takes the protector's OWN
                    // incoming composition — its Inc. Damage Up/Down and its passive, gear and
                    // squad-leader reductions — for the same crit outcome, never the target's.
                    // Exposed stays out: the chunk is not a direct hit on the protector (R139).
                    // A basis-less hit reads no incoming composition on the target, so it
                    // applies none on the protector either.
                    const protectorIncomingFactor = (protectorId: string): number => {
                        if (!basis) return 1;
                        const channel = victimIncomingModifiers(
                            protectorId,
                            landedScheduledEnemyEffectsByActor.get(cause.killerId ?? '') ?? [],
                            false
                        ).incomingDamageModifier;
                        return composeIncomingFactor(
                            channel,
                            hitReductionFor(cause.killerId ?? '', protectorId, basis.didCrit).parts
                        );
                    };
                    const protectorFactors = protectors.map((p) =>
                        protectorIncomingFactor(p.actor.id)
                    );
                    const cascade = protectionCascade(
                        damage,
                        targetMit,
                        protectors.map((p, i) => {
                            // The protector's live defence, its opponent's Defense Down included
                            // (`liveOwnDefenceOf`): nothing upstream priced this chunk on it.
                            const protectorDef = liveOwnDefenceOf(
                                statusEngine,
                                selfBuffLookup,
                                p.actor,
                                standingDefencePctOf(p.actor.id)
                            );
                            return {
                                stacks: p.stacks,
                                mit:
                                    protectorDef > 0
                                        ? 1 - calculateDamageReduction(protectorDef) / 100
                                        : 1,
                                incomingFactor: protectorFactors[i],
                            };
                        }),
                        basis?.incomingFactor ?? 1
                    );
                    protectionSplit = cascade.targetRetainedFraction < 1;
                    fullyRedirected = cascade.targetRetainedFraction <= 0;
                    // One direct hit = one key: an area cast's covered victims share their
                    // sub-attack's root, so their chunks land on the same key too.
                    const protectionHitKey = `${
                        hitRootInScope() ?? `rootless:${++rootlessProtectionHitSeq}`
                    }|${cause.killerId ?? ''}`;
                    // Redirect each protector's chunk BEFORE the victim's own HP is touched.
                    protectors.forEach((p, i) => {
                        const chunk = cascade.chunks[i];
                        if (!chunk || chunk.total <= 0) return;
                        // LOG-ONLY: the protector's own incoming factor its chunk was priced with.
                        // The chunk's sub-hits carry no `redirectBasis`, so this is its only row.
                        if (basis) {
                            bus.emit({
                                type: 'hit-incoming-factor',
                                ...(cause.killerId !== undefined
                                    ? { attackerId: cause.killerId }
                                    : {}),
                                victimId: p.actor.id,
                                round: currentRound,
                                factor: protectorFactors[i],
                                floor: incomingFactorFloor(
                                    hitReductionFor(cause.killerId ?? '', p.actor.id, basis.didCrit)
                                        .parts
                                ),
                                block: 'none',
                            });
                        }
                        // Apply as `stacks` equal sub-hits (matches the in-game per-stack procs).
                        // A protector that converts its share into a DoT still gains ONE DoT for
                        // the whole hit — `protectionHitKey` coalesces the sub-hits.
                        // `sink` serves both sides (ids are globally unique), so no
                        // per-side selection is needed here.
                        //
                        // `perStackIntake[s]` is sub-hit s's OWN booked intake. Collected rather
                        // than only summed because the log emits ONE row per sub-hit (the player
                        // sees N separate procs in-game — "4643 ×3" is three rows, not one).
                        // Collected DURING the loop but emitted AFTER it, so the sub-hit rows sit
                        // after everything the sub-hits themselves raise (hp-changed,
                        // shield-destroyed, ship-destroyed, a deferred DoT application).
                        let intakeTotal = 0;
                        const perStackIntake: number[] = [];
                        // The protector's HP right after each sub-hit: its own `hp-changed` events
                        // all precede the rows, so a row cannot pair with one afterwards.
                        const perStackHpPct: (number | undefined)[] = [];
                        for (let s = 0; s < chunk.stacks; s++) {
                            const outcome = applyVictimDamage(chunk.perStack, p.actor, sink, {
                                killerId: cause.killerId,
                                byDirectDamage: true,
                                isProtectionTransfer: true,
                                protectionHitKey,
                                // The protector is not directly damaged by its share (R139), so
                                // the chunk is no primary-target hit on it and never reflects.
                                isPrimaryTarget: false,
                                shieldPenetrationPct: 0,
                                bombPortion: 0,
                                // #358 ADDENDUM 2: the P-space inflow this chunk was cut from,
                                // BEFORE the protector's own `mit` — read off the cascade, not
                                // recovered by dividing `perStack`.
                                preMitigationDamage: chunk.perStackPreMitigation,
                            });
                            intakeTotal += outcome.incomingBooked;
                            perStackIntake.push(outcome.incomingBooked);
                            const protectorMaxHp = maxHpOf(p.actor.id);
                            perStackHpPct.push(
                                p.actor.currentHp <= 0
                                    ? 0
                                    : protectorMaxHp > 0
                                      ? (100 * p.actor.currentHp) / protectorMaxHp
                                      : undefined
                            );
                        }
                        // We sum the intake the funnel RECORDED per sub-hit (`incomingBooked`) rather
                        // than `chunk.total − transformedToDot` — that subtraction wrongly counts a
                        // portion blocked by the protector's own incoming-block ability as damage
                        // taken, when in fact it was neither taken nor transformed. Meatshield's
                        // DoT-transform passive DEFERS the transformed portion to a self-DoT ticked
                        // over the next N rounds (the generic-DoT path books its own
                        // roundPerTargetDamage + .incoming per tick); only the remainder is
                        // credited/logged this round. For a protector without a block/transform
                        // ability, `incomingBooked === chunk.perStack` for every sub-hit, so
                        // `intakeTotal === chunk.total`.
                        //
                        // Was `immediateDamage`, which agrees on both of those but ALSO zeroes a
                        // Barrier-nullified chunk — dropping it from both display channels while the
                        // protector's `barrierAbsorbed` card still showed it, and suppressing the
                        // emission below so nothing in the log explained where that absorption came
                        // from. `.incoming` keeps a barriered amount (netted out downstream against
                        // `barrierAbsorbed`), which is what a DIRECTLY barriered hit books, so this
                        // now matches it.
                        //
                        // In the fully-transformed case a sub-epsilon float sliver can leave
                        // `intakeTotal` at ±~1e-10; the 1e-9 threshold suppresses that phantom
                        // near-zero emission (a real chunk is always >> 1e-9, so this never affects a
                        // genuine remainder).
                        //
                        // The 1e-9 threshold is applied TWICE, deliberately, and the two guards
                        // answer different questions:
                        //   • The OUTER guard (`intakeTotal > 1e-9`) gates the two
                        //     NUMERIC channels — `roundPerTargetDamage` and `creditDealt` — on the
                        //     chunk's TOTAL, so the per-row split never changes those totals. It
                        //     also gates the whole emission block, which is what keeps a fully
                        //     DoT-transformed chunk at ZERO rows.
                        //   • The INNER guard (per row, below) suppresses an individual phantom
                        //     sub-hit. Needed now that rows are per sub-hit: a chunk whose total is
                        //     real but whose s-th sub-hit booked nothing (fully blocked/transformed
                        //     at that sub-hit) would otherwise print a ~0 row that describes no
                        //     damage. It cannot move a numeric total — the totals are summed above
                        //     from every sub-hit, ungated.
                        if (intakeTotal > 1e-9) {
                            protectionRedirected += intakeTotal;
                            roundPerTargetDamage.set(
                                p.actor.id,
                                (roundPerTargetDamage.get(p.actor.id) ?? 0) + intakeTotal
                            );
                            // This redirected chunk's real source-attacker is the
                            // ORIGINAL hit's killer (cause.killerId), not the protector — the log
                            // sourceId below (victim.id, the protecting wearer) is a DIFFERENT,
                            // reactive-log-only concept (see the audit note §1 row 1). killerId is
                            // absent when the redirected hit originated from a DoT-tick batch (no
                            // single attacker) — nothing to attribute there, so skip silently
                            // (the victim-keyed roundPerTargetDamage write above is unaffected).
                            if (cause.killerId) {
                                creditDealt(cause.killerId, p.actor.id, intakeTotal);
                            }
                            // One LOG-ONLY row per redirected SUB-HIT, each carrying that sub-hit's
                            // own booked intake, so the combat log reads the way the game does (an
                            // N-stack protector shows N procs). Purely a display split:
                            // `reactive-damage-performed` has NO combat listener and feeds only
                            // buildCombatLog's `attack` entry — verified across every consumer
                            // (battleSimulator's LOG_EVENT_TYPES subscription, triggers.ts's
                            // reactive-stamping set, buildCombatLog's handler, and the audit
                            // fingerprint, which reduces entries to a de-duplicated SET of kinds).
                            //
                            // Routed through `emitConsequenceLog`, so on a deferred path the rows wait
                            // for the attack row they belong to and nest under it.
                            perStackIntake.forEach((perStack, stack) => {
                                if (perStack <= 1e-9) return;
                                const hpPct = perStackHpPct[stack];
                                emitConsequenceLog({
                                    type: 'reactive-damage-performed',
                                    sourceId: victim.id,
                                    targetId: p.actor.id,
                                    round: r,
                                    amount: perStack,
                                    protectionShare: true,
                                    ...(hpPct !== undefined ? { resultingHpPct: hpPct } : {}),
                                    reactive: true,
                                    duringTurnOf: actingActorId,
                                    triggerActorId: actingActorId,
                                });
                            });
                        }
                    });
                    // Lionheart R4: a consumable protector loses ALL Protection after it
                    // redirects a hit. The cascade was precomputed from pre-hit stacks, so THIS
                    // hit already redirected fully; clearing now only affects later hits this
                    // round. `removeSelfBuffByName` zeroes the accumulating stacks (Overload
                    // precedent) → his next round-start grant re-adds them, capped at 10.
                    // Gate on the protector's OWN chunk having actually redirected something —
                    // a faster protector upstream in the cascade can absorb the hit fully,
                    // leaving THIS protector's chunk at 0 even though it holds Protection stacks;
                    // the kit text ("after taking damage redirected through Protection") only
                    // fires the clear when a redirected chunk was actually taken.
                    protectors.forEach((p, i) => {
                        const chunk = cascade.chunks[i];
                        if (!chunk || chunk.total <= 0) return;
                        if (clearProtectionOnRedirectIds.has(p.actor.id)) {
                            statusEngine.removeSelfBuffByName(p.actor.id, 'Protection');
                        }
                    });
                    // The victim now only takes the non-transferred remainder.
                    damage = cascade.targetRemainder;
                    // Same retention fraction on the raw axis — read off the cascade rather than
                    // derived by dividing `targetRemainder` by the pre-cascade `damage`.
                    damageRaw = damageRaw * cascade.targetRetainedFraction;
                }
            }
            // A hit on a damage-immune unit is not intake: nothing arrives, so it books on no
            // incoming or Barrier-absorbed channel (a report would read it as a Barrier absorb).
            if (!damageImmuneHit) {
                sink.addIncoming(damage, victim.id);
                sink.addIncomingRaw(damageRaw, victim.id);
            }
            // The intake just recorded — post incoming-block, post Protection redirect. Returned as
            // `incomingBooked` (minus any transform reversal below) so every caller that books a
            // per-victim display amount can book the number the funnel actually recorded instead of
            // re-deriving it from the hit it passed in. Captured HERE rather than read back off the
            // sink because the sink is write-only from this side and a nested apply (a redirected
            // Protection chunk, whose recipient is a DIFFERENT actor) may have written to it
            // already.
            const incomingRecorded = damageImmuneHit ? 0 : damage;
            // Amount of THIS hit converted into a DoT (Voron/Orel). Reported in the returned
            // outcome so the caller excludes it from the per-victim damage-taken credit.
            let transformedToDot = 0;
            // Voron/Orel — "when directly damaged, transforms the damage into a Damage over
            // Time effect lasting N turns". DIRECT INTAKE ONLY (byDirectDamage) — a DoT tick never
            // re-transforms (no recursive conversion). Never fires when Barrier is already
            // nullifying the hit — same precedence the incoming-block step above enforces via its
            // own `!carriesBarrier` guard (Barrier sits strictly in front of every other incoming-
            // effect mechanism; a Barrier-immune hit deals no real damage, so there is nothing to
            // convert). On a match, the FULL post-block direct amount is REPLACED — never drains
            // shield/HP this turn — by a generic self-DoT of `damage / turns` per round for
            // `turns` rounds, credited to the victim itself (sourceId: victim.id, ticked by the
            // existing generic-DoT path both turn-start tick sites already read). Fully inert (no
            // lookup beyond the empty-array default) for every actor without a
            // 'transform-incoming-to-dot' ability.
            // `bombPortion === 0` (OWNER RULING): "transforms the damage received" on Voron/Orel is
            // specifically DIRECT damage. Bomb detonation damage and bomb-splash damage are
            // DETONATION damage, so neither transforms — a burst and a splash both arrive stamped
            // `byDirectDamage: true` with their whole amount in `bombPortion` (the burst sites'
            // `bombPortion: damage`, the splash site's `bombPortion: splash`), and this clause is
            // what excludes them. Same definition of a direct hit the rest of this funnel uses
            // (`byDirectDamage === true && bombPortion === 0` — the threshold-shield check's
            // `isDirect`, Exposed's consumption guard, and the Hit Mitigation / Shield Converter
            // steps below), which is what now makes this step and its one-shot siblings AGREE about
            // a burst instead of disagreeing.
            //
            // MIXED DIRECT + BOMB HIT: a single apply can carry `byDirectDamage: true` with
            // `0 < bombPortion < damage` (a cast that lands a direct hit AND detonates in the same
            // apply). `bombPortion === 0` is false there, so the whole mixed hit lands untransformed
            // rather than transforming just its direct slice — the same deliberate, conservative
            // consequence of reusing the funnel's `isDirect` definition that the Hit Mitigation step
            // documents, and consistent with it by construction.
            if (
                cause?.byDirectDamage &&
                (cause.bombPortion ?? 0) === 0 &&
                !carriesBarrier &&
                damage > 0
            ) {
                const attackerId = cause?.killerId ?? '';
                const transformAbilities = incomingAbilitiesOf(victim.id).filter(
                    (a) => a.config.type === 'transform-incoming-to-dot'
                );
                if (transformAbilities.length > 0) {
                    const hitCtx: IncomingHitContext = {
                        // didCrit is irrelevant to both Voron ('always') and Orel
                        // ('attacker-taunted-or-provoke') — no crit-gated transform exists in the
                        // corpus, so this mirrors the block step's own unconditioned `false`.
                        didCrit: false,
                        attackerStealthed: isStealthed(attackerId),
                        victimStealthed: isStealthed(victim.id),
                        victimTurnBlocked: isTurnBlocked(victim.id),
                        hitIndexThisRound: 0, // unused by this condition family
                        attackerHasDot: attackerHasDot(attackerId),
                        victimHasBarrierRecharging: hasBarrierRecharging(victim.id),
                        victimHasShield: hasShield(victim.id),
                        selfHpPct: selfHpPctOf(victim.id),
                        attackerTauntedOrProvoked: attackerTauntedOrProvoked(attackerId),
                        // Meatshield: this hit is a Protection-redirected chunk when the caller
                        // stamped isProtectionTransfer (the per-protector applyVictimDamage below).
                        viaProtectionRedirect: cause?.isProtectionTransfer ?? false,
                    };
                    const transform = transformAbilities.find(
                        (a) =>
                            a.config.type === 'transform-incoming-to-dot' &&
                            conditionMet(a.config.condition, hitCtx)
                    );
                    if (transform && transform.config.type === 'transform-incoming-to-dot') {
                        // The direct hit is REPLACED by the DoT — no shield/HP drain this turn.
                        // convertHitToSelfDot owns the deferral accounting the Hit Mitigation step
                        // below shares; keeping it in one place is what stops the two from drifting.
                        transformedToDot = convertHitToSelfDot(
                            victim,
                            sink,
                            damage,
                            transform.config.turns,
                            statusEngine.nextAppliedSeq,
                            attackerId,
                            cause?.isProtectionTransfer && cause.protectionHitKey
                                ? {
                                      key: `${cause.protectionHitKey}|${victim.id}`,
                                      entries: protectionDotByHit,
                                  }
                                : undefined
                        );
                        // Only zero `damage` on a REAL conversion (see convertHitToSelfDot's
                        // CALLER CONTRACT). `turns` is parser-derived; `detectTransformToDot`
                        // already rejects a non-positive parse so no real ability reaches here
                        // with turns <= 0, but if one ever did, the helper's own guard returns 0
                        // and the hit must fall through to resolve normally rather than vanish.
                        if (transformedToDot > 0) {
                            damage = 0;
                        }
                    }
                }
            }
            // Hit Mitigation ("Blocks the next direct hit, transforming the damage receieved into
            // dot dealt over 3 rounds.", Oleander → all allies) — a NAME-KEYED one-shot sibling of
            // the ability-based transform above. Name-keyed rather than a `parsedEffects` channel
            // because a one-shot block has no honest standing value; see hitMitigation.ts.
            //
            // It repeats the transform step's own three guards for the same reasons:
            //  - `byDirectDamage`: the text says "direct hit", and a DoT tick must never be
            //    re-converted into another DoT (no recursive conversion).
            //  - `!carriesBarrier`: Barrier sits strictly in front of every other incoming-effect
            //    mechanism — a nullified hit deals no real damage, so there is nothing to block and
            //    spending the status on it would waste it.
            //  - `damage > 0`: nothing to convert, so nothing to consume.
            // Plus two of its own, both there because the status is a CONSUMABLE and the sibling
            // step is a free standing passive:
            //  - `bombPortion === 0`: "direct hit" means what the rest of this funnel means by it —
            //    `byDirectDamage === true && bombPortion === 0` (the threshold-shield check's
            //    `isDirect`, and Exposed's own consumption guard). A pure detonation reaches here
            //    stamped `byDirectDamage: true` with the whole amount in `bombPortion`, and burning
            //    a one-shot block on a bomb burst would leave the next real hit unblocked.
            //  - `transformedToDot === 0`: if the Voron/Orel transform already fired it consumed
            //    this hit, and a hit can only be blocked once — the status must survive for a later
            //    one.
            // Together these enforce the Exposed invariant: consume ONLY on a hit that actually
            // READ the block.
            //
            // Owner ruling (#355): Voron/Orel transform DIRECT damage only, and a bomb burst /
            // bomb splash is DETONATION damage, so the standing sibling above carries this same
            // `bombPortion === 0` clause and the two steps agree about a bomb burst. The
            // reason each one carries it differs — here it is "never SPEND a one-shot on a
            // hit that did not read it", there it is the magnitude rule — so neither clause should
            // be removed on the strength of the other.
            //
            // MIXED DIRECT + BOMB HIT: a single apply can carry `byDirectDamage: true` with
            // `0 < bombPortion < damage` — a cast that both lands a direct hit and detonates a bomb
            // in the same apply. No caller builds one: a positional cast lands its detonation as
            // its own per-victim apply.
            // `bombPortion === 0` is false for this case, so this guard skips entirely: the block is
            // NOT consumed (correct — reading `damage` here would spend it on a hit this funnel does
            // not treat as purely direct) but it also does NOT blunt the direct slice — the full
            // mixed `damage` (direct + bomb) lands for real. This is a deliberate, conservative
            // consequence of reusing the funnel's own `isDirect` definition rather than attempting to
            // block just the direct fraction of a mixed hit, and it is consistent with the
            // "consume only on a hit that actually READ the block" invariant above.
            //
            // Deliberately NOT excluded, unlike Exposed's consumption guard further down this
            // funnel, which drops reflected / countered / Protection-transferred hits explicitly:
            // those three genuinely DO read this block. They are real incoming direct damage on this
            // victim and the text is "blocks the next direct hit", so a reflect bouncing back onto
            // the wearer, a counterattack, or a redirected Protection chunk all deserve to be
            // blocked. Exposed excludes them for a reason that does not apply here — none of the
            // three folds the per-victim INCOMING-AMPLIFICATION channel Exposed rides, so spending
            // Exposed on one would charge for an amplification it never received. The difference
            // between the two guards is therefore intentional, not an omission.
            //
            // Hoisted here (single call, shared with the Barrier/Lifeline code below — MINOR 3 of
            // the Shield Converter review): both the Shield Converter branch's cap and the
            // post-transform `maxHp` used further down need the SAME value, and this is the
            // earliest point in the funnel where it is needed.
            const maxHp = maxHpOf(victim.id);
            // Set only when the Shield Converter branch below actually fires — the PRE-deposit
            // pool, so the returned `shieldBefore` (shieldWasHit detection) reflects
            // the state this hit FOUND, not what its own nullify-and-deposit just grew (IMPORTANT 1
            // of the Shield Converter review). `undefined` for every other hit, meaning "no override
            // — use the real `shieldBefore` captured below".
            let shieldPoolBeforeConversion: number | undefined;
            if (
                cause?.byDirectDamage === true &&
                (cause.bombPortion ?? 0) === 0 &&
                !carriesBarrier &&
                damage > 0 &&
                transformedToDot === 0 &&
                holdsHitMitigation(statusEngine, victim.id)
            ) {
                // Identical deferral accounting to the ability transform above, by construction —
                // see convertHitToSelfDot.
                transformedToDot = convertHitToSelfDot(
                    victim,
                    sink,
                    damage,
                    HIT_MITIGATION_DOT_ROUNDS,
                    statusEngine.nextAppliedSeq,
                    cause?.killerId
                );
                damage = 0;
                consumeHitMitigation(statusEngine, victim.id);
            } else if (
                cause?.byDirectDamage === true &&
                (cause.bombPortion ?? 0) === 0 &&
                !carriesBarrier &&
                damage > 0 &&
                transformedToDot === 0 &&
                holdsShieldConverter(statusEngine, victim.id)
            ) {
                // `Shield Converter` — nullify this direct hit and turn it into Shield.
                //
                // Chained as `else if` onto the Hit Mitigation step above, which is what makes the
                // ordering rule true: ONE HIT SPENDS EXACTLY ONE BLOCK. A victim holding both keeps
                // this one armed for the next hit. The guard is otherwise IDENTICAL to that step's,
                // deliberately - same definition of a direct hit (`byDirectDamage && bombPortion
                // === 0`), same Barrier exclusion, same already-transformed exclusion.
                //
                // ACCOUNTING: `.incoming` is NOT reversed. Hit Mitigation reverses via
                // addIncoming(-damage) only because its damage is DEFERRED and re-books on each DoT
                // tick; a converted hit re-books nowhere, so reversing here would erase the
                // attacker's damage-dealt credit for a hit that genuinely landed. This follows
                // Barrier instead (#293: "Barrier changes the EFFECT, not the accounting"), which
                // keeps the #293 identity holding by construction.
                const nullified = damage;
                const poolBeforeConversion = victim.shieldPool;
                shieldPoolBeforeConversion = poolBeforeConversion;
                // Never SHRINK the pool (MINOR 4 of the review): if a max-HP buff lapsed after an
                // earlier grant, `victim.shieldPool` can already sit above `maxHp` — the same
                // reachable state `grantShieldToTarget` documents. `Math.min(pool +
                // nullified, cap)` alone would clamp DOWN to `cap` in that state, destroying shield
                // the victim already held while still crediting the attacker in full via
                // `addConvertedToShield` below. `Math.max(before, …)` floors the result at the
                // pre-deposit pool so a converted hit can only grow the pool, matching Lifeline's
                // own guard.
                victim.shieldPool = Math.max(
                    poolBeforeConversion,
                    Math.min(poolBeforeConversion + nullified, maxHp)
                );
                // Book the FULL nullified amount regardless of clamping — this channel explains the
                // missing HP damage, not the shield delta (constraint carried over from #293).
                sink.addConvertedToShield(nullified, victim.id);
                damage = 0;
                consumeShieldConverter(statusEngine, victim.id);
                // Third shield source (IMPORTANT 2 of the review, a recurrence of the #277 defect
                // class): credit the REAL post-cap pool growth to the granted accumulator and emit
                // the LOG-ONLY twin, exactly like Lifeline's mid-hit grant below — otherwise
                // `RoundData.perActorShield[id].granted` under-reports, the log shows an unexplained
                // pool jump, and a later hit draining this pool fires `shield-destroyed`/
                // `shield-destroyed-log` reading as "a shield was destroyed that was never granted".
                // Attributed to the VICTIM ITSELF: the attacker did not grant this shield, the
                // victim's own status did — the same self-attribution `convertHitToSelfDot` uses for
                // its converted DoT (`sourceId: victim.id`).
                const grantedFromConversion = victim.shieldPool - poolBeforeConversion;
                if (grantedFromConversion > 0) {
                    perActorShieldGranted.set(
                        victim.id,
                        (perActorShieldGranted.get(victim.id) ?? 0) + grantedFromConversion
                    );
                    const shieldConverterGrantLogEv: CombatEvent = {
                        type: 'shield-applied-log',
                        victimId: victim.id,
                        amount: grantedFromConversion,
                        round: r,
                        reactive: true,
                        duringTurnOf: actingActorId,
                        triggerActorId: actingActorId,
                    };
                    emitConsequenceLog(shieldConverterGrantLogEv);
                }
            }
            // The post-block, non-transformed instant portion of this hit — captured HERE, right
            // after the transform step resolves (transform zeroes `damage` on a match) and BEFORE
            // any shield/HP drain below. For a normal hit (no block/transform/Barrier) this equals
            // the input `damage` argument byte-for-byte; the incoming-block step above is the only
            // thing that can have reduced it by this point. The Protection transfer block sums this
            // per protector sub-hit instead of `chunk.total − transformedToDot`, so a blocked
            // portion is correctly excluded from the instant-damage credit. The Barrier early-return
            // below overrides this to 0 (Barrier nullifies — nothing lands, instant or otherwise).
            const immediateDamage = damage;
            // Capture the pre-drain HP + the target's current effective max HP for the
            // tank-side hp-changed emission below. Read BEFORE the drain
            // so oldPct reflects the entering state and a Cheat-Death save's oldPct stays
            // the pre-hit value (not 1).
            const hpBefore = victim.currentHp;
            // `maxHp` is hoisted above the Hit Mitigation / Shield Converter chain (MINOR 3 of the
            // Shield Converter review) — no re-fetch needed here.
            // Barrier branch (carriesBarrier computed above the block step). HP does not move → the
            // emit below is a no-op crossing (oldPct === newPct), still fired once for emission
            // consistency. A Barrier nullifies the hit's effect but not its record: the victim's
            // .incoming is incremented and the blocked amount is tracked as .barrierAbsorbed (NOT
            // .shieldAbsorbed — Barrier never touches the shield). Damage immunity is different:
            // nothing is booked at all (`incomingRecorded` is 0, no barrierAbsorbed).
            if (carriesBarrier) {
                if (!damageImmuneHit) sink.addBarrierAbsorbed(damage, victim.id);
                // Hit-counted Barrier: this absorb spends one charge. "for 1 hit" means a DIRECT
                // hit, and the guard spells that out exactly as the funnel's other two consumables
                // do (Hit Mitigation, Shield Converter):
                //  - `byDirectDamage`: a DoT tick is not a hit.
                //  - `bombPortion === 0`: a pure detonation arrives stamped `byDirectDamage: true`
                //    with the whole amount in `bombPortion`, and bomb-death-splash loops once PER
                //    BOMB — burning charges on a burst would leave the next real hit unblocked.
                //    A MIXED direct+bomb apply (0 < bombPortion < damage) also skips: it is not a
                //    hit by this funnel's own definition, so it must not spend either.
                //  - `damage > 0`: a zero-amount intake read nothing, so there is nothing to spend
                //    the charge on.
                // Every case still gets FULL immunity — the guard only decides whether the charge
                // is spent. No-op (returns false) for a turn-duration Barrier.
                if (
                    !damageImmuneHit &&
                    cause?.byDirectDamage === true &&
                    (cause.bombPortion ?? 0) === 0 &&
                    damage > 0
                ) {
                    for (const name of BARRIER_BUFFS) {
                        // True ONLY when the last charge went and the status was removed — the
                        // turn-expiry path (decrementPlayer/decrementEnemy) emits the
                        // same event with the same fields, so a hit-consumed Barrier disappears
                        // from the combat log and the round status panel the same way a
                        // turn-expired one does instead of vanishing silently.
                        if (statusEngine.consumeStatusHit(victim.id, name))
                            bus.emit({
                                type: 'buff-expired',
                                actorId: victim.id,
                                round: r,
                                buffName: name,
                            });
                    }
                }
                if (victim.currentHp > 0 && maxHp > 0) {
                    bus.emit({
                        type: 'hp-changed',
                        targetId: victim.id,
                        round: r,
                        oldPct: (100 * hpBefore) / maxHp,
                        newPct: (100 * victim.currentHp) / maxHp,
                    });
                }
                return {
                    shieldBefore: victim.shieldPool,
                    hpDamage: 0,
                    shieldAbsorbed: 0,
                    barriered: true,
                    ...(damageImmuneHit ? { damageImmune: true } : {}),
                    converted: false,
                    // A Barrier hit is recorded: `.incoming` holds the amount and an equal
                    // `.barrierAbsorbed` nets it back out, so `incomingRecorded` is the amount and
                    // the display channels book it. A damage-immune hit records nothing:
                    // `incomingRecorded` is 0, so nothing is booked. `immediateDamage` is 0 either way.
                    incomingBooked: incomingRecorded,
                    // Provably always 0 here: this branch is `carriesBarrier === true`, but the
                    // cascade that populates `protectionRedirected` is gated on
                    // `!carriesBarrier` and sits upstream of this return, so it never ran. Kept
                    // for shape uniformity with the main `VictimDamageOutcome` return below, not
                    // because this case can populate it.
                    ...(protectionRedirected > 0 ? { protectionRedirected } : {}),
                };
            }
            const shieldBefore = victim.shieldPool;
            // Lifeline (incoming-shield-grant): a PRE-hit threshold shield. When a PURE direct hit
            // (no DoT, no bomb portion) would cross this victim's HP below the configured % of max HP,
            // grant flat + %-of-attack to the pool BEFORE absorbing, so the rest of THIS hit drains
            // shield→HP per the H1 pen rules (the unit can still die). Once per battle. Fully inert
            // (no provisional absorb, no helper call) when the victim carries no such ability.
            const thresholdShieldAbilities = incomingAbilitiesOf(victim.id).filter(
                (a) => a.config.type === 'incoming-shield-grant'
            );
            if (thresholdShieldAbilities.length > 0) {
                // Provisional absorb against the CURRENT pool → the HP damage the hit would deal pre-Lifeline.
                const provisional = shieldAbsorb({
                    damage,
                    shieldPool: victim.shieldPool,
                    isDot: cause?.byDirectDamage === false,
                    penPct: cause?.shieldPenetrationPct ?? 0,
                    bombPortion: cause?.bombPortion ?? 0,
                });
                const grant = thresholdShieldForHit({
                    abilities: thresholdShieldAbilities,
                    currentHp: victim.currentHp,
                    maxHp,
                    provisionalHpDamage: provisional.hpDamage,
                    effectiveAttack: liveAttackOf(victim),
                    isDirect: cause?.byDirectDamage === true && (cause?.bombPortion ?? 0) === 0,
                    alreadyFired: (abilityId) =>
                        thresholdShieldFired.has(`${victim.id}:${abilityId}`),
                });
                if (grant) {
                    // Only ever ADD shield — never shrink a pre-hit pool that already
                    // sits above the current effective max HP (e.g. an HP-down debuff
                    // lowered maxHp after the pool was granted). Clamping the sum alone
                    // would make `granted` negative and could turn a survivable hit lethal.
                    const newPool =
                        shieldBefore >= maxHp
                            ? shieldBefore
                            : Math.min(maxHp, shieldBefore + grant.grant);
                    const granted = Math.max(0, newPool - shieldBefore);
                    victim.shieldPool = newPool;
                    thresholdShieldFired.add(`${victim.id}:${grant.abilityId}`);
                    // Surface the real pool growth on the granted accumulator (StatCard).
                    perActorShieldGranted.set(
                        victim.id,
                        (perActorShieldGranted.get(victim.id) ?? 0) + granted
                    );
                    // LOG-ONLY twin (see the event's doc). A threshold shield — like the Shield
                    // Converter grant above — self-grants inside the damage funnel rather than in
                    // a cast or the reactive executor, so without this row the pool would grow
                    // with NO log line while the `shield-destroyed` emit just below still fired
                    // for it, reading as "a shield was destroyed that was never granted". NOT the
                    // real `shield-applied` (that would fire on-shield-applied listeners from a
                    // mid-hit grant).
                    // Buffered/inline on exactly the same condition as `shield-destroyed-log` so it
                    // nests under the triggering attack.
                    if (granted > 0) {
                        const grantLogEv: CombatEvent = {
                            type: 'shield-applied-log',
                            victimId: victim.id,
                            amount: granted,
                            round: r,
                            reactive: true,
                            duringTurnOf: actingActorId,
                            triggerActorId: actingActorId,
                        };
                        emitConsequenceLog(grantLogEv);
                    }
                }
            }
            // AEGIS: the pre-absorb pool for the shield-destroyed emit below — read
            // AFTER the Lifeline threshold-shield grant above (NOT the earlier `shieldBefore`,
            // which is deliberately the PRE-Lifeline value other callers rely on) so a shield
            // freshly granted mid-hit by Lifeline and immediately destroyed by the SAME hit still
            // counts as "destroyed" (it went 0 → grant → 0 within this one resolution).
            const shieldBeforeThisAbsorb = victim.shieldPool;
            const { absorbed, hpDamage } = shieldAbsorb({
                damage,
                shieldPool: victim.shieldPool,
                isDot: cause?.byDirectDamage === false,
                penPct: cause?.shieldPenetrationPct ?? 0,
                bombPortion: cause?.bombPortion ?? 0,
            });
            victim.shieldPool -= absorbed;
            sink.addShieldAbsorbed(absorbed, victim.id);
            // AEGIS: a DIRECT hit that fully depletes a non-empty shield pool. Excludes
            // DoT-tick batches (byDirectDamage:false) — a DoT zeroing a lingering shield is not a
            // "destruction" the game reacts to; a Barrier-blocked hit already returned above and
            // never reaches this line, so it can never false-positive here either.
            if (cause?.byDirectDamage && shieldBeforeThisAbsorb > 0 && victim.shieldPool === 0) {
                // Real event — INLINE for its combat listener (AEGIS on-ally-shield-destroyed),
                // so the listener fires at this point in the sequence; the LOG-ONLY twin below
                // carries the deferred nesting.
                bus.emit({ type: 'shield-destroyed', victimId: victim.id, round: r });
                const logEv: CombatEvent = {
                    type: 'shield-destroyed-log',
                    victimId: victim.id,
                    round: r,
                    reactive: true,
                    duringTurnOf: actingActorId,
                    triggerActorId: actingActorId,
                };
                emitConsequenceLog(logEv);
            }
            victim.currentHp = Math.max(0, victim.currentHp - hpDamage);
            // At the lethal moment: Cheat-Death intercept, else record the destroy. ONE shared
            // path (`resolveLethalHp`, lethalHp.ts) for the whole engine — the Reversed Repairs
            // reversal (#362) calls the SAME function rather than hand-copying this block, which
            // is the shape that produced the one-directional defects in #306. See lethalHp.ts for
            // the Cheat-Death detection/intercept rationale and the DoT-wipe rules.
            if (victim.currentHp <= 0) {
                // Captured BEFORE resolveLethalHp (which stamps destroyedRound): the destroyed
                // branch can RE-ENTER on a corpse hit, so this gate + the up-front bomb consume
                // make the splash fire once.
                const wasAliveBeforeThisCall = victim.destroyedRound === undefined;
                const outcome = resolveLethalHp(victim, {
                    round: r,
                    statusEngine,
                    cheatDeathConsumed,
                    cheatDeathConsumedRound,
                    bus,
                    emitConsequenceLog,
                    actingActorId,
                    killerId: cause?.killerId,
                    byDirectDamage: cause?.byDirectDamage,
                    byDetonation: (cause?.bombPortion ?? 0) > 0,
                    selfDestruct: cause?.bypassDamageImmunity === true,
                });
                if (outcome === 'destroyed') {
                    // Bomb-splash-on-death: a ship that dies with un-detonated bombs splashes a
                    // tier-scaled fraction (tier/4%: 100→25,200→50,300→75) of each bomb's damage to
                    // its LIVING same-side adjacent allies (positional only — victim.position gate
                    // enforces this; adjacentAllyIds has an all-allies fallback and does NOT
                    // self-gate, so the position check here is the sole non-positional guard).
                    // NO affinity (bombs aren't affinity-scaled). Bomb-like: full shield drain, no
                    // penetration (bombPortion = full). Credited to the bomb applier (sourceId).
                    // Chains: a splash that kills an adjacent bombed ally re-enters this same
                    // `outcome === 'destroyed'` arm for that ally, firing its splash — naturally finite
                    // (each ship dies once; bombs consumed up-front). Guarded against double-fire on a
                    // second hit to a corpse by (a) the wasAliveBeforeThisCall check and (b) consuming
                    // the bombs before splashing.
                    if (
                        wasAliveBeforeThisCall &&
                        victim.position !== undefined &&
                        victim.pendingBombs.length > 0
                    ) {
                        const bombs = victim.pendingBombs;
                        victim.pendingBombs = []; // consume up-front so a chain re-entry / corpse re-hit won't re-splash
                        const allyIds = bySide(
                            isEnemySide(victim.id) ? 'enemy' : 'player'
                        ).adjacentAllyIdsFor(victim.id);
                        for (const allyId of allyIds) {
                            const ally = allActorsById.get(allyId);
                            if (!ally || ally.destroyedRound !== undefined) continue;
                            for (const bomb of bombs) {
                                const splash = splashDamageForBomb(bomb, bomb.splashModifier);
                                if (splash <= 0) continue;
                                const splashIntake =
                                    splash * incomingDetonationReductionFor(ally.id, true);
                                const splashOutcome = applyVictimDamage(splashIntake, ally, sink, {
                                    killerId: bomb.sourceId,
                                    byDirectDamage: true,
                                    bombPortion: splashIntake, // full shield drain, no penetration
                                    shieldPenetrationPct: 0,
                                    preMitigationDamage: splash,
                                });
                                // perActorSplash stays the FULL splash — it reports what the dying
                                // bomb threw out, the splash counterpart of perActorReflected.
                                perActorSplash.set(
                                    ally.id,
                                    (perActorSplash.get(ally.id) ?? 0) + splash
                                );
                                // The display channels book the intake the funnel RECORDED, so a
                                // splash an ally's incoming-block shaved (or a Protection cascade
                                // diverted onward) is not counted where it never landed.
                                const splashBooked = splashOutcome.incomingBooked;
                                if (splashBooked > 1e-9) {
                                    roundPerTargetDamage.set(
                                        ally.id,
                                        (roundPerTargetDamage.get(ally.id) ?? 0) + splashBooked
                                    );
                                    // The bomb's original applier (sourceId), not the dying
                                    // bombed ship that splashed.
                                    creditDealt(bomb.sourceId, ally.id, splashBooked);
                                    emitConsequenceLog({
                                        type: 'bomb-splash-log',
                                        actorId: bomb.sourceId,
                                        victimId: ally.id,
                                        damage: splashBooked,
                                        round: r,
                                        reactive: true,
                                        duringTurnOf: actingActorId,
                                        triggerActorId: actingActorId,
                                    });
                                }
                            }
                        }
                    }
                }
            }
            // Tank-side hp-changed: ONCE per HP-intake event — this closure
            // is called per enemy hit on this victim AND per turn-start DoT batch, and
            // the emission covers both deliberately ("when HP drops below N%" includes DoT
            // damage in-game). Emitted after the Cheat-Death intercept (a 100→1-HP save
            // counts as a downward crossing — spec §5). Exact percentages, not integers.
            // A killed tank emits ship-destroyed above, never a posthumous crossing.
            if (victim.currentHp > 0 && maxHp > 0) {
                bus.emit({
                    type: 'hp-changed',
                    targetId: victim.id,
                    round: r,
                    oldPct: (100 * hpBefore) / maxHp,
                    newPct: (100 * victim.currentHp) / maxHp,
                });
            }
            // Record a direct hit for the not-hit-this-round gate. A hit = a direct
            // attack that landed damage on shield or HP (absorbed > 0 || hpDamage > 0). The
            // byDirectDamage guard excludes DoT-tick batches (they pass byDirectDamage:false);
            // fully-Barrier-blocked hits return earlier (barriered:true) and are not recorded.
            // TODO(verify): whether a fully-Barrier-blocked direct attack should count as a hit
            // for Alacrity is unconfirmed in-game; current default is "not a hit".
            // A Protection share taken for an ally is not direct damage to the protector (R139).
            if (
                cause?.byDirectDamage &&
                !cause.isProtectionTransfer &&
                (absorbed > 0 || hpDamage > 0)
            ) {
                hitThisRound.add(victim.id);
            }
            // Reflect (Nosorog, the Reflect gear set): thorns. When a reflector takes a DIRECT hit,
            // it reflects Σpct% of that hit AS THROWN (`cause.reflectBase`) back at the attacker.
            // The rule — which terms enter and which are ignored — lives in `damageReflection.ts`
            // (#678). Applied via a RECURSIVE applyVictimDamage with isReflected:true so it (a)
            // drains the attacker's shield→HP per the H1 rules, (b) runs its own death handling (a
            // reflected kill records the destroy + fires on-death FOR FREE — recordDestroyed
            // above), and (c) does NOT itself reflect (the isReflected guard below skips).
            //
            // Every bounce is direct damage on the attacker (R137, R196): it lands like a
            // counter through `landReactiveHit`, so the attacker's "when directly damaged"
            // reactions answer it (every counter included, R160), its Stasis drops, its
            // damage-taken shields fire, and the reflector's standing leech pays on it (R165,
            // R197). Each bounce is priced like a counter's hit on Protection, Exposed and the
            // reflector's defence and shield penetration (R162, R204); the Reflect gear set's
            // bounce works like a ship's reflect in every facet (R186). A reflector carrying both a
            // ship reflect and the Reflect gear set (`source: 'equipment'`) still lands two
            // separate bounces.
            //
            // GATE (owner rulings, #678): the hit must have landed. A hit the reflector's shield
            // soaks whole still reflects in full; a hit that does nothing reflects nothing —
            // fully blocked, fully redirected by Protection, or converted into a self-DoT or a
            // shield (each leaves `damage` at 0 by this point). A Barrier-nullified hit returns
            // before this block.
            // A partial block or a partial Protection redirect still reflects the whole thrown
            // hit: both are the reflector's side, which the rule ignores. A DoT tick
            // (byDirectDamage === false), a reflected application (no ping-pong) and a hit without
            // a `reflectBase` (bomb bursts) never reflect.
            //
            // KILLING-BLOW NOTE: no guard on victim.destroyedRound — if the hit that killed the
            // wearer also triggers reflection, the thorns still fire (hit landed before death).
            // The attacker.destroyedRound guard below prevents posthumous reflection TO an
            // already-dead attacker, but the WEARER dying on the same hit is intentional and
            // covered by test case (e).
            // A counter-attack or reactive damage proc reflects like any other direct hit (owner
            // ruling 36), subject to Nosorog's primary-target gate below. Loop-safe: the reflected
            // hit carries `isReflected` and never reflects, and a counter its `attacked` provokes
            // is aimed at a reflector whose primary-target allowance the provoking hit already
            // spent (R92), so the gate below stops a second reflect.
            const reflectBase = cause?.reflectBase ?? 0;
            if (
                !cause?.isReflected &&
                cause?.byDirectDamage !== false &&
                damage > 0 &&
                reflectBase > 0
            ) {
                // A requirePrimaryTarget reflect ability fires only on a primary-target hit
                // (`cause.isPrimaryTarget`, see its doc). Nosorog and the Reflect gear set both
                // carry `requirePrimaryTarget`; an ability without it reflects every direct hit.
                //
                // LATENT SAFETY: the `undefined → treated as primary` default is correct
                // ONLY because every real-roster AoE path today is POSITIONAL — applyPositionalDamage
                // threads isPrimary → applyIncomingToTarget/applyOutgoingToEnemy → isPrimaryTarget, so
                // a covered victim always gets an explicit `false`. The remaining undefined callers are
                // all inherently SINGLE-target (the legacy non-positional applyIncomingToTarget binds
                // one victim, which IS the primary). A FUTURE non-positional real-roster AoE path would
                // have to pass isPrimaryTarget explicitly, or a covered victim would wrongly reflect.
                //
                // Counters and procs pass the answer `aimReactiveHit` gave.
                const victimIncomingAbilities = incomingAbilitiesOf(victim.id);
                const reflectAbilities = victimIncomingAbilities.filter(
                    (a) =>
                        a.config.type === 'damage-reflection' &&
                        (!a.config.requirePrimaryTarget || cause?.isPrimaryTarget !== false)
                );
                // A held Reflect status (Reflect I/II/III — Nifo's charged grant) reflects only
                // as a primary target, per its own definition, and lands its own bounce.
                const statusReflectPct =
                    cause?.isPrimaryTarget !== false
                        ? heldReflectPct(statusEngine, selfBuffLookup, victim.id)
                        : 0;
                if (reflectAbilities.length > 0 || statusReflectPct > 0) {
                    const reflectPctOf = (fromEquipment: boolean): number =>
                        reflectAbilities.reduce(
                            (sum, a) =>
                                sum +
                                (a.config.type === 'damage-reflection' &&
                                (a.source === 'equipment') === fromEquipment
                                    ? a.config.pct
                                    : 0),
                            0
                        );
                    // Each reflect source bounces its own share off the same hit, in this order: the
                    // ship's own reflect, the Reflect gear set, then a held Reflect status.
                    const shares = [
                        reflectPctOf(false),
                        reflectPctOf(true),
                        statusReflectPct,
                    ].filter((reflectPct) => reflectPct > 0);
                    // "When an ally reflects damage increase that damage by N%" (Nifo): every
                    // amplifier fanned onto the reflector's list scales each of its bounces.
                    const reflectAmplificationPct = victimIncomingAbilities.reduce(
                        (sum, a) =>
                            sum + (a.config.type === 'reflect-amplification' ? a.config.pct : 0),
                        0
                    );
                    const attacker = allActorsById.get(cause?.killerId ?? '');
                    // Skip a missing attacker, self-damage (victim === attacker), and an
                    // already-destroyed attacker (no posthumous reflection).
                    if (
                        attacker &&
                        attacker.id !== victim.id &&
                        attacker.destroyedRound === undefined
                    ) {
                        // The REFLECTOR's Out. Damage sum and its squad-leader outgoing factor
                        // scale every share (#678).
                        const reflectorOutgoing = effectiveOutgoingStatsOf(
                            statusEngine,
                            selfBuffLookup,
                            victim,
                            liveSeparateOutgoingModifiers(victim.id),
                            liveStandingAttackModifiers(victim.id)
                        );
                        const reflectorOutgoingPct = reflectorOutgoing.outgoingDamageBuffPct;
                        const reflectorOutgoingSeparateFactor =
                            reflectorOutgoing.outgoingSeparateFactor;
                        for (const reflectPct of shares) {
                            // The ship's share can destroy the attacker before the set's lands.
                            if (attacker.destroyedRound !== undefined) break;
                            // Every bounce reads the attacker's buffs and debuffs through the
                            // counter's own profile (R176, R204): its defence with Defense Up/Down,
                            // and the incoming-damage status channel — Inc. Damage Up/Down and
                            // Exposed, which the funnel then spends. Read per share, so a share
                            // sees the Exposed stack the share before it spent. The reflector's
                            // outgoing defence penetration applies as a counter's does (R179).
                            const directInputs = reactiveHitInputs(victim, attacker);
                            const directProfile = directInputs.profile;
                            // The reflector is the bounce's source and the attacker its recipient,
                            // so the matchup resolves reflector→attacker with both Affinity
                            // Overrides exactly as on a counter (R205): the reflector's Offensive
                            // and the attacker's Defensive, in `affinityModifiersWithOverrides`'
                            // precedence.
                            const affinityDamageModifier = affinityModifiersWithOverrides(
                                victim.affinity ?? 'antimatter',
                                directProfile.affinity,
                                {
                                    forceAdvantage: directInputs.forceAffinityAdvantage,
                                    forceDisadvantage: directProfile.forceAffinityDisadvantage,
                                }
                            ).damageModifier;
                            const shareDefenceReductionPct = victimDefenceReductionPct(
                                directProfile,
                                directInputs.ownerOutgoing.defensePenetration
                            );
                            // ONE evaluation, both axes (#358): `reflectedDamageParts` returns the
                            // mitigated amount and its pre-defence twin from a single walk.
                            const bounce = reflectedDamageParts({
                                reflectPct,
                                reflectAmplificationPct,
                                reflectBase,
                                reflectorOutgoingPct,
                                reflectorOutgoingSeparateFactor,
                                affinityDamageModifier,
                                attackerDefenceReductionPct: shareDefenceReductionPct,
                                // The reflected hit's attacker is the reflector (`victim`, outer
                                // scope) and its victim is `attacker`. Read through the counter's
                                // own context, so a stealth-conditional reduction (Voidshade,
                                // Wusheng) applies.
                                reflectVictimReduction: hitReductionFor(
                                    victim.id,
                                    attacker.id,
                                    false
                                ).parts,
                                incomingDamageModifierPct: directProfile.incomingDamageModifierPct,
                                victimSideIncomingPct: directProfile.victimSideIncomingPct,
                            });
                            const reflected = bounce.damage;
                            const reflectedPreMit = bounce.preMitigation;
                            if (reflected > 0) {
                                // Aimed at the attacker like a counter (R137); the aim and the
                                // Stasis gate are read at impact, before the bounce lands.
                                const reflectAim = aimReactiveHit(attacker.id);
                                const reflectStasisAtImpact =
                                    attackBreaksStasis(victim) && isStasised(attacker.id);
                                // `sink` accumulates the attacker's incoming into the unified
                                // perActorIncoming/intakeFor map under its own id (ids are globally
                                // unique across sides — no per-side selection needed).
                                const reflectOutcome = applyVictimDamage(
                                    reflected,
                                    attacker,
                                    sink,
                                    {
                                        killerId: victim.id,
                                        byDirectDamage: true,
                                        isReflected: true,
                                        // Redirected by the attacker's Protection, spends its
                                        // Titanite/Exposed and uses the reflector's shield
                                        // penetration (R162, R204).
                                        redirectBasis: {
                                            defenceMitigation: 1 - shareDefenceReductionPct / 100,
                                            incomingFactor: bounce.incomingFactor,
                                            didCrit: false,
                                        },
                                        shieldPenetrationPct: attackerShieldPenOf(victim.id),
                                        bombPortion: 0,
                                        // #358 ADDENDUM 2: the same reflected hit without the
                                        // reflect victim's (the original attacker's) defence term.
                                        preMitigationDamage: reflectedPreMit,
                                    }
                                );
                                perActorReflected.set(
                                    attacker.id,
                                    (perActorReflected.get(attacker.id) ?? 0) + reflected
                                );
                                // Surface the reflected hit as the attacker's per-victim incoming
                                // so it flows into RoundData.perTargetDamage → the attacker's
                                // damageTaken / hpPct (mirrors how a normal direct hit's emitHit
                                // accumulates). Without this, reflected damage would mutate the
                                // attacker's live HP but never appear on the reconstructed HP
                                // curve.
                                //
                                // Booked as the intake the funnel RECORDED (`incomingBooked`), not
                                // the bounce we computed. The recipient's own incoming-block can
                                // convert a bounce into a self-DoT (its Hit Mitigation one-shot or
                                // a Voron/Orel transform — a bounce-back DOES read both; see the
                                // Hit Mitigation guard's note), and that converted amount lands
                                // LATER as generic DoT ticks, each booking its own increment into
                                // these two maps. Booking the full bounce here as well would count
                                // it twice on both display channels (damageTaken, and the HP curve
                                // for any round that leaves no `perActorIncoming` bucket for this
                                // actor to prefer). A barriered bounce IS booked, exactly as a
                                // barriered direct hit is on the main path.
                                const reflectBooked = reflectOutcome.incomingBooked;
                                if (reflectBooked > 1e-9) {
                                    roundPerTargetDamage.set(
                                        attacker.id,
                                        (roundPerTargetDamage.get(attacker.id) ?? 0) + reflectBooked
                                    );
                                    // The reflecting WEARER (victim.id) is the source-attacker of
                                    // this bounce-back hit; `attacker` (the original attacker, now
                                    // the recipient) is the victim key — direction-inverted vs the
                                    // outer names. Must move in LOCKSTEP with the write above:
                                    // `perTargetDealt` is documented as a per-attacker mirror of
                                    // EVERY roundPerTargetDamage increment, and
                                    // `damageDealt`/`damageTaken` reconcile by construction. (A
                                    // converted bounce is credited to the recipient itself —
                                    // `convertHitToSelfDot` stamps the self-DoT
                                    // `sourceId: victim.id` — so the reflector rightly loses the
                                    // credit.)
                                    creditDealt(victim.id, attacker.id, reflectBooked);
                                }
                                // Log-only reflect surface (see the deferReflectLogs doc above
                                // applyVictimDamage). On the deferred (positional) path we BUFFER
                                // the row and flush it after emitDeferredAbilityPerformed creates
                                // the attack entry, so it nests under the attack (not a preceding
                                // charge/buff entry). Off the deferred path the attacker's
                                // ability-performed already exists → emit inline. Stamp
                                // duringTurnOf with the acting attacker either way; didCrit omitted
                                // (reflects don't crit).
                                const reflectRow = loggedHitFigures(reflectOutcome);
                                if (deferReflectLogs) {
                                    pendingReflectLogs.push({
                                        sourceId: victim.id,
                                        targetId: attacker.id,
                                        ...reflectRow,
                                        subAttack: currentSubAttackIndex,
                                    });
                                } else {
                                    bus.emit({
                                        type: 'reactive-damage-performed',
                                        sourceId: victim.id,
                                        targetId: attacker.id,
                                        round: r,
                                        ...reflectRow,
                                        reactive: true,
                                        duringTurnOf: actingActorId,
                                        triggerActorId: actingActorId,
                                    });
                                }
                                landReactiveHit(
                                    victim,
                                    attacker,
                                    reflected,
                                    false,
                                    reflectOutcome,
                                    reflectStasisAtImpact,
                                    false,
                                    reflectAim,
                                    true
                                );
                                // Damage the reflector dealt, so his standing leech pays on it
                                // like a counter's (R165, R197).
                                payReactiveHitLeech(victim, reflectOutcome);
                            }
                        }
                    }
                }
            }
            // ONE stack of 'Exposed' is consumed by the hit it amplified ("removed after taking
            // direct damage"). A hit reads ALL of the victim's stacks (+100% each) and spends
            // exactly one, so Amartya's 2 stacks amplify two consecutive hits — +200%, then +100%
            // (owner ruling, 2026-08-10). WHICH hits spend is unchanged by that ruling: the guard
            // below is untouched and still governs.
            // Placed at the funnel's landing exit so BOTH directions consume identically — and AFTER
            // the caller computed this hit's damage off the amplified modifier, so the hit that pays
            // for the status is the one that benefits from it.
            //
            // The governing rule: consume ONLY on a hit that actually read the amplification.
            // These hits READ the victim's incoming-damage status channel (Exposed included), so
            // they spend here:
            //  - a cast hit, through `defenseProfileOf` (`victimDefenseProfileOf`);
            //  - a counter-attack or reactive damage proc, through `reactiveHitInputs`' profile;
            //  - every reflect bounce (`cause.isReflected`) — a ship's and the Reflect gear set's
            //    (R162, R204) — through that same profile (R176).
            // These do NOT read it, so they must not spend (PR #289):
            //  - DoT-tick batches and bomb/detonation portions (`byDirectDamage: false` / a
            //    non-zero `bombPortion`);
            //  - a Protection transfer (`isProtectionTransfer`) — the redirected chunk comes off
            //    the ORIGINAL victim's cascade;
            //  - a Bomb splash copy (`isSplashCopy`).
            // Same flags, same reasoning as the Protection-transfer eligibility guard above. The
            // Barrier branch already returned without reaching here.
            //
            // NOTHING LANDED AT THAT INSTANT is the single premise the final term encodes, and it
            // covers all three ways this funnel can cancel a hit (owner ruling, 2026-08-03; extended
            // to a third path in the Shield Converter review):
            //  - Barrier ANNIHILATES the hit — nothing lands, ever, so the amplification was never
            //    cashed (that path returns above and never reaches this guard);
            //  - a TRANSFORM (Voron/Orel's `transform-incoming-to-dot`, or the `Hit Mitigation`
            //    one-shot) replaces the hit with a DoT, so nothing lands at THIS instant either.
            //    `immediateDamage - transformedToDot` is therefore <= 0 and Exposed stays ARMED.
            //  - `Shield Converter` NULLIFIES the hit into a shield deposit — no DoT, no HP/shield
            //    drain, `damage` is zeroed before `immediateDamage` is captured, so
            //    `immediateDamage - transformedToDot` is 0 here too (`transformedToDot` itself stays
            //    0 — this path doesn't touch it). It follows the BARRIER reading, not the transform
            //    one: like Barrier, the amount never re-books anywhere later (no deferred DoT tick),
            //    so Exposed staying armed costs nothing and matches Barrier's "nothing lands, ever".
            // That is deliberately the SAME reading of `transformedToDot` as the `attacked`
            // suppression `directlyDamagesVictim` (positionalApply.ts) drives: a
            // fully converted hit is not a direct hit, so it neither signals "directly damaged" to
            // on-attacked reactives nor spends a status whose game text is "removed after taking
            // direct damage". The two readings must stay in step — revisit them in the same commit
            // or the tree ends up asserting both premises at once (it briefly did). A hit whose
            // whole amount an incoming-BLOCK erased is excluded by the same term: both parts are 0.
            //
            // ACCEPTED CONSEQUENCE of that ruling: amplification is folded UPSTREAM of this funnel
            // (`victimIncomingModifiers`), so the amount a transform converts already carries the
            // +100% while Exposed also survives for a later hit — banked twice. Deliberate and
            // accepted, not an oversight: making it once-only would mean converting the UNAMPLIFIED
            // amount, which contradicts what a deferral is. Do not "fix" it in this guard.
            //
            // If a secondary path ever starts reading `Exposed`, drop its flag from this guard in the
            // same commit — amplify and consume must stay in lockstep.
            if (
                cause?.byDirectDamage === true &&
                (cause.bombPortion ?? 0) === 0 &&
                !cause.isProtectionTransfer &&
                !cause.isSplashCopy &&
                immediateDamage - transformedToDot > 0
            ) {
                consumeExposed(statusEngine, victim.id);
                // Titanite Plating: "removes one stack after taking direct damage" — the same
                // landed-direct-hit predicate as Exposed.
                statusEngine.consumeSelfStatusStack(victim.id, TITANITE_PLATING);
            }
            return {
                // Report the PRE-deposit pool for a
                // converted hit, not the post-deposit `shieldBefore` captured above (which, for
                // this one hit, already includes the deposit) — otherwise shieldWasHit detection
                // reads a nullify-and-grow as "the shield absorbed part of this hit".
                shieldBefore: shieldPoolBeforeConversion ?? shieldBefore,
                hpDamage,
                shieldAbsorbed: absorbed,
                barriered: false,
                // Structurally excludes a converted hit from `shieldWasHit` detection at every
                // consumer site (see the field doc on VictimDamageOutcome.converted) — set whenever
                // the Shield Converter branch above actually fired this hit.
                converted: shieldPoolBeforeConversion !== undefined,
                transformedToDot,
                // A transform REVERSED the `.incoming` recorded above (convertHitToSelfDot), so the
                // net intake this application booked excludes it — the deferred amount is booked
                // later, per tick, by the DoT path.
                incomingBooked: incomingRecorded - transformedToDot,
                ...(protectionRedirected > 0 ? { protectionRedirected } : {}),
                ...(protectionSplit ? { protectionSplit } : {}),
                ...(fullyRedirected ? { fullyRedirected } : {}),
            };
        };
        // Legacy healing-mode player intake — a THIN wrapper over applyVictimDamage. The sink
        // accumulates the victim's incoming / shield-absorbed / barrier-absorbed into its per-actor
        // bucket (intakeFor). The heal target's death round is NOT tracked via the sink; it is
        // read back off `healTarget.destroyedRound` (stamped by recordDestroyed) at the
        // result site.
        // This single sink serves BOTH directions (player-victim and enemy-victim) —
        // ids are globally unique across sides, so one `intakeFor` map is safe for both.
        const sink: DamageAccountingSink = {
            addIncoming: (amount, victimId) => {
                intakeFor(victimId).incoming += amount;
            },
            addIncomingRaw: (amount, victimId) => {
                intakeFor(victimId).incomingRaw += amount;
            },
            addShieldAbsorbed: (amount, victimId) => {
                intakeFor(victimId).shieldAbsorbed += amount;
            },
            addBarrierAbsorbed: (amount, victimId) => {
                intakeFor(victimId).barrierAbsorbed += amount;
            },
            addConvertedToShield: (amount, victimId) => {
                intakeFor(victimId).convertedToShield += amount;
            },
        };
        // The self-destruct hit is the unit's removal, not damage taken: it books no intake.
        const selfDestructSink: DamageAccountingSink = {
            ...sink,
            addIncoming: () => {},
            addIncomingRaw: () => {},
        };
        // #355 B1: how much damage a detonation/burst apply actually DELIVERED, for the numeric
        // channels its caller books by hand (`roundPerTargetDamage`, `creditDealt`,
        // `perActorDetonation`, a standing `'detonation'` leech).
        //
        // WHY THE CALLERS CANNOT JUST BOOK THE AMOUNT THEY PASSED IN. A burst arrives at
        // `applyVictimDamage` stamped `byDirectDamage: true` with the whole amount in
        // `bombPortion`, and only the two CONSUMABLE steps (Hit Mitigation, Shield Converter) carry
        // a `bombPortion === 0` guard. The incoming-block step has no such guard, so it fires on a
        // burst and makes the funnel record something OTHER than what the caller passed in. A
        // Protection cascade never touches a burst (R181), so the redirected term below is 0 for
        // every burst today; it stays on the shared accessor so a caller cannot drift from the
        // funnel's own figures.
        //
        // The two terms, and why the split is not arbitrary:
        //  • `incomingBooked` — the victim's OWN booked intake, so a blocked or DoT-transformed
        //    slice drops out. A transform's deferred amount re-books later, per tick, on the DoT
        //    path; booking it here too would count it twice.
        //  • `protectionRedirected` — the slice a Protection cascade moved to protectors. It DID
        //    land, just on another row, and the cascade already books each protector's
        //    `roundPerTargetDamage` + `creditDealt` itself. So it belongs in the whole-attack totals
        //    (`perActorDetonation`, the leech basis: "% of damage dealt" counts a Protection
        //    redirect and does NOT count a DoT transform — locked rule) but NOT in the victim's own
        //    per-target rows, which is why those read `incomingBooked` alone.
        const detonationDelivered = (outcome: AppliedVictimDamage): number =>
            outcome.incomingBooked + (outcome.protectionRedirected ?? 0);
        // The effective shield penetration % of an attacker: its static ActorStats.shieldPenetration
        // base PLUS its live, per-fight `shieldPenBonusByActorId` bonus (Prophet — #591). Defaults
        // to 0 for an unknown id or an attacker that never set the stat and never gained a bonus.
        // The SOLE read site for an attacker's effective pen — every other `shieldPenetrationPct`
        // in this file is either an explicit intentional bypass (0) or already-resolved input
        // forwarded from here.
        const attackerShieldPenOf = (id?: string): number =>
            // eslint-disable-next-line no-restricted-syntax -- the static base shield penetration; the live Prophet bonus is added on the next line
            ((id ? allActorsById.get(id)?.stats.shieldPenetration : undefined) ?? 0) +
            (id ? (shieldPenBonusByActorId.get(id) ?? 0) : 0);
        const applyIncomingToTarget = (
            damage: number,
            victim: CombatActor = healTarget,
            // Defaults to the DIRECT-damage attribution (the acting actor landed this
            // hit). The DoT-tick batch caller overrides with { byDirectDamage: false } — a DoT
            // batch is an aggregate of multiple appliers with NO single killer.
            // Callers may also pass a `bombPortion` — the detonation slice of `damage`
            // that drains the shield in FULL (no penetration).
            cause: {
                killerId?: string;
                byDirectDamage?: boolean;
                bombPortion?: number;
                isReflected?: boolean;
                /** The victim-side factors already folded into `damage` for this victim,
                 *  supplied by the positional apply. See applyVictimDamage's
                 *  `cause.redirectBasis`. */
                redirectBasis?: RedirectBasis;
                /** #358 ADDENDUM 2/3 — see applyVictimDamage's `cause.preMitigationDamage`. */
                preMitigationDamage?: number;
                /** See applyVictimDamage's `cause.reflectBase`. */
                reflectBase?: number;
            } = {
                killerId: actingActorId,
                byDirectDamage: true,
            },
            // Forwarded to applyVictimDamage's cause.isPrimaryTarget (Nosorog's
            // reflect gate). Undefined ⟹ treated as primary, which is the behaviour for
            // every ability without requirePrimaryTarget.
            isPrimaryTarget?: boolean
        ): VictimDamageOutcome =>
            applyVictimDamage(damage, victim, sink, {
                ...cause,
                // Direct hits respect the ACTING attacker's shield penetration; DoT
                // batches (byDirectDamage:false) force pen 0 and bypass the shield entirely.
                shieldPenetrationPct:
                    cause.byDirectDamage === false
                        ? 0
                        : attackerShieldPenOf(cause.killerId ?? actingActorId),
                bombPortion: cause.bombPortion ?? 0,
                isPrimaryTarget,
            });
        // Player→enemy intake: the symmetric THIN wrapper over
        // applyVictimDamage for the direction where a PLAYER attacks an ENEMY victim. The enemy
        // victim runs the FULL HP/shield/Barrier/Cheat-Death/recordDestroyed path AND records
        // its incoming / shield-absorbed / barrier-absorbed into the same per-actor `intakeFor`
        // bucket `sink` uses — keyed by the ENEMY victim's id (ids are globally unique across
        // sides, so one map serves both directions). `applyOutgoingToEnemy` is only invoked on the
        // positional apply path (drivePositionalApply), so non-positional fixtures never add an
        // enemy key. The enemy victim is never the heal target, so no heal-target
        // death-round bookkeeping applies. The per-victim leech reads this surface.
        const applyOutgoingToEnemy = (
            damage: number,
            enemyVictim: CombatActor,
            // Forwarded to applyVictimDamage's cause.isPrimaryTarget (Nosorog's
            // reflect gate). Undefined ⟹ treated as primary.
            isPrimaryTarget?: boolean,
            // The victim-side factors already folded into `damage` for this victim, supplied by
            // the positional apply. See applyVictimDamage's `cause.redirectBasis`.
            redirectBasis?: RedirectBasis,
            /** #358 ADDENDUM 2/3 — the pre-REDUCTION twin of `damage` (pre-defence and pre every
             *  other victim-side reduction), supplied by the positional apply. See
             *  applyVictimDamage's `cause.preMitigationDamage`. */
            preMitigationDamage?: number,
            /** The hit as thrown — see applyVictimDamage's `cause.reflectBase`. */
            reflectBase?: number
        ): VictimDamageOutcome =>
            // A player→enemy hit is always DIRECT damage from the acting attacker.
            // Positional player→enemy hits are all-direct (no detonation slice here), so
            // they respect the acting attacker's shield penetration with bombPortion 0 (default).
            applyVictimDamage(damage, enemyVictim, sink, {
                killerId: actingActorId,
                byDirectDamage: true,
                shieldPenetrationPct: attackerShieldPenOf(actingActorId),
                isPrimaryTarget,
                redirectBasis,
                preMitigationDamage,
                reflectBase,
            });
        // TEST-ONLY: hand the genuine wrapper out once. `__testTapApplyOutgoingToEnemy` has no
        // production caller — only `applyOutgoingToEnemy.test.ts` and
        // `enemyDotFamilyCounts.integration.test.ts` set it. The closure is per-round-identical
        // in behaviour (only `r` differs), so capturing it on the first round it is built is
        // sufficient.
        input.__testTapApplyOutgoingToEnemy?.(applyOutgoingToEnemy);

        /**
         * What a hit thrown OUTSIDE a cast — a counter-attack or a reactive damage proc — is
         * walked with, from the same two reads the cast path uses: the owner side from
         * `effectiveOutgoingStatsOf`, the victim side from `victimDefenseProfileOf`, and the crit
         * rate from `affinityModifiersWithOverrides` over both (the 75% disadvantage cap and the
         * Offensive/Defensive Affinity Overrides included).
         *
         * A counter or proc is direct damage (ruling 36), so the profile is the cast's in full:
         * `Exposed` (spent by `applyVictimDamage`) and Meatshield's defence substitution included.
         * The profile does not carry the victim's gear/kit incoming-reduction abilities: the
         * caller reads those per hit through `hitReductionFor`, exactly as the cast path does.
         *
         * Scheduled (input-level) enemy debuffs come from the OWNER's most recent turn's LANDED set
         * (`landedScheduledEnemyEffectsByActor`) — the same gated list the owner's own cast read,
         * always empty for an enemy-side owner (see runPlayerTurn's snapshot read) — never the
         * raw `__enemy__` bucket, so one whose landing roll failed
         * reaches nothing. Debuffs other actors' casts applied live in the victim's per-victim
         * store, which `victimDefenseProfileOf` reads for every hit.
         */
        const reactiveHitInputs = (
            owner: CombatActor,
            victim: CombatActor
        ): {
            ownerOutgoing: ReturnType<typeof effectiveOutgoingStatsOf>;
            profile: VictimDefenseProfile;
            forceAffinityAdvantage: boolean;
            critRate: number;
        } => {
            const outgoing = effectiveOutgoingStatsOf(
                statusEngine,
                selfBuffLookup,
                owner,
                liveSeparateOutgoingModifiers(owner.id),
                liveStandingAttackModifiers(owner.id)
            );
            const passive = reactivePassiveCritPen(owner, victim);
            const ownerOutgoing = {
                ...outgoing,
                crit: outgoing.crit + passive.crit,
                critDamage: outgoing.critDamage + passive.critDamage,
                defensePenetration: outgoing.defensePenetration + passive.defensePenetration,
            };
            const profile = victimDefenseProfileOf(victim, {
                scheduledEnemyEffects: landedScheduledEnemyEffectsByActor.get(owner.id) ?? [],
                includeExposed: true,
                substituteDefence: true,
            });
            const forceAffinityAdvantage = selfBuffNamesForOwners(statusEngine, [
                owner.id,
            ]).includes('Offensive Affinity Override');
            // An always-crit owner (owner ruling 57) rolls at 100% whatever lowers crit.
            const critRate = owner.alwaysCrits
                ? 1
                : affinityCappedCritRate(
                      ownerOutgoing.crit,
                      affinityModifiersWithOverrides(
                          owner.affinity ?? 'antimatter',
                          profile.affinity,
                          {
                              forceAdvantage: forceAffinityAdvantage,
                              forceDisadvantage: profile.forceAffinityDisadvantage,
                          }
                      )
                  );
            return { ownerOutgoing, profile, forceAffinityAdvantage, critRate };
        };

        /** The owner's crit-gated outgoing amplification (Menace: "when critically damaging an
         *  enemy, there is a N% chance to increase that damage") for one counter or reactive
         *  proc hit, added into the hit's Out. Damage sum (R198) as on a cast hit. 0 on a
         *  non-crit, so a hit that did not crit never advances the proc gate; the gate is the
         *  cast path's (`procChanceGates`, keyed owner and ability), one stream per implant. */
        const reactiveCritAmplificationPct = (owner: CombatActor, didCrit: boolean): number => {
            if (!didCrit) return 0;
            const onCrit = outgoingAbilitiesOf(owner.id).filter(
                (a) =>
                    a.config.type === 'outgoing-amplification' &&
                    a.config.condition === 'amplify-on-crit'
            );
            if (onCrit.length === 0) return 0;
            return outgoingAmplificationForHit(
                onCrit,
                { didCrit: true, targetHigherAttack: false },
                (abilityId, chance) =>
                    rollRateGate(procChanceGates, `${owner.id}:${abilityId}`, chance)
            );
        };

        /**
         * A counter's, proc's or direct reflect's hit is aimed at `victimId`, so it is a
         * primary-target hit when it is the first aimed hit on that victim in its chain
         * (`primaryHitsSpent`). Read once per hit, before the funnel, so the inline reflect and the
         * `attacked` event read the same answer; `landReactiveHit` spends it once the funnel shows
         * the hit damaged the victim directly.
         */
        const aimReactiveHit = (victimId: string): { root: string; isPrimary: boolean } => {
            const root = claimHitRoot(mintHitRoot);
            return { root, isPrimary: !primaryHitsSpent.has(`${victimId}|${root}`) };
        };

        /** A reactive hit reports what its victim took (`incomingBooked`: after its incoming-block
         *  proc, and only the kept share of a Protection split), which the log rows the victim at
         *  rather than the hit as thrown; a hit converted into a DoT is flagged so the log shows
         *  no damage number for it. */
        const splitFigures = (
            outcome: AppliedVictimDamage | undefined
        ): { protectionSplit?: true; taken?: number; convertedToDot?: true } | undefined =>
            outcome
                ? {
                      taken: outcome.incomingBooked,
                      ...(outcome.protectionSplit ? { protectionSplit: true as const } : {}),
                      ...((outcome.transformedToDot ?? 0) > 0
                          ? { convertedToDot: true as const }
                          : {}),
                  }
                : undefined;

        /** Pays the owner's standing damage-dealt leech for one landed reactive hit (a counter or a
         *  proc). The basis is what the funnel recorded plus anything a Protection cascade moved
         *  (`detonationDelivered`); a hit converted into a DoT pays nothing here. */
        const payReactiveHitLeech = (
            owner: CombatActor,
            outcome: AppliedVictimDamage | undefined
        ): void => {
            if (!outcome || owner.destroyedRound !== undefined) return;
            procStandingLeechesPerVictim(owner.id, detonationDelivered(outcome), 'direct');
        };

        /**
         * The direct-hit consequences a counter-attack, a reactive proc or Nosorog's reflect (R137)
         * shares with a cast hit (ruling 36), run after its funnel application. Each one asks
         * `directlyDamagesVictim` first; a hit that was no direct damage on `victim` has none of
         * them:
         *  - the victim's primary-target allowance, spent when `aim` found it unspent (R92);
         *  - the Stasis reduction, for a victim stasised at impact (`stasisAtImpact`, read before
         *    the funnel) whose hit was not nullified by Barrier;
         *  - the victim's damage-taken shields and repairs (Malvex, Quixilver);
         *  - the `attacked` event, for every "When directly damaged" reaction.
         * `fromCounter` marks a counter's hit (`counterAnswersCounters` in triggers.ts). A direct
         * reflect does not carry it: every counter answers the reflect (R160). `deferAttacked`
         * holds the `attacked` in `pendingReflectedAttacked` — the reflect lands inside the funnel
         * of the hit that provoked it, before that hit's own `attacked`. Otherwise the event is
         * emitted here, followed by any reflect this hit provoked.
         */
        const landReactiveHit = (
            owner: CombatActor,
            victim: CombatActor,
            raw: number,
            didCrit: boolean,
            outcome: AppliedVictimDamage,
            stasisAtImpact: boolean,
            fromCounter: boolean,
            aim: { root: string; isPrimary: boolean },
            deferAttacked = false
        ): void => {
            const direct = directlyDamagesVictim(outcome);
            if (direct && aim.isPrimary) spendPrimaryHit(victim.id, aim.root);
            if (direct && stasisAtImpact && !outcome.barriered)
                resolveStasisBreaks([victim.id], () => false);
            procTakenLeechesPerVictim(victim, outcome.incomingBooked, outcome, aim.isPrimary);
            if (direct) {
                const emit = (): void =>
                    emitAttacked({
                        bus,
                        round: r,
                        targetId: victim.id,
                        attackerId: owner.id,
                        hitOutcomes: [didCrit],
                        isPrimaryTarget: aim.isPrimary,
                        shieldWasHit: hitReachedShield(outcome, raw),
                        damage: raw,
                        takenDamage: outcome.incomingBooked,
                        subAttackIndex: 0,
                        reactiveHitId: ++reactiveHitSeq,
                        fromCounter,
                    });
                if (deferAttacked) {
                    pendingReflectedAttacked.push({
                        root: aim.root,
                        subAttack: currentSubAttackIndex,
                        emit,
                    });
                } else {
                    emit();
                }
            }
            if (!deferAttacked) flushReflectedAttacked();
        };

        // Full mitigated/crit counter walk from the counter owner to the attacker. Handed to the
        // reactive executor as `ctx.applyCounterAttack`, which triggers.ts calls for the
        // `counter` branch. A direct hit like any other (`landReactiveHit`).
        const applyCounterAttack = (
            ownerId: string,
            attackerId: string,
            abilityId: string,
            multiplier: number,
            hits: number,
            // A destroyed owner whose counter the executor's dead-owner gate let through (R117).
            allowDeadOwner?: boolean
        ): { dealt: number; didCrit: boolean } | void => {
            const owner = allActorsById.get(ownerId);
            const attacker = allActorsById.get(attackerId);
            // Guards: owner alive (unless allowed), attacker alive, not self (spec rule 6).
            if (!owner || !attacker) return;
            if (owner.destroyedRound !== undefined && !allowDeadOwner) return;
            if (attacker.destroyedRound !== undefined || attacker.id === owner.id) return;

            // The reductions earlier hits queued land first, so this hit's damage and passive
            // gates meet the Stasis as it now stands (a Stasis an earlier hit took to 0 is gone).
            spendStasisHits(attacker.id);
            const { ownerOutgoing, profile, forceAffinityAdvantage, critRate } = reactiveHitInputs(
                owner,
                attacker
            );

            // Roll the OWNER's crit via the dedicated gate (one stream per counter ability per owner).
            const didCrit = rollRateGate(counterCritGates, `${ownerId}:${abilityId}`, critRate);

            const counterReduction = hitReductionFor(ownerId, attackerId, didCrit);
            const rawParts = victimHitDamageParts(
                {
                    effectiveAttack: ownerOutgoing.attack,
                    // `multiplier` is the PER-HIT value, so the full counter total is
                    // multiplier × hits. The counter is modeled as ONE consolidated applied
                    // hit, so fold the count into the multiplier and pass hits:1 — passing the
                    // real `hits` here would make victimHitDamage re-split (preCritDamage / hits)
                    // and silently collapse a multi-hit counter back to a single hit's damage.
                    // For a single-hit counter (hits === 1) the fold is the identity.
                    multiplierPct: multiplier * hits,
                    secondaryStatValue: 0,
                    hits: 1,
                    effectiveCritDamage:
                        ownerOutgoing.critDamage + (didCrit ? spendNextCritPower(ownerId) : 0),
                    // #395 / #389: a counter carries BOTH halves of the outgoing channel — the
                    // enemy-APPLIED `Out. Damage Down` on the owner AND the owner's OWN
                    // `Out. Damage Up` (Grif grants it to all allies).
                    // `effectiveOutgoingStatsOf` folds both, shadowed per named family.
                    // No ship kit in the corpus produces a suppressed counter owner, so
                    // `reactiveOutgoingFold.test.ts` hand-authors that shape.
                    outgoingDamageBuffPct:
                        ownerOutgoing.outgoingDamageBuffPct +
                        reactiveCritAmplificationPct(owner, didCrit),
                    outgoingSeparateFactor: ownerOutgoing.outgoingSeparateFactor,
                    // Unread: the profile below carries the victim's own incoming channel.
                    incomingDamageModifierPct: 0,
                    defensePenetrationPct: ownerOutgoing.defensePenetration,
                    attackerAffinity: owner.affinity ?? 'antimatter',
                    forceAffinityAdvantage,
                },
                profile,
                didCrit,
                1, // roleScale: a counter is a single full hit
                counterReduction.parts,
                counterReduction.attackerCritPenaltyPct
            );
            const raw = rawParts.damage;
            const rawPreMit = rawParts.preMitigation;
            if (raw <= 0) return;

            // `sink` (outer scope) accumulates the attacker's incoming regardless of
            // side — ids are globally unique across sides.
            //
            // Buffer this application's log-only consequence twins, exactly as applyReactiveDamage
            // does: a counter also emits its own `reactive-damage-performed` row only AFTER this
            // call returns (triggers.ts emitReactiveDamageLog), so a Lifeline grant / shield-
            // destroyed / cheat-death raised by the counter hit would otherwise print above the
            // counter that caused it. try/finally so a throw can't strand the flag.
            const wasDeferring = deferConsequenceLogs;
            deferConsequenceLogs = true;
            // Annotated (not an inferred `let`): the assignment sits inside the try, so an untyped
            // declaration would evolve to `any` and stop type-checking the `.incomingBooked` read
            // below — a silent typo there would book `raw` and restore the double-count.
            // `AppliedVictimDamage` rather than `VictimDamageOutcome` so `incomingBooked` is
            // non-optional: the `?? 0` below then covers only the (unreachable) case of the throw
            // that skips the assignment, not a silently absent field.
            let counterOutcome: AppliedVictimDamage | undefined;
            const counterStasisAtImpact = attackBreaksStasis(owner) && isStasised(attacker.id);
            const counterAim = aimReactiveHit(attacker.id);
            try {
                counterOutcome = applyVictimDamage(raw, attacker, sink, {
                    killerId: owner.id,
                    byDirectDamage: true,
                    isPrimaryTarget: counterAim.isPrimary,
                    // #358 ADDENDUM 2: the counter walk folds the ATTACKER's defence through
                    // `victimHitDamage`; `rawPreMit` is the same walk without it.
                    preMitigationDamage: rawPreMit,
                    reflectBase: rawParts.reflectBase,
                    // The exact victim-side factors `raw` carries, for the Protection cascade.
                    redirectBasis: {
                        defenceMitigation: victimDefenceMitigation(
                            profile,
                            ownerOutgoing.defensePenetration
                        ),
                        incomingFactor: rawParts.incomingFactor,
                        didCrit,
                    },
                    shieldPenetrationPct: attackerShieldPenOf(owner.id),
                    bombPortion: 0,
                });
            } finally {
                deferConsequenceLogs = wasDeferring;
            }
            landReactiveHit(
                owner,
                attacker,
                raw,
                didCrit,
                counterOutcome,
                counterStasisAtImpact,
                true,
                counterAim
            );
            // Surface on the attacker's incoming so it appears on the HP curve (mirror Reflect):
            // the intake the funnel RECORDED, so a portion the attacker's own incoming-block
            // converted into a self-DoT is booked by its ticks rather than twice. See the Reflect
            // site's note.
            const counterBooked = counterOutcome?.incomingBooked ?? 0;
            if (counterBooked > 1e-9) {
                roundPerTargetDamage.set(
                    attacker.id,
                    (roundPerTargetDamage.get(attacker.id) ?? 0) + counterBooked
                );
                // The counter-OWNER is the source-attacker of this counter hit. Moves in
                // lockstep with the write above (perTargetDealt mirrors every increment).
                creditDealt(owner.id, attacker.id, counterBooked);
                // A counter-attack's hit is direct damage on the ship it lands on, so an Echoing
                // Burst there gathers it (owner ruling).
                gatherDirectHitIntoAccumulators(attacker, counterBooked);
            }
            // The counter is damage its owner dealt, so the owner's standing "% of damage dealt"
            // leech pays on it (R144), on the dealt basis `procLeechesForVictim` documents.
            payReactiveHitLeech(owner, counterOutcome);
            // `dealt` stays the FULL counter, converted or not: emitReactiveDamageLog gates the
            // row on it, so a converted or fully blocked counter still appears in the
            // play-by-play (a conversion emits no event of its own). The row's number is `taken`.
            return { dealt: raw, didCrit, ...splitFigures(counterOutcome) };
        };

        // The reactive `damage` executor branch (triggers.ts cfg.type==='damage') — Grif's
        // on-enemy-cleansed, FrontLine's on-enemy-charged-cast, and the re-tagged Judge/
        // Chakara/Incinerator/Rhodium start-of-round/end-of-round passives. Mirrors
        // applyCounterAttack's mitigated/crit walk: the same `victimHitDamageParts` call over the
        // same `reactiveHitInputs` (whose doc lists what a reactive hit does not read), and no
        // shield penetration. There is exactly ONE
        // destination: the proc reduces the resolved victim's HP via applyVictimDamage and books
        // per-victim (creditDealt). It never books into the owner's round damage-dealt scalar
        // bucket (`roundDamage`), and there is no gate in the body choosing between destinations.
        //
        // Victim resolution is the caller's job — this closure only needs a concrete victim id to
        // mitigate against. triggers.ts resolves it from the event (critVictimIds / counterTargetId
        // / debuffVictimId), and otherwise from `livingOpposingActorIds`. No arm falls back to a
        // sink id: every arm returns early on an empty living roster, so this closure is reached
        // only with a resolved victim id.
        const applyReactiveDamage = (
            ownerId: string,
            victimId: string,
            abilityId: string,
            multiplier: number,
            hits: number,
            noCrit: boolean,
            hpBasisPct?: number,
            // Xcellence on-resist: sibling of hpBasisPct — when set (and
            // hpBasisPct is not), raw = owner's CURRENT SHIELD × shieldBasisPct% instead of
            // attack × multiplier. Mutually exclusive with hpBasisPct in the corpus; hpBasisPct
            // takes precedence if both were ever set.
            shieldBasisPct?: number,
            allowDeadOwner?: boolean,
            // Demolisher bomb-splash. `flatBasis`: this proc is a FLAT copy
            // of some OTHER already-resolved damage figure (the bomb's own burst,
            // eventCtx.triggerDamage) rather than owner-attack × multiplier — raw is computed
            // directly, skipping `victimHitDamage` ENTIRELY (no defense, no crit roll, no
            // affinity). `ignoresDefense` (without `flatBasis`): the normal attack-basis/crit walk
            // still runs, but the victim's Defense term is bypassed (defence: 0) — kept minimal,
            // for generality beyond Demolisher's own (flat) path. Both absent ⟹ the plain
            // attack-basis walk below. `splash`: see `ReactiveDamageOpts`.
            opts?: ReactiveDamageOpts
        ): { dealt: number; didCrit: boolean } | void => {
            const owner = allActorsById.get(ownerId);
            const victim = allActorsById.get(victimId);
            // allowDeadOwner (PR-B1, Paracelsus): an on-destroyed retaliation is BORN of the
            // owner's own death — the owner is already stamped destroyedRound by the time this
            // drains (recordDestroyed runs before the ship-destroyed emit that enqueues this
            // intent), so the plain "owner must be alive" gate would always no-op it. Mirrors the
            // fromOwnDeath exemption the dead-owner drain gate already grants in triggers.ts
            // (executeIntent) for Martyrdom's killer-Disable / Salvation's heal.
            if (!owner || (owner.destroyedRound !== undefined && !allowDeadOwner)) return;
            // A missing/already-destroyed victim has no defense to mitigate against — skip
            // rather than crediting an un-mitigated number. BEHAVIOR CHANGE vs the pre-#211
            // formula (which never referenced a victim and credited unconditionally): for the
            // now-deleted `ctx.enemy` fallback it was inert (that dummy's HP and
            // `recordDestroyed` only landed in the post-round accounting step, never during this
            // in-turn drain, so `victim.destroyedRound` was never set yet there), but a
            // counterTargetId-routed victim (FrontLine's charging enemy) CAN die to an earlier
            // reactive in the same drain batch — the proc then credits nothing, which is the
            // correct reading (you can't hit a corpse).
            if (!victim || victim.destroyedRound !== undefined) return;

            // Only the ATTACK-basis arm of `basisStat` below consumes `ownerOutgoing.attack`; an
            // hp-basis or shield-basis proc is not attack-scaled, so an `Attack Down` must not
            // touch its basis, while `Out. Damage Down` still reduces the resulting damage.
            /** Demolisher's Bomb splash: a flat copy of a Bomb burst, not a direct hit. */
            const splashCopy = opts?.flatBasis !== undefined;
            // See applyCounterAttack: the reductions earlier hits queued land first.
            if (!splashCopy) spendStasisHits(victim.id);
            const { ownerOutgoing, profile, forceAffinityAdvantage, critRate } = reactiveHitInputs(
                owner,
                victim
            );
            /** The defence factor folded into `raw` (1 for a flat copy, which folds none). */
            let rawMitigation = 1;
            /** The incoming factor folded into `raw` (1 for a flat copy, which folds none). */
            let rawIncomingFactor = 1;

            let raw: number;
            /** #358 ADDENDUM 2: the pre-defence twin of `raw`. */
            let rawPreMit: number;
            /** The hit as thrown (`cause.reflectBase`). Absent on the flat-basis copy, which is
             *  Bomb damage and never reflects. */
            let rawReflectBase: number | undefined;
            let didCrit: boolean;

            if (opts?.flatBasis !== undefined) {
                // Demolisher bomb-splash: a FLAT copy of the triggering
                // event's OWN already-resolved damage (the bomb's burst) — raw = flatBasis ×
                // multiplier/100 (100% = a straight copy), computed DIRECTLY with no
                // `victimHitDamage` call at all: no owner-attack basis, no Defense mitigation, no
                // crit roll (a flat copy can never crit by design — `noCrit` is honoured by
                // construction, not by a flag check), and deliberately NO affinity
                // re-application. Affinity rationale: the bomb's `damage` already resolved the
                // ORIGINAL applier's affinity matchup against the BOMBED victim; re-running
                // affinity math here would apply THIS neighbour's affinity to a hit that never
                // actually had a matchup against it — the burst is a single already-realized
                // number being copied, not a new attack being rolled. Mirrors the
                // bomb-splash-on-death precedent (engine.ts ~4187, `splashDamageForBomb`), which
                // is likewise flat/no-affinity.
                raw = Math.round((opts.flatBasis * multiplier) / 100);
                // A flat copy folds NO defence, so raw and pre-defence coincide.
                rawPreMit = raw;
                didCrit = false;
            } else {
                // Deterministic per-(owner, ability) crit gate — a NEW map (reactiveDamageCritGates),
                // never Math.random. `noCrit` short-circuits the roll entirely: a flagged ability
                // (Grif "cannot critically hit", Rhodium "cannot critically hit") never creates a gate
                // key, so it can never crit by construction, matching the flag rather than relying on
                // the executor to withhold crit eligibility. A 0%-crit owner ALSO skips the roll — a
                // guaranteed-miss draw would still consume a value from the shared seeded RNG stream
                // and perturb every later gate's schedule (proc gates, debuff landing) for ships that
                // can never crit anyway. Live-checked per call, so a mid-fight crit buff starts
                // drawing from that point on. An always-crit owner rolls at a 100% rate whatever
                // its crit stat (ruling 57), so it always draws.
                didCrit =
                    !noCrit &&
                    (owner.alwaysCrits === true || ownerOutgoing.crit > 0) &&
                    rollRateGate(reactiveDamageCritGates, `${ownerId}:${abilityId}`, critRate);

                // Vindicator on-resist: raw = owner effective max HP × hpBasisPct% (mitigated below the
                // same as any direct hit — defence + affinity + crit). Xcellence's
                // shieldBasisPct sibling uses the owner's CURRENT SHIELD (live shieldPool) as the
                // basis instead. Otherwise attack × multiplier.
                const basisStat =
                    hpBasisPct !== undefined
                        ? maxHpOf(ownerId)
                        : shieldBasisPct !== undefined
                          ? owner.shieldPool
                          : ownerOutgoing.attack;
                const basisPct =
                    hpBasisPct !== undefined
                        ? hpBasisPct
                        : shieldBasisPct !== undefined
                          ? shieldBasisPct
                          : multiplier;

                const procReduction = hitReductionFor(ownerId, victimId, didCrit);
                const procParts = victimHitDamageParts(
                    {
                        effectiveAttack: basisStat,
                        // Fold hit count into the multiplier and pass hits:1 (mirrors
                        // applyCounterAttack) — models the reactive proc as ONE consolidated hit.
                        multiplierPct: basisPct * hits,
                        secondaryStatValue: 0,
                        hits: 1,
                        effectiveCritDamage:
                            ownerOutgoing.critDamage + (didCrit ? spendNextCritPower(ownerId) : 0),
                        // #395 CLOSED THE #389 RESIDUAL HERE — twin of the counter-attack site's
                        // note. Was a hardcoded 0, dropping the enemy-APPLIED `Out. Damage Down` on
                        // the owner AND the owner's own `Out. Damage Up`. Applies on every basis:
                        // `Out. Damage Down` reduces the DAMAGE, whatever the basis it was computed
                        // from — only the `flatBasis` arm above is exempt, and by construction
                        // (it never reaches `victimHitDamageParts`, being a copy of an
                        // already-resolved number rather than a new attack).
                        // Plus the owner's own passive damage modifiers
                        // (`reactivePassiveOutgoingPct`) and its crit-gated amplification
                        // (`reactiveCritAmplificationPct`).
                        outgoingDamageBuffPct:
                            ownerOutgoing.outgoingDamageBuffPct +
                            reactivePassiveOutgoingPct(owner, victim) +
                            reactiveCritAmplificationPct(owner, didCrit),
                        outgoingSeparateFactor: ownerOutgoing.outgoingSeparateFactor,
                        // Unread: the profile below carries the victim's own incoming channel.
                        incomingDamageModifierPct: 0,
                        defensePenetrationPct: ownerOutgoing.defensePenetration,
                        attackerAffinity: owner.affinity ?? 'antimatter',
                        forceAffinityAdvantage,
                    },
                    // `ignoresDefense` (non-flat generality path) bypasses the victim's Defense
                    // term entirely (defence: 0) instead of the normal substituted defence.
                    opts?.ignoresDefense ? { ...profile, defence: 0 } : profile,
                    didCrit,
                    // roleScale: a reactive proc is one full hit, a covered row victim half of one.
                    opts?.splash ? 0.5 : 1,
                    procReduction.parts,
                    procReduction.attackerCritPenaltyPct
                );
                raw = procParts.damage;
                rawPreMit = procParts.preMitigation;
                rawReflectBase = procParts.reflectBase;
                rawIncomingFactor = procParts.incomingFactor;
                rawMitigation = opts?.ignoresDefense
                    ? 1
                    : victimDefenceMitigation(profile, ownerOutgoing.defensePenetration);
            }
            // Guard: swallows zero/negative procs (defensive — a 0-attack or 0-multiplier proc
            // credits nothing), matching the pre-fix zero-damage guard.
            if (raw <= 0) {
                // A non-positive reactive hit still resets the owner's dealt-amount slot,
                // so a paired basis:'damage-dealt' shield (FrontLine) reads 0 for THIS proc rather
                // than a stale prior-round value.
                reactiveDealtByOwner.set(ownerId, 0);
                return;
            }
            // A reactive proc REDUCES the resolved victim's real HP through the SAME
            // shared funnel counters use (applyVictimDamage) — surfacing on the victim's HP curve
            // (roundPerTargetDamage → damageTaken) and attributed to the owner (creditDealt →
            // perTargetDealt → damageDealt). Mirrors applyCounterAttack (Reflect, Protection,
            // shield penetration and Exposed apply, ruling 36) — a
            // Bomb splash copy excepted (`splashCopy`). The DPS calculator
            // reads the per-victim map instead (dpsSimulator.ts's focusDamageTotal), which this is
            // what feeds.
            //
            // The apply is UNCONDITIONAL — there is no credit-only arm for "no real victim to
            // reduce". A caller that genuinely has no victim must not arrive here at all:
            // `applyReactiveDamage` requires a concrete `victimId`, and a victimless reactive
            // infliction is a no-op in the executor.
            //
            // Buffer this application's log-only consequence twins (Lifeline shield grant,
            // shield destroyed, cheat death) so they print UNDER this proc's own attack row —
            // which triggers.ts emits only after this call returns. Restored in a `finally`
            // so a throw can never leave the flag stuck on for later applications.
            const wasDeferring = deferConsequenceLogs;
            deferConsequenceLogs = true;
            // Annotated for the same reason as applyCounterAttack's `counterOutcome`.
            let procOutcome: AppliedVictimDamage | undefined;
            const procStasisAtImpact =
                !splashCopy && attackBreaksStasis(owner) && isStasised(victim.id);
            // A Bomb splash copy is not a direct hit, so it is aimed at no one.
            const procAim = splashCopy ? undefined : aimReactiveHit(victim.id);
            // A covered victim of a row proc is not the hit's primary target.
            if (procAim && opts?.splash) procAim.isPrimary = false;
            // A splash copy is Bomb damage, so the victim's detonation reductions apply to it.
            const procIntake = splashCopy
                ? raw * incomingDetonationReductionFor(victim.id, true)
                : raw;
            try {
                procOutcome = applyVictimDamage(procIntake, victim, sink, {
                    killerId: ownerId,
                    byDirectDamage: true,
                    isPrimaryTarget: procAim?.isPrimary ?? false,
                    ...(splashCopy ? { isSplashCopy: true } : {}),
                    // #358 ADDENDUM 2: equals `raw` on the flat-basis branch (which folds no
                    // defence at all) and the pre-defence walk on the attack-basis branch.
                    preMitigationDamage: rawPreMit,
                    reflectBase: rawReflectBase,
                    redirectBasis: {
                        defenceMitigation: rawMitigation,
                        incomingFactor: rawIncomingFactor,
                        didCrit,
                    },
                    shieldPenetrationPct: splashCopy ? 0 : attackerShieldPenOf(ownerId),
                    // A splash copy is Bomb damage through and through: full shield drain, no
                    // reflect, no one-shot block spent.
                    bombPortion: splashCopy ? procIntake : 0,
                });
            } finally {
                deferConsequenceLogs = wasDeferring;
            }
            if (procAim) {
                landReactiveHit(
                    owner,
                    victim,
                    raw,
                    didCrit,
                    procOutcome,
                    procStasisAtImpact,
                    false,
                    procAim
                );
            }
            // The intake the funnel RECORDED, mirroring applyCounterAttack (this site is
            // documented as its exact mirror, so booking `raw` here would re-create the
            // double-count for the eight reactive-damage ships). No fixture reaches the case
            // where the two DIVERGE — that needs a reactive `damage` proc onto a block-holding
            // victim — so it is kept correct by construction with its sibling rather than
            // pinned. (The branch itself is well covered; only the raw≠booked split is not.)
            const procBooked = procOutcome?.incomingBooked ?? 0;
            if (procBooked > 1e-9) {
                roundPerTargetDamage.set(
                    victim.id,
                    (roundPerTargetDamage.get(victim.id) ?? 0) + procBooked
                );
                creditDealt(ownerId, victim.id, procBooked);
                // A reactive hit is direct damage on its victim, so an Echoing Burst there
                // gathers it. A Bomb splash copy is Bomb damage, not a direct hit: not gathered.
                if (!splashCopy) gatherDirectHitIntoAccumulators(victim, procBooked);
            }
            // A reactive proc is damage its owner dealt: the standing leech pays on it (R144). A
            // splash copy of a Bomb burst is not a direct hit, so it does not.
            if (!splashCopy) payReactiveHitLeech(owner, procOutcome);
            // The dealt-amount slot a paired basis:'damage-dealt' shield (FrontLine) reads is the
            // damage this proc DEALT, on the same basis as the leech above: after the victim's
            // incoming-block proc, a Protection redirect counted, a DoT transform not.
            reactiveDealtByOwner.set(ownerId, procOutcome ? detonationDelivered(procOutcome) : 0);
            // `dealt` stays the full proc, as in applyCounterAttack.
            return { dealt: raw, didCrit, ...splitFigures(procOutcome) };
        };

        // §4.5 STASIS direct-damage break. A cast marks a victim from the positional drive's
        // `onVictimPreImpact`, per (sub-attack × victim) AT IMPACT, when that victim is stasised —
        // anchor and covered alike. Only a cast that deals damage is driven (`castDealsDamage`),
        // so a damage-less cast marks nothing; DoT ticks never enter the drive.
        //
        // WHEN THE REDUCTION LANDS: the mark does not remove Stasis itself. The cast queues one
        // reduction per marked hit (`resolveStasisBreaks`), and `drainReactions` spends them right
        // after the drain that follows the cast. This satisfies two invariants:
        //  (i)  The on-attacked reactive is suppressed (Counter Shield — test iii): the victim was
        //       stasised when the hit landed (`Intent.ownerTurnBlockedAtEvent`).
        //  (ii) The reduction is in place before the next ship acts, so a victim whose Stasis it
        //       takes to 0 takes its own turn later this round (owner rulings 40 and 67).
        //
        // RE-APPLY CHECK: the standing Stasis after a hit that also inflicts Stasis is
        // max(held − 1, new) (owner ruling). `resolveStasisBreaks` skips a victim's mark only when
        // the SAME turn's own Stasis write already stands there (`castStasisStandsOn`); a write
        // still pending at that point (a clause after the damage) meets the queued mark at the
        // apply seam (`setBeforeTimedEnemyApplication`), which takes the turn off the held Stasis
        // before the contest. The check is LOCAL to the same turn (no cross-turn casterId state),
        // making it immune to the "same attacker later fires pure-damage hits" bug.
        //
        // EXEMPT ATTACKERS (§4.5): `attackBreaksStasis` answers both exemption forms at impact —
        // the STATIC flag (Akula/Tygr, `doesntBreakStasis`) and the GATED one (Zenith, "while it
        // has a shield"), whose gate reads live state (the attacker's shield pool), so it is
        // answered once per hit × victim before that hit can change the pool.

        // Per-victim enemy-debuff-derived modifiers. Reads the victim's OWN per-actor
        // enemy-debuff store — BOTH channels: scheduled (__enemy__ global) + ability (per-victim
        // payload timed+aura). Delegates to victimEnemyBuffs (triggers.ts) which mirrors
        // ownerDebuffNamesFor's three-source read, ensuring modifier-read and name-read stay in
        // lockstep. Attacker-sourced modifiers (outgoing buff, pen) stay attacker-sourced.
        // NOTE: the aura/accumulating ability channel is an approximation (NEUTRAL ctx, no re-roll)
        // — see the victimEnemyBuffs jsdoc (finding I1) for details and acceptance rationale.
        const victimIncomingModifiers = (
            victimId: string,
            /** The ACTING turn's already-gated scheduled enemy effects
             *  (`PlayerTurnResult.scheduledEnemyEffects`), threaded down from the positional apply.
             *  Without it this read hit the status engine's UNGATED `__enemy__` bucket, so a
             *  scheduled debuff the round's hacking-vs-security draw RESISTED still cut the
             *  victim's defence — the reporting channel said "resisted", the damage channel said
             *  "landed". Optional: the test tap and any future non-positional caller pass nothing
             *  and keep the raw read, so nothing off the positional path moves. */
            scheduledEffects?: SelectedGameBuff[],
            /** `false` leaves `Exposed` out of the incoming channel — for a hit whose landing does
             *  not spend it (the consume guard in `applyVictimDamage`), since a stack it read but
             *  did not spend would amplify every later hit too. Default true. */
            includeExposed = true
        ): {
            enemyDefenseModifier: number;
            incomingDamageModifier: number;
            /** #358: the VICTIM-SIDE contributions to `incomingDamageModifier` (`selfIncoming`),
             *  split out so the pre-mitigation damage axis can strip them while keeping the
             *  attacker-applied amplification. */
            victimSideIncomingModifier: number;
            /** Flat defence from the victim's own three self-buff channels (`flatDefence`). */
            defenceFlat: number;
        } => {
            const victimDebuffs = victimEnemyBuffs(
                statusEngine,
                victimId,
                enemyDebuffLookup,
                scheduledEffects
            );
            // 'Exposed' (Amartya/Nayra) is NAME-keyed, not a parsedEffects entry — each stack arms
            // ONE direct hit, which reads every stack the victim holds and spends one of them (see
            // exposedStatus.ts for why it cannot ride parsedEffects.incomingDamage). Folded into the
            // same percentage channel as Inc. Damage Up. Direct damage only, like every other term
            // here — DoT ticks and bombs never read this channel. `defenseProfileOf` calls this per
            // HIT, so the consumption below (applyVictimDamage) makes hit 2 of a multi-hit cast read
            // a store one stack lighter (and, at one stack, empty). It re-reads the status engine
            // rather than folding off `victimDebuffs` above: a one-shot must be read from exactly
            // the channel its removal can spend, which is narrower than the three-channel list
            // `toEnemyModifiers` needs.
            const exposed = includeExposed ? exposedIncomingPct(statusEngine, victimId) : 0;
            // Friendly-side incoming-DIRECT-damage buffs on the victim's OWN 'self' store
            // (Inc. Damage Down/Up — Makoli/Salvation/Shelter/Refine/Battlecry). Summed into the SAME
            // per-victim incomingDamageModifier as enemy debuffs. Team-agnostic for the TIMED + AURA
            // ability channels (victimId keys the actor's own self store regardless of side). The
            // SCHEDULED channel reads selfBuffLookup, which today is populated only for player/team
            // actors (enemy runtimes pass an empty map) — a pre-existing gap, irrelevant until an
            // enemy carries a scheduled self-buff.
            // Direct-damage channel ONLY — by design. Per the game rules, incoming/outgoing
            // damage modifiers (Inc. Damage Down/Up, Out. Damage Up) apply to DIRECT hits
            // only; DoT ticks (corrosion/inferno) and bombs are EXCLUDED. DoT reduction has a
            // dedicated channel (incomingDotFactor / Vortex Veil); bombs apply through
            // the detonation/bombPortion path which never reads incomingDamageModifierPct.
            // Locked by bombModifierExclusion.test.ts.
            // ONE read, both terms: victimSelfBuffs is a three-channel status-engine fold and this
            // runs per victim per hit, so it is deliberately not called twice.
            const victimSelf = victimSelfBuffs(statusEngine, victimId, selfBuffLookup);
            const selfIncoming = toSelfIncomingDamageModifier(victimSelf);
            // ADDENDUM A2: the victim's OWN defence modifiers (`parsedEffects.defense`) fold
            // ADDITIVELY into the SAME signed percentage channel enemy-sourced Defense Shred
            // already rides, consumed at victimDamage.ts's
            // `v.defence * (1 + v.defenceModifierPct / 100)`. Positive (Defense Up I/II/III) = more
            // defence = less damage taken.
            //
            // WHY THIS SITE, and not buff-folding `victimDefenseProfileOf`'s `defence` field:
            //  (i) `effectiveStatsOf` folds only TWO of the three self-buff channels (scheduled +
            //      timed, see its module header) — routing through the percentage channel reads the
            //      same three-channel `victimSelfBuffs` the `selfIncoming` twin above uses, so an
            //      AURA-granted defence buff is not silently dropped and the two channels stay in
            //      lockstep.
            //  (ii) `defence` stays `substitutedDefenceFor(v, v.stats.defence)`, so Meatshield
            //      defence-substitution semantics are untouched (buff-folding that field would force
            //      a choice about WHOSE buffs to fold when the carrier's defence is substituted in).
            //
            // WHY IT IS A DEFECT AND NOT A DESIGN CHOICE: every OTHER direct-damage site in this
            // engine already mitigates on the defender's BUFF-FOLDED defence — the counter-attack
            // (`effectiveStatsOf(...attacker).defence`), the reactive proc
            // (`effectiveStatsOf(...victim).defence`) and the Protection-cascade fallback all do.
            // The positional APPLIED path was the sole hold-out, reading the base stat with an
            // enemy-only modifier channel. (The `selfIncoming` twin one line above already folds
            // the victim's own self-sourced term for the incoming-damage channel.)
            //
            // SIGN-AGNOSTIC BY RULING (addendum A5): this carries NEGATIVE self-sourced defence too
            // — Overload ('-10% Defense', stacking to 10 -> -100%) and Refine's Supercharged. Those
            // buffs' damage upside was already applied while their stated defensive cost was not.
            // No name-special-casing, no positive-only filter. At -100% the effective defence
            // reaches exactly 0 and victimDefenceMitigation's `effectiveDefense > 0` guard is a
            // NO-OP there (`calculateDamageReduction(0)` is already 0). CORRECTION (addendum
            // A5.1): the guard does not prevent a "damage bonus" — `calculateDamageReduction`
            // returns 0 for any non-positive defence and stays in [0, 100), so a bonus is
            // impossible by construction. An OVERSHOOT below -100% (this channel stacked with
            // enemy Defense Shred) therefore reads as zero reduction, exactly like -100%.
            //
            // NO DOUBLE COUNT: `enemy.enemyDefenseModifier` reads the victim's ENEMY-debuff store
            // only; `defence` above is the RAW base stat; and pre-fight (squad-leader) defence is a
            // raw stat MUTATION (`PreFightStatBlock.defence`), not a modifier channel.
            const selfDefense = toSelfDefenseModifier(victimSelf);
            // Flat defence (Terran Guard, Magnetized Shielding) from the same three-channel list;
            // Magnetized Shielding's term reads the victim's LIVE security, Security Down included.
            const victimActor = allActorsById.get(victimId);
            const defenceFlat = victimActor
                ? flatDefence(
                      calculateBuffTotals(toSimBuffs(victimSelf)),
                      effectiveStatsOf(statusEngine, selfBuffLookup, victimActor).security
                  )
                : 0;
            // #396: the two channels above are a CROSS-STORE meeting point — `enemy.*` reads the
            // victim's ENEMY store and `self*` reads its SELF store, on the same `parsedEffects`
            // key. Under the locked rule (highest tier wins for all buffs/debuffs regardless of
            // which side applied it) those must SHADOW per named family, not add: a self
            // `Defense Down II` (-30) under an enemy `Defense Down III` (-45) leaves the victim at
            // -45, never -75. The delta carries the whole enemy contribution for any family the
            // self side does not have (`own.sum` is 0 there), which is why it REPLACES
            // `enemy.enemyDefenseModifier` / `enemy.incomingDamageModifier` rather than joining
            // them — adding both would double-count every enemy debuff.
            //
            // The comparison list is `victimSelf`, which is exactly what `selfDefense` and
            // `selfIncoming` were folded from — the invariant `shadowedDelta` requires, or the
            // subtraction removes a contribution the totals never contained.
            //
            // `exposed` stays OUTSIDE the comparison and keeps adding: `Exposed` is a name-keyed
            // one-shot that deliberately does not ride `parsedEffects` (see exposedStatus.ts).
            //
            // This channel carries buffs/debuffs only. The victim's squad-leader incoming baseline
            // (`preFight.incomingDamage`) is NOT on it: it is a separate factor composed in
            // `hitReductionFor` (#672).
            //
            // `shadowedDelta` also collapses same-family duplicates WITHIN the enemy list. That is
            // the same rule, not a new one: two instances of one family never add, whichever store
            // they came from.
            const shadow = shadowedDelta(
                familiesOf(victimDebuffs, VICTIM_INCOMING_CHANNELS),
                victimSelf,
                VICTIM_INCOMING_CHANNELS
            );
            return {
                enemyDefenseModifier:
                    selfDefense + standingDefencePctOf(victimId) + (shadow.delta.defense ?? 0),
                incomingDamageModifier: selfIncoming + (shadow.delta.incomingDamage ?? 0) + exposed,
                // #358: the VICTIM-SIDE half of the sum above, published separately because the
                // sum is a MIXED channel and nothing downstream can un-mix it.
                // `enemy.incomingDamageModifier` and `exposed` are amplification the ATTACKER's
                // side applied — part of the attack as thrown; `selfIncoming` is the DEFENDER
                // reducing what it takes. "Damage absorbed" strips only the latter, so only the
                // latter travels here.
                // See `VictimDefenseProfile.victimSideIncomingPct` for the failure this fixes.
                // #396: a self-sourced instance the enemy side SHADOWS is not in the
                // channel at all, so it must not be reported as a victim-side reduction either —
                // otherwise "damage absorbed" would strip a term the mixed total does not hold.
                victimSideIncomingModifier:
                    selfIncoming - (shadow.ownSuppressed.incomingDamage ?? 0),
                defenceFlat,
            };
        };
        // TEST-ONLY: expose victimIncomingModifiers (enemy-debuff + friendly self-buff term) to
        // unit tests that assert per-victim modifier reads. `__testTapVictimEnemyModifiers` has no
        // production caller — only the per-victim modifier tests set it.
        input.__testTapVictimEnemyModifiers?.(victimIncomingModifiers);
        input.__testTapIsStasised?.(isStasised);

        // Per-victim OUTGOING modifier delta for enemy-
        // status-gated auras (Tygr "+30% to Stasis/Disable enemies", Incinerator "+30% to
        // Inferno enemies", Lodolite "+15% to Concentrate Fire/Stealth enemies"). The firing
        // turn's `positionalScalars.outgoingDamageBuffPct` already folds `modifierAbilities`
        // ONCE against `primaryCtx` (the bound/primary target's enemy-status, I1). Here we
        // re-fold the SAME abilities against a per-victim ctx (only the enemy-status fields
        // swapped to THIS victim's own status) and subtract the primary-ctx fold — every
        // non-enemy-status modifier (attack/crit/self-buff-gated outgoing, etc.) contributes
        // identically to both folds and cancels, isolating the pure per-victim delta.
        //
        // CAUSALITY: the per-victim status is a PRE-TURN snapshot plus exactly the debuffs this
        // cast landed on that victim through a clause written AHEAD of its damage clause
        // (`CastNamesBeforeDamage`, merged by `victimReadingCtx`) — clauses resolve in written
        // order. NOT a live re-read at apply time: `drivePositionalApply` runs AFTER
        // `runPlayerTurn` returns, by which point a clause written AFTER the damage may already
        // be in the store too, and it must not reach that damage. `snapshotPreTurnVictimStatus`
        // is called by each of the three turn sites BEFORE their `runPlayerTurn` call; the bound
        // target's `primaryCtx` carries the same overlay from inside the turn.
        //
        // The per-victim ctx is `victimReadingCtx` (its doc lists the re-pointed fields).
        // `enemyBuffNames` there is JUST this victim's: the per-turn primaryCtx carries a UNION
        // across every living enemy (`enemyBuffNamesUnion`), right for "does an enemy have X"
        // reactive gates but not for a per-victim outgoing aura (spec §2: each victim's OWN).
        //
        // For the PRIMARY target in a single-enemy fight this ctx is IDENTICAL to primaryCtx
        // (delta = 0). A ship with no enemy-status-gated outgoing modifier also gets delta = 0
        // for every victim (the fold never differs by ctx).
        interface PreTurnVictimStatusSnapshot {
            enemyDebuffNames: string[];
            enemyBuffNames: string[];
            /** Buffs on the victim, one per stack (`actorBuffCount`; `enemyBuffCount`'s
             *  derivation). */
            enemyBuffCount: number;
            enemyHpPct: number;
            /** Debuffs on the victim: its named debuffs plus its DoT stacks and Echoing Burst
             *  accumulators (`carriedDebuffEntries`) — the bound target's `enemyDebuffCount`
             *  derivation. */
            enemyDebuffCount: number;
            /** DoT stacks on the victim (`carriedDotStacks`; `enemyDotCount`'s derivation). */
            enemyDotCount: number;
            /** Living units next to the victim on its own side (`enemyAdjacentCount`). */
            enemyAdjacentCount: number;
        }
        const snapshotPreTurnVictimStatus = (
            opposingLiving: CombatActor[]
        ): Map<string, PreTurnVictimStatusSnapshot> =>
            new Map(
                opposingLiving.map((v) => {
                    const dots = carriedDotStacks(v);
                    return [
                        v.id,
                        {
                            enemyDebuffNames: enemyDebuffNamesForTarget(v),
                            enemyBuffNames: selfBuffNamesForOwners(statusEngine, [v.id]),
                            enemyBuffCount: actorBuffCount(statusEngine, v.id),
                            enemyHpPct: (() => {
                                const maxHp = maxHpOf(v.id);
                                return maxHp > 0
                                    ? Math.max(0, Math.min(100, (100 * v.currentHp) / maxHp))
                                    : 100;
                            })(),
                            enemyDebuffCount:
                                ownerDebuffCount(statusEngine, v.id) + carriedDebuffEntries(v),
                            enemyDotCount: dots,
                            enemyAdjacentCount: bySide(v.side).adjacentAllyIdsFor(v.id).length,
                        },
                    ];
                })
            );
        /** A struck victim's `enemy-type` class for the per-victim refolds below (`roleClassOf`). */
        const victimEnemyType = roleClassOf;
        /**
         * `primaryCtx` with every subject that describes THE ENEMY re-pointed at `victim`: its
         * buffs (count and names), debuffs (count and names), DoT entries, adjacent units, HP and
         * role class — all read from the pre-turn snapshot (owner rulings 3 and 4: a per-enemy
         * reading is each struck enemy's own). A field the primary ctx leaves absent (the
         * no-target / DPS sentinels) stays absent. The one victim ctx both per-victim refolds
         * (`perVictimOutgoingDeltaPct`, `perVictimScalingDeltaPct`) score against.
         */
        const victimReadingCtx = (
            primaryCtx: ConditionContext,
            snap: PreTurnVictimStatusSnapshot,
            victim: CombatActor,
            castNamesBeforeDamage: CastNamesBeforeDamage | undefined
        ): ConditionContext => ({
            ...primaryCtx,
            enemyBuffNames: snap.enemyBuffNames,
            ...(primaryCtx.enemyBuffCount !== undefined
                ? { enemyBuffCount: snap.enemyBuffCount }
                : {}),
            ...(primaryCtx.enemyDebuffNames !== undefined
                ? {
                      enemyDebuffNames: [
                          ...snap.enemyDebuffNames,
                          ...(castNamesBeforeDamage?.get(victim.id) ?? []).filter(
                              (n) => !snap.enemyDebuffNames.includes(n)
                          ),
                      ],
                  }
                : {}),
            ...(primaryCtx.enemyDebuffCount !== undefined
                ? { enemyDebuffCount: snap.enemyDebuffCount }
                : {}),
            ...(primaryCtx.enemyDotCount !== undefined
                ? { enemyDotCount: snap.enemyDotCount }
                : {}),
            ...(primaryCtx.enemyAdjacentCount !== undefined
                ? { enemyAdjacentCount: snap.enemyAdjacentCount }
                : {}),
            ...(primaryCtx.enemyHpPct !== undefined ? { enemyHpPct: snap.enemyHpPct } : {}),
            enemyType: victimEnemyType(victim),
        });
        /** Per-victim outgoing-damage and crit-power deltas (percentage points) vs the
         *  attacker-fixed scalars folded once against the bound target. */
        interface PerVictimOutgoingDelta {
            outgoingDamage: number;
            critDamage: number;
        }
        const NO_OUTGOING_DELTA: PerVictimOutgoingDelta = { outgoingDamage: 0, critDamage: 0 };
        const perVictimOutgoingDeltaPct = (
            perVictimOutgoing: PlayerTurnResult['perVictimOutgoing'],
            preTurnStatus: Map<string, PreTurnVictimStatusSnapshot> | undefined,
            victim: CombatActor
        ): PerVictimOutgoingDelta => {
            if (!perVictimOutgoing) return NO_OUTGOING_DELTA;
            const { modifierAbilities, primaryCtx, boundTargetId, castNamesBeforeDamage } =
                perVictimOutgoing;
            if (modifierAbilities.length === 0) return NO_OUTGOING_DELTA; // nothing to re-fold
            // The bound target's own reading IS `primaryCtx`, so its delta is 0 by definition.
            if (victim.id === boundTargetId) return NO_OUTGOING_DELTA;
            // Defensive fallback: a victim absent from the snapshot (should never happen — the
            // snapshot covers the FULL opposing roster captured pre-turn) contributes delta 0
            // rather than crashing.
            const snap = preTurnStatus?.get(victim.id);
            if (!snap) return NO_OUTGOING_DELTA;
            const victimCtx = victimReadingCtx(primaryCtx, snap, victim, castNamesBeforeDamage);
            const full = modifierTotalsFromAbilities(modifierAbilities, victimCtx);
            const base = modifierTotalsFromAbilities(modifierAbilities, primaryCtx);
            return {
                outgoingDamage: full.outgoingDamage - base.outgoingDamage,
                critDamage: full.critDamage - base.critDamage,
            };
        };

        /**
         * Per-victim skill-multiplier delta for a scaled damage bonus — per-enemy count ("an
         * additional 25% damage for each debuff on the enemy", "for each buff on the enemy",
         * "for each Unit adjacent to the enemy"), named ("if the target is affected by Inferno")
         * or role ("if the target is a defender it instead deals 205% damage"), or a crit bonus
         * ("if a critical hit, deals an additional 90% damage" — Crucialis), which reads THIS
         * victim's own crit on the hit (`didCrit`, AoE rulings 10/13).
         * `positionalScalars.multiplierPct` scores the bonus once against the bound target; each
         * other struck enemy answers for itself (owner rulings 3 and 4), so this re-scores it
         * against `victimReadingCtx` and returns the difference.
         */
        const perVictimScalingDeltaPct = (
            perVictimScaling: PlayerTurnResult['perVictimScaling'],
            preTurnStatus: Map<string, PreTurnVictimStatusSnapshot> | undefined,
            victim: CombatActor,
            didCrit: boolean
        ): number => {
            if (!perVictimScaling) return 0;
            const { scalingAbility, primaryCtx, boundTargetId, castNamesBeforeDamage } =
                perVictimScaling;
            // The bound target's own reading IS `primaryCtx` (which also sees what this cast
            // landed on it ahead of its damage clause), so its delta is 0 by definition.
            if (victim.id === boundTargetId) return 0;
            const snap = preTurnStatus?.get(victim.id);
            if (!snap) return 0;
            const readsOwnCrit =
                primaryCtx.roundCrit !== undefined &&
                scalingAbility.conditions.some((c) => c.subject === 'self-crit');
            const victimCtx = victimReadingCtx(primaryCtx, snap, victim, castNamesBeforeDamage);
            return (
                scaledBonus(
                    scalingAbility,
                    readsOwnCrit ? { ...victimCtx, roundCrit: didCrit } : victimCtx
                ) - scaledBonus(scalingAbility, primaryCtx)
            );
        };

        /**
         * ONE victim's defensive profile for a positional damage read.
         *
         * The one profile builder `drivePositionalApply` and the passive-slot instance share, so
         * the passive-slot instance resolves against the SAME per-victim modifier state the
         * firing hit does rather than growing a second, drifting copy. Direction-agnostic:
         * `victimIncomingModifiers(v.id)` keys the victim's own store whether it is an enemy
         * or a player.
         */
        const victimDefenseProfileOf = (
            v: CombatActor,
            opts: {
                scheduledEnemyEffects?: SelectedGameBuff[];
                perVictimOutgoing?: PlayerTurnResult['perVictimOutgoing'];
                preTurnVictimStatus?: Map<string, PreTurnVictimStatusSnapshot>;
                /** See `victimIncomingModifiers`' `includeExposed`. Default true. */
                includeExposed?: boolean;
                /** `false` mitigates on the victim's own defence stat, skipping
                 *  `substitutedDefenceFor` entirely (Meatshield's substitute AND FrontLine's
                 *  shielded defence bonus). Default true. */
                substituteDefence?: boolean;
            }
        ): VictimDefenseProfile => {
            const m = victimIncomingModifiers(
                v.id,
                opts.scheduledEnemyEffects,
                opts.includeExposed ?? true
            );
            const outgoingDelta = perVictimOutgoingDeltaPct(
                opts.perVictimOutgoing,
                opts.preTurnVictimStatus,
                v
            );
            return {
                // Meatshield defense-substitution (approximation) — see the
                // substitutedDefenceFor doc comment above for the full rule.
                defence:
                    (opts.substituteDefence ?? true)
                        ? /* eslint-disable no-restricted-syntax -- base defence; the defence modifier and flat channels are applied separately via defenceModifierPct and defenceFlat */
                          substitutedDefenceFor(v, v.stats.defence)
                        : v.stats.defence,
                /* eslint-enable no-restricted-syntax */
                // Per-victim defense-debuff sourcing (was hardcoded 0).
                // Addendum A2: ALSO the victim's own self-sourced defence modifiers (Defense Up,
                // and by the A5 ruling the negative Overload/Supercharged half) — see the
                // `selfDefense` block in victimIncomingModifiers for why they ride this channel
                // rather than being folded into `defence` above.
                // Direction-agnostic — v.id keys the victim's own enemy-debuff AND self-buff
                // stores regardless of side.
                defenceModifierPct: m.enemyDefenseModifier,
                defenceFlat: m.defenceFlat,
                // Per-victim incoming-damage modifier; combines
                // enemy-debuff (Out. Damage Up) AND victim's own self-buffs (Inc. Damage
                // Down/Up). Attacker-sourced scalars (outgoing buff, pen) stay attacker-fixed.
                incomingDamageModifierPct: m.incomingDamageModifier,
                // #358 ADDENDUM 3 (C2): the victim-side half of that same sum, so
                // `victimHitDamageParts` can strip it from the PRE-mitigation axis only. `damage`
                // still folds the whole mixed channel — this field never touches it.
                victimSideIncomingPct: m.victimSideIncomingModifier,
                affinity: v.affinity ?? 'antimatter',
                // This footprint victim's own enemy-status- or role-gated outgoing-modifier and
                // crit-power deltas vs the attacker-fixed positionalScalars terms.
                outgoingDamageDeltaPct: outgoingDelta.outgoingDamage,
                critDamageDeltaPct: outgoingDelta.critDamage,
                // This victim's 'Defensive Affinity Override' (Isha/Nayra) forces
                // the incoming attacker to affinity DISADVANTAGE against it. Detected per
                // victim (anchor AND covered) via the victim's own self-buff store — the
                // positional counterpart to playerTurn's `victimHasDefensiveOverride`.
                forceAffinityDisadvantage: selfBuffNamesForOwners(statusEngine, [v.id]).includes(
                    'Defensive Affinity Override'
                ),
            };
        };

        // Shared positional-apply driver — the ONE place the attack
        // sites (focus / walked-team / enemy) drive `applyPositionalDamage`. Each site has
        // already GATED (isPositional + non-null target/pattern/positionalScalars) and computed
        // its own `positional` flag (also used for credit suppression); this helper just runs the
        // per-victim apply against the resolved inputs. What differs per site is parameterized:
        //  - `scalars`/`hitCrits` — sourced from that site's turn result,
        //  - `pattern`/`target` — that actor's parsed pattern + parsed target,
        //  - `opposingLiving` — focus/team → enemyAttackerActors; enemy → allPlayerActors,
        //  - `applyToVictim` — focus/team → applyOutgoingToEnemy; enemy → applyIncomingToTarget,
        //  - `acting` — the firing actor's position / targeting bypasses / id (for provokerOf).
        // `defenseProfileOf` is the same at every site: it is wired to
        // victimIncomingModifiers, which reads the victim's OWN per-actor enemy-debuff store AND
        // the victim's own self-buff store (both channels: scheduled + ability payload).
        // Direction-agnostic: victimIncomingModifiers(v.id) works for ENEMY victims
        // (focus/team site) and PLAYER victims (enemy site) alike.
        // No emitHit: this pure driver emits nothing. On the positional path runPlayerTurn defers
        // its `ability-performed` to the engine, which emits one per SUB-ATTACK from the outcomes
        // this driver returns (see drivePositionalTurnApply's interleaved emission block).
        // Per-HIT event fidelity below the sub-attack — one event per (hit, victim) pair — remains
        // a documented follow-up.
        //
        // The status store's application sequence as the acting ship's current skill began
        // (`buildTurnArgs`), handed to its firing hits' Echoing Burst gather
        // (`gatherDirectHitIntoAccumulators`'s `castStartSeq`).
        let castStartSeq: number | undefined;
        const drivePositionalApply = (args: {
            scalars: AttackerDamageScalars;
            // hitCrits is co-populated with positionalScalars (both are set iff a damage
            // ability fired), so the `?? []` below is DEFENSIVE only — never empty when scalars != null.
            hitCrits?: boolean[];
            pattern: ParsedPattern;
            target: ParsedTarget;
            actingPosition: Position;
            /** The acting actor's targeting bypasses (`targetingBypassesOf`). */
            bypasses: ReturnType<typeof targetingBypassesOf>;
            actingId: string;
            /** The cast's turn-start target (`selectTurnTarget`): its first hit's anchor
             *  (`applyPositionalDamage`'s `firstAnchorId`) and its Concentrate Fire pick. */
            castTargetId?: string;
            /** The cell of `castTargetId` the cast is aimed at (`applyPositionalDamage`'s
             *  `firstAnchorCell`). */
            castTargetCell?: Position;
            /** `PositionalTurnSel.castTargetableIds`. */
            castTargetableIds?: string[];
            opposingLiving: CombatActor[];
            /** This turn's landed scheduled enemy effects, from the acting
             *  `PlayerTurnResult`. Feeds `defenseProfileOf` so the per-victim damage read honours
             *  the same landing/resist decision the turn's reporting fold made. */
            scheduledEnemyEffects?: SelectedGameBuff[];
            applyToVictim: (
                victim: CombatActor,
                damage: number,
                /** The victim is a primary target of the sub-attack — forwarded into
                 *  `cause.isPrimaryTarget`. */
                isPrimary?: boolean,
                /** The victim-side factors already folded into `damage` for this victim —
                 *  forwarded into `cause.redirectBasis` so the Protection cascade divides by the
                 *  factors that were applied instead of re-deriving them. */
                redirectBasis?: RedirectBasis,
                /** #358 ADDENDUM 2 — the pre-defence twin of `damage`. */
                preMitigation?: number,
                /** The hit as thrown — forwarded into `cause.reflectBase`. */
                reflectBase?: number
            ) => VictimDamageOutcome;
            // Per-victim leech: OPTIONAL per-direction hook. drivePositionalApply is ONE
            // helper shared by every site (focus / team / enemy); since standing (player→
            // enemy) and taken (enemy→player) leech need opposite logic, each site supplies its
            // own callback rather than branching inside the shared inline path.
            // `drivePositionalTurnApply` always supplies one (it takes the per-site callback as
            // a required parameter), so every cast site is wired.
            // The trailing `subAttackIndex` mirrors applyPositionalDamage's own callback
            // contract; it is repeated here because this engine-side wrapper declares its OWN
            // args type. Trailing and optional, so callers that ignore it keep compiling.
            onVictimResolved?: (
                victim: CombatActor,
                damage: number,
                outcome: VictimDamageOutcome,
                didCrit: boolean,
                subAttackIndex: number,
                isAnchor: boolean,
                isPrimary: boolean
            ) => void;
            // Repeated here for the same reason as `onVictimResolved`'s trailing param: this
            // engine-side wrapper declares its OWN args type, so applyPositionalDamage's
            // `onVictimPreImpact` hook is un-typeable by an engine caller until it is repeated
            // here. See that hook's doc (positionalApply.ts) for its AT-IMPACT timing contract.
            onVictimPreImpact?: (
                victim: CombatActor,
                isAnchor: boolean,
                subAttackIndex: number,
                isPrimary: boolean
            ) => void;
            // Per-victim crit resolver (per-victim crit). The anchor victim reuses hitCrits[h];
            // each COVERED footprint victim rolls the attacker's crit gate at ITS OWN affinity-
            // capped rate via this callback. Unsupplied → every victim uses hitCrits[h]. Each
            // call site supplies the firing turn's rollVictimCrit.
            rollVictimCrit?: (victim: CombatActor, subAttackIndex?: number) => boolean;
            // This turn's enemy-status-gated outgoing-modifier ingredients
            // (modifierAbilities + primaryCtx), forwarded from `turn.perVictimOutgoing`.
            // Unsupplied/undefined → perVictimOutgoingDeltaPct short-circuits to 0 for every
            // victim.
            perVictimOutgoing?: PlayerTurnResult['perVictimOutgoing'];
            // This turn's firing count-scaled bonus, forwarded from `turn.perVictimScaling`.
            // Firing hit only — the passive-slot instance has its own multiplier.
            perVictimScaling?: PlayerTurnResult['perVictimScaling'];
            // The PRE-TURN per-victim status snapshot (captured by the
            // call site via `snapshotPreTurnVictimStatus` BEFORE `runPlayerTurn` ran this turn),
            // keyed by victim id. Required for a non-zero delta — see the causality note above
            // perVictimOutgoingDeltaPct. Unsupplied → delta stays 0 for every victim.
            preTurnVictimStatus?: Map<string, PreTurnVictimStatusSnapshot>;
            // applyPositionalDamage's sub-attack boundary hooks, forwarded verbatim
            // below. Repeated here for the same reason as `onVictimResolved`'s trailing param:
            // this engine-side wrapper declares its OWN args type, so a hook that exists on
            // applyPositionalDamage is un-typeable by an engine caller until it is repeated here.
            // Unsupplied by a caller → no boundary work.
            onSubAttackStart?: (sub: SubAttackBoundary) => void;
            onSubAttackEnd?: (sub: SubAttackBoundary) => void;
            onSubAttackSettled?: (outcome: SubAttackOutcome) => void;
            attackerStanding?: () => boolean;
        }): {
            anyCrit: boolean;
            critPairs: number;
            critVictimIds: string[];
            // The per-sub-attack outcomes applyPositionalDamage returns, forwarded verbatim.
            // Callers emit one `ability-performed` per entry.
            subAttacks: SubAttackOutcome[];
        } => {
            // ONE amplification verdict per (ability, sub-attack), for THIS cast only.
            // A multi-hit skill is N consecutive attacks, each
            // drawing its own roll (R1); an AoE footprint is ONE attack whose victims share a
            // single roll (R3). Declared here, per cast — `drivePositionalApply` runs once per cast
            // — so a later turn's sub-attack 0 can never reuse this turn's verdict.
            //
            // Drawn LAZILY, from inside `outgoingAmplificationForHit`, which checks `conditionMet`
            // before it calls `rollProc`. That is what preserves "eligibility gates the gate": a
            // sub-attack whose every victim is ineligible (nothing crit / no higher-attack target)
            // still advances nothing. It is also why the roll cannot simply be hoisted into
            // runPlayerTurn — eligibility for 'amplify-vs-higher-attack' is per victim, and on this
            // path so is crit.
            const ampVerdictBySubAttack = new Map<string, boolean>();
            // This is the ONE deferred (positional) apply path — reflects fired here must
            // buffer their log row until emitDeferredAbilityPerformed creates the attack entry
            // (see the deferReflectLogs doc above applyVictimDamage). try/finally so the flag
            // always clears, even if applyPositionalDamage throws.
            deferReflectLogs = true;
            try {
                return applyPositionalDamage({
                    hitCrits: args.hitCrits ?? [],
                    scalars: args.scalars,
                    pattern: args.pattern,
                    actorPosition: args.actingPosition,
                    target: args.target,
                    opposingLiving: args.opposingLiving,
                    statusOf: statusLookupFor(args.opposingLiving),
                    acting: {
                        ...args.bypasses,
                        provokedBy: provokerOf(statusEngine, args.actingId),
                        attackerId: args.actingId,
                        concentrateFirePickId: args.castTargetId,
                    },
                    firstAnchorId: args.castTargetId,
                    firstAnchorCell: args.castTargetCell,
                    firstTargetableIds: args.pattern.modifiers.targetable
                        ? args.castTargetableIds
                        : undefined,
                    defenseProfileOf: (v, didCrit) => ({
                        ...victimDefenseProfileOf(v, {
                            scheduledEnemyEffects: args.scheduledEnemyEffects,
                            perVictimOutgoing: args.perVictimOutgoing,
                            preTurnVictimStatus: args.preTurnVictimStatus,
                        }),
                        multiplierDeltaPct: perVictimScalingDeltaPct(
                            args.perVictimScaling,
                            args.preTurnVictimStatus,
                            v,
                            didCrit
                        ),
                    }),
                    // Stamp the sub-attack under application so the funnel's deferred
                    // LOG buffers (reflect rows + consequence twins) can be drained per sub-attack
                    // rather than all under the first attack row. Save/restore rather than clear:
                    // a reflect proc re-enters the funnel from INSIDE this call and still belongs
                    // to the same sub-attack.
                    applyToVictim: (
                        victim,
                        damage,
                        _isAnchor,
                        subAttackIndex,
                        redirectBasis,
                        preMitigation,
                        isPrimary,
                        reflectBase
                    ) => {
                        const prevSubAttack = currentSubAttackIndex;
                        const prevWholeBattlefield = wholeBattlefieldHit;
                        currentSubAttackIndex = subAttackIndex;
                        wholeBattlefieldHit = isWholeBattlefieldPattern(args.pattern);
                        try {
                            return args.applyToVictim(
                                victim,
                                damage,
                                isPrimary,
                                redirectBasis,
                                preMitigation,
                                reflectBase
                            );
                        } finally {
                            currentSubAttackIndex = prevSubAttack;
                            wholeBattlefieldHit = prevWholeBattlefield;
                        }
                    },
                    // Pure ACCUMULATOR (not a bus emit): record per-victim damage into the
                    // per-round map so the RoundData row can expose perTargetDamage. Shared by
                    // every positional cast site, so it lives here.
                    // §4.5 NOTE: the Stasis break is NOT wired here. Every positional victim,
                    // anchor and covered alike, is MARKED from `onVictimPreImpact` inside
                    // `drivePositionalTurnApply`. Only the covered mark is RESOLVED there too (the
                    // unconditional drain into `stasisBreakPending` right after the walk); the
                    // anchor's mark is handed back to the call site, which resolves it via
                    // `resolveAnchorStasisBreak` after this drive returns.
                    emitHit: (victim, damage) => {
                        roundPerTargetDamage.set(
                            victim.id,
                            (roundPerTargetDamage.get(victim.id) ?? 0) + damage
                        );
                        // args.actingId (closed over from drivePositionalApply's
                        // caller) is the firing attacker for every footprint victim (anchor AND
                        // covered) this hit landed on.
                        creditDealt(args.actingId, victim.id, damage);
                        // A firing hit is direct damage on this victim, so an Echoing Burst on it
                        // gathers it — on every cast site, both sides — unless this same skill
                        // applied that Echoing Burst (its damage is written first).
                        gatherDirectHitIntoAccumulators(victim, damage, castStartSeq);
                    },
                    // E2: forward the per-direction leech hook (unsupplied by all current callers).
                    onVictimResolved: args.onVictimResolved,
                    // Forward the AT-IMPACT per-victim hook verbatim.
                    onVictimPreImpact: args.onVictimPreImpact,
                    // Forward the sub-attack boundary hooks (the per-sub-attack debuff landing).
                    onSubAttackStart: args.onSubAttackStart,
                    onSubAttackEnd: args.onSubAttackEnd,
                    onSubAttackSettled: args.onSubAttackSettled,
                    attackerStanding: args.attackerStanding,
                    // Per-victim crit: forward the firing turn's per-victim crit resolver.
                    rollVictimCrit: args.rollVictimCrit,
                    // Per-victim, per-sub-hit incoming reductions and the attacker's crit
                    // penalty (read `hitReductionFor`).
                    incomingReductionFor: (victim, didCrit) =>
                        hitReductionFor(args.actingId, victim.id, didCrit),
                    // Armed next-crit crit power (Synaptic Resonance): the first crit hit this
                    // actor lands spends it, whichever victim or sub-attack that is.
                    critPowerBonusFor: (_victim, didCrit) =>
                        didCrit ? spendNextCritPower(args.actingId) : 0,
                    // Attacker-side outgoing amplification (Menace/Giant Slayer), per footprint
                    // victim per sub-hit. outgoingAmplificationForHit returns 0 for attackers with no
                    // outgoing-amplification ability.
                    outgoingAmplificationFor: (victim, didCrit, subAttackIndex) => {
                        // Fast path: skip the per-victim effectiveStatsOf folds when the attacker has no
                        // outgoing-amplification ability (the overwhelmingly common case) — matches the
                        // aggregate path's `ampAbilities.length > 0` guard, and returns the same 0
                        // the fold would.
                        const outs = outgoingAbilitiesOf(args.actingId);
                        if (outs.length === 0) return 0;
                        const attacker = allActorsById.get(args.actingId);
                        if (!attacker) return 0;
                        return outgoingAmplificationForHit(
                            outs,
                            {
                                didCrit,
                                targetHigherAttack: liveAttackOf(victim) > liveAttackOf(attacker),
                            },
                            (abilityId, chance) => {
                                // The verdict belongs to the SUB-ATTACK, not to this victim —
                                // one roll decides *whether*, each victim decides *if it qualifies*
                                // (its own `conditionMet`, checked before this closure is reached).
                                // `subAttackIndex` is optional on the callback contract; `?? 0`
                                // makes a caller that omits it behave as the single sub-attack it
                                // is. Scoped to `ampVerdictBySubAttack`, which is per cast.
                                const key = `${abilityId}:${subAttackIndex ?? 0}`;
                                const cached = ampVerdictBySubAttack.get(key);
                                if (cached !== undefined) return cached;
                                const verdict = rollRateGate(
                                    procChanceGates,
                                    `${args.actingId}:${abilityId}`,
                                    chance
                                );
                                ampVerdictBySubAttack.set(key, verdict);
                                return verdict;
                            }
                        );
                    },
                });
            } finally {
                deferReflectLogs = false;
            }
        };

        // ── The passive-slot damage instance's own positional apply ──────────────────────
        /**
         * ONE cast's PASSIVE-SLOT damage instance (`PlayerTurnResult.passiveSlotHit`) — the design
         * notes for the pair below (`passiveSlotPattern` + `stagePassiveSlotHit`).
         *
         * WHY THIS EXISTS. The always-active passive slot can carry its own gated `damage`
         * ability — Judge's "At the start of the round, this Unit deals 60% damage to all enemies
         * with less than 50% HP". `runPlayerTurn` computes it and folds it into the aggregate
         * `directDamage`, which is the whole story on a NON-positional cast. On a POSITIONAL cast
         * the scalar direct credit is suppressed and the round's damage is re-derived from the
         * per-victim apply — whose payload is the FIRING skill's `positionalScalars`. The passive
         * instance reached neither channel: computed, then dropped (measured, Judge fixture:
         * round-4 `directDamage` 23000 where the pre-positional engine reported 29000).
         *
         * FOOTPRINT / TARGETING — the design call, and it is NOT the firing hit's.
         * The instance resolves its OWN footprint from the passive damage ability's OWN `target`.
         * Justification, against the ability's own targeting data rather than against what makes
         * one fixture pass:
         *   1. `target` is a field of the ABILITY, and the two disagree in the real kit: Judge's
         *      passive is `all-enemies` while its firing skill is single-`enemy`. Honouring the
         *      firing hit's footprint would silently rewrite "all enemies" to "one enemy".
         *   2. A PATTERN belongs to a SLOT, not to the ship — `activePattern` and `chargedPattern`
         *      are separate columns of the targeting data, and the passive slot has neither.
         *      Inheriting the firing slot's pattern would make a passive's reach depend on whether
         *      the ship happened to fire its active or its charged skill this round, which is not
         *      a property of the passive at all.
         *   3. It is wrong in BOTH directions, so "share the footprint" cannot be rescued by the
         *      single-target case: an AoE firing cast would also spread a `target: 'enemy'`
         *      passive across the whole footprint, at half damage on covered cells.
         * The multi-victim test pins both directions.
         *
         * A DIRECT HIT (owner rulings R36 / R168: every hit is direct damage, a passive's
         * included). Each victim's hit runs the same consequences as a counter or reactive proc
         * (`landReactiveHit`): it emits `attacked` (with a `reactiveHitId`), so "when directly
         * damaged" reactions fire on it; it lowers a stasised victim's Stasis by one turn
         * (R40/R67), except a Stasis this same cast wrote and left standing (R9,
         * `castStasisStandsOn`); and it may spend the victim's primary-target allowance (R92, via
         * `aimReactiveHit` — on the cast's anchor the firing hit has already spent it, so this hit
         * is not primary there). It emits no `ability-performed` and fires no outgoing rider: the
         * log shows it through its own `passive-slot-damage`, folded into the cast's row for that
         * victim (buildCombatLog skips an `attacked` carrying a `reactiveHitId`). Crit is NOT
         * re-decided here — `hit.didCrit` was fixed in `runPlayerTurn` (`noCrit` honoured,
         * otherwise the round's own draw reused) and every footprint victim reuses that ONE
         * outcome, so NO CRIT DRAW is added.
         *
         * WHAT ELSE IT DRAWS AND PROVOKES. It goes through the real per-victim funnel
         * (`tb.applyToVictim` → `applyOutgoingToEnemy`, which passes `byDirectDamage: true`) and
         * the real per-victim defence profile, so shields, Barrier, Cheat Death, Protection and
         * the per-victim credit channel (`perTargetDealt`) all see it like any other damage
         * source. Concretely, against a victim that carries one:
         *   • an `incoming-block` ability — the instance ADVANCES that victim's
         *     `directIntakeIndex` (so it counts as an nth direct hit for `nth-hit-2plus`) and
         *     ROLLS a `makeRateGate` draw on the victim's own `<id>:proc` sub-stream, which can
         *     also spend an `oncePerRound` block. Both are pinned in
         *     `passiveSlotDamageFootprint.integration.test.ts`.
         *   • a `damage-reflection` ability — the instance does not set `isReflected`, so it
         *     PROVOKES thorns back at the attacker exactly as the firing hit does; a
         *     `requirePrimaryTarget` reflect (Nosorog) reads the same `aim` answer as `attacked`.
         *
         * LEECHES: the victim's damage-taken shields ride `landReactiveHit` (R140: Quixilver's
         * fires on a passive hit; Malvex's only when the hit is primary); the actor's standing
         * damage-dealt leech is `payReactiveHitLeech` (R144).
         *
         * KNOWN GAP, corpus-bounded today and deliberately UNFIXED here:
         *   A CAST WITH NO FIRING-SLOT DAMAGE ABILITY LOSES ITS PASSIVE INSTANCE ENTIRELY.
         *       Every call site is inside the `positional` branch, and that gate requires
         *       `turn.positionalScalars != null` — the FIRING skill's scalars. A ship whose active
         *       or charged slot carries no `damage` ability therefore never reaches this helper,
         *       and its passive-slot damage is dropped exactly as it was before D6 (the scalar
         *       direct credit is suppressed on a positional run either way). Corpus-inert today:
         *       no shipped kit pairs a damage-dealing passive slot with a damage-less firing slot.
         *
         * It does NOT set `deferReflectLogs`: with no `ability-performed` of its own there is no
         * later row for a buffered reflect to attach to, so a reflect it provokes prints where it
         * happens — the same treatment every non-positional apply gives one.
         *
         * Team-symmetric: ONE helper, called from the focus, walked-team and enemy cast sites with
         * that site's own `tb`.
         */
        const passiveSlotPattern = (abilityTarget: PassiveSlotHit['target']): ParsedPattern => {
            switch (abilityTarget) {
                // The whole opposing board, every occupied cell at ORIGIN role (full damage) —
                // `resolveCells` special-cases shape 'all' and ignores the anchor's geometry.
                case 'all-enemies':
                    return ALL_ENEMIES_PATTERN;
                // ONE enemy: the actor's own resolved anchor. The selector targets
                // (`enemy-most-buffs` / `enemy-highest-attack` / `enemy-highest-speed`) also name
                // exactly one enemy; picking WHICH one needs the drain-time selector machinery in
                // triggers.ts, and every corpus ship carrying one of them fires it through a
                // REACTIVE trigger that already goes through that machinery, so the anchor is both
                // the conservative answer and today's behaviour for them.
                // `adjacent-enemies` / `target-and-adjacent-enemies` genuinely name more than one,
                // but their spread scaling (full or covered-half) is unverified in-game and no
                // corpus passive reaches here with one — they keep today's single-anchor magnitude
                // rather than gaining an invented footprint.
                // Ally-facing targets cannot occur on a `damage` ability; they resolve to the
                // anchor too rather than being silently dropped.
                case 'enemy':
                case 'enemy-most-buffs':
                case 'enemy-highest-attack':
                case 'enemy-highest-speed':
                case 'enemy-highest-defense':
                case 'own-row-front-enemy':
                case 'adjacent-enemies':
                case 'target-and-adjacent-enemies':
                case 'self':
                case 'ally':
                case 'all-allies':
                case 'lowest-hp-ally':
                case 'adjacent-allies':
                    return DEFAULT_BASE_PATTERN;
                default: {
                    // Exhaustiveness guard: a new AbilityTarget variant must be classified here
                    // explicitly rather than silently inheriting a footprint. Ability configs are
                    // user-persisted and unvalidated on read, so a stale/imported config can carry
                    // a target string outside the union at runtime, defeating the compile-time
                    // `never` check — `return _exhaustive` would then hand back that raw string
                    // mistyped as `ParsedPattern`, and a downstream `resolveCells` reading
                    // `.shape`/`.cells` off a string silently yields an empty footprint. Throw
                    // instead: same compile-time exhaustiveness strength, loud instead of silent.
                    const exhaustive: never = abilityTarget;
                    throw new Error(
                        `passiveSlotPattern: unhandled AbilityTarget ${String(exhaustive)}`
                    );
                }
            }
        };
        /**
         * Stage ONE cast's passive-slot instance: RESOLVE its footprint now (before the firing
         * hit lands), return the thunk that APPLIES it afterwards. `undefined` when the instance
         * finds nobody — the caller then has nothing to run.
         *
         * WHY THE SPLIT — the "one turn, one board" invariant. The passive instance and the
         * firing hit are two damage instances of the SAME turn, and neither may gate the other:
         *   • resolve BEFORE, so the firing hit's kill cannot make the passive whiff;
         *   • apply AFTER, so the passive's own kill cannot make the firing hit whiff.
         * That is exactly the invariant the pre-positional engine had for free — it folded both
         * into one `directDamage` lump against one sink, so a lethal round paid out BOTH. Either
         * plain ordering loses one of them on the killing round, and the Judge fixture measures
         * it: firing-first reports 23000 for the final round, passive-first reports 6000, and both
         * of those are the same defect this split exists to remove, merely relocated. The engine's
         * usual live re-resolution (a multi-hit cast's later sub-attacks, `applyPerVictimDetonation`
         * skipping a victim that died to the firing hit) is a WITHIN-CAST rule — R1's "N
         * consecutive full-walk attacks" — and the passive slot is not part of the cast.
         *
         * Overkill is booked, as everywhere else on this path: the pre-positional lump credited
         * the whole 29000 against a 2000-HP enemy too.
         */
        const stagePassiveSlotHit = (
            actor: CombatActor,
            tb: TurnBindings,
            anchor: CombatActor,
            /** The cell of `anchor` the turn is aimed at (`selectTurnTarget`'s `tgtCell`). */
            anchorCell: Position | undefined,
            hit: PassiveSlotHit,
            profileOpts: {
                scheduledEnemyEffects?: SelectedGameBuff[];
                perVictimOutgoing?: PlayerTurnResult['perVictimOutgoing'];
                preTurnVictimStatus?: Map<string, PreTurnVictimStatusSnapshot>;
            },
            /** The cast's own Stasis record (`PlayerTurnResult.castStasisStandsOn`): a Stasis this
             *  cast wrote and left standing is not shortened by its own passive hit (R9). */
            castStasisStandsOn: (victimId: string) => boolean
        ): (() => void) | undefined => {
            // The turn's already-resolved anchor IS the turn-start resolution (selectTurnTarget ran
            // before runPlayerTurn). A cast whose selection fell back to the position-less legacy
            // sink has no board anchor, so the instance simply whiffs.
            if (anchor.position === undefined || anchorCell === undefined) return undefined;
            const victims = footprintVictims(
                passiveSlotPattern(hit.target),
                anchorCell,
                tb.opposingRoster
            );
            if (victims.length === 0) return undefined;
            return () => {
                for (const { victim, roleScale } of victims) {
                    // Read the profile ONCE and derive both the hit and the mitigation factor from
                    // it, exactly as the firing hit's positional loop does — so the factor handed
                    // to `applyToVictim` is provably the one baked into `damage`.
                    const defenseProfile = victimDefenseProfileOf(victim, profileOpts);
                    const slotReduction = hitReductionFor(actor.id, victim.id, hit.didCrit);
                    const damageParts = victimHitDamageParts(
                        hit.didCrit
                            ? {
                                  ...hit.scalars,
                                  effectiveCritDamage:
                                      hit.scalars.effectiveCritDamage +
                                      spendNextCritPower(actor.id),
                              }
                            : hit.scalars,
                        defenseProfile,
                        hit.didCrit,
                        roleScale,
                        slotReduction.parts,
                        slotReduction.attackerCritPenaltyPct
                    );
                    const damage = damageParts.damage;
                    if (!(damage > 0)) continue;
                    // Read before the funnel, as a counter or proc reads them: the Stasis this hit
                    // meets (earlier hits' queued reductions land first) and its primary-target
                    // allowance (R92).
                    spendStasisHits(victim.id);
                    // Part of the cast: a Stasis this cast wrote and left standing is spared, as
                    // the firing hit spares it (R9).
                    const stasisAtImpact =
                        attackBreaksStasis(actor) &&
                        isStasised(victim.id) &&
                        !castStasisStandsOn(victim.id);
                    const aim = aimReactiveHit(victim.id);
                    // 4th arg: this instance is a SECOND positional damage path into the funnel, so
                    // it owes the Protection cascade the same victim-side factors the firing hit
                    // hands down, or a protected victim mis-prices its protector's chunk.
                    const outcome = tb.applyToVictim(
                        victim,
                        damage,
                        aim.isPrimary,
                        {
                            defenceMitigation: victimDefenceMitigation(
                                defenseProfile,
                                hit.scalars.defensePenetrationPct
                            ),
                            incomingFactor: damageParts.incomingFactor,
                            didCrit: hit.didCrit,
                        },
                        // #358 ADDENDUM 2: the SECOND positional damage path into the funnel owes
                        // it the same pre-defence figure the firing hit hands down.
                        damageParts.preMitigation,
                        damageParts.reflectBase
                    );
                    // Credit the intake the funnel RECORDED, exactly as the firing hit's emitHit
                    // does — a Protection cascade / incoming block / DoT transform all move the
                    // number, and re-crediting the pre-funnel hit would double-count.
                    const booked = outcome.incomingBooked ?? damage;
                    const applied: AppliedVictimDamage = { ...outcome, incomingBooked: booked };
                    // The log row: folded into the cast's row for this victim (buildCombatLog), at
                    // what the victim took — after its incoming-block proc.
                    bus.emit({
                        type: 'passive-slot-damage',
                        attackerId: actor.id,
                        targetId: victim.id,
                        round: currentRound,
                        damage: loggedHitFigures(applied).amount,
                    });
                    if (booked > 1e-9) {
                        roundPerTargetDamage.set(
                            victim.id,
                            (roundPerTargetDamage.get(victim.id) ?? 0) + booked
                        );
                        creditDealt(actor.id, victim.id, booked);
                        // A passive-slot instance is direct damage on its victim, so an Echoing
                        // Burst there gathers it — with no `castStartSeq`, so an instance in the
                        // turn that applied the Echoing Burst IS gathered.
                        gatherDirectHitIntoAccumulators(victim, booked);
                    }
                    // The direct-hit consequences (R36/R168): primary allowance, Stasis
                    // reduction, the victim's damage-taken shields and repairs, and `attacked`.
                    landReactiveHit(
                        actor,
                        victim,
                        damage,
                        hit.didCrit,
                        applied,
                        stasisAtImpact,
                        false,
                        aim
                    );
                    // The actor's standing damage-dealt leech (R144).
                    payReactiveHitLeech(actor, applied);
                }
            };
        };

        // ── Deferred ability-performed emit helper ────────────────────────────────────
        // The ONE `ability-performed` emit shared by every positional cast site and the enemy
        // 0-damage fallback. The caller supplies
        // this event's crit identity — ONE SUB-ATTACK's `didCrit` /
        // `critVictimIds` on the interleaved path, or the cast-wide per-victim aggregate
        // (`anyCrit` / `critPairs`) on the nothing-landed and 0-damage fallbacks — so each site
        // only passes what it knows.
        //
        // A multi-hit skill is N consecutive full-walk attacks, so a positional cast
        // calls this ONCE PER SUB-ATTACK (see the interleaved emission block in
        // drivePositionalTurnApply) with that sub-attack's own damage slice and crit
        // identity. `damage` and `subAttack` are therefore explicit
        // parameters rather than being read off `dap`.
        const emitDeferredAbilityPerformed = (
            dap: NonNullable<PlayerTurnResult['deferredAbilityPerformed']>,
            // This event's damage. The cast's `dap.damage` (pre-funnel directDamage) for the
            // single-event paths; that same basis split across the emitting sub-attacks for a
            // multi-hit cast. Deliberately NOT SubAttackOutcome.damage, which is the post-funnel
            // `incomingBooked` sum — a different number, and changing the basis and the
            // cardinality in one change would conflate two behaviour moves.
            // The true delivered amount rides alongside as `deliveredDamage`.
            damage: number,
            didCrit: boolean,
            critHits: number,
            // The DISTINCT enemies this event critically hit (positionalApply's per-victim crit
            // identity). Carried on the event so an `on-ally-crit` reactive can route "that enemy"
            // to the enemies actually crit rather than the cast's SELECTED anchor (which may not
            // have crit at all in an AoE). Empty on the 0-damage fallback path (no apply ran).
            critVictimIds: string[],
            // Which sub-attack this event belongs to, for the deferred-log drain below AND as
            // the event's own sub-attack identity. Omitted on the single-event paths ⟹ drain
            // everything and emit no index.
            subAttack?: number,
            // This sub-attack's delivered damage. Omitted on the single-event paths, whose
            // consumers fall back to `damage`.
            deliveredDamage?: number,
            // Every victim this sub-attack struck. Omitted on the single-event paths, whose
            // consumers fall back to `[targetId]`.
            victimIds?: string[],
            // This sub-attack's primary targets (`SubAttackOutcome.primaryVictimIds`). Omitted on
            // the single-event paths, whose consumers fall back to `[targetId]`.
            primaryVictimIds?: string[]
        ) => {
            bus.emit({
                type: 'ability-performed',
                actorId: dap.actorId,
                targetId: dap.targetId,
                round: dap.round,
                abilityType: 'damage',
                damage,
                didCrit,
                ...(critHits > 0 ? { critHits } : {}),
                ...(critVictimIds.length > 0 ? { critVictimIds } : {}),
                // The OUTGOING reactive listeners stamp this onto the intents they enqueue, so
                // the drain (which runs after the sub-attack has finished) can gate per
                // sub-attack. Conditional spread → the single-event paths emit no index.
                ...(subAttack !== undefined ? { subAttackIndex: subAttack } : {}),
                ...(deliveredDamage !== undefined ? { deliveredDamage } : {}),
                ...(victimIds !== undefined && victimIds.length > 0 ? { victimIds } : {}),
                ...(primaryVictimIds !== undefined && primaryVictimIds.length > 0
                    ? { primaryVictimIds }
                    : {}),
                sourceSlot: dap.sourceSlot,
                didHit: true,
            });
            // The attack entry now exists — drain the reflect rows THIS sub-attack
            // buffered during the per-victim apply so buildCombatLog nests them UNDER this attack
            // (not a preceding charge/buff entry in the attacker's turn, nor under
            // an earlier sub-attack's row). No-op when none buffered.
            flushReflectLogs(subAttack);
        };

        // ── Unified per-actor turn resolvers ───────────────────────────────────────
        // Resolve the per-actor runtime / parsed target / parsed pattern uniformly so no
        // runPlayerTurn site hard-codes its own lookups.
        const runtimeFor = (a: CombatActor): PlayerActorRuntime => {
            if (a.side === 'enemy') return enemyPlayerRuntimeByActorId.get(a.id)!;
            if (a.kind === 'attacker') return attackerRuntime;
            return teamRuntimeById.get(a.id)!;
        };
        const parsedTargetFor = (a: CombatActor): ParsedTarget | undefined => {
            if (a.side === 'enemy') return enemyTargetById.get(a.id);
            if (a.kind === 'attacker') return input.target;
            return teamTargetById.get(a.id);
        };
        const parsedPatternFor = (a: CombatActor): ParsedPattern | undefined => {
            if (a.side === 'enemy') return enemyPatternById.get(a.id);
            if (a.kind === 'attacker') return input.pattern;
            return teamPatternById.get(a.id);
        };

        const parsedChargedPatternFor = (a: CombatActor): ParsedPattern | undefined => {
            if (a.side === 'enemy') return enemyChargedPatternById.get(a.id);
            if (a.kind === 'attacker') return input.chargedPattern ?? input.pattern;
            return teamChargedPatternById.get(a.id);
        };

        // The charged-skill TARGET-selection axis, mirroring parsedChargedPatternFor's
        // contract exactly (falls back to the active target when unset). Together with
        // parsedChargedPatternFor this drives BOTH the damage footprint AND target selection on
        // a charge-firing turn (willFireChargedFor below) at all three damage cast sites.
        const parsedChargedTargetFor = (a: CombatActor): ParsedTarget | undefined => {
            if (a.side === 'enemy') return enemyChargedTargetById.get(a.id);
            if (a.kind === 'attacker') return input.chargedTarget ?? input.target;
            return teamChargedTargetById.get(a.id);
        };

        // Predict whether THIS actor's turn will fire its CHARGED skill, using the
        // EXACT same predicate as runPlayerTurn's own action decision (playerTurn.ts:~1044 —
        // `hasChargedSkill && actor.charges >= chargeCount`). Safe to read here, BEFORE
        // runPlayerTurn is called: advanceChargeCadence (which consumes/resets the charge) runs
        // INSIDE runPlayerTurn, AFTER the decision, so the actor.charges value visible at each
        // engine cast site (before it calls runPlayerTurn) is the SAME value the decision reads.
        // Drives the charge-aware pattern/target resolution below at all three damage cast sites
        // + selectTurnTarget + the buildTurnArgs AoE-purge footprint.
        const willFireChargedFor = (a: CombatActor): boolean =>
            runtimeFor(a).hasChargedSkill && a.charges >= a.chargeCount;

        const sameSideLivingFor = (a: CombatActor): CombatActor[] =>
            actorsBySide(a.side).filter((x) => x.currentHp > 0);

        // An actor's figures when it inflicts a DoT or Bomb (owner ruling 2026-12-06: the stack
        // keeps them): its cast's, for a reaction to that cast (`castInfliction`); otherwise live
        // (`liveInflictionStatsOf`), with its own and its living allies' standing modifiers.
        const inflictionStatsFor = (id: string): InflictionStats | undefined => {
            const cast = castInfliction;
            if (cast?.actorId === id) return cast.stats;
            const a = allActorsById.get(id);
            if (!a) return undefined;
            return liveInflictionStatsOf(
                statusEngine,
                selfBuffLookup,
                a,
                liveStandingAttackModifiers(id),
                [a, ...sameSideLivingFor(a).filter((x) => x.id !== id)]
                    .map((x) => ({
                        x,
                        abilities:
                            x.id === id
                                ? livePassiveEntries(id, standingDotModifiersById.get(id) ?? [])
                                : (allAlliesModifierAbilitiesById.get(x.id) ?? []).filter(
                                      (ab) => !passiveSuppressedFor(x.id, ab)
                                  ),
                    }))
                    .filter((e) => e.abilities.length > 0)
                    .map((e) => ({
                        abilities: e.abilities,
                        sourceCritPower: effectiveStatsOf(statusEngine, selfBuffLookup, e.x)
                            .critDamage,
                    })),
                lastTurnCtxByActor.get(id)?.incomingDotPct ?? 0
            );
        };

        // ── Unified per-side turn bindings ─────────────────────────────────────────
        // Per-side values the runPlayerTurn sites diverge on. Decline is NOT one of them: it is
        // derived inside runPlayerTurn from the struck victim's currentHp. The credit/intake and
        // emit TAILS stay per-kind at each call site.
        interface TurnBindings {
            opposingRoster: CombatActor[];
            // #335: there is NO per-side fallback victim. An actor that resolves no living
            // positional victim runs a NO-VICTIM turn on either side. Do not reintroduce a
            // stand-in; the absence of a victim is the answer, and
            // `runPlayerTurn`/`buildTurnArgs` already speak it (contract §B).
            victimMaxHpFor: (tgt: CombatActor) => number;
            enemyTypeArg: EnemyBaseClass | undefined;
            enemyBuffNamesUnion: () => string[];
            // Count (not union) of opposing actors holding Stealth.
            stealthedEnemyCount: () => number;
            // Count of living OWN-SIDE actors holding a shield pool, this actor included.
            shieldedAllyCount: () => number;
            healEventOnly: boolean;
            // Matches drivePositionalApply's applyToVictim param type exactly. Returns the
            // resolved VictimDamageOutcome (both impls wrap applyOutgoingToEnemy /
            // applyIncomingToTarget, which surface it). The third
            // param forwards drivePositionalApply's isPrimary through to applyVictimDamage's
            // cause.isPrimaryTarget (the `requirePrimaryTarget` reflect gate). The fourth param
            // forwards the victim-side factors the positional loop already applied, so the
            // Protection cascade can divide by them rather than re-deriving them (see
            // `cause.redirectBasis`).
            applyToVictim: (
                victim: CombatActor,
                damage: number,
                isPrimary?: boolean,
                redirectBasis?: RedirectBasis,
                /** #358 ADDENDUM 2 — the pre-defence twin of `damage`. */
                preMitigation?: number,
                /** The hit as thrown — see applyVictimDamage's `cause.reflectBase`. */
                reflectBase?: number
            ) => VictimDamageOutcome;
        }
        const playerTurnBindings: TurnBindings = {
            opposingRoster: enemyAttackerActors,
            victimMaxHpFor: (tgt) => maxHpOf(tgt.id),
            enemyTypeArg: enemyType,
            enemyBuffNamesUnion: playerEnemyBuffNames,
            stealthedEnemyCount: playerStealthedEnemyCount,
            shieldedAllyCount: playerShieldedAllyCount,
            healEventOnly: false,
            applyToVictim: (victim, damage, isPrimary, redirectBasis, preMitigation, reflectBase) =>
                applyOutgoingToEnemy(
                    damage,
                    victim,
                    isPrimary,
                    redirectBasis,
                    preMitigation,
                    reflectBase
                ),
        };
        const enemyTurnBindings: TurnBindings = {
            opposingRoster: allPlayerActors,
            victimMaxHpFor: (tgt) => maxHpOf(tgt.id),
            enemyTypeArg: undefined,
            // Opposing side from the ENEMY's view = the player team, so `enemyBuffNames` here is the
            // UNION of PLAYER self-buff names (fed to the enemy's own `enemy-buff` gates). A bare
            // enemy has no such gate → inert today; computed for the full-kit enemy.
            enemyBuffNamesUnion: enemyEnemyBuffNames,
            stealthedEnemyCount: enemyStealthedEnemyCount,
            shieldedAllyCount: enemyShieldedAllyCount,
            healEventOnly: true,
            // An enemy supporter running runPlayerTurn grants charges to its OWN (enemy) team via
            // bySide('enemy').grantAllyCharges (resolved in buildTurnArgs by side), NEVER the player
            // team. Likewise applyToVictim routes the firing hit as INCOMING damage to the struck
            // player actor (applyIncomingToTarget), not as a player damage row.
            applyToVictim: (victim, damage, isPrimary, redirectBasis, preMitigation, reflectBase) =>
                applyIncomingToTarget(
                    damage,
                    victim,
                    // The default `cause` only materializes when the arg is OMITTED, so passing
                    // redirectBasis means restating the direct-damage defaults it carries.
                    {
                        killerId: actingActorId,
                        byDirectDamage: true,
                        redirectBasis,
                        preMitigationDamage: preMitigation,
                        reflectBase,
                    },
                    isPrimary
                ),
        };
        const turnBindings = (side: Side): TurnBindings =>
            side === 'player' ? playerTurnBindings : enemyTurnBindings;

        // Shared per-victim skill-triggered detonation loop. Each victim hit by the cast
        // that is STILL ALIVE detonates its OWN containers (no role-scale). Bombs = full
        // shield drain/no pen; inferno+corrosion BYPASS shield. Credited to the detonating
        // actor's per-round detonation tally + roundPerTargetDamage (HP lands per-victim via
        // applyVictimDamage). Used by the focus (player→enemy),
        // enemy (enemy→player), and walked-team (player→enemy) sites — the ONLY difference
        // between call sites is the sink + the recipe source + the per-side tb.
        const applyPerVictimDetonation = (
            recipe: DetonationRecipe,
            victims: Map<string, CombatActor>,
            sink: DamageAccountingSink,
            actorId: string,
            tb: TurnBindings
        ): void => {
            for (const victim of victims.values()) {
                if (victim.currentHp <= 0) continue; // died to the firing hit (already splashed)
                // The Bombs this detonation takes stay on the victim until its burst has landed:
                // a lethal burst splashes every Bomb still on the ship (bomb-splash-on-death), the
                // detonating ones included, as a lethal natural expiry does. The recipe consumes a
                // scratch copy; the detonated entries leave the live container afterwards.
                const liveBombs = victim.pendingBombs;
                const bombsLeft = liveBombs.slice();
                // The detonator's recipe, resolved per victim through the dealer-side factors a
                // tick on that victim reads: `victimDotMult` (both sides of
                // `composeDotDamageFactor`, the gated dealer bonuses). The victim's own reductions
                // (`detonatedDotFactor`) apply below, so the burst's raw intake excludes them.
                const victimRecipe: DetonationRecipe = {
                    ...recipe,
                    dotFactorFor: (dotType, entry) =>
                        victimDotMult(detonationDotStats(recipe, entry), victim, dotType),
                };
                const result = detonateContainers(victimRecipe, {
                    corrosionEntries: victim.corrosionEntries,
                    infernoEntries: victim.infernoEntries,
                    pendingBombs: bombsLeft,
                    victimHp: tb.victimMaxHpFor(victim),
                });
                const detonatedBombs = liveBombs.filter((b) => !bombsLeft.includes(b));
                let bombDelivered = 0;
                if (result.bomb > 0) {
                    // Announced before the funnel lands it, like every other burst: the
                    // combat log reads the rows the funnel raises (Protection shares) against it.
                    bus.emit({
                        type: 'bomb-detonated',
                        actorId,
                        victimId: victim.id,
                        // The positional detonate caster IS the detonator (the burst
                        // is caused by this cast's detonate ability — "the detonating
                        // caster (actorId) is the source-attacker").
                        detonatorId: actorId,
                        round: r,
                        stacks: result.bombStacks,
                        damage: result.bomb,
                        // The EVENT keeps the pre-funnel burst value on purpose — it announces what
                        // the bomb was worth, the same way `attacked` reports a hit's pre-transfer
                        // value. Only the numeric channels below move to the delivered amount.
                    });
                    const bombIntake =
                        result.bomb * incomingDetonationReductionFor(victim.id, true);
                    const bombOutcome = applyVictimDamage(bombIntake, victim, sink, {
                        killerId: actorId,
                        byDirectDamage: true,
                        bombPortion: bombIntake, // full shield drain, no pen
                        shieldPenetrationPct: 0,
                        preMitigationDamage: result.bomb,
                    });
                    bombDelivered = detonationDelivered(bombOutcome);
                    // #355 B1: the victim's own row gets its OWN booked intake — a Protection
                    // cascade already booked the redirected chunk on each protector's row, so
                    // adding it here too counted it twice.
                    roundPerTargetDamage.set(
                        victim.id,
                        (roundPerTargetDamage.get(victim.id) ?? 0) + bombOutcome.incomingBooked
                    );
                    // The detonating caster (actorId) is the source-attacker.
                    creditDealt(actorId, victim.id, bombOutcome.incomingBooked);
                }
                for (const b of detonatedBombs) spliceOut(liveBombs, b);
                const bypassRaw = result.inferno + result.corrosion;
                const bypass =
                    result.inferno * detonatedDotFactor(victim.id, 'inferno') +
                    result.corrosion * detonatedDotFactor(victim.id, 'corrosion');
                let bypassDelivered = 0;
                if (bypass > 0) {
                    // DoT → bypass shield. `byDirectDamage: false` makes every divergence step in
                    // the funnel skip (block, Protection cascade and both transforms are each gated
                    // on it), so `incomingBooked === bypass` here by construction and the reads
                    // below resolve to the same number today. Routed through the same accessor
                    // anyway so this site cannot silently drift the day one of those gates
                    // loosens — the reconciliation suite pins that.
                    const bypassOutcome = applyVictimDamage(bypass, victim, sink, {
                        byDirectDamage: false,
                        preMitigationDamage: bypassRaw,
                    });
                    bypassDelivered = detonationDelivered(bypassOutcome);
                    bus.emit({
                        type: 'dot-detonated',
                        targetId: victim.id,
                        round: r,
                        damage: bypass,
                    });
                    roundPerTargetDamage.set(
                        victim.id,
                        (roundPerTargetDamage.get(victim.id) ?? 0) + bypassOutcome.incomingBooked
                    );
                    // The detonating caster (actorId) is the source-attacker — NOT
                    // whoever originally applied the ticking DoT stacks (the existing,
                    // accepted `perActorDetonation.set(actorId, …)` convention below).
                    creditDealt(actorId, victim.id, bypassOutcome.incomingBooked);
                }
                // The whole-attack tally, so it stays on the SAME basis as `perTargetDealt` (the
                // DPS page derives `direct = dealt - detonation - dots`; the two folds disagreeing
                // is what pushes phantom damage into the Direct row).
                const dealt = bombDelivered + bypassDelivered;
                if (dealt > 0) {
                    perActorDetonation.set(actorId, (perActorDetonation.get(actorId) ?? 0) + dealt);
                }
            }
        };

        // Routes a FORCED detonation (a caster's countdown-reduce ability driving an existing
        // PendingBomb to <=0, e.g. Lingshe; a duration cut driving a Bomb or an Echoing Burst
        // accumulator to 0, e.g. Heliodor or Warpstrike — owner ruling R113) through
        // the SAME per-victim `applyVictimDamage` sink a natural countdown-0 burst uses
        // (processBombs' `creditDetonation` — see `applyPositionedTimedBurst` above). This is the
        // ONLY correct way to preserve Barrier full-damage-immunity, the Cheat-Death intercept,
        // recordDestroyed/`ship-destroyed` emission (no zombie units), and incoming-block/Lifeline
        // — all of which a hand-rolled shieldPool/currentHp debit would bypass. Credits the
        // round's detonation tally (roundPerTargetDamage + perActorDetonation) to the bomb's
        // ORIGINAL applier (`sourceId`), exactly like `applyPerVictimDetonation`/`creditDetonation`
        // above — never the forcing caster. `sink` is passed in by the CALLER (buildTurnArgs) —
        // the single shared sink since a forced detonation's victim is an arbitrary
        // opposing actor, not necessarily the bursting actor's own HP.
        const forceDetonateBombOnVictim = (
            victim: CombatActor,
            sink: DamageAccountingSink,
            sourceId: string,
            damage: number,
            bomb: boolean
        ): void => {
            // `bomb` is true only for a real Bomb; an Echoing Burst forced to 0 takes the
            // detonation factor without a `bombOnly` reduction.
            const intake = damage * incomingDetonationReductionFor(victim.id, bomb);
            const outcome = applyVictimDamage(intake, victim, sink, {
                killerId: sourceId,
                byDirectDamage: true,
                bombPortion: intake, // full shield drain, no pen — bomb-burst precedent
                shieldPenetrationPct: 0,
                preMitigationDamage: damage,
            });
            // #355 B1: book what the funnel RECORDED, not the burst we passed in — see
            // `detonationDelivered`. Per-victim rows take `incomingBooked`; the whole-attack tally
            // adds back the Protection-redirected slice (it landed, on the protectors' rows).
            roundPerTargetDamage.set(
                victim.id,
                (roundPerTargetDamage.get(victim.id) ?? 0) + outcome.incomingBooked
            );
            // The bomb's ORIGINAL applier (sourceId) — never the forcing caster.
            creditDealt(sourceId, victim.id, outcome.incomingBooked);
            perActorDetonation.set(
                sourceId,
                (perActorDetonation.get(sourceId) ?? 0) + detonationDelivered(outcome)
            );
        };

        // Shared positioned timed-burst loop. A POSITIONED actor carrying timed
        // pendingBombs/pendingAccumulators (seeded by the opposing side's earlier bomb/accumulator
        // applications) bursts them at the START of its own turn — against its OWN HP — via
        // applyVictimDamage (the per-victim sink). Bombs + accumulators = full shield drain, NO
        // penetration (bomb-splash precedent). Credited to the per-round detonation tally keyed by
        // the bomb's APPLIER (sourceId, unchanged attribution) + roundPerTargetDamage on the
        // bursting actor. STRICT no-op when the actor carries no timed
        // containers OR is not positioned vs opposingRoster. Used by the enemy site
        // (sink=sink, roster=allPlayerActors) and the focus attacker + walked-team sites
        // (sink=sink, roster=enemyAttackerActors) — the single shared sink works for both
        // since ids are globally unique across sides.
        const applyPositionedTimedBurst = (
            actor: CombatActor,
            sink: DamageAccountingSink,
            opposingRoster: CombatActor[]
        ): void => {
            const hasTimedContainers =
                actor.pendingBombs.length > 0 || actor.pendingAccumulators.length > 0;
            if (!hasTimedContainers || !isPositional(actor.position, opposingRoster)) return;

            // Bombs and accumulators that expire in this step detonate in order of application,
            // and a Cheat Death the first of them triggers wipes the rest
            // (`walkTimedBurstsInApplicationOrder`, owner ruling R115).
            walkTimedBurstsInApplicationOrder(actor, {
                bomb: (bomb, bombs) =>
                    processBombs({
                        bomb,
                        bombs,
                        emitBombDetonated: (actorId, stacks, damage) =>
                            bus.emit({
                                type: 'bomb-detonated',
                                actorId,
                                victimId: actor.id,
                                round: r,
                                stacks,
                                damage,
                            }),
                        creditDetonation: (sourceId, damage) => {
                            const intake = damage * incomingDetonationReductionFor(actor.id, true);
                            const outcome = applyVictimDamage(intake, actor, sink, {
                                killerId: sourceId,
                                byDirectDamage: true,
                                bombPortion: intake, // full shield drain, no pen
                                shieldPenetrationPct: 0,
                                preMitigationDamage: damage,
                            });
                            // #355 B1: book what the funnel RECORDED — see `detonationDelivered`.
                            const delivered = detonationDelivered(outcome);
                            roundPerTargetDamage.set(
                                actor.id,
                                (roundPerTargetDamage.get(actor.id) ?? 0) + outcome.incomingBooked
                            );
                            // The bomb's applier (sourceId) bursting on the bursting actor's own
                            // turn.
                            creditDealt(sourceId, actor.id, outcome.incomingBooked);
                            perActorDetonation.set(
                                sourceId,
                                (perActorDetonation.get(sourceId) ?? 0) + delivered
                            );
                            // The burst channel pays the applier's standing damage-dealt leech.
                            // `'detonation'` is the channel, so a `leechScope:'detonation'` leech
                            // pays HERE and only here, and an `'all'` one pays here too.
                            //
                            // Deliberately NOT `procLeechesForVictim`: that fires the victim's
                            // TAKEN leech as well, and a burst is not direct damage, so it procs
                            // none.
                            // Standing direction only.
                            //
                            // #355 B1: paid on the DELIVERED amount. "% of damage dealt" is the
                            // final on-screen number — a Protection redirect counts (the damage
                            // landed, on the protector) and a DoT transform does not (it has not
                            // been dealt yet; it books per tick). `detonationDelivered` is exactly
                            // that basis.
                            procStandingLeechesPerVictim(sourceId, delivered, 'detonation');
                        },
                    }),
                accumulator: (acc, accs) =>
                    processAccumulators({
                        acc,
                        accs,
                        // #345: `actorId` is the accumulator's APPLIER (whose Echoing Burst this
                        // is) and `victimId` the holder it burst on — the same actorId/victimId
                        // split the sibling `bomb-detonated` emit above uses. Inside the shared
                        // `applyPositionedTimedBurst`, so both sides emit it: a player Valkyrie's
                        // burst on an enemy and an enemy Valkyrie's burst on a player ship announce
                        // themselves identically.
                        emitAccumulatorDetonated: (actorId, damage) =>
                            bus.emit({
                                type: 'accumulator-detonated',
                                actorId,
                                victimId: actor.id,
                                round: r,
                                damage,
                            }),
                        creditDetonation: (sourceId, damage) => {
                            const intake = damage * incomingDetonationReductionFor(actor.id);
                            const outcome = applyVictimDamage(intake, actor, sink, {
                                killerId: sourceId,
                                byDirectDamage: true,
                                bombPortion: intake, // full shield drain, no pen (bomb-style)
                                shieldPenetrationPct: 0,
                                preMitigationDamage: damage,
                            });
                            // #355 B1: book what the funnel RECORDED — see `detonationDelivered`.
                            const delivered = detonationDelivered(outcome);
                            roundPerTargetDamage.set(
                                actor.id,
                                (roundPerTargetDamage.get(actor.id) ?? 0) + outcome.incomingBooked
                            );
                            // The accumulator's applier (sourceId).
                            creditDealt(sourceId, actor.id, outcome.incomingBooked);
                            perActorDetonation.set(
                                sourceId,
                                (perActorDetonation.get(sourceId) ?? 0) + delivered
                            );
                            // The burst channel pays the applier's standing damage-dealt leech.
                            // `'detonation'` is the channel, so a `leechScope:'detonation'` leech
                            // pays HERE and only here, and an `'all'` one pays here too.
                            //
                            // Deliberately NOT `procLeechesForVictim`: that fires the victim's
                            // TAKEN leech as well, and a burst is not direct damage, so it procs
                            // none.
                            // Standing direction only.
                            //
                            // #355 B1: paid on the DELIVERED amount, same basis as the sibling bomb
                            // burst above — a Protection redirect counts, a DoT transform does not.
                            procStandingLeechesPerVictim(sourceId, delivered, 'detonation');
                        },
                    }),
            });
        };

        // Positional target selection for every turn site (focus, walked team, enemy): resolve the
        // actor's parsed target against its opposing roster. There is no per-side fallback to fall
        // back TO — an actor that resolves nobody gets `tgt: undefined` whichever side it is on.
        // On a charge-firing turn, resolve against the CHARGED target axis instead of
        // the active one (parsedChargedTargetFor falls back to the active target when unset).
        // `tgtCell` is the cell of `tgt` the cast is aimed at — the pattern origin every
        // footprint of this turn expands from (a multi-hex victim has several).
        const selectTurnTarget = (
            a: CombatActor
        ): { tgt: CombatActor | undefined; tgtCell: Position | undefined } => {
            const tb = turnBindings(a.side);
            const target = willFireChargedFor(a) ? parsedChargedTargetFor(a) : parsedTargetFor(a);
            const selected =
                resolvesPositionalVictim(a.position, tb.opposingRoster) && target
                    ? resolvePositionalTargetCell(
                          aimCellOf(a)!,
                          target,
                          tb.opposingRoster,
                          statusLookupFor(tb.opposingRoster),
                          // Read live: Rogue's Liberty comes and goes mid-battle. The
                          // positional-apply site below re-resolves the anchor per hit with
                          // the same bypasses, so the two never disagree on the victim.
                          targetingActingOf(statusEngine, a)
                      )
                    : null;
            // ONE rule for both sides. An actor that resolves no living positional victim
            // runs a NO-VICTIM turn — the honest answer, and the only one that does not silence a
            // supporter. The turn still RUNS (every call site below runs it rather than skipping,
            // so the repair/buff still lands); every victim-derived read answers "there is no
            // enemy" instead of reading a stand-in's stats (contract §B). #335.
            if (selected == null) {
                noVictimTurnCount++;
                return { tgt: undefined, tgtCell: undefined };
            }
            // Tripwire (see __getResolvedVictimTurnCounts): every turn that binds a victim, and how
            // many of those victims were already dead. The second count is the one that must stay
            // 0 — `resolvePositionalTarget` cannot hand back a corpse, and this is where that claim
            // becomes falsifiable for all three turn sites at once.
            resolvedVictimTurns++;
            if (selected.actor.currentHp <= 0) deadVictimTurns++;
            return { tgt: selected.actor, tgtCell: selected.cell };
        };

        // The runPlayerTurn argument builder for either side: it produces the
        // full arg object, folding the per-side divergence through
        // turnBindings(side) + runtimeFor(actor). `healEventOnly` is enemy-side-only. `targetId`
        // tracks ONE thing — is there a victim — on both sides:
        //   (1) a turn WITH a victim (always a real positional actor): `targetId` IS emitted.
        //   (2) a turn with NO victim (an ally-targeted cast): `targetId` omitted
        //       because there is nobody to key a per-victim store by, together with the whole
        //       victim-derived spread below (`enemy`, the timed containers, victimDefenseProfile/enemyHp,
        //       targetRepairedThisRound, targetEffectiveAttack, enemyDebuffNames). Consumers must
        //       read that as "no enemy", never as "an enemy with neutral stats" (contract §B).
        // The selfHpPct denom is runtimeFor(actor).hp (equal to maxHpOf(id) by
        // construction). The per-kind bookkeeping TAILS after each call stay inline.
        /**
         * The bound target's bucketed incoming reductions for the turn's own damage figure, read
         * through `hitReductionFor` exactly as the positional apply reads them for a hit: once
         * for a non-crit and once for a crit (crit-conditional kit/gear entries and the victim's
         * squad-leader `incomingCritDamage`), plus the attacker's squad-leader crit penalty.
         * Every cast site, both sides. What LANDS takes its own per-hit reduction in
         * drivePositionalApply.
         *
         * The victim terms are fenced on the victim's presence; the attacker's own
         * `outgoingCritDamage` is not victim-derived and applies regardless. All three values feed
         * only runPlayerTurn's `hasVictim`-fenced damage figures, never `turnCtx` or
         * `positionalScalars`.
         */
        const boundTargetIncomingReduction = (
            actor: CombatActor,
            tgt: CombatActor | undefined
        ): {
            incomingReductionNonCrit: IncomingReductionParts;
            incomingReductionCrit: IncomingReductionParts;
            attackerCritPenaltyPct: number;
        } => ({
            incomingReductionNonCrit: tgt
                ? hitReductionFor(actor.id, tgt.id, false).parts
                : NO_INCOMING_REDUCTION,
            incomingReductionCrit: tgt
                ? hitReductionFor(actor.id, tgt.id, true).parts
                : NO_INCOMING_REDUCTION,
            attackerCritPenaltyPct: -leaderOutgoingCritDamagePct(actor.id),
        });
        const buildTurnArgs = (
            a: CombatActor,
            tgt: CombatActor | undefined,
            tgtCell: Position | undefined
        ) => {
            castStartSeq = statusEngine.lastAppliedSeq();
            const tb = turnBindings(a.side);
            const rt = runtimeFor(a);
            const maxHp = rt.hp; // unified denom (maxHpOf(id) === runtimeFor(id).hp)
            // AoE purge: footprint victim ids for an 'enemy'/'all-enemies' on-cast purge.
            // Computed ONLY when positional — `tgt?.position != null` is the positional
            // discriminator: when nothing positional resolved, `selectTurnTarget` returns NO victim
            // at all on EITHER side (#335), so `tgt` is `undefined` here and the optional chain
            // short-circuits. There is no per-side fallback victim on either side; a null
            // resolution means an absent/never-targetable opposing roster, an ally-side parsed
            // target, or the mid-run whiff window. The DPS/healing calculators supply real placed
            // enemies. footprintVictims is the same pure resolver the AoE
            // damage path uses; covered cells are included (status removal is uniform across the
            // footprint). Non-positional → undefined → the playerTurn purge loop falls back to
            // the single anchor. An 'enemy' or 'all-enemies' purge fans over it.
            // Charge-aware, mirroring the 3 damage cast sites — an on-cast purge fired
            // from a CHARGED cast (e.g. Lodolite) must expand its footprint from the charged
            // pattern too, not the active one.
            const aoePattern = willFireChargedFor(a)
                ? parsedChargedPatternFor(a)
                : parsedPatternFor(a);
            const aoeTarget = parsedTargetFor(a); // parse-completeness guard only (not a footprint arg)
            const castTarget = willFireChargedFor(a) ? parsedChargedTargetFor(a) : aoeTarget;
            const aoeVictimIds =
                aoePattern != null &&
                aoeTarget != null &&
                castTarget != null &&
                tgt?.position != null &&
                tgtCell
                    ? castFootprint(
                          aoePattern,
                          castTarget,
                          tgtCell,
                          tb.opposingRoster,
                          statusLookupFor(tb.opposingRoster),
                          targetingActingOf(statusEngine, a)
                      ).victims.map((h) => h.victim.id)
                    : undefined;
            const opposingVictimById =
                tgt?.position != null
                    ? new Map(tb.opposingRoster.map((v) => [v.id, v]))
                    : undefined;
            // Resolve the enemy-most-buffs selector target for an ON-CAST purge (Lodolite's
            // charged skill). mostBuffsAmong (Rhodium) also feeds the REACTIVE purge path via
            // triggers.ts's ctx.enemyWithMostBuffs (end-of-round/on-attacked triggers);
            // Lodolite's purge trigger is 'on-cast', which stays on THIS (castSkills)
            // path and never reaches triggers.ts. Computed fresh per turn (buff state changes
            // round to round) from THIS actor's opposing roster — same roster mostBuffsAmong's
            // other two call sites use for the reactive path. Undefined for a DPS-mode/empty
            // roster (mostBuffsAmong's own no-buffs-anywhere case) or a non-purge cast — the
            // playerTurn purge loop falls back to the anchor `targetId` in that case. #407 adds a
            // third way to be undefined: every opposing actor carrying a buff is DEAD. The purge
            // loop's anchor fall-back is therefore reachable in a new way, which is BY DESIGN —
            // #403 ruling R4 keeps that fall-back for purge and denies it to the debuff clause
            // path; do not quietly align the two.
            // #407: THE aliveness gate for this seam — one call, in a THUNK. Evaluated at use time
            // because rosters are mutated in place as actors die during a round: a roster filtered
            // at turn start would go stale and re-admit an actor that died after the snapshot.
            // Deliberately UNMEMOIZED for the same reason #403 left `selectorEnemyIdFor`
            // unmemoized — a purge earlier in the SAME cast changes who carries the most buffs, and
            // the later clause must see the post-purge, post-death board.
            const aliveOpposing = (): AliveRoster => aliveTargetsOf(tb.opposingRoster);
            const enemyMostBuffsId = mostBuffsAmong(aliveOpposing());
            // The engine-derived half of one victim's gate readings — the ONE derivation for the
            // bound target's own turn args below and for every other struck enemy's
            // (`recipientGateReadings`). Read here, before the cast, for all of them at once: a
            // clause earlier in the same cast must not change what a later clause's gate sees.
            const victimGateReading = (v: CombatActor): RecipientGateReading => {
                const role = roleByActorId.get(v.id);
                const roleClass = role ? roleBaseClass(role) : undefined;
                return {
                    enemyHp: tb.victimMaxHpFor(v),
                    targetRepairedThisRound: repairedThisRound.has(v.id),
                    enemyDebuffNames: enemyDebuffNamesForTarget(v),
                    statusDebuffNames: ownerDebuffNamesFor(statusEngine, v.id),
                    statusDebuffCount: ownerDebuffCount(statusEngine, v.id),
                    buffNames: selfBuffNamesForOwners(statusEngine, [v.id]),
                    // WITHHELD under `mode: 'dps'` — see `liveCountsMeasurable`.
                    ...(liveCountsMeasurable
                        ? { enemyBuffCount: actorBuffCount(statusEngine, v.id) }
                        : {}),
                    // An actor with no role (the DPS calculator's synthesized enemy) carries none.
                    ...(roleClass ? { role: roleClass } : {}),
                };
            };
            const tgtReading = tgt ? victimGateReading(tgt) : undefined;
            return {
                runtime: rt,
                enemyMostBuffsId,
                // Positional runs only — the same discriminator as `opposingVictimById`, the map
                // a cast's per-recipient landing resolves its victims through.
                ...(opposingVictimById
                    ? {
                          recipientGateReadings: new Map(
                              aliveOpposing().map((v) => [v.id, victimGateReading(v)])
                          ),
                      }
                    : {}),
                // Source resolver for a TOP-UP buff-steal (Meatshield's charged Protection
                // clause). Same `aliveOpposing()` thunk, same unmemoized-on-purpose reasoning as
                // `enemyMostBuffsId` above: rosters mutate in place as actors die, and an earlier
                // clause in the same cast can change who holds the status. Reads stacks through
                // `selfBuffStacksForOwner`, the same canonical aggregator `protectorsFor` uses, so
                // an aura-granted, accumulating or stolen stack all count identically.
                //
                // BOARD POSITION picks between multiple holders, not roster order: position is
                // the game's tiebreak wherever one is needed, so this reuses `positionTurnRank`
                // (read its doc for the ordering) rather than restating the rule. A position-less
                // actor ranks last there, so it is chosen only when nothing positioned holds the
                // status. The whole deficit comes from that ONE ship; it is never split.
                buffHolderIdByPosition: (buffName: string): string | undefined =>
                    aliveOpposing()
                        .filter((v) => selfBuffStacksForOwner(statusEngine, v.id, buffName) > 0)
                        .reduce<CombatActor | undefined>(
                            (best, v) =>
                                best === undefined ||
                                positionTurnRank(v.position) < positionTurnRank(best.position)
                                    ? v
                                    : best,
                            undefined
                        )?.id,
                // #403: resolve a debuff clause's SELECTOR target to one live opposing actor.
                // Closes over the same three resolvers the reactive ctx uses and the same
                // `tb.opposingRoster` the eager `enemyMostBuffsId` above uses — team-symmetric for
                // free, since that roster is already side-relative. Called lazily, only when a
                // clause actually carries a selector target, so a cast with no selector clause
                // folds no extra live stats. NOT memoized (see the arg's doc in playerTurn.ts):
                // resolution must be live at clause time so a purge earlier in the same cast is
                // visible to a later debuff clause.
                // #403 review Finding 2: exhaustive `switch` with a `never`-typed default, same
                // idiom as `passiveSlotPattern`'s exhaustiveness guard above (~line 7988) — a
                // fourth `EnemySelectorKind` variant must be classified here explicitly, loud
                // (throw) rather than silently inheriting `highestSpeedInRoster` the way an
                // unconditional ternary tail would.
                selectorEnemyIdFor: (kind: EnemySelectorKind): string | undefined => {
                    switch (kind) {
                        case 'most-buffs':
                            return mostBuffsAmong(aliveOpposing());
                        case 'highest-attack':
                            return highestAttackInRoster(aliveOpposing());
                        case 'highest-speed':
                            return highestSpeedInRoster(aliveOpposing());
                        case 'highest-defense':
                            return highestDefenseInRoster(aliveOpposing());
                        default: {
                            const exhaustive: never = kind;
                            throw new Error(
                                `selectorEnemyIdFor: unhandled EnemySelectorKind ${String(exhaustive)}`
                            );
                        }
                    }
                },
                // THIS caster's own living adjacent allies, resolved fresh
                // per turn from its own side's roster — same adjacentAllyIdsFor helper
                // 'adjacent-allies' targets use elsewhere (adjacency.ts). Team-symmetric via
                // bySide(a.side) (identical for player and enemy casters). Consumed only by a
                // buff-steal ability whose config carries grantAdjacentAllies.
                adjacentAllyIds: bySide(a.side).adjacentAllyIdsFor(a.id),
                // R76: draw, at the landing, the conversion rolls the `stacks` stacks of this
                // caster's DoT of `dotType` on `victimId` set off (Belladonna), for a same-cast
                // count gate.
                decideSameCastConversions: (victimId: string, dotType: DoTType, stacks: number) =>
                    decideSameCastConversions(a.id, victimId, dotType, stacks),
                decideBlockDebuffAtLanding,
                blockDebuffPendingFor: (wearerId: string) =>
                    blockDebuffPendingOn(pendingBlockDebuffGrants, wearerId),
                // Whether the two ADJACENCY counts derived in runPlayerTurn (from
                // `adjacentAllyIds` / `adjacentEnemyIdsFor` above) are a measurement on this run.
                // Same mode gate, same reason, as `enemyDestroyedCount` below.
                liveCountsMeasurable,
                // Resolves the board-neighbours of an ENEMY-side anchor
                // (the resolved target `tgt`, not the caster) for the 'adjacent-enemies' /
                // 'target-and-adjacent-enemies' debuff fan-out. Reuses the same side-dispatching
                // adjacentAllyIdsFor the reactive-trigger registration and the buff-steal
                // grant above already use — passing the target's id resolves ITS OWN side's
                // neighbours, which (since the target is always opposing this actor) are the
                // adjacent enemies, team-symmetric for free (bySide handles both directions).
                adjacentEnemyIdsFor: (anchorId: string): string[] =>
                    bySide(isEnemySide(anchorId) ? 'enemy' : 'player').adjacentAllyIdsFor(anchorId),
                // #363: actor id → faction, for the recipient FACTION intersection on a
                // `factionFilter`'d ally scope (Fuying's "grants Tianchen allies Stealth").
                // The SAME side-agnostic map the roster is seeded into above — no `a.side`
                // dispatch, so an enemy-side Fuying scopes to enemy Tianchen allies for free.
                factionOf,
                // Every victim-derived member lives in this ONE conditional spread.
                // `tgt` is absent exactly when an ally-targeted cast resolved nobody on the
                // opposing side (contract.md §B) — omitting these fields (rather than emitting
                // an empty/zero placeholder) is what routes the consumer to its documented
                // "no enemy" defaults (`?? []` / `?? 0` / `!== undefined` guards in playerTurn.ts),
                // instead of resurrecting the dummy ghost this rung deletes.
                // The bound target's gear/kit incoming reduction — see the helper.
                ...boundTargetIncomingReduction(a, tgt),
                ...(tgt && tgtReading
                    ? {
                          enemy: tgt,
                          corrosionEntries: tgt.corrosionEntries,
                          infernoEntries: tgt.infernoEntries,
                          genericDoTEntries: tgt.genericDoTEntries,
                          pendingBombs: tgt.pendingBombs,
                          pendingAccumulators: tgt.pendingAccumulators,
                          // The bound target's LIVE profile, the one the positional apply
                          // lands with — identical for both sides (#657).
                          victimDefenseProfile: (scheduledEnemyEffects: SelectedGameBuff[]) =>
                              victimDefenseProfileOf(tgt, { scheduledEnemyEffects }),
                          enemyHp: tgtReading.enemyHp,
                          targetRepairedThisRound: tgtReading.targetRepairedThisRound,
                          targetGateReading: tgtReading,
                          targetEffectiveAttack: liveAttackOf(tgt),
                      }
                    : {}),
                // Thread targetId for BOTH directions so player-applied ABILITY debuffs route
                // to the resolved victim's per-actor store (applyTimedAbilityStatus keys off targetId;
                // the aggregate ability-read timedAbilityStatuses('enemy',actor.id,targetId) follows
                // automatically). The scheduled channel stays global __enemy__ (upsertBuff hardcoded).
                //
                // `tgt` is a real actor on BOTH sides whenever it is present, so its presence is
                // the whole guard — there is no ghost/dummy-sink target left to exclude. A
                // no-victim turn (`tgt` undefined) omits targetId, which routes the writes to the
                // global `__enemy__` store rather than keying them by a target that isn't there.
                ...(tgt ? { targetId: tgt.id } : {}),
                statusEngine,
                globalSelfBuffLookup: selfBuffLookup,
                enemyType: tb.enemyTypeArg,
                bus,
                round: r,
                grantAllyCharges: bySide(a.side).grantAllyCharges,
                removeChargesFrom: bySide(a.side).removeChargesFrom,
                healing: healingCtx,
                ...(tb.healEventOnly ? { healEventOnly: true } : {}),
                selfHpPct: maxHp > 0 ? (100 * Math.max(0, a.currentHp)) / maxHp : 100,
                // targetHpPct reports the HEAL TARGET's HP% (healTargetHpPctNow()), NOT the struck
                // `tgt`'s — even on the enemy positional path where `tgt` may be a different player
                // actor, this still tracks the heal target. Per-actor target-HP% is deferred to a
                // later phase; inert today (bare enemies have no `hpSubject:'target'` gate).
                targetHpPct: healTargetHpPctNow(),
                wasHitThisRound: hitThisRound.has(a.id),
                // `targetRepairedThisRound` (was the STRUCK victim `tgt` repaired this
                // round? — C2b-3) moved into the victim-derived conditional block above; a
                // no-victim turn omits it and `playerTurn.ts` defaults the destructure to `false`.
                enemyBuffNames: tb.enemyBuffNamesUnion(),
                // Count (not union) of opposing actors holding Stealth,
                // for Selenite's "for every enemy with Stealth" count-scaling. Same per-turn
                // cadence as enemyBuffNames above; 0 against a synthesized DPS enemy (it has no
                // skills, so it never gains Stealth). No caller is structurally 0 — see
                // `stealthedEnemyCount`'s own note.
                stealthedEnemyCount: tb.stealthedEnemyCount(),
                // Count of living OWN-SIDE actors holding a shield pool (this actor included),
                // for Zenith's "for each ally with a shield" damage scaling. Team-symmetric via
                // `tb`. Deliberately NOT withheld under `mode: 'dps'` like `enemyDestroyedCount`
                // below: a DPS-mode focus holds a REAL shield pool (roundStartAttackShield.test.ts
                // measures it ratcheting round on round), so withholding it would under-report a
                // self-shielding ship's own damage in the DPS calculator by a full step.
                shieldedAllyCount: tb.shieldedAllyCount(),
                standingDefencePct: standingDefencePctOf(a.id),
                publishCastInfliction: (stats: InflictionStats) => {
                    castInfliction = { actorId: a.id, stats };
                },
                // Judge R2 ("20% more direct damage for each destroyed enemy, up to max of
                // 100%"): opposing actors destroyed SO FAR THIS BATTLE, regardless of who landed
                // the kill and cumulative across rounds (owner ruling 2026-08-30); see
                // `destroyedCountOf`. `tb.opposingRoster` is built once and never pruned, so a
                // corpse stays in the array and keeps being counted. Team-symmetric via `tb`: the player side tallies
                // the enemy roster, the enemy side tallies the player roster.
                //
                // WITHHELD under `mode: 'dps'` — see `liveCountsMeasurable`.
                ...(liveCountsMeasurable
                    ? {
                          enemyDestroyedCount: destroyedCountOf(tb.opposingRoster),
                          // General Colosso ("15% for each dead ally ship"): the same tally on
                          // the acting unit's own side, itself excluded, any cause of death.
                          allyDestroyedCount: [...allActorsById.values()].filter(
                              (x) =>
                                  x.side === a.side &&
                                  x.id !== a.id &&
                                  x.destroyedRound !== undefined
                          ).length,
                      }
                    : {}),
                // Opt-in NAMES on the resolved target for name-specific
                // `enemy-debuff` gates — SAME guard as targetId above, and for the same reason.
                // Omitted when there is no
                // victim this turn, so buildRoundContext leaves enemyDebuffNames undefined (the
                // no-enemy sentinel) and the round contexts fall back to the name-agnostic
                // enemyDebuffCount path.
                ...(tgtReading ? { enemyDebuffNames: tgtReading.enemyDebuffNames } : {}),
                // Distinct buffs on the bound target, read pre-cast like the names above.
                // WITHHELD under `mode: 'dps'` — see `liveCountsMeasurable`.
                ...(tgtReading?.enemyBuffCount !== undefined
                    ? { enemyBuffCount: tgtReading.enemyBuffCount }
                    : {}),
                // Living opposing units carrying a debuff, by the same per-unit read as
                // `enemyDebuffNames` above. Supplied whether or not the cast binds a victim (an
                // ally-targeted cast binds none) and in every mode: the debuffs on a DPS run's
                // enemy are real, so its count is a measurement.
                debuffedEnemyCount: aliveOpposing().filter(
                    (v) => enemyDebuffNamesForTarget(v).length > 0
                ).length,
                // Per named debuff, the living opposing units holding it — the same store read
                // (`ownerDebuffNamesFor`) the forced-targeting statuses use, so a `marked`
                // selection and a "no Marked enemies present" gate cannot disagree.
                enemyDebuffHolderCounts: debuffHolderCounts(statusEngine, aliveOpposing()),
                selfDebuffNames: ownerDebuffNames(a.id),
                selfDebuffCount: actorDebuffCount(statusEngine, a),
                ...(aoeVictimIds ? { aoeVictimIds } : {}),
                ...(opposingVictimById ? { opposingVictimById } : {}),
                // Board-wide clauses (`Ability.boardWide`): the same positional discriminator as
                // `opposingVictimById`, and the same unmemoized aliveness thunk as the selectors.
                ...(opposingVictimById
                    ? {
                          aliveOpposingIds: () => aliveOpposing().map((v) => v.id),
                          targetableOpposingIds: () =>
                              targetableEnemies(
                                  castTarget,
                                  tb.opposingRoster,
                                  statusLookupFor(tb.opposingRoster),
                                  targetingActingOf(statusEngine, a)
                              ).map((v) => v.id),
                      }
                    : {}),
                // Forced bomb-detonation sink (Lingshe's countdown-reduce-to-0). `sink` serves
                // both directions — ids are globally unique across sides — so no per-side
                // selection is needed.
                forceDetonateBomb: (
                    victim: CombatActor,
                    sourceId: string,
                    damage: number,
                    bomb: boolean
                ) => forceDetonateBombOnVictim(victim, sink, sourceId, damage, bomb),
                // Positional detonation hint: when the engine will take the positional apply path
                // (same predicate that computes aoeVictimIds — pattern + target + position all set),
                // runPlayerTurn SKIPS the anchor detonation (no consume/credit/emit) and instead
                // returns a `positionalDetonation` recipe for the per-victim detonation loop below
                // to apply. Conditional spread → non-positional turns omit the key.
                //
                // ALL THREE CAST-SITES — the focus turn, the enemy attacker, and the walked team
                // (`a.kind === 'team'`) — consume the recipe via their own per-victim detonation
                // loop, so all three get `positional: true` (runPlayerTurn SKIPS the anchor
                // detonation and returns the recipe; detonationDamage stays 0 — the loop applies it
                // per footprint victim). Every positional cast-site therefore lands detonation per
                // footprint victim symmetrically; no cast-site silently drops the recipe.
                ...((a.id === focusActorId || a.side === 'enemy' || a.kind === 'team') &&
                aoePattern != null &&
                aoeTarget != null &&
                tgt?.position != null
                    ? { positional: true }
                    : {}),
                // Target's effective attack (for 'amplify-vs-higher-attack' eligibility),
                // for a per-(owner,ability) deterministic proc closure. `targetEffectiveAttack`
                // moved into the victim-derived conditional block above — READ only
                // when the actor's passive slot carries an outgoing-amplification ability, so
                // rollOutgoingProc is never invoked for an actor without one.
                rollOutgoingProc: (abilityId: string, chance: number) =>
                    rollRateGate(procChanceGates, `${a.id}:${abilityId}`, chance),
                activePattern: parsedPatternFor(a),
                chargedPattern: parsedChargedPatternFor(a),
                sameSideLiving: sameSideLivingFor(a),
                isActorAlive,
                // The acting actor's pre-fight modifier baseline (runPlayerTurn's `preFight` doc
                // says where each channel folds).
                // Side-agnostic — enemy attackers walk the same path. Conditional spread → an
                // actor with no pre-fight modifiers omits the key.
                ...(a.preFight ? { preFight: a.preFight } : {}),
                // #389/#396: the named families this actor carries in its OWN per-victim enemy
                // store, computed fresh per turn over `TURN_SHADOW_CHANNELS` — the two outgoing-
                // damage channels (`Attack Down` / `Out. Damage Down`, #389) and the two heal
                // channels (`Inc. Repair Down` / `Out. Repair Down`, #367's, shadowed by #396).
                //
                // ONE MAP, not a map plus a scalar. #367 originally passed the heal pair as summed
                // percentages (`enemyAppliedHeal`), which is exactly the shape that cannot express
                // the locked rule: highest tier wins ACROSS the self/enemy boundary, so
                // `runPlayerTurn` has to compare each applied family against the actor's own
                // instance of it rather than just adding, and a pre-summed scalar makes that
                // impossible. Both pairs now travel as families and are folded together.
                //
                // Team-agnostic: the enemy store is keyed by victim id regardless of side, and
                // this runs for every acting actor on both sides. Spread-guarded so a clean actor
                // omits the key entirely.
                ...(() => {
                    const fams = victimOwnEnemyFamilies(statusEngine, a.id);
                    return fams.size > 0 ? { enemyAppliedFamilies: fams } : {};
                })(),
                // The same three own-debuff readings, re-read live after a self-cleanse written
                // ahead of the cast's damage (see `PlayerTurnArgs.rereadOwnDebuffs`).
                rereadOwnDebuffs: () => {
                    const fams = victimOwnEnemyFamilies(statusEngine, a.id);
                    return {
                        selfDebuffNames: ownerDebuffNames(a.id),
                        selfDebuffCount: actorDebuffCount(statusEngine, a),
                        ...(fams.size > 0 ? { enemyAppliedFamilies: fams } : {}),
                    };
                },
                // Team-aura distribution. Union THIS actor's LIVING same-side allies' `all-allies`
                // passive modifier abilities, EXCLUDING the actor's own id (its own aura is
                // already in its own modifierAbilities — no double-count) — reuses
                // `sameSideLivingFor` (the SAME same-side-living roster the support-footprint path
                // uses; team-symmetric via `a.side`). Merged into `modifierAbilities` in
                // playerTurn.ts, so it folds into BOTH the per-turn dmgStats AND perVictimOutgoing
                // for free. No aura sources → the flatMap is [].
                // Each ally's own passive, so each answers to ITS OWN turn-block.
                allyModifierAbilities: sameSideLivingFor(a)
                    .filter((x) => x.id !== a.id)
                    .flatMap((x) =>
                        (allAlliesModifierAbilitiesById.get(x.id) ?? []).filter(
                            (ab) => !passiveSuppressedFor(x.id, ab)
                        )
                    ),
                // Per-SOURCE breakdown of ally `all-allies` `dotDamage`-
                // channel modifier abilities (Wildfire's refit-3 team aura) — needed alongside
                // `allyModifierAbilities` above because that flat list loses PROVENANCE (which
                // ally sourced which ability), and the locked game rule requires this bonus to
                // scale by the AURA SOURCE's own crit power, never the recipient's (unlike
                // every other all-allies modifier condition, which correctly reads the
                // recipient's ctx). Filters each ally's all-allies MODIFIER list down to
                // the `dotDamage` channel BEFORE computing crit power, so `effectiveStatsOf` is
                // only paid for actual aura sources (every ship without this shape → `.filter`
                // drops it → `[]`). `sourceCritPower` mirrors the "layers
                // 1+2+3" shape `modifierCtx.selfCritPower` uses for the ACTING actor (base +
                // scheduled/timed self-buffs) — the one difference is it omits the acting-
                // actor-only "active/gated self-ability aura" layer (playerTurn.ts's
                // `activeAbilityStatuses` component), which Wildfire's kit never uses for its
                // own crit power (docs/ship-skills.csv: Wildfire's only passives ARE this
                // dotDamage-scaling ability), so the two are equivalent for this ship.
                allyDotDamageAuraSources: sameSideLivingFor(a)
                    .filter((x) => x.id !== a.id)
                    .map((x) => ({
                        x,
                        abilities: (allAlliesModifierAbilitiesById.get(x.id) ?? []).filter(
                            (ab) =>
                                ab.config.type === 'modifier' &&
                                ab.config.channel === 'dotDamage' &&
                                // Last: a turn-block read walks the whole status store, and the
                                // two channel tests above reject almost every ability for free.
                                !passiveSuppressedFor(x.id, ab)
                        ),
                    }))
                    .filter((entry) => entry.abilities.length > 0)
                    .map((entry) => ({
                        sourceId: entry.x.id,
                        sourceCritPower: effectiveStatsOf(statusEngine, selfBuffLookup, entry.x)
                            .critDamage,
                        abilities: entry.abilities,
                    })),
            };
        };

        // The positional-apply block, defined ONCE and shared by the focus, walked-team and enemy
        // cast-sites: it drives the per-victim positional apply against the acting side's opposing
        // roster, wakes each hit victim's on-attacked reactives, breaks covered-victim Stasis, and
        // lands per-victim skill-triggered detonation. It is tb-parameterized
        // (tb.opposingRoster / tb.applyToVictim); the ONLY per-site divergences are injected as
        // callbacks, so there is no `side` branch inside the helper:
        //   • onVictimResolved — the per-victim LEECH direction: the player→enemy sites proc a
        //     STANDING leech off the dealt damage; the enemy→player site procs a TAKEN leech off
        //     the damage each player victim took (+ captures the focus victim's shield-hit flag).
        //     Called at the SAME per-victim point for all three. All three route through
        //     `procLeechesForVictim`, which turns the seam's PRE-FUNNEL `damage` into the two
        //     directions' actual bases — read its basis block before adding a fourth site.
        //   • emitAttackedForSubAttack — ONE sub-attack's `attacked` emit. Every site runs the same
        //     sequence inside the helper: the first `ability-performed`, then the per-victim
        //     detonation, then the `attacked` events (see the emission note at its end).
        // Returns { critAgg } so the enemy site can record enemyCritAgg (for its 0-damage
        // deferred-emit fallback). The signal map itself is NOT returned: every consumer reads it
        // through `emitAttackedForSubAttack`, so exposing it would only invite a second,
        // out-of-order drain. sel carries the pre-call
        // head-locals the block reads (esp. preTurnVictimStatus, which MUST be the
        // pre-runPlayerTurn snapshot — never recomputed post-hoc).
        /**
         * Intra-cast clause order: apply the landings this cast held back because their clause
         * follows its damage clause (playerTurn's `deferredEnemyApplications`). Called at every
         * turn site once that turn's damage has landed — and unconditionally, so a cast
         * that resolved non-positionally or whiffed still applies its debuff rather than dropping
         * it. A pair aimed at an enemy that damage destroyed is dropped whole (`landsOnLiving`),
         * leaving only its `landing-dropped` record.
         * Runs BEFORE the actor's Post-Turn decrement, so the status keeps
         * its normal window; and before the turn's intent drain, so reactions to the
         * `debuff-applied` still resolve within this turn (just after the damage, as the rule says).
         *
         * Empties the list, making a second call a no-op — the sites are allowed to overlap.
         * Team-symmetric: one helper for every site (focus / walked team / enemy).
         *
         * NOT the only application point. It is the FALLBACK plus the FINAL flush:
         *   • A multi-hit cast's sub-attack-0 landings are spliced out of this list and applied at
         *     the end of iteration 0 by the `onSubAttackEnd` hook below, so sub-attack 1 can see
         *     them. By the time this runs, that splice has already emptied the list — hence the
         *     early return, not a second application.
         *   • Sub-attacks ≥ 1 never populate this list at all; they roll and apply through
         *     `applyDebuffsForSubAttack` at their own boundaries.
         *   • A single-hit cast, a whiff, a non-positional cast, or any cast the hooks never see
         *     still lands HERE.
         *
         * Each landing is a {applyState, emitEvents} pair. They run back-to-back here; the split
         * matters only where the engine deliberately separates them (the sub-attack boundary
         * wiring).
         */
        /** Whether a held after-damage landing still lands: its enemy (`landsOnId`) was not
         *  destroyed by the cast's damage. Owner ruling 2026-10-22 — see
         *  `DeferredEnemyApplication.landsOnId`. */
        const landsOnLiving = (pending: DeferredEnemyApplication): boolean =>
            pending.landsOnId === undefined ||
            allActorsById.get(pending.landsOnId)?.destroyedRound === undefined;
        const flushDeferredEnemyApplications = (
            deferred: PlayerTurnResult['deferredEnemyApplications']
        ): void => {
            if (deferred.length === 0) return;
            for (const pending of deferred.splice(0, deferred.length)) {
                if (!landsOnLiving(pending)) {
                    pending.onDropped?.();
                    continue;
                }
                pending.applyState();
                pending.emitEvents();
            }
        };
        interface PositionalTurnSel {
            tgt: CombatActor;
            /** The cell of `tgt` the cast is aimed at (`selectTurnTarget`'s `tgtCell`). */
            tgtCell: Position | undefined;
            /** The cast's footprint as selected before its clauses resolve; an All Targetable
             *  cast's first sub-attack keeps it (`applyPositionalDamage`'s `firstTargetableIds`). */
            castTargetableIds: string[] | undefined;
            pattern: ParsedPattern;
            target: ParsedTarget;
            preTurnVictimStatus: Map<string, PreTurnVictimStatusSnapshot> | undefined;
            scalars: AttackerDamageScalars;
            hitCrits: boolean[];
            perVictimOutgoing: PlayerTurnResult['perVictimOutgoing'];
            perVictimScaling: PlayerTurnResult['perVictimScaling'];
            rollVictimCrit?: PlayerTurnResult['rollVictimCrit'];
            deferredAbilityPerformed: PlayerTurnResult['deferredAbilityPerformed'];
            positionalDetonation: DetonationRecipe | undefined;
            /**
             * This cast's per-sub-attack debuff applier and its cast-time deferred list.
             * The helper owns WHEN each landing's state write happens; playerTurn owns the roll.
             * Both optional in effect — `applyDebuffsForSubAttack` is undefined for a cast with no
             * gated debuff clause, and the deferred list is empty for a cast whose clauses all
             * precede its damage, which is almost the whole corpus.
             */
            applyDebuffsForSubAttack: PlayerTurnResult['applyDebuffsForSubAttack'];
            /** This cast's per-hit passive gains for one sub-attack (R178); undefined for a cast
             *  carrying none. */
            applyPerHitSelfStatusesForSubAttack: PlayerTurnResult['applyPerHitSelfStatusesForSubAttack'];
            /** This cast's enemy-side per-hit passive clauses for one sub-attack (#655); undefined
             *  for a cast carrying none. */
            applyPerHitEnemyStatusesForSubAttack: PlayerTurnResult['applyPerHitEnemyStatusesForSubAttack'];
            /** The statuses this cast clears from each sub-attack's primary targets after its hit. */
            primaryStatusRemovals: PlayerTurnResult['primaryStatusRemovals'];
            deferredEnemyApplications: PlayerTurnResult['deferredEnemyApplications'];
            /** Whether a Stasis this cast wrote stands on a victim — its covered Stasis marks skip
             *  such a victim (see `resolveStasisBreaks`). */
            castStasisStandsOn: PlayerTurnResult['castStasisStandsOn'];
            /** This turn's scheduled enemy effects AFTER its landing/resist draw.
             *  `undefined` only where the turn itself produced none, in which case
             *  `victimEnemyBuffs` falls back to its raw bucket read. Every site — the enemy one
             *  included — reads the value straight off its own turn result. */
            scheduledEnemyEffects: PlayerTurnResult['scheduledEnemyEffects'] | undefined;
        }
        /** One footprint victim's `attacked` signal within ONE sub-attack. */
        interface PositionalVictimSignal {
            /** The hit AS THROWN (pre-funnel) — what `attacked.damage` carries. */
            damage: number;
            /** What the victim TOOK (the funnel's `incomingBooked`) — what `attacked.takenDamage`
             *  carries. Read that event field's doc for why the two are separate. */
            takenDamage: number;
            /** A Protection cascade split this hit — `attacked.protectionSplit`. */
            protectionSplit: boolean;
            /** The hit was no direct damage on this victim — `attacked.notDirectDamage`. */
            notDirectDamage: boolean;
            /** The hit became a DoT on this victim — `attacked.convertedToDot`. */
            convertedToDot: boolean;
            shieldWasHit: boolean;
            hitOutcomes: boolean[];
        }
        /**
         * A cast's `attacked` signals grouped by SUB-ATTACK. Outer key = the 0-based sub-attack
         * index threaded through every per-victim callback; inner key = victim id. A multi-hit
         * skill is N consecutive full-walk attacks, so each sub-attack owns its own footprint and
         * its own signals — which is what lets the emitter interleave sub-attack k's
         * `ability-performed` with sub-attack k's `attacked` events.
         *
         * Because a victim appears at most ONCE per sub-attack, every inner signal carries
         * exactly ONE `hitOutcomes` entry. The per-hit `attacked` cardinality that incoming
         * procs (Reactive Ward / Tenacity / Second Wind) depend on is one event per victim per
         * sub-attack.
         *
         * The buckets are emitted one at a time, each right after its own sub-attack's
         * `ability-performed`. So for a multi-hit cast each `attacked` carries its SUB-ATTACK's
         * damage, not the victim's cast-wide aggregate, and `shieldWasHit` is that sub-attack's
         * flag, not an OR across the cast. That distinction matters: a per-hit `attacked`
         * reporting the whole cast's damage over-feeds Tenacity's >25%-maxHP gate and the log's
         * splash `amount`. With one hit there is one bucket and the two readings coincide.
         */
        type PositionalAttackedSignals = Map<number, Map<string, PositionalVictimSignal>>;
        /**
         * Does this cast deal damage? A cast dealing no damage at all is NOT an attack and NOT
         * direct damage (owner ruling 2026-10-10): a 0-attack ship's damage clause strikes nobody,
         * so it emits no `attacked`, wakes no on-attacked / on-hit / damage-dealt reaction, books
         * no per-hit status and breaks no Stasis. Every cast site — player focus, walked team,
         * enemy — drives the positional apply only when this holds; the cast's non-damage clauses
         * (debuffs, buffs, repairs, cleanses) resolve either way, outside the drive.
         * `zeroDamageCastNotAnAttack.test.ts` pins the three sites to one event profile.
         *
         * "No damage" is the cast's own raw figure — attack × multiplier + its stat-scaled slice
         * — before any victim mitigates it, plus any detonation the cast fires. Damage that exists
         * but is absorbed, redirected or converted on arrival still counts here (#655).
         */
        const castDealsDamage = (turn: PlayerTurnResult): boolean => {
            const s = turn.positionalScalars;
            if (!s) return false;
            return (
                s.effectiveAttack * (s.multiplierPct / 100) + s.secondaryStatValue > 0 ||
                (turn.positionalDetonation?.dets.length ?? 0) > 0
            );
        };
        /**
         * The `ability-performed` row of a cast that deferred it to the positional apply but was
         * not driven (`castDealsDamage` false): the cast still happened, so it is logged — with
         * no damage and no crit, because nothing was hit.
         */
        const emitUndrivenAbilityPerformed = (turn: PlayerTurnResult, drove: boolean): void => {
            const dap = turn.deferredAbilityPerformed;
            if (drove || !dap) return;
            emitDeferredAbilityPerformed(dap, 0, false, 0, []);
        };
        const drivePositionalTurnApply = (
            actor: CombatActor,
            tb: TurnBindings,
            sel: PositionalTurnSel,
            onVictimResolved: (
                victim: CombatActor,
                damage: number,
                outcome: VictimDamageOutcome,
                didCrit: boolean,
                /** The victim is a primary target of its sub-attack. */
                isPrimary: boolean
            ) => void,
            /**
             * Emits ONE sub-attack's `attacked` events. Invoked once per sub-attack that produced
             * signals, in ascending index order, immediately after that sub-attack's own
             * `ability-performed`.
             *
             * The bucket's index is passed too, so it can be stamped onto each `attacked`
             * event. A victim-side once-per-attack rider guard needs it to reset between the
             * attacker's consecutive attacks instead of collapsing all N into one.
             *
             * `primaryIds` is THAT sub-attack's primary-target set
             * (`SubAttackOutcome.primaryVictimIds`), re-resolved per sub-attack — not the cast's
             * turn-start target, which a kill on an earlier sub-attack can retire.
             */
            emitAttackedForSubAttack: (
                victims: Map<string, PositionalVictimSignal>,
                subAttackIndex: number,
                primaryIds: ReadonlySet<string>
            ) => void
        ): {
            critAgg: {
                anyCrit: boolean;
                critPairs: number;
                critVictimIds: string[];
                subAttacks: SubAttackOutcome[];
            };
            /**
             * The anchor victim's at-impact Stasis marks, for the call site to resolve against the
             * cast's re-apply check. See `resolveAnchorStasisBreak`.
             */
            anchorStasisVictims: string[];
        } => {
            // Record EACH footprint victim's damage + shield-hit flag so the post-apply emit wakes
            // EVERY hit victim's on-attacked reactives (counters + self-repairs/defensive buffs),
            // not just the anchor. Keyed by (subAttackIndex, victim.id), and consumed one bucket
            // at a time by the interleaved emit below.
            const attackedSignals: PositionalAttackedSignals = new Map();
            // Buffered `debuff-applied` / `debuff-resisted` emitters, keyed by the sub-attack
            // whose boundary produced them. The STATE writes already ran in the loop (that is the
            // point — sub-attack k's stack must be in the store when sub-attack k+1 reads
            // defenseProfileOf); only the events wait here, so each lands after its own
            // sub-attack's `ability-performed` row exists.
            const debuffEmittersBySubAttack = new Map<
                number,
                ((subAttackIndex?: number) => void)[]
            >();
            const bufferDebuffEmitters = (
                index: number,
                pairs: PlayerTurnResult['deferredEnemyApplications']
            ): void => {
                if (pairs.length === 0) return;
                const at = debuffEmittersBySubAttack.get(index) ?? [];
                for (const pair of pairs) at.push(pair.emitEvents);
                debuffEmittersBySubAttack.set(index, at);
            };
            // Per-footprint Stasis-break: collect EVERY covered footprint victim (≠ anchor) stasised
            // AT IMPACT (marked from `onVictimPreImpact`, per sub-attack × victim) so its Stasis is
            // broken, resolved below through `resolveStasisBreaks`.
            const coveredStasisVictims: string[] = [];
            // The anchor's marks, kept apart from the covered set only for WHEN they resolve: the
            // call site resolves them after this drive returns, the covered ones resolve here. Both
            // go through `resolveStasisBreaks`, so the same-cast re-inflict rule is one rule.
            const anchorStasisVictims: string[] = [];
            /** §4.5 marks APPROVED at impact but not yet committed, keyed `victimId:subAttackIndex`;
             *  the value is that hit's `isAnchor`. The gate (`attackBreaksStasis` + `isStasised`)
             *  must be read BEFORE the hit resolves, but whether the hit LANDED is only known
             *  after — so the answer waits here between `onVictimPreImpact` and `onVictimResolved`.
             *  Per HIT, not per victim: a cast whose first hit is nullified and whose second lands
             *  still reduces Stasis. */
            const stasisMarkByHit = new Map<string, boolean>();
            /** Per sub-attack, the victims its hit did damage to (`damagedVictim`) — the struck
             *  set a "when damaging X" passive gain reads (#655). */
            const damagedVictimsBySubAttack = new Map<number, Set<string>>();
            // Collect EVERY footprint victim hit by this cast's firing damage (unique by id) so each
            // can detonate its OWN containers after the firing hits land.
            const detonationTargets = new Map<string, CombatActor>();
            // ── Emission steps ─────────────────────────────────────────────────
            // A multi-hit skill is N consecutive full-walk attacks, so this cast emits ONE
            // `ability-performed` per sub-attack that landed, each IMMEDIATELY followed by that
            // sub-attack's own `attacked` events and then its debuff events.
            //
            // The adjacency is load-bearing, not cosmetic: buildCombatLog's `attacked` handler
            // fills `openAttackEntry`, which is whichever attack row was created most recently.
            // Emitting all N events first would leave rows 1..N-1 with zero targets, and
            // `finalizeMissEntry` silently splices a target-less non-miss row out as a phantom —
            // collapsing N rows into one and losing the per-sub-attack detail.
            //
            // Built as step lists rather than emitted inline so the cast's tail can run its first
            // step, then the per-victim detonation, then the rest (see the note at the tail).
            // `idx` names the sub-attack a step belongs to: running it puts that sub-attack's chain
            // root in scope (`setHitRoot`), so the reactions its events wake join its chain.
            type EmissionStep = { isEvent: boolean; idx?: number; run: () => void };
            const runStep = (step: EmissionStep): void => {
                if (step.idx !== undefined) setHitRoot(castHitRoot(step.idx), step.idx);
                step.run();
            };
            /** Push sub-attack `idx`'s buffered debuff events, after that index's `attacked`. */
            const pushDebuffSteps = (into: EmissionStep[], idx: number): void => {
                const emitters = debuffEmittersBySubAttack.get(idx);
                if (!emitters || emitters.length === 0) return;
                into.push({
                    isEvent: false,
                    idx,
                    run: () => {
                        // #413: hand each emitter the index of the bucket it was filed under. This
                        // is the only place that identity still exists — the pairs were built
                        // inside runPlayerTurn's debuff loop, which does not know which sub-attack
                        // it is in — and it is what lets a `debuff-resisted` be attack-scoped.
                        for (const emit of emitters) emit(idx);
                    },
                });
            };
            /** Push sub-attack `idx`'s `attacked` events (its own primary-target set), then the
             *  `attacked` of any direct reflect those hits provoked (`pendingReflectedAttacked`). */
            const pushAttackedSteps = (
                into: EmissionStep[],
                idx: number,
                sub: SubAttackOutcome | undefined
            ): void => {
                const victims = attackedSignals.get(idx);
                if (!victims || victims.size === 0) return;
                const primaryIds: ReadonlySet<string> = new Set(sub?.primaryVictimIds ?? []);
                into.push({
                    isEvent: false,
                    idx,
                    run: () => {
                        emitAttackedForSubAttack(victims, idx, primaryIds);
                        flushReflectedAttacked(idx);
                    },
                });
            };
            /** Push one landed sub-attack's `ability-performed`, carrying `share` as its damage. */
            const pushEventStep = (
                into: EmissionStep[],
                dap: NonNullable<PositionalTurnSel['deferredAbilityPerformed']>,
                sub: SubAttackOutcome,
                share: number
            ): void => {
                into.push({
                    isEvent: true,
                    idx: sub.index,
                    run: () =>
                        emitDeferredAbilityPerformed(
                            dap,
                            share,
                            sub.didCrit,
                            // THIS sub-attack's critting victims, not the cast-wide critPairs —
                            // that count is hits × victims and would make `on-crit` fire the whole
                            // cast's tally N times over. Σ of these lengths reproduces critPairs
                            // exactly.
                            sub.critVictimIds.length,
                            sub.critVictimIds,
                            sub.index,
                            sub.deliveredDamage,
                            sub.victimIds,
                            sub.primaryVictimIds
                        ),
                });
            };
            // A multi-hit attack resolves the reactions to one hit before the next hit lands
            // (owner ruling R125): every sub-attack but the last emits its events as soon as it
            // settles and the reactions they wake drain at once — so hit 1's crit Defense Shred
            // is on the target for hit 2, and a counter to hit 1 lands before hit 2 (and can
            // destroy the attacker, ending the attack). The last sub-attack emits with the cast's
            // tail below, exactly as a single-hit cast does. `emittedEarly` names the sub-attacks
            // already emitted, so the tail skips them.
            const interleaveReactions = sel.scalars.hits > 1;
            const emittedEarly = new Set<number>();
            // One `ability-performed` per sub-attack carries the cast's pre-funnel damage split
            // evenly over its hits (a multi-hit cast cannot know, mid-attack, how many of its hits
            // will land), or over the emitting sub-attacks of a single-hit cast.
            const eventShare = (emittingCount: number): number =>
                (sel.deferredAbilityPerformed?.damage ?? 0) /
                (interleaveReactions ? sel.scalars.hits : emittingCount);
            const settleSubAttack = (sub: SubAttackOutcome): void => {
                if (!interleaveReactions || sub.index === sel.scalars.hits - 1) return;
                // This hit's Stasis reductions are owed before the reactions to it resolve, so
                // the drain below settles them and the next hit meets the shortened Stasis.
                resolveStasisBreaks(coveredStasisVictims.splice(0), sel.castStasisStandsOn);
                resolveStasisBreaks(anchorStasisVictims.splice(0), sel.castStasisStandsOn);
                const now: EmissionStep[] = [];
                const dap = sel.deferredAbilityPerformed;
                if (dap && sub.victimIds.length > 0) pushEventStep(now, dap, sub, eventShare(0));
                pushAttackedSteps(now, sub.index, sub);
                pushDebuffSteps(now, sub.index);
                attackedSignals.delete(sub.index);
                debuffEmittersBySubAttack.delete(sub.index);
                emittedEarly.add(sub.index);
                for (const step of now) runStep(step);
                // The reactions drain outside the deferred-log window: a reaction's own rows nest
                // under its own entries, not under this attack.
                const deferring = deferReflectLogs;
                deferReflectLogs = false;
                try {
                    drainReactions();
                } finally {
                    deferReflectLogs = deferring;
                }
            };
            const critAgg = drivePositionalApply({
                scalars: sel.scalars,
                hitCrits: sel.hitCrits,
                pattern: sel.pattern,
                target: sel.target,
                actingPosition: aimCellOf(actor)!,
                // Both reads are needed: selectTurnTarget picks the cast's `tgt`, while this loop
                // re-resolves the anchor for every hit — a bypass read at only one of them would
                // let the two disagree about which victim the cast is actually pointed at.
                bypasses: targetingBypassesOf(statusEngine, actor),
                actingId: actor.id,
                castTargetId: sel.tgt?.id,
                castTargetCell: sel.tgtCell,
                castTargetableIds: sel.castTargetableIds,
                opposingLiving: tb.opposingRoster,
                applyToVictim: tb.applyToVictim,
                // The acting turn's landed scheduled enemy effects reach
                // defenseProfileOf's per-victim modifier read, so a RESISTED scheduled debuff
                // stops cutting the victim's defence behind the reporting channel's back.
                scheduledEnemyEffects: sel.scheduledEnemyEffects,
                perVictimOutgoing: sel.perVictimOutgoing,
                perVictimScaling: sel.perVictimScaling,
                preTurnVictimStatus: sel.preTurnVictimStatus,
                // Per-victim crit: each covered footprint victim rolls at ITS own affinity-capped
                // rate against this attacker (`PlayerTurnResult.rollVictimCrit`).
                rollVictimCrit: sel.rollVictimCrit,
                onVictimResolved: (
                    victim,
                    damage,
                    outcome,
                    didCrit,
                    subAttackIndex,
                    _isAnchor,
                    isPrimary
                ) => {
                    // Whether this hit is direct damage on `victim` — read its doc.
                    const direct = directlyDamagesVictim(outcome);
                    if (damagedVictim(outcome, damage)) {
                        let damaged = damagedVictimsBySubAttack.get(subAttackIndex);
                        if (!damaged) {
                            damaged = new Set<string>();
                            damagedVictimsBySubAttack.set(subAttackIndex, damaged);
                        }
                        damaged.add(victim.id);
                    }
                    // The cast's hit on a primary target is the first aimed hit on it in
                    // that sub-attack's chain, so it spends that victim's primary-target
                    // allowance there — when it damaged the victim directly.
                    if (isPrimary && direct)
                        spendPrimaryHit(victim.id, castHitRoot(subAttackIndex ?? 0));
                    // Injected per-site leech direction (Note A): standing (player→enemy) vs taken
                    // (enemy→player, which also captures the focus victim's shield-hit flag).
                    onVictimResolved(victim, damage, outcome, didCrit, isPrimary);
                    // §4.5 commit point for the mark `onVictimPreImpact` approved for this hit.
                    // ONLY A DIRECT HIT THAT LANDED REDUCES STASIS (owner ruling 2026-09-15): a
                    // hit nullified by Barrier never reached the victim, and a hit Protection
                    // moved wholly onto protectors was no direct damage to it (R139), so neither
                    // reduces. A hit the victim's SHIELD absorbed did land and does reduce. This
                    // hook is reached for every victim the pre-impact hook fired on: the footprint
                    // loop between them is straight-line.
                    const markKey = `${victim.id}:${subAttackIndex ?? 0}`;
                    const markIsAnchor = stasisMarkByHit.get(markKey);
                    if (markIsAnchor !== undefined) {
                        stasisMarkByHit.delete(markKey);
                        if (!outcome.barriered && direct) {
                            (markIsAnchor ? anchorStasisVictims : coveredStasisVictims).push(
                                victim.id
                            );
                        }
                    }
                    detonationTargets.set(victim.id, victim);
                    // A hit that was no direct damage on this victim (`directlyDamagesVictim`) wakes
                    // no "directly damaged" reaction (counters, Cultivator's on-ally-attacked
                    // repair, Tenacity). A hit fully transformed into a DoT, or moved wholly onto
                    // protectors, raises an `attacked` stamped `notDirectDamage` all the same, so
                    // the combat log still rows the attack against its target.
                    const converted = (outcome.transformedToDot ?? 0) > 0;
                    if (direct || outcome.fullyRedirected || converted) {
                        // Bucket by sub-attack first. `subAttackIndex` is OPTIONAL on the callback
                        // contract; applyPositionalDamage always supplies it, and `?? 0` degrades
                        // to a single bucket for any caller that does not.
                        const subAttack = subAttackIndex ?? 0;
                        let bySubAttack = attackedSignals.get(subAttack);
                        if (!bySubAttack) {
                            bySubAttack = new Map<string, PositionalVictimSignal>();
                            attackedSignals.set(subAttack, bySubAttack);
                        }
                        const prev = bySubAttack.get(victim.id) ?? {
                            damage: 0,
                            takenDamage: 0,
                            protectionSplit: false,
                            notDirectDamage: false,
                            convertedToDot: false,
                            shieldWasHit: false,
                            hitOutcomes: [],
                        };
                        prev.damage += damage;
                        prev.convertedToDot ||= converted;
                        prev.protectionSplit ||= outcome.protectionSplit === true;
                        prev.notDirectDamage ||= !direct;
                        // The funnel's own figure for this victim, accumulated beside the thrown
                        // one. `onVictimResolved`'s outcome is an `AppliedVictimDamage` here, so
                        // `incomingBooked` is always present; the fallback mirrors
                        // `positionalApply`'s own for a caller that supplies none.
                        prev.takenDamage +=
                            outcome.incomingBooked ?? damage - (outcome.transformedToDot ?? 0);
                        prev.shieldWasHit = prev.shieldWasHit || hitReachedShield(outcome, damage);
                        prev.hitOutcomes.push(didCrit);
                        bySubAttack.set(victim.id, prev);
                    }
                },
                onVictimPreImpact: (victim, isAnchor, subAttackIndex) => {
                    // Read the gate for EVERY victim stasised AT IMPACT, before this hit's own
                    // consequences (reflect thorns resolve inline inside applyToVictim) can affect
                    // it: a victim's own bounce must not un-exempt the hit that triggered it. This
                    // runs per (sub-attack × victim), so `attackBreaksStasis` is answered PER HIT —
                    // a gated attacker whose shield was stripped by an EARLIER sub-attack, or by a
                    // DIFFERENT victim's thorns within this same sub-attack, stops being exempt for
                    // the next mark. The answer is STASHED, not committed: only a hit that actually
                    // lands reduces Stasis, and Barrier is not resolved until `applyToVictim`.
                    if (!attackBreaksStasis(actor) || !isStasised(victim.id)) return;
                    stasisMarkByHit.set(`${victim.id}:${subAttackIndex}`, isAnchor);
                },
                onSubAttackStart: (sub) => {
                    setHitRoot(castHitRoot(sub.index), sub.index);
                    // Clauses written BEFORE the damage clause apply ahead of this sub-attack's
                    // damage — the locked intra-cast order, now per sub-attack. Sub-attack 0's
                    // before-damage clauses already applied inline at cast time.
                    if (sub.index === 0) return;
                    bufferDebuffEmitters(
                        sub.index,
                        sel.applyDebuffsForSubAttack?.(sub, 'before-damage') ?? []
                    );
                },
                onSubAttackEnd: (sub) => {
                    // "removes their <X> status": the caster's own targeted removal, so it clears
                    // an unremovable status (Marked) that cleanse and purge skip.
                    for (const buffName of sel.primaryStatusRemovals) {
                        for (const id of sub.primaryVictimIds) {
                            if (!ownerDebuffNamesFor(statusEngine, id).includes(buffName)) continue;
                            statusEngine.removeTimedEnemyStatus(id, buffName);
                            bus.emit({ type: 'buff-expired', actorId: id, round: r, buffName });
                        }
                    }
                    // Every sub-attack's per-hit passive clauses fire here, the first included, once
                    // the funnel has said which victims the hit did damage to: the enemy-side
                    // landings, then the caster's own gains.
                    const firePerHitGains = (): void => {
                        const struck = {
                            ...sub,
                            directVictimIds: [...(damagedVictimsBySubAttack.get(sub.index) ?? [])],
                        };
                        bufferDebuffEmitters(
                            sub.index,
                            sel.applyPerHitEnemyStatusesForSubAttack?.(struck) ?? []
                        );
                        sel.applyPerHitSelfStatusesForSubAttack?.(struck);
                    };
                    if (sub.index === 0) {
                        // Sub-attack 0 keeps its CAST-TIME roll (several consumers read that
                        // outcome before this loop runs — see applyDebuffsForSubAttack's doc). What
                        // this branch moves is the state write AND the paired `debuff-applied`'s
                        // EMISSION POINT: the `bufferDebuffEmitters` call below attaches
                        // sub-attack 0's events to sub-attack 0's own emission step rather than
                        // leaving them to the post-walk flush. That ordering is observable — with a
                        // victim killed on sub-attack 0, the cast's first `debuff-applied` names
                        // that victim here and would name a LATER sub-attack's victim without this
                        // branch. Both effects are gated on a LATER sub-attack existing to see
                        // them: with one sub-attack there is no next reader, so the write and the
                        // emission both stay at the flush site — unless an enemy-side per-hit
                        // passive lands here, which follows the cast's own after-damage clauses.
                        if (
                            sub.index < sel.scalars.hits - 1 ||
                            sel.applyPerHitEnemyStatusesForSubAttack !== undefined
                        ) {
                            // A landing on a ship this sub-attack destroyed is dropped, and only
                            // its `landing-dropped` record rides this sub-attack's emission step.
                            const pending = sel.deferredEnemyApplications
                                .splice(0, sel.deferredEnemyApplications.length)
                                .map((pair): DeferredEnemyApplication =>
                                    landsOnLiving(pair)
                                        ? pair
                                        : {
                                              applyState: () => {},
                                              emitEvents: () => pair.onDropped?.(),
                                          }
                                );
                            for (const pair of pending) pair.applyState();
                            bufferDebuffEmitters(sub.index, pending);
                        }
                        firePerHitGains();
                        return;
                    }
                    bufferDebuffEmitters(
                        sub.index,
                        sel.applyDebuffsForSubAttack?.(sub, 'after-damage') ?? []
                    );
                    firePerHitGains();
                },
                onSubAttackSettled: settleSubAttack,
                attackerStanding: () => actor.destroyedRound === undefined,
            });
            // Queue the Stasis reduction for every covered victim hit this cast did not itself
            // stasis — one per landed hit. The gate already ran in `onVictimPreImpact`, the only
            // thing that puts an id in this list, and every sub-attack has rolled its clauses by
            // now. `drainReactions` spends it after this turn's drain.
            // Pure state, no events: hoisted ABOVE the emission block so the
            // interleaved event/attacked pairs below stay adjacent, with nothing between them.
            resolveStasisBreaks(coveredStasisVictims, sel.castStasisStandsOn);
            // ── The cast's emission (every sub-attack not already emitted early) ───────────
            // See "Emission steps" above for the ordering contract.
            const steps: EmissionStep[] = [];
            const signalledIndices = [...attackedSignals.keys()].sort((a, b) => a - b);
            // The indices that owe an emission step in the two loops that would otherwise walk
            // `attacked` signals ALONE — the nothing-landed fallback and the inline-emitted `else`.
            // A sub-attack can hold buffered debuff events with NO signals: the boundary hooks fire
            // whenever the anchor resolved, including over an EMPTY footprint, and a single-target
            // clause lands on the anchor regardless. Walking signals alone would drop those events.
            // Every signalled index has size > 0 (entries exist only once a signal is pushed), so
            // for a cast with no buffered events this set is exactly `signalledIndices`. The main
            // per-index loop below needs no such union: its `indices` is already built over every
            // `critAgg.subAttacks` entry, whiffs included.
            const emissionIndices = [
                ...new Set([...signalledIndices, ...debuffEmittersBySubAttack.keys()]),
            ].sort((a, b) => a - b);
            if (sel.deferredAbilityPerformed) {
                const dap = sel.deferredAbilityPerformed;
                // Gate on the FOOTPRINT ALONE, not on `whiffed` and not on the damage:
                //  • `whiffed` records only that the anchor failed to resolve, so a resolved anchor
                //    over an empty footprint yields {whiffed:false, victimIds:[], damage:0} and
                //    emitting there would be a phantom attack. `on-crit` and `on-debuff-inflicted`
                //    have no damage guard the way `on-deal-damage` incidentally does, so a phantom
                //    event really would fire them.
                //  • `sub.damage` is the POST-funnel `incomingBooked` sum, which is legitimately 0
                //    for a sub-attack whose whole hit was redirected by Protection or transformed
                //    into a DoT. That is a real attack under the locked rule — it struck victims,
                //    it rolled, it must emit — and excluding it ALSO re-inflates the survivors,
                //    because `eventShare` divides the cast's pre-funnel directDamage by the
                //    emitting count. Gating on `damage === 0` here would be wrong for exactly that
                //    reason.
                //    NUANCE: such an event emits, but its outgoing riders do NOT pay out. It
                //    carries `deliveredDamage: 0` and the `on-deal-damage` guard (triggers.ts)
                //    reads THAT rather than `damage`, so the event exists for the log and for the
                //    incoming side while its outgoing riders stay silent.
                //    Note this splits the two cases named above: a DoT transform zeroes
                //    `deliveredDamage`, a Protection REDIRECT does not — the cascade's diverted
                //    chunk still counts as delivered, so a fully-redirected sub-attack still pays
                //    its riders.
                const emitting = critAgg.subAttacks.filter((sub) => sub.victimIds.length > 0);
                if (emitting.length === 0) {
                    // Nothing landed: every sub-attack either whiffed (no anchor) or resolved over
                    // an EMPTY footprint. Note this is a footprint test only — a sub-attack that
                    // struck victims but booked no damage (Protection redirect, DoT transform) is
                    // still an attack and emits above.
                    // The cast still reports ONE attack with the cast-wide aggregate. Its
                    // target-less row is pruned by finalizeMissEntry unless a reactive nested under
                    // it, and that pruning decision must not change.
                    // `deliveredDamage: 0` is REQUIRED, not decorative. `damage` here is the cast's
                    // pre-funnel `directDamage` and stays positive, so an omitted delivered basis
                    // lets the `on-deal-damage` guard's `(deliveredDamage ?? damage)` chain fall
                    // through to it — and riders (Burner's Inferno, Warpstrike, Zeolite) pay out
                    // for a cast that struck nobody. `subAttack` stays undefined: this row has no
                    // sub-attack identity, which is also what makes `flushReflectLogs` drain
                    // everything.
                    steps.push({
                        isEvent: true,
                        run: () =>
                            emitDeferredAbilityPerformed(
                                dap,
                                dap.damage,
                                critAgg.anyCrit,
                                critAgg.critPairs,
                                critAgg.critVictimIds,
                                undefined,
                                0
                            ),
                    });
                    for (const idx of emissionIndices) {
                        pushAttackedSteps(steps, idx, critAgg.subAttacks[idx]);
                        pushDebuffSteps(steps, idx);
                    }
                } else {
                    // Per-event damage: the cast's pre-funnel `directDamage` split across the
                    // sub-attacks (`eventShare`). N=1 ⟹ the divisor is 1 ⟹ the whole figure.
                    const share = eventShare(emitting.length);
                    const emittingIndices = new Set(emitting.map((sub) => sub.index));
                    const indices = [
                        ...new Set([
                            ...critAgg.subAttacks.map((sub) => sub.index),
                            ...signalledIndices,
                        ]),
                    ]
                        .filter((idx) => !emittedEarly.has(idx))
                        .sort((a, b) => a - b);
                    for (const idx of indices) {
                        const sub = critAgg.subAttacks[idx];
                        if (sub && emittingIndices.has(idx)) pushEventStep(steps, dap, sub, share);
                        // Emitted unconditionally on the index, independent of whether this bucket
                        // also produced an event: one `attacked` per victim per sub-attack is what
                        // keeps incoming procs correct. (Since the gate above
                        // tests the footprint alone, a bucket with signals always has an event too
                        // — signals only exist for victims — but the two are kept independent so a
                        // future gate change cannot silently drop `attacked` events.)
                        pushAttackedSteps(steps, idx, sub);
                        // This sub-attack's own debuff events, after its `attacked`.
                        // Unconditional on the index — a bucket can hold debuff events with no
                        // `attacked` signals when every hit was transformed into a DoT.
                        pushDebuffSteps(steps, idx);
                    }
                }
                // Sweep: a sub-attack that buffered log rows but emitted no event (nothing landed)
                // would otherwise leak them into the next turn's row. No-op in every normal case.
                steps.push({ isEvent: false, run: () => flushReflectLogs() });
            } else {
                // runPlayerTurn already emitted this cast's `ability-performed` inline — only the
                // `attacked` fan-out is ours. Same events, same per-victim order, now grouped by
                // sub-attack.
                for (const idx of emissionIndices) {
                    pushAttackedSteps(steps, idx, critAgg.subAttacks[idx]);
                    pushDebuffSteps(steps, idx);
                }
            }
            // Sweep: a reflect whose sub-attack emitted no `attacked` step still raises its own.
            steps.push({ isEvent: false, run: () => flushReflectedAttacked() });
            // The tail runs in one order on every site, both sides: a LEADING `ability-performed`,
            // then the per-victim detonation, then the rest of the sequence (that event's own
            // `attacked`, the debuff events, the later sub-attacks). A Bomb's detonation and its
            // splash resolve before any reaction to the hit (owner ruling R126), and the reactions
            // drain in the order their events were emitted, so the detonation must be emitted
            // before the `attacked` that wakes the victims' reactions.
            //
            // The hoist tests `steps[0]` specifically, NOT `findIndex(isEvent)`. Searching past
            // leading non-event steps would REORDER the stream whenever sub-attack 0 produced
            // `attacked` signals but no event: it would pull sub-attack 1's event forward past
            // sub-attack 0's `attacked`, which then replays after it and attaches sub-attack 0's
            // victims to sub-attack 1's log row. When step 0 is not an event the whole list runs
            // after the detonation, which keeps relative order intact.
            const hoistFirst = steps.length > 0 && steps[0].isEvent;
            if (hoistFirst) runStep(steps[0]);
            // Per-victim skill-triggered detonation. Each victim HIT by this cast that is STILL ALIVE
            // detonates its OWN containers (no role-scale — full stored stacks). Bombs = full shield
            // drain/no pen; inferno+corrosion BYPASS shield (DoT semantics). Credited to the
            // detonating actor's per-round detonation tally + roundPerTargetDamage (HP lands
            // per-victim via applyVictimDamage). `sink` serves both
            // directions. recipe present only when a detonate-dot ability fired.
            const recipe = sel.positionalDetonation;
            if (recipe && recipe.dets.length > 0) {
                applyPerVictimDetonation(recipe, detonationTargets, sink, actor.id, tb);
            }
            for (const step of hoistFirst ? steps.slice(1) : steps) runStep(step);
            return { critAgg, anchorStasisVictims };
        };

        // Rebind the per-round shield-granted accumulator EVERY round (not gated on
        // healTarget) so DPS-mode and team runs reset it too — grantShieldToTarget can fire in
        // any mode, and a stale carry-over would over-report `granted`.
        perActorShieldGranted = new Map<string, number>();
        // Reflect gear set: rebind the per-round reflected-thorns accumulator EVERY round
        // (mirrors perActorShieldGranted), so a stale carry-over never over-reports reflected damage.
        perActorReflected = new Map<string, number>();
        // Bomb-splash-on-death: rebind every round (like perActorShieldGranted) so a stale
        // carry-over never over-reports splash. Written only by the death-seam splash block.
        perActorSplash = new Map<string, number>();
        perActorDetonation = new Map<string, number>();
        perActorDot = new Map();
        if (healTarget) {
            currentRoundHealing = new Map<string, ActorHealing>();
            currentRoundRecipientHealing = new Map<string, ActorHealing>();
            currentRoundSourceRepair = new Map<string, number>();
            const targetMaxHp = maxHpOf(healTarget.id);
            // Clamped to [0, 100] so the reported start % never reads past full or below empty.
            targetHpPctStart =
                targetMaxHp > 0
                    ? Math.min(100, Math.max(0, 100 * (healTarget.currentHp / targetMaxHp)))
                    : 0;
            targetShieldStart = healTarget.shieldPool;
        }

        // Per-focus-turn results; the post-round assembly reads the LAST one for the
        // row's attacker fields. Numeric damage totals are summed across all turns.
        const focusTurns: PlayerTurnResult[] = [];
        // Team-turn resisted enemy applications recorded BEFORE any attacker turn this
        // round (faster team actors). Drained into the FIRST subsequent attacker turn's
        // resistedEnemyDebuffs head; team turns AFTER an attacker turn append to the LAST
        // attacker turn's list (same observable order as the old attackerHasActed +
        // teamResistedEnemyDebuffs staging).
        const pendingResisted: ActiveBuff[] = [];

        // Dead-target turn skip (healing mode): a destroyed heal target does not act. We skip
        // the ENTIRE turn body for that actor — including turn-started/turn-ended emissions and
        // the post-turn status decrement (a dead ship has no live status to tick). Enemy attacker
        // turns are NOT skipped (they keep banking charges and the dead-target damage path returns
        // 0). When the dead actor IS the focus actor a round would otherwise produce ZERO focus
        // turns and the focusTurns.length throw below would fire — so we synthesize a minimal dead
        // focus-turn result (no sourceFired: it did not act) carrying the entering-round
        // enemyHpPct and a zeroed/last-known ctx, just enough for row assembly.
        //
        // Called at TWO sites with identical behavior: (a) the top-of-turn guard (target already
        // dead entering its turn), and (b) immediately after the heal target's OWN turn-start DoT
        // tick (a lethal Corrosion/Inferno tick kills it mid-turn → it must not fall through and
        // act). Returns true when the actor is the dead heal target and the caller must `continue`.
        const handleDeadTargetSkip = (actor: CombatActor): boolean => {
            // A DESTROYED focus does not act, in ANY mode — independent of `healReportActive`.
            // `destroyedRound` is the canonical death signal (state.ts, stamped by
            // `recordDestroyed`); `currentHp <= 0` is NOT, because a never-alive actor (DPS's
            // `hp`-defaults-to-0 focus, see the gate below) also satisfies it
            // (normalizeRoster.ts). Before #415 this case was covered incidentally by the
            // `currentHp` branch below, which DPS mode could never reach (healReportActive was
            // false there) — so a faster enemy killing the focus before its own turn left the
            // focus falling through to act anyway. Checked first, unconditionally.
            if (actor.id === focusActorId && actor.destroyedRound !== undefined) {
                // Mirror the gated branch below: when the destroyed focus IS also the heal
                // target (the default — `healTarget = explicitHealTarget ?? attacker`), it
                // shows no buffs this round.
                if (healTarget && actor.id === healTarget.id) {
                    healTargetBuffs = [];
                }
                pushSynthesizedFocusSkipTurn();
                return true;
            }
            // Gated on `healReportActive`, NOT merely on `healTarget` (#415): `hp` defaults to 0 in
            // `simulateDPS` and on the DPS page, so every DPS focus enters the run at currentHp 0.
            // That is NEVER-ALIVE, not KILLED (normalizeRoster.ts) — reading it as a corpse
            // skipped the focus's whole turn and returned 0 damage for the entire calculator.
            // Measured: 124 tests across 11 files fail without this gate.
            if (!(
                healReportActive &&
                healTarget &&
                actor.id === healTarget.id &&
                healTarget.currentHp <= 0
            )) {
                return false;
            }
            // A destroyed heal target shows no buffs this round.
            healTargetBuffs = [];
            if (actor.id === focusActorId) {
                pushSynthesizedFocusSkipTurn();
            }
            return true;
        };

        // §4.4: the synthesized no-action focus turn pushed when the focus skips its turn (dead
        // heal-target OR stasised). One helper for both callers (handleDeadTargetSkip + the stasis
        // gate) so the shape cannot drift.
        const pushSynthesizedFocusSkipTurn = (): void => {
            // Carries NO `enemyHpPct`: a turn that never happened struck no victim to read one
            // off, and the row reads the enemy roster at the round head instead
            // (`enteringEnemyHpPct`, #341), so no per-turn value is needed.
            const lastKnownCtx = lastTurnCtxByActor.get(focusActorId);
            focusTurns.push({
                action: 'active',
                roundCrit: false,
                hitCrits: [],
                primaryStatusRemovals: [],
                dotsConfig: [],
                dotsLanded: true,
                activeSelfBuffs: [],
                landedEnemyDebuffs: [],
                inflictedEnemyDebuffs: [],
                castStasisStandsOn: () => false,
                resistedEnemyDebuffs: [],
                // A skipped turn casts nothing, so it holds back nothing (clause order).
                deferredEnemyApplications: [],
                // A skipped turn takes no landing draw and fires no positional attack.
                scheduledEnemyEffects: [],
                directDamage: 0,
                secondaryDamage: 0,
                conditionalDamage: 0,
                detonationDamage: 0,
                extraActionGrants: [],
                summons: [],
                // Synthesized skip turn fires no positional attack (no positionalScalars) → this
                // resolver is never invoked; a no-op keeps the required-field shape.
                rollVictimCrit: () => false,
                turnCtx: lastKnownCtx ?? {
                    effectiveAttack: 0,
                    outgoingDotPct: 0,
                    incomingDotPct: 0,
                    effectiveDefence: 0,
                    outgoingHealPct: 0,
                    incomingHealPct: 0,
                },
            });
        };

        // Per-round extra-action bookkeeping: oncePerRound abilities fire at most once
        // per actor per round (key `${actorId}:${abilityId}`); non-chainable insertions are
        // backstopped by the MAX_EXTRA_TURNS_PER_ROUND tripwire, chainable ones capped per granter
        // by MAX_CHAINED_EXTRA_ACTIONS_PER_ROUND. A grant bumps each recipient's PENDING count by 1 (the
        // granter, or every other living ally for an `'other-allies'` grant) — the selection
        // loop then re-picks it at its LIVE speed-rank among the remaining unacted actors
        // (game-verified: re-added to the turn order; acts immediately only when fastest
        // remaining). The selection comparator (orderByTurnPriority via selectNextBySpeed)
        // owns the speed-position + equal-speed tiebreak, so there is no splice to position.
        const extraActionFired = new Set<string>();
        let extraTurnInsertions = 0;
        // Chained extra actions taken this round, per granter (MAX_CHAINED_EXTRA_ACTIONS_PER_ROUND).
        const chainedExtraActions = new Map<string, number>();
        const processExtraActionGrants = (
            granter: CombatActor,
            grants: ExtraActionGrant[]
        ): void => {
            for (const g of grants) {
                const key = `${granter.id}:${g.abilityId}`;
                if (g.oncePerRound && extraActionFired.has(key)) continue;
                if (g.oncePerRound) extraActionFired.add(key);
                if (g.chains) {
                    const taken = chainedExtraActions.get(granter.id) ?? 0;
                    if (taken >= MAX_CHAINED_EXTRA_ACTIONS_PER_ROUND) continue;
                    chainedExtraActions.set(granter.id, taken + 1);
                } else {
                    extraTurnInsertions += 1;
                    if (extraTurnInsertions > MAX_EXTRA_TURNS_PER_ROUND) {
                        throw new Error(
                            `combat round ${r}: extra-action insertions exceeded ` +
                                `MAX_EXTRA_TURNS_PER_ROUND (${MAX_EXTRA_TURNS_PER_ROUND}) — ` +
                                `an extra-action grant is re-firing without bound`
                        );
                    }
                }
                // Route by pool: end-of-round grants (Harvester) bump the end-of-round
                // pool, drained after the normal speed pool; default grants stay speed-positioned
                // in the normal pool. The oncePerRound gate and both caps above apply to BOTH
                // pools.
                // An `'other-allies'` grant (Eelun) gives one turn to every living same-side
                // actor except the granter and counts as ONE insertion above: its fan-out is
                // bounded by the roster, so it cannot run away.
                const recipients =
                    g.recipients === 'other-allies'
                        ? actorsBySide(granter.side).filter(
                              (a) => a.id !== granter.id && a.destroyedRound === undefined
                          )
                        : [granter];
                for (const recipient of recipients) {
                    if (g.endOfRound) {
                        endOfRoundPending.set(recipient.id, endOfRoundPendingOf(recipient.id) + 1);
                    } else {
                        pending.set(recipient.id, pendingOf(recipient.id) + 1);
                    }
                }
            }
        };

        /** Re-arms one dead actor as a fresh combatant (the state list in `rearmDeadAdds`' doc);
         *  shared by summons and `processRestoreAllies`. */
        const reArm = (summoner: CombatActor, actor: CombatActor, rt: PlayerActorRuntime): void => {
            reviveActor(actor, maxHpOf(actor.id));
            statusEngine.clearAll(actor.id);
            cheatDeathConsumed.delete(actor.id);
            cheatDeathConsumedRound.delete(actor.id);
            // The round's row needs a focus turn: a focus re-armed before its slot came up
            // gets the no-action turn its emptied pool no longer produces.
            if (actor.id === focusActorId && pendingOf(actor.id) > 0) {
                pushSynthesizedFocusSkipTurn();
            }
            pending.set(actor.id, 0);
            endOfRoundPending.set(actor.id, 0);
            bus.emit({
                type: 'ship-revived',
                actorId: actor.id,
                round: r,
                summonerId: summoner.id,
            });
            seedPassiveTimedStatuses(
                [rt],
                statusEngine,
                bus,
                actor.side === 'player' ? enemyType : undefined,
                r,
                factionOf
            );
            seedPreCombatShields([rt]);
        };

        /**
         * A cast's summons ("summons two torpedoes in the top row"), run once the cast has
         * resolved, and a cast's named revive ("revives Beleth"), run at the START of the cast
         * through `reviveAllyHook` so the cast's own shields and extra actions reach the revived
         * ally (the extra-action grants are queued after the cast, so the pool reset below cannot
         * zero them). The roster is fixed for the run, so a summon re-arms instead of adding: every
         * DEAD actor on the summoner's side whose ship is the bounty add `addId` comes back in its
         * own cell as a fresh combatant (owner ruling 2026-11-16: a living one is left alone):
         *  - `reviveActor` (state.ts): alive, full HP, its starting shield pool, no charges, no
         *    DoTs/Bombs/accumulators;
         *  - every status it carried is wiped (`StatusEngine.clearAll`) and its Cheat Death is
         *    unspent again;
         *  - its turn pool for the rest of THIS round is emptied, whatever the summoner's speed
         *    relative to it: a unit entering mid-round has missed the round's seeding (every
         *    actor's pool is seeded at round start), so its first turn is next round's;
         *  - its combat-start gains are granted again through the same seeding the fight start
         *    runs (`seedPassiveTimedStatuses`, `seedPreCombatShields`).
         * It is not a repair: no heal event, no repair reaction. Nothing re-arms on a cast that
         * ended the fight.
         * A revive resets exactly the state listed above. Per-fight engine maps keyed by actor id
         * (once-per-fight latches, next-crit-power, the Prophet bonus) are NOT reset, and
         * ally-directed pre-combat grants are NOT re-granted to the revived actor, so a summon of
         * anything with those mechanics must revisit them here.
         */
        const rearmDeadAdds = (summoner: CombatActor, addIds: readonly string[]): void => {
            if (addIds.length === 0 || sideIsWiped()) return;
            for (const actor of actorsBySide(summoner.side)) {
                if (actor.destroyedRound === undefined || actor.shipId === undefined) continue;
                const add = parseNpcShipId(actor.shipId);
                if (!add || !addIds.includes(add.id)) continue;
                const rt = allRuntimesById.get(actor.id);
                if (!rt) continue;
                reArm(summoner, actor, rt);
            }
        };

        /**
         * `restore-allies` abilities (a passive's "if this Unit used its charged skill, all dead
         * allies are restored"), run at the round tail after the end-of-round effects and the
         * round-scoped status expiry. A living owner that cast its charged skill this round
         * re-arms every dead ally on its side through `reArm`; an ally restored here took no
         * end-of-round action, and its turn pool for the round is already spent.
         */
        const processRestoreAllies = (): void => {
            for (const [ownerId, ownerRt] of allRuntimesById) {
                const owner = ownerRt.actor;
                if (owner.destroyedRound !== undefined) continue;
                const restores = [
                    ...ownerRt.castSkills.slots.flatMap((sl) => sl.abilities),
                    ...ownerRt.reactiveAbilities.map((ra) => ra.ability),
                ].filter((a) => a.config.type === 'restore-allies');
                if (restores.length === 0) continue;
                const charged = chargedCastThisRound.has(ownerId);
                if (
                    !restores.some(
                        (a) =>
                            a.config.type === 'restore-allies' &&
                            (!a.config.requiresChargedCast || charged)
                    )
                ) {
                    continue;
                }
                for (const actor of actorsBySide(owner.side)) {
                    if (actor.destroyedRound === undefined || actor.id === ownerId) continue;
                    const rt = allRuntimesById.get(actor.id);
                    if (rt) reArm(owner, actor, rt);
                }
            }
        };
        reviveAllyHook = (casterId, addId) => {
            const caster = allActorsById.get(casterId);
            if (caster) rearmDeadAdds(caster, [addId]);
        };

        // `inTurnLoop` is true only while the selection loop body walks. The two drains outside the
        // loop — the pre-loop `round-started` drain and the round-tail `round-ended` drain — see
        // inTurnLoop=false → Path B (buffer).
        let inTurnLoop = false;

        // Reactive extra-action bridge. PATH A (inTurnLoop): bump the granter's pending
        // count so the selection loop re-picks it at its live speed-rank among the remaining
        // actors (same machinery the attacker/team turn branches use), so a during-turn death
        // grants a SAME-round extra turn. PATH B (no live loop — a death reconciled in one of the
        // drains outside the turn loop, i.e. the `round-started` or `round-ended` drain): buffer
        // onto pendingExtraActions; the next round's pool build flushes it. The granter may be a
        // PLAYER or ENEMY actor (the ship whose death-passive fired), resolved
        // from the combined allActorsById roster; a missing id is impossible (every reactive owner
        // id is in allActors) → skip defensively rather than throw mid-drain.
        const grantExtraAction = (
            granterId: string,
            abilityId: string,
            oncePerRound: boolean,
            endOfRound: boolean,
            recipients?: 'self' | 'other-allies'
        ): void => {
            const granter = allActorsById.get(granterId);
            if (!granter) return;
            if (inTurnLoop) {
                processExtraActionGrants(granter, [
                    { abilityId, oncePerRound, endOfRound, recipients },
                ]);
            } else {
                pendingExtraActions.push({
                    granterId,
                    abilityId,
                    oncePerRound,
                    endOfRound,
                    recipients,
                });
            }
        };

        /** Resolve one queued intent with its side's drain ctx: the turn-block and chain-cap
         *  filters, then executeIntent. Shared by every drain. Side-parameterized: every field
         *  this builds that differs by side is read off `sideCtx` (see `ReactiveSideCtx` for the
         *  full set) — `recipientIds` arrives as executeIntent's `ctx.playerIds`. */
        const runQueuedIntent = (intent: Intent, sideCtx: ReactiveSideCtx): void => {
            // §4.4 TURN-BLOCK reactive suppression: a turn-blocked unit's reactives are
            // FULLY locked out. Drop every queued intent whose OWNER is currently turn-blocked (Stasis OR
            // Disable) — on-attacked, on-ally-attacked, on-crit, on-enemy-destroyed, AND start-of-round
            // self-buffs (Chakara via round-started) all carry intent.ownerId, so this ONE filter covers
            // every reactive type for BOTH sides (every drain resolves through this runner).
            // Filtered at the DRAIN, before executeIntent. Listeners only ENQUEUE (pure), so dropping an
            // intent leaves NO partial state. Incoming effects (damage/heals/ally buffs/DoT ticks) are
            // UNTOUCHED — only the turn-blocked unit's OWN outgoing intents drop.
            // NOTE: Stasis-only sites (break-on-hit, damage-immunity) intentionally keep using isStasised
            // directly — Disable never breaks and does not grant immunity.
            //
            // TWO CARVE-OUTS, both owner rulings (2026-09-15), because what a turn-block
            // switches off is the ship's own PASSIVE SKILL:
            //  - EQUIPMENT. A gear-set bonus or implant effect is not the ship's passive
            //    skill and keeps firing. It shares the passive slot with the ship's
            //    refits, so the provenance rides the ability — read `Ability.source`.
            //  - THE OWNER'S OWN DEATH REACTION. Death releases it: a ship that dies
            //    stasised still resolves Martyrdom's killer-Disable / Salvation's repair.
            //    Same `fromOwnDeath` stamp that exempts them from executeIntent's
            //    dead-owner gate.
            // Judged twice: when the triggering event happened (`ownerTurnBlockedAtEvent` — a hit
            // landing on a stasised ship draws no reaction even when it takes the Stasis to 0) and
            // now (a Stasis that landed after the event, before this reaction resolves — "deals X
            // and inflicts Stasis" draws no reaction to its own hit, R152).
            if (
                (intent.ownerTurnBlockedAtEvent === true || isTurnBlocked(intent.ownerId)) &&
                intent.ability.source !== 'equipment' &&
                !intent.eventCtx?.fromOwnDeath
            ) {
                return;
            }
            // The depth safety net behind the lineage rule (`MAX_REACTION_CHAIN_DEPTH`'s doc).
            const depth = intent.chainDepth ?? 0;
            if (depth > MAX_REACTION_CHAIN_DEPTH) {
                reactionChainProbe.dropped++;
                return;
            }
            if (depth > reactionChainProbe.maxDepth) reactionChainProbe.maxDepth = depth;
            executeIntent(intent, {
                round: r,
                statusEngine,
                bus,
                // Combat-log attribution: the actor whose turn is active when this
                // reactive intent drains. Set per turn (actingActorId); undefined for a
                // round-1 start-of-round reactive or a post-round death-drain reaction
                // (no turn active). The executor's stamping bus brands every reactive
                // emission with this so a later builder nests the reaction under the
                // triggering turn, not the reactor's own turn.
                duringTurnOf: actingActorId,
                reactionFiringId: ++reactionFiringSeq,
                corrosionEntries,
                infernoEntries,
                genericDoTEntries,
                pendingBombs,
                runtimes: sideCtx.runtimes,
                grantAllyCharges: sideCtx.grantAllyCharges,
                removeEnemyCharges: sideCtx.removeEnemyCharges,
                removeChargesFrom: sideCtx.removeChargesFrom,
                grantExtraAction,
                playerIds: sideCtx.recipientIds,
                // Drain `enemy-buff` gates read the union of the OWNER's opposing
                // side's self-buffs (names only).
                enemyAttackerIds: sideCtx.opposingIds,
                isActorAlive,
                selfShieldFullFor: isSelfShieldFull,
                // Name map for the live `ally-on-team` roster check. With no ship names
                // supplied the map is empty → buildDrainContext leaves allyTeamNames
                // undefined → assume-met fallback.
                nameByActorId: nameByActorId.size > 0 ? nameByActorId : undefined,
                lastTurnCtxByActor,
                // #396: the resolver `liveHealChannelPct` needs to shadow the live
                // enemy-applied heal half against the actor's own named statuses.
                selfNamedBuffsFor: (id) => victimSelfBuffs(statusEngine, id, selfBuffLookup),
                liveOwnDefenceFor: (actor) =>
                    liveOwnDefenceOf(
                        statusEngine,
                        selfBuffLookup,
                        actor,
                        standingDefencePctOf(actor.id)
                    ),
                applierDefenceFor: (actor) =>
                    applierDefenceOf(
                        statusEngine,
                        actor,
                        selfBuffLookup,
                        standingDefencePctOf(actor.id)
                    ),
                liveOwnAttackFor: (actor) =>
                    liveOwnAttackOf(
                        statusEngine,
                        selfBuffLookup,
                        actor,
                        liveStandingAttackModifiers(actor.id)
                    ),
                reactiveDealtByOwner,
                enemyType,
                // Prophet (#591): side-agnostic — the same accumulator serves either
                // drain side, so no per-side threading through `sideCtx` is needed.
                addShieldPenBonus,
                armNextCritPower,
                // Bomb damagePerStack resolves per OWNER inside the executor
                // (lastTurnCtxByActor.get(intent.ownerId)) — there is no global
                // effectiveAttack on this ctx.
                recordResisted: (resisted) => {
                    const lastTurn = focusTurns[focusTurns.length - 1];
                    // After an attacker turn this round → append to its resisted list;
                    // before any → stage into pendingResisted (drained into the next
                    // attacker turn's head), mirroring the Task-2 team-resist staging.
                    if (lastTurn) lastTurn.resistedEnemyDebuffs.push(resisted);
                    else pendingResisted.push(resisted);
                },
                // Reactive direct damage (Grif/FrontLine/Judge/Chakara/Incinerator/
                // Rhodium) — full mitigated/crit walk, landed and credited per victim
                // inside applyReactiveDamage.
                applyReactiveDamage,
                // Releases the consequence twins applyReactiveDamage buffered, called by
                // the executor right after the proc's own attack row is emitted.
                flushConsequenceLogs,
                applyCounterAttack,
                counterFiredThisTurn,
                reactionFiredThisAttack,
                // The SAME shared ctx the player turns use, so a reactive
                // heal/shield/cleanse credits the same per-round buckets and mutates the
                // same live target. `healTarget` is anchored in EVERY mode (#415), so
                // `healingCtx` is always built and the reactive heal/shield/cleanse
                // branches are LIVE in DPS mode too — pinned by
                // `dpsBattleShieldParity.test.ts`. What DPS mode omits is the healing
                // REPORT, gated on `healReportActive`.
                healing: healingCtx,
                // Combat-lifetime once-per-battle guard: a flagged reactive
                // repair (Yazid) fires at most once across the whole combat.
                oncePerCombatFired,
                // Combat-lifetime per-(owner, ability, source) event counter for
                // everyNthEvent gates (Zosimos "every second repair → remove charge").
                repairCountBySource,
                // Combat-lifetime proc-chance gates: equipment reactive procs
                // that carry a procChance fire at their stated rate via this accumulator.
                procChanceGates,
                preDecidedConversions,
                pendingBlockDebuffGrants,
                decideBlockDebuffAtLanding,
                // Scoped proc verdict cache (Insidiousness: one roll per cast, plus one
                // per reaction firing that cast sets off).
                procDecisionThisSubAttack,
                // Live lowest-speed-ally gate. UNCONDITIONAL — with a lone attacker the set
                // is {attacker}, so it resolves true.
                isLowestSpeedAllyFor: sideCtx.isLowestSpeedAllyFor,
                // Live self-HP% for drain-time hp-threshold gates: each owner's own
                // current/max HP, both sides (`selfHpGateEveryOwner.integration.test.ts`).
                selfHpPctFor: sideCtx.selfHpPctFor,
                enemyWithMostBuffs: sideCtx.enemyWithMostBuffs,
                // Resolve any actor's RAW affinity (combat-wide map, both sides) so
                // the reactive 'apply'-debuff branch lands vs the ACTUAL target's affinity
                // (e.g. Martyrdom Disable onto the real killer) rather than the applier's
                // precomputed-vs-representative static disadvantage flag.
                affinityOf: (id) => allActorsById.get(id)?.affinity,
                // The OTHER half of the same per-target seam as `affinityOf` above. The
                // 'inflict' arm and the reactive DoT must NOT draw against the owner's
                // cached `liveDebuffLandingChance` — a chance the owner computed for ITS
                // OWN turn target. This resolves the roll the reactive path actually needs:
                // the owner's live effective hacking vs THIS victim's live effective
                // security.
                // Same combat-wide `allActorsById` source as affinityOf/actorById, so it is
                // team-symmetric for free (either id may be on either side).
                liveDebuffLandingChanceFor: (ownerId, victimId) =>
                    reactiveLandingChanceFor(ownerId, victimId),
                // Resolve any actor (either side) by id — the convert-dot
                // executor uses this to find the ACTUAL victim of an ally's DoT
                // application (eventCtx.victimId) instead of the fixed enemy/
                // corrosionEntries closures above (side-biased to the player's single
                // opposing focus). Combat-wide map — no per-side sideCtx field needed.
                actorById: (id) => allActorsById.get(id),
                inflictionStatsFor,
                // Live attack (`liveAttackOf`): a reactive DoT's fallback when `inflictionStatsFor`
                // resolves nothing.
                effectiveAttackFor: (id) => {
                    const a = allActorsById.get(id);
                    return a ? liveAttackOf(a) : undefined;
                },
                // Same shared sink the cast-path forced detonation uses — a
                // reduce-duration shrink can drive a bomb to 0 on EITHER side's actor.
                forceDetonateBomb: (victim, sourceId, damage, bomb) =>
                    forceDetonateBombOnVictim(victim, sink, sourceId, damage, bomb),
                // Side-agnostic ship-role lookup (the SAME
                // roleByActorId map Meatshield's defense-substitution and Graphite's
                // roleFilter already consume) — feeds the reactive `purge` branch's
                // per-victim `enemy-type` re-check (Zeolite: "When this Unit deals
                // damage to a defender"), team-symmetrically.
                roleOf: (id) => roleByActorId.get(id),
                // Live hacking/critDamage for `id` (either side), feeding
                // Belladonna's conversion-chance (hacking) and paired extend-chance
                // (critDamage) gates. Same statusEngine/selfBuffLookup every other
                // effectiveStatsOf call site in this scope uses (e.g. mostBuffsAmong).
                effectiveStatsFor: (id) => {
                    const a = allActorsById.get(id);
                    return a ? effectiveStatsOf(statusEngine, selfBuffLookup, a) : undefined;
                },
                // Live crit rate / crit power for a reactive repair's crit draw — the one
                // source both leech procs read too (`healCritStatsOf`).
                healCritStatsFor: (id) => {
                    const a = allActorsById.get(id);
                    return a ? healCritStatsOf(a) : undefined;
                },
                // Doomsayer enemy-highest-attack resolver, the round's first
                // real activator id, and the shared once-per-round consume set. All
                // inert today — only consumed by the next task's executor branch.
                enemyWithHighestAttack: sideCtx.enemyWithHighestAttack,
                // Chakara's live highest-speed opposing-actor resolver.
                enemyWithHighestSpeed: sideCtx.enemyWithHighestSpeed,
                enemyWithHighestDefense: sideCtx.enemyWithHighestDefense,
                // Living opposing roster for an 'all-enemies' reactive
                // damage proc (Judge/Incinerator per-victim-conditional AoE).
                livingOpposingActorIds: sideCtx.livingOpposingActorIds,
                // Synthesized enemy debuff/DoT NAMES for a victim — the
                // EXACT synthesis buildTurnArgs uses (enemyDebuffNamesForTarget), so a
                // per-victim 'enemy-debuff' name-gate (Incinerator's "with Inferno") reads
                // the same names as an on-cast gate. Combat-wide (both sides) via
                // allActorsById, mirroring actorById/affinityOf. Empty for a missing id.
                enemyDebuffNamesFor: (id) => {
                    const a = allActorsById.get(id);
                    return a ? enemyDebuffNamesForTarget(a) : [];
                },
                // A victim's max HP (`maxHpOf`, the denominator every heal/HP-basis site uses)
                // so the per-victim hp-threshold gate (Judge's "<50% HP") reads a live HP%.
                recipientMaxHpFor: maxHpOf,
                firstActivatorId: sideCtx.firstActivatorId,
                lastStandingId: sideCtx.lastStandingId,
                // Row geometry is side-agnostic: each reads the owner's own side off the actor.
                isFrontOfRowFor: (ownerId) => {
                    const owner = allActorsById.get(ownerId);
                    const row = owner && isAliveTarget(owner) ? ownRowOf(owner) : undefined;
                    if (!owner || row === undefined) return false;
                    return (
                        unitsInRowFrontToBack(aliveTargetsOf(rosterOfSide(owner.side)), row)[0] ===
                        owner
                    );
                },
                ownRowEnemiesFor: (ownerId) => {
                    const owner = allActorsById.get(ownerId);
                    const row = owner ? ownRowOf(owner) : undefined;
                    if (!owner || row === undefined) return [];
                    const opposing = rosterOfSide(owner.side === 'player' ? 'enemy' : 'player');
                    return unitsInRowFrontToBack(aliveTargetsOf(opposing), row).map((a) => a.id);
                },
                selfDestruct: (ownerId) => {
                    const owner = allActorsById.get(ownerId);
                    if (!owner || owner.destroyedRound !== undefined) return;
                    // The self-hit must kill: no shield pool to soak it, no Cheat Death to
                    // intercept it (marked spent, so the lethal resolution records the destroy).
                    owner.shieldPool = 0;
                    cheatDeathConsumed.add(ownerId);
                    applyVictimDamage(
                        SELF_DESTRUCT_MAX_HP_MULTIPLE * maxHpOf(ownerId),
                        owner,
                        selfDestructSink,
                        {
                            byDirectDamage: false,
                            bypassDamageImmunity: true,
                        }
                    );
                    if (owner.destroyedRound === undefined) {
                        throw new Error(`self-destruct: ${ownerId} survived its own self-hit`);
                    }
                },
                oncePerRoundConsumed: sideCtx.oncePerRoundConsumed,
                perRoundFireCounts: sideCtx.perRoundFireCounts,
                // Live not-hit-this-round gate (Alacrity). hitThisRound is a single
                // combat-wide Set, so the SAME closure serves both sides (team-agnostic) —
                // no per-side sideCtx field needed (unlike isLowestSpeedAllyFor).
                wasHitThisRoundFor: (ownerId) => hitThisRound.has(ownerId),
                // Live per-actor own-turn counter (Chrono Reaver /
                // every-n-turns). allActorsById covers both sides in a single combat-wide
                // map — no per-side sideCtx field needed (mirrors wasHitThisRoundFor).
                turnsTakenFor: (ownerId) => allActorsById.get(ownerId)?.turnsTaken ?? 0,
                // Live per-actor count of enemies damaged by that actor's most
                // recent cast this round (Berserker's Marauder Rage, drained via
                // on-deal-damage). Combat-wide map — no per-side sideCtx field needed
                // (mirrors turnsTakenFor/wasHitThisRoundFor). Deliberately NO `?? 1`
                // default — an owner with no recorded footprint (no delegate call has ever
                // set one for it, e.g. before its first turn this combat) has an UNKNOWN
                // footprint, not "hit exactly one enemy". Returning `undefined` lets
                // buildDrainContext's absent-subject guard leave the gate unresolved
                // instead of answering a fabricated 1. Tygr's `gte 2` and Berserker's
                // `gte 3` are unaffected — a fabricated 1 already failed both comparators.
                enemiesHitThisCastFor: (ownerId) => enemiesHitThisCastByActor.get(ownerId),
                // Live adjacent-allies resolver (Fortifying Shroud). Sourced
                // per-side from sideCtx; positional neighbours, else all same-side allies.
                adjacentAllyIdsFor: sideCtx.adjacentAllyIdsFor,
                // OPPOSING-side counterpart (Demolisher bomb-splash's
                // 'adjacent-enemies' anchor resolution). See IntentExecContext.
                adjacentOpposingIdsFor: sideCtx.adjacentOpposingIdsFor,
                footprintAllyIdsFor: sideCtx.footprintAllyIdsFor,
                // The 'lowest-hp-ally' selector. NOT sourced from sideCtx — the
                // closure is already side-relative to the OWNER it is asked about, which is
                // the correct scoping for a drain whose intents can carry either side's
                // owner id, and it shares the cast path's single ranking.
                lowestHpAllyIdFor: lowestHpAllyIdForOwner,
                // #363: actor id → faction, for a reactive `factionFilter`'d ally scope
                // (read by `footprintFilteredRecipients` in triggers.ts). The same
                // side-agnostic map every other #363 site shares — no `sideCtx`/bySide
                // dispatch needed, exactly like the cast-path's `buildTurnArgs` spread
                // above.
                factionOf,
            });
        };

        // Run ONE detached batch of intents in order with one side's ctx — a phase owner's group
        // (`drainInTurnOrder`) or the pre-cast grant batch. What they wake lands on the side
        // queues, which `drainReactions` drains; the lineage rule (`reactionKey`) ends those chains.
        const drainQueue = (batch: Intent[], sideCtx: ReactiveSideCtx): void => {
            for (const intent of batch) runQueuedIntent(intent, sideCtx);
        };

        // Per-round state — reset each round (declared inside the round loop).
        let firstActivatorId: string | undefined;
        const oncePerRoundConsumed = new Set<string>();
        // Per-round fire counts backing Ability.maxPerRound (Sansi) — reset each round alongside
        // oncePerRoundConsumed, shared across both drain sides.
        const perRoundFireCounts = new Map<string, number>();

        // The roster in board-position order (`positionTurnRank`: top 1-4, middle 1-4, bottom
        // 1-4), the game's universal tiebreak. Every "highest/most X" selector below scans this
        // order, so a tie goes to the first ship by position. The sort is stable: actors with no
        // position keep roster order among themselves.
        const byBoardPosition = (roster: AliveRoster): CombatActor[] =>
            [...roster].sort((x, y) => positionTurnRank(x.position) - positionTurnRank(y.position));

        // Opposing actor with the most buffs (Rhodium's enemy-most-buffs purge). Buff count via
        // actorBuffCount — one per stack (R37) — incl. unremovable (fine for SELECTION; removal
        // still respects the unremovable set). Ties → board position (`byBoardPosition`).
        // Returns undefined when no opposing actor carries ANY buff (the case that actually fires)
        // and for an empty roster; the executor NO-OPS on undefined. No live call site can hand it
        // an empty roster: both arguments (`enemyAttackerActors` / `allPlayerActors`) are fixed
        // arrays built from the input rosters and never filtered by death, and the boundary refuses
        // an absent/empty `enemyAttackers`. The empty-roster answer is a total-function contract,
        // not a live branch.
        //
        // #407: LIVENESS IS NOT CHECKED HERE, deliberately — it lives UP at the seam. The
        // `AliveRoster` parameter type can only be produced by `aliveTargetsOf`
        // (targetableActors.ts), so `tsc` rejects any call site that hands this function a raw
        // roster. That is what makes the gate un-forgettable, and why this loop asks nothing about
        // liveness itself. Without it a buffed CORPSE wins the selection and the status lands on
        // the corpse's store — death does not clear an actor's self statuses, and a dead actor
        // takes no turns to tick them down, so a corpse from any earlier round would stay
        // selectable forever. `aliveSelectorTarget.integration.test.ts` observes this.
        const mostBuffsAmong = (roster: AliveRoster): string | undefined => {
            let best: string | undefined;
            let bestCount = -1;
            for (const a of byBoardPosition(roster)) {
                const n = actorBuffCount(statusEngine, a.id);
                if (n > bestCount) {
                    bestCount = n;
                    best = a.id;
                }
            }
            return bestCount > 0 ? best : undefined; // no buffs anywhere → no most-buffs target
        };

        // Opposing actor with the greatest LIVE effective attack (Doomsayer's
        // enemy-highest-attack target). Ties → board position (`byBoardPosition`). #407: the roster arrives already
        // narrowed to the living by `aliveTargetsOf` at the seam, so this passes no
        // `destroyedRound` predicate of its own — see `mostBuffsAmong` above.
        const highestAttackInRoster = (roster: AliveRoster): string | undefined =>
            highestAttackAmong(
                byBoardPosition(roster).map((a) => a.id),
                (id) => {
                    const a = roster.find((x) => x.id === id);
                    return a ? liveAttackOf(a) : 0;
                }
            );

        // Opposing actor with the greatest LIVE effective SPEED (Chakara's
        // enemy-highest-speed round-boundary hit). Reuses the generic highestAttackAmong picker (a
        // max-of-a-stat selector) with a speed accessor. Ties → board position. #407: pre-gated at
        // the seam, same as its sibling above.
        const highestSpeedInRoster = (roster: AliveRoster): string | undefined =>
            highestAttackAmong(
                byBoardPosition(roster).map((a) => a.id),
                (id) => {
                    const a = roster.find((x) => x.id === id);
                    return a ? effectiveStatsOf(statusEngine, selfBuffLookup, a).speed : 0;
                }
            );

        // Opposing actor with the greatest LIVE defence (`liveOwnDefenceOf`: buffs and an
        // opponent's Defense Down included) — Fenri's end-of-round Stasis. Ties → board position.
        // Pre-gated at the seam, same as its siblings above. Stealth does not exclude a ship: this
        // is a selector, not a targeting skill.
        const highestDefenseInRoster = (roster: AliveRoster): string | undefined =>
            highestAttackAmong(
                byBoardPosition(roster).map((a) => a.id),
                (id) => {
                    const a = roster.find((x) => x.id === id);
                    return a
                        ? liveOwnDefenceOf(
                              statusEngine,
                              selfBuffLookup,
                              a,
                              standingDefencePctOf(a.id)
                          )
                        : 0;
                }
            );

        // The id of the sole living actor in a roster, or undefined if !=1 alive.
        // Drives the `last-standing` condition (Last Stand). Recomputed each drain so it
        // reflects deaths recorded before the reactive drain.
        //
        // #407: DELIBERATELY NOT routed through `aliveTargetsOf`. "How many of my team are still
        // standing" is a survivor COUNT, not a targeting question, and the gate's second conjunct
        // (`currentHp > 0`) would silently re-rule the Last Stand gate for a never-alive 0-hp
        // actor. See targetableActors.ts's "WHAT THIS IS NOT FOR".
        const soleSurvivorOf = (roster: CombatActor[]): string | undefined => {
            const living = roster.filter((a) => a.destroyedRound === undefined);
            return living.length === 1 ? living[0].id : undefined;
        };

        // A round's co-located Rhodium purge+damage pair BOTH target
        // 'enemy-most-buffs' and are drained TOGETHER off the SAME queue with ONE ctx instance
        // (the end-of-round phase drains one owner's intents through drainQueue with one ctx,
        // and drainReactions keeps one ctx per side for its whole drain). The purge's own buff removal can zero out the very count that identified
        // the target, so a naive LIVE re-resolution by whichever ability drains SECOND (fixed by
        // sentence position — purge precedes "and deals X% damage" — so purge always drains
        // first) would resolve to nobody even though the FIRST-draining ability already found
        // somebody. `onceByOwner()` memoizes PER (CTX-INSTANCE, ownerId) PAIR: the purge and
        // damage intents belonging to the SAME Rhodium (same ownerId) share one resolution, so
        // they still agree on one pre-purge target — but a SECOND, DIFFERENT-ownerId Rhodium
        // draining off the SAME batch (e.g. two same-side Rhodiums both firing at round-end) gets
        // its OWN fresh resolution, re-evaluated live against the buff state AFTER the first
        // Rhodium's purge already ran. Memoizing on the ctx instance ALONE would reuse the first
        // owner's cached target for every owner in the batch, so the second Rhodium would re-hit
        // the already-stripped target instead of the now-most-buffed one.
        // The NEXT separate drain call in the same round (a fresh
        // playerDrainCtx()/enemyDrainCtx() invocation — e.g. a later turn's pre-cast grant drain)
        // still gets an entirely fresh map and re-resolves live, exactly as before. Scoped to
        // enemyWithMostBuffs only — every other resolver (enemyWithHighestAttack,
        // lastStandingId, etc.) is untouched.
        const onceByOwner = <T>(fn: () => T): ((ownerId: string) => T) => {
            const cache = new Map<string, T>();
            return (ownerId: string) => {
                if (!cache.has(ownerId)) cache.set(ownerId, fn());
                return cache.get(ownerId) as T;
            };
        };

        // #407: THE aliveness gate for the two reactive drain contexts below — one thunk per side,
        // read by every selector in that ctx. Thunked, never hoisted into an array: actors die
        // between drains within a round, and a snapshot would re-admit a corpse. The two are exact
        // mirrors (each side's OPPOSING roster), which is what makes the fix team-symmetric by
        // construction rather than by a pair of parallel edits that could drift.
        const alivePlayerDrainOpposing = (): AliveRoster => aliveTargetsOf(enemyAttackerActors);
        const aliveEnemyDrainOpposing = (): AliveRoster => aliveTargetsOf(allPlayerActors);

        // Player drain — binds the player queue + player-side ctx. A named factory so the pre-cast
        // start-of-turn grant drain reuses the exact same ctx shape as the full drain.
        const playerDrainCtx = (): ReactiveSideCtx => ({
            runtimes: runtimesById,
            recipientIds: playerIds,
            isLowestSpeedAllyFor: (ownerId) => bySide('player').lowestSpeedIds().has(ownerId),
            grantAllyCharges: bySide('player').grantAllyCharges,
            removeEnemyCharges: bySide('player').removeEnemyCharges,
            removeChargesFrom: bySide('player').removeChargesFrom,
            selfHpPctFor: bySide('player').selfHpPctFor,
            // The three opposing-side resolvers below read the REAL positioned enemy roster,
            // unconditionally — there is no mode gate on them. The input boundary refuses an
            // absent or empty `enemyAttackers`, so the roster is always real.
            enemyWithMostBuffs: onceByOwner(() => mostBuffsAmong(alivePlayerDrainOpposing())),
            enemyWithHighestAttack: () => highestAttackInRoster(alivePlayerDrainOpposing()),
            // Plain arrow, NOT onceByOwner — Chakara has no purge/damage race
            // (its co-located clause is a self-buff), so LIVE re-resolution per drain is correct.
            enemyWithHighestSpeed: () => highestSpeedInRoster(alivePlayerDrainOpposing()),
            enemyWithHighestDefense: () => highestDefenseInRoster(alivePlayerDrainOpposing()),
            // Living opposing roster for an 'all-enemies' reactive damage proc
            // (Judge/Incinerator) — each resolved victim's own hp-threshold/enemy-debuff gates are
            // re-checked per victim downstream. #407: reads the shared gate instead of its own
            // inline `destroyedRound` filter, so it now also excludes the never-alive 0-hp shape.
            livingOpposingActorIds: () => alivePlayerDrainOpposing().map((a) => a.id),
            firstActivatorId,
            lastStandingId: soleSurvivorOf(allPlayerActors),
            oncePerRoundConsumed,
            perRoundFireCounts,
            adjacentAllyIdsFor: bySide('player').adjacentAllyIdsFor,
            // A player-owned reactive's 'adjacent-enemies' anchor (the bomb
            // victim) lives on the ENEMY side — mirrors livingOpposingActorIds' direction, not
            // adjacentAllyIdsFor's (which stays bound to this drain's OWN side, player).
            adjacentOpposingIdsFor: bySide('enemy').adjacentAllyIdsFor,
            footprintAllyIdsFor: bySide('player').footprintAllyIdsFor,
            opposingIds: enemyAttackerActorIds,
        });
        // Enemy drain — binds the SEPARATE enemy queue + enemy-side ctx. recipientIds is the
        // enemy-attacker ids, so an enemy→enemy reaction resolves within its own side, and
        // grantAllyCharges is `bySide('enemy')`: a reactive enemy ally-charge grant bumps the
        // enemy attackers' charges, not the player team. Skips entirely when the enemy queue is
        // empty, so a run with no enemy reactives leaves the player path untouched.
        // Uses the enemy executor's own runtime map (NOT runtimesById, which drives leech scan /
        // seeding / credit and must stay player-only).
        // A named factory alongside playerDrainCtx above.
        const enemyDrainCtx = (): ReactiveSideCtx => ({
            runtimes: enemyPlayerRuntimeByActorId,
            recipientIds: enemyAttackerActorIds,
            isLowestSpeedAllyFor: (ownerId) => bySide('enemy').lowestSpeedIds().has(ownerId),
            grantAllyCharges: bySide('enemy').grantAllyCharges,
            removeEnemyCharges: bySide('enemy').removeEnemyCharges,
            removeChargesFrom: bySide('enemy').removeChargesFrom,
            selfHpPctFor: bySide('enemy').selfHpPctFor,
            enemyWithMostBuffs: onceByOwner(() => mostBuffsAmong(aliveEnemyDrainOpposing())),
            enemyWithHighestAttack: () => highestAttackInRoster(aliveEnemyDrainOpposing()),
            // Plain arrow, NOT onceByOwner — see playerDrainCtx's comment.
            enemyWithHighestSpeed: () => highestSpeedInRoster(aliveEnemyDrainOpposing()),
            enemyWithHighestDefense: () => highestDefenseInRoster(aliveEnemyDrainOpposing()),
            // Mirror — an enemy owner scans the living player roster. #407: same
            // shared gate as the player mirror above.
            livingOpposingActorIds: () => aliveEnemyDrainOpposing().map((a) => a.id),
            firstActivatorId,
            lastStandingId: soleSurvivorOf(enemyAttackerActors),
            oncePerRoundConsumed,
            perRoundFireCounts,
            adjacentAllyIdsFor: bySide('enemy').adjacentAllyIdsFor,
            // Mirror of playerDrainCtx's wiring — an enemy-owned reactive's
            // 'adjacent-enemies' anchor lives on the PLAYER side.
            adjacentOpposingIdsFor: bySide('player').adjacentAllyIdsFor,
            footprintAllyIdsFor: bySide('enemy').footprintAllyIdsFor,
            opposingIds: playerIds,
        });
        /**
         * Drain BOTH sides' queues until both are empty (owner ruling 39), then spend the Stasis
         * reductions the drained hits queued (`stasisBreakPending`).
         *
         * Order: the intents woken by the EARLIEST event (`Intent.eventSeq`) resolve first, owner
         * by owner in turn order — `orderByTurnPriority`, re-ranked after each owner exactly like
         * the round-boundary phases, so the player side wins only a cross-team speed tie. An
         * owner's own intents keep their enqueue order. A reaction CAUSED by one of them answers
         * a later event, so it resolves after every reaction to the event that caused it, still
         * inside this drain: Cultivator cleanses → Grif's 75% and Cultivator's 4% repair in turn
         * order → Cultivator's 8% repair answering Grif's hit.
         *
         * One exception to event order: the reactions to a Bomb's detonation
         * (`Intent.answersBombDetonation` — Demolisher's splash and charge removal) resolve before
         * every other queued reaction (owner ruling R126), so the splash lands before Makoli's
         * low-HP repair or an ally's on-crit hit answering the same attack.
         *
         * One drain ctx per side for the whole drain, built on first use (`onceByOwner`'s
         * per-ctx memo relies on that).
         */
        const drainReactions = (): void => {
            const ctxBySide: Partial<Record<Side, ReactiveSideCtx>> = {};
            const ctxFor = (side: Side): ReactiveSideCtx =>
                (ctxBySide[side] ??= side === 'player' ? playerDrainCtx() : enemyDrainCtx());
            flushReflectedAttacked();
            while (intentQueues.player.length > 0 || intentQueues.enemy.length > 0) {
                // A Bomb's detonation and its splash resolve before any other reaction (R126):
                // while an intent answering one is queued, only those are eligible.
                const bombFirst =
                    intentQueues.player.some((i) => i.answersBombDetonation) ||
                    intentQueues.enemy.some((i) => i.answersBombDetonation);
                const eligible = (intent: Intent): boolean =>
                    !bombFirst || intent.answersBombDetonation === true;
                let earliest = Infinity;
                for (const side of ['player', 'enemy'] as const) {
                    for (const intent of intentQueues[side]) {
                        if (eligible(intent)) earliest = Math.min(earliest, intent.eventSeq ?? 0);
                    }
                }
                const byOwner = new Map<string, { side: Side; intents: Intent[] }>();
                for (const side of ['player', 'enemy'] as const) {
                    const queue = intentQueues[side];
                    for (let i = 0; i < queue.length;) {
                        if (!eligible(queue[i]) || (queue[i].eventSeq ?? 0) !== earliest) {
                            i++;
                            continue;
                        }
                        const [intent] = queue.splice(i, 1);
                        const group = byOwner.get(intent.ownerId);
                        if (group) group.intents.push(intent);
                        else byOwner.set(intent.ownerId, { side, intents: [intent] });
                    }
                }
                while (byOwner.size > 0) {
                    const [next] = orderByTurnPriority(
                        [...byOwner.entries()].map(([ownerId, group]) => {
                            const actor = allActorsById.get(ownerId);
                            return {
                                ownerId,
                                group,
                                side: group.side,
                                speed: actor ? effectiveSpeedOf(actor) : 0,
                                position: actor?.position,
                            };
                        })
                    );
                    byOwner.delete(next.ownerId);
                    for (const intent of next.group.intents) {
                        runQueuedIntent(intent, ctxFor(next.side));
                    }
                }
            }
            settleStasisHits();
        };

        // Start-of-turn GRANTS (buffs/shields/heals/charges) apply BEFORE the acting owner
        // casts, so a self-buff boosts the same turn it is granted (matching the game), and a
        // charge counts toward this turn's skill pick (owner ruling 2026-10-22: charges are live —
        // Cobalt one charge short at turn start fires his charged skill that turn). Scoped to
        // the acting owner only. Team-symmetric: drains both side queues, so a ship on either
        // side gets the same pre-cast ordering. Turn-block suppression is inherited from
        // drainQueue's isTurnBlocked filter — a stunned owner's grant is dropped, matching every
        // other reactive.
        const drainStartOfTurnGrants = (ownerId: string): void => {
            // The spliced batch (p/e) is drained in isolation; any follow-up intents a grant
            // chain-enqueues land on the global queues and drain at the normal post-cast point.
            const isGrant = (i: Intent): boolean =>
                i.ownerId === ownerId && i.ability.trigger === 'start-of-turn';
            const take = (queue: Intent[]): Intent[] => {
                const ready: Intent[] = [];
                for (let i = 0; i < queue.length;) {
                    if (isGrant(queue[i])) ready.push(queue.splice(i, 1)[0]);
                    else i++;
                }
                return ready;
            };
            const p = take(intentQueues.player);
            if (p.length) drainQueue(p, playerDrainCtx());
            const e = take(intentQueues.enemy);
            if (e.length) drainQueue(e, enemyDrainCtx());
        };

        /**
         * The acting ship's turn-start Bombs and Echoing Bursts (`applyPositionedTimedBurst`), then
         * the reactions to them, before the ship acts (owner ruling R127): a Bomb exploding at
         * Akula's turn start lets Demolisher take 2 charges first, so a charged skill that was ready
         * is not. Only the intents those detonations woke drain here; anything queued earlier in the
         * turn keeps its post-cast drain. The detonations open no cast chain (`setHitRoot`): they
         * are not the coming skill's hits.
         */
        const burstAtTurnStart = (actor: CombatActor, opposing: CombatActor[]): void => {
            const watermark = eventSeqWatermark();
            setHitRoot(undefined);
            setTurnStartPhase(`${castRootBase ?? 'cast:none'}:turn-start`);
            applyPositionedTimedBurst(actor, sink, opposing);
            const held: Record<Side, Intent[]> = { player: [], enemy: [] };
            for (const side of ['player', 'enemy'] as const) {
                const queue = intentQueues[side];
                for (let i = 0; i < queue.length;) {
                    if ((queue[i].eventSeq ?? 0) < watermark)
                        held[side].push(queue.splice(i, 1)[0]);
                    else i++;
                }
            }
            drainReactions();
            for (const side of ['player', 'enemy'] as const)
                intentQueues[side].unshift(...held[side]);
            setTurnStartPhase(undefined);
            beginCastLiveness();
            setHitRoot(castHitRoot(0), 0);
        };

        /**
         * Round-boundary phases — start of combat, start of round, end of round — resolve in the
         * SAME order as the round's turns, both sides interleaved: OWNER BY OWNER by
         * `orderByTurnPriority` (live effective speed DESC, board position, the player side on a
         * cross-team tie), re-ranked after each owner so a Speed Up/Down granted mid-phase reorders
         * the owners still waiting. An owner's own effects keep their registration order, and any
         * reaction they enqueue drains before the next owner starts.
         *
         * `drainPhaseInTurnOrder` pulls the phase's intents out of both queues, drains whatever
         * else is queued first (player queue then enemy queue), then resolves the phase.
         */
        const takeFromBothQueues = (pred: (i: Intent) => boolean): Record<Side, Intent[]> => {
            const take = (side: Side): Intent[] => {
                const queue = intentQueues[side];
                const taken: Intent[] = [];
                for (let i = 0; i < queue.length;) {
                    if (pred(queue[i])) taken.push(queue.splice(i, 1)[0]);
                    else i++;
                }
                return taken;
            };
            return { player: take('player'), enemy: take('enemy') };
        };
        const drainInTurnOrder = (batch: Record<Side, Intent[]>): void => {
            const byOwner = new Map<string, { side: Side; intents: Intent[] }>();
            for (const side of ['player', 'enemy'] as const) {
                for (const intent of batch[side]) {
                    const group = byOwner.get(intent.ownerId);
                    if (group) group.intents.push(intent);
                    else byOwner.set(intent.ownerId, { side, intents: [intent] });
                }
            }
            while (byOwner.size > 0) {
                const [next] = orderByTurnPriority(
                    [...byOwner.entries()].map(([ownerId, group]) => {
                        const actor = allActorsById.get(ownerId);
                        return {
                            ownerId,
                            group,
                            side: group.side,
                            speed: actor ? effectiveSpeedOf(actor) : 0,
                            position: actor?.position,
                        };
                    })
                );
                byOwner.delete(next.ownerId);
                drainQueue(
                    next.group.intents,
                    next.side === 'player' ? playerDrainCtx() : enemyDrainCtx()
                );
                drainReactions();
            }
        };
        const isStartOfRound = (i: Intent): boolean => i.ability.trigger === 'start-of-round';
        /** Start of COMBAT = a `start-of-round` ability flagged `oncePerCombat` (the Cloaking set's
         *  Stealth). Drained as its own phase before round 1's start-of-round effects, so a
         *  start-of-round gate reading it sees it whichever side the gate is on. */
        const isStartOfCombat = (i: Intent): boolean =>
            isStartOfRound(i) &&
            'oncePerCombat' in i.ability.config &&
            i.ability.config.oncePerCombat === true;
        /** Drain point (a), after `round-started`: start of combat, then start of round. */
        const drainStartOfRound = (): void => {
            const startOfCombat = takeFromBothQueues(isStartOfCombat);
            const startOfRound = takeFromBothQueues(isStartOfRound);
            drainReactions();
            drainInTurnOrder(startOfCombat);
            drainInTurnOrder(startOfRound);
        };
        /** The round tail, after `round-ended`. */
        const drainEndOfRound = (): void => {
            const endOfRound = takeFromBothQueues((i) => i.ability.trigger === 'end-of-round');
            drainReactions();
            drainInTurnOrder(endOfRound);
        };

        // Path-B flush: grants buffered from a PRIOR round's post-round enemy death
        // (on-enemy-destroyed → Sokol/Liberator) bump the granter's pending count for THIS round,
        // so the selection loop picks it up at its live speed-rank among all actors.
        // The round's extraActionFired set + MAX_EXTRA_TURNS_PER_ROUND backstop still bound them.
        // The buffer is drained (cleared) here — each pending grant lands exactly one round after
        // its kill was registered. The bump happens BEFORE the pre-loop drain/turn loop so the
        // granter takes its extra turn in selection order. Empty in normal DPS/healing runs → no-op.
        if (pendingExtraActions.length > 0) {
            const flush = pendingExtraActions.splice(0, pendingExtraActions.length);
            for (const g of flush) {
                const granter = allActorsById.get(g.granterId);
                if (!granter) continue;
                processExtraActionGrants(granter, [
                    {
                        abilityId: g.abilityId,
                        oncePerRound: g.oncePerRound,
                        endOfRound: g.endOfRound,
                        recipients: g.recipients,
                    },
                ]);
            }
        }

        // round-started: the canonical start-of-round trigger. Fires once per round, before any
        // turn-started of that round. In a multi-actor round turn-started fires once per actor, so
        // round-started is the reliable "start of round" signal. Emitted here (after the
        // accumulator + drainReactions are in scope) so its start-of-round intents execute BEFORE
        // any turn; nothing between beginRound and here emits an event.
        // #341: the row's enemy-HP reading, captured HERE — before any turn of this round — so it
        // is the enemy HP% ENTERING the round, which is the semantics the field has always carried
        // and the one the chart tooltip needs: it is the reading an hp-threshold gate evaluated
        // during this round was gated against, so a row showing 25% next to an execute ability that
        // did not fire would be self-contradicting. (An end-of-round reading is a defensible chart
        // value on its own, but it de-synchronises the number from the gate, so it is not a free
        // swap — see `dpsSimulator.test.ts`'s execute-gate case, which reads this row to explain
        // which round the gate switched on.)
        //
        // The value is the opposing roster's HP-WEIGHTED remainder. The DPS page — the only consumer
        // of `RoundData.enemyHpPct`, via `DPSRoundChart` — fields exactly ONE enemy, so this IS that
        // enemy's own live HP%; the weighting keeps it honest if the page ever fields more, and is
        // the same convention `simulateDPS`'s `finalHpPct` already uses for the summary (HP% is an
        // intensive per-actor ratio, so a mean of two percentages would let a scratch on a big
        // enemy read like a kill on a small one).
        //
        // Read from the ROSTER, never from the focus's struck victim (#341): a victim-derived
        // reading needs a stand-in constant on the rounds where the focus struck nobody — an
        // ally-targeted cast, or the synthesized skip row after the focus died — and that stand-in
        // reported "Enemy HP: 100%" on rounds where the real enemy sat at 12%. The roster reading
        // needs no stand-in and answers a multi-enemy round with one number.
        const enteringEnemyHpPct = ((): number => {
            const totalMaxHp = enemyAttackerActors.reduce((sum, a) => sum + maxHpOf(a.id), 0);
            // No HP anywhere to lose (an unspecified/zero-max roster) → nothing has been taken off
            // it. Unreachable on a DPS run (`normalizeRoster` floors every enemy's max HP), but this
            // expression also serves healing/battle-mode rows, which carry no such floor.
            if (totalMaxHp <= 0) return 100;
            const remaining = enemyAttackerActors.reduce(
                (sum, a) => sum + Math.max(0, Math.min(a.currentHp, maxHpOf(a.id))),
                0
            );
            return (remaining / totalMaxHp) * 100;
        })();

        bus.emit({ type: 'round-started', round: r });
        // The round's stack gains (Overload, Blast…) are a start-of-round effect,
        // so they are announced granter by granter in turn order, both sides interleaved; one
        // granter's gains keep their banking order. Reactions they wake follow the same order
        // (`drainReactions` resolves by event order).
        announceAccumGains(statusEngine, bus, (gains) =>
            orderByTurnPriority(
                gains.map((gain) => {
                    const granter =
                        allActorsById.get(gain.granterId) ?? allActorsById.get(gain.ownerId);
                    return {
                        gain,
                        speed: granter ? effectiveSpeedOf(granter) : 0,
                        side: granter?.side ?? 'player',
                        position: granter?.position,
                    };
                })
            ).map((entry) => entry.gain)
        );
        drainStartOfRound();

        // §4.5 Stasis reductions (`stasisBreakPending`, declared before the round loop). An entry
        // is added by the ATTACKER's turn block through `resolveStasisBreaks`, from two sources:
        //   - the anchor victim, via `resolveAnchorStasisBreak` below;
        //   - every covered footprint victim, inside `drivePositionalTurnApply`.
        // `drainReactions` spends every entry after the drain that follows the cast, so the hit's
        // on-attacked reactions still see isStasised=true (test iii) and the victim, if its Stasis
        // reached 0, acts later this round.
        // The re-apply check reads the ACTING attacker's own Stasis writes, so it answers "does
        // this cast's Stasis stand on this victim" and nothing else (`resolveStasisBreaks`). A Stasis
        // applied by a DIFFERENT ship after the mark is queued settles the mark at the apply seam
        // (`setBeforeTimedEnemyApplication` above, #535).
        /**
         * Queue the anchor victim's §4.5 Stasis break for one cast (see `resolveStasisBreaks`).
         *
         * `anchorVictims` is the anchor ids marked as hit while stasised: the positional drive's
         * at-impact marks (one gate read per hit × victim), or none when no drive ran — an
         * undriven cast dealt no damage (`castDealsDamage`), and only direct damage reduces
         * Stasis. Call it AFTER the drive so a Stasis a later sub-attack wrote is seen,
         * and BEFORE the post-damage flush so a pending write meets the mark at the apply seam.
         */
        const resolveAnchorStasisBreak = (
            anchorVictims: Iterable<string>,
            castStasisStandsOn: (victimId: string) => boolean
        ): void => resolveStasisBreaks(anchorVictims, castStasisStandsOn);
        inTurnLoop = true;
        try {
            let selectionGuard = 0;
            // Pick the next actor to act, OWNING the pending decrement. Drain the NORMAL
            // pool first — the unacted actor with the highest CURRENT effective speed (reads live
            // speed buffs → mid-round Speed Up/Down reorders the remainder). Only once the normal
            // pool is fully drained do we consult the END-OF-ROUND pool (Harvester-style grants),
            // again picked by speed AMONG end-of-round actors but unconditionally after every normal
            // action. Returns undefined once both pools are empty → the round ends.
            const selectNext = (): CombatActor | undefined => {
                aliveAtCastStart = null;
                const normal = selectNextBySpeed(roundActors, pendingOf, effectiveSpeedOf);
                if (normal) {
                    pending.set(normal.id, pendingOf(normal.id) - 1);
                    return normal;
                }
                const eor = selectNextBySpeed(roundActors, endOfRoundPendingOf, effectiveSpeedOf);
                if (eor) {
                    endOfRoundPending.set(eor.id, endOfRoundPendingOf(eor.id) - 1);
                    return eor;
                }
                return undefined;
            };
            for (let actor = selectNext(); actor; actor = selectNext()) {
                // A side can be wiped OUTSIDE a turn. Both the start-of-round drain
                // (drain point (a), above) and the previous round's end-of-round drain credit real
                // damage — Rhodium, Grif, FrontLine, Chakara and Incinerator all carry passives
                // that fire there. Without this check the loop would go on to select an actor and
                // let it cast into an empty board, reintroducing exactly the whiff this rule
                // deletes. Checked BEFORE the turn body, so no actor acts after the wipe.
                if (sideIsWiped()) {
                    matchOver = true;
                    break;
                }
                if (++selectionGuard > MAX_SELECTION_TICKS) {
                    throw new Error(
                        `combat round ${r}: turn selection did not terminate (pending actions not draining)`
                    );
                }

                // Dead-target turn skip (top-of-turn): the heal target is already destroyed
                // entering its turn → skip the turn body (see handleDeadTargetSkip above).
                if (handleDeadTargetSkip(actor)) {
                    continue;
                }

                // General dead-actor turn skip (correctness): an actor DESTROYED earlier this
                // round (e.g. a player AoE killed an enemy attacker scheduled later in the turn
                // order, or a walked team ship that died) must NOT act when its turn comes up —
                // no turn-started/turn-ended emit, no runPlayerTurn, no damage. A plain `continue`
                // is correct: every per-iteration step below (turn-started emit, the kind-branch
                // turn body, drainReactions, turn-ended) is THIS actor's own turn
                // work, which a dead actor does none of. The pending decrement already happened in
                // selectNext BEFORE the body runs, so the dead actor's pending is consumed
                // and termination is preserved. Extra-action grants only fire from inside a live
                // turn body, so a skipped actor produces none.
                //
                // The signal is `destroyedRound !== undefined` (set by recordDestroyed when the
                // actor's HP first reaches 0) — NOT `currentHp <= 0`: a manual/flat enemy attacker
                // is constructed with stats.hp 0 (HP not modelled) → currentHp starts at 0 yet it
                // was never destroyed and MUST keep acting. Only an actor that ACTUALLY died is
                // skipped.
                //
                // ONE actor is deliberately exempt (it keeps flowing through its EXISTING special
                // handling even after destruction): the dead HEAL TARGET → handleDeadTargetSkip
                // above (healTargetBuffs=[] + the synthesized dead-focus turn). It already
                // `continue`d if dead, so reaching here means it's alive; the exemption is
                // belt-and-suspenders.
                if (
                    actor.destroyedRound !== undefined &&
                    !(healTarget && actor.id === healTarget.id)
                ) {
                    continue;
                }

                // Stamp the acting actor as the prospective lethal attacker BEFORE its
                // damage is applied. Every DIRECT-damage path this turn (focus/team→enemy via
                // applyOutgoingToEnemy, enemy→player via applyIncomingToTarget, positional apply,
                // the non-positional firing hit) routes through the wrappers that read this, so a
                // kill they cause is attributed here. The DoT-tick batch (heal-target turn-start)
                // is the one intake that runs in this same turn yet passes byDirectDamage:false,
                // so it never uses this value as a killer.
                actingActorId = actor.id;
                castInfliction = undefined;
                // The bounty adds this turn's cast summons (`rearmDeadAdds`).
                let castSummons: readonly string[] = [];
                // This turn's cast opens a new reaction chain per sub-attack (`castHitRoot`).
                castRootBase = `cast:${++castRootSeq}`;
                setHitRoot(castHitRoot(0), 0);

                // Reset the once-per-attack counter guard at each actor turn-start so a later
                // attack (a different turn) can counter again while all per-hit `attacked` events
                // of ONE sub-attack collapse to a single counter. The key carries the sub-attack
                // index, so within a `hits: N` cast the key alone separates the N attacks; this
                // clear separates one turn from the next.
                counterFiredThisTurn.clear();
                // Reset the self-rider once-per-attack guard beside the counter guard so a
                // later attack re-applies a self-scoped on-attacked rider.
                reactionFiredThisAttack.clear();
                preDecidedConversions.clear();
                pendingBlockDebuffGrants.clear();
                // Drop the scoped proc verdicts so this turn rolls afresh (Insidiousness: this
                // turn's cast gets its own roll and its own one-success cap).
                procDecisionThisSubAttack.clear();

                // Set the active carrier for the own-turn reprieve: a TIMED status landing on this
                // actor during its own turn (its own buffs, and debuffs reactions land on it —
                // R123) survives this turn's Post Turn and lasts through its next turn. Read
                // statusEngine's `landsOnActingHolder`. Team-symmetric. Must run BEFORE the turn
                // body lands any status, so it precedes the kind-branch below.
                statusEngine.beginTurn(actor.id);

                bus.emit({ type: 'turn-started', actorId: actor.id, round: r });
                announceAccumGains(statusEngine, bus);
                // LOG-ONLY per-turn snapshot of the acting actor's live modelled stats
                // (no listener subscribes — see the events.ts doc comment). The status-mode
                // `effectiveStatsOf` fold, with attack and defence from `liveAttackOf` and
                // `liveOwnDefenceOf` so an opponent's Attack Down and Defense Down show.
                {
                    const snapshotEff = effectiveStatsOf(statusEngine, selfBuffLookup, actor);
                    bus.emit({
                        type: 'stats-snapshot',
                        actorId: actor.id,
                        round: r,
                        stats: {
                            attack: liveAttackOf(actor),
                            defence: liveOwnDefenceOf(
                                statusEngine,
                                selfBuffLookup,
                                actor,
                                standingDefencePctOf(actor.id)
                            ),
                            crit: snapshotEff.crit,
                            critDamage: snapshotEff.critDamage,
                            defensePenetration: snapshotEff.defensePenetration,
                            speed: snapshotEff.speed,
                            hacking: snapshotEff.hacking,
                            security: snapshotEff.security,
                            currentHp: actor.currentHp,
                            maxHp: actor.stats.hp,
                            shieldPool: actor.shieldPool,
                        },
                    });
                }
                // Bump the actor's own-turn counter so every-n-turns conditions
                // can evaluate the live N. Incremented AFTER turn-started so end-of-turn
                // (turn-ended) reactive drains — which run later — read the correct N. 1-based
                // (turnsTaken=1 on the first own turn) matches the evaluator's `t % period === offset`.
                //
                // STASIS/DISABLE: this increment is UNCONDITIONAL — it bumps even on a turn the
                // actor skips under Stasis/Disable, unlike advanceChargeCadence, which is gated
                // behind !isTurnBlocked. Keeping it monotonic is DELIBERATE: turn-ended and the
                // reactive drains fire on skipped turns too, so freezing the counter on a skip
                // would let an every-n-turns gate spuriously re-fire against the frozen value —
                // instead the cadence loses the skipped tick and resumes on the original residue
                // (the next own-turn that satisfies `t % period === offset`).
                //
                // NO gating is needed HERE for an every-n-turns periodic proc: it is a REACTIVE
                // intent carrying intent.ownerId, so the §4.4 reactive-intent drain filter decides
                // it. That filter drops a turn-blocked owner's SHIP-PASSIVE intent but keeps an
                // EQUIPMENT one (`intent.ability.source === 'equipment'`) — gear keeps working while
                // its holder is stasised or disabled (owner ruling 2026-09-15). So a blocked
                // Chrono Reaver turn still banks the implant's periodic charge, while the +1/turn
                // baseline (advanceChargeCadence, gated behind !isTurnBlocked) banks nothing.
                // Golden: chronoReaverCharge.integration.test.ts ("stasis suppression").
                actor.turnsTaken += 1;

                // Apply this actor's start-of-turn GRANTS before it acts (see
                // drainStartOfTurnGrants). Runs for every acting actor on both sides.
                drainStartOfTurnGrants(actor.id);

                // Turn-start DoT-tick prologue: EVERY acting actor (focus, walked-team ally, enemy
                // attacker) ticks its OWN DoT containers against its OWN HP at its turn-start —
                // the universal rule, DoTs tick at the afflicted ship's turn-start.
                //
                // The HEAL-TARGET branch additionally snapshots for display and routes the ticked
                // damage into the INCOMING-damage accounting (shield-first → HP → ship-destroyed →
                // the victim's per-actor intake bucket) — NOT the player→enemy damage path. Both
                // branches reuse tickDoTs: the applier's effectiveAttack and DoT-damage sides come
                // from the entry's sourceId via lastTurnCtxByActor, and corrosion scales with the
                // AFFLICTED ship's own max HP. The dead-target guard above already skipped a
                // destroyed heal target, so it is alive here. Empty containers → a no-op.
                //
                // The per-victim branch lands HP via applyVictimDamage (DoT → bypass shield).
                //
                // OUTSIDE every `if (!isTurnBlocked)` stasis gate (this prologue precedes all
                // kind-branches) → a STASISED victim STILL ticks, matching the heal-target
                // precedent and the E5-symmetry invariant. Moving this inside a stasis gate would
                // wrongly silence a stasised victim's DoTs.
                //
                // `healTarget = explicitHealTarget ?? attacker` in every mode, so the focus matches
                // `isHealTarget` and its turn-start DoT tick takes the heal-target branch instead
                // of the per-victim one. Both branches book the same intake and the same
                // per-applier damage dealt.
                const isHealTarget = !!healTarget && actor.id === healTarget.id;
                if (isHealTarget) {
                    // Snapshot BEFORE tickDoTs so expiring entries still appear in the
                    // display panel (mergeDoTsForDisplay + buildEnemyRoundEffects read it).
                    tankDotSnapshot = {
                        corrosion: healTarget.corrosionEntries.map((e) => ({
                            sourceId: e.sourceId,
                            tier: e.tier,
                            stacks: e.stacks,
                        })),
                        inferno: healTarget.infernoEntries.map((e) => ({
                            sourceId: e.sourceId,
                            tier: e.tier,
                            stacks: e.stacks,
                        })),
                    };
                    let tankDotDamage = 0;
                    // Per-applier dealt detail for this tick batch (see the per-victim branch
                    // below, which books the same map).
                    const tankDealtBySource = new Map<string, number>();
                    // #358 ADDENDUM 3 (C2/C4): the same batch as THROWN — no Vortex Veil
                    // DoT-reduction, and a re-booked `convertHitToSelfDot` slice at its
                    // pre-defence size. Feeds the funnel's raw ("damage absorbed") axis only.
                    let tankDotDamagePreMit = 0;
                    tickDoTs({
                        corrosionEntries: healTarget.corrosionEntries,
                        infernoEntries: healTarget.infernoEntries,
                        genericDoTEntries: healTarget.genericDoTEntries,
                        // Corrosion scales with the afflicted ship's HP — the tank's own max HP.
                        enemyHp: maxHpOf(healTarget.id),
                        ctxFor: (sourceId) => lastTurnCtxByActor.get(sourceId),
                        emitTicked: (dotType, damage, stacks, tier) =>
                            bus.emit({
                                type: 'dot-ticked',
                                targetId: healTarget.id,
                                round: r,
                                dotType,
                                damage,
                                stacks,
                                tier,
                            }),
                        // Sum the ticked damage across all appliers; route it as INCOMING to the tank
                        // (NOT into a player damage row). expireStacks inside tickDoTs ages the entries.
                        credit: (
                            sourceId,
                            dotType,
                            damage,
                            preMitigation,
                            dealtCreditId,
                            convertedFromHit
                        ) => {
                            tankDotDamage += damage;
                            tankDotDamagePreMit += preMitigation;
                            const creditedTo = dealtCreditId ?? sourceId;
                            tankDealtBySource.set(
                                creditedTo,
                                (tankDealtBySource.get(creditedTo) ?? 0) + damage
                            );
                            // The applier is threaded through, so its standing damage-dealt leech
                            // pays out on a tick against the heal target — the same proc the
                            // sibling per-victim branch below uses. `dotType` IS a LeechChannel
                            // subset, so it passes straight through.
                            //
                            // EXCEPT on a converted entry: a hit the heal target transformed into
                            // a self-DoT is nobody's damage dealt, so it pays no damage-dealt
                            // leech to the converter (which is this entry's `sourceId`) — read
                            // `ActiveDoTStack.convertedFromHit`'s doc for the ruling. The sibling
                            // per-victim branch below carries the same skip.
                            //
                            // The aggregate `tankDotDamage` above is still what
                            // `applyIncomingToTarget` books; this proc writes HEAL buckets and
                            // pools only and never touches a damage number, so no DoT figure
                            // moves. Cadence: `tickDoTs` calls `credit` once per ENTRY, so the
                            // owner's heal-crit gate draws once per entry — matching instance 1.
                            if (!convertedFromHit) {
                                procStandingLeechesPerVictim(sourceId, damage, dotType);
                            }
                        },
                        // The tank's own DoT reductions (Vortex Veil, Voron's passive).
                        incomingDotFactor: (dotType) =>
                            incomingDotReductionFor(healTarget.id, dotType),
                        // Its live Inc. DoT Damage Up raises a hit it converted into a DoT.
                        convertedDotDamageFactor: () =>
                            composeDotDamageFactor(
                                0,
                                victimIncomingDotDamagePct(statusEngine, healTarget.id)
                            ),
                        // The tank is the ticking victim.
                        dotMultFor: (ctx, dotType) => victimDotMult(ctx, healTarget, dotType),
                    });
                    // The `credit` callback above threads the applier through to
                    // `procStandingLeechesPerVictim`, so a standing damage-dealt leech pays out
                    // on a tick against the heal target. The incoming direction is deliberately
                    // absent — a DoT tick does NOT proc the victim's damage-taken leech.
                    if (tankDotDamage > 0) {
                        // A DoT-tick batch is an AGGREGATE of multiple appliers with no single
                        // killer → byDirectDamage:false, killerId undefined (overrides the
                        // wrapper's direct-damage default). A defaulted true would wrongly tag a
                        // DoT kill as a direct hit, which Faust's counter distinguishes.
                        applyIncomingToTarget(tankDotDamage, healTarget, {
                            byDirectDamage: false,
                            // #358 ADDENDUM 3: without this the funnel defaults the raw axis to
                            // `tankDotDamage` (the post-reduction figure) and a deferred
                            // transform slice migrates permanently off the raw axis — see
                            // `ActiveDoTStack.perTickPreMitigation`.
                            preMitigationDamage: tankDotDamagePreMit,
                        });
                        roundPerTargetDamage.set(
                            healTarget.id,
                            (roundPerTargetDamage.get(healTarget.id) ?? 0) + tankDotDamage
                        );
                        for (const [sourceId, dealt] of tankDealtBySource) {
                            creditDealt(sourceId, healTarget.id, dealt);
                        }
                    }
                    // Dead-is-dead: if the turn-start DoT tick was LETHAL the tank just died
                    // (recordDestroyed fired inside applyIncomingToTarget). It must NOT fall through
                    // and take a full turn — re-run the SAME dead-target skip as the top-of-turn
                    // guard. (With Cheat Death the intercept floored HP at 1 → not dead → false → it
                    // acts normally.) The reactions to the tick and the death resolve first, in this
                    // turn, the block that holds the death.
                    if (actor.destroyedRound !== undefined) drainReactions();
                    if (handleDeadTargetSkip(actor)) {
                        continue;
                    }
                } else {
                    // Per-victim DoT tick (both sides). The actor ticks its OWN containers
                    // against its OWN HP only when it is POSITIONAL against its opposing roster
                    // (with no positioned opposing actors this is a no-op).
                    const sideIsPlayer = actor.side === 'player';
                    const opposing = sideIsPlayer ? enemyAttackerActors : allPlayerActors;
                    const hasDots =
                        actor.corrosionEntries.length > 0 ||
                        actor.infernoEntries.length > 0 ||
                        actor.genericDoTEntries.length > 0;
                    if (hasDots && isPositional(actor.position, opposing)) {
                        let total = 0;
                        // RESHAPE: per-`sourceId` dealt detail for THIS tick batch —
                        // multiple distinct DoT appliers can tick on the same victim in the
                        // same round, so a single collapsed attacker id (like every other
                        // site) would misattribute. Populated on BOTH sides (team-symmetric:
                        // an enemy's DoT ticking on a player ally must attribute too), unlike
                        // the `!sideIsPlayer`-gated `perActorDot` DPS map below, which stays
                        // exactly as it was.
                        const tickDealtBySource = new Map<string, number>();
                        // #358 ADDENDUM 3 (C2/C4): the raw twin of `total`. See the heal-target
                        // branch above — same reason, same axis.
                        let totalPreMit = 0;
                        tickDoTs({
                            corrosionEntries: actor.corrosionEntries,
                            infernoEntries: actor.infernoEntries,
                            genericDoTEntries: actor.genericDoTEntries,
                            // Corrosion scales with the AFFLICTED ship's own max HP.
                            enemyHp: maxHpOf(actor.id),
                            ctxFor: (sourceId) => lastTurnCtxByActor.get(sourceId),
                            emitTicked: (dotType, damage, stacks, tier) =>
                                bus.emit({
                                    type: 'dot-ticked',
                                    targetId: actor.id,
                                    round: r,
                                    dotType,
                                    damage,
                                    stacks,
                                    tier,
                                }),
                            credit: (
                                sourceId,
                                dotType,
                                damage,
                                preMitigation,
                                dealtCreditId,
                                convertedFromHit
                            ) => {
                                total += damage;
                                totalPreMit += preMitigation;
                                // DISPLAY axis. `dealtCreditId` is set only on a
                                // `convertHitToSelfDot` entry, where the applier is the victim
                                // itself but the damage was dealt by whoever threw the converted
                                // hit — read `ActiveDoTStack.dealtCreditId`'s doc. Every other
                                // entry falls back to the applier.
                                const creditedTo = dealtCreditId ?? sourceId;
                                tickDealtBySource.set(
                                    creditedTo,
                                    (tickDealtBySource.get(creditedTo) ?? 0) + damage
                                );
                                // Only PLAYER-dealt DoTs ticking on an ENEMY victim are the
                                // focus player's outgoing DPS → surface via perActorDot (keyed
                                // by the DEALER; the C1 fold reads perActorDot[focus]).
                                // Enemy-dealt DoTs on a player victim are NOT the focus's DPS.
                                if (!sideIsPlayer) {
                                    const e = perActorDot.get(creditedTo) ?? {
                                        corrosion: 0,
                                        inferno: 0,
                                        generic: 0,
                                    };
                                    e[dotType] += damage;
                                    perActorDot.set(creditedTo, e);
                                }
                                // This DoT-tick branch procs the
                                // APPLIER's standing damage-dealt leech too, via the same
                                // per-victim proc the firing hit uses. For the two-proc
                                // landscape, the scope handling and why this makes both sides
                                // team-symmetric by construction, see the canonical block
                                // comment above `procStandingLeechesPerVictim`'s definition
                                // in this file — not repeated here.
                                //
                                // SPECIFIC TO THIS CALL SITE: the tick's damage is already credited
                                // by the `total`/`tickDealtBySource` writes above, and the
                                // per-victim proc touches HEAL buckets/pools only, so no damage
                                // number moves. Cadence: `tickDoTs` calls `credit` once per ENTRY, so
                                // the owner's heal-crit gate draws once per entry here too.
                                //
                                // MECHANICS axis — deliberately `sourceId`, never `creditedTo`:
                                // a hit the victim converted into a DoT is not the attacker's
                                // "damage dealt", so it buys the attacker no leech however the
                                // number is displayed. And by the same ruling it buys the
                                // CONVERTER — which is that `sourceId` — nothing either, so a
                                // converted entry procs no damage-dealt leech at all. Read
                                // `ActiveDoTStack.convertedFromHit`'s doc; the sibling
                                // heal-target branch above carries the same skip.
                                if (!convertedFromHit) {
                                    procStandingLeechesPerVictim(sourceId, damage, dotType);
                                }
                            },
                            // This actor's own DoT reductions (Vortex Veil, Voron's passive).
                            incomingDotFactor: (dotType) =>
                                incomingDotReductionFor(actor.id, dotType),
                            // Its live Inc. DoT Damage Up raises a hit it converted into a DoT.
                            convertedDotDamageFactor: () =>
                                composeDotDamageFactor(
                                    0,
                                    victimIncomingDotDamagePct(statusEngine, actor.id)
                                ),
                            // This actor IS the ticking victim.
                            dotMultFor: (ctx, dotType) => victimDotMult(ctx, actor, dotType),
                        });
                        if (total > 0) {
                            // DoT batch: bypass shield (byDirectDamage:false), aggregate of
                            // appliers with no single killer. Mirrors the heal-target route
                            // (applyIncomingToTarget == applyVictimDamage + sink + pen 0).
                            applyVictimDamage(total, actor, sink, {
                                byDirectDamage: false,
                                // #358 ADDENDUM 3 — see the heal-target branch's twin.
                                preMitigationDamage: totalPreMit,
                            });
                            roundPerTargetDamage.set(
                                actor.id,
                                (roundPerTargetDamage.get(actor.id) ?? 0) + total
                            );
                            // RESHAPE: one roundPerTargetDealt entry PER distinct
                            // applier — do not collapse to a single guessed attacker (see
                            // tickDealtBySource above). Σ over sourceIds here == `total`, so
                            // this write reconciles with the unchanged victim-keyed write above.
                            for (const [sourceId, dealt] of tickDealtBySource) {
                                creditDealt(sourceId, actor.id, dealt);
                            }
                        }
                        // Lethal turn-start tick → skip the rest of the turn. INTENTIONALLY
                        // follows the heal-target lethal convention (skip the shared post-turn
                        // block: decrements / turn-ended), NOT the timed-burst convention. The
                        // reactions to the tick and the death resolve first, in this turn, the
                        // block that holds the death.
                        if (actor.destroyedRound !== undefined) {
                            drainReactions();
                            if (actor.id === focusActorId) pushSynthesizedFocusSkipTurn();
                            continue;
                        }
                    }
                }

                if (actor.kind === 'attacker') {
                    // ====================================================================
                    // ATTACKER TURN — the full damage/buff/DoT-application pipeline lives
                    // in runPlayerTurn (playerTurn.ts), minus the DoT-processing calls
                    // (tickDoTs / processBombs / processAccumulators) which run on the enemy
                    // turn. It returns everything the round's RoundData row needs from this
                    // turn; the numeric damage fields fold into the round accumulator below.
                    // The attacker's per-actor config/gates/stats are bundled in
                    // attackerRuntime (built once at setup).
                    // ====================================================================
                    // §4.3 STASIS GATE: a stasised actor SKIPS its action body
                    // (active/charged skill + attack + status applications). The DoT-tick
                    // prologue (healTarget branch above) and the Post-Turn decrements (below)
                    // STILL run — the guard wraps ONLY this action body. Duration N therefore
                    // skips exactly N scheduled actions (each skipped turn decrements Stasis).
                    // A stasised FOCUS actor must push a synthesized focus turn so the
                    // post-round `focusTurns.length` guard does not throw.
                    if (!isTurnBlocked(actor.id)) {
                        // First REAL activation of the round (Stasis/Disable-skipped
                        // actors never enter these blocks). ??= writes once.
                        firstActivatorId ??= actor.id;

                        // PER-POSITIONED-PLAYER TIMED BURST: enemy-seeded bombs/accumulators on the
                        // focus attacker burst against its OWN HP at its turn-start, via the sink.
                        // Mirror of the enemy site's own burst; a no-op when the actor carries no
                        // timed entries. Canonical turn-start order is tickDoTs, then the Bombs
                        // and accumulators together in order of application.
                        burstAtTurnStart(actor, enemyAttackerActors);

                        // Dead-after-burst guard: a lethal self-burst stamps
                        // destroyedRound inside applyVictimDamage AFTER the top-of-turn dead-skip
                        // already ran. Key off destroyedRound (NOT currentHp > 0 — bare actors carry
                        // currentHp 0). healTarget carve-out mirrors the top-of-turn guard. A focus
                        // actor killed by its own burst must still push a synthesized focus turn so
                        // the post-round focusTurns.length guard does not throw.
                        // #415: the `focusActorId` clause is the MID-TURN twin of the unconditional
                        // branch in handleDeadTargetSkip — the top-of-turn guard cannot catch this
                        // death, which is the whole reason this second check exists. `healTarget`
                        // is anchored to the focus in every mode, so without that clause the
                        // healTarget carve-out would let a focus killed by its own turn-start timed
                        // burst cast anyway. A DESTROYED FOCUS MUST NEVER ACT, in any mode; the
                        // carve-out applies only to a heal target that is NOT the focus (an
                        // explicitly-healed walked ally).
                        const burstDestroyedActor =
                            actor.destroyedRound !== undefined &&
                            (actor.id === focusActorId ||
                                !(healTarget && actor.id === healTarget.id));
                        if (!burstDestroyedActor) {
                            // On a charge-firing turn, resolve BOTH the footprint pattern
                            // and the target selection from the CHARGED axes (each falls back to
                            // the active axis when unset) — mirrors runPlayerTurn's own action
                            // predicate exactly, evaluated here BEFORE
                            // runPlayerTurn consumes the charge (advanceChargeCadence runs inside
                            // it, after the decision, so actor.charges is still the pre-decision
                            // value at this point).
                            const willFireCharged = willFireChargedFor(actor);
                            const target = willFireCharged
                                ? parsedChargedTargetFor(actor)
                                : parsedTargetFor(actor);
                            const pattern = willFireCharged
                                ? parsedChargedPatternFor(actor)
                                : parsedPatternFor(actor);
                            // Positional target selection. When the focus attacker (`actor`)
                            // carries a board position AND the positioned enemy roster
                            // (`enemyAttackerActors`) has positioned actors, resolve the focus's
                            // parsed target (`input.target`) to a single living enemy and bind THIS
                            // turn to it. The normalization boundary places and targets every actor
                            // of every caller, so this is the ORDINARY path. When the selection is
                            // null — not positional, or positional with no living positioned enemy
                            // target — `selectTurnTarget` answers "no victim": there is NO stand-in
                            // binding to fall through to, so `tgt` is either a real positioned
                            // actor or absent. Every per-target binding derives from `tgt`
                            // uniformly. HP decline is not passed in: runPlayerTurn derives it from
                            // the struck victim's currentHp (max − currentHp), so both cases read
                            // `tgt` uniformly — no separate decline ternary here.
                            const { tgt, tgtCell } = selectTurnTarget(actor);
                            // `tgt` is undefined when this cast targets an ALLY — there is
                            // no opposing victim to resolve. The turn still RUNS (a repair/buff must
                            // land); only the victim-derived context is absent. Skipping here would
                            // permanently silence all 24 shipped ally-target support ships.
                            // Predict whether the engine will resolve this cast POSITIONALLY.
                            // The full `positional` gate below adds `turn.positionalScalars != null`
                            // (⟺ a damage ability fired). runPlayerTurn suppresses its inline
                            // ability-performed emit ONLY when this flag AND hasDamageAbility both
                            // hold — so the suppression condition matches the `positional` gate for
                            // every turn that HAS a victim. A non-damage cast keeps its inline emit
                            // (flag ignored).
                            // This flag is deliberately NOT victim-fenced, even though the
                            // `positional` gate below now is. (1) Fencing it would buy nothing for the
                            // event: with no victim runPlayerTurn emits no `ability-performed` on EITHER
                            // arm — the inline emit and the deferred payload are both fenced on its own
                            // `hasVictim` (playerTurn.ts `if (!deferAbilityPerformed && hasVictim)` and
                            // the `deferredAbilityPerformed` spread) — so the divergence cannot lose an
                            // event. (2) Fencing it would COST: the same flag selects the cast's
                            // landing/crit resolution shape (`positionalLanding` in playerTurn.ts, which
                            // chooses between `realAffinityCappedCrit` and `cappedCrit`), so flipping it
                            // on a no-victim turn would move that turn's RNG draws and with them the
                            // schedule of every later application.
                            //
                            // THE DIVERGENCE HAS A SECOND CONSUMER, and it is not an event — say so here
                            // because (1) alone reads as if `ability-performed` were the only thing
                            // riding this gate. `deferredCastSupport` (playerTurn.ts, set by
                            // `if (deferAbilityPerformed && hasCastDamageDealtRider)`) is pinned to the
                            // SAME unfenced condition, while its resolver's basis `castDelivered` follows
                            // the FENCED `positional` gate below. So a mixed cast reaches
                            // `resolveCastSupport?.(castDelivered ?? 0)` on the FALLBACK arm — basis 0
                            // for a cast that hit nobody. See that call site.
                            const willApplyPositionally =
                                resolvesPositionalVictim(actor.position, enemyAttackerActors) &&
                                target != null &&
                                pattern != null;
                            // Snapshot the opposing roster's enemy-status
                            // BEFORE this turn runs (see the causality note above
                            // perVictimOutgoingDeltaPct) — this turn's own debuff-inflict must
                            // not retroactively satisfy its own per-victim outgoing gate.
                            const preTurnVictimStatus =
                                snapshotPreTurnVictimStatus(enemyAttackerActors);
                            const focusTurnArgs = buildTurnArgs(actor, tgt, tgtCell);
                            const turn = runPlayerTurn({
                                ...focusTurnArgs,
                                deferAbilityPerformedToEngine: willApplyPositionally,
                            });
                            landedScheduledEnemyEffectsByActor.set(
                                actor.id,
                                turn.scheduledEnemyEffects
                            );

                            // Drain any team-turn resisted entries staged BEFORE this attacker turn
                            // (faster team actors) into the HEAD of this turn's resisted list — same
                            // observable order as the old teamResistedEnemyDebuffs fold-in.
                            if (pendingResisted.length > 0) {
                                turn.resistedEnemyDebuffs.unshift(...pendingResisted);
                                pendingResisted.length = 0;
                            }

                            // Positional APPLY. When the focus attacker is positional, carries a
                            // parsed target, AND its firing hit produced scalars (a damage ability
                            // fired → turn.positionalScalars is set), drive the per-victim apply
                            // loop against the LIVE enemy roster. Re-resolves anchor + footprint
                            // per hit; origin cells take full damage, covered cells half. Each
                            // victim's HP/shield/Barrier/Cheat-Death/death is mutated through the
                            // real applyOutgoingToEnemy. This is the NORMAL path for both
                            // calculators: `normalizeCombatRoster` fills a position, a target and a
                            // pattern for every actor. The pattern is REQUIRED for footprint
                            // expansion — without it there is no apply to perform; the boundary
                            // fills the ACTIVE pattern on `runCombat`'s first line and the charged
                            // axes fall back to it (`chargedPattern ?? pattern`), so no input
                            // reaching HERE is pattern-less.
                            //
                            // DELIBERATELY no `selectedEnemy != null` precondition. When per-hit
                            // resolution inside applyPositionalDamage finds no living opposing
                            // actor, the correct behaviour is for the attacker to WHIFF (deal 0) — see the
                            // death-fallback all-dead-whiff test. Gating `positional` on a pre-resolved
                            // living target would instead route the firing hit somewhere else and
                            // record PHANTOM damage against a target that no longer exists. So we
                            // enter the positional branch on pattern/target/scalars alone and let the
                            // per-hit live re-resolution own the whiff. (Credit suppression below
                            // pairs with this: the per-victim apply is the ONLY damage path here.)
                            //
                            // `tgt !== undefined` IS a precondition, and it does not reopen the
                            // phantom-damage hole the paragraph above guards. The two cases are
                            // different. That hazard is an anchor that RESOLVED and then died,
                            // where routing back to a live sink would book damage against a corpse.
                            // `tgt === undefined` means this cast has no opposing victim AT ALL — an
                            // ally-targeted repair/buff/shield — so there is no anchor for the
                            // driver to walk from: `sel.tgt` is its per-victim `primaryId` and its
                            // covered-Stasis exclusion, and `stagePassiveSlotHit` reads the
                            // anchor's position for its footprint. Nothing else lands damage in the
                            // apply's place, and runPlayerTurn fences its own damage assembly on
                            // `hasVictim`, so `turn.directDamage` is literally 0. A mixed cast's
                            // enemy-facing clause therefore goes INERT on an ally-targeted turn —
                            // the ruled consequence of the no-victim option.
                            // The fence lives in the GATE, i.e. above every RNG draw the driver and
                            // the staged passive-slot instance would otherwise take.
                            const positional =
                                tgt !== undefined &&
                                resolvesPositionalVictim(actor.position, enemyAttackerActors) &&
                                target != null &&
                                pattern != null &&
                                turn.positionalScalars != null;
                            // The firing hit is applied only when it deals damage — see
                            // `castDealsDamage`.
                            const drives = positional && castDealsDamage(turn);
                            // The delivered total this turn's support pass needs when it deferred
                            // (a firing-slot `damage-dealt` rider). Stays undefined when no positional
                            // apply ran, in which case the fallback below reproduces the inline basis.
                            let castDelivered: number | undefined;
                            // The drive's at-impact anchor marks. Undefined when no positional apply
                            // ran — see `resolveAnchorStasisBreak` for what stands in then.
                            let driveAnchorStasis: readonly string[] | undefined;
                            // Stage the passive-slot damage instance — its footprint is resolved
                            // HERE (against the turn-entry board) and applied after the firing hit,
                            // so neither instance's kill can swallow the other. It is not the firing
                            // hit's rider, so it lands whether or not the firing hit applies. See
                            // stagePassiveSlotHit for the invariant and the measurements.
                            const landPassiveSlotHit =
                                positional && turn.passiveSlotHit
                                    ? stagePassiveSlotHit(
                                          actor,
                                          turnBindings(actor.side),
                                          tgt,
                                          tgtCell,
                                          turn.passiveSlotHit,
                                          {
                                              scheduledEnemyEffects: turn.scheduledEnemyEffects,
                                              perVictimOutgoing: turn.perVictimOutgoing,
                                              preTurnVictimStatus,
                                          },
                                          turn.castStasisStandsOn
                                      )
                                    : undefined;
                            if (drives) {
                                // Opposing roster + victim wrapper come from the per-side bindings
                                // (player→enemy here). pattern/target are non-null via the `positional` gate.
                                // The per-victim apply/emit/detonation body is the shared
                                // drivePositionalTurnApply helper; the focus site injects the player→enemy
                                // STANDING leech (the acting attacker's standing leeches proc
                                // off EACH footprint victim's role-scaled dealt damage) and emits the
                                // per-victim `attacked` inline (before detonation). The turn's deferred
                                // ability-performed carries the anchor firing-hit values for the log.
                                const tb = turnBindings(actor.side);
                                const posApply = drivePositionalTurnApply(
                                    actor,
                                    tb,
                                    {
                                        tgt,
                                        tgtCell,
                                        castTargetableIds: focusTurnArgs.aoeVictimIds,
                                        pattern,
                                        target,
                                        preTurnVictimStatus,
                                        scalars: turn.positionalScalars!,
                                        hitCrits: turn.hitCrits,
                                        perVictimOutgoing: turn.perVictimOutgoing,
                                        perVictimScaling: turn.perVictimScaling,
                                        rollVictimCrit: turn.rollVictimCrit,
                                        deferredAbilityPerformed: turn.deferredAbilityPerformed,
                                        positionalDetonation: turn.positionalDetonation,
                                        applyDebuffsForSubAttack: turn.applyDebuffsForSubAttack,
                                        applyPerHitSelfStatusesForSubAttack:
                                            turn.applyPerHitSelfStatusesForSubAttack,
                                        applyPerHitEnemyStatusesForSubAttack:
                                            turn.applyPerHitEnemyStatusesForSubAttack,
                                        primaryStatusRemovals: turn.primaryStatusRemovals,
                                        deferredEnemyApplications: turn.deferredEnemyApplications,
                                        castStasisStandsOn: turn.castStasisStandsOn,
                                        scheduledEnemyEffects: turn.scheduledEnemyEffects,
                                    },
                                    (victim, damage, outcome, _didCrit, isPrimary) =>
                                        procLeechesForVictim(
                                            actor.id,
                                            victim,
                                            damage,
                                            outcome,
                                            isPrimary
                                        ),
                                    // ONE sub-attack's victims per call, emitted right
                                    // after that sub-attack's own `ability-performed`. The index is
                                    // stamped onto each event.
                                    (victims, subAttackIndex, primaryIds) => {
                                        if (victims.size > 0) {
                                            emitPerVictimAttacked({
                                                bus,
                                                round: r,
                                                attackerId: actor.id,
                                                primaryIds,
                                                victims,
                                                subAttackIndex,
                                            });
                                        }
                                    }
                                );
                                castDelivered = posApply.critAgg.subAttacks.reduce(
                                    (sum, sub) => sum + (sub.deliveredDamage ?? 0),
                                    0
                                );
                                driveAnchorStasis = posApply.anchorStasisVictims;
                            }
                            // The staged passive-slot instance lands now, after the firing hit.
                            landPassiveSlotHit?.();
                            resolveAnchorStasisBreak(
                                driveAnchorStasis ?? [],
                                turn.castStasisStandsOn
                            );
                            // Clause order: this turn's damage has landed (or the cast had none) —
                            // now apply the debuff clauses that followed it.
                            flushDeferredEnemyApplications(turn.deferredEnemyApplications);
                            // Same seam, same reason: a cast whose repair/shield scales off the damage
                            // it dealt could not resolve until that damage existed. No-op unless this
                            // cast deferred.
                            //
                            // THE FALLBACK IS REACHABLE. Deferral follows `deferAbilityPerformed` (the
                            // unfenced `willApplyPositionally` AND hasDamageAbility, playerTurn.ts),
                            // which carries no victim term, while `castDelivered` follows the
                            // victim-fenced `positional` gate. So an ally-targeted cast carrying a
                            // damage clause and a firing-slot `damage-dealt` repair/shield rider defers
                            // its support pass and lands HERE with `castDelivered` undefined. No
                            // positional apply ran, so the cast delivered nothing: the pass still RUNS
                            // (the repair is not dropped) off a basis of 0 (#657;
                            // `castRiderDeliveredBasis.integration.test.ts`). Do not fence
                            // `willApplyPositionally` instead: that would move the turn's crit draws
                            // (see its note).
                            turn.resolveCastSupport?.(castDelivered ?? 0);
                            emitUndrivenAbilityPerformed(turn, drives);

                            // Fold the focus turn's numeric damage into the round accumulator.
                            // += (not =) on detonation: with a FASTER enemy, the enemy's bomb/
                            // accumulator bursts ran earlier this round — a plain assignment would
                            // clobber them. direct/secondary/conditional are single-focus-turn
                            // today; += keeps the 0..N-turn seam additive.
                            const d = dmg(actor.id);
                            // secondary/conditional are DISPLAY sub-buckets — a view of damage the
                            // firing hit already counted. They feed `rawTotals` only (one read, at
                            // the row assembly below) and never the HP decline or the
                            // standing-leech hook. The damage itself lands per victim in the
                            // positional apply above, or not at all: a turn that does not apply
                            // positionally struck nobody (no victim, or no hit), so there is no
                            // lump to credit here (#657). `unappliedTurnDamage.test.ts` is the
                            // tripwire that such a turn carries no damage.
                            if (!drives)
                                input.__testTapUnappliedTurnDamage?.(
                                    actor.id,
                                    turn.directDamage + turn.detonationDamage
                                );
                            d.secondary += turn.secondaryDamage;
                            d.conditional += turn.conditionalDamage;
                            focusTurns.push(turn);

                            // Heal-target buffs: if this focus actor IS the heal target (self-heal case),
                            // its comprehensive activeSelfBuffs are the target's own buffs for the round.
                            if (healTarget && actor.id === healTarget.id) {
                                healTargetBuffs = turn.activeSelfBuffs;
                            }

                            // Record this actor's round-scoped ctx for the enemy's DoT-tick attribution.
                            lastTurnCtxByActor.set(actor.id, turn.turnCtx);
                            // Record this cast's footprint size (aoeVictimIds — undefined in
                            // DPS/non-positional mode) for the enemies-hit-this-cast drain-time gate.
                            // `tgt` (not `aoeVictimIds`) is the "did a victim resolve"
                            // discriminator — mirrors playerTurn.ts's `hasVictim` (`enemy !==
                            // undefined`, and `enemy` here IS `tgt`, see buildTurnArgs's conditional
                            // spread). A no-victim turn (an ally-targeted cast that hit NOBODY)
                            // books 0, not a fabricated 1; a real single-target hit books 1.
                            // `noVictimResidualTripwires.test.ts` guards this.
                            enemiesHitThisCastByActor.set(
                                actor.id,
                                focusTurnArgs.aoeVictimIds?.length ?? (tgt !== undefined ? 1 : 0)
                            );

                            // Extra-action grants from this turn bump the attacker's pending-action
                            // count, so selectNextBySpeed re-picks it at its live speed-rank (full extra
                            // turn — charge cadence, post-turn decrement, and triggers all run again on
                            // the re-picked iteration).
                            // The extra turn intentionally re-fires statusEngine.sourceFired too:
                            // re-applying timed buffs, adding persistent stacks, and ticking
                            // accumulators are all correct for a real second turn.
                            processExtraActionGrants(actor, turn.extraActionGrants);
                            castSummons = turn.summons;
                        } else if (actor.id === focusActorId) {
                            // The focus killed itself with its own timed burst → synthesize a
                            // no-action focus turn so the post-round focusTurns.length guard does
                            // not throw (it did not act). A walked-team actor is never the focus.
                            pushSynthesizedFocusSkipTurn();
                        } // end dead-after-burst guard (!burstDestroyedActor)
                    } else {
                        // Stasised focus/attacker turn: skip the action body.
                        // §4.3 STASIS GATE.
                        // Synthesize a minimal no-action result so the post-round
                        // `focusTurns.length` guard does not throw (the focus actor
                        // was stasised — it did not act, but the round must still assemble).
                        // Delegated to pushSynthesizedFocusSkipTurn (E5 §4.4 DRY helper).
                        if (actor.id === focusActorId) {
                            pushSynthesizedFocusSkipTurn();
                        }
                    } // end stasis gate (attacker branch)
                } else if (actor.kind === 'team' && teamRuntimeById.has(actor.id)) {
                    // ====================================================================
                    // WALKED TEAM TURN — a real speed-ordered ally that runs the FULL
                    // runPlayerTurn pipeline (its own gates/stats/skills). Its damage reduces
                    // enemy HP but is reported separately (teamDamage); runPlayerTurn also calls
                    // statusEngine.sourceFired(actor.id, …) internally, so this actor's manual
                    // extras (TeamActorInput.selfBuffs/enemyDebuffs) still apply on its turns —
                    // the legacy sourceFired block below is fully superseded for walked actors.
                    // ====================================================================
                    // §4.3 STASIS GATE: a stasised walked-team actor skips its action
                    // body. The DoT-tick prologue (healTarget branch above) and Post-Turn decrements
                    // (below) still run. A walked team actor is never the focus → no focusTurns
                    // synthesis needed (no-else). §4.3 deviation: skip action, decrement preserved.
                    if (!isTurnBlocked(actor.id)) {
                        // First REAL activation of the round (Stasis/Disable-skipped
                        // actors never enter these blocks). ??= writes once.
                        firstActivatorId ??= actor.id;

                        // Per-positioned-player timed burst (walked-team ally). Same as the focus
                        // site; no focusTurns synthesis (a walked-team actor is never the focus).
                        burstAtTurnStart(actor, enemyAttackerActors);
                        const burstDestroyedActor =
                            actor.destroyedRound !== undefined &&
                            !(healTarget && actor.id === healTarget.id);
                        if (!burstDestroyedActor) {
                            // Positional target selection. Mirrors the focus-turn branch but keyed
                            // to THIS team actor's own board position (`actor.position`) and parsed
                            // target (`teamTargetById` lookup), not the focus attacker's. When
                            // positional selection resolves nobody — not positional, no parsed
                            // target, or no living positioned enemy — `selectTurnTarget` answers
                            // "no victim". There is no stand-in victim to fall back to anywhere in
                            // this file, on either side.
                            // Charge-aware (mirrors the focus site) — resolve BOTH the
                            // target and the footprint pattern from the CHARGED axes on a
                            // charge-firing turn (each falls back to the active axis when unset).
                            const teamWillFireCharged = willFireChargedFor(actor);
                            const teamTarget = teamWillFireCharged
                                ? parsedChargedTargetFor(actor)
                                : parsedTargetFor(actor);
                            // Same `tgt` consolidation as the focus turn: every per-target binding
                            // derives from `tgt` uniformly. `tgt` is EITHER a real positioned
                            // CombatActor OR undefined — never a stand-in.
                            const { tgt, tgtCell } = selectTurnTarget(actor);
                            // `tgt` is undefined when this cast targets an ALLY — there is
                            // no opposing victim to resolve. The turn still RUNS (a repair/buff must
                            // land); only the victim-derived context is absent. Skipping here would
                            // permanently silence all 24 shipped ally-target support ships.
                            const teamPattern = teamWillFireCharged
                                ? parsedChargedPatternFor(actor)
                                : parsedPatternFor(actor);
                            // Predict positional apply (mirror of the focus site) so runPlayerTurn
                            // defers its inline ability-performed emit.
                            // NOT victim-fenced, for the two reasons spelled out at the focus
                            // site's own `willApplyPositionally` — no event is lost (runPlayerTurn's own
                            // `hasVictim` already suppresses both emit arms) and fencing it would move
                            // the no-victim turn's landing/crit RNG draws.
                            const teamWillApplyPositionally =
                                resolvesPositionalVictim(actor.position, enemyAttackerActors) &&
                                teamTarget != null &&
                                teamPattern != null;
                            // Pre-turn snapshot (mirrors the focus site).
                            const teamPreTurnVictimStatus =
                                snapshotPreTurnVictimStatus(enemyAttackerActors);
                            const teamTurnArgs = buildTurnArgs(actor, tgt, tgtCell);
                            const teamTurn = runPlayerTurn({
                                ...teamTurnArgs,
                                deferAbilityPerformedToEngine: teamWillApplyPositionally,
                            });
                            landedScheduledEnemyEffectsByActor.set(
                                actor.id,
                                teamTurn.scheduledEnemyEffects
                            );

                            // Positional APPLY — mirror of the focus site, keyed to THIS team
                            // actor's own position / parsed target (teamTargetById) / parsed
                            // pattern (teamPatternById). Drives the per-victim apply loop against
                            // the LIVE enemy roster when this walked team actor is positional, has
                            // a parsed target, AND its firing hit produced scalars. This is the
                            // ORDINARY path for both calculators' team ships: the normalization
                            // boundary places and targets every team actor and fills in the
                            // pattern. Their credit lands in
                            // `perTargetDealt`, which is where the DPS page's team-damage series is
                            // derived from (`RoundData.teamDamage`; see its note in
                            // dpsSimulator.ts). The pattern (teamPatternById) is REQUIRED for
                            // footprint expansion — without it there is no apply to perform.
                            // Victim-fenced exactly as the focus gate is — an ally-targeted
                            // cast has no opposing anchor to walk a footprint from, and runPlayerTurn
                            // fences `directDamage` to 0 with no victim. See the focus
                            // site's `positional` for the full argument (incl. why this is NOT the
                            // `selectedEnemy != null` precondition that was deliberately omitted).
                            const teamPositional =
                                tgt !== undefined &&
                                resolvesPositionalVictim(actor.position, enemyAttackerActors) &&
                                teamTarget != null &&
                                teamPattern != null &&
                                teamTurn.positionalScalars != null;
                            // Mirror of the focus site — see its notes.
                            const teamDrives = teamPositional && castDealsDamage(teamTurn);
                            let teamCastDelivered: number | undefined;
                            let teamDriveAnchorStasis: readonly string[] | undefined;
                            const landTeamPassiveSlotHit =
                                teamPositional && teamTurn.passiveSlotHit
                                    ? stagePassiveSlotHit(
                                          actor,
                                          turnBindings(actor.side),
                                          tgt,
                                          tgtCell,
                                          teamTurn.passiveSlotHit,
                                          {
                                              scheduledEnemyEffects: teamTurn.scheduledEnemyEffects,
                                              perVictimOutgoing: teamTurn.perVictimOutgoing,
                                              preTurnVictimStatus: teamPreTurnVictimStatus,
                                          },
                                          teamTurn.castStasisStandsOn
                                      )
                                    : undefined;
                            if (teamDrives) {
                                // Same direction as the focus site (player→enemy); keyed to THIS team
                                // actor's position / parsed target / parsed pattern. Non-null via the gate.
                                // Shared drivePositionalTurnApply helper (mirror of the focus
                                // site, keyed to THIS walked team actor as the acting attacker) — injects
                                // the player→enemy STANDING leech and emits the per-victim `attacked`
                                // inline (before detonation).
                                const tb = turnBindings(actor.side);
                                const teamPosApply = drivePositionalTurnApply(
                                    actor,
                                    tb,
                                    {
                                        tgt,
                                        tgtCell,
                                        castTargetableIds: teamTurnArgs.aoeVictimIds,
                                        pattern: teamPattern,
                                        target: teamTarget,
                                        preTurnVictimStatus: teamPreTurnVictimStatus,
                                        scalars: teamTurn.positionalScalars!,
                                        hitCrits: teamTurn.hitCrits,
                                        perVictimOutgoing: teamTurn.perVictimOutgoing,
                                        perVictimScaling: teamTurn.perVictimScaling,
                                        rollVictimCrit: teamTurn.rollVictimCrit,
                                        deferredAbilityPerformed: teamTurn.deferredAbilityPerformed,
                                        positionalDetonation: teamTurn.positionalDetonation,
                                        applyDebuffsForSubAttack: teamTurn.applyDebuffsForSubAttack,
                                        applyPerHitSelfStatusesForSubAttack:
                                            teamTurn.applyPerHitSelfStatusesForSubAttack,
                                        applyPerHitEnemyStatusesForSubAttack:
                                            teamTurn.applyPerHitEnemyStatusesForSubAttack,
                                        primaryStatusRemovals: teamTurn.primaryStatusRemovals,
                                        deferredEnemyApplications:
                                            teamTurn.deferredEnemyApplications,
                                        castStasisStandsOn: teamTurn.castStasisStandsOn,
                                        scheduledEnemyEffects: teamTurn.scheduledEnemyEffects,
                                    },
                                    (victim, damage, outcome, _didCrit, isPrimary) =>
                                        procLeechesForVictim(
                                            actor.id,
                                            victim,
                                            damage,
                                            outcome,
                                            isPrimary
                                        ),
                                    // Mirror of the focus site's per-sub-attack emit.
                                    (victims, subAttackIndex, primaryIds) => {
                                        if (victims.size > 0) {
                                            emitPerVictimAttacked({
                                                bus,
                                                round: r,
                                                attackerId: actor.id,
                                                primaryIds,
                                                victims,
                                                subAttackIndex,
                                            });
                                        }
                                    }
                                );
                                teamCastDelivered = teamPosApply.critAgg.subAttacks.reduce(
                                    (sum, sub) => sum + (sub.deliveredDamage ?? 0),
                                    0
                                );
                                teamDriveAnchorStasis = teamPosApply.anchorStasisVictims;
                            }
                            landTeamPassiveSlotHit?.();
                            resolveAnchorStasisBreak(
                                teamDriveAnchorStasis ?? [],
                                teamTurn.castStasisStandsOn
                            );
                            // Clause order — mirror of the focus site (see flushDeferredEnemyApplications).
                            flushDeferredEnemyApplications(teamTurn.deferredEnemyApplications);
                            // The `?? 0` fallback is reachable on a no-victim turn — the focus site's
                            // `resolveCastSupport` note (search `THE FALLBACK IS REACHABLE`).
                            teamTurn.resolveCastSupport?.(teamCastDelivered ?? 0);
                            emitUndrivenAbilityPerformed(teamTurn, teamDrives);

                            // The team turn's damage landed per victim in the positional apply above
                            // (its credit is in `perTargetDealt`), or not at all — see the focus
                            // site's note.
                            if (!teamDrives)
                                input.__testTapUnappliedTurnDamage?.(
                                    actor.id,
                                    teamTurn.directDamage + teamTurn.detonationDamage
                                );
                            const td = dmg(actor.id);
                            // secondary/conditional: a SYMMETRY PLACEHOLDER with NO READER today.
                            // Unlike the focus site's pair — which feeds `rawTotals` at the row
                            // assembly below — nothing consumes the TEAM values: `rawTotals` is
                            // focus-only by design (`totalSecondaryRaw += focus.secondary`, and the
                            // note above that line says so), and the simulator-page seam reads the
                            // per-actor map's `direct`/`detonation` only. So this write is dead in
                            // both directions: removing it changes no output, and adding a reader
                            // later must not have to notice that only one of the two paths fills
                            // the bucket. It is KEPT because team symmetry is a locked rule here —
                            // every walked team actor runs the same code path as the focus — and
                            // because the values are already computed, so keeping them costs one
                            // add. Like the focus pair, these are DISPLAY sub-buckets of the cast's
                            // own damage figure.
                            td.secondary += teamTurn.secondaryDamage;
                            td.conditional += teamTurn.conditionalDamage;

                            // The team turn's result row fields (action/roundCrit/etc.) are NOT consumed
                            // beyond damage + resisted routing + ctx. Stage its resisted enemy applications
                            // EXACTLY like the legacy team block: before any focus turn → pendingResisted;
                            // after → the last focus turn's list.
                            if (teamTurn.resistedEnemyDebuffs.length > 0) {
                                const lastTurn = focusTurns[focusTurns.length - 1];
                                if (lastTurn) {
                                    lastTurn.resistedEnemyDebuffs.push(
                                        ...teamTurn.resistedEnemyDebuffs
                                    );
                                } else {
                                    pendingResisted.push(...teamTurn.resistedEnemyDebuffs);
                                }
                            }

                            // Record this team actor's ctx for the enemy's per-entry DoT-tick attribution
                            // (its inferno entries tick with ITS effectiveAttack and DoT-damage sides).
                            lastTurnCtxByActor.set(actor.id, teamTurn.turnCtx);
                            // Record this cast's footprint size (mirrors the focus site, including
                            // the `tgt`-gated 0-vs-1 fallback — see its note).
                            enemiesHitThisCastByActor.set(
                                actor.id,
                                teamTurnArgs.aoeVictimIds?.length ?? (tgt !== undefined ? 1 : 0)
                            );

                            // Heal-target buffs: a walked team actor that IS the heal target surfaces its
                            // own comprehensive activeSelfBuffs (incl. recurring Cheat Death/Everliving Regen).
                            if (healTarget && actor.id === healTarget.id) {
                                healTargetBuffs = teamTurn.activeSelfBuffs;
                            }

                            processExtraActionGrants(actor, teamTurn.extraActionGrants);
                            castSummons = teamTurn.summons;
                        } // end dead-after-burst guard (!burstDestroyedActor)
                    } // end stasis gate (walked-team branch)
                } else if (actor.kind === 'enemy') {
                    // ====================================================================
                    // ENEMY ATTACKER TURN (healing mode) — a bare-stat offense actor that
                    // bombards the heal target by walking the FULL runPlayerTurn pipeline with
                    // the TARGET bound as the `enemy` arg. Its damage drains shield-first
                    // into the live target via the intake below; self-buffs land in its OWN owner
                    // store; debuffs/DoTs land on the target's per-target store (targetId).
                    // Healing mode is guaranteed here in the current corpus: an enemy attacker only
                    // exists under an explicit heal focus OR a positional team battle (whose focus
                    // anchor makes healTarget defined), so healTarget is defined whenever this branch
                    // runs today. An enemy with neither takes the no-victim cadence-only skip
                    // before reaching the heal-target-dependent paths.
                    //
                    // DEAD-TARGET GUARD (restores the retired runEnemyAttackerTurn semantic): vs a
                    // dead heal target the enemy must NOT apply debuffs/DoTs or emit application
                    // events to it — but the charge cadence must STILL advance (charges keep banking,
                    // so a revived/re-spawned target would face a correctly-charged attacker). We
                    // therefore SKIP runPlayerTurn entirely when the target is dead (runPlayerTurn is
                    // the sole site that resolves the attack + applies the kit + emits events) and
                    // advance the cadence manually here, mirroring runPlayerTurn's preTurn step
                    // (consume-at-cap-and-reset, else +1) under the old `chargeCount > 0` guard.
                    // ====================================================================
                    // §4.3 STASIS GATE: a stasised real-enemy actor skips its
                    // action body. The Post-Turn decrements (below) still run — duration N
                    // therefore skips exactly N actions (decrement fires on the skipped turn).
                    // A stasised enemy banks NO charge (advanceChargeCadence is INSIDE the
                    // action body and is correctly skipped — matches in-game "charges do not
                    // generate while stasised"). §4.3 deviation: skip action, decrement
                    // preserved. No cadence-advance in the skip path.
                    if (!isTurnBlocked(actor.id)) {
                        // First REAL activation of the round (Stasis/Disable-skipped
                        // actors never enter these blocks). ??= writes once.
                        firstActivatorId ??= actor.id;

                        // ============================================================
                        // PER-POSITIONED-ENEMY TIMED BURST (player → enemy).
                        // ------------------------------------------------------------
                        // Written when the player-side burst path bursts only the (now-deleted)
                        // dummy's own timed containers. A real POSITIONED enemy victim is its own
                        // turn-taking actor carrying its OWN pendingBombs/pendingAccumulators (seeded by
                        // the player's earlier bomb/accumulator applications). Those timed
                        // containers count down + burst at the START of THIS enemy's turn —
                        // against ITS OWN HP — via `applyVictimDamage` (the same per-victim
                        // sink skill-detonation and bomb-splash-on-death #161 use). The
                        // burst is credited per victim only.
                        //
                        // GATE: only a POSITIONED enemy (enemy-site positional sense — the same
                        // `resolvesPositionalVictim(actor.position, allPlayerActors)` predicate the
                        // firing-hit gate uses at `enemyPositional`) that actually carries timed
                        // entries; the non-empty guard makes it a no-op otherwise.
                        // Stasis: this burst sits INSIDE the `!isTurnBlocked` gate, so a stasised/
                        // disabled positioned enemy does NOT burst this turn (its whole turn is
                        // skipped per the locked combat rule).
                        burstAtTurnStart(actor, allPlayerActors);

                        // Dead-after-burst guard: a lethal timed burst above
                        // fires recordDestroyed inside applyVictimDamage, but the loop's
                        // top-of-turn dead-skip already ran BEFORE this turn body, so
                        // it cannot catch a same-turn death. A ship the burst just destroyed must
                        // not act — skip the whole action-resolution body. We key off
                        // `destroyedRound` (the canonical death signal stamped by recordDestroyed),
                        // NOT `currentHp > 0`: a bare enemy ATTACKER carries no HP stat
                        // (`currentHp` undefined), yet still acts — only a recordDestroyed stamp
                        // means the burst actually killed it this turn. The healTarget exception
                        // mirrors the top-of-turn guard so a dead heal-target enemy still
                        // runs its cadence-only body. The post-turn decrements / `turn-ended`
                        // AFTER this `if/else` still run (a dead ship's turn still consumed its
                        // slot; bomb-splash-on-death already chained inside applyVictimDamage).
                        const burstDestroyedActor =
                            actor.destroyedRound !== undefined &&
                            !(healTarget && actor.id === healTarget.id);
                        if (!burstDestroyedActor) {
                            const enemyRuntime = runtimeFor(actor);
                            // Predict whether THIS enemy turn will fire its CHARGED skill
                            // — the exact same predicate runPlayerTurn's own action decision reads.
                            // Safe here because advanceChargeCadence (which consumes/resets the
                            // charge) runs INSIDE runPlayerTurn, AFTER the decision. Drives the
                            // charge-aware target/pattern resolution below.
                            const enemyWillFireCharged =
                                enemyRuntime.hasChargedSkill && actor.charges >= actor.chargeCount;
                            // Positional target selection, side-symmetric with the focus-turn and
                            // team-turn branches, but the OPPOSING roster from the enemy's view is
                            // the PLAYER TEAM (`allPlayerActors` = focus + walked team), the acting
                            // position is THIS enemy's board position (`actor.position`), and its
                            // parsed target rides on `enemyTargetById` (keyed by enemy actor id).
                            // When the selection is null — not positional, no parsed target, or no
                            // living positioned player — this side runs a NO-VICTIM turn exactly as
                            // the player one does (#335): there is no heal-anchor stand-in, and
                            // every victim-derived read below is conditional on `tgt`.
                            // Resolve from the CHARGED target axis on a charge-firing turn
                            // (falls back to the active target when unset).
                            const enemyTarget = enemyWillFireCharged
                                ? parsedChargedTargetFor(actor)
                                : parsedTargetFor(actor);
                            // The enemy's victim THIS turn: the positionally-selected player actor,
                            // or NOBODY. Every per-victim binding below derives from `tgt` uniformly
                            // (defence/maxHp/decline, the runPlayerTurn `enemy`+containers, and the
                            // applyIncomingToTarget intake), each guarded on its presence.
                            const { tgt, tgtCell } = selectTurnTarget(actor);
                            // This enemy attacker's parsed pattern — REQUIRED for the enemy-site
                            // positional apply (footprint expansion); without one there is no apply
                            // (the same `pattern != null` guard as the focus/team sites).
                            // Resolve from the CHARGED pattern axis on a charge-firing turn
                            // (falls back to the active pattern when unset).
                            const enemyPattern = enemyWillFireCharged
                                ? parsedChargedPatternFor(actor)
                                : parsedPatternFor(actor);
                            // The per-victim crit aggregate from the enemy positional apply. Present
                            // only when the apply actually ran (`castDealsDamage`).
                            let enemyCritAgg:
                                | {
                                      anyCrit: boolean;
                                      critPairs: number;
                                      critVictimIds: string[];
                                      subAttacks: SubAttackOutcome[];
                                  }
                                | undefined;
                            // Predict enemy positional apply (mirror of focus/team) so runPlayerTurn
                            // defers its inline ability-performed emit. The opposing roster from the enemy's
                            // view is the PLAYER team (allPlayerActors).
                            const enemyWillApplyPositionally =
                                resolvesPositionalVictim(actor.position, allPlayerActors) &&
                                enemyTarget != null &&
                                enemyPattern != null;
                            // Snapshot BEFORE runPlayerTurn (the enemy's
                            // opposing roster is the PLAYER team — allPlayerActors).
                            const enemyPreTurnVictimStatus =
                                snapshotPreTurnVictimStatus(allPlayerActors);
                            const enemyTurnArgs = buildTurnArgs(actor, tgt, tgtCell);
                            const enemyTurn = runPlayerTurn({
                                ...enemyTurnArgs,
                                deferAbilityPerformedToEngine: enemyWillApplyPositionally,
                            });
                            landedScheduledEnemyEffectsByActor.set(
                                actor.id,
                                enemyTurn.scheduledEnemyEffects
                            );
                            let enemyDriveAnchorStasis: readonly string[] | undefined;
                            // The turn's bound-target damage figure (secondary/conditional are display
                            // sub-buckets ALREADY inside directDamage — do NOT re-add). It gates the
                            // positional apply below; what lands is resolved per victim there.
                            const damage = enemyTurn.directDamage + enemyTurn.detonationDamage;
                            // The per-hit crit array the positional apply resolves each hit with.
                            const enemyHitCrits = enemyTurn.hitCrits;
                            // Positional gate, enemy site: mirror of the focus/team gates, but the
                            // OPPOSING roster from the enemy's view is the PLAYER team
                            // (allPlayerActors), the parsed target rides on enemyTargetById, and the
                            // parsed pattern on enemyPatternById. When true, the firing-hit damage lands
                            // per-victim via drivePositionalApply (below) against the live player roster;
                            // when false the turn struck nobody. This is the ORDINARY
                            // path whenever a caller passes `enemyAttackers`: the normalization
                            // boundary places and targets every supplied enemy, and the
                            // 2v2/3v3/healing goldens thread enemy positions and patterns.
                            const enemyPositional =
                                resolvesPositionalVictim(actor.position, allPlayerActors) &&
                                enemyTarget != null &&
                                enemyPattern != null &&
                                enemyTurn.positionalScalars != null;
                            const enemyScalars = enemyTurn.positionalScalars;
                            const enemyPassiveSlotHit = enemyTurn.passiveSlotHit;
                            // Capture the enemy turn's per-victim
                            // outgoing-modifier ingredients (team-symmetric mirror of the
                            // focus/team sites).
                            const enemyPerVictimOutgoing = enemyTurn.perVictimOutgoing;
                            // Capture the enemy turn's gated scheduled enemy effects.
                            const enemyScheduledEnemyEffects = enemyTurn.scheduledEnemyEffects;
                            // Per-victim crit: capture the enemy turn's per-victim crit resolver.
                            const enemyRollVictimCrit = enemyTurn.rollVictimCrit;
                            // Capture the deferred ability-performed payload (present ⟺ the
                            // enemy inline emit was suppressed, i.e. enemyPositional true).
                            const enemyDeferredAbilityPerformed =
                                enemyTurn.deferredAbilityPerformed;
                            const enemyResolveCastSupport = enemyTurn.resolveCastSupport;
                            // Clause order: capture the held-back landings for the post-damage flush.
                            // THIS array identity is what the positional drive splices at a
                            // sub-attack boundary AND what the fallback flush below drains — the
                            // two must be the same object or the enemy path silently keeps
                            // once-per-cast arrival. Both captures happen HERE, before the drive
                            // call, so the helper sees them.
                            const enemyDeferredApplications = enemyTurn.deferredEnemyApplications;
                            const enemyApplyDebuffsForSubAttack =
                                enemyTurn.applyDebuffsForSubAttack;
                            const enemyApplyPerHitSelfStatusesForSubAttack =
                                enemyTurn.applyPerHitSelfStatusesForSubAttack;
                            // Capture the per-victim detonation recipe (returned whenever
                            // `positional: true` was set for this enemy turn — see the positional
                            // hint gate). Consumed by the enemy-site per-victim detonation loop below.
                            const enemyPositionalDetonation = enemyTurn.positionalDetonation;
                            // Record the enemy actor's round-scoped ctx (parity with player/team branches;
                            // its own future DoT entries would tick with this ctx).
                            //
                            // This `set` is UNCONDITIONAL, a no-victim enemy turn included (#335).
                            // The only consumer is an enemy DoT tick attributed to this actor, and
                            // a no-victim turn applies no DoT, so publishing on one costs nothing.
                            lastTurnCtxByActor.set(actor.id, enemyTurn.turnCtx);
                            // Record this cast's footprint size, with the same `tgt`-gated 0-vs-1
                            // fallback the two player sites use.
                            //
                            // The `0` arm is LIVE on this side: an enemy attacker can resolve NO
                            // victim (#335), and this site is unconditional. On a no-victim enemy
                            // turn `aoeVictimIds` is `undefined` (`buildTurnArgs` gates it on
                            // `tgt?.position != null`), the `??` falls through, and
                            // `(tgt !== undefined ? 1 : 0)` records a footprint of 0 — "this cast
                            // hit no enemy", the honest reading for a cast that reached nobody.
                            // Every site reads this one expression, rather than some agreeing by
                            // construction and one by accident.
                            enemiesHitThisCastByActor.set(
                                actor.id,
                                enemyTurnArgs.aoeVictimIds?.length ?? (tgt !== undefined ? 1 : 0)
                            );
                            // Surface this enemy attacker's effects for the UI's round overview:
                            // its own active self-buffs and the debuffs it landed on the heal target,
                            // through `enemyRoundEntry`. The self-buffs are copied after the
                            // positional drive below, which lists the per-hit gains it grants
                            // (`applyPerHitSelfStatusesForSubAttack`) on `activeSelfBuffs`.
                            // ATTRIBUTED to this enemy's actor id. NAMES ONLY for display — never folded
                            // into any sim value. Empty for a bare enemy → no entry recorded for it.
                            // Debuffs use inflictedEnemyDebuffs (source-accurate: only what THIS enemy
                            // applied this turn) rather than landedEnemyDebuffs (the shared per-target
                            // window, which would leak other attackers' debuffs into this enemy's group).
                            // resistedEnemyDebuffs = the TIMED debuffs THIS enemy attempted but were
                            // resisted by its hacking-vs-security landing roll (display-only).
                            // resistedEnemyDots = the DoTs THIS enemy attempted this turn when no
                            // stack of them landed (`dotsLanded` false; a stack resisted beside a
                            // landed one shows only in the combat log). Only corrosion/inferno
                            // are modelled by EnemyDoTState; any bomb entry is skipped
                            // (display-only). The guard also fires on resists alone so a
                            // fully-resisted enemy (nothing landed) still gets an entry and
                            // surfaces its resisted debuffs/DoTs.
                            const resistedEnemyDots: EnemyDoTState[] =
                                !enemyTurn.dotsLanded && enemyTurn.dotsConfig.length > 0
                                    ? enemyTurn.dotsConfig
                                          .filter(
                                              (d) => d.type === 'corrosion' || d.type === 'inferno'
                                          )
                                          .map((d) => ({
                                              type: d.type as 'corrosion' | 'inferno',
                                              tier: d.tier,
                                              stacks: d.stacks,
                                          }))
                                    : [];
                            const enemyRoundEntry = () => {
                                let entry = roundEnemyEffects.get(actor.id);
                                if (!entry) {
                                    entry = {
                                        selfBuffs: [],
                                        debuffs: [],
                                        resistedDebuffs: [],
                                        resistedDots: [],
                                    };
                                    roundEnemyEffects.set(actor.id, entry);
                                }
                                return entry;
                            };
                            if (
                                enemyTurn.inflictedEnemyDebuffs.length > 0 ||
                                enemyTurn.resistedEnemyDebuffs.length > 0 ||
                                resistedEnemyDots.length > 0
                            ) {
                                const entry = enemyRoundEntry();
                                entry.debuffs.push(...enemyTurn.inflictedEnemyDebuffs);
                                entry.resistedDebuffs.push(...enemyTurn.resistedEnemyDebuffs);
                                entry.resistedDots.push(...resistedEnemyDots);
                            }
                            // Extra-action grants: bump this enemy's pending-action count so it is re-picked
                            // for an extra turn (full-actor completeness — mirrors the attacker and walked-team branches).
                            // The oncePerRound / MAX_EXTRA_TURNS_PER_ROUND backstops inside
                            // processExtraActionGrants absorb any runaway grants. grantAllyCharges stays
                            // undefined (enemy's "allies" are enemy-side, not the player team).
                            processExtraActionGrants(actor, enemyTurn.extraActionGrants);
                            castSummons = enemyTurn.summons;
                            // The enemy's passive-slot instance is staged on the positional gate
                            // alone, like the two player-side sites: it is not the firing hit's
                            // rider, so it lands whether or not the firing hit is applied
                            // (`castDealsDamage`). Staging is side-effect free (a pure
                            // `footprintVictims` read), and the apply skips any victim whose share
                            // is not `> 0`.
                            const stagedEnemyPassiveSlotHit =
                                enemyPositional && enemyPassiveSlotHit && tgt !== undefined
                                    ? stagePassiveSlotHit(
                                          actor,
                                          turnBindings(actor.side),
                                          tgt,
                                          tgtCell,
                                          enemyPassiveSlotHit,
                                          {
                                              scheduledEnemyEffects: enemyScheduledEnemyEffects,
                                              perVictimOutgoing: enemyPerVictimOutgoing,
                                              preTurnVictimStatus: enemyPreTurnVictimStatus,
                                          },
                                          enemyTurn.castStasisStandsOn
                                      )
                                    : undefined;
                            let enemyPassiveSlotLanded = false;
                            /** The staged instance, run AT MOST ONCE — after the firing hit when there
                             *  was one (the "one turn, one board" invariant `stagePassiveSlotHit`
                             *  documents), from the fallback below when there was not. */
                            const landEnemyPassiveSlotHitOnce = (): void => {
                                if (enemyPassiveSlotLanded) return;
                                enemyPassiveSlotLanded = true;
                                stagedEnemyPassiveSlotHit?.();
                            };
                            // The enemy's firing hit lands per victim across the LIVE PLAYER roster
                            // (origin full / covered half) through the PLAYER-side
                            // applyIncomingToTarget wrapper: each struck player takes real
                            // HP/shield/death damage into its OWN per-actor intake bucket
                            // (`RoundData.perActorIncoming`), and procs its own damage-taken leech
                            // off what IT took (`procLeechesForVictim`). A turn that is not
                            // positional struck nobody, so there is nothing to apply (#657 — the
                            // focus site's note; `unappliedTurnDamage.test.ts` is the tripwire).
                            //
                            // `tgt !== undefined` is implied by `enemyPositional` (whose predicate
                            // resolved a victim) but stays spelled out: it narrows `tgt` for the
                            // block, which dereferences it throughout.
                            const enemyDrives = enemyPositional && castDealsDamage(enemyTurn);
                            if (!enemyDrives)
                                input.__testTapUnappliedTurnDamage?.(actor.id, damage);
                            if (tgt !== undefined && enemyDrives) {
                                // The helper owns the detonation targets, the covered-victim Stasis
                                // break and the per-victim `attacked` emission; it returns critAgg
                                // (for the 0-damage deferred-emit fallback).
                                const tb = turnBindings(actor.side);
                                const posApply = drivePositionalTurnApply(
                                    actor,
                                    tb,
                                    {
                                        tgt,
                                        tgtCell,
                                        castTargetableIds: enemyTurnArgs.aoeVictimIds,
                                        // No `!` needed: `enemyPositional` is a const whose
                                        // conjunction includes both non-null checks, so the
                                        // gate above narrows them (it could not while these
                                        // were `let`s written inside a nested block).
                                        pattern: enemyPattern,
                                        target: enemyTarget,
                                        preTurnVictimStatus: enemyPreTurnVictimStatus,
                                        scalars: enemyScalars!,
                                        hitCrits: enemyHitCrits,
                                        perVictimOutgoing: enemyPerVictimOutgoing,
                                        perVictimScaling: enemyTurn.perVictimScaling,
                                        rollVictimCrit: enemyRollVictimCrit,
                                        deferredAbilityPerformed: enemyDeferredAbilityPerformed,
                                        positionalDetonation: enemyPositionalDetonation,
                                        applyDebuffsForSubAttack: enemyApplyDebuffsForSubAttack,
                                        applyPerHitSelfStatusesForSubAttack:
                                            enemyApplyPerHitSelfStatusesForSubAttack,
                                        applyPerHitEnemyStatusesForSubAttack:
                                            enemyTurn.applyPerHitEnemyStatusesForSubAttack,
                                        // The SAME array the fallback flush below drains (see
                                        // the capture note), never a fresh one.
                                        primaryStatusRemovals: enemyTurn.primaryStatusRemovals,
                                        deferredEnemyApplications: enemyDeferredApplications,
                                        castStasisStandsOn: enemyTurn.castStasisStandsOn,
                                        // Team symmetry: the enemy's own turn gates its own
                                        // scheduled debuffs on the player side by the same draw.
                                        scheduledEnemyEffects: enemyScheduledEnemyEffects,
                                    },
                                    (victim, dmg, outcome, _didCrit, isPrimary) =>
                                        procLeechesForVictim(
                                            actor.id,
                                            victim,
                                            dmg,
                                            outcome,
                                            isPrimary
                                        ),
                                    // ONE sub-attack's victims per call, emitted right
                                    // after that sub-attack's own `ability-performed`.
                                    (victims, subAttackIndex, primaryIds) => {
                                        if (victims.size > 0) {
                                            emitPerVictimAttacked({
                                                bus,
                                                round: r,
                                                attackerId: actor.id,
                                                primaryIds,
                                                victims,
                                                subAttackIndex,
                                            });
                                        }
                                    }
                                );
                                enemyCritAgg = posApply.critAgg;
                                enemyDriveAnchorStasis = posApply.anchorStasisVictims;
                                // The staged passive-slot instance lands now — after
                                // the firing hit, exactly as the two player-side sites do it.
                                landEnemyPassiveSlotHitOnce();
                            }
                            resolveAnchorStasisBreak(
                                enemyDriveAnchorStasis ?? [],
                                enemyTurn.castStasisStandsOn
                            );
                            // Fallback: when the firing hit contributed nothing to the aggregate
                            // the block above never ran — the passive-slot instance is not the
                            // firing hit's rider and lands anyway. A no-op when
                            // it already landed after the firing hit (the once-guard), and when the
                            // turn staged nothing. Placed BEFORE the deferred-application flush, the
                            // same order the two player-side sites have.
                            landEnemyPassiveSlotHitOnce();
                            // Clause order — mirror of the two player-side sites. Placed OUTSIDE the
                            // apply block above: a cast that inflicts a debuff but deals no damage (a
                            // pure Stasis bot) still has to apply it.
                            flushDeferredEnemyApplications(enemyDeferredApplications);
                            // Same seam as both player sites: a deferred cast repair/shield resolves now
                            // that the damage it scales off exists. `enemyCritAgg` is this turn's per-victim
                            // aggregate; undefined when no positional apply ran, i.e. the cast delivered
                            // nothing, so the repair still runs off a basis of 0 (#657).
                            enemyResolveCastSupport?.(
                                enemyCritAgg
                                    ? enemyCritAgg.subAttacks.reduce(
                                          (sum, sub) => sum + (sub.deliveredDamage ?? 0),
                                          0
                                      )
                                    : 0
                            );
                            emitUndrivenAbilityPerformed(enemyTurn, enemyDrives);
                            // `activeSelfBuffs` is the enemy's whole self-buff set after this
                            // turn, so a later turn's independent copies replace an earlier
                            // turn's rather than adding to them, and an empty set clears the
                            // copies an earlier turn recorded. No entry is created just to clear.
                            if (
                                enemyTurn.activeSelfBuffs.length > 0 ||
                                roundEnemyEffects.has(actor.id)
                            ) {
                                const entry = enemyRoundEntry();
                                entry.selfBuffs = entry.selfBuffs.filter(
                                    (b) => !isIndependentInstance(b.buffName)
                                );
                                entry.selfBuffs.push(...enemyTurn.activeSelfBuffs);
                            }
                        } // end dead-after-burst guard (!burstDestroyedActor)
                    } // end stasis gate (real-enemy branch)
                }

                rearmDeadAdds(actor, castSummons);
                // Drain point (b): follow-ups triggered by this actor's turn body run as
                // "consecutive actions" within the turn — BEFORE the owner Post Turn. A status
                // they land on this actor takes the own-turn reprieve (R123); one they land on
                // anyone else ticks at that ship's own Post Turn. A triggered effect never boosts
                // the hit that triggered it (the hit's damage was already computed in the turn body).
                drainReactions();
                // The cast's reaction chains are closed; end-of-turn reactions start their own.
                setHitRoot(undefined);
                castInfliction = undefined;

                // Post Turn (combat-system.md section 4): the status CARRIER decrements ALL its
                // timed statuses by one turn — both its self-buff store and the debuff store of
                // effects landed ON it. Side-agnostic: one path for player, enemy and heal target.
                // Empty stores are a safe no-op.
                //
                for (const buffName of statusEngine.decrementPlayer(actor.id).expired) {
                    bus.emit({ type: 'buff-expired', actorId: actor.id, round: r, buffName });
                }
                // Debuffs landed ON this actor: every acting actor decrements its OWN per-actor
                // debuff store, unconditionally and on both sides. A player's cast keys its
                // enemy-side timed statuses under the victim's real id
                // (`playerTurn.ts` passes `vid` as `applyTimedAbilityStatus`'s `enemyTargetId`),
                // so the enemy attacker's own turn is where those decay. The side-wide
                // '__enemy__' bucket is NOT reached from here — its sole decrement is the
                // round-tail one below.
                for (const buffName of statusEngine.decrementEnemy(actor.id).expired) {
                    bus.emit({ type: 'buff-expired', actorId: actor.id, round: r, buffName });
                }
                bus.emit({ type: 'turn-ended', actorId: actor.id, round: r });
                // Drain intents enqueued by end-of-turn triggers before the next actor acts.
                drainReactions();

                // AFTER the turn ends (including its drains, so an on-death reactive
                // that revives or kills still counts), check for a wipe. Breaking HERE — rather
                // than at the round boundary — is what makes termination turn-granular: the
                // remaining actors in this round's order do not act. The round's row is still
                // assembled and pushed below from the partial round, so the wiping turn's damage
                // IS reported. The enclosing `finally` resets `inTurnLoop` on this break, exactly
                // as its own comment anticipated ("a future early exit added to the round loop can
                // no longer leave inTurnLoop stuck true").
                if (sideIsWiped()) {
                    matchOver = true;
                    break;
                }
            }
        } finally {
            // The turn loop is closed: no live queue remains. The reset lives in `finally` so it
            // is structurally guaranteed on ANY loop exit (normal, break, return, throw) — a future
            // early exit added to the round loop can no longer leave `inTurnLoop` stuck true and
            // mis-dispatch a round-tail drain as Path A. Any extra-action grant from here on — the
            // only drain left below is the `round-ended` one at the round tail — sees
            // inTurnLoop=false → Path B (buffered for next round).
            inTurnLoop = false;
            // Same rationale for combat-log attribution: the round-ended reactives that follow are
            // turn-less, so clear actingActorId here. Otherwise their
            // reactive emissions would stamp duringTurnOf with the round's last acting actor and
            // buildCombatLog would nest them under that actor's turn instead of the endOfRound group.
            actingActorId = undefined;
            setHitRoot(undefined);
        }

        // Decrement the GLOBAL enemy-debuff sentinel bucket once per round.
        //
        // A SCHEDULED (input-level `enemyDebuffs`) debuff is always upserted into the
        // side-wide `DEFAULT_ENEMY_TARGET` ('__enemy__') store — `upsertBuff` hardcodes that
        // target — never into a per-actor store.
        //
        // ONCE-PER-ROUND, guaranteed structurally: this statement sits in the ROUND loop body,
        // outside the turn loop, so it runs exactly once per round iteration regardless of how
        // many enemy actors are on the board. Hooking it to an enemy actor's Post-Turn instead
        // would fire once per enemy and burn a 2-round debuff in a single round on a 2-enemy board.
        //
        // THE SOLE DECREMENT of the side-wide bucket, on every round of every run. No per-actor
        // Post-Turn reaches it: `decrementEnemy(actorId)` above always keys the acting actor's own
        // store.
        //
        // POSITION: the earliest round boundary after the turn loop. The row's
        // `activeEnemyDebuffs` is a snapshot taken during the focus attacker's TURN
        // (`lastAttackerTurn.landedEnemyDebuffs`), so this decrement lands after that read. The
        // `buff-expired` emission therefore lands after every `turn-started` of its round; that is
        // stream POSITION only and not a statement about how long a scheduled debuff lasts, which
        // this statement's once-per-round cadence fixes.
        //
        // actorId on `buff-expired`: `SENTINEL_ENEMY_ACTOR_ID`. The bucket is a SIDE-WIDE store
        // with no single carrier, so the id denotes the BUCKET; attributing the expiry to one
        // positioned enemy would claim an actor that does not own it. `buff-expired` has no
        // reactive listeners — it is log-only.
        for (const buffName of statusEngine.decrementEnemy().expired) {
            bus.emit({
                type: 'buff-expired',
                actorId: SENTINEL_ENEMY_ACTOR_ID,
                round: r,
                buffName,
            });
        }

        // The row's attacker fields come from the LAST focus turn this round: reactive triggers may
        // APPEND extra focus turns, so read the last one. A round with ZERO focus turns is possible
        // only on the two paths the next block handles (the focus died before acting, or the match
        // ended earlier in the walk); with a living focus in a running match it cannot happen,
        // because the focus actor is always queued — hence the explicit throw below.
        if (!focusTurns.length) {
            // The focus attacker DIED before acting this round: a faster positioned enemy can kill
            // a fragile attacker before its first turn.
            //
            // Synthesize a zero-damage skip turn rather than breaking out here. Breaking BEFORE the
            // row was assembled discarded the round's per-round maps (`roundDamage`,
            // `roundPerTargetDealt`, `roundPerTargetDamage`), so a TEAM actor that acted earlier in
            // this same round — faster than the enemy, which was faster than the dying attacker —
            // had its damage silently dropped from `rawTotals` and `perTargetDealt`, even though it had already reduced the enemy's real HP. The
            // synthesized turn supplies the row's attacker provenance so post-round assembly still
            // runs and credits that damage; the run then terminates just after the row is pushed
            // (see the focus-death exit below), so the run ends AT the death round rather than
            // before it — the same shape as the side-wipe exit beside it.
            //
            // A SECOND way to reach zero focus turns, on a LIVING focus: the match ended earlier in
            // this round's turn walk (a team actor or an enemy landed the kill that wiped a side
            // before the focus's turn came up). The remedy is identical and for the identical
            // reason — the round's per-round maps still hold the earlier actors' damage, and
            // breaking out before assembly would discard it — so the same synthesized skip turn
            // supplies the row's provenance. Without this the round-assembly guard below throws on
            // a living focus, which is what it is there to catch.
            if (attacker.destroyedRound !== undefined || matchOver) pushSynthesizedFocusSkipTurn();
        }
        if (!focusTurns.length) {
            // Still genuinely impossible: a LIVING focus actor is always queued.
            throw new Error(
                `combat round ${r} produced no focus actor turn (Phase-3+ seam: extra turns append, zero turns impossible while the focus actor is alive and always queued)`
            );
        }
        const lastAttackerTurn = focusTurns[focusTurns.length - 1];
        const action = lastAttackerTurn.action;
        const roundCrit = lastAttackerTurn.roundCrit;
        // #341: the row's enemy-HP reading, snapshotted at this round's HEAD (see
        // `enteringEnemyHpPct`). Every row answers with the SAME expression — no row fabricates a
        // stand-in.
        const enemyHpPct = enteringEnemyHpPct;
        const dotsConfig = lastAttackerTurn.dotsConfig;
        const dotsLanded = lastAttackerTurn.dotsLanded;
        // Display-only: hide a spent Cheat Death (the focus actor owns activeSelfBuffs).
        const activeSelfBuffsForRound = hideSpentCheatDeath(
            lastAttackerTurn.activeSelfBuffs,
            focusActorId,
            r
        );
        const landedEnemyDebuffs = lastAttackerTurn.landedEnemyDebuffs;
        const resistedEnemyDebuffs = lastAttackerTurn.resistedEnemyDebuffs;

        // --- Post-round assembly: derive row fields from the FOCUS entry, total the
        // round's damage, update cumulative totals, and push the RoundData row.
        // The engine credits damage per victim only (`perTargetDealt`, `perActorDot`,
        // `perActorDetonation`); the scalar `roundDamage` entry carries just the focus's
        // secondary/conditional display sub-buckets. Row fields come from the per-victim maps.
        const focus = dmg(focusActorId);
        const focusDot = perActorDot.get(focusActorId);
        const corrosionDamage = focusDot?.corrosion ?? 0;
        const infernoDamage = focusDot?.inferno ?? 0;
        // Its only producer is `convertHitToSelfDot` (`transform-incoming-to-dot`, Hit
        // Mitigation), whose ticks reach the focus through the entry's `dealtCreditId` rather than
        // its `sourceId` — see `rawTotals.generic`'s doc.
        const genericDamage = focusDot?.generic ?? 0;
        const detonationDamage = perActorDetonation.get(focusActorId) ?? 0;

        // Row/summary rawTotals stay FOCUS-only — only the focus actor reaches summary DPS
        // and the damage-type breakdown (config comparison stays meaningful).
        totalSecondaryRaw += focus.secondary;
        totalConditionalRaw += focus.conditional;
        totalCorrosionRaw += corrosionDamage;
        totalInfernoRaw += infernoDamage;
        totalGenericRaw += genericDamage;
        totalDetonationRaw += detonationDamage;

        // There is no round-tail enemy-HP write: a positioned enemy takes its damage during the
        // turn walk, through the shared per-victim funnel, and its death is detected there.

        // Toxic Overflow end-of-round Corrosion spread. Game rule (constants/buffs.ts): "At the end
        // of the round if a unit has Toxic Overflow and at least 1 stack of Corrosion, inflict
        // Corrosion I for 3 turns to all adjacent allies and remove Toxic Overflow." Each spread
        // Corrosion is an infliction by the ship that applied the Toxic Overflow (owner ruling):
        // its own landing roll, Block Debuff respected, and a `dot-applied` every infliction
        // reaction hears. Runs BEFORE the round-ended emit/drain below so the reactions the
        // landings and each `corrosion-spread` event enqueue (Hemlock's self-heal,
        // on-corrosion-spread) are flushed by the same drainReactions calls.
        // Team-symmetric: iterates every living actor. The holder's Toxic Overflow is
        // read out of the per-victim TIMED enemy-debuff store ONLY, via `holdsToxicOverflow` — see
        // the guard below for why that channel and not the broad name union; Corrosion lives on the
        // actor's corrosionEntries. adjacentAllyIdsFor resolves the holder's SAME-SIDE adjacent
        // allies (board-neighbours positionally, all same-side allies otherwise).
        // Snapshot the qualifying spreaders BEFORE applying any spread. Applying spreads inline
        // while iterating would let an EARLIER holder's spread deposit a Corrosion stack on a
        // LATER holder, which — read live via dotStackCount below — would then chain-spread that same
        // round off a stack it only just received. That is order-dependent (it hinges on allActors
        // ordering) and breaks combat symmetry/determinism. Collecting the holders that pass every
        // guard against the fixed round-end state first, then applying from that snapshot, makes the
        // spread order-independent: a holder spreads this round only if it already carried Corrosion
        // when the round ended (a stack received THIS round spreads only the FOLLOWING round).
        // A boss destroyed this round ended the match: the round tail runs no combat
        // (`bossDestroyed`'s doc). Read without `matchOver`: a boss killed by its own turn-start
        // tick as the round's last actor leaves the turn loop without setting it. Any destroyed
        // boss here fell this round, since one destroyed earlier ended the run at that round's
        // `sideIsWiped` break.
        const bossEndedMatch = bossDestroyed();
        const toxicHolders: CombatActor[] = [];
        for (const holder of bossEndedMatch ? [] : allActors) {
            if (holder.destroyedRound !== undefined) continue;
            // TIMED per-victim channel only — deliberately NOT `ownerDebuffNames`, the broad
            // three-channel name union. Toxic Overflow is a CONSUMABLE ("...and remove Toxic
            // Overflow"), and the `removeTimedEnemyStatus` call below reaches only this channel, so
            // reading any wider set would spread every round forever instead of once: the status is
            // selectable in the calculator's debuff picker, which emits no turn count, and an
            // always-active scheduled debuff is injected into EVERY target's snapshot with no
            // per-victim entry to delete. Inert is the faithful rendering of a one-shot the manual
            // model cannot spend (same narrowing as hitMitigation.ts / exposedStatus.ts).
            // `holdsToxicOverflow` also surfaces the ability-sourced PERSISTENT-stacking store, which
            // the removal cannot reach either — unreachable for this status, since that routing is
            // gated solely on `PERSISTENT_STACKING_BUFFS.has(name)` and Toxic Overflow is not a
            // member (constants/persistentStackingBuffs.ts), so it is harmless rather than a second
            // unspendable door. Hemlock's real charged application lands in the timed store,
            // non-expiring, by construction — see constants/toxicOverflow.ts.
            if (!holdsToxicOverflow(statusEngine, holder.id)) continue;
            if (dotStackCount(holder.corrosionEntries) < 1) continue;
            toxicHolders.push(holder);
        }
        // The holders spread in TURN ORDER, both sides (each spread rolls the applier's landing
        // gate, so the order decides which ally gets which roll); never roster order.
        const toxicSpreaders = orderByTurnPriority(
            toxicHolders.map((holder) => ({
                holder,
                side: isEnemySide(holder.id) ? 'enemy' : 'player',
                speed: effectiveSpeedOf(holder),
                position: holder.position,
            }))
        ).map((entry) => entry.holder);
        // Every spread of this pass carries ONE reaction firing id: together they are one root
        // cast (`rootCastKey`, triggers.ts).
        const spreadFiringId = toxicSpreaders.length > 0 ? ++reactionFiringSeq : 0;
        for (const holder of toxicSpreaders) {
            const adjacentIds = bySide(
                isEnemySide(holder.id) ? 'enemy' : 'player'
            ).adjacentAllyIdsFor(holder.id);
            // The Toxic Overflow's applier inflicts the spread (the holder, for a status carrying
            // no caster).
            const applierId = toxicOverflowApplierOf(statusEngine, holder.id) ?? holder.id;
            const applier = allRuntimesById.get(applierId);
            const resistLabel = dotResistLabel('corrosion', SPREAD_CORROSION_TIER);
            // The adjacent allies the spread LANDED on — what Hemlock's "per enemy affected"
            // repair counts.
            const affectedIds: string[] = [];
            // Inflict Corrosion I (SPREAD_CORROSION_TIER, SPREAD_CORROSION_DURATION turns) on each
            // adjacent ally, as any inflicted DoT lands: a Block Debuff holder auto-resists with no
            // roll; otherwise the applier's hacking rolls against the recipient's security. A
            // landed stack is a new independent entry (DoTs of the same family stack), mirroring
            // applyNewDoTs's corrosion entry shape.
            for (const allyId of adjacentIds) {
                const ally = allActorsById.get(allyId);
                // A DoT-immune ally is never attempted (`immuneToDot`).
                if (!ally || immuneToDot(ally, 'corrosion')) continue;
                const blocked = targetCarriesBlockDebuff(statusEngine, allyId);
                const lands =
                    !blocked &&
                    (applier?.landsTimedEnemyApplication(
                        undefined,
                        ally.affinity,
                        reactiveLandingChanceFor(applierId, allyId)
                    ) ??
                        true);
                if (!lands) {
                    bus.emit({
                        type: 'debuff-resisted',
                        sourceId: applierId,
                        targetId: allyId,
                        round: r,
                        buffName: resistLabel,
                        // A Block Debuff resist draws no roll.
                        ...(blocked ? {} : { viaLandingRoll: true as const }),
                        reactionFiringId: spreadFiringId,
                        reactive: true,
                    });
                    continue;
                }
                const appliedSeq = statusEngine.nextAppliedSeq();
                const inflicted = inflictionStatsFor(applierId);
                ally.corrosionEntries.push({
                    stacks: 1,
                    tier: SPREAD_CORROSION_TIER,
                    remainingRounds: SPREAD_CORROSION_DURATION,
                    sourceId: applierId,
                    appliedSeq,
                    ...(inflicted ? { appliedStats: appliedDotStatsOf(inflicted) } : {}),
                });
                affectedIds.push(allyId);
                bus.emit({
                    type: 'dot-applied',
                    sourceId: applierId,
                    targetId: allyId,
                    round: r,
                    dotType: 'corrosion',
                    stacks: 1,
                    tier: SPREAD_CORROSION_TIER,
                    appliedSeq,
                    reactionFiringId: spreadFiringId,
                    reactive: true,
                });
            }
            // Remove Toxic Overflow from the holder (targeted single-family removal — preserves any
            // co-applied debuffs on the same victim). It landed as a timed enemy debuff (Hemlock's
            // charged), so it lives in the per-victim enemy store keyed by the holder's id.
            statusEngine.removeTimedEnemyStatus(holder.id, TOXIC_OVERFLOW);
            bus.emit({ type: 'corrosion-spread', sourceId: holder.id, affectedIds, round: r });
        }

        // round-ended: end-of-round reactives (Rhodium's purge, Incinerator's damage). Emitted at
        // the round TAIL, after every turn and its per-turn drain — so they see post-death state —
        // and before roundData assembly. This is the LAST drain of the round, and the only one
        // after the turn loop; it resolves in turn order (see `drainInTurnOrder`).
        bus.emit({ type: 'round-ended', round: r });
        if (!bossEndedMatch) drainEndOfRound();
        // Round-scoped statuses (roundScopedStatus.ts) leave now, AFTER the end-of-round effects
        // above have resolved: the Major Grands' hit on a Kill Command holder reads the status
        // before it is removed. Whatever Exposed stacks no hit spent this round go here too. The
        // Post-Turn countdown skips these (statusEngine's decrementEnemy), so this is their only
        // expiry.
        for (const a of allActors) {
            const held = new Set(
                statusEngine
                    .timedAbilityStatuses('enemy', undefined, a.id)
                    .map((s) => s.active.buffName)
            );
            for (const name of ROUND_SCOPED_STATUSES) {
                if (!held.has(name)) continue;
                statusEngine.removeTimedEnemyStatus(a.id, name);
                bus.emit({ type: 'buff-expired', actorId: a.id, round: r, buffName: name });
            }
        }
        // The restore comes after the Major Grands' strike and Kill Command's removal, so a unit
        // restored here has neither struck nor been struck by it this round.
        if (!bossEndedMatch && !sideIsWiped()) processRestoreAllies();

        // LOG-ONLY per-actor status snapshot (see the events.ts doc). Emitted at the round TAIL —
        // after every turn, the round-ended reactives AND their drains — so it reports the statuses
        // that genuinely survive into the next round. Team-symmetric: one emit per actor in
        // `allActors`, both sides. Note that the side-wide SCHEDULED enemy-debuff bucket is keyed
        // under the sentinel store (`DEFAULT_ENEMY_TARGET`), not under any actor id, so it never
        // shows up in these per-actor lists — this loop reports only per-actor stores.
        const writes = statusEngine.takeTimedWrites();
        for (const a of allActors) {
            // Reuses the engine's established three-source name reads (scheduled snapshot +
            // payload-carrying timed + aura/accum ability statuses) rather than a bespoke store
            // walk, so the chips agree with every other live name-gate in this file.
            // `enemyDebuffNamesForTarget` already folds the DoT/bomb families from the actor's own
            // entry containers using the same synthesized base names the assembler labels with
            // (Corrosion / Inferno / Bomb / Damage over Time).
            const durations = timedStatusDurations(statusEngine, a.id);
            const writtenTo = (side: 'self' | 'enemy') =>
                writes
                    .filter((w) => w.holderId === a.id && w.side === side)
                    .map((w) => ({ buffName: w.buffName, turnsRemaining: w.turnsRemaining }));
            bus.emit({
                type: 'status-snapshot',
                actorId: a.id,
                round: r,
                buffNames: selfBuffNamesForOwners(statusEngine, [a.id]),
                debuffNames: enemyDebuffNamesForTarget(a),
                buffDurations: durations.buffs,
                debuffDurations: durations.debuffs,
                buffWrites: writtenTo('self'),
                debuffWrites: writtenTo('enemy'),
            });
            // #372: the same tail instant, for the same reason — the Simulator must REPORT HP,
            // not re-derive it. Every actor in `allActors` is read the same way, so this is
            // team-symmetric by construction.
            //
            // #375: `repairReceived` reads the engine's OWN per-recipient healing axis, which
            // every repair channel credits — not the healing events, which reach only the channels
            // that emit one (`heal-performed`, cast-only; `hot-ticked`) and so report 0 for a ship
            // kept alive all fight by a leech. The axis is credited on both sides
            // (`recipientAxisTeamSymmetry.test.ts` pins that).
            //
            // GROSS — `directHeal + hotHeal`, pre-overheal-clipping — because that is the contract
            // this axis is held to; see the `hp-snapshot` doc in events.ts. OMITTED rather than
            // zeroed when per-recipient accounting is off, so the assembler can tell "not
            // measured" from "measured, none landed".
            //
            // #383: `repairPerformed` is the source-side half, read off `currentRoundSourceRepair`
            // — the side-agnostic sibling of `perActor`. `heal-performed.casterId` alone reports 0
            // done for a leecher next to its 800 received. See the `hp-snapshot` doc in events.ts
            // for why a sibling and not a widening, and for why a HoT tick is deliberately not on
            // it.
            const roundRepair = currentRoundRecipientHealing.get(a.id);
            const roundPerformed = currentRoundSourceRepair.get(a.id);
            bus.emit({
                type: 'hp-snapshot',
                actorId: a.id,
                round: r,
                currentHp: a.currentHp,
                maxHp: maxHpOf(a.id),
                shieldPool: a.shieldPool,
                ...(healingCtx?.perRecipientApply
                    ? {
                          repairReceived: roundRepair
                              ? roundRepair.directHeal + roundRepair.hotHeal
                              : 0,
                          repairPerformed: roundPerformed ?? 0,
                      }
                    : {}),
            });
        }

        // The scalar accumulators are NOT re-folded after the `round-ended` drain above: a
        // POSITIONAL reactive (Rhodium's most-buffed-enemy purge, Incinerator's enemy-debuff AoE)
        // routes through `applyVictimDamage` and the per-victim maps, which ARE serialized into
        // RoundData below — after that drain. Two-channel rule again; see the fold above.

        // Report stacks after expiry (state going into next round)
        roundData.push({
            round: r,
            action,
            // END-OF-ROUND charge state: with extra turns (extraTurns >= 1) the cadence
            // ran more than once this round, so this is NOT "charges going into the
            // turn that produced `action`" — it's the live counter after all turns.
            charges: Math.round(attacker.charges),
            chargeCount: hasChargedSkill ? chargeCount : 0,
            didCrit: roundCrit,
            enemyHpPct: Math.round(enemyHpPct),
            // directDamage / totalRoundDamage / cumulativeDamage / teamDamage are the DPS
            // calculator's per-round figures. The engine has no scalar damage channel to fill them
            // from; `simulateDPS` derives them from `perTargetDealt` (dpsMetricFromDealt.ts).
            directDamage: 0,
            corrosionDamage: Math.round(corrosionDamage),
            infernoDamage: Math.round(infernoDamage),
            detonationDamage: Math.round(detonationDamage),
            totalRoundDamage: 0,
            cumulativeDamage: 0,
            // genericDamage: set ONLY when nonzero.
            ...(genericDamage > 0 ? { genericDamage: Math.round(genericDamage) } : {}),
            // teamDamage set ONLY when walked team actors exist.
            ...(hasWalkedTeam ? { teamDamage: 0 } : {}),
            // extraTurns set ONLY when ≥ 1.
            ...(focusTurns.length > 1 ? { extraTurns: focusTurns.length - 1 } : {}),
            // perTargetDamage set ONLY when the positional path OR a #362 Reversed Repairs burn
            // (`bookReversalDamage`, the second writer — see its declaration above) recorded victim
            // damage this round (map non-empty). A round with neither leaves it absent.
            ...(roundPerTargetDamage.size > 0
                ? { perTargetDamage: Object.fromEntries(roundPerTargetDamage) }
                : {}),
            // perTargetDealt: attacker id -> victim id -> dealt, mirroring EVERY
            // roundPerTargetDamage increment above to its correct source-attacker — EXCEPT an
            // applier-less #362 reversal, which writes perTargetDamage but has no attacker to
            // mirror to here (same documented exception as a redirected DoT-tick chunk with no
            // single attacker). Set ONLY when non-empty — mirrors perTargetDamage's "absent when
            // empty" rule.
            ...(roundPerTargetDealt.size > 0
                ? {
                      perTargetDealt: Object.fromEntries(
                          [...roundPerTargetDealt].map(([attackerId, byVictim]) => [
                              attackerId,
                              Object.fromEntries(byVictim),
                          ])
                      ),
                  }
                : {}),
            // perActorSplash (bomb-splash-on-death): set ONLY when a dying bombed ally splashed
            // adjacent allies this round (map non-empty).
            ...(perActorSplash.size > 0
                ? { perActorSplash: Object.fromEntries(perActorSplash) }
                : {}),
            // perActorDetonation (per-victim skill-triggered detonation, positional): set ONLY when
            // the positional detonation loop dealt damage this round (map non-empty).
            ...(perActorDetonation.size > 0
                ? { perActorDetonation: Object.fromEntries(perActorDetonation) }
                : {}),
            // perActorShield: per-actor shield accounting for THIS round, set only
            // when at least one actor has a nonzero {granted, absorbed, pool}. Mirrors
            // perTargetDamage's "absent when empty" rule.
            // granted = post-cap grant this round (perActorShieldGranted);
            // absorbed = shield drained by incoming this round (perActorIncoming.shieldAbsorbed,
            // a fresh per-round map like roundPerTargetDamage → already this-round, not cumulative);
            // pool = the actor's live remaining shieldPool at end-of-round assembly.
            ...(() => {
                const ids = new Set<string>([
                    ...perActorShieldGranted.keys(),
                    ...perActorIncoming.keys(),
                    ...allActors.filter((a) => a.shieldPool > 0).map((a) => a.id),
                ]);
                const perActorShield: Record<
                    string,
                    { granted: number; absorbed: number; pool: number }
                > = {};
                for (const id of ids) {
                    const granted = perActorShieldGranted.get(id) ?? 0;
                    const absorbed = perActorIncoming.get(id)?.shieldAbsorbed ?? 0;
                    const pool = allActorsById.get(id)?.shieldPool ?? 0;
                    if (granted === 0 && absorbed === 0 && pool === 0) continue;
                    perActorShield[id] = { granted, absorbed, pool };
                }
                return Object.keys(perActorShield).length > 0 ? { perActorShield } : {};
            })(),
            // perActorIncoming: per-victim incoming-damage accounting for THIS round,
            // keyed by victim id ({incoming, shieldAbsorbed, barrierAbsorbed}). Mirrors
            // perActorShield's "absent when empty" rule — set ONLY when at least one victim has a
            // nonzero entry. `perActorIncoming` is a fresh per-round map, already this-round, not
            // cumulative.
            ...(() => {
                const out: Record<
                    string,
                    {
                        incoming: number;
                        incomingRaw: number;
                        shieldAbsorbed: number;
                        barrierAbsorbed: number;
                        convertedToShield: number;
                    }
                > = {};
                for (const [id, v] of perActorIncoming) {
                    // #358: `incomingRaw` IS a term of this emptiness gate, and has to be —
                    // `incoming === 0` does NOT imply `incomingRaw === 0`:
                    //   • `damageRaw` is not scaled by `(1 - blocked)`, so a blocked hit is thrown
                    //     in full. A 100% incoming-block books `incoming: 0` with
                    //     `incomingRaw > 0`, and it is reachable straight from the defense
                    //     calculator's own skill editor: `abilityDefaults.ts` defaults
                    //     `blockPct: 1` (a FULL block) — its `procChance` default is 0, so the
                    //     editor hands the user a full-magnitude block that fires only once they
                    //     set a chance on it. The default MAGNITUDE is 100%, not the default
                    //     CHANCE.
                    //   • A DoT transform does not reverse the raw axis, so the two do not net to
                    //     0 together either.
                    // Without this term such a bucket is DROPPED from the emitted record, silently
                    // losing raw damage that really was thrown. Pinned in `rawIntakeAxis.test.ts`
                    // ("a fully blocked hit still reports on the raw axis").
                    if (
                        v.incoming === 0 &&
                        v.incomingRaw === 0 &&
                        v.shieldAbsorbed === 0 &&
                        v.barrierAbsorbed === 0 &&
                        v.convertedToShield === 0
                    )
                        continue;
                    out[id] = {
                        incoming: v.incoming,
                        incomingRaw: v.incomingRaw,
                        shieldAbsorbed: v.shieldAbsorbed,
                        barrierAbsorbed: v.barrierAbsorbed,
                        convertedToShield: v.convertedToShield,
                    };
                }
                return Object.keys(out).length > 0 ? { perActorIncoming: out } : {};
            })(),
            // perActorReflected (Reflect gear set): per-attacker reflected-thorns damage dealt
            // back THIS round. Mirrors perActorShield's "absent when empty" rule — the map is
            // empty unless a Reflect wearer took a direct hit this round.
            ...(perActorReflected.size > 0
                ? { perActorReflected: Object.fromEntries(perActorReflected) }
                : {}),
            // The DoT-state fields describe every enemy-side carrier — see `dotCarrierActors`.
            //
            // CORPSES ARE EXCLUDED via `dotCarrierReports`, evaluated HERE so each round sees the
            // live death state. A killed positioned enemy never ticks again and nothing clears its
            // containers, so its stacks would otherwise be summed into every remaining round while
            // dealing nothing.
            //
            // MULTI-ENEMY AGGREGATION — deliberate choice: these three are COUNTS, so they SUM
            // across carriers ("how many stacks stand on the enemy side"). Stacks are an
            // EXTENSIVE quantity — they add — unlike `dpsSimulator`'s `finalHpPct`, an INTENSIVE
            // per-actor ratio that is an HP-weighted remainder. Weighting a count would produce a
            // number that is neither the board total nor any one actor's real stack count.
            // Reporting only `enemyAttackers[0]` is explicitly rejected here.
            activeCorrosionStacks: dotCarrierActors
                .filter(dotCarrierReports)
                .reduce((sum, a) => sum + dotStackCount(a.corrosionEntries), 0),
            activeInfernoStacks: dotCarrierActors
                .filter(dotCarrierReports)
                .reduce((sum, a) => sum + dotStackCount(a.infernoEntries), 0),
            activeBombCount: dotCarrierActors
                .filter(dotCarrierReports)
                .reduce((sum, a) => sum + a.pendingBombs.length, 0),
            activeSelfBuffs: activeSelfBuffsForRound,
            activeEnemyDebuffs: landedEnemyDebuffs,
            resistedEnemyDebuffs,
            appliedDoTs: dotsConfig,
            dotsLanded,
            // The UNION of every enemy-side carrier's standing DoT entries. A list is
            // the one shape where the lossless answer exists, so concatenation is the aggregation
            // — reporting one carrier's entries would silently hide the rest of the board's.
            // Grouping is TYPE-MAJOR (all carriers' corrosion, then inferno, then bombs, then
            // generic), which is the grouping the `extend-dot` consumers filter on. Carrier order
            // within a type is board order.
            activeDoTStates: [
                ...dotCarrierActors.filter(dotCarrierReports).flatMap((a) =>
                    a.corrosionEntries.map((e) => ({
                        type: 'corrosion' as const,
                        tier: e.tier,
                        stacks: e.stacks,
                        ticksRemaining: e.remainingRounds,
                    }))
                ),
                ...dotCarrierActors.filter(dotCarrierReports).flatMap((a) =>
                    a.infernoEntries.map((e) => ({
                        type: 'inferno' as const,
                        tier: e.tier,
                        stacks: e.stacks,
                        ticksRemaining: e.remainingRounds,
                    }))
                ),
                ...dotCarrierActors.filter(dotCarrierReports).flatMap((a) =>
                    a.pendingBombs.map((b) => ({
                        type: 'bomb' as const,
                        tier: b.tier,
                        stacks: b.stacks,
                        ticksRemaining: b.countdown,
                    }))
                ),
                ...dotCarrierActors.filter(dotCarrierReports).flatMap((a) =>
                    a.genericDoTEntries.map((e) => ({
                        type: 'generic' as const,
                        tier: e.tier,
                        stacks: e.stacks,
                        ticksRemaining: e.remainingRounds,
                    }))
                ),
            ],
        });

        // Healing mode: push this round's healing accounting. incomingDamage/shieldAbsorbed
        // are the per-round intake totals folded from this round's enemy attacker turns.
        // The destroyed-round seam is set the moment the target's HP first reaches 0 (in the
        // enemy attacker turn); this post-round guard is a backstop for any other 0-HP path.
        if (healTarget) {
            // The heal target's intake totals are sourced from its per-actor bucket (written by
            // the damage-accounting sink). In the single-target path the heal target is the only
            // recorded victim; in positional AoE this is its per-victim share, not a board-wide
            // sum.
            const healTargetIntake = perActorIncoming.get(healTarget.id);
            healingRounds.push({
                perActor: currentRoundHealing,
                perRecipient: currentRoundRecipientHealing,
                targetHpPctStart,
                targetShieldStart,
                incomingDamage: healTargetIntake?.incoming ?? 0,
                incomingDamageRaw: healTargetIntake?.incomingRaw ?? 0,
                shieldAbsorbed: healTargetIntake?.shieldAbsorbed ?? 0,
                barrierAbsorbed: healTargetIntake?.barrierAbsorbed ?? 0,
                convertedToShield: healTargetIntake?.convertedToShield ?? 0,
                perActorIncoming,
                // Per-enemy effects: de-dupe each enemy's own self-buffs/debuffs by buffName
                // (keep the first occurrence so the UI shows each effect once per enemy per round),
                // preserving the order enemies first acted this round. Active enemy-applied DoTs on
                // the target are attributed by stack `sourceId` and merged in below — a DoT-only
                // enemy that produced no self-buffs/debuffs still gets an entry so its DoTs show.
                // mergeDoTsForDisplay combines the pre-tick snapshot with the live containers:
                // live entries (post-tick/newly-applied) take precedence; snapshot entries absent
                // from live (tick-and-expire case) are appended so the display panel always shows
                // DoTs that were active this round even if they expired before this call.
                // When the tank never acted (DPS mode or destroyed tank) the snapshot is empty
                // and mergeDoTsForDisplay returns the live containers unchanged.
                enemyEffects: buildEnemyRoundEffects(
                    roundEnemyEffects,
                    mergeDoTsForDisplay(tankDotSnapshot.corrosion, healTarget.corrosionEntries),
                    mergeDoTsForDisplay(tankDotSnapshot.inferno, healTarget.infernoEntries)
                ),
                // Display-only: hide a spent Cheat Death (the heal target owns these buffs).
                // The destroyed-tank branch already set this to [] (filtering [] is a no-op).
                healTargetBuffs: hideSpentCheatDeath(healTargetBuffs, healTarget.id, r),
            });
            // Post-round backstop: captures ONLY the start-dead / no-`recordDestroyed` path — a
            // heal target that ENTERS a round already at currentHp<=0 (e.g. seeded hp:0) takes no
            // damage, so recordDestroyed never stamps its destroyedRound. The
            // `healTarget.destroyedRound === undefined` clause makes that intent explicit (on any
            // recordDestroyed path the field is already set). This must NOT call recordDestroyed
            // (would emit a spurious ship-destroyed) nor stamp the actor field (would leak into
            // the turn-skip dead-actor reader and the combat-end readers, changing subsequent-round
            // behavior). First such round wins (`backstopDestroyedRound === undefined`).
            if (
                backstopDestroyedRound === undefined &&
                healTarget.destroyedRound === undefined &&
                healTarget.currentHp <= 0
            ) {
                backstopDestroyedRound = r;
            }
        }

        // A side was wiped during this round's turn walk. The row is already pushed, so
        // the wiping round is reported in full and the run ends here. Independent of the
        // focus-death exit below: this one fires in EVERY mode, whereas that one is DPS-only
        // (two-team and healing runs legitimately continue past the focus's death —
        // twoTeamBattle.test.ts and healingGoldenParity both pin that).
        // Re-evaluated rather than reading the flag alone: the round-ended drain runs AFTER the
        // turn loop, so a side can be wiped between the last turn and here. The row for this round
        // is already pushed either way.
        if (matchOver || sideIsWiped()) break;
        // Focus-death exit. The focus attacker can be killed (a real positioned enemy attacks
        // back), and in a DPS-style run it never acts again —
        // there is nothing left to measure, so every later round would be an empty skip row.
        // Terminate here, AFTER this round's row is pushed, so the round it died in is reported
        // (including any team damage dealt earlier in that round) rather than discarded.
        //
        // MUST NOT fire in the other two modes, both of which legitimately continue past the focus's
        // death and both of which pin it:
        //  - two-team battle: the rest of the squad keeps fighting (`twoTeamBattle.test.ts` —
        //    "a supporter keeps granting its buff + shield in rounds AFTER the focus dies");
        //  - healing mode: the healer dying does not end the report (`healingGoldenParity` —
        //    "lethal pressure (target dies mid-run, flatline + post-death overheal)").
        // Only a DPS measurement run has nothing left to say once its one attacker is gone.
        if (isDpsMeasurementRun && attacker.destroyedRound !== undefined) break;
    }

    // The heal target's death round comes from its per-actor `destroyedRound` field (stamped by
    // recordDestroyed), falling back to the post-round backstop's start-dead capture for the
    // no-`recordDestroyed` path. Computed unconditionally: `healTarget` is anchored in every mode,
    // so in DPS mode this resolves the FOCUS's real death round — never read there, because the
    // healing shape below is gated on `healReportActive`, which a DPS run leaves false (#415).
    const healTargetDestroyedRound = healTarget?.destroyedRound ?? backstopDestroyedRound;

    // This shape carries no aggregate enemy-outcome fields — see the return type's own doc for
    // why. A caller that wants an enemy's outcome taps `ship-destroyed` (per-actor, per-round), as
    // `dpsSimulator` does, or reads `RoundData.perActorIncoming`.
    return {
        rounds: roundData,
        rawTotals: {
            corrosion: totalCorrosionRaw,
            inferno: totalInfernoRaw,
            detonation: totalDetonationRaw,
            totalSecondary: totalSecondaryRaw,
            totalConditional: totalConditionalRaw,
            generic: totalGenericRaw,
        },
        // Additive — present whenever the heal REPORT is active (battle mode too; DPS callers
        // with no heal target see the legacy shape).
        ...(healReportActive
            ? {
                  healing: {
                      rounds: healingRounds,
                      ...(healTargetDestroyedRound !== undefined
                          ? { destroyedRound: healTargetDestroyedRound }
                          : {}),
                  },
              }
            : {}),
    };
}
