import * as THREE from 'three';
import type { SectorTheme } from '../../../../../utils/arcade/assault/sectors';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame, StageContext } from '../contracts';
import { createDrones } from './propsDrones';
import { createFork } from './propsFork';
import { Halos } from './propsHalos';
import { createNodes } from './propsNodes';
import { createReticle } from './propsReticle';
import { createRings } from './propsRings';
import { createRocks } from './propsRocks';
import { createSeekers } from './propsSeekers';
import type { PropKit, PropPart, PropUniforms } from './propsShared';
import { createSpars } from './propsSpars';
import { Trails } from './propsTrails';
import { warmUp } from './warm';

export interface Props {
    group: THREE.Group;
    setSector(theme: SectorTheme, accent: number): void;
    /** The player's faction, worn by the point of the crosshair. */
    setPlayerColor(color: number): void;
    /** Readies every prop's shaders while a hitch goes unseen; see `warmUp`. */
    prepare(
        scene: THREE.Scene,
        camera: THREE.Camera,
        target?: THREE.WebGLRenderTarget
    ): Promise<void>;
    /** Every frame after the simulation stepped. `aimPoint` is where the pointer ray meets
     *  z = -AIM_DEPTH. */
    update(state: AssaultState, frame: Frame, aimPoint: THREE.Vector3): void;
    /** Ripples the boss's shield where a shot glanced off it; call it for every 'deflect'. */
    onDeflect(x: number, y: number, z: number): void;
    clear(): void;
    dispose(): void;
}

/** Everything solid in the play lane that is not an official ship model, and the targeting. */
export function createProps(ctx: StageContext): Props {
    const uniforms: PropUniforms = {
        uTime: { value: 0 },
        uBeat: { value: 0 },
        uAccent: { value: new THREE.Color(ctx.accent) },
        uPixel: { value: 0.0013 },
    };
    const low = ctx.quality === 'low';
    const halos = new Halos(uniforms);
    const trails = new Trails(uniforms, low);
    const kit: PropKit = { ctx, uniforms, halos, trails, low };
    const nodes = createNodes(kit);
    const reticle = createReticle(kit);
    const parts: PropPart[] = [
        createDrones(kit),
        createSeekers(kit),
        nodes,
        createRocks(kit),
        createSpars(kit),
        createRings(kit),
        createFork(kit),
        reticle,
    ];
    const group = new THREE.Group();
    group.name = 'props';
    for (const part of parts) group.add(part.group);
    // The reticle's draw order puts it over everything else in the scene.
    group.add(trails.mesh, halos.mesh);
    const size = new THREE.Vector2();
    return {
        group,
        setSector(theme, accent) {
            uniforms.uAccent.value.setHex(accent);
            for (const part of parts) part.setSector?.(theme);
        },
        setPlayerColor: (color) => reticle.setPlayerColor(color),
        prepare: (scene, camera, target) => warmUp(ctx, group, scene, camera, target),
        update(state, frame, aimPoint) {
            uniforms.uTime.value = frame.time;
            uniforms.uBeat.value = frame.reducedMotion || ctx.reduceFlashes ? 0 : frame.beat;
            ctx.renderer.getDrawingBufferSize(size);
            uniforms.uPixel.value =
                2 / (frame.camera.projectionMatrix.elements[5] * Math.max(1, size.y));
            halos.begin();
            trails.begin();
            for (const part of parts) part.update(state, frame, aimPoint);
            trails.end(frame.dt);
            halos.end();
        },
        onDeflect: (x, y, z) => nodes.onDeflect(x, y, z),
        clear() {
            for (const part of parts) part.clear();
            trails.clear();
            halos.begin();
            halos.end();
        },
        dispose() {
            for (const part of parts) part.dispose();
            trails.dispose();
            halos.dispose();
            group.clear();
        },
    };
}
