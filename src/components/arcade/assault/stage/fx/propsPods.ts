import type * as THREE from 'three';
import type { BossPattern } from '../../../../../utils/arcade/assault/types';
import { GeometryKit, type Move, type Part } from './propsShared';

/**
 * The weapons a boss carries, one look to a pattern. A pod's middle is its core; it fires along
 * +z and stands on the hull behind it. Units are world units at a hit radius of `POD_RADIUS`.
 */
export const POD_RADIUS = 4.2;

type P3 = readonly [number, number, number];

const TAU = Math.PI * 2;
const STILL: Move = [0, 0, 0, 0];
/** How a part moves, as `POD_MOTION` reads it. */
const turning = (rate: number): Move => [1, rate, 0, 0];
/** A petal at `angle` round the axis, hinged at radius `r` and depth `z`. */
const petal = (angle: number, r: number, z: number): Move => [2, angle, r, z];
const sliding = (x: number, y: number): Move => [3, x, y, 0];
/** Pushed along z by `open` as the pod winds up, and kicked back by `kick` with every shot. */
const pumping = (open: number, kick: number): Move => [4, open, kick, 0];
/** Armour that is shot off once the pod has lost the share `lot` of its hull. */
const plate = (lot: number): Move => [5, lot, 0, 0];

const steel = (tone: number): Part => [0, tone, 0, 0];
/** Lit in the sector's colour. `u` is where along a run of lights it sits, 0..1, or below 0 for a
 *  steady one. */
const lit = (glow: number, u = -1, heat = 0.05): Part => [glow, 0.15, u, heat];

/** A many-sided body round the z axis through the `[radius, z]` points of its outline. */
function drum(
    kit: GeometryKit,
    sides: number,
    outline: readonly (readonly [number, number])[],
    part: Part,
    cx = 0,
    cy = 0,
    turn = Math.PI / sides
): void {
    kit.loft(
        outline.map(([r, z]) =>
            Array.from({ length: sides }, (_, i): P3 => {
                const a = turn + (i / sides) * TAU;
                return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
            })
        ),
        part
    );
}

/** A plate from the four corners of its face, `thick` deep, bevelled towards its back. */
function slab(kit: GeometryKit, face: readonly [P3, P3, P3, P3], thick: number, part: Part): void {
    const mid = [0, 1, 2].map((k) => (face[0][k] + face[2][k]) / 2);
    const back = face.map((p): P3 => [
        p[0] + (mid[0] - p[0]) * 0.12,
        p[1] + (mid[1] - p[1]) * 0.12,
        p[2] - thick,
    ]);
    kit.loft([back, face], part);
}

/** What every pod shares: a collar bolted to the hull, the clamps that hold it, and the drum with
 *  the core's light escaping between its armour plates. */
function mount(kit: GeometryKit): void {
    kit.move = STILL;
    drum(
        kit,
        8,
        [
            [3.5, -4.6],
            [3.3, -3.4],
            [2.7, -2.7],
            [2.55, -2.2],
        ],
        steel(0.5)
    );
    kit.arc(2.5, 2.62, -2.25, -1.95, 0, TAU, 24, lit(1.1, 0.5), false);
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        const c = Math.cos(a);
        const s = Math.sin(a);
        // A clamp: over the collar's edge and down into the plating.
        kit.bar([c * 2.5, s * 2.5, -2.1], [c * 3.7, s * 3.7, -3.1], 0.85, 0.62, steel(0.95));
        kit.bar([c * 3.6, s * 3.6, -2.9], [c * 4.2, s * 4.2, -5.6], 0.7, 0.5, steel(0.75));
        kit.bar([c * 3.62, s * 3.62, -2.62], [c * 3.95, s * 3.95, -3.9], 0.2, 0.52, lit(0.7, 0.2));
    }
}

