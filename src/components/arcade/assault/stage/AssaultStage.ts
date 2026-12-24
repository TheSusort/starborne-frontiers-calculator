import * as THREE from 'three';
import { CRUISE_SPEED } from '../../../../utils/arcade/assault/constants';
import { sectorAt } from '../../../../utils/arcade/assault/sectors';
import { abilityActive } from '../../../../utils/arcade/assault/sim';
import type { AssaultEvent, AssaultState, Vec3 } from '../../../../utils/arcade/assault/types';
import { smooth } from '../../../../utils/arcade/assault/paths';
import { CameraRig } from './cameraRig';
import { Casting, type StageShip } from './casting';
import type { Frame, QualityTier, StageContext } from './contracts';
import { hangarLaunch, hangarLaunchPose, type HangarLaunchPose } from './environments/hangar';
import { createWarpTunnel } from './environments/warpTunnel';
import { createCombatFx, type CombatFx } from './fx/combatFx';
import { createProps, type Props } from './fx/props';
import { FULL_STEP, Governor, SCALES } from './governor';
import { sceneSamples, sceneTarget } from './hdr';
import { Pad } from './pad';
import { Post } from './post';
import { firstMeasure, guessTier, readDevice, tierBy, writeMeasure, type Device } from './quality';
import { HULL_ALARM, Reactions, type Reacting } from './reactions';
import { FleetView } from './ships/fleetView';
import { hullSample, texturesOf } from './ships/hullAsset';
import { ShipBatch } from './ships/shipBatch';
import { Warp, type WarpOptions } from './warp';
import { Worlds } from './worlds';

export type { StageShip } from './casting';
export type Showcase = 'draft' | 'debrief';

export interface StageOptions {
    canvas: HTMLCanvasElement;
    /** 'auto' starts from what this device managed before, or a guess, and follows its frames. */
    quality: QualityTier | 'auto';
    reducedMotion: boolean;
    reduceFlashes?: boolean;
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
    /** 0..1: the heartbeat of a low hull as it is heard right now. Without it the picture keeps
     *  a pulse of its own. */
    heartbeat?: number;
}

const MAX_PIXEL_RATIO: Record<QualityTier, number> = { low: 1, medium: 1.5, high: 2 };
/** The most pixels drawn per frame at the governor's full step, whatever the screen's density. */
const MAX_PIXELS: Record<QualityTier, number> = { low: 0.9e6, medium: 2.2e6, high: 4.4e6 };
const PHONE_PIXELS = 1.4e6;
/** The coarsest step under a quality picked by hand. */
const STEADY_STEP = 2;

/** Seconds the scenery takes to go dark as the boss is enraged, and to light up again. */
const BLACKOUT_SECONDS = 1.2;
const RELIGHT_SECONDS = 1;
/** `Frame.dim` behind the draft and the debrief. */
const SHOWCASE_DIM = 0.5;
const SHOWCASE_IN = 1.1;
const SHOWCASE_OUT = 0.8;
/** How far the showcased ship turns while the camera comes to it, in radians, and how fast it
 *  goes on turning, in radians per second. */
const FIRST_TURN = 0.95;
const TURNTABLE = 0.34;
/** Below this share of the hull the picture's edges beat red. */
const LOW_HULL = 0.35;
/** Failures of `draw` in a row after which the stage counts as lost. */
const MOST_FAILURES = 40;

/** Moves `from` towards `to` by at most `step`. */
const towards = (from: number, to: number, step: number) =>
    from + Math.max(-step, Math.min(step, to - from));

/**
 * The three.js side of Frontier Assault: owns the renderer, the scene, the camera and everything
 * drawn. The game steps the simulation, passes its events to `handle` and calls `draw` once a
 * frame; `aim` turns the pointer into the ray the simulation shoots along. What lasts is read off
 * the state each frame, so a stage built in the middle of a run shows it as it is.
 */
export class AssaultStage implements Reacting {
    readonly ctx: StageContext;
    readonly rig = new CameraRig();
    readonly post: Post;
    readonly fleet: FleetView;
    fx: CombatFx;
    props: Props;
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly device: Device;
    private readonly pad = new Pad();
    private readonly casting: Casting;
    private readonly worlds: Worlds;
    private readonly reactions: Reactions;
    private tunnel: ReturnType<typeof createWarpTunnel>;
    private warmTarget: THREE.WebGLRenderTarget;

