import { nextRandom } from '../rng';
import {
    ABILITIES,
    BASTION_RADIUS,
    LANCE_DPS,
    LANCE_RADIUS,
    STASIS_DAMAGE,
    STASIS_SCALE,
    SWARM_HEAL,
    SWARM_INTERVAL,
} from './abilities';
import { addBeam, bossEnemy, fireEnemyShot, spawnBoss, stepBoss } from './boss';
import {
    AIM_DEPTH,
    ARENA_X,
    ARENA_Y,
    ASSIST_SPREAD,
    BEHIND_Z,
    BIG_TARGET_LOCKS,
    BOSS_PAR_SECONDS,
    BOSS_TIME_BONUS,
    CAMERA_BACK,
    CAMERA_FOV,
    CLEARED_SECONDS,
    COMBO_PER_STEP,
    COMBO_SECONDS,
    CRIT_MULTIPLIER,
    CRUISE_SPEED,
    DEATH_SECONDS,
    FIRE_INTERVAL,
    GRAZE_POINTS,
    GRAZE_RADIUS,
    HIT_GRACE,
    LOCK_INTERVAL,
    LOCK_SPREAD,
    MISSILE_DAMAGE,
    MISSILE_SPEED,
    MULTIPLIER_MAX,
    PLAYER_RADIUS,
    POINTS,
    RING_POINTS,
    ROLL_COOLDOWN,
    ROLL_PUSH,
    ROLL_SECONDS,
    SALVO_COOLDOWN,
    SALVO_STAGGER,
    SHARD_POINTS,
    SHIELD_DELAY,
    SHOT_DAMAGE,
    SHOT_SPEED,
    WARNING_SECONDS,
    WING_DAMAGE,
    WING_INTERVAL,
} from './constants';
import { difficultyAt, sectorAt } from './sectors';
import type {
    AbilityKind,
    AssaultInput,
    AssaultResult,
    AssaultState,
    Enemy,
    EnemyKind,
    Missile,
    PickupKind,
    PlayerShot,
    ShotOwner,
    Vec3,
} from './types';
import { baseHull, baseLoadout, baseShield } from './upgrades';
import { breakOff, pathPoint, spawnWave } from './waves';

export interface AssaultOptions {
    seed: number;
    ability: AbilityKind;
    /** 0, 1 or 2. */
    wingmen: number;
}

export function createAssault({ seed, ability, wingmen }: AssaultOptions): AssaultState {
    const hull = baseHull(ability);
    const shield = baseShield();
    return {
        seed: seed >>> 0,
        rngState: seed >>> 0,
        ability,
        sector: 0,
        stage: 'waves',
        stageAge: 0,
        time: 0,
        slowTime: 0,
        slowScale: 1,
        distance: 0,
        speed: CRUISE_SPEED,
        player: {
            x: 0,
            y: -1,
            vx: 0,
            vy: 0,
            hull,
            maxHull: hull,
            shield,
            maxShield: shield,
            sinceHit: 99,
            roll: 0,
            rollDir: 1,
            rollCooldown: 0,
            invulnerable: 0,
            fireIn: 0.5,
            muzzle: 0,
            charge: 0.35,
            abilityTime: 0,
        },
        wingmen: Array.from({ length: wingmen }, (_, i) => ({
            x: i === 0 ? -7 : 7,
            y: -2,
            fireIn: 1 + i * 0.2,
        })),
        loadout: baseLoadout(ability),
        upgrades: [],
        painted: [],
        lockIn: 0,
        salvoCooldown: 0,
        launching: [],
        launchIn: 0,
        salvoKills: 0,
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
        wave: 0,
        waveIn: 1.6,
        hazardIn: 6,
        ringIn: 7,
        ringChain: 0,
        score: 0,
        kills: 0,
        grazes: 0,
        combo: 0,
        comboTime: 0,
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
    };
}

/** True once the cleared sector's send-off has played and the next draft can open. */
export const sectorComplete = (s: AssaultState): boolean =>
    s.stage === 'cleared' && s.stageAge >= CLEARED_SECONDS;
/** True once the ship's destruction has played out. */
export const runOver = (s: AssaultState): boolean =>
    s.stage === 'dead' && s.stageAge >= DEATH_SECONDS;

/** Moves a cleared run on to its next sector; upgrades, hull and score carry over. */
export function enterNextSector(s: AssaultState): void {
    s.sector++;
    s.stage = 'waves';
    s.stageAge = 0;
    s.wave = 0;
    s.waveIn = 1.6;
    s.hazardIn = 4;
    s.ringIn = 8;
    s.boss = null;
    s.comboTime = COMBO_SECONDS;
    s.enemies = [];
    s.shots = [];
    s.missiles = [];
    s.enemyShots = [];
    s.asteroids = [];
    s.spars = [];
    s.beams = [];
    s.rings = [];
    s.pickups = [];
    s.painted = [];
    s.launching = [];
}

