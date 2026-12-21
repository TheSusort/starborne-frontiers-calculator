import type { ShipRoleCategory } from '../constants/shipTypes';
import type { FactionName } from '../constants/factions';
import { EnemyBaseClass, DoTType, StackTrigger, ParsedBuffEffects } from './calculator';

export type SkillSlot = 'active' | 'charged' | 'passive';

export type AbilityType =
    | 'damage'
    | 'counter'
    | 'additional-damage'
    | 'shield-strip'
    | 'modifier'
    | 'buff'
    | 'debuff'
    | 'dot'
    | 'extend-dot'
    // Generic extend-status (Ripper/Lev) — grows every eligible timed
    // buff or debuff by N turns (StatusEngine selfMaps/enemyMaps), the clean inverse of
    // the shipped duration-reduce ('cleanse' mode:'reduce-duration'). A debuff extension also
    // grows the victim's DoTs, Bombs and Echoing Burst accumulators (owner ruling R109), which
    // live outside these maps; 'extend-dot' reaches those containers alone.
    | 'extend-status'
    | 'detonate-dot'
    | 'accumulate-detonate'
    | 'charge'
    // Prophet (#591): a permanent, stacking per-fight stat bonus fired from a reactive event
    // (never a status). See AbilityConfig's 'stat-gain' variant.
    | 'stat-gain'
    | 'extra-action'
    // A bounty boss's "summons two torpedoes in the top row" (Abyssal Fenri). See AbilityConfig's
    // 'summon' variant.
    | 'summon'
    // "At the end of the round, if this Unit used its charged skill, all dead allies are
    // restored" (Abyssal General Colosso). See AbilityConfig's 'restore-allies' variant.
    | 'restore-allies'
    // A cast that revives a named dead ally ("revives Beleth"). See AbilityConfig's 'revive-ally'
    // variant.
    | 'revive-ally'
    | 'heal'
    | 'shield'
    | 'cleanse'
    | 'purge'
    // PR10: buff steal (Pallas/Thresh/Tithonus charged skills) — moves the target's newest
    // stealable buff(s) to the caster (remaining duration travels with each), optionally also
    // granting them to the caster's adjacent allies (Tithonus). Reuses purge's stealable/
    // unremovable classification; see AbilityConfig's 'buff-steal' variant.
    | 'buff-steal'
    | 'control'
    | 'remove-self-buff'
    // "removes their <X> status" (General Colosso): removes a named status from the cast's primary
    // targets after its damage — a targeted removal by the caster's own clause, so it reaches an
    // unremovable status that cleanse and purge cannot.
    | 'remove-target-status'
    | 'incoming-reduction'
    | 'incoming-block'
    | 'incoming-shield-grant'
    | 'outgoing-amplification'
    | 'heal-amplification'
    | 'incoming-heal-amplification'
    // Permanent pre-fight base-stat grant, adjacency-conditioned (Lionheart/Centurion/
    // Enforcer/Defiant/Stalwart "At the start of combat …" passives). Applied ONCE to
    // PlacementPlan stats by the battle sim's pre-fight layer (F5) — never a status (hidden,
    // non-purgeable, not reset on death). DPS calculators ignore it.
    | 'pre-combat-stat'
    // SP-E: Voron/Orel "transforms the [incoming direct] damage into a DoT lasting N turns" —
    // reactive self-ability (trigger:'on-attacked', target:'self'). See AbilityConfig's
    // 'transform-incoming-to-dot' variant.
    | 'transform-incoming-to-dot'
    // SP-E, Task E4: Belladonna's ally-Corrosion→Acidic-Decay conversion — reactive enemy-target
    // ability (trigger:'on-ally-debuff-inflicted'). See AbilityConfig's 'convert-dot' variant.
    | 'convert-dot'
    // SP-F F5 (Meatshield, R4 refit-active passive — APPROXIMATION): "Any direct damage dealt
    // to a non-defender ally that is not transferred by Protection is dealt as if that ally
    // had this Unit's defense." Protection-as-damage-transfer (a living ally holding Protection
    // stacks intercepting a fraction of an ally's direct hit, BEFORE the ally's own defence
    // applies) IS implemented (engine.ts's `protectorsFor` + the transfer block in
    // `applyVictimDamage`, via `protectionCascade`). This variant applies to the NON-TRANSFERRED
    // REMAINDER only: the transferred portion is re-mitigated on the protector's own defence, and
    // the ally's retained `(1 − redirectFraction)` share is what gets substituted with the
    // carrier's effective defence instead of the ally's own. So the R4 wording is realized
    // literally, not vacuously satisfied. Always-on passive, target:'all-allies'. See
    // AbilityConfig's 'defense-substitution' variant (a no-op marker — consumed at the engine's
    // defence-read sites, never through the ability-fold/executor pipeline).
    | 'defense-substitution'
    // Abyssal Corson: "While this unit is alive, all other allies take N% less damage". Marker
    // config; the engine composes it per victim as its own factor outside the non-defence cap.
    | 'ally-damage-reduction'
    // Lingshe: "reduces all Bomb on the enemy targets by 1 turn. This reduction effect requires
    // hacking." Enemy-targeted (all-enemies), hacking-gated (runtime always draws the 'inflict'
    // landing roll — see AbilityConfig's 'bomb-countdown-reduce' variant). Structurally distinct
    // from the generic `cleanse`/`reduce-duration` primitive (which deliberately excludes bombs
    // and only ever targets self/allies) — this shrinks the ENEMY's own PendingBomb.countdown,
    // and any bomb reaching <= 0 detonates immediately (bespoke runtime loop in playerTurn.ts,
    // `reduceEnemyBombs` — NOT detonateContainers/detonate(), which credit the CASTER
    // unconditionally and ignore countdown).
    | 'bomb-countdown-reduce'
    // FrontLine passive: "while it has an active shield, it gains 2500 defense" — a
    // FLAT-points DEFENSIVE stat bonus gated on the owner CURRENTLY holding a shield
    // (CombatActor.shieldPool > 0). No-op marker config (mirrors 'defense-substitution' /
    // 'damage-reflection' / 'buff-duration-extension') — the engine collects every carrier into
    // a dedicated per-owner map and folds the bonus into `substitutedDefenceFor`'s defensive
    // read, never through the on-cast ability-fold/executor pipeline. See AbilityConfig's
    // 'conditional-stat' variant doc comment for why neither `modifier` (percentage-only,
    // attacker-side DAMAGE-mode fold only) nor `pre-combat-stat` (permanent, no `defence`
    // option) can express this.
    | 'conditional-stat';

export type AbilityTarget =
    | 'self'
    | 'ally'
    | 'all-allies'
    | 'lowest-hp-ally' // SP-4e: the living same-side ally with the lowest currentHp/maxHp, caster
    // EXCLUDED, ties broken by source order. Named by the ability's own text
    // (Pallas "the other ally with the lowest current health percentage", Volk
    // "the ally with the most missing HP", Valkyrie "the ally with the lowest
    // current health percentage"). NEVER narrowed by the caster's support
    // footprint — it reaches its ally wherever they stand, on either slot
    // (user-confirmed 2026-08-20). Resolves to NO recipient when the caster is the
    // only living ally: "the OTHER ally" means nobody, not a self-heal.
    | 'adjacent-allies' // Fortifying Shroud: living same-side allies on neighbouring board
    // cells (non-positional → all same-side allies). Resolved via
    // IntentExecContext.adjacentAllyIdsFor.
    | 'adjacent-enemies' // living opposing actors adjacent to the anchor (target excluded).
    // Resolved via adjacentAllyIdsFor(anchorId) with the enemy TARGET as anchor.
    | 'target-and-adjacent-enemies' // the anchor (primary target) PLUS its adjacent enemies.
    | 'enemy'
    | 'all-enemies'
    | 'enemy-most-buffs'
    | 'enemy-highest-attack' // D-PR14 Doomsayer: living opposing actor with the greatest
    //                           live effective attack (global selector, resolved at drain).
    | 'enemy-highest-speed' // Chakara: living opposing actor with the greatest
    //                           live effective speed (global selector, resolved LIVE at drain — no
    //                           memo needed, Chakara's co-located clause is a self-buff that never
    //                           changes an enemy's speed).
    | 'enemy-highest-defense' // living opposing actor with the greatest live effective defence
    //                           (global selector, resolved LIVE at drain; ties → board position).
    | 'own-row-front-enemy'; // a row attack on the OWNER's own row (Torpedo): the front-most living
//                           opposing actor in that row is the primary (full damage), every other
//                           living opposing actor in the row takes 50%. An empty row is nobody —
//                           it never falls through to another row. Read live at drain
//                           (`IntentExecContext.ownRowEnemiesFor`).

/** #363: the ally-scoped targets a recipient `factionFilter` can meaningfully narrow — the
 *  plural ally scopes plus plain `'ally'` (which resolves to the caster's whole footprint on the
 *  cast path, see `recipientsFor` in playerTurn.ts). Deliberately EXCLUDES `'self'` (the caster
 *  is its own recipient; a faction predicate on it is either a no-op or a self-mute) and
 *  `'lowest-hp-ally'` (a single TEXT-NAMED recipient — no corpus clause combines a named
 *  selector with a faction word, and that path never routes through the faction intersection).
 *  Shared by the parser/build wiring and the skill editor so both agree on which targets can
 *  carry the key. */
export const FACTION_FILTERABLE_TARGETS: ReadonlySet<AbilityTarget> = new Set<AbilityTarget>([
    'ally',
    'all-allies',
    'adjacent-allies',
]);

/**
 * A predicate on each RECIPIENT of an ally-scoped grant — see `Ability.recipientFilter`.
 *
 * Axes AND together; an absent axis does not narrow. Each is read live, per recipient, at the
 * moment the grant is applied.
 */
export interface RecipientFilter {
    /** Recipient must currently hold this named self-buff ("all allies with Stealth"). Matched by
     *  NAME across the same three status sources the rest of the engine reads (scheduled snapshot
     *  self-buffs, timed ability statuses, aura/accumulating ability statuses) — never
     *  `parsedEffects`, which a payload-less marker like Stealth does not populate. */
    hasStatus?: string;
    /** Recipient's ship role must NOT fall in any of these categories ("non-defender allies").
     *  Prefix match over ShipTypeName, the same rule `roleFilter` uses.
     *
     *  An UNKNOWN role does NOT satisfy this — it is excluded, not admitted. That is the
     *  conservative direction and it matches the existing precedent (`matchesRoleCategory` is
     *  always false for `undefined`, and the enemy-input `role` field documents the same
     *  "unknown → gate stays dormant" contract). A grant that should reach an ally whose role
     *  the caller never supplied is a data gap, not a licence to widen. */
    notRole?: ShipRoleCategory[];
    /** Recipient's live HP fraction must be strictly below this percentage ("allies below 40%
     *  HP"). Read through the buff-aware max-HP accessor where one exists, never raw `stats.hp`.
     *  A recipient whose HP cannot be read does NOT match (same conservative direction as
     *  `notRole`). */
    hpBelowPct?: number;
    /** Recipient must NOT be the unit with this display name ("all allies except General
     *  Colosso"). Names match through `sameUnitName` (an "Abyssal " prefix and case are ignored).
     *  A recipient whose name is unknown is admitted: it cannot be shown to be the named unit. */
    exceptName?: string;
    /** Recipient must be the unit with this display name ("grants General Colosso a shield").
     *  Matched like `exceptName`; a recipient whose name is unknown is excluded. */
    onlyName?: string;
}