    private auto: boolean;
    private governor: Governor;
    /** The most detail this visit may go up to by itself. */
    private richest: QualityTier;
    private readonly size = { width: 1, height: 1 };
    private resized = true;

    private sector: number | null = null;
    private playerColor = 0x4fd8ff;
    private warp: Warp | null = null;
    private mode: Showcase | null = null;
    /** 0..1: how far the camera has come to the showcased ship. */
    private shown = 0;
    private wash: number | null = null;
    private time = 0;
    private distance = 0;
    private dim = 0;
    private lost = false;
    private suspended = false;
    private failures = 0;

    constructor({ canvas, quality, reducedMotion, reduceFlashes = false }: StageOptions) {
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: false,
            powerPreference: 'high-performance',
        });
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.info.autoReset = false;
        this.device = readDevice(this.renderer.getContext());
        const measure = firstMeasure(this.device);
        this.auto = quality === 'auto';
        this.governor = this.auto ? new Governor(measure.step) : this.steadyGovernor();
        this.richest = guessTier(this.device);
        this.ctx = {
            renderer: this.renderer,
            quality: quality === 'auto' ? measure.tier : quality,
            accent: 0xff3d81,
            reducedMotion,
            reduceFlashes,
        };
        const { phone } = this.device;
        this.warmTarget = this.makeWarmTarget();
        this.post = new Post(this.renderer, this.scene, this.rig.camera, this.ctx.quality, phone);
        this.post.reduceFlashes = reduceFlashes;
        this.post.fade = 1;
        this.fleet = new FleetView((at, size) => this.reactions.smallBlast(at, size));
        this.casting = new Casting(this.fleet, this.pad);
        this.fx = createCombatFx(this.ctx);
        this.props = createProps(this.ctx);
        this.tunnel = createWarpTunnel(this.ctx);
        this.worlds = new Worlds(this.ctx, this.scene, (env) => this.post.setGrade(env.look.grade));
        this.reactions = new Reactions(this);
        this.scene.add(
            this.fleet.group,
            this.pad.group,
            this.fx.group,
            this.props.group,
            this.tunnel.group,
            ...this.reactions.lights
        );
        canvas.addEventListener('webglcontextlost', this.onLost);
    }

    // ---------------------------------------------------------------------- the device, settings

    /** Whether the browser took the drawing context away, or drawing keeps failing. The game then
     *  disposes of this stage and builds another on a fresh canvas round the same run. */
    get contextLost(): boolean {
        return this.lost;
    }

    private readonly onLost = (e: Event) => {
        // Without this the browser would never hand out another context.
        e.preventDefault();
        this.lost = true;
    };

    private report(error: unknown): void {
        if (this.lost || this.failures > 0) return;
        console.error('Frontier Assault: a frame failed', error);
    }

    setFlags({
        reducedMotion,
        reduceFlashes,
    }: Partial<Pick<StageContext, 'reducedMotion' | 'reduceFlashes'>>): void {
        if (reducedMotion !== undefined) this.ctx.reducedMotion = reducedMotion;
        if (reduceFlashes === undefined) return;
        this.ctx.reduceFlashes = reduceFlashes;
        this.post.reduceFlashes = reduceFlashes;
    }

    /** A quality picked by hand still gives way a little when frames come late. */
    private steadyGovernor(): Governor {
        return new Governor(FULL_STEP, STEADY_STEP);
    }

    /** Changes the detail at once. A new tier rebuilds the effects and the scenery on show, which
     *  takes a moment: the game offers it in the hangar and the pause. */
    setQuality(quality: QualityTier | 'auto'): void {
        if (this.lost) return;
        const auto = quality === 'auto';
        if (auto && this.auto) return;
        const measure = firstMeasure(this.device);
        this.auto = auto;
        this.governor = auto ? new Governor(measure.step) : this.steadyGovernor();
        const tier = auto ? measure.tier : quality;
        if (tier !== this.ctx.quality || tier !== this.worlds.quality) this.setTier(tier);
        this.resized = true;
    }

    private setTier(tier: QualityTier): void {
        this.ctx.quality = tier;
        this.worlds.quality = tier;
        this.post.setQuality(tier);
        this.warmTarget.dispose();
        this.warmTarget = this.makeWarmTarget();
        for (const part of [this.fx, this.props, this.tunnel]) {
            part.group.removeFromParent();
            part.dispose();
        }
        this.fx = createCombatFx(this.ctx);
        this.props = createProps(this.ctx);
        this.tunnel = createWarpTunnel(this.ctx);
        this.scene.add(this.fx.group, this.props.group, this.tunnel.group);
        this.colorPlayer(this.playerColor);
        if (this.sector !== null) this.colorSector(this.sector);
        this.worlds.rebuild(this.sector);
        void this.prepareRun();
    }

    private makeWarmTarget(): THREE.WebGLRenderTarget {
        return sceneTarget(this.renderer, sceneSamples(this.ctx.quality, this.device.phone));
    }

    /** Follows the device: the next scenery is built plainer or richer when resolution alone has
     *  not found its measure. */
    private heedGovernor(): void {
        if (!this.auto) return;
        const by = this.governor.heed();
        // A tier given up in this visit is not tried again before the next one.
        if (by < 0) this.richest = tierBy(this.worlds.quality, by, this.richest);
        this.worlds.quality = tierBy(this.worlds.quality, by, this.richest);
        writeMeasure({ tier: this.worlds.quality, step: this.governor.step });
    }

    resize(width: number, height: number): void {
        this.size.width = Math.max(1, width);
        this.size.height = Math.max(1, height);
        this.resized = true;
        this.rig.setAspect(this.size.width / this.size.height);
    }

    /** Fits the canvas and the targets to the screen and the governor. This empties the canvas, so
     *  it is only done right before a frame is drawn: the browser would show the emptiness. */
    private applySize(): void {
        if (!this.resized) return;
        this.resized = false;
        const { width, height } = this.size;
        const { quality } = this.ctx;
        const { phone } = this.device;
        const density = window.devicePixelRatio || 1;
        const sharp = phone ? density : Math.min(density, MAX_PIXEL_RATIO[quality]);
        const pixels = Math.min(MAX_PIXELS[quality], phone ? PHONE_PIXELS : Infinity);
        const budget = Math.sqrt(pixels / (width * height));
        const ratio = Math.min(sharp, budget) * SCALES[this.governor.step];
        this.renderer.setDrawingBufferSize(width, height, ratio);
        this.post.setSize(width, height, ratio);
    }

    /** Stops drawing while nobody can see it, and keeps everything. */
    suspend(on: boolean): void {
        this.suspended = on;
        this.governor.skip();
    }

    // -------------------------------------------------------------------------------- readying

    /** Compiles an object's shaders without blocking, against the scene's lights and a target like
     *  the one it will be drawn to. */
    private async warm(object: THREE.Object3D): Promise<void> {
        const bound = this.renderer.getRenderTarget();
        this.renderer.setRenderTarget(this.warmTarget);
        const compiling = this.renderer.compileAsync(object, this.rig.camera, this.scene);
        this.renderer.setRenderTarget(bound);
        await compiling.catch(() => {});
    }

    /** Draws the scene out of sight: the driver finishes a pipeline only when something is drawn
     *  with it. */
    private drawUnseen(): void {
        this.renderer.setRenderTarget(this.warmTarget);
        this.renderer.render(this.scene, this.rig.camera);
        this.renderer.setRenderTarget(null);
        this.governor.skip();
    }

    /** Readies everything a run draws besides its scenery. Ends in short blocking draws. */
    async prepareRun(): Promise<void> {
        if (this.lost || !this.worlds.env) return;
        const hulls = [hullSample(false), hullSample(true)].map((asset) => new ShipBatch(asset, 1));
        try {
            for (const hull of hulls) {
                hull.begin(0);
                hull.add(new THREE.Matrix4());
                hull.end();
                this.scene.add(hull.mesh);
                await this.warm(hull.mesh);
            }
            if (this.lost) return;
            this.drawUnseen();
            for (const name of ['fx', 'props'] as const) {
                const part = this[name];
                await part.prepare(this.scene, this.rig.camera, this.warmTarget);
                // Another quality may have replaced it meanwhile.
                if (this.lost || part !== this[name]) return;
            }
        } catch (error) {
            this.report(error);
        } finally {
            for (const hull of hulls) {
                hull.dispose();
                for (const texture of texturesOf(hull.asset.surface)) texture.dispose();
            }
            this.governor.skip();
        }
    }

    /** Waits until the camera has come to rest on the showcased ship, where a hitch shows least. */
    private async showcaseSettled(): Promise<void> {
        while (!this.lost && !this.warp && this.mode !== null && this.shown < 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 50));
        }
    }

    /** Builds a sector's scenery ahead of time, so the jump into it does not stall. The caller
     *  picks a moment when a hitch goes unseen. */
    async prepareSector(sector: number): Promise<void> {
        await this.showcaseSettled();
        // Too late to be of use: the jump builds it behind the tunnel's wall.
        if (this.lost || this.warp) return;
        this.heedGovernor();
        try {
            await this.worlds.prepare(sector, async (group, wanted) => {
                await this.warm(group);
                if (this.lost || !wanted()) return;
                this.worlds.swapIn(group, () => this.drawUnseen());
            });
        } catch (error) {
            this.report(error);
        }
        this.governor.skip();
    }

    // --------------------------------------------------------------------- the sector, the hangar

    /** Swaps the scenery to a sector's at once; the game calls it while the tunnel hides it, or on
     *  a new stage to pick a run up where it is. */
    enterSector(sector: number): void {
        if (this.lost) return;
        this.sector = sector;
        this.casting.closePad();
        this.clearRun();
        this.colorSector(sector);
        this.worlds.showSector(sector);
        this.governor.skip();
    }

    /** Shows the hangar, building it on the first call. */
    openHangar(): void {
        if (this.lost) return;
        this.warp = null;
        this.sector = null;
        this.clearRun();
        this.post.fade = 1;
        this.heedGovernor();
        this.casting.openPad();
        this.worlds.showHangar();
        this.governor.skip();
    }

    /** Leaves nothing of the last run or sector on the stage. */
    private clearRun(): void {
        this.fleet.clear();
        this.fx.clear();
        this.props.clear();
        this.post.clear();
        this.rig.reset();
        this.reactions.clear();
        this.mode = null;
        this.shown = 0;
        this.dim = 0;
    }

    private colorSector(sector: number): void {
        const { theme, accent } = sectorAt(sector);
        this.ctx.accent = accent;
        this.fx.setAccent(accent);
        this.props.setSector(theme, accent);
    }

    private colorPlayer(color: number): void {
        this.playerColor = color;
        this.fx.setPlayerColor(color);
        this.props.setPlayerColor(color);
        this.tunnel.setColor(color);
    }

    // --------------------------------------------------------------------------------- ships

    /** Puts a sector's enemy ships into the fleet, and lets go of the last sector's. Resolves once
     *  their official hulls are there; until then holograms fly. */
    async castSector(sector: number, current: () => boolean): Promise<void> {
        if (!this.lost) await this.casting.cast(sector, current);
    }

    /** Downloads and decodes a sector's enemy ships without showing them. */
    preloadCast(sector: number): void {
        if (!this.lost) this.casting.preload(sector);
    }

    /** Puts the flown ship and its wingmen into the fleet, as holograms until their official hulls
     *  are there, which it waits for. */
    async setSquad(pilot: StageShip, wings: readonly StageShip[]): Promise<void> {
        if (this.lost) return;
        this.colorPlayer(pilot.color);
        await this.casting.crew(pilot, wings);
    }

    /** Puts a ship on the hangar's pad at once, as a hologram until its official hull is there,
     *  which it waits for. */
    async showShip(ship: StageShip): Promise<void> {
        if (this.lost || !this.worlds.inHangar) return;
        this.tunnel.setColor(ship.color);
        await this.casting.show(ship);
    }

    // -------------------------------------------------------------------------------- cinematics

    /** Shows the player's ship, lit three-quarter and turning, in the half of the screen that the
     *  draft's and the debrief's panels leave free; whole again after its destruction. */
    showcase(mode: Showcase | null): void {
        this.mode = mode;
        if (mode === 'debrief') this.fleet.whole = true;
        if (mode === null) this.wash = null;
    }

    /** Docks a colour on the showcased ship, for an upgrade under the pointer; null takes it off. */
    glow(color: number | null): void {
        this.wash = color;
        if (color !== null) this.fleet.wash.setHex(color);
    }

    get warping(): boolean {
        return this.warp !== null;
    }

    /** Runs a hyperspace jump; from the hangar the ship first flies out through the bay door. */
    playWarp(options: WarpOptions): void {
        this.warp = new Warp(options, this.worlds.inHangar);
    }

    private stepWarp(realDt: number): void {
        const { warp } = this;
        if (!warp) return;
        const { opening, over } = warp.step(realDt);
        if (opening) this.post.flash(0xffffff, this.ctx.reducedMotion ? 0.08 : 0.22, 0.5);
        // What it called back may have started another jump.
        if (over && this.warp === warp) this.warp = null;
        this.governor.skip();
    }

    /** 1 down to 0 as a jump's build-up takes the camera back behind the ship. */
    private get home(): number {
        const { warp } = this;
        return warp && !warp.swappedOver ? 1 - smooth(warp.building) : 1;
    }

    /** Moves on what plays by the state: the blackout and the showcase. */
    private stepCinema(run: AssaultState | null, realDt: number): void {
        const { fleet } = this;
        const shows = run !== null && this.mode !== null;
        const seconds = shows ? SHOWCASE_IN : SHOWCASE_OUT;
        this.shown = towards(this.shown, shows ? 1 : 0, realDt / seconds);
        const enraged = run?.stage === 'boss' && run.boss?.enraged === true;
        const dark = enraged ? 1 : shows ? SHOWCASE_DIM : 0;
        const pace = dark > this.dim ? BLACKOUT_SECONDS : RELIGHT_SECONDS;
        this.dim = towards(this.dim, dark, realDt / pace);

        const { pose } = fleet;
        if (shows) {
            // It shows its flank first, then turns on.
            const flank = (FIRST_TURN * realDt) / SHOWCASE_IN;
            if (this.shown < 1) pose.yaw += flank;
            else if (!this.ctx.reducedMotion) pose.yaw += realDt * TURNTABLE;
        } else {
            // Back to its course by the shorter way.
            const course = Math.round(pose.yaw / (2 * Math.PI)) * 2 * Math.PI;
            pose.yaw += (course - pose.yaw) * Math.min(1, realDt * 5);
            if (this.shown === 0) pose.yaw -= course;
        }
        fleet.posed = smooth(this.shown);
        // The wingmen make room for the camera as it swings round the ship, then leave the picture.
        const swung = smooth((this.reactions.sinceBlast - 0.4) / 0.9);
        fleet.apart = Math.max(9 * swung, 34 * smooth(this.shown)) * this.home;
        const washed = this.wash !== null && shows ? 1 : 0;
        fleet.washPower += (washed - fleet.washPower) * Math.min(1, realDt * 8);
    }

    // ---------------------------------------------------------------------------------- draw

    handle(e: AssaultEvent, state: AssaultState): void {
        if (this.lost) return;
        try {
            this.reactions.handle(e, state);
        } catch (error) {
            this.report(error);
        }
    }

    /** The pointer's ray through the camera, for the simulation. The camera's shake never moves
     *  it. */
    aim(nx: number, ny: number): { eye: Vec3; aim: Vec3 } {
        return this.rig.aim(nx, ny);
    }

    /** Where a world position lies on the canvas in CSS pixels, or null when it is not in view. */
    project(at: Vec3): { x: number; y: number } | null {
        const p = this.rig.project(at);
        if (!p) return null;
        const { width, height } = this.size;
        return { x: (p.x * 0.5 + 0.5) * width, y: (0.5 - p.y * 0.5) * height };
    }

    /** Draws one frame. It never throws: a stage that keeps failing turns `contextLost`. */
    draw(input: DrawInput): void {
        if (this.lost || this.suspended) return;
        try {
            this.drawFrame(input);
            this.failures = 0;
        } catch (error) {
            this.report(error);
            if (++this.failures >= MOST_FAILURES) this.lost = true;
        }
    }

    private drawFrame({ state, realDt, dt, beat, nx, ny, heartbeat }: DrawInput): void {
        const { rig, fleet, worlds, reactions } = this;
        const calm = this.ctx.reducedMotion;
        this.applySize();
        this.renderer.info.reset();
        this.casting.tick(this.renderer);
        this.stepWarp(realDt);
        const { warp } = this;
        const depth = warp?.depth ?? 0;
        const run = worlds.inHangar ? null : state;
        reactions.step(run, dt, realDt);
        this.stepCinema(run, realDt);
        // The ship opens its engines as it flies past after a boss's blast.
        const sinceBlast = calm ? -1 : reactions.sinceBlast;
        const dash = smooth((sinceBlast - 1.5) / 0.6) * (1 - smooth(this.shown));
        // A dead ship's scenery still drifts behind the debrief.
        const cruise = Math.max(state?.speed ?? 0, this.shown > 0 ? CRUISE_SPEED * 0.2 : 0);
        const speed = cruise * (1 + depth * 11 + dash * 1.2);
        const jump = warp ? realDt : dt;
        this.time += dt;
        this.distance += speed * jump;

        const launch = warp && worlds.inHangar ? warp.launch : 0;
        const pose = launch > 0 ? hangarLaunchPose(launch, rig.camera.aspect) : null;
        this.moveCamera(run, realDt, depth, sinceBlast, pose);
        if (run) rig.aim(nx, ny);

        const frame: Frame = {
            time: this.time,
            dt: jump,
            beat,
            speed,
            distance: this.distance,
            camera: rig.camera,
            playerX: run?.player.x ?? 0,
            playerY: run?.player.y ?? 0,
            reducedMotion: calm,
            dim: this.dim,
        };
        if (worlds.env) {
            if (worlds.inHangar) hangarLaunch(worlds.env, launch);
            worlds.env.update(frame);
        }
        worlds.dim(this.dim);
        this.tunnel.update(frame, depth);
        this.pad.update({ time: this.time, realDt, calm }, pose, smooth(launch / 0.25));
        fleet.boost = Math.max(dash, fleet.boost - realDt * 1.8);
        fleet.update(run, frame, depth, realDt);
        // The showcase leaves out what the fight, which stands still behind it, left in the air.
        this.fx.group.visible = run !== null && this.shown < 0.5;
        this.props.group.visible = run !== null && !warp && this.shown === 0 && !this.mode;
        if (run) {
            this.fx.update(run, frame);
            this.props.update(run, frame, rig.aimPoint);
        }
        this.setPicture(run, realDt, beat, depth, heartbeat);
        this.post.render(dt, realDt);
        if (this.governor.frame(realDt)) this.resized = true;
    }

    private moveCamera(
        run: AssaultState | null,
        realDt: number,
        depth: number,
        sinceBlast: number,
        launch: HangarLaunchPose | null
    ): void {
        const { rig, fleet, warp } = this;
        const calm = this.ctx.reducedMotion;
        if (!run) {
            rig.inHangar(this.time, realDt, calm, launch, depth);
            return;
        }
        rig.inRun({
            state: run,
            realDt,
            depth,
            building: warp && !warp.swappedOver ? warp.building : 0,
            calm,
            offset: fleet.pose,
            size: fleet.heroSize,
            showcase: this.shown,
            sinceBlast,
        });
    }

    /** Sets the lens and the light of the picture for this frame. */
    private setPicture(
        run: AssaultState | null,
        realDt: number,
        beat: number,
        depth: number,
        heartbeat = Math.exp(-3 * ((this.time * 1.1) % 1))
    ): void {
        const { post, rig, reactions } = this;
        const { damage, pulse } = reactions;
        const calm = this.ctx.reducedMotion;
        const fighting = run && run.stage !== 'dead' && run.stage !== 'cleared';
        const hull = fighting ? run.player.hull / run.player.maxHull : 1;
        const low = Math.max(0, 1 - hull / LOW_HULL);
        const alarm = low > 0 ? (0.16 + 0.3 * low) * (0.45 + 0.55 * heartbeat) : 0;
        post.damage = Math.max(damage, alarm);
        post.damageColor.copy(alarm > damage ? HULL_ALARM : reactions.tint);
        // A run can end or reach its draft with the field still up.
        const stasis = run && !this.mode && abilityActive(run, 'stasis') ? 1 : 0;
        post.stasis += (stasis - post.stasis) * Math.min(1, realDt * 5);
        const bend = 0.008 + damage * 0.05 + depth * 0.05 + rig.shaking * 0.02 + pulse * 0.035;
        post.aberration = calm ? 0 : bend;
        post.radialBlur = calm ? 0 : depth * 0.32 + rig.pushed ** 2 * 0.1;
        post.bloomBoost = beat * 0.06 + depth * 0.25 + pulse * 0.12;
        post.exposureBoost = pulse * 0.1;
        post.fade = Math.max(0, post.fade - realDt * 1.6);
    }

    /** Frame statistics for the development build. */
    get info() {
        const { render, memory } = this.renderer.info;
        return {
            calls: render.calls,
            triangles: render.triangles,
            geometries: memory.geometries,
            textures: memory.textures,
            tier: this.worlds.quality,
            scale: SCALES[this.governor.step],
        };
    }

    dispose(): void {
        this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
        if (this.auto && !this.lost) {
            writeMeasure({ tier: this.worlds.quality, step: this.governor.step });
        }
        this.lost = true;
        this.warp = null;
        for (const part of [this.casting, this.pad, this.fleet, this.fx, this.props]) {
            part.dispose();
        }
        for (const part of [this.tunnel, this.worlds, this.reactions, this.post]) part.dispose();
        this.warmTarget.dispose();
        this.renderer.dispose();
    }
}
