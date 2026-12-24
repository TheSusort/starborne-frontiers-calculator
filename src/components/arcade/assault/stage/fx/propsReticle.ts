import * as THREE from 'three';
import { ASSIST_SPREAD, BIG_TARGET_LOCKS } from '../../../../../utils/arcade/assault/constants';
import { isShielded } from '../../../../../utils/arcade/assault/sim';
import type { AssaultState, Enemy } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import { ICE } from './palette';
import { SlotPool, clamp01, follow, type PropKit, type PropPart } from './propsShared';

const BRACKETS = 32;
const CAPACITY = BRACKETS + 3;
/** Where between the ship and the aim point the near crosshair hangs. */
const NEAR_AT = 0.36;
/** Lock marks are the same colour in every sector, apart from the player's and the enemies'. */
const LOCK = new THREE.Color(0xffd84a);
const COMMITTED = new THREE.Color(0xff7a3c);
const ON_TARGET = new THREE.Color(0xff5a4a);
const CROSSHAIR = new THREE.Color(1, 1, 1).lerp(ICE, 0.45);
/** Numbers remembered per bracket: place, half width and height in pixels, seconds since its last
 *  lock, and seconds since it was let go of or -1 while missiles are on their way. */
const STRIDE = 7;
/** The most lock marks one bracket shows. */
const MOST_LOCKS = 8;

const FAR = 0;
const NEAR = 1;
const BRACKET = 2;
const LEAD = 3;

