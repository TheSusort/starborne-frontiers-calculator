import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE_GLSL } from '../glsl';
import { nextRandom } from '../../../../../utils/arcade/rng';
import type { Frame, QualityTier, StageContext } from '../contracts';
import type { BeatWaves } from './beatWaves';
import type { BeltVista } from './beltVista';
import type { Blackout } from './blackout';

/** Where a layer's rocks end up behind the camera before they start again far ahead. */
const BEHIND = 60;

interface Layer {
    count: Record<QualityTier, number>;
    /** Subdivision of the icosahedron each shape is carved from. */
    detail: Record<QualityTier, number>;
    length: number;
    /** Share of the ship's speed it streams by at. */
    pace: number;
    radius: readonly [number, number];
    /** Surface relief worked out per pixel. */
    relief: boolean;
    /** See `leanOut`. */
    lean: number;
    place(rand: () => number, radius: number): [x: number, y: number];
}

/** How far a rock leans away from the lane per unit of distance ahead, so that the corridor
 *  widens with depth and the sky behind the targets stays open. */
function leanOut(x: number, y: number, lean: number): [number, number] {
    const beside = Math.abs(x) / 24 > Math.abs(y) / 17;
    if (beside) return [Math.sign(x) * lean, Math.sign(y) * 0.05];
    return [Math.sign(x) * 0.06, y > 0 ? lean * 0.8 : -lean * 0.5];
}

/** Pushes a point clear of the corridor the fight happens in, whatever the rock's size. */
function clear(x: number, y: number, radius: number): [number, number] {
    const halfX = 24 + radius * 1.5;
    const halfY = 17 + radius * 1.5;
    if (Math.abs(x) >= halfX || Math.abs(y) >= halfY) return [x, y];
    const up = y > 0 ? 1 : -1;
    const right = x > 0 ? 1 : -1;
    return Math.abs(x) / halfX > Math.abs(y) / halfY
        ? [right * (halfX + Math.abs(x) * 0.4), y]
        : [x, up * (halfY + Math.abs(y) * 0.4)];
}

const LAYERS: readonly Layer[] = [
    {
        // Boulders and grit that whip past the ship.
        count: { low: 40, medium: 100, high: 150 },
        detail: { low: 3, medium: 5, high: 7 },
        length: 520,
        pace: 1,
        radius: [0.5, 5.5],
        relief: true,
        lean: 0.36,
        place(rand, radius) {
            const a = rand() * Math.PI * 2;
            const r = 30 + rand() ** 1.3 * 90;
            return clear(Math.cos(a) * r * 1.35, Math.sin(a) * r * 0.75 - 14, radius);
        },
    },
    {
        // The belt itself: a river of rock below and to the sides, thinning out above.
        count: { low: 320, medium: 1100, high: 2100 },
        detail: { low: 1, medium: 1, high: 2 },
        length: 1100,
        pace: 1,
        radius: [0.8, 9],
        relief: false,
        lean: 0.38,
        place(rand, radius) {
            // Few of them low in the middle, where they would crowd the targets.
            const x = (rand() < 0.5 ? -1 : 1) * (22 + rand() ** 0.8 * 290);
            const above = rand() < 0.07;
            const y = above ? 60 + rand() * 170 : -30 - rand() ** 1.3 * 130 - Math.abs(x) * 0.06;
            return clear(x, y, radius);
        },
    },
    {
        // Mountains a long way off to either side, slow enough to read as enormous.
        count: { low: 12, medium: 20, high: 30 },
        detail: { low: 4, medium: 8, high: 14 },
        length: 1500,
        pace: 0.42,
        radius: [18, 58],
        relief: true,
        lean: 0.34,
        place(rand, radius) {
            const side = rand() < 0.45 ? -1 : 1;
            return [
                side * (70 + radius * 1.5 + rand() ** 1.4 * 330),
                (rand() - 0.62) * 210 - radius * 0.3,
            ];
        },
    },
    {
        // Gravel at the edge of sight.
        count: { low: 300, medium: 1000, high: 2200 },
        detail: { low: 0, medium: 0, high: 0 },
        length: 1900,
        pace: 0.3,
        radius: [1.2, 8],
        relief: false,
        lean: 0.12,
        place(rand) {
            const x = (rand() - 0.5) * 1700;
            return [x, -70 - rand() * 160 - Math.abs(x) * 0.05 + (rand() < 0.14 ? 420 : 0)];
        },
    },
];

