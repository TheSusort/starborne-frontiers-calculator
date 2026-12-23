import { ARENA_X, ARENA_Y, ASSAULT_STEP, BOSS_Z } from '../constants';
import { chaseAim, createAssault, stepAssault, type AssaultOptions } from '../sim';
import type {
    AssaultEvent,
    AssaultInput,
    AssaultState,
    Enemy,
    EnemyKind,
    EnemyShot,
    PlayerShot,
    Vec3,
} from '../types';
import { spawnBoss } from '../boss';
import { spawnEnemy } from '../spawn';

/** Pushes every spawn timer out of reach, so only what a test places is on the field. */
export function hush(s: AssaultState): void {
    s.waveIn = 1e9;
    s.hazardIn = 1e9;
    s.ringIn = 1e9;
}

/** A run that never spawns, never crits, and whose cannons stay silent unless `guns` is set. */
export function quiet(options: Partial<AssaultOptions> & { guns?: boolean } = {}): AssaultState {
    const s = createAssault({ seed: 1, ability: 'lance', wingmen: 0, ...options });
    hush(s);
    s.loadout.critChance = 0;
    if (!options.guns) s.player.fireIn = 1e9;
    return s;
}

/**
 * An input that leaves the ship where it is while the pointer ray runs through `at` (or straight
 * ahead).
 */
export function hold(
    s: AssaultState,
    extra: Partial<AssaultInput> & { at?: Vec3 } = {}
): AssaultInput {
    const nx = s.player.x / ARENA_X;
    const ny = s.player.y / ARENA_Y;
    const { at, ...rest } = extra;
    const ray = chaseAim(s, nx, ny);
    if (at) ray.aim = at;
    return { nx, ny, ...ray, paint: false, roll: 0, ability: false, ...rest };
}

/** An aim far off to a corner, which no target stands on. */
export const AWAY: Vec3 = { x: -400, y: 300, z: -70 };

/** Steps a hushed run once and returns what happened. */
export function tick(
    s: AssaultState,
    extra: Parameters<typeof hold>[1] = {},
    dt = ASSAULT_STEP
): AssaultEvent[] {
    hush(s);
    s.events.length = 0;
    stepAssault(s, hold(s, extra), dt);
    return s.events.splice(0);
}

/** Steps a hushed run for `seconds` of real time and returns everything that happened. */
export function run(
    s: AssaultState,
    seconds: number,
    extra: Parameters<typeof hold>[1] = {}
): AssaultEvent[] {
    const events: AssaultEvent[] = [];
    for (let i = 0; i < Math.round(seconds / ASSAULT_STEP); i++) events.push(...tick(s, extra));
    return events;
}

/** A target that never fires and, except for a seeker, stays put. */
export function still(s: AssaultState, kind: EnemyKind, x = 0, y = 0, z = -60, hp?: number): Enemy {
    const e = spawnEnemy(s, kind, { x, y, z }, null);
    if (hp !== undefined) e.hp = e.maxHp = hp;
    return e;
}

/** A player shot resting on (x, y, z), which hits whatever is there on the next step. */
export function bullet(
    s: AssaultState,
    at: Vec3,
    damage: number,
    extra: Partial<PlayerShot> = {}
): PlayerShot {
    const shot: PlayerShot = {
        x: at.x,
        y: at.y,
        z: at.z,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 1,
        damage,
        crit: false,
        pierce: 0,
        owner: 'player',
        hits: [],
        ...extra,
    };
    s.shots.push(shot);
    return shot;
}

/** Kills `e` with one shot and returns the events of that step. */
export function kill(s: AssaultState, e: Enemy): AssaultEvent[] {
    bullet(s, e, 1e6);
    return tick(s);
}

/** A hostile orb at rest at (x, y, z) unless given a velocity. */
export function orb(s: AssaultState, extra: Partial<EnemyShot> = {}): EnemyShot {
    const shot: EnemyShot = {
        id: s.nextId++,
        kind: 'orb',
        x: s.player.x,
        y: s.player.y,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        r: 0.62,
        damage: 14,
        grazed: false,
        from: 0,
        ...extra,
    };
    s.enemyShots.push(shot);
    return shot;
}

/** A fight with the sector's boss on its station, silent unless `loud`, and an invulnerable ship. */
export function fight(sector = 0, { loud = false } = {}): AssaultState {
    const s = quiet();
    s.sector = sector;
    spawnBoss(s);
    s.stage = 'boss';
    s.player.invulnerable = 1e9;
    s.boss!.age = 10;
    s.boss!.yaw = 0;
    if (!loud) for (const voice of s.boss!.voices) voice.rest = 1e9;
    Object.assign(bossOf(s), { x: 0, y: 6.5, z: BOSS_Z });
    tick(s);
    return s;
}
export const bossOf = (s: AssaultState) => s.enemies.find((e) => e.kind === 'boss')!;
export const nodesOf = (s: AssaultState) => s.enemies.filter((e) => e.kind === 'node');

/** The same fight with every node gone and the core open. */
export function bareFight(sector = 0, options: { loud?: boolean } = {}): AssaultState {
    const s = fight(sector, options);
    s.enemies = [bossOf(s)];
    tick(s);
    if (!options.loud) for (const voice of s.boss!.voices) voice.rest = 1e9;
    return s;
}

export const ofKind = <K extends AssaultEvent['kind']>(events: AssaultEvent[], kind: K) =>
    events.filter((e): e is Extract<AssaultEvent, { kind: K }> => e.kind === kind);
