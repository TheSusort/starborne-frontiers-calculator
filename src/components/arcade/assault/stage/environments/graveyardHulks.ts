import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl';
import { nextRandom } from '../../../../../utils/arcade/rng';
import type { StageContext } from '../contracts';
import {
    BEHIND,
    deckHeight,
    HULL_GLSL,
    PERIOD,
    TRACK_X,
    VAULT,
    WOUND,
    type HullSurface,
} from './graveyardSurface';

const FAR = 620;

/** Edges of the plates the deck is folded from, on one side of the flight path. */
const FOLDS = [0, 8.5, 11, 29, 31, 48, 66, 86, 108, 134, 164, 200, 244, 300, 370, 460];

const deg = THREE.MathUtils.degToRad;

/** Angles the vault's skin covers, counter-clockwise from straight right. */
const SKIN = { from: deg(74), to: deg(204) } as const;

function deckGeometry(): THREE.BufferGeometry {
    const position: number[] = [];
    const normal: number[] = [];
    const index: number[] = [];
    const strip = (x0: number, x1: number) => {
        const y0 = deckHeight(x0);
        const y1 = deckHeight(x1);
        const n = new THREE.Vector3(y0 - y1, x1 - x0, 0).normalize();
        const base = position.length / 3;
        position.push(x0, y0, BEHIND, x1, y1, BEHIND, x1, y1, -FAR, x0, y0, -FAR);
        for (let i = 0; i < 4; i++) normal.push(n.x, n.y, n.z);
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    for (let i = 0; i + 1 < FOLDS.length; i++) {
        strip(FOLDS[i], FOLDS[i + 1]);
        strip(-FOLDS[i + 1], -FOLDS[i]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setIndex(index);
    return geometry;
}

/** A patch of the vault's cylinder; uv holds the angle and the distance along the hull. */
function skinGeometry(): THREE.BufferGeometry {
    const steps = 48;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
        const a = SKIN.from + ((SKIN.to - SKIN.from) * i) / steps;
        const x = VAULT.x + Math.cos(a) * VAULT.radius;
        const y = VAULT.y + Math.sin(a) * VAULT.radius;
        position.push(x, y, BEHIND, x, y, -FAR);
        uv.push(a, 0, a, 1);
        if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
}

/** One frame of the vault, an I-beam bent along the arc from `from` to `to` that thins and
 *  frays at its free end. */
function ribGeometry(from: number, to: number, seed: number): THREE.BufferGeometry {
    const rng = { rngState: seed };
    const rand = () => nextRandom(rng);
    const steps = 40;
    // Cross-section: distance inwards from the skin, half width along the hull.
    const profile = [
        [0, 2.6],
        [1, 2.6],
        [1.4, 0.8],
        [4.6, 0.8],
        [5, 1.9],
        [6.2, 1.9],
    ];
    const ring = [...profile, ...[...profile].reverse().map(([d, w]) => [d, -w])];
    const position: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = from + (to - from) * t;
        const tip = Math.min(1, t * 5 + 0.12);
        const bend = (1 - Math.min(1, t * 3)) ** 2 * 5 * (rand() - 0.2);
        for (const [d, w] of ring) {
            const fray = t < 0.12 ? (rand() - 0.5) * 2.4 : (rand() - 0.5) * 0.18;
            const r = VAULT.radius - 0.4 - d * tip - bend * 0.35 + fray * 0.5;
            position.push(
                VAULT.x + Math.cos(a + fray * 0.012) * r,
                VAULT.y + Math.sin(a + fray * 0.012) * r,
                w * tip + fray * 0.4
            );
        }
    }
    const m = ring.length;
    for (let i = 0; i < steps; i++) {
        for (let j = 0; j < m; j++) {
            const a = i * m + j;
            const b = i * m + ((j + 1) % m);
            index.push(a, b, a + m, b, b + m, a + m);
        }
    }
    const smooth = new THREE.BufferGeometry();
    smooth.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    smooth.setIndex(index);
    const flat = smooth.toNonIndexed();
    flat.computeVertexNormals();
    smooth.dispose();
    return flat;
}

export interface Hulks {
    group: THREE.Group;
    dispose(): void;
}

/** The deck streaming by below, and the torn vault of a second wreck above and to the left. */
export function createHulks(ctx: StageContext, surface: HullSurface): Hulks {
    const group = new THREE.Group();
    const owned: { dispose(): void }[] = [];
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        group.add(mesh);
        owned.push(geometry, material);
    };

    add(
        deckGeometry(),
        new THREE.ShaderMaterial({
            uniforms: surface.uniforms,
            toneMapped: false,
            vertexShader: /* glsl */ `
                varying vec3 vWorld, vNormal2;
                void main() {
                    vWorld = position;
                    vNormal2 = normal;
                    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
                }`,
            fragmentShader: /* glsl */ `
                varying vec3 vWorld, vNormal2;
                ${NOISE_GLSL}
                ${HULL_GLSL}
                void main() {
                    vec3 p = hullSpace(vWorld);
                    vec3 n, broad;
                    vec4 big = plate(p, vNormal2, 128., broad);
                    vec4 t = plate(p, vNormal2, 40., n);
                    n = normalize(n + (broad - vNormal2) * 1.2);
                    vec4 scar = texture2D(uScars, p.xz / 320.);
                    float burnt = smoothstep(.6, .8, scar.r + (scar.g - .5) * .3) * .8;
                    float tone = t.b * (.45 + big.b);
                    vec3 albedo = mix(vec3(.05, .066, .075), vec3(.17, .2, .21), tone);
                    albedo = mix(albedo, vec3(.15, .085, .05), smoothstep(.55, .85, scar.g) * .55);
                    albedo *= 1. - .85 * burnt;
                    float gloss = clamp(.25 + tone * .8 - scar.g * .45, .05, 1.) * (1. - burnt);
                    // The trench's depths only see a strip of sky.
                    float open = mix(1., .32, smoothstep(-14., -25., vWorld.y) * step(abs(vWorld.x), 11.5));
                    vec2 block = vec2(floor(p.x / 10.), mod(floor(p.z / 10.), PERIOD / 10.));
                    float keep = step(.55, hash21(block + 3.)) * (1. - burnt);
                    float away = smoothstep(260., 90., -vWorld.z) * smoothstep(9., 16., abs(vWorld.x));
                    vec3 glow = mix(vec3(.9, .5, .22), LAMP * 1.3, step(.6, hash21(block))) * t.a * keep * away * .8
                        * powered(hash21(floor(block / 3.) + 7.) * 40.);
                    float side = abs(vWorld.x) - ${TRACK_X.toFixed(2)};
                    if (abs(side) < 3. && uDark < 1.) {
                        // Runway lights on both lips of the trench; the beats run down them.
                        vec2 stud = vec2(side, (fract(p.z / 8.) - .5) * 8.);
                        vec2 px = vec2(fwidth(vWorld.x), fwidth(p.z));
                        vec2 size = vec2(.16, .85);
                        vec2 inside = smoothstep(size + px, size - px * .4, abs(stud)) * clamp(size / px, 0., 1.);
                        float id = mod(floor(p.z / 8.), PERIOD / 8.) + step(0., vWorld.x) * 100.;
                        float wave = waveAt(vWorld.z);
                        float halo = exp(-dot(stud * vec2(1.6, .7), stud * vec2(1.6, .7)));
                        glow += TRACK * powered(id) * mix(uLevel, 1., .4)
                            * (inside.x * inside.y * (.22 + 5. * wave) + halo * (.015 + .55 * wave));
                    }
                    // Where the plating is gone, look down past the frames into the hull: the ray
                    // goes on to a lower deck, and some of those still burn.
                    float hole = scar.r + (t.b - .5) * .06 - ${WOUND.toFixed(3)};
                    float torn = smoothstep(0., .012, hole) * step(11.5, abs(vWorld.x));
                    if (uDark > 0.) {
                        // With the power gone, embers show in the seams all round the wounds.
                        float seams = smoothstep(.42, .12, t.b) + smoothstep(.40, .10, big.b) * .7;
                        float near = smoothstep(-.26, -.01, hole) * step(11.5, abs(vWorld.x));
                        glow += mix(vec3(.60, .055, .010), vec3(1.7, .50, .09), near * near) * seams * near * near
                            * (.35 + .9 * scar.g) * uDark * burning(vWorld.z) * .55;
                    }
                    vec3 c = finish(vWorld, n, albedo, gloss, open, glow);
                    // Peeled metal along the lip.
                    float steep = length(vec2(dFdx(hole), dFdy(hole))) / max(length(dFdx(p.xz)) + length(dFdy(p.xz)), 1e-4);
                    float inset = -hole / max(steep, 1e-4);
                    float lip = smoothstep(1.1, .2, inset) * step(0., inset) * smoothstep(-.035, -.012, hole) * step(11.5, abs(vWorld.x));
                    c = mix(c, STARLIGHT * uLevel * (.1 + .3 * scar.g), lip * smoothstep(260., 40., -vWorld.z) * .75);
                    if (torn > 0.) {
                        vec3 d = normalize(vWorld - cameraPosition);
                        vec3 q = p + d * min(9. / max(-d.y, .05), 60.);
                        vec4 under = texture2D(uPanels, q.xz / 40. + .37);
                        // Longerons, then thinner frames, some of them missing.
                        vec2 cell = floor(q.xz / vec2(9., 4.));
                        vec2 f = abs(fract(q.xz / vec2(9., 4.)) - .5);
                        float frame = max(smoothstep(.43, .45, f.x), smoothstep(.38, .42, f.y) * step(.35, hash21(mod(cell, 160.))));
                        float heat = smoothstep(.45, .85, texture2D(uScars, q.xz / 80.).b)
                            * (.35 + 1.1 * texture2D(uScars, q.xz / 40.).g);
                        // Daylight reaches the near side of the pit and dies further in.
                        float reach = exp(-(p.z - q.z) * .05);
                        vec3 pit = vec3(.09, .15, .18) * (.2 + under.b) * (.3 + frame * .9) * (.3 + reach) * uLevel;
                        // The fire eats its way up once nothing else is lit.
                        heat = min(heat + uDark * .22, 1.);
                        pit += mix(vec3(.5, .06, .015), mix(vec3(2.6, 1.05, .26), vec3(1.7, .50, .085), uDark), heat) * heat * (.3 + under.b) * (1. - .9 * frame)
                            * (.8 + .2 * sin(uTime * 2.3 + q.x * .4) * uPulse) * smoothstep(12., mix(26., 15., uDark), abs(vWorld.x))
                            * burning(vWorld.z);
                        float dist = length(vWorld - cameraPosition);
                        pit = mix(pit, airTowards(d), 1. - exp(-pow(dist * .0041, 1.5)));
                        c = mix(c, pit, torn);
                    }
                    gl_FragColor = vec4(max(c, 0.), 1.);
                }`,
        })
    );

    const smooth = ctx.quality !== 'low';
    add(
        skinGeometry(),
        new THREE.ShaderMaterial({
            uniforms: surface.uniforms,
            side: THREE.DoubleSide,
            alphaToCoverage: smooth,
            toneMapped: false,
            vertexShader: /* glsl */ `
                varying vec3 vWorld;
                varying float vAngle;
                void main() {
                    vWorld = position;
                    vAngle = uv.x;
                    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
                }`,
            fragmentShader: /* glsl */ `
                varying vec3 vWorld;
                varying float vAngle;
                ${NOISE_GLSL}
                ${HULL_GLSL}
                void main() {
                    vec3 p = hullSpace(vWorld);
                    vec2 arc = vec2(vAngle * ${VAULT.radius.toFixed(1)}, p.z);
                    vec4 scar = texture2D(uScars, arc / 320.);
                    vec4 fine = texture2D(uScars, arc / 80.);
                    vec4 t = texture2D(uPanels, arc / 64.);
                    // Whole plates go missing round the wounds, so the edges follow the seams.
                    float loose = scar.r + (fine.g - .5) * .16 + (t.b - .5) * .12;
                    loose += .5 * smoothstep(${(SKIN.from + 0.75).toFixed(3)}, ${SKIN.from.toFixed(3)}, vAngle);
                    float hold = .53 - loose;
                    float a = hold / max(fwidth(hold), 1e-4) + .5;
                    if (a <= 0.) discard;
                    vec3 inward = vec3(-cos(vAngle), -sin(vAngle), 0.);
                    vec3 along = vec3(sin(vAngle), -cos(vAngle), 0.);
                    vec2 s = (t.rg - .5) * 2.;
                    vec3 n = normalize(inward + along * s.x + vec3(0., 0., s.y));
                    vec3 albedo = mix(vec3(.035, .048, .055), vec3(.13, .155, .165), t.b);
                    albedo = mix(albedo, vec3(.13, .07, .04), smoothstep(.55, .85, fine.g) * .5);
                    float lip = smoothstep(.035, .0, hold);
                    albedo *= 1. - .6 * smoothstep(.14, .02, hold);
                    // Sky light creeps round the torn lip.
                    vec3 glow = textureLod(uSky, -inward, 4.).rgb * lip * 1.4 * uLevel;
                    vec2 block = vec2(floor(arc.x / 16.), mod(floor(arc.y / 16.), PERIOD / 16.));
                    float lamps = t.a * step(.5, hash21(block)) * powered(hash21(floor(block / 2.) + 5.) * 60.);
                    glow += mix(vec3(1., .55, .24), LAMP * 1.5, step(.7, hash21(block + 9.))) * lamps * .9;
                    glow += albedo * textureLod(uSky, inward, 6.).rgb * 1.5 * uLevel;
                    gl_FragColor = vec4(finish(vWorld, n, albedo, .35, .8, glow), clamp(a, 0., 1.));
                }`,
        })
    );

    const spans: [number, number][] = [
        [30, 204],
        [58, 204],
        [18, 204],
        [96, 204],
    ];
    const rng = { rngState: 0x71b5 };
    const rand = () => nextRandom(rng);
    const beam = new THREE.ShaderMaterial({
        uniforms: surface.uniforms,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
            attribute vec2 station;
            uniform float uScroll;
            varying vec3 vWorld, vNormal2;
            void main() {
                float z = mod(station.x + uScroll, ${PERIOD.toFixed(1)}) - ${(PERIOD - BEHIND).toFixed(1)};
                vWorld = position + vec3(0., 0., z + (position.y - 20.) * station.y);
                vNormal2 = normal;
                gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vWorld, vNormal2;
            ${NOISE_GLSL}
            ${HULL_GLSL}
            void main() {
                vec3 p = hullSpace(vWorld);
                vec3 face = normalize(vNormal2) * (gl_FrontFacing ? 1. : -1.);
                vec3 n;
                vec4 t = plate(p, face, 32., n);
                vec4 scar = texture2D(uScars, p.zy / 80.);
                vec3 albedo = mix(vec3(.045, .06, .068), vec3(.16, .19, .2), t.b);
                albedo = mix(albedo, vec3(.17, .09, .05), smoothstep(.5, .8, scar.g) * .6);
                // Each frame of the vault answers a passing beat along its inner edges.
                float inner = clamp((${(VAULT.radius - 0.5).toFixed(1)} - length(vWorld.xy - vec2(${VAULT.x.toFixed(1)}, ${VAULT.y.toFixed(1)}))) / 6., 0., 1.);
                vec3 glow = TRACK * waveAt(vWorld.z) * (1. - uDark) * (albedo * 1.6 + .02 * inner * inner);
                gl_FragColor = vec4(finish(vWorld, n, albedo, .4, .9, glow), 1.);
            }`,
    });
    const stations = 20;
    spans.forEach(([from, to], variant) => {
        const rib = ribGeometry(deg(from), deg(to), 0x90 + variant);
        const geometry = new THREE.InstancedBufferGeometry();
        for (const name of ['position', 'normal']) {
            geometry.setAttribute(name, rib.getAttribute(name));
        }
        const station: number[] = [];
        for (let i = variant; i < stations; i += spans.length) {
            station.push(
                (i * PERIOD) / stations + (rand() - 0.5) * 9,
                (rand() - 0.5) * (rand() < 0.3 ? 0.5 : 0.12)
            );
        }
        geometry.setAttribute(
            'station',
            new THREE.InstancedBufferAttribute(new Float32Array(station), 2)
        );
        geometry.instanceCount = station.length / 2;
        const mesh = new THREE.Mesh(geometry, beam);
        mesh.frustumCulled = false;
        group.add(mesh);
        owned.push(geometry);
    });
    owned.push(beam);
    return {
        group,
        dispose() {
            for (const thing of owned) thing.dispose();
        },
    };
}
