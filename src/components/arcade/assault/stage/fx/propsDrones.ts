import * as THREE from 'three';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import {
    Batch,
    GeometryKit,
    SlotPool,
    follow,
    idHash,
    solidMaterial,
    type Part,
    type PropKit,
    type PropPart,
} from './propsShared';

const CAPACITY = 72;
/** How much larger than its geometry a drone is drawn. */
const SIZE = 1.32;

type P2 = readonly [number, number];
type P3 = readonly [number, number, number];

/** A knife-edged wing between a leading and a trailing edge, with light set into the leading one.
 *  `lean` is the angle its plane makes with the horizon. */
function blade(
    kit: GeometryKit,
    root: P2,
    lean: number,
    lead: readonly P2[],
    trail: readonly P2[],
    thickness: number,
    mirror: 1 | -1
): void {
    const c = Math.cos(lean);
    const s = Math.sin(lean);
    const put = ([out, z]: P2, lift: number): P3 => [
        mirror * (root[0] + out * c - lift * s),
        root[1] + out * s + lift * c,
        z,
    ];
    const face = (a: P3, b: P3, d: P3, e: P3, part: Part) =>
        mirror === 1 ? kit.quad(a, b, d, e, part) : kit.quad(e, d, b, a, part);
    const mix = (a: P2, b: P2, t: number): P2 => [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
    ];
    const n = lead.length;
    for (let i = 1; i < n; i++) {
        const u = i / n;
        const thin = (k: number) => thickness * (1 - (0.8 * k) / (n - 1));
        const t0 = thin(i - 1);
        const t1 = thin(i);
        for (const up of [1, -1] as const) {
            const quad = (a: P3, b: P3, d: P3, e: P3, part: Part) =>
                up === 1 ? face(a, b, d, e, part) : face(e, d, b, a, part);
            const strip = (from: number, to: number, h0: number, h1: number, part: Part) => {
                const a0 = mix(lead[i - 1], trail[i - 1], from);
                const a1 = mix(lead[i], trail[i], from);
                const b0 = mix(lead[i - 1], trail[i - 1], to);
                const b1 = mix(lead[i], trail[i], to);
                quad(
                    put(a0, up * h0 * t0),
                    put(a1, up * h0 * t1),
                    put(b1, up * h1 * t1),
                    put(b0, up * h1 * t0),
                    part
                );
            };
            strip(0, 0.14, 0.3, 0.55, [1.7, 0.5, u, 0.02]);
            strip(0.14, 0.42, 0.75, 1, [0, 1.1, u, 0]);
            strip(0.42, 0.46, 0.9, 0.9, [0.9, 0.2, u, 0]);
            strip(0.46, 1, 1, 0.05, [0, 0.65, u, 0]);
        }
        // The blunt lip that shows the light to whoever it flies at.
        const a0 = lead[i - 1];
        const a1 = lead[i];
        face(put(a0, 0.3 * t0), put(a0, -0.3 * t0), put(a1, -0.3 * t1), put(a1, 0.3 * t1), [
            2.3,
            0.5,
            u,
            0.08,
        ]);
    }
}

/** A forked dart about four units long, nose towards +z: two prongs round a burning eye. */
function droneGeometry(): THREE.BufferGeometry {
    const kit = new GeometryKit();
    const section = (z: number, x: number, y: number, w: number, h: number): P3[] => [
        [x + w, y, z],
        [x + w * 0.45, y + h, z],
        [x - w * 0.45, y + h, z],
        [x - w, y, z],
        [x - w * 0.45, y - h, z],
        [x + w * 0.45, y - h, z],
    ];
    kit.loft(
        [
            section(-1.75, 0, 0, 0.16, 0.14),
            section(-1.2, 0, 0, 0.34, 0.27),
            section(-0.35, 0, 0, 0.52, 0.36),
            section(0.12, 0, 0, 0.4, 0.26),
        ],
        [0, 1, 0, 0]
    );
    for (const x of [-1, 1]) {
        kit.loft(
            [
                section(-0.5, x * 0.4, 0, 0.17, 0.24),
                section(0.5, x * 0.52, 0, 0.17, 0.22),
                section(1.35, x * 0.42, 0, 0.11, 0.13),
                section(2.35, x * 0.2, 0, 0.02, 0.02),
            ],
            [0, 1.25, 0, 0]
        );
        kit.bar([x * 0.345, 0, 0.42], [x * 0.17, 0, 2.1], 0.035, 0.05, [2, 0.4, 0.5, 0.06]);
        blade(
            kit,
            [0.42, -0.02],
            -0.42,
            [
                [0, 0.35],
                [0.7, 0.18],
                [1.35, 0.42],
                [1.85, 1.02],
                [2.1, 1.85],
            ],
            [
                [0, -1.05],
                [0.75, -0.95],
                [1.45, -0.5],
                [1.9, 0.3],
                [2.12, 1.8],
            ],
            0.12,
            x as 1 | -1
        );
        blade(
            kit,
            [0.22, 0.22],
            1.02,
            [
                [0, -0.35],
                [0.55, -0.7],
                [1.05, -1.35],
            ],
            [
                [0, -1.15],
                [0.6, -1.35],
                [1.08, -1.6],
            ],
            0.07,
            x as 1 | -1
        );
    }
    // The eye, and the drive.
    kit.add(new THREE.IcosahedronGeometry(0.27, 1), [3.4, 0.1, -1, 0.45], translate(0, 0, 0.42));
    kit.add(
        new THREE.CircleGeometry(0.13, 8).rotateY(Math.PI),
        [3.4, 0, -1, 0.3],
        translate(0, 0, -1.76)
    );
    return kit.build();
}

