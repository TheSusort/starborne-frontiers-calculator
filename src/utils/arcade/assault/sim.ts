import { nextRandom } from '../rng';
import {
    ABILITIES,
    BASTION_RADIUS,
    LANCE_DPS,
    LANCE_RADIUS,
    LANCE_TRACKING,
    SWARM_HEAL,
    SWARM_INTERVAL,
    SWARM_MISSILE,
} from './abilities';
import { spawnBoss, stepBoss } from './boss';
import {
    blast,
    chainBlast,
    damageEnemy,
    fireShot,
    gainCharge,
    gainShield,
    hurtPlayer,
    launchMissile,
    passTime,
    repairHull,
    setCombo,
    setStage,
    slowDown,
    addScore,
} from './combat';
import {
    AIM_DEPTH,
    ARENA_X,
    ARENA_Y,
    ASSIST_SPREAD,
    BEHIND_Z,
    BLAST_SHARE,
    CAMERA_BACK,
    CAMERA_FOV,
    CLEARED_SECONDS,
    COMBO_PER_STEP,
    COMBO_SECONDS,
    COUNTER_MISSILES,
    COUNTER_WINDOW,
    CRUISE_SPEED,
    DEATH_SECONDS,
    FIRE_INTERVAL,
    GRAZE_POINTS,
    GRAZE_RADIUS,
    LOCK_SPREAD,
    MISSILE_DAMAGE,
    MISSILE_DELAY,
    MISSILE_SPEED,
    PLAYER_RADIUS,
    REFLECT_DAMAGE,
    REFLECT_SPEED,
    ROLL_COOLDOWN,
    ROLL_PUSH,
    ROLL_SECONDS,
    SALVO_STAGGER,
    SHARD_POINTS,
    SHIELD_DELAY,
    SHOT_DAMAGE,
    SHOT_SPEED,
    SIDE_GUN_SHARE,
    WARNING_SECONDS,
    WING_DAMAGE,
    WING_INTERVAL,
} from './constants';
import { FORK_SECONDS, graze, makeFork, pullNow, stepBeams, stepHazards } from './hazards';
import { breakOff, pathPoint, smooth } from './paths';
import { difficultyAt, sectorAt } from './sectors';
import { ELITE_FIRE, fireEnemyShot, isElite } from './spawn';
import {
    abilityActive,
    again,
    approach,
    crossed,
    deflecting,
    direction,
    dist2,
    hostileScale,
    isBig,
    isShielded,
    lead,
    nearestTarget,
    offRay,
    rollAge,
    targetable,
    targetOnRay,
    untouchable,
} from './targeting';
import type {
    AbilityKind,
    AssaultInput,
    AssaultResult,
    AssaultState,
    Enemy,
    EnemyShot,
    Missile,
    PlayerShot,
    Vec3,
} from './types';
import { baseHull, baseLoadout, baseShield } from './upgrades';
import { spawnWave } from './waves';

export { gravityPull } from './hazards';
export { hurtPlayer, slowDown } from './combat';
export { abilityActive, deflecting, isShielded, targetOnRay, untouchable } from './targeting';

export interface AssaultOptions {
    seed: number;
    ability: AbilityKind;
    /** 0, 1 or 2. */
    wingmen: number;
}

/** Seconds from entering a sector, or passing its fork, to its first wave. */
const FIRST_WAVE_SECONDS = 1.2;

/** The part of a run that no sector hands on to the next: an empty sky and a ship at the middle of
 *  the arena with its timers at rest. */
function freshField(wingmen: number) {
    return {
        stage: 'waves',
        stageAge: 0,
        slowTime: 0,
        slowScale: 1,
        slowEase: 0,
        speed: CRUISE_SPEED,
        wingmen: Array.from({ length: wingmen }, (_, i) => ({
            x: i === 0 ? -WING_OFFSET : WING_OFFSET,
            y: -0.8,
            fireIn: 1 + i * 0.2,
        })),
        painted: [],
        lockIn: 0,
        salvoCooldown: 0,
        launching: [],
        launchIn: 0,
        salvoKills: 0,
        lanceAt: { x: 0, y: 0, z: -AIM_DEPTH },
        enemies: [],
        shots: [],
        missiles: [],
        enemyShots: [],
        asteroids: [],
        spars: [],
        rings: [],
        beams: [],
        pickups: [],
        boss: null,
        blastIn: null,
        blastAt: { x: 0, y: 0, z: 0 },
        contract: null,
        fork: null,
        wave: 0,
        waveIn: FIRST_WAVE_SECONDS,
        hazardIn: 5,
        ringIn: 7,
        ringChain: 0,
        comboTime: COMBO_SECONDS,
    } satisfies Partial<AssaultState>;
}