/** Smooth value noise for carving; only its shape matters. */
function carveNoise(x: number, y: number, z: number): number {
    const hash = (a: number, b: number, c: number) => {
        const h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647);
        const k = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((k ^ (k >>> 16)) >>> 0) / 4294967295;
    };
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const ease = (t: number) => t * t * (3 - 2 * t);
    const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
    let sum = 0;
    for (let c = 0; c < 8; c++) {
        const [a, b, d] = [c & 1, (c >> 1) & 1, (c >> 2) & 1];
        sum += hash(i + a, j + b, k + d) * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w);
    }
    return sum;
}

/** A rock of roughly unit radius: a lumpy, stretched ball with sheared faces and craters. */
function carveRock(detail: number, seed: number): THREE.BufferGeometry {
    const rng = { rngState: seed };
    const rand = () => nextRandom(rng);
    const raw = new THREE.IcosahedronGeometry(1, detail);
    raw.deleteAttribute('uv');
    raw.deleteAttribute('normal');
    const geometry = mergeVertices(raw, 1e-3);
    raw.dispose();
    const randomUnit = () =>
        new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    const cuts = Array.from({ length: 9 }, () => ({ n: randomUnit(), h: 0.62 + rand() * 0.3 }));
    const craters = Array.from({ length: 6 }, () => ({
        at: randomUnit(),
        size: 0.22 + rand() * 0.38,
    }));
    const stretch = new THREE.Vector3(
        1.25 + rand() * 0.3,
        0.72 + rand() * 0.25,
        0.9 + rand() * 0.2
    );
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const cavity = new Float32Array(position.count);
    const p = new THREE.Vector3();
    const o = seed % 97;
    for (let i = 0; i < position.count; i++) {
        const dir = p.fromBufferAttribute(position, i).normalize().clone();
        const lump =
            carveNoise(dir.x * 1.6 + o, dir.y * 1.6, dir.z * 1.6) * 0.62 +
            carveNoise(dir.x * 3.7, dir.y * 3.7 + o, dir.z * 3.7) * 0.26 +
            carveNoise(dir.x * 8.3, dir.y * 8.3, dir.z * 8.3 + o) * 0.12;
        let r = 0.68 + lump * 0.7;
        let hollow = 0;
        for (const crater of craters) {
            const d = dir.distanceTo(crater.at) / crater.size;
            if (d < 1.35) {
                const bowl = d < 1 ? (d * d - 1) * 0.2 : 0;
                const lip = 0.05 * Math.exp(-(((d - 1) / 0.16) ** 2));
                r += (bowl + lip) * crater.size;
                hollow += Math.max(0, 1 - d);
            }
        }
        p.copy(dir).multiplyScalar(r);
        for (const cut of cuts) {
            const over = p.dot(cut.n) - cut.h;
            if (over > 0) p.addScaledVector(cut.n, -over * 0.86);
        }
        cavity[i] = Math.min(1, Math.max(0, (p.length() - 0.55) / 0.4 - hollow * 0.5));
        p.multiply(stretch);
        position.setXYZ(i, p.x, p.y, p.z);
    }
    geometry.setAttribute('cavity', new THREE.BufferAttribute(cavity, 1));
    geometry.computeVertexNormals();
    return geometry;
}

const VERTEX = /* glsl */ `
    attribute vec4 place;   // x, y, start along the stream, radius
    attribute vec4 spin;    // axis, radians per second
    attribute vec3 mood;    // starting angle, tint, ice
    attribute vec2 lean;
    attribute float cavity;
    uniform float uTime, uScroll, uLength;
    varying vec3 vWorld, vNormal2, vObject;
    varying vec3 vMood;
    varying float vCavity;
    #ifdef RELIEF
    varying mat3 vTurn;
    #endif
    vec3 turn(vec3 v, vec3 k, float c, float s) {
        return v * c + cross(k, v) * s + k * dot(k, v) * (1. - c);
    }
    void main() {
        float a = mood.x + spin.w * uTime;
        float c = cos(a), s = sin(a);
        float z = mod(place.z + uScroll, uLength) - uLength + ${BEHIND.toFixed(1)};
        // Rocks swell out of nothing at the far end instead of popping in.
        float grow = smoothstep(0., .1, (z + uLength - ${BEHIND.toFixed(1)}) / uLength);
        vec3 local = position * place.w;
        vWorld = turn(local, spin.xyz, c, s) * grow + vec3(place.xy + lean * max(-z, 0.), z);
        vNormal2 = turn(normal, spin.xyz, c, s);
        vObject = position * (1.6 + place.w * .22) + mood.y * 31.;
        vMood = mood;
        vCavity = cavity;
        #ifdef RELIEF
        vTurn = mat3(turn(vec3(1., 0., 0.), spin.xyz, c, s), turn(vec3(0., 1., 0.), spin.xyz, c, s), turn(vec3(0., 0., 1.), spin.xyz, c, s));
        #endif
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
    }`;

