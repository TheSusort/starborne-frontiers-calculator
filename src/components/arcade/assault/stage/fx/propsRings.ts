import * as THREE from 'three';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import { GOLD } from './palette';
import {
    Batch,
    GeometryKit,
    SlotPool,
    clamp01,
    follow,
    idHash,
    solidMaterial,
    type PropKit,
    type PropPart,
} from './propsShared';

const CAPACITY = 16;
const TAU = Math.PI * 2;
/** Seconds a gate takes to burst open once flown through, or to fall apart once missed. */
const AFTER_SECONDS = 0.75;
/** Rings fade in over this stretch of depth. */
const APPEAR_Z = 300;

/** What the ring shader reads from a part's last channel: which way it turns about the axis. */
const STILL = 0;
const FORTH = 1;
const BACK = 2;

/** A gate of inner radius 1: a hoop of light inside two broken armour rings. */
function gateGeometry(low: boolean): THREE.BufferGeometry {
    const kit = new GeometryKit();
    kit.add(new THREE.TorusGeometry(1.03, 0.011, 6, low ? 40 : 72), [1.7, 0.1, -1, STILL]);
    const arcs = 3;
    for (let i = 0; i < arcs; i++) {
        const middle = ((i + 0.5) / arcs) * TAU;
        const u = middle / TAU;
        const half = (TAU / arcs) * 0.36;
        const plate = [0, 1.1, u, FORTH] as const;
        kit.arc(1.075, 1.13, -0.055, 0.055, middle - half, middle + half, low ? 6 : 12, plate);
        const inner = half * 0.72;
        kit.arc(1.13, 1.2, -0.035, 0.035, middle - inner, middle + inner, low ? 5 : 9, [
            0,
            0.8,
            u,
            FORTH,
        ]);
        kit.arc(1.092, 1.112, 0.054, 0.062, middle - half * 0.92, middle + half * 0.92, 10, [
            1.5,
            0.2,
            u,
            FORTH,
        ]);
        for (const end of [-1, 1]) {
            const a = middle + end * half;
            kit.arc(1.06, 1.16, -0.075, 0.075, a - 0.03, a + 0.03, 1, [0, 1.5, u, FORTH]);
        }
    }
    const fins = 6;
    for (let i = 0; i < fins; i++) {
        const middle = (i / fins) * TAU;
        const u = middle / TAU;
        // Arrowheads pointing into the gate.
        const at = (r: number, a: number, z: number) =>
            [Math.cos(middle + a) * r, Math.sin(middle + a) * r, z] as const;
        for (const z of [0.03, -0.03]) {
            const tip = at(1.27, 0, z);
            const left = at(1.35, 0.06, z);
            const right = at(1.35, -0.06, z);
            const notch = at(1.315, 0, z);
            const part = [0.8, 0.3, u, BACK] as const;
            if (z > 0) kit.tri(tip, right, notch, part).tri(tip, notch, left, part);
            else kit.tri(tip, notch, right, part).tri(tip, left, notch, part);
        }
    }
    return kit.build();
}

const at = new THREE.Vector3();
const turn = new THREE.Quaternion();

