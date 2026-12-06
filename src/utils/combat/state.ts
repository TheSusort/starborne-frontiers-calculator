import type { Ability, Condition } from '../../types/abilities';
import type { ConditionContext } from '../abilities/evaluateConditions';
import type { Position } from '../../types/encounters';
import type { AffinityName } from '../../types/ship';
import type { DoTType } from '../../types/calculator';
import type { CombatEventBus } from './events';
import type { PreFightCombatModifiers } from './preFight/types';
import type { DurationCutCandidate } from './statusEngine';

/** Per-actor display sub-buckets within one round: the secondary (stat-scaled) and conditional
 *  slices of the actor's own cast damage figure. Damage itself is credited per victim
 *  (`RoundData.perTargetDealt`); these only feed `rawTotals.totalSecondary/totalConditional`. */
export interface ActorDamage {
    secondary: number;
    conditional: number;
}

export function emptyActorDamage(): ActorDamage {
    return { secondary: 0, conditional: 0 };
}

/** Per-actor healing contributions within one round (healing-calc adoption; mirrors
 *  ActorDamage). effectiveHeal/overheal partition the TARGET-routed portion of
 *  directHeal+hotHeal; non-target recipients count raw only. */
export interface ActorHealing {
    directHeal: number;
    hotHeal: number;
    shield: number;
    cleanseCount: number;
    effectiveHeal: number;
    overheal: number;
}

export function emptyActorHealing(): ActorHealing {
    return {
        directHeal: 0,
        hotHeal: 0,
        shield: 0,
        cleanseCount: 0,
        effectiveHeal: 0,
        overheal: 0,
    };
}

/** One applied DoT application (an "entry"): N stacks of one tier, ticking down.
 *  `sourceId` is the applier (per-actor attribution): inferno ticks resolve the
 *  applier's current-round effective attack and DoT-damage %s (plus the ticking victim's own
 *  live Inc. DoT Damage Up, read at the tick), and the damage attributes
 *  to that actor's per-round contributions (focus actor → row fields, others → teamDamage) —
 *  unless the entry carries `dealtCreditId`, which splits the display attribution off the
 *  applier. See its doc below. */
export interface ActiveDoTStack {
    stacks: number;
    tier: number;
    remainingRounds: number;
    sourceId: string;
    /** Generic DoT (Voron/Orel damage-transform): absolute damage per tick, independent
     *  of stats/HP. Set only on 'generic'-type entries; corrosion/inferno compute from stats. */
    perTickAmount?: number;
    /**
     * #358 ADDENDUM 3 (C4): the PRE-mitigation twin of `perTickAmount`, carried so a re-booked
     * transform slice lands on the "damage absorbed" axis at the size it was THROWN.
     *
     * THE COLLAPSE THIS FIXES. `convertHitToSelfDot` (Voron/Orel, Hit Mitigation) reverses BOTH
     * intake axes in lockstep when it defers a hit — `-damage` off `.incoming` and `-damageRaw`
     * off `.incomingRaw`. The ticks that re-book the deferred slice then ran `byDirectDamage:
     * false` with no pre-mitigation figure, so the funnel booked the POST-mitigation
     * `perTickAmount` on BOTH axes. Net effect: the slice migrated permanently onto the post axis
     * and the raw axis lost the difference — a Voron defender at 5,000 defence reported 24,993
     * where a plain defender reported 100,000. A purely DEFENSIVE ability quartered the headline
     * and re-inverted the ranking.
     *
     * Absent on corrosion/inferno entries and on any generic DoT that folded no defence — those
     * tick identically on both axes, which is what `?? perTickAmount` downstream means.
     */
    perTickPreMitigation?: number;
    /**
     * DISPLAY attribution, when it differs from `sourceId`. `sourceId` is the MECHANICS axis —
     * whose proc basis the tick feeds — and for a `convertHitToSelfDot` entry it is the VICTIM,
     * because a hit the victim converted is not the attacker's "damage dealt". The attacker still
     * dealt the damage that became this DoT, so the per-victim credit channel (`perTargetDealt`)
     * and the focus's own generic channel book under this id instead.
     *
     * Neither id buys a damage-DEALT leech on such an entry — see `convertedFromHit` below.
     *
     * Absent on every DoT whose applier and dealer are the same actor (corrosion, inferno, any
     * applied generic), where every reader falls back to `sourceId`.
     */
    dealtCreditId?: string;
    /**
     * This entry is a direct hit the VICTIM converted into a self-DoT (`convertHitToSelfDot`:
     * Voron/Orel's `transform-incoming-to-dot`, Oleander's `Hit Mitigation`), not a DoT anybody
     * applied.
     *
     * Owner ruling 2026-09-03: a converted tick is NOBODY's damage dealt — not the converting
     * ship's and not the ship that threw the hit. So a tick carrying this flag procs no
     * damage-DEALT leech at all, on either DoT-tick branch. Without it the converting ship, which
     * is this entry's `sourceId`, healed off damage it was TAKING.
     *
     * Distinct from `dealtCreditId`, which is absent whenever the conversion had no single
     * attacker (an aggregate intake) and so cannot stand in for this flag.
     *
     * Owner ruling 2026-10-22: a converted DoT cannot be cleansed (`dotCleanseCandidates` offers
     * none of its stacks). Owner ruling 2026-10-26: no duration cut shortens it
     * (`shortenDotDurations`, `dotDurationCutCandidates`).
     *
     * Absent on every applied DoT (corrosion, inferno, any applied generic), where the tick is its
     * applier's damage dealt in the ordinary way.
     */
    convertedFromHit?: boolean;
    /** Named DoT family for counting/display (e.g. 'Acidic Decay'). Undefined = plain type. */
    family?: string;
    /** Survives the Cheat-Death DoT-array wipe and any DoT cleanse (Acidic Decay). */
    unremovable?: boolean;
    /** When this entry was applied, on the status store's application sequence
     *  (`StatusEngine.nextAppliedSeq`) — what a cleanse or a duration cut orders it by against
     *  named debuffs, newest first. Its stacks share it. Absent (a hand-seeded entry) reads as
     *  older than anything stamped. Every engine push site sets it (`dotAppliedSeqTripwire`). */
    appliedSeq?: number;
    /** An Inferno stack's size is its APPLIER's effective attack when the stack was laid, kept per
     *  stack: a tick and a detonation, by anyone, both read it, so a later change to the applier's
     *  attack never resizes a stack already on the board. Absent (a hand-seeded entry, or a reactive
     *  apply before the owner's first turn) reads the applier's latest turn attack at the tick and
     *  the detonator's attack at a detonation. Meaningless on every other DoT type. */
    appliedAttack?: number;
    /** A Corrosion or Inferno stack's APPLIER figures, frozen when the stack was inflicted: a DoT
     *  uses the stats at the time of infliction for its whole duration (owner ruling 2026-12-06).
     *  A tick reads these instead of the applier's latest turn, so it also ticks before the
     *  applier's first turn. Absent (a hand-seeded entry) falls back to the applier's latest turn.
     *  The victim side stays live at the tick: `incomingDotPct` (read its doc) and the ticking
     *  victim's own Inc. DoT Damage Up (`victimDotMult`). */
    appliedStats?: AppliedDotStats;
}

