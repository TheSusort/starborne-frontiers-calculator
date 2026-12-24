import * as THREE from 'three';
import type { Missile } from '../../../../../utils/arcade/assault/types';
import type { QualityTier } from '../contracts';
import { fxMesh, PREMULTIPLIED, type FxUniforms } from './instancing';

const SLOTS = { low: 40, medium: 72, high: 96 } as const;
/** Points a trail remembers, and the seconds between them. A missile covers about two units from
 *  one to the next. */
const POINTS = 56;
const INTERVAL = 0.0135;
const LIFE = POINTS * INTERVAL;
/** The texel after a slot's points: its newest point, how many it has, and its seed. */
const WIDTH = POINTS + 1;
/** What a slot recalls of its missile at the last frame: time, place and velocity. */
const PAST = 7;

const VERTEX = /* glsl */ `
attribute float aStep;   // points back from the head
uniform sampler2D uPoints;
uniform sampler3D uNoise;
uniform float uTime;
uniform float uPx;
centroid varying vec2 vUv;        // across -1..1, metres-like running coordinate
centroid varying float vAge;
flat varying float vSeed;
centroid varying float vNear;
centroid varying float vEnd;
vec4 pointAt(vec4 meta, float back) {
    back = clamp(back, 0., meta.y - 1.);
    int i = int(mod(meta.x - back + ${POINTS}., ${POINTS}.));
    vec4 p = texelFetch(uPoints, ivec2(i, gl_InstanceID), 0);
    float age = max(0., uTime - p.w);
    // The wake curls up and falls behind as it ages.
    vec3 n = texture(uNoise, p.xyz * .021 + meta.z).rbr - .5;
    n.z = texture(uNoise, p.zxy * .017 + meta.z).b - .5;
    float roll = p.w * 26. + meta.z * 40.;
    p.xyz += n * age * age * 9. + vec3(cos(roll), sin(roll), 0.) * min(age * 1.1, .34);
    p.z += age * age * 16.;
    p.w = age;
    return p;
}
void main() {
    vec4 meta = texelFetch(uPoints, ivec2(${POINTS}, gl_InstanceID), 0);
    if (meta.y < 2. || aStep >= meta.y) { gl_Position = vec4(2., 2., 2., 1.); return; }
    vec4 p = pointAt(meta, aStep);
    vec3 dir = pointAt(meta, aStep - 2.).xyz - pointAt(meta, aStep + 2.).xyz + vec3(0., 0., 1e-4);
    vec3 side = cross(normalize(dir), normalize(cameraPosition - p.xyz));
    // Where the wake runs straight at the eye its sides swap over, and it would crease.
    float turned = length(side);
    side /= max(turned, 1e-4);
    float t = clamp(p.w / ${LIFE.toFixed(3)}, 0., 1.);
    float eye = distance(cameraPosition, p.xyz);
    float r = max(.12 + .44 * sqrt(t) + t * .2, eye * uPx * 1.2);
    // The newest point is the missile itself: the ribbon starts from nothing there.
    r *= smoothstep(-.4, 2., aStep) * (.25 + .75 * smoothstep(0., 9., meta.y - 1. - aStep));
    vEnd = smoothstep(0., 12., meta.y - 1. - aStep);
    vUv = vec2(position.x, p.w * 3. + meta.z * 10.);
    vAge = t;
    vSeed = meta.z;
    vNear = smoothstep(1.5, 7., eye) * smoothstep(.1, .34, turned);
    gl_Position = projectionMatrix * viewMatrix * vec4(p.xyz + side * position.x * r, 1.);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
uniform vec3 uHot;
uniform vec3 uSmoke;
centroid varying vec2 vUv;
centroid varying float vAge;
flat varying float vSeed;
centroid varying float vNear;
centroid varying float vEnd;
void main() {
    float x = min(1., abs(vUv.x)), age = clamp(vAge, 0., 1.), end = clamp(vEnd, 0., 1.);
    float n = texture(uNoise, vec3(vUv.x * .13 + vSeed, vUv.y * .5, vSeed)).g;
    float fine = texture(uNoise, vec3(vUv.x * .3 + vSeed, vUv.y * 1.3, vSeed + .5)).r;
    float ragged = x + (.62 - n) * (.5 + age * 1.6) + (.5 - fine) * .7 * age;
    float body = smoothstep(1., .2, ragged);
    float fade = 1. - age; fade *= fade * end;
    float smoke = body * fade * smoothstep(.0, .14, age) * .5;
    float ion = exp(-age * 7.) * pow(1. - x, 1.4) * 1.9 + exp(-age * 3.2) * body * n * .8;
    float core = exp(-age * 24.) * smoothstep(.45, 0., x) * 1.7;
    vec3 col = uSmoke * smoke * (.2 + n * n * 1.5) + (uHot * ion + vec3(1., .97, .92) * core) * end;
    gl_FragColor = vec4(max(col, 0.) * vNear, smoke * .7 * vNear);
}`;

