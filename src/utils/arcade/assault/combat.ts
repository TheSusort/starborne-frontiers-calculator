import { nextRandom } from '../rng';
import { STASIS_DAMAGE } from './abilities';
import {
    BLAST_SECONDS,
    BLAST_SHARE,
    BOSS_PAR_SECONDS,
    BOSS_TIME_BONUS,
    COMBO_BOSS_SHARE,
    COMBO_PER_STEP,
    COMBO_SECONDS,
    CRIT_MULTIPLIER,
    HIT_GRACE,
    MULTIPLIER_MAX,
    POINTS,
    REFLECT_LIFE,
    SECTOR_SCORE,
    SHOT_LIFE,
    SHOT_SPEED,
} from './constants';
import { CONTRACTS } from './contracts';
import { abilityActive, inside, isBig, isShielded, untouchable } from './targeting';
import type {
    AssaultState,
    Enemy,
    EnemyKind,
    HitCause,
    PickupKind,
    ShotOwner,
    Vec3,
} from './types';

export function setStage(s: AssaultState, stage: AssaultState['stage']): void {
    s.stage = stage;
    s.stageAge = 0;
}

/** Slow motion this long or longer eases back to full speed at its end; a shorter one is a
 *  hit-stop and ends at once. */
const EASED_SECONDS = 0.6;
const EASE_SECONDS = 0.35;

/** Slows time to `scale` for `seconds` real seconds. A slowdown never cuts a longer one short. */
export function slowDown(s: AssaultState, seconds: number, scale: number): void {
    if (seconds <= s.slowTime) return;
    s.slowTime = seconds;
    s.slowScale = scale;
    s.slowEase = seconds >= EASED_SECONDS ? EASE_SECONDS : 0;
}

/** Runs the slow motion for `realDt` and returns how much of the game's own time passed. */
export function passTime(s: AssaultState, realDt: number): number {
    if (s.slowTime <= 0) return realDt;
    const slowed = Math.min(realDt, s.slowTime);
    // The scale half-way through the step stands for all of it.
    const left = s.slowTime - slowed / 2;
    const back = s.slowEase > 0 ? Math.max(0, 1 - left / s.slowEase) : 0;
    s.slowTime = Math.max(0, s.slowTime - realDt);
    return slowed * (s.slowScale + (1 - s.slowScale) * back) + (realDt - slowed);
}

// -------------------------------------------------------------------------------------- scoring

/** Pays `points` at the multiplier, the sector's rate and the contract's; returns what it paid. */
export function addScore(s: AssaultState, points: number): number {
    const rate = (1 + SECTOR_SCORE * s.sector) * (s.contract ? CONTRACTS[s.contract].score : 1);
    const paid = Math.round(points * s.multiplier * rate);
    s.score += paid;
    return paid;
}

export function gainCharge(s: AssaultState, amount: number): void {
    const p = s.player;
    if (p.abilityTime > 0) return;
    const before = p.charge;
    p.charge = Math.min(1, p.charge + amount * s.loadout.chargeRate);
    if (before < 1 && p.charge >= 1) {
        s.stats.readySince = 0;
        s.events.push({ kind: 'ability-ready' });
    }
}

export function repairHull(s: AssaultState, amount: number): void {
    s.player.hull = Math.min(s.player.maxHull, s.player.hull + amount);
}

/** Adds to the shield and reports when that fills it. */
export function gainShield(s: AssaultState, amount: number): void {
    const p = s.player;
    if (p.shield >= p.maxShield) return;
    p.shield = Math.min(p.maxShield, p.shield + amount);
    if (p.shield >= p.maxShield) s.events.push({ kind: 'shield-up' });
}

export function setCombo(s: AssaultState, combo: number): void {
    s.combo = Math.max(0, Math.min(COMBO_PER_STEP * MULTIPLIER_MAX - 1, combo));
    const next = 1 + Math.floor(s.combo / COMBO_PER_STEP);
    if (next > s.multiplier) s.events.push({ kind: 'multiplier', value: next });
    if (next < s.multiplier) s.events.push({ kind: 'multiplier-lost', value: next });
    s.multiplier = next;
    s.bestMultiplier = Math.max(s.bestMultiplier, next);
}

