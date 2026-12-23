import * as THREE from 'three';
import { hardpoint } from '../../../../../utils/arcade/assault/boss';
import type {
    AssaultEvent,
    AssaultState,
    Enemy,
    EnemyKind,
    PlayerShot,
    Vec3,
} from '../../../../../utils/arcade/assault/types';
import type { Frame, StageContext } from '../contracts';
import { ABILITY_LIGHT, createAbilityFx } from './abilityFx';
import { bakeFxTextures } from './bake';
import { Beams } from './beams';
import { podDrift, WRECK_SECONDS } from './bossParts';
import { Bursts } from './bursts';
import { Debris } from './debris';
import { isCalm, type FxKit } from './fxKit';
import { createHostileFire } from './hostileFire';
import type { FxUniforms } from './instancing';
import { GOLD, ICE_LIGHT } from './palette';
import { PICKUP_COLORS, Pickups } from './pickups';
import { Puffs } from './puffs';
import { createShipFx } from './shipFx';
import { Sparks } from './sparks';
import { SPRITE, Sprites } from './sprites';
import { Streaks } from './streaks';
import { Trails } from './trails';
import { warmUp } from './warm';

export interface CombatFx {
    group: THREE.Group;
    /** Readies every effect's shaders while a hitch goes unseen; see `warmUp`. */
    prepare(
        scene: THREE.Scene,
        camera: THREE.Camera,
        target?: THREE.WebGLRenderTarget
    ): Promise<void>;
    /** Every frame, after the simulation stepped. */
    update(state: AssaultState, frame: Frame): void;
    /** Once per simulation event, before `update`. */
    handle(event: AssaultEvent, state: AssaultState): void;
    /** The sector's colour, for what is hostile but does not hurt: explosions, the bare core. */
    setAccent(color: number): void;
    /** The colour of the player's faction, which only the flash of an ability igniting wears. */
    setPlayerColor(color: number): void;
    /** A staged explosion for a ship: `size` 1.5 suits a fighter, 3 a heavy, 6 a boss. */
    explode(at: Vec3, size: number, color: number): void;
    clear(): void;
    dispose(): void;
}

const REFLECTED = new THREE.Color(0.42, 0.6, 1);

/** Seconds of flight a bolt's streak covers. */
const BOLT_TRAIL = 0.07;
/** Mounts on a boss's hull. */
const MOUNTS = 4;

/** A pod on its way down. */
interface FallingPod {
    from: THREE.Vector3;
    way: THREE.Vector3;
    age: number;
    owed: number;
}