// NOTE on the live subset: `round-started` is the engine event key for the
// `start-of-round` trigger (a deviation from the Phase 1 contract's `turn-started`
// mapping — in a multi-actor round `turn-started` fires once per actor, so
// `round-started` is the canonical "start of round" signal). See LIVE_TRIGGERS
// below for which values the Phase 4b engine consumes via listeners; the rest are
// annotation-only (assume-active conditions, normal on-cast pipelines).
export type AbilityTrigger =
    | 'on-cast'
    | 'start-of-round'
    | 'start-of-turn' // Fortifying Shroud: fires at the OWNER's own turn-start (rides the
    // per-actor turn-started event; self-scoped on actorId === ownerId)
    | 'end-of-turn' // Fires at the OWNER's own turn-END (rides the existing per-actor
    // `turn-ended` event, self-scoped on actorId === ownerId). Mirror of `start-of-turn`.
    // Used by Chrono Reaver (end-of-turn + every-n-turns charge gain).
    | 'end-of-round' // Rhodium end-of-round purge — C2b-2
    | 'on-crit'
    | 'on-debuff-inflicted'
    | 'on-ally-debuff-inflicted'
    // Owner-EXCLUDED sibling of on-ally-debuff-inflicted: text says "another/other ally", not
    // "an ally" (Provider — #590). Same debuff-applied/dot-applied event pair, guarded by
    // isSameSideAlly (owner excluded) instead of !isOpposing. See triggers.ts's trigger doc
    // block for the carve-out list.
    | 'on-other-ally-debuff-inflicted'
    // VICTIM-scoped and inflictor-AGNOSTIC: a debuff or DoT lands on an OPPOSING actor, whoever
    // inflicted it — the owner, an ally, anyone (APEX's "when an enemy gets inflicted with a
    // debuff": passive voice, no "this Unit"; owner ruling R16). Rides `debuff-applied` and
    // `dot-applied` keyed on the TARGET, unlike the three inflictor-scoped siblings above.
    | 'on-enemy-debuff-inflicted'
    // The DoT stacks INFLICTED on one opposing actor this combat, from any source, pass a multiple
    // of the damage config's `everyDotStacks` (Snakeroot's "120% damage for every 4 stacks of
    // damage over time inflicted onto a single enemy" — owner rulings R43/R43b/R90). A cumulative
    // count, not the live stack total. One firing per multiple passed, routed to that enemy.
    | 'on-enemy-dot-stacks-crossed'
    | 'on-ally-crit-dot'
    // Wisteria: self-subject sibling of on-ally-crit-dot — THIS unit's OWN crit-cast DoT
    // infliction ("When this Unit inflicts Corrosion with a critical hit, it also inflicts
    // Inferno II for 2 turns"), not an ally's. See buildShipAbilities' dot-effects branch.
    | 'on-self-crit-dot'
    | 'on-ally-critically-repaired'
    // REPAIRER-agnostic: a critting repair lands on any ship of the owner's side, the owner
    // included, whoever cast it ("after an ally is critically repaired" — Pallas; passive voice,
    // no repairer named). Distinct from 'on-ally-critically-repaired', which is the OWNER's own
    // crit repair (Hermes's "when it critically repairs an ally").
    | 'on-any-ally-critically-repaired'
    | 'on-ally-crit'
    | 'on-stasis-applied'
    // VICTIM-scoped: a Bomb bursts on an opposing actor, regardless of who caused it
    // ("When a Bomb explodes on an enemy …" — Demolisher's splash/charge-removal). NOT
    // Valkyrie: an Echoing Burst is not a Bomb — see 'on-own-echoing-burst-detonated'.
    | 'on-bomb-detonated'
    // DETONATOR-scoped: THIS unit actively causes a Bomb to detonate ("When this Unit
    // detonates a Bomb …" — Lingshe's Stealth grant). Filtered on the bomb-detonated event's
    // `detonatorId` (the actor whose skill forced/triggered the burst), NOT `actorId` (the
    // bomb's original applier). Natural countdown expiry has no detonator → never fires this.
    | 'on-self-bomb-detonated'
    // APPLIER-scoped: an Echoing Burst THIS unit applied reaches the end of its countdown and
    // detonates on an opposing actor ("When an Echoing Burst explodes on an enemy …" —
    // Valkyrie's self + lowest-HP-ally repair; #345, owner-confirmed 2026-08-21: only her own
    // burst may fire it). Rides `accumulator-detonated`, NOT `bomb-detonated`: an Echoing Burst
    // is an accumulate-then-detonate container (`PendingAccumulator`), a different mechanism
    // from the Bomb DoT, so a teammate's Bomb can never reach this trigger and Valkyrie's
    // repair can never reach the Bomb listeners (Demolisher's splash, Lingshe's Stealth).
    // Filtered on the event's `actorId` (the accumulator's applier) — there is no "detonator"
    // to key off, since the burst is a timed expiry nobody actively causes.
    | 'on-own-echoing-burst-detonated'
    | 'on-attacked'
    | 'on-ally-attacked'
    | 'on-ally-destroyed'
    | 'on-destroyed'
    | 'on-enemy-destroyed'
    | 'on-cheat-death-activated'
    // Fired by the engine when the owner's HP crosses below a watched threshold
    // (downward only — heals/upward changes emit nothing). The buff executor uses this
    // to grant conditional buffs, once-per-combat where the game says so (Tycho/Shelter/
    // Los "once per battle, when HP drops below X%"; Kafa/Redeemer re-fire each crossing).
    | 'on-hp-threshold-crossed'
    // Fired when an ENEMY-SIDE actor repairs (reuses heal-performed) or cleanses a
    // debuff (cleanse-performed). Player reactions: Zosimos charge gain on enemy
    // repair; Arum/Yarrow/Larkspur/Grif reactions on enemy cleanse. Phase 4c PR 4.
    | 'on-enemy-repaired'
    | 'on-enemy-cleansed'
    // Fires when an OPPOSING-side actor receives a timed buff (rides the `buff-applied`
    // event, opposing-scoped on actorId — the buff RECIPIENT). Nuqtu's Terran Bolster III
    // grant and, at refit 2, her Core Charge I stack ("when an enemy gains a buff"), a live
    // reactive trigger for the team simulator. Self-target — no capture needed.
    | 'on-enemy-buffed'
    // Purge ecosystem C2b: Sefuba self-purge / Salvation ally-purged
    | 'on-enemy-purged'
    | 'on-ally-purged'
    // Fired when the owner performs its CHARGED skill (rides the existing skill-fired
    // event's slot discriminator). Self-scoped: the listener matches actorId === ownerId
    // && slot === 'charged'. Used by the Spearhead implant (all-allies Attack Up grant).
    | 'on-charged-cast'
    // After the owner's own attack cast, active or charged (Mamma Maglienza: "after attacking").
    // Self-scoped: once per cast, however many enemies the cast hit.
    | 'on-attack-cast'
    // Warpstrike: owner dealt direct damage on its turn. Rides the `ability-performed` event,
    // which since the multi-hit full-walk epic (PR2) is emitted once per SUB-ATTACK, not once per
    // turn: a `hits: N` skill is N consecutive full-walk attacks and fires this N times. An AoE
    // footprint is ONE attack and fires once, however many victims it covers. On the positional
    // path runPlayerTurn emits none and the engine emits them all after its per-victim apply
    // (`emitDeferredAbilityPerformed`); on the non-positional/DPS path runPlayerTurn still emits
    // exactly one per turn (its per-sub-attack split is PR5).
    | 'on-deal-damage'
    | 'on-enemy-charged-cast' // Phase 4: opposing-scoped reaction to an ENEMY casting its
    // charged skill (Curator purge/Block-Buff, FrontLine damage+shield). Mirror of
    // on-charged-cast but gated isOpposing(actorId). Reuses eventCtx.counterTargetId to
    // route the reaction onto the casting enemy.
    // Fired when the owner applies repair to at least one OTHER ally (own heal-performed
    // event with a non-self recipient). Used by the Font of Power implant (grants the
    // repaired allies a buff). Distinct from on-ally-critically-repaired (no crit filter).
    | 'on-own-repair-to-ally'
    // D-PR16 Firewall: fires when THIS unit receives a timed debuff (rides the existing
    // `debuff-applied` event, self-scoped on targetId === ownerId), or a DoT — once per stack
    // landed (`dot-applied`).
    | 'on-debuffed'
    // Fires when a same-side ally receives a timed debuff (rides the existing
    // `debuff-applied` event, ally-scoped on targetId being any same-side actor — owner included,
    // see the 2026-09-30 "an ally includes the caster" ruling in triggers.ts's trigger doc block).
    // The ally counterpart of `on-debuffed`; a DoT fires it once per stack landed.
    | 'on-ally-debuffed'
    // Phase 3 PR-H: fires when THIS unit performs a cleanse that actually removes >= 1 debuff
    // (rides the existing `cleanse-performed` event, self-scoped on casterId === ownerId).
    // Cultivator ("when this Unit cleanses a Debuff, it also repairs that ally") is 'ally'-target
    // — routed to the cleansed ally via eventCtx.cleansedAllyIds; Morao ("upon Cleansing a
    // Debuff, repairs an additional 5% ... and gains Defense Up II") is 'self'-target — no
    // capture needed. Distinct from `on-enemy-cleansed` (opposing-scoped) — this is the
    // OWN-cleanse counterpart, mirroring on-debuffed/on-ally-debuffed's self/ally pairing.
    | 'on-own-cleanse'
    // D-PR16 Lockdown: fires when THIS unit resists an incoming debuff (rides the existing
    // `debuff-resisted` event, self-scoped on targetId === ownerId). Chains off D-PR15's
    // Block-Debuff auto-resist emission AND normal hacking/affinity resists.
    | 'on-debuff-resisted'
    // Fires when a debuff THIS unit inflicted is RESISTED by its target (inflictor-scoped on
    // sourceId === ownerId). Mirror of on-debuff-resisted (resister-scoped). Ravager's Hacking
    // Module Overdrive grant.
    | 'on-own-debuff-resisted'
    // #413 Xcellence: fires when ANY OPPOSING unit resists a debuff — inflictor-AGNOSTIC, unlike
    // both siblings above. Her text is "When an enemy resists a debuff infliction": the subject is
    // the resister and the object carries NO possessive, so nothing scopes the infliction to her.
    // She was wired to on-own-debuff-resisted because a parser doc comment silently glossed the
    // text as "a debuff [THIS UNIT INFLICTED]"; that clause is not in the skill row. Routes the
    // RESISTER as counterTargetId so the reaction hits the enemy that resisted, and fires ONLY on
    // a drawn-and-failed landing roll (`viaLandingRoll`) — an affinity-disadvantage or Block-Debuff
    // auto-resist draws no roll and must not proc.
    | 'on-enemy-debuff-resisted'
    // Prophet (#591): "When an ally resists a debuff infliction from an enemy" — BOTH ends are
    // scoped, unlike any sibling above: the resister (targetId) must be same-side, owner
    // INCLUDED ("an ally" includes the caster), and the inflictor (sourceId) must be OPPOSING
    // (an ally resisting another ally's debuff does not qualify). Roll-only, like
    // on-enemy-debuff-resisted (`viaLandingRoll`).
    | 'on-ally-debuff-resisted'
    // Fired once per shield-application CAST. Reaction is keyed on the granter (acting actor)
    // and targets the shield recipient set — used by Resonating Fury to grant Crit Power Up 3
    // to everyone the carrier just shielded.
    | 'on-shield-applied'
    // Fires when a same-side unit has their shield pool FULLY DEPLETED by a direct hit
    // (rides the new `shield-destroyed` event, victim-scoped, owner included — AEGIS's own
    // pattern is centered on itself, so its own destroyed shield self-reacts too; see
    // triggers.ts's `on-ally-shield-destroyed` listener). AEGIS's "grants Defense Up II and
    // cleanses all debuffs when an ally within the Active pattern has their Shield destroyed" —
    // the sole corpus user. Opposite direction of on-shield-applied (grant vs loss).
    | 'on-ally-shield-destroyed'
    // Ship-kit Wave 3, Task 4: fires when an OPPOSING-side actor gains the named "Taunt" buff
    // (rides the existing `buff-applied` event, opposing-scoped on actorId — the buff RECIPIENT
    // — AND filtered on buffName === 'Taunt'). Narrow, single-purpose trigger deliberately
    // separate from `on-enemy-buffed` (which fires for ANY buff, unfiltered) — Amartya's "When an
    // enemy defender gains Taunt, this Unit inflicts 2 stacks of Exposed on that defender" needs
    // the Taunt-specific gate, not a broad any-buff reaction. Routes onto the actual Taunt
    // recipient via eventCtx.counterTargetId — this is a debuff ability, whose executor reads
    // counterTargetId (NOT victimId, which only dot/convert-dot consume; see triggers.ts).
    | 'on-enemy-taunt-gained'
    // Fires when a SAME-SIDE actor, the owner included ("an ally" includes self), gains the named
    // "Taunt" buff (rides `buff-applied`, filtered on buffName === 'Taunt'). The same-side mirror of
    // on-enemy-taunt-gained. Nifo's "When an ally gains Taunt, this Unit grants all allies within
    // the active pattern N stacks of Core Charge I" — the recipients are the grant's own target
    // (pattern-scoped all-allies), so the listener stamps no eventCtx.
    | 'on-ally-taunt-gained'
    // Ship-kit Wave 3, Task 6: fires when an OPPOSING-side actor takes a Damage over Time TICK
    // (rides the existing `dot-ticked` event — combat/events.ts — opposing-scoped on targetId,
    // ANY dotType). Anemone's "When an enemy takes damage from a Damage over Time effect,
    // repair 5% of this Unit's Max HP" — a SELF-target heal, so eventCtx.victimId (stamped by
    // the triggers.ts case) only documents the DoT-tick target; the self-heal recipient
    // resolves via reactiveRecipients' target==='self' branch and never reads victimId.
    | 'on-enemy-dot-damage'
    // Ship-kit Wave 3, Task 7: fires when THIS unit's own action actually removed Shield from an
    // OPPOSING actor (rides the NEW `shield-stripped` bus event — combat/events.ts — self-scoped
    // on casterId === ownerId, mirroring `on-own-cleanse`'s self-scoped shape). Laika's "This Unit
    // gains a Shield equal to 30% of its Max HP upon removing Shield from an enemy" — a SELF-target
    // shield, so no eventCtx capture is needed to route the recipient (reactiveRecipients' target
    // === 'self' branch always resolves to [ownerId] regardless); the case exists purely to GATE
    // the fire to casts that actually stripped shield (Laika's CHARGED skill only — the active
    // skill's cleanse+damage never reaches stripShieldPct).
    | 'on-own-shield-strip'
    // Ship-kit Wave 3, Task 9: fires when Corrosion SPREADS on the battlefield (the NEW
    // `corrosion-spread` bus event — combat/events.ts — emitted by the engine's end-of-round Toxic
    // Overflow mechanic, ledger #49). Hemlock's "When Corrosion spreads this Unit repairs 5% of its
    // max HP per enemy affected" rides this: a SELF-target heal whose amount count-scales by the
    // number of enemies the spread affected (eventCtx.spreadAffectedIds.length). Scoped in
    // triggers.ts to spreads whose SOURCE is opposing the owner (the affected units are the owner's
    // enemies — "per enemy affected"), which is also what makes it team-symmetric.
    | 'on-corrosion-spread'
    // PR F4: annotation-only marker for pre-fight stat grants ("At the start of combat, …").
    // Deliberately NOT in LIVE_TRIGGERS — there is no combat event for it; the battle sim's
    // pre-fight layer (F5) reads these abilities off the plan BEFORE actors exist, so the
    // engine's reactive listener machinery must never bind it.
    | 'pre-combat';

/**
 * Triggers the combat engine consumes via listeners (the machinery lives in
 * src/utils/combat/triggers.ts). All four death/revive triggers are live as of
 * Phase 4b: on-destroyed, on-ally-destroyed, on-enemy-destroyed, and
 * on-cheat-death-activated. Defined here next to AbilityTrigger (not in the
 * engine module) so UI consumers — e.g. the editor's Trigger select note — don't
 * pull the combat engine's module graph in for one constant.
 */