/** What a Corrosion or Inferno tick reads from its applier (`ActiveDoTStack.appliedStats`), in the
 *  shape of the applier's turn ctx (`PlayerRoundCtx` carries the same fields). */
export interface AppliedDotStats {
    effectiveAttack: number;
    /** The applier's own Out. DoT % (`composeDotDamageFactor`'s outgoing side). */
    outgoingDotPct: number;
    /** The victim-side Inc. DoT Damage Up baked at the applier's cast (scheduled picks and landed
     *  aura debuffs). Not an applier stat, so a tick reads the applier's latest turn value; this
     *  one stands in until the applier has a turn. */
    incomingDotPct: number;
    /** The applier's victim-status-gated `dotDamage` modifiers (Wildfire), re-gated per victim
     *  at each tick. */
    victimGatedDotDamage?: { abilities: Ability[]; ctx: ConditionContext }[];
}

/** Only the `AppliedDotStats` fields of a wider figure set (an `InflictionStats`), for the stack. */
export function appliedDotStatsOf(stats: AppliedDotStats): AppliedDotStats {
    return {
        effectiveAttack: stats.effectiveAttack,
        outgoingDotPct: stats.outgoingDotPct,
        incomingDotPct: stats.incomingDotPct,
        ...(stats.victimGatedDotDamage ? { victimGatedDotDamage: stats.victimGatedDotDamage } : {}),
    };
}

/** How many debuffs — and how many damage-over-time effects — a list of DoT entries (or pending
 *  bombs, which are debuffs only) is: one per STACK, not one per entry (owner ruling R26: stacks
 *  display in game as separate debuffs). One "inflicts 2 stacks of Corrosion I" application is 2;
 *  two 1-stack applications are 2 as well. Every debuff or DoT-effect COUNT reads DoT entries
 *  through this (or `carriedDotStacks`); tick damage, expiry and detonation walk the entries
 *  themselves. */
export function dotStackCount(entries: readonly { stacks: number }[]): number {
    return entries.reduce((sum, e) => sum + e.stacks, 0);
}

/** A unit's three DoT containers and its Bombs, plus its Echoing Burst accumulators.
 *  `genericDoTEntries` and `pendingAccumulators` are optional for the hand-built reaction contexts
 *  that carry none. */
export interface DoTContainers {
    corrosionEntries: readonly ActiveDoTStack[];
    infernoEntries: readonly ActiveDoTStack[];
    pendingBombs: readonly PendingBomb[];
    genericDoTEntries?: readonly ActiveDoTStack[];
    pendingAccumulators?: readonly PendingAccumulator[];
}

/** Every Corrosion, Inferno and generic DoT stack a unit carries — the whole of its
 *  damage-over-time-effect count (`dotStackCount`). A Bomb or Echoing Burst is a debuff but not a
 *  damage-over-time effect (owner ruling R112); its debuff count adds them
 *  (`carriedDebuffEntries`). */
export function carriedDotStacks(holder: DoTContainers): number {
    return (
        dotStackCount(holder.corrosionEntries) +
        dotStackCount(holder.infernoEntries) +
        dotStackCount(holder.genericDoTEntries ?? [])
    );
}

/** Every debuff a unit carries outside the status store: each DoT stack (`carriedDotStacks`), each
 *  Bomb stack, and one per Echoing Burst accumulator (owner ruling R109: Bombs and accumulators
 *  are debuffs in every sense). The non-named half of every debuff COUNT; neither a Bomb nor an
 *  accumulator is a damage-over-time effect, so `enemy-dot-count` readings stay on
 *  `carriedDotStacks`. */
export function carriedDebuffEntries(holder: DoTContainers): number {
    return (
        carriedDotStacks(holder) +
        dotStackCount(holder.pendingBombs) +
        (holder.pendingAccumulators?.length ?? 0)
    );
}

/** Whether a burst loop walking `iterating` must stop: the holder is alive and its live container
 *  `live` is no longer that array. Cheat Death (`resolveLethalHp`) wipes a surviving holder's Bombs
 *  and Echoing Burst accumulators by reassigning the containers, and a wiped entry never detonates
 *  (owner rulings R74, R109). A holder the burst KILLED also has its Bombs reassigned (the engine's
 *  bomb-splash-on-death); that walk goes on, so every countdown-0 Bomb on a corpse still bursts. */
export function burstContainerWiped(
    holder: { readonly currentHp: number },
    iterating: readonly unknown[],
    live: readonly unknown[]
): boolean {
    return live !== iterating && holder.currentHp > 0;
}