export const abilityActive = (s: AssaultState, kind: AbilityKind): boolean =>
    s.ability === kind && s.player.abilityTime > 0;

/** Whether nothing can hurt the ship right now. */
export const untouchable = (s: AssaultState): boolean =>
    s.player.roll > 0 || s.player.invulnerable > 0 || abilityActive(s, 'bastion');

// ------------------------------------------------------------------------------------ targeting

/** Depth along the ray `dir` from `eye`, and distance from it, of the point `p`. */
function offRay(eye: Vec3, dir: Vec3, p: Vec3): { depth: number; off: number } {
    const wx = p.x - eye.x;
    const wy = p.y - eye.y;
    const wz = p.z - eye.z;
    const depth = wx * dir.x + wy * dir.y + wz * dir.z;
    const off = Math.hypot(wx - dir.x * depth, wy - dir.y * depth, wz - dir.z * depth);
    return { depth, off };
}

function direction(from: Vec3, to: Vec3): Vec3 {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return { x: dx / l, y: dy / l, z: dz / l };
}

const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

const isBig = (e: Enemy) => e.kind === 'heavy' || e.kind === 'node' || e.kind === 'boss';
/** The boss takes no damage until its nodes are gone, and neither does before the fight starts. */
export const isShielded = (s: AssaultState, e: Enemy): boolean =>
    (e.kind === 'boss' && (!s.boss?.exposed || s.stage !== 'boss')) ||
    (e.kind === 'node' && s.stage !== 'boss');
/** On the field, ahead of the ship and open to damage. */
const targetable = (s: AssaultState, e: Enemy) =>
    e.age >= 0 && e.hp > 0 && e.z < -4 && !isShielded(s, e);

/** The enemy nearest the pointer ray within `spread` of it, or null. */
export function targetOnRay(
    s: AssaultState,
    input: Pick<AssaultInput, 'eye' | 'aim'>,
    spread: number,
    accept: (e: Enemy) => boolean = () => true
): Enemy | null {
    const dir = direction(input.eye, input.aim);
    let best: Enemy | null = null;
    let bestScore = 0;
    for (const e of s.enemies) {
        if (!targetable(s, e) || !accept(e)) continue;
        const { depth, off } = offRay(input.eye, dir, e);
        const miss = off - Math.max(e.rx, e.ry) - spread * depth;
        const score = miss / Math.max(1, depth);
        if (miss < 0 && (best === null || score < bestScore)) {
            best = e;
            bestScore = score;
        }
    }
    return best;
}

function nearestTarget(s: AssaultState, to: Vec3): Enemy | null {
    let best: Enemy | null = null;
    for (const e of s.enemies) {
        if (targetable(s, e) && (!best || dist2(e, to) < dist2(best, to))) best = e;
    }
    return best;
}

/** How fast hostile time runs: Stasis slows it, while the ship and its shots keep theirs. */
const hostileScale = (s: AssaultState) => (abilityActive(s, 'stasis') ? STASIS_SCALE : 1);

/** Where to aim from `from` to meet `e` with a shot of `speed`. An enemy's velocity is in hostile
 *  time, a shot's in the ship's. */
function lead(s: AssaultState, from: Vec3, e: Enemy, speed: number): Vec3 {
    const t = (Math.sqrt(dist2(e, from)) / speed) * hostileScale(s);
    return { x: e.x + e.vx * t, y: e.y + e.vy * t, z: e.z + e.vz * t };
}

function fireShot(
    s: AssaultState,
    from: Vec3,
    dir: Vec3,
    damage: number,
    owner: ShotOwner,
    speed = SHOT_SPEED
): void {
    const crit = owner === 'player' && nextRandom(s) < s.loadout.critChance;
    s.shots.push({
        x: from.x,
        y: from.y,
        z: from.z,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        life: 1.1,
        damage: crit ? damage * CRIT_MULTIPLIER : damage,
        crit,
        pierce: owner === 'player' ? s.loadout.pierce : 0,
        owner,
        hits: [],
    });
}

// -------------------------------------------------------------------------------------- scoring

function addScore(s: AssaultState, points: number): number {
    const paid = Math.round(points * s.multiplier);
    s.score += paid;
    return paid;
}

function gainCharge(s: AssaultState, amount: number): void {
    const p = s.player;
    if (p.abilityTime > 0) return;
    const before = p.charge;
    p.charge = Math.min(1, p.charge + amount * s.loadout.chargeRate);
    if (before < 1 && p.charge >= 1) s.events.push({ kind: 'ability-ready' });
}

function repairHull(s: AssaultState, amount: number): void {
    s.player.hull = Math.min(s.player.maxHull, s.player.hull + amount);
}

