import { nextRandom } from '../rng';
import { MOVES, rememberShip } from './bossMoves';
import { BOSS_HOVER, BOSS_Z, WARNING_SECONDS } from './constants';
import { smooth } from './paths';
import { difficultyAt, loopAt, sectorAt } from './sectors';
import { spawnEnemy } from './spawn';
import { approach } from './targeting';
import type { AssaultState, BossMove, BossState, BossVoice, Enemy, Vec3 } from './types';

export const NODE_COUNT = 4;
/** Below this share of its hull the boss is enraged. */
export const ENRAGE_AT = 0.4;
/** How far ahead of the hull's centre the core's fire leaves it. */
const NOSE = 34;

/** The boss's entrance, in seconds of the warning. Nothing fires until it is over. */
export const BOSS_ENTRANCE = {
    /** It thunders over the ship from behind. */
    over: 0.75,
    /** It is as far ahead as it gets, and comes about. */
    far: 1.8,
    /** It holds close by on the right, for its name, from here to `leave`. */
    title: 2.9,
    leave: 4.3,
} as const;

export const bossEnemy = (s: AssaultState): Enemy | undefined =>
    s.boss ? s.enemies.find((e) => e.id === s.boss?.enemyId) : undefined;

const restingVoice = (rest: number): BossVoice => ({
    move: null,
    source: 0,
    age: 0,
    emitted: 0,
    rest,
    x: 0,
    y: 0,
    angle: 0,
    turn: 1,
});

export function spawnBoss(s: AssaultState): void {
    const boss = spawnEnemy(s, 'boss', BEHIND, null);
    s.boss = {
        enemyId: boss.id,
        age: 0,
        phase: 0,
        yaw: Math.PI,
        bank: 0,
        exposed: false,
        enraged: false,
        voices: [restingVoice(1)],
        turn: 0,
        trail: [],
        trailIn: 0,
    };
    // From its second round on it plays a light pattern over its others.
    if (loopAt(s.sector) > 0) s.boss.voices.push(restingVoice(3.4));
    sectorAt(s.sector).hardpoints.forEach(({ pattern }, mount) => {
        const node = spawnEnemy(s, 'node', hardpoint(s, boss, mount), null);
        node.mount = mount;
        node.pattern = pattern;
    });
}

/** Where the boss's hardpoint `mount` is right now, on its hull as it is turned and leant. */
export function hardpoint(s: AssaultState, boss: Vec3, mount: number): Vec3 {
    const { at } = sectorAt(s.sector).hardpoints[mount];
    const { yaw, bank } = s.boss ?? { yaw: 0, bank: 0 };
    const x = at.x * Math.cos(bank) - at.y * Math.sin(bank);
    const y = at.x * Math.sin(bank) + at.y * Math.cos(bank);
    return {
        x: boss.x + x * Math.cos(yaw) + at.z * Math.sin(yaw),
        y: boss.y + y,
        z: boss.z - x * Math.sin(yaw) + at.z * Math.cos(yaw),
    };
}

// --------------------------------------------------------------------------------------- attacks

/** How long a source glows before its move starts, and the boss rests after one. */
const WIND_UP = 0.5;
const REST = 0.7;
const RAGE_REST = 0.35;
const SECOND_REST = 4.5;
/** The most the sector's pace quickens the moves, and what rage adds to that. */
const RATE_MAX = 1.7;
const RAGE_RATE = 1.25;

/** What the second voice may play over the first: moves that leave the sky open for another. */
const LIGHT: readonly BossMove[] = ['volley', 'summon'];

/** Hands a rested voice its next move: the living nodes take turns, then the bare core plays its
 *  own. */