/**
 * The DoT half of a cleanse's pool: one candidate per DoT STACK `holder` carries (owner ruling
 * R27 — each stack is one debuff, so "cleanses 1 debuff" on 2 Corrosion stacks leaves 1), each
 * dated by its entry's `appliedSeq` (absent → 0, older than anything stamped). The cleanse takes
 * candidates newest first together with the named debuffs (`StatusEngine.cleanse`). Removing one
 * decrements its entry's `stacks` and splices the entry out at 0, in place, so every holder of a
 * reference sees it. An `unremovable` entry (Acidic Decay) offers none, and neither does a
 * converted hit (`convertedFromHit`: Voron's transformed hit, Meatshield's Protection share) —
 * owner ruling 2026-10-22, a converted DoT cannot be cleansed.
 *
 * Each Echoing Burst accumulator is one candidate too (owner ruling R109); removing it splices it
 * out, so its gathered damage never bursts.
 *
 * `debuffType` narrows the pool (Nyxen's typed cleanse): `'bomb'` offers Bomb stacks and
 * accumulators (an Echoing Burst is a debuff of the Bomb type, owner ruling R112); `'dot'` offers
 * Corrosion, Inferno and generic DoT stacks only (a Bomb or Echoing Burst is not a damage-over-time
 * effect). An untyped cleanse offers all of them. Within one `appliedSeq` the newer entry (the
 * array's tail) comes first.
 */
export function dotCleanseCandidates(
    holder: DebuffEntryHolder,
    debuffType?: 'bomb' | 'dot'
): { seq: number; remove: () => void }[] {
    const containers: {
        stacks: number;
        unremovable?: boolean;
        convertedFromHit?: boolean;
        appliedSeq?: number;
    }[][] =
        debuffType === 'bomb'
            ? [holder.pendingBombs]
            : debuffType === 'dot'
              ? [holder.corrosionEntries, holder.infernoEntries, holder.genericDoTEntries]
              : [
                    holder.corrosionEntries,
                    holder.infernoEntries,
                    holder.genericDoTEntries,
                    holder.pendingBombs,
                ];
    const out: { seq: number; remove: () => void }[] = [];
    for (const entries of containers) {
        for (let i = entries.length - 1; i >= 0; i--) {
            const e = entries[i];
            if (e.unremovable || e.convertedFromHit) continue;
            for (let s = 0; s < e.stacks; s++) {
                out.push({
                    seq: e.appliedSeq ?? 0,
                    remove: () => {
                        e.stacks -= 1;
                        if (e.stacks <= 0) {
                            const at = entries.indexOf(e);
                            if (at >= 0) entries.splice(at, 1);
                        }
                    },
                });
            }
        }
    }
    if (debuffType !== 'dot') {
        const accs = holder.pendingAccumulators;
        for (let i = accs.length - 1; i >= 0; i--) {
            const a = accs[i];
            out.push({
                seq: a.appliedSeq ?? 0,
                remove: () => {
                    const at = accs.indexOf(a);
                    if (at >= 0) accs.splice(at, 1);
                },
            });
        }
    }
    return out;
}

/**
 * The DoT half of a single random duration cut's pool (Warpstrike, owner ruling R35): one
 * candidate per Corrosion, Inferno and generic STACK `holder` carries (R26 — each stack is one
 * debuff), dated by its entry's `appliedSeq` (absent → 0). An `unremovable` entry (Acidic Decay)
 * offers its stacks like any other (R173); a converted hit (`convertedFromHit`) offers none, as in
 * `shortenDotDurations`. Bombs and Echoing Burst accumulators come from
 * `bombDurationCutCandidates` and `accumulatorDurationCutCandidates`, which detonate one cut to 0
 * (owner ruling R113).
 *
 * Cutting a stack of a multi-stack entry splits it off: the entry keeps its other stacks and
 * duration, and a one-stack copy (same `appliedSeq`, applier and family) with the shortened
 * duration is inserted after it. A stack cut to 0 is dropped without ticking, as
 * `shortenDotDurations` drops an entry.
 */
export function dotDurationCutCandidates(holder: DotEntryHolder): DurationCutCandidate[] {
    const out: DurationCutCandidate[] = [];
    for (const entries of [
        holder.corrosionEntries,
        holder.infernoEntries,
        holder.genericDoTEntries,
    ]) {
        for (const e of entries) {
            if (e.convertedFromHit) continue;
            for (let s = 0; s < e.stacks; s++) {
                out.push({
                    seq: e.appliedSeq ?? 0,
                    cut: (turns) => {
                        const at = entries.indexOf(e);
                        if (at < 0) return;
                        if (e.stacks > 1) {
                            e.stacks -= 1;
                            const left = e.remainingRounds - turns;
                            if (left > 0)
                                entries.splice(at + 1, 0, {
                                    ...e,
                                    stacks: 1,
                                    remainingRounds: left,
                                });
                            return;
                        }
                        e.remainingRounds -= turns;
                        if (e.remainingRounds <= 0) entries.splice(at, 1);
                    },
                });
            }
        }
    }
    return out;
}

/**
 * The DoT half of a duration cut on "all active debuffs" (Heliodor, Pestilence — owner ruling
 * 2026-10-04: DoTs are debuffs): takes `turns` off every Corrosion, Inferno and generic entry
 * `holder` carries, an `unremovable` entry (Acidic Decay) included (R173). A converted hit
 * (`convertedFromHit`: Voron's transformed hit) is not shortened — owner ruling 2026-10-26, Heliodor
 * cutting all of Voron's debuffs leaves his converted DoT at its full length. An entry cut to 0 is
 * spliced out in place, as its own expiry does after a tick (`expireStacks`) — so it does not
 * tick again. Bombs and Echoing Burst accumulators are not touched here: their cuts are
 * `reduceBombsOnVictim` and `reduceAccumulatorsOnVictim`, which detonate one driven to 0 (owner
 * ruling R113). Returns the DoT stacks shortened. A non-positive / non-finite `turns` → 0.
 */
export function shortenDotDurations(holder: DotEntryHolder, turns: number): number {
    const delta = Number.isFinite(turns) ? Math.trunc(turns) : 0;
    if (delta <= 0) return 0;
    let shortened = 0;
    for (const entries of [
        holder.corrosionEntries,
        holder.infernoEntries,
        holder.genericDoTEntries,
    ]) {
        for (let i = entries.length - 1; i >= 0; i--) {
            const e = entries[i];
            if (e.convertedFromHit) continue;
            e.remainingRounds -= delta;
            shortened += e.stacks;
            if (e.remainingRounds <= 0) entries.splice(i, 1);
        }
    }
    return shortened;
}

/** Every container a holder keeps debuff-like entries in outside the status engine. A
 *  `CombatActor` satisfies it. */
export interface DebuffEntryHolder {
    corrosionEntries: ActiveDoTStack[];
    infernoEntries: ActiveDoTStack[];
    genericDoTEntries: ActiveDoTStack[];
    pendingBombs: PendingBomb[];
    pendingAccumulators: PendingAccumulator[];
}

