import * as THREE from 'three';
import { AIM_DEPTH, CAMERA_FOV, WARNING_SECONDS } from '../../../../utils/arcade/assault/constants';
import { sectorAt, type SectorTheme } from '../../../../utils/arcade/assault/sectors';
import { abilityActive, cameraEye } from '../../../../utils/arcade/assault/sim';
import type { AssaultEvent, AssaultState, Vec3 } from '../../../../utils/arcade/assault/types';
import { smooth } from '../../../../utils/arcade/assault/waves';
import type {
    Environment,
    EnvironmentFactory,
    Frame,
    QualityTier,
    StageContext,
} from './contracts';
import { armadaGraveyard } from './environments/armadaGraveyard';
import { crimsonStorm } from './environments/crimsonStorm';
import { eventHorizon } from './environments/eventHorizon';
import { hangar, HANGAR_CAMERA, HANGAR_CAMERA_PORTRAIT } from './environments/hangar';
import { neonFrontier } from './environments/neonFrontier';
import { shatteredBelt } from './environments/shatteredBelt';
import { createWarpTunnel } from './environments/warpTunnel';
import { createCombatFx, type CombatFx } from './fx/combatFx';
import { createProps, type Props } from './fx/props';
import { Post } from './post';
import { FleetView } from './ships/fleetView';
import { ShipLibrary, type ShipAsset } from './ships/shipAssets';
import { ShipBatch } from './ships/shipBatch';

const WORLDS: Record<SectorTheme, EnvironmentFactory> = {
    neon: neonFrontier,
    belt: shatteredBelt,
    graveyard: armadaGraveyard,
    horizon: eventHorizon,
    storm: crimsonStorm,
};

/** A ship as the game hands it to the stage. */
export interface StageShip {
    visualKey: string | null;
    color: number;
}

/** Seconds of a warp: the build-up, the engulfed middle in which the sector is swapped, the way out. */
const WARP_IN = 1.5;
const WARP_HOLD = 0.7;
const WARP_OUT = 1.1;
export const WARP_SECONDS = WARP_IN + WARP_HOLD + WARP_OUT;

const HANGAR_SCALE = 2.6;
const HANGAR_FLOOR = -1.6;
const MAX_PIXEL_RATIO: Record<QualityTier, number> = { low: 1, medium: 1.5, high: 2 };
/** The most pixels drawn per frame, whatever the screen's density. */
const MAX_PIXELS: Record<QualityTier, number> = { low: 0.9e6, medium: 2.2e6, high: 4.4e6 };

export interface StageOptions {
    canvas: HTMLCanvasElement;
    quality: QualityTier;
    reducedMotion: boolean;
}

export interface DrawInput {
    state: AssaultState | null;
    /** Seconds since the last frame: real, and as the game's slow motion scales it. */
    realDt: number;
    dt: number;
    beat: number;
    /** The pointer, -1..1 on both axes, +y up. */
    nx: number;
    ny: number;
}

interface Warp {
    age: number;
    onSwap: () => void;
    onDone: () => void;
    swapped: boolean;
}

/** A quality tier from the device: phones and tablets start low, small desktops in the middle. */
export function guessQuality(): QualityTier {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const cores = navigator.hardwareConcurrency || 4;
    if (coarse) return cores >= 8 ? 'medium' : 'low';
    return cores >= 8 ? 'high' : 'medium';
}

/**
 * The three.js side of Frontier Assault: owns the renderer, the scene, the camera and everything
 * drawn. The game steps the simulation, passes its events to `handle` and calls `draw` once a
 * frame; `aim` turns the pointer into the ray the simulation shoots along.
 */
