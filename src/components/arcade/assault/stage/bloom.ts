import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { hdrFormat } from './hdr';

/** Light brighter than this share of white blooms. */
const THRESHOLD = 0.92;
const RADIUS = 0.62;
/** Side of the square with as many pixels as the sharpest blur has, at most. So the glow covers
 *  the same share of the picture at every resolution above it, and costs the same. */
const SIDE = 600;

const ACROSS = new THREE.Vector2(1, 0);
const DOWN = new THREE.Vector2(0, 1);

/** Keeps what is bright, averaged over the scene's pixels that share one of the bloom's. */
const BRIGHT_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float luminosityThreshold, smoothWidth;
uniform vec2 uTap;
varying vec2 vUv;
// One undefined or negative pixel would spread through the blur over the whole picture.
vec3 take(vec2 off) {
    vec3 c = texture2D(tDiffuse, vUv + off).rgb;
    return dot(c, vec3(1.)) < 1e5 && min(c.r, min(c.g, c.b)) >= 0. ? c : vec3(0.);
}
void main() {
    vec3 c = (take(uTap) + take(-uTap) + take(vec2(uTap.x, -uTap.y)) + take(vec2(-uTap.x, uTap.y))) * .25;
    float luma = dot(c, vec3(.2126, .7152, .0722));
    gl_FragColor = vec4(c * smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, luma), 1.);
}`;

/**
 * three's bloom, kept in a texture of its own for the last pass to add, instead of blended back
 * into the multisampled scene, which would then have to be resolved a second time.
 */
export class Bloom extends UnrealBloomPass {
    private readonly quad = new FullScreenQuad();

    constructor(renderer: THREE.WebGLRenderer) {
        super(new THREE.Vector2(2, 2), 0.5, RADIUS, THRESHOLD);
        const { type, format } = hdrFormat(renderer);
        for (const { texture } of [
            this.renderTargetBright,
            ...this.renderTargetsHorizontal,
            ...this.renderTargetsVertical,
        ]) {
            texture.type = type;
            texture.format = format;
        }
        const { materialHighPassFilter: bright } = this;
        bright.fragmentShader = BRIGHT_FRAGMENT;
        bright.uniforms.uTap = { value: new THREE.Vector2() };
    }

    /** Where `gather` leaves its result. */
    get texture(): THREE.Texture {
        return this.renderTargetsHorizontal[0].texture;
    }

    /** Fits the bloom to a scene of this many pixels; `detail` 1 is its full resolution. */
    fit(width: number, height: number, detail: number): void {
        const k = Math.min(1, (2 * SIDE) / Math.sqrt(width * height)) * detail;
        this.setSize(Math.max(64, width * k), Math.max(64, height * k));
        const { width: w, height: h } = this.renderTargetBright;
        // A bilinear read covers two of the scene's pixels; four cover the rest of a larger step.
        const tap = this.materialHighPassFilter.uniforms.uTap.value as THREE.Vector2;
        tap.set(Math.max(0, 0.5 / w - 1 / width), Math.max(0, 0.5 / h - 1 / height));
    }

    /** Reads the scene and leaves its bloom in `texture`. */
    gather(renderer: THREE.WebGLRenderer, scene: THREE.Texture): void {
        const { quad } = this;
        const { autoClear } = renderer;
        renderer.autoClear = false;
        const draw = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => {
            quad.material = material;
            renderer.setRenderTarget(to);
            quad.render(renderer);
        };
        const { uniforms: bright } = this.materialHighPassFilter;
        bright.tDiffuse.value = scene;
        bright.luminosityThreshold.value = this.threshold;
        draw(this.materialHighPassFilter, this.renderTargetBright);
        let from = this.renderTargetBright;
        this.separableBlurMaterials.forEach((blur, i) => {
            const across = this.renderTargetsHorizontal[i];
            const down = this.renderTargetsVertical[i];
            blur.uniforms.colorTexture.value = from.texture;
            blur.uniforms.direction.value = ACROSS;
            draw(blur, across);
            blur.uniforms.colorTexture.value = across.texture;
            blur.uniforms.direction.value = DOWN;
            draw(blur, down);
            from = down;
        });
        const { uniforms: mix } = this.compositeMaterial;
        mix.bloomStrength.value = this.strength;
        mix.bloomRadius.value = this.radius;
        draw(this.compositeMaterial, this.renderTargetsHorizontal[0]);
        renderer.autoClear = autoClear;
    }

    dispose(): void {
        super.dispose();
        this.materialHighPassFilter.dispose();
        this.quad.dispose();
    }
}