const restedShip = {
    x: 0,
    y: -1,
    vx: 0,
    vy: 0,
    sinceHit: 99,
    roll: 0,
    rollDir: 1,
    rollCooldown: 0,
    countered: false,
    invulnerable: 0,
    fireIn: 0.5,
    muzzle: 0,
    abilityTime: 0,
} as const;

export function createAssault({ seed, ability, wingmen }: AssaultOptions): AssaultState {
    const hull = baseHull(ability);
    const shield = baseShield();
    const drafts = { rngState: (seed ^ 0x5bd1e995) >>> 0 };
    nextRandom(drafts);
    return {
        ...freshField(wingmen),
        seed: seed >>> 0,
        rngState: seed >>> 0,
        ability,
        sector: 0,
        time: 0,
        distance: 0,
        player: {
            ...restedShip,
            hull,
            maxHull: hull,
            shield,
            maxShield: shield,
            charge: 0.35,
        },
        loadout: baseLoadout(ability),
        upgrades: [],
        salvoStagger: SALVO_STAGGER,
        stats: {
            salvos: 0,
            bestSalvo: 0,
            rolls: 0,
            reflects: 0,
            counters: 0,
            abilities: 0,
            readySeconds: 0,
            readySince: 0,
            contracts: 0,
            lastHit: null,
        },
        draftRng: drafts.rngState,
        formation: null,
        score: 0,
        kills: 0,
        grazes: 0,
        combo: 0,
        multiplier: 1,
        bestMultiplier: 1,
        bossesDown: 0,
        nextId: 1,
        events: [],
    };
}

export function assaultResult(s: AssaultState): AssaultResult {
    return {
        score: Math.floor(s.score),
        sector: s.sector + 1,
        kills: s.kills,
        grazes: s.grazes,
        bestMultiplier: s.bestMultiplier,
        bossesDown: s.bossesDown,
        seconds: Math.floor(s.time),
        stats: { ...s.stats },
    };
}

/** True once the cleared sector's send-off has played and the next draft can open. */
export const sectorComplete = (s: AssaultState): boolean =>
    s.stage === 'cleared' && s.stageAge >= CLEARED_SECONDS;
/** True once the ship's destruction has played out. */
export const runOver = (s: AssaultState): boolean =>
    s.stage === 'dead' && s.stageAge >= DEATH_SECONDS;

/** Puts the run at the start of the sector `state.sector`, before its fork. */
export function beginSector(s: AssaultState): void {
    Object.assign(s, freshField(s.wingmen.length));
    Object.assign(s.player, restedShip);
    s.fork = makeFork(s);
    if (!s.fork) return;
    s.waveIn = FORK_SECONDS + FIRST_WAVE_SECONDS;
    s.events.push({ kind: 'fork', contract: s.fork.contract });
}

/** Moves a cleared run on to its next sector; upgrades, hull, shield, charge, combo and score
 *  carry over. */
export function enterNextSector(s: AssaultState): void {
    s.sector++;
    beginSector(s);
}

// ------------------------------------------------------------------------------------- the ship

const clamp1 = (n: number) => Math.max(-1, Math.min(1, n));

/** Stiffness of the spring that draws the ship to the pointer, and its share of critical
 *  damping. */
const STEER = 62;
const STEER_DAMPING = 0.86;

/** What the 'bare' contract leaves of the shield's recharge. */
const BARE_RECHARGE = 1 / 2;

/** Moves a value on a damped spring towards `to` for `dt`, exactly, whatever the step. */
function spring(x: number, v: number, to: number, stiffness: number, dt: number): [number, number] {
    const w = Math.sqrt(stiffness);
    const a = STEER_DAMPING * w;
    const wd = w * Math.sqrt(1 - STEER_DAMPING ** 2);
    const u = x - to;
    const fade = Math.exp(-a * dt);
    const c = Math.cos(wd * dt);
    const n = Math.sin(wd * dt);
    return [
        to + fade * (u * c + ((v + a * u) / wd) * n),
        fade * (v * c - ((a * v + stiffness * u) / wd) * n),
    ];
}

