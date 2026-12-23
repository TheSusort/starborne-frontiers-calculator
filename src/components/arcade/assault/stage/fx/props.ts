import * as THREE from 'three';
import type { SectorTheme } from '../../../../../utils/arcade/assault/sectors';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame, StageContext } from '../contracts';
import { createDrones } from './propsDrones';
import { Halos } from './propsHalos';
import { createNodes } from './propsNodes';
import { createReticle } from './propsReticle';
import { createRings } from './propsRings';
import { createRocks } from './propsRocks';
import { createSeekers } from './propsSeekers';
import type { PropKit, PropPart, PropUniforms } from './propsShared';
import { createSpars } from './propsSpars';
import { Trails } from './propsTrails';

export interface Props {
    group: THREE.Group;
    setSector(theme: SectorTheme, accent: number): void;
    setPlayerColor(color: number): void;
    /** Builds every prop's shaders and pipelines, so none stalls the frame it first appears in.
     *  `scene` must hold this group and its lights, fog and environment. It ends with a short
     *  blocking draw: call it while a hitch goes unseen. */
    prepare(scene: THREE.Scene, camera: THREE.Camera): Promise<void>;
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
        uPlayer: { value: new THREE.Color(0x4dd8ff) },
        uPixel: { value: 0.0013 },
    };
    const low = ctx.quality === 'low';
    const halos = new Halos(uniforms);
    const trails = new Trails(uniforms, low);
    const kit: PropKit = { uniforms, halos, trails, low };
    const nodes = createNodes(kit);
    const parts: PropPart[] = [
        createDrones(kit),
        createSeekers(kit),
        nodes,
        createRocks(kit),
        createSpars(kit),
        createRings(kit),
        createReticle(kit, ctx.renderer),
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
        setPlayerColor(color) {
            uniforms.uPlayer.value.setHex(color);
        },
        async prepare(scene, camera) {
            const { renderer, quality } = ctx;
            // Programs and GPU pipelines depend on the target they draw to: this one is of the
            // same make as the post chain's.
            const target = new THREE.WebGLRenderTarget(1, 1, {
                type: THREE.HalfFloatType,
                samples: quality === 'low' ? 0 : 4,
            });
            const bound = renderer.getRenderTarget();
            renderer.setRenderTarget(target);
            const compiling = renderer.compileAsync(group, camera, scene);
            renderer.setRenderTarget(bound);
            await compiling;
            // The driver finishes a pipeline only when something is drawn with it, so one instance
            // of everything goes through.
            const shown = group.visible;
            const before: (() => void)[] = [];
            group.visible = true;
            group.traverse((o) => {
                if (!(o instanceof THREE.Mesh)) return;
                const mesh = o as THREE.Mesh | THREE.InstancedMesh;
                const { visible, geometry } = mesh;
                mesh.visible = true;
                if (mesh instanceof THREE.InstancedMesh) {
                    const { count } = mesh;
                    mesh.count = 1;
                    before.push(() => {
                        mesh.count = count;
                        mesh.visible = visible;
                    });
                } else if (geometry instanceof THREE.InstancedBufferGeometry) {
                    const { instanceCount } = geometry;
                    geometry.instanceCount = 1;
                    before.push(() => {
                        geometry.instanceCount = instanceCount;
                        mesh.visible = visible;
                    });
                } else {
                    before.push(() => void (mesh.visible = visible));
                }
            });
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
            renderer.setRenderTarget(bound);
            for (const restore of before) restore();
            group.visible = shown;
            target.dispose();
        },
        update(state, frame, aimPoint) {
            uniforms.uTime.value = frame.time;
            uniforms.uBeat.value = frame.reducedMotion ? 0 : frame.beat;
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
