import * as THREE from 'three';

const POINTS = 26;
const TRAILS = 2;
/** How fast the vapour falls behind, in units per second. */
const DRIFT = 10;
const SECONDS = 0.34;

/** Two ribbons of light off the ship's wing tips, drawn out by its turns. */
export class WingTrails {
    readonly mesh: THREE.Mesh;
    private readonly geometry = new THREE.BufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    private readonly positions = new Float32Array(POINTS * TRAILS * 2 * 3);
    private readonly shades = new Float32Array(POINTS * TRAILS * 2);
    /** Ring of past tips: x, y and strength, newest at `head`. */
    private readonly past = Array.from({ length: TRAILS }, () => new Float32Array(POINTS * 3));
    private sinceSample = 0;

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
            uniforms: { uColor: { value: new THREE.Color(0xffffff) } },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            vertexShader: /* glsl */ `
                attribute float aShade; varying float vShade;
                void main() { vShade = aShade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor; varying float vShade;
                void main() { gl_FragColor = vec4((uColor * 1.6 + .5) * vShade, 1.); }`,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 3;
    }

    setColor(color: THREE.Color): void {
        (this.material.uniforms.uColor.value as THREE.Color).copy(color);
    }

    /** `strength` 0..1 is how brightly the tips draw now. */
    update(tips: readonly THREE.Vector3[], strength: number, dt: number): void {
        const every = SECONDS / (POINTS - 1);
        this.sinceSample += dt;
        while (this.sinceSample >= every) {
            this.sinceSample -= every;
            for (const p of this.past) p.copyWithin(3, 0, (POINTS - 1) * 3);
        }
        tips.forEach((tip, t) => {
            const p = this.past[t];
            p[0] = tip.x;
            p[1] = tip.y;
            p[2] = strength;
            for (let i = 0; i < POINTS; i++) {
                const age = i === 0 ? 0 : (i - 1) * every + this.sinceSample;
                const share = 1 - i / (POINTS - 1);
                const half = 0.03 * share + 0.004;
                const v = (t * POINTS + i) * 2;
                const z = tip.z + age * DRIFT;
                this.positions.set([p[i * 3], p[i * 3 + 1] - half, z], v * 3);
                this.positions.set([p[i * 3], p[i * 3 + 1] + half, z], v * 3 + 3);
                this.shades[v] = this.shades[v + 1] = p[i * 3 + 2] * share * share;
            }
        });
        this.geometry.attributes.position.needsUpdate = true;
        this.geometry.attributes.aShade.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.geometry.dispose();
        this.material.dispose();
    }
}