function stepPlayer(s: AssaultState, input: AssaultInput, dt: number): void {
    const p = s.player;
    const { loadout: l } = s;
    const pull = pullNow(s);
    const tx = clamp1(input.nx) * ARENA_X + pull.x;
    const ty = clamp1(input.ny) * ARENA_Y + pull.y;
    [p.x, p.vx] = spring(p.x, p.vx, tx, STEER * l.handling, dt);
    [p.y, p.vy] = spring(p.y, p.vy, ty, STEER * l.handling, dt);
    p.x = Math.max(-ARENA_X - 1.5, Math.min(ARENA_X + 1.5, p.x));
    p.y = Math.max(-ARENA_Y - 1, Math.min(ARENA_Y + 1, p.y));

    p.roll = Math.max(0, p.roll - dt);
    p.invulnerable = Math.max(0, p.invulnerable - dt);
    p.sinceHit += dt;
    if (p.rollCooldown > 0) {
        p.rollCooldown = Math.max(0, p.rollCooldown - dt);
        if (p.rollCooldown === 0) s.events.push({ kind: 'roll-ready' });
    }
    if (input.roll !== 0 && p.rollCooldown <= 0) {
        p.roll = ROLL_SECONDS;
        p.rollDir = input.roll;
        p.rollCooldown = ROLL_COOLDOWN * l.rollCooldown;
        p.countered = false;
        p.vx += input.roll * ROLL_PUSH;
        // Rolling draws on the shield's power: it recharges only once the ship flies level.
        p.sinceHit = 0;
        s.stats.rolls++;
        s.events.push({ kind: 'roll', dir: input.roll });
    }
    const pace = s.contract === 'bare' ? BARE_RECHARGE : 1;
    if (p.sinceHit > SHIELD_DELAY) gainShield(s, l.shieldRegen * pace * dt);

    if (p.abilityTime > 0) {
        p.abilityTime -= dt;
        if (p.abilityTime <= 0) {
            p.abilityTime = 0;
            s.events.push({ kind: 'ability-end', ability: s.ability });
        }
        return;
    }
    if (p.charge < 1 || s.stage === 'cleared') return;
    if (input.ability) {
        p.charge = 0;
        p.abilityTime = ABILITIES[s.ability].seconds;
        s.stats.abilities++;
        s.stats.readySince = 0;
        s.lanceAt = { ...input.aim };
        if (s.ability === 'swarm') repairHull(s, SWARM_HEAL);
        s.events.push({ kind: 'ability', ability: s.ability });
    } else {
        s.stats.readySeconds += dt;
        s.stats.readySince += dt;
    }
}

// ------------------------------------------------------------------------------------ the guns

function fireCannons(s: AssaultState, input: AssaultInput): void {
    const p = s.player;
    const { loadout: l } = s;
    p.muzzle = p.muzzle === 0 ? 1 : 0;
    const from = { x: p.x + (p.muzzle === 0 ? -0.75 : 0.75), y: p.y - 0.1, z: -1.4 };
    const target = targetOnRay(s, input, ASSIST_SPREAD);
    const dir = direction(from, target ? lead(s, from, target, SHOT_SPEED) : input.aim);
    const damage = SHOT_DAMAGE * l.damage * (1 + l.revenge * (1 - p.hull / p.maxHull));
    fireShot(s, from, dir, damage, 'player');
    for (let i = 1; i <= l.sideGuns; i++) {
        for (const sgn of [-1, 1]) {
            const yaw = sgn * 0.055 * i;
            const side = {
                x: dir.x * Math.cos(yaw) - dir.z * Math.sin(yaw),
                y: dir.y,
                z: dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw),
            };
            fireShot(s, { ...from, x: p.x + sgn * 1.2 }, side, damage * SIDE_GUN_SHARE, 'player');
        }
    }
    s.events.push({ kind: 'shot' });
}

function burnLance(s: AssaultState, input: AssaultInput, dt: number): void {
    const from = { x: s.player.x, y: s.player.y, z: 0 };
    // It bends towards the target under the pointer, and swings from one to the next.
    const target = targetOnRay(s, input, LOCK_SPREAD);
    let to = input.aim;
    if (target) {
        const k = AIM_DEPTH / Math.max(4, -target.z);
        to = {
            x: from.x + (target.x - from.x) * k,
            y: from.y + (target.y - from.y) * k,
            z: -AIM_DEPTH,
        };
    }
    const swing = approach(LANCE_TRACKING, dt);
    s.lanceAt.x += (to.x - s.lanceAt.x) * swing;
    s.lanceAt.y += (to.y - s.lanceAt.y) * swing;
    const dir = direction(from, s.lanceAt);
    for (const e of s.enemies) {
        if (e.age < 0 || e.hp <= 0) continue;
        const { depth, off } = offRay(from, dir, e);
        if (depth < 0 || off > LANCE_RADIUS + Math.min(e.rx, e.ry)) continue;
        damageEnemy(s, e, LANCE_DPS * s.loadout.damage * dt, e, { quiet: true });
    }
    s.enemyShots = s.enemyShots.filter((b) => offRay(from, dir, b).off > LANCE_RADIUS + 1);
    for (const a of s.asteroids) {
        const { depth, off } = offRay(from, dir, a);
        if (depth > 0 && off < LANCE_RADIUS + a.r) a.hp -= LANCE_DPS * dt;
    }
}

