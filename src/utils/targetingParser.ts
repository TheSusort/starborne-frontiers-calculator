import { Ship } from '../types/ship';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TargetSide = 'enemy' | 'ally';
export type TargetSelection =
    | 'front'
    | 'back'
    | 'skip'
    | 'all'
    | 'team'
    | 'others'
    | 'self'
    /** The opposing row holding the most living units (`selectTargets`). */
    | 'row-most'
    /** The opposing row holding the fewest living units, never an empty one (`selectTargets`). */
    | 'row-least'
    /** Every living Marked enemy, each as its own full-damage primary target; `front` when none
     *  is Marked (`markedTargets`, positionalBinding.ts). */
    | 'marked'
    /** `front` over the opposing units outside the defender role family; `front` over every
     *  unit when only defenders are left (`resolvePositionalTargetCell`, positionalBinding.ts). */
    | 'front-skip-defenders'
    /** `front` over the living opposing units not holding Marked, ignoring Taunt, Provoke,
     *  Concentrate Fire and Stealth; plain `front` when every one is Marked
     *  (`resolvePositionalTargetCell`, positionalBinding.ts). */
    | 'front-unmarked';

export interface ParsedTarget {
    raw: string;
    side: TargetSide;
    selection: TargetSelection;
    /** Ship-kit W6: this cast can target Stealthed enemies — the positional resolver skips the
     *  stealth visibility filter. Set by battleSimulator from the per-slot config.ignoresStealth.
     *  Absent → normal stealth filtering. */
    ignoresStealth?: boolean;
    /** This cast ignores Taunt / Provoke / Concentrate Fire ("ignores all targeting changing
     *  effects"), whatever the attacker's own bypasses are. */
    ignoresTaunt?: boolean;
    ignoresProvoke?: boolean;
    ignoresConcentrateFire?: boolean;
}

export type PatternShape =
    | 'base'
    | 'cone'
    | 'line'
    | 'cross'
    | 'curve'
    | 'circle'
    | 'backline'
    | 'root'
    | 'split'
    | 'burst'
    | 'scattershot'
    | 'wings'
    | 'range'
    | 'pickaxe'
    | 'all'
    /** Every cell of the anchor's row (`Pattern-Row`), all origin: every unit in it is struck as a
     *  primary target at full damage. */
    | 'row'
    /** A circle missing the neighbour toward the caster (`Pattern-Horseshoe-Range-1`). */
    | 'horseshoe';

export interface PatternModifiers {
    support?: boolean;
    prolonged?: boolean;
    reverse?: boolean;
    notSelf?: boolean;
    double?: boolean;
    fromCentre?: boolean;
    anchorMod?: 'back' | 'center' | 'forward';
    /** A whole-board (`all`) pattern that strikes only the enemies the caster could target;
     *  `targetableEnemies` (positionalBinding.ts) is the single source of truth for who that is.
     *  Set by a `targetable` name token (`Pattern-All-Targetable`). */
    targetable?: boolean;
}

export interface ParsedPattern {
    raw: string;
    shape: PatternShape;
    range: number | 'all' | 'lane';
    modifiers: PatternModifiers;
}

export interface SkillTargeting {
    target: ParsedTarget;
    pattern: ParsedPattern;
}

export interface ShipTargeting {
    active?: SkillTargeting;
    charged?: SkillTargeting;
}

export interface TargetingCsvRow {
    name: string;
    activeTarget: string;
    activePattern: string;
    chargedTarget: string;
    chargedPattern: string;
}

/**
 * Parses the raw text of docs/ship-targeting.csv into rows.
 * NOTE: ship-targeting.csv has no quoted fields or embedded commas, so a naive
 * comma split is safe. Keep this the single source of truth for that assumption.
 */
export function parseTargetingCsv(csvText: string): TargetingCsvRow[] {
    return csvText
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0)
        .slice(1) // drop header
        .map((line, i) => {
            const parts = line.split(',');
            if (parts.length !== 5) {
                throw new Error(
                    `Malformed ship-targeting.csv row ${i + 2}: expected 5 columns, got ${parts.length}: "${line}"`
                );
            }
            const [name, activeTarget, activePattern, chargedTarget, chargedPattern] = parts;
            return {
                name: (name ?? '').trim(),
                activeTarget: (activeTarget ?? '').trim(),
                activePattern: (activePattern ?? '').trim(),
                chargedTarget: (chargedTarget ?? '').trim(),
                chargedPattern: (chargedPattern ?? '').trim(),
            };
        });
}