const FRAGMENT = /* glsl */ `
    uniform samplerCube uSky;
    uniform vec3 uSun, uPlanet;
    uniform float uHaze, uTime, uLevel, uEclipse, uBar;
    varying vec3 vWorld, vNormal2, vObject;
    varying vec3 vMood;
    varying float vCavity;
    #ifdef RELIEF
    varying mat3 vTurn;
    #endif
    ${NOISE_GLSL}
    void main() {
        vec3 toEye = cameraPosition - vWorld;
        float dist = length(toEye);
        vec3 v = toEye / dist;
        vec3 n = normalize(vNormal2);
        float grit = .5;
        #ifdef RELIEF
        // Bends the normal by the slope of a rough height field, fading out with distance. The
        // slope is taken in the rock's own space and turned with it.
        float close = 1. - smoothstep(160., 620., dist);
        vec3 q = vObject * 1.5;
        grit = fbm3(q);
        if (close > 0.) {
            const float E = .07;
            vec3 g = vec3(fbm3(q + vec3(E, 0., 0.)), fbm3(q + vec3(0., E, 0.)), fbm3(q + vec3(0., 0., E))) - grit;
            g = vTurn * (g / E);
            n = normalize(n - (g - n * dot(g, n)) * close * .55);
        }
        #else
        grit = vnoise(vObject * 3.4);
        #endif
        vec3 rock = mix(vec3(.17, .125, .095), vec3(.1, .115, .125), vMood.y);
        rock = mix(rock, vec3(.3, .2, .12), smoothstep(.5, .8, grit) * .55);
        rock *= .45 + .95 * grit;
        float open = .3 + .7 * vCavity;
        // The faces take light from a little nearer than the sun itself, which would leave
        // them all in silhouette.
        float sun = dot(n, normalize(uSun + vec3(0., .2, .55)));
        float lit = smoothstep(-.04, .22, sun) * max(sun, 0.);
        float day = 1. - uEclipse;
        vec3 c = rock * vec3(1., .72, .43) * lit * 4.9 * mix(.65, 1., vCavity) * day;
        // Starlight and nebula from all round, and the planet's glow from the left.
        c += rock * mix(vec3(.07, .14, .17), vec3(.16, .25, .28), n.y * .5 + .5) * open * 1.5;
        c += rock * vec3(.55, .62, .52) * max(dot(n, vec3(-.86, .28, .42)), 0.) * open * .62 * day;
        // Dust on the silhouette lights up when the sun stands behind it.
        float edge = pow(clamp(1. - dot(n, v), 0., 1.), 4.);
        float behind = pow(max(dot(-v, uSun), 0.), 3.);
        c += vec3(1., .68, .34) * edge * (.05 + .95 * behind) * smoothstep(-.5, .3, sun) * .8 * day;
        // A few carry seams of ice, which answer the music's bars.
        float seam = smoothstep(.035, .0, abs(grit - .52)) * step(.93, vMood.z);
        c += vec3(.1, .5, .55) * seam * (.25 + lit * day + .55 * uBar);
        c *= uLevel;
        // With the sun gone, only edges turned to the burning limb still catch fire.
        float turned = dot(n, uSun);
        c += vec3(1.1, .38, .09) * edge * (.12 + .88 * behind) * smoothstep(-.1, .5, turned) * uEclipse * 1.3;
        c += rock * vec3(.95, .36, .11) * max(turned + .15, 0.) * open * uEclipse * .55;
        float far = dist * uHaze;
        float haze = 1. - exp(-pow(far, 1.35));
        vec3 dir = -v;
        vec3 air = textureLod(uSky, dir, 5.5).rgb * uLevel;
        air += vec3(1., .6, .28) * pow(max(dot(dir, uSun), 0.), 24.) * .22 * uLevel * day;
        // The planet is not in the baked sky, so the air in front of it takes its own tone.
        vec3 tone = mix(vec3(.045, .1, .11) * uLevel, vec3(.010, .008, .009), uEclipse);
        air = mix(air, tone, smoothstep(.78, .86, dot(dir, uPlanet)));
        c = mix(c, air, haze);
        // Rocks sink into the dust bank under the belt.
        float sunk = smoothstep(-40., -150., vWorld.y) * smoothstep(60., 260., dist);
        c = mix(c, air * .3 + vec3(.002, .008, .01) * uLevel, sunk * .8);
        gl_FragColor = vec4(max(c, 0.), 1.);
    }`;

