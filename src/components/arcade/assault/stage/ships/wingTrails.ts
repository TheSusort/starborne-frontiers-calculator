import * as THREE from 'three';

const POINTS = 40;
const TRAILS = 2;
/** How fast the vapour falls behind, in units per second. */
const DRIFT = 26;
const SECONDS = 0.42;
/** The least time between two stored points; the first point always sits on the wing tip. */
const STEP = SECONDS / (POINTS - 2);
/** Half the width at the wing tip; it tapers to nothing. */
const HALF_WIDTH = 0.036;

const along = new THREE.Vector3();
const across = new THREE.Vector3();
const toEye = new THREE.Vector3();
const here = new THREE.Vector3();

/** Two ribbons of light off the ship's wing tips, drawn out by its turns. */
export class WingTrails {
    readonly mesh: THREE.Mesh;
    private readonly geometry = new THREE.BufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    private readonly positions = new Float32Array(POINTS * TRAILS * 2 * 3);
    private readonly shades = new Float32Array(POINTS * TRAILS * 2);
    /** Past tips, newest first: x, y, z, strength and age. */
    private readonly past = Array.from({ length: TRAILS }, () => new Float32Array(POINTS * 5));
    private fresh = true;

    constructor() {
        this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        this.geometry.setAttribute('aShade', new THREE.BufferAttribute(this.shades, 1));
        const index: number[] = [];
        for (let t = 0; t < TRAILS; t++) {
            for (let i = 0; i < POINTS - 1; i++) {
                const a = (t * POINTS + i) * 2;
                index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
        }
        this.geometry.setIndex(index);
        this.material = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            vertexShader: /* glsl */ `
                attribute float aShade;
                centroid varying float vShade;
                void main() { vShade = aShade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
            fragmentShader: /* glsl */ `
                centroid varying float vShade;
                void main() {
                    gl_FragColor = vec4(vec3(.42, .82, 1.15) * 2.1 * clamp(vShade, 0., 1.), 1.);
                }`,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 3;
    }

    /** Forgets the past, when the ship has jumped to another place. */
    reset(): void {
        this.fresh = true;
    }

    /** `strength` 0..1 is how brightly the tips draw now. */
    update(tips: readonly THREE.Vector3[], strength: number, dt: number, eye: THREE.Vector3): void {
        tips.forEach((tip, t) => {
            const p = this.past[t];
            if (this.fresh)
                for (let i = 0; i < POINTS; i++) p.set([tip.x, tip.y, tip.z, 0, 9], i * 5);
            for (let i = 0; i < POINTS; i++) {
                p[i * 5 + 2] += dt * DRIFT;
                p[i * 5 + 4] += dt;
            }
            // The point on the tip is laid down for good once it is old enough.
            if (p[9] >= STEP) p.copyWithin(5, 0, (POINTS - 1) * 5);
            p.set([tip.x, tip.y, tip.z, strength, 0], 0);
            for (let i = 0; i < POINTS; i++) {
                const o = i * 5;
                const next = Math.min(POINTS - 1, i + 1) * 5;
                const last = Math.max(0, i - 1) * 5;
                along.set(p[next] - p[last], p[next + 1] - p[last + 1], p[next + 2] - p[last + 2]);
                here.set(p[o], p[o + 1], p[o + 2]);
                across.crossVectors(along, toEye.subVectors(eye, here)).normalize();
                const share = Math.max(0, 1 - p[o + 4] / SECONDS);
                across.multiplyScalar(HALF_WIDTH * share);
                const v = (t * POINTS + i) * 2;
                this.positions.set(
                    [here.x - across.x, here.y - across.y, here.z - across.z],
                    v * 3
                );
                this.positions.set(
                    [here.x + across.x, here.y + across.y, here.z + across.z],
                    v * 3 + 3
                );
                this.shades[v] = this.shades[v + 1] = p[o + 3] * share * share;
            }
        });
        this.fresh = false;
        this.geometry.attributes.position.needsUpdate = true;
        this.geometry.attributes.aShade.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.geometry.dispose();
        this.material.dispose();
    }
}
