import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';
import type { StageContext } from './contracts';
import { hdrFormat } from './hdr';

const CUBE_SIZE = { low: 512, medium: 1024, high: 1536 } as const;

export interface BakedSky {
    texture: THREE.CubeTexture;
    dispose(): void;
}

/**
 * Renders a sky once into an HDR cube map, so its shader can be as costly as it likes. `glsl`
 * must define `vec3 sky(vec3 dir)`: linear HDR colour for a unit world direction (the ship flies
 * towards -z). It can call everything in `NOISE_GLSL` and declares its own `uniforms`.
 */
export function bakeSky(
    ctx: StageContext,
    glsl: string,
    uniforms: Record<string, THREE.IUniform> = {}
): BakedSky {
    const target = new THREE.WebGLCubeRenderTarget(CUBE_SIZE[ctx.quality], {
        ...hdrFormat(ctx.renderer),
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
    });
    const material = new THREE.ShaderMaterial({
        uniforms,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        vertexShader: /* glsl */ `
            varying vec3 vDir;
            void main() {
                vDir = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vDir;
            ${NOISE_GLSL}
            ${glsl}
            void main() {
                gl_FragColor = vec4(max(sky(normalize(vDir)), 0.), 1.);
            }`,
    });
    const scene = new THREE.Scene();
    const box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), material);
    scene.add(box);
    const camera = new THREE.CubeCamera(0.1, 100, target);
    camera.update(ctx.renderer, scene);
    box.geometry.dispose();
    material.dispose();
    return { texture: target.texture, dispose: () => target.dispose() };
}
