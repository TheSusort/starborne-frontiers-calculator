import * as THREE from 'three';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import {
    Batch,
    GeometryKit,
    HAZARD,
    clamp01,
    idHash,
    solidMaterial,
    type PropKit,
    type PropPart,
} from './propsShared';

const CAPACITY = 8;
const TAU = Math.PI * 2;
/** Radius of each gyroscope ring, and radians it turns per second. */
const RINGS = [
    [1.75, 2.1],
    [2.35, -1.5],
    [3, 1.05],
] as const;
const RING_SEGMENTS = 24;

function coreGeometry(low: boolean): THREE.BufferGeometry {
    const kit = new GeometryKit();
    kit.add(new THREE.IcosahedronGeometry(0.78, low ? 2 : 4), [1, 0.1, 0, 0]);
    // Two clamps hold the core at its poles, joined by four thin ribs.
    for (const y of [-1, 1]) {
        const place = new THREE.Matrix4().makeTranslation(0, y * 1.05, 0);
        const cap = new THREE.CylinderGeometry(y > 0 ? 0.3 : 0.62, y > 0 ? 0.62 : 0.3, 0.34, 8);
        const plain = cap.toNonIndexed();
        plain.computeVertexNormals();
        cap.dispose();
        kit.add(plain, [0, 1, 0, 0], place);
        kit.bar([0, y * 1.2, 0], [0, y * 1.72, 0], 0.16, 0.16, [0, 0.7, 0, 0]);
    }
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.4;
        const c = Math.cos(a);
        const s = Math.sin(a);
        kit.bar([c * 0.5, -0.95, s * 0.5], [c * 1.02, 0, s * 1.02], 0.09, 0.16, [0, 1, 0, 0]);
        kit.bar([c * 1.02, 0, s * 1.02], [c * 0.5, 0.95, s * 0.5], 0.09, 0.16, [0, 1, 0, 0]);
    }
    return kit.build();
}

/** A ring of radius 1 in separate blocks, each marked with its place round it. */
function gyroGeometry(): THREE.BufferGeometry {
    const kit = new GeometryKit();
    for (let i = 0; i < RING_SEGMENTS; i++) {
        const a = (i / RING_SEGMENTS) * TAU;
        const b = ((i + 0.86) / RING_SEGMENTS) * TAU;
        const u = (i + 0.5) / RING_SEGMENTS;
        const heavy = i % 6 === 0;
        const w = heavy ? 0.1 : 0.062;
        kit.arc(0.945, 1.03, -w, w, a, b, 2, [0, heavy ? 1.5 : 1, u, 0]);
        kit.arc(0.935, 0.946, -w * 0.45, w * 0.45, a, b, 2, [1.6, 0.2, u, 0]);
        kit.arc(1.029, 1.04, -w * 0.3, w * 0.3, a, b, 2, [1.6, 0.2, u, 0]);
        if (heavy) kit.arc(1.03, 1.11, -0.05, 0.05, a + 0.05, b - 0.05, 1, [0, 1.2, u, 0]);
    }
    return kit.build();
}

