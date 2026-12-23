import * as THREE from 'three';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import { NOISE_GLSL } from '../glsl';
import {
    Batch,
    GeometryKit,
    HAZARD,
    clamp01,
    idHash,
    solidMaterial,
    type Part,
    type PropKit,
    type PropPart,
} from './propsShared';

const CAPACITY = 8;
/** Half the girder's length at `half` = 1: past the edges of the view from where spars appear. */
const REACH = 117.5;
/** Length of one truss bay, and the spacing of the warning lamps. */
const BAY = 2.5;
const LAMP_EVERY = 2;
/** Out to here the girder is bare; the hull it was torn from hangs on beyond, out of reach. */
const CLEAR = 30;

type P3 = readonly [number, number, number];

/** The girder runs along x and fills -1..1 in y and z. */
function girderGeometry(low: boolean): THREE.BufferGeometry {
    const kit = new GeometryKit();
    let draw = 0;
    const rnd = (lo: number, hi: number) => lo + idHash(++draw, 5) * (hi - lo);
    const steel = (tone: number): Part => [0, tone, 0, 0];
    const bays = Math.floor((REACH * 2) / BAY);
    const C = 0.84;
    const corners: readonly (readonly [number, number])[] = [
        [C, C],
        [-C, C],
        [-C, -C],
        [C, -C],
    ];
    // Four chords, in lengths that no longer quite line up.
    for (const [y, z] of corners) {
        let x = -REACH;
        while (x < REACH) {
            const next = Math.min(REACH, x + BAY * Math.round(rnd(3, 7)));
            const dy = rnd(-0.04, 0.04);
            const dz = rnd(-0.04, 0.04);
            const tone = rnd(0.75, 1.15);
            kit.bar([x, y + dy, z + dz], [next - 0.06, y - dy, z - dz], 0.32, 0.32, steel(tone));
            kit.bar([next - 0.2, y, z], [next + 0.2, y, z], 0.4, 0.4, steel(0.6));
            x = next;
        }
    }
    // A spine with the last current still running through it.
    kit.bar([-REACH, 0, 0], [REACH, 0, 0], 0.42, 0.42, steel(0.45));
    for (let i = 0; i < bays; i++) {
        const x0 = -REACH + i * BAY;
        const x1 = x0 + BAY;
        for (let f = 0; f < 4; f++) {
            const [ya, za] = corners[f];
            const [yb, zb] = corners[(f + 1) % 4];
            if (rnd(0, 1) < 0.93) kit.bar([x0, ya, za], [x0, yb, zb], 0.17, 0.17, steel(0.9));
            // The back of the truss is only seen through the front.
            if (low && f === 2) continue;
            const roll = rnd(0, 1);
            const flip = (i + f) % 2 === 0;
            const a: P3 = flip ? [x0, ya, za] : [x0, yb, zb];
            const b: P3 = flip ? [x1, yb, zb] : [x1, ya, za];
            if (roll < 0.8) {
                kit.bar(a, b, 0.12, 0.12, steel(0.8));
            } else if (roll < 0.92) {
                // Snapped: half a brace, bent out of line.
                const k = rnd(0.35, 0.6);
                const bent: P3 = [
                    a[0] + (b[0] - a[0]) * k,
                    (a[1] + (b[1] - a[1]) * k) * 1.06,
                    (a[2] + (b[2] - a[2]) * k) * 1.06,
                ];
                kit.bar(a, bent, 0.12, 0.12, steel(0.8));
            }
        }
        // Torn plating, most of it on the face the ship flies at.
        const plated = rnd(0, 1);
        if (plated < 0.58) plate(kit, x0, rnd(0.6, 1.9) * BAY, 1, rnd, plated < 0.2 ? 1 : 0.001);
        if (rnd(0, 1) < 0.3) plate(kit, x0, rnd(0.6, 1.6) * BAY, 2, rnd, 0.001);
        if (rnd(0, 1) < 0.24) plate(kit, x0, rnd(0.6, 1.6) * BAY, 3, rnd, 0.001);
        if (i % LAMP_EVERY === 0) {
            for (const y of [1, -1]) {
                kit.bar([x0, y * 0.9, 0.86], [x0, y * 0.9, 1.03], 0.34, 0.2, steel(0.4));
                kit.add(
                    new THREE.BoxGeometry(0.26, 0.13, 0.05),
                    [3, 0.2, x0, 0],
                    new THREE.Matrix4().makeTranslation(x0, y * 0.9, 1.05)
                );
            }
        }
    }
    // Light strips mark both edges of what the ship can hit.
    for (const y of [1, -1]) {
        let x = -REACH;
        while (x < REACH) {
            const next = Math.min(REACH, x + rnd(3, 11));
            if (rnd(0, 1) < 0.8) {
                const at = 0.99 * y;
                kit.bar([x, at, C + 0.1], [next - 0.3, at, C + 0.1], 0.05, 0.05, [0.7, 0.1, x, 0]);
            }
            x = next;
        }
    }
    for (const side of [-1, 1]) wreckage(kit, side, rnd, low);
    return kit.build();
}