/** How far to the sides of the ship its wingmen fly. */
const WING_OFFSET = 5.4;

function stepWingmen(s: AssaultState, dt: number): void {
    const p = s.player;
    s.wingmen.forEach((w, i) => {
        const sgn = i === 0 ? -1 : 1;
        const wx = p.x * 0.72 + sgn * WING_OFFSET;
        const wy = p.y * 0.72 - 0.2 + Math.sin(s.time * 1.3 + i * 2) * 0.7;
        const close = approach(3.4, dt);
        w.x += (wx - w.x) * close;
        w.y += (wy - w.y) * close;
        w.fireIn -= dt;
        if (s.stage === 'cleared' || w.fireIn > 0) return;
        const from = { x: w.x, y: w.y, z: 1.6 };
        const target = nearestTarget(s, from);
        if (!target) return;
        w.fireIn = again(w.fireIn, dt, WING_INTERVAL);
        fireShot(s, from, direction(from, lead(s, from, target, SHOT_SPEED)), WING_DAMAGE, 'wing');
    });
}

function stepGuns(s: AssaultState, input: AssaultInput, dt: number): void {
    const p = s.player;
    const { loadout: l } = s;
    p.fireIn -= dt;
    if (s.stage !== 'cleared' && !abilityActive(s, 'lance') && p.fireIn <= 0) {
        p.fireIn = again(p.fireIn, dt, FIRE_INTERVAL / l.fireRate);
        fireCannons(s, input);
    }
    if (abilityActive(s, 'lance')) burnLance(s, input, dt);
    if (abilityActive(s, 'swarm') && s.launching.length === 0) {
        s.launchIn -= dt;
        if (s.launchIn <= 0) {
            s.launchIn = again(s.launchIn, dt, SWARM_INTERVAL);
            const targets = s.enemies.filter((e) => targetable(s, e));
            const target = targets[Math.floor(nextRandom(s) * targets.length)];
            const damage = MISSILE_DAMAGE * SWARM_MISSILE * l.missileDamage;
            if (target) launchMissile(s, target.id, damage, false);
        }
    }
    stepWingmen(s, dt);
}

/** Sends the missiles of one salvo on their way; they leave `salvoStagger` apart. */
function startSalvo(s: AssaultState, targets: readonly number[]): void {
    s.launching.push(...targets);
    s.salvoKills = 0;
    s.launchIn = 0;
}

function stepLocks(s: AssaultState, input: AssaultInput, dt: number): void {
    const { loadout: l } = s;
    s.salvoCooldown = Math.max(0, s.salvoCooldown - dt);
    s.lockIn -= dt;
    if (s.painted.length > 0) {
        s.painted = s.painted.filter((id) => s.enemies.some((e) => e.id === id && e.hp > 0));
    }

    if (input.paint && s.salvoCooldown <= 0 && s.stage !== 'cleared') {
        if (s.lockIn <= 0 && s.painted.length < l.lockSlots) {
            const room = (e: Enemy) => e.locks < (isBig(e) ? l.bigLocks : 1);
            const target = targetOnRay(s, input, LOCK_SPREAD, room);
            if (target) {
                target.locks++;
                s.painted.push(target.id);
                s.lockIn = again(s.lockIn, dt, l.lockInterval * (isBig(target) ? 2 : 1));
                s.events.push({ kind: 'lock', count: s.painted.length });
            }
        }
    } else if (!input.paint && s.painted.length > 0) {
        s.stats.salvos++;
        s.events.push({ kind: 'salvo', count: s.painted.length });
        startSalvo(s, s.painted);
        s.painted = [];
        s.salvoCooldown = l.salvoCooldown;
        for (const e of s.enemies) e.locks = 0;
    }
    if (s.launching.length === 0) return;
    s.launchIn -= dt;
    if (s.launchIn > 0) return;
    const id = s.launching.shift();
    if (id !== undefined) launchMissile(s, id, MISSILE_DAMAGE * l.missileDamage, true);
    s.launchIn = again(s.launchIn, dt, s.salvoStagger);
}

