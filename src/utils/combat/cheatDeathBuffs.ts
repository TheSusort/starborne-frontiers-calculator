/** Named buffs that grant a one-shot death-intercept (Cheat Death). Recognized by the
 *  engine's lethal-damage resolver; carried as no-payload buffs in the StatusEngine. */
export const CHEAT_DEATH_BUFFS: ReadonlySet<string> = new Set(['Cheat Death']);

/** Statuses a buff-steal moves ONE STACK AT A TIME rather than as a whole entry.
 *
 *  Protection's in-game description reads "stackable, unremovable and stealable", and the owner
 *  ruled (2026-09-03) that a generic "steal 1 buff" takes exactly one of its stacks — leaving the
 *  source the rest. Unremovable means a CLEANSE cannot strip it, never that a steal cannot take
 *  it.
 *
 *  Membership routes the transfer through the StatusEngine's per-owner stack LEDGER (a signed
 *  delta folded into `selfBuffStacksForOwner`) rather than through the timed-entry move. That is
 *  a SEPARATE path, which is why it is unaffected by {@link UNREMOVABLE_STATUSES}: the steal's
 *  timed-candidate loop still skips every unremovable name, Protection included, and a
 *  stack-stealable status is not a timed entry to begin with.
 *
 *  Stack candidates always rank BELOW every timed candidate in the steal's newest-first ordering,
 *  because a start-of-combat grant is the oldest thing a ship carries. That is what keeps every
 *  shipped Pallas/Thresh/Tithonus steal on its existing target. */
export const STACK_STEALABLE_STATUSES: ReadonlySet<string> = new Set<string>(['Protection']);

/** Statuses a duration cut never shortens (R173). "Unremovable" bars cleanse, purge and a Cheat
 *  Death wipe (`UNREMOVABLE_STATUSES`) and says nothing about duration: Warpstrike's single random
 *  cut and Heliodor/Pestilence's reduce-all reach an unremovable debuff such as Acidic Decay.
 *  The exception is a status whose own text says it cannot be reduced. */
export const DURATION_CUT_IMMUNE_STATUSES: ReadonlySet<string> = new Set<string>([
    'Barrier Recharging',
]);

export function isDurationCutImmune(buffName: string): boolean {
    return DURATION_CUT_IMMUNE_STATUSES.has(buffName);
}

/** Named statuses that survive a cleanse/purge/Cheat-Death wipe. The persistent-stacking
 *  statuses (Defense Shred/Blast/Overload/Titanite) live in a separate store with its own rules:
 *  a cleanse takes Defense Shred one stack per debuff (owner ruling R44) and a Cheat-Death wipe
 *  takes all of it (R74); a purge never reaches that store. This set names effects that are
 *  unremovable by name. Extend from game data as identified. */
export const UNREMOVABLE_STATUSES: ReadonlySet<string> = new Set<string>([
    // Description-marked-unremovable effect (e.g. "Acidic Decay" states it in-game) — if it
    // lands in the StatusEngine it survives clearRemovable (and a Cheat Death wipe).
    'Acidic Decay',
    // Marked "Unremovable" in its in-game description — survives cleanse/purge/Cheat Death.
    'Magnetized Shielding',
    // Confirmed in-game "Unremovable" debuffs from the game UI (2026-06-19).
    'Barrier Recharging',
    'Damage to Dot',
    // Confirmed in-game "Unremovable" BUFF from the game UI (2026-06-19).
    'Protection',
    // "Unremovable except by the unit affected by it" (#519): only its holder's own
    // remove-self-buff clears it.
    'Pressing Onslaught',
    // Mamma Maglienza's stackable attack grants (#519): "is stackable and unremovable".
    'Enrage Attack III',
    'Enrage Attack V',
    // General Colosso's stackable outgoing-damage grant (#519): stackable and unremovable.
    'Enrage Damage III',
    'Enrage Damage V',
    // Eelun Naphula's stackable flat-hacking grant (#519): stackable and unremovable.
    'Enrage Hacking III',
    // General Colosso's encounter debuff (#519): "Marked for attack. Unremovable."
    // Cleanse, purge and Cheat Death skip it; Colosso's remove-target-status clause removes it;
    // duration cuts reach it (R173).
    'Marked',
    // Colosso's encounter debuff: "unremovable" until the end of the round.
    'Kill Command',
]);