function body(kit: GeometryKit): void {
    kit.move = STILL;
    drum(
        kit,
        12,
        [
            [1.75, -2.3],
            [1.9, -1.9],
            [1.9, 0.1],
            [1.5, 0.5],
        ],
        steel(0.32)
    );
    // The light of the core, seen in the gaps of the armour.
    kit.arc(1.88, 1.96, -1.75, -0.05, 0, TAU, 24, lit(0.85, 0.7), false);
    const cheeks = 6;
    for (let i = 0; i < cheeks; i++) {
        const a = (i / cheeks) * TAU + 0.18;
        const wide = (TAU / cheeks) * 0.8;
        kit.move = plate(0.24 + 0.62 * ((i * 0.618) % 1));
        kit.arc(2.02, 2.42, -1.85, -0.55, a, a + wide, 3, steel(1.05));
        kit.arc(2.02, 2.24, -0.55, 0.12, a + 0.06, a + wide - 0.06, 2, steel(0.8));
        kit.arc(2.42, 2.47, -1.5, -1.3, a + 0.12, a + wide - 0.12, 2, lit(0.55, i / cheeks));
    }
    kit.move = STILL;
}

/** The glowing heart, set `z` deep with radius `r`. */
function heart(kit: GeometryKit, r: number, z: number, sides = 10): void {
    const rows = 4;
    const outline = Array.from({ length: rows + 1 }, (_, i): [number, number] => {
        const a = (i / rows) * (Math.PI / 2);
        return [Math.max(0.02, Math.cos(a) * r), z + Math.sin(a) * r * 0.8];
    });
    drum(kit, sides, outline, [1.5, 0.05, -2, 0.1]);
}

type Head = (kit: GeometryKit) => void;

/** Three barrels on a turntable, leaning out like the arms of a pinwheel. */
const spiral: Head = (kit) => {
    heart(kit, 1.05, 0.5);
    kit.move = turning(1);
    kit.arc(1.05, 2.15, 0.35, 0.75, 0, TAU, 18, steel(0.8), false);
    kit.arc(2.15, 2.21, 0.45, 0.62, 0, TAU, 24, lit(1.3, 0.3), false);
    for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU;
        const at = (r: number, lead: number, z: number): P3 => [
            Math.cos(a + lead) * r,
            Math.sin(a + lead) * r,
            z,
        ];
        kit.bar(at(1.55, 0, 0.6), at(1.95, 0.35, 2.1), 0.95, 0.8, steel(1));
        kit.bar(at(1.9, 0.33, 1.95), at(2.35, 0.72, 3.5), 0.6, 0.6, steel(0.6));
        kit.bar(at(2.32, 0.7, 3.4), at(2.46, 0.8, 3.95), 0.82, 0.82, steel(1.15));
        kit.bar(at(2.46, 0.8, 3.93), at(2.47, 0.805, 3.99), 0.5, 0.5, lit(2.6, -2, 0.2));
        kit.bar(at(2.02, 0.2, 1.1), at(2.3, 0.5, 2.6), 0.16, 0.3, lit(1.4, i / 3));
        // The blade that ties one arm to the next.
        kit.bar(at(1.75, 0.5, 0.75), at(1.6, 1.5, 0.95), 0.2, 0.62, steel(0.9));
    }
};

/** Six long barrels in one bundle. */
const volley: Head = (kit) => {
    heart(kit, 1.5, 0.15);
    for (const s of [-1, 1]) {
        kit.bar([s * 1.75, 0, -0.4], [s * 1.75, 0, 2.6], 0.55, 1.5, steel(1.05));
        kit.bar([s * 2.05, 0, -0.1], [s * 2.05, 0, 2.3], 0.08, 0.3, lit(1.3, 0.4));
    }
    kit.move = turning(3);
    for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const c = Math.cos(a) * 0.78;
        const s = Math.sin(a) * 0.78;
        drum(
            kit,
            6,
            [
                [0.27, 0.2],
                [0.27, 4.5],
                [0.34, 4.55],
                [0.34, 4.95],
            ],
            steel(0.75),
            c,
            s
        );
        drum(
            kit,
            6,
            [
                [0.2, 4.94],
                [0.2, 4.99],
            ],
            lit(2.6, -2, 0.2),
            c,
            s
        );
    }
    drum(
        kit,
        12,
        [
            [1.18, 1.5],
            [1.26, 1.6],
            [1.26, 1.95],
            [1.18, 2.05],
        ],
        steel(1.1)
    );
    drum(
        kit,
        12,
        [
            [1.12, 3.6],
            [1.2, 3.7],
            [1.2, 3.95],
            [1.12, 4.05],
        ],
        steel(1.1)
    );
    kit.arc(1.26, 1.3, 1.7, 1.85, 0, TAU, 18, lit(1.6, 0.5), false);
};

