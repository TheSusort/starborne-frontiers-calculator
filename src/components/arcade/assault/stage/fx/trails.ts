import * as THREE from 'three';
import type { Missile } from '../../../../../utils/arcade/assault/types';
import type { QualityTier } from '../contracts';
import { fxMesh, PREMULTIPLIED, type FxUniforms } from './instancing';

const SLOTS = { low: 40, medium: 72, high: 96 } as const;
/** Points a trail remembers, and the seconds between them. */
const POINTS = 44;
const INTERVAL = 0.022;
const LIFE = POINTS * INTERVAL;
/** The texel after a slot's points: its newest point, how many it has, and its seed. */
const WIDTH = POINTS + 1;

const VERTEX = /* glsl */ `
attribute float aStep;   // points back from the head
uniform sampler2D uPoints;
uniform sampler3D uNoise;
uniform float uTime;
uniform float uPx;
varying vec2 vUv;        // across -1..1, metres-like running coordinate
varying float vAge;
flat varying float vSeed;
varying float vNear;
varying float vEnd;
vec4 pointAt(vec4 meta, float back) {
    back = clamp(back, 0., meta.y - 1.);
    int i = int(mod(meta.x - back + ${POINTS}., ${POINTS}.));
    vec4 p = texelFetch(uPoints, ivec2(i, gl_InstanceID), 0);
    float age = uTime - p.w;
    // The wake curls up and falls behind as it ages.
    vec3 n = texture(uNoise, p.xyz * .021 + meta.z).rbr - .5;
    n.z = texture(uNoise, p.zxy * .017 + meta.z).b - .5;
    float roll = p.w * 26. + meta.z * 40.;
    p.xyz += n * age * age * 7. + vec3(cos(roll), sin(roll), 0.) * min(age * 1.1, .34);
    p.z += age * age * 16.;
    p.w = age;
    return p;
}
void main() {
    vec4 meta = texelFetch(uPoints, ivec2(${POINTS}, gl_InstanceID), 0);
    if (meta.y < 2. || aStep >= meta.y) { gl_Position = vec4(2., 2., 2., 1.); return; }
    vec4 p = pointAt(meta, aStep);
    vec3 dir = pointAt(meta, aStep - 1.).xyz - pointAt(meta, aStep + 1.).xyz;
    vec3 side = cross(dir + vec3(0., 0., 1e-4), cameraPosition - p.xyz);
    side /= max(length(side), 1e-4);
    float t = clamp(p.w / ${LIFE.toFixed(3)}, 0., 1.);
    float eye = distance(cameraPosition, p.xyz);
    float r = max(.1 + .4 * sqrt(t) + t * .2, eye * uPx * 1.2);
    // The newest point is the missile itself: the ribbon starts from nothing there.
    r *= smoothstep(-.4, 1.5, aStep) * (.25 + .75 * smoothstep(0., 7., meta.y - 1. - aStep));
    vEnd = smoothstep(0., 9., meta.y - 1. - aStep);
    vUv = vec2(position.x, p.w * 3. + meta.z * 10.);
    vAge = t;
    vSeed = meta.z;
    vNear = smoothstep(1.5, 7., eye);
    gl_Position = projectionMatrix * viewMatrix * vec4(p.xyz + side * position.x * r, 1.);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
uniform vec3 uHot;
uniform vec3 uSmoke;
varying vec2 vUv;
varying float vAge;
flat varying float vSeed;
varying float vNear;
varying float vEnd;
void main() {
    float x = min(1., abs(vUv.x));
    float n = texture(uNoise, vec3(vUv.x * .13 + vSeed, vUv.y * .5, vSeed)).g;
    float fine = texture(uNoise, vec3(vUv.x * .3 + vSeed, vUv.y * 1.3, vSeed + .5)).r;
    float ragged = x + (.62 - n) * (.5 + vAge * 1.6) + (.5 - fine) * .7 * vAge;
    float body = smoothstep(1., .2, ragged);
    float fade = 1. - vAge; fade *= fade * vEnd;
    float smoke = body * fade * smoothstep(.0, .14, vAge) * .55;
    float ion = exp(-vAge * 8.) * pow(1. - x, 1.4) * 1.9 + exp(-vAge * 3.6) * body * n * .8;
    float core = exp(-vAge * 26.) * smoothstep(.45, 0., x) * 2.2;
    vec3 col = uSmoke * smoke * (.2 + n * n * 1.5) + (uHot * ion + vec3(1., .95, .88) * core) * vEnd;
    gl_FragColor = vec4(col * vNear, smoke * .85 * vNear);
}`;

