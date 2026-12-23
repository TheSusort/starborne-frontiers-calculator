import * as THREE from 'three';
import type { PropUniforms } from './propsShared';

const CAPACITY = 512;

/** Soft points of light on top of the props: they keep a few pixels at any distance. */
export class Halos {
    readonly mesh: THREE.Mesh;
    private readonly geometry = new THREE.InstancedBufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    private readonly place = new Float32Array(CAPACITY * 4);
    private readonly light = new Float32Array(CAPACITY * 3);
    private readonly placeAttribute = new THREE.InstancedBufferAttribute(this.place, 4);
    private readonly lightAttribute = new THREE.InstancedBufferAttribute(this.light, 3);
    private count = 0;

    constructor(uniforms: PropUniforms) {
        const quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
        this.geometry.setAttribute('position', new THREE.BufferAttribute(quad, 3));
        this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
        this.placeAttribute.setUsage(THREE.DynamicDrawUsage);
        this.lightAttribute.setUsage(THREE.DynamicDrawUsage);
        this.geometry.setAttribute('aPlace', this.placeAttribute);
        this.geometry.setAttribute('aLight', this.lightAttribute);
        this.material = new THREE.ShaderMaterial({
            uniforms: { uPixel: uniforms.uPixel },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                uniform float uPixel;
                attribute vec4 aPlace; attribute vec3 aLight;
                centroid varying vec2 vP; flat varying vec3 vLight;
                void main() {
                    vec4 mv = viewMatrix * vec4(aPlace.xyz, 1.);
                    float least = -mv.z * uPixel * 3.8;
                    float size = max(aPlace.w, least);
                    vP = position.xy;
                    // Pulled towards the eye, so the prop it sits in does not cut it in half.
                    mv.xyz *= 1. - min(.5, aPlace.w * .6 / max(1., -mv.z));
                    mv.xy += position.xy * size;
                    // Up close the prop itself carries the light.
                    float drawn = size / max(.5, -mv.z * uPixel);
                    vLight = aLight * smoothstep(1., 7., -mv.z) * clamp(42. / drawn, .12, 1.);
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: /* glsl */ `
                centroid varying vec2 vP; flat varying vec3 vLight;
                void main() {
                    float d = dot(vP, vP);
                    if (d > 1.) discard;
                    float f = 1. - d;
                    gl_FragColor = vec4(vLight * (f * f * f * .35 + exp(-d * 22.)), 1.);
                }`,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 20;
    }

    begin(): void {
        this.count = 0;
    }

    add(
        x: number,
        y: number,
        z: number,
        size: number,
        color: THREE.Color,
        intensity: number
    ): void {
        if (this.count >= CAPACITY || intensity <= 0.003) return;
        const o = this.count * 4;
        this.place[o] = x;
        this.place[o + 1] = y;
        this.place[o + 2] = z;
        this.place[o + 3] = size;
        const l = this.count * 3;
        this.light[l] = color.r * intensity;
        this.light[l + 1] = color.g * intensity;
        this.light[l + 2] = color.b * intensity;
        this.count++;
    }

    end(): void {
        this.geometry.instanceCount = this.count;
        this.mesh.visible = this.count > 0;
        this.placeAttribute.needsUpdate = true;
        this.lightAttribute.needsUpdate = true;
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}