/** The most missiles a Counter launches. */
const COUNTER_MOST = 12;

/** A shot turned back in a roll's first instant: time slows, everything that has fired is locked
 *  and a salvo leaves for it at once, and the multiplier takes a step. */
function counter(s: AssaultState, shot: EnemyShot): void {
    s.player.countered = true;
    s.stats.counters++;
    const shooters = new Set([shot.from, ...s.enemyShots.map((b) => b.from)]);
    let targets = s.enemies.filter((e) => shooters.has(e.id) && targetable(s, e));
    if (targets.length === 0) {
        const nearest = nearestTarget(s, { x: shot.x, y: shot.y, z: shot.z });
        targets = nearest ? [nearest] : [];
    }
    if (targets.length > 0) {
        const n = Math.min(COUNTER_MOST, Math.max(COUNTER_MISSILES, targets.length));
        startSalvo(
            s,
            Array.from({ length: n }, (_, i) => targets[i % targets.length].id)
        );
    }
    setCombo(s, s.combo + COMBO_PER_STEP);
    s.comboTime = COMBO_SECONDS;
    slowDown(s, 0.25, 0.25);
    s.events.push({ kind: 'counter', x: shot.x, y: shot.y, count: targets.length });
}

// ------------------------------------------------------------------------------------- enemies

const point: Vec3 = { x: 0, y: 0, z: 0 };
const SEEKER_SPEED = 48;
/** How fast an enemy's flash fades and a critical hit's push wears off, per second. */
const FLASH_FADE = 16;
const KICK_FADE = 10;
/** The share of its hit ellipsoid that an enemy rams the ship with. */
const CONTACT = 0.72;

/** Homes in on the ship, but turns too slowly at the end to follow a sharp dodge. */
function steerSeeker(s: AssaultState, e: Enemy, dt: number): void {
    const p = s.player;
    const turn = approach(e.z < -26 ? 4.5 : 0.5, dt);
    const eta = Math.max(0.35, -e.z / SEEKER_SPEED);
    e.vx += ((p.x - e.x) / eta - e.vx) * turn;
    e.vy += ((p.y - e.y) / eta - e.vy) * turn;
    e.vz = SEEKER_SPEED;
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.z += e.vz * dt;
}

/** Moves an enemy along its path, `kick` behind it; false once the path has ended. */
function followPath(e: Enemy, entered: boolean, dt: number): boolean {
    if (!e.path || !pathPoint(e.path, e.age, point)) return false;
    // Its velocity is the path's own, so aim does not chase the push of a hit.
    const z = e.z + e.kick;
    e.kick *= 1 - approach(KICK_FADE, dt);
    if (entered && dt > 0) {
        e.vx = (point.x - e.x) / dt;
        e.vy = (point.y - e.y) / dt;
        e.vz = (point.z - z) / dt;
    }
    e.x = point.x;
    e.y = point.y;
    e.z = point.z - e.kick;
    return true;
}

function stepEnemies(s: AssaultState, dt: number): void {
    const p = s.player;
    const d = difficultyAt(s.sector);
    for (const e of s.enemies) {
        e.flash = Math.max(0, e.flash - dt * FLASH_FADE);
        const entered = e.age >= 0;
        e.age += dt;
        if (e.age < 0 || e.hp <= 0) continue;
        if (e.path && !followPath(e, entered, dt)) {
            e.hp = 0;
            continue;
        }
        if (e.kind === 'seeker') steerSeeker(s, e, dt);
        // The boss moves its own nodes, and passes the camera the other way as it arrives.
        if (e.kind === 'boss' || e.kind === 'node') continue;
        if (e.z > BEHIND_Z) {
            e.hp = 0;
            continue;
        }
        const touching =
            s.stage !== 'dead' &&
            Math.abs(e.z) < e.rz * CONTACT + 0.5 &&
            Math.abs(e.x - p.x) < e.rx * CONTACT + PLAYER_RADIUS &&
            Math.abs(e.y - p.y) < e.ry * CONTACT + PLAYER_RADIUS;
        if (touching) {
            // Rolling or shielded, the ship rams; otherwise both get hurt.
            const ram = untouchable(s);
            hurtPlayer(s, 20 * d.damage, 'ram');
            if (ram || e.kind !== 'heavy') damageEnemy(s, e, 400, e, { quiet: true });
            continue;
        }
        fireAtPlayer(s, e, dt, d.fireRate * (isElite(s, e.kind) ? ELITE_FIRE : 1));
    }
    s.enemies = s.enemies.filter((e) => e.hp > 0);
}

