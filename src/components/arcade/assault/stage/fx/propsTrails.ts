import * as THREE from 'three';
import { SlotPool, type PropUniforms } from './propsShared';

const CAPACITY = 72;
/** Seconds between the points a trail remembers. */
const SAMPLE_SECONDS = 1 / 30;
/** Seconds a trail lives on after its owner. */
const LINGER = 0.4;

/** Long threads of light along the paths flown, in the ship's frame: a formation following one
 *  path draws that path. Kept in a texture and widened into ribbons on the GPU. */
export class Trails {
    readonly mesh: THREE.Mesh;
    private readonly samples: number;
    private readonly pool = new SlotPool(CAPACITY);
    private readonly geometry = new THREE.InstancedBufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    private readonly history: Float32Array<ArrayBuffer>;
    private readonly texture: THREE.DataTexture;
    /** x, y, z and fade per slot. */
    private readonly heads = new Float32Array(CAPACITY * 4);
    private readonly before = new Float32Array(CAPACITY * 3);
    /** Colour and width per slot. */
    private readonly looks = new Float32Array(CAPACITY * 4);
    private readonly headAttribute = new THREE.InstancedBufferAttribute(this.heads, 4);
    private readonly lookAttribute = new THREE.InstancedBufferAttribute(this.looks, 4);
    private column = 0;
    private since = 0;

