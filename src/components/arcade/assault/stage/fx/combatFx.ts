import * as THREE from 'three';
import { BASTION_RADIUS, LANCE_RADIUS } from '../../../../../utils/arcade/assault/abilities';
import { ROLL_SECONDS } from '../../../../../utils/arcade/assault/constants';
import type {
    AssaultEvent,
    AssaultState,
    Beam,
    EnemyShot,
    PlayerShot,
} from '../../../../../utils/arcade/assault/types';
import type { Frame, StageContext } from '../contracts';
import { bakeFxTextures } from './bake';
import { Beams } from './beams';
import { Bursts } from './bursts';
import { stripGeometry, type FxUniforms } from './instancing';
import { PICKUP_COLORS, Pickups } from './pickups';
import { Puffs } from './puffs';
import { HexShell, hexSphere, RollSwirl, StasisField } from './shells';
import { SPARK, Sparks } from './sparks';
import { SPRITE, Sprites } from './sprites';
import { Streaks } from './streaks';
import { Trails } from './trails';

export interface CombatFx {
    group: THREE.Group;
    /** Every frame, after the simulation stepped. `aimPoint` is where the pointer ray points. */
    update(state: AssaultState, frame: Frame, aimPoint: THREE.Vector3): void;
    /** Once per simulation event, before `update`. */
    handle(event: AssaultEvent, state: AssaultState): void;
    /** The sector's hostile colour. */
    setAccent(color: number): void;
    /** The colour of the player's faction. */
    setPlayerColor(color: number): void;
    /** A staged explosion for a ship: `size` 1 is a fighter and 6 a boss. */
    explode(at: { x: number; y: number; z: number }, size: number, color: number): void;
    clear(): void;
    dispose(): void;
}

const GOLD = new THREE.Color(0xffb52e);
const REFLECTED = new THREE.Color(0xcdb8ff);
const HEAL = new THREE.Color(0x1cff74);
const ICE = new THREE.Color(0x7fd4ff);
/** What the player's fire turns to when it would share the enemy's colour. */
const COOL = new THREE.Color(0x4cc9ff);
const WARM = new THREE.Color(0xffa24a);

/** Seconds of flight a bolt's streak covers. */
const BOLT_TRAIL = 0.07;
const SHOT_LIFE = 1.1;
/** A hostile shot this near the ship's plane, and passing this close, gets a warning ring. */
const WARN_DEPTH = 30;
const WARN_MISS = 2.5;
const BEHIND_CAMERA = 15;
const ARC_JOINTS = 42;
const SWARM_MOTES = 21;
const SWARM_TAIL = 6;