// ---------------------------------------------------------------------------
// Target axis
// ---------------------------------------------------------------------------

const TARGET_MAP: Record<string, { side: TargetSide; selection: TargetSelection }> = {
    front: { side: 'enemy', selection: 'front' },
    back: { side: 'enemy', selection: 'back' },
    skip: { side: 'enemy', selection: 'skip' },
    all: { side: 'enemy', selection: 'all' },
    'row-most': { side: 'enemy', selection: 'row-most' },
    'row-least': { side: 'enemy', selection: 'row-least' },
    'marked-or-front': { side: 'enemy', selection: 'marked' },
    'front-skip-defenders': { side: 'enemy', selection: 'front-skip-defenders' },
    'front-unmarked': { side: 'enemy', selection: 'front-unmarked' },
    allies: { side: 'ally', selection: 'team' },
    'all-allies': { side: 'ally', selection: 'all' },
    'other-allies': { side: 'ally', selection: 'others' },
    self: { side: 'ally', selection: 'self' },
};

/** Every value `parseTarget` accepts. Anything else throws, so a UI offering a
 *  target choice must derive its options from this rather than restating them. */
export const TARGET_VALUES: readonly string[] = Object.keys(TARGET_MAP);

export function parseTarget(raw: string): ParsedTarget {
    const key = raw.trim().toLowerCase();
    const mapped = TARGET_MAP[key];
    if (!mapped) {
        throw new Error(`Unknown target value: "${raw}"`);
    }
    return { raw, side: mapped.side, selection: mapped.selection };
}

// ---------------------------------------------------------------------------
// Pattern axis
// ---------------------------------------------------------------------------

// Known modifier/meta tokens that can appear in the body without being a shape.
const KNOWN_NON_SHAPE_TOKENS = new Set([
    'support',
    'prolonged',
    'reverse',
    'not',
    'self',
    'from',
    'centre',
    'center',
    'back',
    'forward',
    'double',
    'whole',
    'lane',
    'targetable',
]);

// Every token a shape rule in `detectShape` keys on, plus the range keyword. A pattern-name token
// outside this set and `KNOWN_NON_SHAPE_TOKENS` (and not a number) makes `parsePattern` throw,
// so a new official name is never silently read as whatever shape it also mentions.
const SHAPE_TOKENS = new Set([
    'backline',
    'scattershot',
    'pickaxe',
    'cone',
    'cross',
    'curve',
    'circle',
    'horseshoe',
    'wings',
    'root',
    'split',
    'burst',
    'line',
    'base',
    'row',
    'all',
    'range',
]);

function assertKnownTokens(lower: string): void {
    const unknown = lower
        .split('-')
        .filter(
            (t) =>
                t.length > 0 &&
                !/^\d+$/.test(t) &&
                !SHAPE_TOKENS.has(t) &&
                !KNOWN_NON_SHAPE_TOKENS.has(t)
        );
    if (unknown.length > 0) {
        throw new Error(`Unknown pattern token "${unknown.join('", "')}" in: "${lower}"`);
    }
}

// Shape detection is presence-based (not positional) and ORDER-SENSITIVE:
// check 'backline' before any 'line'/'back' rule so it isn't mis-split.
function detectShape(lower: string): PatternShape {
    if (/backline/.test(lower)) return 'backline';
    if (/scattershot/.test(lower)) return 'scattershot';
    if (/pickaxe/.test(lower)) return 'pickaxe';
    if (/cone/.test(lower)) return 'cone';
    if (/cross/.test(lower)) return 'cross';
    if (/curve/.test(lower)) return 'curve';
    if (/circle/.test(lower)) return 'circle';
    if (/horseshoe/.test(lower)) return 'horseshoe';
    if (/wings/.test(lower)) return 'wings';
    if (/root/.test(lower)) return 'root';
    if (/split/.test(lower)) return 'split';
    if (/burst/.test(lower)) return 'burst';
    if (/line/.test(lower)) return 'line';
    if (/base/.test(lower)) return 'base';
    if (/(^|-)row($|-)/.test(lower)) return 'row';
    // standalone "all" shape (Pattern-All, Pattern-Support-All) with no other shape token
    if (/(^|-)all($|-)/.test(lower)) return 'all';
    // pure range shape (Pattern-Range-N): only when all remaining tokens are known
    if (/range-\d+/.test(lower)) {
        // Strip the range-N segment and split remaining tokens
        const withoutRange = lower.replace(/range-\d+/, '').replace(/^-|-$/, '');
        const unknownTokens = withoutRange
            .split('-')
            .filter((t) => t.length > 0 && !KNOWN_NON_SHAPE_TOKENS.has(t));
        if (unknownTokens.length === 0) return 'range';
    }
    throw new Error(`Unknown pattern shape in: "${lower}"`);
}

