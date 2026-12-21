/**
 * Dependency-free composition of a victim's non-defence incoming damage reductions. A leaf module:
 * it imports nothing from the app, so combat and autogear can both use it without an import cycle
 * (`combat/victimDamage` imports from `autogear/priorityScore`).
 */

/** Magnitude of the floor on the non-defence incoming factor. See {@link composeIncomingFactor}. */
export const NON_DEFENCE_REDUCTION_CAP_PCT = 70;

/**
 * A victim's incoming reductions for ONE hit, kept in the buckets the game composes separately
 * (#672, owner-measured). The buff/debuff channel is not here — it travels on the defence profile
 * as `incomingDamageModifierPct`. Reductions from the SAME source category add; different
 * categories multiply (owner ruling from the game's own rule text; between categories measured
 * in #672, within a category not measured).
 *   • `passivePct` — every ship-skill passive reduction that applies (own kit and ally auras).
 *     They ADD with each other. Positive = takes less.
 *   • `implantPct` — every implant reduction that applies, summed. A partial incoming block
 *     (Ironclad) joins this sum ({@link composeIncomingFactorWithBlock}). Absent → 0.
 *   • `separatePcts` — one entry per other category: the summed gear-set reductions, the summed
 *     squad-leader reductions, and the crit-family winner. Each entry is its OWN factor.
 *   • `livingAllyFactor` — the product of the victim's per-living-ally reductions, already
 *     evaluated at hit time. Multiplies AFTER the cap and is never floored by it. Absent → 1.
 *   • `uncapped` — the victim is a bounty boss: the 70% floor does not bind it. Absent → capped.
 */
export interface IncomingReductionParts {
    passivePct: number;
    implantPct?: number;
    separatePcts: readonly number[];
    livingAllyFactor?: number;
    uncapped?: true;
}

/** The two fields of {@link IncomingReductionParts} that change how a composed factor is floored. */
export type IncomingFactorShape = Pick<
    IncomingReductionParts,
    'livingAllyFactor' | 'uncapped' | 'implantPct'
>;

/** The lowest factor a hit composed under `shape` can legitimately carry. */
export function incomingFactorFloor(shape: IncomingFactorShape = {}): number {
    return shape.uncapped
        ? 0
        : (1 - NON_DEFENCE_REDUCTION_CAP_PCT / 100) * (shape.livingAllyFactor ?? 1);
}

export const NO_INCOMING_REDUCTION: IncomingReductionParts = { passivePct: 0, separatePcts: [] };

export function mergeIncomingReductionParts(
    a: IncomingReductionParts,
    b: IncomingReductionParts
): IncomingReductionParts {
    const livingAllyFactor = (a.livingAllyFactor ?? 1) * (b.livingAllyFactor ?? 1);
    const implantPct = (a.implantPct ?? 0) + (b.implantPct ?? 0);
    return {
        passivePct: a.passivePct + b.passivePct,
        ...(implantPct !== 0 ? { implantPct } : {}),
        separatePcts: [...a.separatePcts, ...b.separatePcts],
        ...(livingAllyFactor !== 1 ? { livingAllyFactor } : {}),
        ...(a.uncapped || b.uncapped ? { uncapped: true as const } : {}),
    };
}

/**
 * THE non-defence incoming factor of a direct hit (#672):
 *   (1 + buffs/100) × (1 − passives/100) × (1 − implants/100) × Π(1 − separate/100),
 *   floored at a 70% reduction.
 * `buffChannelPct` is signed (negative = takes less). The attacker's outgoing modifiers, crit
 * damage and its squad-leader crit term are NOT part of this product and are never capped.
 * A buff-only victim gets exactly `1 + buffChannelPct/100`, so fights without passives or gear
 * keep their numbers bit for bit.
 */
export function composeIncomingFactor(
    buffChannelPct: number,
    parts: IncomingReductionParts = NO_INCOMING_REDUCTION
): number {
    let factor = 1 + buffChannelPct / 100;
    if (parts.passivePct !== 0) factor *= Math.max(0, 1 - parts.passivePct / 100);
    if (parts.implantPct) factor *= Math.max(0, 1 - parts.implantPct / 100);
    for (const pct of parts.separatePcts) factor *= Math.max(0, 1 - pct / 100);
    factor = Math.max(factor, parts.uncapped ? 0 : 1 - NON_DEFENCE_REDUCTION_CAP_PCT / 100);
    return factor * (parts.livingAllyFactor ?? 1);
}