/** A sheet of hull with one torn edge. `face` 1 looks at the ship, 2 up and 3 down. Its heat
 *  channel marks painted sheets. */
function plate(
    kit: GeometryKit,
    x: number,
    length: number,
    face: 1 | 2 | 3,
    rnd: (lo: number, hi: number) => number,
    paint: number
): void {
    const place = (u: number, v: number, out: number): P3 => {
        if (face === 1) return [u, v, 0.98 + out];
        return face === 2 ? [u, 0.98 + out * 0.2, -v] : [u, -0.98 - out * 0.2, v];
    };
    const part: Part = [0, rnd(0.85, 1.35), 0, paint];
    const steps = 6;
    const lift = rnd(0, 0.16);
    const top = rnd(0.55, 0.93);
    const bottom = rnd(-0.93, -0.2);
    let low = bottom;
    for (let i = 0; i < steps; i++) {
        const u0 = x + (length * i) / steps;
        const u1 = x + (length * (i + 1)) / steps;
        const next = i === steps - 1 ? rnd(0, 0.5) : bottom + rnd(-0.05, 0.4);
        const o0 = lift * (i / steps) ** 2;
        const o1 = lift * ((i + 1) / steps) ** 2;
        const a = place(u0, low, o0);
        const b = place(u1, next, o1);
        const c = place(u1, top, o1);
        const d = place(u0, top, o0);
        kit.quad(a, b, c, d, part);
        const back = (p: P3): P3 => [p[0], p[1] * 0.965, p[2] * 0.965];
        kit.quad(back(d), back(c), back(b), back(a), [0, 0.4, 0, 0]);
        kit.quad(back(a), back(b), b, a, [0, 1.6, 0, 0]);
        kit.quad(d, c, back(c), back(d), [0, 1.2, 0, 0]);
        low = next;
    }
}

/** The ship the girder was torn from: broken frames and hull plates round it, far outside. */
function wreckage(
    kit: GeometryKit,
    side: number,
    rnd: (lo: number, hi: number) => number,
    low: boolean
): void {
    let x = CLEAR + rnd(2, 9);
    while (x < REACH - 14) {
        const frames = Math.round(rnd(2, 5));
        const spacing = rnd(3.4, 5);
        const radius = rnd(4, 8.5);
        const start = rnd(0, Math.PI * 2);
        const sweep = rnd(2.6, 5.4);
        const steps = low ? 9 : 14;
        for (let f = 0; f < frames; f++) {
            const fx = side * (x + f * spacing);
            const from = start + rnd(-0.25, 0.25);
            const to = from + sweep * rnd(0.75, 1);
            const ring = (r: number, a: number, dx: number): P3 => [
                fx + dx,
                Math.cos(a) * r,
                Math.sin(a) * r,
            ];
            for (let i = 0; i < steps; i++) {
                const a = from + ((to - from) * i) / steps;
                const b = from + ((to - from) * (i + 1)) / steps;
                kit.bar(ring(radius, a, 0), ring(radius, b, 0), 0.42, 0.7, steelOf(0.75));
                if (i % 5 === 1) kit.bar([fx, 0, 0], ring(radius, a, 0), 0.22, 0.22, steelOf(0.6));
                // Hull plating holds on between some frames.
                if (f < frames - 1 && rnd(0, 1) < 0.52) {
                    const wide = side * spacing * rnd(0.7, 1);
                    const p = [
                        ring(radius + 0.3, a, 0),
                        ring(radius + 0.3, b, 0),
                        ring(radius + 0.3 + rnd(0, 0.5), b, wide),
                        ring(radius + 0.3 + rnd(0, 0.5), a, wide),
                    ] as const;
                    const part: Part = [0, rnd(0.7, 1.3), 0, 0.001];
                    kit.quad(p[0], p[1], p[2], p[3], part);
                    kit.quad(p[3], p[2], p[1], p[0], part);
                    if (rnd(0, 1) < 0.16) {
                        const inset = (k: number): P3 => ring(radius + 0.5, a + (b - a) * k, 0);
                        kit.bar(inset(0.2), inset(0.8), 0.1, 0.24, [0.5, 0.2, fx, 0]);
                    }
                }
            }
        }
        x += frames * spacing + rnd(3, 16);
    }
}

const steelOf = (tone: number): Part => [0, tone, 0, 0];

const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);
const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(Z, Math.PI);

/** How brightly the lamp at `x` along a girder burns: a light that runs outwards in both
 *  directions. The shader draws the same wave. */