export function parsePattern(raw: string): ParsedPattern {
    // Normalize: fix the "Patern" typo, turn "Prolonged_Cone" into "Prolonged-Cone".
    const normalized = raw
        .trim()
        .replace(/^Patern-/i, 'Pattern-')
        .replace(/_/g, '-');
    const body = normalized.replace(/^Pattern-/i, '');
    const lower = body.toLowerCase();

    const modifiers: PatternModifiers = {};
    if (/(^|-)support(-|$)/.test(lower)) modifiers.support = true;
    if (/(^|-)prolonged(-|$)/.test(lower)) modifiers.prolonged = true;
    if (/(^|-)reverse(-|$)/.test(lower)) modifiers.reverse = true;
    if (/not-self/.test(lower)) modifiers.notSelf = true;
    if (/(^|-)double(-|$)/.test(lower)) modifiers.double = true;
    // British spelling only — the corpus uses "from-centre"; a future "from-center" would need adding here.
    if (/from-centre/.test(lower)) modifiers.fromCentre = true;
    // anchor modifier (mutually exclusive); 'back' must not fire on 'backline'
    if (/(^|-)back(-|$)/.test(lower)) modifiers.anchorMod = 'back';
    else if (/(^|-)center(-|$)/.test(lower)) modifiers.anchorMod = 'center';
    else if (/(^|-)forward(-|$)/.test(lower)) modifiers.anchorMod = 'forward';

    let range: number | 'all' | 'lane';
    const rangeMatch = lower.match(/range-(\d+)/);
    if (rangeMatch) {
        range = parseInt(rangeMatch[1], 10);
    } else if (/whole-lane/.test(lower)) {
        range = 'lane';
    } else if (/(^|-)all($|-)/.test(lower)) {
        range = 'all';
    } else {
        // Pattern-Base / Pattern-Base-Support — no range token, point-blank.
        range = 0;
    }

    const shape = detectShape(lower);
    assertKnownTokens(lower);
    if (/(^|-)targetable(-|$)/.test(lower)) {
        if (shape !== 'all') {
            throw new Error(`A targetable token needs a whole-board (All) pattern: "${lower}"`);
        }
        modifiers.targetable = true;
    }

    return { raw, shape, range, modifiers };
}

// ---------------------------------------------------------------------------
// Per-skill and per-ship
// ---------------------------------------------------------------------------

export function parseSkillTargeting(target: string, pattern: string): SkillTargeting {
    return { target: parseTarget(target), pattern: parsePattern(pattern) };
}

export function parseShipTargeting(
    ship: Pick<
        Ship,
        'activeTarget' | 'activePattern' | 'chargedTarget' | 'chargedPattern' | 'chargeSkillCharge'
    >
): ShipTargeting {
    const result: ShipTargeting = {};

    if (ship.activeTarget && ship.activePattern) {
        result.active = parseSkillTargeting(ship.activeTarget, ship.activePattern);
    }

    // Charged columns are a per-column override: the data only fills a charged
    // field when it differs from active, so a charged skill that differs in only
    // ONE axis (e.g. a different target but the same pattern) fills just that
    // column. Merge per-column, falling back to active for the unfilled axis.
    const chargedTarget = ship.chargedTarget || ship.activeTarget;
    const chargedPattern = ship.chargedPattern || ship.activePattern;
    if ((ship.chargedTarget || ship.chargedPattern) && chargedTarget && chargedPattern) {
        result.charged = parseSkillTargeting(chargedTarget, chargedPattern);
    } else if (result.active && ship.chargeSkillCharge != null) {
        // Both charged columns empty = "charged targets the same as active"; only
        // inherit when the ship actually has a charged skill.
        result.charged = result.active;
    }

    return result;
}
