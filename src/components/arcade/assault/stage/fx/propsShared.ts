import * as THREE from 'three';
import type { SectorTheme } from '../../../../../utils/arcade/assault/sectors';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame, StageContext } from '../contracts';
import type { Halos } from './propsHalos';
import type { Trails } from './propsTrails';

/** One family of props. `update` draws the state it is given and nothing else. */
export interface PropPart {
    group: THREE.Object3D;
    update(state: AssaultState, frame: Frame, aimPoint: THREE.Vector3): void;
    setSector?(theme: SectorTheme): void;
    clear(): void;
    dispose(): void;
}

/** Uniform objects every prop material shares by reference. */
export interface PropUniforms {
    uTime: THREE.IUniform<number>;
    uBeat: THREE.IUniform<number>;
    uAccent: THREE.IUniform<THREE.Color>;
    /** World units one pixel covers at distance 1 from the camera. */
    uPixel: THREE.IUniform<number>;
}

/** What the parts are built from. */
export interface PropKit {
    /** Its flags may change while the props live: read them where they are used. */
    ctx: StageContext;
    uniforms: PropUniforms;
    halos: Halos;
    trails: Trails;
    low: boolean;
}

export const RED_HOT = new THREE.Color(0xff2408);
export const HAZARD = new THREE.Color(0xff5410);

export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
/** Share of the way to a target that a spring of `rate` covers in `dt`. */
export const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** A steady 0..1 number for an id. */
export const idHash = (id: number, salt = 0) => {
    const n = Math.sin(id * 127.1 + salt * 311.7) * 43758.5453;
    return n - Math.floor(n);
};

/** Gives each live id a slot in fixed arrays, so per-object animation state needs no allocation. */
export class SlotPool {
    readonly ids: Int32Array;
    /** Whether the last `take` opened a new slot. */
    fresh = false;
    private readonly stamps: Uint32Array;
    private generation = 0;

    constructor(readonly capacity: number) {
        this.ids = new Int32Array(capacity).fill(-1);
        this.stamps = new Uint32Array(capacity);
    }

    begin(): void {
        this.generation++;
    }

    /** The id's slot, or -1 when every slot is in use. */
    take(id: number): number {
        let free = -1;
        for (let i = 0; i < this.capacity; i++) {
            if (this.ids[i] === id) {
                this.stamps[i] = this.generation;
                this.fresh = false;
                return i;
            }
            if (free < 0 && this.ids[i] < 0) free = i;
        }
        this.fresh = free >= 0;
        if (free >= 0) {
            this.ids[free] = id;
            this.stamps[free] = this.generation;
        }
        return free;
    }

    /** In use, but its id has not been taken since `begin`. */
    stale(slot: number): boolean {
        return this.ids[slot] >= 0 && this.stamps[slot] !== this.generation;
    }

    release(slot: number): void {
        this.ids[slot] = -1;
    }

    clear(): void {
        this.ids.fill(-1);
    }
}

/**
 * What a triangle is made of: how strongly it glows, how bright its bare surface is, a coordinate
 * running along the part, and how white-hot the glow is (0 takes the prop's colour, 1 is white).
 */
export type Part = readonly [glow: number, tone: number, u: number, heat: number];

type P3 = readonly [number, number, number];

const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vc = new THREE.Vector3();

/** How a moving part moves; what the four numbers mean is its shader's business. */
export type Move = readonly [number, number, number, number];

/** Collects flat-shaded triangles into one geometry with an `aPart` attribute, constant over
 *  every triangle, and on request an `aMove` one. */
export class GeometryKit {
    private readonly positions: number[] = [];
    private readonly normals: number[] = [];
    private readonly parts: number[] = [];
    private readonly moves: number[] = [];
    /** Given to every triangle added from now on. */
    move: Move = [0, 0, 0, 0];

    tri(a: P3, b: P3, c: P3, part: Part): this {
        va.fromArray(a);
        vb.fromArray(b).sub(va);
        vc.fromArray(c).sub(va);
        vb.cross(vc).normalize();
        this.positions.push(...a, ...b, ...c);
        for (let i = 0; i < 3; i++) {
            this.normals.push(vb.x, vb.y, vb.z);
            this.parts.push(...part);
            this.moves.push(...this.move);
        }
        return this;
    }

    quad(a: P3, b: P3, c: P3, d: P3, part: Part): this {
        return this.tri(a, b, c, part).tri(a, c, d, part);
    }

