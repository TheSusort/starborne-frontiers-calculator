import * as THREE from 'three';
import type { StageContext } from '../contracts';
import { NOISE_GLSL } from '../glsl';

export interface BakedTile {
    texture: THREE.Texture;
    dispose(): void;
}

/**
 * Renders a 2D pattern once into a mipmapped texture that repeats on both axes, so a material
 * can use rich noise for the price of a lookup. `glsl` must define `vec4 tile(vec2 uv)` with
 * values in 0..1 and may call everything in `NOISE_GLSL`; it is seamless only where `tile` is.
 */
export function bakeTile(
    ctx: StageContext,
    width: number,
    height: number,
    glsl: string
): BakedTile {
    const { renderer } = ctx;
    const target = new THREE.WebGLRenderTarget(width, height, {
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        depthBuffer: false,
        anisotropy: ctx.quality === 'low' ? 2 : 8,
    });
    const material = new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.NoBlending,
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
        fragmentShader: /* glsl */ `
            varying vec2 vUv;
            ${NOISE_GLSL}
            ${glsl}
            void main() { gl_FragColor = clamp(tile(vUv), 0., 1.); }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(quad, new THREE.Camera());
    renderer.setRenderTarget(previous);
    quad.geometry.dispose();
    material.dispose();
    return { texture: target.texture, dispose: () => target.dispose() };
}
