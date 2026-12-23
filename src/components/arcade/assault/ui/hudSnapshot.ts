import { ABILITIES } from '../../../../utils/arcade/assault/abilities';
import { bossEnemy } from '../../../../utils/arcade/assault/boss';
import { COMBO_SECONDS, ROLL_COOLDOWN } from '../../../../utils/arcade/assault/constants';
import { sectorAt } from '../../../../utils/arcade/assault/sectors';
import type {
    AbilityKind,
    AssaultStage,
    AssaultState,
    BossPattern,
    ContractKind,
} from '../../../../utils/arcade/assault/types';

/** A weapon of the boss as `BossSnapshot.parts` spells it: the pattern, then + or -. */
type PartCode = `${BossPattern}${'+' | '-'}`;

export interface BossSnapshot {
    name: string;
    /** Hull left, 0..1. */
    hp: number;
    /** Its weapons, `+` for one that still stands and `-` for one that is gone, separated by
     *  spaces. One string, so a boss bar whose weapons have not changed does not render. */
    parts: string;
    enraged: boolean;
}

export interface BossPart {
    pattern: BossPattern;
    standing: boolean;
}

/** What the HUD shows of a run. Shares are 0..1 and rounded to steps too small to see, so a
 *  widget whose numbers have not visibly changed gets the same props and does not render. */
export interface HudSnapshot {
    score: number;
    multiplier: number;
    combo: number;
    comboLeft: number;
    hull: number;
    maxHull: number;
    shield: number;
    maxShield: number;
    ability: AbilityKind;
    charge: number;
    /** What is left of the running ability; 0 when none runs. */
    abilityLeft: number;
    /** 1 when a barrel roll is available. */
    rollReady: number;
    /** Counters landed so far. */
    counters: number;
    painted: number;
    lockSlots: number;
    stage: AssaultStage;
    /** Counts up from 0 through every sector flown. */
    sector: number;
    /** Waves sent in so far, of `waves`. */
    wave: number;
    waves: number;
    contract: ContractKind | null;
    /** The scenery has gone dark around an enraged boss. */
    blackout: boolean;
    /** Null outside the boss fight itself. */
    boss: BossSnapshot | null;
}

/** `value` on a scale of 0..1 in `steps` steps; anything short of full stays short of 1. */
function share(value: number, steps: number): number {
    if (!(value > 0)) return 0;
    return value >= 1 ? 1 : Math.floor(value * steps) / steps;
}

/** The boss's weapons in the order of its hardpoints, each standing while its node does. */
function partCodes(state: AssaultState): string {
    const standing = new Set<BossPattern | null>();
    for (const e of state.enemies) if (e.kind === 'node' && e.hp > 0) standing.add(e.pattern);
    return sectorAt(state.sector)
        .hardpoints.map(({ pattern: p }): PartCode => `${p}${standing.has(p) ? '+' : '-'}`)
        .join(' ');
}

/** `BossSnapshot.parts`, taken apart. */
export const bossParts = (parts: string): BossPart[] =>
    parts
        .split(' ')
        .filter(Boolean)
        .map((code) => ({
            pattern: code.slice(0, -1) as BossPattern,
            standing: code.endsWith('+'),
        }));

function bossSnapshot(state: AssaultState): BossSnapshot | null {
    if (state.stage !== 'boss' || !state.boss) return null;
    const enemy = bossEnemy(state);
    if (!enemy) return null;
    return {
        name: sectorAt(state.sector).cast.boss.name,
        hp: Math.ceil(Math.max(0, enemy.hp / enemy.maxHp) * 200) / 200,
        parts: partCodes(state),
        enraged: state.boss.enraged,
    };
}

export function hudSnapshot(state: AssaultState): HudSnapshot {
    const { player, loadout } = state;
    const boss = bossSnapshot(state);
    return {
        score: Math.floor(state.score),
        multiplier: state.multiplier,
        combo: state.combo,
        comboLeft: state.combo > 0 ? share(state.comboTime / COMBO_SECONDS, 60) : 0,
        hull: Math.max(0, Math.ceil(player.hull)),
        maxHull: Math.round(player.maxHull),
        shield: Math.max(0, Math.ceil(player.shield)),
        maxShield: Math.round(player.maxShield),
        ability: state.ability,
        charge: share(player.charge, 100),
        abilityLeft: share(player.abilityTime / ABILITIES[state.ability].seconds, 60),
        rollReady: share(1 - player.rollCooldown / (ROLL_COOLDOWN * loadout.rollCooldown), 20),
        counters: state.stats.counters,
        painted: state.painted.length,
        lockSlots: loadout.lockSlots,
        stage: state.stage,
        sector: state.sector,
        wave: state.wave,
        waves: sectorAt(state.sector).waves,
        contract: state.contract,
        blackout: boss?.enraged ?? false,
        boss,
    };
}