export function dropPickup(s: AssaultState, kind: PickupKind, at: Vec3): void {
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

// ---------------------------------------------------------------------------------------- shots

export function fireShot(
    s: AssaultState,
    from: Vec3,
    dir: Vec3,
    damage: number,
    owner: ShotOwner,
    speed = SHOT_SPEED
): void {
    const { loadout: l } = s;
    const mine = owner === 'player';
    const crit = mine && nextRandom(s) < l.critChance;
    s.shots.push({
        x: from.x,
        y: from.y,
        z: from.z,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        life: owner === 'reflected' ? REFLECT_LIFE : SHOT_LIFE,
        damage: crit ? damage * CRIT_MULTIPLIER : damage,
        crit,
        pierce: mine ? l.pierce + (crit ? l.critPierce : 0) : 0,
        owner,
        hits: [],
    });
}

export function launchMissile(
    s: AssaultState,
    targetId: number,
    damage: number,
    salvo: boolean
): void {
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

/** Everything but `except` in reach of `at` takes `damage`. With the chain upgrade, whatever that
 *  kills blows up in turn. */
export function blast(
    s: AssaultState,
    at: Vec3,
    damage: number,
    salvo: boolean,
    except: Enemy | null
): void {
    const reach = s.loadout.missileBlast;
    if (reach <= 0) return;
    for (const e of s.enemies) {
        if (e === except || e.age < 0 || e.hp <= 0) continue;
        if (!inside(e, at.x, at.y, at.z, reach)) continue;
        damageEnemy(s, e, damage, e, { salvo, quiet: isShielded(s, e) });
        if (e.hp <= 0) chainBlast(s, e, damage / BLAST_SHARE, salvo);
    }
}

/** What a missile's kill sets off with the chain upgrade; `damage` is the missile's. */
export function chainBlast(s: AssaultState, dead: Enemy, damage: number, salvo: boolean): void {
    if (s.loadout.chain > 0) blast(s, dead, damage * s.loadout.chain, salvo, dead);
}

// --------------------------------------------------------------------------------------- damage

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
/** Seconds the game holds its breath over a kill, and how slowly it runs meanwhile. */
const HIT_STOP: Partial<Record<EnemyKind, readonly [number, number]>> = {
    fighter: [0.035, 0.1],
    heavy: [0.07, 0.15],
    node: [0.12, 0.2],
};
/** The kill of one salvo that slows time, once per salvo. */
const SALVO_FEAT = 4;

function killEnemy(s: AssaultState, e: Enemy, bySalvo: boolean): void {
    e.hp = 0;
    s.kills++;
    setCombo(s, s.combo + (isBig(e) ? 3 : 1));
    s.comboTime = COMBO_SECONDS;
    let points: number = POINTS[e.kind];
    if (bySalvo) {
        s.salvoKills++;
        s.stats.bestSalvo = Math.max(s.stats.bestSalvo, s.salvoKills);
        points *= 1 + 0.5 * (s.salvoKills - 1);
    }
    if (e.kind === 'boss' && s.boss) {
        points += BOSS_TIME_BONUS * Math.max(0, 1 - s.boss.age / BOSS_PAR_SECONDS);
    }
    const paid = addScore(s, points);
    s.events.push({
        kind: 'kill',
        enemy: e.kind,
        id: e.id,
        x: e.x,
        y: e.y,
        z: e.z,
        points: paid,
        salvo: bySalvo ? s.salvoKills : 0,
    });
    for (let i = 0; i < SHARDS[e.kind]; i++) dropPickup(s, 'shard', e);
    gainCharge(s, CHARGE_PER_KILL[e.kind]);
    if (s.loadout.leech > 0) repairHull(s, s.loadout.leech * (isBig(e) ? 3 : 1));
    if (e.kind === 'fighter' && nextRandom(s) < 0.1) dropPickup(s, 'repair', e);
    if (e.kind === 'heavy') {
        dropPickup(s, 'repair', e);
        if (nextRandom(s) < 0.5) dropPickup(s, 'charge', e);
    }
    const stop = HIT_STOP[e.kind];
    if (stop) slowDown(s, stop[0], stop[1]);
    if (bySalvo && s.salvoKills === SALVO_FEAT) slowDown(s, 0.25, 0.3);
    if (e.kind === 'node') nodeDown(s, e);
    if (e.kind === 'boss') bossDown(s, e);
}

/** A node takes its pattern with it: what it has in the air bursts into shards and its beams go
 *  out. */
function nodeDown(s: AssaultState, node: Enemy): void {
    s.enemyShots = s.enemyShots.filter((shot) => {
        if (shot.from !== node.id) return true;
        if (nextRandom(s) < 0.5) dropPickup(s, 'shard', shot);
        return false;
    });
    s.beams = s.beams.filter((b) => {
        if (b.owner !== node.id) return true;
        s.events.push({ kind: 'beam-over', hit: b.hit });
        return false;
    });
    const left = s.enemies.filter((e) => e.kind === 'node' && e.hp > 0).length;
    if (node.pattern) s.events.push({ kind: 'boss-part', pattern: node.pattern, left });
}

function bossDown(s: AssaultState, boss: Enemy): void {
    s.bossesDown++;
    setStage(s, 'cleared');
    s.blastAt = { x: boss.x, y: boss.y, z: boss.z };
    s.blastIn = BLAST_SECONDS;
    s.events.push({ kind: 'boss-dead', ...s.blastAt });
    // Its fire turns into shards, and its escort dies with it.
    for (const shot of s.enemyShots) if (nextRandom(s) < 0.5) dropPickup(s, 'shard', shot);
    s.enemyShots = [];
    s.beams = [];
    for (const e of s.enemies) if (e.hp > 0) killEnemy(s, e, false);
    // The world freezes on the finishing blow, whatever else was slowing it.
    s.slowTime = 0;
    slowDown(s, 0.12, 0.05);
}

/** How far a critical hit pushes its target back, and the most it can be off its path. */
const CRIT_KICK = 0.35;
const KICK_MAX = 1.4;

export function damageEnemy(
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
    const before = e.hp;
    e.hp -= abilityActive(s, 'stasis') ? damage * STASIS_DAMAGE : damage;
    if (crit && e.path) e.kick = Math.min(KICK_MAX, e.kick + CRIT_KICK);
    if (e.kind === 'boss' || e.kind === 'node') {
        // Hurting the boss keeps the combo alive, and wearing it down builds it.
        s.comboTime = COMBO_SECONDS;
        if (e.kind === 'boss') {
            const lost = (hp: number) =>
                Math.floor((1 - Math.max(0, hp) / e.maxHp) / COMBO_BOSS_SHARE + 1e-9);
            const gained = lost(e.hp) - lost(before);
            if (gained > 0) setCombo(s, s.combo + gained);
        }
    }
    // A continuous source reports a hit only as often as the enemy's flash fades.
    if (!quiet || e.flash <= 0) {
        s.events.push({ kind: 'hit', x: at.x, y: at.y, z: at.z, crit, enemy: e.kind });
        e.flash = 1;
    }
    if (e.hp <= 0) killEnemy(s, e, salvo);
}

/** The hull a last stand leaves the ship with, as a share, and how long nothing can touch it. */
const LAST_STAND_HULL = 0.35;
const LAST_STAND_SECONDS = 1.8;

/** Returns whether it hurt. */
export function hurtPlayer(s: AssaultState, damage: number, cause: HitCause): boolean {
    const p = s.player;
    if (untouchable(s) || s.stage === 'dead' || s.stage === 'cleared') return false;
    const absorbed = Math.min(p.shield, damage);
    const shielded = p.shield > 0;
    p.shield -= absorbed;
    p.hull -= damage - absorbed;
    p.sinceHit = 0;
    p.invulnerable = HIT_GRACE;
    s.stats.lastHit = cause;
    s.events.push({ kind: 'player-hit', damage, shielded: absorbed >= damage, cause });
    if (shielded && p.shield <= 0) s.events.push({ kind: 'shield-down' });
    setCombo(s, s.combo - COMBO_PER_STEP);
    if (p.hull > 0) {
        if (absorbed < damage) slowDown(s, 0.1, 0.1);
        return true;
    }
    if (s.loadout.lastStands > 0) {
        s.loadout.lastStands--;
        p.hull = p.maxHull * LAST_STAND_HULL;
        p.invulnerable = LAST_STAND_SECONDS;
        slowDown(s, 0.7, 0.25);
        return true;
    }
    p.hull = 0;
    p.abilityTime = 0;
    setStage(s, 'dead');
    s.painted = [];
    s.launching = [];
    s.events.push({ kind: 'player-dead' });
    s.slowTime = 0;
    slowDown(s, 0.9, 0.25);
    return true;
}
