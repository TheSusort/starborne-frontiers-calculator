import * as THREE from 'three';
import type {
    AssaultState,
    BossPattern,
    Enemy,
    Vec3,
} from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import { podDrift, windupOf, WRECK_SECONDS } from './bossParts';
import { DANGER } from './palette';
import { createDome } from './propsDome';
import { POD_MOTION, POD_PATTERNS, POD_RADIUS, podGeometry, stumpGeometry } from './propsPods';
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

const CAPACITY = 8;
/** Seconds a torn arc whips about. */
const TORN_SECONDS = 0.45;

export interface NodesPart extends PropPart {
    /** A shot glanced off the shield at this point. */
    onDeflect(x: number, y: number, z: number): void;
}

/** What is remembered of a pod from frame to frame. */
interface Pod {
    /** 0..1 how far it has opened, and the flash of its last shot. */
    open: number;
    shot: number;
    /** How far its barrels have turned, in radians, and how fast they turn. */
    turned: number;
    spin: number;
    scale: number;
    /** Seconds since it was shot off, or -1. */
    gone: number;
    pattern: BossPattern;
    /** Its place and heading in the hull's frame. */
    offset: THREE.Vector3;
    heading: THREE.Quaternion;
    /** Where it was torn off, which way it was flung, and how it was turned then. */
    torn: THREE.Vector3;
    flung: THREE.Vector3;
    turn: THREE.Quaternion;
}

const windup = { ready: 0, firing: false };
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const hull = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const lean = new THREE.Quaternion();
const back = new THREE.Quaternion();
const at = new THREE.Vector3();
const drift = new THREE.Vector3();
const axis = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);

/** The weapon pods on a boss's hull, what is left of the ones shot off, and the shield that lives
 *  as long as they do. */
