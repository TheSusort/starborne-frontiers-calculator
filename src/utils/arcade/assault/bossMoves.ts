import { nextRandom } from '../rng';
import { ARENA_X, ARENA_Y } from './constants';
import { strike } from './hazards';
import { difficultyAt } from './sectors';
import { addBeam, fireEnemyShot, spawnEnemy } from './spawn';
import { again } from './targeting';
import type {
    AssaultState,
    BossMove,
    BossState,
    BossVoice,
    Enemy,
    EnemyShotKind,
    Vec3,
} from './types';

/** One move as it plays: who fires it, from where, and how hard the boss is pressing. */
export interface Cue {
    s: AssaultState;
    b: BossState;
    voice: BossVoice;
    source: Enemy;
    from: Vec3;
    rate: number;
}

interface Spot {
    x: number;
    y: number;
}

const clamp = (n: number, reach: number) => Math.min(reach, Math.max(-reach, n));
const between = (s: AssaultState, lo: number, hi: number) => lo + nextRandom(s) * (hi - lo);

// ---------------------------------------------------------------------------------------- habits

const TRAIL_STEP = 0.1;
/** Pairs kept: six seconds of flight. */
const TRAIL_LENGTH = 60;
/** How closely the ship must repeat itself before the boss counts on it: units off its old place,
 *  plus this much per unit a second off its old velocity. */
const HABIT = 2.6;
const HABIT_VELOCITY = 0.12;

/** Notes where the ship is, ten times a second. */
export function rememberShip(s: AssaultState, b: BossState, dt: number): void {
    b.trailIn -= dt;
    if (b.trailIn > 0) return;
    b.trailIn = again(b.trailIn, dt, TRAIL_STEP);
    b.trail.push(s.player.x, s.player.y);
    if (b.trail.length > TRAIL_LENGTH * 2) b.trail.splice(0, 2);
}

/** How the ship was moving at the trail's pair `i`, in units a second. */
const velocityAt = (trail: readonly number[], i: number): Spot => ({
    x: (trail[2 * i] - trail[2 * i - 2]) / TRAIL_STEP,
    y: (trail[2 * i + 1] - trail[2 * i - 1]) / TRAIL_STEP,
});

/**
 * Where the ship will be in `seconds` if it keeps to its habit: where it went the last time it was
 * here flying this way. A ship that circles, swings back and forth or sits still is found out; for
 * one that does not repeat itself this is where it is now.
 */
function foresee(s: AssaultState, b: BossState, seconds: number): Spot {
    const { trail } = b;
    const { x, y } = s.player;
    const last = trail.length / 2 - 1;
    const ahead = Math.max(1, Math.round(seconds / difficultyAt(s.sector).shotSpeed / TRAIL_STEP));
    let best = -1;
    let bestOff = HABIT;
    if (last > ahead) {
        const now = velocityAt(trail, last);
        for (let i = last - ahead; i >= 1; i--) {
            const then = velocityAt(trail, i);
            const off =
                Math.hypot(trail[2 * i] - x, trail[2 * i + 1] - y) +
                Math.hypot(then.x - now.x, then.y - now.y) * HABIT_VELOCITY;
            if (off < bestOff) {
                best = i + ahead;
                bestOff = off;
            }
        }
    }
    return best < 0 ? { x, y } : { x: trail[2 * best], y: trail[2 * best + 1] };
}

/** The way the ship has been drifting over the last moments, in units a second. */
function drift(b: BossState): Spot {
    const { trail } = b;
    const last = trail.length / 2 - 1;
    const back = 4;
    if (last < back) return { x: 0, y: 0 };
    const seconds = back * TRAIL_STEP;
    return {
        x: (trail[2 * last] - trail[2 * (last - back)]) / seconds,
        y: (trail[2 * last + 1] - trail[2 * (last - back) + 1]) / seconds,
    };
}

// ----------------------------------------------------------------------------------------- tools

/** Runs `emit` for every volley due by now, `every` seconds apart from the move's start. */
function volleys({ voice }: Cue, every: number, max: number, emit: (i: number) => void): void {
    while (voice.emitted < max && voice.age >= voice.emitted * every) emit(voice.emitted++);
}

/** Fires at a point of the ship's plane so that it gets there after `seconds`, wherever on the
 *  hull it leaves from. The sector's pace shortens that. */
function shoot(
    { s, source, from }: Cue,
    x: number,
    y: number,
    seconds: number,
    kind: EnemyShotKind = 'orb'
): void {
    const length = Math.hypot(x - from.x, y - from.y, from.z);
    fireEnemyShot(s, source, from, x, y, length / seconds, kind);
}