/** Flat marks of constant size on the screen, each one quad whose shader draws its strokes. */
function createMarks() {
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    geometry.setAttribute('position', new THREE.BufferAttribute(quad, 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const attribute = (name: string, size: number) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * size), size);
        a.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute(name, a);
        return a;
    };
    const place = attribute('aAt', 3);
    const end = attribute('aEnd', 3);
    const shape = attribute('aShape', 4);
    const data = attribute('aData', 4);
    const tint = attribute('aTint', 3);
    const uScreen = { value: new THREE.Vector3(1600, 900, 1) };
    const uPip = { value: new THREE.Color(0xffffff) };
    const material = new THREE.ShaderMaterial({
        uniforms: { uScreen, uPip },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        premultipliedAlpha: true,
        vertexShader: /* glsl */ `
            uniform vec3 uScreen;
            attribute vec3 aAt, aEnd, aTint; attribute vec4 aShape, aData;
            centroid varying vec2 vP; flat varying vec4 vData; flat varying vec3 vTint;
            flat varying int vKind; flat varying vec2 vHalf; flat varying float vAlpha;
            void main() {
                vKind = int(aShape.x + .5);
                vData = aData; vTint = aTint; vAlpha = aShape.w;
                float k = uScreen.z;
                vHalf = vKind == ${BRACKET} ? aEnd.xy : vec2(aShape.y);
                vec4 a = projectionMatrix * viewMatrix * vec4(aAt, 1.);
                vec2 px = uScreen.xy * .5;
                vec2 at = a.xy / a.w * px;
                if (a.w < .1) { gl_Position = vec4(2., 2., 2., 1.); return; }
                if (vKind == ${LEAD}) {
                    vec4 b = projectionMatrix * viewMatrix * vec4(aEnd, 1.);
                    vec2 to = b.xy / max(b.w, .1) * px;
                    vec2 along = to - at;
                    float l = max(length(along), 1e-3);
                    along /= l;
                    // It stops short of both crosshairs.
                    float from = aData.x, until = max(from, l - aData.y);
                    at += along * mix(from, until, position.x * .5 + .5);
                    at += vec2(-along.y, along.x) * position.y * 4. * k;
                    vP = vec2(mix(from, until, position.x * .5 + .5), position.y * 4. * k);
                    vHalf = vec2(until - from);
                } else {
                    float c = cos(aShape.z), s = sin(aShape.z);
                    // Room for a big target's row of lock marks above its bracket.
                    vP = position.xy * (vHalf + 8. * k + vec2(0., vKind == ${BRACKET} && aData.y > 1.5 ? 12. * k : 0.));
                    at += mat2(c, s, -s, c) * vP;
                }
                gl_Position = vec4(at / px, 0., 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uScreen, uPip;
            centroid varying vec2 vP; flat varying vec4 vData; flat varying vec3 vTint;
            flat varying int vKind; flat varying vec2 vHalf; flat varying float vAlpha;
            const float TAU = 6.283185;
            float seg(vec2 p, vec2 a, vec2 b) {
                vec2 e = b - a; vec2 w = p - a;
                return length(w - e * clamp(dot(w, e) / dot(e, e), 0., 1.));
            }
            /** Distance to the arc of radius r reaching 'half' radians either side of straight up. */
            float arc(vec2 p, float r, float turn, float halfA) {
                float a = atan(p.x, p.y) - turn;
                a = mod(a + 3.14159, TAU) - 3.14159;
                if (abs(a) < halfA) return abs(length(p) - r);
                a = turn + sign(a) * halfA;
                return length(p - vec2(sin(a), cos(a)) * r);
            }
            /** Light and shade: a stroke 'w' thick with a dark edge that holds on bright skies. */
            vec2 ink = vec2(0.);
            void stroke(float d, float w, float a) {
                ink.x = max(ink.x, clamp(w * .5 - d + .5, 0., 1.) * a);
                ink.y = max(ink.y, clamp((w * .5 + 2.2 * uScreen.z - d) / (2.2 * uScreen.z) , 0., 1.) * a);
            }
            /** Corners of a box of half size h, their legs 'leg' long. */
            float corners(vec2 p, vec2 h, float leg) {
                p = abs(p);
                return min(seg(p, h, h - vec2(leg, 0.)), seg(p, h, h - vec2(0., leg)));
            }
            void main() {
                float k = uScreen.z;
                float thin = max(1.4, 1.9 * k);
                vec2 p = vP;
                vec3 color = vTint;
                if (vKind == ${FAR}) {
                    float open = vData.x, slots = max(1., vData.y), used = vData.z, locked = vData.w;
                    float r = mix(13., 34., open) * k;
                    float sector = TAU / slots;
                    float turn = atan(p.x, p.y);
                    float i = floor(mod(turn + TAU, TAU) / sector);
                    float halfA = sector * .5 - open * 3.2 * k / r;
                    bool full = i < used;
                    float d = arc(p, r, (i + .5) * sector, halfA);
                    stroke(d, mix(thin, full ? 3.6 * k : thin, open), mix(1., full ? 1. : .5, open));
                    if (full) color = mix(vTint, vec3(${LOCK.r.toFixed(3)}, ${LOCK.g.toFixed(3)}, ${LOCK.b.toFixed(3)}), open);
                    float pip = length(p);
                    stroke(pip, 3.4 * k, 1.);
                    color = mix(color, uPip, smoothstep(3.4 * k, 1.4 * k, pip));
                    vec2 q = abs(p); if (q.x < q.y) q = q.yx;
                    float reach = mix(18., 8., locked) * k * (1. - open) + 13. * k * open;
                    stroke(seg(q, vec2(reach, 0.), vec2(reach + 8. * k, 0.)), mix(thin, 2.6 * k, locked), 1.);
                } else if (vKind == ${NEAR}) {
                    float h = vHalf.x;
                    stroke(corners(p, vHalf, h * .42), thin, .95);
                    vec2 q = abs(p); if (q.x < q.y) q = q.yx;
                    stroke(seg(q, vec2(h, 0.), vec2(h - 5. * k, 0.)), thin, .6);
                } else if (vKind == ${BRACKET}) {
                    float locks = vData.x, most = vData.y, burst = vData.z;
                    if (most > 1.5) {
                        float leg = min(min(vHalf.x, vHalf.y) * .4, 26. * k);
                        stroke(corners(p, vHalf, leg), 2.6 * k, 1.);
                        // One bar to a lock, in a row over the target.
                        float wide = min(13. * k, vHalf.x * .36);
                        for (float n = 0.; n < most; n++) {
                            float x = (n - (most - 1.) * .5) * (wide + 5. * k);
                            bool full = n < locks;
                            float d = seg(p, vec2(x - wide * .5, vHalf.y + 9. * k), vec2(x + wide * .5, vHalf.y + 9. * k));
                            stroke(d, full ? 5. * k : thin, full ? 1. : .4);
                        }
                    } else {
                        stroke(corners(p, vHalf * .707, min(vHalf.x * .354, 15. * k)), thin * 1.45, 1.);
                        vec2 q = abs(p);
                        stroke(abs(q.x + q.y - 3.4 * k) * .707, thin, 1.);
                    }
                    color = mix(color, vec3(1.), burst);
                } else {
                    float dash = abs(mod(p.x, 7. * k) - 3.5 * k) - 1.7 * k;
                    float ends = min(p.x - vData.x, vData.x + vHalf.x - p.x);
                    float d = max(abs(p.y), dash);
                    if (ends < 0.) discard;
                    stroke(d, thin * .9, .6);
                }
                float a = max(ink.x, ink.y * .55) * vAlpha;
                if (a < .004) discard;
                gl_FragColor = vec4(max(color, 0.) * ink.x * vAlpha, a);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1000;
    let count = 0;
    return {
        mesh,
        uScreen,
        uPip,
        begin: () => void (count = 0),
        add(
            kind: number,
            at: THREE.Vector3,
            to: THREE.Vector3,
            half: number,
            turn: number,
            alpha: number,
            color: THREE.Color,
            a = 0,
            b = 0,
            c = 0,
            d = 0
        ) {
            if (count >= CAPACITY || alpha <= 0.004) return;
            place.setXYZ(count, at.x, at.y, at.z);
            end.setXYZ(count, to.x, to.y, to.z);
            shape.setXYZW(count, kind, half, turn, alpha);
            data.setXYZW(count, a, b, c, d);
            tint.setXYZ(count, color.r, color.g, color.b);
            count++;
        },
        end() {
            geometry.instanceCount = count;
            mesh.visible = count > 0;
            for (const a of [place, end, shape, data, tint]) a.needsUpdate = true;
        },
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}

/** Whether the guns would help a shot down the pointer's ray on to this enemy. */
function underPointer(e: Enemy, eye: THREE.Vector3, ray: THREE.Vector3): boolean {
    const dx = e.x - eye.x;
    const dy = e.y - eye.y;
    const dz = e.z - eye.z;
    const depth = dx * ray.x + dy * ray.y + dz * ray.z;
    const off = Math.hypot(dx - ray.x * depth, dy - ray.y * depth, dz - ray.z * depth);
    return off < Math.max(e.rx, e.ry) + ASSIST_SPREAD * depth;
}

const ship = new THREE.Vector3();
const near = new THREE.Vector3();
const ray = new THREE.Vector3();
const spot = new THREE.Vector3();
const halves = new THREE.Vector3();
const size = new THREE.Vector2();
const color = new THREE.Color();

/** The twin crosshair along the line of fire, and the brackets on every painted enemy. */
export function createReticle(props: PropKit): PropPart & { setPlayerColor(color: number): void } {
    const { renderer } = props.ctx;
    const marks = createMarks();
    const pool = new SlotPool(BRACKETS);
    const memory = new Float32Array(BRACKETS * STRIDE);
    const locks = new Uint8Array(BRACKETS);
    const big = new Uint8Array(BRACKETS);
    const farAim = new THREE.Vector3(0, 0, -70);
    const nearAim = new THREE.Vector3(0, 0, -70);
    let seen = 0;
    let started = false;
    let open = 0;
    let onTarget = 0;
    let shown = 0;
    let kick = 0;
    let painted = 0;
    let last = 0;
    return {
        group: marks.mesh,
        setPlayerColor: (color) => void marks.uPip.value.setHex(color).multiplyScalar(1.6),
        update(state: AssaultState, frame: Frame, aimPoint: THREE.Vector3) {
            // The pointer lives in real time, so the marks do not lag in slow motion.
            const now = performance.now() / 1000;
            const dt = Math.min(0.05, Math.max(0, now - last));
            last = now;
            const { camera } = frame;
            renderer.getDrawingBufferSize(size);
            // One unit is a pixel of a 900 pixel high landscape screen; narrow screens get more.
            const k = (0.75 * Math.sqrt(size.x * size.y)) / 900;
            marks.uScreen.value.set(size.x, size.y, k);
            marks.begin();

            if (!started) {
                farAim.copy(aimPoint);
                nearAim.copy(aimPoint);
                started = true;
            }
            farAim.lerp(aimPoint, follow(38, dt));
            nearAim.lerp(aimPoint, follow(17, dt));
            const flying = state.stage !== 'dead' && state.stage !== 'cleared';
            shown += ((flying ? 1 : 0) - shown) * follow(9, dt);

            ray.copy(aimPoint).sub(camera.position).normalize();
            let hot = false;
            pool.begin();
            for (const e of state.enemies) {
                if (e.age < 0 || e.hp <= 0) continue;
                if (!hot && e.z < -4 && !isShielded(state, e)) {
                    hot = underPointer(e, camera.position, ray);
                }
                let wanted = e.locks;
                let away = 0;
                for (const id of state.launching) if (id === e.id) away++;
                for (const m of state.missiles) if (m.targetId === e.id) away++;
                if (wanted === 0 && away === 0) continue;
                const slot = pool.take(e.id);
                if (slot < 0) continue;
                const o = slot * STRIDE;
                if (pool.fresh) {
                    locks[slot] = 0;
                    memory[o + 5] = 0;
                    big[slot] =
                        e.kind === 'heavy' || e.kind === 'node' || e.kind === 'boss' ? 1 : 0;
                }
                wanted = Math.min(MOST_LOCKS, Math.max(wanted, away));
                if (wanted > locks[slot]) memory[o + 5] = 0;
                locks[slot] = wanted;
                memory[o] = e.x;
                memory[o + 1] = e.y;
                memory[o + 2] = e.z;
                memory[o + 6] = e.locks > 0 ? 0 : -1;
                // Pixels to a world unit at the target's front.
                const depth = Math.max(4, camera.position.z - e.z - e.rz * 0.5);
                const scale = 1 / (depth * props.uniforms.uPixel.value);
                if (big[slot]) {
                    // A box round the whole of a big ship.
                    memory[o + 3] = Math.min(size.x * 0.4, Math.max(26 * k, e.rx * 1.12 * scale));
                    memory[o + 4] = Math.min(size.y * 0.36, Math.max(22 * k, e.ry * 1.15 * scale));
                } else {
                    const reach = Math.max(e.rx, e.ry) * 1.6 * scale;
                    memory[o + 3] = Math.min(size.y * 0.3, Math.max(21 * k, reach));
                    memory[o + 4] = memory[o + 3];
                }
            }

            const slots = state.loadout.lockSlots;
            if (state.painted.length > painted) kick = 1;
            painted = state.painted.length;
            kick *= 1 - follow(11, dt);
            open += ((painted > 0 ? 1 : 0) - open) * follow(painted > 0 ? 20 : 11, dt);
            onTarget += ((hot ? 1 : 0) - onTarget) * follow(22, dt);

            ship.set(state.player.x, state.player.y, 0);
            near.copy(nearAim).sub(ship).multiplyScalar(NEAR_AT).add(ship);
            const calm = color.copy(CROSSHAIR);
            // Both lean with the ship's sideways speed.
            const tilt = Math.max(-0.5, Math.min(0.5, -state.player.vx * 0.012));
            const nearHalf = (23 + 3 * kick) * k;
            const alpha = shown * 0.95;
            marks.add(LEAD, near, farAim, 0, 0, alpha * (1 - 0.6 * open), calm, nearHalf, 24 * k);
            marks.add(NEAR, near, near, nearHalf, tilt, alpha * (1 - 0.45 * open), calm);
            calm.lerp(ON_TARGET, onTarget * (1 - open));
            const farHalf = 38 * k;
            const pop = open + 0.18 * kick;
            marks.add(
                FAR,
                farAim,
                farAim,
                farHalf + 6 * k,
                0,
                alpha,
                calm,
                pop,
                slots,
                painted,
                onTarget
            );

            seen = (seen + dt) % 1000;
            for (let slot = 0; slot < BRACKETS; slot++) {
                if (pool.ids[slot] < 0) continue;
                const o = slot * STRIDE;
                memory[o + 5] += dt;
                const gone = pool.stale(slot);
                if (gone) memory[o + 6] = Math.max(0, memory[o + 6]) + dt;
                const leaving = gone ? memory[o + 6] / 0.22 : 0;
                if (leaving >= 1) {
                    pool.release(slot);
                    continue;
                }
                // Snaps in from far outside, a small one with a quarter turn, overshooting a touch.
                const wide = big[slot] === 1;
                const t = clamp01(memory[o + 5] / 0.24);
                const snap = 1 - (1 - t) ** 3 * (1 - 1.9 * t);
                const first = locks[slot] === 1 || !wide;
                const from = first ? (wide ? 0.6 : 2.1) : 0.12;
                const committed = memory[o + 6] < 0;
                spot.set(memory[o], memory[o + 1], memory[o + 2]);
                const steady = frame.reducedMotion || props.ctx.reduceFlashes;
                const blink = committed && !steady ? 0.7 + 0.3 * Math.cos(seen * 40) : 1;
                const grown =
                    (1 + from * (1 - snap)) *
                    (committed && !wide ? 0.86 : 1) *
                    (1 + (wide ? 0.15 : 0.7) * leaving);
                halves.set(memory[o + 3] * grown, memory[o + 4] * grown, 0);
                const turned = first ? 1.9 * (1 - snap) : 0;
                marks.add(
                    BRACKET,
                    spot,
                    halves,
                    0,
                    wide ? 0 : Math.PI / 4 + turned + (committed ? seen * 1.5 : 0),
                    shown * clamp01(t * 3) * (1 - leaving) * blink,
                    committed ? COMMITTED : LOCK,
                    locks[slot],
                    wide ? Math.max(BIG_TARGET_LOCKS, locks[slot]) : 1,
                    (1 - t) ** 2
                );
            }
            marks.end();
        },
        clear() {
            pool.clear();
            started = false;
            painted = 0;
            open = 0;
            marks.begin();
            marks.end();
        },
        dispose: () => marks.dispose(),
    };
}
