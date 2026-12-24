import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import { NOISE_GLSL } from '../glsl';
import { STAR_DIRECTION, STRIKES, type StormMood, type Strike } from './stormClouds';

/** Length of the stretch of canyon the wreckage repeats over. */
const LOOP = 760;

const COUNT = {
    low: { spires: 16, rubble: 26 },
    medium: { spires: 26, rubble: 60 },
    high: { spires: 34, rubble: 110 },
} as const;

function random(seed: number): () => number {
    let s = seed;
    return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
    };
}

/**
 * A broken needle of rock along +y from 0 to 1, about one unit thick, with flat facets. It stands
 * on a wide foot, or narrows at both ends when `loose`.
 */
function shardGeometry(
    sides: number,
    rings: number,
    seed: number,
    loose: boolean
): THREE.BufferGeometry {
    const rand = random(seed);
    const points: THREE.Vector3[][] = [];
    let driftX = 0;
    let driftZ = 0;
    for (let r = 0; r <= rings; r++) {
        const v = r / rings;
        const taper = loose ? Math.sin(v * Math.PI) ** 0.6 : (1 - v) ** 0.75;
        const thick = Math.max(0, taper) * (0.72 + rand() * 0.5);
        driftX += (rand() - 0.5) * 0.34;
        driftZ += (rand() - 0.5) * 0.34;
        const ring: THREE.Vector3[] = [];
        for (let i = 0; i < sides; i++) {
            const angle = ((i + rand() * 0.55) / sides) * Math.PI * 2;
            const radius = thick * (0.62 + rand() * 0.6);
            ring.push(
                new THREE.Vector3(
                    Math.cos(angle) * radius + driftX,
                    v + (r > 0 && r < rings ? (rand() - 0.5) * 0.09 : 0),
                    Math.sin(angle) * radius + driftZ
                )
            );
        }
        points.push(ring);
    }
    const position: number[] = [];
    const push = (...corners: THREE.Vector3[]) => {
        for (const c of corners) position.push(c.x, c.y, c.z);
    };
    for (let r = 0; r < rings; r++) {
        for (let i = 0; i < sides; i++) {
            const j = (i + 1) % sides;
            push(points[r][i], points[r + 1][i], points[r][j]);
            push(points[r][j], points[r + 1][i], points[r + 1][j]);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
    return geometry;
}

export interface StormSpires {
    group: THREE.Group;
    update(distance: number, time: number): void;
    dispose(): void;
}

/** Black needles that grow out of the canyon walls, and rubble adrift between them. */
export function createStormSpires(
    quality: QualityTier,
    strikes: readonly Strike[],
    mood: StormMood
): StormSpires {
    const counts = COUNT[quality];
    const uniforms = {
        uDistance: { value: 0 },
        uTime: { value: 0 },
        uStar: { value: STAR_DIRECTION },
        uStrikes: { value: strikes.map((s) => s.at) },
        uGlow: { value: strikes.map(() => 0) },
        uLight: mood.light,
        uEvent: mood.event,
        uBar: mood.bar,
    };
    // Blended so that roots and distance dissolve into the clouds, yet solid to what comes after.
    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: true,
        toneMapped: false,
        defines: { GRIT: quality === 'low' ? 0 : 1 },
        vertexShader: /* glsl */ `
            attribute vec4 place, turn;
            /** Thickness, length, spin and how far its foot is sunk in cloud. */
            attribute vec4 build;
            uniform float uDistance, uTime;
            varying vec3 vWorld, vRock;
            varying float vRoot;
            vec3 spin(vec3 v, vec4 q) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
            void main() {
                vec3 p = position * vec3(build.x, build.y, build.x);
                if (build.z > 0.) {
                    p.y -= build.y * .5;
                    float a = uTime * build.z * .5;
                    vec4 q = vec4(normalize(vec3(place.w - .5, .7, build.z - .5)) * sin(a), cos(a));
                    p = spin(p, q);
                }
                p = spin(p, turn);
                vRock = position * vec3(1., build.y / build.x, 1.) + place.w * 31.;
                vec3 at = vec3(place.xy, mod(place.z + uDistance, ${LOOP}.) - ${LOOP - 40}.);
                // Rubble only shows up close, so it is never taken for a ship among the enemies.
                vRoot = mix(smoothstep(-125., -70., at.z), smoothstep(.02, .42, position.y), build.w);
                vWorld = p + at;
                gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uStar;
            uniform float uLight, uEvent, uBar;
            uniform vec4 uStrikes[${STRIKES}];
            uniform float uGlow[${STRIKES}];
            varying vec3 vWorld, vRock;
            varying float vRoot;
            ${NOISE_GLSL}
            void main() {
                vec3 toEye = cameraPosition - vWorld;
                float dist = length(toEye);
                vec3 v = toEye / dist;
                vec3 n = cross(dFdx(vWorld), dFdy(vWorld));
                n /= max(length(n), 1e-9);
                if (dot(n, v) < 0.) n = -n;
                #if GRIT == 1
                float grit = fbm3(vRock * 2.6);
                n += (vec3(grit, fbm3(vRock * 2.6 + 9.), fbm3(vRock * 2.6 + 17.)) - .45) * .55;
                n /= max(length(n), 1e-6);
                #else
                float grit = .45;
                #endif
                vec3 col = vec3(.0060, .0030, .0042) * (.6 + grit);
                float facing = clamp(1. - dot(n, v), 0., 1.);
                float graze = facing * facing * facing;
                float sun = max(dot(n, uStar) + .18, 0.);
                // The star's fire along their edges; once it is dead, a thread of dull red.
                vec3 fire = mix(vec3(1.5, .20, .055) * uLight, vec3(.20, .010, .007), uEvent) * (1. + .5 * uBar);
                col += fire * (sun * sun * .55 + graze * max(dot(n, uStar) + .55, 0.) * .60);
                col += vec3(.10, .008, .012) * max(-n.y, 0.) * .5 * uLight;
                for (int k = 0; k < ${STRIKES}; k++) {
                    vec3 to = uStrikes[k].xyz - vWorld;
                    float d2 = dot(to, to);
                    float fall = uGlow[k] / (1. + d2 / (uStrikes[k].w * uStrikes[k].w) * 4.);
                    col += vec3(1.5, .55, .48) * fall * (.12 + max(dot(n, to / sqrt(d2 + 1e-3)), 0.));
                }
                // The clouds behind swallow whatever is far away or rooted in them.
                float depth = dist * .0036;
                float seen = clamp(exp(-depth * depth) * vRoot * smoothstep(2., 16., dist), 0., 1.);
                if (seen < .01) discard;
                gl_FragColor = vec4(max(col, 0.), seen);
            }`,
    });

    const rand = random(17);
    const build = (shape: THREE.BufferGeometry, count: number, rubble: boolean) => {
        const place = new Float32Array(count * 4);
        const turn = new Float32Array(count * 4);
        const size = new Float32Array(count * 4);
        const up = new THREE.Vector3(0, 1, 0);
        const lean = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        const roll = new THREE.Quaternion();
        for (let i = 0; i < count; i++) {
            const side = i % 2 === 0 ? -1 : 1;
            const z = ((i + rand() * 0.8) / count) * LOOP;
            if (rubble) {
                const angle = rand() * Math.PI * 2;
                const out = 1 + rand() ** 1.4 * 1.1;
                place.set(
                    [Math.cos(angle) * 40 * out, 4 + Math.sin(angle) * 27 * out, z, rand()],
                    i * 4
                );
                lean.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
                const thick = 0.35 + rand() ** 3 * 2.6;
                size.set([thick, thick * (2 + rand() * 2.5), 0.2 + rand() * 0.8, 0], i * 4);
            } else {
                // From the floor on most turns, from the ceiling on others.
                const down = i % 5 === 3;
                const x = side * (44 + rand() * 46);
                place.set([x, down ? 74 : -58 - rand() * 10, z, rand()], i * 4);
                lean.set(
                    -side * (rand() * 0.34 - 0.06),
                    down ? -1 : 1,
                    (rand() - 0.5) * 0.7
                ).normalize();
                const tall = 50 + rand() ** 1.5 * 62;
                size.set([5 + rand() * 6.5, down ? tall * 0.7 : tall, 0, 1], i * 4);
            }
            quaternion.setFromUnitVectors(up, lean);
            roll.setFromAxisAngle(up, rand() * 6.28);
            quaternion.multiply(roll);
            turn.set([quaternion.x, quaternion.y, quaternion.z, quaternion.w], i * 4);
        }
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', shape.attributes.position);
        geometry.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
        geometry.setAttribute('turn', new THREE.InstancedBufferAttribute(turn, 4));
        geometry.setAttribute('build', new THREE.InstancedBufferAttribute(size, 4));
        geometry.instanceCount = count;
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = -50;
        return mesh;
    };
    const needles = shardGeometry(7, 9, 5, false);
    const lumps = shardGeometry(6, 4, 23, true);
    const meshes = [build(needles, counts.spires, false), build(lumps, counts.rubble, true)];
    const group = new THREE.Group();
    group.add(...meshes);
    return {
        group,
        update(distance, time) {
            uniforms.uDistance.value = distance % LOOP;
            uniforms.uTime.value = time % 4000;
            strikes.forEach((s, i) => {
                uniforms.uGlow.value[i] = s.glow;
            });
        },
        dispose() {
            needles.dispose();
            lumps.dispose();
            for (const mesh of meshes) mesh.geometry.dispose();
            material.dispose();
        },
    };
}