/** One great lens behind a stack of focusing rings, under a brow of armour. */
const sweep: Head = (kit) => {
    heart(kit, 1.75, 0.35, 16);
    for (let i = 0; i < 3; i++) {
        const r = 2.3 - i * 0.22;
        const z = 0.75 + i * 0.35;
        kit.move = pumping(0.35 + i * 0.75, 0.25 * i);
        kit.arc(r - 0.28, r + 0.12, z, z + 0.24, 0, TAU, 24, steel(1 - i * 0.12), false);
        kit.arc(r - 0.33, r - 0.28, z + 0.04, z + 0.2, 0, TAU, 24, lit(1.5, 0.2 + i * 0.25), false);
    }
    kit.move = STILL;
    for (const s of [-1, 1]) {
        slab(
            kit,
            s > 0
                ? [
                      [-2.7, 1.55, 1.5],
                      [2.7, 1.55, 1.5],
                      [2.0, 2.85, 0.9],
                      [-2.0, 2.85, 0.9],
                  ]
                : [
                      [-2.0, -2.85, 0.9],
                      [2.0, -2.85, 0.9],
                      [2.7, -1.55, 1.5],
                      [-2.7, -1.55, 1.5],
                  ],
            1.1,
            steel(1.1)
        );
        kit.bar([-2.3, s * 1.52, 1.45], [2.3, s * 1.52, 1.45], 0.14, 0.12, lit(1.4, 0.5));
        kit.bar([s * 2.75, 0, -0.9], [s * 2.75, 0, 1.3], 0.6, 1.5, steel(0.9));
    }
};

/** Four lenses on crossed arms round a fifth. */
const crossfire: Head = (kit) => {
    heart(kit, 0.95, 0.75);
    kit.arc(0.98, 1.35, 0.4, 0.95, 0, TAU, 16, steel(1.1), false);
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        const c = Math.cos(a);
        const s = Math.sin(a);
        kit.move = pumping(0.55, 0.3);
        kit.bar([c * 1.1, s * 1.1, 0.2], [c * 2.7, s * 2.7, 0.9], 0.75, 0.6, steel(1));
        kit.bar([c * 1.4, s * 1.4, 0.68], [c * 2.3, s * 2.3, 1.08], 0.16, 0.2, lit(1.3, i / 4));
        const x = c * 2.95;
        const y = s * 2.95;
        drum(
            kit,
            8,
            [
                [0.62, -0.2],
                [0.95, 0.3],
                [0.95, 1.45],
                [0.8, 1.7],
            ],
            steel(0.85),
            x,
            y
        );
        drum(
            kit,
            8,
            [
                [0.66, 1.68],
                [0.5, 1.9],
                [0.06, 2.02],
            ],
            lit(2.3, -2, 0.16),
            x,
            y
        );
    }
    kit.move = STILL;
};