    /** Adds a three.js geometry with its own normals, and disposes it. */
    add(source: THREE.BufferGeometry, part: Part, matrix?: THREE.Matrix4): this {
        const g = source.index ? source.toNonIndexed() : source;
        if (matrix) g.applyMatrix4(matrix);
        const { position, normal } = g.attributes;
        for (let i = 0; i < position.count; i++) {
            this.positions.push(position.getX(i), position.getY(i), position.getZ(i));
            this.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
            this.parts.push(...part);
            this.moves.push(...this.move);
        }
        g.dispose();
        source.dispose();
        return this;
    }

    /** A hull through cross-sections of equally many points, capped at both ends. Points run
     *  counter-clockwise seen from the end the sections run towards. */
    loft(sections: readonly (readonly P3[])[], part: Part): this {
        for (let s = 1; s < sections.length; s++) {
            const a = sections[s - 1];
            const b = sections[s];
            for (let i = 0; i < a.length; i++) {
                const j = (i + 1) % a.length;
                this.quad(a[i], a[j], b[j], b[i], part);
            }
        }
        const first = sections[0];
        const last = sections[sections.length - 1];
        for (let i = 1; i < first.length - 1; i++) {
            this.tri(first[0], first[i + 1], first[i], part);
            this.tri(last[0], last[i], last[i + 1], part);
        }
        return this;
    }

    /** A box-section bar from `from` to `to`. */
    bar(from: P3, to: P3, width: number, height: number, part: Part): this {
        va.fromArray(from);
        vb.fromArray(to);
        const length = va.distanceTo(vb);
        const m = new THREE.Matrix4();
        const dir = vb.clone().sub(va).normalize();
        const up = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
        const x = new THREE.Vector3().crossVectors(up, dir).normalize();
        const y = new THREE.Vector3().crossVectors(dir, x);
        m.makeBasis(x, y, dir).setPosition(va.clone().add(vb).multiplyScalar(0.5));
        return this.add(new THREE.BoxGeometry(width, height, length), part, m);
    }

    /** A rectangular-section arc round the z axis from angle `from` to `to`, in radians. */
    arc(
        inner: number,
        outer: number,
        z0: number,
        z1: number,
        from: number,
        to: number,
        steps: number,
        part: Part,
        capped = true
    ): this {
        const at = (r: number, a: number, z: number): P3 => [Math.cos(a) * r, Math.sin(a) * r, z];
        for (let i = 0; i < steps; i++) {
            const a = from + ((to - from) * i) / steps;
            const b = from + ((to - from) * (i + 1)) / steps;
            this.quad(at(inner, a, z1), at(outer, a, z1), at(outer, b, z1), at(inner, b, z1), part);
            this.quad(at(inner, b, z0), at(outer, b, z0), at(outer, a, z0), at(inner, a, z0), part);
            this.quad(at(outer, a, z1), at(outer, a, z0), at(outer, b, z0), at(outer, b, z1), part);
            this.quad(at(inner, b, z1), at(inner, b, z0), at(inner, a, z0), at(inner, a, z1), part);
        }
        if (!capped) return this;
        this.quad(
            at(inner, from, z0),
            at(outer, from, z0),
            at(outer, from, z1),
            at(inner, from, z1),
            part
        );
        return this.quad(
            at(inner, to, z1),
            at(outer, to, z1),
            at(outer, to, z0),
            at(inner, to, z0),
            part
        );
    }

    /** `moving` adds the `aMove` attribute, for a material whose shader reads it. */
    build(moving = false): THREE.BufferGeometry {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
        g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.parts, 4));
        if (moving) g.setAttribute('aMove', new THREE.Float32BufferAttribute(this.moves, 4));
        return g;
    }
}

export interface SolidOptions {
    /** Tells its shader program apart from every other solid's. */
    key: string;
    color: THREE.ColorRepresentation;
    metalness: number;
    roughness: number;
    envMapIntensity?: number;
    side?: THREE.Side;
    uniforms?: Record<string, THREE.IUniform>;
    /** Shader functions and varyings for both stages. */
    pars?: string;
    /** Edits `transformed`; reads `aPart`, `aFx`. */
    vertex?: string;
    /** Edits `objectNormal` the way `vertex` turns `transformed`. */
    normal?: string;
    /** Edits `diffuseColor`, `roughnessFactor` and `normal`; reads `vPart`, `vFx`, `vObj`. */
    surface?: string;
    /** Sets `glow`, linear HDR light the fog only half hides; reads `facing`, 1 where the surface
     *  looks straight at the eye. */
    glow: string;
    /** 0..1 how hard the prop was just hit. Only its edges light up: the spark where the shot
     *  landed tells the rest, and the prop never turns to a white cut-out. */
    hit?: string;
}

