import * as THREE from 'three';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import {
    Batch,
    GeometryKit,
    RED_HOT,
    SlotPool,
    clamp01,
    idHash,
    solidMaterial,
    type PropKit,
    type PropPart,
} from './propsShared';

const CAPACITY = 40;
/** How much larger than its geometry a seeker is drawn. */
const SIZE = 1.55;

/** A mine: armour plates and long spikes round a molten core, about four units across. */
function mineGeometry(low: boolean): THREE.BufferGeometry {
    const kit = new GeometryKit();
    kit.add(new THREE.IcosahedronGeometry(0.74, low ? 1 : 3), [1, 0.1, 0, 0]);
    const shell = new THREE.IcosahedronGeometry(1.02, 0);
    const at = shell.attributes.position;
    const corners = [0, 1, 2].map(() => new THREE.Vector3());
    const middle = new THREE.Vector3();
    const point = new THREE.Vector3();
    type P3 = [number, number, number];
    const seen = new Set<string>();
    for (let f = 0; f < at.count; f += 3) {
        corners.forEach((c, i) => c.fromBufferAttribute(at, f + i));
        middle.copy(corners[0]).add(corners[1]).add(corners[2]).divideScalar(3);
        const ring = (shrink: number, lift: number): P3[] =>
            corners.map((c) =>
                point
                    .copy(c)
                    .sub(middle)
                    .multiplyScalar(shrink)
                    .add(middle)
                    .multiplyScalar(lift)
                    .toArray()
            );
        kit.loft([ring(0.86, 0.86), ring(0.8, 1.06), ring(0.5, 1.16)], [0, 1, 0, 0]);
        // A lit vent in the middle of every plate.
        const vent = ring(0.2, 1.175);
        kit.tri(vent[0], vent[1], vent[2], [0.8, 0.2, 0, 0]);
        for (const c of corners) {
            const key = c
                .toArray()
                .map((n) => n.toFixed(2))
                .join();
            if (seen.has(key)) continue;
            seen.add(key);
            const dir = c.clone().normalize();
            const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
            const cone = (r0: number, r1: number, from: number, to: number) =>
                new THREE.CylinderGeometry(r1, r0, to - from, 4, 1).applyMatrix4(
                    new THREE.Matrix4().compose(
                        dir.clone().multiplyScalar((from + to) / 2),
                        turn,
                        new THREE.Vector3(1, 1, 1)
                    )
                );
            kit.add(flat(cone(0.3, 0.2, 0.7, 1.15)), [0, 0.7, 0, 0]);
            kit.add(flat(cone(0.17, 0.05, 1.15, 1.85)), [0, 1.3, 0, 0]);
            kit.add(flat(cone(0.05, 0.004, 1.85, 2.2)), [0.9, 0.3, 0, 0]);
        }
    }
    shell.dispose();
    return kit.build();
}

function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
    const f = g.toNonIndexed();
    g.dispose();
    f.computeVertexNormals();
    return f;
}

const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const axis = new THREE.Vector3();

export function createSeekers(props: PropKit): PropPart {
    const material = solidMaterial(props, {
        key: 'seeker',
        color: 0x6a6c76,
        metalness: 0.6,
        roughness: 0.42,
        envMapIntensity: 1.4,
        uniforms: { uHot: { value: RED_HOT } },
        pars: 'uniform vec3 uHot;',
        glow: /* glsl */ `
            float pulse = vFx.y;
            float churn = .7 + .5 * sin(vObj.x * 9. + uTime * 3.) * sin(vObj.y * 8. - uTime * 2.) * sin(vObj.z * 9.);
            vec3 hot = mix(uHot, vec3(1., .62, .25), pulse * .55);
            glow = hot * vPart.x * (.9 + 4.2 * pulse) * churn;
            // Light leaking out over the insides of the plates and the roots of the spikes.
            float inner = 1. - smoothstep(.78, 1.3, length(vObj));
            glow += uHot * inner * step(vPart.x, 0.) * (.25 + 1.3 * pulse);`,
        hit: 'vFx.x',
    });
    const batch = new Batch(mineGeometry(props.low), material, CAPACITY);
    const pool = new SlotPool(CAPACITY);
    const phase = new Float32Array(CAPACITY);
    return {
        group: batch.mesh,
        update(state: AssaultState, { dt, time, reducedMotion }: Frame) {
            batch.begin();
            pool.begin();
            for (const e of state.enemies) {
                if (e.kind !== 'seeker' || e.age < 0) continue;
                const slot = pool.take(e.id);
                if (slot < 0) continue;
                const seed = idHash(e.id);
                if (pool.fresh) phase[slot] = seed;
                const near = clamp01(1 + e.z / 170);
                phase[slot] += dt * (1.1 + 8 * near ** 3);
                const beat = 0.5 + 0.5 * Math.cos(phase[slot] * Math.PI * 2);
                const pulse = reducedMotion ? near * 0.8 : beat ** 3 * (0.6 + 0.4 * near);
                axis.set(seed - 0.5, idHash(e.id, 1) - 0.5, idHash(e.id, 2) - 0.5).normalize();
                turn.setFromAxisAngle(
                    axis,
                    seed * 6 + time * (reducedMotion ? 0.8 : 2.2 + 1.6 * seed)
                );
                at.set(e.x, e.y, e.z);
                batch.place(at, turn, SIZE, e.flash, pulse);
                props.halos.add(
                    e.x,
                    e.y,
                    e.z,
                    4 + 1.4 * near,
                    RED_HOT,
                    0.3 + 1.3 * pulse + e.flash * 0.6
                );
                props.trails.add(e.id, e.x, e.y, e.z - 0.8, RED_HOT, 0.9, 0.34);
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