/** The damage-over-time containers alone: Corrosion, Inferno and generic DoTs. A Bomb or Echoing
 *  Burst is a debuff but not a damage-over-time effect — it deals detonation damage (owner
 *  ruling R112). */
export type DotEntryHolder = Pick<
    DebuffEntryHolder,
    'corrosionEntries' | 'infernoEntries' | 'genericDoTEntries'
>;

/**
 * `holder` seen by a damage-over-time clause (Provider's "all damage over time debuffs are
 * extended", an `extend-dot`): its Corrosion, Inferno and generic DoT containers, with the Bomb
 * and accumulator containers replaced by empty ones (owner ruling R112). `family` narrows it to
 * the one DoT family the clause names (Wisteria's "the newly inflicted Corrosion"); `'bomb'`
 * names no damage-over-time container, so it yields an all-empty view.
 */
export function dotEntriesOf(holder: DebuffEntryHolder, family?: DoTType): DebuffEntryHolder {
    const reach = (f: DoTType) => family === undefined || family === f;
    return {
        corrosionEntries: reach('corrosion') ? holder.corrosionEntries : [],
        infernoEntries: reach('inferno') ? holder.infernoEntries : [],
        genericDoTEntries: reach('generic') ? holder.genericDoTEntries : [],
        pendingBombs: [],
        pendingAccumulators: [],
    };
}

/**
 * The named DoT families that answer to their container's base name as well as their own, keyed
 * by family. Owner rulings 2026-11-15: "Acidic Decay is a corrosion type debuff, so it counts as
 * corrosion in all those situations" — detonation, Toxic Overflow, "inflicts Corrosion" reactions
 * and debuff-name checks — and a debuff clause naming Inferno reaches White Phosphorus. An entry
 * of such a family is held in its base's container, so a read keyed on that container already
 * counts it; a read keyed on a debuff NAME goes through `dotEntryAnswersTo`.
 */
export const DOT_FAMILY_BASE_NAME: ReadonlyMap<string, string> = new Map([
    ['Acidic Decay', 'Corrosion'],
    ['White Phosphorus', 'Inferno'],
]);

/**
 * Whether a DoT entry held in the container whose base name is `base` ("Corrosion", "Inferno" or
 * "Damage over Time") answers to the debuff name `name`. An untagged entry answers to its base
 * name. A tagged entry answers to its `family`, and to `base` when `DOT_FAMILY_BASE_NAME` maps
 * the family to it. One-way: a plain Corrosion never answers to "Acidic Decay".
 */
export function dotEntryAnswersTo(entry: ActiveDoTStack, base: string, name: string): boolean {
    if (entry.family === undefined) return base === name;
    if (entry.family === name) return true;
    return name === base && DOT_FAMILY_BASE_NAME.get(entry.family) === base;
}

/**
 * `holder` seen by a debuff clause that names one debuff ("extends Stasis by 1 turn"): only the
 * entries carrying that name. A DoT entry's names are `dotEntryAnswersTo`'s; the base names are
 * the ones `enemyDebuffNamesForTarget` in engine.ts reports. Every Bomb answers to "Bomb" and
 * every Echoing Burst accumulator to "Echoing Burst". Any other name (a timed status, a tiered
 * name such as "Corrosion II") yields an all-empty view. The views share their entry objects with
 * the live containers, so `extendDebuffEntries` mutates the real entries.
 */
export function debuffEntriesNamed(holder: DebuffEntryHolder, name: string): DebuffEntryHolder {
    const named = (entries: ActiveDoTStack[], base: string) =>
        entries.filter((e) => dotEntryAnswersTo(e, base, name));
    return {
        corrosionEntries: named(holder.corrosionEntries, 'Corrosion'),
        infernoEntries: named(holder.infernoEntries, 'Inferno'),
        genericDoTEntries: named(holder.genericDoTEntries, 'Damage over Time'),
        pendingBombs: name === 'Bomb' ? holder.pendingBombs : [],
        pendingAccumulators: name === 'Echoing Burst' ? holder.pendingAccumulators : [],
    };
}

/**
 * Extends every DoT entry, Bomb countdown and Echoing Burst accumulator `holder` carries by
 * `turns` (owner ruling R109: all of them are debuffs in every sense, so "debuffs extended by N
 * turns" reaches each). A damage-over-time extension passes `dotEntriesOf(holder)`, which leaves
 * Bombs and accumulators out (R112). `unremovable` entries (Acidic Decay) ARE extended:
 * unremovable means not cleansable or cuttable, not frozen. Returns the debuffs affected, one per
 * stack (an accumulator is one). A non-positive / non-finite `turns` returns 0 and changes nothing.
 */
export function extendDebuffEntries(holder: DebuffEntryHolder, turns: number): number {
    const delta = Number.isFinite(turns) ? Math.trunc(turns) : 0;
    if (delta <= 0) return 0;
    let n = 0;
    for (const entries of [
        holder.corrosionEntries,
        holder.infernoEntries,
        holder.genericDoTEntries,
    ]) {
        for (const e of entries) {
            e.remainingRounds += delta;
            n += e.stacks;
        }
    }
    for (const b of holder.pendingBombs) {
        b.countdown += delta;
        n += b.stacks;
    }
    for (const a of holder.pendingAccumulators) {
        a.roundsRemaining += delta;
        n += 1;
    }
    return n;
}

export interface PendingBomb {
    countdown: number;
    damagePerStack: number;
    stacks: number;
    tier: number;
    /** The applier (per-actor attribution). */
    sourceId: string;
    /** The applier's detonation-damage modifier (%), snapshotted at application. Scales the
     *  timed-expiry burst in processBombs and skill detonation. Default 0. */
    detonationDamageModifier: number;
    /** The applier's bomb-splash-damage modifier (%), snapshotted at application like
     *  detonationDamageModifier. Scales splash-on-death. Default 0. */
    splashModifier: number;
    /** When this Bomb was applied — see `ActiveDoTStack.appliedSeq`. */
    appliedSeq?: number;
}