function setCombo(s: AssaultState, combo: number): void {
    s.combo = combo;
    const next = Math.min(MULTIPLIER_MAX, 1 + Math.floor(combo / COMBO_PER_STEP));
    if (next > s.multiplier) s.events.push({ kind: 'multiplier', value: next });
    s.multiplier = next;
    s.bestMultiplier = Math.max(s.bestMultiplier, next);
}

function dropPickup(s: AssaultState, kind: PickupKind, at: Vec3): void {
    s.pickups.push({
        id: s.nextId++,
        kind,
        x: at.x,
        y: at.y,
        z: at.z,
        vx: (nextRandom(s) - 0.5) * 26,
        vy: (nextRandom(s) - 0.5) * 26,
        vz: (nextRandom(s) - 0.2) * 18,
        age: 0,
    });
}

const SHARDS: Record<EnemyKind, number> = {
    drone: 1,
    seeker: 1,
    fighter: 3,
    heavy: 9,
    node: 6,
    boss: 40,
};
const CHARGE_PER_KILL: Record<EnemyKind, number> = {
    drone: 0.018,
    seeker: 0.022,
    fighter: 0.05,
    heavy: 0.14,
    node: 0.08,
    boss: 0.5,
};

function slow(s: AssaultState, seconds: number, scale: number): void {
    s.slowTime = Math.max(s.slowTime, seconds);
    s.slowScale = scale;
}

function killEnemy(s: AssaultState, e: Enemy, bySalvo: boolean): void {
    e.hp = 0;
    s.kills++;
    setCombo(s, s.combo + (isBig(e) ? 3 : 1));
    s.comboTime = COMBO_SECONDS;
    let points: number = POINTS[e.kind];
    if (bySalvo) {
        s.salvoKills++;
        points *= 1 + 0.5 * (s.salvoKills - 1);
    }
    if (e.kind === 'boss' && s.boss) {
        points += BOSS_TIME_BONUS * Math.max(0, 1 - s.boss.age / BOSS_PAR_SECONDS);
    }
    const paid = addScore(s, points);
    s.events.push({ kind: 'kill', enemy: e.kind, id: e.id, x: e.x, y: e.y, z: e.z, points: paid });
    for (let i = 0; i < SHARDS[e.kind]; i++) dropPickup(s, 'shard', e);
    gainCharge(s, CHARGE_PER_KILL[e.kind]);
    if (s.loadout.leech > 0) repairHull(s, s.loadout.leech);
    if (e.kind === 'fighter' && nextRandom(s) < 0.1) dropPickup(s, 'repair', e);
    if (e.kind === 'heavy') {
        dropPickup(s, 'repair', e);
        if (nextRandom(s) < 0.5) dropPickup(s, 'charge', e);
        slow(s, 0.07, 0.15);
    }
    if (e.kind === 'node') slow(s, 0.12, 0.2);
    if (e.kind === 'boss') bossDown(s, e);
}

function bossDown(s: AssaultState, boss: Enemy): void {
    s.bossesDown++;
    setStage(s, 'cleared');
    s.events.push({ kind: 'boss-dead', x: boss.x, y: boss.y, z: boss.z });
    // Its fire turns into shards, and its escort dies with it.
    for (const shot of s.enemyShots) if (nextRandom(s) < 0.5) dropPickup(s, 'shard', shot);
    s.enemyShots = [];
    s.beams = [];
    for (const e of s.enemies) if (e.hp > 0) killEnemy(s, e, false);
    slow(s, 1.6, 0.22);
}

function damageEnemy(
    s: AssaultState,
    e: Enemy,
    damage: number,
    at: Vec3,
    { crit = false, salvo = false, quiet = false } = {}
): void {
    if (e.hp <= 0) return;
    if (isShielded(s, e)) {
        if (!quiet) s.events.push({ kind: 'deflect', x: at.x, y: at.y, z: at.z });
        return;
    }
    e.hp -= abilityActive(s, 'stasis') ? damage * STASIS_DAMAGE : damage;
    // A continuous source reports a hit only as often as the enemy's flash fades.
    if (!quiet || e.flash < 0.4) {
        s.events.push({ kind: 'hit', x: at.x, y: at.y, z: at.z, crit, enemy: e.kind });
        e.flash = 1;
    }
    if (e.hp <= 0) killEnemy(s, e, salvo);
}

export function hurtPlayer(s: AssaultState, damage: number): void {
    const p = s.player;
    if (untouchable(s) || s.stage === 'dead' || s.stage === 'cleared') return;
    const absorbed = Math.min(p.shield, damage);
    p.shield -= absorbed;
    p.hull -= damage - absorbed;
    p.sinceHit = 0;
    p.invulnerable = HIT_GRACE;
    s.events.push({ kind: 'player-hit', damage, shielded: absorbed >= damage });
    setCombo(s, Math.floor(s.combo / 2));
    if (p.hull > 0) return;
    p.hull = 0;
    p.abilityTime = 0;
    setStage(s, 'dead');
    s.painted = [];
    s.launching = [];
    s.events.push({ kind: 'player-dead' });
    slow(s, 1.8, 0.25);
}