export interface BeltRocks {
    group: THREE.Group;
    update(frame: Frame): void;
    dispose(): void;
}

/** Thousands of tumbling asteroids in depth layers, all clear of the lane the fight is in. */
export function createBeltRocks(
    ctx: StageContext,
    sky: THREE.CubeTexture,
    vista: BeltVista,
    blackout: Blackout,
    waves: BeatWaves
): BeltRocks {
    const group = new THREE.Group();
    const rng = { rngState: 0xbe17 };
    const rand = () => nextRandom(rng);
    const shapes = ctx.quality === 'low' ? 2 : 4;
    const owned: { dispose(): void }[] = [];
    const layers = LAYERS.map((layer) => {
        const uniforms = {
            uTime: { value: 0 },
            uScroll: { value: 0 },
            uLength: { value: layer.length },
            uSky: { value: sky },
            uSun: { value: vista.sun },
            uPlanet: { value: vista.planet },
            uLevel: blackout.light,
            uEclipse: vista.eclipse,
            uBar: waves.bar,
            uHaze: { value: 1 / (layer.pace < 1 ? 1050 : 620) },
        };
        const material = new THREE.ShaderMaterial({
            uniforms,
            defines: layer.relief && ctx.quality !== 'low' ? { RELIEF: 1 } : {},
            toneMapped: false,
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        owned.push(material);
        const each = Math.ceil(layer.count[ctx.quality] / shapes);
        for (let s = 0; s < shapes; s++) {
            const rock = carveRock(layer.detail[ctx.quality], 0x1000 + s * 77);
            const geometry = new THREE.InstancedBufferGeometry();
            geometry.index = rock.index;
            for (const name of ['position', 'normal', 'cavity']) {
                geometry.setAttribute(name, rock.getAttribute(name));
            }
            const place = new Float32Array(each * 4);
            const spin = new Float32Array(each * 4);
            const mood = new Float32Array(each * 3);
            const lean = new Float32Array(each * 2);
            const axis = new THREE.Vector3();
            for (let i = 0; i < each; i++) {
                const [small, big] = layer.radius;
                const radius = small + rand() ** 3 * (big - small);
                const [x, y] = layer.place(rand, radius);
                place.set([x, y, rand() * layer.length, radius], i * 4);
                lean.set(leanOut(x, y, layer.lean * (0.85 + rand() * 0.6)), i * 2);
                axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
                const rate = ((0.15 + rand() * 0.9) * (rand() < 0.5 ? -1 : 1)) / radius ** 0.7;
                spin.set([axis.x, axis.y, axis.z, ctx.reducedMotion ? rate * 0.3 : rate], i * 4);
                mood.set([rand() * Math.PI * 2, rand(), rand()], i * 3);
            }
            geometry.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
            geometry.setAttribute('spin', new THREE.InstancedBufferAttribute(spin, 4));
            geometry.setAttribute('mood', new THREE.InstancedBufferAttribute(mood, 3));
            geometry.setAttribute('lean', new THREE.InstancedBufferAttribute(lean, 2));
            geometry.instanceCount = each;
            const mesh = new THREE.Mesh(geometry, material);
            mesh.frustumCulled = false;
            group.add(mesh);
            owned.push(geometry);
        }
        return { layer, uniforms };
    });
    return {
        group,
        update(frame) {
            for (const { layer, uniforms } of layers) {
                uniforms.uTime.value = frame.time;
                uniforms.uScroll.value = (frame.distance * layer.pace) % layer.length;
            }
        },
        dispose() {
            for (const thing of owned) thing.dispose();
        },
    };
}
