import * as THREE from 'three';
import type { StageContext } from '../contracts';
import { sceneSamples, sceneTarget } from '../hdr';

/**
 * Builds the shaders and pipelines of everything in `group`, shown or not, so that none stalls the
 * frame it first appears in. `scene` must hold the group and its lights, fog and environment. It
 * ends with a short blocking draw. Programs and pipelines belong to the kind of target they draw
 * to: `target` is one of the kind the scene is drawn to, by default a desktop's.
 */
export async function warmUp(
    { renderer, quality }: StageContext,
    group: THREE.Object3D,
    scene: THREE.Scene,
    camera: THREE.Camera,
    target?: THREE.WebGLRenderTarget
): Promise<void> {
    const goal = target ?? sceneTarget(renderer, sceneSamples(quality, false));
    const bound = renderer.getRenderTarget();
    renderer.setRenderTarget(goal);
    const compiling = renderer.compileAsync(group, camera, scene);
    renderer.setRenderTarget(bound);
    await compiling;
    // The driver finishes a pipeline only when something is drawn with it, so one instance of
    // everything goes through.
    const shown = group.visible;
    const restore: (() => void)[] = [];
    group.visible = true;
    group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mesh = o as THREE.Mesh | THREE.InstancedMesh;
        const { visible, geometry } = mesh;
        mesh.visible = true;
        if (mesh instanceof THREE.InstancedMesh) {
            const { count } = mesh;
            mesh.count = 1;
            restore.push(() => void (mesh.count = count));
        } else if (geometry instanceof THREE.InstancedBufferGeometry) {
            const { instanceCount } = geometry;
            geometry.instanceCount = 1;
            restore.push(() => void (geometry.instanceCount = instanceCount));
        }
        restore.push(() => void (mesh.visible = visible));
    });
    renderer.setRenderTarget(goal);
    renderer.render(scene, camera);
    renderer.setRenderTarget(bound);
    for (const undo of restore) undo();
    group.visible = shown;
    if (!target) goal.dispose();
}
