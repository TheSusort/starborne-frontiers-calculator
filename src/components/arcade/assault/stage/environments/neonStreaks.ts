import * as THREE from 'three';

export interface StreakOptions {
    count: number;
    /** Half extents of the box they fill, and its length ahead of the camera. */
    halfWidth: number;
    halfHeight: number;
    length: number;
    /** Half extents of the corridor in the middle that stays empty. */
    clearX: number;
    clearY: number;
    /** Linear HDR colours; each streak mixes the two. */
    colorA: readonly [number, number, number];
    colorB: readonly [number, number, number];
    /** Width in world units. */
    width: number;
    /** Streak length as seconds of flight at the current speed. */
    exposure: number;
    /** World units of slow sideways swirl. */
    swirl: number;
    /** A shared uniform their light is multiplied by. */
    light?: { value: number };
}

export interface Streaks {
    mesh: THREE.Mesh;
    update(distance: number, time: number, speed: number): void;
    dispose(): void;
}

/** Motes that rush past the ship, drawn as thin additive streaks and moved on the GPU. */
export function createStreaks(options: StreakOptions): Streaks {
    const { count, length } = options;
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
        let x = 0;
        let y = 0;
        do {
            x = Math.random() * 2 - 1;
            y = Math.random() * 2 - 1;
        } while (
            Math.hypot(
                (x * options.halfWidth) / options.clearX,
                (y * options.halfHeight) / options.clearY
            ) < 1
        );
        seeds.set(
            [x * options.halfWidth, y * options.halfHeight, Math.random() * length, Math.random()],
            i * 4
        );
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = count;
    const uniforms = {
        uDistance: { value: 0 },
        uTime: { value: 0 },
        uTail: { value: 0 },
        uA: { value: new THREE.Vector3(...options.colorA) },
        uB: { value: new THREE.Vector3(...options.colorB) },
        uLight: options.light ?? { value: 1 },
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
            attribute vec4 seed;
            uniform float uDistance, uTime, uTail, uLight;
            uniform vec3 uA, uB;
            varying vec3 vColor;
            varying vec2 vAt;
            void main() {
                float front = cameraPosition.z - 2.;
                vec3 head = vec3(seed.xy, mod(seed.z + uDistance, ${length.toFixed(1)}) - ${length.toFixed(1)} + front);
                float t = uTime * (.5 + seed.w) + seed.w * 40.;
                head.xy += vec2(sin(t + head.z * .02), cos(t * 1.3 + head.z * .03)) * ${options.swirl.toFixed(2)};
                vec3 tail = head - vec3(0., 0., uTail * (.6 + .8 * seed.w));
                vec4 a = projectionMatrix * viewMatrix * vec4(head, 1.);
                vec4 b = projectionMatrix * viewMatrix * vec4(tail, 1.);
                float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
                vec2 along = (a.xy / a.w - b.xy / b.w) * vec2(aspect, 1.);
                float len = length(along);
                along = len > 1e-5 ? along / len : vec2(0., 1.);
                vec4 p = mix(b, a, position.y);
                float half0 = ${options.width.toFixed(3)} * (.5 + seed.w) * projectionMatrix[1][1] / p.w;
                float drawn = max(half0, .0011);
                vec2 away = vec2(-along.y, along.x) * position.x + along * (position.y * 2. - 1.) * .6;
                p.xy += away * drawn / vec2(aspect, 1.) * p.w;
                gl_Position = p;
                float far = smoothstep(${length.toFixed(1)}, ${(length * 0.55).toFixed(1)}, front - head.z);
                float close = smoothstep(0., 14., front - head.z);
                vColor = mix(uA, uB, step(.6, fract(seed.w * 7.31))) * far * close * clamp(half0 / drawn, 0., 1.) *
                    (.6 + .4 * sin(uTime * 5. * seed.w + seed.z)) * uLight;
                vAt = position.xy;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying vec2 vAt;
            void main() {
                // Multisampling reads a little past a sliver's edge, hence the clamp.
                float across = max(1. - abs(vAt.x), 0.);
                float along = vAt.y * vAt.y * smoothstep(1., .9, vAt.y);
                gl_FragColor = vec4(max(vColor * across * across * along, 0.), 1.);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return {
        mesh,
        update(distance, time, speed) {
            uniforms.uDistance.value = distance % length;
            uniforms.uTime.value = time % 1000;
            uniforms.uTail.value = Math.min(length * 0.35, speed * options.exposure);
        },
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}
