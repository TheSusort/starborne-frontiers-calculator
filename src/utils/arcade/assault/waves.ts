import { nextRandom } from '../rng';
import { CRUISE_SPEED } from './constants';
import { difficultyAt, loopAt, sectorAt } from './sectors';
import { addRock, spawnEnemy } from './spawn';
import type { AssaultState, FirePattern, FlightPath, FormationId, Vec3 } from './types';

export { smooth } from './paths';
export { spawnEnemy } from './spawn';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Paths end past the camera. */
const BEHIND = 24;
const NO_SWAY = { ax: 0, ay: 0, wx: 0, wy: 0, phase: 0, phaseY: 0 };
/** A sway that carries on round a circle, `phase` radians along it, at `w` radians a second. */
const circle = (rx: number, ry: number, phase: number, w: number) => ({
    ax: rx,
    ay: ry,
    wx: w,
    wy: w,
    phase: phase + Math.PI / 2,
    phaseY: phase,
});

const rnd = (s: AssaultState, lo: number, hi: number) => lo + nextRandom(s) * (hi - lo);
const side = (s: AssaultState): -1 | 1 => (nextRandom(s) < 0.5 ? -1 : 1);

/** A formation's size: `base`, `share` of what the sector adds, and half as many again under the
 *  'swarm' contract. */
function crowd(s: AssaultState, base: number, share = 1): number {
    const n = base + Math.floor(difficultyAt(s.sector).extra * share);
    return s.contract === 'swarm' ? Math.ceil(n * 1.5) : n;
}

type Formation = (s: AssaultState) => void;

/** A line of drones that loops in from one side, crosses in front of the ship and leaves. */
const snake: Formation = (s) => {
    const from = side(s);
    const y = rnd(s, -4, 6);
    const n = crowd(s, 8);
    const path: FlightPath = {
        entry: [
            v(from * 70, y + 18, -170),
            v(from * -30, y + 6, -110),
            v(from * -26, y - 6, -62),
            v(from * 6, y, -48),
        ],
        entrySeconds: 3.2,
        holdSeconds: 0,
        sway: NO_SWAY,
        exit: v(from * 40, y + 10, BEHIND),
        exitSeconds: 1.9,
    };
    for (let i = 0; i < n; i++) {
        spawnEnemy(s, 'drone', path.entry[0], path, i * 0.17, i % 3 === 0 ? 'single' : 'none', 2.4);
    }
};

/** Two strands of drones wound round each other, straight at the ship. */
const helix: Formation = (s) => {
    const cx = rnd(s, -5, 5);
    const cy = rnd(s, -2, 3);
    const n = crowd(s, 12);
    for (let i = 0; i < n; i++) {
        const a = i * 0.55 + (i % 2) * Math.PI;
        const x = cx + Math.cos(a) * 7;
        const y = cy + Math.sin(a) * 5;
        const path: FlightPath = {
            entry: [
                v(cx, cy + 14, -200),
                v(cx + Math.cos(a) * 16, cy + Math.sin(a) * 12, -140),
                v(cx + Math.cos(a + 2) * 10, cy + Math.sin(a + 2) * 8, -85),
                v(x, y, -56),
            ],
            entrySeconds: 2.6,
            holdSeconds: 0.5,
            sway: { ax: 2, ay: 2, wx: 3, wy: 3, phase: a, phaseY: a * 1.7 },
            exit: v(x * 1.6, y * 1.6, BEHIND),
            exitSeconds: 1.7,
        };
        spawnEnemy(s, 'drone', path.entry[0], path, i * 0.13, i % 4 === 0 ? 'single' : 'none', 2);
    }
};

/** A V of fighters that takes station, trades fire and peels off past the camera. */
const vee: Formation = (s) => {
    const from = side(s);
    const n = crowd(s, 3, 0.5);
    const cy = rnd(s, -1, 4);
    for (let i = 0; i < n; i++) {
        const k = i - (n - 1) / 2;
        const x = k * Math.min(9.5, 46 / n);
        const y = cy + Math.abs(k) * 2.2 - 1;
        const z = -50 - Math.abs(k) * 5;
        const path: FlightPath = {
            entry: [
                v(from * 60 + x, 34 + y, -190),
                v(from * 30 + x, 16 + y, -140),
                v(x * 1.4, y - 5, -90),
                v(x, y, z),
            ],
            entrySeconds: 2.4,
            holdSeconds: 6.5,
            sway: { ax: 3.2, ay: 1.6, wx: 0.9, wy: 1.3, phase: i * 0.8, phaseY: i * 1.4 },
            exit: v(x * 2.6 + from * 10, y + 9, BEHIND),
            exitSeconds: 1.8,
        };
        spawnEnemy(s, 'fighter', path.entry[0], path, i * 0.22, 'burst', 2.8 + i * 0.35);
    }
};

