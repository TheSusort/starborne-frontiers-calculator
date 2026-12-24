import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import { GROUND_Y } from './neonTerrain';
import type { Blackout } from './blackout';
import { NEON_LIGHT_GLSL, NEON_POWER_GLSL, neonPower } from './neonSky';

/** Length of the stretch of land the near towers repeat over. */
const TOWER_LOOP = 1500;

const COUNT = {
    low: { skyline: 90, towers: 8 },
    medium: { skyline: 170, towers: 12 },
    high: { skyline: 260, towers: 16 },
} as const;

function random(seed: number): () => number {
    let s = seed;
    return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
    };
}

export interface NeonCity {
    group: THREE.Group;
    update(distance: number, time: number): void;
    dispose(): void;
}

/** A megacity on the horizon either side of the sun, and lone monoliths that stream by. `bar`
 *  lights up its roof lines. */
export function createNeonCity(
    quality: QualityTier,
    blackout: Blackout,
    bar: { value: number }
): NeonCity {
    const counts = COUNT[quality];
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const uniforms = {
        ...neonPower(blackout),
        uDistance: { value: 0 },
        uTime: { value: 0 },
        uBar: bar,
    };

    const build = (far: boolean, count: number) => {
        const rand = random(far ? 7 : 91);
        const place = new Float32Array(count * 4);
        const size = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
            const side = i % 2 === 0 ? -1 : 1;
            if (far) {
                const out = rand() ** 1.25;
                const x = side * (560 + out * 2100);
                // Clusters: the skyline swells to a few downtowns.
                const downtown =
                    Math.exp(-(((Math.abs(x) - 1000) / 240) ** 2)) +
                    0.75 * Math.exp(-(((Math.abs(x) - 1900) / 260) ** 2));
                const tall = 50 + rand() ** 2 * 170 + downtown * (220 + rand() ** 2 * 760);
                place.set([x, GROUND_Y, -1700 - rand() * 700, rand()], i * 4);
                size.set([34 + rand() * 62, tall, 34 + rand() * 62, rand()], i * 4);
            } else {
                const x = side * (92 + rand() * 120);
                place.set([x, GROUND_Y, (i / count) * TOWER_LOOP + rand() * 30, rand()], i * 4);
                size.set([9 + rand() * 11, 95 + rand() * 130, 9 + rand() * 11, rand()], i * 4);
            }
        }
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.index = box.index;
        geometry.setAttribute('position', box.attributes.position);
        geometry.setAttribute('normal', box.attributes.normal);
        geometry.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
        geometry.setAttribute('size', new THREE.InstancedBufferAttribute(size, 4));
        geometry.instanceCount = count;
        const material = new THREE.ShaderMaterial({
            uniforms,
            toneMapped: false,
            defines: { FAR: far ? 1 : 0 },
            vertexShader: /* glsl */ `
                attribute vec4 place, size;
                uniform float uDistance;
                varying vec3 vWorld, vNormal;
                varying vec2 vWall;
                varying vec4 vSeed;
                void main() {
                    // Towers step in towards the top.
                    float taper = position.y > .5 ? mix(.55, 1., step(.45, size.w)) : 1.;
                    vec3 p = position * vec3(size.x * taper, size.y, size.z * taper);
                    vec3 at = place.xyz;
                    #if FAR == 0
                    at.z = mod(place.z + uDistance, ${TOWER_LOOP}.) - ${TOWER_LOOP - 40}.;
                    #endif
                    vWorld = p + at;
                    vNormal = normal;
                    vWall = vec2(abs(normal.x) > .5 ? p.z : p.x, p.y);
                    vSeed = vec4(place.w, size.w, size.y, size.x);
                    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
                    #if FAR == 1
                    // Behind all land whatever the camera's range, yet still sorted by depth.
                    gl_Position.z = gl_Position.w * (.99996 + .00003 * clamp((gl_Position.w - 1600.) / 1400., 0., 1.));
                    #endif
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime, uBar;
                varying vec3 vWorld, vNormal;
                varying vec2 vWall;
                varying vec4 vSeed;
                ${NEON_LIGHT_GLSL}
                ${NEON_POWER_GLSL}
                float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
                void main() {
                    vec3 view = normalize(vWorld - cameraPosition);
                    float dist = length(vWorld - cameraPosition);
                    #if FAR == 1
                    vec2 pitch = vec2(9., 8.);
                    float bright = 1.35;
                    #else
                    vec2 pitch = vec2(1.15, 1.7);
                    float bright = .95;
                    #endif
                    vec2 w = vWall / pitch + vSeed.xy * 40.;
                    vec2 px = max(fwidth(w), 1e-4);
                    vec2 id = floor(w), f = abs(fract(w) - .5);
                    vec2 pane = smoothstep(vec2(.34, .26) + px * .6, vec2(.34, .26) - px * .6, f);
                    float fine = clamp(1.3 - max(px.x, px.y), 0., 1.);
                    float floorLit = step(.35, hash21(vec2(id.y, vSeed.x * 91.)));
                    float on = step(.66, hash21(id + vSeed.x * 57.)) * floorLit;
                    float window = mix(.045, pane.x * pane.y * on, fine);
                    vec3 warm = mix(vec3(1., .50, .22), vec3(.25, .75, 1.1), step(.62, vSeed.y));
                    warm = mix(warm, vec3(1., .18, .55), step(.86, vSeed.x));
                    float wall = 1. - abs(vNormal.y);
                    // A block is a few floors of one tower. The skyline goes dark from its ends
                    // towards the middle, the towers along the valley from the horizon in.
                    float block = hash21(vec2(floor(id.y / 7.), vSeed.x * 77.));
                    #if FAR == 1
                    float near = .65 * (1. - abs(vWorld.x) / 2600.);
                    #else
                    float near = 1. - dist / 900.;
                    #endif
                    float left = uSet > 0. ? power(block, near) : 1.;
                    vec3 col = vec3(.007, .005, .024);
                    col += vec3(.16, .030, .20) * max(-vNormal.x * sign(vWorld.x), 0.) * .16;
                    col += warm * window * wall * bright * left;

                    // One lit seam per tower, and a beacon breathing on its roof line.
                    float seam = abs(vWall.x - (vSeed.y - .5) * vSeed.w * .5);
                    float spx = fwidth(vWall.x);
                    float strip = smoothstep(.10 * pitch.x + spx, .0, seam) * step(.72, vSeed.x) * wall;
                    float climb = .45 + .55 * smoothstep(.0, 1., sin(vWall.y * 6.283 / vSeed.z - uTime * 1.2 + vSeed.x * 9.));
                    col += warm.bgr * strip * climb * 1.3 * left * (1. + uBar);
                    float roof = smoothstep(vSeed.z - pitch.y * .5, vSeed.z - pitch.y * .2, vWall.y) * wall;
                    float breath = .7 + .3 * sin(uTime * 1.7 + vSeed.x * 40.);
                    col += mix(vec3(1.4, .10, .35), vec3(.10, .80, 1.3), step(.5, vSeed.y)) * roof * step(.35, vSeed.x) *
                        breath * left * (1. + 1.4 * uBar);
                    col *= uLight;
                    // Without power a few roofs keep a red beacon on their batteries.
                    col += vec3(.95, .045, .02) * roof * step(.62, vSeed.x) * breath * breath * (1. - left);

                    #if FAR == 1
                    float air = mix(.90, .34, smoothstep(0., 330., vWorld.y));
                    #else
                    float depth = dist * .0021 * mix(1., .75, clamp(vWall.y / 150., 0., 1.));
                    float air = 1. - exp(-depth * depth);
                    #endif
                    gl_FragColor = vec4(max(mix(col, hazeColor(view) * uLight, clamp(air, 0., 1.)), 0.), 1.);
                }`,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        return mesh;
    };

    const skyline = build(true, counts.skyline);
    const towers = build(false, counts.towers);
    const group = new THREE.Group();
    group.add(skyline, towers);
    return {
        group,
        update(distance, time) {
            uniforms.uDistance.value = distance % TOWER_LOOP;
            uniforms.uTime.value = time;
        },
        dispose() {
            box.dispose();
            for (const mesh of [skyline, towers]) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
        },
    };
}
