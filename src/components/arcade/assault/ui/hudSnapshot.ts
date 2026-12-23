import { ABILITIES } from '../../../../utils/arcade/assault/abilities';
import { bossEnemy } from '../../../../utils/arcade/assault/boss';
import { COMBO_SECONDS, ROLL_COOLDOWN } from '../../../../utils/arcade/assault/constants';
import { sectorAt } from '../../../../utils/arcade/assault/sectors';
import type {
    AbilityKind,
    AssaultStage,
    AssaultState,
} from '../../../../utils/arcade/assault/types';

export interface BossSnapshot {
    name: string;
    title: string;
    /** Hull left, 0..1. */
    hp: number;
    /** Nodes still shielding it. */
    nodes: number;
    enraged: boolean;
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
    painted: number;
    lockSlots: number;
    stage: AssaultStage;
    /** Counts up from 0 through every sector flown. */
    sector: number;
    /** Waves sent in so far, of `waves`. */
    wave: number;
    waves: number;
    /** Null outside the boss fight itself. */
    boss: BossSnapshot | null;
}

/** `value` on a scale of 0..1 in `steps` steps; anything short of full stays short of 1. */
function share(value: number, steps: number): number {
    if (!(value > 0)) return 0;
    return value >= 1 ? 1 : Math.floor(value * steps) / steps;
}

function bossSnapshot(state: AssaultState): BossSnapshot | null {
    if (state.stage !== 'boss' || !state.boss) return null;
    const enemy = bossEnemy(state);
    if (!enemy) return null;
    const sector = sectorAt(state.sector);
    return {
        name: sector.cast.boss.name,
        title: sector.bossTitle,
        hp: Math.ceil(Math.max(0, enemy.hp / enemy.maxHp) * 200) / 200,
        nodes: state.enemies.filter((e) => e.kind === 'node' && e.hp > 0).length,
        enraged: state.boss.enraged,
    };
}

export function hudSnapshot(state: AssaultState): HudSnapshot {
    const { player, loadout } = state;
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
        painted: state.painted.length,
        lockSlots: loadout.lockSlots,
        stage: state.stage,
        sector: state.sector,
        wave: state.wave,
        waves: sectorAt(state.sector).waves,
        boss: bossSnapshot(state),
    };
}
