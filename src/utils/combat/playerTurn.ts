import { dotFlagsOf } from '../dotFlags';
import { calculateDamageReduction } from '../autogear/priorityScore';
import { evaluateCondition, scaledBonus, conditionsMet } from '../abilities/evaluateConditions';
import { buildRoundContext, dotReadings } from '../abilities/roundContext';
import { isEnemyTarget, type EnemySelectorKind } from '../abilities/abilityTargetSide';
import {
    DoTApplicationConfig,
    DoTApplicationEntry,
    DoTType,
    EnemyBaseClass,
    SelectedGameBuff,
} from '../../types/calculator';
import {
    Ability,
    ConditionSubject,
    ControlEffect,
    ShipSkills,
    Skill,
    SkillSlot,
} from '../../types/abilities';
import type { AffinityName } from '../../types/ship';
import type { FactionName } from '../../constants/factions';
import type { ParsedPattern } from '../targetingParser';
import type { ConditionContext } from '../abilities/evaluateConditions';
import {
    selectFiringSkill,
    damageInputsFromSkill,
    secondaryFromSkill,
    dotsFromSkill,
    chargeAbilitiesFromSkill,
    controlAbilitiesFromSkill,
    detonationsFromSkill,
    accumulatorsFromSkill,
    gateFiringAbilities,
    gateConditions,
    extraActionsFromSkill,
    summonsFromSkill,
    revivesFromSkill,
    partitionDotDamageAbilities,
    type ExtraActionGrant,
} from '../abilities/applyAbilities';
import { toSimBuffs, toEnemyModifiers, toEnemyDotModifier } from '../calculators/dpsBuffHelpers';
import {
    affinityCappedCritRate,
    affinityModifiersWithOverrides,
    computeAffinityModifiers,
    getAffinityMatchup,
} from '../calculators/affinityUtils';
import {
    ActiveDoTStack,
    AppliedDotStats,
    ActorHealing,
    PendingAccumulator,
    PendingBomb,
    CombatActor,
    DoTContainers,
    DebuffEntryHolder,
    advanceChargeCadence,
    extendDebuffEntries,
    debuffEntriesNamed,
    dotEntriesOf,
    positionTurnRank,
} from './state';
import {
    ActiveBuff,
    ActiveAbilityStatus,
    RegisteredAbilityStatus,
    announceAccumGains,
    createStatusEngine,
} from './statusEngine';
import { CombatEventBus, ShieldApplyAccumulator, type CombatEvent } from './events';
import { detonateContainers, type DetonationRecipe } from './detonation';
import { synthesizeResisted } from './shared';
import {
    applierDefenceOf,
    buildActorConditionContext,
    cleanseDebuffs,
    pinApplierDefence,
    selfBuffNamesForOwners,
    buffStackCountWithLedger,
    namedDebuffCount,
    activeWithStacks,
    selfBuffStacksForOwner,
    LIVE_TRIGGERS,
    ownerHoldsSelfBuff,
    passesApplicationFilter,
    TURN_SHADOW_CHANNELS,
    victimIncomingDotDamagePct,
    type ReactiveAbility,
} from './triggers';
import { STACK_STEALABLE_STATUSES } from './cheatDeathBuffs';
import { reduceBombsOnVictim, spliceOut } from './bombCountdown';
import { durationChangedEvent } from './durationChangeLog';
import { recipientCarriesBlockBuff } from './blockBuffBuffs';
import { BARRIER_BUFFS } from './barrierBuffs';
import { BARRIER_RECHARGING, holdsBarrierRecharging } from './barrierRecharging';
import {
    allyHpFraction,
    lowestHpAllyRecipients,
    narrowByRecipientFilter,
    resolveSupportRecipients,
} from './supportRecipients';
import { resolveDebuffRecipientIds } from './debuffRecipients';
import { clausePhase, isRemovalBeforeDamage } from './castClauseOrder';
import { supportFootprintAllyIds } from './supportFootprint';
import {
    composeIncomingFactor,
    NO_INCOMING_REDUCTION,
    victimDefenceReductionPct,
    type AttackerDamageScalars,
    type IncomingReductionParts,
    type VictimDefenseProfile,
} from './victimDamage';
import type { PreFightCombatModifiers } from './preFight/types';
import {
    effectiveDamageStatsOf,
    effectiveStatsOf,
    foldActorBuffTotals,
    landsDespiteAffinity,
    liveDebuffLandingChance,
    type InflictionStats,
} from './effectiveStats';
import {
    targetCarriesBlockDebuff,
    emitBlockDebuffResist,
    dotResistLabel,
    controlEffectLabel,
} from './debuffImmunity';
import { outgoingAmplificationForHit } from './outgoingEffects';
import { healAmplificationForCast } from './healAmplification';
import {
    holdsChargedOverdriveII,
    consumeChargedOverdriveII,
    CHARGED_OVERDRIVE_II_PEN,
} from './chargedOverdrive';
// Buff-fold leaf helpers. Imported for in-file use and re-exported to preserve the
// historical public API (engine.ts + tests import these from playerTurn). Keeping the
// definitions in the leaf module breaks the playerTurn ⇄ effectiveStats import cycle.
import {
    calculateBuffTotals,
    expandBuffEntry,
    expandEnemyDebuffs,
    incomingHealFactor,
    payloadToSelectedBuff,
    shadowedDelta,
    strongestPerFamily,
    type FamilyMap,
} from './buffTotals';
export { calculateBuffTotals, expandEnemyDebuffs, payloadToSelectedBuff };
import { scaledStatusCount } from './statusCountScaling';
import { isStasis } from './stasisBuffs';
import { immuneToEnemyStatus } from './controlImmunity';
import { immuneToDot, withoutImmuneDots } from './dotImmunity';
export { scaledStatusCount };

type StatusEngine = ReturnType<typeof createStatusEngine>;

/** #413 — the outcome of one debuff-landing decision, and WHICH of the three arms produced it.
 *
 *  `viaRoll` is true only when the hacking-vs-security gate was actually DRAWN. It is deliberately
 *  a property of the DECISION rather than something a consumer can recompute: the two no-roll arms
 *  (Block-Debuff immunity, affinity-disadvantage `apply`) short-circuit WITHOUT drawing, on purpose
 *  — a phantom draw against a 0 chance would shift the deterministic schedule of every later real
 *  application — so "was the gate drawn?" is already load-bearing here. Carrying it forward is what
 *  lets `on-enemy-debuff-resisted` (Xcellence) fire on a real resist and stay silent on the two
 *  causes where the debuff never had a chance. */
export type LandingDecision = { landed: boolean; viaRoll: boolean };

/** A deterministic event gate: maps a probability/rate to a fire/no-fire decision. */
export type RateGate = (rate: number) => boolean;

/** The timed variant of a registered ability status (duration guaranteed numeric). */
export type TimedStatus = Extract<RegisteredAbilityStatus, { kind: 'timed' }>;

/** The filter an inflicted-scope extension passes for a victim it inflicted nothing on. Extends
 *  nothing, which is what the scope means — deliberately NOT `undefined`, which
 *  `extendAllDebuffsDuration` reads as "extend everything standing". */
const NO_INFLICTED_NAMES: ReadonlySet<string> = new Set<string>();

// Round-scoped context the enemy's DoT processing needs from the focus player actor's
// turn. At default speeds the player acts first, so the enemy's tick uses THIS round's
// context. For a FASTER enemy it is the PREVIOUS round's context; only in that case is
// round 1 undefined (the enemy acts before any player turn — containers necessarily
// empty, processing skipped).
export interface PlayerRoundCtx {
    effectiveAttack: number;
    /** The applier's own (dealer-side) DoT-damage %: its Out. DoT terms. The outgoing side of
     *  `composeDotDamageFactor`. */
    outgoingDotPct: number;
    /** The victim-side Inc. DoT Damage Up % baked at the applier's cast: the scheduled enemy picks
     *  and this round's landed aura/accumulating debuffs. The DoT's victim's TIMED ability-applied
     *  Inc. DoT Damage Up is NOT in it — a tick or detonation adds that victim's own live value
     *  (`victimIncomingDotDamagePct`) to this incoming side. */
    incomingDotPct: number;
    /** Healing-calc seams (additive): the actor's current effective defence, and its
     *  outgoing/incoming-heal % as of its last turn — read by enemy attacks (target defence),
     *  outgoing-heal scaling, and incoming-heal amplification (corrosion applier-ctx rule). Max HP
     *  is not carried here: it is static for the fight, read off `stats.hp` (engine.ts's
     *  `maxHpOf`). */
    effectiveDefence: number;
    outgoingHealPct: number;
    incomingHealPct: number;
    /** #367: the ENEMY-APPLIED portion that is ALREADY INCLUDED in `incomingHealPct` /
     *  `outgoingHealPct` above, published separately so a CROSS-ACTOR reader can subtract this
     *  stale value back out and re-add a live read — see `triggers.ts`'s `liveHealChannelPct`,
     *  which is the only thing that should consume these. This matters because
     *  `lastTurnCtxByActor` is written only at an actor's OWN turn, so a debuff applied by a
     *  SLOWER enemy lands after the victim published its ctx and would otherwise be invisible to
     *  every repair in the rest of that round.
     *
     *  #396: the value is the SHADOWED DELTA the fold actually added, not the raw enemy-applied
     *  sum. The two differ whenever the actor carries its own instance of the same family — and
     *  the delta is 0 when the actor's own instance wins outright. The consumer's `live` term is
     *  computed the same way, so the two halves stay the same quantity and still cancel for a
     *  fast applier.
     *
     *  OPTIONAL, BUT ABSENT AND 0 MEAN THE SAME THING — do not read presence as a signal. The
     *  sole consumer subtracts `stale ?? 0`, so the two are arithmetically indistinguishable, and
     *  nothing anywhere tests for the key. Optionality exists to keep the hand-built
     *  `PlayerRoundCtx` test doubles valid, not to encode "no enemy term".
     *
     *  They are published whenever `enemyAppliedFamilies` is present, so an actor carrying only an
     *  `Attack Down` publishes an explicit 0 here. Correct, by the paragraph above. */
    enemyAppliedIncomingHealPct?: number;
    enemyAppliedOutgoingHealPct?: number;
    /** `dotDamage`-channel modifier abilities whose GATE is a
     *  name-specific enemy-status condition (Wildfire's "when an enemy has Scorching
     *  Radiation… for every N% crit power" bonus), plus the ctx used to fold each group
     *  (`partitionDotDamageAbilities` — see its jsdoc for the shape check). EXCLUDED from
     *  `outgoingDotPct` above, which bakes only the UNCONDITIONAL dotDamage contribution (e.g.
     *  Decimation set gear). The engine re-folds each entry's `abilities` against a
     *  per-VICTIM, per-TICK ctx (only the enemy-status fields swapped to that victim's own
     *  CURRENT live status — see `tickDoTs`/`victimDotMult` in engine.ts) so the bonus
     *  applies to a tick only while the ticking victim currently carries the required
     *  status. A LIST (not a single entry) because a refit-3 "all allies deal…" team
     *  aura contributes ADDITIONAL entries — one per ally aura SOURCE, each carrying that
     *  SOURCE's own `selfCritPower` (the locked rule: the bonus scales by the aura
     *  SOURCE's crit power, never the recipient's) — alongside this actor's own entry (if
     *  any), which uses this actor's own ctx. Undefined/empty → no gated bonus, which is
     *  every non-Wildfire-shaped ship. */
    victimGatedDotDamage?: { abilities: Ability[]; ctx: ConditionContext }[];
}

/**
 * The outcome of one repair reaching the pool.
 *
 * A DISCRIMINATED UNION whose reversed arm carries NO `consumed` and NO `overheal`, deliberately.
 * R10′ (#362) says a reversed repair books NOTHING on the healer — not gross repairs, not
 * effective healing, not overhealing — and every call site credits its gross bucket
 * (`directHeal`/`hotHeal`) BEFORE it calls `applyHealToTarget`. A closure cannot retract a credit
 * already written, so the credit has to MOVE below the call, at every site.
 *
 * The union is the enforcement mechanism: `const { consumed, overheal } = …` stops compiling, so
 * `tsc` enumerates all nine sites instead of letting a missed one run. An optional
 * `reversed?: boolean` on the existing shape would compile everywhere and silently leave the gross
 * credit standing at whichever site someone forgot — the hand-enumerated-layer trap that produced
 * two silent failures with green tests in #294/#296. Do not weaken this back into a flag.
 */
export type HealApplyResult =
    { reversed: false; consumed: number; overheal: number } | { reversed: true };

/** The outcome of one shield grant. TWO numbers, because the emit gate and the surfaced amount
 *  need DIFFERENT bases (#418):
 *   • `granted` — the POST-CAP pool growth. What the UI reads as "shield gained", and 0 for a
 *     recipient whose pool was already saturated.
 *   • `gross` — what the grant TRIED to apply. This is the "did it happen at all" signal, the
 *     shield twin of the heal path's `healRawSum > 0` gate: a saturated recipient has
 *     `gross > 0, granted 0` and MUST still emit `shield-applied`, whereas a no-op (dead
 *     recipient, or a zero-magnitude grant) has `gross === 0` and must stay silent.
 *  The clipped portion is `gross - granted` — the shield analogue of `overheal`. */
export interface ShieldGrantResult {
    granted: number;
    gross: number;
}

/** Healing-mode context threaded into player turns (and later the executor). The ENGINE
 *  owns all mutation (applyHealToTarget/grantShieldToTarget close over the live target). */
export interface HealingRuntimeCtx {
    targetId: string;
    credit: (actorId: string, bucket: keyof ActorHealing, amount: number) => void;
    /** Credit a bucket against the RECIPIENT the repair landed on (the `perRecipient` axis).
     *  ⚠️ Call ONLY under `perRecipientApply` and ONLY where the pool application actually
     *  succeeded — see `HealingRoundEngine.perRecipient` for the full contract. */
    creditRecipient?: (recipientId: string, bucket: keyof ActorHealing, amount: number) => void;
    /** #383: credit the gross repair against the actor that PERFORMED it (the side-agnostic
     *  `repairPerformed` axis behind `hp-snapshot`). The SOURCE-side twin of `creditRecipient`,
     *  with the same two rules: call it ONLY under `perRecipientApply`, and ONLY where the pool
     *  application actually succeeded. NOT from a HoT tick — locked ruling R2 (#367): a tick is
     *  not a repair PERFORMED. See `HealingRoundEngine.perRecipient`'s doc for the full contract
     *  and `creditPerformedRepair` in engine.ts for the in-engine twin. */
    creditPerformed?: (sourceId: string, amount: number) => void;
    /** Re-arms the dead actor on `casterId`'s side that is the bounty add `addId` ("revives
     *  Beleth"); a living one is left alone. Absent → a `revive-ally` clause does nothing. */
    reviveAlly?: (casterId: string, addId: string) => void;
    /** A recipient's max HP — engine.ts's `maxHpOf`, static for the fight. */
    recipientMaxHp: (actorId: string) => number;
    /** A recipient's incoming-repair % as it stands now (`liveHealChannelPct`). Callers here
     *  short-circuit their OWN actor (`incomingPctFor`'s self arms in this file and in
     *  `triggers.ts`) and reach this only for a DIFFERENT recipient. */
    recipientIncomingHealPct: (actorId: string) => number;
    /** Summed incoming-heal amplification % for a repair landing on `rid` (Exuberance). Rolls the
     *  recipient's incoming-heal-amp procs ONCE (combat-lifetime gate keyed rid+ability). Absent →
     *  callers use 0. */
    recipientIncomingHealAmpPct?: (rid: string) => number;
    /** Summed caster-side heal amplification % (Nourishment / Vivacious Repair) for ONE repair
     *  `casterId` performs on `rid`, with both HP%s read LIVE off the two actors. Rolls the
     *  caster's proc gates once per call, on the same `${casterId}:${abilityId}` stream the cast
     *  path's `rollOutgoingProc` draws from. Read by the reactive heal executor (`triggers.ts`);
     *  the cast path folds the same abilities itself (`healAmpPctFor`). Absent → callers use 0. */
    casterHealAmpPct?: (casterId: string, rid: string) => number;
    /** Target-routed heal: consumed = min(raw, maxHp − currentHp); dead target → all overheal.
     *  Mutates the victim's currentHp. Returns the split — OR `{ reversed: true }`, in which case
     *  the repair was turned into damage (#362) and the caller must credit NOTHING for it, gross
     *  bucket included. See `HealApplyResult`.
     *
     *  ALL THREE PARAMETERS ARE REQUIRED, deliberately: `victim` carries no default and
     *  `repairSourceId` is not optional, so `tsc` reports an arity error at every call site
     *  rather than letting a missed one compile.
     *
     *  WHY REQUIRED-NESS BUYS SOMETHING. The kill is credited to the DEBUFF'S
     *  APPLIER (`reversal.applierId` in engine.ts's reversal branch), never to the repair's
     *  source — so `repairSourceId` is NOT the killer and an omission here could not misattribute
     *  a kill. What it would silently break instead is R11's log row: `healerId` is exactly this
     *  id, so a site that forgot it would print a reversal row that names nobody as the healer,
     *  on a channel where the healer is the only thing the row explains. Required-ness turns that
     *  into a compile error.
     *
     *  `repairSourceId` is the actor credited with the repair: the caster for a cast repair, the
     *  APPLIER for a HoT tick (not the holder), the leeching actor for a leech, `intent.ownerId`
     *  for a reactive. It is the same id the call site already passes to `healing.credit`. */
    applyHealToTarget: (
        raw: number,
        victim: CombatActor,
        repairSourceId: string
    ) => HealApplyResult;
    /** Additive pool capped at the victim's max HP; drains before HP on enemy attacks.
     *  Dead victim → no-op (returns `{ granted: 0, gross: 0 }`). `victim` defaults to the heal
     *  target (optional per-victim override for positional AoE leech). Returns BOTH the
     *  post-cap pool growth and the gross attempt so the caller can build a shield-applied event
     *  that still fires on a saturated pool (#418) — see `ShieldGrantResult`. */
    grantShieldToTarget: (raw: number, victim?: CombatActor) => ShieldGrantResult;
    /** Fixed player-id order for all-allies recipient routing. */
    playerIds: string[];
    /** Fixed enemy-attacker-id order for an ENEMY caster's all-allies routing (E5). */
    enemyIds: string[];
    /** Resolve a recipient id to its CombatActor (E5 enemy-heal apply). undefined if absent. */
    recipientActor: (id: string) => CombatActor | undefined;
    /** Apply each heal to the recipient's OWN actor (and capture its own overheal) rather than
     *  accounting the whole heal against `targetId`. This is the APPLICATION axis only — recipient
     *  CHOICE is decided by the ability's target (see `recipientsFor`), never by the run mode. */
    perRecipientApply?: boolean;
}

/**
 * One enemy-debuff landing this cast decided but has not yet written, split so the ENGINE can run
 * its two halves at different moments.
 *
 * `applyState` performs the `applyTimedAbilityStatus` write plus the display-list refresh;
 * `emitEvents` emits the paired discrete `debuff-applied`. They are separate because a multi-hit
 * cast needs the STATE in the store at its sub-attack's boundary — so the next sub-attack's
 * `defenseProfileOf` read sees it — while the EVENT must wait for that sub-attack's
 * `ability-performed` row to exist, or `buildCombatLog`'s `openAttackEntry` misattributes it.
 * `flushDeferredEnemyApplications` in engine.ts runs them back-to-back, which is the
 * single-sub-attack case.
 */
/** The named debuffs THIS cast landed on each struck enemy through a clause written ahead of its
 *  damage clause, keyed by enemy id. Clauses resolve in written order, so the cast's own damage
 *  reads them as already on that enemy ("inflicts Stasis … and deals 210% damage" meets Tygr's
 *  "+30% to enemies with Stasis" on that very hit). The engine's per-victim refolds merge each
 *  covered enemy's entry into its pre-turn reading (`victimReadingCtx`). */
export type CastNamesBeforeDamage = ReadonlyMap<string, readonly string[]>;

export interface DeferredEnemyApplication {
    applyState: () => void;
    /** #413: the engine buffers these per sub-attack (`debuffEmittersBySubAttack`) and so is the
     *  only party that knows WHICH sub-attack produced the pair by the time they run — the pair is
     *  built inside the debuff loop, long before emission. It hands the index back here so a
     *  `debuff-resisted` can carry it and an on-resist reaction can be attack-scoped instead of
     *  round-scoped. Omitted by the post-walk fallback flush, which drains the list outside any
     *  sub-attack boundary and has no index to give; consumers read absent as "the only
     *  sub-attack". */
    emitEvents: (subAttackIndex?: number) => void;
    /** Who this pending application lands on, and what it lands — the two facts an
     *  inflicted-scope `extend-status` needs in order to grow THIS status once it is finally
     *  written. The pair runs after `runPlayerTurn` has returned, so a cast that both defers a
     *  debuff clause and extends its own inflictions (Asphyxiator's charged Stasis) can only
     *  reach it by wrapping `applyState`.
     *
     *  Absent on a pair that writes NOTHING — a buffered RESIST carries an event and an empty
     *  `applyState`, and there is no status for an extension to grow. Also absent on a landing
     *  whose recipient resolved to the non-positional `undefined` sink, which no per-victim
     *  read can address. Both cases are correctly skipped by the extension. */
    victimId?: string;
    buffName?: string;
    /** The enemy an after-damage clause's landing (its state AND its event) is aimed at. Owner
     *  ruling 2026-10-22: damage resolves first, so a Bomb, DoT, named debuff or control written
     *  after the damage clause does not land on a ship that damage destroyed — no state, no
     *  `debuff-applied` / `dot-applied` / `control-applied`, so no on-inflict reaction either. The
     *  engine drops the whole pair when this enemy is destroyed by the time it drains
     *  (`landsOnLiving` in engine.ts), and runs `onDropped` in its place. Absent on a pair aimed
     *  at no single enemy, which always runs. */
    landsOnId?: string;
    /** Records the dropped landing (`landing-dropped`, log-only) when the engine drops this pair. */
    onDropped?: () => void;
    /** The firing slot's DoT clauses written before this landing's clause
     *  (`TimedStatus.afterDotClauseIds`): a held DoT among them is written ahead of this pair
     *  (`landCastDots`), so the slot's landings keep their written order. */
    afterDotClauseIds?: readonly string[];
}

/**
 * The PASSIVE-SLOT damage instance of one cast.
 *
 * A SEPARATE damage instance, not an addend on the firing hit: the always-active passive slot can
 * carry its own gated `damage` ability with its own multiplier, its own crit rule (`noCrit`) and
 * its own `target`. `runPlayerTurn` decides all three; the positional apply site only LANDS it.
 *
 * TARGETING is the ability's own, deliberately NOT the firing hit's footprint — see
 * `passiveSlotPattern` / `stagePassiveSlotHit` in engine.ts for the full justification and the
 * mapping from `target` to a footprint.
 */
export interface PassiveSlotHit {
    /**
     * Attacker-side scalars for THIS instance alone. `multiplierPct` is the passive's own gated
     * multiplier (its hit count already folded in by `passiveMultiplier`), `hits` is 1 (the
     * instance is one hit, however many hits the FIRING skill has) and `secondaryStatValue` is 0
     * (the defence/HP-scaling payload belongs to the firing hit and is already counted there).
     * Every other term is the firing cast's, because they are attacker-fixed for the whole turn —
     * the same terms `nonCritFactor` folds into the aggregate `passiveDamage`.
     */
    scalars: AttackerDamageScalars;
    /**
     * ALREADY DECIDED here — the apply site must never re-roll or re-decide it. `noCrit` on the
     * passive's own damage ability forces `false`; otherwise this REUSES the round's first crit
     * draw rather than taking a new one, so no CRIT draw is added.
     *
     * That is a statement about crit ALONE — it is NOT a claim that the instance is RNG-free.
     * It is a real damage instance and goes through the real victim funnel
     * (`tb.applyToVictim` → `applyOutgoingToEnemy`, `byDirectDamage: true`), so against a victim
     * carrying an `incoming-block` ability it advances that victim's `directIntakeIndex` and rolls
     * a `makeRateGate` draw on the victim's own `<id>:proc` sub-stream. See the
     * `stagePassiveSlotHit` doc in engine.ts for the full footprint of what it does draw and
     * provoke, and `passiveSlotDamageFootprint.integration.test.ts` for the pins.
     */
    didCrit: boolean;
    /**
     * The passive damage ability's OWN declared target ('all-enemies' for Judge/Incinerator,
     * 'enemy' for most). The firing skill's target/pattern are NOT used — see engine.ts.
     */
    target: Ability['target'];
}

/** Everything one player actor's turn contributes to the round's RoundData row. */
export interface PlayerTurnResult {
    action: 'active' | 'charged';
    roundCrit: boolean;
    dotsConfig: DoTApplicationConfig;
    dotsLanded: boolean;
    activeSelfBuffs: ActiveBuff[];
    landedEnemyDebuffs: ActiveBuff[];
    /** Debuffs THIS actor discretely inflicted on the target THIS turn (source-accurate, unlike
     *  the shared-per-target landedEnemyDebuffs window). Used by the healing enemy-effects
     *  overview to attribute each debuff to the enemy that applied it. */
    inflictedEnemyDebuffs: ActiveBuff[];
    /**
     * Whether a Stasis THIS cast wrote on `victimId` is, so far, the one standing there — it won
     * the duration contest against whatever the victim held. Owner ruling: the standing Stasis
     * after a hit that also inflicts Stasis is max(held − 1, new), and a Stasis the cast itself
     * left standing is never shortened by that cast's hit. So the engine skips the victim's break
     * mark when this answers true, and otherwise lets the mark shorten the held Stasis. A write
     * that has not happened yet (a clause written after the damage, flushed after the marks
     * resolve) answers false; the pending mark then settles at the apply seam
     * (`setBeforeTimedEnemyApplication`): held − 1 first, then the contest.
     */
    castStasisStandsOn: (victimId: string) => boolean;
    resistedEnemyDebuffs: ActiveBuff[];
    /**
     * Enemy-debuff, DoT and Bomb landings this cast decided but held back, because their clause
     * follows a damage clause in the same firing slot (user-confirmed game rule: "deals X% damage
     * and inflicts Defense Down" resolves the damage first). Each pair's `applyState` performs the
     * deferred write; `emitEvents` emits its discrete `debuff-applied` / `dot-applied`. The
     * landing roll already happened.
     *
     * The ENGINE must flush these once this turn's damage has landed (`flushDeferredEnemyApplications`),
     * before the actor's Post-Turn decrement so the status still runs its normal window. Empty for
     * every cast whose debuff clauses all precede its damage.
     */
    deferredEnemyApplications: DeferredEnemyApplication[];
    /**
     * Rolls and applies this cast's direct enemy-debuff clauses for ONE sub-attack ≥ 1.
     * Present only on a positional cast that has at least one condition-gated direct debuff
     * clause; `undefined` everywhere else, which is what keeps DPS mode, healing mode and every
     * non-positional path on single-flush behaviour.
     *
     * Sub-attack 0 is NOT served by this — it keeps its cast-time draw, because consumers
     * read that outcome before the positional loop runs: `castLandedRecipients` /
     * `castAttemptedStatusNames` (this turn's `control-applied` emission, inside this function)
     * and `resistedEnemyDebuffs` (the round display list). Keeping the k=0 draw where it is also keeps the `${ownerId}:landing`
     * RNG stream's draw order untouched for a single-hit cast.
     *
     * `castStasisStandsOn` is NOT one of those consumers: the engine reads it after the positional
     * drive returns, so it constrains nothing here.
     *
     * `phase` selects clause order WITHIN the sub-attack: `'before-damage'` for clauses written
     * ahead of the damage clause (applied at the sub-attack's start), `'after-damage'` for those
     * written after it (applied at its end). The locked intra-cast rule therefore holds per
     * sub-attack rather than per cast.
     *
     * Returns the landings' {@link DeferredEnemyApplication} pairs with `applyState` ALREADY RUN —
     * the caller only has to emit. The roll is fresh per call, against the anchor and footprint
     * that sub-attack actually resolved, so overkill retargeting is correct without extra work.
     */
    applyDebuffsForSubAttack?: (
        sub: { index: number; anchorId: string; victimIds: string[] },
        phase: 'before-damage' | 'after-damage'
    ) => DeferredEnemyApplication[];
    /**
     * The statuses this cast's `remove-target-status` clauses clear from every primary target it
     * struck, after the hit. The engine removes them at each sub-attack's end. Empty for a cast
     * with no such clause.
     */
    primaryStatusRemovals: string[];
    /**
     * Fires this cast's passive gains that ride each hit (`TimedStatus.perHit`) for ONE
     * sub-attack, gated on the enemies that sub-attack did damage to (`directVictimIds`, R178,
     * #655). The engine calls it at every sub-attack's end, the first included. Present only on a
     * positional cast carrying such a gain, like `applyDebuffsForSubAttack`.
     */
    applyPerHitSelfStatusesForSubAttack?: (sub: {
        index: number;
        anchorId: string;
        victimIds: string[];
        /** The sub-attack's victims its hit did damage to — `damagedVictim` (positionalApply.ts). */
        directVictimIds: string[];
    }) => void;
    /**
     * The enemy half of the passive clauses that ride each hit (`TimedStatus.perHit` on the enemy
     * side — Bayah's Speed Down II, Bizon's Block Buff), for ONE sub-attack: rolled and landed
     * only on the recipients that sub-attack did damage to (`directVictimIds`, #655), so a hit a
     * Barrier, a Block Attacks charge, a full Protection transfer or a hit-mitigation conversion
     * left at 0 draws nothing on that enemy. The engine calls it at every sub-attack's end, the
     * first included. Returns the landings' pairs with `applyState` already run; the caller only
     * emits. Present only on a positional cast carrying such a clause, which then rides no
     * cast-time roll.
     */
    applyPerHitEnemyStatusesForSubAttack?: (sub: {
        index: number;
        anchorId: string;
        victimIds: string[];
        directVictimIds: string[];
    }) => DeferredEnemyApplication[];
    /** Present ONLY when this cast deferred its heal/shield/cleanse pass because it carries a
     *  firing-slot `damage-dealt` rider, whose basis is the damage the cast DELIVERED and so is
     *  unknowable until the engine's per-victim funnel has run.
     *
     *  The engine MUST call this after the funnel, with the cast's delivered total (the sum of its
     *  sub-attacks' `deliveredDamage`). It is not optional cleanup: while it is pending, none of
     *  the cast's repairs, shields or cleanses have happened and none of their events have been
     *  emitted. It is set under exactly the same condition that defers `ability-performed` to the
     *  engine, so any site that emits the one must invoke the other. */
    resolveCastSupport?: (deliveredTotal: number) => void;
    directDamage: number;
    secondaryDamage: number;
    conditionalDamage: number;
    detonationDamage: number; // the player-turn detonate() portion
    /** Per-hit crit outcomes of THIS turn's fired damage ability, in hit order
     *  (length = the ability's hit count; [] when the cast had no damage ability,
     *  or when it is noCrit — the hit loop doesn't run for noCrit abilities).
     *  Same draws that feed critHits/roundCrit — collected, not re-drawn. */
    hitCrits: boolean[];
    /** Extra-action grants this turn fired (pre-gated). The ENGINE owns queue
     *  re-insertion + the oncePerRound/backstop bookkeeping. */
    extraActionGrants: ExtraActionGrant[];
    /** Bounty-add ids this turn's firing skill summons (pre-gated). The ENGINE re-arms them once
     *  the cast has resolved (`rearmDeadAdds`). */
    summons: string[];
    /** Per-cast attacker-side damage scalars for the positional apply path.
     *  Populated from the SAME locals that feed the aggregate `directDamage`, so feeding
     *  these + `hitCrits` through `victimHitDamage` for the bound victim's defense profile
     *  reproduces the FIRING HIT exactly. Read ONLY by the positional engine
     *  branch; non-positional callers ignore it.
     *  Present whenever a damage ability fired this cast (else undefined).
     *
     *  FIRING HIT ≠ `directDamage`. The
     *  aggregate `directDamage` is `firing hit + passiveDamage`; `multiplierPct` here is the
     *  FIRING skill's multiplier only, deliberately excluding the passive slot's. So a positional
     *  cast that re-derives its round damage from this payload alone LOSES the passive-slot
     *  instance — which is why `passiveSlotHit` below carries it separately.
     *  Anything else `directDamage` folds in but this does not must be handed over the same way. */
    positionalScalars?: AttackerDamageScalars;
    /** The PASSIVE-SLOT damage instance, for the positional apply path to land
     *  itself (Judge: "At the start of the round, this Unit deals 60% damage to all enemies
     *  with less than 50% HP").
     *
     *  WHY IT HAS TO BE HANDED OVER. `passiveDamage` is folded into the aggregate
     *  `directDamage` below, which is the whole story on a NON-positional cast: the single sink
     *  takes `directDamage` and the passive lands with it. On a POSITIONAL cast the engine
     *  suppresses that scalar credit and re-derives the round's direct damage from the
     *  per-victim apply — whose payload is `positionalScalars`, the FIRING skill's scalars only.
     *  Without this field the passive instance would be computed and then dropped on that path.
     *  Present only when the passive slot's
     *  GATED damage ability contributes damage this round; absent otherwise, so the engine's
     *  wiring is a no-op for every cast without one. */
    passiveSlotHit?: PassiveSlotHit;
    /** Ingredients for the engine's per-victim outgoing-
     *  modifier delta (Tygr/Incinerator/Lodolite-shape "+N% to enemies with <named status>"
     *  gates). `primaryCtx` is the SAME `modifierCtx` folded into `positionalScalars.
     *  outgoingDamageBuffPct` above (built against the primary/bound target's enemy-status);
     *  `modifierAbilities` is the same list folded into `dmgStats`. The engine rebuilds a
     *  per-victim ConditionContext (enemy-status fields only) from `primaryCtx`, re-folds
     *  `modifierAbilities` against it, and subtracts the primary-ctx fold to isolate the
     *  per-victim enemy-status delta (non-enemy-status modifiers cancel identically in both
     *  folds). Present ONLY when a damage ability fired this cast (mirrors positionalScalars).
     *  Absent → the engine skips the per-victim fold and keeps the single primary-ctx result;
     *  read ONLY by the positional engine branch. */
    perVictimOutgoing?: {
        modifierAbilities: Ability[];
        primaryCtx: ConditionContext;
        /** The bound target `primaryCtx` describes (absent on a no-victim turn). */
        boundTargetId?: string;
        /** See `CastNamesBeforeDamage`. */
        castNamesBeforeDamage?: CastNamesBeforeDamage;
    };
    /** The firing damage ability's scaled bonus ("an additional 25% damage for each debuff on
     *  the enemy", "if the target is a defender it instead deals 205%") and the ctx
     *  `conditionalBonusPct` was scored against. `positionalScalars` bakes that bonus in once,
     *  from the bound target; the engine re-scores it for every other footprint victim against
     *  that victim's own reading (`victimReadingCtx` in engine.ts) and applies the difference to
     *  that victim's hit. Present ONLY when a damage ability with `scaling` fired; read ONLY by
     *  the positional engine branch, for the firing hit. */
    perVictimScaling?: {
        scalingAbility: Ability;
        primaryCtx: ConditionContext;
        /** The bound target `primaryCtx` describes (absent on a no-victim turn). */
        boundTargetId?: string;
        /** See `CastNamesBeforeDamage`. */
        castNamesBeforeDamage?: CastNamesBeforeDamage;
    };
    /** This turn's SCHEDULED enemy-debuff effects AFTER the per-round landing
     *  decision, i.e. exactly the entries that LANDED (`scheduledEnemy.roundEnemyDebuffs`:
     *  recurring/always/accumulating re-rolled through `roundDebuffLanded()` / the affinity
     *  gate for `application:'apply'`, plus timed scheduled entries which were gated once at
     *  application). It is the SAME expansion of the SAME `snapshot(_, DEFAULT_ENEMY_TARGET)
     *  .activeEnemyDebuffs` list that `victimEnemyBuffs` re-reads raw — minus the resisted
     *  entries.
     *
     *  It exists because the landing/resist DRAW is memoized per turn and must not be taken
     *  twice: a second draw would consume RNG and let the reporting channel
     *  (`RoundData.activeEnemyDebuffs`) and the positional DAMAGE channel disagree about the
     *  very same debuff. The engine's `victimIncomingModifiers` therefore consumes THIS list
     *  for the scheduled channel instead of re-reading the ungated bucket. Present on every
     *  turn; the ability channel is per-victim and stays with `victimEnemyBuffs`. */
    scheduledEnemyEffects: SelectedGameBuff[];
    /** Per-victim crit resolver for the positional AoE apply path (per-victim crit).
     *  Rolls THIS attacker's crit gate at the given victim's affinity-capped rate, so a
     *  covered victim the attacker is at an affinity disadvantage against crits less often
     *  than the anchor. Uses the SAME `critGate` closure as the anchor's per-hit draws, so
     *  covered-victim draws continue the same RNG stream AFTER the anchor's per-hit draws.
     *  A covered victim whose first-sub-attack crit the cast already rolled for its DoT effects
     *  gets that same answer back at `subAttackIndex` 0, so its hit and its DoTs agree.
     *  Read ONLY by the positional engine branch; non-positional callers ignore it. */
    rollVictimCrit: (victim: CombatActor, subAttackIndex?: number) => boolean;
    /** Per-cast detonation recipe for the positional per-victim path. Present ONLY when the
     *  `positional` arg was set (the engine then detonates each footprint victim's own containers
     *  via detonateContainers). Absent for non-positional callers → no per-victim recipe. */
    positionalDetonation?: DetonationRecipe;
    /** Deferred `ability-performed` payload. Present ONLY when `deferAbilityPerformedToEngine`
     *  was set AND a damage ability fired this cast — in that case runPlayerTurn does NOT emit the
     *  aggregate `ability-performed` and the ENGINE emits it after its positional per-victim apply,
     *  overriding `didCrit`/`critHits` with the true per-victim aggregate (anyCrit / critPairs). The
     *  ANCHOR-based `didCrit`/`critHits` carried here are a defensive fallback only (if the engine
     *  somehow does not run positional apply). Absent → runPlayerTurn already emitted inline. */
    deferredAbilityPerformed?: {
        actorId: string;
        targetId: string;
        round: number;
        damage: number;
        didCrit: boolean;
        critHits: number;
        /** The slot the cast fired from — stamped onto the emitted `ability-performed`. */
        sourceSlot: 'active' | 'charged';
    };
    turnCtx: PlayerRoundCtx; // round-scoped context for the enemy's DoT tick (this actor)
}

/** Everything one player actor's turns need. Built once at engine setup — the
 *  attacker's runtime comes from the top-level inputs; walked team runtimes
 *  from TeamActorInput. The engine core keys on runtime/actor ids, never 'attacker'. */
export interface PlayerActorRuntime {
    actor: CombatActor;
    /** actor.id === focusActorId — this runtime's turns feed the RoundData row. */
    focus: boolean;
    castSkills: ShipSkills; // reactive-partitioned (engine setup)
    reactiveAbilities: ReactiveAbility[];
    timedSelfBySlot: TimedStatus[];
    timedEnemyBySlot: TimedStatus[];
    hasChargedSkill: boolean;
    // Base stats
    attack: number;
    crit: number;
    critDamage: number;
    defensePenetration: number;
    defence: number;
    hp: number;
    /** Caster heal-modifier stat (healing calc). Default 0. */
    healModifier: number;
    // Per-actor adapter-derived rates
    /** LIVE debuff-landing chance (0..1) for THIS actor against ITS OWN TURN TARGET, set at turn
     *  start by runPlayerTurn from current effective hacking-vs-that-target's-security + affinity.
     *  Undefined until the actor's first turn — callers use `?? 1` as a neutral default.
     *
     *  ⚠️ This is a CAST-path value and the REACTIVE path must not use it as a standing
     *  per-owner rate. It is a number derived from THIS turn's target, and reading it against a
     *  DIFFERENT target later is wrong in kind: an ally-targeted cast that resolves no victim at
     *  all would publish 0 and silence the owner's reactive inflicts entirely (Flamel's
     *  on-damaged Stasis). The reactive path resolves its own per-victim chance through
     *  `TriggerDrainContext.liveDebuffLandingChanceFor` and passes it in as
     *  `targetLandingChance`; this field survives only as the fallback for a caller with no REAL
     *  victim in hand.
     *
     *  WHO ACTUALLY READS IT. NONE of the cast-path closures reads it (`runPlayerTurn` replaces
     *  the status engine's landing hook every turn with its own live closure, which computes from
     *  `enemy` directly). The live readers are the reactive fallbacks in engine.ts, reached when
     *  `liveDebuffLandingChanceFor` declines to price a victim: an id absent from
     *  `allActorsById`.
     *
     *  ONLY EVER WRITTEN FROM A TURN THAT HAD A VICTIM (see the guard at the write site). A no-victim
     *  turn deliberately publishes nothing, so this field can never hold the 0 that caused the
     *  original Flamel defect. */
    liveDebuffLandingChance?: number;
    affinityDamageModifier: number;
    affinityCritCap: number;
    affinityCritPenalty: number;
    affinityDisadvantage: boolean;
    /** Raw attacker affinity. The numeric modifiers above are PRE-RESOLVED
     *  (computeAffinityModifiers) against the bound enemy and cannot be inverted, so the
     *  positional apply path — which re-resolves per VICTIM — needs the raw affinity here.
     *  Optional: absent → `'antimatter'` (neutral vs anything, modifier 0), matching the
     *  default neutral matchup; surfaced only on positionalScalars. */
    attackerAffinity?: AffinityName;
    allyChargePerRound?: number; // attacker-only manual input
    // Per-actor deterministic gates. Isolation across actors now comes from the `${actorId}:
    // ${purpose}` stream key threaded into `makeRateGate` under the keyed test
    // provider — NOT from these being separate closure instances (every gate still shares the
    // same fallback `rng()` when no key/provider is present, e.g. production).
    activeCritGate: RateGate;
    chargedCritGate: RateGate;
    debuffLandingGate: RateGate;
    extendChanceGate: RateGate;
    /** Heal crit gates (healing calc): SEPARATE from the damage crit gates so drawing a
     *  heal crit never shifts a heal-carrying ship's damage-crit schedule. */
    activeHealCritGate: RateGate;
    chargedHealCritGate: RateGate;
    landsTimedEnemyApplication: (
        application?: 'inflict' | 'apply',
        targetAffinity?: AffinityName,
        targetLandingChance?: number
    ) => boolean;
    // Lookups: attacker carries the global merged lookups; team runtimes get empty maps
    selfBuffLookup: Map<string, SelectedGameBuff[]>;
    /** Each scheduled source's own self picks, keyed by the id `sourceFired` receives for it
     *  (`'attacker'` for the focus, the team actor's id otherwise). Each list is the SAME array
     *  the status engine was given for that source, so `ActiveBuff.pickIndex` indexes it: a
     *  scheduled heal-over-time copy ticks only the pick that applied it (#671). Same
     *  attacker-only ownership as `selfBuffLookup`. */
    scheduledSelfBuffsBySource: Map<string, SelectedGameBuff[]>;
    enemyDebuffLookup: Map<string, SelectedGameBuff[]>;
}

/** Everything one player actor's turn closes over. The per-actor configuration/gates/
 *  stats live on `runtime`; the rest are round-shared engine state (status engine,
 *  enemy actor + its DoT containers, the bus, and the per-call round number /
 *  cumulative damage). chargeCount/startCharged are NOT here — they live on
 *  `runtime.actor` (CombatActor carries chargeCount + seeded charges). */
/** One opposing actor's gate readings that only the engine can derive (its roster's max-HP rule,
 *  the round's repaired set, the per-target status store). The victim half a gate reads straight
 *  off the actor (DoT containers, HP, stats, shield) is not here. */
export interface RecipientGateReading {
    enemyHp: number;
    targetRepairedThisRound: boolean;
    enemyDebuffNames: string[];
    /** Absent under `mode: 'dps'`, like the bound target's `enemyBuffCount`. */
    enemyBuffCount?: number;
    /** The actor's own role class, when its input carries one (battle mode). A cast enemy
     *  status's `enemy-type` gate reads it ahead of the fight-wide `enemyType`, which answers only
     *  when no actor role exists (the DPS calculator). */
    role?: EnemyBaseClass;
    /** Distinct non-DoT debuffs on the actor (its per-target status store). */
    statusDebuffNames: string[];
    /** How many non-DoT debuffs those are, a stackable debuff counted per stack
     *  (`ownerDebuffCount`). */
    statusDebuffCount: number;
    /** The buffs the actor itself holds. A self gain asking whether a STRUCK enemy holds a named
     *  buff ("If any target has Stealth" — Selenite) reads these rather than the side-wide
     *  `enemyBuffNames` union (owner ruling R23). */
    buffNames: string[];
}

/** Which side of a cast each `ConditionContext` field describes. A `'victim'` field answers about
 *  the enemy a clause lands on, so a per-recipient context re-points it; a `'caster'` field
 *  (the caster's own state, side-wide counts, the cast itself) reads the same for every recipient.
 *  Total over `ConditionContext`: a new field fails `tsc` until it is classified here. */
const CONDITION_CONTEXT_SUBJECT = {
    selfBuffNames: 'caster',
    selfBuffCount: 'caster',
    selfDebuffNames: 'caster',
    selfDebuffCount: 'caster',
    enemyBuffNames: 'caster',
    enemyBuffCount: 'victim',
    enemyDebuffCount: 'victim',
    enemyDebuffNames: 'victim',
    enemyType: 'victim',
    effectiveCritRate: 'caster',
    roundCrit: 'caster',
    adjacentAllyCount: 'caster',
    enemyAdjacentCount: 'victim',
    enemyDestroyedCount: 'caster',
    allyDestroyedCount: 'caster',
    allyDiedSinceOwnActive: 'caster',
    selfHpPct: 'caster',
    enemyHpPct: 'victim',
    targetHpPct: 'caster',
    isLowestSpeedAlly: 'caster',
    targetRepairedThisRound: 'victim',
    selfShielded: 'caster',
    selfShieldFull: 'caster',
    enemyShielded: 'victim',
    wasHitThisRound: 'caster',
    firstActivator: 'caster',
    isLastStanding: 'caster',
    isFrontOfRow: 'caster',
    turnsTaken: 'caster',
    stealthedEnemyCount: 'caster',
    shieldedAllyCount: 'caster',
    debuffedEnemyCount: 'caster',
    enemyDebuffHolderCounts: 'caster',
    selfCritPower: 'caster',
    targetCritPower: 'victim',
    selfSpeed: 'caster',
    targetSpeed: 'victim',
    selfCurrentHp: 'caster',
    targetCurrentHp: 'victim',
    enemiesHitThisCast: 'caster',
    buffsPurgedThisCast: 'caster',
    enemyDotCount: 'victim',
    enemyDotFamilyCounts: 'victim',
    allyTeamNames: 'caster',
    killedEnemyHadDebuff: 'caster',
} as const satisfies Record<keyof ConditionContext, 'caster' | 'victim'>;
const VICTIM_CONTEXT_KEYS = (
    Object.keys(CONDITION_CONTEXT_SUBJECT) as (keyof typeof CONDITION_CONTEXT_SUBJECT)[]
).filter((k) => CONDITION_CONTEXT_SUBJECT[k] === 'victim');

/** Condition subjects a firing-slot hacking gain's gate may read and still land before the cast's
 *  landing rolls: the at-cast state (the caster's own debuffs, the board's debuff-holder counts),
 *  known before anything in the cast resolves. */
const PRE_ROLL_GATE_SUBJECTS: ReadonlySet<ConditionSubject> = new Set<ConditionSubject>([
    'self-debuff',
    'enemy-debuff-holder-count',
]);

/** Condition subjects that ask about the enemy a cast strikes ("If the target has a shield", "If
 *  the primary target has 3 or more damage over time effects"). A self gain gated on one fires
 *  ONCE when ANY enemy the cast strikes qualifies (owner ruling R17) — see `anyStruckVictimMeets`.
 *  `stat-vs-target` is deliberately absent: its only self-gain carrier reads "If ALL damaged
 *  enemies have more speed than this Unit" (Chakara), an every-enemy quantifier — see
 *  `isEveryStruckSelfGain`. */
const ANY_STRUCK_GATE_SUBJECTS: ReadonlySet<ConditionSubject> = new Set<ConditionSubject>([
    'enemy-shield',
    'target-repaired-this-round',
    'enemy-dot-count',
    'enemy-buff',
    'enemy-debuff',
    'enemy-type',
    'enemy-hp-pct',
    'enemy-hp-missing-pct',
    'enemy-adjacent',
]);
const readsStruckEnemy = (conditions: Ability['conditions']): boolean =>
    conditions.some(
        (c) =>
            ANY_STRUCK_GATE_SUBJECTS.has(c.subject) ||
            (c.subject === 'hp-threshold' && c.hpSubject !== undefined && c.hpSubject !== 'self')
    );
/** A gate that counts an enemy's debuffs or DoT effects without naming one ("If an enemy has 3 or
 *  more debuffs", "3 or more damage over time effects") — what a cast's own earlier-written
 *  landings add to (owner ruling R29). A named DoT-family count (Belladonna's "3 or more Acidic
 *  Decay") is read by `castConversionOverlay` instead (R76). */
const readsCastCount = (conditions: Ability['conditions']): boolean =>
    conditions.some(
        (c) =>
            (c.subject === 'enemy-debuff' || c.subject === 'enemy-dot-count') &&
            c.buffName === undefined
    );
/** The named DoT families a gate counts ("3 or more Acidic Decay") — what a cast's own
 *  earlier-written DoT adds to once converted as it lands (owner ruling R76). */
const castCountedFamilies = (conditions: Ability['conditions']): string[] =>
    conditions.flatMap((c) =>
        c.subject === 'enemy-dot-count' && c.buffName !== undefined ? [c.buffName] : []
    );
/** The payload kinds a firing slot's self gain takes besides a timed buff (which the timed-self
 *  loop gates): a shield, a repair, a cleanse, charges, an extra action, a self control (Taunt).
 *  A damage-shaping `modifier` aimed at self is not a gain — its enemy gate is per victim. */
const SELF_GAIN_TYPES: ReadonlySet<Ability['config']['type']> = new Set<Ability['config']['type']>([
    'shield',
    'heal',
    'cleanse',
    'charge',
    'extra-action',
    'control',
]);
/** A firing-slot self gain whose gate asks about the struck enemy (R17). */
const isAnyStruckSelfGain = (ability: Ability): boolean =>
    ability.target === 'self' &&
    ability.trigger === 'on-cast' &&
    SELF_GAIN_TYPES.has(ability.config.type) &&
    readsStruckEnemy(gateConditions(ability));
/** A firing-slot self gain gated on comparing the owner against the struck enemy
 *  (`stat-vs-target`): it needs EVERY enemy the cast strikes to pass — "If all damaged enemies have
 *  more speed than this Unit, it adds 1 charge" (Chakara, owner ruling R24). With one struck
 *  enemy, that enemy decides. */
const isEveryStruckSelfGain = (ability: Ability): boolean =>
    ability.target === 'self' &&
    ability.trigger === 'on-cast' &&
    SELF_GAIN_TYPES.has(ability.config.type) &&
    gateConditions(ability).some((c) => c.subject === 'stat-vs-target');

/** `casterCtx` with every victim field taken from `victimCtx` — present there → copied, absent
 *  there → absent here (absence is a meaningful answer for several fields). */
function withVictimHalf(
    casterCtx: ConditionContext,
    victimCtx: ConditionContext
): ConditionContext {
    const out: Record<string, unknown> = { ...casterCtx };
    for (const k of VICTIM_CONTEXT_KEYS) {
        if (k in victimCtx) out[k] = victimCtx[k];
        else delete out[k];
    }
    return out as unknown as ConditionContext;
}

export interface PlayerTurnArgs {
    runtime: PlayerActorRuntime;
    /** ABSENT means there is no victim this turn — an ally-targeted cast resolved nobody
     *  on the opposing side. Before this rung the engine passed the dummy `enemy` ghost here, whose
     *  `shieldPool`/`currentHp`/`stats` were then read as if they described a real opponent (plan
     *  §A.4-A.5). Absent is NOT "a neutral enemy": every read below answers "there is no enemy". */
    enemy?: CombatActor;
    statusEngine: StatusEngine;
    /** The engine's GLOBAL scheduled-buff expansion table (buffName → effects), for live stat
     *  reads of ANY actor. The runtime's own `selfBuffLookup` is empty for team and enemy
     *  runtimes, so it cannot expand another actor's scheduled buffs. Absent → the runtime's
     *  lookup (direct `runPlayerTurn` fixtures). */
    globalSelfBuffLookup?: Map<string, SelectedGameBuff[]>;
    // DoT containers (live on the enemy actor; passed through for clarity). Absent on a
    // no-victim turn — a DoT applied to nobody lands nowhere.
    corrosionEntries?: ActiveDoTStack[];
    infernoEntries?: ActiveDoTStack[];
    /** Generic (absolute per-tick) DoT entries. */
    genericDoTEntries?: ActiveDoTStack[];
    pendingBombs?: PendingBomb[];
    pendingAccumulators?: PendingAccumulator[];
    /** Absent on a no-victim turn (no victim ⇒ no defence to pierce). A standalone caller's flat
     *  defence for the bound target; the engine passes `victimDefenseProfile` instead, and that
     *  wins when both are present. */
    enemyDefense?: number;
    /** The bound target's LIVE defensive profile — the engine's `victimDefenseProfileOf`, the
     *  same read the positional apply mitigates each hit with (its defence AND its incoming
     *  channel) — so the turn's own damage figures
     *  (`directDamage`, `secondaryDamage`, `conditionalDamage`, the deferred `ability-performed`
     *  basis) agree with what lands on the bound target (#657). Called at the damage assembly with
     *  this turn's gated scheduled enemy effects, after the cast's pre-damage clauses landed.
     *  Absent on a no-victim turn and for standalone callers. */
    victimDefenseProfile?: (scheduledEnemyEffects: SelectedGameBuff[]) => VictimDefenseProfile;
    /** Absent on a no-victim turn. The `enemyHpPct` derivation below answers
     *  `undefined` when this is absent — the honest "no reading" answer, never a fabricated
     *  100. */
    enemyHp?: number;
    enemyType?: EnemyBaseClass;
    /** The bound target's own `RecipientGateReading` — the same derivation every other
     *  recipient's comes from. Absent on a no-victim turn and for standalone callers. */
    targetGateReading?: RecipientGateReading;
    // Required: the engine always passes its internal bus (wrapping the optional
    // external tap), so the player turn emits unconditionally.
    bus: CombatEventBus;
    // Per-call round state.
    round: number;
    /** Grant `amount` charges to EVERY player actor. Supplied by
     *  the engine, which loops all player actors (incl. this caster) bumping
     *  min(charges + amount, chargeCount) and skipping chargeCount 0 (no charge skill → no
     *  banking). Called from the CASTER's active-round charge step (mirrors own gains). Optional
     *  so statusEngine/standalone callers without a team need not supply it — when absent the
     *  caster's own gains still apply (a self-only run never has ally-targeted charge abilities).
     *  The optional `emitBus` overrides the captured outer bus for the `charge-changed` emission;
     *  the on-turn (cast-path) caller never supplies it, so on-turn charge changes stay unstamped. */
    grantAllyCharges?: (
        amount: number,
        opts?: { recipientIds?: string[]; emitBus?: CombatEventBus }
    ) => void;
    /** Remove `amount` charges from ONE opposing actor by id (floored at 0; chargeLossImmune and
     *  chargeCount-0 actors skipped). Supplied by the engine; the cast's enemy charge removal calls it
     *  once per struck enemy. Optional so standalone callers without an opposing roster need not
     *  supply it — when absent enemy-target removal is a no-op. The optional `applierAffinity`
     *  enforces the Charge Manipulation affinity gate (skip targets with affinity advantage over
     *  the applier); omit it to disable the gate. The optional `emitBus` is unused on the on-turn
     *  cast path (charge changes here are NOT reactions). */
    removeChargesFrom?: (
        targetId: string,
        amount: number | 'all',
        applierAffinity?: AffinityName,
        emitBus?: CombatEventBus
    ) => void;
    /** The shared heal/shield/cleanse runtime. The engine anchors `healTarget` in EVERY mode, so
     *  it supplies this on DPS turns too and the heal block runs there — what a DPS run omits is
     *  the healing REPORT (`healReportActive`, #415). Still optional because
     *  standalone callers (tests) may leave it unset. */
    healing?: HealingRuntimeCtx;
    /** Event-only heal/cleanse emission:
     *  when true (the enemy walk), the heal block EMITS `heal-performed`/`cleanse-performed`
     *  carrying THIS actor's id and restores each heal recipient's OWN currentHp via the
     *  per-victim pool — but credits NO player healing bucket and never mutates the player
     *  heal-target (the shared player `healing` ctx never sees an enemy-id BUCKET credit).
     *  Shields/cleanse still mutate nothing on this path. Scopes emission to the CAST skill
     *  (gatedSkill) only, never the passive. Defaults falsy (player/team turns credit and
     *  mutate). */
    healEventOnly?: boolean;
    /** Acting actor's live HP% (0..100) for self-HP-threshold gates. Defaults to 100 so
     *  callers that do not supply it (e.g. standalone tests, un-updated call sites) behave
     *  as if the actor is at full HP — the gate never fires. */
    selfHpPct?: number;
    /** Heal target's live HP% (0..100) at THIS acting actor's turn start (pre-this-cast-heal),
     *  for `hpSubject:'target'` condition gates, evaluated once at cast time (a gate asked of
     *  EACH recipient rides `recipientFilter` instead). Defaults to 100 so un-updated callers behave as if the
     *  target is full HP → a "below N" gate fails. The engine threads `healTargetHpPctNow()`
     *  unconditionally (`engine.ts`, the per-actor turn-args block), so a DPS turn reads the
     *  focus's REAL live HP and the gate can open (#415); only callers that supply nothing still
     *  see the 100 default. The twin of the `hpSubject:'target'` doc in `types/abilities.ts`.
     *  Threaded into the round contexts (postDebuffGateCtx gates the per-slot timed application). */
    targetHpPct?: number;
    /** The acting attacker's STRUCK target was repaired (HP-healed) this round. Default
     *  false. Threaded into the round contexts to gate target-repaired-this-round conditions. */
    targetRepairedThisRound?: boolean;
    /** The acting unit was directly hit earlier this round (the engine's per-round hit set).
     *  Default false. Threaded into the round contexts for `hit-this-round` gates. */
    wasHitThisRound?: boolean;
    /** Enemy-side debuff target key. Passed as the `enemyTargetId` arg to the
     *  enemy-side statusEngine calls (applyTimedAbilityStatus / timedAbilityStatuses /
     *  activeAbilityStatuses). When UNDEFINED the statusEngine resolves to DEFAULT_ENEMY_TARGET.
     *  The real tank id is supplied only by the enemy-dispatch
     *  branch; all player-side call sites in engine.ts leave this unset. */
    targetId?: string;
    /** Active buff names on the OPPOSING side for this actor's `enemy-buff` condition
     *  gates. For a player actor this is the UNION of the enemy attacker(s)' self-buff names;
     *  for the enemy-dispatch walk it is symmetric (the player team's buffs). NAMES ONLY — these
     *  feed condition gates, never effect folding (no double-fold). Defaults to [] (the
     *  DPS assumption). Sourced by the engine via triggers.selfBuffNamesForOwners. */
    enemyBuffNames?: string[];
    /** Distinct buffs on THIS cast's bound target (`targetId`), read before the cast. NO default:
     *  absent — no bound target, or a `mode: 'dps'` run — keeps bare `enemy-buff` conditions on
     *  their manual/union fallback. See ConditionContext.enemyBuffCount. */
    enemyBuffCount?: number;
    /** Living opposing units carrying a debuff, read before the cast. NO default: absent keeps
     *  the `debuffed-enemy-count` fallback. See ConditionContext.debuffedEnemyCount. */
    debuffedEnemyCount?: number;
    /** Living opposing units holding each named debuff, read before the cast. See
     *  ConditionContext.enemyDebuffHolderCounts. */
    enemyDebuffHolderCounts?: Readonly<Record<string, number>>;
    /** Count (not union) of living opposing actors currently holding
     *  the Stealth self-buff, for this actor's `enemy-stealth-count` scaling condition
     *  (Selenite's "10% more direct damage for every enemy with Stealth"). Same per-turn
     *  cadence/sourcing as `enemyBuffNames` above (triggers.countOwnersWithSelfBuff). Defaults
     *  to 0 for any caller that does not supply it. In DPS mode the 0 holds because the
     *  synthesized DPS stand-in carries no Stealth — nobody to count STEALTHED, not nobody to
     *  count (every DPS run carries a real enemy; `normalizeCombatRoster` throws on a
     *  roster-less input). */
    stealthedEnemyCount?: number;
    /** Count of living OWN-SIDE actors holding a shield pool, THIS ACTOR INCLUDED, for its
     *  `ally-shield-count` scaling condition (Zenith's "8% more direct damage for each ally with
     *  a shield"). Sourced by the engine from the live `shieldPool` of its own side's roster.
     *  Defaults to 0 for any caller that does not supply it — but unlike `stealthedEnemyCount`
     *  above, that 0 is NOT a faithful DPS answer, so the engine supplies a real count in every
     *  mode: a DPS-mode focus holds a real pool the moment its own kit grants one. */
    shieldedAllyCount?: number;
    /** The caster's standing passive "+N% defense" (engine.ts `standingDefencePctOf`), read by an
     *  "N% of the applying unit's Defense" grant (`applierDefenceOf`). Absent reads as 0. */
    standingDefencePct?: number;
    /** Receives the cast's DoT and Bomb figures once they are folded, before any hit lands, so a
     *  reaction to this cast (one drained between the hits of a multi-hit attack included)
     *  inflicts with them (engine.ts `inflictionStatsFor`). */
    publishCastInfliction?: (stats: InflictionStats) => void;
    /** NAMES on the opposing (primary) target for this actor's
     *  name-specific `enemy-debuff` condition gates (Tygr's "to enemies with Stasis or
     *  Disable", Incinerator's "to enemies afflicted with Inferno"). SENTINEL: `undefined`
     *  (the default — simply omit this key) means the caller has NOT opted in, so the round
     *  contexts fall back to the legacy name-agnostic `enemyDebuffCount` path — this is the
     *  DPS-parity invariant; the DPS simulator never supplies this. Only the live combat
     *  engine's real/positional target resolution opts in (engine.ts `buildTurnArgs`, gated
     *  by the same targetId guard immediately below). */
    enemyDebuffNames?: string[];
    /** Active debuff names on THIS actor for its `self-debuff` condition gates. For a
     *  player heal target these are the enemy-applied debuffs in its per-target store (keyed by
     *  its own id). NAMES ONLY — never folded. Defaults to [] (the DPS assumption).
     *  Sourced by the engine via triggers.ownerDebuffNamesFor. */
    selfDebuffNames?: string[];
    /** How many debuffs THIS actor carries, its DoT stacks included (`actorDebuffCount`) — the
     *  count a `self-debuff` gate without a name reads. Absent (DPS/standalone callers) → the
     *  count of `selfDebuffNames`. */
    selfDebuffCount?: number;
    /**
     * The firing skill's footprint victim ids, supplied by the engine in
     * positional mode. The on-cast purge fans an 'enemy' or 'all-enemies' purge over these
     * instead of the single `targetId`. Absent for non-positional callers → single-anchor.
     */
    aoeVictimIds?: string[];
    /** Living opposing actors keyed by id — per-victim debuff landing/application in
     *  positional mode. Supplied from the side's opposing roster. Absent → anchor-only path. */
    opposingVictimById?: Map<string, CombatActor>;
    /** Every LIVING opposing actor's id, read at call time — the recipients of a board-wide clause
     *  (`Ability.boardWide`) in place of `aoeVictimIds`. Supplied with `opposingVictimById`. */
    aliveOpposingIds?: () => string[];
    /** The ids of the living opposing actors this caster could target (`targetableEnemies`,
     *  positionalBinding.ts), read at call time — the recipients of a board-wide clause narrowed
     *  by `Ability.targetableOnly`. Supplied with `aliveOpposingIds`. */
    targetableOpposingIds?: () => string[];
    /** Every living opposing actor's engine-derived gate readings, keyed by id, read before the
     *  cast together with the bound target's own (`enemyHp`, `targetRepairedThisRound`,
     *  `enemyDebuffNames`, `enemyBuffCount` come from the same derivation). Positional runs only;
     *  `recipientGateCtx` reads it to ask a cast debuff's gate of each recipient. */
    recipientGateReadings?: ReadonlyMap<string, RecipientGateReading>;
    /** Positional mode (per-victim detonation): when true, runPlayerTurn does NOT detonate the
     *  anchor enemy's containers (no consume, no credit, no bomb-detonated emit) and instead
     *  returns a `positionalDetonation` recipe for the engine to apply per footprint victim.
     *  detonationDamage is 0 in this mode. Absent/false → anchor detonation. */
    positional?: boolean;
    /** The bound target's bucketed incoming reductions (`IncomingReductionParts`) for a non-crit
     *  hit and for a crit hit (which adds crit-conditional entries such as Iridium/Hardened and
     *  the victim's squad-leader crit term). Composed by `composeIncomingFactor`. Default: none;
     *  the crit set defaults to the non-crit one. */
    incomingReductionNonCrit?: IncomingReductionParts;
    incomingReductionCrit?: IncomingReductionParts;
    /** The attacker's squad-leader crit penalty, percent, positive = its crits deal less. Applied
     *  to the crit fraction only, outside the cap. Default 0. */
    attackerCritPenaltyPct?: number;
    /** The bound target's live effective attack (for Giant Slayer's higher-attack gate).
     *  Absent → targetHigherAttack false → Giant Slayer inert. */
    targetEffectiveAttack?: number;
    /** Engine-supplied deterministic proc gate for outgoing-amplification procs, keyed by
     *  ability id under this actor. Absent → no amplification rolled. */
    rollOutgoingProc?: (abilityId: string, chance: number) => boolean;
    /** Per-victim crit signal. When true AND a damage ability fires this cast, runPlayerTurn
     *  does NOT emit the aggregate `ability-performed` event itself — instead it returns
     *  `deferredAbilityPerformed` for the engine to emit AFTER its positional per-victim apply, with
     *  the true per-victim crit signal (didCrit = anyCrit OR, critHits = critPairs). The engine sets
     *  this ONLY on the positional-apply branch (its `positional` gate is `... && positionalScalars
     *  != null`, i.e. exactly `hasDamageAbility` — so the suppression condition here matches EXACTLY
     *  which turns the engine will resolve positionally). Absent/false, OR set on a cast with no
     *  damage ability → runPlayerTurn emits inline instead. That inline emit is itself ONE event
     *  per SUB-ATTACK, each carrying `directDamage / N` and its own `subAttackIndex` — the SAME
     *  cardinality the engine's deferred path emits. Only at hits === 1 is it a single event
     *  carrying the undivided damage.
     *  See the block comment at the emit loop for the cardinality/damage-split derivation. */
    deferAbilityPerformedToEngine?: boolean;
    /** Active-skill parsed pattern (support footprint for on-cast grants/heals/shields/buffs). */
    activePattern?: ParsedPattern;
    /** Charged-skill parsed pattern when it differs from active; falls back to activePattern. */
    chargedPattern?: ParsedPattern;
    /** Living same-side roster for support footprint resolution (positional mode). */
    sameSideLiving?: CombatActor[];
    /** False for a destroyed ship (`destroyedRound` set). Narrows every cast-path ally grant to
     *  living recipients. Absent → nobody is treated as destroyed. */
    isActorAlive?: (actorId: string) => boolean;
    /** Pre-fight combat-modifier baseline for THIS acting actor.
     *  attackPct/outgoingHeal/incomingHeal fold additively into the `extras` totals right after
     *  resolveSelfBuffTotals, flowing through effectiveDamageStatsOf into every existing
     *  damage/heal consumer (incl. turnCtx + positionalScalars) — attack % adds with the attack
     *  buffs (R200). outgoingDamage is its own direct-hit factor outside the Out. Damage buff
     *  sum (R199): see `outgoingSeparateFactor`. outgoingCritDamage is NOT folded here — "outgoing
     *  crit damage" is a crit-conditional DAMAGE modifier (not the Crit Power stat), consumed at
     *  the engine's crit-family damage sites. Absent → no pre-fight baseline is folded. */
    preFight?: PreFightCombatModifiers;

    /** #389/#396: the named families THIS acting actor carries in its own per-victim ENEMY store
     *  (`triggers.ts`'s `victimOwnEnemyFamilies`), strongest instance per family, over
     *  `TURN_SHADOW_CHANNELS` — the two outgoing-damage channels (`Attack Down`,
     *  `Out. Damage Down`) and the two heal channels (`Inc. Repair Down`, `Out. Repair Down`).
     *
     *  A FAMILY MAP rather than summed percentages, because the owner ruling is "highest tier wins"
     *  ACROSS the self/enemy boundary: the fold below must compare each applied family against this
     *  actor's OWN instance of the same family and keep the stronger, which a pre-summed scalar
     *  makes impossible.
     *
     *  All four channels fold at the LATE fold, NOT at the early `preFight` site (#367/#396): the
     *  early site cannot do the comparison, because the self side needs `abilitySelfEffects`,
     *  which is not resolved until much later in the turn. Nothing between the two sites reads
     *  `incomingHealBuff` or `outgoingHealBuff`, which is what makes the late fold safe. */
    enemyAppliedFamilies?: FamilyMap;
    /** Re-reads THIS acting actor's own debuff state — the live values of `selfDebuffNames`,
     *  `selfDebuffCount` and `enemyAppliedFamilies`, which the turn args otherwise carry as of the
     *  start of the turn. Called only after a self-cleanse written ahead of the cast's damage
     *  removed something (see `isRemovalBeforeDamage`), so the hit no longer sees the cleansed
     *  debuffs. Absent → the start-of-turn values stand. */
    rereadOwnDebuffs?: () => {
        selfDebuffNames: string[];
        selfDebuffCount: number;
        enemyAppliedFamilies?: FamilyMap;
    };
    /** The opposing actor with the most buffs (Rhodium's `mostBuffsAmong`), resolved
     *  fresh per turn from THIS actor's opposing roster. Feeds an ON-CAST purge ability whose
     *  `target` is `'enemy-most-buffs'` (Lodolite's charged skill) — the reactive counterpart
     *  (end-of-round/on-attacked triggers, e.g. Rhodium) resolves this itself via
     *  triggers.ts's `ctx.enemyWithMostBuffs`, which this on-cast path never reaches. Undefined
     *  when no living opposing actor carries a buff, or for non-positional/DPS callers that never
     *  supply it — the purge loop then falls back to the anchor `targetId`. */
    enemyMostBuffsId?: string;
    /** Buff steal: living adjacent allies of THIS acting actor, resolved fresh per turn
     *  from its own side's roster (engine.ts's buildTurnArgs: `bySide(a.side).adjacentAllyIdsFor
     *  (a.id)` — team-symmetric for free, same helper 'adjacent-allies' targets use elsewhere).
     *  Consumed ONLY by a `buff-steal` ability whose config carries `grantAdjacentAllies` — the
     *  stolen buff is additionally granted to every id here (alongside the caster itself).
     *  Absent/[] → the grant is caster-only (every ship without that flag, and every
     *  non-positional/DPS caller that never supplies it). */
    adjacentAllyIds?: string[];
    /** Resolves the board-neighbours of an ENEMY-side anchor id (the
     *  resolved `targetId`, not the caster) — feeds the `adjacent-enemies` /
     *  `target-and-adjacent-enemies` debuff recipientIds fan-out below. Supplied by
     *  engine.ts's `buildTurnArgs` (team-symmetric via `bySide`/`isEnemySide`, same pattern as
     *  `adjacentAllyIds` above). Absent → both scopes degrade to their DPS/non-positional
     *  fallback (see the recipientIds computation). */
    adjacentEnemyIdsFor?: (anchorId: string) => string[];
    /** Draws, at the landing, the DoT-conversion rolls (Belladonna) the `stacks` stacks of this
     *  caster's `dotType` DoT landing on `victimId` set off — one per stack — and returns, per
     *  converter, the family it converts into and how many stacks convert (owner ruling R76).
     *  Read only by a same-cast count gate on a named DoT family (`castLandingsOverlay`). Absent
     *  (unit fixtures) → no conversion is counted. */
    decideSameCastConversions?: (
        victimId: string,
        dotType: DoTType,
        stacks: number
    ) => { family: string; converted: number }[];
    /** Owner ruling R149 (engine.ts `decideBlockDebuffAtLanding`): draws, as a debuff lands on
     *  `wearerId`, its Firewall procs, and returns them for that landing's `debuff-applied`
     *  (`preDecidedProcs`). Absent (unit fixtures) → Firewall rolls at the drain. */
    decideBlockDebuffAtLanding?: (wearerId: string) => Record<string, boolean> | undefined;
    /** Whether `wearerId` has a Firewall proc drawn at a landing whose Block Debuff has not
     *  resolved yet — a debuff landing on it now is blocked, exactly as by a held Block Debuff. */
    blockDebuffPendingFor?: (wearerId: string) => boolean;
    /** True when this run can MEASURE the live adjacency / kill counts below — false under
     *  `mode: 'dps'`, where the board and the opposing roster are synthetic and a live reading
     *  would be a permanent structural 0 rather than an observation. False (or absent) withholds
     *  these live counts from the round contexts, which is what routes their conditions back to the
     *  user's manual `manualCount ?? 1`. Set by engine.ts's `liveCountsMeasurable`. */
    liveCountsMeasurable?: boolean;
    /** Opposing actors destroyed SO FAR THIS BATTLE, regardless of who landed the kill (owner
     *  ruling 2026-08-30) — the live source for Judge's R2 "20% more direct damage for each
     *  destroyed enemy, up to max of 100%". Supplied by engine.ts's `buildTurnArgs` off
     *  `tb.opposingRoster` (already side-relative, so team-symmetric for free). ABSENT — not 0 —
     *  for non-positional/DPS callers with no opposing roster to tally; the condition then keeps
     *  its manual `manualCount ?? 1` fallback. See ConditionContext's doc on the field. */
    enemyDestroyedCount?: number;
    /** Own-side actors destroyed SO FAR THIS BATTLE, the acting unit excluded — the live source
     *  for General Colosso's "Outgoing damage increases by 15% for each dead ally ship" (#519),
     *  the same-side mirror of `enemyDestroyedCount` with the same ABSENT-not-0 contract. */
    allyDestroyedCount?: number;
    /** Resolves the SOURCE of a top-up buff-steal (Meatshield's charged Protection clause) — the
     *  LIVE opposing actor holding at least one stack of `buffName` that ranks first by board
     *  position (`positionTurnRank`; read its doc for the ordering). Supplied by engine.ts's
     *  `buildTurnArgs`, closing over the same side-relative `tb.opposingRoster` every other
     *  selector here uses, so it is team-symmetric for free.
     *
     *  Owner ruling 2026-09-02: the source is "the first enemy with Protection, following the
     *  regular targeting rule". The caller reads that as: prefer the cast's OWN resolved target
     *  when it holds the status (that IS the regular targeting rule), and only otherwise fall to
     *  this scan. Ruling 2026-09-04 settled what "first" means when several enemies hold it —
     *  board position, the same tiebreak the speed order uses, and the whole deficit comes from
     *  that one ship rather than being split. Absent (DPS/non-positional, no opposing roster) →
     *  the clause is confined to the resolved target, which is the same nothing it got before.
     *  NOT memoized, for the reason the sibling selectors are not: an earlier clause in the same
     *  cast can change who holds what. */
    buffHolderIdByPosition?: (buffName: string) => string | undefined;
    /** #403: resolves one of the three enemy SELECTOR kinds to a live opposing actor id, for a
     *  debuff clause whose ability `target` is 'enemy-most-buffs' / 'enemy-highest-attack' /
     *  'enemy-highest-speed'. Supplied by engine.ts's `buildTurnArgs` (team-symmetric — it closes
     *  over `tb.opposingRoster`, which is already side-relative, so a player caster and an enemy
     *  caster get the same rule against their own opposing board).
     *
     *  Called at CLAUSE time, never pre-resolved, and deliberately NOT memoized — the reactive ctx
     *  wraps `mostBuffsAmong` in `onceByOwner` (engine.ts) because a purge co-occurs with its
     *  drain, but the cast path has the opposite requirement: by the intra-cast clause-order rule a
     *  purge clause written EARLIER IN THE SAME CAST must be visible to a later debuff clause,
     *  which a memo would hide.
     *
     *  Absent → an unresolved selector degrades exactly like the recipient tail: positional
     *  inflicts nobody, non-positional keeps the turn's bound victim. #403 review Finding 6: that
     *  `[undefined]` sink is exercised by test files that call `runPlayerTurn` directly with no
     *  delegate — in PRODUCTION all three calculators (`dpsSimulator.ts`, `battleSimulator.ts`,
     *  `healingEngineAdapter.ts`) enter through `runCombat`, where `buildTurnArgs` supplies this
     *  delegate UNCONDITIONALLY, so the sink is unreachable there. DPS output being unchanged is
     *  therefore corpus-unreachability of a selector-typed clause on a DPS-mode kit, not delegate
     *  absence — do not lean on "every non-positional/DPS caller supplies none" as a production
     *  fact. */
    selectorEnemyIdFor?: (kind: EnemySelectorKind) => string | undefined;
    /** `all-allies`-targeted passive `modifier` abilities
     *  gathered from THIS actor's living same-side allies (source excluded — see
     *  engine.ts's `buildTurnArgs`). Merged into `modifierAbilities` below alongside the
     *  actor's own firing + passive abilities, so a team aura (Lodolite's "+15% to enemies
     *  with Concentrate Fire", Panguan's "+40% to Stealthed allies") folds into the
     *  RECIPIENT's own dmgStats fold AND `perVictimOutgoing`, evaluated against the
     *  recipient's OWN ctx (self-buff/enemy-status gates resolve from the recipient's
     *  perspective, not the source's). Defaults to `[]` — with it absent/empty, no ship's
     *  all-allies modifier reaches teammates. */
    allyModifierAbilities?: Ability[];
    /** Per-SOURCE breakdown of `all-allies` `dotDamage`-channel
     *  modifier abilities, needed IN ADDITION TO `allyModifierAbilities` (which flattens
     *  every source into one list and so loses provenance). Wildfire's refit-3 aura is the
     *  one shape (today) where an all-allies modifier's bonus must scale by the SOURCE's
     *  own live stat (`self-crit-power`) rather than the recipient's — the locked game rule
     *  for "all allies deal…for every 10% crit power THIS UNIT has" (THIS UNIT = the aura's
     *  caster, not the ally dealing the tick). Each entry is one living same-side ally
     *  (excluding this actor): `abilities` is that ally's full all-allies MODIFIER list
     *  (re-partitioned below via `partitionDotDamageAbilities` to extract just the
     *  name-gated `dotDamage` ones — everything else already folds correctly via the
     *  recipient's own ctx through `allyModifierAbilities`, unaffected by this field);
     *  `sourceCritPower` is that ally's OWN live crit power (base + scheduled/timed self-
     *  buffs — the same "layers 1+2+3" shape `modifierCtx.selfCritPower` uses for the
     *  acting actor, computed via `effectiveStatsOf` since the source may not be acting
     *  this round — see engine.ts's `buildTurnArgs`). Defaults to `[]`, which contributes no
     *  source-scaled entry. */
    allyDotDamageAuraSources?: {
        sourceId: string;
        sourceCritPower: number;
        abilities: Ability[];
    }[];
    /** Routes a FORCED bomb detonation — `reduceEnemyBombs`/
     *  `reduceBombsOnVictim` driving an existing PendingBomb's countdown to <=0 (Lingshe) — through
     *  the engine's real per-victim `applyVictimDamage` sink, so it behaves EXACTLY like a natural
     *  countdown-0 burst: Barrier full-damage-immunity, the Cheat-Death intercept, `destroyedRound`/
     *  `ship-destroyed` emission (no zombie unit), incoming-block/Lifeline, and the round's
     *  detonation tally (roundPerTargetDamage + perActorDetonation, credited to the bomb's ORIGINAL
     *  `sourceId`) all apply. Supplied by the engine (`buildTurnArgs`), side-resolved (enemySink for
     *  a player caster, playerSink for an enemy caster) — mirrors `applyPerVictimDetonation`'s sink
     *  selection. Absent (standalone/unit-test callers with no engine scope) falls back to a bare
     *  shield-then-HP debit with NO Barrier/Cheat-Death/destroyed handling — `reduceEnemyBombs` is
     *  itself inert without a resolved `targetId`, which only a positional/engine-scoped caller ever
     *  supplies in production, so the fallback is exercised only by tests that hand-build args. */
    forceDetonateBomb?: (
        victim: CombatActor,
        sourceId: string,
        damage: number,
        bomb: boolean
    ) => void;
    /** #363 (Fuying): actor id → faction, for the recipient FACTION intersection applied to a
     *  `factionFilter`'d ally scope ("grants Tianchen allies Stealth"). Supplied by engine.ts's
     *  `buildTurnArgs` from the side-agnostic `factionByActorId` map, so an ENEMY-side caster
     *  narrows to its OWN side's matching allies with no mirrored branch. Returns `undefined` for
     *  an actor whose faction the caller never supplied — an unknown faction NEVER matches a
     *  filter (conservative, mirroring `roleOf`/`matchesRoleCategory`). Absent entirely
     *  (standalone/unit-test callers, single-ship DPS) → no faction narrowing at all. */
    factionOf?: (id: string) => FactionName | undefined;
}

// ---------------------------------------------------------------------------
// Module-private helpers used EXCLUSIVELY by the player turn.
// ---------------------------------------------------------------------------

// expandBuffs/expandEnemyDebuffs moved to buffTotals.ts (re-exported from lines 41-50 above).

// The status engine's active scheduled self-buff list, expanded back into its SelectedGameBuff
// effects (accumulating stack override included). The turn loop reduces it with
// `strongestPerFamily`; every scheduled self channel, including defence-penetration / DoT-damage /
// detonation-damage, then reaches the final fold through `selfNamedBuffs`.
function expandScheduledSelfBuffs(args: {
    activeSelfBuffs: ActiveBuff[];
    selfBuffLookup: Map<string, SelectedGameBuff[]>;
}): SelectedGameBuff[] {
    return args.activeSelfBuffs.flatMap((ab) =>
        // Accumulating buff: override static stacks with per-round count; skip when 0
        expandBuffEntry(ab, args.selfBuffLookup.get(ab.buffName) ?? [])
    );
}

// Per-round totals of the reduced scheduled list. They seed only the crit gate estimates that run
// before the ability statuses resolve; the final fold is `effectiveDamageStatsOf`'s.
function resolveSelfBuffTotals(
    scheduledSelfBuffs: SelectedGameBuff[]
): ReturnType<typeof calculateBuffTotals> {
    return calculateBuffTotals(toSimBuffs(scheduledSelfBuffs));
}

// Per-round RECURRING/always enemy-debuff expansion with landing logic.
// TIMED enemy applications are gated ONCE at application time (the status-engine hook
// and the ability loop below), so they are NOT re-rolled here — only the recurring/aura
// subset is, mirroring their conceptual per-round re-application. 'apply' (affinity-based)
// debuffs land unless the attacker is at an affinity disadvantage; everything else draws
// the hacking-vs-security landing roll. The roll is a LAZY getter (`roundDebuffLanded`)
// so the single per-round gate draw is taken only when a non-'apply' recurring debuff is
// present (and is memoized across all round consumers — recurring fold, DoT landing, and
// the POSITIONAL DAMAGE read, which consumes this function's
// `roundEnemyDebuffs` via `PlayerTurnResult.scheduledEnemyEffects` rather than re-reading
// the ungated `__enemy__` bucket. One draw, one decision, both channels).
// NOTE: no `debuff-applied` is emitted here — recurring/aura per-round re-applications are
// NOT discrete inflictions; only `debuff-resisted` fires on miss.
function resolveEnemyDebuffs(args: {
    activeEnemyDebuffs: ActiveBuff[];
    enemyDebuffLookup: Map<string, SelectedGameBuff[]>;
    affinityDisadvantage: boolean;
    roundDebuffLanded: () => boolean;
    /** #413: `viaLandingRoll` is decided HERE, where the arm is chosen — an `apply` entry resolves
     *  on affinity alone and draws nothing, everything else consults `roundDebuffLanded`, which is
     *  the round's single memoized hacking-vs-security draw. */
    emitResisted: (buffName: string, viaLandingRoll: boolean) => void;
}): {
    roundEnemyDebuffs: SelectedGameBuff[];
    landedEnemyDebuffs: ActiveBuff[];
    resistedEnemyDebuffs: ActiveBuff[];
} {
    const landedEnemyDebuffs: ActiveBuff[] = [];
    const resistedEnemyDebuffs: ActiveBuff[] = [];
    const roundEnemyDebuffs = args.activeEnemyDebuffs.flatMap((ab) => {
        const bufs = args.enemyDebuffLookup.get(ab.buffName) ?? [];
        // 'apply' = affinity-based: guaranteed unless the attacker is at an affinity
        // disadvantage. 'inflict' (and unmarked) = hacking-based: gated by the
        // hacking-vs-security landing roll. NOTE: application type is derived from
        // the lookup because ActiveBuff does not carry it — if ActiveBuff ever gains
        // an `application` field (e.g. team-sourced debuffs), prefer reading it there.
        const isApply = bufs.some((b) => b.application === 'apply');
        const lands = isApply ? !args.affinityDisadvantage : args.roundDebuffLanded();
        if (!lands) {
            resistedEnemyDebuffs.push(ab);
            args.emitResisted(ab.buffName, !isApply);
            return [];
        }
        landedEnemyDebuffs.push(ab);
        return expandBuffEntry(ab, bufs);
    });
    return { roundEnemyDebuffs, landedEnemyDebuffs, resistedEnemyDebuffs };
}

// Per-round fold for TIMED scheduled enemy statuses currently in the status map. They
// drew their landing roll ONCE at application (status-engine hook) and persist their full
// window with no re-roll, so here they are unconditionally landed: expand their effects
// and report them as landed. No gate draw, no resist partition, NO `debuff-applied`
// emission: that channel is discrete-infliction-only and lives at the
// sourceFired/applyTimedAbilityStatus application sites.
function foldTimedEnemyDebuffs(args: {
    timedEnemyDebuffs: ActiveBuff[];
    enemyDebuffLookup: Map<string, SelectedGameBuff[]>;
}): { roundEnemyDebuffs: SelectedGameBuff[]; landedEnemyDebuffs: ActiveBuff[] } {
    const landedEnemyDebuffs: ActiveBuff[] = [];
    const roundEnemyDebuffs = args.timedEnemyDebuffs.flatMap((ab) => {
        const bufs = args.enemyDebuffLookup.get(ab.buffName) ?? [];
        landedEnemyDebuffs.push(ab);
        return expandBuffEntry(ab, bufs);
    });
    return { roundEnemyDebuffs, landedEnemyDebuffs };
}

/**
 * Step 2.9: grows every Corrosion, Inferno and generic DoT already standing on the enemies an
 * active-scope `extend-dot` ability targets (Provider's "all damage over time debuffs are
 * extended"). A Bomb or Echoing Burst is not a damage-over-time effect, so it keeps its countdown
 * (owner ruling R112 — `dotEntriesOf`). 'inflicted'-scope extensions are `extendInflictedDoTs`'
 * job. An extension naming a DoT family (`dotType`) reaches that family alone.
 *
 * Recipients follow the ability's `target` through `resolveDebuffRecipientIds`, the resolver every
 * direct enemy clause uses: 'all-enemies' — and 'enemy' on a firing-slot clause — fan over the
 * cast's pattern footprint (`aoeVictimIds`, living victims only — `footprintVictims`), a
 * passive-slot 'enemy' is the primary alone, and a non-positional cast with no footprint falls
 * back to the primary. A POSITIONAL cast with no footprint reaches
 * nobody with an 'all-enemies' extension — the debuff resolver's answer, unlike the on-cast purge
 * loop's primary fallback. Each recipient's containers come from `debuffHolderFor`.
 *
 * Runs BEFORE `applyNewDoTs`, so a DoT this same cast inflicts is never extended.
 * KNOWN GAP: that departs from the locked written-order rule — a DoT whose clause is written
 * BEFORE the extension clause should be extended. No ship in either corpus reaches it: no cast
 * carries an active-scope extend-dot alongside an on-cast DoT in the same slot.
 *
 * Each ability's gate — its conditions against ctx (binary roundCrit), then for a
 * `chanceFromCritPower` extension one `extendChanceGate(critPowerFactor)` draw — is taken ONCE per
 * ability per cast, never per recipient, so the gate's deterministic schedule does not depend on
 * how many enemies the pattern hits. Sourced from BOTH the firing skill and the always-active
 * passive slot.
 */
function extendDoTs(args: {
    abilities: Ability[];
    /** Whether an ability belongs to the cast's firing slot (see `resolveDebuffRecipientIds`). */
    isFiringClause: (ab: Ability) => boolean;
    ctx: ConditionContext;
    effectiveCritDamage: number;
    extendChanceGate: (rate: number) => boolean;
    /** Where recipient `vid` keeps its DoTs, Bombs and accumulators (see runPlayerTurn's
     *  `debuffHolderFor`). */
    debuffHolderFor: (vid: string | undefined) => DebuffEntryHolder | undefined;
    targetId: string | undefined;
    aoeVictimIds: string[] | undefined;
    adjacentEnemyIdsFor?: (anchorId: string) => string[];
    positionalLanding: boolean;
    selectorEnemyIdFor?: (kind: EnemySelectorKind) => string | undefined;
    /** See `extensionImmune` in runPlayerTurn. */
    isExtensionImmune: (vid: string | undefined) => boolean;
    /** Where each resolved clause logs its `status-duration-changed-log`. */
    log: { bus: CombatEventBus; casterId: string; round: number };
}): void {
    for (const ab of args.abilities) {
        if (ab.config.type !== 'extend-dot') continue;
        if (ab.config.scope === 'inflicted') continue;
        if (!conditionsMet(ab.conditions, args.ctx)) continue;
        if (ab.config.chanceFromCritPower) {
            const critPowerFactor = Math.min(1, args.effectiveCritDamage / 100);
            if (!args.extendChanceGate(critPowerFactor)) continue;
        }
        const turns = ab.config.turns;
        const recipients = resolveDebuffRecipientIds({
            abTarget: ab.target,
            anchorId: args.targetId,
            aoeVictimIds: args.aoeVictimIds,
            adjacentEnemyIdsFor: args.adjacentEnemyIdsFor,
            positionalLanding: args.positionalLanding,
            firingClause: args.isFiringClause(ab),
            selectorEnemyIdFor: args.selectorEnemyIdFor,
        });
        const movedOn = new Map<string, number>();
        for (const vid of recipients) {
            if (args.isExtensionImmune(vid)) continue;
            const holder = args.debuffHolderFor(vid);
            // An id naming no known victim is skipped; a no-victim turn's loose containers are a
            // throwaway default.
            if (!holder) continue;
            const moved = extendDebuffEntries(dotEntriesOf(holder, ab.config.dotType), turns);
            const holderId = vid ?? args.targetId;
            if (holderId !== undefined) movedOn.set(holderId, moved);
        }
        if (movedOn.size > 0) {
            const { bus, casterId, round } = args.log;
            bus.emit(durationChangedEvent(casterId, round, movedOn, turns, 'dots'));
        }
    }
}

/** How many entries each of a holder's debuff containers held at one moment — the slice bound an
 *  inflicted-scope extension reads to find what a cast appended after it. */
interface DebuffEntryLengths {
    corrosion: number;
    inferno: number;
    generic: number;
    bombs: number;
    accumulators: number;
}

const debuffEntryLengths = (h: DebuffEntryHolder): DebuffEntryLengths => ({
    corrosion: h.corrosionEntries.length,
    inferno: h.infernoEntries.length,
    generic: h.genericDoTEntries.length,
    bombs: h.pendingBombs.length,
    accumulators: h.pendingAccumulators.length,
});

/** Extends only the entries `holder` gained since `before` was captured — of those, only the
 *  ones named `name` when it is given (`debuffEntriesNamed`). Returns the debuffs extended. The slices share their entry objects
 *  with the live containers, so `extendDebuffEntries` mutates the real entries. */
const extendDebuffEntriesSince = (
    holder: DebuffEntryHolder,
    before: DebuffEntryLengths,
    turns: number,
    name?: string
): number => {
    const fresh: DebuffEntryHolder = {
        corrosionEntries: holder.corrosionEntries.slice(before.corrosion),
        infernoEntries: holder.infernoEntries.slice(before.inferno),
        genericDoTEntries: holder.genericDoTEntries.slice(before.generic),
        pendingBombs: holder.pendingBombs.slice(before.bombs),
        pendingAccumulators: holder.pendingAccumulators.slice(before.accumulators),
    };
    return extendDebuffEntries(name === undefined ? fresh : debuffEntriesNamed(fresh, name), turns);
};

// Step 3a: Extend INFLICTED-scope DoTs — runs AFTER applyNewDoTs and applyAccumulators, extending
// ONLY the Corrosion, Inferno and generic DoTs THIS cast just appended; a fresh Bomb or Echoing
// Burst is not a damage-over-time effect and keeps its countdown (owner ruling R112 —
// `dotEntriesOf`). An extension naming a family (`dotType` — Valerian's and Wisteria's "the newly
// inflicted Corrosion") reaches that family's fresh entries alone. `before` holds the container
// lengths captured before the cast's applications, so the slice from those indices onward is
// exactly what landed this cast; an unremovable entry in it is extended too. Gating is identical
// to extendDoTs: ability conditions vs ctx (binary roundCrit), then
// extendChanceGate(critPowerFactor) for a chanceFromCritPower extension. If the landing roll
// failed, nothing was appended and the slice is empty — a natural no-op.
function extendInflictedDoTs(args: {
    abilities: Ability[];
    ctx: ConditionContext;
    effectiveCritDamage: number;
    extendChanceGate: (rate: number) => boolean;
    holder: DebuffEntryHolder;
    before: DebuffEntryLengths;
    /** The victim holding these entries is immune to extension (`extensionImmune`). The gate
     *  still draws, so the chance schedule does not depend on the victim's affinity. */
    immune: boolean;
    /** Where each resolved clause logs its `status-duration-changed-log`, and whose entries
     *  `holder` holds. */
    log: { bus: CombatEventBus; casterId: string; round: number; holderId: string };
}): void {
    for (const ab of args.abilities) {
        if (ab.config.type !== 'extend-dot') continue;
        if (ab.config.scope !== 'inflicted') continue;
        if (!conditionsMet(ab.conditions, args.ctx)) continue;
        if (ab.config.chanceFromCritPower) {
            const critPowerFactor = Math.min(1, args.effectiveCritDamage / 100);
            if (!args.extendChanceGate(critPowerFactor)) continue;
        }
        if (args.immune) continue;
        const moved = extendDebuffEntriesSince(
            dotEntriesOf(args.holder, ab.config.dotType),
            args.before,
            ab.config.turns
        );
        const { bus, casterId, round, holderId } = args.log;
        bus.emit(
            durationChangedEvent(
                casterId,
                round,
                new Map([[holderId, moved]]),
                ab.config.turns,
                'dots'
            )
        );
    }
}

/**
 * The DoT half of an inflicted-scope `extend-status` (Asphyxiator). Owner ruling 2026-09-02: a
 * crit extends every debuff the cast inflicted, and the game counts a DoT as one of them — so the
 * Inferno the cast just applied grows alongside the timed Defense Down its sibling clause landed.
 * Bombs and Echoing Burst accumulators the cast applied grow too (owner ruling R109).
 *
 * Same slice discipline as `extendInflictedDoTs`: `before` holds the container lengths from
 * before this cast appended, so only the entries from those indices onward are this cast's.
 *
 * Deliberately gate-free, unlike its `extend-dot` sibling: this clause carries no crit-power
 * chance, so it draws nothing from `extendChanceGate`. Called once for the primary and once per
 * covered victim that received the cast's DoTs.
 */
function extendInflictedStatusDoTs(args: {
    abilities: Ability[];
    ctx: ConditionContext;
    holder: DebuffEntryHolder;
    before: DebuffEntryLengths;
    /** The victim holding these entries is immune to extension (`extensionImmune`). */
    immune: boolean;
    /** See `extendInflictedDoTs`. */
    log: { bus: CombatEventBus; casterId: string; round: number; holderId: string };
}): void {
    if (args.immune) return;
    for (const ab of args.abilities) {
        if (ab.config.type !== 'extend-status') continue;
        if (ab.config.scope !== 'inflicted') continue;
        if (ab.config.statusKind !== 'debuff') continue;
        if (!conditionsMet(ab.conditions, args.ctx)) continue;
        const moved = extendDebuffEntriesSince(
            args.holder,
            args.before,
            ab.config.turns,
            ab.config.buffName
        );
        // The clause's own row (store half, attempt included) comes from the cast's extend-status
        // loop; this half logs only what it moved.
        if (moved === 0) continue;
        const { bus, casterId, round, holderId } = args.log;
        bus.emit(
            durationChangedEvent(
                casterId,
                round,
                new Map([[holderId, moved]]),
                ab.config.turns,
                'debuffs'
            )
        );
    }
}

/** A condition list gated on this cast's crit ("if this critically hits"). */
const hasSelfCritGate = (conditions: readonly { subject: string }[] | undefined): boolean =>
    (conditions ?? []).some((c) => c.subject === 'self-crit');

/** A cast-wide crit clause: a crit-gated on-cast buff grant or status extension (Lev's charged
 *  "If a critical hit occurs, all hit enemies have their debuffs extended … and all allies are
 *  granted Crit Power Up II"). It reads `anyVictimCrit` in runPlayerTurn. */
const isCastWideCritClause = (ab: Ability): boolean =>
    ab.trigger === 'on-cast' &&
    (ab.config.type === 'buff' || ab.config.type === 'extend-status') &&
    hasSelfCritGate(ab.conditions);

/** A charge ability granted to an ally-side recipient ('own' covers the caster itself). See
 *  chargeGainFromSkill's classification notes. */
const isAllyChargeTarget = (ability: Ability): boolean =>
    ability.target === 'ally' ||
    ability.target === 'all-allies' ||
    ability.target === 'lowest-hp-ally';

/** A crit-gated charge the caster gains for itself (Asphodel: "adds 1 charge to its charged skill
 *  after critically damaging an enemy"). It is earned once per SKILL that crits (R128): an area
 *  cast critting A and C adds 1, and her charged skill earns it too. It is counted by
 *  `perCritChargeGain`, never by chargeGainFromSkill's cast-level sum. */
const isPerCritOwnCharge = (ability: Ability): boolean =>
    ability.type === 'charge' &&
    ability.trigger === 'on-cast' &&
    !isAllyChargeTarget(ability) &&
    !isEnemyTarget(ability.target) &&
    hasSelfCritGate(ability.conditions);

/** The charge a skill's crit-gated own charges (`isPerCritOwnCharge`) add: each is gated and scaled
 *  once per entry of `victimCrits` (one entry per skill, whether it crit any struck enemy). */
function perCritChargeGain(
    skill: Skill | undefined,
    ctxFor: Map<string, ConditionContext>,
    fallbackCtx: ConditionContext,
    victimCrits: readonly boolean[]
): number {
    let gain = 0;
    for (const ability of chargeAbilitiesFromSkill(skill)) {
        if (!isPerCritOwnCharge(ability) || ability.config.type !== 'charge') continue;
        if (ability.config.amount === 'all') continue;
        const base = ctxFor.get(ability.id) ?? fallbackCtx;
        for (const crit of victimCrits) {
            const victimCtx: ConditionContext = { ...base, roundCrit: crit };
            if (!conditionsMet(gateConditions(ability), victimCtx)) continue;
            gain += chargeAbilityScale(ability, new Map(), victimCtx) * ability.config.amount;
        }
    }
    return gain;
}

// Charge gain from a GATED skill's charge abilities. Gating already happened in
// gateFiringAbilities (full AND/OR + thresholds) — for the firing skill via
// gatedSkill and for the passive slot via gatedPassive. A thresholded gate
// contributes the flat amount once; an unthresholded count/probability condition
// still SCALES it (binary self-crit, per-count subjects). No condition → flat amount.
function chargeGainFromSkill(args: {
    gatedSkill: Skill | undefined;
    ctxFor: Map<string, ConditionContext>;
    fallbackCtx: ConditionContext;
    /** Which charge abilities to sum:
     *  - 'own'   → self-targeted (and anything not ally/all-allies/enemy/all-enemies) → bumps the
     *    caster only.
     *  - 'ally'  → ally/all-allies-targeted → bumps every player actor (via grantAllyCharges).
     *  - 'enemy' → enemy/all-enemies-targeted → REMOVES from each struck enemy (via
     *    removeChargesFrom). Positive amount; the engine subtracts.
     *  For attacker-only runs the 'ally' total still routes through grantAllyCharges, which
     *  loops the sole attacker → identical net charge to a single 'own' sum. */
    targetFilter: 'own' | 'ally' | 'enemy';
}): number {
    let gain = 0;
    for (const ability of chargeAbilitiesFromSkill(args.gatedSkill)) {
        if (ability.config.type !== 'charge') continue;
        // 'lowest-hp-ally' is an ALLY target and must be counted as one. This filter is a
        // SIDE classifier, not a recipient resolver — it only decides which of the three totals a
        // charge ability contributes to, and 'ally' vs 'own' is precisely "somebody else on my
        // side" vs "me". Leaving the variant out would have routed a charge granted to the
        // lowest-HP ALLY into the caster's OWN charge instead, which is the same self-target
        // mistake the variant exists to forbid — a worse answer than the known approximation on
        // the 'ally' side (grantAllyCharges bumps every same-side actor, so a single-ally grant is
        // over-applied; that approximation is pre-existing and shared with plain 'ally').
        //
        // That over-application is an OPEN RESIDUAL. It is also CORPUS-DEAD: every ability
        // carrying `'lowest-hp-ally'` in the shipped roster is a HEAL, never a charge — pinned by
        // the inventory gate in `lowestHpAllySelector.test.ts`. Only a hand-authored charge
        // ability can reach it.
        const isAlly = isAllyChargeTarget(ability);
        const isEnemy = isEnemyTarget(ability.target);
        // 'own' sums everything that is neither ally- nor enemy-targeted; the other filters
        // sum only their matching target class.
        //
        // #399: `isEnemy` reads the shared classifier, so FIVE targets now count as enemy here
        // instead of falling into 'own': the three selectors ('enemy-most-buffs' /
        // 'enemy-highest-attack' / 'enemy-highest-speed') plus 'adjacent-enemies' and
        // 'target-and-adjacent-enemies' (the pre-#399 code here was a bare
        // `ability.target === 'enemy' || ability.target === 'all-enemies'` check, which caught
        // neither the adjacent-scoped enemy targets nor the selectors). The three DATA builders —
        // `buildShipAbilities.ts`, `buildEquipmentAbilities.ts` and `flatInputToAbilities.ts` —
        // hardcode `target: 'self' | 'enemy' | 'all-allies'` for every `type: 'charge'` ability
        // they can emit, pinned by the inventory gate in `chargeTargetSideWidening.test.ts`, so
        // none of the five widened targets is corpus-reachable through them.
        //
        // There IS another producer: the ability editor (`AbilityCard.tsx`) lets a user
        // hand-author a `charge`-typed ability. Its target dropdown for a `charge`-typed ability
        // is restricted to `CHARGE_TARGET_OPTIONS` (`self` / `all-allies` / `enemy` — the same
        // targets the data builders emit), so no NEWLY authored charge ability can carry one of
        // the widened targets (#399).
        //
        // RESIDUAL, deliberately accepted: an ALREADY-SAVED charge ability carrying
        // 'adjacent-enemies' / 'target-and-adjacent-enemies' is PRESERVED by the editor as a
        // labelled legacy option (`AbilityCard.tsx`, the `CHARGE_TARGET_OPTIONS.some(...)` branch)
        // rather than silently coerced, so it survives an editing session and still reaches this
        // classification. For that one shape the amount now routes to enemy charge REMOVAL instead
        // of the caster's own gain — a real behaviour change, and the deliberate cost of using the
        // shared classifier here. The legacy label is what tells the user to re-pick a supported
        // target. So: unreachable for anything newly authored, NOT unreachable outright.
        //
        // KNOWN GAP, deliberately not fixed here: `isAlly` above omits 'adjacent-allies', so that
        // target still lands in 'own'. That is a question on the ALLY axis with its own separate
        // reachability, and widening the shared map to three values to answer it would change
        // charge routing on a path #399 never measured.
        const matches =
            args.targetFilter === 'ally'
                ? isAlly
                : args.targetFilter === 'enemy'
                  ? isEnemy
                  : !isAlly && !isEnemy;
        if (!matches) continue;
        // A crit-gated own charge counts once per struck enemy crit (`perCritChargeGain`).
        if (isPerCritOwnCharge(ability)) continue;
        // `'all'` is empty-the-pool, not a count, so it cannot join this sum. The enemy-removal
        // caller reads it through `firesFullChargeWipe` below; on the own/ally (gain) filters it
        // has no meaning — see the `charge` config's doc comment in types/abilities.ts.
        if (ability.config.amount === 'all') continue;
        gain += chargeAbilityScale(ability, args.ctxFor, args.fallbackCtx) * ability.config.amount;
    }
    return gain;
}

/** Condition SCALE for one charge ability: 1 when it has no condition or a thresholded one (the
 *  flat amount contributes once), otherwise the evaluated count/probability. An unresolvable
 *  source evaluates to 0 and contributes no charge. */
function chargeAbilityScale(
    ability: Ability,
    ctxFor: Map<string, ConditionContext>,
    fallbackCtx: ConditionContext
): number {
    const primary = ability.conditions[0];
    if (!primary || primary.countComparator != null) return 1;
    return evaluateCondition(primary, ctxFor.get(ability.id) ?? fallbackCtx) ?? 0;
}

/** Whether a gated skill carries an ENEMY-targeted charge ability with the unbounded `'all'`
 *  amount, gated in this cast (Zenith's charged skill: "removes all charges from the enemy
 *  charged skill"). `'all'` empties the victim's pool outright rather than subtracting a count,
 *  so it is read here instead of through `chargeGainFromSkill`'s sum. A zero scale — an unmet or
 *  unresolvable condition — fires nothing, exactly as it would contribute nothing to a count. */
function firesFullChargeWipe(args: {
    gatedSkill: Skill | undefined;
    ctxFor: Map<string, ConditionContext>;
    fallbackCtx: ConditionContext;
}): boolean {
    for (const ability of chargeAbilitiesFromSkill(args.gatedSkill)) {
        if (ability.config.type !== 'charge' || ability.config.amount !== 'all') continue;
        if (!isEnemyTarget(ability.target)) continue;
        if (chargeAbilityScale(ability, args.ctxFor, args.fallbackCtx) !== 0) return true;
    }
    return false;
}

// Step 2.95: Detonate active DoTs of a type — consume them and deal their full remaining
// damage at once, scaled by powerPct. Done BEFORE this round's new DoTs apply, so a skill
// that detonates and re-applies the same type (e.g. Incinerator) doesn't eat its own new
// stack. The payout is DETONATION damage (the game category that also covers Bomb bursts).
// `emitBombDetonated` is called for the bomb branch when the payout is non-zero, carrying
// total stacks and damage so reactive triggers can respond.
function detonate(args: {
    gatedSkill: Skill | undefined;
    detonatorId: string;
    effectiveAttack: number;
    enemyHp: number;
    outgoingDotPct: number;
    incomingDotPct: number;
    detonationMult: number;
    corrosionEntries: ActiveDoTStack[];
    infernoEntries: ActiveDoTStack[];
    pendingBombs: PendingBomb[];
    emitBombDetonated?: (stacks: number, damage: number) => void;
}): number {
    // Delegate the per-type detonation MATH to the pure helper. Bombs burst with the APPLIER's
    // detonation-damage modifier (Voidfire), snapshotted at application
    // (PendingBomb.detonationDamageModifier) — NOT the detonating actor's — mirroring the
    // per-entry burst on the enemy turn (engine.ts detonatePendingBombs). The helper consumes each
    // container (`.length = 0`) in `dets` order, so a 2nd bomb det sees emptied bombs. We keep the
    // side-effect (event emit) here.
    const result = detonateContainers(
        {
            dets: detonationsFromSkill(args.gatedSkill),
            effectiveAttack: args.effectiveAttack,
            outgoingDotPct: args.outgoingDotPct,
            detonatorId: args.detonatorId,
            incomingDotPct: args.incomingDotPct,
            detonationMult: args.detonationMult,
        },
        {
            corrosionEntries: args.corrosionEntries,
            infernoEntries: args.infernoEntries,
            pendingBombs: args.pendingBombs,
            victimHp: args.enemyHp,
        }
    );
    if (result.bomb > 0) {
        args.emitBombDetonated?.(result.bombStacks, result.bomb);
    }
    return result.total;
}

/** A DoT with stacks and a tier to apply. An inert one (either 0) is skipped without a roll by
 *  `rollDotStacks` and `applyNewDoTs`. */
const isLiveDot = (dot: DoTApplicationEntry): boolean => dot.stacks > 0 && dot.tier > 0;

/** A DoT the cast rolls against its bound target: a live one not aimed at the target's neighbours
 *  only ('adjacent-enemies' reaches them through the covered-enemy loop). `planPrimaryDots` rolls
 *  exactly these, and the round row's `dotsLanded` is decided over them. */
const rollsOnPrimary = (dot: DoTApplicationEntry): boolean =>
    dot.splashTarget !== 'adjacent-enemies' && isLiveDot(dot);

/**
 * Resolves DoT applications STACK BY STACK: every stack inflicted rolls its own landing (owner
 * ruling R30 — Snakeroot's "2 stacks of Corrosion" on B is two hacking-vs-security rolls, so 0, 1
 * or 2 land). `landsNextStack` is asked once per stack, in order; `onStackResisted` is called once
 * per stack that failed. Returns each DoT with `stacks` cut to the stacks that landed; a DoT none
 * of whose stacks landed is dropped, so no 0-stack entry is ever appended. An inert DoT (no stacks
 * or no tier) is dropped without a roll, as `applyNewDoTs` skips it.
 */
function rollDotStacks(
    dots: DoTApplicationConfig,
    landsNextStack: () => boolean,
    onStackResisted: (dot: DoTApplicationEntry) => void,
    firewall?: StackFirewall
): DoTApplicationConfig {
    const landed: DoTApplicationConfig = [];
    for (const dot of dots) {
        if (!isLiveDot(dot)) continue;
        const procs: (Record<string, boolean> | undefined)[] = [];
        for (let i = 0; i < dot.stacks; i++) {
            if (firewall?.blocked()) {
                firewall.onBlocked(dot);
                continue;
            }
            if (landsNextStack()) procs.push(firewall?.onLanded());
            else onStackResisted(dot);
        }
        if (procs.length > 0) {
            const entry = { ...dot, stacks: procs.length };
            if (procs.some((p) => p !== undefined)) landedStackProcs.set(entry, procs);
            landed.push(entry);
        }
    }
    return landed;
}

/** Owner rulings R149/R161: Firewall resolves as each DoT stack lands. `blocked` asks whether the
 *  victim is under Block Debuff now, a Firewall proc on an earlier stack or debuff of this skill
 *  included; a blocked stack draws nothing and goes to `onBlocked`. `onLanded` draws the victim's
 *  Firewall for a landed stack (engine.ts `decideBlockDebuffAtLanding`). */
interface StackFirewall {
    blocked: () => boolean;
    onBlocked: (dot: DoTApplicationEntry) => void;
    onLanded: () => Record<string, boolean> | undefined;
}

/** The Firewall verdicts `rollDotStacks` drew for a landed entry, one per stack, for its
 *  `dot-applied` (`preDecidedProcsPerStack`). Absent when the victim wears no Firewall. */
const landedStackProcs = new WeakMap<
    DoTApplicationEntry,
    (Record<string, boolean> | undefined)[]
>();

/** `dots` with `extension` added to every non-bomb duration, as `applyNewDoTs` writes them. New
 *  entries, so the cast's own configs (keys of `landedStackProcs`) are left untouched. */
function withDotExtension(dots: DoTApplicationConfig, extension: number): DoTApplicationConfig {
    if (extension <= 0) return dots;
    return dots.map((dot) =>
        dot.type === 'bomb' ? dot : { ...dot, duration: dot.duration + extension }
    );
}

// Step 3: Apply new DoT stacks from this round's skill (subject to landing roll).
// `sourceId` (the applier) is stamped on every appended entry for per-actor attribution.
function applyNewDoTs(args: {
    dotsConfig: DoTApplicationConfig;
    effectiveAttack: number;
    /** The caster's DoT figures at this cast, frozen on every Corrosion and Inferno stack. */
    appliedStats: AppliedDotStats;
    detonationDamageModifier: number;
    splashModifier: number;
    sourceId: string;
    corrosionEntries: ActiveDoTStack[];
    infernoEntries: ActiveDoTStack[];
    /** Generic (absolute per-tick) DoT entries. Nothing in `dotsConfig` produces
     *  `type:'generic'` today — the parser never emits it. The live producer of generic entries is
     *  `convertHitToSelfDot` in the engine, which does NOT come through here: an APPLIED generic
     *  DoT is dealt by its applier, so an entry made here needs no `dealtCreditId`. */
    genericDoTEntries: ActiveDoTStack[];
    pendingBombs: PendingBomb[];
    /** Extra turns every non-bomb entry lasts (the caster's Viral set,
     *  `StatusEngine.dotDurationExtensionFor`): each DoT reaching here is from the fired active
     *  or charged skill. A bomb's countdown is never extended. */
    durationExtension: number;
    /** `appliedSeq` is the pushed entry's (`ActiveDoTStack.appliedSeq`). */
    emitDotApplied: (
        dotType: DoTType,
        stacks: number,
        tier: number,
        appliedSeq: number,
        preDecidedProcsPerStack: (Record<string, boolean> | undefined)[] | undefined
    ) => void;
    /** Stamps each new entry's `appliedSeq` (`StatusEngine.nextAppliedSeq`). */
    nextAppliedSeq: () => number;
}): void {
    for (const dot of args.dotsConfig) {
        if (!isLiveDot(dot)) continue;
        const appliedSeq = args.nextAppliedSeq();
        const procs = landedStackProcs.get(dot);
        if (dot.type === 'corrosion') {
            args.corrosionEntries.push({
                stacks: dot.stacks,
                tier: dot.tier,
                remainingRounds: dot.duration + args.durationExtension,
                sourceId: args.sourceId,
                appliedSeq,
                appliedStats: args.appliedStats,
                ...dotFlagsOf(dot),
            });
            args.emitDotApplied('corrosion', dot.stacks, dot.tier, appliedSeq, procs);
        } else if (dot.type === 'inferno') {
            args.infernoEntries.push({
                stacks: dot.stacks,
                tier: dot.tier,
                remainingRounds: dot.duration + args.durationExtension,
                sourceId: args.sourceId,
                appliedSeq,
                appliedAttack: args.effectiveAttack,
                appliedStats: args.appliedStats,
                ...dotFlagsOf(dot),
            });
            args.emitDotApplied('inferno', dot.stacks, dot.tier, appliedSeq, procs);
        } else if (dot.type === 'bomb') {
            args.pendingBombs.push({
                countdown: Math.max(1, dot.duration),
                damagePerStack: args.effectiveAttack * (dot.tier / 100),
                stacks: dot.stacks,
                tier: dot.tier,
                sourceId: args.sourceId,
                detonationDamageModifier: args.detonationDamageModifier,
                splashModifier: args.splashModifier,
                appliedSeq,
            });
            args.emitDotApplied('bomb', dot.stacks, dot.tier, appliedSeq, procs);
        } else if (dot.type === 'generic') {
            args.genericDoTEntries.push({
                stacks: dot.stacks,
                tier: dot.tier,
                remainingRounds: dot.duration + args.durationExtension,
                sourceId: args.sourceId,
                appliedSeq,
            });
            args.emitDotApplied('generic', dot.stacks, dot.tier, appliedSeq, procs);
        }
    }
}

// Step 3b: Apply Echoing Burst-style accumulators inflicted by this round's skill on ONE victim —
// the aimed enemy, or a covered enemy of an AoE pattern (each its own call, its own containers).
// Each one is an inflicted debuff: it draws its own landing decision (`decideLanding`, one draw
// per accumulator, like any other named debuff of the cast) and a failed one is resisted; a target
// under Block Debuff blocks it before any roll. Each gathers every direct hit its holder
// takes after it (`gatherDirectHitIntoAccumulators`). The skill's damage is written before its
// debuffs, so this cast's own damage, which the engine lands on the board after this step, is not
// gathered (`castStartSeq`). Returns how many accumulators landed.
function applyAccumulators(args: {
    accumulators: readonly { turns: number; pct: number }[];
    pendingAccumulators: PendingAccumulator[];
    sourceId: string;
    /** Stamps each new accumulator's `appliedSeq` (`StatusEngine.nextAppliedSeq`). */
    nextAppliedSeq: () => number;
    /** Reports each landed accumulator as an inflicted debuff; `acc` is the entry just added. */
    emitInflicted: (buffName: string, acc: PendingAccumulator) => void;
    /** Whether the target is under Block Debuff now, a Firewall proc on an earlier debuff of
     *  this skill included (R149): the accumulator is a debuff (R112), so it is blocked before
     *  any landing roll is drawn. */
    blocked: () => boolean;
    /** Whether the target is `debuffImmune`: the accumulator is never attempted, with nothing
     *  rolled and nothing reported. */
    immune: () => boolean;
    /** Reports an accumulator Block Debuff stopped (no landing roll). */
    emitBlocked: (turns: number) => void;
    /** One landing decision for one accumulator — DRAWS, so it is called once per accumulator. */
    decideLanding: () => LandingDecision;
    /** Reports a resisted accumulator; `viaLandingRoll` is whether the landing roll was drawn. */
    emitResisted: (turns: number, viaLandingRoll: boolean) => void;
}): number {
    let landed = 0;
    for (const acc of args.accumulators) {
        if (args.immune()) continue;
        if (args.blocked()) {
            args.emitBlocked(acc.turns);
            continue;
        }
        const decision = args.decideLanding();
        if (!decision.landed) {
            args.emitResisted(acc.turns, decision.viaRoll);
            continue;
        }
        args.pendingAccumulators.push({
            roundsRemaining: Math.max(1, acc.turns),
            pct: acc.pct,
            accumulated: 0,
            sourceId: args.sourceId,
            appliedSeq: args.nextAppliedSeq(),
        });
        args.emitInflicted('Echoing Burst', args.pendingAccumulators.at(-1)!);
        landed++;
    }
    return landed;
}

/**
 * Reduces `victim.shieldPool` by `pct`% of its CURRENT value (the locked H shield rule: an
 * untimed maxHP-capped pool; a percentage strip removes a share of whatever is currently in
 * the pool, not of its max). `pct: 100` fully zeroes it.
 * Shared by BOTH strip mechanics so there is one strip-apply site:
 *   - the `stripsShield` flag on a 'purge' ability (gated on the purge landing).
 *   - the standalone `type:'shield-strip'` ability (APEX/Laika/Malvex, unconditional
 *     on-cast — see parseShieldStrip's doc comment for why these stay mutually exclusive).
 *
 * Emits `shield-stripped` (combat/events.ts) HERE — the one shared mutation site both call
 * sites route through — rather than at each call site, so there is exactly one emit point.
 * Suppressed when the pool was already 0 (nothing to remove) or the strip is a no-op, mirroring
 * `purge-performed`'s 0-removed suppression.
 */
function stripShieldPct(
    victim: CombatActor,
    pct: number,
    bus: CombatEventBus,
    casterId: string,
    round: number
): void {
    const before = victim.shieldPool;
    victim.shieldPool = Math.max(0, before * (1 - pct / 100));
    if (before > 0 && victim.shieldPool < before) {
        bus.emit({
            type: 'shield-stripped',
            casterId,
            targetId: victim.id,
            pct,
            round,
            removed: before - victim.shieldPool,
        });
    }
}

/**
 * Fans `reduceBombsOnVictim` over the firing skill's `bomb-countdown-reduce`
 * ability/abilities (all-enemies), across the AoE footprint (`aoeVictimIds` when present, else
 * the single anchor). Hacking-gated PER ENEMY ("This reduction effect requires hacking" — Lingshe):
 * each recipient draws its own 'inflict' landing roll against its own security
 * (`landsReductionOn`), so one well-defended enemy keeps its countdown while the rest lose a turn.
 * A failed roll emits nothing (whether it counts as a resist is unruled). Called BEFORE
 * `applyNewDoTs` (mirrors `extendDoTs`'s ordering) so a Bomb III this SAME cast inflicts is never
 * itself reduced.
 */
function reduceEnemyBombs(args: {
    gatedSkill: Skill | undefined;
    ctx: ConditionContext;
    anchor: CombatActor;
    targetId: string | undefined;
    aoeVictimIds: string[] | undefined;
    opposingVictimById: Map<string, CombatActor> | undefined;
    round: number;
    bus: CombatEventBus;
    // The caster forcing these detonations (Lingshe) — becomes each burst's
    // `detonatorId`. See reduceBombsOnVictim.
    detonatorId: string;
    /** One 'inflict' landing roll against `victim` — DRAWS, so call it once per recipient. */
    landsReductionOn: (victim: CombatActor) => boolean;
    forceDetonateBomb?: (
        victim: CombatActor,
        sourceId: string,
        damage: number,
        bomb: boolean
    ) => void;
    /** #407: the board-neighbour fan-out and the SELECTOR delegate, threaded so this loop resolves
     *  recipients by exactly the same rules as the debuff-clause path. */
    adjacentEnemyIdsFor?: (anchorId: string) => string[];
    positionalLanding: boolean;
    selectorEnemyIdFor?: (kind: EnemySelectorKind) => string | undefined;
}): void {
    if (args.targetId === undefined) return;
    // Captured after the guard: `args.targetId` is `string | undefined` on the args type and TS does
    // not carry the narrowing into the loop below, where the `?? ` fall-back needs a definite id.
    const boundVictimId: string = args.targetId;
    for (const ab of args.gatedSkill?.abilities ?? []) {
        if (ab.config.type !== 'bomb-countdown-reduce') continue;
        if (!conditionsMet(ab.conditions, args.ctx)) continue;
        // #407: was a bare `all-enemies`-or-anchor ternary with no selector arm at all, so a
        // `bomb-countdown-reduce` aimed at 'enemy-highest-attack' reduced the countdown on
        // whichever enemy the pattern anchored on. Now routed through the SAME resolver the
        // debuff-clause path uses, which also fixes the two enemy-adjacency scopes here for free.
        //
        // `undefined` in the resolver's result means "the turn's own bound victim" — the
        // non-positional single-target answer. It MUST be mapped to `args.targetId`, not dropped:
        // #403 ruling R1 says an unresolved selector fizzles for a POSITIONAL caller (the resolver
        // returns `[]`, so the map is a no-op) and keeps the bound victim for a NON-POSITIONAL one.
        // A DPS caller never supplies `selectorEnemyIdFor` at all, so every selector target lands
        // here, and `?? args.targetId` maps it to the bound victim. Filtering `undefined` out
        // instead would conflate "no delegate supplied" with a real "nobody" answer and make a
        // selector-targeted clause hit NOBODY in DPS mode.
        // `boundVictimId` is the post-guard capture of `args.targetId` (see its declaration).
        const recipients = resolveDebuffRecipientIds({
            abTarget: ab.target,
            anchorId: args.targetId,
            aoeVictimIds: args.aoeVictimIds,
            adjacentEnemyIdsFor: args.adjacentEnemyIdsFor,
            positionalLanding: args.positionalLanding,
            // `gatedSkill` is the firing slot.
            firingClause: true,
            selectorEnemyIdFor: args.selectorEnemyIdFor,
        }).map((id) => id ?? boundVictimId);
        let cutAny = false;
        // Each landed victim holding Bombs gets its own `countdown-changed-log` just before its
        // cut, so the row precedes any detonation that cut forces. Rolls and cuts stay
        // interleaved in recipient order: a forced detonation resolves before the next recipient
        // rolls. A clause that landed but found no Bomb logs one attempt row after the loop.
        const landedEmpty: string[] = [];
        for (const vid of recipients) {
            const victim =
                args.opposingVictimById?.get(vid) ??
                (vid === args.anchor.id ? args.anchor : undefined);
            if (!victim) continue;
            if (!args.landsReductionOn(victim)) continue;
            if (victim.pendingBombs.length === 0) {
                landedEmpty.push(victim.id);
                continue;
            }
            args.bus.emit({
                type: 'countdown-changed-log',
                casterId: args.detonatorId,
                targetIds: [victim.id],
                round: args.round,
                turns: ab.config.turns,
                count: victim.pendingBombs.length,
                target: 'bomb',
            });
            reduceBombsOnVictim(
                victim,
                ab.config.turns,
                args.round,
                args.bus,
                args.detonatorId,
                args.forceDetonateBomb
            );
            cutAny = true;
        }
        if (!cutAny && landedEmpty.length > 0) {
            args.bus.emit({
                type: 'countdown-changed-log',
                casterId: args.detonatorId,
                targetIds: landedEmpty,
                round: args.round,
                turns: ab.config.turns,
                count: 0,
                target: 'bomb',
            });
        }
    }
}

/**
 * One player actor's turn: the full damage/buff/DoT-application pipeline (combat-system.md
 * §10), minus the DoT-processing calls (tickDoTs / processBombs / processAccumulators) which
 * run on the enemy turn. Returns everything the round's RoundData row needs from this turn; the
 * caller folds the numeric damage fields into the round accumulator and drains any pending
 * resisted team-turn entries into `resistedEnemyDebuffs`. Every per-actor read comes from
 * `runtime`, and every owner id is `runtime.actor.id`, which is what lets ALL THREE turn sites
 * in engine.ts call this same function: the focus actor, each walked team ally (built into
 * `teamRuntimeById`) and each enemy attacker.
 */
export function runPlayerTurn(args: PlayerTurnArgs): PlayerTurnResult {
    const {
        runtime,
        enemy,
        statusEngine,
        // The containers and the two victim scalars are absent on a no-victim turn.
        // Defaulted HERE, once, so the ~40 downstream uses keep reading a non-optional local. A DoT
        // clause on a no-victim turn mutates a throwaway array, which is the correct semantics: it
        // lands on nobody. `enemyDefense`/`enemyHp` default to 0 — there is no defence to pierce and
        // no max HP to decline from.
        corrosionEntries = [],
        infernoEntries = [],
        genericDoTEntries = [],
        pendingBombs = [],
        pendingAccumulators = [],
        enemyDefense = 0,
        victimDefenseProfile,
        enemyHp = 0,
        enemyType: fightWideEnemyType,
        targetGateReading,
        bus,
        round: r,
        grantAllyCharges,
        removeChargesFrom,
        selfHpPct: selfHpPctArg = 100,
        targetHpPct: targetHpPctArg = 100,
        targetRepairedThisRound: targetRepairedThisRoundArg = false,
        wasHitThisRound: wasHitThisRoundArg = false,
        targetId,
        enemyMostBuffsId,
        buffHolderIdByPosition,
        adjacentAllyIds,
        adjacentEnemyIdsFor,
        decideSameCastConversions,
        decideBlockDebuffAtLanding,
        blockDebuffPendingFor,
        liveCountsMeasurable,
        enemyDestroyedCount: enemyDestroyedCountArg,
        allyDestroyedCount: allyDestroyedCountArg,
        selectorEnemyIdFor,
        enemyBuffNames: enemyBuffNamesArg = [],
        // No default — undefined is the no-target / DPS sentinel (see PlayerTurnArgs doc).
        enemyBuffCount: enemyBuffCountArg,
        debuffedEnemyCount: debuffedEnemyCountArg,
        enemyDebuffHolderCounts: enemyDebuffHolderCountsArg,
        stealthedEnemyCount: stealthedEnemyCountArg = 0,
        shieldedAllyCount: shieldedAllyCountArg = 0,
        standingDefencePct = 0,
        publishCastInfliction,
        // No default — undefined is the DPS-parity sentinel (see PlayerTurnArgs doc).
        enemyDebuffNames: enemyDebuffNamesArg,
        selfDebuffNames: selfDebuffNamesIn = [],
        selfDebuffCount: selfDebuffCountIn,
        healEventOnly = false,
        aoeVictimIds,
        opposingVictimById,
        aliveOpposingIds,
        targetableOpposingIds,
        recipientGateReadings,
        positional,
        activePattern,
        chargedPattern,
        sameSideLiving,
        isActorAlive,
    } = args;
    // The bound target's DoT containers. Arrays mutate in place over the turn, so each context
    // below reads `dotReadings(boundTargetDoTs)` at its own point in the turn.
    const boundTargetDoTs: DoTContainers = {
        corrosionEntries,
        infernoEntries,
        pendingBombs,
        genericDoTEntries,
        pendingAccumulators,
    };
    // The bound target's role class for every `enemy-type` gate and role-scaled bonus asked of
    // this turn ("if the target is a defender", "when attacking a supporter") — the struck enemy's
    // own role (owner ruling 4). The fight-wide class answers only where the target carries no
    // role (the DPS calculator). Covered footprint victims re-point it at their own role in the
    // engine's per-victim refolds (`perVictimScalingDeltaPct`, `perVictimOutgoingDeltaPct`).
    const enemyType = targetGateReading?.role ?? fightWideEnemyType;

    const {
        actor,
        timedEnemyBySlot,
        timedSelfBySlot,
        selfBuffLookup,
        scheduledSelfBuffsBySource,
        enemyDebuffLookup,
        activeCritGate,
        chargedCritGate,
        activeHealCritGate,
        chargedHealCritGate,
        debuffLandingGate,
        extendChanceGate,
        healModifier,
        castSkills: shipSkills,
        hasChargedSkill,
        attack,
        crit,
        critDamage,
        defensePenetration,
        affinityDamageModifier,
        affinityCritCap,
        affinityCritPenalty,
        affinityDisadvantage,
        attackerAffinity,
        defence,
        hp,
        allyChargePerRound,
    } = runtime;
    /** This actor's max HP: its post-prefight `stats.hp` (the engine's `maxHpOf`), static for the
     *  whole fight (owner ruling D, #658; census in `maxHpStaticTripwire.test.ts`). Every
     *  self-max-HP read in this turn uses it. 0 in a DPS run that omits `hp`; each consumer
     *  guards that. */
    const maxHp = actor.stats.hp;
    // chargeCount lives on the actor (CombatActor carries it); read from there.
    const chargeCount = actor.chargeCount;

    /** No victim this turn — an ally-targeted cast resolved nobody on the opposing side.
     *  Every victim-derived read below must answer "there is no enemy", NEVER "an enemy with neutral
     *  stats" — a neutral-stat stand-in arms `enemyShielded`-shaped gates that should stay shut.
     *  Read it as the ONE discriminator: every branch keyed off it leaves the with-victim
     *  path untouched by construction. Test it (never `enemy !== undefined`) at every site,
     *  including those that then dereference `enemy` — TS's aliased-condition narrowing carries the
     *  `const` through, closures included. */
    const hasVictim = enemy !== undefined;

    /** The LIVE adjacency / kill-count slice shared by all four round contexts below.
     *
     *  Each member is ABSENT (not 0) when this caller cannot measure it, which routes the
     *  condition to its manual `manualCount ?? 1` fallback — see ConditionContext's doc on the
     *  live-count fields. That distinction is the whole point: a fabricated 0 would read as "measured,
     *  nothing there", silently zeroing Panguan/Centurion/Judge in single-ship DPS mode where the
     *  user's manual count is the only honest answer.
     *
     *  `liveCountsMeasurable` is the run-mode gate: under `mode: 'dps'` the board and the opposing
     *  roster are synthetic, so every reading would be a permanent structural 0 rather than an
     *  observation, and the user's manual count is the only honest answer. (`enemyDestroyedCount`
     *  needs no gate here — engine.ts withholds the ARG itself under that mode.)
     *
     *  Team-symmetric for free: `adjacentAllyIds` / `adjacentEnemyIdsFor` / `enemyDestroyedCount`
     *  are all resolved side-relatively in engine.ts's `buildTurnArgs` (`bySide(a.side)` /
     *  `isEnemySide(anchorId)` / `tb.opposingRoster`), so an enemy-side Panguan counts the PLAYER
     *  units adjacent to its own target, with no branching here.
     *
     *  `enemyAdjacentCount` anchors on the resolved primary `targetId`, matching every other
     *  target-anchored adjacency read in this file (the splash-DoT fan-out and the
     *  `adjacent-enemies` debuff scope both call `adjacentEnemyIdsFor(targetId)`). A no-victim
     *  turn has no anchor, so the question cannot be asked and the member stays absent. */
    const liveCountCtx: {
        adjacentAllyCount?: number;
        enemyAdjacentCount?: number;
        enemyDestroyedCount?: number;
        allyDestroyedCount?: number;
        allyDiedSinceOwnActive?: boolean;
    } = {
        ...(liveCountsMeasurable && adjacentAllyIds
            ? { adjacentAllyCount: adjacentAllyIds.length }
            : {}),
        ...(liveCountsMeasurable && adjacentEnemyIdsFor && targetId !== undefined
            ? { enemyAdjacentCount: adjacentEnemyIdsFor(targetId).length }
            : {}),
        ...(enemyDestroyedCountArg !== undefined
            ? { enemyDestroyedCount: enemyDestroyedCountArg }
            : {}),
        ...(allyDestroyedCountArg !== undefined
            ? { allyDestroyedCount: allyDestroyedCountArg }
            : {}),
        ...(actor.allyDiedSinceActive ? { allyDiedSinceOwnActive: true } : {}),
    };

    /** The victim-derived STAT slice of a gate context — the owner-vs-target comparison subjects
     *  (Bayah's crit-power gate, Cobalt's HP gate, Chakara's speed gate). Empty when there is no
     *  victim. Spread ONLY into the contexts that carry these fields (preDebuffGateCtx and
     *  `ctx`) — adding them to postDebuffGateCtx or modifierCtx would change which gates those
     *  contexts can resolve.
     *
     *  Omission correctly answers "there is no target".
     *  `ConditionContext.targetSpeed`/`targetCurrentHp`/`targetCritPower` are NOT
     *  defaulted with `?? 0`: `buildRoundContext` (roundContext.ts) conditionally spreads each
     *  one, withholding the KEY entirely when this slice is empty, and `evaluateConditions.ts`'s
     *  `stat-vs-target` arm returns `undefined` rather than comparing against a fabricated 0.
     *  `conditionMet` rejects that `undefined` above the comparator switch, so with the slice empty a
     *  **`gt`** comparator reads FALSE against nobody, not TRUE.
     *
     *  REACHABLE: this slice is spread into `ctx` (further down), which `gateFiringAbilities` uses to
     *  gate heal/shield/buff/charge payloads. That consumer is deliberately NOT victim-fenced — the
     *  repair must land on a no-victim turn — so the gate really does evaluate, and evaluates
     *  honestly rather than against an invented target.
     *
     *  `noVictimAbsentSubject.integration.test.ts` pins the no-victim `stat-vs-target` shape
     *  synthetically, because no shipped kit pairs an ally target with a `stat-vs-target` gate. */
    const liveStatsLookup = args.globalSelfBuffLookup ?? selfBuffLookup;
    const victimStatGateCtx = (v: CombatActor | undefined) => {
        if (v === undefined) return {};
        // LIVE speed and crit power: the victim's buffs and every debuff on it (Speed Down, Crit
        // Power Down), whichever side applied them.
        const liveVictim = effectiveStatsOf(statusEngine, liveStatsLookup, v);
        return {
            targetSpeed: liveVictim.speed,
            targetCurrentHp: v.currentHp,
            targetCritPower: liveVictim.critDamage,
        };
    };

    /** The acting unit's LIVE speed for the owner-vs-target gates: its buffs and every debuff on
     *  it (Speed Up/Down), read at the call so a status landed earlier this turn counts. */
    const liveSelfSpeed = (): number =>
        effectiveStatsOf(statusEngine, liveStatsLookup, actor).speed;
    /** The acting unit's LIVE crit-power modifier (scheduled + timed self buffs plus the shadowed
     *  enemy-applied Crit Power Down) for the gate context built before the cast's own statuses
     *  land. Added to `runtime.critDamage`, the base the gear-derived stat lives on. */
    const liveSelfCritDamageBuff = (): number =>
        foldActorBuffTotals(statusEngine, liveStatsLookup, actor.id).critDamageBuff;

    /** The victim's shield-presence gate field (Malvex charged Barrier), shared by all four gate
     *  contexts. Read PRE-strip: a `type:'shield-strip'` clause in the same cast (Malvex's own
     *  "removes 30% of the enemy's Shield") only runs further down this turn, so this reads the pool
     *  as it stood before the cast. Harmless for the boolean — removing 30% of a positive pool
     *  leaves 70% of it, still positive — so pre- and post-strip agree; see the shield-strip site
     *  for the ordering. Empty when there is no victim: `enemyShielded` defaults false
     *  (triggers.ts, roundContext.ts), so omission answers "there is no enemy to be
     *  shielded". This is the field the ghost was lying about (plan §A.5). */
    const victimShieldGateCtx = (v: CombatActor | undefined) =>
        v !== undefined ? { enemyShielded: v.shieldPool > 0 } : {};

    // ====================================================================
    // PLAYER TURN — everything but the DoT-processing calls (tickDoTs /
    // processBombs / processAccumulators), which run on the enemy turn.
    // ====================================================================

    // --- preTurn: action selection + charge consumption ---
    let action: 'active' | 'charged';
    if (hasChargedSkill && actor.charges >= chargeCount) {
        action = 'charged';
    } else {
        action = 'active';
    }
    advanceChargeCadence(actor, hasChargedSkill, bus, r);

    // `Charged Overdrive II` — one-shot +20 points of Defense Penetration on the next CHARGED
    // activation. Read and consumed HERE, immediately after `action` is decided and before this
    // turn's own slot-matched ability statuses are applied to the status store below (the
    // timedSelfBySlot loop, which includes an `all-allies` self-grant reaching this same
    // actor). Reading any later would let a self-granting charged cast consume the copy it just
    // granted itself, boosting the very cast that grants it — the game text ("the next Charged
    // Skill activation") requires the grant to only ever affect a LATER cast. An ally's grant is
    // unaffected by this ordering: it landed during the ally's own earlier turn, so it is already
    // in the store before this actor's turn begins either way.
    //
    // Consumed UNCONDITIONALLY on a charged activation - the game text has no damage qualifier, so
    // a pure-buff charged skill (Sentinel's own) still spends it.
    const chargedOverdrivePen =
        action === 'charged' && holdsChargedOverdriveII(statusEngine, actor.id)
            ? CHARGED_OVERDRIVE_II_PEN
            : 0;
    if (chargedOverdrivePen > 0) consumeChargedOverdriveII(statusEngine, actor.id);

    // An active cast spends the ally-death prime (`CombatActor.allyDiedSinceActive`). This cast's
    // gates still see it: `liveCountCtx` read it above. Cleared before `skill-fired` so a death
    // during this cast, a `skill-fired` listener's included, primes the next active.
    if (action === 'active') actor.allyDiedSinceActive = false;
    bus.emit({ type: 'skill-fired', actorId: actor.id, round: r, slot: action });

    const firingPattern = action === 'charged' ? (chargedPattern ?? activePattern) : activePattern;
    const footprintAllyIds = supportFootprintAllyIds({
        pattern: firingPattern,
        anchor: actor.position,
        sameSideLiving: sameSideLiving ?? [],
    });
    // The firing skill's support footprint narrows the CAST's ally recipients. TWO things escape it,
    // and they are independent — do not collapse them into one rule:
    //
    //  (1) SLOT. A PASSIVE-slot support ability is not part of the cast, so the pattern does not
    //      govern it (user-verified 2026-07-31 via Volk: its active buffs stay on-pattern, its
    //      passive repair reaches the ally with the most missing HP wherever that ally stands).
    //      The exception is a passive whose own clause names the pattern —
    //      `Ability.patternScoped`, see the flag's doc comment. That is what `scopedByFootprint`
    //      below decides, and it is the ONLY axis this predicate knows about.
    //
    //  (2) TARGET (user-confirmed 2026-08-20). A TEXT-NAMED ally selector is never
    //      footprint-scoped **on either slot**. The load-bearing half of the Volk observation
    //      above is the selector, not the slot: his text names "the ally with the most missing
    //      HP", and a named ally is reached wherever it stands.
    //      `'lowest-hp-ally'` (Pallas, Volk, Valkyrie) therefore bypasses
    //      `supportRecipients` entirely — `recipientsFor` returns for it BEFORE calling this, and
    //      `resolveSupportRecipients` THROWS on the target by design so a future caller cannot
    //      quietly narrow it. Put a named selector on an ACTIVE skill and it still ignores the
    //      pattern; that is not the passive-slot rule leaking, it is rule (2).
    //
    // Everything left over — a plain `'ally'`, `'all-allies'`, `'adjacent-allies'` on the cast slot
    // — IS narrowed, plain `'ally'` included (see `recipientsFor`).
    const livingOnly = (ids: string[]): string[] =>
        isActorAlive === undefined ? ids : ids.filter(isActorAlive);
    const scopedByFootprint = (ability: Ability | undefined, fromPassive: boolean): boolean =>
        !fromPassive || ability?.patternScoped === true;
    const supportRecipients = (
        target: Ability['target'],
        base: string[],
        // Omitted ⇒ cast-slot (always footprint-scoped), matching every pre-existing caller.
        source?: { ability: Ability; fromPassive: boolean },
        // #363: recipient faction scope for a caller that has NO `Ability` object in hand. The
        // per-slot timed-status loop is one: it carries the filter on the STATUS (copied off the
        // source ability at registration — see engine.ts's `registerActorAbilityStatuses`),
        // because by application time the ability itself is no longer in scope there. When both
        // are supplied the explicit one wins; in practice exactly one is ever present.
        factionFilter?: FactionName[]
    ): string[] =>
        resolveSupportRecipients({
            target,
            casterId: actor.id,
            // A destroyed ally receives nothing a cast grants, whatever the footprint says.
            baseRecipients: livingOnly(base),
            footprintAllyIds:
                source === undefined || scopedByFootprint(source.ability, source.fromPassive)
                    ? footprintAllyIds
                    : undefined,
            // #363: the faction predicate is INDEPENDENT of the footprint axis above — a passive
            // that escapes the pattern still honours its faction scope, and vice versa.
            factionFilter: factionFilter ?? source?.ability.factionFilter,
            factionOf: args.factionOf,
        });

    // Live HP fraction of a same-side actor, bound to this turn's healing ctx / live
    // roster. Reads the healing-mode accessors when present (authoritative max HP, buff-aware)
    // and the live same-side roster otherwise. Feeds the 'lowest-hp-ally' selector, which needs
    // live HP that `resolveSupportRecipients` cannot see. `allyHpFraction` itself is lifted to
    // `supportRecipients.ts` (shared across callers); this is just the per-turn binding of it.
    const allyHpFractionOf = (id: string): number | undefined =>
        allyHpFraction({ id, healing: args.healing, sameSideLiving });

    // Enemy HP% entering this round, derived from the struck victim's live HP decline: `enemy` is
    // the tgt actor and `enemyHp` its max, so the decline is how much HP the victim has lost.
    // LOAD-BEARING TIMING: a real positioned victim's HP falls during the turn walk, and this is
    // computed once at the top of the turn, so it reads the victim's HP as it stood when THIS
    // actor's turn began — the intended "entering this turn" semantics for the hp-threshold
    // gates, not a per-round scalar.
    // With no victim there is no HP to have declined and no denominator to divide by, so
    // there is NO READING — the gate-facing value is absent, and every enemy-HP gate on this turn
    // is unresolvable rather than satisfied by a fabricated 100 ("a healthy enemy"). Do not
    // restore a `: 100` fallback.
    // The `: 0` arm is REACHABLE — do not collapse this ternary. A victim with max HP 0 is a real
    // victim with no HP, i.e. 0%, which is a different answer from `undefined` ("no victim") and
    // from 100 ("a healthy enemy"). It is NOT reached the obvious way: `normalizeRoster` floors an
    // ENEMY's max HP to 1,000,000, so `bareEnemy({ stats: { hp: 0 } })` never gets here. It is
    // reached on an ENEMY's own turn against a PLAYER-side actor whose `stats.hp` is omitted or
    // zero — the player side carries no such floor.
    const enemyHpPct = hasVictim
        ? enemyHp > 0
            ? Math.max(0, 100 * (1 - Math.max(0, enemyHp - enemy.currentHp) / enemyHp))
            : 0
        : undefined;

    const firingSkill = selectFiringSkill(shipSkills, action);
    const passiveSkill = shipSkills.slots.find((s) => s.slot === 'passive');
    /** A timed status this cast applies: the firing slot's own, and a passive one that rides the
     *  hits of a damaging cast (`TimedStatus.perHit` — once per sub-attack on a positional cast,
     *  once per cast otherwise, R17/R178). */
    const ridesThisCast = (status: TimedStatus): boolean =>
        status.sourceSlot === action || (status.perHit === true && hasDamageAbility);
    // noCrit is read from the UNGATED skill: the flag is a property of the attack
    // itself and must be known before the ctx (and therefore the gate) exists.
    // Assumes one base-damage ability per skill (true for all parser output); a
    // gated-off first damage ability with a differently-flagged second one would
    // read the wrong flag — not representable from skill text today.
    const { noCrit: damageNoCrit, scalingAbility: damageAbility } =
        damageInputsFromSkill(firingSkill);
    // Does this cast STRIKE: a `damage` ability, or a stat-scaled `additional-damage` one standing
    // alone (authorable in the skill editor; the parser gives a text-only stat rider such as
    // Prophet's a base attack, #361). Either is a hit, so either resolves per victim through the
    // engine's positional apply (#657). Pre-gate, like `damageAbility` above.
    const hasDamageAbility =
        damageAbility !== undefined || secondaryFromSkill(firingSkill) !== undefined;

    // `victimId` is REQUIRED. There is no
    // victim to default to on a no-victim turn, and an application/resist event with no victim is
    // not a thing — so every caller names its victim, and each enclosing application block is
    // fenced on `hasVictim` so a no-victim turn never reaches one.
    //
    // #413: `viaLandingRoll` says whether the hacking-vs-security gate was DRAWN and failed. Every
    // caller passes it explicitly rather than defaulting, so adding a new resist path cannot
    // silently inherit "not a roll" — the two causes that draw nothing (Block-Debuff immunity and
    // an affinity-disadvantage `apply`) must not proc an on-resist reaction, and the compiler is
    // the only thing that reliably asks the question at a new call site.
    const emitDebuffResisted = (
        buffName: string,
        victimId: string,
        viaLandingRoll: boolean,
        subAttackIndex?: number
    ) =>
        bus.emit({
            type: 'debuff-resisted',
            sourceId: actor.id,
            targetId: victimId,
            round: r,
            buffName,
            ...(viaLandingRoll ? { viaLandingRoll: true as const } : {}),
            ...(subAttackIndex !== undefined ? { subAttackIndex } : {}),
        });
    // emitDebuffApplied: discrete-infliction-only. `sourceId` is the
    // actor that inflicted the debuff. NOT called for recurring/aura per-round re-applications
    // or for every round a standing timed status is active — only at the infliction site.
    // `victimId` is REQUIRED here too — see emitDebuffResisted above. Every caller lands a
    // status of THIS cast's firing slot, so `sourceSlot` is `action`.
    const emitDebuffApplied = (
        sourceId: string,
        buffName: string,
        victimId: string,
        application?: 'inflict' | 'apply',
        sourceSlot: SkillSlot = action,
        preDecidedProcs?: Record<string, boolean>
    ) =>
        bus.emit({
            type: 'debuff-applied',
            sourceId,
            targetId: victimId,
            round: r,
            buffName,
            ...(application !== undefined ? { application } : {}),
            sourceSlot,
            ...(preDecidedProcs !== undefined ? { preDecidedProcs } : {}),
        });

    /** The `landing-dropped` record of one landing on `victimId` its cast's damage pre-empted
     *  (`DeferredEnemyApplication.onDropped`). Log-only: no listener reacts to it. */
    const landingDropped = (victimId: string, labels: readonly string[]) => (): void => {
        for (const label of labels)
            bus.emit({
                type: 'landing-dropped',
                sourceId: actor.id,
                targetId: victimId,
                round: r,
                label,
            });
    };

    /** The `onDropped` of an Echoing Burst landing. The accumulator is written into its holder's
     *  container when its landing is decided, ahead of the damage it is written after, so a drop
     *  takes it back out as well as recording the dropped landing: the wreck holds none. On the
     *  aimed target (`listed`) it also leaves the round's debuff display list, which listed it at
     *  the end of the cast. Runs only from the engine's drain, after runPlayerTurn has returned,
     *  so the later `const landedEnemyDebuffs` is initialised (see `landStatusOnRecipients`). */
    const accumulatorDropped =
        (
            container: PendingAccumulator[],
            acc: PendingAccumulator,
            victimId: string,
            label: string,
            listed: boolean
        ) =>
        (): void => {
            spliceOut(container, acc);
            if (listed) {
                const at = landedEnemyDebuffs.findLastIndex(
                    (ab) => ab.buffName === label && ab.turnsRemaining === acc.roundsRemaining
                );
                if (at >= 0) landedEnemyDebuffs.splice(at, 1);
            }
            landingDropped(victimId, [label])();
        };

    // LIVE per-target debuff-landing chance. The sole producer of
    // landing chance: recomputed each turn from the acting actor's effective hacking (× this
    // actor's affinity) vs the TURN TARGET's effective security. `liveDebuffLandingChance` is
    // self-sufficient — it defaults a missing attacker hacking → 200 and target security → 100,
    // reproducing the old static formula for base-less/neutral actors. The acting actor's
    // `selfBuffLookup` folds scheduled self-buffs; timed ability statuses (the hacking/security
    // buffs that move landing) fold lookup-free from the status engine. Cached once per turn here
    // — every landing consumer below reads this value.
    // Positional casts re-resolve affinity vs the bound anchor; non-positional keeps
    // representative scalars.
    const attackerAff = attackerAffinity ?? actor.affinity ?? 'antimatter';
    const positionalLanding = args.deferAbilityPerformedToEngine === true;

    // ── Forced-affinity override surface ───────────────────────────────────────────────────
    // Two sources force this cast's affinity, superseding the real matchup / pre-baked adapter
    // flat fields:
    //  (1) the firing damage ability's `forceAffinityAdvantage` flag (Wusheng's charged "deals
    //      220% damage WITH AFFINITY ADVANTAGE"); OR
    //  (2) the acting unit carrying the 'Offensive Affinity Override' buff (Isha/Nayra).
    //  Either forces this attacker's OUTGOING hits to affinity ADVANTAGE (+25 dmg, crit cap 100,
    //  no crit penalty, 'apply' debuffs land).
    //  (3) A VICTIM carrying 'Defensive Affinity Override' forces the incoming attacker to affinity
    //      DISADVANTAGE against that victim ("advantage while getting attacked" = the defender
    //      holds the advantage, so the attacker is disadvantaged): −25 dmg, crit cap 75, +25 crit
    //      penalty, 'apply' debuffs resist.
    //  PRECEDENCE: decided in `affinityModifiersWithOverrides`.
    //  DEFAULT (no override, incl. single-ship DPS against a synthesized enemy that carries no
    //  skills and so grants itself no buffs): the effective values equal the destructured
    //  runtime scalars / real matchup.
    //  SCOPE: every struck victim — the anchor and each covered AoE victim — resolves its crit
    //  through `affinityModsVsVictim`, and its damage through `victimHitDamageParts`, which reads
    //  the same overrides.
    const damageForcesAffinityAdvantage =
        damageAbility !== undefined &&
        damageAbility.config.type === 'damage' &&
        damageAbility.config.forceAffinityAdvantage === true;
    const forceOutgoingAdvantage =
        damageForcesAffinityAdvantage ||
        selfBuffNamesForOwners(statusEngine, [actor.id]).includes('Offensive Affinity Override');
    const victimHasDefensiveOverride = (victim: CombatActor): boolean =>
        selfBuffNamesForOwners(statusEngine, [victim.id]).includes('Defensive Affinity Override');
    // Effective affinity modifiers vs a specific victim, applying the override precedence.
    // `victim` is optional — with no victim there is no matchup, so there is also no
    // defensive override to honour and the neutral 'antimatter' answer stands.
    const affinityModsVsVictim = (
        victim: CombatActor | undefined
    ): { damageModifier: number; critCap: number; critPenalty: number } =>
        affinityModifiersWithOverrides(attackerAff, victim?.affinity ?? 'antimatter', {
            forceAdvantage: forceOutgoingAdvantage,
            forceDisadvantage: victim !== undefined && victimHasDefensiveOverride(victim),
        });
    // Primary/bound-target effective scalars — supersede the pre-baked flat fields when an override
    // is active; otherwise equal the destructured runtime values.
    // No victim ⇒ nobody can be holding a defensive override against this cast.
    const primaryDefensiveOverride =
        !forceOutgoingAdvantage && hasVictim && victimHasDefensiveOverride(enemy);
    const affinityOverrideActive = forceOutgoingAdvantage || primaryDefensiveOverride;
    const effAffinityDamageModifier = forceOutgoingAdvantage
        ? 25
        : primaryDefensiveOverride
          ? -25
          : affinityDamageModifier;
    const effAffinityCritCap = forceOutgoingAdvantage
        ? 100
        : primaryDefensiveOverride
          ? 75
          : affinityCritCap;
    const effAffinityCritPenalty = forceOutgoingAdvantage
        ? 0
        : primaryDefensiveOverride
          ? 25
          : affinityCritPenalty;
    const effAffinityDisadvantage = forceOutgoingAdvantage
        ? false
        : primaryDefensiveOverride
          ? true
          : affinityDisadvantage;

    const landingAffinityMod = affinityOverrideActive
        ? effAffinityDamageModifier
        : positionalLanding
          ? // No victim ⇒ no matchup ⇒ the neutral answer.
            computeAffinityModifiers(attackerAff, enemy?.affinity ?? 'antimatter').damageModifier
          : affinityDamageModifier;
    const landingAtDisadvantage = affinityOverrideActive
        ? effAffinityDisadvantage
        : positionalLanding
          ? landingAffinityMod < 0
          : affinityDisadvantage;
    // Glossary, Debuff Duration Extension: "Affinity Adv units are immune" — an enemy with affinity
    // advantage over the caster keeps its durations. The same rule, on the same raw affinities, as
    // Charge Manipulation's gate in the engine's `removeChargesFrom`, and the one a purge or a buff
    // steal lands by (no roll, nothing at an affinity disadvantage). Every extension seam below
    // (timed debuffs and DoTs, every-debuff and inflicted-only), the purge and the steals ask this.
    const extensionImmune = (vid: string | undefined): boolean => {
        const victim =
            vid === undefined || vid === enemy?.id ? enemy : opposingVictimById?.get(vid);
        return getAffinityMatchup(attackerAff, victim?.affinity) === 'disadvantage';
    };
    /** A purge-immune ship (`CombatActor.purgeImmune`) loses no buff to a purge or a steal. */
    const purgeImmuneVictim = (vid: string | undefined): boolean => {
        const victim =
            vid === undefined || vid === enemy?.id ? enemy : opposingVictimById?.get(vid);
        return victim?.purgeImmune === true;
    };

    // Applies one passed timed self status to its recipients. The status lives on each recipient
    // (decrements at the recipient's Post Turn; family + persistent rules run per recipient side
    // because applyTimedAbilityStatus threads recipientId). buff-applied emits ONCE PER RECIPIENT
    // with the recipient's actorId, with the granter riding alongside in `granterId`. `grantKey`
    // names the firing the grant belongs to (`buff-applied.grantKey`); absent for the cast's own
    // grants, where the cast is the action.
    const applyTimedSelfStatus = (
        status: (typeof timedSelfBySlot)[number],
        grantKey?: string
    ): void => {
        // recipients is set by the engine helper for every timed-by-slot status; default to
        // [actor.id] (self routing) for any caller that omitted it (statusEngine fixtures).
        // #363: the status's own recipient FACTION scope, copied off the source ability at
        // registration. This is the CAST path for a faction-scoped grant (Fuying's "grants
        // Tianchen allies Stealth" is a finite-duration buff → a timed-by-slot status), so the
        // intersection has to happen HERE — the ability object is out of scope by now, which is
        // why the filter rides the status rather than being read through `source`.
        // Board-adjacency scope (`allyScope`), the sibling of `factionFilter` above and narrowed
        // for the same reason: registration runs at actor construction, where nobody has moved or
        // died, so an `adjacent-allies` grant is registered against the whole side and resolved to
        // LIVING neighbours HERE, where `adjacentAllyIds` — the per-side resolver the engine
        // threads onto TurnArgs — is in hand. Absent (every other target) → no narrowing.
        // `adjacentAllyIds` itself excludes the caster, which is correct: "all adjacent allies"
        // never includes the unit granting it. A ship whose text says BOTH (Tormenter's "to itself
        // and all adjacent allies") carries a separate `self`-targeted ability for its own half.
        // Undefined resolver (non-positional run) → no narrowing, matching `adjacentAllyIds`'s own
        // whole-side fallback rather than silently dropping the grant.
        const scopedRecipients =
            status.allyScope === 'adjacent-allies' && adjacentAllyIds !== undefined
                ? ((allowed) => (status.recipients ?? [actor.id]).filter((id) => allowed.has(id)))(
                      new Set(adjacentAllyIds)
                  )
                : (status.recipients ?? [actor.id]);
        // The status's recipient STATE filter (`recipientFilter` — Hermes's "if an ally has less
        // than 40% HP, it grants that ally Cheat Death") is read per recipient, LIVE, right here:
        // an ally-wide grant asks each recipient about its own HP, never the caster's target.
        // TIMING CONTRACT: this loop runs BEFORE the cast's support pass, so the HP read is each
        // recipient's HP before this cast's repair lands — even though Hermes's text writes the
        // repair first. That is a deliberate exception to written clause order (user ruling
        // 2026-10-02: an ally at 38% whom the repair lifts to 41.7% still gets Cheat Death).
        // Pinned by hermesCheatDeathPerRecipient.integration.test.ts case (6), both sides.
        // No role reader exists on the cast path, so a `notRole` axis excludes everyone here
        // (`recipientFilterCarriers.test.ts` keeps that axis off cast-path abilities).
        const stateFiltered = narrowByRecipientFilter(
            supportRecipients('all-allies', scopedRecipients, undefined, status.factionFilter),
            status.recipientFilter,
            {
                holdsStatus: (id, buffName) => ownerHoldsSelfBuff(statusEngine, id, buffName),
                hpFractionOf: allyHpFractionOf,
            }
        );
        // Terran Guard's "N% of the applying unit's Defense": snapshot the caster's defence now,
        // one value for every recipient (`pinApplierDefence`).
        const grant: typeof status =
            status.payload.parsedEffects.defenceFlatPctOfCaster === undefined
                ? status
                : {
                      ...status,
                      payload: {
                          ...status.payload,
                          parsedEffects: pinApplierDefence(status.payload.parsedEffects, () =>
                              applierDefenceOf(
                                  statusEngine,
                                  actor,
                                  selfBuffLookup,
                                  standingDefencePct
                              )
                          ),
                      },
                  };
        for (const rid of stateFiltered) {
            // Block Buff: a recipient carrying it cannot receive new buffs. Covers self-buffs,
            // single-ally grants, and all-allies grants (each recipient guarded independently);
            // covers BOTH sides (enemies run this same path). Silent skip — no buff-applied emit.
            if (recipientCarriesBlockBuff(statusEngine, rid)) continue;
            // Barrier Recharging: mirrors triggers.ts's reactive-path gate (same two arms — see
            // that comment for why both exist). Malvex/Sansi/Panon's charge-slot "Barrier for 1
            // hit" grants ride THIS loop (sourceSlot 'charge' is `action` here), so without this
            // gate a live lockout was only ever enforced on the reactive path, not the cast path.
            if (
                (BARRIER_BUFFS.has(status.payload.buffName) ||
                    status.payload.buffName === BARRIER_RECHARGING) &&
                holdsBarrierRecharging(statusEngine, rid)
            ) {
                continue;
            }
            const capped = statusEngine.selfBuffAtCap(rid, status.payload.buffName);
            // #590 R1 buff side: see `status-outclassed-log`. Read before the write below.
            const heldEffect = statusEngine.outclassingStatusName(
                'self',
                status.payload.buffName,
                rid
            );
            statusEngine.applyTimedAbilityStatus(r, grant, rid);
            if (capped) continue;
            if (heldEffect !== undefined) {
                bus.emit({
                    type: 'status-outclassed-log',
                    sourceId: status.casterId ?? actor.id,
                    targetId: rid,
                    round: r,
                    effect: status.payload.buffName,
                    heldEffect,
                    side: 'buff',
                });
                continue;
            }
            bus.emit({
                type: 'buff-applied',
                actorId: rid,
                granterId: status.casterId ?? actor.id,
                round: r,
                buffName: status.payload.buffName,
                duration: status.duration,
                ...(grantKey !== undefined ? { grantKey } : {}),
            });
        }
    };
    // Captured here: the sub-attack hooks call this after `runPlayerTurn` has returned.
    const castTurnsTaken = actor.turnsTaken;
    /** The firing of one source that rides this cast's sub-attack `hitIndex`
     *  (`TimedStatus.perHit`): its own skill action, apart from the cast (owner ruling R175), and
     *  apart from the same source's firing on another hit (R178). The source is the ship's passive
     *  skill, or one gear-set bonus or implant (`equipmentEffectId`), as `reactionKey` in
     *  triggers.ts keys a reaction; every buff one source grants on one hit shares the key. */
    const passiveRideGrantKey = (status: TimedStatus, hitIndex: number): string =>
        `cast:${actor.id}:${castTurnsTaken}:` +
        (status.equipmentEffectId !== undefined
            ? `equipment:${status.equipmentEffectId}`
            : `ship:${status.sourceSlot}`) +
        `:hit${hitIndex}`;
    // ── Status removals: buff steals and purges ─────────────────────────────────────────────
    /** The living enemies as the cast resolves, before its damage: a board-wide purge written
     *  after the damage still reaches an enemy that damage destroyed (`purgeStruck`). */
    const castOpposingIds = aliveOpposingIds?.();
    const castTargetableIds = targetableOpposingIds?.();
    /**
     * A board-wide clause's recipients (`Ability.boardWide`): every living enemy, or only those
     * the caster could target when `Ability.targetableOnly`. `atCast` reads the snapshot taken as
     * the cast resolves, before its damage. Undefined → the clause fans over the cast's footprint.
     */
    const boardWideIds = (
        ab: Pick<Ability, 'boardWide' | 'targetableOnly'> | undefined,
        atCast = false
    ): string[] | undefined => {
        if (!ab?.boardWide) return undefined;
        if (ab.targetableOnly) return atCast ? castTargetableIds : targetableOpposingIds?.();
        return atCast ? castOpposingIds : aliveOpposingIds?.();
    };
    // Each helper performs the removal's STATE change and returns its events as a thunk, so a
    // clause written after the damage can hold the events back with the write (see
    // `deferredEnemyApplications`). Side-symmetric: player and enemy casters run the same code.

    /** A generic "steals N buffs" clause: moves the newest removable TIMED buff(s) held by each
     *  enemy the clause reaches onto `recipients` (statusEngine.steal). Victim-bound — it names
     *  no status, so with no resolved target there is nothing to steal FROM. The sources follow
     *  the same resolver as every direct enemy clause: "steals 1 buff from the primary target" on
     *  a pattern skill steals `count` from EACH struck enemy (owner ruling 2026-10-03 — Tithonus
     *  on Circle hitting A, B and C takes one from each), and every stolen buff goes to every
     *  recipient. Each source is stolen from and logged on its own. A source the cast's own hit
     *  destroyed is still stolen from, as for `purgeStruck`. */
    const stealFromStruck = (
        abTarget: Ability['target'],
        count: number,
        recipients: string[]
    ): (() => void) => {
        if (targetId === undefined) return () => {};
        const sources = resolveDebuffRecipientIds({
            abTarget,
            anchorId: targetId,
            aoeVictimIds,
            adjacentEnemyIdsFor,
            positionalLanding,
            firingClause: true,
            selectorEnemyIdFor,
        }).map((id) => id ?? targetId);
        const stolen: { sourceId: string; names: string[] }[] = [];
        for (const sourceId of sources) {
            const source =
                opposingVictimById?.get(sourceId) ??
                (hasVictim && sourceId === enemy.id ? enemy : undefined);
            if (extensionImmune(sourceId) || purgeImmuneVictim(sourceId)) continue;
            // How many stacks of each STACK-STEALABLE status the source holds right now.
            // Computed HERE and passed in, rather than inside statusEngine.steal: the count
            // has to aggregate all four status stores AND evaluate aura conditions against a
            // neutral context, which is exactly what `selfBuffStacksForOwner` does. Passing
            // its answer keeps ONE aggregator and avoids a statusEngine → triggers cycle.
            // Empty for every source holding none, which is every ship but Meatshield and
            // Lionheart — so this is inert on the rest of the corpus.
            const stackStealable = new Map<string, number>();
            for (const name of STACK_STEALABLE_STATUSES) {
                const held = selfBuffStacksForOwner(statusEngine, sourceId, name);
                if (held > 0) stackStealable.set(name, held);
            }
            const names = statusEngine.steal(sourceId, recipients, count, stackStealable);
            if (names.length > 0) stolen.push({ sourceId, names });
        }
        return () => {
            // Suppressed when nothing moved, as for the top-up and `purge-performed`. Emitting
            // the NAMES rather than a count is the point of the event: this is the only
            // channel that can tell a player their Protection changed hands, and the only
            // log row — so the only fingerprint kind — a steal produces.
            for (const { sourceId, names } of stolen) {
                bus.emit({
                    type: 'steal-performed',
                    casterId: actor.id,
                    targetId: sourceId,
                    // Tithonus's clause DUPLICATES to its adjacent allies rather than
                    // splitting (owner ruling 2026-09-03), so every recipient holds the full
                    // `buffNames` set — a reader must not divide one by the other.
                    recipientIds: recipients,
                    buffNames: names,
                    round: r,
                });
            }
        };
    };

    /**
     * An on-cast purge clause: removes `count` buffs from each enemy it reaches. An 'enemy' or
     * 'all-enemies' purge reaches EVERY enemy the cast strikes: the footprint victims
     * (aoeVictimIds, supplied by the engine in positional mode from the same resolver the damage
     * uses): "purges N buffs from the enemy" on a pattern skill purges each struck enemy
     * (Sefuba's active hitting A, B and C removes a buff from all three). No wording narrows that
     * (owner rule; `aoeNarrowingPhraseTripwire.test.ts` holds the ruled phrases). A caller without
     * a footprint (non-positional) stays on the single anchor `targetId`. Each victim emits its
     * own purge-performed (Salvation/Sefuba are victim-scoped). The purge count is per victim.
     * A board-wide purge (`Ability.boardWide`) reaches its `boardWideIds` instead of the footprint.
     *
     * An 'enemy-most-buffs' purge (Lodolite's charged skill) resolves to the engine-supplied
     * enemyMostBuffsId instead of the normal positional anchor (targetId) — the reactive
     * counterpart (Rhodium, end-of-round) resolves this itself via triggers.ts and never reaches
     * this on-cast path. Falls back to the anchor when no living opposing actor carries a buff
     * (mostBuffsAmong's no-buffs-anywhere case) or for a non-positional/DPS caller that never
     * supplies enemyMostBuffsId.
     *
     * #403 R4, DELIBERATE DIVERGENCE: the DEBUFF clause path (debuffRecipients.ts) does NOT fall
     * back to the anchor when its selector fails to resolve — positional inflicts nobody,
     * non-positional keeps the bound victim. Purge keeps the anchor fall-back: it is a different
     * clause type and re-ruling it was outside #403. Every OTHER on-cast loop in this file that
     * asks the footprint question — the `bomb-countdown-reduce` loop (reduceEnemyBombs), the
     * standalone `shield-strip` loop and the `extend-status` debuff branch — resolves recipients
     * through `resolveDebuffRecipientIds`; this purge differs on purpose. If you are aligning
     * them, change this one and say so in the commit.
     *
     * A victim the cast's own hit destroyed is still purged (owner ruling 2026-10-26: Sefuba kills
     * a buffed ship, purges it and repairs). Removals reach the wreck; applications written after
     * the damage do not (#738). Every recipient was alive when the cast resolved its footprint —
     * the selectors never pick a dead ship — so a dead one here died to this cast. Every victim
     * is purged before any purge-performed is emitted, so each event carries the whole wave's
     * total (`purge-performed.waveTotal`).
     */
    const purgeStruck = (
        abTarget: Ability['target'],
        count: number | 'all',
        stripsShield: boolean | undefined,
        scope: Pick<Ability, 'boardWide' | 'targetableOnly'>
    ): { waveTotal: number; emit: () => void } => {
        if (targetId === undefined) return { waveTotal: 0, emit: () => {} };
        const footprint = boardWideIds(scope, true) ?? aoeVictimIds;
        const recipients =
            (abTarget === 'all-enemies' || abTarget === 'enemy') && footprint
                ? footprint
                : abTarget === 'enemy-most-buffs' && enemyMostBuffsId !== undefined
                  ? [enemyMostBuffsId]
                  : [targetId];
        // The anchor fallback arm drops out when there is no victim — no victim means no
        // anchor id for `vid` to match.
        const victimOf = (vid: string): CombatActor | undefined =>
            opposingVictimById?.get(vid) ?? (hasVictim && vid === enemy.id ? enemy : undefined);
        // `blocked`: the affinity disadvantage alone stopped a purge that had buffs to take.
        const removals = recipients.map((vid) => {
            const victim = victimOf(vid);
            // A purge-immune ship is never purged: nothing removed, and no affinity row either.
            if (victim?.purgeImmune === true) return { vid, victim, removed: 0, blocked: false };
            // Purge never bypasses the affinity spare, infinite Hacking included (owner 2026-12-05).
            const immune = extensionImmune(vid);
            return {
                vid,
                victim,
                removed: immune ? 0 : statusEngine.purge(vid, count),
                blocked: immune && statusEngine.removableBuffCount(vid) > 0,
            };
        });
        const waveTotal = removals.reduce((sum, x) => sum + x.removed, 0);
        return {
            waveTotal,
            emit: () => {
                // Attempt rows follow `purge-attempt-log`'s contract (events.ts).
                let logged = false;
                let waveLead = true;
                for (const { vid, victim, removed, blocked } of removals) {
                    if (blocked) {
                        bus.emit({
                            type: 'purge-attempt-log',
                            casterId: actor.id,
                            targetIds: [vid],
                            round: r,
                            reason: 'affinity',
                        });
                        logged = true;
                        continue;
                    }
                    if (removed <= 0) continue;
                    bus.emit({
                        type: 'purge-performed',
                        casterId: actor.id,
                        targetId: vid,
                        count: removed,
                        round: r,
                        waveTotal,
                        waveLead,
                    });
                    waveLead = false;
                    logged = true;
                    // I6: Lodolite legendary refit — "When this Unit Purges a buff from an enemy,
                    // it removes 100% of the enemy's shield." Gated on the parsed ability config
                    // (stripsShield), never a hardcoded ship name — see
                    // detectPurgeStripsShield/buildShipAbilities. Strips AFTER the purge resolves,
                    // on the SAME victim id. POSITIONAL-SCOPED like every other per-victim effect:
                    // in a non-positional cast opposingVictimById is absent and only the anchor
                    // resolves — the real battle sim always positions actors.
                    if (stripsShield && victim) stripShieldPct(victim, 100, bus, actor.id, r);
                }
                // A purge-immune victim gets no attempt row either.
                const attempted = removals.filter((x) => x.victim?.purgeImmune !== true);
                if (!logged && attempted.length > 0) {
                    bus.emit({
                        type: 'purge-attempt-log',
                        casterId: actor.id,
                        targetIds: attempted.map((x) => x.vid),
                        round: r,
                        reason: 'nothing-to-remove',
                    });
                }
            },
        };
    };

    /** Total buffs this cast's purges removed across every victim — the `buffs-purged-this-cast`
     *  count the post-purge extra-action re-gate reads (Tithonus). Steals never add to it. A
     *  purge written after the damage lands after that re-gate and is not counted. */
    let buffsPurgedThisCast = 0;

    // ── Removals written ahead of the damage clause ──────────────────────────────────────────
    // Clauses resolve in written order (`isRemovalBeforeDamage`): these run before the caster's
    // own stats are read below, so a buff Thresh steals counts for his hit, a debuff Sustainer
    // cleanses does not cut it, and a buff Zeolite purges is gone from the enemy when it lands.
    // The late loops (steal, purge, support pass) skip the clauses run here.
    const removalsBeforeDamage = new Set<string>();
    let ownDebuffsCleansed = false;
    for (const ab of firingSkill?.abilities ?? []) {
        if (!isRemovalBeforeDamage(firingSkill!.abilities, ab)) continue;
        removalsBeforeDamage.add(ab.id);
        const cfg = ab.config;
        if (cfg.type === 'buff-steal') {
            stealFromStruck(
                ab.target,
                cfg.count,
                cfg.grantAdjacentAllies ? [actor.id, ...(adjacentAllyIds ?? [])] : [actor.id]
            )();
        } else if (cfg.type === 'purge') {
            const wave = purgeStruck(ab.target, cfg.count, cfg.stripsShield, ab);
            buffsPurgedThisCast += wave.waveTotal;
            wave.emit();
        } else if (cfg.type === 'cleanse') {
            const removed = cleanseDebuffs(
                statusEngine,
                actor.id,
                actor,
                cfg.count,
                cfg.debuffType,
                cfg.keep
            );
            if (removed > 0) {
                ownDebuffsCleansed = true;
                if (args.healing && !healEventOnly)
                    args.healing.credit(actor.id, 'cleanseCount', removed);
                bus.emit({
                    type: 'cleanse-performed',
                    casterId: actor.id,
                    count: removed,
                    round: r,
                    targets: [actor.id],
                });
            } else {
                bus.emit({
                    type: 'cleanse-attempt-log',
                    casterId: actor.id,
                    targetIds: [actor.id],
                    round: r,
                });
            }
        }
    }
    // The caster's own debuff readings, as of now: a cleanse above removed some of what the
    // start-of-turn args describe.
    const ownDebuffsNow = ownDebuffsCleansed ? args.rereadOwnDebuffs?.() : undefined;
    const selfDebuffNamesArg = ownDebuffsNow?.selfDebuffNames ?? selfDebuffNamesIn;
    const selfDebuffCountArg = ownDebuffsNow ? ownDebuffsNow.selfDebuffCount : selfDebuffCountIn;
    const enemyAppliedFamilies = ownDebuffsNow
        ? ownDebuffsNow.enemyAppliedFamilies
        : args.enemyAppliedFamilies;

    /** Firing-slot self statuses landed ahead of the cast's landing rolls (written order): a
     *  hacking gain whose clause precedes an infliction (`beforeInflictClause` — Rys's "gains
     *  Hacking Up III …, and inflicts Speed Down II"). The status loop below skips them. A gain
     *  that cannot move the roll keeps its place there.
     *
     *  A self-state-only gate is decidable before the rolls: one reading only the caster's own
     *  debuffs (`PRE_ROLL_GATE_SUBJECTS`) is asked here, through `conditionsMet`, against the
     *  same own-debuff readings every later gate context of this cast reads (after a self-cleanse
     *  written ahead of the damage). The Major Grand's "Hacking Up III … if it has less than 2
     *  debuffs" is one. A gate on any other subject waits for its gate context in the loop below. */
    const preRollGateCtx = buildRoundContext({
        selfBuffNames: [],
        landedEnemyDebuffCount: 0,
        corrosionStacks: 0,
        infernoStacks: 0,
        bombStacks: 0,
        effectiveCritRate: 0,
        selfDebuffNames: selfDebuffNamesArg,
        selfDebuffCount: selfDebuffCountArg,
        enemyDebuffHolderCounts: enemyDebuffHolderCountsArg,
    });
    const decidableBeforeRolls = (conditions: TimedStatus['conditions']): boolean =>
        conditions.every((c) => PRE_ROLL_GATE_SUBJECTS.has(c.subject)) &&
        conditionsMet(conditions, preRollGateCtx);
    const selfStatusesBeforeRolls = new Set<TimedStatus>();
    if (hasVictim) {
        for (const status of timedSelfBySlot) {
            if (
                status.sourceSlot === action &&
                status.beforeInflictClause === true &&
                status.afterDamageClause !== true &&
                decidableBeforeRolls(status.conditions) &&
                (status.payload.parsedEffects.hacking ?? 0) !== 0
            ) {
                applyTimedSelfStatus(status);
                selfStatusesBeforeRolls.add(status);
            }
        }
    }
    // The landing chance is hacking-vs-THIS-VICTIM's-security. With no victim there is no
    // security to beat and nothing that could receive a debuff, so the chance is 0 — NOT "vs a
    // defender with default security", which is what handing the ghost to this call computed.
    const liveLandingChance = hasVictim
        ? liveDebuffLandingChance(statusEngine, selfBuffLookup, actor, enemy, landingAffinityMod)
        : 0;
    // Block Debuff: an immune turn-target auto-resists every timed/persistent application.
    // Computed ONCE per turn (the turn target `enemy` is fixed for this turn); the DoT path
    // reuses it.
    // No victim ⇒ nobody is carrying Block Debuff against this cast, so `false`. This
    // also makes the Block-Debuff DoT branch further down provably unreachable on a no-victim turn.
    const targetImmuneToDebuffs = hasVictim
        ? targetCarriesBlockDebuff(statusEngine, enemy.id, enemy)
        : false;
    // Turn-local landing decision: an immune target auto-resists (return false WITHOUT drawing
    // the gate, so the existing resist branches record it); otherwise 'apply' (affinity) lands
    // unless at an affinity disadvantage (UNCHANGED rule); 'inflict' (and unmarked) draws the
    // runtime's deterministic gate against the LIVE chance. Replaces the runtime's pre-baked
    // `landsTimedEnemyApplication` so every 'inflict' draw — the playerTurn timed loop, the
    // status-engine sourceFired hook, and the reactive (triggers.ts) path — uses the live value
    // uniformly.
    // With NO VICTIM nothing lands, and it does so WITHOUT drawing the gate — a phantom
    // draw against a 0 chance (makeRateGate draws unconditionally, rateAccumulator.ts) would
    // shift the deterministic schedule of every later real application for no reason.
    //
    // #413: the decision now reports WHICH of the three arms answered, because only the third one
    // draws the hacking-vs-security gate and only a drawn-and-failed gate procs an on-resist
    // reaction. `viaRoll` is produced HERE, at the point of decision, and travels with the answer
    // — re-testing `targetImmuneToDebuffs`/affinity at the emit site would be a second copy of
    // this ternary, free to drift from it.
    //
    // DRAWS. Call this (or its boolean wrapper) exactly ONCE per application: the `inflict` arm
    // consults `debuffLandingGate`, which advances the deterministic rate accumulator, so a second
    // call to "just check" would shift the schedule of every later application.
    // `blockDebuffPendingFor` is read per application, not snapshotted with
    // `targetImmuneToDebuffs`: a Firewall proc on this cast's earlier debuff blocks the rest (R149).
    const decideTimedEnemyApplicationLive = (application?: 'inflict' | 'apply'): LandingDecision =>
        !hasVictim || targetImmuneToDebuffs || blockDebuffPendingFor?.(enemy.id) === true
            ? { landed: false, viaRoll: false }
            : application === 'apply'
              ? { landed: !landingAtDisadvantage, viaRoll: false }
              : { landed: debuffLandingGate(liveLandingChance), viaRoll: true };
    /** Boolean face of `decideTimedEnemyApplicationLive` for the callers that do not need to know
     *  whether a roll was drawn. Defined in terms of it so the two can never disagree — and it
     *  DRAWS just the same, so a caller uses one or the other, never both. */
    const landsTimedEnemyApplicationLive = (application?: 'inflict' | 'apply'): boolean =>
        decideTimedEnemyApplicationLive(application).landed;
    /** The CAST path's per-victim landing decision (the positional apply loop's victims).
     *
     *  DELIBERATELY NOT THE SAME as the reactive path's `reactiveLandingChanceFor` (engine.ts), and a
     *  future reader should not "unify" them: this one honours `affinityModsVsVictim` — the
     *  `forceOutgoingAdvantage` / defensive-override resolution — because those are TURN-SCOPED CAST
     *  concepts, live only while this actor's own cast is resolving. The reactive resolver
     *  deliberately takes the base `computeAffinityModifiers` matchup instead, matching its own
     *  sibling (the reactive `'apply'` arm's `getAffinityMatchup`), because a reaction fires outside
     *  any cast and has no override in scope. Same formula, different affinity input, on purpose. */
    const decideDebuffOnVictim = (
        application: 'inflict' | 'apply' | undefined,
        victim: CombatActor
    ): LandingDecision => {
        // #413: same three arms, same `viaRoll` contract as the turn-scoped twin above — only the
        // final `debuffLandingGate` call draws, and only it can produce a proc-worthy resist.
        if (
            targetCarriesBlockDebuff(statusEngine, victim.id, victim) ||
            blockDebuffPendingFor?.(victim.id) === true
        ) {
            return { landed: false, viaRoll: false };
        }
        // Per-victim affinity honours the override (offensive advantage / this victim's
        // defensive override) before falling back to the real matchup.
        const victimAffinityMod = affinityModsVsVictim(victim).damageModifier;
        if (application === 'apply') {
            return {
                landed: victimAffinityMod >= 0 || landsDespiteAffinity(actor),
                viaRoll: false,
            };
        }
        const chance = liveDebuffLandingChance(
            statusEngine,
            selfBuffLookup,
            actor,
            victim,
            victimAffinityMod
        );
        return { landed: debuffLandingGate(chance), viaRoll: true };
    };
    // Publish this turn's chance onto the runtime. It is a CAST-PATH value: the chance THIS actor's
    // own turn target resists, for THIS turn.
    //
    // The REACTIVE path does NOT draw against this value. It resolves its own per-victim chance
    // (`TriggerDrainContext.liveDebuffLandingChanceFor`) against the enemy it is actually
    // inflicting on, and falls back here only when that resolver declines. Sharing a cast-derived
    // number with the reactive path is the DEFECT the split exists to prevent: an enemy shoots
    // Flamel, and the roll must be Flamel's hacking vs THAT ship's security, not vs whatever
    // Flamel last aimed its own skill at.
    //
    // THE `hasVictim` GUARD IS LOAD-BEARING. With no victim `liveLandingChance` is correctly 0
    // ("there is no enemy whose security to beat"), but publishing that 0 poisons every later
    // reader of the field: an ally-targeted supporter publishes 0 and its on-damaged retaliation
    // then auto-resists forever. So a no-victim turn publishes NOTHING and the field keeps the
    // last chance this actor computed against a real victim.
    //
    // The guard is CORPUS-INERT — no shape the suite can build reaches it, because triggers.ts
    // carries no victimless fallback to the `?? owner.liveDebuffLandingChance` tails — but it is
    // NOT structurally unreachable: the field still has readers and shipped ships carry the arming
    // shape (an ally-side active target), so it is one refactor from mattering again. Because an
    // inert guard is exactly what a simplification deletes unopposed, the line is fenced by
    // `dynamicLanding.test.ts`'s 'a no-victim turn does not publish a landing chance'.
    //
    // GUARD rather than DROP the write: the field still has readers (the reactive fallbacks), and
    // dropping it would push those rows from a real cast-derived chance to a flat `?? 1` — new
    // movement for no gain. The guard suppresses only the poisoned value.
    if (hasVictim) runtime.liveDebuffLandingChance = liveLandingChance;
    // Point the status engine's sourceFired landing hook at THIS actor's live closure for the
    // duration of this turn (it is invoked synchronously inside sourceFired below).
    // #413: `sourceFired` hands back only the buffNames it rejected, so the CAUSE of each
    // rejection would be lost between this hook and the resist emit below. Record it here, at the
    // decision, instead of re-deriving `buff.application` at the emit — the same single-source rule
    // `LandingDecision` exists for. Keyed by buffName because that is the only identity
    // `resistedEnemy` carries; a name repeated within one `sourceFired` call is the same buff
    // definition and therefore the same `application`, so the two entries cannot disagree.
    const scheduledResistViaRoll = new Map<string, boolean>();
    statusEngine.setLandsTimedEnemyApplication((buff) => {
        const decision = decideTimedEnemyApplicationLive(buff.application);
        if (!decision.landed) scheduledResistViaRoll.set(buff.buffName, decision.viaRoll);
        return decision.landed;
    });
    statusEngine.setSkipsTimedEnemyApplication(
        (buff) => hasVictim && immuneToEnemyStatus(enemy, buff.buffName, buff.parsedEffects)
    );

    // Per-round buff totals from the status engine. This actor notifies the
    // engine of its REAL fired slot this round (action-fed: scheduled timed
    // buffs key off the actual cadence, not a predicted schedule), then we read
    // the snapshot. No decrement here — that lives in each owner's Post Turn
    // (statusEngine.decrementPlayer/decrementEnemy, called after this actor's turn block).
    // sourceFired returns the buffNames of any TIMED enemy applications the
    // landing hook rejected this round (drawn once at application).
    // NOTE: sourceFired(runtime.actor.id, …) is keyed on the ACTING source, so it is already
    // correct for a walked team actor — it applies that source's own manual lists.
    const { resistedEnemy: resistedScheduledTimedNames, appliedEnemy: appliedScheduledTimedNames } =
        statusEngine.sourceFired(actor.id, action === 'charged' ? 'charge' : 'active', r);
    // Emit debuff-applied ONCE per landed timed enemy application (discrete-infliction event).
    // This is this actor's scheduled timed debuffs path. The ability timed path emits below.
    // Fenced on the victim — the event names the victim that received the debuff, and a
    // no-victim turn has none. The list is provably empty there anyway: the landing hook sourceFired
    // just consulted (`landsTimedEnemyApplicationLive`) rejects every application with no victim.
    if (hasVictim) {
        for (const { buffName, application } of appliedScheduledTimedNames) {
            emitDebuffApplied(actor.id, buffName, enemy.id, application);
        }
    }
    // The snapshot's `activeEnemyDebuffs` is the side-wide SCHEDULED bucket: the DPS calculator's
    // "enemy debuffs" picks (focus and team), which only the PLAYER side puts on the enemy. An
    // enemy-side actor's turn reads none of it — no fold into its hits, no landing roll against
    // the player, no resist — so it also publishes an empty `scheduledEnemyEffects`, which its
    // counters and procs read. Its own kit's debuffs ride the per-victim ability stores instead.
    const ownSnapshot = statusEngine.snapshot(actor.id);
    const entry = actor.side === 'enemy' ? { ...ownSnapshot, activeEnemyDebuffs: [] } : ownSnapshot;

    // Effective crit rate from a given crit-buff total, clamped by affinity.
    // Gate/context estimates use representative scalars. The actual
    // per-hit roll below uses realAffinityCappedCrit when deferAbilityPerformedToEngine.
    // Cap/penalty honour the forced-affinity override (effAffinity* equal the runtime
    // scalars when no override is active).
    // "This Unit's attacks always critically hit" (`CombatActor.alwaysCrits`) pins every crit
    // rate below at 100, past any affinity cap or crit debuff (owner ruling 57).
    const alwaysCrits = actor.alwaysCrits === true;
    const cappedCrit = (critBuffTotal: number) =>
        alwaysCrits
            ? 100
            : Math.min(
                  effAffinityCritCap,
                  Math.max(0, crit + critBuffTotal - effAffinityCritPenalty)
              );

    const realAffinityCappedCrit = (critBuffTotal: number) => {
        if (alwaysCrits) return 100;
        // The anchor's real matchup, overridden when this cast forces affinity.
        // With no victim there is no matchup, so this reads the neutral cap/penalty (see
        // affinityModsVsVictim). Inert on that path — no victim means no hit to roll a crit for.
        const { critCap, critPenalty } = affinityModsVsVictim(enemy);
        return Math.min(critCap, Math.max(0, crit + critBuffTotal - critPenalty));
    };

    // --- Scheduled (manual + team) statuses ---
    // Scheduled self-buff names + totals.
    const scheduledSelfBuffNames = entry.activeSelfBuffs
        .filter((ab) => ab.stacks === undefined || ab.stacks > 0)
        .map((ab) => ab.buffName);
    // Scheduled manual + team self buffs, one instance per named family. The final fold
    // (effectiveDamageStatsOf) reads them together with the ability statuses as `selfNamedBuffs`;
    // `scheduledTotals` only seeds the crit gate estimates (cappedCrit) that read a partial crit
    // total before the ability statuses resolve.
    const scheduledSelfBuffs = strongestPerFamily(
        expandScheduledSelfBuffs({
            activeSelfBuffs: entry.activeSelfBuffs,
            selfBuffLookup,
        })
    );
    const scheduledTotals = resolveSelfBuffTotals(scheduledSelfBuffs);
    // Non-named additive terms for the final fold (`effectiveDamageStatsOf`'s `extras`): the
    // squad-leader baseline here, the enemy-applied shadowing delta at the late fold.
    // preFight: attackPct → the attack buff (it adds with Attack Up/Down, R200),
    // outgoingHeal/incomingHeal → the heal buffs. All three flow through effectiveDamageStatsOf
    // into the existing consumers (damage assembly, heal block, turnCtx, positionalScalars) as
    // additive pct points. preFight.outgoingDamage is NOT a buff: it is its own factor
    // (`outgoingSeparateFactor`, R199). outgoingCritDamage is deliberately NOT folded
    // (crit-conditional damage modifier — consumed at the engine's crit-family sites, never via
    // critDamageBuff/effectiveDamageStatsOf). Absent → nothing is folded.
    const extras = calculateBuffTotals([]);
    if (args.preFight) {
        extras.attackBuff += args.preFight.attackPct;
        extras.outgoingHealBuff += args.preFight.outgoingHeal;
        extras.incomingHealBuff += args.preFight.incomingHeal;
    }
    // The enemy-APPLIED heal fold does NOT belong here beside `preFight` (#367/#396). It lives in
    // the late shadowing block (search `enemyAppliedFamilies`): the locked rule is
    // highest-tier-wins ACROSS the self/enemy boundary, so the comparison needs this actor's own
    // named statuses from BOTH the scheduled list and `abilitySelfEffects` — and
    // `abilitySelfEffects` does not exist yet at this point in the turn. Nothing between here and
    // there reads `incomingHealBuff` or `outgoingHealBuff`.
    // Partial crit-buff total for the gate estimates: starts at the scheduled list, then is
    // replaced by the family-reduced scheduled + ability total before the modifier gate at the
    // modifierCtx.
    let critBuffForGates = scheduledTotals.critBuff;
    // Parallel PRE-modifier critDAMAGE (crit power) estimate — layers 1+2+3, mirroring
    // critBuffForGates above. Feeds modifierCtx.selfCritPower (Wildfire's "for every 10%
    // crit power" dotDamage scaling) without a self-referential dependency on dmgStats
    // (which is computed FROM modifierCtx, further down). Exact for Wildfire (its own
    // ability only touches the dotDamage channel, never critDamage), same documented
    // approximation as critBuffForGates for any OTHER self-crit-gated modifier condition.
    let critDamageForGates = scheduledTotals.critDamageBuff;

    // Per-round landing roll, drawn ONCE and memoized across this round's
    // consumers (the RECURRING/aura partition, DoT landing, and — through
    // `scheduledEnemyEffects` — the positional per-victim damage read; a second draw would
    // let the reporting and damage channels disagree about the same debuff). Lazy so the
    // single draw is taken only when something actually needs it — TIMED
    // applications gate at application time and do NOT re-draw here, so a
    // round with no recurring/aura enemy content and no DoTs takes no draw
    // (preserving the deterministic schedule for application-only fixtures).
    let roundDebuffLandedValue: boolean | undefined;
    const roundDebuffLanded = (): boolean => {
        if (roundDebuffLandedValue === undefined) {
            roundDebuffLandedValue = debuffLandingGate(liveLandingChance);
        }
        return roundDebuffLandedValue;
    };

    // Partition the scheduled-status snapshot. TIMED scheduled statuses (numeric
    // turnsRemaining) already drew their landing roll at application — fold them
    // unconditionally. RECURRING/always/accumulating statuses ('recurring') are
    // conceptually re-applied each round — re-roll them via resolveEnemyDebuffs.
    // A status the victim is control-immune to is never re-applied: no roll, no resist, no landing
    // (`controlImmunityBlocks`).
    const recurringEnemySnap = entry.activeEnemyDebuffs.filter(
        (ab) =>
            ab.turnsRemaining === 'recurring' &&
            !(
                hasVictim &&
                immuneToEnemyStatus(
                    enemy,
                    ab.buffName,
                    enemyDebuffLookup.get(ab.buffName)?.[0]?.parsedEffects
                )
            )
    );
    const timedEnemySnap = entry.activeEnemyDebuffs.filter(
        (ab) => ab.turnsRemaining !== 'recurring'
    );
    const recurringEnemy = resolveEnemyDebuffs({
        // A recurring/aura enemy debuff is conceptually re-applied to the opposing side
        // every round. With no victim it re-applies to nobody, so the fold is handed an EMPTY list:
        // nothing folds, nothing lands, nothing resists, and no landing draw is taken. Fencing the
        // INPUT (rather than the resist emit) is what makes "the clause does not happen" a single
        // code path — and it leaves the emit closure below unreachable on that path. Mirrors the
        // ability-sourced aura loop further down, which is fenced the same way.
        activeEnemyDebuffs: hasVictim ? recurringEnemySnap : [],
        enemyDebuffLookup,
        affinityDisadvantage: landingAtDisadvantage,
        roundDebuffLanded,
        emitResisted: (buffName, viaLandingRoll) => {
            // Unreachable with no victim (empty input above). Guarded rather than defaulted so the
            // event can never name a phantom victim.
            if (hasVictim) emitDebuffResisted(buffName, enemy.id, viaLandingRoll);
        },
        // No emitApplied: recurring/aura per-round re-applications are NOT discrete inflictions.
    });
    const timedScheduledEnemy = foldTimedEnemyDebuffs({
        timedEnemyDebuffs: timedEnemySnap,
        enemyDebuffLookup,
        // No emitApplied: timed debuffs already emitted debuff-applied at application time
        // (sourceFired appliedEnemy path); there is no per-round re-emission.
    });
    // Scheduled timed applications the landing hook rejected this round: synthesize
    // a resisted ActiveBuff carrying the would-be duration (skillDuration) and emit.
    // With no victim there was nothing for a scheduled timed application to land ON, so
    // there is also nothing that RESISTED one — synthesizing resist rows and events here would
    // report a victim resisting a debuff when there is no victim. (The name list is non-empty on
    // that path only because `landsTimedEnemyApplicationLive` answers "does not land" for every
    // application; see its no-victim arm. It is still consulted below to SUPPRESS `control-applied`
    // for an enemy-targeted control, which is the correct outcome — nothing was controlled.)
    const resistedScheduledTimed: ActiveBuff[] = hasVictim
        ? synthesizeResisted(resistedScheduledTimedNames, enemyDebuffLookup, (buffName) =>
              // `?? false` is the conservative arm, not a shrug: a name in `resistedEnemy` that the
              // landing hook never recorded did not come from a drawn gate as far as this turn can
              // tell, and an unproven roll must not proc an on-resist reaction.
              emitDebuffResisted(buffName, enemy.id, scheduledResistViaRoll.get(buffName) ?? false)
          )
        : [];
    // DELIBERATELY NOT FENCED ON THE VICTIM (ruled by the owner at review): unlike the
    // recurring fold above, `foldTimedEnemyDebuffs` reads scheduled TIMED statuses already sitting
    // in the store, and on a no-victim turn `targetId` is undefined so the statusEngine resolves
    // them against DEFAULT_ENEMY_TARGET — i.e. they still fold from the phantom-target store. That
    // is accepted as-is: the side-wide scheduled `__enemy__` channel legitimately survives as a
    // modelling assumption, the fold is inert today (a no-victim cast deals no damage, so the only
    // reachable effect is the round's display list and `landedEnemyDebuffCount`), and fencing it
    // would risk unmeasured movement.
    // MEASURED INERT: a console.error probe on this fold and on the `timedAbilityEnemy` loop
    // below, run over the whole suite, fired zero times — nothing folds from the phantom
    // `__enemy__` store on a no-victim turn anywhere. So the modelling assumption is not merely
    // sanctioned, it is unexercised, and this fold is a no-op on these turns.
    // The same ruling covers the `timedAbilityEnemy` loop further down (see its own note).
    //
    // Combined scheduled enemy effect/landed/resisted lists. Recurring/always/
    // accum first, then timed — matching snapshot()'s own iteration order
    // (alwaysSnap, accumSnap, timed map), which the all-landing golden fixtures pin.
    const scheduledEnemy = {
        roundEnemyDebuffs: [
            ...recurringEnemy.roundEnemyDebuffs,
            ...timedScheduledEnemy.roundEnemyDebuffs,
        ],
        landedEnemyDebuffs: [
            ...recurringEnemy.landedEnemyDebuffs,
            ...timedScheduledEnemy.landedEnemyDebuffs,
        ],
        resistedEnemyDebuffs: [...recurringEnemy.resistedEnemyDebuffs, ...resistedScheduledTimed],
    };

    // --- In-loop ability statuses with live condition gating ---
    // Single forward pass (spec determinism rule): build a pre-application gate
    // context → gate+apply this round's TIMED enemy debuffs → recount → gate+apply
    // TIMED self buffs → collect effective ability statuses and fold their payloads
    // exactly where scheduled buffs fold.

    // "Already active" ability self statuses (window-persisting timed + accumulated)
    // are visible to the gate; auras are gated themselves, so they don't pre-seed names.
    const priorAbilitySelf = statusEngine.timedAbilityStatuses('self', actor.id);
    const priorAbilitySelfNames = priorAbilitySelf.map((s) => s.active.buffName);
    /** The same buffs as the two name lists above, counted one per stack (R37). */
    const priorSelfBuffCount = buffStackCountWithLedger(statusEngine, actor.id, [
        ...entry.activeSelfBuffs.filter((ab) => ab.stacks === undefined || ab.stacks > 0),
        ...priorAbilitySelf,
    ]);

    // (a) Pre-application gate context (before ability debuffs land). effectiveCritRate uses
    // the scheduled crit buff only (modifiers/ability buffs not yet folded), and NO roundCrit
    // — buff gates use the probability tier like modifierCtx, so a self-crit gate read here
    // passes whenever the crit rate is non-zero. A crit-gated TIMED SELF status is therefore not
    // gated against this ctx (or postDebuffGateCtx): the timed-self loop decides it after the hit,
    // on `anyVictimCrit`, in every mode — a grant needs a real crit.
    // "N or more debuffs" on an enemy counts every debuff on THAT enemy: its own per-target
    // statuses, unioned by name with the scheduled channel (in the DPS calculator, the debuffs
    // the user configured on its one enemy; empty in battle), plus — inside buildRoundContext —
    // its DoT stacks (`dotReadings`). A caller with no reading for the enemy counts the scheduled
    // channel alone.
    const scheduledLandedNames = scheduledEnemy.landedEnemyDebuffs.map((b) => b.buffName);
    const landedDebuffCountOn = (reading: RecipientGateReading | undefined): number =>
        reading === undefined
            ? namedDebuffCount(scheduledEnemy.landedEnemyDebuffs)
            : reading.statusDebuffCount +
              new Set(scheduledLandedNames.filter((n) => !reading.statusDebuffNames.includes(n)))
                  .size;
    const preDebuffGateInput: Parameters<typeof buildRoundContext>[0] = {
        // Live adjacency / kill counts (Panguan, Centurion, Judge) — see `liveCountCtx`.
        ...liveCountCtx,
        selfBuffNames: [...scheduledSelfBuffNames, ...priorAbilitySelfNames],
        selfBuffCount: priorSelfBuffCount,
        landedEnemyDebuffCount: landedDebuffCountOn(targetGateReading),
        ...dotReadings(boundTargetDoTs),
        effectiveCritRate: damageNoCrit ? 0 : cappedCrit(critBuffForGates),
        enemyType,
        enemyHpPct,
        // The DoT counts above are all 0 on a no-victim turn (see the `corrosionEntries
        // = []` default note at this function's destructure), which is ALSO what a real victim
        // with no debuffs/DoTs looks like — the sum alone cannot tell the two apart. `hasVictim`
        // is the same discriminator every other victim-derived field in this ctx already uses
        // (victimStatGateCtx/victimShieldGateCtx below).
        noOpposingVictim: !hasVictim,
        selfHpPct: selfHpPctArg,
        targetHpPct: targetHpPctArg,
        targetRepairedThisRound: targetRepairedThisRoundArg,
        wasHitThisRound: wasHitThisRoundArg,
        enemyBuffNames: enemyBuffNamesArg,
        enemyBuffCount: enemyBuffCountArg,
        debuffedEnemyCount: debuffedEnemyCountArg,
        enemyDebuffHolderCounts: enemyDebuffHolderCountsArg,
        enemyDebuffNames: enemyDebuffNamesArg,
        selfDebuffNames: selfDebuffNamesArg,
        selfDebuffCount: selfDebuffCountArg,
        turnsTaken: actor.turnsTaken,
        // Owner-vs-target stat comparison. REQUIRED here (not just at the payload
        // hard-gate `ctx` further down) — this is the gate for TIMED ENEMY DEBUFF application
        // (the per-recipient gate in `landStatusOnRecipients`, via `recipientGateCtx`), which is
        // how Bayah's crit-power-gated Stasis INFLICT actually lands (the `type:'control'` twin
        // only drives the `control-applied` reaction event, not the debuff status itself). Same live actor/enemy sourcing as `ctx` (team-symmetric,
        // DPS-safe); selfCritPower is a layer-1-only estimate here (critDamageForGates hasn't
        // folded layers 2+3 yet at this point in the turn) — matching this ctx's existing
        // effectiveCritRate, which is the same partial-fold convention.
        selfSpeed: liveSelfSpeed(),
        selfCurrentHp: actor.currentHp,
        selfCritPower: critDamage + liveSelfCritDamageBuff(),
        // Omitted entirely when there is no victim — see victimStatGateCtx.
        ...victimStatGateCtx(enemy),
        // The caster's own shield-presence gate, live-derived from
        // actor.shieldPool (SAME field/derivation as modifierCtx's selfShielded below) — REQUIRED
        // here because THIS ctx (not modifierCtx) gates the TIMED ENEMY DEBUFF application just
        // below (the per-recipient gate in `landStatusOnRecipients`). APEX's
        // charged Disable ("If this Unit has an active shield, the primary target is inflicted
        // with Disable") is a self-shield-gated NAMED debuff — without this field, selfShielded
        // defaults false here (buildRoundContext's DPS-safe default) and the debuff would never
        // land regardless of the caster's real shieldPool, which is just as wrong as the
        // original unconditional-inflict bug this task fixes.
        selfShielded: actor.shieldPool > 0,
        // Max HP is static for the fight (`maxHp`, the same figure engine.ts's isSelfShieldFull
        // reads at drain time). Kept on this ctx so a future on-cast gate on this subject fires
        // rather than reading the DPS-safe `false` default.
        selfShieldFull: maxHp > 0 && actor.shieldPool >= maxHp,
        // Malvex charged Barrier: the TARGET's shield-presence gate — derivation, PRE-strip reading
        // and the no-victim answer all documented on victimShieldGateCtx.
        ...victimShieldGateCtx(enemy),
    };
    const preDebuffGateCtx = buildRoundContext(preDebuffGateInput);

    /** The gate context a cast enemy status's `conditions` are asked against for ONE recipient
     *  (owner rulings 3 and 4: a per-enemy gate is checked per struck enemy). The bound target
     *  reads `preDebuffGateCtx` itself. Every other recipient reads the same caster half with
     *  the victim half re-pointed at that enemy: its DoT containers, HP, stats and shield straight
     *  off the actor, and the engine-derived rest from `recipientGateReadings`. Built here, once,
     *  before the first clause lands: it is every recipient as it stood before the cast, the same
     *  causality the bound target's pre-cast readings give it. A count gate written after a
     *  same-skill infliction adds that infliction's landings on top (`statusGateOverlay`, R29).
     *
     *  Side-wide subjects (the opposing buff-name union, the debuffed-enemy count, the destroyed
     *  count) and the caster's own subjects read the same answer for every recipient. `enemyType`
     *  is the recipient's own role class, falling back to the fight-wide class like the bound
     *  target's (see `RecipientGateReading.role`).
     *
     *  Built only when this cast has something to ask: a gated enemy status in the firing slot,
     *  a self gain (firing or passive slot) whose gate reads the struck enemies, or a gated control (its per-recipient emission reads these too). A recipient with no
     *  context reads the bound target's — outside positional runs (no readings) the bound target
     *  is the only recipient, and inside one every living opposing actor has a reading. */
    const recipientGateCtxById = new Map<string, ConditionContext>();
    if (
        hasVictim &&
        recipientGateReadings &&
        opposingVictimById &&
        (timedEnemyBySlot.some((s) => ridesThisCast(s) && s.conditions.length > 0) ||
            timedSelfBySlot.some(
                (s) => ridesThisCast(s) && (s.perHit === true || readsStruckEnemy(s.conditions))
            ) ||
            [...(firingSkill?.abilities ?? []), ...(passiveSkill?.abilities ?? [])].some(
                (a) => isAnyStruckSelfGain(a) || isEveryStruckSelfGain(a)
            ) ||
            controlAbilitiesFromSkill(firingSkill).some((c) => c.conditions.length > 0))
    ) {
        for (const [id, reading] of recipientGateReadings) {
            const v = opposingVictimById.get(id);
            if (v === undefined || id === enemy.id) continue;
            const vHp = reading.enemyHp;
            recipientGateCtxById.set(
                id,
                buildRoundContext({
                    ...preDebuffGateInput,
                    landedEnemyDebuffCount: landedDebuffCountOn(reading),
                    ...dotReadings(v),
                    // Same derivation as `enemyHpPct` above.
                    enemyHpPct:
                        vHp > 0 ? Math.max(0, 100 * (1 - Math.max(0, vHp - v.currentHp) / vHp)) : 0,
                    targetRepairedThisRound: reading.targetRepairedThisRound,
                    enemyType: reading.role ?? fightWideEnemyType,
                    // Sentinels mirror the bound target's: absent there → absent here.
                    enemyDebuffNames:
                        enemyDebuffNamesArg === undefined ? undefined : reading.enemyDebuffNames,
                    enemyBuffCount:
                        enemyBuffCountArg === undefined ? undefined : reading.enemyBuffCount,
                    ...(liveCountCtx.enemyAdjacentCount !== undefined && adjacentEnemyIdsFor
                        ? { enemyAdjacentCount: adjacentEnemyIdsFor(id).length }
                        : {}),
                    ...victimStatGateCtx(v),
                    ...victimShieldGateCtx(v),
                })
            );
        }
    }
    const recipientGateCtx = (victim: CombatActor): ConditionContext =>
        hasVictim && victim.id === enemy.id
            ? preDebuffGateCtx
            : (recipientGateCtxById.get(victim.id) ?? preDebuffGateCtx);
    /** The enemies this cast strikes besides the bound target: the footprint's other living
     *  victims on a positional cast; none on a single-target (Pattern-Base) or DPS cast. */
    const otherStruckVictims: CombatActor[] =
        hasVictim && positionalLanding && aoeVictimIds && opposingVictimById
            ? aoeVictimIds
                  .filter((id) => id !== enemy.id)
                  .map((id) => opposingVictimById.get(id))
                  .filter((v): v is CombatActor => v !== undefined)
            : [];
    /** `c` with its named-buff reading narrowed to `buffNames` — one struck enemy's own buffs in
     *  place of the side-wide union (R23). Unchanged when that enemy has no reading (a
     *  non-positional caller). */
    const withStruckBuffNames = (
        c: ConditionContext,
        buffNames: string[] | undefined
    ): ConditionContext => (buffNames ? { ...c, enemyBuffNames: buffNames } : c);
    /** The bound target as a struck-enemy gate sees it: `anchorCtx` reading the target's own
     *  buffs. */
    const struckAnchorCtx = (anchorCtx: ConditionContext): ConditionContext =>
        withStruckBuffNames(anchorCtx, targetGateReading?.buffNames);
    /** A struck enemy OTHER than the bound target as a gate sees it: `anchorCtx`'s caster half
     *  with that enemy's own victim half (`recipientGateCtx`, read before the cast's own
     *  landings) and its own buffs. */
    const otherStruckCtx = (v: CombatActor, anchorCtx: ConditionContext): ConditionContext =>
        withStruckBuffNames(
            withVictimHalf(anchorCtx, recipientGateCtx(v)),
            recipientGateReadings?.get(v.id)?.buffNames
        );
    /** The context of the first enemy the cast strikes — the bound target first — that passes
     *  `conditions`, or undefined when none does. A self gain gated on "the target" fires ONCE
     *  when ANY struck enemy qualifies (owner rulings R17, R23). */
    /** `adjust` re-reads one struck enemy's context before its gate is asked — the cast's own
     *  earlier-written landings on that enemy (`castLandingsOverlay`, R29). */
    const anyStruckVictimCtx = (
        conditions: Ability['conditions'],
        anchorCtx: ConditionContext,
        adjust: (c: ConditionContext, victimId: string) => ConditionContext = (c) => c
    ): ConditionContext | undefined => {
        const anchor = hasVictim
            ? adjust(struckAnchorCtx(anchorCtx), enemy.id)
            : struckAnchorCtx(anchorCtx);
        if (conditionsMet(conditions, anchor)) return anchor;
        for (const v of otherStruckVictims) {
            const c = adjust(otherStruckCtx(v, anchorCtx), v.id);
            if (conditionsMet(conditions, c)) return c;
        }
        return undefined;
    };
    const anyStruckVictimMeets = (
        conditions: Ability['conditions'],
        anchorCtx: ConditionContext,
        adjust?: (c: ConditionContext, victimId: string) => ConditionContext
    ): boolean => anyStruckVictimCtx(conditions, anchorCtx, adjust) !== undefined;
    /** Whether EVERY enemy the cast strikes passes `conditions` — the bound target against
     *  `anchorCtx`, each other struck enemy against its own context (R24). */
    const everyStruckVictimMeets = (
        conditions: Ability['conditions'],
        anchorCtx: ConditionContext
    ): boolean =>
        conditionsMet(conditions, struckAnchorCtx(anchorCtx)) &&
        otherStruckVictims.every((v) => conditionsMet(conditions, otherStruckCtx(v, anchorCtx)));

    // ── The cast's DoT landings, decided once ─────────────────────────────────────────────────
    // Step 3 (the bound target) and the covered-enemy loop after it apply this cast's DoTs. Their
    // landing rolls are decided HERE, once per enemy, by whoever asks first: normally Step 3 and
    // the loop, at their usual point; earlier only when a count gate written after a DoT clause
    // needs to know what that clause landed (`castLandingsOverlay`, R29). Nothing else asks early,
    // so every other cast draws in its old order.
    //
    // The DoTs are known ahead of Step 3 only when no DoT clause carries a gate: then the payload
    // gating keeps every one of them and `dotsConfig` equals the firing skill's own DoTs.
    const firingDotAbilities = (firingSkill?.abilities ?? []).filter(
        (a) => a.type === 'dot' && a.config.type === 'dot'
    );
    const dotsKnownAhead: DoTApplicationConfig | undefined = firingDotAbilities.every(
        (a) => gateConditions(a).length === 0
    )
        ? dotsFromSkill(firingSkill)
        : undefined;
    /** The enemies besides the bound target each of `dots` reaches (`skill` holds their
     *  abilities). Recipients follow the DoT ability's own `target` through
     *  `resolveDebuffRecipientIds`, the resolver every direct enemy clause uses (each is a firing
     *  clause):
     *  - 'enemy' / 'all-enemies' → every enemy the cast strikes (`aoeVictimIds`; owner ruling, an
     *    AoE-pattern skill's effects reach every enemy in the pattern). With no footprint
     *    (non-positional / DPS) it resolves to the primary alone, as it does on a single-target
     *    pattern — so those casts reach nobody here and draw nothing extra.
     *  - the adjacency scopes (Asphyxiator's active Inferno) → the primary's board-neighbours;
     *    'adjacent-enemies' never reaches the primary at all.
     *  - any other target (an enemy selector) stays on the primary alone. */
    const coveredDotsFor = (
        skill: Skill | undefined,
        dots: DoTApplicationConfig
    ): Map<string, DoTApplicationConfig> => {
        const covered = new Map<string, DoTApplicationConfig>();
        if (targetId === undefined) return covered;
        // `dotsFromSkill` maps the skill's `dot` abilities in order, one entry each, so the i-th
        // entry is the i-th of these (tripwire: `dotsFromSkillPairing.corpus.test.ts`).
        const dotAbilities = (skill?.abilities ?? []).filter(
            (ab) => ab.type === 'dot' && ab.config.type === 'dot'
        );
        for (const [i, dot] of dots.entries()) {
            const abTarget = dotAbilities[i]?.target;
            if (
                abTarget !== 'enemy' &&
                abTarget !== 'all-enemies' &&
                abTarget !== 'adjacent-enemies' &&
                abTarget !== 'target-and-adjacent-enemies'
            )
                continue;
            const recipients = resolveDebuffRecipientIds({
                abTarget,
                anchorId: targetId,
                aoeVictimIds,
                adjacentEnemyIdsFor,
                positionalLanding,
                firingClause: true,
                selectorEnemyIdFor,
            });
            for (const rid of recipients) {
                if (rid === undefined || rid === targetId) continue;
                // A DoT-immune enemy is never attempted (`immuneToDot`).
                if (immuneToDot(opposingVictimById?.get(rid), dot.type)) continue;
                const list = covered.get(rid);
                if (list) list.push(dot);
                else covered.set(rid, [dot]);
            }
        }
        return covered;
    };
    /** The enemies besides the bound target each of `skill`'s Echoing Burst (`accumulate-detonate`)
     *  clauses reaches, with the accumulators each receives. Recipients resolve exactly as
     *  `coveredDotsFor`'s do, from each clause's own `target`. */
    const coveredAccumulatorsFor = (
        skill: Skill | undefined
    ): Map<string, { turns: number; pct: number }[]> => {
        const covered = new Map<string, { turns: number; pct: number }[]>();
        if (targetId === undefined) return covered;
        for (const ab of skill?.abilities ?? []) {
            if (ab.config.type !== 'accumulate-detonate') continue;
            const abTarget = ab.target;
            if (
                abTarget !== 'enemy' &&
                abTarget !== 'all-enemies' &&
                abTarget !== 'adjacent-enemies' &&
                abTarget !== 'target-and-adjacent-enemies'
            )
                continue;
            const acc = { turns: ab.config.turns, pct: ab.config.pct };
            const recipients = resolveDebuffRecipientIds({
                abTarget,
                anchorId: targetId,
                aoeVictimIds,
                adjacentEnemyIdsFor,
                positionalLanding,
                firingClause: true,
                selectorEnemyIdFor,
            });
            for (const rid of recipients) {
                if (rid === undefined || rid === targetId) continue;
                const list = covered.get(rid);
                if (list) list.push(acc);
                else covered.set(rid, [acc]);
            }
        }
        return covered;
    };
    let coveredDotsAhead: Map<string, DoTApplicationConfig> | undefined;
    /** The bound target's DoT landing (Step 3): `castRoll` is the cast's shared round roll, which
     *  its first stack takes and the accumulators ride; every later stack draws its own after it
     *  (`rollDotStacks`, R30), and each failed stack is a roll resist. Only for a real victim not
     *  immune to debuffs — Step 3's other branches decide those without a roll. */
    /** The victim's Firewall, resolved stack by stack as this cast's DoTs land (R161). */
    const stackFirewall = (
        victimId: string,
        onBlocked: (dot: DoTApplicationEntry) => void
    ): StackFirewall | undefined =>
        decideBlockDebuffAtLanding === undefined
            ? undefined
            : {
                  blocked: () => blockDebuffPendingFor?.(victimId) === true,
                  onBlocked,
                  onLanded: () => decideBlockDebuffAtLanding(victimId),
              };
    let primaryDotPlan: { castRoll: boolean; landed: DoTApplicationConfig } | undefined;
    const planPrimaryDots = (
        castDots: DoTApplicationConfig
    ): { castRoll: boolean; landed: DoTApplicationConfig } => {
        if (primaryDotPlan) return primaryDotPlan;
        // Every caller is fenced on `hasVictim`; no victim lands nothing and draws nothing.
        const victim = enemy;
        if (victim === undefined) return { castRoll: true, landed: [] };
        // A DoT-immune victim is never attempted (`immuneToDot`): no draw for those entries.
        const dots = withoutImmuneDots(victim, castDots);
        // With nothing to apply no draw is taken and `castRoll` is vacuously true, preserving the
        // all-landing fixtures where no-DoT rounds report dotsLanded:true.
        const castRoll = dots.length > 0 ? roundDebuffLanded() : true;
        const primaryDots = dots.filter(rollsOnPrimary);
        let firstStackPending = true;
        const landed = rollDotStacks(
            primaryDots,
            () => {
                if (firstStackPending) {
                    firstStackPending = false;
                    return castRoll;
                }
                return debuffLandingGate(liveLandingChance);
            },
            (dot) =>
                // #413: a LANDING-ROLL failure, despite the callee's Block-Debuff name — so it
                // DOES proc an on-resist reaction.
                emitBlockDebuffResist(
                    bus,
                    actor.id,
                    victim.id,
                    r,
                    dotResistLabel(dot.type, dot.tier),
                    true
                ),
            stackFirewall(victim.id, (dot) =>
                emitBlockDebuffResist(
                    bus,
                    actor.id,
                    victim.id,
                    r,
                    dotResistLabel(dot.type, dot.tier),
                    false
                )
            )
        );
        primaryDotPlan = { castRoll, landed };
        return primaryDotPlan;
    };
    /** A covered enemy's DoT landing: the first stack takes one per-victim decision
     *  (`decideDebuffOnVictim` — its Block Debuff, the caster's affinity-scaled hacking vs its
     *  security), every later stack draws its own against this enemy (R30), a resist line per
     *  failed stack. `blocked`: its Block Debuff stopped the whole application, no roll drawn. */
    const coveredDotPlans = new Map<
        string,
        { blocked: boolean; firstLanded: boolean; landed: DoTApplicationConfig }
    >();
    const planCoveredDots = (
        victim: CombatActor,
        victimDots: DoTApplicationConfig
    ): { blocked: boolean; firstLanded: boolean; landed: DoTApplicationConfig } => {
        const known = coveredDotPlans.get(victim.id);
        if (known) return known;
        // #413: the decision, so an enemy blocked by its own Block Debuff (no gate drawn) is told
        // apart from one that drew and failed. `'inflict'` is hardcoded here, so the affinity arm
        // is unreachable on this path — but the immunity arm is not.
        const decision = decideDebuffOnVictim('inflict', victim);
        let plan: { blocked: boolean; firstLanded: boolean; landed: DoTApplicationConfig };
        if (!decision.landed && !decision.viaRoll) {
            plan = { blocked: true, firstLanded: false, landed: [] };
        } else {
            let firstStackPending = true;
            const landed = rollDotStacks(
                victimDots,
                () => {
                    if (firstStackPending) {
                        firstStackPending = false;
                        return decision.landed;
                    }
                    return decideDebuffOnVictim('inflict', victim).landed;
                },
                (dot) => emitDebuffResisted(dotResistLabel(dot.type, dot.tier), victim.id, true),
                stackFirewall(victim.id, (dot) =>
                    emitDebuffResisted(dotResistLabel(dot.type, dot.tier), victim.id, false)
                )
            );
            plan = { blocked: false, firstLanded: decision.landed, landed };
        }
        coveredDotPlans.set(victim.id, plan);
        return plan;
    };
    /** Ability ids of the firing skill's DoT clauses written before `abilityId`'s clause. */
    const dotClausesBefore = (abilityId: string): string[] => {
        const ids: string[] = [];
        for (const a of firingSkill?.abilities ?? []) {
            if (a.id === abilityId) return ids;
            if (a.type === 'dot' && a.config.type === 'dot') ids.push(a.id);
        }
        return [];
    };
    /** Which named debuffs THIS cast's clauses landed on each enemy, each with the index (in
     *  `timedEnemyBySlot`) of the first clause that landed it. Written at the landing funnel. */
    const castLandedNamesById = new Map<string, Map<string, number>>();
    /**
     * `c` — the context a gate is asked against for enemy `victimId` — with this cast's own
     * EARLIER-WRITTEN landings on that enemy counted in (owner ruling R29, the written-order rule:
     * Crocus's "inflicts Corrosion II … If an enemy has 3 or more debuffs, inflicts Stasis" counts
     * the Corrosion that landed). Only a firing-slot gate counting debuffs or DoT effects without
     * naming one reads them (a passive riding the hits reads the enemies as they stood before the
     * cast, R15):
     *  - each stack of a DoT clause in `dotsBefore` that LANDED on the enemy — one more debuff and
     *    one more DoT effect, a Bomb stack one more debuff only (a resisted stack adds nothing);
     *  - with `namesBeforeIndex`, each named debuff a clause before that index in
     *    `timedEnemyBySlot` landed on it that it did not already carry — one more debuff. Left out
     *    where `c` already counts the cast's landed debuffs (`postDebuffGateCtx`).
     */
    /** The DoTs of the clauses in `dotsBefore` that LAND on enemy `victimId` (their stacks cut to
     *  the stacks that landed), from the cast's once-decided landing plan. */
    const landedDotsBefore = (
        victimId: string,
        dotsBefore: readonly string[] | undefined
    ): DoTApplicationConfig => {
        if (!hasVictim || !dotsBefore || dotsBefore.length === 0 || !dotsKnownAhead) return [];
        let landed: DoTApplicationConfig = [];
        if (victimId === enemy.id) {
            if (!targetImmuneToDebuffs) landed = planPrimaryDots(dotsKnownAhead).landed;
        } else {
            coveredDotsAhead ??= coveredDotsFor(firingSkill, dotsKnownAhead);
            const v = opposingVictimById?.get(victimId);
            const victimDots = coveredDotsAhead.get(victimId);
            if (v && victimDots) landed = planCoveredDots(v, victimDots).landed;
        }
        return landed.filter((d) => dotsBefore.includes(d.id));
    };
    /**
     * `c` with a named DoT family count (Belladonna's "If the enemy has 3 or more Acidic Decay")
     * read as of THIS clause (owner ruling R76, the R47 shape): an earlier-written DoT clause's
     * stacks that land on the enemy and are converted into the family as they land count. Each
     * stack keeps its own chance roll, drawn here at the landing (`decideSameCastConversions`)
     * and spent by its reaction when it drains. A conversion takes only the new stack, so DoTs the
     * enemy already held never count here unless already converted.
     */
    const castConversionOverlay = (
        c: ConditionContext,
        victimId: string,
        families: readonly string[],
        dotsBefore: readonly string[] | undefined
    ): ConditionContext => {
        const victim = victimId === enemy?.id ? enemy : opposingVictimById?.get(victimId);
        if (!victim || !decideSameCastConversions) return c;
        const added: Record<string, number> = {};
        const landedByType = new Map<DoTType, number>();
        for (const d of landedDotsBefore(victimId, dotsBefore))
            landedByType.set(d.type, (landedByType.get(d.type) ?? 0) + d.stacks);
        for (const [dotType, stacks] of landedByType) {
            for (const { family, converted } of decideSameCastConversions(
                victimId,
                dotType,
                stacks
            )) {
                if (families.includes(family)) added[family] = (added[family] ?? 0) + converted;
            }
        }
        if (Object.keys(added).length === 0) return c;
        const counts = { ...(c.enemyDotFamilyCounts ?? {}) };
        for (const [f, n] of Object.entries(added)) counts[f] = (counts[f] ?? 0) + n;
        return { ...c, enemyDotFamilyCounts: counts };
    };
    const castLandingsOverlay = (
        c: ConditionContext,
        victimId: string,
        conditions: Ability['conditions'],
        dotsBefore: readonly string[] | undefined,
        namesBeforeIndex?: number
    ): ConditionContext => {
        if (!hasVictim) return c;
        const families = castCountedFamilies(conditions);
        if (!readsCastCount(conditions)) {
            return families.length > 0 && decideSameCastConversions
                ? castConversionOverlay(c, victimId, families, dotsBefore)
                : c;
        }
        // A landed Bomb is one more debuff per stack but not a DoT effect (owner ruling R112).
        let dotStacks = 0;
        let bombStacks = 0;
        for (const d of landedDotsBefore(victimId, dotsBefore)) {
            if (d.type === 'bomb') bombStacks += d.stacks;
            else dotStacks += d.stacks;
        }
        let newNames = 0;
        if (namesBeforeIndex !== undefined) {
            const reading =
                victimId === enemy.id ? targetGateReading : recipientGateReadings?.get(victimId);
            const carried = new Set([
                ...scheduledLandedNames,
                ...(reading?.statusDebuffNames ?? []),
            ]);
            for (const [name, at] of castLandedNamesById.get(victimId) ?? []) {
                if (at < namesBeforeIndex && !carried.has(name)) newNames += 1;
            }
        }
        if (dotStacks === 0 && bombStacks === 0 && newNames === 0) return c;
        return {
            ...c,
            ...(c.enemyDebuffCount !== undefined
                ? { enemyDebuffCount: c.enemyDebuffCount + dotStacks + bombStacks + newNames }
                : {}),
            ...(c.enemyDotCount !== undefined
                ? { enemyDotCount: c.enemyDotCount + dotStacks }
                : {}),
        };
    };
    /** `castLandingsOverlay` for one cast enemy status's gate: the DoT clauses written before it
     *  (`afterDotClauseIds`) and the named debuffs the clauses before it landed. */
    const statusGateOverlay = (
        c: ConditionContext,
        victimId: string,
        status: TimedStatus
    ): ConditionContext =>
        status.sourceSlot !== action || status.perHit === true
            ? c
            : castSelfShieldOverlay(
                  castLandingsOverlay(
                      c,
                      victimId,
                      status.conditions,
                      status.afterDotClauseIds,
                      timedEnemyBySlot.indexOf(status)
                  ),
                  status
              );
    /** The caster's own unconditional "gains a shield … when an enemy gets inflicted with a debuff"
     *  reactions (APEX's passive). */
    const debuffLandingSelfShields = runtime.reactiveAbilities.filter(
        ({ ability: a }) =>
            a.type === 'shield' &&
            a.config.type === 'shield' &&
            a.config.pct > 0 &&
            a.target === 'self' &&
            a.trigger === 'on-enemy-debuff-inflicted' &&
            a.conditions.length === 0 &&
            a.procChance === undefined
    );
    /**
     * `c` with the caster's shield answered as of THIS clause (owner ruling R47, written order):
     * once an earlier-written clause of this cast has landed a debuff on any enemy (one the
     * shield reaction's `triggerApplicationFilter` sees), the caster has her passive's shield, so
     * "If this Unit has an active shield" reads true. APEX's charged: Attack Down II lands (her
     * 3% shield, once for the whole cast — `Ability.oncePerRootCast`), then the Disable clause
     * sees a shielded APEX. The shield itself is granted when the reaction drains.
     */
    const castSelfShieldOverlay = (c: ConditionContext, status: TimedStatus): ConditionContext => {
        if (c.selfShielded || debuffLandingSelfShields.length === 0) return c;
        if (!status.conditions.some((cond) => cond.subject === 'self-shield')) return c;
        const at = timedEnemyBySlot.indexOf(status);
        for (const names of castLandedNamesById.values())
            for (const landedAt of names.values()) {
                if (landedAt >= at) continue;
                const application = timedEnemyBySlot[landedAt]?.payload.application;
                if (
                    debuffLandingSelfShields.some(({ ability }) =>
                        passesApplicationFilter(ability.triggerApplicationFilter, application)
                    )
                )
                    return { ...c, selfShielded: true };
            }
        return c;
    };

    // (b) Gate + apply this round's firing-skill TIMED enemy debuff abilities.
    // Each recipient whose condition gate passes (asked per recipient, `recipientGateCtx`) draws
    // the landing decision here: 'apply' → lands unless affinity-disadvantaged (no draw); otherwise draws
    // the hacking-vs-security gate. Resisted → the apply is SKIPPED (no status stored),
    // recorded resisted with its would-be duration, and emitted. Landed → emit
    // debuff-applied at this infliction site.
    //
    // CARDINALITY: this draw is SUB-ATTACK 0's, not the
    // whole cast's. A multi-hit skill is N consecutive full attacks, so sub-attacks ≥ 1
    // re-roll every clause below against their OWN anchor and footprint, via
    // `applyDebuffsForSubAttack` (defined after this loop, driven by the engine's
    // sub-attack boundary hooks). Reading this block as "the cast's one landing decision"
    // is only correct at N=1. The gate CONTEXTS, the resist bookkeeping and the
    // `control-applied` gating below do stay cast-time — see `perSubAttackDebuffRecipes`
    // and `resistedTimedEnemyNames` for why each has to.
    const resistedAbilityTimedEnemy: ActiveBuff[] = [];
    // Debuffs THIS actor discretely inflicted on the target this turn (source-accurate
    // attribution for the enemy-effects overview). Unlike landedEnemyDebuffs,
    // which reflects the whole per-target window (shared across all attackers of one target),
    // this captures only the applications THIS actor made at their own infliction sites.
    // Seed with the newly-applied SCHEDULED timed enemy debuffs (this actor's own manual
    // lists, owner-scoped): the intersection of the window snapshot with the names that fired
    // this turn (appliedScheduledTimedNames). Empty for enemy attackers (no manual debuffs).
    const appliedScheduledSet = new Set(appliedScheduledTimedNames.map(({ buffName }) => buffName));
    const inflictedEnemyDebuffs: ActiveBuff[] = scheduledEnemy.landedEnemyDebuffs.filter((ab) =>
        appliedScheduledSet.has(ab.buffName)
    );
    /** A scheduled (manual-list) Stasis this turn applied, which lands on the bound target. */
    const scheduledStasisOnTarget = inflictedEnemyDebuffs.some((ab) => isStasis(ab.buffName));
    /** Victims on which a Stasis this cast wrote won its duration contest (see
     *  `castStasisStandsOn`). Written by `writeState`. */
    const castStasisStanding = new Set<string>();
    // Buff NAMES of the ability-timed enemy debuffs the landing decision REJECTED this cast (the
    // condition gate passed but the application was resisted — by affinity disadvantage, the
    // landing-roll gate, or Block-Debuff immunity, since landsTimedEnemyApplicationLive folds all
    // three). The round's resisted display list; `control-applied` follows the per-recipient
    // record below instead (see the control loop).
    const resistedTimedEnemyNames: string[] = [];
    /** Cast-time (sub-attack 0) outcome of each ability-timed enemy status, by buff name, for the
     *  per-recipient `control-applied` emission: the names some recipient's gate admitted, and
     *  the recipients each one landed on, in landing order. */
    const castAttemptedStatusNames = new Set<string>();
    /** Cast-time statuses that had recipients but whose gate every one of them turned away — the
     *  clause did not happen, so its paired control must not announce one. */
    const castGateRejectedStatusNames = new Set<string>();
    /** `held` is the landing's pair when its clause follows the damage clause — the paired
     *  `control-applied` waits with it and is dropped with it (`DeferredEnemyApplication.landsOnId`). */
    const castLandedRecipients = new Map<
        string,
        { id: string; victim: CombatActor; held?: DeferredEnemyApplication }[]
    >();
    /** Which timed debuffs THIS cast landed on which victim — the input an inflicted-scope
     *  `extend-status` needs (Asphyxiator). Written at the one landing funnel below, read by the
     *  extension block near the end of the turn. */
    const inflictedDebuffNamesByVictim = new Map<string, Set<string>>();
    /** Timed debuffs THIS cast landed on each struck enemy BEFORE its damage (a clause written
     *  ahead of the damage clause), by enemy id. Clauses resolve in written order, so the cast's
     *  payload gates and its damage read these as already on that enemy — see
     *  `enemyNamesWithCastLandings` and `CastNamesBeforeDamage`. */
    const beforeDamageNamesByVictim = new Map<string, Set<string>>();
    // Landings held back by intra-cast clause order (see the `afterDamageClause` branch below).
    // Returned on the turn result. The engine drains this at ONE of two points — at the end of
    // sub-attack 0 when a later sub-attack exists (so hit 2 can see hit 1's stack), otherwise at
    // the post-walk `flushDeferredEnemyApplications`. Both run before the actor's Post-Turn
    // decrement, so either way the status keeps its normal window.
    const deferredEnemyApplications: DeferredEnemyApplication[] = [];
    // The stacks this cast's own cadence banked (`sourceFired`) are announced once the damage has
    // resolved, so the log's attack row keeps the skill tag ahead of them. A cast that banks on
    // several ships of its side (Centurion's charged Core Charge I) announces them holder by
    // holder in board position order (`positionTurnRank`); a holder with no known cell keeps its
    // banking order after the placed ones.
    const castGainRank = (ownerId: string): number =>
        positionTurnRank(
            ownerId === actor.id
                ? actor.position
                : sameSideLiving?.find((a) => a.id === ownerId)?.position
        );
    deferredEnemyApplications.push({
        applyState: () => {},
        emitEvents: () =>
            announceAccumGains(statusEngine, bus, (gains) =>
                [...gains].sort((a, b) => {
                    const ra = castGainRank(a.ownerId);
                    const rb = castGainRank(b.ownerId);
                    return ra === rb ? 0 : ra < rb ? -1 : 1;
                })
            ),
    });
    /** Holds a firing-slot status removal written AFTER the damage clause ("deals 160% damage and
     *  purges 1 buff") back with the after-damage debuff landings, so the buff it removes still
     *  stands for that damage. `run` performs the removal and returns its events. Returns false
     *  (nothing held) for a clause written before the damage or in a slot that deals none. */
    const deferAfterDamage = (ab: Ability, run: () => () => void): boolean => {
        if (!firingSkill || clausePhase(firingSkill.abilities, ab) !== 'after-damage') return false;
        let emit: (() => void) | undefined;
        deferredEnemyApplications.push({
            applyState: () => {
                emit = run();
            },
            emitEvents: () => emit?.(),
        });
        return true;
    };

    /**
     * Roll + apply ONE timed enemy status over one recipient list. Shared by the cast-time loop
     * and by sub-attacks ≥ 1, which re-run the IDENTICAL body against their own anchor and
     * footprint — a second copy is how the two paths would drift on the resist bookkeeping or the
     * display refresh.
     *
     * `collect`: when supplied, a landing's pair (landed OR resisted) is pushed here instead of
     * being applied/emitted inline, and `applyState` is NOT run by this function — the caller owns
     * both halves' timing. When absent (the cast-time path) a before-damage clause applies
     * inline, and an after-damage clause is pushed to the deferred list unapplied.
     *
     * Cast-time inline note: the inline (before-damage, `collect` absent) branch deliberately does
     * NOT call `pair.applyState` — it performs the raw store write directly instead. `applyState`
     * also re-reads the live status to refresh the `landedEnemyDebuffs` DISPLAY list, closing over
     * the `const landedEnemyDebuffs` declared further down this function (after `landedAbilityEnemy`
     * is computed from a POST-write store read, which is what already carries an inline write into
     * the round's display list without any refresh). Calling `pair.applyState` from inside this
     * loop — before that later declaration runs — would throw (TDZ). It is safe only for the
     * deferred/collect callers (`flushDeferredEnemyApplications`, `applyDebuffsForSubAttack`),
     * which always run after runPlayerTurn has returned.
     */
    const landStatusOnRecipients = (
        status: TimedStatus,
        recipientIds: (string | undefined)[],
        collect?: DeferredEnemyApplication[]
    ): void => {
        let anyLanded = false;
        // Some recipient passed its gate, so the clause was attempted on it — an outclassed
        // (#590 R1) recipient included. A clause no recipient's gate admits did not happen.
        let anyAttempted = false;
        let anyGateRejected = false;
        for (const vid of recipientIds) {
            // The anchor fallback arm is dropped when there is no victim — with no victim
            // there is no anchor id for a vid to match, and the `vid === undefined` (non-positional
            // anchor) arm resolves nobody.
            const victim =
                vid !== undefined
                    ? (opposingVictimById?.get(vid) ??
                      (hasVictim && vid === enemy.id ? enemy : undefined))
                    : enemy;
            const usePerVictim =
                positionalLanding && opposingVictimById != null && vid !== undefined;
            if (usePerVictim && victim === undefined) continue;
            const resolvedVictim = victim ?? enemy;
            // Nobody to inflict this status on — neither landed nor resisted (a resist
            // implies a target that resisted it). Unreachable today AND on a no-victim turn from the
            // cast-time caller, whose enclosing loop is fenced on `hasVictim`; this keeps the
            // function total for the deferred/sub-attack callers too.
            if (resolvedVictim === undefined) continue;
            const emitTargetId = vid ?? resolvedVictim.id;

            // The clause's condition gate, asked of THIS recipient (see `recipientGateCtx`), with
            // the cast's earlier-written landings on it counted in (`statusGateOverlay`, R29).
            // Before every draw: a recipient the gate turns away is neither landed nor resisted.
            if (
                !conditionsMet(
                    status.conditions,
                    statusGateOverlay(recipientGateCtx(resolvedVictim), resolvedVictim.id, status)
                )
            ) {
                anyGateRejected = true;
                continue;
            }
            // A control-immune recipient is never attempted (`controlImmunityBlocks`). It counts
            // as turned away, so the clause's paired control announces nothing on it either.
            if (
                immuneToEnemyStatus(
                    resolvedVictim,
                    status.payload.buffName,
                    status.payload.parsedEffects
                )
            ) {
                anyGateRejected = true;
                continue;
            }
            // A sub-attack's after-damage clause rolls once its damage has resolved, so a victim
            // that damage destroyed gets nothing from it (see `DeferredEnemyApplication.landsOnId`)
            // — no roll, no landing, no resist, only the `landing-dropped` record. A passive riding
            // the hits is a reaction to them and still lands on the dying ship (R141).
            if (resolvedVictim.destroyedRound !== undefined && status.perHit !== true) {
                collect?.push({
                    applyState: () => {},
                    emitEvents: landingDropped(resolvedVictim.id, [status.payload.buffName]),
                });
                continue;
            }
            anyAttempted = true;

            // #590 R1: a weaker same-family debuff onto a victim already holding a stronger one
            // is never attempted — no roll, no landing, no resist. Checked PER VICTIM (this loop
            // already fans over the AoE footprint) and BEFORE the decision below, so it also takes
            // priority over Block-Debuff immunity — the whole clause behaves as absent, not as a
            // Block-Debuff resist. `vid` (not `emitTargetId`) matches the target id `writeState`
            // below hands `applyTimedAbilityStatus`, so the two read the same family entry.
            const heldEffect = statusEngine.outclassingStatusName(
                'enemy',
                status.payload.buffName,
                undefined,
                vid
            );
            if (heldEffect !== undefined) {
                // Logged where the landing it replaces would have been.
                const outclassed: DeferredEnemyApplication = {
                    applyState: () => {},
                    emitEvents: () =>
                        bus.emit({
                            type: 'status-outclassed-log',
                            sourceId: actor.id,
                            targetId: emitTargetId,
                            round: r,
                            effect: status.payload.buffName,
                            heldEffect,
                            side: 'debuff',
                        }),
                };
                if (collect) collect.push(outclassed);
                else if (status.afterDamageClause === true)
                    deferredEnemyApplications.push(outclassed);
                else outclassed.emitEvents();
                continue;
            }

            // #413: the DECISION, not just its boolean — the resist emits below need to know
            // whether a gate was drawn. Called exactly once per recipient: both faces draw.
            const decision = usePerVictim
                ? decideDebuffOnVictim(status.payload.application, resolvedVictim)
                : decideTimedEnemyApplicationLive(status.payload.application);
            const lands = decision.landed;

            if (lands) {
                // The wearer's Firewall rolls as this debuff lands, so a proc blocks the cast's
                // later debuffs (R149); the roll rides the `debuff-applied` to the drain.
                const preDecidedProcs = decideBlockDebuffAtLanding?.(resolvedVictim.id);
                // Intra-cast clause order: a clause that follows a damage clause in this same slot
                // must not be in the store while that damage resolves. The unit of
                // "that damage" is the SUB-ATTACK, not the cast.
                // NOT deferred:
                //  - the LANDING decision for sub-attack 0 (drawn at the cast-time call site) — so
                //    its RNG draw order and the resist bookkeeping below, which gates this turn's
                //    control-applied emission, are untouched;
                //  - `inflictedEnemyDebuffs` and the per-victim record below, records of what THIS
                //    cast inflicted rather than of store state.
                // Single source of truth for the store write — both the deferred `applyState`
                // path and the cast-time inline branch below call this instead of each keeping
                // their own copy of `statusEngine.applyTimedAbilityStatus(...)` (a second copy is
                // exactly how the two paths would drift, per the doc comment above). It also
                // records a Stasis write that won its contest, for `castStasisStandsOn`.
                const writeState = (): void => {
                    const standing = statusEngine.applyTimedAbilityStatus(r, status, actor.id, vid);
                    const standingOn = vid ?? targetId;
                    if (standing && standingOn !== undefined && isStasis(status.payload.buffName))
                        castStasisStanding.add(standingOn);
                };
                // DISPLAY ONLY: the round's reported enemy-debuff window
                // (RoundData.activeEnemyDebuffs, sourced from `landedEnemyDebuffs`) is
                // assembled below, BEFORE this write runs — so re-read this status and
                // add/refresh its row. Without it a debuff the cast really did apply is
                // missing from the round it landed in, and a persistent-stacking family
                // reports one stack short. With N sub-attacks that shortfall multiplies,
                // which is why the refresh re-reads the LIVE stack count every time rather
                // than incrementing. Touches ONLY the display list: the modifier fold
                // (`roundEnemyDebuffs`) and every gate ctx are already computed, which is
                // exactly the rule — this sub-attack's own damage and its later clauses
                // must not see the status. Referencing a `const` declared further down is
                // safe only because `applyState` is never invoked from inside `runPlayerTurn`
                // — the inline branch calls `writeState` directly for exactly this reason.
                const refreshDisplayRow = (): void => {
                    const live = statusEngine
                        .timedAbilityStatuses('enemy', actor.id, vid ?? targetId)
                        .find((s) => s.payload.buffName === status.payload.buffName);
                    if (live) {
                        const at = landedEnemyDebuffs.findIndex(
                            (b) => b.buffName === live.active.buffName
                        );
                        if (at >= 0) landedEnemyDebuffs[at] = activeWithStacks(live);
                        else landedEnemyDebuffs.push(activeWithStacks(live));
                    }
                };
                const pair: DeferredEnemyApplication = {
                    applyState: () => {
                        writeState();
                        refreshDisplayRow();
                    },
                    emitEvents: () => {
                        emitDebuffApplied(
                            actor.id,
                            status.payload.buffName,
                            emitTargetId,
                            status.payload.application,
                            status.sourceSlot,
                            preDecidedProcs
                        );
                    },
                    victimId: vid,
                    buffName: status.payload.buffName,
                    ...(status.afterDotClauseIds
                        ? { afterDotClauseIds: status.afterDotClauseIds }
                        : {}),
                    ...(status.perHit !== true
                        ? {
                              landsOnId: resolvedVictim.id,
                              onDropped: landingDropped(resolvedVictim.id, [
                                  status.payload.buffName,
                              ]),
                          }
                        : {}),
                };
                if (collect) {
                    collect.push(pair);
                } else if (status.afterDamageClause === true) {
                    deferredEnemyApplications.push(pair);
                } else {
                    // Cast-time inline apply: the raw write plus the discrete emit, without the
                    // display-list refresh (see the TDZ note above pair).
                    writeState();
                    pair.emitEvents();
                    let namesBefore = beforeDamageNamesByVictim.get(resolvedVictim.id);
                    if (!namesBefore) {
                        namesBefore = new Set<string>();
                        beforeDamageNamesByVictim.set(resolvedVictim.id, namesBefore);
                    }
                    namesBefore.add(status.payload.buffName);
                }
                if (!anyLanded) {
                    inflictedEnemyDebuffs.push({
                        buffName: status.payload.buffName,
                        turnsRemaining: status.duration,
                    });
                }
                // Per-VICTIM record of what this cast landed, which `inflictedEnemyDebuffs`
                // above deliberately is not (it collapses the recipient list to one row). An
                // inflicted-scope extension needs to know that victim V got status S from THIS
                // cast, so it can grow S on V and leave V's other debuffs alone.
                // Recorded for the deferred branch too: the pair has not written yet, and the
                // extension block below is what waits for it.
                // The non-positional `undefined` recipient sink has no id to key on, so it is
                // skipped here — an extension that cannot name its victim cannot extend it.
                if (vid !== undefined) {
                    let landedHere = inflictedDebuffNamesByVictim.get(vid);
                    if (!landedHere) {
                        landedHere = new Set<string>();
                        inflictedDebuffNamesByVictim.set(vid, landedHere);
                    }
                    landedHere.add(status.payload.buffName);
                }
                // The firing slot's landings keyed on the resolved victim (the non-positional
                // recipient too), with the clause's position — what a later clause's count gate
                // reads. A passive riding the hits is no clause of this skill.
                if (status.sourceSlot === action && status.perHit !== true) {
                    let namesOnVictim = castLandedNamesById.get(resolvedVictim.id);
                    if (!namesOnVictim) {
                        namesOnVictim = new Map<string, number>();
                        castLandedNamesById.set(resolvedVictim.id, namesOnVictim);
                    }
                    if (!namesOnVictim.has(status.payload.buffName))
                        namesOnVictim.set(
                            status.payload.buffName,
                            timedEnemyBySlot.indexOf(status)
                        );
                }
                if (!collect) {
                    let landedOn = castLandedRecipients.get(status.payload.buffName);
                    if (!landedOn) {
                        landedOn = [];
                        castLandedRecipients.set(status.payload.buffName, landedOn);
                    }
                    landedOn.push({
                        id: emitTargetId,
                        victim: resolvedVictim,
                        ...(status.afterDamageClause === true ? { held: pair } : {}),
                    });
                }
                anyLanded = true;
            } else if (collect) {
                // A later sub-attack's resist: the event still fires, but buffered like its
                // landed sibling so the log row it attaches to is that sub-attack's own.
                collect.push({
                    applyState: () => {},
                    // #413: the engine supplies the sub-attack index at emission (see
                    // `DeferredEnemyApplication.emitEvents`), which is what makes an on-resist
                    // reaction fire once per resisted enemy PER ATTACK rather than per round.
                    emitEvents: (subAttackIndex) =>
                        emitDebuffResisted(
                            status.payload.buffName,
                            emitTargetId,
                            decision.viaRoll,
                            subAttackIndex
                        ),
                });
            } else {
                emitDebuffResisted(status.payload.buffName, emitTargetId, decision.viaRoll);
            }
        }

        // Resist and attempt bookkeeping is CAST-TIME only. It feeds this turn's control-applied
        // emission (below), which is emitted before any sub-attack ≥ 1 has rolled — a later
        // sub-attack's outcome cannot retroactively change an event that already fired, and adding
        // it here would double-count the name in the round's display list.
        if (!collect && anyAttempted) castAttemptedStatusNames.add(status.payload.buffName);
        if (!collect && !anyAttempted && anyGateRejected)
            castGateRejectedStatusNames.add(status.payload.buffName);
        if (!collect && !anyLanded && anyAttempted) {
            resistedAbilityTimedEnemy.push({
                buffName: status.payload.buffName,
                turnsRemaining: status.duration,
            });
            resistedTimedEnemyNames.push(status.payload.buffName);
        }
    };

    /**
     * The direct debuff clauses of THIS cast, captured for replay on sub-attacks ≥ 1.
     *
     * DELIBERATE SCOPE LINE: a sub-attack's recipient is gated against the SAME cast-time
     * contexts the cast's own recipients read (`recipientGateCtx`), not against state rebuilt
     * inside the hit loop. Consequence: a clause gated on state the cast itself changes (e.g. the
     * victim's HP%) is judged at cast time for all N sub-attacks.
     */
    const perSubAttackDebuffRecipes: {
        status: TimedStatus;
        abTarget: Ability['target'] | undefined;
        /** The matched clause's board-wide scope (`boardWideIds`). */
        scope: Pick<Ability, 'boardWide' | 'targetableOnly'> | undefined;
    }[] = [];
    /** The enemy-side passive clauses riding this positional cast's hits — see
     *  `applyPerHitEnemyStatusesForSubAttack`. */
    const perHitEnemyRecipes: typeof perSubAttackDebuffRecipes = [];

    for (const status of timedEnemyBySlot) {
        if (!ridesThisCast(status)) continue;
        // An enemy-debuff clause needs an enemy. With no victim this whole clause does not
        // happen: nothing is inflicted, nothing is resisted (a resist implies a target that resisted
        // it), and no landing draw is taken. Fenced at the CLAUSE, not at the emit — a guard further
        // in would produce a debuff-applied/debuff-resisted event naming no victim.
        if (!hasVictim) continue;
        // The condition gate is asked per recipient, inside `landStatusOnRecipients`.

        // #403 R3, KNOWN BOUNDARY: `config.type === 'debuff'` only. A status that reached the
        // ENEMY store from a BUFF-typed config aimed at an enemy (the other half of what #399's
        // store-side fix covers) matches nothing here, so `abTarget` stays undefined and recipient
        // resolution degrades to plain single-target — the cast anchor — including for the three
        // selector targets #403 just fixed for debuff-typed clauses. Measured in
        // `selectorTargetStoreSide.test.ts`'s RESIDUAL arm. Widening this predicate would change
        // recipient resolution for EVERY enemy-store buff-typed status (a buff-typed 'all-enemies'
        // config would start fanning out).
        //
        // #407 ran that census and ruled (R4) that this predicate STAYS AS IT IS. The corpus holds
        // zero buff-typed enemy-aimed configs (all 1140 abilities swept), and the only way to make
        // one was the ability editor's unfiltered target dropdown — now closed by
        // `ABILITY_TYPE_TARGET_SIDES`, which marks `buff` ally-side only. The remaining route is
        // hand-edited persisted data (#404's axis), and for that shape the behaviour pinned by the
        // RESIDUAL arm is the accepted answer. Do not widen this predicate without a new ruling.
        const matchingAbility = (
            status.sourceSlot === action ? firingSkill : passiveSkill
        )?.abilities.find(
            (a) => a.config.type === 'debuff' && a.config.buffName === status.payload.buffName
        );
        // Recipient resolution — including the 'adjacent-enemies' / 'target-and-adjacent-enemies'
        // board-neighbour fan-out (`adjacentEnemyIdsFor`, supplied by engine.ts's buildTurnArgs —
        // team-symmetric via bySide) — lives in ./debuffRecipients, whose JSDoc is the one place it
        // is described (including why a positional caller gets [] rather than the non-positional
        // `undefined` sink). Do not restate the branch rules here — two copies is exactly how the
        // cast-time and per-sub-attack paths would drift.
        const abTarget = matchingAbility?.target;
        // A passive clause riding the hits reacts to the damage each one did, so on a positional
        // cast it is rolled per sub-attack once that damage is known
        // (`applyPerHitEnemyStatusesForSubAttack`), never here.
        if (status.perHit === true && positionalLanding) {
            perHitEnemyRecipes.push({ status, abTarget, scope: matchingAbility });
            continue;
        }
        // The mapping lives in ./debuffRecipients so the
        // per-sub-attack path resolves recipients by exactly the same rules,
        // keyed off ITS OWN re-resolved anchor and footprint instead of the cast's.
        const recipientIds: (string | undefined)[] = resolveDebuffRecipientIds({
            abTarget,
            anchorId: targetId,
            aoeVictimIds: boardWideIds(matchingAbility) ?? aoeVictimIds,
            adjacentEnemyIdsFor,
            positionalLanding,
            // Filtered to the slot this cast fired, plus the passive statuses riding its hits —
            // an enemy one of those hits ("deals damage to an enemy that …") is each struck enemy.
            firingClause: true,
            selectorEnemyIdFor,
        });

        landStatusOnRecipients(status, recipientIds);
        if (positionalLanding)
            perSubAttackDebuffRecipes.push({ status, abTarget, scope: matchingAbility });
    }

    /** One clause's recipients for one sub-attack, resolved against that sub-attack's own anchor
     *  and footprint. */
    const subAttackRecipientIds = (
        { abTarget, scope }: (typeof perSubAttackDebuffRecipes)[number],
        sub: { anchorId: string; victimIds: string[] }
    ): (string | undefined)[] =>
        resolveDebuffRecipientIds({
            abTarget,
            anchorId: sub.anchorId,
            // THIS sub-attack's real footprint, not the cast's — so an `all-enemies` or
            // `enemy` clause fans over who it actually struck and a killed victim drops out.
            // A board-wide clause reads the living roster instead (`boardWideIds`).
            aoeVictimIds: boardWideIds(scope) ?? sub.victimIds,
            adjacentEnemyIdsFor,
            positionalLanding: true,
            firingClause: true,
            selectorEnemyIdFor,
        });

    /** Sub-attacks ≥ 1 re-roll every gated clause against their own anchor + footprint. */
    const applyDebuffsForSubAttack = (
        sub: { index: number; anchorId: string; victimIds: string[] },
        phase: 'before-damage' | 'after-damage'
    ): DeferredEnemyApplication[] => {
        const collected: DeferredEnemyApplication[] = [];
        for (const recipe of perSubAttackDebuffRecipes) {
            const isAfter = recipe.status.afterDamageClause === true;
            if (isAfter !== (phase === 'after-damage')) continue;
            const before = collected.length;
            landStatusOnRecipients(recipe.status, subAttackRecipientIds(recipe, sub), collected);
            // Write THIS clause's landings before the next clause resolves, mirroring the cast-time
            // path — where a before-damage clause applies inline and after-damage clauses run
            // sequentially at the flush, so clause 2 always evaluates against clause 1's store
            // write. Collecting every pair and applying afterwards would make sub-attacks >= 1
            // asymmetric with sub-attack 0 for a cast carrying two same-phase debuff clauses:
            // clause 2's landing roll reads the victim's live status (the Block-Debuff gate in
            // `landsDebuffOnVictim`), so it must see what clause 1 just applied. Latent today —
            // no corpus ship has that shape (CodeRabbit, PR #314).
            for (let i = before; i < collected.length; i++) collected[i].applyState();
        }
        return collected;
    };

    /** See `PlayerTurnResult.applyPerHitEnemyStatusesForSubAttack`. Each clause's landings are
     *  written before the next clause rolls, as in `applyDebuffsForSubAttack`. */
    const applyPerHitEnemyStatusesForSubAttack = (sub: {
        index: number;
        anchorId: string;
        victimIds: string[];
        directVictimIds: string[];
    }): DeferredEnemyApplication[] => {
        const damaged = new Set(sub.directVictimIds);
        const collected: DeferredEnemyApplication[] = [];
        for (const recipe of perHitEnemyRecipes) {
            const before = collected.length;
            landStatusOnRecipients(
                recipe.status,
                subAttackRecipientIds(recipe, sub).filter(
                    (id) => id !== undefined && damaged.has(id)
                ),
                collected
            );
            for (let i = before; i < collected.length; i++) collected[i].applyState();
        }
        return collected;
    };

    // Caster-ctx resolver: activeAbilityStatuses gates each aura/accum against ITS
    // CASTER's context. For the acting actor's OWN statuses (casterId === actor.id) the resolver
    // returns the local round ctx, so the attacker-only path (where every casterId is the
    // attacker) resolves against exactly that one context. For a FOREIGN
    // caster (an ally-cast aura sitting on this actor's side) it builds that caster's ctx from
    // its own snapshot + the shared enemy state, MEMOIZED per caster for this turn (cheap: one
    // snapshot read per distinct foreign caster). effectiveCritRate is 0 for foreign casters
    // (the per-round crit fold is local-only). The foreign ctx is independent of which local ctx
    // is passed, so one memo serves both the enemy-side (preDebuff) and self-side (postDebuff)
    // resolvers below.
    const foreignCtxMemo = new Map<string, ConditionContext>();
    const foreignCasterCtx = (casterId: string): ConditionContext => {
        let c = foreignCtxMemo.get(casterId);
        if (!c) {
            c = buildActorConditionContext(statusEngine, casterId, {
                // A foreign caster's aura sits on this actor's own side.
                ownerIsEnemySide: actor.side === 'enemy',
                ...dotReadings(boundTargetDoTs),
                enemyType,
                enemyHpPct,
                // Include the foreign caster's ability-sourced self statuses (e.g. its self-granted
                // gate buffs) so its own aura's gate sees them — matches the local priorAbilitySelfNames.
                includeAbilitySelfNames: true,
                // This ctx gates the FOREIGN caster's OWN enemy-side aura/accum ability
                // against whether IT currently applies to THIS actor's resolved victim this turn
                // (it feeds `activeAbilityStatuses('enemy', resolveCtx(...), actor.id, targetId)`
                // below) — so the relevant "opposing victim" is the ACTING actor's own `hasVictim`,
                // the same discriminator the local (non-foreign) contexts in this function use.
                noOpposingVictim: !hasVictim,
            });
            foreignCtxMemo.set(casterId, c);
        }
        return c;
    };
    const resolveCtx =
        (localCtx: ConditionContext) =>
        (casterId: string): ConditionContext =>
            casterId === actor.id ? localCtx : foreignCasterCtx(casterId);

    // Enemy-side ability statuses active this round, split by kind:
    //  - TIMED (timedAbilityStatuses): already gated at application above; they
    //    persist their window unconditionally → folded WITHOUT a landing re-roll.
    //  - aura/accumulating (activeAbilityStatuses): conceptually re-applied each
    //    round → KEEP the per-round landing re-roll, with application respected.
    const timedAbilityEnemy = statusEngine.timedAbilityStatuses('enemy', actor.id, targetId);
    const recurringAbilityEnemy = statusEngine.activeAbilityStatuses(
        'enemy',
        resolveCtx(preDebuffGateCtx),
        actor.id,
        targetId
    );
    const landedAbilityEnemy: ActiveBuff[] = [];
    const resistedAbilityEnemy: ActiveBuff[] = [...resistedAbilityTimedEnemy];
    const abilityEnemyEffects: SelectedGameBuff[] = [];
    // The aura/accumulating subset of `abilityEnemyEffects` that landed this round; its
    // Inc. DoT Damage Up is baked into `incomingDotPct` (read `victimIncomingDotDamagePct`'s doc).
    const landedRecurringAbilityEnemy: SelectedGameBuff[] = [];
    // Timed ability statuses: unconditionally landed (gated at application in the timed
    // loop above). NO debuff-applied here — already emitted at the application site above
    // (discrete-infliction-only, not per-round while the window is active).
    // DELIBERATELY NOT FENCED ON THE VICTIM (ruled by the owner at review): with no victim
    // `targetId` is undefined, so `timedAbilityStatuses` above read the DEFAULT_ENEMY_TARGET store
    // and this loop still folds those statuses. Accepted as-is for the same three reasons as the
    // scheduled-timed fold (see the note above `scheduledEnemy`): the side-wide `__enemy__` channel
    // is a sanctioned modelling assumption, the fold is inert, and fencing it risks unmeasured
    // movement. MEASURED at zero over the whole suite — see the full note above `scheduledEnemy`,
    // which carries the probe result for both folds. Do not fence it here.
    for (const s of timedAbilityEnemy) {
        landedAbilityEnemy.push(activeWithStacks(s));
        abilityEnemyEffects.push(payloadToSelectedBuff(s.payload));
    }
    // Aura/accumulating ability statuses: per-round landing re-roll. No debuff-applied
    // (recurring/aura re-applications are NOT discrete inflictions).
    // An aura debuff is conceptually re-applied to the opposing side every round. With no
    // victim it re-applies to nobody, so it neither lands (no effect folded, no display row) nor
    // resists (no debuff-resisted event naming no victim) and takes no landing draw. Fenced at the
    // LOOP rather than at the emit, for the same reason the cast-time timed loop above is.
    if (hasVictim) {
        for (const s of recurringAbilityEnemy) {
            const sb = payloadToSelectedBuff(s.payload);
            if (immuneToEnemyStatus(enemy, sb.buffName, sb.parsedEffects)) continue;
            const isApply = sb.application === 'apply';
            const lands = isApply ? !landingAtDisadvantage : roundDebuffLanded();
            if (!lands) {
                resistedAbilityEnemy.push(s.active);
                // #413: `!isApply` is the arm choice one line above — an `apply` resolves on
                // affinity with no draw, everything else consults the round's memoized roll.
                emitDebuffResisted(s.payload.buffName, enemy.id, !isApply);
                continue;
            }
            landedAbilityEnemy.push(activeWithStacks(s));
            abilityEnemyEffects.push(sb);
            landedRecurringAbilityEnemy.push(sb);
        }
    }

    // Combined landed enemy debuffs (scheduled + ability) drive modifiers and counts.
    // Ability entries appended AFTER scheduled (KNOWN-DIFF c ordering).
    const roundEnemyDebuffs = [...scheduledEnemy.roundEnemyDebuffs, ...abilityEnemyEffects];
    const landedEnemyDebuffs = [...scheduledEnemy.landedEnemyDebuffs, ...landedAbilityEnemy];
    // Resisted enemy debuffs sourced from THIS player actor's turn (scheduled + ability).
    // The caller prepends any team-turn resisted entries staged before this turn.
    const resistedEnemyDebuffs = [...scheduledEnemy.resistedEnemyDebuffs, ...resistedAbilityEnemy];
    const { enemyDefenseModifier, incomingDamageModifier } = toEnemyModifiers(roundEnemyDebuffs);

    // (c) Recount with ability debuffs landed → postDebuffGateCtx.
    // (d) Gate + apply this round's firing-skill TIMED self buff abilities vs postDebuffGateCtx.
    const postDebuffGateCtx = buildRoundContext({
        // Live adjacency / kill counts (Panguan, Centurion, Judge) — see `liveCountCtx`.
        ...liveCountCtx,
        selfBuffNames: [...scheduledSelfBuffNames, ...priorAbilitySelfNames],
        selfBuffCount: priorSelfBuffCount,
        landedEnemyDebuffCount: namedDebuffCount(landedEnemyDebuffs),
        ...dotReadings(boundTargetDoTs),
        effectiveCritRate: damageNoCrit ? 0 : cappedCrit(critBuffForGates),
        enemyType,
        enemyHpPct,
        // See preDebuffGateCtx's matching note above — same `hasVictim` discriminator.
        noOpposingVictim: !hasVictim,
        selfHpPct: selfHpPctArg,
        targetHpPct: targetHpPctArg,
        targetRepairedThisRound: targetRepairedThisRoundArg,
        wasHitThisRound: wasHitThisRoundArg,
        enemyBuffNames: enemyBuffNamesArg,
        enemyBuffCount: enemyBuffCountArg,
        debuffedEnemyCount: debuffedEnemyCountArg,
        enemyDebuffHolderCounts: enemyDebuffHolderCountsArg,
        enemyDebuffNames: enemyDebuffNamesArg,
        selfDebuffNames: selfDebuffNamesArg,
        selfDebuffCount: selfDebuffCountArg,
        turnsTaken: actor.turnsTaken,
        // Max HP is static for the fight (`maxHp`), as in preDebuffGateCtx above.
        // THIS is the ctx that matters for the subject: the per-slot timed-SELF-buff loop just
        // below (`timedSelfBySlot`, gated via `conditionsMet(status.conditions,
        // postDebuffGateCtx)`) is what fires an ON-CAST ability gated on `self-shield-full`
        // (Quixilver R2's shape, e.g. a charge/active-slot "if it has shield equal to 100% of its
        // max HP" grant). Without this field, selfShieldFull defaults false here
        // (buildRoundContext's DPS-safe default) and such a cast-path grant would be permanently
        // suppressed regardless of the caster's real shieldPool — the same silent-failure class the
        // sibling fields in the other three contexts already guard against.
        selfShieldFull: maxHp > 0 && actor.shieldPool >= maxHp,
        // Malvex charged Barrier: the TARGET's shield-presence gate (see victimShieldGateCtx). Note
        // `selfShielded` is still absent from THIS ctx (its only consumers gate enemy debuffs /
        // modifiers / payload abilities instead) — but `selfShieldFull` above IS populated here,
        // unlike the other two absent-sibling notes elsewhere in this function: this is the one ctx
        // a firing-slot timed self-buff actually gates on.
        ...victimShieldGateCtx(enemy),
    });
    // Self statuses that land at the end of this function, after every figure of this cast's
    // damage is fixed, in slot order:
    //  - a passed status whose clause follows the damage clause (`afterDamageClause`) or a repair
    //    or shield clause (`afterSupportClause`), so the support pass sizes that cast's repairs
    //    and shields without it;
    //  - a crit-gated status (`critDecided`): its crit does not exist until the hit, so its whole
    //    gate is decided there, against postDebuffGateCtx with `roundCrit: anyVictimCrit` (a crit
    //    on any struck enemy; the one bound enemy's crit in the DPS calculator). Landing after the
    //    hit, it never boosts the cast that earned it.
    const endOfTurnSelfStatuses: {
        status: (typeof timedSelfBySlot)[number];
        critDecided: boolean;
    }[] = [];
    /** The passive gains riding this cast's hits (`TimedStatus.perHit`). */
    const perHitSelfStatuses = timedSelfBySlot.filter((s) => s.perHit === true && ridesThisCast(s));
    /** A positional cast fires its per-hit gains per sub-attack from the engine, through
     *  `applyPerHitSelfStatusesForSubAttack`, once the funnel knows which victims each hit did
     *  damage to (#655). A cast without `positionalLanding` fires them here. */
    const perHitGainsFireFromEngine =
        positionalLanding && hasVictim && perHitSelfStatuses.length > 0;
    for (const status of timedSelfBySlot) {
        if (!ridesThisCast(status) || selfStatusesBeforeRolls.has(status)) continue;
        if (status.perHit === true) {
            if (perHitGainsFireFromEngine) continue;
            // A passive gain riding the cast's hits reads the struck enemies as they stood BEFORE
            // the cast (owner ruling R15), and lands after the damage (`afterDamageClause`).
            if (hasVictim && anyStruckVictimMeets(status.conditions, preDebuffGateCtx))
                endOfTurnSelfStatuses.push({ status, critDecided: false });
            continue;
        }
        if (hasSelfCritGate(status.conditions)) {
            endOfTurnSelfStatuses.push({ status, critDecided: true });
            continue;
        }
        // The gate evaluates against THIS CASTER's post-debuff ctx (the status belongs to the
        // acting runtime — postDebuffGateCtx IS the caster's context); a gate asking about "the
        // target" passes once if any struck enemy qualifies (R17). Once it passes, the status
        // is applied to EVERY recipient: self → [caster]; ally/all-allies → all players, narrowed
        // per recipient inside `applyTimedSelfStatus`.
        // Each struck enemy is read with this cast's earlier-written DoT landings on it
        // (`castLandingsOverlay`, R29 — Anemone's "inflicts Corrosion III … If the primary target
        // has 3 or more damage over time effects"). postDebuffGateCtx already counts the cast's
        // landed named debuffs on the bound target, so only the DoTs are added.
        if (
            !(readsStruckEnemy(status.conditions)
                ? anyStruckVictimMeets(status.conditions, postDebuffGateCtx, (c, vid) =>
                      status.sourceSlot === action
                          ? castLandingsOverlay(c, vid, status.conditions, status.afterDotClauseIds)
                          : c
                  )
                : conditionsMet(status.conditions, postDebuffGateCtx))
        )
            continue;
        if (status.afterDamageClause === true || status.afterSupportClause === true) {
            endOfTurnSelfStatuses.push({ status, critDecided: false });
            continue;
        }
        applyTimedSelfStatus(status);
    }

    // (e) Effective self ability statuses this round (timed in-window + auras +
    // accumulating), gated vs postDebuffGateCtx. Fold their payloads into the self totals
    // exactly where scheduled buffs fold (toSimBuffs semantics).
    const selfAbilityStatuses: ActiveAbilityStatus[] = [
        ...statusEngine.timedAbilityStatuses('self', actor.id),
        ...statusEngine.activeAbilityStatuses('self', resolveCtx(postDebuffGateCtx), actor.id),
    ];
    const abilitySelfEffects = selfAbilityStatuses.map((s) => payloadToSelectedBuff(s.payload));
    // The cast's own named statuses, one instance per family — the list the final fold and the
    // enemy-shadowing comparison both read. The gate-only crit partials take its totals, so the
    // modifier gate (modifierCtx, below) sees every named layer; the full fold (and the other
    // channels) is owned by effectiveDamageStatsOf.
    const selfNamedBuffs = strongestPerFamily([...scheduledSelfBuffs, ...abilitySelfEffects]);
    const selfNamedTotals = calculateBuffTotals(toSimBuffs(selfNamedBuffs));
    critBuffForGates = selfNamedTotals.critBuff;
    critDamageForGates = selfNamedTotals.critDamageBuff;
    // The enemy-applied stat deltas (Crit Power Down and the rest of the shadowed channels),
    // resolved once: the owner-vs-target crit-power gates read it through `critDamageForGates`,
    // and the damage fold below adds it to `extras`.
    const enemyAppliedDelta = enemyAppliedFamilies
        ? shadowedDelta(enemyAppliedFamilies, selfNamedBuffs, TURN_SHADOW_CHANNELS).delta
        : undefined;
    critDamageForGates += enemyAppliedDelta?.critDamage ?? 0;

    // Snapshot lists for this round / context: ability statuses appended AFTER
    // scheduled ones (KNOWN-DIFF c ordering).
    const abilitySelfActive = selfAbilityStatuses.map((s) => s.active);
    const activeSelfBuffsForRound = [...entry.activeSelfBuffs, ...abilitySelfActive];
    // Self-buff names visible to the condition engine (modifiers, payload abilities,
    // both buildRoundContext calls below). Includes ability self statuses now.
    const activeSelfBuffNames = activeSelfBuffsForRound
        .filter((ab) => ab.stacks === undefined || ab.stacks > 0)
        .map((ab) => ab.buffName);
    /** The same buffs, counted one per stack (R37) — the ability statuses carry their payloads,
     *  whose declared stacks an unspent timed entry's `active` omits. */
    const activeSelfBuffCount = buffStackCountWithLedger(statusEngine, actor.id, [
        ...entry.activeSelfBuffs.filter((ab) => ab.stacks === undefined || ab.stacks > 0),
        ...selfAbilityStatuses,
    ]);

    // Fold active passive modifiers (firing skill + passive slot) into the round's
    // buff totals so they affect damage exactly like an equivalent buff. Folded here,
    // after enemy modifiers are known but before the effective-stat computations consume
    // the buff totals. The PRE-modifier crit estimate (cappedCrit(critBuffForGates), layers
    // 1+2+3) is used only for the rare self-crit-gated modifier condition, avoiding a
    // self-referential gate.
    /** The bound target's OWN buffs, for the damage gates asking about the enemy being hit ("+15%
     *  to enemies with Stealth" — Lodolite; "additional damage to enemies affected by Taunt" —
     *  Rikra), read by the modifier and payload contexts below. The side-wide union is what
     *  `enemyBuffNamesArg` carries. Without a reading (a non-positional run) the one enemy's union
     *  is its own. */
    const boundTargetBuffNames = targetGateReading?.buffNames ?? enemyBuffNamesArg;
    /** The bound target's pre-turn debuff names plus what this cast landed on it ahead of its
     *  damage clause: clauses resolve in written order, so the cast's damage and its payload gates
     *  see a status written before the damage clause ("inflicts Stasis … and deals 210% damage" —
     *  Tygr's "+30% to enemies with Stasis" and his "after damaging an enemy affected by Stasis").
     *  A resisted or after-damage clause adds nothing. Undefined stays undefined (DPS sentinel).
     *  Every other struck enemy gets the same overlay in the engine's per-victim refolds
     *  (`CastNamesBeforeDamage`). */
    const castNamesOnTarget = hasVictim ? beforeDamageNamesByVictim.get(enemy.id) : undefined;
    const enemyNamesWithCastLandings =
        enemyDebuffNamesArg === undefined || castNamesOnTarget === undefined
            ? enemyDebuffNamesArg
            : [
                  ...enemyDebuffNamesArg,
                  ...[...castNamesOnTarget].filter((n) => !enemyDebuffNamesArg.includes(n)),
              ];
    const modifierCtx = buildRoundContext({
        // Live adjacency / kill counts (Panguan, Centurion, Judge) — see `liveCountCtx`.
        ...liveCountCtx,
        selfBuffNames: activeSelfBuffNames,
        selfBuffCount: activeSelfBuffCount,
        landedEnemyDebuffCount: namedDebuffCount(landedEnemyDebuffs),
        ...dotReadings(boundTargetDoTs),
        effectiveCritRate: damageNoCrit ? 0 : cappedCrit(critBuffForGates),
        enemyType,
        enemyHpPct,
        // See preDebuffGateCtx's matching note above — same `hasVictim` discriminator.
        noOpposingVictim: !hasVictim,
        selfHpPct: selfHpPctArg,
        targetHpPct: targetHpPctArg,
        targetRepairedThisRound: targetRepairedThisRoundArg,
        wasHitThisRound: wasHitThisRoundArg,
        enemyBuffNames: boundTargetBuffNames,
        enemyBuffCount: enemyBuffCountArg,
        debuffedEnemyCount: debuffedEnemyCountArg,
        enemyDebuffHolderCounts: enemyDebuffHolderCountsArg,
        enemyDebuffNames: enemyNamesWithCastLandings,
        selfDebuffNames: selfDebuffNamesArg,
        selfDebuffCount: selfDebuffCountArg,
        selfShielded: actor.shieldPool > 0,
        // Max HP is static for the fight (`maxHp`), as in preDebuffGateCtx above. Kept so a
        // future on-cast modifier gate on this subject fires rather than reading `false`.
        selfShieldFull: maxHp > 0 && actor.shieldPool >= maxHp,
        // Malvex charged Barrier: the TARGET's shield-presence gate (see victimShieldGateCtx). No
        // corpus MODIFIER ability gates on this subject today; populated for the same reason its
        // `selfShielded` neighbour is — an absent field makes a future gate on this ctx silently
        // never fire, which is worse than a field nothing reads yet.
        ...victimShieldGateCtx(enemy),
        turnsTaken: actor.turnsTaken,
        // Only the modifier ctx needs this — it feeds
        // modifierAbilities/modifierTotalsFromAbilities (Selenite's count-scaling passive).
        // The per-victim re-fold spreads this ctx unchanged (only enemyDebuffNames/
        // enemyBuffNames/enemyHpPct are swapped per victim), so it naturally stays constant
        // across the delta computation — no per-victim distribution, matching the design
        // (this is a global count, not a per-target gate).
        stealthedEnemyCount: stealthedEnemyCountArg,
        // Own-side shielded count (Zenith's count-scaling passive) — same "only the modifier ctx
        // needs this" rationale and same constant-across-victims property as the neighbour above:
        // it is a global count of the CASTER's own side, not a per-target gate.
        shieldedAllyCount: shieldedAllyCountArg,
        // The acting unit's own live crit power (Wildfire's
        // dotDamage scaling source). Only modifierCtx needs it — same "only the modifier
        // ctx needs this" rationale as stealthedEnemyCount above. critDamageForGates is the
        // PRE-modifier (layers 1+2+3) estimate; see its declaration for why layer 4 is
        // deliberately excluded (self-referential-gate avoidance, mirrors critBuffForGates).
        selfCritPower: critDamage + critDamageForGates,
    });
    // Distributed all-allies auras (Lodolite/Panguan-shape)
    // append AFTER this actor's own firing + passive abilities — array order only affects
    // scaling-condition positional context (ctxFor in gateFiringAbilities, which this list
    // does not feed), so ordering is inert here; every ability folds independently in
    // modifierTotalsFromAbilities. Defaults to [] when no ally aura is present.
    const selfModifierAbilities = [
        ...(firingSkill?.abilities ?? []),
        ...(passiveSkill?.abilities ?? []),
    ];
    const modifierAbilities = [...selfModifierAbilities, ...(args.allyModifierAbilities ?? [])];
    // Pull the enemy-status-name-gated dotDamage abilities
    // (Wildfire's Scorching Radiation crit-power bonus) OUT of the abilities fed to the
    // cast-time fold below — they must be re-evaluated per VICTIM per TICK against that
    // victim's own live status (turnCtx.victimGatedDotDamage, resolved in engine.ts's
    // tickDoTs), not baked once against the primary target. `dotDamageUnconditional` is
    // derived from the FULL flat list (self + every ally aura source) so it correctly
    // excludes name-gated dotDamage from EITHER provenance — carries every OTHER ability
    // unchanged (all channels, plus any non-name-gated dotDamage source e.g. Decimation set
    // gear); for every ship without such a modifier this equals `modifierAbilities`.
    //
    // The CONDITIONAL half is NOT taken from the flat list, because the flat list
    // loses PROVENANCE (self vs. which ally sourced it) — and the locked game rule requires
    // Wildfire's team-aura bonus to scale by the SOURCE's crit power, not the recipient's
    // (`modifierCtx.selfCritPower` below is the RECIPIENT's). Instead: this actor's OWN
    // conditional dotDamage (ctx = modifierCtx) is partitioned from
    // `selfModifierAbilities` ALONE, and each ally aura source contributes its OWN entry,
    // partitioned from JUST that source's abilities, with `selfCritPower` swapped to that
    // source's own live crit power. No double-apply: a given ability object is folded via
    // AT MOST one of {dotDamageUnconditional, the self entry, one ally-source entry} — the
    // flat-list `unconditional` split above already removes every name-gated ability
    // (self AND ally) from the general fold, and each ally source's abilities are
    // partitioned in isolation (one source's list can't leak into another's or into self's).
    const { unconditional: dotDamageUnconditional } =
        partitionDotDamageAbilities(modifierAbilities);
    const selfDotDamageConditional = partitionDotDamageAbilities(selfModifierAbilities).conditional;
    const allyDotDamageGated = (args.allyDotDamageAuraSources ?? [])
        .map((src) => ({
            abilities: partitionDotDamageAbilities(src.abilities).conditional,
            ctx: { ...modifierCtx, selfCritPower: src.sourceCritPower },
        }))
        .filter((entry) => entry.abilities.length > 0);
    const victimGatedDotDamage = [
        ...(selfDotDamageConditional.length > 0
            ? [{ abilities: selfDotDamageConditional, ctx: modifierCtx }]
            : []),
        ...allyDotDamageGated,
    ];
    // Final effective-stat fold: `selfNamedBuffs` (scheduled + ability statuses, one instance
    // per family) + `extras` + layer 4 modifierAbilities gated by modifierCtx. The turn loop
    // owns gating/side effects.
    // `Charged Overdrive II`'s `chargedOverdrivePen` was read/consumed above, before the
    // self-status-apply loop; folded here into base.castPenBonus rather than into
    // effectiveStats.ts: `dmgStats` is turn-local, rebuilt every turn, so the bonus cannot outlive
    // this cast. Pushing it into the standing stat instead would leak +20% pen into every later hit
    // AND into the DPS-mode aggregate scalars and the buff-display UI, which is exactly what
    // name-keying exists to avoid.
    /** #396: the EFFECTIVE (post-shadowing) enemy-applied heal contribution this turn's fold
     *  actually added, captured at the fold and republished on `turnCtx` below. */
    let enemyAppliedHealDelta:
        { enemyAppliedIncomingHealPct: number; enemyAppliedOutgoingHealPct: number } | undefined;
    // #389/#396: fold this actor's enemy-APPLIED families into `extras`, with the owner's
    // cross-store tier shadowing applied (highest tier wins per named family, regardless of which
    // side applied it). Four channels: `Attack Down` / `Out. Damage Down` (#389) and
    // `Inc. Repair Down` / `Out. Repair Down` (#367's channels, shadowed here by #396).
    //
    // WHY ALL FOUR SIT HERE. The shadowing comparison needs this actor's OWN named statuses on the
    // same channels, and those live in TWO lists: the scheduled self-buffs and
    // `abilitySelfEffects` (resolved). The second does not exist yet at the early `preFight`
    // site, which is why the delta is computed down here rather than shadowed in place.
    //
    // THE SELF LIST MUST MATCH WHAT THE FOLD CONSUMES, or the subtraction inside `shadowedDelta`
    // removes a contribution the totals never contained. Both read `selfNamedBuffs`.
    //
    // TWO LAYERS ARE DELIBERATELY EXCLUDED, because neither is a NAMED family and so neither can
    // participate in family shadowing: layer 4 `modifierAbilities` (un-named ability modifier
    // channels like "+30% damage to Stasis enemies") and the squad-leader `preFight` baseline
    // (including `preFight.outgoingHeal` / `preFight.incomingHeal`), carried in `extras`. Both
    // contribute to the totals; they are invisible to the shadowing comparison.
    //
    // #398 — the crit-RATE gate estimate (`critBuffForGates`, consumed as `cappedCrit(...)` before
    // this point) does not see the enemy-applied `Crit Rate Down`: it carries the same documented
    // approximation as layer 4 (`modifierAbilities`, excluded for self-referential-gate
    // avoidance). The crit-POWER estimate (`critDamageForGates`) DOES carry the enemy-applied term,
    // because the owner-vs-target crit-power gates read it (see `enemyAppliedDelta`). The
    // AUTHORITATIVE values are exact: `effectiveCrit` / `dmgStats.critDamage` drive the real crit
    // rolls and damage, and the ctx publishes `effectiveCritRate: effectiveCrit`.
    //
    // Absent/empty map → empty deltas, and the self side is not even read.
    if (enemyAppliedDelta) {
        const delta = enemyAppliedDelta;
        extras.attackBuff += delta.attack ?? 0;
        extras.outgoingDamageBuff += delta.outgoingDamage ?? 0;
        extras.incomingHealBuff += delta.incomingHeal ?? 0;
        extras.outgoingHealBuff += delta.outgoingHeal ?? 0;
        // #398: the three damage-path stat channels. `crit`/`critDamage` reach the per-hit crit
        // roll and the crit multiplier through `dmgStats` immediately below; `security` reaches the
        // security-scaled damage basis. `speed` and `hacking` are NOT folded here — they have no
        // consumer on this path and are wired at `foldActorBuffTotals` instead (see
        // TURN_SHADOW_CHANNELS' own doc for the split).
        extras.critBuff += delta.crit ?? 0;
        extras.critDamageBuff += delta.critDamage ?? 0;
        extras.securityBuff += delta.security ?? 0;
        // The actor's own defence is the basis of defence-scaled damage and heals.
        extras.defenceBuff += delta.defense ?? 0;
        // The EFFECTIVE enemy-applied contribution, published below so a cross-actor reader can
        // subtract exactly what this ctx contains (`liveHealChannelPct`, #367's staleness fence).
        // It is the DELTA, not the raw applied value: under shadowing those differ whenever the
        // actor carries its own instance of the same family, and subtracting the raw value would
        // remove a term the total never held.
        enemyAppliedHealDelta = {
            enemyAppliedIncomingHealPct: delta.incomingHeal ?? 0,
            enemyAppliedOutgoingHealPct: delta.outgoingHeal ?? 0,
        };
    }
    const dmgStats = effectiveDamageStatsOf({
        base: {
            attack,
            defence,
            crit,
            critDamage,
            hp,
            // #361: read off the actor rather than `runtime`, which carries no security — the
            // fold (base + securityBuff, no affinity) matches liveDebuffLandingChance's effSec.
            // eslint-disable-next-line no-restricted-syntax -- base security fed into effectiveDamageStatsOf, which adds the live securityBuff
            security: actor.stats.security ?? 0,
            defensePenetration,
            castPenBonus: chargedOverdrivePen,
        },
        selfNamedBuffs,
        extras,
        modifierAbilities: dotDamageUnconditional,
        modifierCtx,
    });
    const effectiveAttack = dmgStats.attack;
    // The one direct-hit outgoing factor that multiplies OUTSIDE the Out. Damage buff sum: the
    // squad-leader outgoing bonus (R199).
    const outgoingSeparateFactor = 1 + (args.preFight?.outgoingDamage ?? 0) / 100;
    // The squad-leader secondary-target bonus rides the positional scalars; only covered
    // footprint cells read it (`victimHitDamageParts`).
    const secondaryTargetPct = args.preFight?.outgoingDamageSecondaryTargets ?? 0;
    const secondaryTargetScalar =
        secondaryTargetPct !== 0 ? { secondaryTargetFactor: 1 + secondaryTargetPct / 100 } : {};
    // Full buff total at the final fold (named layers, extras and layer 4).
    const effectiveCrit =
        args.deferAbilityPerformedToEngine === true
            ? realAffinityCappedCrit(dmgStats.totals.critBuff)
            : cappedCrit(dmgStats.totals.critBuff);
    const effectiveCritDamage = dmgStats.critDamage;
    // Per-hit crit checks (game-verified 2026-06-06): each hit of a multi-hit skill
    // draws the deterministic crit gate INDIVIDUALLY. Draw count = the UNGATED firing
    // skill's hit count (schedule is cast-based like the old single draw — gating
    // never changes the number of draws; a skill with no damage ability keeps the
    // legacy hits=1 default → one draw, unchanged schedule). A noCrit attack draws
    // nothing (the gate does not advance — unchanged). Decided AFTER the modifier
    // fold-in so the draws use the final effective crit rate; modifierCtx above
    // deliberately keeps the probability-based estimate (see spec).
    // KNOWN LIMITATION (mirrors the noCrit caveat at the damageNoCrit read): the draw
    // count follows the UNGATED hit count — if the damage ability itself were
    // conditionally gated off, the gate would still advance. Not representable from
    // parser output today (gate conditions never land on active/charged damage).
    const drawHits = damageNoCrit ? 0 : damageInputsFromSkill(firingSkill).hits;
    const critGate = action === 'charged' ? chargedCritGate : activeCritGate;
    // Per-victim crit resolver for the positional AoE path (per-victim crit). The anchor's
    // own hitCrits are still rolled by the per-hit loop below (using the SAME critGate); a
    // covered victim resolves via this closure at ITS OWN affinity-capped rate — a victim the
    // attacker is at an affinity disadvantage against crits less often. The UNCAPPED crit total
    // (before any affinity cap) is `crit + dmgStats.totals.critBuff`; we cap it against THIS
    // victim's matchup (NOT the representative cappedCrit, which uses the bound target's cap).
    const uncappedCritTotal = crit + dmgStats.totals.critBuff;
    const rollVictimCrit = (victim: CombatActor): boolean => {
        // A noCrit attack can never crit — mirror the anchor (drawHits=0 → hitCrits empty
        // → anchorCrit false) and, critically, draw NOTHING so the RNG schedule stays
        // unperturbed for noCrit AoE.
        if (damageNoCrit) return false;
        // This victim's own matchup, overrides included: a covered victim holding a Defensive
        // Affinity Override caps this attacker's crit against it exactly as the anchor would.
        return critGate(
            alwaysCrits
                ? 1
                : affinityCappedCritRate(uncappedCritTotal, affinityModsVsVictim(victim))
        );
    };
    /** Covered footprint enemies' sub-attack-0 crits, rolled early for the DoT block (see its
     *  `victimCritOf`). The engine's apply takes each one from here instead of rolling again. */
    const coveredFirstHitCrit = new Map<string, boolean>();
    /** The per-victim crit resolver handed to the engine's positional apply. */
    const rollVictimCritForApply = (victim: CombatActor, subAttackIndex?: number): boolean => {
        if (subAttackIndex === 0) {
            const early = coveredFirstHitCrit.get(victim.id);
            if (early !== undefined) {
                coveredFirstHitCrit.delete(victim.id);
                return early;
            }
        }
        return rollVictimCrit(victim);
    };
    // Per-hit outgoing amplification (Menace/Giant Slayer) on the firing hit only.
    // Sourced from the always-active passive slot. With no amplification ability OR no
    // engine-supplied proc gate, the loop never calls outgoingAmplificationForHit and the
    // weighted sums collapse to (nonCritHits, critHits). A proc's % joins the Out. Damage buff
    // sum (R198), so an amplified hit weighs (1 + Out + amp) / (1 + Out) against the
    // `nonCritFactor` that already carries (1 + Out).
    const outgoingBuffFactor = 1 + dmgStats.totals.outgoingDamageBuff / 100;
    const ampAbilities = (passiveSkill?.abilities ?? []).filter(
        (a) => a.config.type === 'outgoing-amplification'
    );
    const targetHigherAttack =
        args.targetEffectiveAttack !== undefined && args.targetEffectiveAttack > effectiveAttack;
    const rollOutgoingProc = args.rollOutgoingProc;
    let critHits = 0;
    const hitCrits: boolean[] = [];
    /**
     * The FIRST firing-hit crit draw's outcome — the ONE crit result the passive-slot damage
     * instance reuses, in both of the channels that carry it (task-18 finding 4).
     *
     * Not `hitCrits[0]`: the loop below draws `drawHits` times whether or not a damage ability
     * fired, but only PUSHES when one did (`damageInputsFromSkill` reports `hits: 1` for a slot
     * with no damage ability, so the draw still happens). A cast with no firing-slot damage
     * ability therefore has an EMPTY `hitCrits` and a crit outcome all the same — reading
     * `hitCrits[0] ?? false` there declares the instance non-critical while the aggregate below
     * crits off that very draw. Capturing the draw itself is what makes the two agree in every
     * case. `false` when `drawHits` is 0 (a `noCrit` cast), which is the correct no-crit answer.
     *
     * NO EXTRA DRAW: this reads the existing per-hit draw, it does not add one.
     */
    let firstDrawCrit = false;
    let ampNonCritWeight = 0;
    let ampCritWeight = 0;
    // The engine resolves amplification per footprint victim exactly when it also takes over the
    // `ability-performed` emit — the same condition, spelled the same way as `deferAbilityPerformed`
    // further down. Kept as its own named const so the two reads cannot drift apart.
    const deferAmplificationToEngine =
        args.deferAbilityPerformedToEngine === true && hasDamageAbility;
    for (let h = 0; h < drawHits; h++) {
        const drawnCrit = critGate(effectiveCrit / 100);
        // A crit needs damage (owner ruling 2026-10-22): a cast whose firing skill deals no
        // damage — one that only inflicts Attack Down — never crits, so it raises no crit gate,
        // crit-landed debuff, or on-crit reaction (Hermes's "When an ally critically hits an
        // enemy"). The draw still happens so the RNG schedule is the same either way. Repair
        // crits roll on their own heal-crit gate and are untouched.
        const didCritHit = drawnCrit && hasDamageAbility;
        if (didCritHit) critHits += 1;
        // The passive-slot damage instance is itself a hit, so it keeps the raw draw.
        if (h === 0) firstDrawCrit = drawnCrit;
        // Only collect per-hit outcomes when a damage ability actually exists.
        // The draw still happens regardless, so the per-hit RNG draw count is stable.
        if (hasDamageAbility) hitCrits.push(didCritHit);
        // Only call outgoingAmplificationForHit when amplification is actually present AND a
        // proc gate is supplied — keeps the critGate sequence and behaviour untouched otherwise.
        //
        // NOT on the positional path. There the engine's per-victim apply is the authority on
        // amplification: it resolves the condition against each footprint victim's OWN crit
        // outcome and attack matchup, and THIS aggregate result is never applied to anyone's HP.
        // Drawing here as well would advance the SAME `procChanceGates` key
        // (`${ownerId}:${abilityId}`) a second time and leave the deferred `ability-performed`
        // damage basis decided by a coin flip the applied damage ignores. One verdict per
        // sub-attack, drawn where eligibility is actually known, is the rule; the accepted cost is
        // that the positional event's pre-funnel `damage` basis does not carry amplification
        // (it reflects no other per-victim outcome either). Non-positional / DPS / healing
        // casts are the sole consumer here.
        //
        // Damage-proportional reactives read the event's `deliveredDamage` (post-amplification,
        // per-victim, funnel-accurate) instead. This field is the pre-funnel DISPLAY basis that
        // buildCombatLog reads.
        const amp =
            ampAbilities.length > 0 && rollOutgoingProc && !deferAmplificationToEngine
                ? outgoingAmplificationForHit(
                      ampAbilities,
                      { didCrit: didCritHit, targetHigherAttack },
                      rollOutgoingProc
                  ) / 100
                : 0;
        // A buff sum at exactly −100% zeroes the hit whatever the proc adds to it; the ratio
        // is undefined there, so fall back to the bare proc factor.
        const weight =
            amp === 0
                ? 1
                : outgoingBuffFactor !== 0
                  ? (outgoingBuffFactor + amp) / outgoingBuffFactor
                  : 1 + amp;
        if (didCritHit) ampCritWeight += weight;
        else ampNonCritWeight += weight;
    }
    // Any-hit binary: feeds ctx self-crit gates, the RoundData row, and didCrit.
    // on-crit triggers consume critHits (per-critting-hit), NOT this binary — see
    // registerReactiveListeners in triggers.ts.
    const roundCrit = critHits > 0;
    const effectivePen = dmgStats.effectivePen;
    // The bound target's defence: its live profile when the engine supplies one (the read the
    // positional apply lands with), else the standalone caller's flat figure with this turn's
    // enemy-applied defence modifier.
    // ONE read of the live profile serves both victim terms below: defence here, and the incoming
    // channel at the damage assembly.
    const boundVictimProfile = victimDefenseProfile?.(scheduledEnemy.roundEnemyDebuffs);
    const damageReduction = boundVictimProfile
        ? victimDefenceReductionPct(boundVictimProfile, effectivePen)
        : (() => {
              const effectiveDefense =
                  enemyDefense * (1 + enemyDefenseModifier / 100) * (1 - effectivePen / 100);
              return effectiveDefense > 0 ? calculateDamageReduction(effectiveDefense) : 0;
          })();

    // Step 1: Calculate direct damage
    // The two sides of `composeDotDamageFactor`. Incoming, baked here: the Inc. DoT Damage Up of
    // the scheduled (UI-picked) enemy debuffs and of the aura/accumulating ability debuffs that
    // landed this round. The ticking or detonated victim's TIMED ability-applied Inc. DoT Damage
    // Up is added at the tick (`victimDotMult` in engine.ts) and at the detonation — read
    // `victimIncomingDotDamagePct`'s doc for the split. Outgoing: self Out. DoT (scheduled and
    // ability self-buffs), via dmgStats.
    const incomingDotPct = toEnemyDotModifier([
        ...scheduledEnemy.roundEnemyDebuffs,
        ...landedRecurringAbilityEnemy,
    ]);
    const outgoingDotPct = dmgStats.selfDotDamageModifier;
    // What every Corrosion and Inferno stack this cast inflicts freezes for its whole duration
    // (`ActiveDoTStack.appliedStats`). The turn ctx publishes the same figures.
    const castDotStats: AppliedDotStats = {
        effectiveAttack,
        outgoingDotPct,
        incomingDotPct,
        ...(victimGatedDotDamage.length > 0 ? { victimGatedDotDamage } : {}),
    };
    publishCastInfliction?.({
        ...castDotStats,
        detonationDamageModifier: dmgStats.detonationDamageModifier,
        splashModifier: dmgStats.bombSplashModifier,
    });
    // The direct-hit affinity mult; it honours the forced-affinity override (equals the runtime
    // scalar when no override). DoTs, Bombs and detonations never read it.
    const affinityMult = 1 + effAffinityDamageModifier / 100;
    const effectiveDefence = dmgStats.defence;
    const effectiveSecurity = dmgStats.security;

    // Per-round condition context for the condition engine. Built once
    // after landedEnemyDebuffs and effectiveCrit are known, but BEFORE Step 3
    // applies this round's fresh DoTs — so derivable counts read pre-Step-3 state.
    const ctx = buildRoundContext({
        // Live adjacency / kill counts (Panguan, Centurion, Judge) — see `liveCountCtx`.
        ...liveCountCtx,
        selfBuffNames: activeSelfBuffNames,
        selfBuffCount: activeSelfBuffCount,
        landedEnemyDebuffCount: namedDebuffCount(landedEnemyDebuffs),
        ...dotReadings(boundTargetDoTs),
        effectiveCritRate: effectiveCrit,
        enemyType,
        roundCrit,
        enemyHpPct,
        // See preDebuffGateCtx's matching note above — same `hasVictim` discriminator.
        // This is the ctx `gateFiringAbilities` gates against just below, i.e. the one that
        // actually reaches the Hermes-shaped repro (a self-shield gated on `enemy-debuff eq 0`).
        noOpposingVictim: !hasVictim,
        selfHpPct: selfHpPctArg,
        targetHpPct: targetHpPctArg,
        targetRepairedThisRound: targetRepairedThisRoundArg,
        wasHitThisRound: wasHitThisRoundArg,
        enemyBuffNames: boundTargetBuffNames,
        enemyBuffCount: enemyBuffCountArg,
        debuffedEnemyCount: debuffedEnemyCountArg,
        enemyDebuffHolderCounts: enemyDebuffHolderCountsArg,
        // With this cast's before-damage landings counted in — see `enemyNamesWithCastLandings`.
        enemyDebuffNames: enemyNamesWithCastLandings,
        selfDebuffNames: selfDebuffNamesArg,
        selfDebuffCount: selfDebuffCountArg,
        // Thread the acting actor's live own-turn counter so cast-path `every-n-turns` gates
        // (on-cast/active/charged) evaluate against the real N — symmetric with the reactive
        // (end-of-turn) drain path, which already reads it via the turnsTakenFor delegate.
        turnsTaken: actor.turnsTaken,
        // Owner-vs-target stat comparison (Bayah/Cobalt/Chakara), gating THIS cast's
        // payload abilities via gateFiringAbilities below. Sourced directly from the live
        // `actor`/`enemy` CombatActor pair — the SAME pairing every call site (focus/team/
        // enemy-walk) passes via buildTurnArgs's `runtime`/`enemy` — so this is team-symmetric
        // with zero player/enemy branching. The target half is omitted outright when
        // there is no victim (see victimStatGateCtx); the OWNER half below always has a subject.
        selfSpeed: liveSelfSpeed(),
        selfCurrentHp: actor.currentHp,
        // Mirrors modifierCtx's existing selfCritPower estimate (layers 1+2+3, pre-modifier) —
        // both this ctx and modifierCtx sit AFTER critDamageForGates' last write (the enemy-applied term), so
        // the value is identical and stable here.
        selfCritPower: critDamage + critDamageForGates,
        // The bound target's stats. Chakara's charge gate ("all damaged enemies have more
        // Speed") also asks every other struck enemy — see `isEveryStruckSelfGain`.
        ...victimStatGateCtx(enemy),
        // Enemies-hit-this-cast, gating Tygr's self-charge-gain (a `type:'charge'` on-cast
        // ability evaluated via gateFiringAbilities below, NOT a timed self-buff — so it needs
        // THIS ctx, distinct from Berserker's Marauder Rage which drains via the on-deal-damage
        // reactive path instead). aoeVictimIds is the actor's own splash-pattern footprint
        // (already computed pre-turn by buildTurnArgs for the AoE-purge fan-out) — undefined
        // in DPS/non-positional mode, which is exactly the single-target-cast and no-victim-cast
        // cases alike. Those two are NOT the same measurement — a single-target
        // cast hit its one target (1), a no-victim cast hit nobody (0) — so the fallback is keyed
        // on `hasVictim` (the same discriminator every other victim-derived field in this ctx
        // uses), not a bare `?? 1`. Absent is the wrong answer for the single-target case:
        // Tygr's own `eq 1`-shaped gate would then silently never fire.
        enemiesHitThisCast: aoeVictimIds?.length ?? (hasVictim ? 1 : 0),
        // SAME field/derivation as preDebuffGateCtx and modifierCtx above — REQUIRED here because THIS ctx is what
        // gateFiringAbilities consumes just below to gate `type:'control'` payload
        // abilities. APEX's charged Disable is modelled BOTH as a named debuff (gated by
        // preDebuffGateCtx) AND as a `control`-type ability (effect:'disable') — both twins carry
        // the same self-shield condition (in `buildShipAbilities`). A control whose paired status
        // was not attempted is gated by THIS ctx, so it needs selfShielded too, or such a control
        // would stay suppressed regardless of the caster's real shieldPool.
        selfShielded: actor.shieldPool > 0,
        // Static max HP (`maxHp`), the figure the drain-time gate (engine.ts's isSelfShieldFull)
        // reads too.
        selfShieldFull: maxHp > 0 && actor.shieldPool >= maxHp,
        // Malvex charged Barrier: the TARGET's shield-presence gate (see victimShieldGateCtx), for
        // the payload abilities gateFiringAbilities gates just below. No corpus payload ability gates
        // on this subject today (Malvex's own charge-slot Barrier is a timed self buff, gated by
        // postDebuffGateCtx); populated for the same silently-never-fires reason as its
        // `selfShielded` neighbour.
        ...victimShieldGateCtx(enemy),
    });

    // Hard gate: payload abilities whose conditions fail contribute nothing this
    // round. Walked in text order with a same-cast DoT overlay (see applyAbilities).
    // A self gain asking about "the target" passes once if any struck enemy qualifies (R17, R23);
    // one comparing the owner against the struck enemies needs every one of them to pass (R24).
    // The passive slot's on-cast self gains are judged the same way (Tygr's "After damaging an
    // enemy affected by Stasis … gains one extra action").
    const struckSelfGainGate = (
        ability: Ability,
        gate: Ability['conditions'],
        abilityCtx: ConditionContext
    ): ConditionContext | null | undefined => {
        if (isAnyStruckSelfGain(ability)) {
            // A count gate written after a DoT clause reads the stacks that clause LANDED on
            // each struck enemy (`castLandingsOverlay`, R29 — Anemone's Taunt), in place of
            // the payload gating's own count of every earlier stack.
            const dotsBefore = dotClausesBefore(ability.id);
            if (dotsBefore.length > 0 && readsCastCount(gate))
                return (
                    anyStruckVictimCtx(gate, ctx, (c, vid) =>
                        castLandingsOverlay(c, vid, gate, dotsBefore)
                    ) ?? null
                );
            return anyStruckVictimCtx(gate, abilityCtx) ?? null;
        }
        if (isEveryStruckSelfGain(ability))
            return everyStruckVictimMeets(gate, abilityCtx) ? abilityCtx : null;
        return undefined;
    };
    const { gatedSkill, ctxFor } = gateFiringAbilities(firingSkill, ctx, struckSelfGainGate);
    // A named revive resolves first in written order: the cast's own shields and extra actions
    // then reach the revived ally.
    for (const addId of revivesFromSkill(gatedSkill)) args.healing?.reviveAlly?.(actor.id, addId);

    // Control inflictions (Stasis, Provoke, Taunt, Concentrate Fire, Disable): emit `control-applied`
    // so reactions (on-stasis-applied) can fire. Each control effect's combat impact is modelled
    // in the engine (Overload is the sole deferred exception). An emitted-but-unconsumed event
    // changes nothing, so DPS-mode goldens are unaffected.
    //
    // A control effect reaches the engine BOTH as a named timed debuff (its buffName, routed
    // through the timed landing above, which OWNS the resist decision — Block-Debuff immunity,
    // affinity disadvantage on 'apply', and the landing-roll gate on 'inflict') AND, additively,
    // as this `type:'control'` ability. So the control loop never emits a resist of its own — the
    // named-status path already emits `debuff-resisted`.
    //
    // PAIRED, ATTEMPTED: when this cast attempted the control's paired named status on some
    // recipient (`castAttemptedStatusNames` — a recipient's gate admitted it), the control follows
    // that status: one event per recipient it LANDED on, naming that recipient; a recipient that
    // resisted gets none, and the others still emit. The control's own conditions are asked of
    // each such recipient against the payload `ctx` with its victim fields re-pointed at that
    // recipient as its status's gate saw them (`withVictimHalf`) — so a parsed twin, which
    // carries its status's conditions, agrees with the status on every recipient.
    //
    // GATED OFF: a paired status whose gate every recipient turned away did not happen, so its
    // control emits nothing (`castGateRejectedStatusNames`).
    //
    // OTHERWISE — no paired status reached the gate at cast time — a self or single-target
    // 'enemy' control emits ONCE, naming the cast's bound target (the caster for a self control
    // such as Taunt), gated by the payload `ctx`. The 'enemy' one needs a victim and is suppressed
    // by Block-Debuff immunity on the target and by its name among the scheduled-path resists. A
    // fan-out control emits nothing there.
    const resistedEnemyDebuffNames = new Set([
        ...resistedTimedEnemyNames,
        ...resistedScheduledTimedNames,
    ]);
    const gatedControls = new Set(controlAbilitiesFromSkill(gatedSkill));
    const emitControl = (effect: ControlEffect, controlledId: string): void => {
        bus.emit({
            type: 'control-applied',
            casterId: actor.id,
            targetId: controlledId,
            effect,
            round: r,
        });
    };
    for (const ctrl of controlAbilitiesFromSkill(firingSkill)) {
        if (ctrl.config.type !== 'control') continue;
        const effect = ctrl.config.effect;
        const pairedName = controlEffectLabel(effect);
        if (ctrl.target !== 'self' && castAttemptedStatusNames.has(pairedName)) {
            // Re-read each recipient as its status's gate saw it, the cast's earlier-written
            // landings included (`statusGateOverlay`).
            const paired = timedEnemyBySlot.find(
                (s) => ridesThisCast(s) && s.payload.buffName === pairedName
            );
            for (const { id, victim, held } of castLandedRecipients.get(pairedName) ?? []) {
                const victimCtx = paired
                    ? statusGateOverlay(recipientGateCtx(victim), victim.id, paired)
                    : recipientGateCtx(victim);
                // The caster half comes from `ctx`, so the caster's same-cast shield is re-read
                // the way the status's gate read it (`castSelfShieldOverlay`).
                const casterAndVictim = withVictimHalf(ctx, victimCtx);
                if (
                    !conditionsMet(
                        ctrl.conditions,
                        paired ? castSelfShieldOverlay(casterAndVictim, paired) : casterAndVictim
                    )
                )
                    continue;
                if (held) {
                    // Announced just ahead of its held status's `debuff-applied`.
                    const emitStatus = held.emitEvents;
                    held.emitEvents = (subAttackIndex) => {
                        emitControl(effect, id);
                        emitStatus(subAttackIndex);
                    };
                } else emitControl(effect, id);
            }
            continue;
        }
        if (ctrl.target !== 'self' && castGateRejectedStatusNames.has(pairedName)) continue;
        if (!gatedControls.has(ctrl)) continue;
        if (ctrl.target === 'self') {
            emitControl(effect, actor.id);
            continue;
        }
        // NO VICTIM ⇒ nothing was controlled, so there is no success to announce — and no target
        // to name. Fenced at the clause, like every other no-victim fence in this file: on a
        // no-victim turn nothing below would suppress the emit (`targetImmuneToDebuffs` is fenced
        // false, and only the scheduled resist list can populate `resistedEnemyDebuffNames`), and
        // the event is not inert — it wakes `on-stasis-applied` reactions.
        if (!hasVictim) continue;
        // A fan-out scope (adjacent / all enemies …) controls only the recipients its paired
        // status landed on, handled above; with none it controlled nobody. Only the single-target
        // 'enemy' scope names the bound target here.
        if (ctrl.target !== 'enemy') continue;
        // Standalone control with no named status: Block-Debuff immunity and control immunity
        // gate it.
        if (targetImmuneToDebuffs || immuneToEnemyStatus(enemy, pairedName)) continue;
        // Paired named status resisted on the scheduled path → suppress the success event.
        if (resistedEnemyDebuffNames.has(pairedName)) continue;
        emitControl(effect, enemy.id);
    }

    const { multiplier: rawMultiplier, hits, scalingAbility } = damageInputsFromSkill(gatedSkill);
    const effectiveMultiplier = rawMultiplier * hits;
    const secondary = secondaryFromSkill(gatedSkill);
    const dotsConfig = dotsFromSkill(gatedSkill);
    /** The caster's Viral extension for this cast's DoTs (`applyNewDoTs`). */
    const dotExtension = statusEngine.dotDurationExtensionFor(actor.id);

    let secondaryStatValue = 0;
    if (secondary) {
        // 'shield' reads the caster's own LIVE shieldPool at cast time (the SAME field
        // the I6 shield-strip mechanic reads/writes) — 0 by default (no starting pool), grown
        // only by the caster's own prior shield grants (self-cast or pre-combat seeding). No
        // DPS-mode special-casing needed: a solo DPS run without a healing-mode target never
        // processes on-cast self-shield grants (that block is gated on args.healing), so
        // shieldPool naturally stays 0 there too, EXCEPT for a "start of combat" pre-combat
        // shield seed (unconditional, seedPreCombatShields), which correctly still counts.
        // #361: 'security' is a scalar MULTIPLE of the caster's security carried as pct = N*100
        // (Prophet's "50x its security" -> 5000), so it divides by 100 like every other basis.
        // Named explicitly rather than left to the trailing fall-through: this chain defaults to
        // maxHp, so a basis the parser learns but this site does not would silently deal
        // HP-scaled damage with no type error to catch it — widening SecondaryDamageStat produced
        // ZERO tsc diagnostics, because nothing here is an exhaustive switch.
        const source =
            secondary.stat === 'defense'
                ? effectiveDefence
                : secondary.stat === 'shield'
                  ? actor.shieldPool
                  : secondary.stat === 'security'
                    ? effectiveSecurity
                    : maxHp;
        secondaryStatValue = source * (secondary.pct / 100);
    }

    // Conditional scaling bonus, folded additively into the skill multiplier.
    // Read from the firing skill's damage ability's own scaling rule. Derivable
    // conditions read this round's sim state (pre-Step-3 DoT arrays, so this
    // round's freshly-applied DoTs are not yet counted); manual conditions use
    // a static count. Threads the POSITIONAL context (ctxFor) so a damage ability
    // AFTER a same-cast dot scales with the fresh dot counted.
    const conditionalBonusPct = scalingAbility
        ? scaledBonus(scalingAbility, ctxFor.get(scalingAbility.id) ?? ctx)
        : 0;

    // Passive payload hit (Judge: "At the start of the round, this Unit deals 60%
    // damage to all enemies with less than 50% HP"). The always-active passive slot
    // can carry a gated damage ability; gate it per round against the same ctx and
    // add the passing hit as an extra damage instance. "Start of the round" matches
    // the entering-round enemyHpPct the gate evaluates. Uses the round's crit
    // outcome and defense math like the firing hit; its own noCrit is respected.
    const { gatedSkill: gatedPassive, ctxFor: passiveCtxFor } = gateFiringAbilities(
        passiveSkill,
        ctx,
        struckSelfGainGate
    );
    const passiveHit = damageInputsFromSkill(gatedPassive);
    const passiveScalingBonus = passiveHit.scalingAbility
        ? scaledBonus(
              passiveHit.scalingAbility,
              passiveCtxFor.get(passiveHit.scalingAbility.id) ?? ctx
          )
        : 0;
    const passiveMultiplier = passiveHit.multiplier * passiveHit.hits + passiveScalingBonus;

    // Charge manipulation: charges only accumulate on ACTIVE rounds. A charged
    // round fires the charged skill, which consumes all charges (reset to 0 at
    // the top of the loop) — nothing banks toward the next charge on that round
    // except the charged skill's own self-refill (the `action === 'charged'` branch).
    // Sourced from the firing skill AND the always-active passive slot (charge
    // auras: Hermes/Hemlock/Oleander/Cobalt) — both pre-gated by
    // gateFiringAbilities with their positional contexts. Self + ally gains are
    // added here and the total is capped at chargeCount, since charges never
    // exceed what the charged skill requires. A per-crit own charge (Asphodel) is
    // counted once every struck enemy's crit is known (`perCritChargeGain`).
    if (hasChargedSkill && action === 'active') {
        // OWN charge gains: self-targeted (and unscoped) charge abilities from the firing skill
        // + the always-active passive slot. Bumps the caster only, capped at its own chargeCount.
        const bonusCharges =
            chargeGainFromSkill({ gatedSkill, ctxFor, fallbackCtx: ctx, targetFilter: 'own' }) +
            chargeGainFromSkill({
                gatedSkill: gatedPassive,
                ctxFor: passiveCtxFor,
                fallbackCtx: ctx,
                targetFilter: 'own',
            });
        const oldChargeManip = actor.charges;
        actor.charges = Math.min(
            actor.charges + bonusCharges + (allyChargePerRound ?? 0),
            chargeCount
        );
        if (actor.charges !== oldChargeManip) {
            bus.emit({
                type: 'charge-changed',
                actorId: actor.id,
                round: r,
                oldCharge: oldChargeManip,
                newCharge: actor.charges,
                reason: 'manip',
            });
        }
    } else if (hasChargedSkill && action === 'charged') {
        // A charged skill that adds charges to ITSELF ("adds 2 charges to its Charged Skill",
        // Beleth) refills the pool its own cast just spent. Only the firing skill's own gains
        // count here; passive gains stay active-turn only, per the rule above.
        const refill = chargeGainFromSkill({
            gatedSkill,
            ctxFor,
            fallbackCtx: ctx,
            targetFilter: 'own',
        });
        const oldChargeManip = actor.charges;
        actor.charges = Math.min(actor.charges + refill, chargeCount);
        if (actor.charges !== oldChargeManip) {
            bus.emit({
                type: 'charge-changed',
                actorId: actor.id,
                round: r,
                oldCharge: oldChargeManip,
                newCharge: actor.charges,
                reason: 'manip',
            });
        }
    }
    // ALLY charge gains: ally/all-allies-targeted charge abilities bump EVERY player
    // actor (incl. this caster), each capped at its OWN chargeCount. Sourced from the FIRING
    // skill (`gatedSkill`), active OR charged — a grant riding the charged skill (Hayyan) fires
    // on a charged turn just as an active-skill grant fires on an active turn; recipients receive
    // regardless of their own action state. Applied at the SAME sequence point as own gains.
    // Independent of hasChargedSkill: a caster with no charged skill of its own can still grant
    // charges to allies (Hermes pattern). The engine supplies grantAllyCharges, which performs
    // the per-actor cap-bump; absent (standalone callers) → no-op.
    if ((action === 'active' || action === 'charged') && grantAllyCharges) {
        const allyCharges =
            chargeGainFromSkill({ gatedSkill, ctxFor, fallbackCtx: ctx, targetFilter: 'ally' }) +
            chargeGainFromSkill({
                gatedSkill: gatedPassive,
                ctxFor: passiveCtxFor,
                fallbackCtx: ctx,
                targetFilter: 'ally',
            });
        if (allyCharges > 0) {
            const isEnemyCaster = actor.side === 'enemy';
            const allyRoster = args.healing
                ? isEnemyCaster
                    ? args.healing.enemyIds
                    : args.healing.playerIds
                : (sameSideLiving ?? []).map((a) => a.id);
            // Stays unconditionally footprint-scoped even though `allyCharges` folds the passive
            // slot in: chargeGainFromSkill returns a scalar, so there is no per-ability slot to
            // consult here (unlike the heal/extend loops). Unobservable today — every corpus
            // passive ally-charge grant is REACTIVE (Graphite start-of-round, Liberator
            // on-enemy-destroyed, …) and therefore routes through triggers.ts's
            // `reactiveRecipients`, which does honour the passive rule. Split this if a
            // non-reactive passive ally-charge aura ever ships.
            const chargeRecipients = supportRecipients('all-allies', allyRoster);
            grantAllyCharges(
                allyCharges,
                footprintAllyIds !== undefined ? { recipientIds: chargeRecipients } : undefined
            );
        }
    }

    // ENEMY charge removal: enemy/all-enemies-targeted charge abilities REMOVE charges from every
    // enemy the cast strikes (the footprint victims, `aoeVictimIds`; the anchor when the caller has
    // no footprint; nobody on a no-victim cast), never from an enemy outside the pattern. Per
    // victim: floored at 0, immune actors and affinity-advantaged actors skipped (removeChargesFrom).
    // Sourced from the FIRING skill + the always-active passive slot, both pre-gated; summed as a
    // positive amount (the engine subtracts). Same active/charged sequence point as own/ally gains.
    // Absent removeChargesFrom (standalone callers without an opposing roster) → no-op.
    if ((action === 'active' || action === 'charged') && removeChargesFrom) {
        // An unbounded `'all'` removal in either slot DOMINATES any count removed alongside it:
        // emptying the pool subsumes subtracting from it.
        const wipesAllCharges =
            firesFullChargeWipe({ gatedSkill, ctxFor, fallbackCtx: ctx }) ||
            firesFullChargeWipe({
                gatedSkill: gatedPassive,
                ctxFor: passiveCtxFor,
                fallbackCtx: ctx,
            });
        const enemyChargeRemoval =
            chargeGainFromSkill({ gatedSkill, ctxFor, fallbackCtx: ctx, targetFilter: 'enemy' }) +
            chargeGainFromSkill({
                gatedSkill: gatedPassive,
                ctxFor: passiveCtxFor,
                fallbackCtx: ctx,
                targetFilter: 'enemy',
            });
        const chargeVictimIds = !hasVictim
            ? []
            : (aoeVictimIds ?? (targetId !== undefined ? [targetId] : []));
        const removal = wipesAllCharges ? 'all' : enemyChargeRemoval;
        if (removal === 'all' || removal > 0) {
            for (const vid of chargeVictimIds) removeChargesFrom(vid, removal, attackerAffinity);
        }
    }

    // Extra-action grants (game-verified: a full extra turn; the engine re-inserts
    // this actor into the round's remaining queue by speed). Sourced from the FIRING
    // skill + the always-active passive slot, both pre-gated by gateFiringAbilities.
    const extraActionGrants = [
        ...extraActionsFromSkill(gatedSkill),
        ...extraActionsFromSkill(gatedPassive),
    ];

    const preCritDamage =
        effectiveAttack * ((effectiveMultiplier + conditionalBonusPct) / 100) + secondaryStatValue;
    // Blended per-hit crit multiplier: critHits of drawHits hits crit, each at the
    // full (1 + critDamage) multiplier. Algebraically identical to splitting the
    // skill multiplier + secondary + conditional bonus evenly across hits and
    // critting each hit individually — so totals match per-hit expectation without
    // restructuring the damage assembly. drawHits 0 (noCrit) → fraction 0 →
    // multiplier 1 (the "cannot critically hit" path, unchanged).
    const critFraction = drawHits > 0 ? critHits / drawHits : 0;
    // The bound target's buff/debuff channel (its live profile's, else this turn's enemy-applied
    // modifier for a standalone caller), composed with its bucketed reductions (#672).
    const victimIncomingPct = boundVictimProfile
        ? (boundVictimProfile.incomingDamageModifierPct ?? incomingDamageModifier)
        : incomingDamageModifier;
    const nonCritParts = args.incomingReductionNonCrit ?? NO_INCOMING_REDUCTION;
    const incomingNonCrit = composeIncomingFactor(victimIncomingPct, nonCritParts);
    // The crit fraction composes its own (crit-conditional) reductions and the attacker's crit
    // penalty, expressed as a ratio against the non-crit factor so
    // damageCritMultiplier × nonCritFactor stays the per-hit expectation. No crit terms → 1.
    // Both downstream uses — postDefenseFactor (firing hit) and passiveCritMultiplier (passive
    // hit) — are the same attack against the same victim, so both read this ratio.
    const incomingCrit =
        composeIncomingFactor(victimIncomingPct, args.incomingReductionCrit ?? nonCritParts) *
        (1 - (args.attackerCritPenaltyPct ?? 0) / 100);
    const critIncomingRatio = incomingNonCrit !== 0 ? incomingCrit / incomingNonCrit : 1;
    const damageCritMultiplier =
        1 - critFraction + critFraction * (1 + effectiveCritDamage / 100) * critIncomingRatio;
    // Crit-independent damage pipeline (defense, outgoing/incoming, affinity) — shared
    // by the firing hit and the passive hit, which may differ in crit treatment (noCrit).
    const nonCritFactor =
        (1 - damageReduction / 100) *
        outgoingBuffFactor *
        outgoingSeparateFactor *
        incomingNonCrit *
        affinityMult;
    // Per-hit outgoing amplification (Menace/Giant Slayer), firing hit only. Collapses to
    // damageCritMultiplier when no amplification fired (ampNonCritWeight=nonCritHits,
    // ampCritWeight=critHits). critIncomingRatio carries the crit-family incoming reduction.
    const amplifiedCritMultiplier =
        drawHits > 0
            ? (ampNonCritWeight +
                  ampCritWeight * (1 + effectiveCritDamage / 100) * critIncomingRatio) /
              drawHits
            : damageCritMultiplier;
    const postDefenseFactor = amplifiedCritMultiplier * nonCritFactor;
    /**
     * ONE instance, ONE crit outcome — the single boolean BOTH channels that carry the
     * passive-slot hit read (task-18 finding 4): the aggregate `passiveDamage` just below, and
     * the `PassiveSlotHit.didCrit` the positional per-victim apply lands with.
     *
     * WHY IT IS NOT `damageCritMultiplier`. That factor is the FIRING skill's per-hit BLEND —
     * `1 - critFraction + critFraction × critMult`, i.e. the average over `drawHits` draws. It is
     * the right basis for a `hits: N` firing hit (N hits, `critHits` of them critical) and the
     * wrong one for the passive slot, which contributes exactly ONE hit that either crits or does
     * not. On a 2-hit cast with one crit it valued the instance at 1.5× while the positional apply
     * — reading `hitCrits[0]` — landed it at 2×, so the log's number and the enemy's health loss
     * disagreed by that ratio (measured: aggregate 750 vs applied 1000 on the fixture in
     * `passiveSlotHitCritParity`). Single-hit casts were unaffected, which is why nothing caught it.
     *
     * `noCrit` still forces false, exactly as `? 1` did. NO EXTRA DRAW: `firstDrawCrit` is the
     * per-hit loop's own first draw.
     */
    const passiveDidCrit = passiveHit.noCrit ? false : firstDrawCrit;
    const passiveCritMultiplier = passiveDidCrit
        ? (1 + effectiveCritDamage / 100) * critIncomingRatio
        : 1;
    const passiveDamage =
        effectiveAttack * (passiveMultiplier / 100) * passiveCritMultiplier * nonCritFactor;
    // A CAST WITH NO VICTIM DEALS NO DAMAGE — full stop (owner's ruling). Fencing the
    // EMIT was not enough: a no-victim turn has no defence to read (no profile; `enemyDefense`
    // resolves to 0), so `damageReduction` → `nonCritFactor` → `postDefenseFactor` would carry
    // these three magnitudes out as REAL numbers answering "an enemy with no defence" — the exact
    // disguised-ghost shape this rung deletes — and the CALLER folds them into the round
    // accumulator regardless of any event guard. It also zeroes the `% of damage dealt` support
    // basis below (`castDeliveredDamage ?? directDamage`), which is the same ruling applied to a
    // repair scaled off damage that never happened.
    // WHY THE THREE ASSIGNMENTS AND NOT A POINT FURTHER UP: the whole chain from
    // `damageReduction` down to `passiveDamage` above consists of intermediate FACTORS whose only consumers
    // are these three lines (grep-verified: `damageReduction`, `nonCritFactor`,
    // `postDefenseFactor`, `preCritDamage` and `passiveDamage` appear nowhere else), so no phantom
    // magnitude escapes past this point and each returned number is fenced where it is produced
    // rather than zeroed after the fact. `detonationDamage` is fenced at its own branch.
    // Corpus-inert today — no shipped ally-target ship carries a damage clause (plan §A.2) — so
    // this is zero movement.
    const directDamage = hasVictim ? preCritDamage * postDefenseFactor + passiveDamage : 0;
    const secondaryDamage = hasVictim ? secondaryStatValue * postDefenseFactor : 0;
    const conditionalDamage = hasVictim
        ? effectiveAttack * (conditionalBonusPct / 100) * postDefenseFactor
        : 0;

    // ability-performed: emitted below, once per SUB-ATTACK when not deferred to the engine (and
    // stopping early if the bound target is already dead — the R5 whiff guard) — see the loop's
    // own comment for cardinality and the DAMAGE split (not restated here).
    // PER-VICTIM CRIT SIGNAL: when the ENGINE will resolve this cast POSITIONALLY
    // (deferAbilityPerformedToEngine set AND a damage ability fired — the exact condition under
    // which the engine runs its per-victim apply, since its `positional` gate requires
    // positionalScalars != null ⟺ hasDamageAbility), DO NOT emit here. The engine emits ONE
    // `ability-performed` AFTER its per-victim apply so `didCrit`/`critHits` reflect the TRUE
    // per-victim outcomes rather than the anchor-only values.
    // The engine emits ONE event per SUB-ATTACK (a `hits: N` skill is N consecutive full-walk
    // attacks), each immediately followed by that sub-attack's own `attacked` events — so what
    // deferring preserves is the ability-performed → per-victim `attacked` bus order, per
    // sub-attack. With N=1 that is one event per positional cast.
    // Non-positional / DPS / healing (flag absent, or no damage ability): emitted inline in the
    // loop below, at the SAME per-sub-attack cardinality as the positional/engine path.
    const deferAbilityPerformed = args.deferAbilityPerformedToEngine === true && hasDamageAbility;
    // `hasVictim` fences the whole emitting block, not the emit inside it — every
    // `ability-performed` here NAMES the victim it was performed against, and with no victim the
    // attack did not happen to anybody.
    //
    // RULED CORRECT (owner): "a heal is not an attack, but a heal can still crit,
    // so it should fire the 'critically repaired' rider and not the 'critically hit an enemy'
    // rider." The engine already splits exactly that way, so this fence lands on the right side of
    // it: `on-crit` / `on-ally-crit` ride THIS event and are per-ATTACK, documented "critically
    // hits an enemy" (triggers.ts) — losing them off an ally-targeted support cast
    // is the INTENDED consequence, not collateral. The repair-crit rider is untouched:
    // `on-ally-critically-repaired` rides `heal-performed` and reads its own `critHits`
    // (triggers.ts), which the heal block below still emits. Hermes carries both riders and
    // is therefore the case to name: its ally-targeted repair fires the critically-repaired
    // rider and does NOT fire the critically-hit-an-enemy one.
    //
    // The cast's `directDamage` is 0 on this path (fenced at the assembly above), so nothing is
    // silently applied without an event either.
    if (!deferAbilityPerformed && hasVictim) {
        // ONE event per SUB-ATTACK, matching the positional path's interleaved emission
        // (engine.ts `emitDeferredAbilityPerformed`, per sub-attack). A `hits: N` skill is N
        // consecutive FULL-WALK attacks (locked rule R1), so outgoing riders must fire N times:
        // `on-deal-damage` (Burner's Inferno, Warpstrike's duration-reduction, Zeolite's purge),
        // `on-crit`, `on-ally-crit`. Enforcer + Burner applies THREE Inferno stacks in one cast,
        // not one (verified in-game 2026-08-08).
        //
        // CARDINALITY comes from `hits` — the GATED count (damageInputsFromSkill(gatedSkill)),
        // the same value that built `effectiveMultiplier`, so the event count and the damage it
        // splits derive from ONE number (clamped to at least 1 by `emitHits` below). Deliberately
        // NOT `drawHits`, which reads the UNGATED firingSkill and can only diverge if a gate lands
        // on an active/charged damage ability (not representable from parser output today — see
        // the KNOWN LIMITATION at the `drawHits` read). A cast with NO damage ability gets
        // hits === 1 from damageInputsFromSkill's default, so heal/buff/utility casts emit
        // exactly one event.
        //
        // `hits: 0` GUARD: the ability editor's `min={1}` is advisory HTML — a hand-stored 0
        // survives `damageInputsFromSkill`'s `?? 1` (that only guards `undefined`) and
        // `parseInt('0', 10) === 0`. A bare `h < hits` loop would then run zero times: no event,
        // no riders, no log row, silently dropping the ONE zero-damage event this path must
        // still emit. `emitHits` (declared just above the loop) clamps BOTH the loop
        // bound and the damage divisor to the same value so they cannot drift apart, reproducing
        // that one event exactly (directDamage undivided) for an explicit hits:0 cast.
        //
        // DAMAGE per event is the cast's pre-funnel `directDamage` split N ways — the SAME basis
        // and the SAME split the positional path uses (`share = dap.damage / emitting.length`).
        // Sigma over the loop reproduces the cast's total `damage` exactly, so NO damage
        // total moves. Looping buys zero damage accuracy (victimDamage.ts proves the fold
        // is algebraically identical); it buys one derivation of "a sub-attack" instead of two
        // that can drift.
        //
        // KNOWN ASYMMETRY, deliberately NOT decided here:
        // `secondaryStatValue`, `conditionalBonusPct` and the passive-slot hit (`passiveDamage`,
        // computed just above and added into `directDamage` BEFORE this divisor) are each folded
        // in ONCE per cast while the base multiplier scales with `hits`, so each sub-attack
        // receives 1/N of a single secondary / conditional / passive payload rather than a full
        // one. All three are the same class. Note the split is REPORTING-only for all three: the
        // cast's Sigma is unchanged, so no damage total moves — what is uncertain is only whether
        // a per-sub-attack rider reading `e.damage` should see a 1/N share of them. Untestable
        // in-game today (no multi-hit ship carries defence/HP-scaling or a conditional bonus);
        // flagged for the next in-game pass rather than silently resolved.
        //
        // RULE R5 ("with no living target left, the multi-hit simply stops dealing damage",
        // verified in-game 2026-08-08). The `enemy.destroyedRound !== undefined` break at the top
        // of the loop below implements the LOG/EVENT half of it, and ONLY that half: it stops the
        // remaining sub-attacks from emitting `ability-performed`, so they open no log row and fire
        // no outgoing rider. It computes and applies NO HP loss — `directDamage` was totalled
        // above, before this loop, and still flows out unchanged in this function's return value
        // for the CALLER to apply. So the damage half of R5 remains the caller's responsibility on
        // this path; do not read the break as making a dead-target multi-hit deal zero.
        // The branch is structurally UNREACHABLE on this path (derivation below) and is built
        // anyway, so that the whiff safety is INTENTIONAL rather than an incidental side-effect
        // of unrelated plumbing.
        // Because the branch is unreachable, its ONLY coverage is a direct-runPlayerTurn test
        // (`__tests__/multiHitInlineEmitGuards.test.ts`); no integration test can take it, so do
        // not "consolidate" that test into one.
        //
        // WHICH SIGNAL, AND WHY NOT `currentHp <= 0`. `currentHp <= 0` conflates "at the HP
        // floor" with "dead", and those are different facts: an actor clamped at 0 that never
        // died, and an actor that was NEVER ALIVE, both read the same way. Gating on it silences
        // the focus's whole event stream from the moment cumulative damage crosses `enemyHp`
        // (reproduced in `multiHitInlineEmitGuards.test.ts`'s runCombat-level block).
        // `destroyedRound` is the canonical aliveness signal (state.ts, stamped by
        // `recordDestroyed` — the same signal the dead-owner gate in triggers.ts reads), so the
        // guard fires only on a genuinely destroyed bound target.
        //
        // THE UNREACHABILITY DERIVATION, and it is self-sufficient: this loop never mutates HP.
        // It only emits events, and the listeners those events reach are enqueue-only (the
        // listener contract, triggers.ts), draining at end of turn. The bound target's actual
        // currentHp decrement happens exactly ONCE, after `runPlayerTurn` returns, via the
        // caller's own aggregate apply. So a mid-cast kill inside this loop is impossible —
        // including on the symmetric reverse invocation (an enemy actor's turn against a player
        // `enemy`/tgt, e.g. healing mode's tank). An already-dead bound target is impossible one
        // step EARLIER, at resolution: a resolved victim is drawn from `positionalBinding`'s
        // living-only `byCell` and can never be a corpse (tripwired in
        // `dummyReachability.test.ts`'s `A RESOLVED VICTIM IS ALIVE`).
        //
        // That derivation reasons about MID-CAST HP application only, and what the guard buys is
        // the LOG/EVENT half of R5: however the bound target dies mid-cast, the remaining
        // sub-attacks emit nothing, so no phantom sub-attack row or rider firing can result. The
        // damage half stands with the caller.
        // The positional path, where the rule is also observable, implements it separately at
        // positionalApply.ts's per-sub-attack anchor re-resolution against `opposingLiving`.
        const emitHits = hits > 0 ? hits : 1;
        for (let h = 0; h < emitHits; h++) {
            // R5 whiff guard. `destroyedRound` is the bound target's DEATH stamp
            // (state.ts, written once by `recordDestroyed`): once set, the remaining
            // sub-attacks land on a corpse and, per R5, deal nothing — so they emit nothing either.
            // Deliberately NOT `currentHp <= 0`, which is an HP FLOOR and not a death — see
            // WHICH SIGNAL in the derivation above.
            // EVENTS only: the cast's `directDamage` is already totalled and is returned to the
            // caller regardless of where this break lands, so the damage half of R5 is not
            // enforced here. Unreachable through any production cast (the derivation above), and
            // INTENTIONALLY built anyway.
            // `enemy` is narrowed non-optional here — the enclosing block is fenced on the
            // victim, so a no-victim turn emits nothing at all rather than reaching this break.
            if (enemy.destroyedRound !== undefined) break;
            // This sub-attack's OWN crit outcome, from the draws the per-hit loop above already
            // collected. `hitCrits` is populated only when a damage ability fired and only for
            // `drawHits` entries, so fall back to the cast-wide binary when it is empty: a noCrit
            // cast (drawHits 0 -> roundCrit false) and a non-damage cast (hitCrits never pushed,
            // hits === 1, roundCrit carries the single draw) both then reproduce exactly the value
            // the old single emit carried.
            const subCrit = hitCrits.length > 0 ? (hitCrits[h] ?? false) : roundCrit;
            bus.emit({
                type: 'ability-performed',
                actorId: actor.id,
                targetId: enemy.id,
                round: r,
                abilityType: 'damage',
                damage: directDamage / emitHits,
                didCrit: subCrit,
                // 1, not the cast-wide `critHits`: this counts the critting VICTIMS within THIS
                // sub-attack, which for the single bound non-positional enemy is exactly the crit
                // binary. That is the SAME meaning the positional path carries
                // (sub.critVictimIds.length), which is what lets triggers.ts's `on-crit` listener
                // drop its second, non-positional branch. At hits === 1 this is identical to the
                // old payload WHENEVER `drawHits` is also 1 — which is every cast the parser can
                // produce, since `hits` and `drawHits` diverge only when a gate lands on an
                // active/charged damage ability (see the KNOWN LIMITATION at the `drawHits` read
                // above). In that hand-authored-only case — a gated-off `hits: 3` ability leaving
                // hits 1 with drawHits 3 — the old payload could carry critHits up to 3 and this
                // one caps at 1. Deliberate: 1 is the CORRECT value under the new per-sub-attack
                // meaning (critting victims in this sub-attack, and there is exactly one bound
                // victim), and the two sentences must not be read as claiming drawHits is always 1.
                ...(subCrit ? { critHits: 1 } : {}),
                // The outgoing reactive listeners stamp this onto the intents they enqueue so
                // the end-of-turn drain — which runs once per turn, after every sub-attack — can
                // gate at sub-attack scope (`passesProcChanceGate`'s memo key; the per-victim
                // `firedKey` in the reactive-damage branch). Emitted unconditionally now that this
                // path has a real sub-attack identity. Safe at hits === 1: both maps
                // (`procDecisionThisSubAttack`, `reactionFiredThisAttack`) are cleared at every
                // actor turn-start (engine.ts) and both keys are already owner-scoped,
                // so moving the suffix from 'x' to 0 is a pure rename with no collision.
                subAttackIndex: h,
                sourceSlot: action,
                didHit: true,
            });
        }
    }

    /** The bound victim's DoT, Bomb and accumulator containers — the loose ones this turn was
     *  handed. Every other struck enemy's come off `opposingVictimById`. */
    const primaryHolder: DebuffEntryHolder = {
        corrosionEntries,
        infernoEntries,
        genericDoTEntries,
        pendingBombs,
        pendingAccumulators,
    };
    /** Where an extension that reaches enemy `vid` finds its DoTs, Bombs and accumulators: the
     *  primary (or the no-id bound victim) reads the loose containers, any other id its own actor.
     *  `undefined` when the id names no known victim. */
    const debuffHolderFor = (vid: string | undefined): DebuffEntryHolder | undefined =>
        vid === undefined || vid === targetId ? primaryHolder : opposingVictimById?.get(vid);

    extendDoTs({
        abilities: [...(firingSkill?.abilities ?? []), ...(passiveSkill?.abilities ?? [])],
        isExtensionImmune: extensionImmune,
        log: { bus, casterId: actor.id, round: r },
        isFiringClause: (ab) => firingSkill?.abilities.includes(ab) ?? false,
        ctx,
        effectiveCritDamage,
        extendChanceGate,
        debuffHolderFor,
        targetId,
        aoeVictimIds,
        adjacentEnemyIdsFor,
        positionalLanding,
        selectorEnemyIdFor,
    });

    // Lingshe: countdown-reduces + force-detonates enemy Bombs. Runs BEFORE
    // applyNewDoTs (mirrors extendDoTs' ordering immediately above) so a Bomb III THIS cast
    // inflicts is never itself reduced.
    // The whole call is fenced on the victim — its `anchor` IS the victim, and with none
    // there is no opposing Bomb for this cast to reduce or force-detonate. Inert on that path
    // regardless (plan §A.4: the ghost's `pendingBombs` measured empty on every such turn).
    if (hasVictim) {
        reduceEnemyBombs({
            gatedSkill,
            ctx,
            anchor: enemy,
            targetId,
            aoeVictimIds,
            opposingVictimById,
            round: r,
            bus,
            detonatorId: actor.id, // The countdown-reduce caster is the detonator.
            // The same per-victim / bound-target split the timed debuff loop uses: a positioned
            // recipient rolls against its own security, a non-positional cast against the bound
            // target's.
            landsReductionOn: (victim) =>
                positionalLanding && opposingVictimById?.has(victim.id)
                    ? decideDebuffOnVictim('inflict', victim).landed
                    : landsTimedEnemyApplicationLive('inflict'),
            forceDetonateBomb: args.forceDetonateBomb,
            adjacentEnemyIdsFor,
            positionalLanding,
            selectorEnemyIdFor,
        });
    }

    // += (not =): with a FASTER enemy, the enemy's bomb/accumulator bursts
    // run earlier in the round — a plain assignment would clobber them.
    // Identical at default order (the accumulator resets to 0 each round).
    // This is the player-turn portion; the caller folds it into the round
    // accumulator's detonationDamage with += (the enemy turn may have already
    // added bursts this round at a faster speed).
    let detonationDamage = 0;
    let positionalDetonation: DetonationRecipe | undefined;
    if (positional) {
        // Positional: DO NOT detonate the anchor (no consume/credit/emit). Expose the recipe so the
        // engine detonates each footprint victim's own containers, adding each victim's own live
        // Inc. DoT Damage Up to the recipe's `incomingDotPct`. detonationDamage stays 0.
        //
        // OWN-STACK PROTECTION: the engine consumes this recipe at the END of the positional apply.
        // A DoT clause written ahead of the damage is appended by Step 3 below before then, and a
        // multi-hit cast's after-damage DoTs are written at its first sub-attack's end — so without
        // a guard a detonate-and-reinflict skill would eat the very stack it just planted (the
        // exact hazard Step 2.95's before-Step-3 ordering prevents on the non-positional path: a
        // bomb planted by such a skill could then NEVER survive to count down and burst). Snapshot
        // the entries that exist RIGHT NOW — identities, so it holds across every victim this cast
        // may append to (the anchor's containers plus any splash victim's) regardless of order.
        const detonatable = new Set<ActiveDoTStack | PendingBomb>();
        const collectDetonatable = (v: {
            corrosionEntries: ActiveDoTStack[];
            infernoEntries: ActiveDoTStack[];
            pendingBombs: PendingBomb[];
        }): void => {
            for (const e of v.corrosionEntries) detonatable.add(e);
            for (const e of v.infernoEntries) detonatable.add(e);
            for (const b of v.pendingBombs) detonatable.add(b);
        };
        // The anchor's containers arrive as loose params, so collect them directly; the
        // footprint/splash victims come from the opposing roster map.
        collectDetonatable({ corrosionEntries, infernoEntries, pendingBombs });
        for (const victim of opposingVictimById?.values() ?? []) collectDetonatable(victim);
        positionalDetonation = {
            dets: detonationsFromSkill(gatedSkill),
            effectiveAttack,
            outgoingDotPct,
            detonatorId: actor.id,
            incomingDotPct,
            ...(victimGatedDotDamage.length > 0 ? { victimGatedDotDamage } : {}),
            detonationMult: 1 + dmgStats.detonationDamageModifier / 100,
            detonatable,
        };
    } else if (hasVictim) {
        // Fenced on the victim — this branch bursts the VICTIM's own DoT/bomb containers and
        // its `bomb-detonated` event names that victim. With none there is nothing to detonate (plan
        // §A.4: the ghost's containers measured empty on every ally-targeted turn) and
        // `detonationDamage` correctly stays 0.
        detonationDamage = detonate({
            gatedSkill,
            detonatorId: actor.id,
            effectiveAttack,
            enemyHp,
            outgoingDotPct,
            incomingDotPct: incomingDotPct + victimIncomingDotDamagePct(statusEngine, targetId),
            detonationMult: 1 + dmgStats.detonationDamageModifier / 100,
            corrosionEntries,
            infernoEntries,
            pendingBombs,
            emitBombDetonated: (stacks, damage) =>
                bus.emit({
                    type: 'bomb-detonated',
                    actorId: actor.id,
                    victimId: enemy.id,
                    // This cast's own detonate ability caused the burst — the caster
                    // IS the detonator (here actorId and detonatorId coincide, but they diverge on
                    // the reduceBombsOnVictim path where actorId is the original applier).
                    detonatorId: actor.id,
                    round: r,
                    stacks,
                    damage,
                }),
        });
    }

    /** A DoT or Bomb clause written after the firing skill's damage clause. */
    const dotAfterDamage = (dot: DoTApplicationEntry): boolean => {
        const ab = firingSkill?.abilities.find((a) => a.id === dot.id);
        return ab !== undefined && clausePhase(firingSkill!.abilities, ab) === 'after-damage';
    };
    /**
     * Lands this cast's landed `dots` on enemy `victimId` in written order: a clause written ahead
     * of the damage clause now, one written after it with the after-damage landings, so the damage
     * resolves first and a ship it destroys takes none of them (`DeferredEnemyApplication.landsOnId`).
     * `land` appends the entries and announces each `dot-applied` through the emitter it is handed.
     * Returns whether any were held.
     */
    const landCastDots = (
        victimId: string,
        dots: DoTApplicationConfig,
        land: (dots: DoTApplicationConfig, emit: (event: CombatEvent) => void) => void
    ): boolean => {
        const now = dots.filter((d) => !dotAfterDamage(d));
        const held = dots.filter(dotAfterDamage);
        if (now.length > 0) land(now, (event) => bus.emit(event));
        if (held.length === 0) return false;
        const events: CombatEvent[] = [];
        const pair: DeferredEnemyApplication = {
            applyState: () => land(held, (event) => events.push(event)),
            emitEvents: () => {
                for (const event of events.splice(0, events.length)) bus.emit(event);
            },
            landsOnId: victimId,
            onDropped: landingDropped(
                victimId,
                held.map((d) => dotResistLabel(d.type, d.tier))
            ),
        };
        // Ahead of the first held debuff written after these DoTs ("inflicts Corrosion II … and
        // Stasis"), so the DoT is written, announced and dated (`appliedSeq`) before it.
        const at = deferredEnemyApplications.findIndex((p) =>
            p.afterDotClauseIds?.some((id) => held.some((d) => d.id === id))
        );
        if (at < 0) deferredEnemyApplications.push(pair);
        else deferredEnemyApplications.splice(at, 0, pair);
        return true;
    };
    /** Runs an inflicted-scope extension over enemy `victimId`'s fresh entries once they exist:
     *  now, or after its held DoTs are written when `held` (`landCastDots`). */
    const afterCastDots = (victimId: string, held: boolean, extend: () => void): void => {
        if (!held) {
            extend();
            return;
        }
        deferredEnemyApplications.push({
            applyState: extend,
            emitEvents: () => {},
            landsOnId: victimId,
        });
    };

    // Step 3: Apply new DoT stacks from this round's skill (subject to landing roll).
    // Block Debuff: when the turn target is immune, every cast-side DoT is BLOCKED whole — one
    // resist per DoT, no roll drawn — and recorded as a resist here. Normal landing-roll failures
    // (the else branch, one per failed stack) ALSO emit a resist event (a resisted DoT is a log
    // line, symmetric with stat-debuff resists) — the two paths differ only in cause (immunity
    // vs a failed roll). `dotsLanded` is false when no stack landed, so the downstream display
    // surfaces the DoTs as resisted (symmetric with timed/persistent resists).
    let dotsLanded: boolean;
    /** The cast's DoTs the bound target can receive: a DoT-immune target is never attempted
     *  (`immuneToDot`), so those entries are neither applied, resisted nor reported. */
    const primaryDotsConfig = hasVictim ? withoutImmuneDots(enemy, dotsConfig) : dotsConfig;
    /** The primary's DoTs the round row reports: the stacks that landed when any did, otherwise
     *  the configured DoTs (all resisted when `dotsLanded` is false). A stack resisted beside a
     *  landed one shows only in the combat log. */
    let reportedDots: DoTApplicationConfig = primaryDotsConfig;
    if (!hasVictim) {
        // No victim — this cast's DoT clauses have nobody to be inflicted on, so none is
        // applied and none is resisted (a resist implies a target that resisted it), and no landing
        // draw is taken. Fenced HERE, at the whole primary-DoT clause, rather than at the three
        // events inside it (`dot-applied` and the two resist emits all name their victim).
        // `dotsLanded` is vacuously true with no draw taken — the same reading the
        // no-DoTs-configured case gets in the else branch below. `true` is only honest because the
        // REPORTED list is emptied to match at the return (`dotsConfig:` there); see that comment
        // for why `false` would be worse than `true` and why emptying the list is the real answer.
        dotsLanded = true;
    } else if (primaryDotsConfig.length > 0 && targetImmuneToDebuffs) {
        dotsLanded = false;
        for (const dot of primaryDotsConfig) {
            // NOTE: a blocked `bomb` DoT emits the resist event but has NO `resistedDots`
            // row — the engine's resistedDots derivation filters to corrosion/inferno only
            // (bombs are display-only elsewhere too). Event-yes/surface-no is intentional.
            // #413: the Block-Debuff arm — an immune target auto-resists WITHOUT drawing the
            // landing gate, so this resist must not proc an on-resist reaction.
            emitBlockDebuffResist(
                bus,
                actor.id,
                enemy.id,
                r,
                dotResistLabel(dot.type, dot.tier),
                false
            );
        }
        // The cast's accumulators are blocked by the same immunity (R112: a debuff), resisted
        // as the else branch's `applyAccumulators` `emitBlocked` reports them.
        for (const acc of accumulatorsFromSkill(gatedSkill)) {
            resistedEnemyDebuffs.push({ buffName: 'Echoing Burst', turnsRemaining: acc.turns });
            deferredEnemyApplications.push({
                applyState: () => {},
                emitEvents: () => emitDebuffResisted('Echoing Burst', enemy.id, false),
            });
        }
    } else {
        // DoTs gate at application, one landing roll per stack (`planPrimaryDots`): the cast's
        // first stack takes the shared per-round roll (memoized — shared with the recurring
        // partition's single draw), every later stack draws its own. A failed stack is a roll
        // resist: one event per stack, so the combat log shows each resisted stack and an
        // on-resist reaction counting resisted debuffs counts each. Already decided when a count
        // gate written after a DoT clause asked for it.
        const { castRoll, landed: landedPrimaryDots } = planPrimaryDots(primaryDotsConfig);
        // Capture every container's pre-application length so 'inflicted'-scope extensions
        // touch only the DoTs, Bombs and accumulators this cast adds below.
        const primaryBefore = debuffEntryLengths(primaryHolder);
        // Over the DoTs rolled against the primary only: one aimed at its neighbours, or inert,
        // was never resisted here.
        dotsLanded = !primaryDotsConfig.some(rollsOnPrimary) || landedPrimaryDots.length > 0;
        if (landedPrimaryDots.length > 0) reportedDots = landedPrimaryDots;
        const primaryDotsHeld = landCastDots(enemy.id, landedPrimaryDots, (dots, emit) =>
            applyNewDoTs({
                dotsConfig: dots,
                effectiveAttack,
                appliedStats: castDotStats,
                detonationDamageModifier: dmgStats.detonationDamageModifier,
                splashModifier: dmgStats.bombSplashModifier,
                sourceId: actor.id,
                corrosionEntries,
                infernoEntries,
                genericDoTEntries,
                pendingBombs,
                durationExtension: dotExtension,
                nextAppliedSeq: statusEngine.nextAppliedSeq,
                emitDotApplied: (dotType, stacks, tier, appliedSeq, preDecidedProcsPerStack) =>
                    emit({
                        type: 'dot-applied',
                        sourceId: actor.id,
                        targetId: enemy.id,
                        round: r,
                        dotType,
                        stacks,
                        tier,
                        appliedSeq,
                        ...(critHits > 0 ? { viaCrit: true } : {}),
                        sourceSlot: action,
                        ...(preDecidedProcsPerStack ? { preDecidedProcsPerStack } : {}),
                    }),
            })
        );

        // Accumulators each draw their own landing decision. Applied before the
        // inflicted-scope extensions below so those reach them.
        const accumulatorsLanded = applyAccumulators({
            accumulators: accumulatorsFromSkill(gatedSkill),
            pendingAccumulators,
            sourceId: actor.id,
            nextAppliedSeq: statusEngine.nextAppliedSeq,
            // Announced with the cast's other after-damage landings, so the log rows the
            // infliction beneath the skill's own attack row. The target's Firewall rolls as the
            // burst lands (R149); the roll rides the `debuff-applied` to the drain.
            emitInflicted: (buffName, acc) => {
                const preDecidedProcs = decideBlockDebuffAtLanding?.(enemy.id);
                deferredEnemyApplications.push({
                    applyState: () => {},
                    emitEvents: () =>
                        emitDebuffApplied(
                            actor.id,
                            buffName,
                            enemy.id,
                            'inflict',
                            action,
                            preDecidedProcs
                        ),
                    landsOnId: enemy.id,
                    onDropped: accumulatorDropped(
                        pendingAccumulators,
                        acc,
                        enemy.id,
                        buffName,
                        true
                    ),
                });
            },
            blocked: () =>
                targetCarriesBlockDebuff(statusEngine, enemy.id) ||
                blockDebuffPendingFor?.(enemy.id) === true,
            immune: () => enemy.debuffImmune === true,
            emitBlocked: (turns) => {
                resistedEnemyDebuffs.push({ buffName: 'Echoing Burst', turnsRemaining: turns });
                deferredEnemyApplications.push({
                    applyState: () => {},
                    emitEvents: () => emitDebuffResisted('Echoing Burst', enemy.id, false),
                });
            },
            decideLanding: () => decideTimedEnemyApplicationLive('inflict'),
            emitResisted: (turns, viaLandingRoll) => {
                resistedEnemyDebuffs.push({ buffName: 'Echoing Burst', turnsRemaining: turns });
                emitDebuffResisted('Echoing Burst', enemy.id, viaLandingRoll);
            },
        });

        // Step 3a: 'inflicted'-scope extensions grow ONLY this cast's new DoTs, Bombs and
        // accumulators (Valerian). Sourced from the same firing+passive ability set as Step 2.9.
        // Skipped when the cast's first roll failed and no later stack or accumulator landed
        // either: nothing was appended, and skipping keeps the deterministic extendChanceGate
        // schedule free of phantom draws. A cast whose every DoT the target is immune to
        // (`immuneToDot`) gets the same skip: its `castRoll` is vacuously true with nothing
        // attempted, so only a landed accumulator opens the pass.
        const everyDotImmune = dotsConfig.length > 0 && primaryDotsConfig.length === 0;
        if (
            (castRoll && !everyDotImmune) ||
            landedPrimaryDots.length > 0 ||
            accumulatorsLanded > 0
        ) {
            afterCastDots(enemy.id, primaryDotsHeld, () => {
                extendInflictedDoTs({
                    abilities: [
                        ...(firingSkill?.abilities ?? []),
                        ...(passiveSkill?.abilities ?? []),
                    ],
                    ctx,
                    effectiveCritDamage,
                    extendChanceGate,
                    holder: primaryHolder,
                    before: primaryBefore,
                    immune: extensionImmune(undefined),
                    log: { bus, casterId: actor.id, round: r, holderId: enemy.id },
                });
                extendInflictedStatusDoTs({
                    abilities: [
                        ...(firingSkill?.abilities ?? []),
                        ...(passiveSkill?.abilities ?? []),
                    ],
                    ctx,
                    holder: primaryHolder,
                    before: primaryBefore,
                    immune: extensionImmune(undefined),
                    log: { bus, casterId: actor.id, round: r, holderId: enemy.id },
                });
            });
        }
    }

    // Carry this cast's DoTs and Echoing Bursts past the primary to every OTHER enemy each one
    // reaches (`coveredDotsFor`, `coveredAccumulatorsFor` — the AoE-pattern rule). The primary is
    // skipped: the block above already decided it.
    //
    // Each covered enemy is resolved on its OWN, independent of the primary's outcome either way:
    // its DoT landing (`planCoveredDots` — one decision for the first stack, one more draw per later
    // stack, a resist line per failed stack); its own containers and `dot-applied` (so an inflict
    // reaction fires once per enemy);
    // a Bomb snapshotting the caster's affinity against THAT enemy; its Echoing Bursts, after its
    // DoTs in written order, each with its own landing roll, Block Debuff / pending-Firewall check
    // (R149) and `debuff-applied`; and both inflicted-scope extensions over the slice it just
    // received, Valerian's crit-power chance drawn per enemy.
    //
    // Crit is per struck enemy (owner ruling 2026-10-03: Wisteria hitting A, B and C and critting
    // A alone inflicts her crit Inferno on A alone). A covered enemy's crit-gated DoT effects
    // (`dot-applied.viaCrit`, which wakes the crit-DoT reactions, and the inflicted-scope
    // extensions' crit gate) read that enemy's OWN first-hit crit — `victimCritOf` below.
    //
    // Cast-time only, like the primary's Step-3 apply: a multi-hit cast lands its DoTs once,
    // against the cast's footprint, not per sub-attack.
    const coveredDots = coveredDotsFor(gatedSkill, dotsConfig);
    const coveredAccumulators = coveredAccumulatorsFor(gatedSkill);
    /** The firing skill carries a cast-wide crit clause — a crit-gated (`self-crit`) on-cast
     *  buff grant or status extension, whose "if a critical hit occurs" asks about the whole
     *  cast. Crit-gated DoT effects are per struck enemy instead (`victimCritOf`); every other
     *  crit-gated payload keeps reading `ctx.roundCrit`. */
    const hasCastWideCritClause = (firingSkill?.abilities ?? []).some(isCastWideCritClause);
    /** This cast earns crit-gated own charges (`isPerCritOwnCharge`) — one per skill that crit any
     *  struck enemy, so every struck enemy's crit must be known here. Both the active and the
     *  charged skill earn them; a charged cast has already reset its pool at the top of the turn. */
    const earnsPerCritCharge =
        hasChargedSkill &&
        [firingSkill, passiveSkill].some((s) =>
            chargeAbilitiesFromSkill(s).some(isPerCritOwnCharge)
        );
    // Each covered footprint enemy's crit is the one the engine's damage apply uses for it, so the
    // DoT effects and the hit agree. That apply rolls a covered enemy's crit with `rollVictimCrit`
    // AFTER this function returns, so the first sub-attack's rolls are taken HERE instead, in the
    // footprint order the apply walks, and handed to it through `coveredFirstHitCrit` (consumed by
    // the returned `rollVictimCrit` at sub-attack 0). Same closure, same stream, same order — the
    // anchor's per-hit draws above, then each covered enemy's — so every crit comes out as it
    // would have. Only a cast the engine will strike positionally (a damage ability) rolls here.
    // An enemy outside the footprint (an adjacency splash neighbour) or a cast with no damage
    // ability has no per-enemy hit, and reads the cast's crit (`ctx.roundCrit`, the primary's).
    // A cast carrying a cast-wide crit clause (`hasCastWideCritClause`) rolls here too, so that
    // clause can ask whether ANY struck enemy was crit (`anyVictimCrit`), and so does one earning
    // per-crit charges (`earnsPerCritCharge`), which counts the struck enemies crit.
    if (
        (coveredDots.size > 0 ||
            coveredAccumulators.size > 0 ||
            hasCastWideCritClause ||
            earnsPerCritCharge) &&
        positionalLanding &&
        hasDamageAbility
    ) {
        for (const id of aoeVictimIds ?? []) {
            if (id === targetId) continue;
            const v = opposingVictimById?.get(id);
            if (v) coveredFirstHitCrit.set(id, rollVictimCrit(v));
        }
    }
    /** Whether this cast crit ANY enemy it struck: the aimed enemy on any of its hits
     *  (`roundCrit`) or a covered one on the first sub-attack (the covered crits known while the
     *  turn runs). What a cast-wide crit clause reads (owner ruling 2026-10-03, Lev: "If a
     *  critical hit occurs, all hit enemies have their debuffs extended" fires on a crit against
     *  B alone). Equals `roundCrit` on a cast with no covered rolls (DPS, single target). */
    const anyVictimCrit = roundCrit || [...coveredFirstHitCrit.values()].some(Boolean);
    const victimCritOf = (id: string): boolean => coveredFirstHitCrit.get(id) ?? roundCrit;
    // Crit-gated own charges (Asphodel): one gain per skill that crit any struck enemy — the aimed
    // enemy on any of its hits (`roundCrit`) or a covered enemy on its first sub-attack
    // (`anyVictimCrit`). Same cap and event as the cast-level own gains above.
    if (earnsPerCritCharge) {
        const victimCrits = [anyVictimCrit];
        const gain =
            perCritChargeGain(firingSkill, ctxFor, ctx, victimCrits) +
            perCritChargeGain(passiveSkill, passiveCtxFor, ctx, victimCrits);
        const before = actor.charges;
        actor.charges = Math.min(actor.charges + gain, chargeCount);
        if (actor.charges !== before) {
            bus.emit({
                type: 'charge-changed',
                actorId: actor.id,
                round: r,
                oldCharge: before,
                newCharge: actor.charges,
                reason: 'manip',
            });
        }
    }
    for (const rid of new Set([...coveredDots.keys(), ...coveredAccumulators.keys()])) {
        const victim = opposingVictimById?.get(rid);
        if (!victim) continue;
        // Per-VICTIM slice bounds, captured immediately before this victim's applies — the
        // primary's `primaryBefore` describes different containers entirely.
        const victimBefore = debuffEntryLengths(victim);
        const victimCrit = victimCritOf(rid);
        const victimCtx: ConditionContext = { ...ctx, roundCrit: victimCrit };
        const victimDots = coveredDots.get(rid) ?? [];
        /** Whether this enemy's DoT landing was attempted and not wholly resisted. */
        let dotsReached = false;
        /** Whether its landed DoTs wait for the cast's damage (`landCastDots`). */
        let victimDotsHeld = false;
        if (victimDots.length > 0) {
            const plan = planCoveredDots(victim, victimDots);
            if (plan.blocked) {
                // Block Debuff blocks the whole application: one resist per DoT, no roll drawn,
                // so none procs an on-resist reaction (#413).
                for (const dot of victimDots) {
                    emitDebuffResisted(dotResistLabel(dot.type, dot.tier), rid, false);
                }
            } else if (plan.firstLanded || plan.landed.length > 0) {
                dotsReached = true;
                victimDotsHeld = landCastDots(rid, plan.landed, (dots, emit) =>
                    applyNewDoTs({
                        dotsConfig: dots,
                        effectiveAttack,
                        appliedStats: castDotStats,
                        detonationDamageModifier: dmgStats.detonationDamageModifier,
                        splashModifier: dmgStats.bombSplashModifier,
                        sourceId: actor.id,
                        corrosionEntries: victim.corrosionEntries,
                        infernoEntries: victim.infernoEntries,
                        genericDoTEntries: victim.genericDoTEntries,
                        pendingBombs: victim.pendingBombs,
                        durationExtension: dotExtension,
                        nextAppliedSeq: statusEngine.nextAppliedSeq,
                        emitDotApplied: (
                            dotType,
                            stacks,
                            tier,
                            appliedSeq,
                            preDecidedProcsPerStack
                        ) =>
                            emit({
                                type: 'dot-applied',
                                sourceId: actor.id,
                                targetId: rid,
                                round: r,
                                dotType,
                                stacks,
                                tier,
                                appliedSeq,
                                ...(victimCrit ? { viaCrit: true } : {}),
                                sourceSlot: action,
                                ...(preDecidedProcsPerStack ? { preDecidedProcsPerStack } : {}),
                            }),
                    })
                );
            }
        }
        // The same accumulator apply the primary runs, against this enemy's own containers,
        // security, Block Debuff and Firewall.
        const victimAccumulatorsLanded = applyAccumulators({
            accumulators: coveredAccumulators.get(rid) ?? [],
            pendingAccumulators: victim.pendingAccumulators,
            sourceId: actor.id,
            nextAppliedSeq: statusEngine.nextAppliedSeq,
            emitInflicted: (buffName, acc) => {
                const preDecidedProcs = decideBlockDebuffAtLanding?.(rid);
                deferredEnemyApplications.push({
                    applyState: () => {},
                    emitEvents: () =>
                        emitDebuffApplied(
                            actor.id,
                            buffName,
                            rid,
                            'inflict',
                            action,
                            preDecidedProcs
                        ),
                    landsOnId: rid,
                    onDropped: accumulatorDropped(
                        victim.pendingAccumulators,
                        acc,
                        rid,
                        buffName,
                        false
                    ),
                });
            },
            blocked: () =>
                targetCarriesBlockDebuff(statusEngine, rid) ||
                blockDebuffPendingFor?.(rid) === true,
            immune: () => victim.debuffImmune === true,
            emitBlocked: () => {
                deferredEnemyApplications.push({
                    applyState: () => {},
                    emitEvents: () => emitDebuffResisted('Echoing Burst', rid, false),
                });
            },
            decideLanding: () => decideDebuffOnVictim('inflict', victim),
            emitResisted: (_turns, viaLandingRoll) =>
                emitDebuffResisted('Echoing Burst', rid, viaLandingRoll),
        });
        // An enemy that took nothing from this cast has nothing to extend.
        if (!dotsReached && victimAccumulatorsLanded === 0) continue;
        // A covered enemy's fresh DoT, Bomb or Echoing Burst is extended too (owner ruling
        // 2026-09-02), its crit gate reading that enemy's own crit.
        afterCastDots(rid, victimDotsHeld, () => {
            extendInflictedDoTs({
                abilities: [...(firingSkill?.abilities ?? []), ...(passiveSkill?.abilities ?? [])],
                ctx: victimCtx,
                effectiveCritDamage,
                extendChanceGate,
                holder: victim,
                before: victimBefore,
                immune: extensionImmune(rid),
                log: { bus, casterId: actor.id, round: r, holderId: rid },
            });
            extendInflictedStatusDoTs({
                abilities: [...(firingSkill?.abilities ?? []), ...(passiveSkill?.abilities ?? [])],
                ctx: victimCtx,
                holder: victim,
                before: victimBefore,
                immune: extensionImmune(rid),
                log: { bus, casterId: actor.id, round: r, holderId: rid },
            });
        });
    }

    // On-cast buff-steal: move the newest removable TIMED buff(s) held by each enemy the cast
    // strikes onto the caster — and, when the ability says so, every living adjacent
    // ally of the caster (Tithonus) — via statusEngine.steal. Side-symmetric with the on-cast
    // purge loop below (works for player AND enemy casters; no healEventOnly gate — a buff
    // transfer, not a heal/shield/cleanse consumption). A DPS cast anchors on a real positioned
    // enemy and CAN steal from it, which is correct; it is inert there only because the
    // synthesized stand-in grants itself no buffs.
    //
    // NOT gated on `targetId` as a whole. A NAMED top-up clause resolves its own source and can
    // therefore run on a caster that bound no opposing victim at all — which is Meatshield's
    // normal turn, since his targeting (`self`) makes `selectTurnTarget` return no victim on
    // EVERY cast. The GENERIC "steal N buffs" path still requires a bound victim and `continue`s
    // without one: it names no status, so an unnamed clause with nobody to steal from must stay a
    // no-op rather than picking an arbitrary enemy.
    //
    // A clause written ahead of the damage already ran (`removalsBeforeDamage`); one written after
    // it is held back with the debuff landings that follow the damage (`deferAfterDamage`).
    for (const ab of gatedSkill?.abilities ?? []) {
        if (
            ab.config.type === 'buff-steal' &&
            ab.trigger === 'on-cast' &&
            !removalsBeforeDamage.has(ab.id) &&
            conditionsMet(ab.conditions, ctx)
        ) {
            const recipients = ab.config.grantAdjacentAllies
                ? [actor.id, ...(adjacentAllyIds ?? [])]
                : [actor.id];
            // MEATSHIELD'S TOP-UP SHAPE: "if this Unit has less than N stacks of X, it
            // steals X until this Unit has N stacks of X." The amount moved is the caster's
            // own DEFICIT, not `count`, and the clause is a no-op once the caster is at the
            // threshold — which per the owner's ruling 1 (2026-09-03) is its normal state,
            // since nothing but an enemy steal can put it below.
            // BOTH fields, and a sane threshold. A persisted/authored config can carry
            // anything (a fractional or zero `upToStacks`, or a `buffName` with no threshold),
            // and a HALF-specified pair must not fall through to the generic path below —
            // that would steal an arbitrary buff for a clause that names one status. Guarded
            // here as well as in the editor because the editor is not the only writer.
            if (
                ab.config.buffName !== undefined &&
                ab.config.upToStacks !== undefined &&
                Number.isInteger(ab.config.upToStacks) &&
                ab.config.upToStacks > 0
            ) {
                const { buffName, upToStacks } = ab.config;
                const held = selfBuffStacksForOwner(statusEngine, actor.id, buffName);
                const deficit = upToStacks - held;
                if (deficit > 0) {
                    // "Following the regular targeting rule": the cast's own resolved target
                    // when IT holds the status, otherwise the first live opposing holder.
                    // A self/ally-targeted cast binds NO victim at all, so `targetId` is
                    // routinely undefined here and the fallback is the only arm that runs.
                    const sourceId =
                        targetId !== undefined &&
                        selfBuffStacksForOwner(statusEngine, targetId, buffName) > 0
                            ? targetId
                            : buffHolderIdByPosition?.(buffName);
                    if (
                        sourceId !== undefined &&
                        !extensionImmune(sourceId) &&
                        !purgeImmuneVictim(sourceId)
                    ) {
                        const availableAtSource = selfBuffStacksForOwner(
                            statusEngine,
                            sourceId,
                            buffName
                        );
                        if (availableAtSource > 0) {
                            // The SOURCE KEEPS THE REST (ruling 2): move only the deficit, and
                            // only as much of it as the source actually has.
                            //
                            // `stealStacks`, NOT `steal`: the generic path spends its budget on
                            // TIMED candidates first, so routing a NAMED clause through it
                            // stole a timed buff off the source and moved one stack too few.
                            // `protectionSteal.integration.test.ts` pins it.
                            //
                            // `recipients`, not a bare `[actor.id]`: the deficit is measured
                            // against the CASTER, but "also grant to adjacent allies" fans the
                            // moved stacks out exactly as it does on the generic path (the
                            // source still loses one per stack; each recipient gains one).
                            // No corpus config sets both — this is an authoring-only shape,
                            // and the editor renders that checkbox beside these fields.
                            const movedStacks = statusEngine.stealStacks(
                                sourceId,
                                recipients,
                                buffName,
                                deficit,
                                availableAtSource
                            );
                            // Suppressed when nothing moved, mirroring `purge-performed`'s
                            // 0-removed suppression: a steal that took nothing opens no row.
                            // `buffNames` repeats the name once per STACK, which is how the
                            // log renders "Protection x2" for a 2-stack deficit.
                            if (movedStacks > 0) {
                                bus.emit({
                                    type: 'steal-performed',
                                    casterId: actor.id,
                                    // The SOURCE this clause resolved for itself — not
                                    // necessarily the cast's own target.
                                    targetId: sourceId,
                                    recipientIds: recipients,
                                    buffNames: Array(movedStacks).fill(buffName),
                                    round: r,
                                });
                            }
                        }
                    }
                }
                continue;
            }
            // The GENERIC "steal N buffs" path (`stealFromStruck`).
            const count = ab.config.count;
            const steal = () => stealFromStruck(ab.target, count, recipients);
            if (!deferAfterDamage(ab, steal)) steal()();
        }
    }

    // On-cast purge (`purgeStruck`), keyed off targetId (the opposing victim) → side-symmetric.
    // conditionsMet() enforces any ability-level gates (e.g. Nayra's target-repaired-this-round
    // condition) so conditional purges only fire when their precondition holds. A clause written
    // ahead of the damage already ran (`removalsBeforeDamage`); one written after it is held back
    // with the debuff landings that follow the damage (`deferAfterDamage`).
    if (targetId !== undefined) {
        for (const ab of gatedSkill?.abilities ?? []) {
            if (
                ab.config.type === 'purge' &&
                ab.trigger === 'on-cast' &&
                !removalsBeforeDamage.has(ab.id) &&
                conditionsMet(ab.conditions, ctx)
            ) {
                // E4/#363: when the purge scales on crit power, total removed per victim =
                // count × floor(live effectiveCritDamage / per) — the caster's LIVE crit power,
                // constant within a cast. Shared with the cleanse branch below via
                // scaledStatusCount (./statusCountScaling) — see that helper for the guards.
                const purgeCount = scaledStatusCount(
                    ab.config.count,
                    ab.config.countScaling,
                    effectiveCritDamage
                );
                const { stripsShield } = ab.config;
                const purge = () => purgeStruck(ab.target, purgeCount, stripsShield, ab).emit;
                if (deferAfterDamage(ab, purge)) continue;
                const wave = purgeStruck(ab.target, purgeCount, stripsShield, ab);
                buffsPurgedThisCast += wave.waveTotal;
                wave.emit();
            }
        }
    }

    // Extra-action grants gated on `buffs-purged-this-cast` (Tithonus) can only be decided now,
    // after the purge loop: the pre-cast gate (gateFiringAbilities above) evaluates them with no
    // count and drops them. Re-gate those abilities from the firing and passive slots against the
    // same per-ability contexts plus the cast's purge total. A grant the pre-cast gate already
    // kept (e.g. through an `anyOf` sibling) is not added twice.
    for (const [slotSkill, slotCtxFor] of [
        [firingSkill, ctxFor],
        [passiveSkill, passiveCtxFor],
    ] as const) {
        for (const ab of slotSkill?.abilities ?? []) {
            if (!ab.conditions.some((c) => c.subject === 'buffs-purged-this-cast')) continue;
            if (extraActionGrants.some((g) => g.abilityId === ab.id)) continue;
            const regated = gateFiringAbilities(
                { ...slotSkill!, abilities: [ab] },
                { ...(slotCtxFor.get(ab.id) ?? ctx), buffsPurgedThisCast }
            );
            extraActionGrants.push(...extraActionsFromSkill(regated.gatedSkill));
        }
    }

    // Standalone "removes X% of the enemy Shield" (APEX/Laika/Malvex) — NOT gated on a
    // purge landing (that's the I6 branch above). Fires on-cast against the skill's own
    // damage target(s), side-symmetric for the same reason as the purge block above (this
    // function runs identically for player and enemy casters).
    if (targetId !== undefined) {
        for (const ab of gatedSkill?.abilities ?? []) {
            if (
                ab.config.type === 'shield-strip' &&
                ab.trigger === 'on-cast' &&
                conditionsMet(ab.conditions, ctx)
            ) {
                // #407: same widening as the bomb-countdown loop — this was a bare
                // `all-enemies`-or-anchor ternary, so a 'enemy-most-buffs' shield-strip stripped the
                // anchor's shield instead of the most-buffed enemy's. See that loop for why the
                // `undefined` sink is MAPPED to the bound victim rather than dropped.
                const recipients = resolveDebuffRecipientIds({
                    abTarget: ab.target,
                    anchorId: targetId,
                    aoeVictimIds,
                    adjacentEnemyIdsFor,
                    positionalLanding,
                    firingClause: true,
                    selectorEnemyIdFor,
                }).map((id) => id ?? targetId);
                for (const vid of recipients) {
                    // Anchor fallback arm dropped when there is no victim (as at the I6
                    // purge-strip site above).
                    const victim =
                        opposingVictimById?.get(vid) ??
                        (hasVictim && vid === enemy.id ? enemy : undefined);
                    if (victim) stripShieldPct(victim, ab.config.pct, bus, actor.id, r);
                }
            }
        }
    }

    // On-cast extend-status (Lev charged all-enemies debuff-extend gated on self-crit; Fuying
    // charged named Stealth buff-extend; Asphyxiator passive inflicted-scope debuff-extend).
    // Ripper's buff-extend rides on-debuff-inflicted and runs in triggers.ts, not here. A
    // StatusEngine duration mutation plus, for an every-debuff extension, the victims' DoTs,
    // Bombs and accumulators — side-symmetric (mirrors the purge/steal/shield-strip
    // blocks above: runs identically for player AND enemy casters, OUTSIDE the healing gate).
    // Sourced from BOTH the firing slot (gatedSkill: Lev, Fuying) AND the always-active
    // passive slot (gatedPassive: Asphyxiator) — mirroring the healAbilities combine
    // (below) and the extendDoTs/extendInflictedDoTs combine (above), since a
    // gatedSkill-only scan (like the purge/steal loops, whose abilities are never passive-slot
    // in the corpus) would silently skip a passive-slot extend ability.
    // A firing-slot extension's crit gate is cast-wide: Lev's "If a critical hit occurs, all hit
    // enemies have their debuffs extended" reads `anyVictimCrit` (a crit on ANY struck enemy),
    // via `castWideCritCtx`. Because `gatedSkill` was gated on the aimed enemy's crit
    // (`ctx.roundCrit`), firing-slot extensions are taken from `firingSkill` and re-gated here
    // against the same per-ability ctx with only `roundCrit` swapped. A passive-slot extension
    // (Asphyxiator: "inflicts a debuff with a critical hit") keeps `ctx`.
    // The DEBUFF branch targets enemies, so it requires a hit target (targetId / aoeVictimIds)
    // and is skipped when there is none — a NO-VICTIM turn, which leaves targetId unset. The
    // BUFF branch (Fuying 'all-allies') needs NO enemy target — it must run regardless of
    // targetId, otherwise the ally/self buff-extend is silently dropped in DPS mode and on any
    // enemy-less cast. extendAll{Debuffs,Buffs}Duration return 0 against an empty/missing store,
    // so both branches no-op harmlessly when the relevant roster is empty.
    /** One `status-duration-changed-log` for a resolved extension clause: `movedOn` maps each
     *  recipient to the statuses it moved there. No recipient → no row. */
    const emitDurationChanged = (
        movedOn: ReadonlyMap<string, number>,
        turns: number,
        scope: 'buffs' | 'debuffs' | 'dots'
    ): void => {
        if (movedOn.size === 0) return;
        bus.emit(durationChangedEvent(actor.id, r, movedOn, turns, scope));
    };
    const castWideCritCtx = (base: ConditionContext): ConditionContext =>
        base.roundCrit === anyVictimCrit ? base : { ...base, roundCrit: anyVictimCrit };
    const firingExtensions = (firingSkill?.abilities ?? []).filter(
        (ab) =>
            ab.config.type === 'extend-status' &&
            conditionsMet(gateConditions(ab), castWideCritCtx(ctxFor.get(ab.id) ?? ctx))
    );
    for (const { ability: ab, fromPassive } of [
        ...firingExtensions.map((ability) => ({ ability, fromPassive: false })),
        ...(gatedPassive?.abilities ?? []).map((ability) => ({ ability, fromPassive: true })),
    ]) {
        if (
            ab.config.type !== 'extend-status' ||
            ab.trigger !== 'on-cast' ||
            !conditionsMet(ab.conditions, fromPassive ? ctx : castWideCritCtx(ctx))
        ) {
            continue;
        }
        const { statusKind, turns } = ab.config;
        // #363 (Fuying): a NAMED extension ("extends Stealth by 1 turn") restricts either branch
        // to statuses of that exact name. Absent → extend-everything.
        const namedBuff = ab.config.type === 'extend-status' ? ab.config.buffName : undefined;
        if (statusKind === 'debuff') {
            // Lev: fans over the cast's hit-enemy footprint (aoeVictimIds) for an 'all-enemies'
            // target, as does a firing-slot 'enemy' (only editor-authored abilities carry one —
            // the parser's `extendTarget` falls back to all-enemies); a passive-slot 'enemy' stays
            // on the hit enemy (targetId). Requires a hit target; skipped when there is none.
            if (targetId === undefined) continue;
            // #407: same widening as the bomb-countdown and shield-strip loops above — this was a
            // bare `all-enemies`-or-anchor ternary with no selector arm. See the bomb loop for why
            // the `undefined` sink is MAPPED to the bound victim rather than dropped.
            const recipients = resolveDebuffRecipientIds({
                abTarget: ab.target,
                anchorId: targetId,
                aoeVictimIds,
                adjacentEnemyIdsFor,
                positionalLanding,
                firingClause: !fromPassive,
                selectorEnemyIdFor,
            })
                .map((id) => id ?? targetId)
                .filter((id) => !extensionImmune(id));
            // Asphyxiator: an INFLICTED-scope extension grows only what THIS cast landed on
            // each victim, so it passes that victim's own recorded name set as the filter and
            // leaves everything else standing alone. A victim the cast inflicted nothing on
            // gets an empty set, which extends nothing — the right answer, and the reason the
            // filter is `?? EMPTY` rather than `undefined` (undefined means extend-everything).
            // Lev: an every-debuff extension also grows each recipient's DoTs, Bombs and Echoing
            // Burst accumulators (owner ruling R109: they are debuffs in every sense). The
            // inflicted-scope form reaches the cast's own DoT-side entries through
            // `extendInflictedStatusDoTs` instead. The every-debuff form extends what the holder
            // carries when it runs, entries this cast already applied included (no current kit
            // with this clause applies one).
            // A named extension narrows both the store sweep and the entry containers to that
            // name (`debuffEntriesNamed`).
            const inflictedScope = ab.config.scope === 'inflicted';
            const onlyNamed = (names: ReadonlySet<string>): ReadonlySet<string> =>
                namedBuff === undefined
                    ? names
                    : names.has(namedBuff)
                      ? new Set([namedBuff])
                      : NO_INFLICTED_NAMES;
            const movedOn = new Map<string, number>();
            for (const vid of recipients) {
                let moved = statusEngine.extendAllDebuffsDuration(
                    vid,
                    turns,
                    inflictedScope
                        ? onlyNamed(inflictedDebuffNamesByVictim.get(vid) ?? NO_INFLICTED_NAMES)
                        : namedBuff !== undefined
                          ? new Set([namedBuff])
                          : undefined
                );
                if (!inflictedScope) {
                    const holder = debuffHolderFor(vid);
                    if (holder)
                        moved += extendDebuffEntries(
                            namedBuff === undefined
                                ? holder
                                : debuffEntriesNamed(holder, namedBuff),
                            turns
                        );
                }
                movedOn.set(vid, moved);
            }
            // A clause that follows this cast's damage lands LATER — the engine flushes
            // `deferredEnemyApplications` once the damage has resolved, which is after this
            // block runs (Asphyxiator's charged Stasis is the corpus instance). Extending by
            // name now would find nothing in the store, so each pending write is wrapped to
            // grow its own status the moment it lands, and to log that growth right after the
            // landing's own events. Only inflicted scope needs this: an
            // extend-everything sweep is a snapshot of what was standing when it ran, and
            // growing a status the cast had not yet applied would be a different mechanic.
            //
            // KNOWN BOUNDARY: this reaches only the CAST-TIME deferred list. A per-sub-attack
            // after-damage landing goes to `applyDebuffsForSubAttack`'s own `collect` array,
            // which this block never sees — so on a MULTI-HIT positional cast, sub-attacks 1..N
            // would land unextended. Corpus-unreachable today (the only inflicted-scope ship is
            // single-hit), and left that way deliberately rather than guessed at, mirroring the
            // #403/#407 precedent above for the buff-typed enemy predicate.
            let wrappedLaterWrite = false;
            if (inflictedScope) {
                for (const pending of deferredEnemyApplications) {
                    const { victimId, buffName } = pending;
                    if (victimId === undefined || buffName === undefined) continue;
                    if (namedBuff !== undefined && buffName !== namedBuff) continue;
                    if (!recipients.includes(victimId)) continue;
                    wrappedLaterWrite = true;
                    const write = pending.applyState;
                    const emitLanding = pending.emitEvents;
                    let moved = 0;
                    pending.applyState = () => {
                        write();
                        moved = statusEngine.extendAllDebuffsDuration(
                            victimId,
                            turns,
                            new Set([buffName])
                        );
                    };
                    pending.emitEvents = (subAttackIndex) => {
                        emitLanding(subAttackIndex);
                        if (moved > 0) {
                            emitDurationChanged(new Map([[victimId, moved]]), turns, 'debuffs');
                        }
                    };
                }
            }
            // The clause's row for what it moved now. When it moved nothing now but a later
            // landing will be extended, that landing logs the clause instead.
            const movedNow = [...movedOn.values()].some((n) => n > 0);
            if (movedNow || !wrappedLaterWrite) emitDurationChanged(movedOn, turns, 'debuffs');
        } else {
            // 'all-allies' (Fuying) — same allyRoster pattern the ally-charge-gain block uses
            // (above): healing-mode roster when present, else the live same-side
            // roster, narrowed through supportRecipients (the caster's own footprint pattern,
            // if any — undefined pattern/anchor leaves the roster unfiltered, so the caster's own
            // buffs extend too). Independent of targetId — an ally buff-extend needs no enemy
            // target.
            const isEnemyCaster = actor.side === 'enemy';
            const allyRoster = args.healing
                ? isEnemyCaster
                    ? args.healing.enemyIds
                    : args.healing.playerIds
                : (sameSideLiving ?? []).map((a) => a.id);
            // 'lowest-hp-ally' is a NAMED single-recipient selector, so it is resolved
            // HERE from live HP rather than handed to supportRecipients — that helper only
            // FILTERS its base, so passing it the whole allyRoster would fan a single-recipient
            // target out to every ally. Not footprint-scoped: the selector reaches its ally
            // wherever they stand. Resolves to nobody when the caster is the only living ally.
            const recipients =
                ab.target === 'lowest-hp-ally'
                    ? lowestHpAllyRecipients({
                          casterId: actor.id,
                          candidateIds: allyRoster,
                          hpFractionOf: allyHpFractionOf,
                      })
                    : supportRecipients(ab.target, allyRoster, {
                          ability: ab,
                          fromPassive,
                      });
            const movedOn = new Map<string, number>();
            for (const rid of recipients) {
                movedOn.set(rid, statusEngine.extendAllBuffsDuration(rid, turns, namedBuff));
            }
            emitDurationChanged(movedOn, turns, 'buffs');
        }
    }

    // ====================================================================
    // HEAL/SHIELD/CLEANSE CONSUMPTION, in EVERY mode, against the live heal target. Gated on
    // `args.healing`, which the engine supplies in every mode (`healTarget` is anchored to the
    // focus even in DPS runs), so this is NOT a healing-mode carve-out (#415). A DPS run reaches
    // this block too; the buckets it feeds simply go unused there.
    //
    // ⚠️ #371's answer to "is the HoT tick further down being inside this gate a DEFECT?" rested
    // on DPS mode having no live self-HP read anywhere. That premise is RETIRED (#415):
    // `healTarget` is anchored to the focus in every mode, so a DPS run gets a real drain-time
    // self-HP read (`ctx.selfHpPctFor`, consumed in triggers.ts — not to be confused with the
    // cast-path `selfHpPct` below, which is per-actor and always reads real HP), plus
    // `lowest-hp-ally` selection and repair-over-time ticks. Do not re-derive #371's argument
    // from this comment. What the gate separates is the player healing BUCKETS and the report
    // (which DPS has no use for) from HP APPLICATION, which is side- and mode-independent.
    // Runs at a fixed sequence point AFTER all DoT-application steps and BEFORE
    // the turnCtx assembly. Processes gated firing + passive abilities in array
    // order; heals draw the SEPARATE per-actor heal crit gate (never the damage
    // crit gate). HoT (hotHeal) ticking runs further down this same block, in `tickHot`.
    // ====================================================================
    // The cast's DELIVERED total, filled in only when the support pass is deferred to the engine
    // (see `deferCastSupport` below). Undefined on every inline path, where `directDamage`
    // remains the basis.
    let castDeliveredDamage: number | undefined;
    /** Set only when the support pass deferred; the engine invokes it after the funnel with the
     *  cast's delivered total. Surfaced on the result as `resolveCastSupport`. */
    let deferredCastSupport: ((deliveredTotal: number) => void) | undefined;
    if (args.healing) {
        const healing = args.healing;
        const healCritGate = action === 'charged' ? chargedHealCritGate : activeHealCritGate;
        // Recipient's incoming-heal %: the acting actor reads its own LOCAL folded total;
        // any other recipient resolves live through the engine (`liveHealChannelPct`).
        const incomingPctFor = (rid: string): number =>
            rid === actor.id
                ? dmgStats.totals.incomingHealBuff
                : healing.recipientIncomingHealPct(rid);
        // `incomingHealFactor` (the incoming-repair multiplier, floored at 0 — #367 §3.4) lives
        // in the `buffTotals` leaf module so every consumer shares ONE definition: this file, the
        // reactive-heal executor in `triggers.ts`, and engine.ts's per-victim leech procs. Read
        // that doc before touching any consumption site.
        // Caster-side heal-cast amplification (Nourishment/Vivacious), sourced from the
        // passive slot. Per recipient, fold (1 + ampPct/100) into the cast-heal raw. With no
        // heal-amplification ability OR no engine-supplied proc gate, the guard short-circuits to
        // 0 and never rolls.
        const healAmpAbilities = (passiveSkill?.abilities ?? []).filter(
            (a) => a.config.type === 'heal-amplification'
        );
        // Recipient HP% at cast time: live current HP via recipientActor over recipientMaxHp; fall
        // back to the engine-threaded targetHpPct for an unresolved heal target, else 100.
        const recipientHpPctFor = (rid: string): number => {
            const max = healing.recipientMaxHp(rid);
            const a = healing.recipientActor(rid);
            if (a && max > 0) return (100 * Math.max(0, a.currentHp)) / max;
            if (rid === healing.targetId) return targetHpPctArg;
            return 100;
        };
        // Summed amp % for ONE cast on recipient `rid`. Rolls each ability's proc gate exactly
        // once (call this ONCE per recipient per cast). selfHpPctArg = the caster's live HP%.
        const healAmpPctFor = (rid: string): number =>
            healAmpAbilities.length > 0 && rollOutgoingProc
                ? healAmplificationForCast(
                      healAmpAbilities,
                      { targetHpPct: recipientHpPctFor(rid), selfHpPct: selfHpPctArg },
                      rollOutgoingProc
                  )
                : 0;
        // Recipient routing (user-confirmed): self → caster; `lowest-hp-ally` → the worst-HP living
        // ally on the caster's own side (caster excluded, nobody if it is alone); `ally` and
        // `all-allies` → the caster's own side in fixed source order, narrowed by its support
        // footprint. Shared by the heal + shield branches.
        const isEnemyCaster = actor.side === 'enemy';
        // Resolver for the `'lowest-hp-ally'` TARGET (Pallas, Volk, Valkyrie), which the
        // ability's own TEXT names. Lowest HP FRACTION among living
        // same-side allies, caster excluded, ties broken by source order.
        // Returns UNDEFINED when the caster is the only living ally: Pallas says "the OTHER ally",
        // so there is nobody. Callers must handle undefined by producing NO recipient — an
        // `?? actor.id` tail would be the self-heal her text forbids.
        //
        // The ranking itself lives ONCE, in `lowestHpAllyRecipients` (supportRecipients.ts) — this
        // is only the per-turn binding of the caster id and the live HP reader. Do not hand-copy
        // it: a copy that disagrees on the lone-caster case re-creates that forbidden self-heal.
        // `allyHpFractionOf` reads each ally's live HP fraction (`allyHpFraction`), and both id
        // lists below arrive in fixed source order (requirement (a) in the helper's doc, the
        // tie-break).
        const lowestHpAllyId = (ids: string[]): string | undefined =>
            lowestHpAllyRecipients({
                casterId: actor.id,
                candidateIds: ids,
                hpFractionOf: allyHpFractionOf,
            })[0];
        const recipientsFor = (ability: Ability, fromPassive: boolean): string[] => {
            const target = ability.target;
            const ownSideIds = isEnemyCaster ? healing.enemyIds : healing.playerIds;
            // A named selector is NEVER footprint-scoped — it reaches its ally wherever
            // they stand, on either slot (user-confirmed 2026-08-20). Returns directly.
            if (target === 'lowest-hp-ally') {
                const rid = lowestHpAllyId(ownSideIds);
                return rid === undefined ? [] : [rid];
            }
            // Everything else routes over the caster's own side and is narrowed by the support
            // footprint. `'ally'` included: an unspecified single ally means "the ship's target
            // pattern" (user-confirmed 2026-08-20). The pre-4e mode-flag arms are GONE —
            // `isEnemyCaster`/`teamBattle` lowest-HP routing and the `[healing.targetId]`
            // fallback. Routing now comes from the ability's TEXT, not from the run mode, so the
            // two sides are symmetric by construction rather than by two mirrored branches.
            //
            // ⚠️ `'ally'` MEANS THREE DIFFERENT THINGS in this engine. It is not a typo when you
            // find them disagreeing — each is the right answer for its own path, and none of the
            // three is derivable from the others:
            //   1. HERE (the CAST path) — the caster's whole own side narrowed by its support
            //      footprint, not one ally. Owner ruling 2026-08-21: a plain `'ally'` clause covers
            //      the same allies as its co-cast buff, and on every shipped kit that reaches this
            //      branch the sibling clause in the SAME sentence parses to `all-allies`
            //      ("grants Defense Up III **and** cleanses 1 debuff"). So `'ally'` and
            //      `'all-allies'` resolve IDENTICALLY here — the parsed distinction survives only
            //      because it still matters on path 2. The 10 shipped abilities that land here are
            //      all cleanses (AEGIS, Cultivator ×2, Harvester, Makoli, Nyxen ×2, Paracelsus,
            //      Purifier ×2); plain-`'ally'` cast heals and shields are corpus-empty. Pinned by
            //      `plainAllyCleanseFootprintReach.integration.test.ts`, both placements.
            //   2. The REACTIVE path (`reactiveRecipients`, triggers.ts) — ONE ally, derived from
            //      the triggering EVENT (`cleansedAllyIds` / `damagedAllyId`, falling back to the
            //      heal anchor). Deliberately NOT this branch's footprint meaning: a passive that
            //      says "repairs THAT ally" names a specific ally the event identified.
            //   3. The standing-leech proc (`procStandingLeechesPerVictim`, engine.ts) — the player
            //      heal anchor, or NOBODY for an enemy owner. Corpus-dead and logged as an open
            //      residual at its own site.
            const base = target === 'self' ? [actor.id] : ownSideIds;
            return supportRecipients(target, base, { ability, fromPassive });
        };
        // Basis value for a heal/shield ability against recipient `rid`.
        const basisValue = (
            basis:
                | 'hp'
                | 'attack'
                | 'defense'
                | 'target-hp'
                | 'damage-dealt'
                | 'damage-taken'
                | 'overheal',
            rid: string
        ): number => {
            switch (basis) {
                case 'attack':
                    return effectiveAttack;
                case 'defense':
                    return effectiveDefence;
                case 'target-hp':
                    return healing.recipientMaxHp(rid);
                // Cast rider (active/charged 'damage-dealt'): the damage this cast actually
                // DELIVERED, summed over its whole footprint — the locked "% of damage dealt"
                // rule (a Protection redirect counts, a DoT transform does not). That number is
                // produced by the engine's per-victim funnel, which runs AFTER this turn returns,
                // so a cast carrying such a rider defers its whole support pass and the engine
                // fills `castDeliveredDamage` before invoking it.
                //
                // The `directDamage` fallback is not a safety net, it is the correct answer for
                // every path that does not defer: no positional apply runs there, so there is no
                // funnel for the two figures to disagree across. It is the local pre-funnel cast
                // damage (incl. secondary/conditional sub-buckets and the passive hit; detonation
                // excluded by spec), computed against the bound anchor.
                //
                // The slot-partition guard below keeps passive-slot 'damage-dealt' and all
                // 'damage-taken' abilities off the cast path, so basisValue only sees
                // 'damage-dealt' for active/charged riders; 'damage-taken' never reaches here.
                case 'damage-dealt':
                    return castDeliveredDamage ?? directDamage;
                case 'damage-taken':
                    throw new Error(
                        'basisValue: damage-taken must not reach the cast path (slot-partition guard owns it)'
                    );
                // 'overheal' is a reactive-only basis (on-own-repair-to-ally; Abundant Renewal):
                // the clipped over-repair is known only at drain time via eventCtx.overhealAmount,
                // so it never reaches the cast path.
                case 'overheal':
                    throw new Error(
                        'basisValue: overheal must not reach the cast path (reactive-only basis)'
                    );
                case 'hp':
                default:
                    return maxHp;
            }
        };

        // ── HoT (Repair Over Time) ticking ──────────────────────────────────────────
        // Ordering note (RECORDED APPROXIMATION, pending in-game verification — coverage doc §6):
        // these ticks fire here, BEFORE this turn's cast heals, but the HoT SOURCES are read
        // AFTER this turn's own status/buff applications. Consequence: a HoT a ship grants to
        // ITSELF this turn already appears in selfAbilityStatuses/activeSelfBuffs and therefore
        // ticks on its OWN cast turn (not only on subsequent turns). The healing goldens lock
        // this behaviour; do not change it without re-validating the in-game rule.
        // The HOLDER (this acting actor) heals each of its own turns for
        // holder max HP × hotPct% × stacks, attributed to the APPLIER's hotHeal
        // bucket (mirrors DoT sourceId attribution). HoT heals NEVER crit and ignore
        // healModifier/outgoingHeal (they are the applier's standing effect, not a cast),
        // but DO get the HOLDER's incomingHeal amplification (dmgStats.totals.incomingHealBuff,
        // since the holder is the acting actor). #369: the HP lands on the HOLDER whichever side
        // it stands on and whether or not it is the anchor, and the consumption split
        // (applyHealToTarget) is credited to the APPLIER's effectiveHeal/overheal — except on the
        // enemy side, which applies the HP and credits nothing (E5 §4.1).
        //
        // The tick's basis is the HOLDER's own max HP (`maxHp`), whoever applied
        // it — owner ruling R55, the game's tooltip "This Unit repairs 10% of its max HP every
        // turn". The applier only decides attribution (`creditId`), never the amount.
        //
        // Sources are DISJOINT (no double-count): payload-carrying ability statuses
        // (selfAbilityStatuses = timed + active, payload.parsedEffects.hotPct × payload.stacks,
        // applier = status.casterId) and scheduled snapshot buffs (entry.activeSelfBuffs ×
        // selfBuffLookup, expanded SelectedGameBuff.parsedEffects.hotPct × stacks, applier = holder).
        // #367 §3.4: floored via `incomingHealFactor` (doc in `buffTotals.ts`) — this tick is
        // already guarded by `if (raw <= 0) return;` below, so the floor is a no-op here today,
        // but it keeps this site consistent with the other THREE rather than relying solely on that
        // guard if the surrounding code ever changes.
        const holderIncomingFactor = incomingHealFactor(dmgStats.totals.incomingHealBuff);
        // Apply one HoT tick (raw = holderMaxHp × hotPct% × stacks × holderIncomingFactor) to the
        // HOLDER, report the landed HP on `hot-ticked` (BOTH sides — that is the derived HP bar's
        // only view of a tick), then — player side only — credit it to the applier's hotHeal bucket
        // and route its consumption split to the applier's effectiveHeal/overheal.
        const tickHot = (applierId: string | undefined, hotPct: number, stacks: number): void => {
            if (hotPct <= 0 || stacks <= 0) return;
            // Scheduled HoT (no caster) attributes to the holder; otherwise to the applier.
            const creditId = applierId ?? actor.id;
            let raw = maxHp * (hotPct / 100) * stacks * holderIncomingFactor;
            // Recipient-side incoming-heal amplification (Exuberance) — the HoT recipient is
            // the holder (actor.id). Rolls its combat-lifetime gate ONCE per tick.
            raw *= 1 + (healing.recipientIncomingHealAmpPct?.(actor.id) ?? 0) / 100;
            if (raw <= 0) return;
            // R10′ (#362): the gross bucket here is `hotHeal`, not `directHeal` — and like every
            // other site it books BELOW the apply, so a reversed tick books nothing at all on the
            // applier. That ordering is load-bearing: an off-anchor holder is pool-applied too,
            // so it can carry `Reversed Repairs` and reverse its own tick.
            // #369: the tick applies to the HOLDER, whichever side it stands on and whether or
            // not the holder is the healing anchor. `applyHealToTarget` takes its victim
            // explicitly (#362), so nothing on this path is anchor-specific. Do NOT reinstate an
            // `actor.id !== healing.targetId` early-return: it credits the gross bucket and then
            // silently withholds the HP from every off-anchor holder, PLAYER SIDE INCLUDED.
            //
            // The holder IS this acting actor, by construction: both source loops below read
            // `selfAbilityStatuses` / `entry.activeSelfBuffs`, which are this actor's OWN status
            // stores. So `actor` is passed straight through — no `recipientActor(actor.id)`
            // round-trip. Such a lookup would be pure
            // indirection: `recipientActor` is `allActorsById.get(id)` (engine.ts) over
            // `[...teamCombatActors, attacker, ...enemyAttackerActors]` (engine.ts),
            // while `actor` is `runtime.actor` and every runtime is built over one of those same
            // objects (engine.ts `actor: attacker` `actor: teamActor`
            // `enemyAttackerActors = enemyPlayerRuntimes.map((r) => r.actor)`) — so it returned
            // the identical object on both sides, on every reachable path. Both HoT sources are
            // keyed to `actor.id` as well (`timedAbilityStatuses('self', actor.id)` and
            // `snapshot(actor.id)`), so the holder IS the acting actor by construction — a
            // stronger statement than "the lookup happened to be redundant".
            // Dropping the round-trip also drops the one way it could
            // ever have answered wrongly: `allActorsById` is keyed by id with the enemy entries
            // built LAST, so a player/enemy id collision would have resolved to the enemy.
            const applied = healing.applyHealToTarget(raw, actor, creditId);
            // REPORTING (final-review FIX 1). `assembleBattleResult` does not read `currentHp` — it
            // derives each ship's `hpPct` from `maxHp − hpLost + healed`, and `healed` comes only
            // from `heal-performed.perTarget`, which this block deliberately never emits (R2). So
            // every tick applied above was HP the Simulator's bar could not see. `hot-ticked` is
            // the reporting channel for it: assembler-only, NO subscriber, so R2 is untouched (see
            // the event's doc in events.ts). Emitted ABOVE the `healEventOnly` return because the
            // bar has to be right on BOTH sides — an enemy holder's HP moved just as much as a
            // player one's — and above the reversal return because a reversed tick restored
            // nothing. `applied.consumed`, not `raw`: overheal never moved the bar.
            if (!applied.reversed && applied.consumed > 0) {
                bus.emit({
                    type: 'hot-ticked',
                    holderId: actor.id,
                    ...(applierId !== undefined ? { applierId } : {}),
                    amount: applied.consumed,
                    round: r,
                });
            }
            // Recipient axis: the tick lands on the HOLDER (this acting actor),
            // whoever applied it — so the raw goes to the holder's `hotHeal` bucket while the
            // source axis keeps crediting the APPLIER. Gated on `perRecipientApply` so a legacy
            // single-target run still leaves `perRecipient` empty.
            //
            // #375 MOVED THIS ABOVE THE `healEventOnly` RETURN, for the same reason `hot-ticked` is
            // emitted above it: the recipient axis answers "what landed on this actor", which has
            // no side to it, and an enemy holder's HP moved just as much as a player one's. While
            // it sat below, #369's lift moved the HP without booking where it went — so the axis,
            // the only per-actor repair total the engine keeps, read 0 for every enemy. The SOURCE
            // credit below stays gated: that one really is player-only (E5 §4.1). Carries its own
            // `applied.reversed` guard because the shared one is still below (R10′ — a reversed
            // tick restored nothing, so nothing landed to book).
            if (!applied.reversed && healing.perRecipientApply) {
                healing.creditRecipient?.(actor.id, 'hotHeal', raw);
                healing.creditRecipient?.(actor.id, 'effectiveHeal', applied.consumed);
                healing.creditRecipient?.(actor.id, 'overheal', applied.overheal);
            }
            // `healEventOnly` gates CREDIT, never APPLICATION (E5 §4.1) — the same split the
            // enemy cast-heal arm below already uses. An enemy holder's tick moves its own HP and
            // contributes NOTHING to the player healing buckets, which is the actual invariant the
            // old whole-block gate was protecting (see enemyActions.test.ts's HoT describe).
            if (healEventOnly) return;
            // R10′ (#362): a reversed tick books nothing at all, gross bucket included.
            if (applied.reversed) return;
            healing.credit(creditId, 'hotHeal', raw);
            healing.credit(creditId, 'effectiveHeal', applied.consumed);
            healing.credit(creditId, 'overheal', applied.overheal);
        };
        // #369: BOTH sides tick. `tickHot` separates the tick from its CREDIT, so an enemy
        // holder moves its own HP and books nothing.
        //
        // R2: this block emits NO `heal-performed`, on either side, and fires
        // NO on-repaired TRIGGER — a HoT tick is not a "performed repair", so nothing subscribed
        // to the repair event reacts to it.
        //
        // It DOES emit `hot-ticked` (see the emit inside `tickHot`), which is
        // not a counter-example to R2: nothing in the engine subscribes to that type, so it arms no
        // trigger and can chain nothing. It exists only so `battleSimulator`'s DERIVED HP bar can
        // see HP that this block really moved. Do not add a listener for it.
        //
        // R2 is NOT a claim about `repairedThisRound`, and the two must not be conflated: an
        // on-repaired trigger and the `'target-repaired-this-round'` ability CONDITION are
        // different channels. The tick DOES enter `repairedThisRound` — `applyHealToTarget` adds
        // its victim whenever the tick's `raw > 0` (engine.ts), the set is read back as
        // `targetRepairedThisRound` when an actor's turn args are built (engine.ts), and that
        // flag gates the `'target-repaired-this-round'` condition (types/abilities.ts;
        // Nayra's charged purge and its Stasis/Exposed inflicts). EVERY holder arms the flag from
        // a tick — enemy holders and off-anchor player holders included — because the owner's
        // ruling is that any HP restoration counts as being repaired this round (#369).
        // Fenced on both side arms in `enemySideHotTick.test.ts`.
        //
        // (a) Payload-carrying ability HoT statuses on this holder (applier = status.casterId).
        // payload.stacks already folds accumulating per-round counts / timed configured stacks.
        for (const s of selfAbilityStatuses) {
            const hotPct = s.payload.parsedEffects.hotPct;
            if (!hotPct) continue;
            tickHot(s.casterId, hotPct, s.payload.stacks);
        }
        // (b) Scheduled snapshot HoTs (applier = the holder itself). Mirror resolveSelfBuffTotals'
        // lookup consumption: expandBuffs applies the per-round stack override, so the expanded
        // SelectedGameBuff carries the effective stacks already. A copy that names its pick
        // (`ActiveBuff.sourceId` + `pickIndex`) expands only that pick, so one copy is one tick and
        // a pick that never fired never ticks (#671); every other entry expands against the merged
        // lookup.
        for (const ab of entry.activeSelfBuffs) {
            let picks: SelectedGameBuff[];
            if (ab.sourceId !== undefined && ab.pickIndex !== undefined) {
                const pick = scheduledSelfBuffsBySource.get(ab.sourceId)?.[ab.pickIndex];
                picks = pick ? [pick] : [];
            } else {
                picks = selfBuffLookup.get(ab.buffName) ?? [];
            }
            for (const b of expandBuffEntry(ab, picks)) {
                const hotPct = b.parsedEffects?.hotPct;
                if (!hotPct) continue;
                tickHot(undefined, hotPct, b.stacks ?? 1);
            }
        }

        // Slot partition (damage-leech): passive-slot 'damage-dealt' abilities are standing
        // leeches owned by the ENGINE's credit hook (engine.ts) — processing them here would
        // double-count the cast's direct portion. 'damage-taken' abilities (any slot) are
        // owned by the enemy-attack block. Both are skipped on the cast path.
        // Only heal/shield abilities can be hook-owned; other ability types pass
        // through (the heal loop ignores them anyway).
        const isHookOwned = (a: Ability, fromPassive: boolean): boolean => {
            const c = a.config;
            if (c.type !== 'heal' && c.type !== 'shield') return false;
            if (c.basis === 'damage-taken') return true;
            return c.basis === 'damage-dealt' && fromPassive;
        };
        // Event-only mode (enemy walk): the enemy path performs the SAME real effects as
        // the player path — heals restore each recipient's OWN currentHp, shields grant
        // real pools (#166), and cleanse removes real debuffs (#167) — via the side-agnostic
        // helpers over recipientsFor; it only credits NO player healing/metric bucket and never
        // mutates the player heal-target.
        //
        // The list spans BOTH slots, on both sides: a ship fires its passives whenever their
        // conditions are met, on either side of the board (user-confirmed 2026-08-07). Scoping
        // this to the CAST skill alone would mean no enemy ever fires a passive-slot repair or
        // shield. `healEventOnly` governs CREDIT, not which abilities run. The passive
        // entries carry the same `isHookOwned(a, true)` filter as normal mode, so a leech-basis
        // passive still belongs to its engine hook and cannot double-count here.
        // Pre-combat abilities ("At the start of combat, this Unit gains a Shield …" —
        // Crucialis/FrontLine) are one-time pre-fight grants seeded ONCE by the engine
        // (seedPreCombatShields, r === 1); processing them here would re-grant the pool on every
        // cast. `pre-combat` is not a live trigger, so the reactive partition leaves them in
        // castSkills — this is the single cast-path exclusion point.
        const notPreCombat = (a: Ability): boolean => a.trigger !== 'pre-combat';
        // Each entry carries the slot it came from: `recipientsFor` needs it to decide whether
        // the firing skill's support footprint applies (cast: always; passive: only when the
        // ability is `patternScoped`). See `scopedByFootprint`.
        const healAbilities: { ability: Ability; fromPassive: boolean }[] = [
            ...(gatedSkill?.abilities ?? [])
                .filter(
                    (a) =>
                        !isHookOwned(a, false) && notPreCombat(a) && !removalsBeforeDamage.has(a.id)
                )
                .map((ability) => ({ ability, fromPassive: false })),
            ...(gatedPassive?.abilities ?? [])
                .filter((a) => !isHookOwned(a, true) && notPreCombat(a))
                .map((ability) => ({ ability, fromPassive: true })),
        ];
        const healTargets: string[] = [];
        let healCritCount = 0;
        let healRawSum = 0;
        // #362 R10′: the part of `healRawSum` that was REVERSED into damage and healed nobody.
        // Carried on `heal-performed.reversedAmount` so the battle report can exclude it from
        // healing done/received while the event itself still fires for the on-repair triggers.
        let healReversedSum = 0;
        // H3.3: summed clipped excess (overheal) across this cast's repairs on the heal target.
        // Carried on heal-performed.overheal for an `overheal`-basis reactive shield (Abundant Renewal).
        let overhealSum = 0;
        let cleansePerformedCount = 0;
        // PR-H: recipient ids that ACTUALLY had >= 1 debuff removed this cast (a subset
        // of recipientsFor's targeted recipients — e.g. an `all-allies` cleanse where only some
        // allies carried a debuff). Carried on cleanse-performed.targets for the on-own-cleanse
        // listener's ally-routing (mirrors healTargets, gated the same way as shieldRecipientIds:
        // only entries where something actually happened are included).
        const cleansedRecipientIds: string[] = [];
        /** Every recipient a cast cleanse clause reached, removal or not (`cleanse-attempt-log`). */
        const cleanseReachedIds = new Set<string>();
        // Per-recipient breakdown for heal-performed.perTarget (additive — one entry per recipient).
        const healPerTarget: {
            targetId: string;
            amount: number;
            overheal?: number;
            didCrit?: boolean;
            /** #362: this recipient's `amount` was burned off its HP, not restored. */
            reversed?: true;
        }[] = [];

        // ── The support pass, as a unit ────────────────────────────────────────────────────
        // Wrapped in a closure so it can run either INLINE (the default, unchanged) or DEFERRED
        // until after the engine's per-victim funnel. Deferral exists for one reason: a cast
        // `damage-dealt` rider must scale off what the cast DELIVERED, and that number does not
        // exist yet at this point in the turn.
        //
        // ALL-OR-NOTHING, deliberately. When any cast heal/shield in this cast carries the rider
        // basis, the WHOLE pass defers — not just the rider. Splitting it would resolve some of
        // the cast's support before the attack and some after, and would emit TWO
        // `heal-performed` rows for one cast, which doubles the `on-enemy-repaired` riders
        // (Ruiner's Bomb, Overload) that key off it. Corpus-inert either way: all seven cast
        // riders are the ONLY heal/shield on their slot, so nothing is dragged along today.
        const runSupportPass = () => {
            for (const { ability, fromPassive } of healAbilities) {
                const cfg = ability.config;
                if (cfg.type === 'heal') {
                    const recipients = recipientsFor(ability, fromPassive);
                    // A per-count repair ("an additional 8.5% repair for each debuffed enemy")
                    // adds its scaled bonus to the base pct, read at the ability's position in
                    // the cast like a scaled damage bonus.
                    const healPct =
                        cfg.pct +
                        scaledBonus(
                            ability,
                            (fromPassive ? passiveCtxFor : ctxFor).get(ability.id) ?? ctx
                        );
                    if (healEventOnly) {
                        // E5 §4.1: enemy heals restore each recipient's OWN currentHp (via the
                        // per-victim pool), fire repairedThisRound, and emit heal-performed — but
                        // contribute NOTHING to the player healing buckets (no healing.credit).
                        const didCrit = cfg.noCrit ? false : healCritGate(effectiveCrit / 100);
                        if (didCrit) healCritCount += 1;
                        for (const rid of recipients) {
                            const basis = basisValue(cfg.basis, rid);
                            let raw =
                                basis *
                                (healPct / 100) *
                                (didCrit ? 1 + effectiveCritDamage / 100 : 1) *
                                (1 + healModifier / 100) *
                                (1 + dmgStats.totals.outgoingHealBuff / 100) *
                                incomingHealFactor(incomingPctFor(rid));
                            // Caster heal-cast amplification (rolls the proc gate ONCE per recipient).
                            raw *= 1 + healAmpPctFor(rid) / 100;
                            // Recipient-side incoming-heal amplification (Exuberance) — rolls the
                            // recipient's combat-lifetime gate ONCE per applied repair.
                            raw *= 1 + (healing.recipientIncomingHealAmpPct?.(rid) ?? 0) / 100;
                            const recipientActor = healing.recipientActor(rid);
                            // Capture the clipped over-repair per recipient (team symmetry with the
                            // player path): surfaces on heal-performed.perTarget so an enemy healer's
                            // Abundant Renewal shields its over-repaired allies too.
                            let perTargetOverheal: number | undefined;
                            /** #362: this recipient took the repair as damage (Reversed Repairs). */
                            let wasReversed = false;
                            if (recipientActor) {
                                const applied = healing.applyHealToTarget(
                                    raw,
                                    recipientActor,
                                    actor.id
                                );
                                // R10′ (#362): NO SOURCE credit to move here — an enemy heal
                                // contributes nothing to the player healing buckets by design
                                // (E5 §4.1), which is why this branch never called
                                // `healing.credit`. The branch is also required for
                                // `perTargetOverheal`: a reversed repair is not over-repair, so
                                // the field must stay absent rather than report the burned amount
                                // as wasted healing.
                                if (!applied.reversed && applied.overheal > 0)
                                    perTargetOverheal = applied.overheal;
                                if (applied.reversed) wasReversed = true;
                                // #375: the RECIPIENT axis is a different question from the source
                                // axis above, and it DOES cross the line. It records where HP
                                // landed, and this pool application is as real as the player arm's
                                // — an enemy medic repairing an enemy ally for 10,000 left that
                                // ally's entry empty, so the axis (the only per-actor repair total
                                // the engine keeps) read 0 for every enemy row. Same three buckets,
                                // same gross-`raw`/consumed/overheal split, same `perRecipientApply`
                                // gate as the player branch below. Enemy keys never reach the
                                // healing report: `healingEngineAdapter` already filters this axis
                                // through `playerRecipientIds`, for exactly this reason (an enemy's
                                // own leech has always landed here).
                                if (!applied.reversed && healing.perRecipientApply) {
                                    healing.creditRecipient?.(rid, 'directHeal', raw);
                                    healing.creditRecipient?.(
                                        rid,
                                        'effectiveHeal',
                                        applied.consumed
                                    );
                                    healing.creditRecipient?.(rid, 'overheal', applied.overheal);
                                }
                                // Source axis (#383): the same reasoning one step over. The player
                                // healing buckets stay uncredited above by design (E5 §4.1), but
                                // "who performed this repair" has no side to it either — an enemy
                                // medic repairing an enemy ally DID perform that repair, and the
                                // Simulator's "Healing done" column has always reported it (via
                                // `heal-performed`, which this arm emits). This credit is what
                                // keeps that true once the column reads the axis instead.
                                if (!applied.reversed && healing.perRecipientApply) {
                                    healing.creditPerformed?.(actor.id, raw);
                                }
                            }
                            healTargets.push(rid);
                            healRawSum += raw;
                            // R10′ (#362), the SECOND channel: `heal-performed` feeds the battle
                            // report's healing done/received (battleSimulator.ts), which is a
                            // different surface from the ActorHealing buckets above. Mark the
                            // reversed portion instead of dropping the recipient — see the
                            // `heal-performed` doc in events.ts for why the event must still fire.
                            if (wasReversed) healReversedSum += raw;
                            healPerTarget.push({
                                targetId: rid,
                                amount: raw,
                                ...(perTargetOverheal !== undefined
                                    ? { overheal: perTargetOverheal }
                                    : {}),
                                ...(didCrit ? { didCrit: true } : {}),
                                ...(wasReversed ? { reversed: true as const } : {}),
                            });
                        }
                        continue;
                    }
                    // ONE crit draw per heal ability (not per recipient).
                    const didCrit = cfg.noCrit ? false : healCritGate(effectiveCrit / 100);
                    if (didCrit) healCritCount += 1;
                    for (const rid of recipients) {
                        const basis = basisValue(cfg.basis, rid);
                        let raw =
                            basis *
                            (healPct / 100) *
                            (didCrit ? 1 + effectiveCritDamage / 100 : 1) *
                            (1 + healModifier / 100) *
                            (1 + dmgStats.totals.outgoingHealBuff / 100) *
                            incomingHealFactor(incomingPctFor(rid));
                        // Caster heal-cast amplification (rolls the proc gate ONCE per recipient).
                        raw *= 1 + healAmpPctFor(rid) / 100;
                        // Recipient-side incoming-heal amplification (Exuberance) — rolls the
                        // recipient's combat-lifetime gate ONCE per applied repair.
                        raw *= 1 + (healing.recipientIncomingHealAmpPct?.(rid) ?? 0) / 100;
                        let perTargetOverheal: number | undefined;
                        /** #362: this recipient took the repair as damage (Reversed Repairs). */
                        let wasReversed = false;
                        // Per-recipient application: apply HP + capture the clipped over-repair on
                        // EACH recipient's OWN actor (mirrors the enemy event-only path), so an AoE
                        // heal restores every ally's real HP and each over-repaired ally's overheal
                        // is surfaced per-target (drives Abundant Renewal's per-ally shield).
                        // This is the APPLICATION axis and nothing else: recipient CHOICE was
                        // decided upstream by `recipientsFor` from the ability's target, so a heal
                        // applies per-recipient regardless of how its recipients were picked.
                        // Absent `perRecipientApply`, the healing calculator keeps single-target
                        // accounting on healing.targetId. `perRecipientApply` is set by BOTH
                        // `mode: 'battle'` and the healing calculator's own perRecipientHealApply.
                        const perRecipientActor = healing.perRecipientApply
                            ? healing.recipientActor(rid)
                            : undefined;
                        // R10′ (#362): the caster's gross `directHeal` credit books INSIDE the
                        // not-reversed branch, never above this block, because a closure cannot
                        // retract a credit already written.
                        if (perRecipientActor || rid === healing.targetId) {
                            // `victim` has no default (#362): resolve it explicitly when
                            // perRecipientActor is undefined (the healing-calculator single-target
                            // path). `recipientActor(targetId)` is guaranteed resolvable because
                            // the ctx was built FROM that actor (engine.ts `healTarget`).
                            const victimActor =
                                perRecipientActor ?? healing.recipientActor(healing.targetId)!;
                            const applied = healing.applyHealToTarget(raw, victimActor, actor.id);
                            if (applied.reversed) wasReversed = true;
                            if (!applied.reversed) {
                                healing.credit(actor.id, 'directHeal', raw);
                                healing.credit(actor.id, 'effectiveHeal', applied.consumed);
                                healing.credit(actor.id, 'overheal', applied.overheal);
                                // Recipient axis: credit the actor the repair LANDED
                                // ON. Gated on perRecipientActor so a legacy single-target run leaves
                                // the map empty.
                                if (perRecipientActor) {
                                    healing.creditRecipient?.(rid, 'directHeal', raw);
                                    healing.creditRecipient?.(
                                        rid,
                                        'effectiveHeal',
                                        applied.consumed
                                    );
                                    healing.creditRecipient?.(rid, 'overheal', applied.overheal);
                                }
                                // Source axis (#383): the caster performed this repair. Gated on
                                // `perRecipientApply` rather than on `perRecipientActor` — the
                                // axis is only READ when the flag is on, and the flag is what
                                // decides whether the snapshot carries the field at all.
                                //
                                // The sibling `else` branch below (an unresolvable recipient,
                                // credited gross with nothing applied) deliberately gets NO credit:
                                // no application happened, so no repair was performed. That is a
                                // free choice, not a behaviour change — measured over the whole
                                // suite, that branch is reached 22 times and `perRecipientApply` is
                                // false at every one of them, so it can never reach this axis.
                                if (healing.perRecipientApply) {
                                    healing.creditPerformed?.(actor.id, raw);
                                }
                                overhealSum += applied.overheal;
                                if (applied.overheal > 0) perTargetOverheal = applied.overheal;
                            }
                        } else {
                            healing.credit(actor.id, 'directHeal', raw);
                        }
                        healTargets.push(rid);
                        healRawSum += raw;
                        // R10′ (#362), the SECOND channel — see the twin comment on the enemy
                        // (`healEventOnly`) path above and the `heal-performed` doc in events.ts.
                        if (wasReversed) healReversedSum += raw;
                        healPerTarget.push({
                            targetId: rid,
                            amount: raw,
                            ...(perTargetOverheal !== undefined
                                ? { overheal: perTargetOverheal }
                                : {}),
                            ...(didCrit ? { didCrit: true } : {}),
                            ...(wasReversed ? { reversed: true as const } : {}),
                        });
                    }
                } else if (cfg.type === 'shield') {
                    if (healEventOnly) {
                        // Enemy shields grant a real pool to each enemy recipient and emit
                        // shield-applied, but credit NO player bucket — the symmetric counterpart to
                        // the E5 enemy-heal lift above. Routing/cap/absorb are already side-agnostic
                        // (recipientsFor, grantShieldToTarget caps at max HP, the absorb path).
                        // No crit / no modifiers (shields aren't repairs), matching the player branch.
                        const recipients = recipientsFor(ability, fromPassive);
                        const shieldAcc = new ShieldApplyAccumulator();
                        for (const rid of recipients) {
                            const raw = basisValue(cfg.basis, rid) * (cfg.pct / 100);
                            const recipientActor = healing.recipientActor(rid);
                            if (recipientActor) {
                                shieldAcc.add(
                                    rid,
                                    healing.grantShieldToTarget(raw, recipientActor)
                                );
                            }
                        }
                        if (shieldAcc.shouldEmit) {
                            bus.emit({
                                type: 'shield-applied',
                                granterId: actor.id,
                                recipientIds: shieldAcc.recipientIds,
                                round: r,
                                amount: shieldAcc.amount,
                                ...shieldAcc.overshieldFields,
                                perTarget: shieldAcc.perTarget,
                            });
                        }
                        continue;
                    }
                    // Shields aren't repairs (documented assumption): NO crit, NO healModifier/
                    // outgoingHeal/incomingHeal channels — raw = basis × pct.
                    const recipients = recipientsFor(ability, fromPassive);
                    // H3.6: collect the per-recipient outcome so we emit ONE shield-applied per cast
                    // (NOT per recipient). #418: the accumulator carries the gross attempt too, so
                    // the emit gate is "the grant resolved onto someone", not "someone's pool grew".
                    const shieldAcc = new ShieldApplyAccumulator();
                    for (const rid of recipients) {
                        const raw = basisValue(cfg.basis, rid) * (cfg.pct / 100);
                        healing.credit(actor.id, 'shield', raw);
                        // Route the pool to EACH targeted ally's own actor (mirrors the
                        // event-only heal branch's recipientActor routing) — not just the heal
                        // target. The absorb side already works per-actor, so an `all-allies`/`ally`
                        // shield must land a `shieldPool` on every targeted ally, not only the focus.
                        // A recipient with no resolvable runtime actor is credited but not pool-applied
                        // (mirrors the heal-recipient handling for an unwalked legacy team actor).
                        const recipientActor = healing.recipientActor(rid);
                        if (recipientActor) {
                            shieldAcc.add(rid, healing.grantShieldToTarget(raw, recipientActor));
                        }
                    }
                    // Emit ONE shield-applied per shield CAST, keyed on the caster, listing
                    // every RESOLVED recipient. Drives Resonating Fury (on-shield-applied).
                    //
                    // #418: the gate is the GROSS attempt (`shouldEmit`), mirroring the
                    // heal-performed emit below, which gates on `healRawSum > 0`. NOT post-cap
                    // pool growth — a grant onto a saturated pool must still fire Resonating Fury.
                    // Only a grant that applied nothing at all is silenced.
                    //
                    // NOTE: enemy event-only shields grant their OWN pool and emit their OWN
                    // shield-applied from the lifted event-only sub-branch above; this player-path
                    // emit is the non-event-only (player-side) path.
                    if (shieldAcc.shouldEmit) {
                        bus.emit({
                            type: 'shield-applied',
                            granterId: actor.id,
                            recipientIds: shieldAcc.recipientIds,
                            round: r,
                            amount: shieldAcc.amount,
                            ...shieldAcc.overshieldFields,
                            perTarget: shieldAcc.perTarget,
                        });
                    }
                } else if (cfg.type === 'cleanse') {
                    // Team-symmetric removal: BOTH the player path and the enemy (event-only) path
                    // remove real debuffs via the side-agnostic statusEngine.cleanse over the
                    // side-aware recipientsFor recipients (self/ally/all-allies). cleansePerformedCount
                    // reflects the ACTUAL removed count on both sides, so the cleanse-performed emit
                    // (guarded `> 0`) now fires only on real removal — symmetric to the E5 heal lift and
                    // the #166 shield lift. The ONLY side-difference is the player-facing cleanseCount
                    // metric: the enemy event-only path suppresses it (mirrors E5/#166 credit suppression).
                    // #363 (Fuying): "cleanses 1 debuff for every 50% crit power" scales the
                    // same way as Amartya's purge — total = count × floor(effectiveCritDamage /
                    // per), via the shared scaledStatusCount helper. Hoisted outside the
                    // recipient loop: it is constant within a cast (recomputing it per recipient
                    // would be wasteful and could read a mutating value).
                    const cleanseCount = scaledStatusCount(
                        cfg.count,
                        cfg.countScaling,
                        effectiveCritDamage
                    );
                    let removed = 0;
                    for (const rid of recipientsFor(ability, fromPassive)) {
                        // Named debuffs and DoT stacks alike (`cleanseDebuffs`).
                        const removedForRid = cleanseDebuffs(
                            statusEngine,
                            rid,
                            rid === actor.id ? actor : sameSideLiving?.find((a) => a.id === rid),
                            cleanseCount,
                            cfg.debuffType,
                            cfg.keep
                        );
                        removed += removedForRid;
                        cleanseReachedIds.add(rid);
                        // PR-H: only recipients with a REAL removal are on-own-cleanse's
                        // ally-routing candidates (mirrors shieldRecipientIds' granted>0 gate) — a
                        // targeted-but-untouched ally (e.g. an all-allies cleanse hitting a debuff-free
                        // ally) must not appear in cleanse-performed.targets.
                        if (removedForRid > 0) cleansedRecipientIds.push(rid);
                    }
                    cleansePerformedCount += removed;
                    if (!healEventOnly) healing.credit(actor.id, 'cleanseCount', removed);
                }
            }

            // ONE heal-performed per cast that healed at least one recipient. critHits is the
            // number of heal abilities that crit (present-only-when-positive). In event-only
            // (enemy) mode the numeric is computed too, so amount/critHits reflect the real
            // enemy heal (the player healing buckets stay uncredited — see the healEventOnly note above).
            //
            // The gate is "resolved to at least one recipient AND restored something". Both terms
            // matter: the REACTIVE path gates on `healSum > 0` (triggers.ts heal branch), and
            // gating this one on recipients alone would let a CAST repair that restored nothing
            // emit anyway, open a "repaired 0" combat-log row, and count as a repair for the
            // `on-enemy-repaired` riders (Ruiner's Bomb, Overload, Zosimos's charge removal,
            // Amartya's Defense Shred). The two paths agree.
            //
            // `healRawSum` is the GROSS across recipients — the same basis the reactive gate uses — so
            // an over-repair that is entirely clipped still emits. That is deliberate: the repair DID
            // happen, the recipient was simply already full, and `overheal` carries that. Only a
            // repair that resolved to nothing at all is silenced.
            if (healTargets.length > 0 && healRawSum > 0) {
                bus.emit({
                    type: 'heal-performed',
                    casterId: actor.id,
                    targets: healTargets,
                    round: r,
                    amount: healRawSum,
                    ...(healCritCount > 0 ? { critHits: healCritCount } : {}),
                    // #362 R10′: present only when > 0, so every non-reversed cast emits the exact
                    // shape it emitted before and no existing fixture moves. `amount` stays GROSS
                    // — the emit gate above (`healRawSum > 0`) must keep firing for a fully-reversed
                    // repair, or R9 (Zosimos's own "when an enemy performs a repair" charge passive)
                    // and every other on-repair rider would go blind exactly when Zosimos lands.
                    ...(healReversedSum > 0 ? { reversedAmount: healReversedSum } : {}),
                    ...(overhealSum > 0 ? { overheal: overhealSum } : {}),
                    perTarget: healPerTarget,
                });
            }

            // ONE cleanse-performed per cast that cleansed (BOTH modes — the on-enemy-cleansed AND
            // on-own-cleanse listeners filter by side/owner, so an inert emit is harmless without a
            // matching reactor).
            if (cleansePerformedCount > 0) {
                bus.emit({
                    type: 'cleanse-performed',
                    casterId: actor.id,
                    count: cleansePerformedCount,
                    round: r,
                    targets: cleansedRecipientIds,
                });
            } else if (cleanseReachedIds.size > 0) {
                bus.emit({
                    type: 'cleanse-attempt-log',
                    casterId: actor.id,
                    targetIds: [...cleanseReachedIds],
                    round: r,
                });
            }
        };

        // Defer iff the cast carries a `damage-dealt` rider AND the engine will resolve this cast
        // positionally. Pinned to `deferAbilityPerformed` — the SAME condition that already hands
        // `ability-performed` to the engine — so the engine has exactly one place to invoke both.
        //
        // The two CAN disagree about whether a cast is engine-resolved, on a no-victim turn (an
        // ally-targeted cast). `deferAbilityPerformed` carries no `hasVictim` term, so this deferral
        // still fires; but the engine's `positional` apply gate is victim-fenced, so no apply runs and
        // the engine resolves the pass off a delivered basis of 0 (its `?? 0` fallback — search
        // `THE FALLBACK IS REACHABLE` in engine.ts). The support pass still runs, and a
        // damage-dealt-scaled repair on a cast that hit nobody repairs 0. Do NOT re-pin the two by adding `hasVictim` to
        // `deferAbilityPerformed` or to the engine's `willApplyPositionally`: that flag also selects
        // `positionalLanding` below, so it would move the turn's crit draws.
        //
        // A cast rider is FIRING-SLOT only: a passive-slot `damage-dealt` heal is a standing leech
        // that `isHookOwned` already routed away from `healAbilities`, and it is procced per victim
        // by the engine on its own post-funnel path.
        const hasCastDamageDealtRider = healAbilities.some(
            ({ ability, fromPassive }) =>
                !fromPassive &&
                (ability.config.type === 'heal' || ability.config.type === 'shield') &&
                ability.config.basis === 'damage-dealt'
        );
        if (deferAbilityPerformed && hasCastDamageDealtRider) {
            deferredCastSupport = (deliveredTotal: number) => {
                castDeliveredDamage = deliveredTotal;
                runSupportPass();
            };
        } else {
            runSupportPass();
        }
    }

    // Display-only: surface pending accumulate-detonate effects (Echoing Burst — the only
    // such effect the parser emits; the ability config carries no name) in the round's
    // debuff list with their countdown. Appended AFTER the gate contexts are built and
    // after Step 3b, so they never feed enemy-debuff counts or any fold — the accumulator
    // mechanics are entirely separate (pendingAccumulators on the enemy actor).
    // Placement safety: all three buildRoundContext calls (preDebuffGateCtx, postDebuffGateCtx,
    // modifierCtx) consumed landedEnemyDebuffs.length BEFORE this point; no subsequent fold
    // reads the list after the return, so appending here is purely additive display data.
    for (const acc of pendingAccumulators) {
        landedEnemyDebuffs.push({ buffName: 'Echoing Burst', turnsRemaining: acc.roundsRemaining });
    }

    // Round-scoped context the enemy's DoT-processing turn needs (this actor's). With a
    // faster enemy the enemy reads the PREVIOUS round's context; at default speeds the
    // player always precedes the enemy. The caller stores it in lastTurnCtxByActor[actor.id].
    const turnCtx: PlayerRoundCtx = {
        effectiveAttack,
        outgoingDotPct,
        incomingDotPct,
        effectiveDefence,
        outgoingHealPct: dmgStats.totals.outgoingHealBuff,
        incomingHealPct: dmgStats.totals.incomingHealBuff,
        // #367: republish the enemy-applied portion of the two totals above, taken from the SAME
        // value the fold consumed — never recomputed from the live store here. That is the whole
        // point: a cross-actor reader subtracts this number back out, so it must be BY
        // CONSTRUCTION the number that went in, or the subtraction would not cancel.
        //
        // #396: "the portion that went in" is the SHADOWED delta, NOT the raw enemy-applied sum.
        // The two differ whenever this actor carries its own instance of the same family (and the
        // delta is 0 when the actor's own instance wins outright). `enemyAppliedHealDelta` is
        // captured at the fold itself for exactly that reason; publishing the raw value here would
        // make the reader subtract a term the total never held.
        // Spread-guarded so a clean actor's ctx omits the keys entirely.
        ...(enemyAppliedHealDelta ?? {}),
        // Only set when this cast's own abilities OR a distributed ally aura
        // actually carry a victim-gated dotDamage ability — undefined for every ship without
        // one (the common case), which then gets no gated bonus at the tick.
        ...(victimGatedDotDamage.length > 0 ? { victimGatedDotDamage } : {}),
    };

    // Per-cast attacker-side scalars for the positional apply path. Sourced from
    // the SAME locals that assemble the aggregate `directDamage` above (preCritDamage +
    // postDefenseFactor): effectiveMultiplier ALREADY folds the hit count, so multiplierPct
    // is `effectiveMultiplier + conditionalBonusPct` and `hits` re-splits it per hit inside
    // victimHitDamage. attackerAffinity is the RAW affinity (the runtime's numeric
    // affinityDamageModifier is pre-resolved vs the bound enemy and can't be inverted);
    // defaults to neutral 'antimatter' when unset → modifier 0, matching the default matchup.
    // Only present when a damage ability actually fired (else there is nothing to apply).
    const positionalScalars: AttackerDamageScalars | undefined = hasDamageAbility
        ? {
              effectiveAttack,
              multiplierPct: effectiveMultiplier + conditionalBonusPct,
              secondaryStatValue,
              hits,
              effectiveCritDamage,
              outgoingDamageBuffPct: dmgStats.totals.outgoingDamageBuff,
              outgoingSeparateFactor,
              ...secondaryTargetScalar,
              incomingDamageModifierPct: incomingDamageModifier,
              defensePenetrationPct: effectivePen,
              attackerAffinity: attackerAffinity ?? actor.affinity ?? 'antimatter',
              // Carry the forced-affinity OFFENSIVE override to the positional apply path
              // (Wusheng's forceAffinityAdvantage flag / Isha/Nayra 'Offensive Affinity Override').
              // Without this the engine's per-victim `victimHitDamage` recomputes the REAL matchup
              // from attackerAffinity and the forced advantage is lost on the production path.
              ...(forceOutgoingAdvantage ? { forceAffinityAdvantage: true } : {}),
          }
        : undefined;

    // Same guard as positionalScalars — only meaningful when a damage ability fired.
    // Carries the exact ingredients (modifierAbilities + the per-turn modifierCtx) the engine
    // needs to re-fold outgoingDamage against each footprint victim's OWN enemy-status.
    const castNamesBeforeDamage: CastNamesBeforeDamage | undefined =
        beforeDamageNamesByVictim.size > 0
            ? new Map([...beforeDamageNamesByVictim].map(([id, names]) => [id, [...names]]))
            : undefined;
    const perVictimOutgoing: PlayerTurnResult['perVictimOutgoing'] = hasDamageAbility
        ? {
              modifierAbilities,
              primaryCtx: modifierCtx,
              ...(hasVictim ? { boundTargetId: enemy.id } : {}),
              ...(castNamesBeforeDamage ? { castNamesBeforeDamage } : {}),
          }
        : undefined;
    const perVictimScaling: PlayerTurnResult['perVictimScaling'] =
        hasDamageAbility && scalingAbility
            ? {
                  scalingAbility,
                  primaryCtx: ctxFor.get(scalingAbility.id) ?? ctx,
                  ...(hasVictim ? { boundTargetId: enemy.id } : {}),
                  ...(castNamesBeforeDamage ? { castNamesBeforeDamage } : {}),
              }
            : undefined;

    // Hand the PASSIVE-SLOT damage instance to the positional apply path, which
    // otherwise never sees it (`positionalScalars` above is the FIRING skill's scalars — the
    // passive multiplier is deliberately absent from `multiplierPct`, which is why adding this
    // cannot double-count against it).
    //
    // Same shape as `positionalScalars`, with the three fields that are NOT shared:
    //   multiplierPct      the passive's own gated multiplier (hits already folded in),
    //   hits: 1            ONE instance, regardless of the firing skill's hit count — the
    //                      aggregate `passiveDamage` folds it in exactly once too,
    //   secondaryStatValue 0 — the defence/HP-scaling payload belongs to the firing hit.
    // Feeding these through `victimHitDamage(scalars, profile, didCrit, 1)` reproduces
    // `passiveDamage` exactly for the bound victim's defence profile (the same identity the
    // firing hit relies on), so the positional and aggregate values agree.
    //
    // GUARD: `passiveMultiplier > 0`. `damageInputsFromSkill` returns multiplier 0 for a slot
    // with no damage ability AND for one whose damage ability was gated OFF this round
    // (gateFiringAbilities drops it), so this is exactly "the passive contributed damage this
    // round" — the same condition that makes the aggregate `passiveDamage` non-zero.
    //
    // TRIGGER EXCLUSIVITY (the same "two channels, never both" discipline D1 needed). A passive
    // `damage` ability with a LIVE trigger belongs to the REACTIVE machinery: it lands per victim
    // through `applyReactiveDamage`, WITH a per-victim gate re-check — which is what makes real
    // Judge's "all enemies below 50% HP" skip the healthy one. Only NON-live triggers belong
    // here; `on-cast` is explicitly not a live trigger (triggers.ts's ReactiveAbilityType note),
    // and the reactive machinery never delivers those, so this is their only channel.
    //
    // DEFENCE IN DEPTH, not the primary gate: `partitionReactiveAbilities` (triggers.ts) already
    // strips every live-triggered ability out of `castSkills` before this function sees the slot,
    // so `damageInputsFromSkill` reports multiplier 0 for them and this condition never decides
    // anything in production today. VERIFIED by instrumentation: a passive `damage` ability moved
    // from `on-cast` to `start-of-round` arrives here with an EMPTY gated passive slot, and the
    // hit still lands exactly once — via the reactive channel (measured identical per-victim
    // credit both ways, and real Judge deals its 600 once, skipping the >50%-HP enemy). The
    // condition is kept because `damageInputsFromSkill` itself does NOT filter by trigger: if the
    // partition ever stopped covering a slot, the two channels would silently both pay out.
    // `passiveHit.scalingAbility` is the EXACT ability `damageInputsFromSkill` measured
    // `passiveMultiplier` from — not a second `find`, which could select a different one and
    // pair this instance's target/trigger with another ability's multiplier.
    const passiveDamageAbility = passiveHit.scalingAbility;
    const passiveSlotHit: PassiveSlotHit | undefined =
        passiveMultiplier > 0 &&
        passiveDamageAbility &&
        !LIVE_TRIGGERS.has(passiveDamageAbility.trigger)
            ? {
                  scalars: {
                      effectiveAttack,
                      multiplierPct: passiveMultiplier,
                      secondaryStatValue: 0,
                      hits: 1,
                      effectiveCritDamage,
                      outgoingDamageBuffPct: dmgStats.totals.outgoingDamageBuff,
                      outgoingSeparateFactor,
                      ...secondaryTargetScalar,
                      incomingDamageModifierPct: incomingDamageModifier,
                      defensePenetrationPct: effectivePen,
                      attackerAffinity: attackerAffinity ?? actor.affinity ?? 'antimatter',
                      ...(forceOutgoingAdvantage ? { forceAffinityAdvantage: true } : {}),
                  },
                  // REUSED, never re-drawn — and it is THE SAME `passiveDidCrit` the aggregate
                  // `passiveDamage` is scaled by (see its definition for why one instance gets one
                  // outcome rather than the firing skill's per-hit blend). Reading `hitCrits[0]`
                  // here instead is what let the two channels disagree on a multi-hit cast.
                  didCrit: passiveDidCrit,
                  target: passiveDamageAbility.target,
              }
            : undefined;

    /** Lists the caster's live row for a self status just applied in this round's reported
     *  self-buffs, refreshing a row already there. `activeSelfBuffsForRound` is the array the
     *  result hands out, so a write after `runPlayerTurn` returns still reaches the round row. */
    const listLiveSelfBuff = (status: TimedStatus): void => {
        const live = statusEngine
            .timedAbilityStatuses('self', actor.id)
            .find((s) => s.payload.buffName === status.payload.buffName);
        if (!live) return;
        const at = activeSelfBuffsForRound.findIndex((b) => b.buffName === live.active.buffName);
        if (at >= 0) activeSelfBuffsForRound[at] = live.active;
        else activeSelfBuffsForRound.push(live.active);
    };

    /** The passive gains riding this cast's hits (`TimedStatus.perHit`), fired for ONE
     *  sub-attack of a positional cast. A multi-hit skill is N full attacks, so each hit is its own
     *  firing (R178): a status fires once when any enemy THAT sub-attack did damage to
     *  (`directVictimIds`, `damagedVictim`'s doc, #655) passes its gate (R17), each such enemy read
     *  as it stood before the cast (R15) — `recipientGateCtxById` was built before any landing. */
    const applyPerHitSelfStatusesForSubAttack = (sub: {
        index: number;
        anchorId: string;
        victimIds: string[];
        directVictimIds: string[];
    }): void => {
        const struckCtxs: ConditionContext[] = [];
        for (const id of new Set(sub.directVictimIds)) {
            if (hasVictim && id === enemy.id) {
                struckCtxs.push(struckAnchorCtx(preDebuffGateCtx));
                continue;
            }
            const v = opposingVictimById?.get(id);
            if (v !== undefined) struckCtxs.push(otherStruckCtx(v, preDebuffGateCtx));
        }
        for (const status of perHitSelfStatuses) {
            if (!struckCtxs.some((c) => conditionsMet(status.conditions, c))) continue;
            applyTimedSelfStatus(status, passiveRideGrantKey(status, sub.index));
            listLiveSelfBuff(status);
        }
    };

    // After-damage and after-repair self/ally buffs, and crit-gated ones whose crit is now known,
    // land now: the scalars above, the aggregate damage and the support pass's repairs and
    // shields were computed without them, so they boost only later hits and repairs. DISPLAY ONLY afterwards: the round's reported self-buff list
    // (`activeSelfBuffs`) gains/refreshes the caster's row for each, the same refresh a deferred
    // enemy debuff gives `landedEnemyDebuffs` — the buff was granted this round. Every gate ctx
    // and damage fold has already read its own copy.
    for (const { status, critDecided } of endOfTurnSelfStatuses) {
        if (
            critDecided &&
            !conditionsMet(status.conditions, { ...postDebuffGateCtx, roundCrit: anyVictimCrit })
        )
            continue;
        applyTimedSelfStatus(
            status,
            status.perHit === true ? passiveRideGrantKey(status, 0) : undefined
        );
        listLiveSelfBuff(status);
    }

    return {
        action,
        roundCrit,
        hitCrits,
        // A no-victim cast inflicted no DoT on anybody, so the round row reports NONE —
        // neither landed nor resisted. Both engine derivations read this pair, and each is wrong if
        // only `dotsLanded` is touched: `appliedDoTs: dotsConfig` (engine.ts) would display
        // this cast's configured DoTs as applied, and the resisted-DoT derivation
        // (`!dotsLanded && dotsConfig.length > 0`, engine.ts) would surface them as RESISTED
        // if `dotsLanded` were flipped to false — a resist implies a target that resisted. Emptying
        // the LIST makes both answer "nothing happened" and leaves `dotsLanded` immaterial, which is
        // exactly the reading a cast with no DoT clauses already gets.
        // The reported DoTs carry the durations `applyNewDoTs` wrote, Viral's extension included.
        dotsConfig: hasVictim ? withDotExtension(reportedDots, dotExtension) : [],
        dotsLanded,
        activeSelfBuffs: activeSelfBuffsForRound,
        landedEnemyDebuffs,
        inflictedEnemyDebuffs,
        // Live over the set, so a write a later sub-attack makes before the marks resolve is seen.
        castStasisStandsOn: (victimId) =>
            (scheduledStasisOnTarget && victimId === targetId) || castStasisStanding.has(victimId),
        resistedEnemyDebuffs,
        deferredEnemyApplications,
        // Only meaningful on a positional cast that has gated clauses to replay. Left
        // undefined otherwise so the engine's wiring is a no-op for DPS/healing/non-positional.
        applyDebuffsForSubAttack:
            positionalLanding && perSubAttackDebuffRecipes.length > 0
                ? applyDebuffsForSubAttack
                : undefined,
        primaryStatusRemovals: (gatedSkill?.abilities ?? []).flatMap((ab) =>
            ab.config.type === 'remove-target-status' &&
            ab.trigger === 'on-cast' &&
            conditionsMet(ab.conditions, ctx)
                ? [ab.config.buffName]
                : []
        ),
        applyPerHitSelfStatusesForSubAttack: perHitGainsFireFromEngine
            ? applyPerHitSelfStatusesForSubAttack
            : undefined,
        applyPerHitEnemyStatusesForSubAttack:
            perHitEnemyRecipes.length > 0 ? applyPerHitEnemyStatusesForSubAttack : undefined,
        // Set ONLY when this cast's support pass deferred (a firing-slot `damage-dealt` rider on an
        // engine-resolved cast). The engine MUST invoke it after the funnel — the repair/shield has
        // not happened yet. Undefined on every other path, where the pass already ran inline.
        resolveCastSupport: deferredCastSupport,
        directDamage,
        secondaryDamage,
        conditionalDamage,
        detonationDamage,
        extraActionGrants,
        summons: summonsFromSkill(gatedSkill),
        positionalScalars,
        passiveSlotHit,
        perVictimOutgoing,
        perVictimScaling,
        // The landed half of this turn's scheduled enemy-debuff decision, handed to
        // the engine's per-victim damage read so both consumers share ONE draw.
        scheduledEnemyEffects: scheduledEnemy.roundEnemyDebuffs,
        rollVictimCrit: rollVictimCritForApply,
        ...(positionalDetonation ? { positionalDetonation } : {}),
        // When the inline emit was SUPPRESSED (engine will resolve positionally), hand the
        // engine the payload to emit post-apply with the true per-victim crit signal. anchor-based
        // didCrit/critHits are a defensive fallback; the engine overrides them with anyCrit/critPairs.
        // Also fenced on the victim — the payload's `targetId` IS the victim, so with none
        // there is no `ability-performed` for the engine to emit and the field is omitted outright
        // (the same answer the inline emit block above gives).
        ...(deferAbilityPerformed && hasVictim
            ? {
                  deferredAbilityPerformed: {
                      actorId: actor.id,
                      targetId: enemy.id,
                      round: r,
                      damage: directDamage,
                      didCrit: roundCrit,
                      critHits,
                      sourceSlot: action,
                  },
              }
            : {}),
        turnCtx,
    };
}
