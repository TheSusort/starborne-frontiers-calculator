import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE_GLSL } from '../glsl';
import { nextRandom } from '../../../../../utils/arcade/rng';
import type { StageContext } from '../contracts';
import {
    BEHIND,
    deckHeight,
    HULL_GLSL,
    PERIOD,
    VAULT,
    WOUND,
    type HullSurface,
} from './graveyardSurface';

type Rand = () => number;

/** Shapes stand on y = 0, one unit tall over a unit footprint. */
const KITS = [
    'slab',
    'cluster',
    'pipes',
    'tower',
    'fins',
    'dome',
    'mast',
    'girder',
    'cable',
] as const;
type Kit = (typeof KITS)[number];

interface Piece {
    x: number;
    y: number;
    z: number;
    size: [width: number, height: number, depth: number];
    /** Radians: about the flight path, about its own up axis, and leaning over. */
    roll: number;
    yaw: number;
    tilt: number;
    /** Radians per second it tumbles at; 0 for anything bolted down. */
    spin: number;
    /** Share of its windows still lit. */
    lit: number;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y + h / 2, z);
    return g;
}

/** A box whose top is scaled by `tx`, `tz` and pushed by `dx`, `dz`: raked, sloped armour. */
function wedge(
    size: [w: number, h: number, d: number],
    at: [x: number, y: number, z: number],
    [tx, tz, dx, dz]: [number, number, number, number]
) {
    const g = new THREE.BoxGeometry(...size);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
        const top = p.getY(i) > 0;
        p.setXYZ(
            i,
            at[0] + (top ? p.getX(i) * tx + dx : p.getX(i)),
            at[1] + p.getY(i) + size[1] / 2,
            at[2] + (top ? p.getZ(i) * tz + dz : p.getZ(i))
        );
    }
    g.computeVertexNormals();
    return g;
}

function buildKit(kit: Kit, rand: Rand): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const lying = (r: number, x: number, y: number) => {
        const g = new THREE.CylinderGeometry(r, r, 1, 8, 1, true);
        g.rotateX(Math.PI / 2);
        g.translate(x, y, 0);
        return g;
    };
    switch (kit) {
        case 'slab':
            parts.push(wedge([1, 0.6, 1], [0, 0, 0], [0.86, 0.8, 0, 0.04]));
            parts.push(wedge([0.7, 0.3, 0.7], [0.04, 0.6, 0], [0.7, 0.85, 0, 0]));
            parts.push(box(0.2, 0.1, 0.5, -0.1, 0.9, 0.1), box(0.1, 0.75, 0.3, 0.52, 0, 0.2));
            break;
        case 'cluster':
            parts.push(box(1, 0.25, 1, 0, 0, 0));
            for (let i = 0; i < 9; i++) {
                const w = 0.12 + rand() * 0.3;
                const d = 0.12 + rand() * 0.3;
                const x = (rand() - 0.5) * (1 - w);
                const z = (rand() - 0.5) * (1 - d);
                parts.push(box(w, 0.15 + rand() * 0.6, d, x, 0.25, z));
            }
            break;
        case 'pipes':
            parts.push(lying(0.16, -0.32, 0.4), lying(0.2, 0.02, 0.5), lying(0.1, 0.32, 0.3));
            parts.push(lying(0.07, 0.46, 0.7));
            for (const z of [-0.4, 0, 0.4]) parts.push(box(1, 0.78, 0.06, 0, 0, z));
            break;
        case 'tower':
            // A raked conning tower: hull, bridge wings, a sail and its masts.
            parts.push(wedge([1, 0.2, 1], [0, 0, 0], [0.8, 0.85, 0, -0.05]));
            parts.push(wedge([0.5, 0.42, 0.82], [0, 0.2, -0.05], [0.55, 0.55, 0, -0.12]));
            parts.push(wedge([1.05, 0.07, 0.3], [0, 0.56, -0.12], [0.86, 0.6, 0, -0.05]));
            parts.push(wedge([0.34, 0.12, 0.34], [0, 0.62, -0.14], [0.7, 0.6, 0, -0.03]));
            parts.push(wedge([0.1, 0.3, 0.42], [0, 0.7, -0.2], [0.5, 0.3, 0, -0.16]));
            parts.push(wedge([0.18, 0.3, 0.7], [-0.4, 0.12, 0.05], [0.4, 0.5, 0.08, -0.1]));
            parts.push(wedge([0.18, 0.24, 0.5], [0.4, 0.12, 0.12], [0.4, 0.5, -0.08, -0.1]));
            parts.push(
                box(0.025, 0.3, 0.025, 0.12, 0.7, -0.05),
                box(0.02, 0.2, 0.02, -0.3, 0.6, -0.1)
            );
            break;
        case 'fins':
            parts.push(box(1, 0.3, 1, 0, 0, 0));
            for (let i = 0; i < 6; i++) parts.push(box(0.9, 0.7, 0.05, 0, 0.3, -0.4 + i * 0.16));
            break;
        case 'dome': {
            const g = new THREE.SphereGeometry(0.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
            g.scale(1, 1.5, 1);
            g.translate(0, 0.25, 0);
            parts.push(box(1, 0.25, 1, 0, 0, 0), g, box(0.06, 0.12, 0.06, 0, 0.88, 0));
            break;
        }
        case 'mast':
            parts.push(box(0.5, 0.06, 0.5, 0, 0, 0), box(0.12, 0.62, 0.12, 0, 0.06, 0));
            parts.push(box(0.05, 0.32, 0.05, 0, 0.68, 0), box(0.5, 0.012, 0.05, 0.2, 0.5, 0));
            parts.push(box(0.05, 0.012, 0.7, 0, 0.62, 0.25), box(0.34, 0.012, 0.04, -0.12, 0.8, 0));
            parts.push(box(0.03, 0.42, 0.03, 0.22, 0.06, 0), box(0.03, 0.3, 0.03, -0.12, 0.62, 0));
            break;
        case 'girder':
            parts.push(box(0.9, 1, 0.12, 0, 0, 0.36), box(0.9, 0.93, 0.12, 0, 0, -0.36));
            parts.push(box(0.16, 0.97, 0.7, 0, 0, 0));
            for (let i = 0; i < 4; i++) {
                parts.push(box(0.5, 0.04, 0.72, 0.1, 0.12 + i * 0.22 + rand() * 0.06, 0));
            }
            break;
        case 'cable': {
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, 0, 0),
                new THREE.Vector3(0.1, -0.45, 0.06),
                new THREE.Vector3(0.34, -0.86, 0.02),
                new THREE.Vector3(0.62, -1, -0.12),
            ]);
            parts.push(new THREE.TubeGeometry(curve, 14, 0.018, 5));
        }
    }
    const flat = parts.map((g) => {
        const out = g.index ? g.toNonIndexed() : g;
        out.deleteAttribute('uv');
        if (out !== g) g.dispose();
        return out;
    });
    const merged = mergeGeometries(flat);
    for (const g of flat) g.dispose();
    return merged;
}

