import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import {
    CAPSULE_FRAG_GLSL,
    CAPSULE_GLSL,
    fxMesh,
    PREMULTIPLIED,
    RingPool,
    stripGeometry,
    type FxUniforms,
} from './instancing';

const CAPACITY = { low: 1800, medium: 5000, high: 10000 } as const;

/** What a particle looks like; `param` in `Sparks.add` depends on it. */
export const SPARK = {
    /** A streak along its velocity; `param` is the seconds of travel it stretches over. */
    streak: 0,
    /** A slow glowing speck that wanders and flickers. */
    ember: 1,
    /** A tumbling chip that flashes as it catches the light. */
    glint: 2,
    /** A soft flash. */
    glow: 3,
    /** A flash with uneven rays. */
    star: 4,
    /** A shock ring spreading at right angles to its velocity, which does not move it. `param`
     *  0 faces the camera instead; otherwise it is the ring's thickness. */
    ring: 5,
    /** A wide lens streak; `param` is its height as a share of its width. */
    flare: 6,
    /** The spiked, hard-edged burst of a blow landing. */
    impact: 7,
    /** A shock ring that closes on its middle; `param` as for `ring`. */
    closing: 8,
} as const;
export type SparkShape = (typeof SPARK)[keyof typeof SPARK];

const VERTEX = /* glsl */ `
attribute vec4 iPos;    // birth position, birth time
attribute vec4 iVel;    // velocity, life
attribute vec4 iTint;   // HDR colour, size
attribute vec4 iMisc;   // shape, param, drag, drift along +z
uniform float uTime;
uniform float uPx;
uniform float uCalm;
centroid varying vec3 vLocal;
centroid varying vec2 vUv;
flat varying vec3 vTint;
flat varying vec4 vState;  // shape, age 0..1, seed, param
${CAPSULE_GLSL}
void main() {
    float age = uTime - iPos.w;
    float t = age / max(iVel.w, 1e-4);
    if (age < 0. || t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    float shape = iMisc.x;
    float seed = fract(dot(iPos.xyz, vec3(12.99, 78.23, 37.72)) + iPos.w * 7.13);
    float drag = max(iMisc.z, .001);
    vec3 drift = vec3(0., 0., iMisc.w);
    bool ring = shape == 5. || shape == 8.;
    vec3 at = iPos.xyz + drift * age;
    if (!ring) at += iVel.xyz * (1. - exp(-drag * age)) / drag;
    vTint = iTint.rgb;
    vState = vec4(shape, t, seed, iMisc.y);
    vec2 corner = vec2(position.x, (position.y + 1.) / 1.5 - 1.);
    vUv = corner;
    vLocal = vec3(0., 0., 1.);
    float size = iTint.w;
    if (shape < .5) {
        vec3 v = iVel.xyz * exp(-drag * age) + drift;
        vec3 h = (viewMatrix * vec4(at, 1.)).xyz;
        vec3 q = (viewMatrix * vec4(at - v * min(iMisc.y, age), 1.)).xyz;
        float r = max(size * (1. - t * .6), -h.z * uPx * 1.1);
        vTint *= smoothstep(1., 5., -h.z);
        gl_Position = capsule(h, r, q, r * .3, position.xy, vLocal);
        return;
    }
    if (shape < 1.5) {
        vec3 w = vec3(sin(age * 3.1 + seed * 40.), cos(age * 2.7 + seed * 70.), sin(age * 2.3 + seed * 90.));
        at += w * .35 * age;
    }
    vec4 view = viewMatrix * vec4(at, 1.);
    float eye = -view.z;
    if (ring) {
        float ease = 1. - pow(1. - t, 3.2);
        float r = size * (shape > 6. ? 1.02 - ease : ease);
        if (iMisc.y > 0.) {
            vec3 n = normalize(iVel.xyz + vec3(0., 0., 1e-4));
            vec3 u = normalize(cross(n, abs(n.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.)));
            view = viewMatrix * vec4(at + (u * corner.x + cross(n, u) * corner.y) * r, 1.);
        } else {
            view.xy += corner * r;
        }
        vTint *= smoothstep(1., 9., eye);
    } else if (shape > 5.5 && shape < 6.5) {
        view.xy += corner * vec2(size, size * iMisc.y) * mix(.6, 1., t);
        vTint *= smoothstep(1., 9., eye);
    } else {
        float grow = shape < 1.5 ? 1. - t * .5 : shape < 2.5 ? 1. : shape > 6.5 ? .45 + .55 * min(1., t * 5.) : .55 + .45 * sqrt(t);
        float turn = shape < 2.5 ? 0. : seed * 6.283;
        size = max(size * grow, eye * uPx * (shape < 2.5 ? 1.2 : shape > 6.5 ? 5. : 1.));
        view.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * corner * size;
        vTint *= smoothstep(1., 5., eye);
    }
    if (shape > 1.5 && shape < 2.5) {
        float flash = abs(sin(age * (9. + seed * 17.) + seed * 50.));
        vTint *= mix(.12 + 2.2 * pow(flash, 9.), .5, uCalm);
    }
    if (shape > .5 && shape < 1.5) {
        vTint *= mix(.65 + .55 * sin(age * (14. + seed * 21.) + seed * 60.), .8, uCalm);
    }
    // Flashes are drawn nearer at the same size on screen, clear of what they sit in.
    if (shape > 2.5) view.xyz *= 1. - clamp(size * .8 / max(eye, .1), 0., .5);
    gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
centroid varying vec3 vLocal;
centroid varying vec2 vUv;
flat varying vec3 vTint;
flat varying vec4 vState;
${CAPSULE_FRAG_GLSL}
void main() {
    float shape = vState.x, t = vState.y, fade = 1. - t;
    float glow = 0., white = 0.;
    float d = length(vUv);
    if (shape < .5) {
        vec2 c = capsuleAt(vLocal);
        glow = pow(max(0., 1. - c.x), 1.6) * (.08 + .92 * c.y * c.y) * min(1., fade * 2.2);
        white = smoothstep(.55, .1, c.x) * c.y * fade * .8;
    } else if (shape < 1.5) {
        glow = pow(max(0., 1. - d), 2.2) * fade * 1.6;
        white = smoothstep(.35, 0., d) * fade * .5;
    } else if (shape < 2.5) {
        float star = max(0., 1. - d) * .004 / (abs(vUv.x * vUv.y) + .004);
        glow = star * fade;
        white = smoothstep(.4, 0., d) * fade;
    } else if (shape < 3.5) {
        float g = max(0., 1. - d); g *= g;
        glow = g * g * fade * fade * 1.4;
        white = smoothstep(.36, 0., d) * fade * fade * .6;
    } else if (shape < 4.5) {
        float a = atan(vUv.y, vUv.x);
        float rays = texture(uNoise, vec3(cos(a) * .9, sin(a) * .9, vState.z)).a;
        rays = smoothstep(.42, .8, rays);
        float reach = .35 + rays * .75;
        glow = pow(max(0., 1. - d / reach), 2.) * fade;
        white = smoothstep(.32, .0, d) * fade;
    } else if (shape < 5.5 || shape > 7.5) {
        float a = atan(vUv.y, vUv.x);
        float n = texture(uNoise, vec3(cos(a) * .7, sin(a) * .7, vState.z + t * .3)).g;
        float width = mix(.07, .025, sqrt(t)) * (.6 + n) * (vState.w > 0. ? vState.w : 1.);
        // Its front runs ahead here and lags there, and trails threads of light: an even one would
        // read as a drawn ellipse, or a bubble.
        float thread = texture(uNoise, vec3(cos(a) * 1.7, sin(a) * 1.7, vState.z + .5 + t * .2)).a;
        // Closing, it is the outside that glows.
        float edge = (shape > 6. ? d - .86 : .97 - d) - .05 * n * sqrt(t);
        float front = smoothstep(0., .02 + .02 * t, edge) * exp(-max(0., edge) / width) * smoothstep(.3, .1, edge);
        if (shape > 6.) fade = smoothstep(0., .3, t) * smoothstep(1., .9, t) * smoothstep(1., .96, d);
        else fade *= fade * smoothstep(0., .15, t) * 1.3;
        float torn = .08 + 1.6 * smoothstep(.4, .8, n);
        glow = front * fade * (.03 + 1.5 * n * n * smoothstep(.4, .72, thread))
            + exp(-abs(edge) / .012) * smoothstep(-.012, 0., edge) * fade * .85 * torn;
    } else if (shape < 6.5) {
        float y = abs(vUv.y), x = abs(vUv.x);
        glow = pow(max(0., 1. - y), 6.) * pow(max(0., 1. - x), 2.5) * fade;
        white = pow(max(0., 1. - y), 16.) * pow(max(0., 1. - x), 4.) * fade * .8;
    } else {
        // Hard-edged spikes of uneven length that thin out as they go.
        float lobes = 5. + floor(vState.z * 3.99);
        float a = atan(vUv.y, vUv.x) / 6.2832 * lobes;
        float own = fract(sin(floor(a + .5) * 12.99 + vState.z * 78.2) * 43758.5);
        float spike = 1. - abs(fract(a + .5) - .5) * 2.;
        float reach = mix(.2, .55 + .45 * own, pow(spike, 2.6 + 5. * t)) * mix(1., .72, t);
        float aa = fwidth(d) * 1.5;
        float body = smoothstep(reach + aa, reach - aa, d);
        float heart = smoothstep(reach * .6 + aa, reach * .6 - aa, d);
        float left = smoothstep(1., .35, t);
        glow = body * left * 1.5 + pow(max(0., 1. - d), 3.) * left * .3;
        white = heart * left * left * .6;
    }
    vec3 col = vTint * glow;
    col += max(vTint.r, max(vTint.g, vTint.b)) * white * vec3(1., .96, .9);
    gl_FragColor = vec4(max(col, 0.), 0.);
}`;

