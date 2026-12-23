import { nextRandom } from '../rng';
import { difficultyAt, sectorAt } from './sectors';
import type { AssaultState, Enemy, EnemyKind, FirePattern, FlightPath, Vec3 } from './types';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export const smooth = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
};

function bezier(p: readonly [Vec3, Vec3, Vec3, Vec3], t: number, out: Vec3): Vec3 {
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    out.x = a * p[0].x + b * p[1].x + c * p[2].x + d * p[3].x;
    out.y = a * p[0].y + b * p[1].y + c * p[2].y + d * p[3].y;
    out.z = a * p[0].z + b * p[1].z + c * p[2].z + d * p[3].z;
    return out;
}

/** Writes the path's point at `age` seconds into `out`; false once the path has ended. */
export function pathPoint(path: FlightPath, age: number, out: Vec3): boolean {
    const [, , , station] = path.entry;
    const { sway } = path;
    const swayAt = (seconds: number) => {
        // The figure grows in from the station, so the entry flows into it.
        const grow = smooth(seconds / 1.2);
        out.x = station.x + grow * sway.ax * Math.sin(sway.wx * seconds + sway.phase);
        out.y = station.y + grow * sway.ay * Math.sin(sway.wy * seconds + sway.phase * 1.7);
        out.z = station.z;
    };
    if (age < path.entrySeconds) {
        bezier(path.entry, age / path.entrySeconds, out);
        return true;
    }
    const held = age - path.entrySeconds;
    if (held < path.holdSeconds) {
        swayAt(held);
        return true;
    }
    const leaving = held - path.holdSeconds;
    if (leaving >= path.exitSeconds) return false;
    swayAt(path.holdSeconds);
    const t = leaving / path.exitSeconds;
    const ease = t * t;
    out.x += (path.exit.x - out.x) * ease;
    out.y += (path.exit.y - out.y) * ease;
    out.z += (path.exit.z - out.z) * ease;
    return true;
}

/** The path of an enemy `age` seconds along it that leaves now, or once it has entered. */
export function breakOff(path: FlightPath, age: number): FlightPath {
    const held = Math.max(0, age - path.entrySeconds);
    return { ...path, holdSeconds: Math.min(path.holdSeconds, held) };
}

interface KindSpec {
    hp: number;
    r: [number, number, number];
}
export const ENEMY_SPECS: Record<EnemyKind, KindSpec> = {
    drone: { hp: 10, r: [1.5, 1.3, 1.6] },
    seeker: { hp: 18, r: [1.3, 1.3, 1.3] },
    fighter: { hp: 46, r: [3.3, 2.3, 3.4] },
    heavy: { hp: 270, r: [5.4, 4.4, 6.4] },
    node: { hp: 190, r: [3, 3, 3] },
    boss: { hp: 3400, r: [13, 9, 15] },
};

export function spawnEnemy(
    state: AssaultState,
    kind: EnemyKind,
    at: Vec3,
    path: FlightPath | null,
    delay = 0,
    fire: FirePattern = 'none',
    fireIn = 1.5
): Enemy {
    const spec = ENEMY_SPECS[kind];
    const scale = difficultyAt(state.sector);
    const hp = Math.round(spec.hp * (kind === 'boss' ? scale.bossHp : scale.hp));
    const enemy: Enemy = {
        id: state.nextId++,
        kind,
        x: at.x,
        y: at.y,
        z: at.z,
        vx: 0,
        vy: 0,
        vz: 0,
        hp,
        maxHp: hp,
        rx: spec.r[0],
        ry: spec.r[1],
        rz: spec.r[2],
        age: -delay,
        path,
        fire,
        fireIn: fireIn / scale.fireRate,
        flash: 0,
        locks: 0,
        orbit: 0,
        volley: 0,
    };
    state.enemies.push(enemy);
    return enemy;
}

/** Paths end past the camera. */
const BEHIND = 24;
const NO_SWAY = { ax: 0, ay: 0, wx: 0, wy: 0, phase: 0 };

type Formation = (state: AssaultState) => void;

const rnd = (s: AssaultState, lo: number, hi: number) => lo + nextRandom(s) * (hi - lo);
const side = (s: AssaultState): -1 | 1 => (nextRandom(s) < 0.5 ? -1 : 1);

/** A line of drones that loops in from one side, crosses in front of the player and leaves. */
const snake: Formation = (s) => {
    const from = side(s);
    const y = rnd(s, -4, 6);
    const n = 8 + difficultyAt(s.sector).extra;
    const path: FlightPath = {
        entry: [
            v(from * 70, y + 18, -190),
            v(from * -30, y + 6, -120),
            v(from * -26, y - 6, -62),
            v(from * 6, y, -48),
        ],
        entrySeconds: 3.4,
        holdSeconds: 0,
        sway: NO_SWAY,
        exit: v(from * 40, y + 10, BEHIND),
        exitSeconds: 1.9,
    };
    for (let i = 0; i < n; i++) {
        spawnEnemy(s, 'drone', path.entry[0], path, i * 0.17, i % 3 === 0 ? 'single' : 'none', 2.4);
    }
};