function fireAtPlayer(s: AssaultState, e: Enemy, dt: number, fireRate: number): void {
    if (e.fire === 'none' || (s.stage !== 'waves' && s.stage !== 'boss')) return;
    e.fireIn -= dt;
    if (e.fireIn > 0 || e.z > -22 || e.z < -130) return;
    const p = s.player;
    switch (e.fire) {
        case 'single':
            fireEnemyShot(s, e, e, p.x, p.y, 40);
            e.fire = 'none';
            break;
        case 'burst':
            // Three quick needles that lead the ship a little, then a pause.
            fireEnemyShot(s, e, e, p.x + p.vx * 0.25, p.y + p.vy * 0.25, 58, 'needle');
            e.volley = (e.volley + 1) % 3;
            e.fireIn = again(e.fireIn, dt, e.volley === 0 ? 2.1 / fireRate : 0.13);
            break;
        case 'fan':
            for (let i = -2; i <= 2; i++) {
                fireEnemyShot(s, e, e, p.x + i * 3.2, p.y + (i % 2), 42);
            }
            e.fireIn = again(e.fireIn, dt, 1.8 / fireRate);
            break;
        case 'ring': {
            const n = 10;
            for (let i = 0; i < n; i++) {
                const a = (i / n) * Math.PI * 2 + s.time;
                fireEnemyShot(s, e, e, p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4, 38);
            }
            fireEnemyShot(s, e, e, p.x, p.y, 38);
            e.fireIn = again(e.fireIn, dt, 2.7 / fireRate);
            break;
        }
    }
    s.events.push({ kind: 'enemy-shot' });
}

// --------------------------------------------------------------------------------------- shots

/** What a cannon shot gains on every enemy's hit ellipsoid. */
const SHOT_REACH = 0.7;

/** Whether a shot is on its way to one of the boss's nodes: the shield round the hull opens for
 *  those, as some nodes sit deep inside it. */
function bound(s: AssaultState, b: PlayerShot): boolean {
    const dir = direction({ x: 0, y: 0, z: 0 }, { x: b.vx, y: b.vy, z: b.vz });
    return s.enemies.some((e) => {
        if (e.kind !== 'node' || e.hp <= 0) return false;
        const { depth, off } = offRay(b, dir, e);
        return depth > -e.rz && off < Math.max(e.rx, e.ry) + SHOT_REACH;
    });
}

/** Moves one shot and hits what it meets; false once it is spent. */
function stepShot(s: AssaultState, b: PlayerShot, dt: number): boolean {
    const mx = b.vx * dt;
    const my = b.vy * dt;
    const mz = b.vz * dt;
    b.x += mx;
    b.y += my;
    b.z += mz;
    b.life -= dt;
    for (const e of s.enemies) {
        if (e.age < 0 || e.hp <= 0 || b.hits.includes(e.id)) continue;
        if (!crossed(e, b, mx, my, mz, SHOT_REACH)) continue;
        if (e.kind === 'boss' && isShielded(s, e) && bound(s, b)) continue;
        damageEnemy(s, e, b.damage, b, { crit: b.crit });
        b.hits.push(e.id);
        if (b.pierce-- <= 0) return false;
        b.damage *= 1 + s.loadout.pierceGain;
    }
    for (const a of s.asteroids) {
        if (a.hp <= 0 || Math.sqrt(dist2(a, b)) > a.r + 0.6 - mz / 2) continue;
        a.hp -= b.damage;
        a.flash = 1;
        s.events.push({ kind: 'hit', x: b.x, y: b.y, z: b.z, crit: false, enemy: 'drone' });
        return false;
    }
    return b.life > 0;
}

