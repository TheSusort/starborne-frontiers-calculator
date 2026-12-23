import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SectorTheme } from '../../../../../utils/arcade/assault/sectors';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import { NOISE_GLSL } from '../glsl';
import {
    Batch,
    HAZARD,
    SlotPool,
    clamp01,
    follow,
    idHash,
    solidMaterial,
    type PropKit,
    type PropPart,
} from './propsShared';

const CAPACITY = 48;

/** Smooth 3D value noise, 0..1. */
function noise3(x: number, y: number, z: number, seed: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const ease = (t: number) => t * t * (3 - 2 * t);
    const fx = ease(x - xi);
    const fy = ease(y - yi);
    const fz = ease(z - zi);
    const at = (i: number, j: number, k: number) => {
        const n = Math.sin((xi + i) * 127.1 + (yi + j) * 311.7 + (zi + k) * 74.7 + seed * 19.3);
        return n * 43758.5453 - Math.floor(n * 43758.5453);
    };
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    return mix(
        mix(mix(at(0, 0, 0), at(1, 0, 0), fx), mix(at(0, 1, 0), at(1, 1, 0), fx), fy),
        mix(mix(at(0, 0, 1), at(1, 0, 1), fx), mix(at(0, 1, 1), at(1, 1, 1), fx), fy),
        fz
    );
}

/** A boulder that fills the unit sphere it is hit by: a lumpy ball, split along a few planes and
 *  pocked with craters. */
function rockGeometry(seed: number, detail: number): THREE.BufferGeometry {
    const base = new THREE.IcosahedronGeometry(1, detail);
    base.deleteAttribute('uv');
    base.deleteAttribute('normal');
    const g = mergeVertices(base, 1e-4);
    base.dispose();
    const { position } = g.attributes;
    const direction = (i: number, salt: number) => {
        const y = idHash(seed * 31 + i, salt) * 2 - 1;
        const a = idHash(seed * 17 + i, salt + 1) * Math.PI * 2;
        const r = Math.sqrt(1 - y * y);
        return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    };
    const cuts = Array.from({ length: 11 }, (_, i) => ({
        n: direction(i, 3),
        d: 0.76 + 0.2 * idHash(seed + i, 9),
    }));
    const craters = Array.from({ length: 6 }, (_, i) => ({
        n: direction(i, 21),
        size: 0.2 + 0.26 * idHash(seed + i, 23),
    }));
    const p = new THREE.Vector3();
    let widest = 0;
    for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).normalize();
        const lumps = noise3(p.x * 1.3 + 7, p.y * 1.3, p.z * 1.3, seed);
        const grit = noise3(p.x * 4 + 3, p.y * 4, p.z * 4, seed + 2);
        let r = 0.8 + 0.42 * lumps;
        for (const cut of cuts) {
            const facing = p.dot(cut.n);
            if (facing > 0.2) r = Math.min(r, cut.d / facing);
        }
        for (const crater of craters) {
            const d = Math.acos(Math.min(1, p.dot(crater.n))) / crater.size;
            if (d < 1.35) {
                const bowl = d < 1 ? -(1 - d * d) * 0.55 : 0;
                r += (bowl + 0.16 * Math.exp(-((d - 1) ** 2) * 22)) * crater.size * 0.55;
            }
        }
        r += (grit - 0.5) * 0.09;
        p.multiplyScalar(r);
        position.setXYZ(i, p.x, p.y, p.z);
        widest = Math.max(widest, r);
    }
    g.scale(1.1 / widest, 1.1 / widest, 1.1 / widest);
    g.computeVertexNormals();
    const parts = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) parts[i * 4 + 1] = 1;
    g.setAttribute('aPart', new THREE.BufferAttribute(parts, 4));
    return g;
}

const ROCK_TINT: Record<SectorTheme, number> = {
    neon: 0x9c94ad,
    belt: 0x9c9088,
    graveyard: 0x8b9c95,
    horizon: 0x9688a8,
    storm: 0xa88078,
};

const at = new THREE.Vector3();
const axis = new THREE.Vector3();
const turn = new THREE.Quaternion();

