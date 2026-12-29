import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityTier } from '../contracts';
import type { BeatWaves } from './beatWaves';
import type { Blackout } from './blackout';
import { NEON_LIGHT_GLSL, NEON_POWER_GLSL, neonPower } from './neonSky';
import { BEAT_GLSL, GROUND_Y, POST_HEIGHT, POST_SPACING, POST_X } from './neonTerrain';

/** Every n-th pair of posts carries a gate over the runway. */
const GATE_EVERY = 5;
const LOOP = POST_SPACING * GATE_EVERY * 2;

/** A square bar from a to b with its light strip on the runway's side. `glow` marks the strip. */
function bar(a: THREE.Vector2, b: THREE.Vector2, thick: number, inward: THREE.Vector2) {
    const length = a.distanceTo(b) + thick * 0.6;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const parts = [
        new THREE.BoxGeometry(length, thick, thick * 1.7),
        // Short of the corners, where the strips of neighbouring bars would cross.
        new THREE.BoxGeometry(length - thick * 1.05, thick * 0.3, thick * 0.42),
    ].map((g, i) => {
        g.rotateZ(angle);
        const shift = i === 0 ? 0 : thick * 0.52;
        g.translate(
            (a.x + b.x) / 2 + inward.x * shift,
            (a.y + b.y) / 2 + inward.y * shift,
            i === 0 ? 0 : thick * 0.7
        );
        const glow = new Float32Array(g.attributes.position.count).fill(i);
        g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
        return g;
    });
    return parts;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    return geometry;
}

function postGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
        const foot = new THREE.Vector2(side * POST_X, GROUND_Y);
        const top = new THREE.Vector2(side * POST_X, GROUND_Y + POST_HEIGHT);
        parts.push(...bar(foot, top, 0.7, new THREE.Vector2(-side, 0)));
    }
    return merged(parts);
}

function gateGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const ring: [number, number][] = [
        [POST_X + 5, GROUND_Y],
        [POST_X + 13, 14],
        [POST_X - 4, 42],
        [-POST_X + 4, 42],
        [-POST_X - 13, 14],
        [-POST_X - 5, GROUND_Y],
    ];
    const middle = new THREE.Vector2(0, 10);
    for (let i = 0; i < ring.length - 1; i++) {
        const a = new THREE.Vector2(...ring[i]);
        const b = new THREE.Vector2(...ring[i + 1]);
        const normal = new THREE.Vector2(b.y - a.y, a.x - b.x).normalize();
        if (normal.dot(middle.clone().sub(a)) < 0) normal.negate();
        parts.push(...bar(a, b, 2, normal));
    }
    return merged(parts);
}

export interface NeonGates {
    group: THREE.Group;
    update(distance: number, time: number): void;
    dispose(): void;
}

/** Light posts along the runway, and tall gates the ship flies through. Each flares as a front of
 *  the beat passes it. */
export function createNeonGates(
    quality: QualityTier,
    blackout: Blackout,
    beat: BeatWaves
): NeonGates {
    const uniforms = {
        ...neonPower(blackout),
        uDistance: { value: 0 },
        uTime: { value: 0 },
        uPulses: beat.fronts,
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        toneMapped: false,
        vertexShader: /* glsl */ `
            attribute float glow;
            /** Place along the runway, and how pink the light turns towards the top. */
            attribute vec2 post;
            uniform float uDistance;
            varying vec3 vWorld;
            varying float vGlow, vTint;
            varying vec2 vAt;
            void main() {
                vGlow = glow; vTint = post.y;
                vWorld = position;
                vAt = vec2(fract(post.x * .0137 + post.y * .31), mod(post.x + uDistance, ${LOOP}.) - ${LOOP - POST_SPACING / 2}.);
                vWorld.z += mod(post.x + uDistance, ${LOOP}.) - ${LOOP - POST_SPACING / 2}.;
                gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            varying vec3 vWorld;
            varying float vGlow, vTint;
            /** The post's seed and depth. */
            varying vec2 vAt;
            ${NEON_LIGHT_GLSL}
            ${NEON_POWER_GLSL}
            ${BEAT_GLSL}
            void main() {
                float dist = length(vWorld - cameraPosition);
                float h = clamp((vWorld.y - ${GROUND_Y}.) / ${POST_HEIGHT}., 0., 1.);
                float pulse = pulseAt(vAt.y, 34.);
                float left = uSet > 0. ? power(vAt.x, 1. + vAt.y / 640.) : 1.;
                vec3 light = mix(vec3(.10, 1.1, 1.9), vec3(1.9, .14, .85), h * vTint) * (.92 + 1.1 * pulse);
                // A dead tube still glimmers from inside, and a beat runs through it.
                light = mix(vec3(.62, .030, .012) * (.28 + 1.1 * pulse), light * uLight, left);
                vec3 col = mix(vec3(.010, .007, .028) * uLight, light, clamp(vGlow, 0., 1.));
                float depth = dist * .0030;
                float air = 1. - exp(-depth * depth);
                gl_FragColor = vec4(max(mix(col, hazeColor(normalize(vWorld - cameraPosition)) * uLight, air), 0.), 1.);
            }`,
    });
    const instanced = (source: THREE.BufferGeometry, places: number[], tint: number) => {
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.index = source.index;
        geometry.setAttribute('position', source.attributes.position);
        geometry.setAttribute('glow', source.attributes.glow);
        const data = new Float32Array(places.flatMap((z) => [z, tint]));
        geometry.setAttribute('post', new THREE.InstancedBufferAttribute(data, 2));
        geometry.instanceCount = places.length;
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        return mesh;
    };
    const post = postGeometry();
    const gate = gateGeometry();
    const posts: number[] = [];
    const gates: number[] = [];
    for (let i = 0; i < GATE_EVERY * 2; i++) {
        if (i % GATE_EVERY === 0) gates.push(i * POST_SPACING);
        if (quality !== 'low' || i % 2 === 0) posts.push(i * POST_SPACING);
    }
    const meshes = [instanced(post, posts, 1), instanced(gate, gates, 0.12)];
    const group = new THREE.Group();
    group.add(...meshes);
    return {
        group,
        update(distance, time) {
            uniforms.uDistance.value = distance % LOOP;
            uniforms.uTime.value = time % 1000;
        },
        dispose() {
            post.dispose();
            gate.dispose();
            for (const mesh of meshes) mesh.geometry.dispose();
            material.dispose();
        },
    };
}