const translate = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const pushed = new THREE.Vector3();
const matrix = new THREE.Matrix4();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

export function createDrones(props: PropKit): PropPart {
    const material = solidMaterial(props, {
        key: 'drone',
        color: 0x7c879c,
        metalness: 0.62,
        roughness: 0.34,
        envMapIntensity: 1.5,
        surface: /* glsl */ `
            // Plates: fine cuts across the hull, and a hint of the faction's colour in the metal.
            vec2 cut = abs(fract(vec2(vObj.z * 1.7 + abs(vObj.x) * .8, vObj.x * 2.3)) - .5);
            float seam = smoothstep(.47, .5, max(cut.x, cut.y));
            diffuseColor.rgb *= 1. - .6 * seam;
            diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * .35, .16);
            roughnessFactor += .3 * seam;`,
        glow: /* glsl */ `
            float run = vPart.z < 0. ? 1. : .72 + .5 * smoothstep(.75, 1., sin(vPart.z * 5. - uTime * 7. + vFx.y * 6.28));
            vec3 hue = mix(uAccent, vec3(1.), vPart.w);
            glow = hue * vPart.x * run * (.85 + .3 * uBeat);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.25), vFx.x * .8);
            glow *= 1. + vFx.x;`,
    });
    const batch = new Batch(droneGeometry(), material, CAPACITY);
    const pool = new SlotPool(CAPACITY);
    /** Smoothed velocity and bank per slot. */
    const motion = new Float32Array(CAPACITY * 4);
    const accent = props.uniforms.uAccent.value;
    return {
        group: batch.mesh,
        update(state: AssaultState, { dt }: Frame) {
            batch.begin();
            pool.begin();
            const settle = follow(9, dt);
            for (const e of state.enemies) {
                if (e.kind !== 'drone' || e.age < 0) continue;
                const slot = pool.take(e.id);
                if (slot < 0) continue;
                const o = slot * 4;
                if (pool.fresh) {
                    motion[o] = e.vx;
                    motion[o + 1] = e.vy;
                    motion[o + 2] = e.vz;
                    motion[o + 3] = 0;
                }
                pushed.set(e.vx - motion[o], e.vy - motion[o + 1], 0);
                motion[o] += (e.vx - motion[o]) * settle;
                motion[o + 1] += (e.vy - motion[o + 1]) * settle;
                motion[o + 2] += (e.vz - motion[o + 2]) * settle;
                // A slow drone turns its nose on the ship instead of jittering.
                forward.set(motion[o], motion[o + 1], motion[o + 2] + 16).normalize();
                right.crossVectors(WORLD_UP, forward).normalize();
                up.crossVectors(forward, right);
                const wanted = Math.max(-1.25, Math.min(1.25, pushed.dot(right) * 0.09));
                motion[o + 3] += (wanted - motion[o + 3]) * follow(6, dt);
                const bank = motion[o + 3];
                const c = Math.cos(bank) * SIZE;
                const s = Math.sin(bank) * SIZE;
                pushed.copy(right).multiplyScalar(c).addScaledVector(up, -s);
                up.multiplyScalar(c).addScaledVector(right, s);
                forward.multiplyScalar(SIZE);
                matrix.makeBasis(pushed, up, forward).setPosition(e.x, e.y, e.z);
                batch.push(matrix, e.flash, idHash(e.id));
                const tail = 1.7;
                props.trails.add(
                    e.id,
                    e.x - forward.x * tail,
                    e.y - forward.y * tail,
                    e.z - forward.z * tail,
                    accent,
                    1.9,
                    0.26
                );
                props.halos.add(e.x, e.y, e.z + 0.6, 1.9, accent, 0.75 + e.flash * 1.2);
            }
            for (let i = 0; i < CAPACITY; i++) if (pool.stale(i)) pool.release(i);
            batch.end();
        },
        clear() {
            pool.clear();
            batch.begin();
            batch.end();
        },
        dispose: () => batch.dispose(),
    };
}
