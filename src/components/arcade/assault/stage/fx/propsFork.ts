import * as THREE from 'three';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import { AMBER } from './palette';
import {
    Batch,
    GeometryKit,
    clamp01,
    follow,
    solidMaterial,
    type Move,
    type Part,
    type PropKit,
    type PropPart,
} from './propsShared';

const TAU = Math.PI * 2;
/** Seconds the gates take to flare or fall once the ship has reached them. */
const AFTER_SECONDS = 1.5;
/** They rise into being over this stretch of depth. */
const APPEAR_FROM = -330;
const APPEAR_OVER = 60;
/** Lamps on the way to each gate. */
const LAMPS = 14;
const COOL = new THREE.Color(0xd8ecff);

type P3 = readonly [number, number, number];
const steel = (tone: number): Part => [0, tone, 0, 0];
const lit = (glow: number, u = -1, heat = 0.1): Part => [glow, 0.2, u, heat];
/** What `aMove` holds: turns per second about the axis, the angle the part sits at, and how far
 *  out it is thrown when the gate goes. */
const moving = (rate: number, angle: number, throwOut: number): Move => [rate, angle, throwOut, 1];

/** The frame both gates share: a hoop of light in a heavy broken ring. Inner radius 1. */
function frame(kit: GeometryKit, low: boolean): void {
    kit.move = [0, 0, 0, 0];
    kit.arc(0.985, 1.012, -0.03, 0.03, 0, TAU, low ? 48 : 96, lit(1.9, -1, 0.3), false);
    const blocks = 8;
    for (let i = 0; i < blocks; i++) {
        const a = (i / blocks) * TAU;
        const half = (TAU / blocks) * 0.42;
        const steps = low ? 3 : 6;
        kit.move = moving(0, a, 1);
        kit.arc(1.03, 1.19, -0.1, 0.1, a - half, a + half, steps, steel(1));
        kit.arc(1.19, 1.24, -0.06, 0.06, a - half * 0.8, a + half * 0.8, steps, steel(0.6));
        kit.arc(1.075, 1.1, 0.1, 0.112, a - half * 0.86, a + half * 0.86, steps, lit(1.3, i / 8));
        kit.arc(1.024, 1.031, -0.07, 0.07, a - half, a + half, steps, lit(1.1, i / 8));
        for (const e of [-1, 1]) {
            const m = a + e * half * 0.93;
            kit.arc(1.0, 1.27, -0.135, 0.135, m - 0.028, m + 0.028, 1, steel(1.25));
        }
    }
}

/** A blade standing out from the ring at `angle`. */
function spire(kit: GeometryKit, angle: number, from: number, to: number, wide: number): void {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const at = (r: number, side: number, z: number): P3 => [c * r - s * side, s * r + c * side, z];
    const waist = from + (to - from) * 0.24;
    for (const z of [-1, 1]) {
        for (const m of [-1, 1]) {
            const faces: readonly (readonly [P3, P3, P3])[] = [
                [at(from, 0, z * 0.085), at(from, m * wide * 0.55, 0), at(waist, m * wide, 0)],
                [at(from, 0, z * 0.085), at(waist, m * wide, 0), at(waist, 0, z * 0.11)],
                [at(waist, 0, z * 0.11), at(waist, m * wide, 0), at(to, 0, 0)],
            ];
            for (const [p, q, r] of faces) {
                if (z * m > 0) kit.tri(p, q, r, steel(m > 0 ? 1 : 0.8));
                else kit.tri(p, r, q, steel(m > 0 ? 1 : 0.8));
            }
        }
        // A thread of light down its keel.
        kit.bar(
            at(from + 0.03, 0, z * 0.1),
            at(to * 0.97, 0, z * 0.012),
            0.014,
            0.014,
            lit(1.9, 0.5)
        );
    }
}

