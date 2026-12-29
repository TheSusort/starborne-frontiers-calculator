import { STASIS_SCALE } from './abilities';
import { ROLL_GUARD, ROLL_SECONDS, TARGET_RANGE } from './constants';
import type { AbilityKind, AssaultInput, AssaultState, Enemy, Vec3 } from './types';

/** Depth along the ray `dir` from `eye`, and distance from it, of the point `p`. */
export function offRay(eye: Vec3, dir: Vec3, p: Vec3): { depth: number; off: number } {
    const wx = p.x - eye.x;
    const wy = p.y - eye.y;
    const wz = p.z - eye.z;
    const depth = wx * dir.x + wy * dir.y + wz * dir.z;
    const off = Math.hypot(wx - dir.x * depth, wy - dir.y * depth, wz - dir.z * depth);
    return { depth, off };
}

export function direction(from: Vec3, to: Vec3): Vec3 {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return { x: dx / l, y: dy / l, z: dz / l };
}

export const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

/** The share of the way to its goal a value covers in `dt` when it closes in at rate `k`: the same
 *  over a second whatever the step. */
export const approach = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/** A timer that has run out, set to go off again after `interval`; it keeps what it overshot by, so
 *  the pace does not depend on the step. */
export const again = (timer: number, dt: number, interval: number) =>
    Math.max(timer, -dt) + interval;

export const isBig = (e: Enemy) => e.kind === 'heavy' || e.kind === 'node' || e.kind === 'boss';

export const abilityActive = (s: AssaultState, kind: AbilityKind): boolean =>
    s.ability === kind && s.player.abilityTime > 0;

/** Seconds into the barrel roll; only meaningful while `player.roll` is above 0. */
export const rollAge = (s: AssaultState): number => ROLL_SECONDS - s.player.roll;

/** Whether the roll is in its first instants, when it protects the ship and turns shots back. */
const guarding = (s: AssaultState) => s.player.roll > 0 && rollAge(s) < ROLL_GUARD;

/** Whether shots bounce off the ship right now. */
export const deflecting = (s: AssaultState): boolean => guarding(s) || abilityActive(s, 'bastion');

/** Whether nothing can hurt the ship right now. */
export const untouchable = (s: AssaultState): boolean => deflecting(s) || s.player.invulnerable > 0;

/** The boss takes no damage until its nodes are gone, and neither does before the fight starts. */
export const isShielded = (s: AssaultState, e: Enemy): boolean =>
    (e.kind === 'boss' && (!s.boss?.exposed || s.stage !== 'boss')) ||
    (e.kind === 'node' && s.stage !== 'boss');

/** On the field, ahead of the ship, in range and open to damage. */
export const targetable = (s: AssaultState, e: Enemy): boolean =>
    e.age >= 0 &&
    e.hp > 0 &&
    e.z < -4 &&
    (e.z > -TARGET_RANGE || e.kind === 'boss' || e.kind === 'node') &&
    !isShielded(s, e);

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

export function nearestTarget(s: AssaultState, to: Vec3): Enemy | null {
    let best: Enemy | null = null;
    for (const e of s.enemies) {
        if (targetable(s, e) && (!best || dist2(e, to) < dist2(best, to))) best = e;
    }
    return best;
}

/** How fast hostile time runs: Stasis slows it, while the ship and its shots keep theirs. */
export const hostileScale = (s: AssaultState) => (abilityActive(s, 'stasis') ? STASIS_SCALE : 1);

/** Where to aim from `from` to meet `e` with a shot of `speed`. An enemy's velocity is in hostile
 *  time, a shot's in the ship's. */
export function lead(s: AssaultState, from: Vec3, e: Enemy, speed: number): Vec3 {
    const t = (Math.sqrt(dist2(e, from)) / speed) * hostileScale(s);
    return { x: e.x + e.vx * t, y: e.y + e.vy * t, z: e.z + e.vz * t };
}

/** Whether (x, y, z) lies in the enemy's hit ellipsoid grown by `pad`. */
export function inside(e: Enemy, x: number, y: number, z: number, pad: number): boolean {
    const dx = (x - e.x) / (e.rx + pad);
    const dy = (y - e.y) / (e.ry + pad);
    const dz = (z - e.z) / (e.rz + pad);
    return dx * dx + dy * dy + dz * dz < 1;
}

/** Whether something that moved by (mx, my, mz) to end at `at` met that ellipsoid on the way. */
export function crossed(
    e: Enemy,
    at: Vec3,
    mx: number,
    my: number,
    mz: number,
    pad: number
): boolean {
    const kx = 1 / (e.rx + pad);
    const ky = 1 / (e.ry + pad);
    const kz = 1 / (e.rz + pad);
    // In the ellipsoid's own space it is a unit sphere round the origin.
    const x = (at.x - e.x) * kx;
    const y = (at.y - e.y) * ky;
    const z = (at.z - e.z) * kz;
    const dx = -mx * kx;
    const dy = -my * ky;
    const dz = -mz * kz;
    const dd = dx * dx + dy * dy + dz * dz;
    const t = dd > 0 ? Math.min(1, Math.max(0, -(x * dx + y * dy + z * dz) / dd)) : 0;
    return (x + dx * t) ** 2 + (y + dy * t) ** 2 + (z + dz * t) ** 2 < 1;
}
