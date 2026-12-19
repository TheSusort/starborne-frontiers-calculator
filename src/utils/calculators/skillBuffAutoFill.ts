import { SelectedGameBuff, DoTApplicationEntry, DoTType } from '../../types/calculator';
import { Ship } from '../../types/ship';
import { BUFFS } from '../../constants/buffs';
import { parseAllSkillEffects, SkillEffect, detectFullyCharged } from '../skillTextParser';
import { dotFlagsOf } from '../dotFlags';
import { parseBuffEffects, isStackable } from './buffParser';

// Every enemy-side SkillEffect target scope (single-target, whole-team, and the two
// enemy-adjacency scopes added in Wave 5 Task A2). Everything else (self/ally/all-allies) is
// player-side. Shared by the selfBuffs/enemyDebuffs bucketing below so a new enemy-side scope
// only needs to be added here, not duplicated across both filters.
const ENEMY_SIDE_TARGETS = new Set<SkillEffect['target']>([
    'enemy',
    'all-enemies',
    'adjacent-enemies',
    'target-and-adjacent-enemies',
]);

// DoT buff names — these go to the DoT config, not the buff picker: the base DoT families by
// prefix, plus every named DoT in DOT_TIER_MAP (White Phosphorus, an Inferno by another name).
const DOT_PREFIXES = new Set(['Corrosion', 'Inferno', 'Bomb']);
function isDoTBuffName(name: string): boolean {
    return DOT_PREFIXES.has(name.split(' ')[0]) || Object.hasOwn(DOT_TIER_MAP, name);
}

export interface SkillBuffAutoFill {
    selfBuffs: SelectedGameBuff[];
    enemyDebuffs: SelectedGameBuff[];
}

export function buildSkillBuffAutoFill(ship: Ship): SkillBuffAutoFill {
    const effects = parseAllSkillEffects(ship);
    // sourceChargeCount/sourceStartCharged are deprecated (ignored by the action-fed
    // status engine — per-team-actor chargeCount/startCharged via TeamActorInput are
    // authoritative). Still stamped here until the auto-fill shape is refactored.
    const sourceChargeCount = ship.chargeSkillCharge ?? 0;
    const sourceStartCharged = detectFullyCharged([
        ship.activeSkillText,
        ship.chargeSkillText,
        ship.firstPassiveSkillText,
        ship.secondPassiveSkillText,
        ship.thirdPassiveSkillText,
    ]);
    return {
        // selfBuffs = all PLAYER-SIDE effects (self/ally/all-allies). The legacy DPS picker
        // path treats every entry here as player-side (unchanged); the builder reads each
        // entry's effectTarget to route ally/all-allies grants to the right actors.
        selfBuffs: toSelectedBuffs(effects.filter((e) => !ENEMY_SIDE_TARGETS.has(e.target))),
        // enemyDebuffs = single-target ('enemy'), whole-team ('all-enemies'), and the two
        // enemy-adjacency scopes ('adjacent-enemies' / 'target-and-adjacent-enemies', Wave 5
        // Task A2) — the builder reads effectTarget to stamp the right ability target either way.
        enemyDebuffs: toSelectedBuffs(
            effects.filter((e) => ENEMY_SIDE_TARGETS.has(e.target)),
            sourceChargeCount,
            sourceStartCharged
        ),
    };
}