export function createRings(props: PropKit): PropPart {
    const batch = new Batch(
        gateGeometry(props.low),
        solidMaterial(props, {
            key: 'gate',
            color: 0x8d97ab,
            metalness: 0.95,
            roughness: 0.42,
            envMapIntensity: 1.6,
            side: THREE.DoubleSide,
            uniforms: { uGold: { value: GOLD }, uPixel: props.uniforms.uPixel },
            pars: 'uniform vec3 uGold; uniform float uPixel;',
            vertex: /* glsl */ `
                float after = aFx.x, won = max(0., aFx.y), lost = max(0., -aFx.y);
                float group = aPart.w;
                // Pieces shrink away; those of a missed gate before they reach the eye.
                float gone = won * smoothstep(.15, .9, after) + lost * smoothstep(.04, .3, after);
                float size = length(instanceMatrix[0].xyz);
                if (group < .5) {
                    // The hoop never gets thinner than a pixel or so.
                    float away = length((modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz);
                    transformed += normal * max(0., away * uPixel * .85 / size - .011);
                    transformed -= normal * .011 * mix(gone, after, won);
                } else {
                    float mid = aPart.z * 6.2832;
                    float rnd = fract(sin(mid * 91.7 + aFx.w * 40.) * 4375.5);
                    float open = 1. - (1. - after) * (1. - after) * (1. - after);
                    vec2 out2 = vec2(cos(mid), sin(mid));
                    transformed.xy += out2 * open * won * (group < 1.5 ? .35 : .9);
                    // A missed gate drifts apart, every piece tumbling its own way.
                    vec2 local = (transformed.xy - out2 * 1.12) * (1. - gone);
                    float a = lost * after * (rnd - .5) * 5.;
                    local = mat2(cos(a), sin(a), -sin(a), cos(a)) * local;
                    transformed.xy = local + out2 * (1.12 + lost * after * (.25 + rnd * .7));
                    transformed.z += lost * after * (rnd - .4) * 1.6;
                    float spin = (group < 1.5 ? .55 : -.35) * uTime + (group < 1.5 ? 2.4 : -1.6) * open * won;
                    transformed.xy = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * transformed.xy;
                }`,
            surface: 'diffuseColor.rgb = mix(diffuseColor.rgb, uGold, .55 * max(0., vFx.y));',
            glow: /* glsl */ `
                float after = vFx.x, won = max(0., vFx.y), lost = max(0., -vFx.y);
                vec3 calm = vPart.w < .5 ? vec3(1., .84, .58) : uGold;
                vec3 hue = mix(calm, mix(uGold, vec3(1., .95, .8), .4 * (1. - after)), won);
                float run = vPart.w > 1.5 ? .45 + .9 * pow(.5 + .499 * sin(uTime * 6. - 1.2), 4.) : .8 + .3 * uBeat;
                glow = hue * vPart.x * run * vFx.z;
                glow *= mix(1., 2.2 * pow(max(0., 1. - after), 1.6), won);
                glow *= mix(1., .5, lost);
                glow += uGold * won * (1. - after) * (1. - after) * .25;
`,
        }),
        CAPACITY
    );
    const pool = new SlotPool(CAPACITY);
    /** x, y, z, radius, and seconds since the player reached it. */
    const memory = new Float32Array(CAPACITY * 5);
    const result = new Int8Array(CAPACITY);
    return {
        group: batch.mesh,
        update(state: AssaultState, { dt, time, reducedMotion }: Frame) {
            batch.begin();
            pool.begin();
            for (const ring of state.rings) {
                const slot = pool.take(ring.id);
                if (slot < 0) continue;
                const o = slot * 5;
                if (pool.fresh) {
                    memory[o + 4] = 0;
                    result[slot] = 0;
                }
                if (result[slot] !== 0) continue;
                memory[o] = ring.x;
                memory[o + 1] = ring.y;
                memory[o + 2] = ring.z;
                memory[o + 3] = ring.r;
                result[slot] = ring.result;
            }
            for (let slot = 0; slot < CAPACITY; slot++) {
                const id = pool.ids[slot];
                if (id < 0) continue;
                const o = slot * 5;
                const won = result[slot];
                if (won !== 0) {
                    memory[o + 4] += dt / AFTER_SECONDS;
                    // A gate that was flown through rides along with the ship while it bursts.
                    memory[o + 2] += dt * (won > 0 ? 3 : 42);
                    if (won > 0) {
                        const pull = follow(9, dt);
                        memory[o] += (state.player.x - memory[o]) * pull;
                        memory[o + 1] += (state.player.y - memory[o + 1]) * pull;
                    }
                }
                const after = memory[o + 4];
                if (after >= 1 || (won === 0 && pool.stale(slot))) {
                    if (pool.stale(slot)) pool.release(slot);
                    continue;
                }
                const z = memory[o + 2];
                const shown = clamp01((APPEAR_Z + z) / 70);
                if (shown <= 0) continue;
                const seed = idHash(id);
                at.set(memory[o], memory[o + 1], z);
                turn.identity();
                const sway = reducedMotion ? 0 : 0.1 * (won === 0 ? 1 : 0);
                turn.set(
                    Math.sin(time * 1.1 + seed * 9) * sway,
                    Math.cos(time * 0.9 + seed * 7) * sway,
                    0,
                    1
                ).normalize();
                const open = 1 - (1 - after) ** 3;
                const near = 0.6 + 0.6 * clamp01(1 + z / 130);
                batch.place(
                    at,
                    turn,
                    memory[o + 3] * (won > 0 ? 1 + 0.85 * open : 1) * (0.4 + 0.6 * shown),
                    after,
                    won,
                    shown * near,
                    seed
                );
            }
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