function stepMissile(s: AssaultState, m: Missile, dt: number): boolean {
    m.age += dt;
    if (m.age > 4) return false;
    let target = s.enemies.find((e) => e.id === m.targetId && e.hp > 0) ?? null;
    if (!target) {
        // Its target is gone: it takes the next nearest.
        target = nearestTarget(s, m);
        if (target) m.targetId = target.id;
    }
    if (target && m.age > MISSILE_DELAY) {
        const dir = direction(m, lead(s, m, target, MISSILE_SPEED));
        const turn = approach(5 + m.age * 14, dt);
        const speed = MISSILE_SPEED * Math.min(1.2, 0.5 + m.age * 1.4);
        m.vx += (dir.x * speed - m.vx) * turn;
        m.vy += (dir.y * speed - m.vy) * turn;
        m.vz += (dir.z * speed - m.vz) * turn;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.z += m.vz * dt;
    if (!target) return m.z > -220;
    if (!crossed(target, m, m.vx * dt, m.vy * dt, m.vz * dt, 1.4)) return true;
    s.events.push({ kind: 'missile-hit', x: m.x, y: m.y, z: m.z });
    const at = { x: m.x, y: m.y, z: m.z };
    damageEnemy(s, target, m.damage, at, { salvo: m.salvo });
    if (target.hp <= 0) chainBlast(s, target, m.damage, m.salvo);
    blast(s, at, m.damage * BLAST_SHARE, m.salvo, target);
    return false;
}

/** How strongly a black hole's pull bends hostile shots, per second squared. */
const GRAVITY_BEND = 0.5;

function stepEnemyShots(s: AssaultState, dt: number): void {
    const p = s.player;
    const pull = pullNow(s);
    const reflectRadius = !deflecting(s)
        ? 0
        : abilityActive(s, 'bastion')
          ? BASTION_RADIUS
          : s.loadout.rollRadius;
    let countered: EnemyShot | null = null;
    s.enemyShots = s.enemyShots.filter((b) => {
        b.vx += pull.x * GRAVITY_BEND * dt;
        b.vy += pull.y * GRAVITY_BEND * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.z > BEHIND_Z) return false;
        if (s.stage === 'dead') return true;
        const near = Math.hypot(b.x - p.x, b.y - p.y);
        if (near < reflectRadius && Math.abs(b.z) < 3) {
            if (p.roll > 0 && !p.countered && rollAge(s) < COUNTER_WINDOW) countered ??= b;
            reflectShot(s, b);
            return false;
        }
        // Only a shot crossing the ship's plane can touch it.
        if (Math.abs(b.z) > 0.6 + (b.vz * dt) / 2) return true;
        if (near < b.r + PLAYER_RADIUS) return !hurtPlayer(s, b.damage, 'shot');
        if (near < GRAZE_RADIUS && !b.grazed) {
            b.grazed = true;
            graze(s, GRAZE_POINTS, b.x, b.y);
        }
        return true;
    });
    if (countered) counter(s, countered);
}

/** Sends a hostile shot back at the nearest enemy it can hurt. */
function reflectShot(s: AssaultState, at: Vec3): void {
    const { loadout: l } = s;
    s.stats.reflects++;
    s.events.push({ kind: 'reflect', x: at.x, y: at.y, z: at.z });
    const from = { x: at.x, y: at.y, z: -1 };
    const target = nearestTarget(s, from);
    const dir = target
        ? direction(from, lead(s, from, target, REFLECT_SPEED))
        : { x: 0, y: 0, z: -1 };
    fireShot(s, from, dir, REFLECT_DAMAGE * l.reflectDamage, 'reflected', REFLECT_SPEED);
    gainCharge(s, l.reflectCharge);
}

function stepPickups(s: AssaultState, dt: number): void {
    const p = s.player;
    const ship = { x: p.x, y: p.y, z: 0 };
    s.pickups = s.pickups.filter((k) => {
        k.age += dt;
        // They scatter first, then the ship draws them in.
        const pull = s.stage === 'dead' ? 0 : Math.min(1, Math.max(0, k.age - 0.35) * 1.6);
        const dir = direction(k, ship);
        const speed = (30 + 95 * pull) * pull;
        const turn = approach(1 + 9 * pull, dt);
        k.vx += (dir.x * speed - k.vx) * turn;
        k.vy += (dir.y * speed - k.vy) * turn;
        k.vz += (dir.z * speed + 16 * (1 - pull) - k.vz) * turn;
        k.x += k.vx * dt;
        k.y += k.vy * dt;
        k.z += k.vz * dt;
        if (s.stage !== 'dead' && dist2(k, ship) < 1.9 ** 2) {
            if (k.kind === 'shard') addScore(s, SHARD_POINTS);
            else if (k.kind === 'charge') gainCharge(s, 0.25);
            else repairHull(s, 18 * s.loadout.repairPower);
            s.events.push({ kind: 'pickup', pickup: k.kind });
            return false;
        }
        return k.z < BEHIND_Z && k.age < 8;
    });
}

// -------------------------------------------------------------------------------------- stages