/** The plain way: four tall blades, still and symmetrical. */
function plainGeometry(low: boolean): THREE.BufferGeometry {
    const kit = new GeometryKit();
    frame(kit, low);
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        kit.move = moving(0, a, 1.5);
        spire(kit, a, 1.24, i % 2 === 0 ? 1.95 : 2.1, 0.13);
    }
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU;
        kit.move = moving(0, a, 1.2);
        kit.arc(1.3, 1.345, -0.03, 0.03, a - 0.3, a + 0.3, low ? 4 : 8, steel(0.9));
        kit.arc(1.345, 1.355, -0.02, 0.02, a - 0.27, a + 0.27, low ? 4 : 8, lit(1.2, i / 4));
    }
    return kit.build(true);
}

/** The contract's: a crown of thorns turning round it, over a band of chevrons that run the other
 *  way. */
function contractGeometry(low: boolean): THREE.BufferGeometry {
    const kit = new GeometryKit();
    frame(kit, low);
    const thorns = 12;
    for (let i = 0; i < thorns; i++) {
        const a = (i / thorns) * TAU;
        const tall = i % 3 === 0;
        kit.move = moving(0.32, a, 1.6);
        spire(kit, a, 1.36, tall ? 1.98 : 1.68, tall ? 0.13 : 0.085);
    }
    for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        kit.move = moving(0.32, a, 1.4);
        kit.arc(1.31, 1.38, -0.05, 0.05, a - 0.48, a + 0.48, low ? 4 : 8, steel(1.1));
    }
    const marks = 24;
    for (let i = 0; i < marks; i++) {
        const a = (i / marks) * TAU;
        kit.move = moving(-0.55, a, 1.1);
        const at = (r: number, d: number, z: number): P3 => [
            Math.cos(a + d) * r,
            Math.sin(a + d) * r,
            z,
        ];
        for (const z of [0.125, -0.125]) {
            const mark = lit(1.35, i / marks, 0.02);
            const p = [
                at(1.125, 0, z),
                at(1.125, 0.075, z),
                at(1.17, 0.13, z),
                at(1.17, 0.055, z),
                at(1.215, 0.075, z),
                at(1.215, 0, z),
            ] as const;
            if (z > 0) kit.quad(p[0], p[1], p[2], p[3], mark).quad(p[3], p[2], p[4], p[5], mark);
            else kit.quad(p[3], p[2], p[1], p[0], mark).quad(p[5], p[4], p[2], p[3], mark);
        }
    }
    return kit.build(true);
}

