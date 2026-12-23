import * as THREE from 'three';

/** Engine exhausts: a stretched flame along each engine's axis and a flare facing the camera. */
export class Plumes {
    readonly mesh: THREE.Mesh;
    private readonly geometry = new THREE.InstancedBufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    private readonly at: THREE.InstancedBufferAttribute;
    private readonly along: THREE.InstancedBufferAttribute;
    private readonly tint: THREE.InstancedBufferAttribute;
    private count = 0;

    constructor(private readonly capacity = 160) {
        // Two quads: aPart 0 is the flame, 1 the flare.
        const corners = [-1, 0, 1, 0, 1, 1, -1, 1];
        const flare = [-1, -1, 1, -1, 1, 1, -1, 1];
        this.geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(new Float32Array(24), 3)
        );
        this.geometry.setAttribute(
            'aCorner',
            new THREE.Float32BufferAttribute([...corners, ...flare], 2)
        );
        this.geometry.setAttribute(
            'aPart',
            new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1)
        );
        this.geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
        const dynamic = (size: number) => {
            const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
            a.setUsage(THREE.DynamicDrawUsage);
            return a;
        };
        this.at = dynamic(4);
        this.along = dynamic(4);
        this.tint = dynamic(3);
        this.geometry.setAttribute('aAt', this.at);
        this.geometry.setAttribute('aAlong', this.along);
        this.geometry.setAttribute('aTint', this.tint);
        this.material = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 } },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            vertexShader: /* glsl */ `
                attribute vec2 aCorner;
                attribute float aPart;
                attribute vec4 aAt;     // position, width
                attribute vec4 aAlong;  // direction times length, power
                attribute vec3 aTint;
                centroid varying vec2 vCorner;
                flat varying float vPart, vPower, vSeed;
                flat varying vec3 vTint;
                void main() {
                    vCorner = aCorner; vPart = aPart; vPower = aAlong.w; vTint = aTint;
                    vSeed = float(gl_InstanceID) * 3.7;
                    vec4 base = modelViewMatrix * vec4(aAt.xyz, 1.);
                    if (aPart < .5) {
                        vec3 dir = (modelViewMatrix * vec4(aAlong.xyz, 0.)).xyz;
                        vec3 side = normalize(cross(dir, base.xyz) + vec3(1e-5));
                        base.xyz += dir * aCorner.y + side * aCorner.x * aAt.w;
                    } else {
                        base.xy += aCorner * aAt.w * 2.6;
                        base.z += .15;
                    }
                    gl_Position = projectionMatrix * base;
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                centroid varying vec2 vCorner;
                flat varying float vPart, vPower, vSeed;
                flat varying vec3 vTint;
                void main() {
                    float flick = .86 + .14 * sin(uTime * 61. + vSeed) * sin(uTime * 37. + vSeed * 2.);
                    float a; float core;
                    if (vPart < .5) {
                        // Multisampling can carry it a hair past its range, where pow() is undefined.
                        float y = clamp(vCorner.y, 0., 1.);
                        float w = mix(1., .16, y);
                        float x = abs(vCorner.x) / w;
                        float shock = .75 + .25 * sin(y * 34. - uTime * 50.);
                        a = pow(max(0., 1. - x), 1.6) * pow(1. - y, 1.5) * shock;
                        core = pow(max(0., 1. - x * 1.9), 2.) * pow(1. - y, 3.);
                    } else {
                        float r = length(vCorner);
                        a = pow(max(0., 1. - r), 3.) * .55;
                        core = pow(max(0., 1. - r * 3.1), 2.);
                    }
                    vec3 col = vTint * a * 2.2 + vec3(1.) * core * 3.;
                    gl_FragColor = vec4(col * vPower * flick, 1.);
                }`,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 4;
    }

    begin(time: number): void {
        this.count = 0;
        this.material.uniforms.uTime.value = time % 100;
    }

    /** `matrix` places the ship; `length` and `width` are in world units. */
    add(
        engine: THREE.Vector3,
        matrix: THREE.Matrix4,
        color: THREE.Color,
        length: number,
        width: number,
        power: number
    ): void {
        if (this.count >= this.capacity) return;
        const i = this.count++;
        const p = scratch.copy(engine).applyMatrix4(matrix);
        this.at.setXYZW(i, p.x, p.y, p.z, width);
        const d = scratch.set(0, 0, -1).transformDirection(matrix).multiplyScalar(length);
        this.along.setXYZW(i, d.x, d.y, d.z, power);
        this.tint.setXYZ(i, color.r, color.g, color.b);
    }

    end(): void {
        this.geometry.instanceCount = this.count;
        this.mesh.visible = this.count > 0;
        this.at.needsUpdate = true;
        this.along.needsUpdate = true;
        this.tint.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.geometry.dispose();
        this.material.dispose();
    }
}

const scratch = new THREE.Vector3();