export const LIVE_TRIGGERS = new Set<AbilityTrigger>([
    'start-of-round',
    'start-of-turn',
    'end-of-turn',
    'end-of-round', // Rhodium end-of-round purge — C2b-2
    'on-crit',
    'on-debuff-inflicted',
    'on-ally-debuff-inflicted',
    // Owner-excluded sibling (Provider — #590): "another/other ally" phrasing.
    'on-other-ally-debuff-inflicted',
    // R16 (APEX): any debuff landing on an opposing actor, whoever inflicted it.
    'on-enemy-debuff-inflicted',
    // R43/R90 (Snakeroot): the DoT stacks inflicted on an enemy passing a multiple of `everyDotStacks`.
    'on-enemy-dot-stacks-crossed',
    // Phase 3 PR-E: ally-scoped counterpart of on-debuffed.
    'on-ally-debuffed',
    // Phase 3 PR-H: self-scoped reaction to THIS unit's own cleanse actually removing a debuff.
    'on-own-cleanse',
    'on-ally-crit-dot',
    // Ship-kit W8 Task 10 (Wisteria): self-subject sibling of on-ally-crit-dot.
    'on-self-crit-dot',
    'on-ally-critically-repaired',
    'on-any-ally-critically-repaired',
    'on-ally-crit',
    'on-stasis-applied',
    'on-bomb-detonated',
    // Ship-kit W7 (Lingshe): DETONATOR-scoped bomb-detonation reaction (see AbilityTrigger).
    'on-self-bomb-detonated',
    // #345 (Valkyrie): APPLIER-scoped Echoing Burst detonation reaction (see AbilityTrigger).
    'on-own-echoing-burst-detonated',
    'on-attacked',
    'on-ally-attacked',
    'on-destroyed',
    'on-ally-destroyed',
    'on-enemy-destroyed',
    'on-cheat-death-activated',
    'on-hp-threshold-crossed',
    'on-enemy-repaired',
    'on-enemy-cleansed',
    // Phase 3 PR-I: opposing-scoped reaction to an enemy actor receiving a timed buff.
    'on-enemy-buffed',
    // Purge ecosystem C2b: Sefuba self-purge / Salvation ally-purged
    'on-enemy-purged',
    'on-ally-purged',
    // Spearhead: all-allies buff grant after the owner's charged skill.
    'on-charged-cast',
    'on-attack-cast',
    // Phase 4: opposing-scoped mirror — reaction to an ENEMY's charged cast.
    'on-enemy-charged-cast',
    // Font of Power: buff grant to allies the owner repairs.
    'on-own-repair-to-ally',
    // D-PR16 Firewall: self-scoped reaction to receiving a timed debuff.
    'on-debuffed',
    // D-PR16 Lockdown: self-scoped reaction to RESISTING an incoming debuff.
    'on-debuff-resisted',
    // PR-B2: inflictor-scoped mirror — reaction to a debuff THIS unit inflicted being resisted.
    'on-own-debuff-resisted',
    // #413 Xcellence: opposing-resister-scoped and inflictor-agnostic — any enemy resisting any
    // debuff, whoever inflicted it. Roll-only.
    'on-enemy-debuff-resisted',
    // Prophet (#591): same-side-resister-scoped AND opposing-inflictor-scoped. Roll-only.
    'on-ally-debuff-resisted',
    // Warpstrike: owner dealt direct damage on its turn.
    'on-deal-damage',
    // Resonating Fury: granter-scoped reaction fired once per shield-application cast.
    'on-shield-applied',
    // SP-F F2: ally-scoped reaction to an ally's shield pool being fully depleted (AEGIS).
    'on-ally-shield-destroyed',
    // Ship-kit Wave 3, Task 4: opposing-scoped reaction to an enemy actor gaining Taunt (Amartya
    // Exposed).
    'on-enemy-taunt-gained',
    // Same-side reaction to an ally (owner included) gaining Taunt (Nifo's Core Charge grant).
    'on-ally-taunt-gained',
    // Ship-kit Wave 3, Task 6: opposing-scoped reaction to an enemy actor taking a DoT tick
    // (Anemone heal).
    'on-enemy-dot-damage',
    // Ship-kit Wave 3, Task 7: self-scoped reaction to THIS unit stripping an enemy's shield
    // (Laika self-shield).
    'on-own-shield-strip',
    // Ship-kit Wave 3, Task 9: opposing-scoped reaction to Corrosion spreading (the end-of-round
    // Toxic Overflow mechanic, ledger #49) — Hemlock's count-scaled self-heal.
    'on-corrosion-spread',
]);

export type ConditionSubject =
    | 'always'
    | 'self-buff'
    | 'self-debuff'
    | 'enemy-buff'
    | 'enemy-debuff'
    | 'enemy-type'
    | 'self-crit'
    | 'adjacent-ally'
    | 'enemy-adjacent'
    | 'enemy-destroyed'
    // Own-side units destroyed so far this battle, the owner excluded (General Colosso's "for
    // each dead ally ship"): the same-side mirror of 'enemy-destroyed'.
    | 'ally-destroyed'
    // Binary: an own-side unit has died since the owner's last ACTIVE cast (Eelun Naphula's "When
    // an ally dies, the next Active also applies …"). Several deaths still read 1. Live-derived
    // from `CombatActor.allyDiedSinceActive` (ConditionContext.allyDiedSinceOwnActive); absent
    // reads 0. Always derivable:true.
    | 'ally-died-since-own-active'
    | 'hp-threshold'
    // HP-percentage COUNT subjects: the count IS the enemy's current (or missing)
    // HP percentage (0..100), for HP-proportional scaling — Akula ("up to 30% more,
    // the higher the target's HP") scales on enemy-hp-pct with perUnit 0.3; Tithonus
    // ("up to 40%, max below 10% HP") on enemy-hp-missing-pct with perUnit 40/90 +
    // cap 40. Distinct from 'hp-threshold', which is a binary above/below gate.
    | 'enemy-hp-pct'
    | 'enemy-hp-missing-pct'
    // SELF variant: 100 - selfHpPct. Used by the Revenge gear set ("Increase damage by
    // +25% * lost HP%") — perUnit 0.25, cap 25. At full HP evaluates to 0 → inert in
    // DPS mode.
    | 'self-hp-missing-pct'
    | 'ally-inflicts-debuff'
    | 'ally-critically-repaired'
    | 'ally-crit-dot'
    // A specific named ally is on the team (roster/team-composition gate; manual,
    // team-dependent). The ally's name is carried in `buffName` (e.g. "Isha").
    | 'ally-on-team'
    // Binary gate: the condition owner has the lowest Speed among its (player) team
    // (ties → all tied qualify). Used by Chakara's start-of-round self-buffs.
    // Evaluated from ConditionContext.isLowestSpeedAlly; defaults true (lone-actor
    // DPS assumption: a single attacker is trivially the slowest).
    | 'lowest-speed-ally'
    // Binary gate: the acting attacker's TARGET was repaired (HP healed) earlier this
    // round. Live-derived by the engine (ConditionContext.targetRepairedThisRound);
    // defaults false (DPS mode / un-repaired target). Nayra's charged purge + Stasis/
    // Exposed inflicts. derivable:true — a derivable:false condition would always be met
    // (evaluateConditions.ts:30), defeating the gate.
    | 'target-repaired-this-round'
    // Binary gate: the condition owner currently has a shield (CombatActor.shieldPool > 0).
    // Live-derived (ConditionContext.selfShielded); defaults false (no shield / DPS mode).
    // Dormant until sub-project H grants shields in the sim. Used by the Arcane Siege implant.
    | 'self-shield'
    // Binary gate: the condition owner's shield pool is at or above its max HP (a FULL
    // shield), not merely non-zero. Strictly narrower than `self-shield` above — keep both;
    // Quixilver's R2 passive ("if it has shield equal to 100% of its max HP") is the only
    // consumer. Live-derived (ConditionContext.selfShieldFull); defaults false (DPS mode has
    // no shield pool), so every ability that does not name this subject is unaffected.
    | 'self-shield-full'
    // Binary gate: the condition owner's TARGET currently has a shield (the resolved victim's
    // CombatActor.shieldPool > 0). The TARGET-side mirror of `self-shield` above — named
    // `enemy-*` like every other subject that reads the opposing primary target
    // (`enemy-buff`/`enemy-debuff`/`enemy-hp-pct`). Malvex's charged "If the target has a
    // Shield, it gains Barrier for 1 hit" is the only consumer. Live-derived
    // (ConditionContext.enemyShielded); defaults false (DPS mode's dummy victim never holds a
    // shield pool), so every ability that does not name this subject is unaffected.
    // derivable:true — a derivable:false condition would always be met
    // (evaluateConditions.ts:132), defeating the gate.
    | 'enemy-shield'
    // Binary gate: the condition owner received ZERO direct hits this round (a "hit" =
    // a direct attack that landed damage on shield or HP; DoT ticks and fully-Barrier-blocked
    // attacks do not count). Live-derived (ConditionContext.wasHitThisRound); defaults false
    // (DPS / not-yet-hit → "not hit" ⇒ met). Used by the Alacrity implant.
    | 'not-hit-this-round'
    // The positive twin of `not-hit-this-round`: met when the condition owner WAS directly hit
    // this round (Meatshield's "If this Unit has been directly damaged this round"). A Protection
    // share taken for an ally is not a direct hit on the protector (R139). Live-derived
    // (ConditionContext.wasHitThisRound).
    | 'hit-this-round'
    | 'first-activator' // D-PR14 Doomsayer: this owner was the first actor to take a REAL
    //                      (non-Stasis/Disable-skipped) turn this round.
    // D-PR16: binary gate — this owner is the SOLE living actor on its own side. Live-derived by
    // the engine each drain (ConditionContext.isLastStanding); defaults false (DPS / not-alone).
    // derivable:true — a derivable:false condition would always be met (evaluateConditions.ts:30).
    // Infrastructure for the Last Stand implant (wired in a later task).
    | 'last-standing'
    // Binary gate: the owner is the front-most living unit of its own side in its row
    // (Torpedo's "if this Unit is the first in the row"). Live-derived at drain
    // (ConditionContext.isFrontOfRow); absent board → not met. derivable:true.
    | 'self-front-of-row'
    // Binary periodic gate: met when the owner's own-turn counter satisfies
    // turnsTaken % period === (offset ?? 0). period/offset live on Condition.
    // Used by Chrono Reaver (every other/third turn). Always derivable:true.
    | 'every-n-turns'
    // COUNT subject (sub-project I, PR I5): the number of living OPPOSING actors
    // currently holding the Stealth self-buff. Distinct from a named 'enemy-buff' (which reads
    // `enemyBuffNames`, a DEDUPED UNION — it can tell "is at least one enemy Stealthed"
    // but never "how many"). Used as a SCALING source, e.g. Selenite's "10% more direct
    // damage for every enemy with Stealth" (perUnit 10, no cap). Live-derived by the
    // combat engine from ConditionContext.stealthedEnemyCount; defaults to 0 (DPS mode
    // has no enemy attackers to count) — inert/byte-identical there. Always derivable:true.
    | 'enemy-stealth-count'
    // COUNT subject: the number of LIVING OWN-SIDE actors currently holding a shield pool
    // (`shieldPool > 0`), the condition owner INCLUDED (owner ruling 2026-09-14). The own-side
    // mirror of `enemy-stealth-count` above, and used the same way — as a SCALING source, e.g.
    // Zenith's "8% more direct damage for each ally with a shield" (perUnit 8, no cap). A shield
    // is a POOL on the actor, not a named buff, so no `self-buff`/`enemy-buff` name read can
    // answer this. Live-derived by the combat engine from ConditionContext.shieldedAllyCount in
    // EVERY mode — unlike Selenite's subject it is NOT inert in DPS mode, because a DPS-mode
    // focus holds a real shieldPool (see `roundStartAttackShield.test.ts`). Defaults to 0 only
    // for contexts that never carry the field at all. Always derivable:true.
    | 'ally-shield-count'
    // COUNT subject: the number of LIVING OPPOSING units carrying at least one debuff — units,
    // not debuffs (enemy A with 3 debuffs + clean enemy B counts 1).
    // "Debuffed" is the same per-unit read a name-gated `enemy-debuff` condition uses on its
    // target (named debuffs plus DoT entries), so the two subjects cannot disagree about one
    // enemy. Used as a SCALING source by Oleander's "8.5% repair for each debuffed enemy".
    // Live-derived by the combat engine on both sides (ConditionContext.debuffedEnemyCount);
    // without that field it falls back to 1 when `enemyDebuffCount > 0`, else 0. Always
    // derivable:true.
    | 'debuffed-enemy-count'
    // COUNT subject: the number of LIVING OPPOSING units holding the debuff named in `buffName`
    // (a unit counts once). General Colosso's "If there are no Marked enemies present" reads it
    // with `eq 0`. Live-derived by the combat engine on both sides before the cast
    // (ConditionContext.enemyDebuffHolderCounts); absent reads 0. Always derivable:true.
    | 'enemy-debuff-holder-count'
    // SCALING-SOURCE subject (sub-project I, PR I4a): the ACTING unit's own live crit
    // power (effective critDamage stat, e.g. 150), as a continuous magnitude — not a
    // count of entities like the other scaling sources above. Used by Wildfire's
    // "…for every 10% crit power" dotDamage bonus (perUnit 0.1 → critDamage 150 scales
    // to +15). As a BARE gate (no scaling rule) it reads sensibly too: any crit power
    // > 0 satisfies the default count>0 presence rule. Live-derived by
    // ConditionContext.selfCritPower (runPlayerTurn's modifierCtx only); defaults to 0
    // elsewhere (no other ConditionContext builder populates it — inert/byte-identical
    // for every ship that doesn't reference this subject). Always derivable:true.
    | 'self-crit-power'
    // Model-completeness SP-C: owner-vs-target stat comparison gate. `Condition.compareStat`
    // picks the stat (crit power / speed / absolute current HP); `Condition.statComparator`
    // the direction ('gt' = owner's stat strictly greater than target's, 'lt' = strictly less).
    // Reads ctx.self{CritPower|Speed|CurrentHp} vs ctx.target{CritPower|Speed|CurrentHp}. DPS
    // defaults compare the acting ship's stats against the CONFIGURED enemy (unset stat → 0);
    // the positional engine uses real actor stats (Chakara's aggregate: targetSpeed = MIN speed
    // among damaged enemies). Always derivable:true.
    | 'stat-vs-target'
    // Model-completeness SP-D: COUNT subject — the number of enemies DAMAGED by THIS cast
    // (Berserker's "gains Marauder Rage II ... when hitting 3 or more enemies"; Tygr's "if it
    // damages 2 or more enemies, adds 1 charge"). DPS mode has no multi-target concept → defaults
    // to 1 (the single configured enemy), so a ≥2/≥3 gate is inert (not met) in single-target DPS
    // — the faithful behaviour (Tygr genuinely doesn't add charge against a single target). The
    // positional engine live-derives the real per-cast footprint size. Always derivable:true.
    | 'enemies-hit-this-cast'
    // COUNT subject: the total buffs THIS cast's on-cast purges actually removed, summed across
    // every victim the cast reached (Tithonus's "gains 1 extra action after it purges at least 4
    // buffs with a single skill"). Buffs moved by a steal never count. Known only once the
    // cast's purges have resolved: runPlayerTurn re-gates on-cast EXTRA-ACTION abilities carrying
    // this subject after its purge loop (ConditionContext.buffsPurgedThisCast); absent anywhere
    // else, so any other ability gated on it never passes. Always derivable:true.
    | 'buffs-purged-this-cast'
    // Model-completeness SP-D: COUNT subject — per-target DoT ENTRY count (corrosion + inferno +
    // bomb entry-array lengths, +acidicDecay once SP-E adds it). Bare (no buffName) = the sum of
    // ALL DoT entries, regardless of family (Anemone's charged "If the primary enemy has 3 or
    // more Damage over Time effects" — generic). With `buffName` set = ONE named family only
    // (Belladonna's charged "If the enemy has 3 or more Acidic Decay" — the family her passive's
    // conversion tags onto Corrosion entries; ConditionContext.enemyDotFamilyCounts). DoT-ONLY — distinct
    // from `enemy-debuff`, whose legacy count also folds in landed CONTROL/marker debuffs; this
    // subject must never be satisfied by e.g. a landed Stasis. Bare (no comparator) it reads the
    // raw count, so it can also serve as a SCALING source. Always derivable:true.
    | 'enemy-dot-count'
    // Ship-kit W8 Task 13 (Meiying): binary gate -- the enemy THIS on-enemy-destroyed reaction
    // just killed carried at least one debuff (of any kind) at the moment it died. Distinct from
    // `enemy-debuff` (which, at CAST time, reads enemyDebuffCount/enemyDebuffNames for the ONE
    // opposing victim THIS turn's cast resolves -- SP-4d: absent, not fabricated, when it resolves
    // none -- and, at REACTIVE drain time, reads a persistent per-owner store instead of any single
    // resolved victim) -- this subject is keyed to the SLAIN unit via the reactive intent's
    // eventCtx.victimId (threaded by the on-enemy-destroyed listener, mirroring victimId's use in
    // every other Wave 5/7 reactive seam), so a kill on an UNDEBUFFED enemy correctly evaluates to
    // 0 even while OTHER living enemies carry debuffs. Live-derived by the engine
    // (ConditionContext.killedEnemyHadDebuff) from the victim's own per-target debuff store at
    // drain time; defaults false (DPS mode / no victim resolved) -- inert for every OTHER
    // on-enemy-destroyed ability, which never carries this condition. Always derivable:true.
    | 'killed-enemy-had-debuff';