/** The missiles' wakes: ribbons whose points live in a texture, one row to a missile. */
export class Trails {
    readonly mesh: THREE.Mesh;
    readonly hot = new THREE.Color(0x66ccff);
    private readonly slots: number;
    private readonly data: Float32Array;
    private readonly texture: THREE.DataTexture;
    private readonly geometry = new THREE.InstancedBufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    /** Per slot: the missile's id, or -1 once it is gone; the time of its last point. */
    private readonly owner: Int32Array;
    private readonly wroteAt: Float64Array;
    private readonly seen: Uint8Array;
    private lastWrite = -1;

    constructor(quality: QualityTier, uniforms: FxUniforms) {
        this.slots = SLOTS[quality];
        this.data = new Float32Array(WIDTH * this.slots * 4);
        this.owner = new Int32Array(this.slots).fill(-1);
        this.wroteAt = new Float64Array(this.slots).fill(-99);
        this.seen = new Uint8Array(this.slots);
        this.texture = new THREE.DataTexture(
            this.data,
            WIDTH,
            this.slots,
            THREE.RGBAFormat,
            THREE.FloatType
        );
        const position: number[] = [];
        const step: number[] = [];
        const index: number[] = [];
        for (let i = 0; i < POINTS; i++) {
            position.push(-1, 0, 0, 1, 0, 0);
            step.push(i, i);
            if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
        }
        this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        this.geometry.setAttribute('aStep', new THREE.Float32BufferAttribute(step, 1));
        this.geometry.setIndex(index);
        this.geometry.instanceCount = this.slots;
        this.material = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms: {
                ...uniforms,
                uPoints: { value: this.texture },
                uHot: { value: this.hot },
                uSmoke: { value: new THREE.Color(0x9a94a8) },
            },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        this.mesh = fxMesh(this.geometry, this.material, 11);
    }

    private slotFor(id: number): number {
        let oldest = 0;
        let free = -1;
        for (let i = 0; i < this.slots; i++) {
            if (this.owner[i] === id) return i;
            if (this.owner[i] < 0 && (free < 0 || this.wroteAt[i] < this.wroteAt[free])) free = i;
            if (this.wroteAt[i] < this.wroteAt[oldest]) oldest = i;
        }
        const slot = free >= 0 ? free : oldest;
        const meta = (slot * WIDTH + POINTS) * 4;
        this.owner[slot] = id;
        this.wroteAt[slot] = -99;
        this.data[meta] = 0;
        this.data[meta + 1] = 0;
        this.data[meta + 2] = Math.random();
        return slot;
    }

    update(missiles: readonly Missile[], now: number): void {
        this.seen.fill(0);
        for (const m of missiles) {
            const slot = this.slotFor(m.id);
            this.seen[slot] = 1;
            const row = slot * WIDTH * 4;
            const meta = row + POINTS * 4;
            // The head point follows the missile until it is old enough to be left behind.
            if (now - this.wroteAt[slot] >= INTERVAL) {
                this.data[meta] = (this.data[meta] + 1) % POINTS;
                this.data[meta + 1] = Math.min(POINTS, this.data[meta + 1] + 1);
                this.wroteAt[slot] = now;
            }
            const at = row + this.data[meta] * 4;
            this.data[at] = m.x;
            this.data[at + 1] = m.y;
            this.data[at + 2] = m.z;
            this.data[at + 3] = now;
            this.lastWrite = now;
        }
        for (let i = 0; i < this.slots; i++) if (!this.seen[i]) this.owner[i] = -1;
        this.mesh.visible = now - this.lastWrite < LIFE;
        if (missiles.length > 0) this.texture.needsUpdate = true;
    }

    clear(): void {
        this.data.fill(0);
        this.owner.fill(-1);
        this.wroteAt.fill(-99);
        this.lastWrite = -99;
        this.texture.needsUpdate = true;
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
        this.texture.dispose();
    }
}