/** Everything standing on the deck, clinging to the vault or adrift between them. Nothing solid
 *  reaches into the space the fight needs. */
function layOut(ctx: StageContext, rand: Rand): Record<Kit, Piece[]> {
    const density = { low: 0.28, medium: 0.6, high: 1 }[ctx.quality];
    const out = Object.fromEntries(KITS.map((k) => [k, [] as Piece[]])) as Record<Kit, Piece[]>;
    const many = (n: number, make: () => void) => {
        for (let i = 0; i < Math.round(n * density); i++) make();
    };
    const pick = (kits: readonly Kit[]) => kits[Math.floor(rand() * kits.length)];
    const quarter = () => Math.floor(rand() * 4) * (Math.PI / 2);
    const z = () => rand() * PERIOD;
    const put = (kit: Kit, piece: Partial<Piece> & Pick<Piece, 'x' | 'size'>) =>
        out[kit].push({
            y: deckHeight(piece.x) - 0.15,
            z: z(),
            roll: 0,
            yaw: quarter(),
            tilt: 0,
            spin: 0,
            lit: rand() < 0.25 ? 0.3 : 0,
            ...piece,
        });
    const side = () => (rand() < 0.5 ? -1 : 1);

    // The trench: conduits along its floor and machinery on its ledges.
    many(90, () => {
        const w = 2 + rand() * 3;
        put('pipes', {
            x: (rand() - 0.5) * 13,
            size: [w, 1.5 + rand() * 3, 14 + rand() * 26],
            yaw: 0,
        });
    });
    many(260, () => {
        const w = 1 + rand() * 3;
        put(pick(['slab', 'cluster', 'fins']), {
            x: side() * (4 + rand() * 4),
            size: [w, 1 + rand() * 7, 1 + rand() * 6],
        });
    });
    // Low clutter on the decks beside it.
    many(900, () => {
        const w = 0.8 + rand() ** 2 * 6;
        put(pick(['slab', 'cluster', 'fins', 'pipes', 'cluster', 'dome']), {
            x: side() * (12.5 + rand() * 17),
            size: [w, 0.4 + rand() ** 2 * 2.6, w * (0.6 + rand() * 1.6)],
        });
    });
    // The armour field.
    many(2300, () => {
        const w = 1.2 + rand() ** 2.4 * 11;
        put(pick(['slab', 'cluster', 'fins', 'slab', 'cluster', 'dome', 'pipes', 'tower']), {
            x: side() * (31 + rand() ** 1.3 * 130),
            size: [w, 0.6 + rand() ** 3 * 9, w * (0.6 + rand() * 1.4)],
        });
    });
    many(420, () => {
        const w = 8 + rand() ** 2 * 30;
        const x = side() * (110 + rand() * 300);
        put(pick(['slab', 'cluster', 'tower', 'fins']), {
            x,
            size: [w, 4 + rand() ** 2 * 26, w * (0.7 + rand())],
            y: deckHeight(x) - 1,
        });
    });
    // Superstructure: towers and snapped girders standing against the light.
    many(40, () => {
        const h = 14 + rand() ** 1.6 * 46;
        const x = side() * (56 + h * 0.5 + rand() * 170);
        put('tower', {
            x,
            size: [h * (0.45 + rand() * 0.3), h, h * (0.7 + rand() * 0.6)],
            y: deckHeight(x) - 2,
            yaw: (rand() - 0.5) * 0.8 + (rand() < 0.5 ? Math.PI : 0),
            tilt: (rand() - 0.5) * 0.3,
            roll: (rand() - 0.5) * 0.44,
            lit: 0.5,
        });
    });
    many(60, () => {
        const h = 9 + rand() ** 1.5 * 34;
        const x = side() * (38 + h * 0.6 + rand() * 160);
        put('girder', {
            x,
            size: [2 + rand() * 2, h, 2 + rand() * 3],
            tilt: (rand() - 0.5) * 0.9,
            roll: (rand() - 0.5) * 0.5,
            lit: 0,
        });
    });
    many(110, () => {
        const x = side() * (36 + rand() * 120);
        const h = 8 + rand() * 24;
        put('mast', { x, size: [h * 0.35, h, h * 0.35], tilt: (rand() - 0.5) * 0.35, lit: 0 });
    });
    // Inside the vault, everything points at its axis.
    const onVault = (a: number, sink: number) => ({
        x: VAULT.x + Math.cos(a) * (VAULT.radius - sink),
        y: VAULT.y + Math.sin(a) * (VAULT.radius - sink),
        roll: a + Math.PI / 2,
    });
    many(620, () => {
        const a = THREE.MathUtils.degToRad(100 + rand() * 86);
        const w = 1.5 + rand() ** 2 * 9;
        const at = onVault(a, -0.3);
        put(pick(['slab', 'cluster', 'pipes', 'fins', 'cluster']), {
            ...at,
            size: [w, 0.8 + rand() ** 2 * 4, w * (0.8 + rand() * 1.8)],
            lit: rand() < 0.4 ? 0.35 : 0,
        });
    });
    many(80, () => {
        const a = THREE.MathUtils.degToRad(100 + rand() * 60);
        const h = 9 + rand() * 26;
        const at = onVault(a, 4);
        put('cable', { x: at.x, y: at.y, size: [h * 0.7, h, h * 0.7], yaw: rand() * 6.28, lit: 0 });
    });
    // Torn plates adrift.
    many(170, () => {
        const w = 0.6 + rand() ** 2 * 5;
        const x = side() * (30 + rand() * 90);
        put(pick(['slab', 'fins', 'girder']), {
            x,
            y: -6 + rand() * 70,
            size: [w, w * (0.15 + rand() * 0.9), w * (0.5 + rand())],
            roll: rand() * 6.28,
            yaw: rand() * 6.28,
            tilt: rand() * 6.28,
            spin: ((0.1 + rand() * 0.5) * side()) / (ctx.reducedMotion ? 3 : 1),
            lit: 0,
        });
    });
    return out;
}