/** Fighters from both sides at once, crossing over. */
const pincer: Formation = (s) => {
    const n = crowd(s, 2, 0.34);
    for (const from of [-1, 1] as const) {
        for (let i = 0; i < n; i++) {
            const x = from * (6 + i * 7);
            const y = from * 2.5 + i * 1.5;
            const path: FlightPath = {
                entry: [
                    v(from * -95, y - 6, -110),
                    v(from * -40, y + 14, -100),
                    v(from * -4, y, -80),
                    v(x, y, -46 - i * 7),
                ],
                entrySeconds: 2.3,
                holdSeconds: 5.5,
                sway: { ax: 4, ay: 2.2, wx: 1.1, wy: 0.8, phase: i + from, phaseY: i * 1.7 + from },
                exit: v(from * 34, y - 4, BEHIND),
                exitSeconds: 1.9,
            };
            spawnEnemy(s, 'fighter', path.entry[0], path, i * 0.4, 'burst', 2.6 + i * 0.5);
        }
    }
};

/** One or two heavies behind a screen of drones. */
const escort: Formation = (s) => {
    const n = crowd(s, 1, s.sector >= 3 ? 0.4 : 0);
    for (let i = 0; i < n; i++) {
        const x = n === 1 ? rnd(s, -4, 4) : (i - (n - 1) / 2) * Math.min(26, 52 / n);
        const path: FlightPath = {
            entry: [v(x * 3, -30, -210), v(x * 2, -12, -150), v(x, 8, -100), v(x, 3, -64)],
            entrySeconds: 3.2,
            holdSeconds: 15,
            sway: { ax: 5, ay: 2, wx: 0.45, wy: 0.7, phase: i * 2, phaseY: i * 3.4 },
            exit: v(x * 3, 26, BEHIND),
            exitSeconds: 2.8,
        };
        const fire: FirePattern = nextRandom(s) < 0.5 ? 'ring' : 'fan';
        spawnEnemy(s, 'heavy', path.entry[0], path, i * 0.6, fire, 3.8 + i);
    }
    snake(s);
};

/** Seekers that home in on the ship; shoot them, or roll through them. */
const seekers: Formation = (s) => {
    const n = crowd(s, 6);
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        spawnEnemy(
            s,
            'seeker',
            v(Math.cos(a) * 26, Math.sin(a) * 15 + 3, -150 - i * 3),
            null,
            i * 0.28
        );
    }
};

/** Ranks of riders abreast, low over the road, that crest one after another like a wave behind
 *  the fighter leading them. */
const convoy: Formation = (s) => {
    const n = crowd(s, 5, 0.5);
    for (let rank = 0; rank < 2; rank++) {
        for (let i = 0; i < n; i++) {
            const k = i - (n - 1) / 2;
            const x = k * Math.min(6.4, 34 / n);
            const path: FlightPath = {
                entry: [
                    v(x * 1.6, -9, -200),
                    v(x * 1.5, -9, -140),
                    v(x * 1.3, -8, -90),
                    v(x, -3, -52 - rank * 12),
                ],
                entrySeconds: 2.3,
                holdSeconds: 3 + rank * 0.8,
                sway: { ax: 0, ay: 4.6, wx: 0, wy: 2.6, phase: 0, phaseY: k * 0.75 + rank * 1.6 },
                exit: v(x * 1.5, 7, BEHIND),
                exitSeconds: 1.4,
            };
            const fires = (i + rank) % 2 === 0 ? 'single' : 'none';
            spawnEnemy(s, 'drone', path.entry[0], path, rank * 0.7, fires, 2.4 + i * 0.2);
        }
    }
    const lead: FlightPath = {
        entry: [v(0, -6, -180), v(0, -6, -120), v(0, 2, -80), v(0, 5, -44)],
        entrySeconds: 2.2,
        holdSeconds: 5,
        sway: { ax: 9, ay: 1.5, wx: 1.1, wy: 1.7, phase: 0, phaseY: 0 },
        exit: v(0, 24, BEHIND),
        exitSeconds: 1.8,
    };
    spawnEnemy(s, 'fighter', lead.entry[0], lead, 0, 'burst', 2.6);
};

