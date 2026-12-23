import { ARENA_X, ARENA_Y, PLAYER_RADIUS } from './constants';
import { chaseAim, isShielded } from './sim';
import type { AssaultInput, AssaultState } from './types';

/**
 * Plays the game: it steers to the nearest safe spot that keeps a target under the pointer. Tests
 * use it to fly whole runs, and the development build to film them.
 */
export interface Autopilot {
    input(s: AssaultState): AssaultInput;
}

export interface AutopilotOptions {
    /** Seconds between decisions: its reaction time. */
    reaction?: number;
    /** How far ahead, in seconds, it sees danger coming. */
    foresight?: number;
}

const COLUMNS = 9;
const ROWS = 7;

/** How dangerous (x, y) will be over the next `foresight` seconds; 0 is safe. */
function danger(s: AssaultState, x: number, y: number, foresight: number): number {
    let total = 0;
    const near = (dx: number, dy: number, r: number, eta: number) => {
        const gap = Math.hypot(dx, dy) - r - PLAYER_RADIUS;
        if (gap < 1.6) total += (gap < 0.3 ? 10 : 2) * (1.2 - eta / foresight);
    };
    for (const b of s.enemyShots) {
        const eta = -b.z / b.vz;
        if (eta < 0 || eta > foresight) continue;
        near(b.x + b.vx * eta - x, b.y + b.vy * eta - y, b.r, eta);
    }
    for (const a of s.asteroids) {
        const eta = -a.z / s.speed;
        if (eta < -0.05 || eta > foresight) continue;
        near(a.x + a.vx * eta - x, a.y + a.vy * eta - y, a.r, eta);
    }
    for (const bar of s.spars) {
        const eta = -bar.z / s.speed;
        if (eta < 0 || eta > foresight) continue;
        near((bar.axis === 'horizontal' ? y : x) - bar.at, 0, bar.half, eta);
    }
    for (const b of s.beams) {
        const eta = Math.max(0, b.warn - b.age);
        if (eta < foresight) near(b.x + b.vx * 0.2 - x, b.y - y, b.r, eta);
    }
    for (const e of s.enemies) {
        if (e.kind === 'boss' || e.age < 0 || e.vz <= 0) continue;
        const eta = -e.z / e.vz;
        if (eta < 0 || eta > foresight) continue;
        near(e.x + e.vx * eta - x, e.y + e.vy * eta - y, e.rx, eta);
    }
    return total;
}

export function createAutopilot({
    reaction = 0.12,
    foresight = 0.9,
}: AutopilotOptions = {}): Autopilot {
    let nextAt = 0;
    let nx = 0;
    let ny = 0;
    let paintSince = 0;
    let roll: -1 | 0 | 1 = 0;
    return {
        input(s) {
            const p = s.player;
            roll = 0;
            if (s.time >= nextAt) {
                nextAt = s.time + reaction;
                let best = Number.POSITIVE_INFINITY;
                const targets = s.enemies.filter(
                    (e) => e.age >= 0 && e.z < -8 && !isShielded(s, e)
                );
                for (let i = 0; i < COLUMNS; i++) {
                    for (let j = 0; j < ROWS; j++) {
                        const cx = (i / (COLUMNS - 1)) * 2 - 1;
                        const cy = (j / (ROWS - 1)) * 2 - 1;
                        const x = cx * ARENA_X;
                        const y = cy * ARENA_Y;
                        const { eye, aim } = chaseAim(s, cx, cy);
                        // How far the nearest target is from this pointer's ray.
                        let miss = 12;
                        for (const e of targets) {
                            const t = (e.z - eye.z) / (aim.z - eye.z);
                            const dx = eye.x + (aim.x - eye.x) * t - e.x;
                            const dy = eye.y + (aim.y - eye.y) * t - e.y;
                            miss = Math.min(miss, Math.hypot(dx, dy) * 0.5);
                        }
                        const cost =
                            danger(s, x, y, foresight) * 8 +
                            miss +
                            Math.hypot(x - p.x, y - p.y) * 0.12 +
                            Math.hypot(cx, cy) * 0.8;
                        if (cost < best) {
                            best = cost;
                            nx = cx;
                            ny = cy;
                        }
                    }
                }
                if (danger(s, p.x, p.y, 0.16) > 6) roll = nx * ARENA_X >= p.x ? 1 : -1;
            }
            // Paints for most of a second, then lets go for an instant to launch.
            if (s.time - paintSince > 1.3) paintSince = s.time;
            const paint = s.time - paintSince < 1.2;
            const busy = s.enemies.length > 3 || s.stage === 'boss';
            return { nx, ny, ...chaseAim(s, nx, ny), paint, roll, ability: busy };
        },
    };
}