const VERTEX = /* glsl */ `
    attribute vec4 seat;   // x, y, start along the hull, roll
    attribute vec4 pose;   // yaw, tilt, spin, lit
    attribute vec4 size;   // width, height, depth, seed
    uniform float uTime, uScroll;
    uniform sampler2D uScars;
    varying vec3 vWorld, vNormal2, vLocal, vFace;
    varying vec3 vMood;
    varying float vFoot;
    flat varying mat3 vTurn;
    mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
    vec3 orient(vec3 p) {
        p.xz = turn(pose.x + uTime * pose.z) * p.xz;
        p.yz = turn(pose.y + uTime * pose.z * .7) * p.yz;
        p.xy = turn(seat.w) * p.xy;
        return p;
    }
    void main() {
        float z = mod(seat.z + uScroll, ${PERIOD.toFixed(1)}) - ${(PERIOD - BEHIND).toFixed(1)};
        // Nothing stands where the plating under it is torn away.
        float gone = 0.;
        if (pose.z == 0.) {
            bool vault = abs(seat.w) > 1.;
            float across = vault ? (seat.w - 1.5708) * ${VAULT.radius.toFixed(1)} : seat.x;
            float wound = textureLod(uScars, vec2(across, z - uScroll) / 320., 0.).r;
            gone = step(vault ? .5 : ${WOUND.toFixed(3)}, wound) * step(11.5, abs(seat.x));
        }
        vLocal = position * size.xyz * (1. - gone);
        vFace = normal;
        vWorld = orient(vLocal) + vec3(seat.xy, z);
        vNormal2 = orient(normalize(normal / size.xyz));
        vMood = vec3(size.w, pose.w, pose.z);
        vFoot = position.y * size.y;
        vTurn = mat3(orient(vec3(1., 0., 0.)), orient(vec3(0., 1., 0.)), orient(vec3(0., 0., 1.)));
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
    }`;