export interface Condition {
    subject: ConditionSubject;
    derivable: boolean;
    manualCount?: number;
    anyOf?: boolean;
    requiredEnemyType?: EnemyBaseClass;
    // For 'enemy-type': when true, the gate means the enemy is NOT `requiredEnemyType`
    // (e.g. "when this attack targets non-defenders").
    negate?: boolean;
    buffName?: string;
    /** 'below' and 'above' are strict; 'at-or-above' is the exact complement of 'below' at the
     *  same percent, for a twin pair that splits one cast on a threshold (Fenri's Doom Shot). */
    hpComparator?: 'below' | 'above' | 'at-or-above';
    hpPercent?: number;
    // For 'hp-threshold': whose HP the threshold applies to. Defaults to 'enemy' (offensive
    // scaling). 'target' = the heal target's live HP%. Until #415 this was threaded in healing
    // mode only and defaulted to 100 everywhere else, making it DPS-inert; DPS runs now anchor a
    // heal target too, so it reads real HP in every mode. Still defaults to 100 when no target
    // resolves.
    hpSubject?: 'self' | 'enemy' | 'target';
    // Threshold gating for count subjects (buff/debuff/adjacency/destroyed counts).
    // When set, the condition is "met" only when the derived/manual count satisfies
    // the comparator against `countThreshold` (e.g. enemy has ≥3 debuffs, self has 0
    // debuffs). Absent → the default presence rule (count > 0) applies. This gates
    // (conditionsMet) only; per-count scaling (scaledBonus) always uses the raw count.
    countComparator?: 'gte' | 'lte' | 'eq';
    countThreshold?: number;
    /** For 'every-n-turns': the modulo period (e.g. 2 = every other turn). */
    period?: number;
    /** For 'every-n-turns': the residue to match, in [0, period-1] (default 0). E.g.
     *  period 3 + offset 1 → turns 1, 4, 7, …. Out-of-range values never match. */
    offset?: number;
    /** For 'stat-vs-target': which stat to compare (owner vs target). */
    compareStat?: 'crit-power' | 'speed' | 'hp';
    /** For 'stat-vs-target': direction of the OWNER-vs-target comparison.
     *  'gt' = owner's stat strictly greater; 'lt' = owner's stat strictly less. */
    statComparator?: 'gt' | 'lt';
}

/** Gate for a victim-side incoming-effect ability (D-PR3). Evaluated against an
 *  IncomingHitContext at the victim apply site — NOT a ConditionSubject (those are
 *  attacker-turn standing facts; these are per-incoming-hit facts). */
export type IncomingCondition =
    | 'self-stealth' // Voidshade (reduction), Shadowguard (block); Wusheng (epic PR12)
    | 'self-stasis-or-disable' // Nebula Nullifier: the victim carries Stasis OR Disable
    | 'incoming-crit' // Hardened set, Iridium
    | 'incoming-crit-by-stealthed' // Hyperion Gaze
    | 'nth-hit-2plus' // Ironclad (block)
    | 'dot-inferno-corrosion' // Vortex Veil
    | 'dot-corrosion' // this hit is a Corrosion tick (Acidic Decay included)
    // Epic PR12 (C): the ATTACKER carries a live Corrosion/Inferno DoT stack (Anemone —
    // "takes 25% less direct damage from enemies debuffed with a Damage over Time effect").
    // Distinct from `dot-inferno-corrosion` (a fact about THIS hit being a DoT tick); this is a
    // fact about the ATTACKER's own status, checked on an ordinary direct hit.
    | 'attacker-has-dot'
    // The VICTIM currently carries its own "Barrier Recharging" self-status (Panon — "gains 20%
    // damage reduction from all sources when affected by Barrier Recharging").
    // A literal named-status check, mirroring the self-stealth precedent.
    | 'self-barrier-recharging'
    // The VICTIM currently holds an active shield pool (Malvex — "When this Unit has an active
    // shield, it gains 10% damage reduction"). Context-driven, not side-gated — evaluated per-hit
    // against the victim's live shieldPool.
    | 'self-shielded'
    // Unconditional — used with `hpScaling` (Tormenter's HP-proportional reduction, which
    // carries no trigger/status gate, only continuous HP scaling).
    | 'always'
    // SP-E: Orel — the transform fires only when the ATTACKER of this hit currently carries
    // Taunt (self-buff) or Provoke (debuff placed on it by someone else). Distinct from
    // 'attacker-has-dot' (a DoT-status fact) — this checks control-status membership.
    | 'attacker-taunted-or-provoke'
    // Meatshield refit-active passive — the transform fires only when THIS hit is a chunk
    // redirected onto the unit through Protection (cause.isProtectionTransfer). Distinct from
    // every other arm (which are attacker/victim status facts) — this is a fact about how the
    // hit arrived. Evaluated ONLY by the engine's transform-incoming-to-dot block.
    | 'self-protection-redirect';

/** Per-incoming-hit context assembled by the engine at each victim apply site. */
export interface IncomingHitContext {
    didCrit: boolean;
    attackerStealthed: boolean;
    victimStealthed: boolean;
    /** The victim is turn-blocked: it carries Stasis OR Disable. */
    victimTurnBlocked: boolean;
    /** 1-based direct-damage intake index for this victim this round (Ironclad). */
    hitIndexThisRound: number;
    /** Set only on the DoT-tick path (Vortex Veil). SP-E: widened to DoTType (was
     *  'inferno' | 'corrosion') so a generic-DoT tick can flow through the same reduction path;
     *  the 'dot-inferno-corrosion' condition still matches only inferno/corrosion (correctly
     *  false for 'generic'/'bomb'). */
    dotType?: DoTType;
    /** Epic PR12 (C): true when the ATTACKER of this hit carries a live Corrosion or Inferno
     *  stack (Anemone). Live-derived by the engine; defaults false everywhere no such ability
     *  is present → byte-identical. */
    attackerHasDot: boolean;
    /** Epic PR12 (C): true when the VICTIM currently carries its own "Barrier Recharging"
     *  self-status (Panon). Live-derived by the engine; defaults false. */
    victimHasBarrierRecharging: boolean;
    /** Victim currently holds an active shield pool (shieldPool > 0) — gates self-shielded. */
    victimHasShield: boolean;
    /** Orel: the ATTACKER currently carries Taunt (self-buff) or Provoke (debuff).
     *  Live-derived by the engine off the real attacker id where one exists (the block-step ctx,
     *  the positional per-hit reduction ctx, the aggregate enemy-path ctx); defaults false at
     *  sites with no single real attacker (reflect ping-back, DoT-tick reduction) — inert unless
     *  an ability's config carries `condition:'attacker-taunted-or-provoke'`. */
    attackerTauntedOrProvoked: boolean;
    /** The VICTIM's own live HP% (0..100) at hit time, for HP-proportional
     *  incoming-reduction scaling (Tormenter's `hpScaling`). Live-derived by the engine;
     *  defaults 100 (full HP) where unused/inapplicable — inert unless an ability's config
     *  carries `hpScaling`. */
    selfHpPct: number;
    /** The victim's other living units on its own side at hit time. Read only by a
     *  `perLivingAlly` reduction; absent → 0. */
    victimLivingAllies?: number;
    /** Meatshield: true when THIS hit is a chunk redirected onto the victim via Protection
     *  (engine sets it from `cause.isProtectionTransfer` at the transform block). Absent →
     *  false in conditionMet. */
    viaProtectionRedirect?: boolean;
    /** True for a detonation: a Bomb or Echoing Burst burst, or a detonate-DoT burst. Only
     *  `scope: 'detonation'` reductions apply to it. Absent → a direct hit or a DoT tick. */
    detonation?: boolean;
    /** True when the detonation is a Bomb (burst or splash). Only a `bombOnly` reduction needs it. */
    bombDetonation?: boolean;
}

/**
 * Attacker-side condition for an in-flight outgoing-amplification proc, evaluated against the
 * OutgoingHitContext at the attacker's per-hit seam — NOT a ConditionSubject (those gate the
 * buff/modifier fold). Mirrors IncomingCondition on the victim side (D-PR3).
 */
export type OutgoingCondition = 'amplify-on-crit' | 'amplify-vs-higher-attack';

/**
 * Condition for a heal-cast amplification, evaluated against the HealAmpContext at the cast-heal
 * seam (per recipient) — NOT a global ConditionSubject. Mirrors OutgoingCondition (D-PR4).
 */
export type HealAmpCondition = 'target-hp-below-self' | 'target-below-25';

export interface HealAmpContext {
    /** The heal recipient's HP% at cast time. */
    targetHpPct: number;
    /** The caster's HP% at cast time. */
    selfHpPct: number;
}

export interface OutgoingHitContext {
    /** Did this individual hit critically strike? (Menace.) */
    didCrit: boolean;
    /** Is the target's live effective attack higher than the attacker's? (Giant Slayer.) */
    targetHigherAttack: boolean;
}

/** Source of a reactive event-count scaling multiplier (ship-kit W3). Distinct from the
 *  live-state Condition counts an additive `conditionIndex` scaling reads: the count comes
 *  from the triggering reactive event's eventCtx, not from a drain-time ConditionContext.
 *  - 'repaired-enemy-count' → eventCtx.repairedEnemyIds.length (Sansi's "5% for every enemy
 *    repaired").
 *  - 'spread-affected-count' → eventCtx.spreadAffectedIds.length (Hemlock's "5% per enemy
 *    affected" — the number of adjacent allies a Corrosion spread landed Corrosion I on).
 *    Reuses the exact same primitive as 'repaired-enemy-count'.
 *  - 'purged-buff-count' → eventCtx.purgedBuffCount (Sefuba's catalogue "repairs 8% of its max HP
 *    for each buff removed") — the number of buffs the TRIGGERING purge removed
 *    (purge-performed.count), stamped by the on-enemy-purged listener.
 *  - 'other-living-ally-count' → the owner's living same-side allies, the owner excluded, counted
 *    when the heal resolves (Eelun Naphula's "repairs 12% of its Max HP for each other living
 *    ally" at round start). Not an event field: read from the drain context. */
export type ReactiveScalingCountSource =
    | 'repaired-enemy-count'
    | 'spread-affected-count'
    | 'purged-buff-count'
    | 'other-living-ally-count';

export interface ScalingRule {
    /** Index into Ability.conditions of the live-state count Condition (additive PR6b / damage
     *  scaling: base + perUnit×count). OMITTED for reactive event-count scaling (`countSource`),
     *  where the count comes from the triggering event rather than a Condition. */
    conditionIndex?: number;
    perUnit: number;
    cap?: number;
    /** ship-kit W3: reactive event-count MULTIPLICATIVE scaling. When set, the reactive
     *  heal/shield executor computes the effective % as `perUnit × count`, where `count` is
     *  drawn from the triggering event (see ReactiveScalingCountSource) — NOT the additive
     *  base + perUnit×count form the conditionIndex path uses. `conditionIndex` is unused when
     *  this is present (there is no live-state Condition to reference). */
    countSource?: ReactiveScalingCountSource;
}

// NOTE: spelling mirrors the existing codebase intentionally — ModifierChannel /
// additional-damage.stat use American 'defense' (like SecondaryDamageStat), while
// ParsedBuffEffects use British 'defence'. Phase 2's applyAbility must map both
// to the same underlying defence stat.
export type ModifierChannel =
    | 'attack'
    | 'defense'
    | 'defensePenetration'
    | 'hp'
    | 'crit'
    | 'critDamage'
    | 'outgoingDamage'
    // Outgoing direct damage from an implant whose condition is re-read live when a hit is thrown
    // outside the turn loop (R203, Arcane Siege's shield gate). It ADDS into the same Out. Damage
    // sum as every outgoing-damage buff, Menace and Giant Slayer; only the squad-leader outgoing
    // bonus multiplies on its own. Evidence: owner ruling 2026-11-15, from the Eelun Naphula
    // replay, where Liberator's (epic) and Los's (rare) hits under Out. Damage Up III fit only
    // the additive sum (`bountyBossReplay.integration.test.ts`). The channel name predates the
    // ruling and is kept because saved ability configs carry it.
    | 'outgoingDamageSeparate'
    | 'dotDamage'
    | 'detonationDamage'
    | 'bombSplashDamage'
    | 'outgoingHeal'
    | 'incomingDamage';

