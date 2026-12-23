import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl';
import type { ShipAsset } from './shipAssets';

/** One drawn ship's condition. */
export interface ShipCondition {
    /** 0..1 white-hot from a hit. */
    flash: number;
    /** 0 absent, 1 fully there: it materialises from nose to tail. */
    presence: number;
    /** 0..1 damage: chunk borders glow and spread. */
    heat: number;
    /** 0 whole, up to 1 blown apart and gone. */
    broken: number;
}

const WHOLE: ShipCondition = { flash: 0, presence: 1, heat: 0, broken: 0 };

export interface HullGlow {
    /** Light along the hull's outline, against the backdrop. */
    rim: THREE.Color;
    rimPower: number;
    /** The colour a ship materialises in. */
    accent: THREE.Color;
}

const VERTEX_HEAD = /* glsl */ `
    attribute vec3 aChunk;
    attribute vec4 aSpin;
    attribute float aSeam;
    attribute vec4 aFx;
    attribute float aSeed;
    varying vec4 vFx;
    varying float vSeam;
    varying vec3 vHull;
    vec3 turnAbout(vec3 v, vec3 axis, float a) {
        float c = cos(a), s = sin(a);
        return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1. - c);
    }`;

const FRAGMENT_HEAD = /* glsl */ `
    uniform vec3 uRim;
    uniform float uRimPower;
    uniform vec3 uAccent;
    uniform float uTime;
    varying vec4 vFx;
    varying float vSeam;
    varying vec3 vHull;
    ${NOISE_GLSL}`;

function hullMaterial(asset: ShipAsset, uniforms: Record<string, THREE.IUniform>) {
    const material = new THREE.MeshStandardMaterial({ ...asset.surface, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
            .replace(
                '#include <beginnormal_vertex>',
                /* glsl */ `#include <beginnormal_vertex>
                float broken = aFx.w;
                vec3 tumble = normalize(aSpin.xyz + vec3(sin(aSeed), cos(aSeed * 1.7), .2));
                float tumbled = broken * aSpin.w * 1.3;
                if (broken > 0.) objectNormal = turnAbout(objectNormal, tumble, tumbled);`
            )
            .replace(
                '#include <begin_vertex>',
                /* glsl */ `#include <begin_vertex>
                vFx = aFx;
                vSeam = aSeam;
                vHull = position;
                if (broken > 0.) {
                    float out1 = 1. - pow(1. - broken, 2.4);
                    vec3 away = normalize(aChunk + vec3(.001, .12, 0.)) * (.55 + .16 * aSpin.w);
                    float size = 1. - smoothstep(.45, 1., broken);
                    transformed = aChunk + turnAbout(position - aChunk, tumble, tumbled) * size;
                    transformed += away * out1 * 1.5;
                }`
            );
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
            .replace(
                '#include <clipping_planes_fragment>',
                /* glsl */ `#include <clipping_planes_fragment>
                float reach = mix(1.15, -1.15, vFx.y) + (vnoise(vHull * 14.) - .5) * .16;
                float fresh = vHull.z - reach;
                if (vFx.y < 1. && fresh < 0.) discard;`
            )
            .replace(
                '#include <emissivemap_fragment>',
                /* glsl */ `#include <emissivemap_fragment>
                {
                    vec3 toEye = normalize(vViewPosition);
                    // Clamped: a hair above 1 would make pow() return NaN, which bloom spreads.
                    float facing = clamp(abs(dot(normal, toEye)), 0., 1.);
                    totalEmissiveRadiance += uRim * uRimPower * pow(1. - facing, 3.);
                    if (vFx.y < 1.) totalEmissiveRadiance += uAccent * 6. * (1. - smoothstep(0., .16, fresh));
                    float burn = vnoise(vHull * 7. + vec3(0., 0., uTime * .7));
                    float vein = vnoise(vHull * 19. + 3.);
                    // Damage opens the chunk borders first, then eats into the plates.
                    float cracks = smoothstep(1.05 - vFx.z * .5, 1.12, vSeam * (.55 + .6 * vein) + burn * .3 * vFx.z);
                    float cooling = 1. - smoothstep(.05, .7, vFx.w);
                    vec3 ember = mix(vec3(.9, .07, .01), vec3(2.6, .85, .2), burn * burn);
                    totalEmissiveRadiance += ember * cracks * step(.01, vFx.z) * max(cooling, .12) * 1.3;
                    if (vFx.w > 0.) {
                        // Torn open: the inside of every chunk is molten.
                        float inner = gl_FrontFacing ? 0. : 1.;
                        totalEmissiveRadiance += ember * cooling * (inner * 1.1 + pow(vSeam, 3.) * 1.4);
                    }
                    totalEmissiveRadiance += vec3(1., .93, .85) * vFx.x * 1.6;
                }`
            );
    };
    // Every hull shares one program per set of texture maps.
    material.customProgramCacheKey = () => 'assault-hull';
    return material;
}

/** Draws up to `capacity` copies of one ship in one call. Refill it every frame: `begin`, `add`
 *  for each ship, `end`. */
export class ShipBatch {
    readonly mesh: THREE.InstancedMesh;
    readonly glow: HullGlow;
    private readonly fx: THREE.InstancedBufferAttribute;
    private readonly seeds: THREE.InstancedBufferAttribute;
    private readonly uniforms: Record<string, THREE.IUniform>;
    private readonly material: THREE.MeshStandardMaterial;
    private readonly geometry: THREE.BufferGeometry;
    private count = 0;

    constructor(
        readonly asset: ShipAsset,
        private readonly capacity: number
    ) {
        this.glow = { rim: new THREE.Color(0xffffff), rimPower: 0.4, accent: new THREE.Color() };
        this.uniforms = {
            uRim: { value: this.glow.rim },
            uRimPower: { value: this.glow.rimPower },
            uAccent: { value: this.glow.accent },
            uTime: { value: 0 },
        };
        // Shares the hull's vertex buffers; the per-ship attributes are its own.
        this.geometry = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(asset.geometry.attributes)) {
            this.geometry.setAttribute(name, attribute);
        }
        this.fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        this.seeds = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
        this.fx.setUsage(THREE.DynamicDrawUsage);
        this.seeds.setUsage(THREE.DynamicDrawUsage);
        this.geometry.setAttribute('aFx', this.fx);
        this.geometry.setAttribute('aSeed', this.seeds);
        this.material = hullMaterial(asset, this.uniforms);
        this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.mesh.visible = false;
    }

    begin(time: number): void {
        this.count = 0;
        this.uniforms.uTime.value = time;
        this.uniforms.uRimPower.value = this.glow.rimPower;
    }

    add(matrix: THREE.Matrix4, condition: Partial<ShipCondition> = WHOLE, seed = 0): void {
        if (this.count >= this.capacity) return;
        const i = this.count++;
        const c = { ...WHOLE, ...condition };
        this.mesh.setMatrixAt(i, matrix);
        this.fx.setXYZW(i, c.flash, c.presence, c.heat, c.broken);
        this.seeds.setX(i, seed);
    }

    end(): void {
        this.mesh.count = this.count;
        this.mesh.visible = this.count > 0;
        if (this.count === 0) return;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.fx.needsUpdate = true;
        this.seeds.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.dispose();
        this.material.dispose();
        this.geometry.deleteAttribute('aFx');
        this.geometry.dispose();
    }
}
