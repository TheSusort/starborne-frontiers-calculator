import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import { fxMesh, RingPool, type FxUniforms } from './instancing';

const CAPACITY = { low: 140, medium: 360, high: 720 } as const;

/** One jagged slab, about two units long and one wide, for the shader to stretch and turn. */
function shardGeometry(): THREE.InstancedBufferGeometry {
    const top = [
        [-0.9, 0.12, -0.35],
        [-0.25, 0.2, -0.55],
        [0.95, 0.06, -0.2],
        [0.55, 0.14, 0.4],
        [-0.45, 0.17, 0.5],
    ];
    const position: number[] = [];
    const push = (...points: number[][]) => {
        for (const p of points) position.push(...p);
    };
    const under = top.map(([x, y, z]) => [x * 0.82 + 0.05, -y * 1.1, z * 0.75]);
    for (let i = 0; i < 5; i++) {
        const j = (i + 1) % 5;
        if (i > 0 && i < 4) {
            push(top[0], top[j], top[i]);
            push(under[0], under[i], under[j]);
        }
        push(top[i], top[j], under[j]);
        push(top[i], under[j], under[i]);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    return geometry;
}

const VERTEX = /* glsl */ `
attribute vec4 iPos;    // birth position, birth time
attribute vec4 iVel;    // velocity, life
attribute vec4 iTint;   // bare colour, size
attribute vec4 iMisc;   // heat, slenderness, drag, seed
uniform float uTime;
centroid varying vec3 vPlace;
flat varying vec4 vTint;
flat varying vec2 vState;  // age 0..1, seed
vec3 turnAbout(vec3 v, vec3 axis, float a) {
    float c = cos(a), s = sin(a);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1. - c);
}
void main() {
    float age = uTime - iPos.w;
    float t = age / max(iVel.w, 1e-4);
    if (age < 0. || t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    float seed = iMisc.w, drag = max(iMisc.z, .001);
    vec3 at = iPos.xyz + iVel.xyz * (1. - exp(-drag * age)) / drag;
    // The airstream takes hold of it.
    at.z += 9. * age * age;
    vec3 shape = vec3(1., 1., 1.) * vec3(1. + iMisc.y, .7 + .7 * fract(seed * 7.7), 1. - .5 * iMisc.y);
    if (fract(seed * 3.3) > .5) shape.x *= -1.;
    vec3 axis = normalize(vec3(fract(seed * 13.7), fract(seed * 31.1), fract(seed * 57.3)) - .5 + 1e-3);
    vec3 first = normalize(axis.yzx + vec3(.3, 0., 0.));
    vec3 p = turnAbout(position * shape, first, seed * 40.);
    p = turnAbout(p, axis, age * (4. + 9. * fract(seed * 91.)));
    vec4 view = viewMatrix * vec4(at + p * iTint.w * smoothstep(1., .7, t), 1.);
    // One about to hit the lens shrinks out of the way.
    float eye = -(viewMatrix * vec4(at, 1.)).z;
    view.xyz = mix((viewMatrix * vec4(at, 1.)).xyz, view.xyz, smoothstep(2., 7., eye));
    vPlace = view.xyz;
    vTint = vec4(iTint.rgb, iMisc.x);
    vState = vec2(t, seed);
    gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uAir;
centroid varying vec3 vPlace;
flat varying vec4 vTint;
flat varying vec2 vState;
void main() {
    vec3 n = cross(dFdx(vPlace), dFdy(vPlace));
    n /= max(length(n), 1e-9);
    vec3 v = normalize(-vPlace);
    if (dot(n, v) < 0.) n = -n;
    float key = max(0., dot(n, normalize(vec3(-.45, .8, .4))));
    float under = max(0., dot(n, normalize(vec3(.3, -.6, -.5))));
    vec3 h = normalize(normalize(vec3(-.45, .8, .4)) + v);
    float shine = pow(max(0., dot(n, h)), 18.);
    float rim = pow(clamp(1. - dot(n, v), 0., 1.), 3.);
    vec3 col = vTint.rgb * (key * 1.1 + .12) + uAir * (under * .5 + rim * .7 + .06) + vec3(1., .95, .88) * shine * .5;
    // Freshly torn metal glows, and cools as it flies.
    float heat = vTint.a * exp(-vState.x * 4.5);
    float torn = .35 + .65 * step(.35, fract(dot(floor(n * 3.1), vec3(3.7, 7.1, 1.3)) + vState.y));
    col += mix(vec3(1., .16, .02), vec3(1., .62, .2), clamp(heat - .4, 0., 1.)) * heat * torn * 1.9;
    gl_FragColor = vec4(clamp(col, 0., 8.), 1.);
}`;

/** Solid chunks thrown out by things breaking up; the shader flies them from where they were
 *  born. */
export class Debris {
    readonly mesh: THREE.Mesh;
    private readonly pool: RingPool;
    private readonly geometry = shardGeometry();
    private readonly material: THREE.ShaderMaterial;
    private now = 0;

    /** `air` is the colour the surroundings throw on it. */
    constructor(quality: QualityTier, uniforms: FxUniforms, air: THREE.Color) {
        this.pool = new RingPool(
            this.geometry,
            { iPos: 4, iVel: 4, iTint: 4, iMisc: 4 },
            CAPACITY[quality]
        );
        this.material = new THREE.ShaderMaterial({
            uniforms: { ...uniforms, uAir: { value: air } },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            side: THREE.DoubleSide,
            toneMapped: false,
        });
        this.mesh = fxMesh(this.geometry, this.material, 0);
    }

    /** One chunk, born `delay` seconds from now. `heat` 1 glows like torn metal and 0 is cold;
     *  `slender` 0..1 stretches it into a splinter. */
    add(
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
        heat: number,
        slender: number,
        drag = 0.8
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
        d[at + 8] = color.r;
        d[at + 9] = color.g;
        d[at + 10] = color.b;
        d[at + 11] = size;
        d[at + 12] = heat;
        d[at + 13] = slender;
        d[at + 14] = drag;
        d[at + 15] = Math.random();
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