export type AbilityConfig =
    | {
          type: 'damage';
          multiplier: number;
          hits?: number;
          noCrit?: boolean;
          /** The step of an `on-enemy-dot-stacks-crossed` trigger: the hit fires once for every
           *  multiple of this many DoT stacks inflicted on an enemy (Snakeroot: 4 at refit 2+,
           *  7 at refit 0). */
          everyDotStacks?: number;
          /** Vindicator on-resist: when set, the REACTIVE damage executor computes the
           *  pre-mitigation raw from the owner's effective max HP × hpBasisPct (percent) instead
           *  of attack × multiplier. Reactive-damage path only (applyReactiveDamage); the on-cast
           *  damage path ignores it. */
          hpBasisPct?: number;
          /** Ship-kit W8 (Xcellence on-resist): sibling of hpBasisPct — when set, the REACTIVE
           *  damage executor computes the pre-mitigation raw from the owner's CURRENT SHIELD ×
           *  shieldBasisPct (percent) instead of attack × multiplier. Reactive-damage path only
           *  (applyReactiveDamage); the on-cast damage path ignores it. Mutually exclusive with
           *  hpBasisPct in practice (no corpus row sets both), but hpBasisPct wins if both were
           *  ever set (matches the executor's precedence order). */
          shieldBasisPct?: number;
          /** SP-F F4 (Wusheng): the charged skill "deals 220% damage WITH affinity advantage".
           *  When set, this cast (and its paired 'apply' debuff landing) is forced to affinity
           *  ADVANTAGE regardless of the real attacker/target matchup — damageMod +25, critCap
           *  100, critPenalty 0, no debuff-landing disadvantage. Read at the three affinity seams
           *  in playerTurn.ts. Absent → the real computed matchup (byte-identical default). */
          forceAffinityAdvantage?: boolean;
          /** Ship-kit W5 (Demolisher bomb-splash): this damage bypasses the target's Defense
           *  mitigation term. Consumed by the REACTIVE damage executor (applyReactiveDamage,
           *  Task C3); the on-cast damage path ignores it. Absent → normal mitigation. */
          ignoresDefense?: boolean;
          /** Ship-kit W6 (Lodolite/Rhodium/Selenite): this attack can target Stealthed enemies.
           *  Single source for the bypass; battleSimulator derives ParsedTarget.ignoresStealth
           *  (active vs charged slot) from this and the positional resolver skips the stealth
           *  filter. Absent → normal stealth filtering. */
          ignoresStealth?: boolean;
          /** "ignores all targeting changing effects": this attack's target choice ignores Taunt.
           *  Set together with `ignoresProvoke`, `ignoresStealth` and `ignoresConcentrateFire`. */
          ignoresTaunt?: boolean;
          /** See `ignoresTaunt`: this attack's target choice ignores Provoke. */
          ignoresProvoke?: boolean;
          /** See `ignoresTaunt`: this attack's target choice ignores Concentrate Fire. */
          ignoresConcentrateFire?: boolean;
          /** "it destroys itself" (Torpedo): after the hit resolves, the owner destroys itself
           *  (`SELF_DESTRUCT_MAX_HP_MULTIPLE`, engine.ts), even when the hit found no victim.
           *  Reactive damage executor only. */
          selfDestruct?: boolean;
      }
    | {
          type: 'counter';
          /** raw percentage of the OWNER's effective attack, e.g. 30/70/100/200. */
          multiplier: number;
          hits?: number;
          /** Stalwart: fire only on a primary-target hit — never a splash/covered AoE victim,
           *  and at most once per incoming sub-attack's chain. Gated on `attacked.isPrimaryTarget`. */
          requirePrimaryTarget?: boolean;
          /** Nyxen (PR2): fire only when the hit reduced the shield pool. Plumbed in PR2. */
          requireShieldHit?: boolean;
          /** Multi-hit epic residual R4: marks several abilities as ONE retaliation mechanic for
           *  the executor's dedupe guard, which is otherwise keyed on the ability id. Centurion's
           *  single passive clause is synthesized into a self `on-attacked` PLUS an adjacent-ally
           *  `on-ally-attacked` ability; an AoE covering the owner and an adjacent ally wakes both
           *  in ONE sub-attack, and without a shared key that is two retaliations for one incoming
           *  attack. Absent → the ability dedupes on its own id, so two genuinely independent
           *  counters on one ship still fire independently. */
          counterGroupId?: string;
      }
    | { type: 'additional-damage'; stat: 'hp' | 'defense' | 'shield' | 'security'; pct: number }
    | {
          /** PR9: a STANDALONE "removes X% of the enemy Shield" clause carried on its own
           *  merit, NOT gated on a purge landing (APEX/Laika/Malvex — "the other 3 corpus rows
           *  carry no purge language at all", per detectPurgeStripsShield's comment). Distinct
           *  from the 'purge'-type stripsShield flag (Lodolite's I6 clause, "when this Unit
           *  Purges a buff from an enemy, it removes 100% of the enemy's shield") — that stays
           *  gated on the purge landing; this fires unconditionally on-cast. Shares the same
           *  percentage-of-CURRENT-pool strip semantics (stripShieldPct helper in playerTurn.ts).
           *  Team-symmetric: applies identically to a player or enemy caster's target. */
          type: 'shield-strip';
          pct: number;
      }
    | {
          type: 'modifier';
          channel: ModifierChannel;
          value: number;
          isMultiplicative: boolean;
          /** A `dotDamage` modifier that names one DoT family ("additional Inferno damage",
           *  Wildfire) boosts only that family's ticks. Absent → every DoT type. */
          dotType?: 'corrosion' | 'inferno';
      }
    | {
          type: 'buff';
          buffName: string;
          parsedEffects: ParsedBuffEffects;
          stacks: number;
          isStackable: boolean;
          maxStacks?: number;
          stackTrigger?: StackTrigger;
          /** Lionheart: a redirected hit clears the WHOLE Protection pool (distinct from a normal
           *  per-hit consume). Absent → no clear-on-redirect behavior. */
          clearAllOnRedirect?: boolean;
          duration?: number | 'recurring';
          /** "for N hit(s)" (Malvex / Panon / Quixilver / Sansi Barrier). Threaded onto the
           *  registered timed status as `hits`; a config carrying it is never classified as an
           *  aura, and with no turn duration it is applied with duration Infinity so only the
           *  hit count expires it. Absent → unchanged. */
          hits?: number;
          /** "Once per battle" reactive buff grant (Tycho/Shelter/Los on-hp-threshold-crossed
           *  crossing grants): the executor fires AT MOST ONCE per combat, tracked by a
           *  combat-lifetime Set keyed `${ownerId}:${abilityId}` in IntentExecContext.
           *  Absent → unbounded (fires on every qualifying trigger). */
          oncePerCombat?: boolean;
          /** D-PR16: extra buffs granted ALONGSIDE the primary in the SAME application (one proc
           *  roll → all of them). Each carries its own resolved effects + duration. Absent → the
           *  single-buff path is unchanged. */
          additionalBuffs?: Array<{
              buffName: string;
              parsedEffects: ParsedBuffEffects;
              stacks: number;
              isStackable: boolean;
              maxStacks?: number;
              clearAllOnRedirect?: boolean;
              duration: number;
          }>;
      }
    | {
          type: 'debuff';
          buffName: string;
          parsedEffects: ParsedBuffEffects;
          stacks: number;
          isStackable: boolean;
          maxStacks?: number;
          stackTrigger?: StackTrigger;
          clearAllOnRedirect?: boolean;
          application: 'inflict' | 'apply';
          duration?: number | 'recurring';
          /** "At the start of combat, this Unit applies X to all enemies": fires once, on the
           *  `start-of-round` trigger, in the start-of-combat drain before round 1. */
          oncePerCombat?: boolean;
      }
    | {
          type: 'dot';
          dotType: DoTType;
          tier: number;
          stacks: number;
          duration: number;
          /** Named DoT family riding `dotType` (White Phosphorus on `'inferno'`), stamped on the
           *  applied stack with `unremovable`. */
          family?: string;
          unremovable?: boolean;
          /** The landing verb the DoT's source text states — the Burner gear set's "Applies
           *  Inferno 1" sets `'apply'`; absent → an inflict. It decides two things, exactly as a
           *  debuff's `application` does: how a REACTIVE DoT lands (`'apply'` = the affinity check
           *  only, no hacking-vs-security roll — the reactive executor's
           *  `landsTimedEnemyApplication` call in triggers.ts), and which debuff-inflicted-family
           *  reactions see it (stamped on `dot-applied`; `passesApplicationFilter`). The parser
           *  never sets it on a ship DoT and the cast-path DoT landing does not read it —
           *  debuffApplicationFilterTripwire.test.ts's ship-DoT census fails on an apply-worded
           *  ship DoT clause. */
          application?: 'inflict' | 'apply';
      }
    // SP-F F3 (Lingshe charged skill): shrinks every living enemy's PendingBomb.countdown by
    // `turns`; any bomb reaching <= 0 detonates immediately, crediting the bomb's ORIGINAL
    // applier (bomb.sourceId), not this ability's caster. Always hacking-gated at the runtime
    // call site (`landsTimedEnemyApplicationLive('inflict')`) — no `application` field needed
    // here since there is only one landing behavior for this ability (unlike 'debuff', which
    // supports both 'inflict' and 'apply').
    | { type: 'bomb-countdown-reduce'; turns: number }
    // `scope`: 'active'/undefined extends ALL standing Corrosion, Inferno and generic DoT entries
    // (Provider's "all damage over time debuffs are extended"; default + back-compat for stored
    // configs). 'inflicted' extends ONLY the ones this cast just applied (Valerian's "the newly
    // inflicted Corrosion by 1 turn"). A Bomb or Echoing Burst is not a damage-over-time effect
    // and is never extended here (`dotEntriesOf` in combat/state.ts — owner ruling R112).
    // `dotType` narrows the extension to the one DoT family the text names (Valerian/Wisteria:
    // 'corrosion'); absent → every DoT entry in scope.
    | {
          type: 'extend-dot';
          turns: number;
          chanceFromCritPower?: boolean;
          scope?: 'active' | 'inflicted';
          dotType?: DoTType;
      }
    // Generic extend-status (Ripper/Lev) — extends every eligible timed
    // buff ('buff') or debuff ('debuff') on the StatusEngine selfMaps/enemyMaps store by
    // `turns` (statusEngine.ts extendAllBuffsDuration/extendAllDebuffsDuration). A 'debuff'
    // extension also extends the victim's DoTs, Bombs and Echoing Burst accumulators
    // (`extendDebuffEntries` in combat/state.ts) — owner ruling R109.
    | {
          type: 'extend-status';
          statusKind: 'buff' | 'debuff';
          turns: number;
          /** #363 (Fuying): restrict the extension to statuses with this exact name
           *  ("extends Stealth by 1 turn"). Absent → extend EVERY eligible timed status of
           *  `statusKind`, which is what Ripper/Lev do. On a 'debuff' extension the name also
           *  picks which DoT, Bomb and Echoing Burst entries grow (`debuffEntriesNamed`). */
          buffName?: string;
          /** Asphyxiator: 'inflicted' extends ONLY the statuses THIS cast just applied
           *  ("the newly inflicted debuff is extended by 1 turn") — a status already standing
           *  from an earlier round is left alone. Absent → extend every eligible standing
           *  status, which is what Ripper/Lev do. Same axis as `extend-dot`'s `scope`,
           *  and an inflicted-scope debuff extension covers the cast's DoT, Bomb and Echoing
           *  Burst applications too: the game counts each as one of the debuffs it inflicted. */
          scope?: 'active' | 'inflicted';
      }
    | { type: 'detonate-dot'; dotType: DoTType; powerPct: number }
    // Echoing Burst-style debuff: gathers the direct damage dealt to the enemy while
    // active (`turns`), then detonates for `pct`% of the accumulated total on expiry.
    | { type: 'accumulate-detonate'; turns: number; pct: number }
    /** Charge-skill charges moved by this ability. A number is the count added (self/ally
     *  targets) or subtracted (enemy targets). `'all'` is EMPTY-THE-POOL and is only meaningful
     *  on an ENEMY target ("removes all charges from the enemy charged skill", Zenith): it sets
     *  the victim's charges to 0 outright rather than subtracting a count. An `'all'` on a
     *  self/ally (GAIN) target has no meaning — a gain has no pool to empty — and every summing
     *  consumer drops it rather than guessing a count. `'all'` never bypasses the ability's own
     *  gates: conditions, the landing/affinity charge-manip gate and chargeLossImmune all still
     *  decide whether the removal runs at all. */
    | { type: 'charge'; amount: number | 'all' }
    /** Prophet (#591): "gains N% more shield penetration" each qualifying reactive fire — a
     *  PERMANENT, STACKING per-fight bonus: not a status, never cleansable/purgeable, no cap of
     *  its own — the existing 100% total-pen clamp in shieldAbsorb.ts is the only ceiling.
     *  Consumed by the reactive executor (triggers.ts), which adds `pct` to the owner's
     *  live bonus via IntentExecContext.addShieldPenBonus; engine.ts's `attackerShieldPenOf` is
     *  the sole read site that folds it onto the static base. `stat` is a union, matching
     *  `additional-damage`'s shape, so a further stat-gain clause can reuse this config rather
     *  than inventing a sibling.
     *
     *  `'nextCritPower'` (Synaptic Resonance, R153) is NOT permanent: it arms `pct` additive
     *  crit-power points that the owner's NEXT crit spends and clears. Arming again before a crit
     *  refreshes the pending bonus to `pct`; it does not stack. Consumed through
     *  IntentExecContext.armNextCritPower; engine.ts's positional apply is the read site. */
    | { type: 'stat-gain'; stat: 'shieldPenetration' | 'nextCritPower'; pct: number }
    // A full extra turn: the engine re-inserts the recipient (the granting actor unless
    // `recipients` says otherwise) into the round's remaining turn queue at its speed position
    // (game-verified 2026-06-06).
    | {
          type: 'extra-action';
          oncePerRound: boolean;
          endOfRound?: boolean;
          /** A CHAINABLE grant: the extra turn it grants can satisfy its own condition again, and
           *  the game lets that repeat without limit (Tithonus's "gains 1 extra action after it
           *  purges at least 4 buffs with a single skill"). The engine bounds it with
           *  MAX_CHAINED_EXTRA_ACTIONS_PER_ROUND instead of the MAX_EXTRA_TURNS_PER_ROUND
           *  tripwire. */
          chains?: boolean;
          /** Who takes the granted turn. Absent or `'self'`: the granting ship.
           *  `'other-allies'` ("gives one extra end of round action to all other allies", Eelun):
           *  every living same-side ship except the granter, one turn each. */
          recipients?: 'self' | 'other-allies';
      }
    /** "summons two torpedoes in the top row" (Abyssal Fenri's charged). The combat roster is
     *  fixed for the run, so a summon does not add units: it re-arms every DEAD actor on the
     *  caster's own side that is the bounty add `addId` (`BOUNTY_ADDS`), in its own cell, after
     *  the cast resolves (engine.ts `rearmDeadAdds`). A living one is left alone. */
    | { type: 'summon'; addId: string }
    /** "all dead allies are restored" (Abyssal General Colosso). At the round tail, after the
     *  end-of-round effects and the round-scoped status expiry, every DEAD ally of the owner is
     *  re-armed exactly as a summon re-arms it (engine.ts `reArm`). `requiresChargedCast` gates
     *  it on the owner having cast its charged skill that round. The engine reads it directly;
     *  it is never queued as an intent. */
    | { type: 'restore-allies'; requiresChargedCast: boolean }
    /** "revives Beleth" (Abyssal Eelun's charged): re-arms the dead actor on the caster's own side
     *  that is the bounty add `addId` (`BOUNTY_ADDS`), at the START of the cast, so the cast's own
     *  shields and extra actions reach it (engine.ts `rearmActor`). A living one is left alone. */
    | { type: 'revive-ally'; addId: string }
    | {
          type: 'heal' | 'shield';
          pct: number;
          /** Stat the amount scales from: caster max HP / attack / defence, the
           *  RECIPIENT's max HP ('target-hp' — "of their Max HP"), or a damage-leech
           *  basis: 'damage-dealt' (X% of damage this actor deals — cast rider on
           *  active/charged slots, standing leech on the passive slot) /
           *  'damage-taken' (X% of an enemy attack's damage on this actor; passive
           *  slot, procs only while the actor is the heal target) / 'overheal'
           *  (X% of an over-repair's CLIPPED EXCESS — heal raw minus the HP actually
           *  consumed — on the over-repaired ally; reactive shield on
           *  on-own-repair-to-ally; Abundant Renewal). */
          basis:
              | 'hp'
              | 'attack'
              | 'defense'
              | 'target-hp'
              | 'damage-dealt'
              | 'damage-taken'
              | 'overheal';
          /** Pallas/Tithonus: "repair cannot critically hit". Shields never crit regardless. */
          noCrit?: boolean;
          /** Passive-slot 'damage-dealt' only: which credited damage procs the leech.
           *  'all' (default — direct + DoT ticks + detonations, user decision 2026-06-07)
           *  or 'detonation' (Valkyrie: Echoing Burst explosions only). */
          leechScope?: 'all' | 'detonation';
          /** 'damage-taken' only (Quixilver "when taking HP damage and still having
           *  Shield"): proc only when the attack started with shield > 0 AND dealt HP
           *  damage (punched through the pool). Absent → unconditional (Malvex). */
          requiresHpDamage?: boolean;
          /** 'damage-taken' only (Malvex "When directly damaged as a primary target"): proc only
           *  on a cast hit where this actor is the attack's PRIMARY target, never on a covered hit
           *  of an area pattern. Absent → any hit. */
          requirePrimaryTarget?: boolean;
          /** "Once per battle" reactive repair (Yazid's on-cheat-death-activated 60%
           *  repair): the executor fires its consumption AT MOST ONCE per combat, tracked
           *  by a combat-lifetime Set keyed `${ownerId}:${abilityId}` in IntentExecContext.
           *  Absent → unbounded (fires on every qualifying trigger). */
          oncePerCombat?: boolean;
      }
    | {
          type: 'cleanse' | 'purge';
          count: number | 'all';
          /** E4/#363: cleanse+purge count scales with a caster stat — total = count ×
           *  floor(effectiveStat / per). Only `critDamage` (crit power) today: Amartya
           *  ("purges 1 buff … for every 50% crit power") and Fuying ("cleanses 1 debuff for
           *  every 50% crit power"). Absent → static `count`. Never applies to count 'all'. */
          countScaling?: { stat: 'critDamage'; per: number };
          /** Reactive Ward: debuffs to cleanse when the triggering hit was a crit (else `count`).
           *  Read from intent.eventCtx.didCrit by the reactive cleanse executor. cleanse-only. */
          critCount?: number;
          /** 'remove' (default) deletes whole debuffs (cleanse); 'reduce-duration' shaves
           *  `durationTurns` off one random debuff (Warpstrike), or off every debuff with
           *  `count: 'all'` (Heliodor, Pestilence). cleanse-only. */
          mode?: 'remove' | 'reduce-duration';
          /** cleanse-only, with `count: 'all'` ("cleanses all but 5 debuffs"): removes the newest
           *  removable debuffs until the holder carries at most this many, counting debuffs that
           *  cannot be removed. Absent → remove `count`. */
          keep?: number;
          /** Turns to reduce in 'reduce-duration' mode (default 1). cleanse-only. */
          durationTurns?: number;
          /** Epic PR5 finding 3: a TYPED cleanse restricts removal to one debuff category
           *  rather than any debuff. Nyxen: "Cleanses 2 bombs" (bomb) / "Cleanses 2 damage
           *  over time debuffs" (dot). Absent → untyped (removes any debuffs, unchanged).
           *  Consumed by `cleanseDebuffs` (combat/triggers.ts). cleanse-only; purge never sets
           *  this. */
          debuffType?: 'bomb' | 'dot';
          /** I6: when this unit lands a purge (this ability), it also removes 100% of the
           *  purged victim's shield (Lodolite legendary refit: "When this Unit Purges a buff
           *  from an enemy, it removes 100% of the enemy's shield"). Set on EVERY 'purge'-type
           *  config buildShipAbilities emits for a ship whose skill text carries that clause
           *  (parseable via detectPurgeStripsShield) — gated on the parsed ability, never a
           *  hardcoded ship name. purge-only; cleanse never sets this. Consumed at the
           *  purge-performed apply site in playerTurn.ts, same victim id, right after the purge
           *  resolves. Absent → byte-identical (no ship besides Lodolite carries it today). */
          stripsShield?: boolean;
      }
    // PR10: buff steal — moves `count` of the target's newest stealable buffs to the caster,
    // remaining duration intact (statusEngine.steal, keyed off the ability's `target` like purge:
    // 'enemy' in every corpus case — "the primary target"). Does NOT check the Buff Protection
    // holder-guard (purge-only per buffProtectionBuffs.ts); DOES skip UNREMOVABLE_STATUSES/
    // 'permanent' entries, same as purge.
    | {
          type: 'buff-steal';
          count: number;
          /** Tithonus: also grant the stolen buff(s) to every living adjacent ally of the caster
           *  (same application, same remaining duration — NOT a fan-out split). Absent → caster
           *  only (Pallas/Thresh). */
          grantAdjacentAllies?: boolean;
          /** Meatshield's charged clause: "If this Unit has less than 3 stacks of Protection, it
           *  steals Protection until this Unit has 3 stacks of Protection."
           *
           *  A TOP-UP steal, and the pair is all-or-nothing — both fields together or neither.
           *  `buffName` restricts the theft to that one status; `upToStacks` is the THRESHOLD the
           *  caster is topping itself up to, NOT a count: the number actually moved is
           *  `upToStacks − (stacks the caster already holds)`, bounded by what the source has, so
           *  a caster already at the threshold steals nothing and the clause is a no-op. `count`
           *  is ignored on this shape (the deficit replaces it).
           *
           *  Owner ruling 2026-09-03: the transfer is stack-by-stack and the SOURCE KEEPS THE
           *  REST — a caster at 1 stack topping up against a Lionheart holding 10 takes exactly 2
           *  and leaves 8. Only a status in `STACK_STEALABLE_STATUSES` can be moved this way. */
          buffName?: string;
          upToStacks?: number;
      }
    | {
          type: 'control';
          effect: ControlEffect;
      }
    // Overload lifecycle: "upon destroying an enemy, removes Overload". Removes a named self-buff
    // family from ALL of the owner's self stores. target:'self'; trigger carries the reactive
    // moment.
    | { type: 'remove-self-buff'; buffName: string; scope: 'all' }
    // target:'enemy', trigger:'on-cast'. The engine removes `buffName` from each primary target the
    // cast struck, after the hit (`PlayerTurnResult.primaryStatusRemovals`).
    | { type: 'remove-target-status'; buffName: string }
    // D-PR3 victim-side incoming-damage reduction (folded at the crit-aware computation sites).
    | {
          type: 'incoming-reduction';
          /** Which incoming damage the reduction applies to: a direct hit, a DoT tick, or a
           *  detonation (a Bomb or Echoing Burst detonation, or a detonate-DoT burst). */
          scope: 'direct' | 'dot' | 'detonation';
          /** A `'detonation'` entry that applies to Bomb detonations only, not to Echoing Burst or
           *  detonate-DoT bursts (Abyssal Fenri: "from damage over time effects and Bombs"). */
          bombOnly?: true;
          condition: IncomingCondition;
          /** Positive magnitude (percentage points); folded as a reduction into the incoming channel.
           *  IGNORED when `hpScaling` is set (Tormenter) — the effective reduction is computed
           *  from `hpScaling` instead. */
          pct: number;
          /** Marks a crit-damage-reduction source, for display and parsing only. Composition
           *  ignores it (`incomingReductionPartsForHit` buckets by source category), and the crit
           *  gate itself is enforced by condition='incoming-crit*'. */
          critFamily: boolean;
          /** HP-proportional reduction (Tormenter — "gains up to 30% damage
           *  reduction as its health decreases"; Valentine — "… as its HP decreases, with the
           *  maximum effect at 40% HP remaining"). When set, the effective pct is
           *  `min(cap, perUnit * (100 - victim's live HP%))` — mirrors the Revenge gear set's
           *  self-hp-missing-pct formula. perUnit = cap/100 reaches the cap at 0 HP; cap/60
           *  reaches it at 40% HP.
           *  Requires `condition: 'always'`. Absent → flat `pct` (unchanged for every ability
           *  without it). */
          hpScaling?: { perUnit: number; cap: number };
          /** The reduction is `pct` for each OTHER living unit on the victim's side (Abyssal Mamma:
           *  "reduced by 30% for each alive ally"). Composes as its own factor
           *  (`IncomingReductionParts.livingAllyFactor`), outside the non-defence cap. */
          perLivingAlly?: true;
      }
    // SP-E: Voron/Orel "transforms the [incoming direct] damage into a DoT lasting N turns".
    // Reactive self-ability (trigger:'on-attacked', target:'self'). At the apply site the direct
    // hit is REPLACED by a generic self-DoT of perTickAmount = D/turns. `condition` gates the
    // transform per-hit (Voron:'always', Orel:'attacker-taunted-or-provoke').
    | { type: 'transform-incoming-to-dot'; turns: number; condition: IncomingCondition }
    // D-PR3 victim-side proc block (rolled at the applyVictimDamage funnel, byDirectDamage only).
    | {
          type: 'incoming-block';
          condition: IncomingCondition;
          /** 0..1 — reuses D-PR1 procChance semantics (deterministic rate-gate). */
          procChance: number;
          /** 0..1 fraction of the hit blocked (1.0 = full block). */
          blockPct: number;
          oncePerRound: boolean;
      }
    | {
          /** Lifeline: a PRE-hit threshold shield. When a pure direct hit would cross the
           *  carrier's HP below `hpThresholdPct`% of max HP, grant `flatAmount` + `attackPct`%
           *  of the carrier's own effective attack to the shield pool (capped at max HP) BEFORE
           *  the hit's absorb step — so the rest of the same hit drains shield→HP per the H1 pen
           *  rules (the unit can still die). Victim-side / self-scoped; consumed in
           *  applyVictimDamage, NOT via the reactive executor. Once per battle. */
          type: 'incoming-shield-grant';
          hpThresholdPct: number;
          flatAmount: number;
          attackPct: number;
          oncePerCombat: boolean;
      }
    // D-PR4 attacker-side outgoing-damage amplification (folded at the per-hit seam before victim apply).
    | {
          type: 'outgoing-amplification';
          /** Eligibility condition evaluated per hit. */
          condition: OutgoingCondition;
          /** Amplification added to this hit when the proc fires, in percentage points (e.g. 50). */
          ampPct: number;
          /** Per-(owner,ability) proc chance in (0,1). Rolled per eligible hit. */
          procChance: number;
      }
    // D-PR5 caster-side heal amplification (folded at the cast-heal seam per recipient).
    | {
          type: 'heal-amplification';
          condition: HealAmpCondition;
          /** Amplification added to the cast repair when it fires, in percentage points. */
          ampPct: number;
          /** Proc chance in (0,1); ABSENT = deterministic (always fires when gated). */
          procChance?: number;
      }
    // Recipient-side incoming heal amplification (Exuberance; Madax's adjacent-supporter clause).
    | {
          type: 'incoming-heal-amplification';
          /** Amplification added to a repair RECEIVED when it fires, in percentage points. */
          ampPct: number;
          /** Proc chance in (0,1). Rolled once per repair received. ABSENT = deterministic. */
          procChance?: number;
          /** The amplification applies only while a living ally of this role category stands
           *  on a board cell adjacent to the recipient, read when the repair lands. ABSENT =
           *  ungated. */
          requiresAdjacentRole?: ShipRoleCategory;
      }
    // Reflect gear set (thorns): reflect `pct`% of each direct hit back to the attacker.
    // Victim-side passive — collected into incomingAbilitiesById.
    | {
          type: 'damage-reflection';
          /** Percentage of the incoming hit, as thrown, reflected back to the attacker (e.g. 7). */
          pct: number;
          /** Nosorog: "reflects 16% of the damage back to the enemy when directly damaged
           *  AS A PRIMARY TARGET." Mirrors counter's `requirePrimaryTarget` (Stalwart): fires only
           *  on a primary-target hit (applyVictimDamage's `cause.isPrimaryTarget`). Absent →
           *  every direct hit (Reflect gear set). */
          requirePrimaryTarget?: boolean;
      }
    // Nifo R2+: "When an ally reflects damage increase that damage by N%." Every bounce whose
    // reflector is a same-side ally of the carrier (the carrier included) is multiplied by
    // (1 + pct/100). No-op marker config (mirrors damage-reflection), target 'all-allies':
    // the engine fans it onto each ally's victim-side list beside the ally-scoped
    // incoming-reduction, so a dead or turn-blocked carrier stops amplifying. Read only by the
    // reflection block in `applyVictimDamage` (engine.ts).
    | {
          type: 'reflect-amplification';
          /** Percentage increase to each reflected hit, e.g. 15 for 15%. */
          pct: number;
      }
    // Boost gear set: caster-side +1-turn extension on every buff the wearer applies.
    // No-op marker config (mirrors damage-reflection) — read by the engine when building
    // the per-owner extension map, NEVER executed by the ability fold.
    | {
          type: 'buff-duration-extension';
          /** Extra turns added to buffs this wearer applies (Boost = 1). */
          turns: number;
      }
    // Viral gear set: caster-side extension on every DoT the wearer applies from its active or
    // charged skill. No-op marker config, read by the engine when building the per-owner DoT
    // extension map (`dotDurationExtension.ts`), NEVER executed by the ability fold.
    | {
          type: 'dot-duration-extension';
          /** Extra turns added to the DoTs this wearer's active and charged skills apply (Viral = 1). */
          turns: number;
      }
    // PR F4: pre-fight base-stat grant (trigger 'pre-combat', target 'self'/'adjacent-allies').
    // Consumed ONCE by the battle sim's pre-fight layer (F5), which mutates plan stats from a
    // frozen post-leader snapshot; adjacency gates live HERE (evaluated against board geometry
    // at apply time), so `conditions` stays empty.
    | {
          type: 'pre-combat-stat';
          stat: 'hp' | 'attack' | 'crit' | 'hacking' | 'defence';
          value: number;
          /** 'flat': absolute points. 'percent-of-own': % of the RECIPIENT's pre-fight stat.
           *  'percent-of-donor': % of the GRANTING ship's pre-fight stat (Lionheart). */
          valueKind: 'flat' | 'percent-of-own' | 'percent-of-donor';
          /** Multiply value by count of adjacent living allies (Centurion). */
          perAdjacentAlly?: boolean;
          /** Gate: at least one adjacent ally of this role category (Enforcer/Defiant/Stalwart). */
          requiresAdjacentRole?: ShipRoleCategory;
      }
    // SP-E, Task E4 (Belladonna): "When an ally inflicts `fromDotType`, chance to convert it into
    // a named DoT family `buffName` of the same level" — retags the ally's just-applied entries
    // (family + unremovable), preserving tier/stacks/remainingRounds. Rides
    // trigger:'on-ally-debuff-inflicted', target:'enemy' (widened gate — see buildShipAbilities'
    // mergeBuff). `chanceFromStat` is the conversion-chance stat scaling (1% per 10 Hacking →
    // pctPerPoint 0.1). `extendTurns`/`extendChanceFromCritPower` fold Belladonna's paired
    // "extends the newly inflicted <family> status for N turns, chance = crit power" clause
    // (otherwise parsed standalone by parseCritPowerExtend into an `extend-dot` ability —
    // suppressed for this row to avoid a double-extend) directly into the SAME conversion
    // executor.
    | {
          type: 'convert-dot';
          fromDotType: DoTType;
          buffName: string;
          chanceFromStat: { stat: 'hacking'; pctPerPoint: number };
          extendTurns?: number;
          extendChanceFromCritPower?: boolean;
      }
    // SP-F F5 (Meatshield defense-substitution, approximation — see AbilityType's
    // 'defense-substitution' doc comment for the full rule + how it composes with the now-
    // implemented Protection transfer). No fields: a bare presence marker, mirroring
    // 'damage-reflection'/
    // 'buff-duration-extension'. The engine collects every carrier of this config into a
    // dedicated per-owner set and substitutes the carrier's effective defence for a living
    // non-defender ally's own defence at every defence-read site.
    | { type: 'defense-substitution' }
    // Every OTHER unit on the carrier's side takes `pct`% less damage (hits and DoT ticks) while
    // the carrier counts as alive. Composes like `perLivingAlly` (`livingAllyFactor`).
    | { type: 'ally-damage-reduction'; pct: number }
    // FrontLine passive: "while it has an active shield, it gains 2500 defense" — a
    // flat-points DEFENSIVE stat bonus, gated on the owner CURRENTLY holding a shield
    // (CombatActor.shieldPool > 0). Distinct from every existing stat-bonus path: `modifier` is
    // percentage-only and folds ONLY into the attacker-side/DAMAGE-mode read
    // (effectiveDamageStatsOf via modifierTotalsFromAbilities), never the defensive read;
    // `pre-combat-stat` is a permanent one-shot with no `defence` option (abilities.ts:887) and
    // cannot toggle. This is a bare condition+flat marker (mirrors 'defense-substitution' /
    // 'damage-reflection' / 'buff-duration-extension') — never executed through the ability-fold/
    // executor pipeline. The engine collects every carrier into a per-owner map
    // (conditionalDefenceBonusByActorId) and folds `flat` into `substitutedDefenceFor`
    // (engine.ts), gated live on `hasShield(ownerId)` at EVERY call — so the bonus is
    // re-evaluated fresh per hit and reverts the instant the shield is consumed/expires, no
    // separate turn-tick logic needed. `stat`/`condition` are single-member literal unions today
    // (only a defence flat-bonus gated on self-shield exists in the corpus); widen them if a
    // second shape is ever needed.
    | { type: 'conditional-stat'; stat: 'defence'; flat: number; condition: 'self-shield' };