/** The next wave comes when this few of the last are left, a moment later. */
const WAVE_LEFT = 2;
const WAVE_BREATH = 1;
/** Seconds the next wave waits at most, and the boss after the last one. */
const WAVE_SECONDS = 8.5;
const LAST_WAVE_SECONDS = 20;
/** How long a destroyed ship's engines take to die, in the game's own time. */
const COAST_SECONDS = 1.6;

function stepStage(s: AssaultState, dt: number): void {
    s.stageAge += dt;
    if (s.stage === 'dead') s.speed = CRUISE_SPEED * (1 - smooth(s.stageAge / COAST_SECONDS));
    if (s.stage === 'warning' && s.stageAge >= WARNING_SECONDS) {
        setStage(s, 'boss');
        s.events.push({ kind: 'boss-start' });
    }
    if (s.stage !== 'waves') return;
    const { waves } = sectorAt(s.sector);
    const done = s.wave >= waves;
    const waiting = s.wave > 0 && s.enemies.length <= (done ? 0 : WAVE_LEFT);
    if (waiting) s.waveIn = Math.min(s.waveIn, WAVE_BREATH);
    s.waveIn -= dt;
    if (s.waveIn > 0) return;
    if (!done) {
        spawnWave(s);
        s.wave++;
        s.waveIn = again(s.waveIn, dt, s.wave >= waves ? LAST_WAVE_SECONDS : WAVE_SECONDS);
        s.events.push({ kind: 'wave', wave: s.wave });
        return;
    }
    setStage(s, 'warning');
    // Whatever is left of the last wave breaks off for the boss.
    for (const e of s.enemies) if (e.path) e.path = breakOff(e.path, e.age);
    s.enemyShots = [];
    spawnBoss(s);
    s.events.push({ kind: 'boss-warning' });
}

/** What a beaten boss's blast does to time. */
const BLAST_SLOW = { seconds: 0.9, scale: 0.25 } as const;

/** Counts a beaten boss down to its blast, in real time. */
function stepBlast(s: AssaultState, realDt: number): void {
    if (s.blastIn === null) return;
    s.blastIn -= realDt;
    if (s.blastIn > 0) return;
    s.blastIn = null;
    slowDown(s, BLAST_SLOW.seconds, BLAST_SLOW.scale);
    s.events.push({ kind: 'boss-blast', ...s.blastAt });
}

function stepCombo(s: AssaultState, dt: number): void {
    // The combo holds while there is nothing to shoot.
    const fighting = s.stage === 'waves' || s.stage === 'boss';
    if (!fighting) s.comboTime = COMBO_SECONDS;
    else if (s.enemies.some((e) => targetable(s, e))) s.comboTime -= dt;
    if (s.comboTime <= 0 && s.combo > 0) setCombo(s, 0);
}

/** Advances the run by `realDt` real seconds in place. It plays the same for any step from 1/240
 *  to 1/60 of a second. */
export function stepAssault(s: AssaultState, input: AssaultInput, realDt: number): void {
    stepBlast(s, realDt);
    const dt = passTime(s, realDt);
    s.time += dt;
    s.distance += s.speed * dt;
    if (s.stage !== 'dead') {
        stepCombo(s, dt);
        stepPlayer(s, input, dt);
        stepLocks(s, input, dt);
        stepGuns(s, input, dt);
    }
    const hostile = dt * hostileScale(s);
    stepStage(s, dt);
    stepBoss(s, hostile);
    s.shots = s.shots.filter((b) => stepShot(s, b, dt));
    s.missiles = s.missiles.filter((m) => stepMissile(s, m, dt));
    stepEnemies(s, hostile);
    stepEnemyShots(s, hostile);
    stepHazards(s, hostile);
    stepBeams(s, hostile);
    stepPickups(s, dt);
}

/** Where the chase camera sits for the ship's position, before any shake. */
export function cameraEye(s: AssaultState): Vec3 {
    return { x: s.player.x * 0.74, y: s.player.y * 0.7 + 2.3, z: CAMERA_BACK };
}

/** The unshaken chase camera's ray through a pointer at (nx, ny), for a view of `aspect`. */
export function chaseAim(
    s: AssaultState,
    nx: number,
    ny: number,
    aspect = 16 / 9
): { eye: Vec3; aim: Vec3 } {
    const eye = cameraEye(s);
    const reach = Math.tan((CAMERA_FOV * Math.PI) / 360) * (AIM_DEPTH + eye.z);
    return { eye, aim: { x: eye.x + nx * reach * aspect, y: eye.y + ny * reach, z: -AIM_DEPTH } };
}