function startMove(s: AssaultState, b: BossState, boss: Enemy, voice: BossVoice): void {
    const { hardpoints, core } = sectorAt(s.sector);
    const second = voice !== b.voices[0];
    if (second && b.voices[0].move === core[0]) {
        // A signature is played alone.
        voice.rest = REST;
        return;
    }
    const allowed = (move: BossMove | null) => move !== null && (!second || LIGHT.includes(move));
    if (b.exposed) {
        voice.source = boss.id;
        // The second voice leaves the first its turn.
        voice.move = second ? (core.find(allowed) ?? null) : core[b.turn++ % core.length];
    } else {
        const busy = new Set(b.voices.map((other) => other.source));
        for (let i = 0; i < hardpoints.length && voice.move === null; i++) {
            const mount = second ? i : b.turn++ % hardpoints.length;
            const node = s.enemies.find((e) => e.kind === 'node' && e.mount === mount && e.hp > 0);
            if (!node || busy.has(node.id) || !allowed(node.pattern)) continue;
            voice.source = node.id;
            voice.move = node.pattern;
        }
    }
    if (voice.move === null) {
        voice.rest = REST;
        return;
    }
    if (voice.move === core[0]) {
        // Nor does another begin that was only winding up.
        for (const other of b.voices) {
            if (other !== voice && other.age < 0) Object.assign(other, restingVoice(SECOND_REST));
        }
    }
    voice.age = -WIND_UP;
    voice.emitted = 0;
    voice.angle = nextRandom(s) * Math.PI * 2;
    voice.turn = nextRandom(s) < 0.5 ? -1 : 1;
}

function stepVoice(s: AssaultState, b: BossState, boss: Enemy, voice: BossVoice, dt: number): void {
    const { fireRate } = difficultyAt(s.sector);
    const stop = () => {
        voice.move = null;
        voice.source = 0;
        voice.rest =
            voice === b.voices[0]
                ? (b.enraged ? RAGE_REST : REST) / Math.sqrt(fireRate)
                : SECOND_REST;
    };
    if (voice.move === null) {
        voice.rest -= dt;
        if (voice.rest <= 0) startMove(s, b, boss, voice);
        return;
    }
    const source = s.enemies.find((e) => e.id === voice.source && e.hp > 0);
    if (!source) {
        stop();
        return;
    }
    voice.age += dt;
    if (voice.age < 0) return;
    const core = source === boss;
    const from = {
        x: source.x + (core ? Math.sin(b.yaw) * NOSE : 0),
        y: source.y,
        z: source.z + (core ? Math.cos(b.yaw) * NOSE : source.rz * 0.9),
    };
    const rate = Math.min(RATE_MAX, fireRate) * (b.enraged ? RAGE_RATE : 1);
    const move = MOVES[voice.move];
    move.play({ s, b, voice, source, from, rate });
    // Beams still burning belong to this move: the next one never crosses them.
    const burning = s.beams.some((beam) => beam.owner === source.id);
    if (voice.age >= move.seconds / rate && !burning) stop();
}

// ---------------------------------------------------------------------------------------- flight

/** Where its entrance starts, and the far end of its pass over the ship. */
const BEHIND: Vec3 = { x: -12, y: 42, z: 120 };
const AHEAD: Vec3 = { x: 12, y: 18, z: -130 };

/** Where it holds for its name: near enough to fill the right of the view, far enough that no hull
 *  reaches the ship. */
const CLOSE: Vec3 = { x: 31, y: 8, z: -68 };
const DRIFTED: Vec3 = { x: 28, y: 7, z: -64 };
const STATION: Vec3 = { x: 0, y: BOSS_HOVER, z: BOSS_Z };