/** Crowd-control effects a `control` ability can apply. The combat effect of each
 *  (Stasis/Disable turn-lockout, Provoke/Taunt/Concentrate-Fire forced-targeting) is
 *  simulated via the parallel named-status path; all control effects are now simulated.
 *  The `control-applied` event (events.ts) additionally exposes the application moment so
 *  reactions (e.g. Defiant's shield-on-Stasis) can fire. */
export type ControlEffect = 'provoke' | 'taunt' | 'stasis' | 'concentrate-fire' | 'disable';

export interface Ability {
    id: string;
    type: AbilityType;
    target: AbilityTarget;
    trigger: AbilityTrigger;
    conditions: Condition[];
    /** Where this ability came from. `'equipment'` marks an effect that is NOT the ship's own
     *  skill: a gear-set bonus, an implant effect, or a squad-leader line (`squadLeaderPass`);
     *  ABSENT marks a ship's own skill, which is the safe default for every fixture that omits it.
     *
     *  Load-bearing, not bookkeeping: a ship's PASSIVE SKILL is inactive while its owner is
     *  stasised or disabled (owner ruling 2026-09-15), but its gear and implants keep working —
     *  and `buildShipAbilitiesWithEquipment` appends equipment abilities to the SAME passive slot,
     *  so the slot alone cannot tell the two apart. Every suppression site reads this field.
     *  `equipmentAbilityProvenance.test.ts` pins both directions over the real corpus. */
    source?: 'equipment';
    /** The one gear-set bonus, implant or squad-leader line an equipment ability came from
     *  (`source: 'equipment'`),
     *  shared by every ability that one effect builds — Warpstrike's two halves carry one. The
     *  lineage rule keys an equipment effect on it (`reactionKey` in triggers.ts). Absent on a
     *  ship's own skill. */
    equipmentEffectId?: string;
    /** Hit filter for attacked-family reactive triggers (on-attacked): 'crit' fires only
     *  on critting hits, 'non-crit' only on non-critting hits. Absent → fires on any hit.
     *  Isha parses as a mutually exclusive pair (3% non-crit / 6% crit — "instead"). */
    triggerCritFilter?: 'crit' | 'non-crit';
    /** on-attacked only: fire only on a primary-target hit (`attacked.isPrimaryTarget`) — "When
     *  this Unit is directly damaged as a primary target, … gains Legion Discipline II"
     *  (Stalwart). Absent → any hit. */
    triggerPrimaryTargetOnly?: boolean;
    /** Fire only on a death by DIRECT damage: a damage-over-time tick death and a bomb
     *  detonation death are both excluded (`isDirectDeath`, triggers.ts), for on-destroyed and
     *  on-enemy-destroyed alike. "Upon being destroyed by direct damage, … grants all allies
     *  Everliving Regeneration II" (Paracelsus); "On kill, the Boss clears Pressing Onslaught"
     *  (Fenri, #519). Absent → the listener's per-type rule. */
    triggerRequiresDirectDeath?: boolean;
    /** Landing-verb filter for the debuff-inflicted trigger family (on-debuff-inflicted,
     *  on-ally-debuff-inflicted, on-other-ally-debuff-inflicted, on-enemy-debuff-inflicted,
     *  on-ally-debuffed, on-debuffed):
     *  'inflict' fires only on a status whose source text says "inflicts", 'apply' only on one
     *  whose source says "applies" (Provoke, Concentrate Fire, Disable; the Burner gear set's
     *  Inferno). Set by the parser from the clause's own verb ("inflicts"/"inflicting" →
     *  'inflict', "applies"/"applying" → 'apply'); absent when the clause uses neither, which
     *  fires on any landing. The Insidiousness implant ("When debuffing an enemy") is the one
     *  hand-set exception: 'inflict' by user ruling (2026-10-02). What each event counts as —
     *  `passesApplicationFilter`'s doc in triggers.ts. */
    triggerApplicationFilter?: 'inflict' | 'apply';
    /** Status-FAMILY filter for `on-debuff-inflicted` and `on-self-crit-dot`: the reaction fires
     *  only when the landed status belongs to this family — Lingshe's "When this Unit inflicts a
     *  Bomb it gains Stealth" sets `'Bomb'`, so a Defense Down she lands wakes nothing; Wisteria's
     *  "When this Unit inflicts Corrosion with a critical hit" sets `'Corrosion'`. Matched by family, not
     *  exact name ("a Bomb" means any Bomb tier), unlike `requireDamagedAllyStatus`, which names a
     *  status an ally HOLDS. A `dot-applied` compares its tierless DoT family label
     *  (`dotFamilyLabel`: 'Bomb', 'Corrosion', 'Inferno'). A `debuff-applied` compares
     *  `deriveFamilyKey(buffName).familyKey`: the name with its Roman tier suffix stripped
     *  ('Defense Down I' → 'Defense Down'), EXCEPT a name starting Bomb/Corrosion/Inferno, which
     *  `deriveFamilyKey` returns whole ('Inferno II' stays 'Inferno II') and so never equals a
     *  bare family filter. Composes with `triggerApplicationFilter` (both must pass). Set by the
     *  parser from the clause's own object; absent → any landed status passes. Read by
     *  `passesStatusFilter` in triggers.ts. */
    triggerStatusFilter?: string;
    /** Source-SLOT filter for `on-debuff-inflicted`: the reaction fires only when the landed
     *  debuff/DoT was inflicted by an ability in one of these slots — Ripper's "When this Unit
     *  inflicts a debuff with its active or charged skills" sets `['active', 'charged']`, so a
     *  debuff his passive or an implant lands wakes nothing (and neither does the Inferno the
     *  reaction itself inflicts, which is passive-sourced). Compared against the event's
     *  `sourceSlot` stamp; an event with no stamp never passes a present filter. Composes with
     *  the other `trigger*Filter` fields (all must pass). Set by the parser from the clause's own
     *  words; absent → any slot passes. Read by `passesSourceSlotFilter` in triggers.ts. */
    triggerSourceSlotFilter?: ('active' | 'charged')[];
    /** Killer filter for `on-enemy-destroyed`: `'owner'` fires only on a death the OWNER dealt
     *  (the `ship-destroyed` event's `killerId` — a direct hit or the owner's own Bomb burst; a
     *  DoT-tick batch names no killer, so it never qualifies). Set by the parser when the kill
     *  clause makes the owner the killer — "upon destroying an enemy", "When this Unit destroys
     *  an enemy", "each enemy destroyed by this Unit" (owner ruling R18, Meiying). Absent → every
     *  opposing death fires it ("When an enemy is destroyed", "when an enemy dies"). */
    triggerKillerScope?: 'owner';
    /** Once-per-CAST cap for a reaction to the owner's own cast (Ripper: "When this Unit
     *  inflicts a debuff with its active or charged skills, it also inflicts Inferno II … and all
     *  allies active buffs are extended by 1 turn"). `'cast'` fires at most once per owner cast
     *  however many qualifying events the cast raised (the buff extension: a charged landing two
     *  debuffs extends once); `'per-victim'` at most once per (cast, debuffed victim) (the
     *  Inferno II: one per enemy the cast debuffed). A cast is one own turn of the owner — keyed
     *  on the owner's `turnsTaken`, which every turn (extra actions included) advances; each hit
     *  of a multi-hit skill counts as a cast of its own (R166, `castHitSuffix`). The slot
     *  is consumed when the reaction fires, whatever its own landing roll then does. Enforced
     *  executor-side by `passesOncePerCastGate` in triggers.ts. Absent → no per-cast cap. */
    oncePerCast?: 'cast' | 'per-victim';
    /** Once per ROOT cast: the reaction fires at most once per SKILL CAST that set the triggering
     *  event off, whoever cast it — the same cast identity `procScope:'per-debuff'` caps on
     *  (Insidiousness). Unlike `oncePerCast`, which counts only the OWNER's own casts, the cast
     *  here belongs to whichever ship's skill woke the chain. An extra action is a cast of its own,
     *  and so is each hit of a multi-hit skill (R166): Enforcer's three hits each land a Defense
     *  Shred, and Provider answers each (`castHitSuffix` in triggers.ts).
     *  - `'cast'`: once per root cast, however many enemies it reached. APEX's 3% shield off her
     *    own active's two debuffs, plus the two Crit Rate Down II Provider's passive answers them
     *    with, is ONE fire; Provider's own active landing two more on his turn is ONE more; an
     *    enemy hitting Warden, whose reaction debuffs the enemy, is that enemy's cast and ONE more
     *    (owner ruling, measured in game 2026-10-05). Hemlock's "adds 1 charge … after it
     *    inflicts a debuff" is one charge per activation: her skill cast, however many debuffs
     *    and stacks it lands, and one round's Toxic Overflow spreads together (one root cast —
     *    `rootCastKey`), however many holders spread and neighbours they land on (owner ruling,
     *    measured in game 2026-10-07).
     *  - `'per-victim'`: once per (root cast, enemy the reaction is about). Xcellence's "When an
     *    enemy resists a debuff infliction, … deals damage equal to 115% of this Unit's current
     *    shield": Curator's area active resisted twice by each of three enemies hits each of them
     *    ONCE, and Provider's single-target active resisted twice hits once (owner ruling,
     *    measured in game 2026-10-06). APEX's Block Shield is one per enemy the cast brings to 3 or
     *    more debuffs. Hayyan's "When a debuff is inflicted on an ally, … repairs the ally" is one
     *    repair per (cast, debuffed ally): Curator's two debuffs on Lev repair Lev once (owner
     *    ruling, measured in game 2026-10-07). Oleander's "adds 1 charge" off an ally's debuff is
     *    `'cast'`: an ally Curator's two debuffs on each of three enemies charge her once.
     *    Provider's hit and Crit Rate Down II off "another ally inflicts a debuff" are one per
     *    (cast, debuffed enemy): the same Curator cast hits each of the three enemies once.
     *  The slot is spent only when the reaction actually fires — after its conditions pass (APEX's
     *  Block Shield "if that enemy has 3 or more debuffs" fails on a cast's first two debuffs
     *  without spending it), whatever its own landing roll then does. Enforced executor-side by
     *  `passesOncePerRootCastGate` in triggers.ts. Absent → no cap. */
    oncePerRootCast?: 'cast' | 'per-victim';
    /** Ally-role filter for on-ally-attacked (Graphite "when an ally attacker or
     *  debuffer is directly damaged"): the reaction fires only when the DAMAGED
     *  ally's ship role matches one of these categories (prefix match over
     *  ShipTypeName — 'DEBUFFER' matches every DEBUFFER_* variant). Absent → any
     *  ally. A filter with an UNKNOWN ally role never matches (conservative). */
    roleFilter?: ShipRoleCategory[];
    /** #363 (Fuying): recipient FACTION filter for an ally-scoped grant — "grants Tianchen
     *  allies Stealth". Applied as an INTERSECTION after footprint narrowing
     *  (`resolveSupportRecipients`), so it composes with the pattern rather than replacing it.
     *  Absent → any ally.
     *
     *  An actor whose faction is UNKNOWN never matches (conservative — owner-approved
     *  2026-08-22, mirroring `matchesRoleCategory`). Only manually-configured actors lack a
     *  faction; single-ship DPS has no allies at all, and every team-sim actor is derived from
     *  a picked ship.
     *
     *  Typed `FactionName` (the real union) so a typo'd 'TIANCHOA' is a compile error rather
     *  than silently reaching nobody under the rule above. */
    factionFilter?: FactionName[];
    /** Recipient STATE filter for an ally-scoped grant — the axes a clause can name about the
     *  allies it reaches, as opposed to `factionFilter`'s roster axis. Chimei's R2 names both:
     *  "all allies WITH STEALTH repair 10% …" and "NON-DEFENDER allies BELOW 40% HP are granted
     *  Stealth". Applied as an INTERSECTION alongside the footprint and the faction scope, so it
     *  composes with both rather than replacing either.
     *
     *  Every axis is optional and they AND together. Absent (the whole key) → any ally, which is
     *  what every other ship carries. Read LIVE at application time — the whole point is that a
     *  recipient's Stealth/HP changes between one round and the next.
     *
     *  Hermes's charged names the HP axis on a CAST: "If an ally has less than 40% HP, it grants
     *  that ally Cheat Death" — each ally the cast reaches is asked about its own HP.
     *
     *  ⚠️ NOT every seam `factionFilter` runs at. This is intersected in
     *  `footprintFilteredRecipients` (triggers.ts, the reactive path) and in playerTurn's per-slot
     *  timed loop (the cast path's timed grants), and nowhere else. On any other route (an aura,
     *  an accumulating status, a passive combat-start seed, a cast heal/shield) the field would be
     *  silently ignored; `recipientFilterCarriers.test.ts` is the standing guard. */
    recipientFilter?: RecipientFilter;
    /** D-PR14 Bulwark: this reactive applies at most once per round per (owner, ability).
     *  Gated executor-side via IntentExecContext.oncePerRoundConsumed (check BEFORE the
     *  proc draw, mark only on a successful proc). Absent → no per-round limit.
     *  NOTE: distinct from the `oncePerRound` flag on the extra-action / incoming-block
     *  AbilityConfig variants — this is the top-level Ability flag (read via
     *  `intent.ability.oncePerRound`), honoring the spec's "no AbilityConfig change". */
    oncePerRound?: boolean;
    /** ship-kit W3: this reactive applies at most N times per round (keyed on (owner, ability)),
     *  a numeric GENERALIZATION of the boolean `oncePerRound` above. Sansi's on-enemy-repaired
     *  heal ("limited to 3 times per Round") sets `maxPerRound: 3`: at most three qualifying
     *  repair EVENTS trigger the heal each round (a multi-recipient AoE repair is one event).
     *  Enforced executor-side via IntentExecContext.perRoundFireCounts (incremented on each
     *  successful fire, blocked once the count reaches the cap). Absent → no per-round limit. */
    maxPerRound?: number;
    /** Phase 3 PR-E: this reactive applies at most once per round PER ALLY (keyed on
     *  (owner, ability, eventCtx.damagedAllyId)), rather than once per round overall.
     *  Oleander's "once per ally per round" RoT grant: a different ally inflicting a
     *  debuff still procs even if another ally already consumed the cap this round.
     *  Gated executor-side via IntentExecContext.oncePerRoundConsumed, keyed with the
     *  ally id (distinct from the plain `oncePerRound` flag above). Absent → no cap. */
    oncePerRoundPerAlly?: boolean;
    /** Phase 3 PR-F: this reactive applies at most once per round PER ENEMY (keyed on
     *  (owner, ability, eventCtx.repairerId)), rather than once per round overall. Ruiner's
     *  "once per round per enemy" Bomb-on-repair: a DIFFERENT enemy repairing still procs
     *  even if one enemy already consumed the cap this round. Gated executor-side via
     *  IntentExecContext.oncePerRoundConsumed (mirrors oncePerRoundPerAlly above, keyed with
     *  the repairer id instead of an ally id). Absent → no cap. */
    oncePerRoundPerEnemy?: boolean;
    /** Phase 3 PR-F: an on-enemy-repaired debuff lands on the REPAIRED RECIPIENT(S)
     *  (eventCtx.repairedEnemyIds — "that defender", Amartya's Defense Shred) instead of the
     *  default single counterTargetId/ctx.enemy.id route every other debuff applier uses
     *  (including Ruiner's REPAIRER-targeted Bomb sharing the same trigger + event). A
     *  multi-recipient heal fans the debuff out to EVERY repaired recipient. Absent → the
     *  normal single-target route. */
    repairedRecipientTargeted?: boolean;
    /** The ability's own clause says its allies are scoped to the caster's targeting pattern —
     *  the literal words "within the active pattern" (e.g. Graphite R2/R4's ally charge grant,
     *  Nifo's Core Charge grant, AEGIS's ally-scoped trigger; the only corpus wording, see
     *  docs/ship-skills.csv).
     *
     *  A ship's targeting pattern belongs to its CAST, so PASSIVE-slot support (heals, shields,
     *  buffs, charge) is NOT narrowed to the firing skill's support footprint — user-verified
     *  2026-07-31 via Volk, whose active buffs land inside
     *  `Pattern-Line-Support-from-centre-Range-1` while its passive "repairs … the ally with the
     *  most missing HP" reaches any ally. This flag is the opt-BACK-IN for the handful of
     *  passives that name the pattern themselves; cast-slot support is footprint-scoped
     *  regardless of the flag. Set by buildShipAbilities from the ability's own sentence. */
    patternScoped?: boolean;
    /** An on-cast enemy clause whose own sentence names its recipients as "all enemies"
     *  ("inflicts … on all enemies", "purges 1 buff from all enemies") reaches every LIVING enemy
     *  on the board, not only the enemies the cast strikes (owner ruling R207, Amartya: her damage
     *  is single-target, her debuffs and purge are board-wide). Without it a positional on-cast
     *  'all-enemies' clause fans over the cast's footprint. Read by playerTurn.ts's cast-path debuff
     *  landing and its purge loop. Set by buildShipAbilities from the ability's own sentence. */
    boardWide?: boolean;
    /** Narrows a `boardWide` clause to the enemies the caster could target ("on all targetable
     *  enemies"); `targetableEnemies` (positionalBinding.ts) is the single source of truth for who
     *  that is. Set by buildShipAbilities with `boardWide`. */
    targetableOnly?: boolean;
    /** D-PR14 Bulwark: an on-ally-attacked reactive fires only when the DAMAGED ally is
     *  adjacent to this owner (board neighbours; non-positional → any living same-side ally).
     *  Filtered in the listener via registerReactiveListeners' adjacentAllyIdsFor. Absent →
     *  any ally (existing behavior). */
    requireDamagedAllyAdjacent?: boolean;
    /** #363 (Fuying R3/R4): an on-ally-attacked reactive fires only when the DAMAGED ally is
     *  currently holding this NAMED status — "When an ally in Stealth within the active pattern
     *  is directly damaged, this Unit inflicts Stasis". The name is a canonical `BUFFS` entry
     *  (the parser resolves it from the trigger phrase's `<unit-skill>` tag and emits nothing
     *  for an unrecognised name, so an absent field means today's un-gated behaviour).
     *
     *  Matched EXACTLY (not by substring) against the ally's live self-status names in the
     *  listener, via registerReactiveListeners' `statusNamesOf`: 'Attack Up I' must not be
     *  satisfied by 'Attack Up II'. An ally whose statuses cannot be read at all (no
     *  `statusNamesOf` supplied — DPS/unit fixtures) never satisfies the gate, mirroring
     *  `matchesRoleCategory`'s unknown-never-matches rule rather than
     *  `requireDamagedAllyAdjacent`'s helper-absent-allows one: a status gate that silently
     *  opened would reproduce the very defect this field fixes.
     *
     *  Being hit does NOT consume Stealth (owner-ruled 2026-08-22), so there is no pre/post-hit
     *  ordering question — the damaged ally still holds the status when the reaction resolves,
     *  and the reaction may fire on EVERY qualifying hit (the clause states no cap). */
    requireDamagedAllyStatus?: string;
    /** D-PR16 Tenacity: gate an `on-attacked` reaction on the per-attack aggregate damage
     *  exceeding this fraction of the owner's effective max HP (e.g. 0.25). Absent → no gate
     *  (byte-identical for every existing on-attacked ability). */
    requireIncomingDamageFracOfMaxHp?: number;
    /** Probabilistic proc gate for equipment-sourced reactive abilities ("N% chance to …").
     *  A value in (0,1) means the ability fires at that rate via a combat-lifetime per-(owner,
     *  ability) RateGate (deterministic accumulator, like crit/landing). Absent or out of (0,1)
     *  → fires on every qualifying trigger. */
    procChance?: number;
    /** Proc-roll granularity for a probabilistic reactive ability. Absent → per-event draws, the
     *  behaviour of every other procChance ability (Adaptive Plating, Smokescreen, Ambush,
     *  Bloodthirst, Reactive Ward, Tenacity, Bulwark).
     *
     *  `'per-debuff'` (Insidiousness, `on-debuff-inflicted`; R131): ONE roll per debuff the owner
     *  inflicts (a DoT stack is a debuff; a debuff a reaction lands is its own), and at most ONE
     *  success per SKILL CAST that set the chain off — per HIT of a multi-hit skill (R166) —
     *  whoever cast it (an enemy's attack waking the
     *  owner's on-attacked Corrosion I, and the Out. Damage Down II that wakes, are that enemy's
     *  one cast). Once a roll succeeds, the cast's other debuffs do not draw, and the success (R158)
     *  hits EVERY enemy the cast debuffed, once each. See `perDebuffProcCap` /
     *  `perDebuffProcVictims` in triggers.ts.
     *
     *  `'per-attack'` draws the gate ONCE per ATTACK and reuses that verdict for every qualifying
     *  trigger event in that same attack, via IntentExecContext.procDecisionThisSubAttack. A
     *  `hits: N` skill is N consecutive full-walk attacks (R1), so a 3-hit skill draws THREE
     *  verdicts — one per sub-attack, each shared across that sub-attack's footprint.
     *  `subAttackProcGates.integration.test.ts` pins it on an on-crit rider. */
    procScope?: 'per-attack' | 'per-debuff';
    /** Reactive event-frequency gate: fire this ability only every Nth qualifying trigger
     *  event, counted per SOURCE (the triggering actor). N=2 → every second event. Gated
     *  executor-side via IntentExecContext.repairCountBySource, keyed
     *  `${ownerId}:${abilityId}:${repairerId}`. Currently only the charge branch on
     *  `on-enemy-repaired` honors it (Zosimos "every second repair"). Absent → fires every event. */
    everyNthEvent?: number;
    scaling?: ScalingRule;
    config: AbilityConfig;
    autoFilled?: boolean;
}