const chase = (x: number, time: number) =>
    (0.5 + 0.5 * Math.sin(Math.abs(x) * 0.42 - time * 9)) ** 6;

/** Girders right across the arena, lit from end to end so they read long before they arrive. */
export function createSpars(props: PropKit): PropPart {
    const uAlarm = { value: 1 };
    const batch = new Batch(
        girderGeometry(props.low),
        solidMaterial(props, {
            key: `spar-${props.low ? 'low' : 'full'}`,
            color: 0xa9b0ba,
            metalness: 0.45,
            roughness: 0.55,
            envMapIntensity: 1.5,
            uniforms: { uHot: { value: HAZARD }, uAlarm },
            pars: `uniform vec3 uHot; uniform float uAlarm; ${NOISE_GLSL}`,
            surface: /* glsl */ `
                vec3 q = vObj * vec3(.7, 1., 1.) + vFx.w * 9.;
                float rust = ${props.low ? 'vnoise(q * 1.3)' : 'fbm3(q * 1.6) * 1.15'};
                float burnt = smoothstep(.45, .7, vnoise(vObj * vec3(.11, .3, .3) + vFx.w * 5.));
                diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.95, .5, .3), smoothstep(.45, .8, rust));
                diffuseColor.rgb *= (.55 + .8 * rust) * (1. - .4 * burnt);
                if (vPart.w > .5) {
                    // Worn hazard stripes.
                    float stripe = smoothstep(-.06, .06, sin((vObj.x + vObj.y) * 5.2));
                    float worn = smoothstep(.62, .4, rust);
                    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.02), vec3(.75, .36, .03), stripe), worn * .85);
                }
                if (vPart.w > 0.) {
                    vec2 cut = abs(fract(vObj.xy * vec2(.8, 1.1)) - .5);
                    diffuseColor.rgb *= 1. - .5 * smoothstep(.475, .495, max(cut.x, cut.y));
                }
                roughnessFactor = clamp(roughnessFactor + .3 * (rust - .4), .2, 1.);
                metalnessFactor *= 1. - .6 * smoothstep(.45, .8, rust);`,
            glow: /* glsl */ `
                float near = vFx.x;
                float run = pow(.5 + .499 * sin(abs(vPart.z) * .42 - uTime * 9. * uAlarm), 6.);
                glow = uHot * vPart.x * (.35 + .5 * near + (1.1 + 1.6 * near) * run);
                // The lamps rake the steel round them, and the edges catch the danger colour.
                float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
                float wave = pow(.5 + .499 * sin(abs(vObj.x) * .42 - uTime * 9. * uAlarm), 4.);
                float skin = smoothstep(.55, 1., abs(vObj.y)) * step(length(vObj.yz), 1.6);
                glow += uHot * step(vPart.x, 0.) * vPart.y * skin * (.03 + .16 * near) * (.3 + wave);
                glow += uAccent * pow(1. - facing, 3.) * .1 * step(vPart.x, 0.);`,
        }),
        CAPACITY
    );
    return {
        group: batch.mesh,
        update(state: AssaultState, { time, camera, reducedMotion }: Frame) {
            batch.begin();
            uAlarm.value = reducedMotion ? 0.25 : 1;
            for (const spar of state.spars) {
                const flat = spar.axis === 'horizontal';
                const seed = idHash(spar.id);
                const near = clamp01(1 + spar.z / 190) ** 1.5;
                at.set(flat ? 0 : spar.at, flat ? spar.at : 0, spar.z);
                turn.identity();
                if (!flat) turn.setFromAxisAngle(Z, Math.PI / 2);
                // Either end round, so two girders in a row differ; the lamps keep facing the ship.
                if (seed < 0.5) turn.multiply(HALF_TURN);
                batch.place(at, turn, spar.half, near, 0, 0, seed);
                // Lamps show from the other end of the sector.
                const view =
                    (camera.position.z - spar.z) * 0.6 * (flat ? Math.max(1, camera.aspect) : 1) +
                    16;
                const alarm = time * (reducedMotion ? 0.25 : 1);
                const step = BAY * LAMP_EVERY * (props.low ? 2 : 1);
                for (let along = -REACH; along <= REACH; along += step) {
                    const x = along * spar.half;
                    if (Math.abs(x) > view) continue;
                    const light = (0.7 + 1.6 * chase(along, alarm)) * (2.2 - 1.1 * near);
                    for (let k = -1; k <= 1; k += 2) {
                        const across = spar.at + k * 0.9 * spar.half;
                        props.halos.add(
                            flat ? x : across,
                            flat ? across : x,
                            spar.z + 1.06 * spar.half,
                            1.1,
                            HAZARD,
                            light
                        );
                    }
                }
            }
            batch.end();
        },
        clear() {
            batch.begin();
            batch.end();
        },
        dispose: () => batch.dispose(),
    };
}