// Echoing Burst: gathers the direct damage dealt to the ship it is on from the moment it is
// applied (`gatherDirectHitIntoAccumulators`), then bursts for `pct`% of the total when it expires.
export interface PendingAccumulator {
    roundsRemaining: number;
    pct: number;
    accumulated: number;
    /** The applier (per-actor attribution); the burst lands in this actor's detonation channel.
     *  The gather counts every direct hit on the holder, whoever dealt it. */
    sourceId: string;
    /** When this accumulator was applied — see `ActiveDoTStack.appliedSeq`. */
    appliedSeq?: number;
}

/** What an Echoing Burst pays when it bursts: `pct`% of what it has gathered. The one formula
 *  for every burst — its natural expiry (`processAccumulators`) and a cut to 0
 *  (`reduceAccumulatorsOnVictim`). */
export function accumulatorBurstDamage(acc: PendingAccumulator): number {
    return acc.accumulated * (acc.pct / 100);
}

/**
 * Adds one direct hit that landed on `holder` to every Echoing Burst accumulator it carries
 * ("Accumulates direct damage dealt"). `amount` is the intake the damage funnel recorded for the
 * holder (`incomingBooked`). A slice a Protection cascade redirects counts for neither Echoing
 * Burst (owner ruling): not the holder's, whose booked intake excludes it, and not the protector's,
 * which no gather site is handed (`echoingBurstIsADebuff.integration.test.ts` pins both). Each hit
 * is added as it lands, so an accumulator holds exactly the direct damage the holder took between
 * its application and its burst — whether that burst is its natural expiry or a duration cut to 0
 * — and damage to any other ship never counts. A counter-attack's hit on the holder counts.
 *
 * `castStartSeq` marks a hit of a skill's damage clause: the status store's application sequence
 * (`StatusEngine.lastAppliedSeq`) as that skill began. The skill's own debuffs are written after
 * its damage (Valkyrie: "deals 240% damage, inflicts … Echoing Burst"), and clauses resolve in
 * written order, so an accumulator stamped after that mark — applied by the same skill — does not
 * gather the hit even though the engine places it on the board first.
 */
export function gatherDirectHitIntoAccumulators(
    holder: { readonly pendingAccumulators: readonly PendingAccumulator[] },
    amount: number,
    castStartSeq?: number
): void {
    if (!(amount > 0)) return;
    for (const acc of holder.pendingAccumulators) {
        if (castStartSeq !== undefined && (acc.appliedSeq ?? 0) > castStartSeq) continue;
        acc.accumulated += amount;
    }
}

/** What a Bomb pays when it detonates: stacks × damage per stack × the applier's
 *  detonation-damage modifier, snapshotted at application. No affinity (owner-measured
 *  2026-10-14) and no victim Inc. Damage Down (`bombModifierExclusion.test.ts`). The one formula
 *  for its natural expiry (`processBombs`), a cut to 0 (`reduceBombsOnVictim`) and a skill
 *  detonation (`detonateContainers`). */
export function bombBurstDamage(bomb: PendingBomb): number {
    return bomb.stacks * bomb.damagePerStack * (1 + bomb.detonationDamageModifier / 100);
}

export interface ActorStats {
    attack: number;
    crit: number;
    critDamage: number;
    defensePenetration: number;
    /** Fraction of the target's shield pool bypassed before absorption (0–100 range,
     *  matches defensePenetration units). Read at the damage-apply site as `shieldAbsorb`'s
     *  `penPct`, on DIRECT hits only. Static — no buff folding; defaults to 0. */
    shieldPenetration: number;
    defence: number;
    hp: number;
    speed: number;
    /** Live debuff-landing stat. Optional — undefined treated as 0 by effectiveStatsOf;
     *  `liveDebuffLandingChance` defaults a missing base to 200 instead. */
    hacking?: number;
    /** Live debuff-resist stat. Optional — undefined treated as 0 by effectiveStatsOf;
     *  `liveDebuffLandingChance` defaults a missing base to 100 instead. */
    security?: number;
}

/**
 * A combat participant. Team ships and enemy attackers are real actors alongside the focus
 * attacker; each carries its own DoT containers.
 */