/** The missiles' wakes: ribbons whose points live in a texture, one row to a missile. */
export class Trails {
    readonly mesh: THREE.Mesh;
    private readonly slots: number;
    private readonly data: Float32Array;
    private readonly texture: THREE.DataTexture;
    private readonly geometry = new THREE.InstancedBufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    /** Per slot: the missile's id, or -1 once it is gone; the time of its last point. */
    private readonly owner: Int32Array;
    private readonly wroteAt: Float64Array;
    private readonly past: Float64Array;
    private readonly seen: Uint8Array;
    private lastWrite = -1;

    /** `hot` is the colour of the burn, `smoke` of what it leaves; both may change. */
    constructor(quality: QualityTier, uniforms: FxUniforms, hot: THREE.Color, smoke: THREE.Color) {
        this.slots = SLOTS[quality];
        this.data = new Float32Array(WIDTH * this.slots * 4);
        this.owner = new Int32Array(this.slots).fill(-1);
        this.wroteAt = new Float64Array(this.slots).fill(-99);
        this.past = new Float64Array(this.slots * PAST);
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
                uHot: { value: hot },
                uSmoke: { value: smoke },
            },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        this.mesh = fxMesh(this.geometry, this.material, 11);
    }

    private slotFor(m: Missile, now: number): number {
        let oldest = 0;
        let free = -1;
        for (let i = 0; i < this.slots; i++) {
            if (this.owner[i] === m.id) return i;
            if (this.owner[i] < 0 && (free < 0 || this.wroteAt[i] < this.wroteAt[free])) free = i;
            if (this.wroteAt[i] < this.wroteAt[oldest]) oldest = i;
        }
        const slot = free >= 0 ? free : oldest;
        const meta = (slot * WIDTH + POINTS) * 4;
        this.owner[slot] = m.id;
        this.wroteAt[slot] = now;
        this.data[meta] = 0;
        this.data[meta + 1] = 1;
        this.data[meta + 2] = Math.random();
        this.remember(slot, m, now);
        return slot;
    }

    private remember(slot: number, m: Missile, now: number): void {
        const o = slot * PAST;
        const { past } = this;
        past[o] = now;
        past[o + 1] = m.x;
        past[o + 2] = m.y;
        past[o + 3] = m.z;
        past[o + 4] = m.vx;
        past[o + 5] = m.vy;
        past[o + 6] = m.vz;
    }

    /** Starts a new point at the head of the slot's trail; the last one stays where it is. */
    private advance(slot: number): void {
        const meta = (slot * WIDTH + POINTS) * 4;
        this.data[meta] = (this.data[meta] + 1) % POINTS;
        this.data[meta + 1] = Math.min(POINTS, this.data[meta + 1] + 1);
    }

    /** Places the slot's newest point. */
    private write(slot: number, x: number, y: number, z: number, at: number): void {
        const row = slot * WIDTH * 4;
        const o = row + this.data[row + POINTS * 4] * 4;
        this.data[o] = x;
        this.data[o + 1] = y;
        this.data[o + 2] = z;
        this.data[o + 3] = at;
    }

    update(missiles: readonly Missile[], now: number): void {
        this.seen.fill(0);
        const { past } = this;
        for (const m of missiles) {
            const slot = this.slotFor(m, now);
            this.seen[slot] = 1;
            const o = slot * PAST;
            const from = past[o];
            const span = now - from;
            // Points fall due between frames: a cubic through both frames' places and velocities
            // keeps the curve round however far apart the frames are.
            let due = this.wroteAt[slot] + INTERVAL;
            if (now - due > LIFE) due = now;
            for (; due <= now && span > 0; due += INTERVAL) {
                const t = Math.max(0, (due - from) / span);
                const t2 = t * t;
                const t3 = t2 * t;
                const a = 2 * t3 - 3 * t2 + 1;
                const b = (t3 - 2 * t2 + t) * span;
                const c = 3 * t2 - 2 * t3;
                const d = (t3 - t2) * span;
                // The head settles where the missile was then, and a new one takes its place.
                this.write(
                    slot,
                    a * past[o + 1] + b * past[o + 4] + c * m.x + d * m.vx,
                    a * past[o + 2] + b * past[o + 5] + c * m.y + d * m.vy,
                    a * past[o + 3] + b * past[o + 6] + c * m.z + d * m.vz,
                    due
                );
                this.advance(slot);
                this.wroteAt[slot] = due;
            }
            this.write(slot, m.x, m.y, m.z, now);
            this.remember(slot, m, now);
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