    constructor(uniforms: PropUniforms, low: boolean) {
        this.samples = low ? 26 : 50;
        const n = this.samples;
        this.history = new Float32Array(n * CAPACITY * 4);
        this.texture = new THREE.DataTexture(
            this.history,
            n,
            CAPACITY,
            THREE.RGBAFormat,
            THREE.FloatType
        );
        const strip = new Float32Array((n + 1) * 2 * 3);
        const index: number[] = [];
        for (let i = 0; i <= n; i++) {
            strip.set([i, -1, 0, i, 1, 0], i * 6);
            if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
        }
        this.geometry.setAttribute('position', new THREE.BufferAttribute(strip, 3));
        this.geometry.setIndex(index);
        this.headAttribute.setUsage(THREE.DynamicDrawUsage);
        this.lookAttribute.setUsage(THREE.DynamicDrawUsage);
        this.geometry.setAttribute('aHead', this.headAttribute);
        this.geometry.setAttribute('aLook', this.lookAttribute);
        this.geometry.instanceCount = CAPACITY;
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uPixel: uniforms.uPixel,
                uHistory: { value: this.texture },
                uColumn: { value: 0 },
                uSince: { value: 0 },
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                #define SAMPLES ${n}
                uniform float uPixel, uSince; uniform int uColumn;
                uniform highp sampler2D uHistory;
                attribute vec4 aHead, aLook;
                // Centroid: a thread is thinner than a pixel, and multisampling would carry these
                // far outside it, to light so negative that the bloom turned the picture black.
                centroid varying float vAge, vSide; centroid varying vec3 vLight;
                vec3 at(int k) {
                    if (k <= 0) return aHead.xyz;
                    int c = (uColumn - min(k, SAMPLES) + 1 + SAMPLES) % SAMPLES;
                    return texelFetch(uHistory, ivec2(c, gl_InstanceID), 0).xyz;
                }
                void main() {
                    int k = int(position.x + .5);
                    vec4 mv = viewMatrix * vec4(at(k), 1.);
                    vec3 a = (viewMatrix * vec4(at(k - 1), 1.)).xyz;
                    vec3 b = (viewMatrix * vec4(at(k + 1), 1.)).xyz;
                    vec3 side = cross(b - a, mv.xyz);
                    float l = length(side);
                    vAge = k == 0 ? 0. : clamp((float(k - 1) + uSince) / float(SAMPLES - 1), 0., 1.);
                    float width = aLook.w * (1. - .65 * vAge);
                    float least = max(.5, -mv.z) * uPixel * 1.5;
                    // Up close a ribbon stays a thread: a whole formation's lie on top of each other.
                    float drawn = clamp(width, least, least * 2.4);
                    if (l > 1e-5) mv.xyz += side / l * drawn * position.y;
                    vSide = position.y;
                    float tail = 1. - vAge;
                    float near = smoothstep(12., 70., -mv.z);
                    vLight = aLook.rgb * aHead.w * tail * sqrt(sqrt(tail)) * near * min(1., sqrt(width / drawn));
                    gl_Position = projectionMatrix * mv;
                    if (aHead.w <= 0.) gl_Position = vec4(2., 2., 2., 1.);
                }`,
            fragmentShader: /* glsl */ `
                centroid varying float vAge, vSide; centroid varying vec3 vLight;
                void main() {
                    float s = clamp(1. - vSide * vSide, 0., 1.);
                    float core = s * s * s;
                    float hot = exp(-max(vAge, 0.) * 16.);
                    vec3 light = clamp(vLight, 0., 8.);
                    vec3 c = light * (s * .3 + core) * (1. + hot * 1.4);
                    c += vec3(1.) * dot(light, vec3(.33)) * core * hot * .8;
                    gl_FragColor = vec4(c, 1.);
                }`,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 10;
        this.mesh.visible = false;
    }

    begin(): void {
        this.pool.begin();
    }

    /** Moves the head of trail `id`. */
    add(
        id: number,
        x: number,
        y: number,
        z: number,
        color: THREE.Color,
        intensity: number,
        width: number
    ): void {
        const slot = this.pool.take(id);
        if (slot < 0) return;
        const h = slot * 4;
        const b = slot * 3;
        if (this.pool.fresh) {
            const row = slot * this.samples * 4;
            for (let i = 0; i < this.samples; i++) {
                this.history[row + i * 4] = x;
                this.history[row + i * 4 + 1] = y;
                this.history[row + i * 4 + 2] = z;
            }
            this.before[b] = x;
            this.before[b + 1] = y;
            this.before[b + 2] = z;
        } else {
            this.before[b] = this.heads[h];
            this.before[b + 1] = this.heads[h + 1];
            this.before[b + 2] = this.heads[h + 2];
        }
        this.heads[h] = x;
        this.heads[h + 1] = y;
        this.heads[h + 2] = z;
        this.heads[h + 3] = 1;
        this.looks[h] = color.r * intensity;
        this.looks[h + 1] = color.g * intensity;
        this.looks[h + 2] = color.b * intensity;
        this.looks[h + 3] = width;
    }

    end(dt: number): void {
        let live = 0;
        for (let i = 0; i < CAPACITY; i++) {
            if (this.pool.stale(i)) {
                this.heads[i * 4 + 3] -= dt / LINGER;
                for (let axis = 0; axis < 3; axis++) {
                    this.before[i * 3 + axis] = this.heads[i * 4 + axis];
                }
                if (this.heads[i * 4 + 3] <= 0) {
                    this.heads[i * 4 + 3] = 0;
                    this.pool.release(i);
                }
            }
            if (this.pool.ids[i] >= 0) live++;
        }
        this.mesh.visible = live > 0;
        const start = this.since;
        const total = start + dt;
        const ticks = Math.min(this.samples, Math.floor(total / SAMPLE_SECONDS));
        for (let t = 1; t <= ticks; t++) {
            this.column = (this.column + 1) % this.samples;
            // Where along this frame's move the sample falls.
            const k = dt > 0 ? Math.min(1, (t * SAMPLE_SECONDS - start) / dt) : 1;
            for (let i = 0; i < CAPACITY; i++) {
                if (this.pool.ids[i] < 0) continue;
                const o = (i * this.samples + this.column) * 4;
                for (let axis = 0; axis < 3; axis++) {
                    const from = this.before[i * 3 + axis];
                    this.history[o + axis] = from + (this.heads[i * 4 + axis] - from) * k;
                }
            }
        }
        this.since = total % SAMPLE_SECONDS;
        if (live === 0) return;
        if (ticks > 0) this.texture.needsUpdate = true;
        this.material.uniforms.uColumn.value = this.column;
        this.material.uniforms.uSince.value = this.since / SAMPLE_SECONDS;
        this.headAttribute.needsUpdate = true;
        this.lookAttribute.needsUpdate = true;
    }

    clear(): void {
        this.pool.clear();
        this.heads.fill(0);
        this.mesh.visible = false;
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
        this.texture.dispose();
    }
}