export interface CombatActor {
    id: string;
    side: 'player' | 'enemy';
    /** Dispatch role in the turn loop. */
    kind: 'attacker' | 'team' | 'enemy';
    stats: ActorStats;
    /** Remaining HP (pool − cumulative damage, floored at 0 for HP%-derivation). */
    currentHp: number;
    /** Absorption pool (healing mode): additive, capped at max HP, drains before HP. */
    shieldPool: number;
    /** Banked charges toward this actor's charged skill (attacker + team). */
    charges: number;
    /** Charges required to fire this actor's charged skill; 0 = no charged skill. */
    chargeCount: number;
    corrosionEntries: ActiveDoTStack[];
    infernoEntries: ActiveDoTStack[];
    /** Generic (absolute per-tick) DoT entries — the Voron/Orel transform. Acidic Decay is a
     *  `corrosionEntries` entry tagged with its `family`. */
    genericDoTEntries: ActiveDoTStack[];
    pendingBombs: PendingBomb[];
    pendingAccumulators: PendingAccumulator[];
    /** An own-side unit has died since this actor's last ACTIVE cast resolved (any cause of
     *  death). Set by the engine's `ship-destroyed` listener and cleared when this actor's active
     *  cast resolves; a charged cast neither reads nor clears it. Read by the
     *  `ally-died-since-own-active` condition subject. */
    allyDiedSinceActive?: boolean;
    /** Round of this actor's current death (stamped by recordDestroyed). Undefined while alive,
     *  including after `reviveActor` brings it back. */
    destroyedRound?: number;
    /** How many times this actor has been destroyed this battle. Stamped by recordDestroyed and
     *  never reset, so a unit a summon re-arms still counts as a destroyed enemy (owner ruling
     *  2026-11-16, #519); each later death adds one. */
    timesDestroyed?: number;
    /** The reaction chain (`setHitRoot` in triggers.ts) in scope when this actor was destroyed, if
     *  any. "All reactions trigger before a ship dies" (R117): the ship's own reactions to the
     *  events of that chain still resolve after its death; reactions to any later chain do not.
     *  Stamped by the engine from `ship-destroyed`. */
    destroyedInHitRoot?: string;
    /** Board position of this actor — set at construction and consumed by the positional path:
     *  `isPositional` gates on it and `resolvePositionalTarget` reads it as the acting anchor. */
    position?: Position;
    /** Every board cell this actor occupies, anchor (`position`) first — a multi-hex bounty boss.
     *  Absent → the actor occupies `position` only. Targeting reads it through `cellsOf`. */
    footprint?: readonly Position[];
    /** A bounty boss: its destruction defeats its whole side (see `sideIsWiped`). */
    isBoss?: boolean;
    /** The ship this actor fields (`Ship.id`, e.g. `npc:torpedo:135` for a bounty add). Read by
     *  the summon (`rearmDeadAdds`, engine.ts) to find the dead adds it re-arms. Absent → no
     *  summon ever re-arms this actor. */
    shipId?: string;
    /** Attacker ignores Taunt forced targeting (ShipSkills.ignoresTaunt). Positional plumbing —
     *  set at construction, consumed by resolvePositionalTarget. engine.ts's
     *  `targetingBypassesOf` ORs it with the timed `Rogue's Liberty` buff (rogueLiberty.ts) and
     *  `controlImmune`, so this field alone is not the resolver's effective input. */
    ignoresTaunt?: boolean;
    /** Attacker ignores Provoke forced targeting (ShipSkills.ignoresProvoke). Read the same way
     *  as `ignoresTaunt`. */
    ignoresProvoke?: boolean;
    /** Attacker ignores the Stealth targeting filter on ALL its casts (Lodolite's "ignores
     *  Stealth effects" passive). Positional plumbing — set at construction, consumed by
     *  resolvePositionalTarget via acting.ignoresStealth. */
    ignoresStealth?: boolean;
    /** Attacker's direct hits do NOT break Stasis (Akula / Tygr). Gated at the break-mark
     *  site in engine.ts (§4.5 Akula exception) — if true, the victim's hit is never recorded
     *  as a Stasis break mark, so stasisBreakPending is never set for it.
     *
     *  Read on TWO paths, unlike the conditional form below: `attackBreaksStasis` honours it,
     *  but the turn-loop cast sites ALSO test `!actor.doesntBreakStasis` directly when computing
     *  `tgtWasStasised`, and short-circuit before the break hook is wired at all. A new condition
     *  added to `attackBreaksStasis` therefore does not govern this flag — see engine.ts's
     *  `attackBreaksStasis` doc. */
    doesntBreakStasis?: boolean;
    /** The CONDITIONAL form of the exemption above (Zenith). Conditions are re-evaluated
     *  against this actor's LIVE state at every break-mark — never cached — so the exemption
     *  can lapse mid-fight when the gate stops holding. Mutually exclusive with
     *  `doesntBreakStasis`; both are read through engine.ts's `attackBreaksStasis`, which is
     *  the only place either field may be consulted. */
    stasisBreakExemptWhen?: Condition[];
    /** RAW affinity of this actor, set at construction. The positional damage calculator's
     *  `defenseProfileOf(victim)` reads it for per-victim affinity re-resolution.
     *  Absent → treated as neutral downstream. */
    affinity?: AffinityName;
    // Unlike the optional plumbing flags above (doesntBreakStasis/affinity/…),
    // the next two always carry a defined value: createActor seeds them on every actor, so they
    // are required (non-optional) by design — no `X ?? default` reads needed at consume sites.
    /** Per-actor own-turn counter. Starts at 0; incremented at the actor's turn-start
     *  (engine.ts turn-started emit). Drives the `every-n-turns` condition (Chrono Reaver). */
    turnsTaken: number;
    /** When true, enemy-sourced charge removal is a no-op against this actor
     *  ("immune to charge loss effects"). Derived from ship skill text. */
    chargeLossImmune: boolean;
    /** Immune to control (ShipSkills.controlImmune; #519). Two halves:
     *   - Stasis, Disable and speed debuffs are never attempted against this actor (the set lives
     *     at `controlImmunityBlocks`, controlImmunity.ts).
     *   - Provoke, Taunt and Concentrate Fire land on it as ordinary debuffs, but never force its
     *     target choice, and Stealth never hides a unit from it: the engine's targeting read
     *     sites OR this flag into `ignoresTaunt`, `ignoresProvoke` and `ignoresStealth` and pass it as
     *     `PositionalActing.ignoresConcentrateFire`.
     *  Absent → false. */
    controlImmune?: boolean;
    /** Immune to damage over time effects (ShipSkills.dotImmune; #519): no DoT is ever attempted
     *  against this actor — the gate is `immuneToDot` (dotImmunity.ts). Bombs still land.
     *  Absent → false. */
    dotImmune?: boolean;
    /** Immune to damage (ShipSkills.damageImmune): every damage source — direct hit, splash, DoT
     *  tick, bomb burst, reactive damage, reflect — deals this actor 0 HP. `applyVictimDamage`
     *  treats it as a Barrier that is never spent (see its `bypassDamageImmunity` for the one
     *  caller that must get through), and the HP writes that skip the funnel read it too. The hit
     *  is no direct damage on the actor (`directlyDamagesVictim`), so no "when directly damaged"
     *  reaction fires. Absent → false. */
    damageImmune?: boolean;
    /** Immune to ALL debuffs (ShipSkills.debuffImmune): no debuff, DoT, Bomb or control is ever
     *  attempted against this actor, with no roll, no resist and no reaction — the gates are
     *  `immuneToEnemyStatus` and `immuneToDot`, and `targetCarriesBlockDebuff` for the sites that
     *  have no silent skip. Control-only immunity is `controlImmune`. Absent → false. */
    debuffImmune?: boolean;
    /** Immune to purge (ShipSkills.purgeImmune): a purge never removes a buff from this actor
     *  and reports nothing for it. Absent → false. */
    purgeImmune?: boolean;
    /** Every attack of this actor crits at a 100% rate, whatever its affinity matchup or crit
     *  debuffs (ShipSkills.alwaysCrits). Absent → the ordinary capped crit rate. */
    alwaysCrits?: boolean;
    /** Every debuff, DoT and purge this actor casts lands, whatever the victim's security or
     *  affinity matchup (ShipSkills.alwaysLandsDebuffs, "infinite Hacking" — #519). Block Debuff
     *  and control immunity still stop it. Absent → the ordinary landing rules. Read by the
     *  positional engine only: the non-positional DPS fallbacks still apply the affinity
     *  matchup. */
    alwaysLandsDebuffs?: boolean;
    /** Pre-fight combat-modifier baseline: squad-leader modifier
     *  channels accumulated BEFORE combat (additive pct points). Hidden, permanent,
     *  non-purgeable — deliberately NOT statuses (they would leak into logs/purge/cleanse).
     *  Consumed via `?? 0` folds at the exact sites the regular buff channels are read;
     *  absent on every existing caller (DPS/healing sims, fixtures) → all folds inert. */
    preFight?: PreFightCombatModifiers;
}