/** A beam at (x, y) of the ship's plane that moves there at (vx, vy) while it burns. */
function beam(
    { s, source, from }: Cue,
    x: number,
    y: number,
    { vx = 0, vy = 0, warn = 1, burn = 0.4, r = 1.5, damage = 20 }
): void {
    const owner = source.id;
    addBeam(s, { from, x, y, vx, vy, warn, burn, r, damage, fromBoss: true, owner });
}

const inArena = (x: number, y: number, margin: number) =>
    Math.abs(x) < ARENA_X + margin && Math.abs(y) < ARENA_Y + margin;

// ----------------------------------------------------------------------------------------- moves

interface Move {
    seconds: number;
    /** Called every step from the end of the wind-up. */
    play(cue: Cue): void;
}

/** Every move asks for an answer of its own, given in its comment. */
export const MOVES: Record<BossMove, Move> = {
    /** Arms of shots that turn like a propeller about the middle of the arena, out to its
     *  corners. Fly round with them. */
    spiral: {
        seconds: 5,
        play(cue) {
            const { b, voice, rate } = cue;
            const arms = b.enraged ? 3 : 2;
            const every = 0.17 / rate;
            volleys(cue, every, Math.floor(4.4 / 0.17), (i) => {
                const turned = voice.angle + voice.turn * 0.85 * i * 0.17;
                for (let arm = 0; arm < arms; arm++) {
                    const a = turned + (arm / arms) * Math.PI * 2;
                    const c = Math.cos(a);
                    const n = Math.sin(a);
                    // Stretched, so every arm reaches the arena's edge whichever way it points.
                    const k = 1 / Math.max(Math.abs(c), Math.abs(n));
                    for (let r = (i % 2) * 0.17; r <= 1.05; r += 0.34) {
                        shoot(cue, c * k * r * ARENA_X, n * k * r * ARENA_Y, 1.6);
                    }
                }
            });
        },
    },
    /** Bursts of needles that walk out ahead of the ship along the way it is flying, or sit on it
     *  if it is not. Turn round. */
    volley: {
        seconds: 3.6,
        play(cue) {
            const { s, b, voice, rate } = cue;
            volleys(cue, 0.085 / rate, Math.floor(3.3 / 0.085), (i) => {
                // Ten to a burst, with a breath between bursts.
                const step = i % 14;
                if (step >= 10) return;
                if (step === 0) {
                    const habit = foresee(s, b, 1.2);
                    // How far off its present line the ship's habit will have taken it by then.
                    voice.x = habit.x - s.player.x;
                    voice.y = habit.y - s.player.y;
                }
                const { x: vx, y: vy } = drift(b);
                const known = Math.hypot(voice.x, voice.y) > 0.01;
                const t = step / 9;
                const x = s.player.x + (known ? voice.x : vx * 1.5 * t);
                const y = s.player.y + (known ? voice.y : vy * 1.5 * t);
                const spread = 1.5;
                shoot(
                    cue,
                    clamp(x + between(s, -spread, spread), ARENA_X + 1),
                    clamp(y + between(s, -spread, spread), ARENA_Y + 1),
                    1.2,
                    'needle'
                );
            });
        },
    },
    /** Walls of shots, each with one hole, never where the ship is. Fly to the hole. */
    curtain: {
        seconds: 4.8,
        play(cue) {
            const { s, b, rate } = cue;
            volleys(cue, 1.45 / rate, b.enraged ? 4 : 3, () => {
                const { player: p } = s;
                let gap = { x: 0, y: 0 };
                for (let tries = 0; tries < 8; tries++) {
                    gap = {
                        x: between(s, 2.5 - ARENA_X, ARENA_X - 2.5),
                        y: between(s, 2 - ARENA_Y, ARENA_Y - 2),
                    };
                    const away = Math.hypot(gap.x - p.x, gap.y - p.y);
                    if (away > 5 && away < 9) break;
                }
                const cell = 3.2;
                const x0 = between(s, 0, cell) - ARENA_X - 1.4;
                const y0 = between(s, 0, cell) - ARENA_Y - 1.4;
                for (let x = x0; x < ARENA_X + 1.4; x += cell) {
                    for (let y = y0; y < ARENA_Y + 1.4; y += cell) {
                        if (Math.hypot(x - gap.x, y - gap.y) > 4.4) shoot(cue, x, y, 1.9);
                    }
                }
            });
        },
    },
    /** A flower that opens over the whole sky with the ship in its heart and one petal missing.
     *  Leave along the missing petal. */
    bloom: {
        seconds: 4.8,
        play(cue) {
            const { s, b, rate } = cue;
            const flight = 1.6;
            volleys(cue, 1.5 / rate, 3, () => {
                const heart = foresee(s, b, flight);
                shoot(cue, heart.x, heart.y, flight);
                // The gap opens towards the middle of the arena, where there is room to use it.
                const gap = Math.atan2(-heart.y * 1.8, -heart.x) + between(s, -0.9, 0.9);
                for (let r = 2.4; r < 27; r += 3) {
                    const n = Math.floor((Math.PI * 2 * r) / 2.8);
                    for (let k = 0; k < n; k++) {
                        const off = ((k + 0.5) / n) * Math.PI * 2;
                        const aside = Math.min(off, Math.PI * 2 - off);
                        // The heart is whole: the petal is missing from its rim on.
                        if (r > 3 && (aside < 0.52 || aside * r < 4.2)) continue;
                        const x = heart.x + Math.cos(gap + off) * r;
                        const y = heart.y + Math.sin(gap + off) * r;
                        if (inArena(x, y, 1)) shoot(cue, x, y, flight);
                    }
                }
            });
        },
    },
    /** Pairs of beams that rake the arena, one along the line the ship is on and one on the side
     *  with more room, level and upright in turn. Get off the line the short way. */
    sweep: {
        seconds: 5,
        play(cue) {
            const { s, b, voice, rate } = cue;
            volleys(cue, 1.9 / rate, b.enraged ? 3 : 2, (i) => {
                const { x, y } = foresee(s, b, 1.8);
                const dir = i % 2 === 0 ? voice.turn : -voice.turn;
                const level = (i % 2 === 0) === voice.turn > 0;
                const options = level
                    ? { vx: dir * 17, burn: 1.9, damage: 22 }
                    : { vy: dir * 12, burn: 1.6, damage: 22 };
                for (const off of [0, 5.4]) {
                    if (level) beam(cue, -dir * (ARENA_X + 2), y + (y > 0 ? -off : off), options);
                    else beam(cue, x + (x > 0 ? -off : off), -dir * (ARENA_Y + 2), options);
                }
            });
        },
    },
    /** A lattice of beams with the ship in its middle and one way out beside it. Step into the open
     *  cell. */
    crossfire: {
        seconds: 4.8,
        play(cue) {
            const { s, b, rate } = cue;
            volleys(cue, 1.6 / rate, b.enraged ? 4 : 3, () => {
                const mid = foresee(s, b, 1.1);
                const cell = 3.8;
                const cells: Spot[] = [];
                for (let i = -1; i <= 1; i++) {
                    for (let j = -1; j <= 1; j++) {
                        if (i === 0 && j === 0) continue;
                        const x = mid.x + i * cell;
                        const y = mid.y + j * cell;
                        if (inArena(x, y, 1)) cells.push({ x, y });
                    }
                }
                const inside = cells.filter(({ x, y }) => inArena(x, y, 0));
                const open = inside[Math.floor(nextRandom(s) * inside.length)];
                for (const at of [mid, ...cells]) {
                    if (at === open) continue;
                    beam(cue, at.x, at.y, { warn: 1.05, burn: 0.35, r: 1.35, damage: 18 });
                }
            });
        },
    },
    /** Seekers. Shoot them down, or dodge late. */
    summon: {
        seconds: 2,
        play(cue) {
            const { s, b, from } = cue;
            const n = 4 + Math.floor(difficultyAt(s.sector).extra / 2) + (b.enraged ? 2 : 0);
            volleys(cue, 0.22, n, (i) => {
                const a = i * 1.9;
                const at = { x: from.x + Math.cos(a) * 5, y: from.y + Math.sin(a) * 5, z: from.z };
                const seeker = spawnEnemy(s, 'seeker', at, null);
                seeker.vx = Math.cos(a) * 22;
                seeker.vy = Math.sin(a) * 16;
            });
        },
    },
    /** Meatshield draws breath, marking the side of the sky the ship is on, then fills it and the
     *  middle with fire; and again, wherever the ship has gone. Cross over while it inhales. */
    furnace: {
        seconds: 6.2,
        play(cue) {
            const { s, b, voice } = cue;
            const breath = 2.8 / Math.min(1.5, cue.rate);
            const inhale = 1.1;
            const tick = 0.05;
            volleys(cue, tick, Math.floor((2 * breath) / tick), (i) => {
                const at = (i * tick) % breath;
                if (at < tick) {
                    voice.turn = foresee(s, b, 1.6).x < 0 ? -1 : 1;
                    for (const [x, y] of [
                        [0.6, 4.2],
                        [0.6, -4.2],
                        [8, 0],
                    ]) {
                        const fire = { warn: inhale, burn: 1.2, r: 2.4, damage: 20 };
                        beam(cue, voice.turn * x, y, fire);
                    }
                }
                // The shots are sent early, so the flames arrive with the beams.
                if (at < inhale - 0.8 || at > inhale + 0.4) return;
                for (let k = 0; k < 2; k++) {
                    const x = voice.turn * between(s, -2.6, ARENA_X + 1);
                    shoot(cue, x, between(s, -ARENA_Y - 1, ARENA_Y + 1), 0.95);
                }
            });
        },
    },
    /** Zeolite's fingers close from both sides, across all lanes of the arena but one. Find that
     *  lane. */
    claw: {
        seconds: 6.4,
        play(cue) {
            const { s, rate } = cue;
            // One grab has all but swept past before the next is marked, however hard it presses.
            volleys(cue, Math.max(2.8, 3.1 / rate), 2, () => {
                const lanes = [-7.2, -3.6, 0, 3.6, 7.2];
                const mine = Math.round((clamp(s.player.y, 7.2) + 7.2) / 3.6);
                const near = [mine - 2, mine - 1, mine + 1, mine + 2].filter((k) => k in lanes);
                const open = near[Math.floor(nextRandom(s) * near.length)];
                let from: -1 | 1 = 1;
                lanes.forEach((y, k) => {
                    if (k === open) return;
                    const grab = { vx: -from * 17, warn: 1.15, burn: 1.9, r: 1.35, damage: 22 };
                    beam(cue, from * (ARENA_X + 2), y, grab);
                    from = from === 1 ? -1 : 1;
                });
            });
        },
    },
    /** Tithonus slashes: rows of needles as long as the sky is wide, each at its own angle through
     *  the ship. Step across the blade. */
    blade: {
        seconds: 5,
        play(cue) {
            const { s, b, voice, rate } = cue;
            volleys(cue, 0.8 / rate, 5, (i) => {
                const a = voice.angle + voice.turn * i * 1.15;
                const c = Math.cos(a);
                const n = Math.sin(a);
                const { x, y } = foresee(s, b, 1.3);
                for (const off of b.enraged ? [0, 5.6] : [0]) {
                    for (let k = -14; k <= 14; k++) {
                        const px = x + c * k * 1.9 - n * off;
                        const py = y + n * k * 1.9 + c * off;
                        if (inArena(px, py, 2)) shoot(cue, px, py, 1.3, 'needle');
                    }
                }
            });
        },
    },
    /** Asphodel's flower folds shut round the ship, petal by petal, then opens again half a petal
     *  further round. Stay between two petals. */
    blossom: {
        seconds: 5.6,
        play(cue) {
            const { s, b, voice, rate } = cue;
            const radii = 8;
            const cycle = radii + 2;
            volleys(cue, 0.24 / rate, cycle * 2, (i) => {
                const step = i % cycle;
                const opening = i >= cycle;
                if (step >= radii) return;
                if (i === 0) {
                    const heart = foresee(s, b, 1.6);
                    voice.x = clamp(heart.x, ARENA_X - 5);
                    voice.y = clamp(heart.y, ARENA_Y - 3);
                }
                const r = (opening ? step : radii - 1 - step) * 2.3;
                const petals = 5;
                for (let k = 0; k < petals; k++) {
                    const axis = voice.angle + ((k + (opening ? 0.5 : 0)) / petals) * Math.PI * 2;
                    const n = Math.max(1, Math.round((r * 0.78) / 2.3));
                    for (let j = 0; j < n; j++) {
                        const a = axis + (n === 1 ? 0 : (j / (n - 1) - 0.5) * 0.78);
                        const x = voice.x + Math.cos(a) * r;
                        const y = voice.y + Math.sin(a) * r;
                        if (r > 0 || k === 0) shoot(cue, x, y, 1.6);
                    }
                }
            });
        },
    },
    /** Los calls lightning down in marching lines, first across the arena, then down it, both
     *  through the ship. Get out of step with them. */
    tempest: {
        seconds: 5.6,
        play(cue) {
            const { s, b, voice, rate } = cue;
            const row = 9;
            volleys(cue, 0.13 / rate, row * 4, (i) => {
                const step = i % row;
                const across = Math.floor(i / row) % 2 === 0;
                if (step === 0) {
                    const at = foresee(s, b, 1.4);
                    voice.x = at.x;
                    voice.y = at.y;
                    voice.turn = nextRandom(s) < 0.5 ? -1 : 1;
                }
                if (step >= (across ? 8 : 5)) return;
                const along = voice.turn * (across ? -12.6 + step * 3.6 : -7.2 + step * 3.6);
                const x = across ? along : voice.x;
                const y = across ? voice.y : along;
                strike(s, x, y, 0.95, 0.3, 18, cue.source.id);
                if (b.enraged && step === 4) shoot(cue, s.player.x, s.player.y, 1.2, 'needle');
            });
        },
    },
};