/** Turns the hull as its entrance has it `t` seconds into the warning, and returns where it is. */
function enter(b: BossState, t: number): Vec3 {
    const { over, far, title, leave } = BOSS_ENTRANCE;
    const span = (from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
    const between = (from: Vec3, to: Vec3, k: number): Vec3 => ({
        x: from.x + (to.x - from.x) * k,
        y: from.y + (to.y - from.y) * k,
        z: from.z + (to.z - from.z) * k,
    });
    // Tail first as it overtakes, then about; it shows its flank while its name is up.
    const about = smooth(span(over + 0.3, title - 0.2));
    const posed = smooth(span(far, title)) * (1 - smooth(span(leave, WARNING_SECONDS)));
    b.yaw = Math.PI * (1 - about) - 0.3 * posed;
    b.bank = 0.5 * Math.sin(Math.PI * smooth(span(over, title))) - 0.06 * posed;
    if (t < far) {
        // Fast over the ship, then slower as it draws ahead; it sinks only once it is past, so its
        // keel stays clear of the camera.
        const at = between(BEHIND, AHEAD, 1 - (1 - span(0, far)) ** 2.2);
        at.y = BEHIND.y + (AHEAD.y - BEHIND.y) * smooth(span(over * 0.6, far - 0.2));
        return at;
    }
    if (t < title) return between(AHEAD, CLOSE, smooth(span(far, title)));
    if (t < leave) return between(CLOSE, DRIFTED, span(title, leave));
    return between(DRIFTED, STATION, smooth(span(leave, WARNING_SECONDS)));
}

/** The boss's figure in the fight: radians a second, and how much nearer rage brings it. */
const PACE = 0.42;
const RAGE_PACE = 0.62;
const RAGE_NEARER = 10;

/** Turns the hull as it weaves about its station, and returns where it is `dt` on. */
function hover(s: AssaultState, b: BossState, boss: Enemy, dt: number): Vec3 {
    b.phase += dt * (b.enraged ? RAGE_PACE : PACE);
    const look = Math.atan2(s.player.x * 0.4 - boss.x, -boss.z);
    b.yaw += (look + 0.3 * Math.sin(b.phase * 1.07) - b.yaw) * approach(4, dt);
    b.bank += (-0.1 * Math.cos(b.phase) - b.bank) * approach(2, dt);
    const x = 10 * Math.sin(b.phase);
    const y = BOSS_HOVER + 3 * Math.sin(b.phase * 1.45);
    const z = BOSS_Z + (b.enraged ? RAGE_NEARER : 0);
    const close = approach(1.5, dt);
    return {
        x: boss.x + (x - boss.x) * close,
        y: boss.y + (y - boss.y) * close,
        z: boss.z + (z - boss.z) * close,
    };
}

/** Moves `e` to `to` and gives it the velocity that took it there. */
function carry(e: Enemy, to: Vec3, dt: number): void {
    if (dt > 0) {
        e.vx = (to.x - e.x) / dt;
        e.vy = (to.y - e.y) / dt;
        e.vz = (to.z - e.z) / dt;
    }
    e.x = to.x;
    e.y = to.y;
    e.z = to.z;
}

/** Moves the boss and its nodes, and plays its patterns. `dt` is hostile time. */
export function stepBoss(s: AssaultState, dt: number): void {
    const b = s.boss;
    const boss = bossEnemy(s);
    if (!b || !boss) return;
    if (s.stage === 'warning') carry(boss, enter(b, s.stageAge), dt);
    else {
        b.age += dt;
        carry(boss, hover(s, b, boss, dt), dt);
    }
    let nodes = 0;
    for (const e of s.enemies) {
        if (e.kind !== 'node' || e.hp <= 0) continue;
        nodes++;
        carry(e, hardpoint(s, boss, e.mount), dt);
    }
    if (s.stage !== 'boss') return;

    rememberShip(s, b, dt);
    if (nodes === 0 && !b.exposed) {
        b.exposed = true;
        b.turn = 0;
        b.voices.forEach((voice, i) => Object.assign(voice, restingVoice(1.4 + i * 3)));
        s.events.push({ kind: 'boss-exposed' });
    }
    if (b.exposed && !b.enraged && boss.hp < boss.maxHp * ENRAGE_AT) {
        b.enraged = true;
        s.events.push({ kind: 'boss-enraged' });
    }
    for (const voice of b.voices) stepVoice(s, b, boss, voice, dt);
}