export interface StormBolts {
    mesh: THREE.Mesh;
    update(reducedMotion: boolean): void;
    dispose(): void;
}

/** A forked thread of light inside the cloud at every strike, thin and far off to the side. */
export function createStormBolts(strikes: readonly Strike[]): StormBolts {
    const SEGMENTS = 22;
    const strands: [start: number, spread: number][] = [
        [0, 0],
        [0.32, 0.42],
        [0.55, -0.5],
    ];
    const position: number[] = [];
    const strand: number[] = [];
    const index: number[] = [];
    strands.forEach(([start, spread]) => {
        const first = position.length / 3;
        for (let i = 0; i <= SEGMENTS; i++) {
            const v = start + (1 - start) * (i / SEGMENTS) * (spread === 0 ? 1 : 0.6);
            position.push(-1, v, 0, 1, v, 0);
            strand.push(start, spread, start, spread);
            if (i < SEGMENTS) {
                const a = first + i * 2;
                index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
        }
    });
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('strand', new THREE.BufferAttribute(new Float32Array(strand), 2));
    geometry.setIndex(index);
    geometry.setAttribute(
        'slot',
        new THREE.InstancedBufferAttribute(new Float32Array(strikes.map((_, i) => i)), 1)
    );
    geometry.instanceCount = strikes.length;
    const uniforms = {
        uStrikes: { value: strikes.map((s) => s.at) },
        uGlow: { value: strikes.map(() => 0) },
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
            attribute vec2 strand;
            attribute float slot;
            uniform vec4 uStrikes[${STRIKES}];
            uniform float uGlow[${STRIKES}];
            varying vec2 vAt;
            varying float vGlow;
            float h1(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
            vec2 path(float v, float seed) {
                vec2 o = vec2(0.);
                float a = 15.;
                for (int k = 0; k < 4; k++) {
                    float x = v * (3. * exp2(float(k))) + seed * 17.;
                    float i = floor(x), f = x - i;
                    o += (vec2(mix(h1(i), h1(i + 1.), f), mix(h1(i + 51.), h1(i + 52.), f)) - .5) * a;
                    a *= .55;
                }
                return o;
            }
            void main() {
                int i = int(slot + .5);
                vec4 s = uStrikes[i];
                float seed = floor(s.x + s.y * 3.) + slot * 5.;
                float off = position.y - strand.x;
                vec2 o = path(position.y, seed);
                if (strand.y != 0.) o += (path(position.y, seed + 40.) - path(strand.x, seed + 40.)) + vec2(strand.y * off * 75., 0.);
                vec3 p = s.xyz + vec3(o.x, (.5 - position.y) * 78., o.y);
                float thin = mix(1., .5, step(.01, abs(strand.y))) * (1. - .7 * off);
                vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.);
                float half0 = 4.5 * thin * projectionMatrix[1][1] / clip.w;
                clip.x += position.x * max(half0, .009) * clip.w * projectionMatrix[0][0] / projectionMatrix[1][1];
                gl_Position = clip;
                vAt = vec2(position.x, position.y);
                vGlow = uGlow[i] * thin;
            }`,
        fragmentShader: /* glsl */ `
            varying vec2 vAt;
            varying float vGlow;
            void main() {
                float x = clamp(abs(vAt.x), 0., 1.);
                float ends = smoothstep(0., .18, vAt.y) * smoothstep(1., .8, vAt.y);
                float g = smoothstep(.12, .8, vGlow);
                float halo = (1. - x) * (1. - x);
                float core = smoothstep(.24, .08, x);
                vec3 col = (vec3(2.8, 1.5, 1.35) * core + vec3(.9, .10, .08) * halo * halo) * ends * g;
                gl_FragColor = vec4(max(col, 0.), 1.);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -60;
    return {
        mesh,
        update(reducedMotion) {
            strikes.forEach((s, i) => {
                uniforms.uGlow.value[i] = reducedMotion ? 0 : s.glow;
            });
        },
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}