/** Repeatable noise for the arcs, which must not leave their strike between frames. */
const wild = (n: number) => {
    const s = Math.sin(n * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
};
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Draws everything the fight throws about; see `CombatFx`. */
export function createCombatFx(ctx: StageContext): CombatFx {
    const { quality, reducedMotion: calm } = ctx;
    const group = new THREE.Group();
    const textures = bakeFxTextures(ctx.renderer, quality);
    const uniforms: FxUniforms = {
        uTime: { value: 0 },
        uPx: { value: 0.001 },
        uNoise: { value: textures.noise },
        uCalm: { value: calm ? 1 : 0 },
    };

    const puffs = new Puffs(quality, uniforms, textures);
    const sparks = new Sparks(quality, uniforms);
    const bursts = new Bursts(puffs, sparks, quality, calm);
    const trails = new Trails(quality, uniforms);
    const beams = new Beams(quality, uniforms);
    const friendly = new Streaks(quality, uniforms, 15);
    const lights = new Sprites(quality, uniforms, 16);
    // Hostile fire draws last, so nothing the player does can hide it.
    const hostile = new Streaks(quality, uniforms, 20);
    const orbs = new Sprites(quality, uniforms, 21);
    const pickups = new Pickups(uniforms);
    const dome = new HexShell(hexSphere(quality === 'low' ? 4 : 6), uniforms);
    const hull = new HexShell(hexSphere(5), uniforms);
    const stasis = new StasisField(quality, uniforms, stripGeometry());
    const swirl = new RollSwirl(uniforms);
    group.add(
        stasis.group,
        puffs.mesh,
        trails.mesh,
        beams.mesh,
        sparks.mesh,
        dome.mesh,
        hull.mesh,
        swirl.mesh,
        friendly.mesh,
        lights.mesh,
        hostile.mesh,
        orbs.mesh,
        pickups.group
    );

    const accent = new THREE.Color(ctx.accent);
    const factionColor = new THREE.Color(0x4cc9ff);
    const player = new THREE.Color();
    const tint = new THREE.Color();
    const aim = new THREE.Vector3();
    const buffer = new THREE.Vector2();
    const hsl = { h: 0, s: 0, l: 0 };
    const other = { h: 0, s: 0, l: 0 };
    /** Brightness left in each gun's flash, left and right. */
    const muzzle = [0, 0];
    let time = 0;
    let lastShotId = 0;
    let lanceAge = 0;
    let lancePower = 0;
    let domeAge = 0;
    let hullPower = 0;
    let swarmPower = 0;
    let burnDebt = 0;
    let smokeDebt = 0;

    const recolor = () => {
        player.copy(factionColor);
        player.getHSL(hsl);
        accent.getHSL(other);
        const apart = Math.abs(((hsl.h - other.h + 1.5) % 1) - 0.5);
        // Sides that share a hue would be impossible to tell apart: the player's moves off it.
        if (apart < 0.11 && hsl.s > 0.15) {
            player.copy(other.h > 0.42 && other.h < 0.75 ? WARM : COOL);
        }
        // Deeper than the badge colour, or its glow would wash out to white.
        const peak = Math.max(player.r, player.g, player.b, 0.01);
        player.setRGB((player.r / peak) ** 1.5, (player.g / peak) ** 1.5, (player.b / peak) ** 1.5);
        bursts.accent.copy(accent);
        bursts.player.copy(player);
        trails.hot.copy(player);
        dome.color.copy(player);
        hull.color.copy(player);
        swirl.color.copy(player);
    };
    recolor();

    const drawShot = (b: PlayerShot) => {
        const flown = Math.max(0.004, SHOT_LIFE - b.life);
        const reflected = b.owner === 'reflected';
        const wing = b.owner === 'wing';
        const back = Math.min(flown, reflected ? 0.1 : b.crit ? 0.085 : BOLT_TRAIL);
        const color = b.crit ? GOLD : reflected ? REFLECTED : player;
        const r = b.crit ? 0.62 : wing ? 0.3 : reflected ? 0.46 : 0.44;
        friendly.add(
            b.x,
            b.y,
            b.z,
            r,
            b.x - b.vx * back,
            b.y - b.vy * back,
            b.z - b.vz * back,
            r * 0.25,
            color,
            b.crit ? 1.4 : 1.1,
            0.24,
            0,
            1,
            b.crit ? 6 : wing ? 3 : 4.4
        );
        if (b.crit || reflected) {
            lights.add(SPRITE.glint, b.x, b.y, b.z, b.crit ? 1.1 : 0.9, color, 1.3, 0, flown * 9);
        }
    };

    const drawHostile = (b: EnemyShot, state: AssaultState, frozen: number) => {
        // Grown a little with distance, so a shot reads as soon as it leaves the gun.
        const far = clamp01((-b.z - 15) / 60);
        const seed = (b.id * 0.618) % 1;
        // Past the ship's plane it is harmless, and gets out of the picture.
        const live = clamp01(1 - (b.z - 1) / 6);
        if (live <= 0) return;
        if (b.id > lastShotId) {
            const flash = calm ? 0.6 : 1.4;
            sparks.add(SPARK.star, b.x, b.y, b.z, 0, 0, 20, 0, 0.12, 2.2, accent, flash);
        }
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
                accent,
                0.5 * live,
                0,
                0,
                1,
                2
            );
            orbs.add(SPRITE.orb, b.x, b.y, b.z, r, accent, live, frozen, 0, seed);
        } else {
            const r = 0.44 * (1 + far * 0.8);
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
                accent,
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
        orbs.add(SPRITE.warning, cx, cy, 0, r, accent, strength, close, seed * 6 + time);
    };

    /** A jagged bolt from (x0, y0, z0) to (x1, y1, z1), with branches while `depth` is above 0. */
    const drawArc = (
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
        const sway = length * 0.055;
        let px = x0;
        let py = y0;
        let pz = z0;
        for (let i = 1; i <= joints; i++) {
            // Joints crowd towards the near end, where each step looks longest.
            const t = 1 - (1 - i / joints) ** 1.5;
            const slack = Math.sin(t * Math.PI) ** 0.6 * sway * (1.05 - 0.7 * t);
            const x = x0 + (x1 - x0) * t + (wild(seed + i) + wild(seed + i * 0.37) * 0.8) * slack;
            const y =
                y0 + (y1 - y0) * t + (wild(seed + i + 50) + wild(seed + i * 0.41) * 0.8) * slack;
            const z = z0 + (z1 - z0) * t + wild(seed + i + 90) * slack;
            const r = radius * (1.15 - t * 0.8);
            friendly.add(x, y, z, r, px, py, pz, r, accent, gain, 0.5, 0, 0, 1.2);
            if (depth > 0)
                friendly.add(x, y, z, r * 4, px, py, pz, r * 4, accent, gain * 0.16, 0, 0, 0, 1);
            if (depth > 0 && t > 0.3 && wild(seed + i * 3.7) > 0.45) {
                const reach = length * (0.2 + 0.1 * Math.abs(wild(seed + i * 5.1))) * (1.1 - t);
                drawArc(
                    x,
                    y,
                    z,
                    x + wild(seed + i * 7.7) * reach,
                    y - Math.abs(wild(seed + i * 9.1)) * reach * 0.6,
                    z + wild(seed + i * 6.3) * 0.3 * reach,
                    radius * 0.45,
                    gain * 0.7,
                    seed + i * 17,
                    6,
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
                accent,
                gain,
                0.4,
                0,
                0,
                1.1
            );
            orbs.add(SPRITE.target, b.x, b.y, 0, b.r * 1.08, accent, 0.5 + 0.5 * t, t, b.id);
            orbs.add(SPRITE.glow, fx, fy, fz, b.r * (0.8 + 2.6 * t), accent, 0.4 + 1.2 * t * t, 1);
            return;
        }
        const burn = b.age - b.warn;
        const left = b.warn + b.burn - b.age;
        if (b.fromBoss) {
            const swell = clamp01(burn / 0.07) * clamp01(left / 0.14);
            const kick = 1 + 0.45 * Math.exp(-burn * 14);
            const r = b.r * 1.3 * swell * kick;
            beams.add(fx, fy, fz, ex, ey, BEHIND_CAMERA, r, accent, swell, 0, 1, 0, 1, seed);
            lights.add(SPRITE.glare, fx, fy, fz + 1, b.r * 3.6 * swell, accent, 0.9, 0, 0, seed);
            orbs.add(SPRITE.target, b.x, b.y, 0, b.r * 1.05, accent, 0.4 * swell, 1, b.id);
            return;
        }
        const strikes = calm ? 1 : Math.floor(burn / 0.055);
        const fade = Math.exp(-((burn % 0.055) * (calm ? 0 : 9))) * clamp01(left / 0.12);
        const s = b.id * 13.7 + strikes * 31.3;
        drawArc(fx, fy, fz, b.x, b.y, 0, 0.32, 2.6 * fade, s, ARC_JOINTS, 1);
        drawArc(b.x, b.y, 0, b.x + wild(s) * 7, b.y - 24, -9, 0.2, 2 * fade, s + 5, 20, 1);
        lights.add(SPRITE.glare, b.x, b.y, 0, b.r * 1.5, accent, 0.55 * fade, 0, 0, seed);
        orbs.add(SPRITE.target, b.x, b.y, 0, b.r, accent, 0.5 * fade, 1, b.id);
    };

    const drawLance = (state: AssaultState, dt: number) => {
        const active = state.ability === 'lance' && state.player.abilityTime > 0;
        lancePower = active ? Math.min(1, lancePower + dt * 9) : Math.max(0, lancePower - dt * 5);
        lanceAge = lancePower > 0 ? lanceAge + dt : 0;
        if (lancePower <= 0) return;
        const { x, y } = state.player;
        const l = Math.hypot(aim.x - x, aim.y - y, aim.z) || 1;
        const dx = (aim.x - x) / l;
        const dy = (aim.y - y) / l;
        const dz = aim.z / l;
        const reach = 340;
        const kick = 1 + 0.5 * Math.exp(-lanceAge * 7);
        const breathe = calm ? 1 : 1 + 0.05 * Math.sin(time * 47);
        const r = LANCE_RADIUS * 1.4 * lancePower * kick * breathe;
        const nose = 2.4;
        const sx = x + dx * nose;
        const sy = y + dy * nose;
        const sz = dz * nose;
        const ex = x + dx * reach;
        const ey = y + dy * reach;
        const ez = dz * reach;
        beams.add(sx, sy, sz, ex, ey, ez, r, player, lancePower, 0.03, 1, 3, 0, 0.2);
        // A thin corona round it, wound the wide way.
        const halo = 0.4 * lancePower;
        beams.add(sx, sy, sz, ex, ey, ez, r * 1.6, player, halo, 0.03, 1.6, 9, 0, 0.7);
        const flare = lancePower * kick;
        lights.add(SPRITE.glow, sx, sy, sz, 2.6 * flare, player, 1.3, 0.8);
        lights.add(SPRITE.muzzle, sx, sy, sz, 2.4 * flare, player, 0.5, 0, time * 1.3, time % 1);
        // Where it bites: the nearest enemy it passes through.
        let depth = Number.POSITIVE_INFINITY;
        for (const e of state.enemies) {
            if (e.age < 0) continue;
            const along = (e.x - x) * dx + (e.y - y) * dy + e.z * dz;
            const off = Math.hypot(e.x - x - dx * along, e.y - y - dy * along, e.z - dz * along);
            if (along < 4 || off > LANCE_RADIUS + Math.min(e.rx, e.ry)) continue;
            depth = Math.min(depth, along - e.rz * 0.7);
        }
        burnDebt += dt * 60;
        if (depth === Number.POSITIVE_INFINITY) {
            lights.add(SPRITE.glare, ex, ey, ez, 70 * lancePower, player, 1, 0, time * 0.4, 0.8);
            return;
        }
        const hx = x + dx * depth;
        const hy = y + dy * depth;
        const hz = dz * depth;
        const size = (6 + depth * 0.045) * lancePower;
        lights.add(SPRITE.glare, hx, hy, hz, size * kick, player, 1.1, 0, time * 0.7, 0.8);
        if (burnDebt >= 1) {
            burnDebt %= 1;
            bursts.sizzle(hx, hy, hz, player, 4, 30);
        }
    };

    const drawSwarm = (state: AssaultState, dt: number) => {
        const active = state.ability === 'swarm' && state.player.abilityTime > 0;
        swarmPower = active ? Math.min(1, swarmPower + dt * 4) : Math.max(0, swarmPower - dt * 2);
        if (swarmPower <= 0) return;
        const { x, y } = state.player;
        lights.add(SPRITE.glow, x, y, 0, 4.2 * swarmPower, HEAL, 0.42 * swarmPower, 0);
        const turnRate = calm ? 1.6 : 4.2;
        for (let i = 0; i < SWARM_MOTES; i++) {
            const lane = i % 3;
            const r = 1.9 + lane * 0.6 + 0.3 * Math.sin(time * 1.7 + i);
            const lean = 0.35 + lane * 0.8;
            const start = i * 2.4 + time * turnRate * (lane === 1 ? -1 : 1);
            const back = lane === 1 ? 0.2 : -0.2;
            const gain = 1.1 * (0.7 + 0.3 * Math.sin(time * 6 + i * 1.9)) * swarmPower;
            let hx = x + Math.cos(start) * r;
            let hy = y + Math.sin(start) * Math.sin(lean) * r * 0.8;
            let hz = Math.sin(start) * Math.cos(lean) * r;
            lights.add(SPRITE.glint, hx, hy, hz, 0.24, HEAL, gain, 0, 0, i);
            for (let k = 0; k < SWARM_TAIL; k++) {
                const a = start + back * (k + 1);
                const tx = x + Math.cos(a) * r;
                const ty = y + Math.sin(a) * Math.sin(lean) * r * 0.8;
                const tz = Math.sin(a) * Math.cos(lean) * r;
                const w = 0.085 * (1 - k / SWARM_TAIL);
                const w2 = 0.085 * (1 - (k + 1) / SWARM_TAIL);
                const dim = gain * (1 - k / SWARM_TAIL) ** 1.6;
                friendly.add(
                    hx,
                    hy,
                    hz,
                    w,
                    tx,
                    ty,
                    tz,
                    w2,
                    HEAL,
                    dim,
                    k === 0 ? 0.3 : 0,
                    0,
                    0,
                    0.8
                );
                hx = tx;
                hy = ty;
                hz = tz;
            }
        }
        if (Math.random() < dt * 26) {
            const a = Math.random() * 6.283;
            const rx = x + Math.cos(a) * 1.4;
            const ry = y + Math.sin(a) * 0.8;
            sparks.add(SPARK.glint, rx, ry, 0.5, 0, 3, 1, 0, 0.7, 0.34, HEAL, 1.8);
        }
    };

    const drawMissiles = (state: AssaultState) => {
        for (const m of state.missiles) {
            const back = 0.02;
            friendly.add(
                m.x,
                m.y,
                m.z,
                0.17,
                m.x - m.vx * back,
                m.y - m.vy * back,
                m.z - m.vz * back,
                0.05,
                player,
                1.6,
                0.6,
                0,
                0.8,
                1.8
            );
            lights.add(SPRITE.glint, m.x, m.y, m.z, 0.85, player, 0.9, 0, m.id + time * 4);
        }
        trails.update(state.missiles, time);
    };

    const drawShip = (state: AssaultState, dt: number) => {
        const { player: p } = state;
        for (let side = 0; side < 2; side++) {
            if (muzzle[side] <= 0.02) continue;
            const k = muzzle[side];
            const x = p.x + (side === 0 ? -0.75 : 0.75);
            const turn = side + Math.floor(time * 60);
            lights.add(
                SPRITE.muzzle,
                x,
                p.y - 0.1,
                -1.6,
                0.34 + 0.3 * k,
                player,
                0.7 * k,
                0,
                turn,
                k
            );
            muzzle[side] *= Math.exp(-dt * 34);
        }
        const rolling = p.roll > 0;
        const progress = rolling ? 1 - p.roll / ROLL_SECONDS : -1;
        swirl.update(progress, p.rollDir, state.loadout.rollRadius, p.x, p.y);

        const shielded = state.ability === 'bastion' && p.abilityTime > 0;
        domeAge = shielded ? domeAge + dt : 0;
        dome.open = shielded ? clamp01(domeAge / 0.42) : dome.open;
        // It blinks as it runs out.
        const ending = p.abilityTime < 1 && !calm ? 0.72 + 0.28 * Math.sin(time * 34) : 1;
        dome.power = shielded ? ending : Math.max(0, dome.power - dt * 4);
        const R = BASTION_RADIUS * (1 + 0.012 * Math.sin(time * 5));
        dome.update(dt, p.x, p.y, 0, R, R, R);
        hullPower *= Math.exp(-dt * 4.2);
        hull.power = hullPower > 0.02 ? hullPower : 0;
        hull.update(dt, p.x, p.y, 0.1, 2.05, 1.05, 2.5);

        const health = p.hull / p.maxHull;
        if (state.stage !== 'dead' && health < 0.35) {
            const bad = 1 - health / 0.35;
            smokeDebt += dt * (10 + 14 * bad);
            for (; smokeDebt >= 1; smokeDebt--) bursts.hullSmoke(p.x, p.y, bad);
        }
    };

    const clear = () => {
        puffs.clear();
        sparks.clear();
        trails.clear();
        pickups.clear();
        dome.clear();
        hull.clear();
        stasis.clear();
        muzzle.fill(0);
        lastShotId = burnDebt = smokeDebt = 0;
        hullPower = lancePower = lanceAge = swarmPower = domeAge = 0;
    };

    return {
        group,
        update(state, frame, aimPoint) {
            const { dt, camera } = frame;
            // A clock that starts over would leave what was born before it waiting in the future.
            if (frame.time < time) clear();
            time = frame.time;
            aim.copy(aimPoint);
            uniforms.uTime.value = time;
            ctx.renderer.getDrawingBufferSize(buffer);
            uniforms.uPx.value =
                (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, buffer.y) / camera.zoom;
            friendly.begin();
            hostile.begin();
            lights.begin();
            orbs.begin();
            beams.begin();
            const frozen = state.ability === 'stasis' && state.player.abilityTime > 0 ? 1 : 0;
            for (const b of state.shots) drawShot(b);
            for (const b of state.beams) drawBeam(b);
            let newest = lastShotId;
            for (const b of state.enemyShots) {
                drawHostile(b, state, frozen);
                if (b.id > newest) newest = b.id;
            }
            lastShotId = newest;
            drawLance(state, dt);
            drawSwarm(state, dt);
            drawMissiles(state);
            drawShip(state, dt);
            stasis.update(frozen === 1, dt, state.player.x, state.player.y);
            pickups.update(state.pickups, time, lights);
            friendly.end();
            hostile.end();
            lights.end();
            orbs.end();
            beams.end();
            puffs.update(time);
            sparks.update(time);
        },
        handle(event, state) {
            const { x, y } = state.player;
            switch (event.kind) {
                case 'shot':
                    muzzle[state.player.muzzle] = 1;
                    break;
                case 'hit': {
                    const big = event.enemy !== 'drone' && event.enemy !== 'seeker';
                    bursts.hit(event.x, event.y, event.z, event.crit, big);
                    break;
                }
                case 'deflect':
                    bursts.deflect(event.x, event.y, event.z);
                    break;
                case 'missile-hit':
                    bursts.missileHit(event.x, event.y, event.z);
                    break;
                case 'reflect':
                    bursts.reflect(event.x, event.y, event.z);
                    if (dome.power > 0) dome.ripple(event.x - x, event.y - y, event.z);
                    break;
                case 'kill':
                    if (event.enemy === 'drone') bursts.pop(event.x, event.y, event.z, 1);
                    else if (event.enemy === 'seeker') bursts.pop(event.x, event.y, event.z, 1.2);
                    break;
                case 'rock-broken':
                    bursts.rock(event.x, event.y, event.z, event.r);
                    break;
                case 'graze':
                    bursts.graze(event.x, event.y, x, y);
                    break;
                case 'pickup': {
                    const size = event.pickup === 'shard' ? 0.8 : 2;
                    bursts.collect(x, y, PICKUP_COLORS[event.pickup], size);
                    break;
                }
                case 'ring':
                    bursts.ringPassed(x, y, event.chain);
                    break;
                case 'player-hit':
                    if (event.shielded) {
                        hullPower = 1.2;
                        hull.ripple(wild(time * 7) * 0.6, 0.5 + wild(time * 3) * 0.4, -0.5);
                        hull.ripple(wild(time * 9) * 0.8, 0.6, 0.5);
                    } else {
                        bursts.hullHit(x, y);
                    }
                    break;
                case 'ability':
                    bursts.collect(x, y, event.ability === 'swarm' ? HEAL : player, 3);
                    if (event.ability === 'stasis') bursts.collect(x, y, ICE, 4);
                    break;
                case 'salvo':
                    bursts.salvo(x, y);
                    break;
                case 'boss-exposed':
                case 'boss-enraged': {
                    const boss = state.enemies.find((e) => e.id === state.boss?.enemyId);
                    if (boss) bursts.surge(boss.x, boss.y, boss.z, accent);
                    break;
                }
            }
        },
        setAccent(color) {
            accent.set(color);
            recolor();
        },
        setPlayerColor(color) {
            factionColor.set(color);
            recolor();
        },
        explode(at, size, color) {
            bursts.explode(at.x, at.y, at.z, size, tint.set(color));
        },
        clear,
        dispose() {
            for (const part of [puffs, sparks, trails, beams, friendly, hostile, lights, orbs]) {
                part.dispose();
            }
            pickups.dispose();
            dome.mesh.geometry.dispose();
            hull.mesh.geometry.dispose();
            dome.dispose();
            hull.dispose();
            stasis.dispose();
            swirl.dispose();
            textures.dispose();
            group.clear();
        },
    };
}