export interface Skill {
    slot: SkillSlot;
    name?: string;
    abilities: Ability[];
}

export interface ShipSkills {
    slots: Skill[];
    /** True when the ship's passive text declares its attacks don't break Stasis
     *  (Akula / Tygr). Threaded onto CombatActor.doesntBreakStasis by the engine adapter
     *  and gated at the break-mark site (§4.5 Akula exception). */
    doesntBreakStasis?: boolean;
    /** The CONDITIONAL form of the same exemption (Zenith: "when this Unit has a shield its
     *  attacks do not reduce Stasis"). Present only when the clause carries a gate, and then
     *  `doesntBreakStasis` is absent — the two are mutually exclusive, because every engine
     *  break site reads `!actor.doesntBreakStasis` and a gated ship setting that boolean would
     *  be exempt unconditionally. The engine re-evaluates these conditions against the
     *  attacker's LIVE state at each break-mark, never at build time. */
    stasisBreakExemptWhen?: Condition[];
    /** True when the ship's passive text declares immunity to charge loss effects (Lev).
     *  Threaded onto CombatActor.chargeLossImmune by the engine adapter; enemy-sourced
     *  charge removal is a no-op against actors with this flag set. */
    chargeLossImmune?: boolean;
    /** True when the ship's passive text declares immunity to control debuffs (Fenri). Read
     *  onto `CombatActor.controlImmune`, whose doc holds what the immunity does. */
    controlImmune?: boolean;
    /** True when the ship's passive text declares immunity to damage over time effects (General
     *  Colosso). Read onto `CombatActor.dotImmune`, whose doc holds what the immunity does. */
    dotImmune?: boolean;
    /** True when the ship's passive text declares immunity to damage (Torpedo). Read onto
     *  `CombatActor.damageImmune`, whose doc holds what the immunity does. */
    damageImmune?: boolean;
    /** True when the ship's passive text declares immunity to debuffs, ALL of them (Torpedo).
     *  Control-only immunity is `controlImmune`, never this. Read onto
     *  `CombatActor.debuffImmune`, whose doc holds what the immunity does. */
    debuffImmune?: boolean;
    /** True when the ship's passive text declares immunity to purge (Torpedo). Read onto
     *  `CombatActor.purgeImmune`, whose doc holds what the immunity does. */
    purgeImmune?: boolean;
    /** True when the ship's passive text says it "has infinite Hacking" (Mamma Maglienza, #519):
     *  every debuff it inflicts lands, with no landing roll, whatever the victim's security or
     *  affinity (owner ruling 2026-11-11). */
    alwaysLandsDebuffs?: boolean;
    /** True when the ship's refit-active text says "This Unit's attacks always critically hit"
     *  (Tormenter, Asphodel R2+). Read by the engine onto CombatActor.alwaysCrits: every attack
     *  then rolls at a 100% crit rate, which no affinity disadvantage or Crit Rate Down lowers
     *  (owner ruling 57). perShipRules' `applyGuaranteedCrit` tops the crit STAT up for the same
     *  ships; `alwaysCritHundred.integration.test.ts` pins that the two agree. */
    alwaysCrits?: boolean;
    /** True when the ship's skill text declares it ignores Taunt (`detectForcedTargetingIgnores`).
     *  Threaded onto CombatActor.ignoresTaunt by the engine adapter and consumed by
     *  positionalBinding.ts to skip the Taunt forced-targeting redirect (Concentrate Fire is
     *  unaffected). */
    ignoresTaunt?: boolean;
    /** The Provoke counterpart of `ignoresTaunt`. */
    ignoresProvoke?: boolean;
    /** True when the ship's passive text declares it ignores Stealth effects (Lodolite).
     *  Threaded onto CombatActor.ignoresStealth by the engine adapter and consumed by
     *  positionalBinding.ts to skip the stealth targeting filter on ALL of this ship's casts
     *  (the per-cast `config.ignoresStealth` handles single-skill bypasses like Rhodium/Selenite). */
    ignoresStealth?: boolean;
}