/**
 * A direct hit's incoming factor once a PARTIAL incoming-block proc (Ironclad) joins it. The block
 * is an implant, so its blocked fraction ADDS into the victim's implant sum (`shape.implantPct`)
 * of {@link composeIncomingFactor}, and the result is floored at the same 70% reduction (R202,
 * owner-measured on a capped victim). A stealthed Voidshade wearer (20%) whose Ironclad blocks
 * 50% takes 1 − 0.70 = 0.30 of the hit, not 0.8 × 0.5 = 0.40.
 * Exact from the composed factor alone: the implant factor (1 − i) is swapped for (1 − i − b),
 * a floored factor stays floored, and an unfloored one is the unfloored product. A FULL block
 * (`blockedFraction` 1, Shadowguard) is not a reduction and never comes here — the funnel zeroes
 * that hit outside the cap. `shape` is the victim's {@link IncomingFactorShape}: its living-ally
 * factor is divided out before the block joins and multiplied back after, and an uncapped victim
 * has no floor.
 */
export function composeIncomingFactorWithBlock(
    incomingFactor: number,
    blockedFraction: number,
    shape: IncomingFactorShape = {}
): number {
    const ally = shape.livingAllyFactor ?? 1;
    const base = ally > 0 ? incomingFactor / ally : 0;
    const implant = (shape.implantPct ?? 0) / 100;
    const blocked = implant >= 1 ? 0 : base * Math.max(0, 1 - blockedFraction / (1 - implant));
    return Math.max(blocked, shape.uncapped ? 0 : 1 - NON_DEFENCE_REDUCTION_CAP_PCT / 100) * ally;
}

/**
 * The `damageReduction` stat (crit-damage reduction) of a ship whose innate passive gives
 * `innatePct` and whose gear gives `gearPct`. The two are different source categories, so they
 * multiply: Iridium 35 with three Hardened sets (15) is 100 × (1 − 0.65 × 0.85) = 44.75.
 */
export function combineCritReductionPct(innatePct: number, gearPct: number): number {
    return 100 * (1 - (1 - innatePct / 100) * (1 - gearPct / 100));
}

/**
 * The expected incoming factor of one hit from an enemy that crits `critRatePct`% of the time.
 * `critReductionPct` is the victim's `damageReduction` stat (Iridium's passive / the Hardened set),
 * which reduces CRITICAL hits only; the non-crit branch sees the buff channel alone. Each branch
 * goes through {@link composeIncomingFactor}, so the 70% floor binds per branch. Enemy crit power
 * is ignored: the model is exact at a 100% crit rate, where it cancels out of EHP.
 */
export function expectedIncomingFactor(
    buffChannelPct: number,
    critReductionPct: number,
    critRatePct: number
): number {
    const w = critRatePct / 100;
    const nonCrit = composeIncomingFactor(buffChannelPct);
    if (!critReductionPct) return nonCrit;
    const crit = composeIncomingFactor(buffChannelPct, {
        passivePct: 0,
        separatePcts: [critReductionPct],
    });
    return (1 - w) * nonCrit + w * crit;
}

/**
 * THE DoT-damage-buff factor of an Inferno/Corrosion tick or detonation (owner-measured
 * 2026-10-14): the dealer's side and the victim's side are SEPARATE factors,
 *   (1 + outgoingPct/100) × (1 + incomingPct/100).
 * `outgoingPct` sums every dealer-side DoT-damage modifier (Out. DoT Damage Up, gear sets, Wildfire's
 * gated bonus); `incomingPct` sums the victim's Inc. DoT Damage Up/Down. Sources within one side add.
 * Affinity is never part of a DoT, Bomb or detonation (`dotCompositionAffinity.integration.test.ts`).
 * Each side floors at 0 so a deep Down never makes a tick negative.
 */
export function composeDotDamageFactor(outgoingPct: number, incomingPct: number): number {
    return Math.max(0, 1 + outgoingPct / 100) * Math.max(0, 1 + incomingPct / 100);
}

/** The reduction factor on a DoT tick: same buckets as {@link composeIncomingFactor}, no cap.
 *  The ticking victim's `Inc. DoT Damage Up` is not part of it: it is the incoming side of
 *  {@link composeDotDamageFactor}, and this factor multiplies that. */
export function composeDotReductionFactor(parts: IncomingReductionParts): number {
    let factor = parts.passivePct !== 0 ? Math.max(0, 1 - parts.passivePct / 100) : 1;
    if (parts.implantPct) factor *= Math.max(0, 1 - parts.implantPct / 100);
    for (const pct of parts.separatePcts) factor *= Math.max(0, 1 - pct / 100);
    return factor;
}