/**
 * A PBR material for instanced props: scene lights, environment and fog apply, and `glow` is added
 * on top. The geometry carries `aPart` (see `Part`), the instances a vec4 `aFx`.
 *
 * What is constant over a triangle is `flat` and the rest `centroid`: multisampling carries a
 * plain varying outside a sliver of a triangle, to values large and negative enough that one such
 * pixel turns the bloom, and with it the picture, black.
 */
export function solidMaterial(kit: PropKit, options: SolidOptions): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({
        color: options.color,
        metalness: options.metalness,
        roughness: options.roughness,
        envMapIntensity: options.envMapIntensity ?? 1,
        side: options.side ?? THREE.FrontSide,
    });
    const shared = `
        uniform float uTime, uBeat;
        uniform vec3 uAccent;
        flat varying vec4 vPart; flat varying vec4 vFx; centroid varying vec3 vObj;
        ${options.pars ?? ''}`;
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, kit.uniforms, options.uniforms);
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                `#include <common>
                attribute vec4 aPart; attribute vec4 aFx;
                ${shared}`
            )
            .replace(
                '#include <beginnormal_vertex>',
                `#include <beginnormal_vertex>
                ${options.normal ?? ''}`
            )
            .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                vPart = aPart; vFx = aFx; vObj = position;
                ${options.vertex ?? ''}`
            );
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${shared}`)
            .replace(
                '#include <normal_fragment_maps>',
                `#include <normal_fragment_maps>
                diffuseColor.rgb *= vPart.y;
                ${options.surface ?? ''}`
            )
            .replace(
                '#include <fog_fragment>',
                `#include <fog_fragment>
                // A light's mirror image on bare metal must not outshine the glowing parts.
                gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0., 1.1);
                vec3 glow = vec3(0.);
                float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
                ${options.glow}
                glow += vec3(1., .94, .86) * (${options.hit ?? '0.'}) * pow(1. - facing, 1.5) * 1.6;
                #ifdef USE_FOG
                    glow *= 1. - .5 * (1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth));
                #endif
                gl_FragColor.rgb += clamp(glow, 0., 30.);`
            );
    };
    material.customProgramCacheKey = () => `props-${options.key}`;
    return material;
}

const matrix = new THREE.Matrix4();
const one = new THREE.Vector3(1, 1, 1);
const scaleVector = new THREE.Vector3();

/** An instanced mesh that is refilled every frame, with a free vec4 `aFx` per instance. */
export class Batch {
    readonly mesh: THREE.InstancedMesh;
    readonly fx: Float32Array;
    private readonly fxAttribute: THREE.InstancedBufferAttribute;
    private count = 0;

    constructor(
        readonly geometry: THREE.BufferGeometry,
        readonly material: THREE.Material,
        readonly capacity: number
    ) {
        this.fx = new Float32Array(capacity * 4);
        this.fxAttribute = new THREE.InstancedBufferAttribute(this.fx, 4);
        this.fxAttribute.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('aFx', this.fxAttribute);
        this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.mesh.visible = false;
    }

    begin(): void {
        this.count = 0;
    }

    push(m: THREE.Matrix4, a = 0, b = 0, c = 0, d = 0): void {
        if (this.count >= this.capacity) return;
        this.mesh.setMatrixAt(this.count, m);
        const o = this.count * 4;
        this.fx[o] = a;
        this.fx[o + 1] = b;
        this.fx[o + 2] = c;
        this.fx[o + 3] = d;
        this.count++;
    }

    place(
        at: THREE.Vector3,
        turn: THREE.Quaternion,
        scale: number,
        a = 0,
        b = 0,
        c = 0,
        d = 0
    ): void {
        this.push(
            matrix.compose(at, turn, scale === 1 ? one : scaleVector.setScalar(scale)),
            a,
            b,
            c,
            d
        );
    }

    end(): void {
        this.mesh.count = this.count;
        this.mesh.visible = this.count > 0;
        if (this.count === 0) return;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.fxAttribute.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.dispose();
        this.geometry.dispose();
        this.material.dispose();
    }
}