export function createRocks(props: PropKit): PropPart {
    const tint = new THREE.Color(ROCK_TINT.belt);
    const material = solidMaterial(props, {
        key: `rock-${props.low ? 'low' : 'full'}`,
        color: 0xffffff,
        metalness: 0.12,
        roughness: 0.9,
        envMapIntensity: 0.9,
        uniforms: { uRock: { value: tint }, uHot: { value: HAZARD } },
        pars: `uniform vec3 uRock, uHot; ${NOISE_GLSL}`,
        surface: /* glsl */ `
            vec3 q = vObj + vFx.w * 17.;
            float big = fbm3(q * 2.1);
            #define FINE ${props.low ? 0 : 1}
            #if FINE
                float fine = fbm3(q * 7.5);
                // Bump: tilt the normal down the slope of the grain.
                float height = big * .16 + fine * .055;
                vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
                vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
                float det = dot(dpx, r1);
                float size = length(dpx) + length(dpy);
                vec3 grad = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2) * vFx.z;
                // A triangle seen edge-on has no slope to divide by.
                if (abs(det) > 0.) normal = normalize(normal - clamp(grad / abs(det), -3., 3.) * smoothstep(.12, .01, size / vFx.z));
            #else
                float fine = vnoise(q * 9.);
                // Without the bump, half of the facet's own normal keeps the rock rough.
                vec3 facet = cross(dFdx(vViewPosition), dFdy(vViewPosition));
                float area = length(facet);
                if (area > 0.) normal = normalize(normal + facet / area * sign(dot(facet, normal)) * .9);
            #endif
            float dust = smoothstep(.35, .62, big * .7 + fine * .3);
            diffuseColor.rgb = uRock * mix(.42, 1.15, dust) * (.55 + .95 * fine);
            // Ore: thin bright seams along the creases of one noise.
            float crease = abs(vnoise(q * 1.7 + 5.) + .35 * (fine - .5) - .5);
            float seam = smoothstep(.028, .004, crease) * smoothstep(.4, .62, vnoise(q * 1.1 + 31.));
            float bed = smoothstep(.09, .02, crease) * smoothstep(.4, .62, vnoise(q * 1.1 + 31.));
            diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * .25, bed * .6);
            roughnessFactor -= .45 * bed;`,
        glow: /* glsl */ `
            float heat = vFx.x, wear = vFx.y;
            float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
            float rim = pow(1. - facing, 3.);
            glow = uAccent * (seam * .7 + bed * .05) * (.75 + .5 * sin(uTime * 1.6 + vFx.w * 30. + vObj.x * 3.));
            glow += mix(uHot, uAccent, .35) * rim * .55;
            // Hits open glowing cracks, and heat the face while they land.
            float crack = smoothstep(.05 * (heat + wear), 0., abs(vnoise(q * 3.1 + big * 2.6) + .3 * (fine - .5) - .5) - .012 * wear);
            vec3 ember = mix(uHot, vec3(1., .6, .22), heat * .8);
            glow += ember * crack * (wear * 1.1 + heat * 1.8);
            glow += ember * heat * (.05 + .7 * rim + .14 * dust);`,
    });
    const variants = props.low ? 3 : 4;
    const detail = props.low ? 6 : 13;
    const batches = Array.from(
        { length: variants },
        (_, i) => new Batch(rockGeometry(i * 7 + 3, detail), material, CAPACITY)
    );
    const group = new THREE.Group();
    for (const b of batches) group.add(b.mesh);
    const pool = new SlotPool(CAPACITY);
    const heat = new Float32Array(CAPACITY);
    const toughest = new Float32Array(CAPACITY);
    return {
        group,
        setSector: (theme) => void tint.setHex(ROCK_TINT[theme]),
        update(state: AssaultState, { dt, time, reducedMotion }: Frame) {
            for (const b of batches) b.begin();
            pool.begin();
            const cooling = follow(3.2, dt);
            for (const a of state.asteroids) {
                const slot = pool.take(a.id);
                if (slot < 0) continue;
                if (pool.fresh) {
                    heat[slot] = 0;
                    toughest[slot] = a.hp;
                }
                heat[slot] = Math.max(heat[slot] * (1 - cooling), a.flash);
                const seed = idHash(a.id);
                axis.set(seed - 0.5, idHash(a.id, 1) - 0.5, idHash(a.id, 2) - 0.5).normalize();
                const pace = (0.35 + 1.5 * idHash(a.id, 3)) / Math.sqrt(a.r);
                turn.setFromAxisAngle(axis, seed * 9 + time * pace * (reducedMotion ? 0.4 : 1.6));
                at.set(a.x, a.y, a.z);
                const wear = clamp01(1 - a.hp / Math.max(1, toughest[slot]));
                batches[a.id % variants].place(at, turn, a.r, heat[slot], wear, a.r, seed);
            }
            for (let i = 0; i < CAPACITY; i++) if (pool.stale(i)) pool.release(i);
            for (const b of batches) b.end();
        },
        clear() {
            pool.clear();
            for (const b of batches) {
                b.begin();
                b.end();
            }
        },
        dispose() {
            for (const b of batches) b.dispose();
        },
    };
}