const FRAGMENT = /* glsl */ `
    varying vec3 vWorld, vNormal2, vLocal, vFace;
    varying vec3 vMood;
    varying float vFoot;
    flat varying mat3 vTurn;
    ${NOISE_GLSL}
    ${HULL_GLSL}
    void main() {
        vec3 face = normalize(vNormal2);
        vec3 a = abs(vFace);
        vec3 bent;
        vec4 t = plate(vLocal + vMood.x * 40., vFace, 24., bent);
        // The plate's slope is found on the unturned shape and turned with it.
        vec3 n = normalize(face + vTurn * (bent - vFace));
        float grime = texture2D(uScars, (vLocal.xy + vLocal.zz + vMood.x * 90.) / 60.).g;
        vec3 albedo = mix(vec3(.045, .058, .066), vec3(.19, .22, .23), t.b * (.5 + .7 * vMood.x));
        albedo = mix(albedo, vec3(.18, .095, .05), smoothstep(.55, .85, grime) * .55);
        float open = .35 + .65 * smoothstep(0., 2.2, vFoot);
        vec3 glow = vec3(0.);
        if (vMood.y > 0. && a.y < .5) {
            // Rows of windows; past the point where they would shimmer they fade to nothing.
            vec2 w = vec2(a.x > a.z ? vLocal.z : vLocal.x, vLocal.y) / vec2(.8, 1.1);
            vec2 id = floor(w), f = fract(w);
            float sharp = 1. - smoothstep(.25, .9, max(fwidth(w.x), fwidth(w.y)));
            float pane = step(.22, f.x) * step(f.x, .78) * step(.35, f.y) * step(f.y, .7);
            float on = step(1. - vMood.y, hash31(vec3(id, vMood.x * 50.)));
            // Power survives in patches, not over a whole face.
            float row = step(.62, hash31(vec3(floor(id / vec2(7., 3.)), vMood.x * 77.)));
            glow = mix(vec3(1.25, .68, .28), LAMP * 1.6, step(.75, vMood.x)) * pane * on * row * sharp;
            glow *= .55 + .45 * smoothstep(20., 40., abs(vWorld.x));
            glow *= mix(uLevel, 1., .4) * powered(hash21(vec2(floor(vMood.x * 97.), floor(id.y / 5.))) * 50.);
        }
        gl_FragColor = vec4(finish(vWorld, n, albedo, .15 + .5 * t.b, open, glow), 1.);
    }`;

export interface Greeble {
    group: THREE.Group;
    dispose(): void;
}

export function createGreeble(ctx: StageContext, surface: HullSurface): Greeble {
    const rng = { rngState: 0x9e3d };
    const rand = () => nextRandom(rng);
    const group = new THREE.Group();
    const material = new THREE.ShaderMaterial({
        uniforms: surface.uniforms,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
    });
    const owned: { dispose(): void }[] = [material];
    const plan = layOut(ctx, rand);
    for (const kit of KITS) {
        const pieces = plan[kit];
        if (pieces.length === 0) continue;
        const shape = buildKit(kit, rand);
        const geometry = new THREE.InstancedBufferGeometry();
        for (const name of ['position', 'normal']) {
            geometry.setAttribute(name, shape.getAttribute(name));
        }
        const seat = new Float32Array(pieces.length * 4);
        const pose = new Float32Array(pieces.length * 4);
        const size = new Float32Array(pieces.length * 4);
        pieces.forEach((p, i) => {
            seat.set([p.x, p.y, p.z, p.roll], i * 4);
            pose.set([p.yaw, p.tilt, p.spin, p.lit], i * 4);
            size.set([...p.size, rand()], i * 4);
        });
        geometry.setAttribute('seat', new THREE.InstancedBufferAttribute(seat, 4));
        geometry.setAttribute('pose', new THREE.InstancedBufferAttribute(pose, 4));
        geometry.setAttribute('size', new THREE.InstancedBufferAttribute(size, 4));
        geometry.instanceCount = pieces.length;
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        group.add(mesh);
        owned.push(geometry);
    }
    return {
        group,
        dispose() {
            for (const thing of owned) thing.dispose();
        },
    };
}
