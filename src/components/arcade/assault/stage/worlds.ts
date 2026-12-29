import * as THREE from 'three';
import { sectorAt, type SectorTheme } from '../../../../utils/arcade/assault/sectors';
import { Backdrop } from './backdrop';
import type { Environment, EnvironmentFactory, QualityTier, StageContext } from './contracts';
import { armadaGraveyard } from './environments/armadaGraveyard';
import { crimsonStorm } from './environments/crimsonStorm';
import { eventHorizon } from './environments/eventHorizon';
import { hangar } from './environments/hangar';
import { neonFrontier } from './environments/neonFrontier';
import { shatteredBelt } from './environments/shatteredBelt';

const FACTORIES: Record<SectorTheme, EnvironmentFactory> = {
    neon: neonFrontier,
    belt: shatteredBelt,
    graveyard: armadaGraveyard,
    horizon: eventHorizon,
    storm: crimsonStorm,
};
const HANGAR = 'hangar';
const HANGAR_ACCENT = 0x4fd8ff;
/** Side of the cube the image-based light is made from. It only lights hulls, so more shows
 *  nowhere. */
const LIGHT_SIZE = 256;
/** Share of the scenery's light that goes out at `Frame.dim` 1. Environments darken their own
 *  surfaces along the same line, so that the two meet at the horizon. */
const DIMMED = 0.8;
const RIM_DIMMED = 0.45;

interface World {
    id: string;
    env: Environment;
    light: THREE.WebGLRenderTarget;
}

/** Builds the sceneries, keeps the one on show and at most one more ready, and lights the scene
 *  by them. */
export class Worlds {
    private shown: World | null = null;
    private ready: World | null = null;
    private readonly pmrem: THREE.PMREMGenerator;
    private readonly skyOnly = new THREE.Scene();
    private readonly backdrop = new Backdrop();
    private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
    private readonly rim = new THREE.DirectionalLight(0xffffff, 1);
    private readonly fog = new THREE.FogExp2(0x000000, 0.002);
    /** Detail of what is built from now on. */
    quality: QualityTier;

    constructor(
        private readonly ctx: StageContext,
        private readonly scene: THREE.Scene,
        private readonly onLook: (env: Environment) => void
    ) {
        this.quality = ctx.quality;
        this.pmrem = new THREE.PMREMGenerator(ctx.renderer);
        scene.fog = this.fog;
        scene.add(this.sun, this.sun.target, this.rim, this.rim.target, this.backdrop.mesh);
    }

    get env(): Environment | null {
        return this.shown?.env ?? null;
    }

    get inHangar(): boolean {
        return this.shown?.id === HANGAR;
    }

    private id(sector: number): string {
        return `${sectorAt(sector).theme}:${this.quality}`;
    }

    private build(id: string, factory: EnvironmentFactory, accent: number): World {
        // It inherits, so a flag that changes later reaches scenery already built.
        const ctx = Object.create(this.ctx) as StageContext;
        Object.assign(ctx, { accent, quality: this.quality });
        const env = factory(ctx);
        this.skyOnly.background = env.sky;
        const light = this.pmrem.fromScene(this.skyOnly, 0, 0.1, 100, { size: LIGHT_SIZE });
        this.skyOnly.background = null;
        return { id, env, light };
    }

    private free(world: World | null): void {
        if (!world) return;
        world.env.group.removeFromParent();
        world.env.dispose();
        world.light.dispose();
    }

    private raise(next: World): void {
        if (this.ready === next) this.ready = null;
        if (this.shown !== next) this.free(this.shown);
        this.shown = next;
        const { env, light } = next;
        const { look } = env;
        this.scene.add(env.group);
        this.backdrop.show(env.sky);
        this.scene.environment = light.texture;
        this.fog.color.set(look.fogColor);
        this.fog.density = look.fogDensity;
        this.sun.color.set(look.sunColor);
        this.sun.position.fromArray([...look.sunDirection]).multiplyScalar(60);
        this.rim.color.set(look.rimColor);
        this.rim.intensity = look.rimIntensity;
        this.rim.position.set(-22, -14, -34);
        this.dim(0);
        this.onLook(env);
    }

    /** Lowers the sky, the sun and the image-based light; `amount` is `Frame.dim`. */
    dim(amount: number): void {
        if (!this.shown) return;
        const { look } = this.shown.env;
        const light = 1 - DIMMED * amount;
        this.backdrop.light = light;
        this.scene.environmentIntensity = look.skyLight * light;
        this.sun.intensity = look.sunIntensity * light;
        // What is left separates the hulls from the dark.
        this.rim.intensity = look.rimIntensity * (1 - RIM_DIMMED * amount);
        this.fog.color.set(look.fogColor).multiplyScalar(light);
    }

    showHangar(): void {
        if (this.inHangar) return;
        this.raise(this.build(HANGAR, hangar, HANGAR_ACCENT));
    }

    /** Shows a sector at once, building it if `prepare` has not. */
    showSector(sector: number): void {
        const id = this.id(sector);
        if (this.shown?.id === id) return;
        if (this.ready?.id === id) {
            this.raise(this.ready);
            return;
        }
        const { theme, accent } = sectorAt(sector);
        this.raise(this.build(id, FACTORIES[theme], accent));
    }

    /** Builds a sector ahead of time. `warm` readies its shaders; it is given the scenery and
     *  whether that is still wanted. */
    async prepare(
        sector: number,
        warm: (group: THREE.Group, wanted: () => boolean) => Promise<void>
    ): Promise<void> {
        const id = this.id(sector);
        if (this.shown?.id === id || this.ready?.id === id) return;
        const { theme, accent } = sectorAt(sector);
        this.free(this.ready);
        this.ready = null;
        const next = this.build(id, FACTORIES[theme], accent);
        this.ready = next;
        await warm(next.env.group, () => this.ready === next);
    }

    /** Draws once with a scenery that is not on show in place of the one that is. */
    swapIn(group: THREE.Group, draw: () => void): void {
        const shown = this.shown?.env.group;
        if (shown) shown.visible = false;
        this.scene.add(group);
        draw();
        group.removeFromParent();
        if (shown) shown.visible = true;
    }

    /** Builds what is on show again, after `quality` has changed. */
    rebuild(sector: number | null): void {
        this.free(this.ready);
        this.ready = null;
        const old = this.shown;
        if (!old) return;
        this.shown = null;
        this.free(old);
        if (old.id === HANGAR) this.showHangar();
        else if (sector !== null) this.showSector(sector);
    }

    dispose(): void {
        this.free(this.shown);
        this.free(this.ready);
        this.shown = null;
        this.ready = null;
        this.pmrem.dispose();
        this.backdrop.dispose();
    }
}