export function createActor(
    partial: Pick<CombatActor, 'id' | 'side' | 'kind'> & {
        stats: ActorStats;
        chargeCount?: number;
        startCharged?: boolean;
        position?: Position;
        footprint?: readonly Position[];
        isBoss?: boolean;
        shipId?: string;
        ignoresTaunt?: boolean;
        ignoresProvoke?: boolean;
        ignoresStealth?: boolean;
        doesntBreakStasis?: boolean;
        stasisBreakExemptWhen?: Condition[];
        affinity?: AffinityName;
        chargeLossImmune?: boolean;
        controlImmune?: boolean;
        dotImmune?: boolean;
        damageImmune?: boolean;
        debuffImmune?: boolean;
        purgeImmune?: boolean;
        alwaysCrits?: boolean;
        alwaysLandsDebuffs?: boolean;
        preFight?: PreFightCombatModifiers;
    }
): CombatActor {
    // startCharged is a one-shot initialiser (it seeds `charges`), deliberately NOT
    // stored on the actor — banked charges are the only mutable charge state.
    const { chargeCount = 0, startCharged = false, ...rest } = partial;
    if (partial.footprint !== undefined && partial.footprint[0] !== partial.position) {
        throw new Error(
            `createActor: ${partial.id}'s footprint [${partial.footprint.join(', ')}] must start ` +
                `at its anchor position ${partial.position ?? '(none)'}`
        );
    }
    return {
        ...rest,
        currentHp: partial.stats.hp,
        shieldPool: startingShieldPool(partial.stats.hp, partial.preFight),
        charges: startCharged ? chargeCount : 0,
        chargeCount,
        corrosionEntries: [],
        infernoEntries: [],
        genericDoTEntries: [],
        pendingBombs: [],
        pendingAccumulators: [],
        position: partial.position,
        footprint: partial.footprint,
        isBoss: partial.isBoss,
        shipId: partial.shipId,
        ignoresTaunt: partial.ignoresTaunt,
        ignoresProvoke: partial.ignoresProvoke,
        ignoresStealth: partial.ignoresStealth,
        doesntBreakStasis: partial.doesntBreakStasis,
        stasisBreakExemptWhen: partial.stasisBreakExemptWhen,
        affinity: partial.affinity,
        turnsTaken: 0,
        chargeLossImmune: partial.chargeLossImmune ?? false,
        preFight: partial.preFight,
    };
}

/** Pre-fight shield seeding: "Start combat shielded for N% of max HP" — `maxHp` is already
 *  post-leader (the pre-fight stat pass mutated plan stats before actor construction). Absent
 *  preFight → 0. */
function startingShieldPool(maxHp: number, preFight: PreFightCombatModifiers | undefined): number {
    return maxHp * ((preFight?.startingShieldPctOfHp ?? 0) / 100);
}

/**
 * Bring a destroyed actor back as a fresh combatant in its own cell (a summon re-arming it):
 * alive (`destroyedRound` cleared, so a later death records again), `maxHp` HP, the shield pool
 * it would start the fight with, no charges, no DoTs, Bombs or Echoing Burst accumulators, and
 * its own-turn counter back at 0. Every container is REASSIGNED, never emptied in place (see
 * `burstContainerWiped`). Statuses live in the StatusEngine, the turn pool and the combat-start
 * gains in the engine — `rearmDeadAdds` (engine.ts) resets those.
 */
export function reviveActor(actor: CombatActor, maxHp: number): void {
    actor.destroyedRound = undefined;
    actor.destroyedInHitRoot = undefined;
    actor.allyDiedSinceActive = undefined;
    actor.currentHp = maxHp;
    actor.shieldPool = startingShieldPool(maxHp, actor.preFight);
    actor.charges = 0;
    actor.turnsTaken = 0;
    actor.corrosionEntries = [];
    actor.infernoEntries = [];
    actor.genericDoTEntries = [];
    actor.pendingBombs = [];
    actor.pendingAccumulators = [];
}

/** Destructions among `actors` so far this battle: every death counts, including those of a unit
 *  a summon has since re-armed (owner ruling 2026-11-16, #519). The live source for "for each
 *  destroyed enemy" (Judge). */
export function destroyedCountOf(actors: readonly CombatActor[]): number {
    return actors.reduce((sum, a) => sum + (a.timesDestroyed ?? 0), 0);
}

/** Record an actor's death: stamp `destroyedRound`, count it in `timesDestroyed` and emit
 *  `ship-destroyed`. Once per life —
 *  repeat calls while it is dead are no-ops, so the stamp doubles as the single-emit guard;
 *  after `reviveActor` the next death records again. Callers floor `currentHp` to 0
 *  themselves; this helper only owns the destroyed-round bookkeeping + the emission. */
export function recordDestroyed(
    actor: CombatActor,
    round: number,
    bus: CombatEventBus,
    killerId?: string,
    byDirectDamage?: boolean,
    byDetonation?: boolean,
    selfDestruct?: boolean
): void {
    if (actor.destroyedRound !== undefined) return;
    actor.destroyedRound = round;
    actor.timesDestroyed = (actor.timesDestroyed ?? 0) + 1;
    bus.emit({
        type: 'ship-destroyed',
        actorId: actor.id,
        round,
        killerId,
        byDirectDamage,
        ...(byDetonation ? { byDetonation: true } : {}),
        ...(selfDestruct ? { selfDestruct: true } : {}),
    });
}

/** Safety cap on the engine round loop's `selectNextBySpeed` pool drain — converts a runaway
 *  pending-action loop into a debuggable error rather than an infinite loop. */