export class AssaultStage {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 6000);
    private readonly ctx: StageContext;
    private readonly post: Post;
    private readonly fleet: FleetView;
    private readonly fx: CombatFx;
    private readonly props: Props;
    private readonly tunnel: ReturnType<typeof createWarpTunnel>;
    private readonly library = new ShipLibrary();
    private readonly pmrem: THREE.PMREMGenerator;
    private readonly warmTarget: THREE.WebGLRenderTarget;
    private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
    private readonly rim = new THREE.DirectionalLight(0xffffff, 1);
    private readonly blastLights = [0, 1].map(() => ({
        light: new THREE.PointLight(0xffa050, 0, 90, 1.6),
        power: 0,
    }));
    private world: { id: string; env: Environment; light: THREE.WebGLRenderTarget } | null = null;
    private ready: { id: string; env: Environment; light: THREE.WebGLRenderTarget } | null = null;
    private show: { ship: ShipBatch; mirror: ShipBatch; turn: number; enter: number } | null = null;
    private showRequest = 0;
    private warp: Warp | null = null;
    private time = 0;
    private distance = 0;
    private trauma = 0;
    private pixelScale = 1;
    private slowFrames = 0;
    private frames = 0;
    private readonly size = { width: 1, height: 1 };
    private readonly eye = new THREE.Vector3(0, 2.3, 11.5);
    private readonly look = new THREE.Vector3(0, 0, -60);
    private readonly aimPoint = new THREE.Vector3(0, 0, -AIM_DEPTH);
    private readonly ray = new THREE.Vector3();
    private cameraRoll = 0;
    private fovKick = 0;
    private damage = 0;
    private bossLook = 0;
    private lost = false;

    constructor({ canvas, quality, reducedMotion }: StageOptions) {
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: false,
            powerPreference: 'high-performance',
        });
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.info.autoReset = false;
        this.ctx = { renderer: this.renderer, quality, accent: 0xff3d81, reducedMotion };
        this.pmrem = new THREE.PMREMGenerator(this.renderer);
        this.warmTarget = new THREE.WebGLRenderTarget(1, 1, {
            type: THREE.HalfFloatType,
            samples: quality === 'low' ? 0 : 4,
        });
        this.post = new Post(this.renderer, this.scene, this.camera, quality);
        this.fleet = new FleetView((at, size, final) => this.blast(at, size, final));
        this.fx = createCombatFx(this.ctx);
        this.props = createProps(this.ctx);
        this.tunnel = createWarpTunnel(this.ctx);
        this.scene.fog = new THREE.FogExp2(0x000000, 0.002);
        this.scene.add(
            this.sun,
            this.sun.target,
            this.rim,
            this.rim.target,
            this.fleet.group,
            this.fx.group,
            this.props.group,
            this.tunnel.group,
            ...this.blastLights.map((b) => b.light)
        );
        canvas.addEventListener('webglcontextlost', this.onLost);
    }

    /** Whether the browser took the drawing context away; the game cannot go on without it. */
    get contextLost(): boolean {
        return this.lost;
    }

    private readonly onLost = () => {
        this.lost = true;
    };

    setReducedMotion(on: boolean): void {
        this.ctx.reducedMotion = on;
    }

    resize(width: number, height: number): void {
        this.size.width = Math.max(1, width);
        this.size.height = Math.max(1, height);
        this.applySize();
    }

    private applySize(): void {
        const { width, height } = this.size;
        const { quality } = this.ctx;
        const density = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO[quality]);
        const budget = Math.sqrt(MAX_PIXELS[quality] / (width * height));
        const ratio = Math.min(density, budget) * this.pixelScale;
        this.renderer.setPixelRatio(ratio);
        this.renderer.setSize(width, height, false);
        this.post.setSize(width, height, ratio);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
    }

    // ------------------------------------------------------------------------------- scenery

    private build(id: string, factory: EnvironmentFactory, accent: number) {
        const env = factory({ ...this.ctx, accent });
        const light = this.pmrem.fromCubemap(env.sky);
        return { id, env, light };
    }

    private free(world: { env: Environment; light: THREE.WebGLRenderTarget } | null): void {
        if (!world) return;
        world.env.group.removeFromParent();
        world.env.dispose();
        world.light.dispose();
    }

    private raise(next: { id: string; env: Environment; light: THREE.WebGLRenderTarget }): void {
        this.free(this.world);
        this.world = next;
        const { env, light } = next;
        const { look } = env;
        this.scene.add(env.group);
        this.scene.background = env.sky;
        this.scene.environment = light.texture;
        this.scene.environmentIntensity = look.skyLight;
        const fog = this.scene.fog as THREE.FogExp2;
        fog.color.set(look.fogColor);
        fog.density = look.fogDensity;
        this.sun.color.set(look.sunColor);
        this.sun.intensity = look.sunIntensity;
        this.sun.position.fromArray([...look.sunDirection]).multiplyScalar(60);
        this.rim.color.set(look.rimColor);
        this.rim.intensity = look.rimIntensity;
        this.rim.position.set(-22, -14, -34);
        this.post.setGrade(look.grade);
    }

    private worldId = (sector: number) => `sector:${sectorAt(sector).theme}`;

    /** Compiles an object's shaders without blocking, against the scene's lights and a target like
     *  the post chain's: a shader compiled for another kind of target would not be the one used. */
    private async warm(object: THREE.Object3D): Promise<void> {
        const bound = this.renderer.getRenderTarget();
        this.renderer.setRenderTarget(this.warmTarget);
        const compiling = this.renderer.compileAsync(object, this.camera, this.scene);
        this.renderer.setRenderTarget(bound);
        await compiling.catch(() => {});
    }

    /** Readies everything a run draws besides its scenery. Ends in a short blocking draw. */
    async prepareRun(): Promise<void> {
        if (this.lost) return;
        await this.warm(this.fx.group);
        if (!this.lost) await this.props.prepare(this.scene, this.camera);
    }

    /** Builds a sector's scenery ahead of time, so the warp into it does not stall. The caller
     *  picks a moment when a hitch goes unseen. */
    async prepareSector(sector: number): Promise<void> {
        const id = this.worldId(sector);
        if (this.lost || this.world?.id === id || this.ready?.id === id) return;
        const { theme, accent } = sectorAt(sector);
        this.free(this.ready);
        const next = this.build(id, WORLDS[theme], accent);
        this.ready = next;
        await this.warm(next.env.group);
        // The driver finishes a pipeline only when something is drawn with it, so the scenery goes
        // through once in place of the one on screen.
        if (this.lost || this.ready !== next) return;
        const shown = this.world?.env.group;
        if (shown) shown.visible = false;
        this.scene.add(next.env.group);
        this.renderer.setRenderTarget(this.warmTarget);
        this.renderer.render(this.scene, this.camera);
        this.renderer.setRenderTarget(null);
        next.env.group.removeFromParent();
        if (shown) shown.visible = true;
    }

    /** Swaps the scenery to a sector's at once; `playWarp` calls it while the tunnel hides it. */
    enterSector(sector: number): void {
        const id = this.worldId(sector);
        const { theme, accent } = sectorAt(sector);
        this.ctx.accent = accent;
        this.closeHangar();
        this.fleet.clear();
        this.fx.clear();
        this.props.clear();
        this.fx.setAccent(accent);
        this.props.setSector(theme, accent);
        if (this.world?.id === id) return;
        const ready = this.ready?.id === id ? this.ready : this.build(id, WORLDS[theme], accent);
        if (this.ready === ready) this.ready = null;
        this.raise(ready);
    }

    /** Loads a sector's enemy ships into the fleet. A slot keeps its last ship until then. */
    async castSector(sector: number, current: () => boolean): Promise<void> {
        const { cast, accent } = sectorAt(sector);
        const roles = [
            ['fighter', cast.fighter.visualKey, 'dart'],
            ['heavy', cast.heavy.visualKey, 'hauler'],
            ['boss', cast.boss.visualKey, 'dreadnought'],
        ] as const;
        await Promise.all(
            roles.map(async ([slot, key, shape]) => {
                const asset = await this.library.get(key, shape, accent);
                if (current()) this.fleet.setShip(slot, asset, accent, slot === 'boss' ? 1.1 : 1.5);
            })
        );
    }

    /** Downloads and decodes a sector's enemy ships without showing them. */
    preloadCast(sector: number): void {
        const { cast, accent } = sectorAt(sector);
        void this.library.get(cast.fighter.visualKey, 'dart', accent);
        void this.library.get(cast.heavy.visualKey, 'hauler', accent);
        void this.library.get(cast.boss.visualKey, 'dreadnought', accent);
    }

    // -------------------------------------------------------------------------------- hangar

    /** Shows the hangar, building it on the first call. */
    openHangar(): void {
        this.warp = null;
        this.post.fade = 1;
        this.fleet.clear();
        this.fx.clear();
        this.props.clear();
        if (this.world?.id !== 'hangar') this.raise(this.build('hangar', hangar, 0x4fd8ff));
    }

    /** Puts a ship on the hangar's pad; the previous one stays until the new one has loaded. */
    async showShip(ship: StageShip): Promise<void> {
        const request = ++this.showRequest;
        const asset = await this.library.get(ship.visualKey, 'dart', ship.color);
        if (request !== this.showRequest || this.world?.id !== 'hangar') return;
        this.clearShow();
        const make = () => {
            const batch = new ShipBatch(asset, 1);
            batch.glow.rim.set(ship.color).lerp(new THREE.Color(0xffffff), 0.4);
            batch.glow.accent.set(ship.color);
            batch.glow.rimPower = 0.7;
            this.scene.add(batch.mesh);
            return batch;
        };
        this.show = { ship: make(), mirror: make(), turn: 0.7, enter: 0 };
        // Drawn under the glossy floor, before it.
        this.show.mirror.mesh.renderOrder = -1;
    }

    private clearShow(): void {
        this.show?.ship.dispose();
        this.show?.mirror.dispose();
        this.show = null;
    }

    private closeHangar(): void {
        this.showRequest++;
        this.clearShow();
    }

    /** Loads the flown ship and its wingmen into the fleet. */
    async setSquad(pilot: StageShip, wings: readonly StageShip[]): Promise<void> {
        this.fx.setPlayerColor(pilot.color);
        this.props.setPlayerColor(pilot.color);
        this.tunnel.setColor(pilot.color);
        const load = async (slot: 'pilot' | 'wing0' | 'wing1', ship: StageShip) => {
            const asset: ShipAsset = await this.library.get(ship.visualKey, 'dart', ship.color);
            this.fleet.setShip(slot, asset, ship.color, slot === 'pilot' ? 0.55 : 0.4);
        };
        const slots = ['wing0', 'wing1'] as const;
        slots.slice(wings.length).forEach((slot) => this.fleet.removeShip(slot));
        await Promise.all([
            load('pilot', pilot),
            ...wings.slice(0, 2).map((ship, i) => load(slots[i], ship)),
        ]);
    }

    // ---------------------------------------------------------------------------------- warp

    get warping(): boolean {
        return this.warp !== null;
    }

    /** Runs a hyperspace jump. `onSwap` runs while the tunnel hides everything, `onDone` once the
     *  ship is out of it. */
    playWarp(onSwap: () => void, onDone: () => void): void {
        this.warp = { age: 0, onSwap, onDone, swapped: false };
    }

    /** 0..1 how deep in the tunnel the ship is, and moves the jump on. */
    private stepWarp(realDt: number): { depth: number; surge: number } {
        const w = this.warp;
        if (!w) return { depth: 0, surge: 0 };
        // A frame that hitched on the swap must not skip the rest of the jump.
        w.age += Math.min(realDt, 1 / 30);
        const inside = WARP_IN + WARP_HOLD;
        const depth =
            w.age < WARP_IN
                ? (w.age / WARP_IN) ** 2.2
                : w.age < inside
                  ? 1
                  : Math.max(0, 1 - (w.age - inside) / WARP_OUT) ** 1.6;
        if (!w.swapped && w.age >= WARP_IN + 0.12) {
            w.swapped = true;
            w.onSwap();
        }
        if (w.age >= inside && w.age - realDt < inside) {
            this.post.flash(0xffffff, this.ctx.reducedMotion ? 0.15 : 0.5, 0.5);
        }
        if (w.age >= WARP_SECONDS) {
            this.warp = null;
            w.onDone();
        }
        return { depth, surge: depth };
    }

    // -------------------------------------------------------------------------------- events

    private shake(amount: number): void {
        if (this.ctx.reducedMotion) return;
        this.trauma = Math.min(1, this.trauma + amount);
    }

    private light(at: Vec3, color: number, power: number): void {
        const slot = this.blastLights.reduce((a, b) => (b.power < a.power ? b : a));
        slot.light.color.set(color);
        slot.light.position.set(at.x, at.y, at.z + 6);
        slot.power = power;
    }

    private blast(at: Vec3, size: number, final: boolean): void {
        const { accent } = this.ctx;
        this.fx.explode(at, size, accent);
        this.light(at, 0xffa860, 260 * size);
        this.shake(final ? 0.9 : 0.12 * size);
        if (!final) return;
        this.post.shockwave(at, 1.5, 1.6, 1.3);
        this.post.flash(0xfff0dc, this.ctx.reducedMotion ? 0.15 : 0.45, 0.35);
    }

    handle(e: AssaultEvent, state: AssaultState): void {
        this.fx.handle(e, state);
        switch (e.kind) {
            case 'deflect':
                this.props.onDeflect(e.x, e.y, e.z);
                break;
            case 'kill': {
                if (e.enemy === 'boss') this.fleet.wreck(e.id, { x: 0, y: 0, z: 0 });
                if (e.enemy === 'fighter' || e.enemy === 'heavy') {
                    const heavy = e.enemy === 'heavy';
                    this.fleet.wreck(e.id, { x: 0, y: 0, z: 0 });
                    this.fx.explode(e, heavy ? 2.4 : 1.1, this.ctx.accent);
                    this.light(e, 0xffa050, heavy ? 420 : 160);
                    this.shake(heavy ? 0.4 : 0.12);
                    this.post.shockwave(e, heavy ? 0.5 : 0.2, heavy ? 1 : 0.55, 0.6);
                }
                if (e.enemy === 'node') {
                    this.fx.explode(e, 2, this.ctx.accent);
                    this.light(e, this.ctx.accent, 420);
                    this.shake(0.45);
                    this.post.shockwave(e, 0.6, 1.1, 0.7);
                }
                break;
            }
            case 'player-hit':
                this.fleet.hitPlayer();
                this.shake(e.shielded ? 0.3 : 0.55);
                this.damage = Math.max(this.damage, e.shielded ? 0.35 : 1);
                break;
            case 'player-dead':
                this.shake(1);
                this.fx.explode({ ...state.player, z: 0 }, 1.25, 0xffb070);
                this.post.shockwave({ ...state.player, z: 0 }, 1.3, 1.6, 1.2);
                this.post.flash(0xffffff, this.ctx.reducedMotion ? 0.15 : 0.4, 0.3);
                break;
            case 'boss-exposed':
                this.post.flash(this.ctx.accent, 0.35, 0.6);
                this.shake(0.5);
                break;
            case 'boss-enraged':
                this.shake(0.7);
                this.post.flash(0xff2010, 0.3, 0.7);
                break;
            case 'ability':
                this.fovKick = 1;
                this.shake(0.35);
                this.post.shockwave({ ...state.player, z: 0 }, 1, 1, 0.8);
                break;
            case 'beam-fire':
                this.shake(0.3);
                break;
            case 'missile-hit':
                this.shake(0.05);
                break;
            case 'ring':
                this.fovKick = Math.max(this.fovKick, 0.4);
                break;
        }
    }

    // -------------------------------------------------------------------------------- camera

    /** The pointer's ray through the camera as last drawn, for the simulation. */
    aim(nx: number, ny: number): { eye: Vec3; aim: Vec3 } {
        const { camera } = this;
        const d = this.ray.set(nx, ny, 0.5).unproject(camera).sub(camera.position);
        // Always ahead: an extreme pointer never turns the ray sideways.
        const t = (-AIM_DEPTH - camera.position.z) / Math.min(-0.2 * d.length(), d.z);
        this.aimPoint.copy(camera.position).addScaledVector(d, t);
        const { x, y, z } = camera.position;
        return {
            eye: { x, y, z },
            aim: { x: this.aimPoint.x, y: this.aimPoint.y, z: -AIM_DEPTH },
        };
    }

    /** Where a world position lies on the canvas in CSS pixels, or null when it is not in view. */
    project(at: Vec3): { x: number; y: number } | null {
        const p = this.ray.set(at.x, at.y, at.z).project(this.camera);
        if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
        return {
            x: (p.x * 0.5 + 0.5) * this.size.width,
            y: (0.5 - p.y * 0.5) * this.size.height,
        };
    }

    private aimCameraAtHangar(realDt: number): void {
        const { camera } = this;
        const pose = camera.aspect < 1 ? HANGAR_CAMERA_PORTRAIT : HANGAR_CAMERA;
        const drift = this.ctx.reducedMotion ? 0 : 1;
        camera.up.set(0, 1, 0);
        camera.position.fromArray([...pose.position]);
        camera.position.x += Math.sin(this.time * 0.23) * 0.22 * drift;
        camera.position.y += Math.sin(this.time * 0.31) * 0.1 * drift;
        camera.lookAt(...(pose.target as [number, number, number]));
        camera.fov = pose.fov;
        // In a jump out of the hangar the view narrows onto the ship, then opens up.
        if (this.warp) camera.fov += Math.min(1, this.warp.age / WARP_IN) ** 3 * 45;
        camera.updateProjectionMatrix();
        this.post.fade = Math.max(0, this.post.fade - realDt * 1.6);
    }

    private aimCameraAtRun(state: AssaultState, realDt: number, depth: number): void {
        const { camera } = this;
        const { player: p } = state;
        const calm = this.ctx.reducedMotion;
        const eye = cameraEye(state);
        const ease = Math.min(1, realDt * 9);
        this.eye.x += (eye.x - this.eye.x) * ease;
        this.eye.y += (eye.y - this.eye.y) * ease;
        this.eye.z += (eye.z - this.eye.z) * ease;
        // It turns a little into the ship's motion, and towards an arriving boss.
        const boss = state.enemies.find((e) => e.kind === 'boss');
        const wantBoss =
            state.stage === 'warning' && boss && boss.z < -30
                ? 1 * (1 - smooth(state.stageAge - WARNING_SECONDS + 1))
                : 0;
        this.bossLook += (wantBoss - this.bossLook) * Math.min(1, realDt * 4);
        // Its engines shake the ship as it passes overhead.
        if (state.stage === 'warning' && boss && Math.abs(boss.z) < 45) this.shake(realDt * 3.2);
        const lookX = p.x * 0.8 + (boss ? (boss.x - p.x) * 0.32 * this.bossLook : 0);
        const lookY = p.y * 0.72 + 0.8 + (boss ? (boss.y - p.y) * 0.22 * this.bossLook : 0);
        this.look.x += (lookX - this.look.x) * ease;
        this.look.y += (lookY - this.look.y) * ease;
        this.look.z = -60;
        camera.position.copy(this.eye);

        const cleared = state.stage === 'cleared' ? smooth((state.stageAge - 1.9) / 1.6) : 0;
        const back = this.warp ? smooth(this.warp.age / WARP_IN) : 0;
        const side = cleared * (1 - back);
        if (side > 0 && !calm) {
            // The beaten sector's send-off: the camera swings round to the ship's side.
            camera.position.lerp(this.ray.set(p.x + 8.5, p.y + 1.6, -5.5), side);
            this.look.lerp(this.ray.set(p.x, p.y, -1.5), side);
        }
        if (state.stage === 'dead') camera.position.z += Math.min(5, state.stageAge * 2.2);

        this.trauma = Math.max(0, this.trauma - realDt * 1.5);
        const shake = this.trauma ** 2 + depth * (calm ? 0 : 0.1);
        const t = this.time * 31;
        camera.position.x += shake * 0.55 * Math.sin(t * 1.1 + 1.3) * Math.sin(t * 0.73);
        camera.position.y += shake * 0.45 * Math.sin(t * 1.3 + 4.1) * Math.sin(t * 0.61);
        const roll = calm ? 0 : Math.max(-0.09, Math.min(0.09, -p.vx * 0.0028));
        this.cameraRoll += (roll - this.cameraRoll) * Math.min(1, realDt * 5);
        const lean = this.cameraRoll * (1 - side) + shake * 0.05 * Math.sin(t * 0.9);
        camera.up.set(Math.sin(-lean), Math.cos(lean), 0);
        camera.lookAt(this.look);

        this.fovKick = Math.max(0, this.fovKick - realDt * 1.4);
        const narrow = camera.aspect < 1 ? 14 : 0;
        const kick = calm ? 0 : this.fovKick ** 2 * 9 + depth * 42;
        camera.fov = CAMERA_FOV + narrow + kick - this.bossLook * 9;
        camera.updateProjectionMatrix();
        this.post.fade = Math.max(0, this.post.fade - realDt * 1.6);
    }

    // ---------------------------------------------------------------------------------- draw

    private drawShow(realDt: number, beat: number): void {
        const { show } = this;
        if (!show) return;
        show.enter = Math.min(1, show.enter + realDt * 1.15);
        const leaving = this.warp ? Math.min(1, this.warp.age / WARP_IN) ** 3 : 0;
        show.turn += this.ctx.reducedMotion ? 0 : realDt * 0.32 * (1 - leaving);
        const bob = this.ctx.reducedMotion ? 0 : Math.sin(this.time * 1.1) * 0.07;
        const lift = bob + (1 - smooth(show.enter)) * 0.5 + leaving * 1.2;
        const place = new THREE.Matrix4().compose(
            new THREE.Vector3(0, lift, 0),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(0, show.turn, 0)),
            new THREE.Vector3().setScalar(HANGAR_SCALE)
        );
        const mirrored = new THREE.Matrix4()
            .makeTranslation(0, HANGAR_FLOOR * 2, 0)
            .multiply(new THREE.Matrix4().makeScale(1, -1, 1))
            .multiply(place);
        const condition = { presence: smooth(show.enter), flash: leaving + beat * 0.02 };
        for (const [batch, m] of [
            [show.ship, place],
            [show.mirror, mirrored],
        ] as const) {
            batch.begin(this.time);
            batch.add(m, condition);
            batch.end();
        }
    }

    draw({ state, realDt, dt, beat, nx, ny }: DrawInput): void {
        if (this.lost) return;
        this.renderer.info.reset();
        this.time += dt;
        const { depth, surge } = this.stepWarp(realDt);
        const inHangar = this.world?.id === 'hangar';
        const speed = (state?.speed ?? 0) * (1 + surge * 11);
        const jump = this.warp ? realDt : dt;
        this.distance += speed * jump;
        const run = inHangar ? null : state;

        if (run) this.aimCameraAtRun(run, realDt, depth);
        else this.aimCameraAtHangar(realDt);
        this.camera.updateMatrixWorld();
        if (run) this.aim(nx, ny);

        const frame: Frame = {
            time: this.time,
            dt: jump,
            beat,
            speed,
            distance: this.distance,
            camera: this.camera,
            playerX: run?.player.x ?? 0,
            playerY: run?.player.y ?? 0,
            reducedMotion: this.ctx.reducedMotion,
        };
        this.world?.env.update(frame);
        this.tunnel.update(frame, depth);
        this.drawShow(realDt, beat);
        this.fleet.update(run, frame, surge);
        this.fx.group.visible = !!run;
        this.props.group.visible = !!run && !this.warp;
        if (run) {
            this.fx.update(run, frame, this.aimPoint);
            this.props.update(run, frame, this.aimPoint);
        }
        for (const b of this.blastLights) {
            b.power *= Math.exp(-dt * 6);
            b.light.intensity = b.power;
        }
        this.drawPost(run, dt, realDt, beat, depth);
        this.adapt(realDt);
    }

    private drawPost(
        run: AssaultState | null,
        dt: number,
        realDt: number,
        beat: number,
        depth: number
    ): void {
        const { post } = this;
        const calm = this.ctx.reducedMotion;
        this.damage = Math.max(0, this.damage - realDt * 1.9);
        const low = run && run.stage !== 'dead' ? 1 - run.player.hull / run.player.maxHull : 0;
        const pulse = low > 0.65 ? (low - 0.65) * (0.7 + 0.3 * Math.sin(this.time * 5)) : 0;
        post.damage = Math.max(this.damage, pulse);
        const stasis = run && abilityActive(run, 'stasis') ? 1 : 0;
        post.stasis += (stasis - post.stasis) * Math.min(1, realDt * 5);
        post.aberration = calm
            ? 0
            : 0.008 + this.damage * 0.05 + depth * 0.05 + this.trauma * 0.015;
        post.radialBlur = calm ? 0 : depth * 0.32 + this.fovKick ** 2 * 0.1;
        post.bloomBoost = beat * 0.06 + depth * 0.25;
        post.render(dt, realDt, this.camera);
    }

    /** Steps the resolution down while frames keep coming late, and back up when there is room. */
    private adapt(realDt: number): void {
        this.frames++;
        if (this.warp || this.frames < 90) return;
        this.slowFrames += realDt > 1 / 48 ? 1 : -0.6;
        this.slowFrames = Math.max(-600, this.slowFrames);
        if (this.slowFrames > 45 && this.pixelScale > 0.5) {
            this.pixelScale = Math.max(0.5, this.pixelScale * 0.84);
            this.slowFrames = 0;
            this.applySize();
        }
    }

    /** Frame statistics for the development build. */
    get info() {
        const { render, memory } = this.renderer.info;
        return {
            calls: render.calls,
            triangles: render.triangles,
            geometries: memory.geometries,
            textures: memory.textures,
            pixelScale: this.pixelScale,
        };
    }

    dispose(): void {
        this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
        this.warp = null;
        this.closeHangar();
        this.free(this.world);
        this.free(this.ready);
        this.world = null;
        this.ready = null;
        this.fleet.dispose();
        this.fx.dispose();
        this.props.dispose();
        this.tunnel.dispose();
        this.library.dispose();
        this.pmrem.dispose();
        this.warmTarget.dispose();
        this.post.dispose();
        for (const { light } of this.blastLights) light.dispose();
        this.renderer.dispose();
        this.lost = true;
    }
}