/** The curtain of light in each gate, and the beacon that stands over it. */
function createLights(props: PropKit) {
    const geometry = new THREE.InstancedBufferGeometry();
    // Three quads, told apart by z: 0 the corona behind the gate, 1 the curtain across it, 2 the
    // beacon.
    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
            [0, 1, 2].flatMap((layer) => [-1, -1, layer, 1, -1, layer, 1, 1, layer, -1, 1, layer]),
            3
        )
    );
    geometry.setIndex([0, 4, 8].flatMap((k) => [k, k + 1, k + 2, k, k + 2, k + 3]));
    const at = new THREE.InstancedBufferAttribute(new Float32Array(8), 4);
    const look = new THREE.InstancedBufferAttribute(new Float32Array(8), 4);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(6), 3);
    for (const [name, a] of Object.entries({ aAt: at, aLook: look, aTint: tint })) {
        a.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute(name, a);
    }
    const material = new THREE.ShaderMaterial({
        uniforms: { uTime: props.uniforms.uTime, uPixel: props.uniforms.uPixel },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        vertexShader: /* glsl */ `
            uniform float uPixel;
            attribute vec4 aAt;     // middle, radius
            attribute vec4 aLook;   // presence, flare, 1 for the contract, seconds since passed
            attribute vec3 aTint;
            centroid varying vec2 vP;
            flat varying vec4 vLook; flat varying vec3 vTint; flat varying float vLayer;
            void main() {
                vLook = aLook; vTint = aTint; vLayer = position.z; vP = position.xy;
                vec3 at = aAt.xyz;
                float eye = distance(cameraPosition, at);
                if (position.z < .5) {
                    // Shines from afar, and is gone before the gate fills the view.
                    vLook.x *= smoothstep(35., 130., eye);
                    at.xy += position.xy * aAt.w * 3.6;
                } else if (position.z < 1.5) at.xy += position.xy * aAt.w * 1.02;
                else {
                    at.x += position.x * max(aAt.w * .16, eye * uPixel * 9.);
                    at.y += position.y * aAt.w * 9.;
                }
                gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            centroid varying vec2 vP;
            flat varying vec4 vLook; flat varying vec3 vTint; flat varying float vLayer;
            float hash(float n) { return fract(sin(n * 127.1) * 43758.5); }
            void main() {
                float light = 0.;
                float d = length(vP);
                float a = atan(vP.y, vP.x) / 6.28318;
                if (vLayer < .5) {
                    if (d > 1.) discard;
                    float rays = .6 + .4 * sin(a * 75.4 + uTime * .5) * sin(a * 31.4 - uTime * .8);
                    float out1 = clamp((1. - d) / .72, 0., 1.);
                    light = out1 * out1 * out1 * smoothstep(.2, .3, d) * rays * .6;
                } else if (vLayer < 1.5) {
                    if (d > 1.) discard;
                    // Threads of light drawn in from the rim, some faster than others.
                    float lane = floor((a + .5) * 72.);
                    float across = abs(fract((a + .5) * 72.) - .5) * 2.;
                    float run = fract(d * 1.4 + uTime * (.5 + .9 * hash(lane)) + hash(lane + 9.));
                    float thread = pow(run, 9.) * smoothstep(1., .2, across) * smoothstep(.1, .5, d);
                    float rim = pow(clamp(d, 0., 1.), 9.) * .8 + pow(clamp(d, 0., 1.), 3.) * .12;
                    // Rings closing on the middle.
                    float ring = pow(.5 + .5 * sin(d * 26. + uTime * 4.), 18.) * .22 * d;
                    // The contract's curtain is barred with hazard stripes that scroll across it.
                    float bars = smoothstep(.44, .5, abs(fract((vP.x + vP.y) * 1.8 - uTime * .35) - .5)) * .35 * d * vLook.z;
                    light = rim + thread * .55 + ring + bars + .035;
                    float sweep = vLook.y * exp(-abs(d - (1. - vLook.y)) * 7.);
                    light += sweep * 1.1 + vLook.y * vLook.y * .16;
                } else {
                    float x = clamp(1. - abs(vP.x), 0., 1.), y = abs(vP.y);
                    light = (x * x * x * .6 + pow(x, 14.) * 1.5) * pow(clamp(1. - y, 0., 1.), 2.4) * smoothstep(.06, .2, y);
                }
                gl_FragColor = vec4(max(vTint * light * vLook.x, 0.), 1.);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 9;
    mesh.visible = false;
    return { mesh, at, look, tint };
}

const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const color = new THREE.Color();

/** The two gates at the start of a sector: one cool and still, one amber with a turning crown.
 *  The one flown through flares; the other falls apart. */
export function createFork(props: PropKit): PropPart {
    const material = solidMaterial(props, {
        key: 'fork',
        color: 0x8f9bb0,
        metalness: 0.78,
        roughness: 0.36,
        envMapIntensity: 1.7,
        side: THREE.DoubleSide,
        uniforms: { uCool: { value: COOL }, uWarm: { value: AMBER } },
        pars: 'uniform vec3 uCool, uWarm;',
        // aFx is (seconds since passed 0..1, 1 chosen or -1 left, light, 1 for the contract).
        vertex: /* glsl */ `
            float after = aFx.x, won = max(0., aFx.y), lost = max(0., -aFx.y);
            float open = 1. - (1. - after) * (1. - after) * (1. - after);
            vec2 way = vec2(cos(aMove.y), sin(aMove.y));
            if (aMove.w > .5) {
                float lot = fract(sin(aMove.y * 91.7 + aMove.x * 17.) * 4375.5);
                // Flown through, it opens like an iris; left behind, it breaks up and drops.
                transformed.xy += way * open * won * .3 * aMove.z;
                vec3 mid = vec3(way * 1.15, 0.);
                vec3 v = transformed - mid;
                float a = lost * open * (lot - .5) * 9.;
                v.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * v.xz;
                v.xy = mat2(cos(a * .7), sin(a * .7), -sin(a * .7), cos(a * .7)) * v.xy;
                transformed = mid + v * (1. - lost * smoothstep(.55, 1., after));
                transformed.xy += way * lost * open * (.25 + .8 * lot) * aMove.z;
                transformed.y -= lost * after * after * (.6 + 1.5 * lot);
                transformed.z += lost * open * (lot - .3) * 1.8;
            }
            float spin = aMove.x * uTime * (1. - lost * after) + aMove.x * won * open * 5.;
            transformed.xy = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * transformed.xy;
            transformed *= 1. - won * smoothstep(.6, 1., after);`,
        surface: 'diffuseColor.rgb = mix(diffuseColor.rgb, uWarm * .5, .3 * vFx.w);',
        glow: /* glsl */ `
            float after = vFx.x, won = max(0., vFx.y), lost = max(0., -vFx.y);
            vec3 hue = mix(uCool, uWarm, vFx.w);
            float run = vPart.z < 0. ? .9 + .3 * uBeat : .45 + 1.1 * smoothstep(.35, 1., sin(vPart.z * 12.566 - uTime * 5.));
            glow = mix(hue, vec3(1.), vPart.w) * vPart.x * run * vFx.z;
            glow *= 1. + won * 1.1 * (1. - after) * (1. - after);
            glow *= 1. - lost * smoothstep(0., .5, after) * (.6 + .4 * sin(uTime * 60. + vPart.z * 40.));
            glow += hue * pow(1. - facing, 3.) * .35 * vFx.z * step(vPart.x, 0.);`,
    });
    const compile = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        compile(shader, renderer);
        shader.vertexShader = shader.vertexShader.replace(
            'void main() {',
            'attribute vec4 aMove;\nvoid main() {'
        );
    };
    const plain = new Batch(plainGeometry(props.low), material, 1);
    const contract = new Batch(contractGeometry(props.low), material, 1);
    const lights = createLights(props);
    const group = new THREE.Group();
    group.add(plain.mesh, contract.mesh, lights.mesh);
    const gate = { x: 0, y: 0, z: 0, r: 1, side: 1, live: false };
    /** Seconds since the ship reached the gates, and which it flew through: -1 left, 1 right. */
    let after = -1;
    let through = 0;
    /** A string of lamps from in front of the ship to a gate, a light running along it: two ways
     *  to go, seen before the gates themselves are. */
    const drawLane = (side: number, time: number, rise: number, calm: boolean) => {
        const from = -26;
        const length = from - gate.z;
        if (length <= 0) return;
        for (let i = 1; i <= LAMPS; i++) {
            // Closer together near the ship, so they look evenly spaced.
            const t = (i / LAMPS) ** 1.7;
            const run = calm ? 0.5 : (0.5 + 0.5 * Math.sin(time * 7 - i * 0.75)) ** 5;
            const swing = t * (2 - t);
            const light = rise * Math.min(1, length / 60) * (0.3 + 1.1 * run) * (0.5 + 0.5 * t);
            const y = -4.4 + (gate.y - gate.r * 0.95 + 4.4) * t;
            props.halos.add(side * gate.x * swing, y, from - length * t, 0.55, color, light);
        }
    };
    const hide = () => {
        for (const b of [plain, contract]) {
            b.begin();
            b.end();
        }
        lights.mesh.visible = false;
    };
    return {
        group,
        update(state: AssaultState, { dt, time, reducedMotion }: Frame) {
            const { fork, player } = state;
            if (fork && !(fork.resolved && after < 0 && !gate.live)) {
                if (!gate.live) after = -1;
                Object.assign(gate, { x: fork.x, y: fork.y, r: fork.r, side: fork.side });
                if (after < 0) gate.z = fork.z;
                gate.live = true;
                if (fork.resolved && after < 0) {
                    after = 0;
                    const side = Math.sign(player.x) || 1;
                    const off = Math.hypot(player.x - side * fork.x, player.y - fork.y);
                    through = off < fork.r ? side : 0;
                }
            }
            if (!gate.live) return;
            if (after >= 0) after += dt / AFTER_SECONDS;
            if (after >= 1) {
                gate.live = false;
                after = -1;
                hide();
                return;
            }
            plain.begin();
            contract.begin();
            const shown = clamp01((gate.z - APPEAR_FROM) / APPEAR_OVER);
            for (const side of [-1, 1]) {
                const warm = side === gate.side;
                const index = side < 0 ? 0 : 1;
                const chosen = through === side;
                const gone = Math.max(0, after);
                // The gate flown through rides along with the ship while it flares.
                const ride = after < 0 ? 0 : chosen ? 14 * gone : 70 * AFTER_SECONDS * gone;
                at.set(side * gate.x, gate.y, gate.z + ride);
                if (chosen && after >= 0) {
                    const pull = follow(7, after * AFTER_SECONDS);
                    at.x += (player.x - at.x) * pull;
                    at.y += (player.y - at.y) * pull;
                }
                const sway = reducedMotion ? 0 : 0.05;
                turn.set(
                    Math.sin(time * 0.7 + side) * sway,
                    Math.cos(time * 0.6 + side) * sway - side * 0.06,
                    0,
                    1
                ).normalize();
                const rise = 1 - (1 - shown) ** 3;
                const near = clamp01((-gate.z - 4) / 26);
                const flags = after < 0 ? 0 : chosen ? 1 : -1;
                // Drawn larger from afar, down to its true size well before the ship is there.
                const loom = 1 + 0.32 * clamp01((-gate.z - 60) / 140);
                const opened = chosen ? 1 + 0.5 * gone : 1;
                const grown = gate.r * loom * (0.25 + 0.75 * rise) * opened;
                (warm ? contract : plain).place(
                    at,
                    turn,
                    grown,
                    gone,
                    flags,
                    rise * (0.75 + 0.35 * clamp01(-gate.z / 160)),
                    warm ? 1 : 0
                );
                const fade = after < 0 ? 1 : chosen ? (1 - gone) ** 2 : Math.max(0, 1 - gone * 4);
                const flare = chosen && after >= 0 ? 1 - gone : 0;
                lights.at.setXYZW(index, at.x, at.y, at.z, grown);
                lights.look.setXYZW(
                    index,
                    rise * fade * (0.55 + 0.45 * near),
                    props.ctx.reduceFlashes ? flare * 0.4 : flare,
                    warm ? 1 : 0,
                    gone
                );
                color.copy(warm ? AMBER : COOL);
                lights.tint.setXYZ(index, color.r, color.g, color.b);
                props.halos.add(at.x, at.y + gate.r * 1.95, at.z, 3, color, 0.8 * rise * fade);
                if (after < 0) drawLane(side, time, rise, reducedMotion);
            }
            plain.end();
            contract.end();
            lights.at.needsUpdate = lights.look.needsUpdate = lights.tint.needsUpdate = true;
            lights.mesh.visible = true;
        },
        clear() {
            gate.live = false;
            after = -1;
            through = 0;
            hide();
        },
        dispose() {
            plain.dispose();
            contract.dispose();
            lights.mesh.geometry.dispose();
            lights.mesh.material.dispose();
        },
    };
}