/** A steel bud that opens round its core. */
const bloom: Head = (kit) => {
    heart(kit, 1.35, 0.35, 12);
    kit.arc(1.4, 1.75, 0.2, 0.6, 0, TAU, 20, steel(0.7), false);
    for (const [n, r, long, wide, tone] of [
        [5, 1.95, 3.1, 1.15, 1.1],
        [5, 1.6, 2.5, 0.9, 0.8],
    ] as const) {
        for (let i = 0; i < n; i++) {
            const a = ((i + (r < 1.8 ? 0.5 : 0)) / n) * TAU;
            const c = Math.cos(a);
            const s = Math.sin(a);
            kit.move = petal(a, r, 0.4);
            // Drawn standing up from its hinge: `up` runs along the petal, `across` over it.
            const at = (across: number, up: number, out: number): P3 => [
                c * (r + out) - s * across,
                s * (r + out) + c * across,
                0.4 + up,
            ];
            const ribs = [
                [wide * 0.62, 0, 0],
                [wide, long * 0.38, 0.34],
                [wide * 0.72, long * 0.74, 0.22],
                [0.06, long, -0.28],
            ] as const;
            for (let k = 1; k < ribs.length; k++) {
                const [w0, u0, o0] = ribs[k - 1];
                const [w1, u1, o1] = ribs[k];
                const outer = steel(tone * (1 - k * 0.08));
                for (const m of [-1, 1] as const) {
                    // Two faces each side of a raised keel, and the lit inside.
                    const keel0 = at(0, u0, o0 + 0.3);
                    const keel1 = at(0, u1, o1 + (k === 3 ? 0 : 0.3));
                    const rim0 = at(m * w0, u0, o0);
                    const rim1 = at(m * w1, u1, o1);
                    const in0 = at(0, u0, o0 - 0.05);
                    const in1 = at(0, u1, o1 - 0.05);
                    if (m > 0) {
                        kit.quad(keel0, rim0, rim1, keel1, outer);
                        kit.quad(in0, in1, rim1, rim0, lit(0.75, k / 3));
                    } else {
                        kit.quad(keel0, keel1, rim1, rim0, outer);
                        kit.quad(in0, rim0, rim1, in1, lit(0.75, k / 3));
                    }
                }
            }
        }
    }
    kit.move = STILL;
};

/** A phased array: a wide panel of cells. */
const curtain: Head = (kit) => {
    kit.bar([-2.2, 0, 0.1], [2.2, 0, 0.1], 0.7, 2, steel(0.5));
    const [cols, rows] = [5, 3];
    for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
            const x = (i - (cols - 1) / 2) * 1.32;
            const y = (j - (rows - 1) / 2) * 1.32;
            // The panel curves back at its ends.
            const z = 0.75 - 0.055 * x * x;
            kit.move = pumping(0.28, 0.32);
            drum(
                kit,
                4,
                [
                    [0.8, z - 0.6],
                    [0.9, z],
                    [0.74, z + 0.28],
                ],
                steel(0.75 + 0.35 * ((i * 3 + j * 5) % 3)),
                x,
                y
            );
            drum(
                kit,
                4,
                [
                    [0.58, z + 0.27],
                    [0.5, z + 0.36],
                ],
                lit(1.7, (i + j * 0.35) / cols, 0.1),
                x,
                y
            );
        }
    }
    kit.move = STILL;
    for (const s of [-1, 1]) {
        kit.bar([s * 3.55, -2.1, 0.1], [s * 3.55, 2.1, 0.1], 0.5, 1.1, steel(1.15));
        kit.bar([-3.3, s * 2.35, 0.35], [3.3, s * 2.35, 0.35], 1, 0.5, steel(1));
        kit.bar([-2.9, s * 2.62, 0.5], [2.9, s * 2.62, 0.5], 0.4, 0.07, lit(1.1, 0.4));
    }
};

/** A launch bay behind two sliding doors. */
const summon: Head = (kit) => {
    // The lit inside.
    slab(
        kit,
        [
            [-2.1, -1.7, 0.2],
            [2.1, -1.7, 0.2],
            [2.1, 1.7, 0.2],
            [-2.1, 1.7, 0.2],
        ],
        0.4,
        [1.15, 0.1, -2, 0.12]
    );
    for (const s of [-1, 1]) {
        kit.bar([-3, s * 2.05, 1], [3, s * 2.05, 1], 2.2, 0.75, steel(1.05));
        kit.bar([s * 2.75, -2.2, 1], [s * 2.75, 2.2, 1], 1.1, 2.2, steel(0.95));
        kit.bar([-2.2, s * 1.62, 2.02], [2.2, s * 1.62, 2.02], 0.14, 0.12, lit(1.7, 0.5));
        for (const x of [-1.4, 0, 1.4]) {
            kit.bar([x, s * 1.55, 0.3], [x, s * 1.55, 1.9], 0.14, 0.2, lit(1.2, 0.5 + x * 0.2));
        }
    }
    for (const s of [-1, 1]) {
        kit.move = sliding(s * 1.95, 0);
        slab(
            kit,
            [
                [s > 0 ? 0.03 : -2.15, -1.55, 1.75],
                [s > 0 ? 2.15 : -0.03, -1.55, 1.75],
                [s > 0 ? 2.15 : -0.03, 1.55, 1.75],
                [s > 0 ? 0.03 : -2.15, 1.55, 1.75],
            ],
            0.35,
            steel(1.2)
        );
        kit.bar([s * 0.16, -1.4, 1.78], [s * 0.16, 1.4, 1.78], 0.1, 0.06, lit(1.5, 0.3));
        kit.bar([s * 1.1, -1.4, 1.78], [s * 1.1, 1.4, 1.78], 0.5, 0.08, steel(0.55));
    }
    kit.move = STILL;
};