/** Raiders that ride in behind boulders; break the rock, or wait until they swing out of its
 *  shadow and open fire. */
const rockfall: Formation = (s) => {
    const n = crowd(s, 6, 0.6);
    const spin = nextRandom(s) * Math.PI * 2;
    const from = -225;
    const ride = 2.4;
    /** What the scenery covers in a third of the ride: a path of such steps keeps its pace. */
    const third = (CRUISE_SPEED * ride) / 3;
    for (let i = 0; i < n; i++) {
        const a = spin + i * 2.4;
        const x = Math.cos(a) * (3 + (i % 3) * 3.5);
        const y = Math.sin(a) * (2 + (i % 3) * 2);
        const wait = i * 0.45;
        addRock(s, { x, y, z: from - CRUISE_SPEED * wait, r: 3 });
        const out = v(x * 1.5 + Math.cos(a) * 6, y + Math.sin(a) * 5, -56 - (i % 3) * 5);
        const behind = from - 6;
        const path: FlightPath = {
            entry: [v(x, y, behind), v(x, y, behind + third), v(x, y, behind + 2 * third), out],
            entrySeconds: ride,
            holdSeconds: 2.6,
            sway: { ax: 2, ay: 1.4, wx: 1.6, wy: 2.1, phase: a, phaseY: a },
            exit: v(out.x * 2.4, out.y * 2 + 6, BEHIND),
            exitSeconds: 1.6,
        };
        const kind = i % 3 === 0 ? 'fighter' : 'drone';
        const fire = kind === 'fighter' ? 'burst' : 'single';
        spawnEnemy(s, kind, path.entry[0], path, wait, fire, ride + 0.5);
    }
};

/** A wheel of drones on four spokes. It turns in place, then rolls right over the ship: slip
 *  between two spokes. */
const windmill: Formation = (s) => {
    const arms = 4;
    const n = crowd(s, 3, 0.34);
    const w = side(s) * 0.95;
    const cx = rnd(s, -3, 3);
    for (let arm = 0; arm < arms; arm++) {
        for (let i = 0; i < n; i++) {
            const a = (arm / arms) * Math.PI * 2;
            const r = 4.6 + i * 4.1;
            const path: FlightPath = {
                entry: [
                    v(cx + Math.cos(a) * r * 3, Math.sin(a) * r * 2.4, -200),
                    v(cx + Math.cos(a - 1) * r * 2, Math.sin(a - 1) * r * 1.6, -150),
                    v(cx + Math.cos(a - 2) * r * 0.4, 1 + Math.sin(a - 2) * r * 0.4, -90),
                    v(cx, 1, -58),
                ],
                entrySeconds: 2.5,
                holdSeconds: 4.6,
                sway: circle(r, r * 0.78, a, w),
                exit: v(cx + Math.cos(a + w * 4.6) * r, Math.sin(a + w * 4.6) * r * 0.78, BEHIND),
                exitSeconds: 1.7,
            };
            const fires = i === n - 1 ? 'single' : 'none';
            spawnEnemy(s, 'drone', path.entry[0], path, i * 0.12, fires, 3 + arm * 0.5);
        }
    }
};

/** Two rings of drones that circle a gunship opposite ways, as if falling into it, until it flings
 *  them at the ship. */