export function createNodes(props: PropKit): NodesPart {
    const material = solidMaterial(props, {
        key: 'pod',
        color: 0x8791a6,
        metalness: 0.5,
        roughness: 0.42,
        envMapIntensity: 1.6,
        uniforms: { uHot: { value: HAZARD }, uDanger: { value: DANGER } },
        pars: 'uniform vec3 uHot, uDanger;',
        normal: 'objectNormal = podMove(objectNormal, 0.);',
        vertex: 'transformed = podMove(transformed, 1.);',
        surface: /* glsl */ `
            // Scorched metal, darker the more it has taken.
            float hurtNow = 1. - vFx.y;
            float soot = .5 + .5 * sin(vObj.x * 2.3 + sin(vObj.y * 3.1) * 1.7) * sin(vObj.z * 2.9 + vObj.y);
            diffuseColor.rgb *= 1. - .6 * smoothstep(.75 - .7 * hurtNow, 1., soot) * hurtNow;
            diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * .3, .1);`,
        glow: /* glsl */ `
            float hurt = 1. - vFx.y;
            float ready = clamp(vFx.z, 0., 1.), shot = clamp(vFx.z - 1., 0., 1.);
            float gasp = 1. - .6 * smoothstep(.3, .9, hurt) * step(.45, fract(sin(floor(uTime * 15.) + vPart.z * 7.) * 91.7));
            // Winding up, a pod turns from the sector's colour to the colour of danger.
            vec3 calm = mix(uAccent, uHot, smoothstep(.35, .95, hurt));
            vec3 hue = mix(calm, uDanger, smoothstep(0., .5, ready));
            float run = vPart.z < 0. ? 1. : .55 + .75 * smoothstep(.6, 1., sin(vPart.z * 9. - uTime * mix(3., 14., ready)));
            if (vPart.z < -1.5) {
                // The core and the muzzles: a pale heart in a deep body, that seethes.
                float seethe = .75 + .4 * sin(vObj.x * 4.3 + uTime * 3.) * sin(vObj.y * 4.7 - uTime * 2.3) * sin(vObj.z * 3.);
                float middle = pow(facing, 5.);
                float power = mix(.5 + .2 * uBeat, 1.05, ready) + .9 * shot;
                glow = mix(hue, vec3(1.), .5 * middle) * (.3 + 1.1 * middle) * vPart.x * power * seethe;
            } else {
                glow = mix(hue, vec3(1.), vPart.w) * vPart.x * run * mix(.7, 1.05, ready);
            }
            glow *= gasp;
            // The core's light on the metal round it, the sector's along its edges, and heat where
            // the armour is gone.
            float bare = step(vPart.x, 0.);
            float near = 1. - smoothstep(.9, 3.3, length(vObj - vec3(0., 0., .6)));
            float rim = (1. - facing) * (1. - facing);
            glow += hue * bare * near * near * (.2 + .5 * ready + .7 * shot);
            glow += calm * bare * rim * .16;
            glow += uHot * bare * smoothstep(.55, 1., hurt) * .3 * rim;`,
        hit: 'vFx.x',
    });
    // Every pattern's pod shares one program: only their shapes differ.
    const compile = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        compile(shader, renderer);
        shader.vertexShader = shader.vertexShader.replace(
            'void main() {',
            `${POD_MOTION}\nvoid main() {`
        );
    };
    const pods = Object.fromEntries(
        POD_PATTERNS.map((p) => [p, new Batch(podGeometry(p), material, CAPACITY)])
    ) as Record<BossPattern, Batch>;
    const stumps = new Batch(stumpGeometry(), material, CAPACITY);
    const batches = [...Object.values(pods), stumps];
    const dome = createDome(props);
    const group = new THREE.Group();
    for (const b of batches) group.add(b.mesh);
    group.add(dome.group);

    const pool = new SlotPool(CAPACITY);
    const life = Array.from({ length: CAPACITY }, (): Pod => ({
        open: 0,
        shot: 0,
        turned: 0,
        spin: 0,
        scale: 1,
        gone: -1,
        pattern: 'spiral',
        offset: new THREE.Vector3(),
        heading: new THREE.Quaternion(),
        torn: new THREE.Vector3(),
        flung: new THREE.Vector3(),
        turn: new THREE.Quaternion(),
    }));
    const accent = props.uniforms.uAccent.value;
    let lastShot = 0;
    let lastBeam = 0;
    let most = 0;

    /** Kicks every pod that has fired since the last frame. */
    const readShots = (state: AssaultState) => {
        const fired = (id: number) => {
            const slot = pool.ids.indexOf(id);
            if (slot >= 0) life[slot].shot = 1;
        };
        let shot = lastShot;
        for (const b of state.enemyShots) {
            if (b.id > lastShot) fired(b.from);
            if (b.id > shot) shot = b.id;
        }
        lastShot = shot;
        let beam = lastBeam;
        for (const b of state.beams) {
            if (b.id <= lastBeam || b.age < b.warn) continue;
            if (b.fromBoss) fired(b.owner);
            if (b.id > beam) beam = b.id;
        }
        lastBeam = beam;
    };

    const drawPod = (e: Enemy, boss: Enemy, state: AssaultState, dt: number, calm: boolean) => {
        const slot = pool.take(e.id);
        if (slot < 0) return;
        const pod = life[slot];
        const seed = idHash(e.id);
        if (pool.fresh) {
            Object.assign(pod, { open: 0, shot: 0, turned: seed * 6, spin: 0, gone: -1 });
        }
        pod.pattern = e.pattern ?? 'spiral';
        pod.scale = e.rx / POD_RADIUS;
        back.copy(hull).invert();
        pod.offset.set(e.x - boss.x, e.y - boss.y, e.z - boss.z).applyQuaternion(back);
        // It stands on the hull, leaning out a little towards the side it sits on.
        const { x, y } = pod.offset;
        axis.set((0.42 * x) / boss.rx, (0.42 * y) / boss.ry, 1).normalize();
        pod.heading.setFromUnitVectors(FORWARD, axis);

        const { ready, firing } = windupOf(state, e.id, windup);
        pod.open += (ready - pod.open) * follow(ready > pod.open ? 26 : 5, dt);
        pod.shot *= Math.exp(-dt * 11);
        const fast = firing ? 13 : ready > 0 ? 9 * ready : 0.5;
        pod.spin += (fast * (calm ? 0.3 : 1) - pod.spin) * follow(5, dt);
        pod.turned = (pod.turned + pod.spin * dt) % (Math.PI * 200);

        const health = clamp01(e.hp / e.maxHp);
        const rattle = calm ? 0 : (1 - health) * 0.06 + e.flash * 0.05;
        const time = props.uniforms.uTime.value;
        at.set(
            e.x + Math.sin(time * 41 + seed * 9) * rattle,
            e.y + Math.cos(time * 37 + seed * 7) * rattle,
            e.z
        );
        turn.copy(hull).multiply(pod.heading);
        const charge = pod.open + pod.shot * clamp01(pod.open * 2 - 1);
        pods[pod.pattern].place(at, turn, pod.scale, e.flash, health, charge, pod.turned);
        pod.turn.copy(turn);
        pod.torn.copy(at);

        // The light of its core, in front of it.
        const lit = 0.2 * health + 0.6 * pod.open ** 2 + 0.35 * pod.shot;
        axis.set(0, 0, 1.6 * pod.scale)
            .applyQuaternion(turn)
            .add(at);
        const hue = pod.open > 0.3 ? DANGER : health > 0.45 ? accent : HAZARD;
        props.halos.add(axis.x, axis.y, axis.z, (2.6 + 3.2 * pod.open) * pod.scale, hue, lit);
        if (dome.power > 0) dome.arc(at, (0.3 + 0.7 * health) * Math.min(1, dome.power * 2), seed);
    };

    /** A pod tumbling away, its arc letting go, and the stump it leaves burning on the hull. */
    const drawTorn = (slot: number, boss: Vec3 | null, dt: number, calm: boolean) => {
        const pod = life[slot];
        if (pod.gone < 0) {
            pod.gone = 0;
            if (!boss) return;
            pod.flung
                .copy(pod.torn)
                .sub(at.set(boss.x, boss.y, boss.z))
                .normalize();
            dome.tear(pod.torn);
        }
        pod.gone += dt;
        const seed = idHash(pool.ids[slot]);
        if (pod.gone < WRECK_SECONDS) {
            podDrift(drift, pod.flung, pod.gone).add(pod.torn);
            axis.set(seed - 0.5, idHash(slot, 3) - 0.5, idHash(slot, 4) - 0.5).normalize();
            lean.setFromAxisAngle(axis, pod.gone * (calm ? 2 : 6.5));
            turn.copy(lean).multiply(pod.turn);
            const spent = clamp01((pod.gone - WRECK_SECONDS + 0.5) / 0.5) ** 2;
            // It must not fill the view on its way past the camera.
            const passing = clamp01((drift.z + 14) / 20);
            const size = pod.scale * (1 - spent) * (1 - passing);
            const heat = 0.9 * Math.exp(-pod.gone * 5);
            pods[pod.pattern].place(drift, turn, size, heat, 0.02, 0, pod.turned);
            props.halos.add(drift.x, drift.y, drift.z, 4 * size, HAZARD, 1.1 * (1 - pod.gone / 2));
        }
        if (!boss) return;
        const torn = pod.gone / TORN_SECONDS;
        if (torn < 1 && dome.power > 0) dome.arc(pod.torn, 1.3, seed, Math.max(0.01, torn));
        at.copy(pod.offset).applyQuaternion(hull);
        at.x += boss.x;
        at.y += boss.y;
        at.z += boss.z;
        turn.copy(hull).multiply(pod.heading);
        stumps.place(at, turn, pod.scale, 0.5 * Math.exp(-pod.gone * 4), 0.1, 0, 0);
        const flicker = calm ? 0.5 : 0.35 + 0.3 * Math.sin(props.uniforms.uTime.value * 19 + slot);
        props.halos.add(at.x, at.y, at.z, 3.4 * pod.scale, HAZARD, flicker);
    };

    return {
        group,
        update(state: AssaultState, { dt, reducedMotion }: Frame) {
            for (const b of batches) b.begin();
            dome.begin();
            pool.begin();
            const boss = state.enemies.find((e) => e.kind === 'boss' && e.age >= 0) ?? null;
            /** The hull they sit on, which burns for a while after the boss is beaten. */
            const wreck = state.blastIn === null ? null : state.blastAt;
            const calm = reducedMotion;
            let nodes = 0;
            euler.set(0, state.boss?.yaw ?? 0, state.boss?.bank ?? 0);
            hull.setFromEuler(euler);
            if (boss) {
                dome.place(boss);
                readShots(state);
                for (const e of state.enemies) {
                    if (e.kind !== 'node' || e.age < 0) continue;
                    nodes++;
                    drawPod(e, boss, state, dt, calm);
                }
                most = Math.max(most, nodes);
            }
            for (let i = 0; i < CAPACITY; i++) {
                if (!pool.stale(i)) continue;
                drawTorn(i, boss ?? wreck, dt, calm);
                if (!boss && !wreck && life[i].gone >= WRECK_SECONDS) pool.release(i);
            }
            if (boss) dome.update(dt, most > 0 ? nodes / most : 0, calm || props.ctx.reduceFlashes);
            else dome.clear();
            for (const b of batches) b.end();
        },
        onDeflect: (x, y, z) => dome.ripple(x, y, z),
        clear() {
            pool.clear();
            most = lastShot = lastBeam = 0;
            dome.clear();
            for (const b of batches) {
                b.begin();
                b.end();
            }
        },
        dispose() {
            // The pods share their material; freeing it twice does no harm.
            for (const b of batches) b.dispose();
            dome.dispose();
        },
    };
}