export const MAX_SELECTION_TICKS = 10000;

/**
 * Turn order: each game round every living actor acts exactly once,
 * sorted by speed DESC, then by the game's tiebreak chain — board position, then side
 * (see `orderByTurnPriority`). Input order is only consulted between two actors equal on all
 * three, i.e. two position-less actors on the same side (DPS/healing-mode fixtures), where the
 * caller's canonical order (team 1..4, attacker, enemy) still yields team → attacker → enemy.
 * Speed affects ORDER, not frequency (spec: "once per round, speed = order"); extra-turn effects
 * are a later-phase seam.
 */
export function buildTurnQueue(actors: CombatActor[]): CombatActor[] {
    return orderByTurnPriority(
        // eslint-disable-next-line no-restricted-syntax -- not the engine's turn order: the engine orders turns with selectNextBySpeed over live speed
        actors.map((a) => ({ actor: a, speed: a.stats.speed, side: a.side, position: a.position }))
    ).map((w) => w.actor);
}

/**
 * Board-position turn priority (LOWER acts first) — the game's speed tiebreak.
 *
 * In-game rule: "furthest to the top back wins" — the whole TOP row outranks the whole MID row,
 * MID outranks BOTTOM, and within one row the lowest column number wins (columns run 1 = back to
 * 4 = front, so column 1 is the backmost cell). Two actors on the SAME side can never share a
 * position, so this fully decides every intra-team tie; a cross-team tie (both sides hold the
 * mirrored cell) falls through to the side rank below.
 *
 * A position-less actor (a bare enemy attacker in DPS/healing mode) ranks LAST, so it never
 * displaces a positioned actor. When NO actor in a tie group has a position the ranks are all
 * equal and ordering falls through to side + input order.
 */
export function positionTurnRank(position?: Position): number {
    if (!position) return Number.POSITIVE_INFINITY;
    const rowRank = position[0] === 'T' ? 0 : position[0] === 'M' ? 1 : 2;
    return rowRank * 10 + Number(position.slice(1));
}

/**
 * Turn-order comparator core, shared by the engine (buildTurnQueue) and UI displays.
 *
 * Speed DESC → board position (`positionTurnRank`) → player side before enemy → input order.
 * Speed and position are the game's own rules; side is the documented last-resort assumption for
 * a genuine cross-team position tie, and input order only ever decides between two actors that
 * are equal on all three (which today means two position-less actors on the same side).
 *
 * Returns a new array; does not mutate the input.
 */
export function orderByTurnPriority<
    T extends { speed: number; side: 'player' | 'enemy'; position?: Position },
>(items: T[]): T[] {
    return [...items]
        .map((item, i) => ({ item, i }))
        .sort((x, y) => {
            if (y.item.speed !== x.item.speed) return y.item.speed - x.item.speed;
            const px = positionTurnRank(x.item.position);
            const py = positionTurnRank(y.item.position);
            if (px !== py) return px - py;
            const sideRank = (s: { side: 'player' | 'enemy' }) => (s.side === 'player' ? 0 : 1);
            if (sideRank(x.item) !== sideRank(y.item)) return sideRank(x.item) - sideRank(y.item);
            return x.i - y.i;
        })
        .map((x) => x.item);
}

/**
 * Pick the next actor to act by CURRENT effective speed (dynamic-speed turn order).
 *
 * Side-agnostic and pure: among `actors` with `pendingOf(id) > 0`, returns the one with the
 * highest effective speed (per the `effectiveSpeedOf` callback), tiebroken by board position then
 * side then input order (`orderByTurnPriority`); returns `undefined` when none have pending > 0.
 *
 * `actors` MUST be supplied in canonical input order (team 1..4, attacker, enemy) — the
 * input-order tiebreak in `orderByTurnPriority` relies on this for position-less actors.
 * Filtering is stable so input order is preserved into the comparator.
 *
 * Effective speed is read live via the callback (NOT `actor.stats.speed`), so a Speed Up/Down
 * applied mid-combat changes the ordering. The engine's round loop drives every turn through it.
 */
export function selectNextBySpeed(
    actors: CombatActor[],
    pendingOf: (id: string) => number,
    effectiveSpeedOf: (actor: CombatActor) => number
): CombatActor | undefined {
    const ranked = orderByTurnPriority(
        actors
            .filter((a) => pendingOf(a.id) > 0)
            .map((actor) => ({
                actor,
                speed: effectiveSpeedOf(actor),
                side: actor.side,
                position: actor.position,
            }))
    );
    return ranked[0]?.actor;
}

/**
 * Advance an actor's charge bank by one turn: fire+reset at cap, else +1.
 * No-op when `hasChargedSkill` is false or the actor's chargeCount is 0 (belt-and-suspenders).
 *
 * Each call site supplies its OWN guard boolean so the helper unifies the
 * arithmetic without changing any site's existing activation semantics:
 *   - playerTurn preTurn:  pass `hasChargedSkill`
 *   - engine team branch:  pass `teamHasCharged` (= actor.chargeCount > 0)
 *   - engine dead-target:  pass `hasChargedSkill` (the redundant `&& chargeCount>0`
 *                          is absorbed by the internal guard below)
 *
 * `bus` and `round` are optional — when provided the function emits a `charge-changed`
 * event (reason: 'cast-reset' on cap-fire, 'gen' on +1 increment). Call sites that
 * have a bus and round in scope should always pass them.
 */
export function advanceChargeCadence(
    actor: CombatActor,
    hasChargedSkill: boolean,
    bus?: CombatEventBus,
    round?: number
): void {
    if (!hasChargedSkill || actor.chargeCount <= 0) return;
    const oldCharge = actor.charges;
    if (actor.charges >= actor.chargeCount) {
        actor.charges = 0;
        if (bus && round !== undefined) {
            bus.emit({
                type: 'charge-changed',
                actorId: actor.id,
                round,
                oldCharge,
                newCharge: actor.charges,
                reason: 'cast-reset',
            });
        }
    } else {
        actor.charges += 1;
        if (bus && round !== undefined) {
            bus.emit({
                type: 'charge-changed',
                actorId: actor.id,
                round,
                oldCharge,
                newCharge: actor.charges,
                reason: 'gen',
            });
        }
    }
}