/** Every short-lived bit of light: sparks, embers, glints, flashes, shock rings, lens streaks. */
export class Sparks {
    readonly mesh: THREE.Mesh;
    private readonly pool: RingPool;
    private readonly geometry = stripGeometry();
    private readonly material: THREE.ShaderMaterial;
    private now = 0;

    constructor(quality: QualityTier, uniforms: FxUniforms) {
        this.pool = new RingPool(
            this.geometry,
            { iPos: 4, iVel: 4, iTint: 4, iMisc: 4 },
            CAPACITY[quality]
        );
        this.material = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms,
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        this.mesh = fxMesh(this.geometry, this.material, 13);
    }

    /** One particle, born `delay` seconds from now. `gain` multiplies its colour. */
    add(
        shape: SparkShape,
        x: number,
        y: number,
        z: number,
        vx: number,
        vy: number,
        vz: number,
        delay: number,
        life: number,
        size: number,
        color: THREE.Color,
        gain: number,
        param = 0,
        drag = 0,
        drift = 0
    ): void {
        const birth = this.now + delay;
        const at = this.pool.claim(birth + life);
        const d = this.pool.data;
        d[at] = x;
        d[at + 1] = y;
        d[at + 2] = z;
        d[at + 3] = birth;
        d[at + 4] = vx;
        d[at + 5] = vy;
        d[at + 6] = vz;
        d[at + 7] = life;
        d[at + 8] = color.r * gain;
        d[at + 9] = color.g * gain;
        d[at + 10] = color.b * gain;
        d[at + 11] = size;
        d[at + 12] = shape;
        d[at + 13] = param;
        d[at + 14] = drag;
        d[at + 15] = drift;
    }

    update(now: number): void {
        this.now = now;
        this.mesh.visible = this.pool.flush(now);
    }

    clear(): void {
        this.pool.clear();
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}