function toSelectedBuffs(
    effects: SkillEffect[],
    sourceChargeCount?: number,
    sourceStartCharged?: boolean
): SelectedGameBuff[] {
    const seen = new Set<string>();
    const result: SelectedGameBuff[] = [];

    for (const effect of effects) {
        // Dedupe by (name, target, source): the SAME buff granted on different slots or to
        // different scopes is a DISTINCT grant path. Deduping on buffName alone collapsed e.g.
        // "this Unit gains Attack Up II" (active/self) and "grants Attack Up II" (charged/all-allies)
        // into one entry, dropping a grant the builder needs to emit as its own ability.
        const dedupeKey = `${effect.buffName}|${effect.target}|${effect.source}`;
        if (seen.has(dedupeKey)) continue;
        if (isDoTBuffName(effect.buffName)) continue; // DoTs go to DoT config section
        const buff = BUFFS.find((b) => b.name === effect.buffName);
        if (!buff) continue;

        seen.add(dedupeKey);
        const parsedEffects = parseBuffEffects(buff.name, buff.description);
        const stackInfo = isStackable(buff.description);

        const stackTrigger =
            stackInfo.stackable && effect.stackTrigger ? effect.stackTrigger : undefined;

        result.push({
            // Unique per grant path: the legacy pickers key React lists, stacks-change, and
            // remove off `id` (GameBuffPicker), so same-name entries from different slots/scopes
            // must NOT share an id. Manually-added picker entries still use the bare buff name.
            id: `${buff.name}-${effect.source}-${effect.target}`,
            buffName: buff.name,
            // For accumulating buffs, stacks = rate per trigger. Otherwise, use whatever count
            // the text explicitly stated for THIS single application (e.g. Amartya's "2 stacks of
            // Exposed" — Exposed isn't mechanically "stackable" across triggers, but the count of
            // a single infliction is still real data the parser must not discard). Epic PR1
            // (skill-model gap, finding family 3b): previously hard-forced to 1 whenever
            // stackTrigger was absent, silently dropping any parsed count > 1.
            stacks: effect.stacks ?? 1,
            parsedEffects,
            isStackable: stackInfo.stackable,
            // Lionheart: a consumable Protection grant (maxStacks set by the parser) is a FIXED
            // pool that refreshes each round rather than accumulating past it — prefer the
            // parser's grant-count cap over the buff description's own stack ceiling. Meatshield
            // sets no effect.maxStacks, so it keeps stackInfo.maxStacks (byte-identical).
            maxStacks: effect.maxStacks ?? stackInfo.maxStacks,
            autoFilled: true,
            skillSource: effect.source,
            skillDuration: effect.duration,
            sourceChargeCount,
            sourceStartCharged,
            stackTrigger,
            ...(effect.application !== undefined ? { application: effect.application } : {}),
            // Carry the granular ally-scope so the builder can stamp the right ability target.
            effectTarget: effect.target,
            // #438: carry which occurrence of the name this grant is, so the builder's clause
            // detectors resolve THIS grant's sentence. Omitted at 0 so every existing entry stays
            // byte-identical. DEDUPE BOUNDARY: the key is name|target|source, so two grants of one
            // name in two sentences survive as separate entries only when they differ on target
            // (which a divergent-scope pair does, by definition) — same name, same target, same
            // slot still collapses to the FIRST occurrence, and the second grant's clause is not
            // read. That is a pre-existing granularity limit of the dedupe, not of #438.
            ...(effect.occurrenceIndex ? { skillOccurrenceIndex: effect.occurrenceIndex } : {}),
            ...(effect.clearAllOnRedirect ? { clearAllOnRedirect: true } : {}),
        });
    }

    return result;
}

/** A buff's family: its name without the trailing tier numeral ("Speed Up II" → "Speed Up").
 *  A buff list holds one tier per family. */
export const buffFamily = (name: string): string => name.replace(/\s+[IVX]+$/, '');

/**
 * Merges auto-filled buff entries into an existing list.
 * Every stale auto-filled entry is dropped. Manually-added entries always take precedence: an
 * incoming auto-fill is skipped when a manual entry holds any tier of its family.
 */
export function mergeAutoFill(
    existing: SelectedGameBuff[],
    autoFilled: SelectedGameBuff[]
): SelectedGameBuff[] {
    const kept = existing.filter((b) => !b.autoFilled);
    const keptFamilies = new Set(kept.map((b) => buffFamily(b.buffName)));
    return [...kept, ...autoFilled.filter((b) => !keptFamilies.has(buffFamily(b.buffName)))];
}

