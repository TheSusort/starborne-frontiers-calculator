import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl';
import { nextRandom } from '../../../../../utils/arcade/rng';
import type { Frame, StageContext } from '../contracts';

const STREAKS = { low: 120, medium: 320, high: 560 } as const;
const STREAK_LENGTH = 260;
/** The dust sheet's noise repeats after this many units, which is also where its scroll wraps. */
const SHEET_PERIOD = 960;

export interface BeltDust {
    group: THREE.Group;
    update(frame: Frame): void;
    dispose(): void;
}

/** What the dust is lit by: shared uniforms and a direction that may move. */
export interface DustLight {
    sun: THREE.Vector3;
    /** See `Blackout.light`. */
    level: { value: number };
    /** 0..1: how much of the sun is gone. */
    eclipse: { value: number };
}

/** Grains streaking past the ship, drawn as thin quads that lengthen with speed. `cold` is their
 *  linear colour away from the sun and `warm` towards it. */
export function createStreaks(
    ctx: StageContext,
    light: DustLight,
    cold = new THREE.Vector3(0.3, 0.42, 0.46),
    warm = new THREE.Vector3(1, 0.74, 0.42)
) {
    const count = STREAKS[ctx.quality];
    const rng = { rngState: 0xd057 };
    const rand = () => nextRandom(rng);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const seat = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2;
        const r = 11 + rand() ** 1.2 * 60;
        seat.set([Math.cos(a) * r * 1.3, Math.sin(a) * r, rand() * STREAK_LENGTH, rand()], i * 4);
    }
    geometry.setAttribute('seat', new THREE.InstancedBufferAttribute(seat, 4));
    geometry.instanceCount = count;
    const uniforms = {
        uScroll: { value: 0 },
        uStretch: { value: 1 },
        uSun: { value: light.sun },
        uLevel: light.level,
        uEclipse: light.eclipse,
        uCold: { value: cold },
        uWarm: { value: warm },
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
            attribute vec4 seat;
            uniform float uScroll, uStretch, uLevel, uEclipse;
            uniform vec3 uSun, uCold, uWarm;
            varying vec2 vQuad;
            varying vec3 vTint;
            void main() {
                float z = mod(seat.z + uScroll, ${STREAK_LENGTH.toFixed(1)}) - ${(STREAK_LENGTH - 14).toFixed(1)};
                vec3 head = vec3(seat.xy, z);
                float len = uStretch * (.6 + seat.w);
                vec3 at = head - vec3(0., 0., len) * position.y;
                vec3 view = at - cameraPosition;
                vec3 wide = cross(vec3(0., 0., 1.), view);
                wide /= max(length(wide), 1e-4);
                float width = max(.012 + .02 * seat.w, length(view) * .001);
                at += wide * width * position.x;
                vQuad = position.xy;
                float far = smoothstep(${(-STREAK_LENGTH + 14).toFixed(1)}, -120., z);
                float toSun = pow(max(dot(normalize(view), uSun), 0.), 3.) * (1. - .8 * uEclipse);
                vTint = mix(uCold, uWarm, toSun) * far * (.25 + .6 * seat.w) * (.55 + toSun) * uLevel;
                gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
            }`,
        fragmentShader: /* glsl */ `
            varying vec2 vQuad;
            varying vec3 vTint;
            void main() {
                // Multisampling reads a little past a sliver's edge, hence the clamps.
                float a = max(1. - vQuad.x * vQuad.x, 0.) * smoothstep(0., .08, vQuad.y) * max(1. - vQuad.y, 0.);
                gl_FragColor = vec4(max(vTint * a, 0.), 1.);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    return {
        mesh,
        geometry,
        material,
        update(frame: Frame) {
            uniforms.uScroll.value = frame.distance % STREAK_LENGTH;
            uniforms.uStretch.value = Math.min(70, 1.5 + frame.speed * 0.085);
        },
    };
}

/** A lit bank of dust lying in the belt's plane, deep below the ship. */
function createSheet(ctx: StageContext, light: DustLight, y: number, strength: number) {
    const geometry = new THREE.PlaneGeometry(2600, 1700);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, y, -760);
    const uniforms = {
        uScroll: { value: 0 },
        uTime: { value: 0 },
        uSun: { value: light.sun },
        uLevel: light.level,
        uEclipse: light.eclipse,
        uStrength: { value: strength },
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        defines: ctx.quality === 'low' ? {} : { DETAIL: 1 },
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
            varying vec3 vWorld;
            void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
        fragmentShader: /* glsl */ `
            uniform float uScroll, uTime, uStrength, uLevel, uEclipse;
            uniform vec3 uSun;
            varying vec3 vWorld;
            ${NOISE_GLSL}
            // Noise that repeats every period cells along y.
            float tiled(vec2 p, float period, float seed) {
                float y = mod(p.y, period), t = smoothstep(0., 1., y / period);
                return mix(vnoise(vec3(p.x, y, seed)), vnoise(vec3(p.x, y - period, seed)), t);
            }
            void main() {
                vec3 to = vWorld - cameraPosition;
                float dist = length(to);
                vec3 dir = to / dist;
                float s = vWorld.z - uScroll;
                vec2 p = vec2(vWorld.x, s);
                float drift = uTime * .02;
                float k = ${SHEET_PERIOD.toFixed(1)};
                float n = tiled(vec2(p.x / 120. + drift, p.y / 160.), k / 160., 1. + drift) * .55
                    + tiled(vec2(p.x / 48., p.y / 60.), k / 60., 7.) * .28;
                #ifdef DETAIL
                n += tiled(vec2(p.x / 17., p.y / 24.), k / 24., 13.) * .13;
                #else
                n += .06;
                #endif
                float a = smoothstep(.36, .82, n);
                float graze = abs(dir.y);
                a *= smoothstep(20., 170., dist) * (1. - smoothstep(700., 1500., dist)) * smoothstep(.02, .16, graze);
                float toSun = pow(max(dot(dir, uSun), 0.), 4.) * (1. - .75 * uEclipse);
                vec3 c = mix(vec3(.05, .13, .16), vec3(.95, .42, .15), toSun * .7) * uLevel;
                // An eclipsed sun leaves the bank glowing like coals under the limb.
                float under = max(dot(dir, uSun), 0.);
                c += vec3(.30, .078, .020) * under * under * uEclipse;
                a = clamp(a * uStrength, 0., 1.);
                gl_FragColor = vec4(max(c * a * (.5 + n), 0.), a * .62);
            }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    return { mesh, uniforms, geometry, material };
}

export function createBeltDust(ctx: StageContext, light: DustLight): BeltDust {
    const group = new THREE.Group();
    const streaks = createStreaks(ctx, light);
    const sheets =
        ctx.quality === 'low'
            ? [createSheet(ctx, light, -90, 0.75)]
            : [createSheet(ctx, light, -76, 0.34), createSheet(ctx, light, -140, 0.6)];
    for (const part of [...sheets, streaks]) group.add(part.mesh);
    return {
        group,
        update(frame) {
            streaks.update(frame);
            for (const sheet of sheets) {
                sheet.uniforms.uScroll.value = frame.distance % SHEET_PERIOD;
                if (!frame.reducedMotion) sheet.uniforms.uTime.value = frame.time;
            }
        },
        dispose() {
            for (const part of [...sheets, streaks]) {
                part.geometry.dispose();
                part.material.dispose();
            }
        },
    };
}