/** Draws everything the fight throws about; see `CombatFx`. */
export function createCombatFx(ctx: StageContext): CombatFx {
    const { quality } = ctx;
    const group = new THREE.Group();
    const textures = bakeFxTextures(ctx.renderer, quality);
    const uniforms: FxUniforms = {
        uTime: { value: 0 },
        uPx: { value: 0.001 },
        uNoise: { value: textures.noise },
        uCalm: { value: 0 },
    };
    /** What the sector's air does to smoke and to bare metal. */
    const smoke = new THREE.Color(0x5c5563);
    const air = new THREE.Color(0x404a5c);

    const puffs = new Puffs(quality, uniforms, textures, smoke);
    const sparks = new Sparks(quality, uniforms);
    const debris = new Debris(quality, uniforms, air);
    const bursts = new Bursts(ctx, puffs, sparks, debris);
    const trails = new Trails(quality, uniforms, ICE_LIGHT, smoke);
    const beams = new Beams(quality, uniforms);
    const friendly = new Streaks(quality, uniforms, 15);
    const lights = new Sprites(quality, uniforms, 16);
    // Hostile fire draws last, so nothing the player does can hide it.
    const hostile = new Streaks(quality, uniforms, 20);
    const orbs = new Sprites(quality, uniforms, 21);
    const pickups = new Pickups(uniforms);
    const kit: FxKit = { ctx, uniforms, bursts, sparks, beams, friendly, lights, hostile, orbs };
    const abilities = createAbilityFx(kit);
    const ship = createShipFx(kit);
    const enemyFire = createHostileFire(kit);
    group.add(
        debris.mesh,
        ...abilities.meshes,
        puffs.mesh,
        trails.mesh,
        beams.mesh,
        sparks.mesh,
        ...ship.meshes,
        friendly.mesh,
        lights.mesh,
        hostile.mesh,
        orbs.mesh,
        pickups.group
    );

    const faction = new THREE.Color(0x4cc9ff);
    const tint = new THREE.Color();
    const buffer = new THREE.Vector2();
    const spot = new THREE.Vector3();
    const falling: FallingPod[] = [];
    const burning = new Float32Array(MOUNTS);
    let time = 0;

    const drawShot = (b: PlayerShot) => {
        const reflected = b.owner === 'reflected';
        const wing = b.owner === 'wing';
        const speed = Math.hypot(b.vx, b.vy, b.vz) || 1;
        // No longer than it has flown since it left the ship.
        const flown = Math.max(0.004, (1.4 - b.z) / speed);
        const back = Math.min(flown, reflected ? 0.1 : b.crit ? 0.085 : BOLT_TRAIL);
        const color = b.crit ? GOLD : reflected ? REFLECTED : ICE_LIGHT;
        const r = b.crit ? 0.62 : wing ? 0.3 : reflected ? 0.5 : 0.44;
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
            0.22,
            0,
            1,
            b.crit ? 6 : wing ? 3 : 4.4
        );
        if (b.crit || reflected) {
            const turn = time * 9 + b.x;
            lights.add(SPRITE.glint, b.x, b.y, b.z, b.crit ? 1.1 : 0.9, color, 1.3, 0, turn);
        }
    };

    const drawMissiles = (state: AssaultState) => {
        for (const m of state.missiles) {
            const back = 0.016;
            friendly.add(
                m.x,
                m.y,
                m.z,
                0.19,
                m.x - m.vx * back,
                m.y - m.vy * back,
                m.z - m.vz * back,
                0.05,
                ICE_LIGHT,
                1.6,
                0.6,
                0,
                0.8,
                1.9
            );
            lights.add(SPRITE.glint, m.x, m.y, m.z, 0.95, ICE_LIGHT, 0.9, 0, m.id + time * 4);
        }
        trails.update(state.missiles, time);
    };

    /** Fire from hurt pods, from the stumps of torn ones, and from those still falling. */
    const burnBoss = (state: AssaultState, dt: number) => {
        const { boss: b } = state;
        for (let i = falling.length - 1; i >= 0; i--) {
            const pod = falling[i];
            pod.age += dt;
            pod.owed += dt * 34;
            podDrift(spot, pod.way, pod.age).add(pod.from);
            for (; pod.owed >= 1; pod.owed--) bursts.burn(spot.x, spot.y, spot.z, true, 3.4, 2);
            if (pod.age < WRECK_SECONDS - 0.12) continue;
            bursts.explode(spot.x, spot.y, spot.z, 0.55, bursts.accent);
            falling.splice(i, 1);
        }
        if (!b) return;
        const hull = state.enemies.find((e) => e.kind === 'boss');
        const at: Vec3 | null = hull ?? (state.blastIn === null ? null : state.blastAt);
        if (!at || state.stage === 'warning') return;
        for (let mount = 0; mount < MOUNTS; mount++) {
            const pod = state.enemies.find((e) => e.kind === 'node' && e.mount === mount);
            const hurt = pod ? 1 - pod.hp / pod.maxHp : 1;
            if (hurt < 0.35) continue;
            burning[mount] += dt * (pod ? 5 + 26 * (hurt - 0.35) : 13);
            const from = pod ?? hardpoint(state, at, mount);
            for (; burning[mount] >= 1; burning[mount]--) {
                bursts.burn(from.x, from.y + 1, from.z, hurt > 0.6, pod ? 2.4 : 3, 7);
            }
        }
    };

    /** The enemy a blow landed on, whose velocity its spark takes on: the nearest of the kind. */
    const struck = (state: AssaultState, kind: EnemyKind, at: Vec3): Enemy | null => {
        let best: Enemy | null = null;
        let nearest = Number.POSITIVE_INFINITY;
        for (const e of state.enemies) {
            if (e.kind !== kind) continue;
            const d = Math.hypot((e.x - at.x) / e.rx, (e.y - at.y) / e.ry, (e.z - at.z) / e.rz);
            if (d < nearest) {
                nearest = d;
                best = e;
            }
        }
        return nearest < 2 ? best : null;
    };

    const hit = (event: Extract<AssaultEvent, { kind: 'hit' }>, state: AssaultState) => {
        const { x, y, z, enemy, crit } = event;
        const e = struck(state, enemy, event);
        // A ray or a ram reports the target's middle: its spark belongs on the near side.
        const inside = e ? Math.hypot(e.x - x, e.y - y, e.z - z) < 0.01 : false;
        const front = e && inside ? z + e.rz * 0.9 : z;
        const power = state.loadout.damage * (inside ? 1.6 : 1);
        bursts.hit(x, y, front, enemy, crit, power, e?.vx ?? 0, e?.vy ?? 0, e?.vz ?? 0);
    };

    const podDown = (event: Extract<AssaultEvent, { kind: 'kill' }>, state: AssaultState) => {
        const boss = state.enemies.find((e) => e.kind === 'boss');
        const from = new THREE.Vector3(event.x, event.y, event.z);
        const way = from.clone();
        if (boss) way.sub(spot.set(boss.x, boss.y, boss.z));
        falling.push({ from, way: way.normalize(), age: 0, owed: 0 });
    };

    /** Takes on the air of the scenery the group hangs in. */
    const breathe = () => {
        const { fog } = (group.parent ?? {}) as Partial<THREE.Scene>;
        if (!fog) return;
        // Smoke wears the fog's colour half greyed, lifted out of the dark but never past a mid
        // tone.
        smoke.copy(fog.color).multiplyScalar(3);
        const grey = (smoke.r + smoke.g + smoke.b) / 3;
        smoke.lerp(tint.setRGB(grey, grey, grey), 0.5);
        const peak = Math.max(smoke.r, smoke.g, smoke.b, 1e-3);
        smoke.multiplyScalar(Math.min(0.24, Math.max(0.09, peak)) / peak);
        air.copy(smoke).multiplyScalar(2);
    };

    const clear = () => {
        for (const part of [puffs, sparks, debris, trails, pickups]) part.clear();
        abilities.clear();
        ship.clear();
        enemyFire.clear();
        falling.length = 0;
        burning.fill(0);
    };

    return {
        group,
        prepare: (scene, camera, target) => warmUp(ctx, group, scene, camera, target),
        update(state, frame) {
            const { dt, camera } = frame;
            // A clock that starts over would leave what was born before it waiting in the future.
            if (frame.time < time) clear();
            time = frame.time;
            uniforms.uTime.value = time;
            uniforms.uCalm.value = isCalm(ctx) ? 1 : 0;
            ctx.renderer.getDrawingBufferSize(buffer);
            uniforms.uPx.value =
                (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, buffer.y) / camera.zoom;
            breathe();
            for (const batch of [friendly, hostile, lights, orbs, beams]) batch.begin();
            for (const b of state.shots) drawShot(b);
            enemyFire.draw(state, time, dt, abilities.frozen(state) ? 1 : 0);
            abilities.draw(state, time, dt);
            drawMissiles(state);
            ship.draw(state, time, dt);
            burnBoss(state, dt);
            pickups.update(state.pickups, time, lights);
            for (const batch of [friendly, hostile, lights, orbs, beams]) batch.end();
            for (const pool of [puffs, sparks, debris]) pool.update(time);
        },
        handle(event, state) {
            const { x, y } = state.player;
            switch (event.kind) {
                case 'shot':
                    ship.fire(state.player.muzzle);
                    break;
                case 'hit':
                    hit(event, state);
                    break;
                case 'deflect':
                    bursts.deflect(event.x, event.y, event.z);
                    break;
                case 'missile-hit':
                    bursts.missileHit(event.x, event.y, event.z);
                    break;
                case 'reflect':
                    bursts.reflect(event.x, event.y, event.z);
                    abilities.ripple(event.x - x, event.y - y, event.z);
                    break;
                case 'kill':
                    if (event.enemy === 'drone') bursts.pop(event.x, event.y, event.z, 1.5, false);
                    if (event.enemy === 'seeker') bursts.pop(event.x, event.y, event.z, 1.5, true);
                    if (event.enemy === 'node') podDown(event, state);
                    break;
                case 'rock-broken':
                    bursts.rock(event.x, event.y, event.z, event.r);
                    break;
                case 'graze':
                    bursts.graze(event.x, event.y, x, y);
                    break;
                case 'pickup': {
                    const size = event.pickup === 'shard' ? 0.8 : 2.4;
                    bursts.collect(x, y, PICKUP_COLORS[event.pickup], size);
                    break;
                }
                case 'ring':
                    bursts.ringPassed(x, y, event.chain);
                    break;
                case 'ring-chain':
                    ship.chain();
                    break;
                case 'player-hit':
                    if (event.shielded) ship.shieldHit(state);
                    else bursts.hullHit(x, y);
                    break;
                case 'shield-down':
                    ship.shieldDown(state);
                    break;
                case 'shield-up':
                    ship.shieldUp();
                    break;
                case 'roll-ready':
                    ship.rollReady();
                    break;
                case 'counter':
                    ship.counter(state, [
                        ...state.launching,
                        ...state.missiles.filter((m) => m.salvo).map((m) => m.targetId),
                    ]);
                    break;
                case 'ability':
                    bursts.collect(x, y, faction, 3);
                    bursts.collect(x, y, ABILITY_LIGHT[event.ability], 4.4);
                    break;
                case 'ability-end':
                    abilities.end(state);
                    break;
                case 'multiplier':
                    bursts.collect(x, y, GOLD, 1.5);
                    break;
                case 'salvo':
                    bursts.salvo(x, y);
                    break;
                case 'boss-exposed':
                case 'boss-enraged': {
                    const boss = state.enemies.find((e) => e.kind === 'boss');
                    if (boss) bursts.surge(boss.x, boss.y, boss.z, bursts.accent);
                    break;
                }
            }
        },
        setAccent: (color) => void bursts.accent.setHex(color),
        setPlayerColor: (color) => void faction.setHex(color),
        explode(at, size, color) {
            bursts.explode(at.x, at.y, at.z, size, tint.setHex(color));
        },
        clear,
        dispose() {
            for (const part of [puffs, sparks, debris, trails, beams]) part.dispose();
            for (const part of [friendly, hostile, lights, orbs, pickups]) part.dispose();
            abilities.dispose();
            ship.dispose();
            textures.dispose();
            group.clear();
        },
    };
}
