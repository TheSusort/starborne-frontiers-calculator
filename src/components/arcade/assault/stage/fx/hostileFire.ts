import type {
    AssaultState,
    Beam,
    Enemy,
    EnemyKind,
    EnemyShot,
} from '../../../../../utils/arcade/assault/types';
import { windupOf, type Windup } from './bossParts';
import { clamp01, isCalm, smoothWild, wild, type FxKit } from './fxKit';
import { DANGER } from './palette';
import { SPARK } from './sparks';
import { SPRITE } from './sprites';

/** A hostile shot this near the ship's plane, and passing this close, gets a warning ring. */
const WARN_DEPTH = 30;
const WARN_MISS = 2.5;
const BEHIND_CAMERA = 15;
/** Joints of a bolt of lightning down to where it strikes, and of what is left of it below. */
const BOLT_JOINTS = { low: [26, 12], medium: [40, 18], high: [46, 24] } as const;
/** How far ahead of a boss's middle its core's fire leaves the hull. */
const NOSE = 34;
/** Radius of the flash of a gun going off. */
const MUZZLE: Record<EnemyKind, number> = {
    drone: 2.4,
    seeker: 2,
    fighter: 3,
    heavy: 4.2,
    node: 5,
    boss: 8,
};

/** Everything hostile that can hurt, all of it in the one colour of danger. */
export function createHostileFire(kit: FxKit) {
    const { ctx, bursts, sparks, beams, lights, hostile, orbs } = kit;
    /** Sources that have already flashed this frame. A wall of shots leaves one gun, and a flash
     *  for each would whiten the picture. */
    const flashed: number[] = [];
    const windup: Windup = { ready: 0, firing: false };
    let time = 0;
    let lastShot = 0;
    let gathered = 0;
    /** How many of the boss's beams burn this frame. */
    let burning = 0;

    const once = (id: number): boolean => {
        if (flashed.includes(id)) return false;
        flashed.push(id);
        return true;
    };

    const muzzleFlash = (b: EnemyShot, state: AssaultState) => {
        if (!once(b.from)) return;
        const kind = state.enemies.find((e) => e.id === b.from)?.kind ?? 'fighter';
        const gain = isCalm(ctx) ? 0.5 : 1.1;
        sparks.add(SPARK.star, b.x, b.y, b.z, 0, 0, 20, 0, 0.13, MUZZLE[kind], DANGER, gain);
    };

    const drawShot = (b: EnemyShot, state: AssaultState, frozen: number) => {
        // Grown a little with distance, so a shot reads as soon as it leaves the gun.
        const far = clamp01((-b.z - 15) / 60);
        const seed = (b.id * 0.618) % 1;
        // Past the ship's plane it is harmless, and gets out of the picture.
        const live = clamp01(1 - (b.z - 1) / 6);
        if (live <= 0) return;
        if (b.id > lastShot) muzzleFlash(b, state);
        if (b.kind === 'orb') {
            const r = b.r * 1.95 * (1 + far * 0.75);
            const wake = 0.075;
            const rim = r * 0.42;
            hostile.add(
                b.x,
                b.y,
                b.z,
                rim,
                b.x - b.vx * wake,
                b.y - b.vy * wake,
                b.z - b.vz * wake,
                rim * 0.2,
                DANGER,
                0.45 * live,
                0,
                0,
                1,
                2
            );
            orbs.add(SPRITE.orb, b.x, b.y, b.z, r, DANGER, live, frozen, 0, seed);
        } else {
            const r = 0.46 * (1 + far * 0.8);
            const back = 0.075;
            const nose = 0.012;
            hostile.add(
                b.x + b.vx * nose,
                b.y + b.vy * nose,
                b.z + b.vz * nose,
                r,
                b.x - b.vx * back,
                b.y - b.vy * back,
                b.z - b.vz * back,
                r * 0.3,
                DANGER,
                0.95 * live,
                0.3,
                1,
                0.55,
                4.5
            );
        }
        if (b.z < -WARN_DEPTH || b.z > -0.4 || b.vz <= 0) return;
        const eta = -b.z / b.vz;
        const cx = b.x + b.vx * eta;
        const cy = b.y + b.vy * eta;
        const miss = Math.hypot(cx - state.player.x, cy - state.player.y);
        if (miss > WARN_MISS) return;
        const close = 1 - -b.z / WARN_DEPTH;
        const strength = clamp01(close * 2.5) * (1 - 0.6 * (miss / WARN_MISS));
        const r = 0.7 + 1.2 * (1 - close);
        orbs.add(SPRITE.warning, cx, cy, 0, r, DANGER, strength, close, seed * 6 + time);
    };

    /**
     * A jagged bolt from (x0, y0, z0) to (x1, y1, z1), with branches while `depth` is above 0. It
     * wanders widely but kinks no more than a third of the way to its next joint, or it would
     * double back on itself.
     */
    const drawBolt = (
        x0: number,
        y0: number,
        z0: number,
        x1: number,
        y1: number,
        z1: number,
        radius: number,
        gain: number,
        seed: number,
        joints: number,
        depth: number
    ) => {
        const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
        let px = x0;
        let py = y0;
        let pz = z0;
        let last = 0;
        for (let i = 1; i <= joints; i++) {
            // Joints crowd towards the near end, where each step looks longest.
            const t = 1 - (1 - i / joints) ** 1.5;
            const kink = 0.33 * length * (t - last);
            last = t;
            const wander = Math.sin(t * Math.PI) ** 0.7 * length * 0.05;
            const settled = 1 - t ** 6;
            const off = (salt: number) =>
                wander * (smoothWild(t * 4, seed + salt) + 0.5 * smoothWild(t * 11, seed + salt)) +
                kink * settled * wild(seed + i * 1.37 + salt);
            const x = x0 + (x1 - x0) * t + off(0);
            const y = y0 + (y1 - y0) * t + off(311) * 0.7;
            const z = z0 + (z1 - z0) * t + off(777) * 0.6;
            const r = radius * (1.15 - t * 0.75);
            hostile.add(x, y, z, r, px, py, pz, r, DANGER, gain, 0.32, 0, 0, 1.3);
            if (depth > 0) {
                hostile.add(x, y, z, r * 5, px, py, pz, r * 5, DANGER, gain * 0.32, 0, 0, 0, 1);
            }
            if (depth > 0 && t > 0.25 && t < 0.92 && wild(seed + i * 3.7) > 0.5) {
                const reach = length * (0.14 + 0.1 * Math.abs(wild(seed + i * 5.1))) * (1.1 - t);
                drawBolt(
                    x,
                    y,
                    z,
                    x + (x - px) * 2 + wild(seed + i * 7.7) * reach,
                    y - Math.abs(wild(seed + i * 9.1)) * reach * 0.7,
                    z + Math.abs(wild(seed + i * 6.3)) * 0.5 * reach,
                    radius * 0.42,
                    gain * 0.6,
                    seed + i * 17,
                    7,
                    depth - 1
                );
            }
            px = x;
            py = y;
            pz = z;
        }
    };

    const drawBeam = (b: Beam) => {
        const { x: fx, y: fy, z: fz } = b.from;
        // Carried on through the ship's plane and past the camera.
        const over = BEHIND_CAMERA / Math.max(1, -fz);
        const ex = b.x + (b.x - fx) * over;
        const ey = b.y + (b.y - fy) * over;
        const seed = (b.id * 0.618) % 1;
        const calm = isCalm(ctx);
        if (b.age < b.warn) {
            const t = b.age / b.warn;
            const flicker = calm ? 0.8 : 0.55 + 0.45 * Math.sign(Math.sin(time * 70 + b.id));
            const gain = (0.35 + 0.75 * t) * flicker;
            hostile.add(
                ex,
                ey,
                BEHIND_CAMERA,
                0.03,
                fx,
                fy,
                fz,
                0.07,
                DANGER,
                gain,
                0.4,
                0,
                0,
                1.1
            );
            orbs.add(SPRITE.target, b.x, b.y, 0, b.r * 1.08, DANGER, 0.55 + 0.45 * t, t, b.id);
            if (once(b.owner || b.id)) {
                const size = b.r * (0.8 + 2.4 * t);
                orbs.add(SPRITE.glow, fx, fy, fz, size, DANGER, 0.4 + 0.9 * t * t, 0.6);
            }
            return;
        }
        const burn = b.age - b.warn;
        const left = b.warn + b.burn - b.age;
        if (b.fromBoss) {
            const swell = clamp01(burn / 0.07) * clamp01(left / 0.14);
            const kick = 1 + 0.45 * Math.exp(-burn * 14);
            const r = b.r * 1.3 * swell * kick;
            // Dimmer than the lance, and the more so the more burn at once: a lattice of them lies
            // on top of itself, and what is behind it still has to be read.
            const gain = (0.75 * swell) / (1 + 0.22 * (burning - 1));
            beams.add(fx, fy, fz, ex, ey, BEHIND_CAMERA, r, DANGER, gain, 0, 1, 0, 1, seed);
            if (once(b.owner)) {
                const size = 6.4 * swell * kick;
                lights.add(SPRITE.glare, fx, fy, fz + 1, size, DANGER, 0.8, 0, 0, seed);
            }
            orbs.add(SPRITE.target, b.x, b.y, 0, b.r * 1.05, DANGER, 0.4 * swell, 1, b.id);
            return;
        }
        const strikes = calm ? 0 : Math.floor(burn / 0.055);
        const flare = calm ? 0 : (burn % 0.055) * 9;
        const fade = Math.exp(-flare) * clamp01(left / 0.12);
        const s = b.id * 13.7 + strikes * 31.3;
        const [above, below] = BOLT_JOINTS[ctx.quality];
        drawBolt(fx, fy, fz, b.x, b.y, 0, 0.3, 1.4 * fade, s, above, 1);
        drawBolt(b.x, b.y, 0, b.x + wild(s) * 5, b.y - 24, -9, 0.17, fade, s + 5, below, 0);
        lights.add(SPRITE.glare, b.x, b.y, 0, b.r * 1.7, DANGER, 0.6 * fade, 0, 0, seed);
        orbs.add(SPRITE.target, b.x, b.y, 0, b.r, DANGER, 0.55 * fade, 1, b.id);
    };

    /** Light streams into the pods and the core as they wind up. */
    const drawWindups = (state: AssaultState, dt: number) => {
        const { boss: b } = state;
        if (!b) return;
        gathered += dt * 60;
        const due = Math.min(3, Math.floor(gathered));
        gathered -= Math.floor(gathered);
        const drawOne = (e: Enemy) => {
            const { ready, firing } = windupOf(state, e.id, windup);
            const core = e.kind === 'boss';
            const x = e.x + (core ? Math.sin(b.yaw) * NOSE : 0);
            const z = e.z + (core ? Math.cos(b.yaw) * NOSE : e.rz * 0.95);
            if (!firing && ready > 0 && due > 0) {
                bursts.gather(x, e.y, z, core ? 13 : 8, due * (core ? 3 : 2));
            }
            if (!core || !b.exposed) return;
            // The bare core: a wound in the hull to shoot at, that swells as it takes aim.
            const beat = isCalm(ctx) ? 0.6 : 0.5 + 0.5 * Math.sin(time * (b.enraged ? 9 : 5));
            lights.add(SPRITE.glow, x, e.y, z, 9, bursts.accent, 0.35 + 0.25 * beat, 0.4);
            lights.add(SPRITE.glint, x, e.y, z, 4 + 4 * beat, bursts.accent, 0.35 + 0.35 * beat);
            if (ready > 0) {
                const size = (firing ? 7 : 3 + 7 * ready) * (0.94 + 0.12 * beat);
                orbs.add(SPRITE.glow, x, e.y, z + 1, size, DANGER, 0.5 + 0.7 * ready, 0.7);
            }
        };
        for (const e of state.enemies) {
            if (e.age >= 0 && (e.kind === 'node' || e.kind === 'boss')) drawOne(e);
        }
    };

    return {
        draw(state: AssaultState, now: number, dt: number, frozen: number) {
            time = now;
            flashed.length = 0;
            burning = 0;
            for (const b of state.beams) if (b.fromBoss && b.age >= b.warn) burning++;
            for (const b of state.beams) drawBeam(b);
            let newest = lastShot;
            for (const b of state.enemyShots) {
                drawShot(b, state, frozen);
                if (b.id > newest) newest = b.id;
            }
            lastShot = newest;
            drawWindups(state, dt);
        },
        clear() {
            lastShot = 0;
            gathered = 0;
        },
    };
}