const HEADS: Record<BossPattern, Head> = {
    spiral,
    volley,
    curtain,
    bloom,
    sweep,
    crossfire,
    summon,
};
export const POD_PATTERNS = Object.keys(HEADS) as BossPattern[];

export function podGeometry(pattern: BossPattern): THREE.BufferGeometry {
    const kit = new GeometryKit();
    mount(kit);
    body(kit);
    HEADS[pattern](kit);
    return kit.build(true);
}

/** What is left on the hull where a pod was torn off. */
export function stumpGeometry(): THREE.BufferGeometry {
    const kit = new GeometryKit();
    mount(kit);
    kit.move = STILL;
    drum(
        kit,
        12,
        [
            [1.9, -2.4],
            [1.7, -2.05],
        ],
        [1.6, 0.2, -3, 0.1]
    );
    for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + 0.3 * ((i * 0.618) % 1);
        const r = 1.55 + 0.5 * ((i * 0.38) % 1);
        const long = 0.5 + 1.5 * ((i * 0.618) % 1);
        const lean = 0.4 - 0.8 * ((i * 0.77) % 1);
        kit.bar(
            [Math.cos(a) * r, Math.sin(a) * r, -2.3],
            [Math.cos(a + lean) * (r + 0.4), Math.sin(a + lean) * (r + 0.4), -2.2 + long],
            0.24,
            0.42,
            steel(0.6)
        );
    }
    return kit.build(true);
}

/**
 * Moves a pod's parts. `aFx` is (hit, health, state, turn): `state` runs 0..1 as the pod winds up,
 * stays at 1 while it fires and reaches 2 at every shot. `turn` is how far its barrels have
 * turned. `podMove` works on points, and on directions with `point` 0.
 */
export const POD_MOTION = /* glsl */ `
    attribute vec4 aMove;
    vec2 podTurn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
    vec3 podMove(vec3 p, float point) {
        float open = clamp(aFx.z, 0., 1.), shot = clamp(aFx.z - 1., 0., 1.);
        open = open * open * (3. - 2. * open);
        if (aMove.x < .5) return p;
        if (aMove.x < 1.5) { p.xy = podTurn(p.xy, aFx.w * aMove.y); p.z -= point * shot * .45; return p; }
        if (aMove.x < 2.5) {
            // Shut, the petals lean in over the core; open, they lie back.
            float a = mix(.42, -1.02 - .18 * shot, open);
            vec2 q = podTurn(p.xy, -aMove.y);
            vec2 hinge = vec2(aMove.z, aMove.w) * point;
            vec2 v = vec2(q.x, p.z) - hinge;
            v = podTurn(v, a) + hinge;
            p.xy = podTurn(vec2(v.x, q.y), aMove.y); p.z = v.y;
            return p;
        }
        if (aMove.x < 3.5) { p.xy += point * aMove.yz * open; return p; }
        if (aMove.x < 4.5) { p.z += point * (aMove.y * open - aMove.z * shot); return p; }
        float loose = smoothstep(0., .1, (1. - aFx.y) - aMove.y);
        p.xy *= 1. + point * loose * .5;
        return p * (1. - point * smoothstep(.55, 1., loose));
    }`;
