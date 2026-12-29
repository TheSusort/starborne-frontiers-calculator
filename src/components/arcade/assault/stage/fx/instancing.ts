import * as THREE from 'three';

/** Attribute names and their float counts, in buffer order. */
export type Layout = Readonly<Record<string, number>>;

const strideOf = (layout: Layout) => Object.values(layout).reduce((sum, n) => sum + n, 0);

function attach(geometry: THREE.InstancedBufferGeometry, layout: Layout, capacity: number) {
    const stride = strideOf(layout);
    const buffer = new THREE.InstancedInterleavedBuffer(
        new Float32Array(capacity * stride),
        stride
    );
    buffer.setUsage(THREE.DynamicDrawUsage);
    let offset = 0;
    for (const [name, size] of Object.entries(layout)) {
        geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset));
        offset += size;
    }
    return buffer;
}

/**
 * Instances that live on their own once written: the shader moves them from their birth values.
 * The pool is a ring, so a full one overwrites its oldest, and only what was written since the
 * last frame is uploaded. A birth time may lie in the future.
 */
export class RingPool {
    readonly data: Float32Array;
    readonly stride: number;
    private readonly buffer: THREE.InstancedInterleavedBuffer;
    private next = 0;
    private dirty = 0;
    private lastDeath = -1;

    constructor(
        geometry: THREE.InstancedBufferGeometry,
        layout: Layout,
        readonly capacity: number
    ) {
        this.buffer = attach(geometry, layout, capacity);
        this.data = this.buffer.array as Float32Array;
        this.stride = this.buffer.stride;
        geometry.instanceCount = capacity;
        this.clear();
    }

    /** Offset in `data` of the instance to write, which stays alive until `death`. */
    claim(death: number): number {
        const at = this.next * this.stride;
        this.next = (this.next + 1) % this.capacity;
        this.dirty = Math.min(this.capacity, this.dirty + 1);
        if (death > this.lastDeath) this.lastDeath = death;
        return at;
    }

    /** Uploads what is new; false while nothing in the pool is alive. */
    flush(now: number): boolean {
        if (this.dirty > 0) {
            const first = this.next - this.dirty;
            const { buffer, stride } = this;
            if (first >= 0) {
                buffer.addUpdateRange(first * stride, this.dirty * stride);
            } else {
                buffer.addUpdateRange((first + this.capacity) * stride, -first * stride);
                if (this.next > 0) buffer.addUpdateRange(0, this.next * stride);
            }
            buffer.needsUpdate = true;
            this.dirty = 0;
        }
        return now < this.lastDeath;
    }

    clear(): void {
        this.data.fill(0);
        this.next = 0;
        this.dirty = this.capacity;
        this.lastDeath = -1;
    }
}

/** Instances written afresh every frame. A full batch drops what comes after. */
export class Batch {
    readonly data: Float32Array;
    readonly stride: number;
    count = 0;
    private readonly buffer: THREE.InstancedInterleavedBuffer;

    constructor(
        private readonly geometry: THREE.InstancedBufferGeometry,
        layout: Layout,
        readonly capacity: number
    ) {
        this.buffer = attach(geometry, layout, capacity);
        this.data = this.buffer.array as Float32Array;
        this.stride = this.buffer.stride;
    }

    /** Offset in `data` of the next instance, or -1 when the batch is full. */
    claim(): number {
        return this.count < this.capacity ? this.count++ * this.stride : -1;
    }

    /** Uploads the frame's instances; false when there are none. */
    flush(): boolean {
        this.geometry.instanceCount = this.count;
        if (this.count === 0) return false;
        this.buffer.clearUpdateRanges();
        this.buffer.addUpdateRange(0, this.count * this.stride);
        this.buffer.needsUpdate = true;
        return true;
    }
}

/**
 * The strip every streak and sprite is drawn on. `position.x` runs -1..1 across; `position.y` is
 * -1 at the end of the tail's cap, 0 at the tail, 1 at the head and 2 at the end of its cap.
 */
export function stripGeometry(): THREE.InstancedBufferGeometry {
    const geometry = new THREE.InstancedBufferGeometry();
    const position: number[] = [];
    const index: number[] = [];
    for (let row = -1; row <= 2; row++) position.push(-1, row, 0, 1, row, 0);
    for (let i = 0; i < 6; i += 2) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    return geometry;
}

/** A mesh for shader-placed geometry: never culled, never sorted by its origin. */
export function fxMesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    order: number
): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = order;
    return mesh;
}

/** Colour output is premultiplied: alpha 0 adds light, alpha 1 covers what is behind. */
export const PREMULTIPLIED = {
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
} as const;

/** Uniforms every effect reads, shared by reference. */
export interface FxUniforms {
    uTime: { value: number };
    /** Width of one pixel, one unit in front of the camera. */
    uPx: { value: number };
    uNoise: { value: THREE.Data3DTexture | THREE.Texture | null };
    /** 1 when the picture should not strobe or flicker. */
    uCalm: { value: number };
    [name: string]: THREE.IUniform;
}

/**
 * `capsule` places a strip corner around the segment from `t` to `h` (view space, with radii) so
 * that it covers the segment's round-ended outline from any angle, end-on included. `local` is
 * (across * radius, along, radius); `capsuleAt` turns it into (distance 0..1, along 0..1).
 */
export const CAPSULE_GLSL = /* glsl */ `
vec4 capsule(vec3 h, float rh, vec3 t, float rt, vec2 corner, out vec3 local) {
    const float NEAR = -.5;
    local = vec3(0., 0., 1.);
    if (h.z > NEAR && t.z > NEAR) return vec4(2., 2., 2., 1.);
    if (h.z > NEAR) h = mix(t, h, (NEAR - t.z) / (h.z - t.z));
    if (t.z > NEAR) t = mix(h, t, (NEAR - h.z) / (t.z - h.z));
    vec2 d = h.xy / -h.z - t.xy / -t.z;
    float len = length(d);
    d = len > 1e-6 ? d / len : vec2(0., 1.);
    bool head = corner.y > .5;
    vec3 base = head ? h : t;
    float r = head ? rh : rt;
    float cap = corner.y < 0. ? -1. : corner.y > 1. ? 1. : 0.;
    base.xy += (vec2(d.y, -d.x) * corner.x + d * cap) * r;
    local = vec3(corner.x * r, corner.y, r);
    return projectionMatrix * vec4(base, 1.);
}
`;
export const CAPSULE_FRAG_GLSL = /* glsl */ `
vec2 capsuleAt(vec3 local) {
    float cap = local.y < 0. ? local.y : max(0., local.y - 1.);
    return vec2(length(vec2(local.x / local.z, cap)), clamp(local.y, 0., 1.));
}
`;
