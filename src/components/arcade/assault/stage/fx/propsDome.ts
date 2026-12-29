import * as THREE from 'three';
import { PlateShell } from './plates';
import { idHash, type PropKit } from './propsShared';

const RIPPLES = 6;
/** How much larger than the boss's hit ellipsoid its shield is. */
export const SHIELD_SIZE = 1.1;
const BREAK_SECONDS = 1.3;
const ARCS = 8;

/** A geodesic dome of hexagons. Every corner of an icosphere is the middle of one cell, so a
 *  fragment's largest barycentric weight names its cell and the runner-up its border. */
function domeGeometry(detail: number): THREE.BufferGeometry {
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

const DOME_VERTEX = /* glsl */ `
attribute vec3 aBary, aCells;
centroid varying vec3 vBary, vDir, vNormal, vView;
flat varying vec3 vCells;
void main() {
    vBary = aBary; vCells = aCells; vDir = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    vNormal = normalMatrix * position;
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
}`;

const DOME_FRAGMENT = /* glsl */ `
uniform float uTime, uBeat, uPower, uSwirl;
uniform vec3 uAccent; uniform vec4 uRipples[${RIPPLES}];
centroid varying vec3 vBary, vDir, vNormal, vView;
flat varying vec3 vCells;
void main() {
    vec3 b = vBary;
    float top = max(b.x, max(b.y, b.z));
    float low = min(b.x, min(b.y, b.z));
    float mid = b.x + b.y + b.z - top - low;
    float id = b.x == top ? vCells.x : b.y == top ? vCells.y : vCells.z;
    float edge = max(0., top - mid);
    float aa = fwidth(edge);
    float line = (1. - smoothstep(.016, .03 + aa, edge)) * (1. - .5 * smoothstep(.1, .35, aa));
    float inset = 1. - smoothstep(0., .55, edge);
    float facing = clamp(abs(dot(normalize(vNormal), normalize(vView))), 0., 1.);
    // Clear as glass where it faces the eye, so the ship inside reads; it shows by its outline.
    float turned = 1. - facing;
    float rim = turned * turned * turned;
    float veil = smoothstep(.2, .8, turned);
    vec3 dir = normalize(vDir);
    // Slow bands of charge climbing over the cells.
    float drift = sin(dir.y * 7. + sin(dir.x * 4. + uTime * .6 * uSwirl) * 1.6 - uTime * 1.7 * uSwirl);
    float charge = smoothstep(.55, 1., drift);
    float ring = 0.;
    for (int i = 0; i < ${RIPPLES}; i++) {
        vec4 r = uRipples[i];
        if (r.w > 1.) continue;
        float d = acos(clamp(dot(dir, r.xyz), -1., 1.));
        float off = (d - r.w * 1.3) * 11.;
        float wave = .5 * exp(-off * off - d * 1.5) + exp(-d * d * 60.) * (1. - r.w);
        ring += wave * (1. - r.w) * (1. - r.w);
    }
    // Rapid fire must not whiten the whole dome.
    ring = 1. - exp(-ring * .7);
    float back = gl_FrontFacing ? 1. : .22;
    float light = rim * (.3 + .55 * line + .12 * inset)
        + veil * (line * (.03 + .11 * charge) + inset * .025 * charge)
        + ring * (.05 + 1.25 * line + .22 * inset);
    light *= uPower * back * (.88 + .24 * uBeat);
    vec3 c = mix(uAccent, vec3(1.), clamp(ring * .3 * line, 0., .4)) * light * .9;
    gl_FragColor = vec4(max(c, 0.), 1.);
}`;

/**
 * An arc climbs from its pod over the dome to the crown. Torn, it lets go of the pod and whips
 * away up the dome. `aFrom` is the pod and the arc's power, `aState` a seed and how far torn.
 */
const ARC_VERTEX = /* glsl */ `
uniform float uTime, uPixel, uCalm;
uniform vec3 uCentre, uRadii, uCrown;
attribute vec4 aFrom; attribute vec2 aState;
centroid varying vec2 vUv;
flat varying vec3 vState;   // power, seed, torn
float wild(float n) { return fract(sin(n * 91.7) * 43758.5) * 2. - 1.; }
/** Value noise that steps to a new shape a few times a second. */
float crackle(float x, float row) { float i = floor(x), f = fract(x); return mix(wild(i + row * 57.), wild(i + 1. + row * 57.), f * f * (3. - 2. * f)); }
vec3 at(float t) {
    float torn = aState.y;
    float along = mix(torn * .85, 1., t);
    vec3 from = (aFrom.xyz - uCentre) / uRadii;
    vec3 d = normalize(mix(normalize(from), uCrown, along) + 1e-4);
    vec3 p = mix(aFrom.xyz, uCentre + d * uRadii * 1.015, smoothstep(0., .22, along));
    float beat = floor(uTime * mix(17., 4., uCalm));
    float bow = sin(3.1416 * clamp(t, 0., 1.));
    float loose = (bow + torn * (1. - t) * 3.) * (1.5 + 3. * torn);
    vec3 shake = vec3(crackle(t * 9., beat + aState.x), crackle(t * 9., beat + aState.x + .3), crackle(t * 9., beat + aState.x + .7));
    vec3 swim = vec3(sin(uTime * 2.1 + aState.x * 9. + t * 7.), cos(uTime * 1.7 + aState.x * 5. + t * 6.), sin(uTime * 1.3 + t * 5.));
    return p + (shake * .75 + swim * .5) * loose;
}
void main() {
    float t = position.x;
    vec4 mv = viewMatrix * vec4(at(t), 1.);
    vec3 ahead = (viewMatrix * vec4(at(t + .02), 1.)).xyz - mv.xyz;
    vec3 side = cross(ahead, mv.xyz);
    side /= max(length(side), 1e-5);
    mv.xyz += side * position.y * max(1.15, -mv.z * uPixel * 5.);
    vUv = vec2(t, position.y); vState = vec3(aFrom.w, aState.x, aState.y);
    gl_Position = projectionMatrix * mv;
}`;

const ARC_FRAGMENT = /* glsl */ `
uniform float uTime; uniform vec3 uAccent;
centroid varying vec2 vUv;
flat varying vec3 vState;
void main() {
    float t = clamp(vUv.x, 0., 1.), y = clamp(abs(vUv.y), 0., 1.);
    float core = exp(-y * y * 90.);
    float glow = (1. - y) * (1. - y) * .22;
    float pulse = pow(.5 + .499 * sin(t * 11. - uTime * 13. + vState.y * 20.), 12.);
    // Strongest at the pod, thinning out towards the crown.
    float along = mix(1., .25, smoothstep(0., .8, t)) * (1. - smoothstep(.9, 1., t));
    float light = (core * (.9 + 1.6 * pulse) + glow * (1. + pulse)) * along * vState.x;
    light *= mix(1., 2.4 * (1. - vState.z), step(.001, vState.z));
    gl_FragColor = vec4(max(mix(uAccent, vec3(1.), .35 * core) * light, 0.), 1.);
}`;

/** A boss's shield: the dome, the arcs its pods feed it through, and the plates it bursts into. */
export function createDome(props: PropKit) {
    const { uTime, uAccent, uBeat, uPixel } = props.uniforms;
    const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 1, 9));
    const uPower = { value: 0 };
    const uSwirl = { value: 1 };
    const uCalm = { value: 0 };
    const centre = new THREE.Vector3();
    const radii = new THREE.Vector3(1, 1, 1);
    const additive = {
        transparent: true,
        depthWrite: false,
        side: props.low ? THREE.FrontSide : THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
    } as const;
    const dome = new THREE.Mesh(
        domeGeometry(props.low ? 5 : 8),
        new THREE.ShaderMaterial({
            ...additive,
            uniforms: { uTime, uAccent, uBeat, uPower, uSwirl, uRipples: { value: ripples } },
            vertexShader: DOME_VERTEX,
            fragmentShader: DOME_FRAGMENT,
        })
    );
    dome.renderOrder = 11;

    const steps = props.low ? 24 : 48;
    const strip = new Float32Array((steps + 1) * 6);
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
        strip.set([i / steps, -1, 0, i / steps, 1, 0], i * 6);
        if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const arcGeometry = new THREE.InstancedBufferGeometry();
    arcGeometry.setAttribute('position', new THREE.BufferAttribute(strip, 3));
    arcGeometry.setIndex(index);
    const from = new THREE.InstancedBufferAttribute(new Float32Array(ARCS * 4), 4);
    const looks = new THREE.InstancedBufferAttribute(new Float32Array(ARCS * 2), 2);
    from.setUsage(THREE.DynamicDrawUsage);
    looks.setUsage(THREE.DynamicDrawUsage);
    arcGeometry.setAttribute('aFrom', from);
    arcGeometry.setAttribute('aState', looks);
    const arcs = new THREE.Mesh(
        arcGeometry,
        new THREE.ShaderMaterial({
            ...additive,
            side: THREE.DoubleSide,
            uniforms: {
                uTime,
                uAccent,
                uPixel,
                uCalm,
                uCentre: { value: centre },
                uRadii: { value: radii },
                uCrown: { value: new THREE.Vector3(0, 0.93, 0.36).normalize() },
            },
            vertexShader: ARC_VERTEX,
            fragmentShader: ARC_FRAGMENT,
        })
    );
    arcs.renderOrder = 12;
    const plates = new PlateShell(props.low ? 5 : 8, 12, 0.55, 26);
    const group = new THREE.Group();
    for (const mesh of [dome, arcs, plates.mesh]) {
        mesh.frustumCulled = false;
        mesh.visible = false;
        group.add(mesh);
    }

    let power = 0;
    let next = 0;
    let count = 0;
    const ripple = (x: number, y: number, z: number, near: number) => {
        const dx = (x - centre.x) / radii.x;
        const dy = (y - centre.y) / radii.y;
        const dz = (z - centre.z) / radii.z;
        const l = Math.hypot(dx, dy, dz) || 1;
        if (l > near) return;
        ripples[next].set(dx / l, dy / l, dz / l, 0);
        next = (next + 1) % RIPPLES;
    };
    return {
        group,
        /** 0..1: how much of the shield stands. */
        get power() {
            return power;
        },
        place(boss: { x: number; y: number; z: number; rx: number; ry: number; rz: number }) {
            centre.set(boss.x, boss.y, boss.z);
            radii.set(boss.rx, boss.ry, boss.rz).multiplyScalar(SHIELD_SIZE);
            dome.position.copy(centre);
            dome.scale.copy(radii);
        },
        begin: () => void (count = 0),
        /** An arc from a pod at `at`; `torn` 0..1 is how far it has let go. */
        arc(at: THREE.Vector3, strength: number, seed: number, torn = 0) {
            if (count >= ARCS || strength <= 0) return;
            from.setXYZW(count, at.x, at.y, at.z, strength);
            looks.setXY(count, seed, torn);
            count++;
        },
        /** A shot glanced off at this point; shots glance off the pods too, beyond the shield. */
        ripple: (x: number, y: number, z: number) => ripple(x, y, z, 1.08),
        /** A pod went: the dome gutters, and the shock runs over it from there. */
        tear(at: THREE.Vector3) {
            power *= 0.25;
            ripple(at.x, at.y, at.z, 3);
        },
        /** `share` 0..1 is how much of the shield its pods still feed. */
        update(dt: number, share: number, calm: boolean) {
            uSwirl.value = calm ? 0.35 : 1;
            uCalm.value = calm ? 1 : 0;
            for (const r of ripples) r.w = Math.min(9, r.w + dt / 0.75);
            if (share > 0) {
                power += (share - power) * (1 - Math.exp(-dt * 3.2));
            } else if (power > 0.02) {
                plates.color.copy(uAccent.value);
                plates.play(BREAK_SECONDS, false, 0.75, 0, -0.35, 1);
                power = 0;
            } else {
                power = 0;
            }
            uPower.value = power;
            dome.visible = power > 0.004;
            dome.updateMatrix();
            plates.update(dt, dome.matrix);
            arcGeometry.instanceCount = count;
            arcs.visible = count > 0;
            from.needsUpdate = count > 0;
            looks.needsUpdate = count > 0;
        },
        clear() {
            power = 0;
            count = 0;
            plates.clear();
            for (const mesh of [dome, arcs]) mesh.visible = false;
            for (const r of ripples) r.w = 9;
        },
        dispose() {
            for (const mesh of [dome, arcs]) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
            plates.dispose();
        },
    };
}