// ---------------------------------------------------------------------------------------- steps

/** How far the black hole drags the ship off the pointer, at `time`. */
export function gravityPull(time: number): { x: number; y: number } {
    const surge = Math.max(0, Math.sin(time * 0.5)) ** 2;
    return { x: 4.5 * surge * Math.sin(time * 0.13 + 1), y: 2.2 * surge };
}

const clamp1 = (n: number) => Math.max(-1, Math.min(1, n));

function stepPlayer(s: AssaultState, input: AssaultInput, dt: number): void {
    const p = s.player;
    const { loadout: l } = s;
    let tx = clamp1(input.nx) * ARENA_X;
    let ty = clamp1(input.ny) * ARENA_Y;
    if (sectorAt(s.sector).hazard === 'gravity' && s.stage !== 'cleared') {
        const pull = gravityPull(s.time);
        tx += pull.x;
        ty += pull.y;
    }
    // A slightly underdamped spring towards the pointer.
    const k = 62 * l.handling;
    const c = 2 * Math.sqrt(k) * 0.86;
    p.vx += ((tx - p.x) * k - p.vx * c) * dt;
    p.vy += ((ty - p.y) * k - p.vy * c) * dt;
    p.x = Math.max(-ARENA_X - 1.5, Math.min(ARENA_X + 1.5, p.x + p.vx * dt));
    p.y = Math.max(-ARENA_Y - 1, Math.min(ARENA_Y + 1, p.y + p.vy * dt));

    p.roll = Math.max(0, p.roll - dt);
    p.rollCooldown = Math.max(0, p.rollCooldown - dt);
    p.invulnerable = Math.max(0, p.invulnerable - dt);
    p.sinceHit += dt;
    if (input.roll !== 0 && p.rollCooldown <= 0) {
        p.roll = ROLL_SECONDS;
        p.rollDir = input.roll;
        p.rollCooldown = ROLL_COOLDOWN * l.rollCooldown;
        p.vx += input.roll * ROLL_PUSH;
        s.events.push({ kind: 'roll', dir: input.roll });
    }
    if (p.sinceHit > SHIELD_DELAY) {
        p.shield = Math.min(p.maxShield, p.shield + l.shieldRegen * dt);
    }

    if (p.abilityTime > 0) {
        p.abilityTime -= dt;
        if (p.abilityTime <= 0) {
            p.abilityTime = 0;
            s.events.push({ kind: 'ability-end', ability: s.ability });
        }
    } else if (input.ability && p.charge >= 1 && s.stage !== 'cleared') {
        p.charge = 0;
        p.abilityTime = ABILITIES[s.ability].seconds;
        if (s.ability === 'swarm') repairHull(s, SWARM_HEAL);
        s.events.push({ kind: 'ability', ability: s.ability });
    }
}

function fireCannons(s: AssaultState, input: AssaultInput): void {
    const p = s.player;
    const { loadout: l } = s;
    p.muzzle = p.muzzle === 0 ? 1 : 0;
    const from = { x: p.x + (p.muzzle === 0 ? -0.75 : 0.75), y: p.y - 0.1, z: -1.4 };
    const target = targetOnRay(s, input, ASSIST_SPREAD);
    const dir = direction(from, target ? lead(s, from, target, SHOT_SPEED) : input.aim);
    const damage = SHOT_DAMAGE * l.damage;
    fireShot(s, from, dir, damage, 'player');
    for (let i = 1; i <= l.sideGuns; i++) {
        for (const sgn of [-1, 1]) {
            const yaw = sgn * 0.055 * i;
            const side = {
                x: dir.x * Math.cos(yaw) - dir.z * Math.sin(yaw),
                y: dir.y,
                z: dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw),
            };
            fireShot(s, { ...from, x: p.x + sgn * 1.2 }, side, damage * 0.4, 'player');
        }
    }
    s.events.push({ kind: 'shot' });
}