// Maps parsed buff names to their DoT type and numeric tier.
// Also used to exclude DoT buffs from the buff picker auto-fill (they go to the DoT config).
// `family` / `unremovable` mark a named DoT that rides an existing DoT type (White Phosphorus is an
// Inferno that cannot be cleansed); they land on the applied `ActiveDoTStack`.
export const DOT_TIER_MAP: Record<
    string,
    { type: DoTType; tier: number; family?: string; unremovable?: boolean }
> = {
    Corrosion: { type: 'corrosion', tier: 3 },
    'Corrosion I': { type: 'corrosion', tier: 3 },
    'Corrosion II': { type: 'corrosion', tier: 6 },
    'Corrosion III': { type: 'corrosion', tier: 9 },
    Inferno: { type: 'inferno', tier: 15 },
    'Inferno I': { type: 'inferno', tier: 15 },
    'Inferno II': { type: 'inferno', tier: 30 },
    'Inferno III': { type: 'inferno', tier: 45 },
    Bomb: { type: 'bomb', tier: 100 },
    'Bomb I': { type: 'bomb', tier: 100 },
    'Bomb II': { type: 'bomb', tier: 200 },
    'Bomb III': { type: 'bomb', tier: 300 },
    'White Phosphorus I': {
        type: 'inferno',
        tier: 15,
        family: 'White Phosphorus',
        unremovable: true,
    },
    'White Phosphorus II': {
        type: 'inferno',
        tier: 30,
        family: 'White Phosphorus',
        unremovable: true,
    },
    'White Phosphorus III': {
        type: 'inferno',
        tier: 45,
        family: 'White Phosphorus',
        unremovable: true,
    },
    // Acidic Decay is a Corrosion that cannot be cleansed. Only the tiered names map: Belladonna's
    // bare "Acidic Decay" names the family in a count gate and a conversion clause, never an
    // inflict.
    'Acidic Decay I': { type: 'corrosion', tier: 3, family: 'Acidic Decay', unremovable: true },
    'Acidic Decay II': { type: 'corrosion', tier: 6, family: 'Acidic Decay', unremovable: true },
    'Acidic Decay III': { type: 'corrosion', tier: 9, family: 'Acidic Decay', unremovable: true },
};

export interface DoTAutoFill {
    activeDoTs: DoTApplicationEntry[];
    chargedDoTs: DoTApplicationEntry[];
}

/**
 * Parses a ship's skill texts and returns DoT entries (Inferno/Bomb/Corrosion) found on
 * active and charge skills, ready to populate the DoT config sections.
 */
export function buildDoTAutoFill(ship: Ship): DoTAutoFill {
    const effects = parseAllSkillEffects(ship);
    const activeDoTs: DoTApplicationEntry[] = [];
    const chargedDoTs: DoTApplicationEntry[] = [];

    for (const effect of effects) {
        if (effect.source !== 'active' && effect.source !== 'charge') continue;
        const dotInfo = DOT_TIER_MAP[effect.buffName];
        if (!dotInfo) continue;

        const entry: DoTApplicationEntry = {
            id: `autofill-${effect.source}-${dotInfo.family ?? dotInfo.type}-${dotInfo.tier}`,
            type: dotInfo.type,
            tier: dotInfo.tier,
            stacks: effect.stacks ?? 1,
            duration: typeof effect.duration === 'number' ? effect.duration : 2,
            autoFilled: true,
            ...dotFlagsOf(dotInfo),
        };

        const list = effect.source === 'active' ? activeDoTs : chargedDoTs;
        // Deduplicate: one entry per type+tier per skill slot
        if (
            !list.some(
                (d) => d.type === entry.type && d.tier === entry.tier && d.family === entry.family
            )
        ) {
            list.push(entry);
        }
    }

    return { activeDoTs, chargedDoTs };
}

/**
 * Replaces auto-filled DoT entries in an existing list with new auto-fills,
 * preserving any manually-added entries.
 */
export function mergeAutoFillDoTs(
    existing: DoTApplicationEntry[],
    newAutoFills: DoTApplicationEntry[]
): DoTApplicationEntry[] {
    return [...existing.filter((e) => !e.autoFilled), ...newAutoFills];
}