/** Two strands of drones wound round each other, straight at the player. */
const helix: Formation = (s) => {
    const cx = rnd(s, -5, 5);
    const cy = rnd(s, -2, 3);
    const n = 12 + difficultyAt(s.sector).extra;
    for (let i = 0; i < n; i++) {
        const a = i * 0.55 + (i % 2) * Math.PI;
        const x = cx + Math.cos(a) * 7;
        const y = cy + Math.sin(a) * 5;
        const path: FlightPath = {
            entry: [
                v(cx, cy + 14, -210),
                v(cx + Math.cos(a) * 16, cy + Math.sin(a) * 12, -150),
                v(cx + Math.cos(a + 2) * 10, cy + Math.sin(a + 2) * 8, -90),
                v(x, y, -58),
            ],
            entrySeconds: 2.8,
            holdSeconds: 0.5,
            sway: { ax: 2, ay: 2, wx: 3, wy: 3, phase: a },
            exit: v(x * 1.6, y * 1.6, BEHIND),
            exitSeconds: 1.7,
        };
        spawnEnemy(s, 'drone', path.entry[0], path, i * 0.13, i % 4 === 0 ? 'single' : 'none', 2);
    }
};

/** A V of fighters that takes station, trades fire and peels off past the camera. */
const vee: Formation = (s) => {
    const from = side(s);
    const n = 3 + Math.min(3, Math.ceil(difficultyAt(s.sector).extra / 2));
    const cy = rnd(s, -1, 4);
    for (let i = 0; i < n; i++) {
        const k = i - (n - 1) / 2;
        const x = k * 9.5;
        const y = cy + Math.abs(k) * 2.2 - 1;
        const z = -50 - Math.abs(k) * 6;
        const path: FlightPath = {
            entry: [
                v(from * 60 + x, 34 + y, -210),
                v(from * 30 + x, 16 + y, -150),
                v(x * 1.4, y - 5, -95),
                v(x, y, z),
            ],
            entrySeconds: 2.6,
            holdSeconds: 6.5,
            sway: { ax: 3.2, ay: 1.6, wx: 0.9, wy: 1.3, phase: i * 0.8 },
            exit: v(x * 2.6 + from * 10, y + 9, BEHIND),
            exitSeconds: 1.8,
        };
        spawnEnemy(s, 'fighter', path.entry[0], path, i * 0.22, 'burst', 3 + i * 0.35);
    }
};

/** Fighters from both sides at once, crossing over. */
const pincer: Formation = (s) => {
    const n = 2 + Math.min(2, Math.floor(difficultyAt(s.sector).extra / 2));
    for (const from of [-1, 1] as const) {
        for (let i = 0; i < n; i++) {
            const x = from * (6 + i * 8);
            const y = from * 2.5 + i * 1.5;
            const path: FlightPath = {
                entry: [
                    v(from * -95, y - 6, -120),
                    v(from * -40, y + 14, -110),
                    v(from * -4, y, -84),
                    v(x, y, -46 - i * 8),
                ],
                entrySeconds: 2.5,
                holdSeconds: 5.5,
                sway: { ax: 4, ay: 2.2, wx: 1.1, wy: 0.8, phase: i + from },
                exit: v(from * 34, y - 4, BEHIND),
                exitSeconds: 1.9,
            };
            spawnEnemy(s, 'fighter', path.entry[0], path, i * 0.4, 'burst', 2.8 + i * 0.5);
        }
    }
};

/** One or two heavies behind a screen of drones. */
const escort: Formation = (s) => {
    const n = s.sector >= 3 ? 2 : 1;
    for (let i = 0; i < n; i++) {
        const x = n === 1 ? rnd(s, -4, 4) : (i - 0.5) * 26;
        const path: FlightPath = {
            entry: [v(x * 3, -30, -230), v(x * 2, -12, -170), v(x, 8, -110), v(x, 3, -64)],
            entrySeconds: 3.6,
            holdSeconds: 15,
            sway: { ax: 5, ay: 2, wx: 0.45, wy: 0.7, phase: i * 2 },
            exit: v(x * 3, 26, BEHIND),
            exitSeconds: 2.8,
        };
        const fire: FirePattern = nextRandom(s) < 0.5 ? 'ring' : 'fan';
        spawnEnemy(s, 'heavy', path.entry[0], path, i * 0.6, fire, 4 + i);
    }
    snake(s);
};

/** Seekers that home in on the ship; shoot them, or roll through them. */
const seekers: Formation = (s) => {
    const n = 6 + difficultyAt(s.sector).extra;
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        spawnEnemy(
            s,
            'seeker',
            v(Math.cos(a) * 26, Math.sin(a) * 15 + 3, -170 - i * 3),
            null,
            i * 0.28
        );
    }
};

/** What each wave of a sector draws from; the last wave always brings heavies. */
const EARLY: readonly Formation[] = [snake, helix, vee];
const LATE: readonly Formation[] = [helix, vee, pincer, seekers, escort];

export function spawnWave(state: AssaultState): void {
    const waves = sectorAt(state.sector).waves;
    const { wave } = state;
    if (wave === waves - 1) {
        escort(state);
        if (state.sector > 0) seekers(state);
        return;
    }
    // The run's first waves are fixed, so it opens the same gentle way every time.
    if (state.sector === 0 && wave < 3) {
        [snake, vee, helix][wave](state);
        return;
    }
    const pool = wave < 2 ? EARLY : LATE;
    pool[Math.floor(nextRandom(state) * pool.length)](state);
    if (state.sector > 0 && wave > 3 && nextRandom(state) < 0.25 + 0.05 * state.sector) {
        EARLY[Math.floor(nextRandom(state) * EARLY.length)](state);
    }
}