const maelstrom: Formation = (s) => {
    const turn = side(s);
    for (const [ring, r, spin] of [
        [0, 17, 1.05],
        [1, 9.5, -1.5],
    ] as const) {
        const n = crowd(s, 7 - ring * 2, 0.5);
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const path: FlightPath = {
                entry: [
                    v(Math.cos(a) * 90, Math.sin(a) * 60, -170),
                    v(Math.cos(a + turn) * 50, Math.sin(a + turn) * 34, -110),
                    v(Math.cos(a + turn * 2) * 14, 1 + Math.sin(a + turn * 2) * 10, -75),
                    v(0, 1.5, -60),
                ],
                entrySeconds: 2.4,
                holdSeconds: 4 + i * 0.35,
                sway: circle(r, r * 0.6, a, spin * turn),
                exit: v(rnd(s, -12, 12), rnd(s, -6, 6), BEHIND),
                exitSeconds: 1.3,
            };
            const fires = i % 3 === 0 ? 'single' : 'none';
            spawnEnemy(s, 'drone', path.entry[0], path, i * 0.08, fires, 3 + i * 0.3);
        }
    }
    const eye: FlightPath = {
        entry: [v(0, 40, -190), v(0, 20, -140), v(0, 4, -100), v(0, 1.5, -66)],
        entrySeconds: 2.6,
        holdSeconds: 7,
        sway: { ax: 2, ay: 1, wx: 0.6, wy: 0.9, phase: 0, phaseY: 0 },
        exit: v(turn * 40, 20, BEHIND),
        exitSeconds: 2,
    };
    spawnEnemy(s, 'fighter', eye.entry[0], eye, 0, 'ring', 3.4);
};

/** Fighters that charge one after another out of the storm, cross close in front of the ship
 *  firing a broadside, and are gone. */
const lancers: Formation = (s) => {
    const n = crowd(s, 4, 0.5);
    const first = side(s);
    for (let i = 0; i < n; i++) {
        const from = i % 2 === 0 ? first : -first;
        const y = rnd(s, -4, 5);
        const path: FlightPath = {
            entry: [
                v(from * 80, y + 26, -170),
                v(from * 46, y + 10, -110),
                v(from * 26, y + 1, -46),
                v(from * -9, y, -34),
            ],
            entrySeconds: 2.3,
            holdSeconds: 0.5,
            sway: { ax: 0, ay: 1, wx: 0, wy: 3, phase: 0, phaseY: 0 },
            exit: v(from * -60, y - 6, BEHIND),
            exitSeconds: 1.2,
        };
        spawnEnemy(s, 'fighter', path.entry[0], path, i * 0.75, 'fan', 1.5);
    }
};

const FORMATIONS: Record<FormationId, Formation> = {
    snake,
    helix,
    vee,
    pincer,
    escort,
    seekers,
    convoy,
    rockfall,
    windmill,
    maelstrom,
    lancers,
};

/** What a sector's first waves draw from, and its later ones; its signature flies at set places
 *  and its last wave always brings heavies. */
const EARLY: readonly FormationId[] = ['snake', 'helix', 'vee'];
const LATE: readonly FormationId[] = ['helix', 'vee', 'pincer', 'seekers', 'escort', 'snake'];
/** The run's first waves are fixed, so it opens the same gentle way every time. */
const OPENING: readonly FormationId[] = ['snake', 'convoy', 'vee', 'helix'];

/** Flies in the sector's wave number `state.wave`, never the formation of the wave before it. */
export function spawnWave(s: AssaultState): void {
    const { waves, signature } = sectorAt(s.sector);
    const { wave } = s;
    const fly = (id: FormationId) => {
        FORMATIONS[id](s);
        s.formation = id;
    };
    const draw = (pool: readonly FormationId[]) => {
        const left = pool.filter((id) => id !== s.formation);
        return left[Math.floor(nextRandom(s) * left.length)];
    };
    if (s.sector === 0 && wave < OPENING.length) {
        fly(OPENING[wave]);
        return;
    }
    if (wave === waves - 1) {
        if (s.sector > 0) seekers(s);
        fly('escort');
        return;
    }
    const last = wave === waves - 2;
    // The wave before the last leaves the heavies to it.
    const pool = (wave < 2 ? EARLY : LATE).filter((id) => !last || id !== 'escort');
    if (wave === 1 || wave === 4 || (wave === 7 && !last)) fly(signature);
    else fly(draw(pool));
    // Later sectors send a second flight along with some of their waves.
    const second = 0.2 + 0.05 * s.sector + 0.15 * loopAt(s.sector);
    if (s.sector > 0 && wave > 2 && nextRandom(s) < second) FORMATIONS[draw(EARLY)](s);
}