function burnLance(s: AssaultState, input: AssaultInput, dt: number): void {
    const from = { x: s.player.x, y: s.player.y, z: 0 };
    const dir = direction(from, input.aim);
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

function stepGuns(s: AssaultState, input: AssaultInput, dt: number): void {
    const p = s.player;
    const { loadout: l } = s;
    const armed = s.stage !== 'cleared';
    p.fireIn -= dt;
    if (armed && !abilityActive(s, 'lance') && p.fireIn <= 0) {
        p.fireIn = Math.max(0, p.fireIn + FIRE_INTERVAL / l.fireRate);
        fireCannons(s, input);
    }
    if (abilityActive(s, 'lance')) burnLance(s, input, dt);
    if (abilityActive(s, 'swarm') && s.launching.length === 0) {
        s.launchIn -= dt;
        if (s.launchIn <= 0) {
            s.launchIn = SWARM_INTERVAL;
            const targets = s.enemies.filter((e) => targetable(s, e));
            const target = targets[Math.floor(nextRandom(s) * targets.length)];
            if (target) launchMissile(s, target.id, MISSILE_DAMAGE * 0.6 * l.missileDamage, false);
        }
    }
    s.wingmen.forEach((w, i) => {
        const sgn = i === 0 ? -1 : 1;
        const wx = p.x * 0.72 + sgn * 7.4;
        const wy = p.y * 0.72 - 1.4 + Math.sin(s.time * 1.3 + i * 2) * 0.7;
        w.x += (wx - w.x) * Math.min(1, dt * 3.4);
        w.y += (wy - w.y) * Math.min(1, dt * 3.4);
        w.fireIn -= dt;
        if (!armed || w.fireIn > 0) return;
        const from = { x: w.x, y: w.y, z: 1.6 };
        const target = nearestTarget(s, from);
        if (!target || target.z < -110) return;
        w.fireIn = WING_INTERVAL;
        fireShot(s, from, direction(from, lead(s, from, target, SHOT_SPEED)), WING_DAMAGE, 'wing');
    });
}

function launchMissile(s: AssaultState, targetId: number, damage: number, salvo: boolean): void {
    const p = s.player;
    const a = nextRandom(s) * Math.PI * 2;
    s.missiles.push({
        id: s.nextId++,
        x: p.x,
        y: p.y,
        z: 0.5,
        // They burst out sideways, then turn in on their targets.
        vx: Math.cos(a) * 38 + p.vx * 0.3,
        vy: Math.sin(a) * 30 + 8,
        vz: -18,
        targetId,
        age: 0,
        damage,
        salvo,
    });
}

function stepLocks(s: AssaultState, input: AssaultInput, dt: number): void {
    s.salvoCooldown = Math.max(0, s.salvoCooldown - dt);
    s.lockIn = Math.max(0, s.lockIn - dt);
    s.painted = s.painted.filter((id) => s.enemies.some((e) => e.id === id && e.hp > 0));

    if (input.paint && s.salvoCooldown <= 0 && s.stage !== 'cleared') {
        if (s.lockIn <= 0 && s.painted.length < s.loadout.lockSlots) {
            const room = (e: Enemy) => e.locks < (isBig(e) ? BIG_TARGET_LOCKS : 1);
            const target = targetOnRay(s, input, LOCK_SPREAD, room);
            if (target) {
                target.locks++;
                s.painted.push(target.id);
                s.lockIn = LOCK_INTERVAL * (isBig(target) ? 2 : 1);
                s.events.push({ kind: 'lock', count: s.painted.length });
            }
        }
    } else if (!input.paint && s.painted.length > 0) {
        s.launching.push(...s.painted);
        s.events.push({ kind: 'salvo', count: s.painted.length });
        s.painted = [];
        s.salvoKills = 0;
        s.salvoCooldown = SALVO_COOLDOWN;
        s.launchIn = 0;
        for (const e of s.enemies) e.locks = 0;
    }
    if (s.launching.length === 0) return;
    s.launchIn -= dt;
    if (s.launchIn > 0) return;
    const id = s.launching.shift();
    if (id !== undefined) launchMissile(s, id, MISSILE_DAMAGE * s.loadout.missileDamage, true);
    s.launchIn = SALVO_STAGGER;
}

const point: Vec3 = { x: 0, y: 0, z: 0 };
const SEEKER_SPEED = 48;

/** Homes in on the ship, but turns too slowly at the end to follow a sharp dodge. */
function steerSeeker(s: AssaultState, e: Enemy, dt: number): void {
    const p = s.player;
    const turn = Math.min(1, (e.z < -26 ? 2.6 : 0.5) * dt);
    const eta = Math.max(0.35, -e.z / SEEKER_SPEED);
    e.vx += ((p.x - e.x) / eta - e.vx) * turn;
    e.vy += ((p.y - e.y) / eta - e.vy) * turn;
    e.vz = SEEKER_SPEED;
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.z += e.vz * dt;
}

function stepEnemies(s: AssaultState, dt: number): void {
    const p = s.player;
    const d = difficultyAt(s.sector);
    for (const e of s.enemies) {
        e.flash = Math.max(0, e.flash - dt * 7);
        const entered = e.age >= 0;
        e.age += dt;
        if (e.age < 0 || e.hp <= 0) continue;
        if (e.path) {
            if (!pathPoint(e.path, e.age, point)) {
                e.hp = 0;
                continue;
            }
            if (entered && dt > 0) {
                e.vx = (point.x - e.x) / dt;
                e.vy = (point.y - e.y) / dt;
                e.vz = (point.z - e.z) / dt;
            }
            e.x = point.x;
            e.y = point.y;
            e.z = point.z;
        } else if (e.kind === 'seeker') {
            steerSeeker(s, e, dt);
        }
        // Flown past the camera. The boss passes it the other way as it arrives, nodes and all.
        if (e.z > BEHIND_Z && e.kind !== 'boss' && e.kind !== 'node') {
            e.hp = 0;
            continue;
        }
        const touching =
            e.kind !== 'boss' &&
            s.stage !== 'dead' &&
            Math.abs(e.z) < e.rz + 0.5 &&
            Math.abs(e.x - p.x) < e.rx + PLAYER_RADIUS &&
            Math.abs(e.y - p.y) < e.ry + PLAYER_RADIUS;
        if (touching) {
            // Rolling or shielded, the ship rams; otherwise both get hurt.
            const ram = untouchable(s);
            hurtPlayer(s, 20 * d.damage);
            if (ram || e.kind !== 'heavy') damageEnemy(s, e, 400, e, { quiet: true });
            continue;
        }
        fireAtPlayer(s, e, dt, d.fireRate);
    }
    s.enemies = s.enemies.filter((e) => e.hp > 0);
}

function fireAtPlayer(s: AssaultState, e: Enemy, dt: number, fireRate: number): void {
    if (e.fire === 'none' || s.stage === 'dead' || s.stage === 'cleared') return;
    e.fireIn -= dt;
    if (e.fireIn > 0 || e.z > -22 || e.z < -130) return;
    const p = s.player;
    switch (e.fire) {
        case 'single':
            fireEnemyShot(s, e, p.x, p.y, 40);
            e.fireIn = Number.POSITIVE_INFINITY;
            break;
        case 'burst':
            // Three quick needles that lead the ship a little, then a pause.
            fireEnemyShot(s, e, p.x + p.vx * 0.25, p.y + p.vy * 0.25, 58, 'needle');
            e.volley = (e.volley + 1) % 3;
            e.fireIn = e.volley === 0 ? 2.1 / fireRate : 0.13;
            break;
        case 'fan':
            for (let i = -2; i <= 2; i++) fireEnemyShot(s, e, p.x + i * 3.2, p.y + (i % 2), 42);
            e.fireIn = 1.8 / fireRate;
            break;
        case 'ring': {
            const n = 10;
            for (let i = 0; i < n; i++) {
                const a = (i / n) * Math.PI * 2 + s.time;
                fireEnemyShot(s, e, p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4, 38);
            }
            fireEnemyShot(s, e, p.x, p.y, 38);
            e.fireIn = 2.7 / fireRate;
            break;
        }
    }
    s.events.push({ kind: 'enemy-shot' });
}

/** Whether (x, y, z) lies in the enemy's hit ellipsoid grown by `pad`. */
const inside = (e: Enemy, x: number, y: number, z: number, pad: number) => {
    const dx = (x - e.x) / (e.rx + pad);
    const dy = (y - e.y) / (e.ry + pad);
    const dz = (z - e.z) / (e.rz + pad);
    return dx * dx + dy * dy + dz * dz < 1;
};

/** Moves one shot and hits what it meets; false once it is spent. */
function stepShot(s: AssaultState, b: PlayerShot, dt: number): boolean {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.life -= dt;
    if (b.life <= 0) return false;
    for (const e of s.enemies) {
        if (e.age < 0 || e.hp <= 0 || b.hits.includes(e.id)) continue;
        if (!inside(e, b.x, b.y, b.z, 0.7)) continue;
        damageEnemy(s, e, b.damage, b, { crit: b.crit });
        b.hits.push(e.id);
        if (b.pierce-- <= 0) return false;
    }
    for (const a of s.asteroids) {
        if (a.hp <= 0 || Math.sqrt(dist2(a, b)) > a.r + 0.6) continue;
        a.hp -= b.damage;
        a.flash = 1;
        s.events.push({ kind: 'hit', x: b.x, y: b.y, z: b.z, crit: false, enemy: 'drone' });
        return false;
    }
    return true;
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
    if (target && m.age > 0.16) {
        const dir = direction(m, lead(s, m, target, MISSILE_SPEED));
        const turn = Math.min(1, dt * (5 + m.age * 14));
        const speed = MISSILE_SPEED * Math.min(1.5, 0.5 + m.age);
        m.vx += (dir.x * speed - m.vx) * turn;
        m.vy += (dir.y * speed - m.vy) * turn;
        m.vz += (dir.z * speed - m.vz) * turn;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.z += m.vz * dt;
    if (!target) return m.z > -220;
    if (!inside(target, m.x, m.y, m.z, 1.4)) return true;
    s.events.push({ kind: 'missile-hit', x: m.x, y: m.y, z: m.z });
    damageEnemy(s, target, m.damage, m, { salvo: m.salvo });
    const blast = s.loadout.missileBlast;
    if (blast > 0) {
        for (const e of s.enemies) {
            if (e === target || e.age < 0 || !inside(e, m.x, m.y, m.z, blast)) continue;
            damageEnemy(s, e, m.damage * 0.6, e, { salvo: m.salvo });
        }
    }
    return false;
}

function stepEnemyShots(s: AssaultState, dt: number): void {
    const p = s.player;
    const reflectRadius = abilityActive(s, 'bastion')
        ? BASTION_RADIUS
        : p.roll > 0
          ? s.loadout.rollRadius
          : 0;
    s.enemyShots = s.enemyShots.filter((b) => {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.z > BEHIND_Z) return false;
        if (s.stage === 'dead') return true;
        const near = Math.hypot(b.x - p.x, b.y - p.y);
        if (near < reflectRadius && Math.abs(b.z) < 3) {
            reflectShot(s, b);
            return false;
        }
        // Only a shot crossing the ship's plane can touch it.
        if (Math.abs(b.z) > 0.6 + (b.vz * dt) / 2) return true;
        if (near < b.r + PLAYER_RADIUS) {
            if (untouchable(s)) return true;
            hurtPlayer(s, b.damage);
            return false;
        }
        if (near < GRAZE_RADIUS && !b.grazed) {
            b.grazed = true;
            graze(s, GRAZE_POINTS, b.x, b.y);
        }
        return true;
    });
}

function graze(s: AssaultState, points: number, x: number, y: number): void {
    s.grazes++;
    addScore(s, points);
    gainCharge(s, 0.012);
    s.events.push({ kind: 'graze', x, y });
}

/** Sends a hostile shot back at the nearest enemy it can hurt. */
function reflectShot(s: AssaultState, at: Vec3): void {
    s.events.push({ kind: 'reflect', x: at.x, y: at.y, z: at.z });
    const from = { x: at.x, y: at.y, z: -1 };
    const target = nearestTarget(s, from);
    const dir = target ? direction(from, lead(s, from, target, 160)) : { x: 0, y: 0, z: -1 };
    fireShot(s, from, dir, 24 * s.loadout.reflectDamage, 'reflected', 160);
    gainCharge(s, 0.015);
}

function spawnHazard(s: AssaultState): void {
    const p = s.player;
    const d = difficultyAt(s.sector);
    const pace = (s.stage === 'boss' ? 2.2 : 1) / Math.sqrt(d.fireRate);
    const spread = () => nextRandom(s) * 2 - 1;
    switch (sectorAt(s.sector).hazard) {
        case 'asteroids': {
            const r = 1.6 + nextRandom(s) ** 2 * 4;
            s.asteroids.push({
                id: s.nextId++,
                x: spread() * (ARENA_X + 5),
                y: spread() * (ARENA_Y + 3),
                z: -230,
                vx: spread() * 2.5,
                vy: spread() * 1.5,
                r,
                hp: 14 * r * d.hp,
                flash: 0,
            });
            s.hazardIn = 0.34 * pace;
            break;
        }
        case 'spars': {
            const horizontal = nextRandom(s) < 0.6;
            // Half of them are aimed at where the ship is, so sitting still never works.
            const aimed = nextRandom(s) < 0.5;
            const reach = horizontal ? ARENA_Y - 1 : ARENA_X - 2;
            s.spars.push({
                id: s.nextId++,
                axis: horizontal ? 'horizontal' : 'vertical',
                at: aimed ? (horizontal ? p.y : p.x) : spread() * reach,
                z: -240,
                half: 1.3,
                resolved: false,
            });
            s.hazardIn = 2.6 * pace;
            break;
        }
        case 'lightning': {
            const aimed = nextRandom(s) < 0.6;
            const x = aimed ? p.x : spread() * ARENA_X;
            const y = aimed ? p.y : spread() * ARENA_Y;
            addBeam(s, {
                from: { x: x * 2.4 + spread() * 25, y: 46, z: -150 },
                x,
                y,
                vx: 0,
                vy: 0,
                warn: 1.15,
                burn: 0.32,
                r: 1.7,
                damage: 20 * d.damage,
                fromBoss: false,
            });
            s.hazardIn = 1.9 * pace;
            break;
        }
        default:
            s.hazardIn = Number.POSITIVE_INFINITY;
    }
}

function spawnRings(s: AssaultState): void {
    const a = nextRandom(s) * Math.PI * 2;
    for (let i = 0; i < 5; i++) {
        const t = a + i * 0.62;
        s.rings.push({
            id: s.nextId++,
            x: Math.cos(t) * 8.5,
            y: Math.sin(t) * 4.6,
            z: -210 - i * 34,
            r: 2.9,
            result: 0,
        });
    }
}

function stepHazards(s: AssaultState, dt: number): void {
    const p = s.player;
    const d = difficultyAt(s.sector);
    const travel = s.speed * dt;
    s.hazardIn -= dt;
    if ((s.stage === 'waves' || s.stage === 'boss') && s.hazardIn <= 0) spawnHazard(s);
    s.ringIn -= dt;
    if (s.stage === 'waves' && s.ringIn <= 0) {
        s.ringIn = 11 + nextRandom(s) * 5;
        spawnRings(s);
    }

    for (const a of s.asteroids) {
        a.flash = Math.max(0, a.flash - dt * 7);
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.z += travel;
        if (a.hp > 0 && Math.hypot(a.x - p.x, a.y - p.y, a.z) < a.r + PLAYER_RADIUS) {
            hurtPlayer(s, 18 * d.damage);
            a.hp = 0;
        }
        if (a.hp > 0) continue;
        s.events.push({ kind: 'rock-broken', x: a.x, y: a.y, z: a.z, r: a.r });
        addScore(s, 50);
        gainCharge(s, 0.006);
        if (nextRandom(s) < 0.35) dropPickup(s, 'shard', a);
    }
    s.asteroids = s.asteroids.filter((a) => a.hp > 0 && a.z < BEHIND_Z);

    for (const spar of s.spars) {
        spar.z += travel;
        if (spar.resolved || spar.z < 0) continue;
        spar.resolved = true;
        if (s.stage === 'dead') continue;
        const off = Math.abs((spar.axis === 'horizontal' ? p.y : p.x) - spar.at);
        if (off < spar.half + PLAYER_RADIUS * 0.8) hurtPlayer(s, 24 * d.damage);
        else if (off < spar.half + 1.8) graze(s, GRAZE_POINTS * 2, p.x, p.y);
    }
    s.spars = s.spars.filter((b) => b.z < BEHIND_Z + 10);

    for (const ring of s.rings) {
        ring.z += travel;
        if (ring.result !== 0 || ring.z < 0 || s.stage === 'dead') continue;
        if (Math.hypot(ring.x - p.x, ring.y - p.y) < ring.r) {
            ring.result = 1;
            s.ringChain++;
            addScore(s, RING_POINTS * s.ringChain);
            gainCharge(s, 0.03);
            s.events.push({ kind: 'ring', chain: s.ringChain });
        } else {
            ring.result = -1;
            s.ringChain = 0;
        }
    }
    s.rings = s.rings.filter((r) => r.z < BEHIND_Z);
}

function stepBeams(s: AssaultState, dt: number): void {
    const p = s.player;
    const boss = bossEnemy(s);
    s.beams = s.beams.filter((b) => {
        const warning = b.age < b.warn;
        b.age += dt;
        if (b.fromBoss && boss) b.from = { x: boss.x, y: boss.y, z: boss.z + 6 };
        if (b.age < b.warn) return true;
        if (warning) s.events.push({ kind: 'beam-fire' });
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.age > b.warn + b.burn) return false;
        if (Math.hypot(b.x - p.x, b.y - p.y) < b.r + PLAYER_RADIUS * 0.7) hurtPlayer(s, b.damage);
        return true;
    });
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
        const turn = Math.min(1, dt * (1 + 9 * pull));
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

function setStage(s: AssaultState, stage: AssaultState['stage']): void {
    s.stage = stage;
    s.stageAge = 0;
}

function stepStage(s: AssaultState, dt: number): void {
    s.stageAge += dt;
    if (s.stage === 'warning' && s.stageAge >= WARNING_SECONDS) {
        setStage(s, 'boss');
        s.events.push({ kind: 'boss-start' });
    }
    if (s.stage !== 'waves') return;
    const { waves } = sectorAt(s.sector);
    if (s.enemies.length === 0) s.waveIn = Math.min(s.waveIn, 1.1);
    s.waveIn -= dt;
    if (s.waveIn > 0) return;
    if (s.wave < waves) {
        spawnWave(s);
        s.wave++;
        s.waveIn = s.wave >= waves ? 20 : 8.5;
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

/** Advances the run by `realDt` real seconds in place. The loop calls it with `ASSAULT_STEP`. */
export function stepAssault(s: AssaultState, input: AssaultInput, realDt: number): void {
    let dt = realDt;
    if (s.slowTime > 0) {
        s.slowTime -= realDt;
        dt *= s.slowScale;
    }
    s.time += dt;
    s.distance += s.speed * dt;
    if (s.stage !== 'dead') {
        s.comboTime -= dt;
        // The combo holds while there is nothing to shoot.
        if (s.stage === 'warning' || s.stage === 'cleared') s.comboTime = COMBO_SECONDS;
        if (s.comboTime <= 0 && s.combo > 0) setCombo(s, 0);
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