/** Twisted beams from the generators to the ship they shield. */
function createTethers(props: PropKit) {
    const steps = 28;
    const geometry = new THREE.InstancedBufferGeometry();
    const strip = new Float32Array((steps + 1) * 6);
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
        strip.set([i / steps, -1, 0, i / steps, 1, 0], i * 6);
        if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(strip, 3));
    geometry.setIndex(index);
    const from = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    const to = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    from.setUsage(THREE.DynamicDrawUsage);
    to.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aFrom', from);
    geometry.setAttribute('aTo', to);
    const { uTime, uAccent, uPixel } = props.uniforms;
    const material = new THREE.ShaderMaterial({
        uniforms: { uTime, uAccent, uPixel },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            uniform float uTime, uPixel;
            attribute vec4 aFrom, aTo;
            varying vec2 vUv; varying float vPower, vSeed;
            vec3 at(float t) {
                vec3 p = mix(aFrom.xyz, aTo.xyz, t);
                float bow = 4. * t * (1. - t);
                float w = aTo.w * 6.28;
                p += bow * vec3(sin(uTime * 2.1 + w + t * 7.), cos(uTime * 1.7 + w * 2. + t * 6.), sin(uTime * 1.3 + t * 5.)) * .55;
                p.z += bow * 1.6;
                return p;
            }
            void main() {
                float t = position.x;
                vec4 mv = viewMatrix * vec4(at(t), 1.);
                vec3 ahead = (viewMatrix * vec4(at(t + .02), 1.)).xyz - mv.xyz;
                vec3 side = normalize(cross(ahead, mv.xyz));
                mv.xyz += side * position.y * max(.95, -mv.z * uPixel * 5.);
                vUv = vec2(t, position.y); vPower = aFrom.w; vSeed = aTo.w;
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime; uniform vec3 uAccent;
            varying vec2 vUv; varying float vPower, vSeed;
            void main() {
                float t = vUv.x, y = vUv.y;
                float turn = t * 15. - uTime * 9. + vSeed * 6.28;
                float swell = .42 * sin(3.1416 * t);
                float a = .06 / (.03 + abs(y - sin(turn) * swell));
                float b = .06 / (.03 + abs(y + sin(turn * .8 + 1.) * swell));
                float pulse = pow(.5 + .499 * sin(t * 12. - uTime * 14. + vSeed * 20.), 10.);
                float edge = (1. - y * y); edge *= edge;
                float light = (a + b) * .34 * edge + pulse * exp(-y * y * 9.) * 1.6;
                vec3 c = mix(uAccent, vec3(1.), .25 * pulse + .12) * light * vPower;
                gl_FragColor = vec4(c * smoothstep(0., .04, t) * (1. - .3 * smoothstep(.9, 1., t)), 1.);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 12;
    let count = 0;
    return {
        mesh,
        begin() {
            count = 0;
        },
        add(a: THREE.Vector3, b: THREE.Vector3, power: number, seed: number) {
            from.setXYZW(count, a.x, a.y, a.z, power);
            to.setXYZW(count, b.x, b.y, b.z, seed);
            count++;
        },
        end() {
            geometry.instanceCount = count;
            mesh.visible = count > 0;
            from.needsUpdate = true;
            to.needsUpdate = true;
        },
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}

const RIPPLES = 6;
/** How much larger than the boss's hit ellipsoid its shield is. */
const SHIELD_SIZE = 1.35;
const BREAK_SECONDS = 0.9;

/** A geodesic dome of hexagons. Every corner of an icosphere is the middle of one cell, so a
 *  fragment's largest barycentric weight names its cell and the runner-up its border. */
function shieldGeometry(detail: number): THREE.BufferGeometry {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const { position } = g.attributes;
    const bary = new Float32Array(position.count * 3);
    const cells = new Float32Array(position.count * 3);
    const hash = (i: number) => {
        const key =
            Math.round(position.getX(i) * 500) * 1.31 +
            Math.round(position.getY(i) * 500) * 7.77 +
            Math.round(position.getZ(i) * 500) * 3.17;
        return idHash(key);
    };
    for (let i = 0; i < position.count; i += 3) {
        const ids = [hash(i), hash(i + 1), hash(i + 2)];
        for (let k = 0; k < 3; k++) {
            bary[(i + k) * 3 + k] = 1;
            cells.set(ids, (i + k) * 3);
        }
    }
    g.setAttribute('aBary', new THREE.BufferAttribute(bary, 3));
    g.setAttribute('aCells', new THREE.BufferAttribute(cells, 3));
    g.deleteAttribute('uv');
    return g;
}

function createShield(props: PropKit) {
    const geometry = shieldGeometry(props.low ? 5 : 8);
    const { uTime, uAccent, uBeat } = props.uniforms;
    const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 1, 9));
    const uniforms = {
        uTime,
        uAccent,
        uBeat,
        uPower: { value: 0 },
        uBreak: { value: 0 },
        uSwirl: { value: 1 },
        uRipples: { value: ripples },
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            uniform float uBreak;
            attribute vec3 aBary, aCells;
            varying vec3 vBary, vCells, vDir, vNormal, vView;
            void main() {
                vBary = aBary; vCells = aCells; vDir = position;
                vec3 p = position * (1. + .22 * uBreak * uBreak);
                vec4 mv = modelViewMatrix * vec4(p, 1.);
                vNormal = normalMatrix * position;
                vView = -mv.xyz;
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime, uBeat, uPower, uBreak, uSwirl;
            uniform vec3 uAccent; uniform vec4 uRipples[${RIPPLES}];
            varying vec3 vBary, vCells, vDir, vNormal, vView;
            void main() {
                vec3 b = vBary;
                float top = max(b.x, max(b.y, b.z));
                float low = min(b.x, min(b.y, b.z));
                float mid = b.x + b.y + b.z - top - low;
                float id = b.x == top ? vCells.x : b.y == top ? vCells.y : vCells.z;
                float edge = top - mid;
                float aa = fwidth(edge);
                float line = (1. - smoothstep(.02, .035 + aa, edge)) * (1. - .5 * smoothstep(.1, .35, aa));
                float inset = 1. - smoothstep(.0, .55, edge);
                float facing = min(1., abs(dot(normalize(vNormal), normalize(vView))));
                float rim = pow(1. - facing, 2.6);
                vec3 dir = normalize(vDir);
                // Slow bands of charge climbing over the cells.
                float drift = sin(dir.y * 7. + sin(dir.x * 4. + uTime * .6 * uSwirl) * 1.6 - uTime * 1.7 * uSwirl);
                float charge = smoothstep(.55, 1., drift);
                float twinkle = pow(.5 + .499 * sin(uTime * (1. + 2. * id) * uSwirl + id * 60.), 14.);
                float ring = 0.;
                for (int i = 0; i < ${RIPPLES}; i++) {
                    vec4 r = uRipples[i];
                    if (r.w > 1.) continue;
                    float d = acos(clamp(dot(dir, r.xyz), -1., 1.));
                    float front = r.w * 1.5;
                    float off = (d - front) * 9.;
                    float wave = .55 * exp(-off * off - d * 1.3) + exp(-d * d * 30.) * (1. - r.w);
                    ring += wave * (1. - r.w) * (1. - r.w);
                }
                // Rapid fire must not whiten the whole dome.
                ring = 1. - exp(-ring * .8);
                float back = gl_FrontFacing ? 1. : .3;
                float light = rim * (.34 + .6 * line + .2 * inset)
                    + line * (.02 + .13 * charge) + inset * (.008 + .04 * charge + .12 * twinkle)
                    + ring * (.1 + 1.5 * line + .3 * inset);
                light *= uPower * back * (.85 + .3 * uBeat);
                vec3 c = mix(uAccent, vec3(1.), clamp(ring * .3 * line + rim * .08, 0., .5)) * light * .85;
                if (uBreak > 0.) {
                    // It shatters cell by cell from below, each flaring white as it goes.
                    float when = .55 * (dir.y * .5 + .5) + .3 * id;
                    float gone = smoothstep(when, when + .12, uBreak);
                    float flare = smoothstep(when - .16, when, uBreak) * (1. - gone);
                    c = c * (1. - gone) + mix(uAccent, vec3(1.), .4) * flare * (.35 + 1.6 * line + .8 * inset) * back;
                }
                gl_FragColor = vec4(c, 1.);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 11;
    let next = 0;
    return {
        mesh,
        uniforms,
        ripple(x: number, y: number, z: number) {
            const dx = (x - mesh.position.x) / mesh.scale.x;
            const dy = (y - mesh.position.y) / mesh.scale.y;
            const dz = (z - mesh.position.z) / mesh.scale.z;
            const l = Math.hypot(dx, dy, dz) || 1;
            // Shots glance off the generators too, out beyond the shield.
            if (l > 1.05) return;
            const r = ripples[next];
            next = (next + 1) % RIPPLES;
            r.set(dx / l, dy / l, dz / l, 0);
        },
        age(dt: number) {
            for (const r of ripples) r.w = Math.min(9, r.w + dt / 0.75);
        },
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}

export interface NodesPart extends PropPart {
    /** A shot glanced off the shield at this point. */
    onDeflect(x: number, y: number, z: number): void;
}

const at = new THREE.Vector3();
const anchor = new THREE.Vector3();
const turn = new THREE.Quaternion();
const lean = new THREE.Quaternion();
const spin = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** The shield generators, the beams they send and the shield that lives as long as they do. */
export function createNodes(props: PropKit): NodesPart {
    const hot = { uHot: { value: HAZARD } };
    const core = new Batch(
        coreGeometry(props.low),
        solidMaterial(props, {
            key: 'node-core',
            color: 0x98a2b6,
            metalness: 0.6,
            roughness: 0.36,
            envMapIntensity: 1.4,
            uniforms: hot,
            pars: 'uniform vec3 uHot;',
            glow: /* glsl */ `
                float hurt = 1. - vFx.y;
                vec3 q = vObj * 4.2;
                float churn = sin(q.x + uTime * 2.6 + sin(q.y * 1.7 - uTime)) * sin(q.y - uTime * 1.9 + sin(q.z * 1.4)) * sin(q.z + uTime * 1.3);
                float veins = smoothstep(.02, .0, abs(churn) - .02);
                float gasp = 1. - hurt * .55 * step(.35, fract(sin(floor(uTime * 17.) + vFx.z * 40.) * 91.7));
                vec3 hue = mix(uAccent, uHot, smoothstep(.25, .9, hurt));
                float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
                glow = vPart.x * mix(hue, vec3(1.), .04 + .16 * pow(facing, 3.) + .4 * veins) * (.5 + 1.5 * pow(facing, 2.) + 1.5 * veins + .5 * uBeat) * gasp;
                glow += hue * step(vPart.x, 0.) * .5 * (1. - smoothstep(.8, 1.4, length(vObj)));
                gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.25), vFx.x * .75);
                glow *= 1. + .8 * vFx.x;`,
        }),
        CAPACITY
    );
    const gyro = new Batch(
        gyroGeometry(),
        solidMaterial(props, {
            key: 'node-gyro',
            color: 0xa3aec4,
            metalness: 0.65,
            roughness: 0.4,
            envMapIntensity: 1.6,
            uniforms: hot,
            pars: 'uniform vec3 uHot;',
            vertex: /* glsl */ `
                // Blocks break out of the ring as the generator takes damage.
                float lot = fract(sin(floor(aPart.z * ${RING_SEGMENTS}.) * 12.9 + aFx.z * 78.2) * 43758.5);
                float loose = smoothstep(.0, .14, (1. - aFx.y) * .72 - lot);
                transformed *= 1. + loose * .35;
                transformed.z += loose * (lot - .3) * .9;
                transformed *= 1. - smoothstep(.72, 1., loose);`,
            glow: /* glsl */ `
                float hurt = 1. - vFx.y;
                vec3 hue = mix(uAccent, uHot, smoothstep(.25, .9, hurt));
                float run = pow(.5 + .499 * sin(vPart.z * 12.566 - uTime * 5. + vFx.w * 2.), 3.);
                glow = hue * vPart.x * (.45 + 1.8 * run) * (1. - .5 * hurt * step(.5, fract(uTime * 9. + vPart.z * 3.)));
                gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.25), vFx.x * .75);`,
        }),
        CAPACITY * RINGS.length
    );
    const tethers = createTethers(props);
    const shield = createShield(props);
    const group = new THREE.Group();
    group.add(core.mesh, gyro.mesh, tethers.mesh, shield.mesh);
    const accent = props.uniforms.uAccent.value;
    let broken = 0;
    let power = 0;
    return {
        group,
        update(state: AssaultState, { dt, time, reducedMotion }: Frame) {
            core.begin();
            gyro.begin();
            tethers.begin();
            let boss = null;
            let nodes = 0;
            for (const e of state.enemies) {
                if (e.kind === 'boss' && e.age >= 0) boss = e;
                else if (e.kind === 'node' && e.age >= 0) nodes++;
            }
            const pace = reducedMotion ? 0.35 : 1;
            for (const e of state.enemies) {
                if (e.kind !== 'node' || e.age < 0) continue;
                const seed = idHash(e.id);
                const health = clamp01(e.hp / e.maxHp);
                const rattle = (1 - health) * 0.12 * pace;
                at.set(
                    e.x + Math.sin(time * 41 + seed * 9) * rattle,
                    e.y + Math.cos(time * 37 + seed * 7) * rattle,
                    e.z
                );
                turn.setFromAxisAngle(Y, time * 0.8 * pace + seed * TAU);
                core.place(at, turn, 1.15 + e.flash * 0.06, e.flash, health, seed);
                lean.setFromAxisAngle(Z, seed * TAU + time * 0.35 * pace);
                RINGS.forEach(([radius, speed], i) => {
                    // Gimbals: each ring tumbles about an axis carried by the one outside it.
                    spin.setFromAxisAngle(i % 2 === 0 ? X : Y, time * speed * pace + seed * 5 + i);
                    lean.multiply(spin);
                    gyro.place(at, lean, radius, e.flash, health, seed + i * 0.13, i);
                });
                const light = (0.3 + 0.2 * health) * (1 + 0.6 * e.flash);
                props.halos.add(at.x, at.y, at.z, 4.4, health > 0.45 ? accent : HAZARD, light);
                if (!boss) continue;
                // The beam goes in through the shield and ends on the hull.
                anchor.set(e.x - boss.x, e.y - boss.y, e.z - boss.z);
                const reach = Math.hypot(
                    anchor.x / (boss.rx * SHIELD_SIZE),
                    anchor.y / (boss.ry * SHIELD_SIZE),
                    anchor.z / (boss.rz * SHIELD_SIZE)
                );
                anchor.multiplyScalar(0.42 / Math.max(1, reach));
                anchor.x += boss.x;
                anchor.y += boss.y;
                anchor.z += boss.z;
                tethers.add(at, anchor, (0.35 + 0.65 * health) * power, seed);
                props.halos.add(anchor.x, anchor.y, anchor.z, 2.2, accent, 0.5 * power);
            }
            core.end();
            gyro.end();
            tethers.end();

            const u = shield.uniforms;
            shield.age(dt);
            if (boss) {
                shield.mesh.position.set(boss.x, boss.y, boss.z);
                shield.mesh.scale.set(boss.rx, boss.ry, boss.rz).multiplyScalar(SHIELD_SIZE);
            }
            if (boss && nodes > 0) {
                power = Math.min(1, power + dt * 1.4);
                broken = 0;
            } else if (power > 0) {
                broken += dt / BREAK_SECONDS;
                if (broken >= 1 || !boss) power = 0;
            }
            shield.mesh.visible = power > 0;
            u.uPower.value = power * (0.55 + 0.45 * Math.min(1, nodes / 4));
            u.uBreak.value = Math.min(1, broken);
            u.uSwirl.value = pace;
        },
        onDeflect: (x, y, z) => shield.ripple(x, y, z),
        clear() {
            power = 0;
            broken = 0;
            shield.mesh.visible = false;
            for (const b of [core, gyro]) {
                b.begin();
                b.end();
            }
            tethers.begin();
            tethers.end();
        },
        dispose() {
            core.dispose();
            gyro.dispose();
            tethers.dispose();
            shield.dispose();
        },
    };
}
