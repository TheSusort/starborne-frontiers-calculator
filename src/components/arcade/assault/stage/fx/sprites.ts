import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import { Batch, fxMesh, PREMULTIPLIED, stripGeometry, type FxUniforms } from './instancing';

const CAPACITY = { low: 420, medium: 640, high: 900 } as const;

/** What a sprite looks like; `param` in `Sprites.add` depends on it. */
export const SPRITE = {
    /** A hostile shot: pale core, saturated ring, dark outline. `param` 1 is its icy form. */
    orb: 0,
    /** A thin ring that closes on a hostile shot's crossing point; `param` 0..1 is how close. */
    warning: 1,
    /** Marks where a beam will burn; `param` 0..1 fills it. */
    target: 2,
    /** A gun's flash. */
    muzzle: 3,
    /** A soft light. */
    glow: 4,
    /** A four-pointed glint. */
    glint: 5,
    /** The violent light where a beam starts or strikes. */
    glare: 6,
    /** A plus with a dark outline. */
    plus: 7,
    /** A clock face stopping: a ring of ticks with two hands. `param` 0..1 is how far it has
     *  opened. */
    dial: 8,
    /** A six-sided mirror a bar of light sweeps over; `param` 0..1 is where the bar is. */
    mirror: 9,
} as const;
export type SpriteShape = (typeof SPRITE)[keyof typeof SPRITE];

const VERTEX = /* glsl */ `
attribute vec4 iPos;    // position, radius
attribute vec4 iTint;   // colour, brightness
attribute vec4 iMisc;   // shape, param, turn, seed
uniform float uPx;
centroid varying vec2 vUv;
flat varying vec4 vTint;
flat varying vec4 vMisc;
flat varying float vNear;
void main() {
    vec4 view = viewMatrix * vec4(iPos.xyz, 1.);
    float eye = -view.z;
    float shape = iMisc.x;
    vec2 corner = vec2(position.x, (position.y + 1.) / 1.5 - 1.);
    vUv = corner;
    vTint = iTint;
    vMisc = iMisc;
    vNear = shape > .5 && shape < 2.5 || shape > 7.5 ? 1. : smoothstep(1.2, 5., eye);
    float least = shape < .5 ? 9. : shape > 4.5 && shape < 5.5 ? 5. : shape > 6.5 && shape < 7.5 ? 11. : 1.;
    float size = max(iPos.w, eye * uPx * least);
    float a = iMisc.z;
    view.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * corner * size;
    gl_Position = eye < .5 ? vec4(2., 2., 2., 1.) : projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
uniform float uTime;
uniform float uCalm;
centroid varying vec2 vUv;
flat varying vec4 vTint;
flat varying vec4 vMisc;
flat varying float vNear;
float band(float d, float at, float w, float aa) { return smoothstep(w + aa, w, abs(d - at)); }
void main() {
    float shape = vMisc.x, param = vMisc.y, seed = vMisc.w;
    float d = length(vUv);
    float aa = fwidth(d) * 1.2 + 1e-4;
    float ang = atan(vUv.y, vUv.x);
    vec3 col = vec3(0.);
    float cover = 0.;
    vec3 tint = vTint.rgb;
    if (d > 1. && shape < 4.5) discard;
    if (shape < .5) {
        // The solid body ends at half the sprite; the rest is glow.
        float beat = mix(.5 + .5 * sin(uTime * 16. + seed * 6.283), .6, uCalm);
        float core = smoothstep(.17 + .03 * beat + aa, .05, d);
        float ring = band(d, .385, .06, max(aa, .025));
        float arcs = .5 + .5 * smoothstep(-.3, .4, sin(ang * 3. + uTime * 9. + seed * 20.));
        float fill = smoothstep(.47, .15, d) * .5;
        // Just short of blooming: a wall of them would lay a veil over the whole picture.
        col = tint * (fill + ring * arcs * .92) + mix(tint, vec3(1.), .5) * core * 1.1;
        // Beyond the dark outline, only a breath of light.
        col += tint * pow(max(0., 1. - d), 2.) * .2 * smoothstep(.55, .75, d);
        cover = smoothstep(.8, .58, d) * .95;
        col += vec3(.45, .8, 1.) * param * band(d, .62, .03, max(aa, .03)) * 1.4;
        col *= vTint.a; cover *= vTint.a;
    } else if (shape < 1.5) {
        float dash = smoothstep(.1, .3, abs(fract(ang * 4. / 6.283 + param * .5) - .5));
        float ring = band(d, .93, .01, max(aa, .008));
        col = mix(tint, vec3(1.), param * .3) * ring * mix(.45, 1., dash) * 1.5;
        cover = band(d, .93, .03, max(aa, .02)) * .5;
        float in2 = band(d, mix(.1, .82, param), .006, max(aa, .008));
        col += tint * in2 * .5;
        col *= vTint.a; cover *= vTint.a;
    } else if (shape < 2.5) {
        float edge = band(d, .95, .014, max(aa, .01));
        float ticks = step(.72, fract(ang * 24. / 6.283)) * band(d, .87, .035, aa);
        float filled = smoothstep(param + aa, param, d);
        float front = band(d, param * .95, .02, max(aa, .015));
        float hatch = .55 + .45 * step(.5, fract((vUv.x + vUv.y) * 5. - uTime * mix(1.6, .3, uCalm)));
        col = tint * (edge * 1.4 + ticks * .7 + filled * .13 * hatch + front * 1.1);
        cover = (band(d, .95, .045, aa) * .45 + filled * .22) * vTint.a;
        col *= vTint.a;
    } else if (shape < 3.5) {
        float rays = texture(uNoise, vec3(cos(ang), sin(ang), seed)).a;
        float cross4 = pow(abs(cos(ang * 2.)), 6.);
        float reach = .25 + cross4 * .55 + smoothstep(.45, .8, rays) * .4;
        float g = pow(max(0., 1. - d / reach), 1.7);
        col = (tint * g * 2. + vec3(1.) * smoothstep(.22, 0., d) * 2.4) * vTint.a;
    } else if (shape < 4.5) {
        float g = max(0., 1. - d);
        col = (tint * g * g * g + vec3(1.) * pow(g, 9.) * param) * vTint.a;
    } else if (shape < 5.5) {
        float g = max(0., 1. - d) * .012 / (abs(vUv.x * vUv.y) + .012);
        col = (tint * g + vec3(1.) * smoothstep(.22, 0., d)) * vTint.a;
    } else if (shape < 6.5) {
        float t = uTime * mix(3., .6, uCalm);
        float n = texture(uNoise, vec3(cos(ang) * .8, sin(ang) * .8, t * .4 + seed)).a;
        float m = texture(uNoise, vec3(vUv * .6, t * .7)).g;
        float reach = .45 + smoothstep(.4, .85, n) * .8;
        float g = pow(max(0., 1. - d / reach), 2.2);
        float hot = pow(max(0., 1. - d * 1.9), 3.);
        col = (tint * g * (.4 + m) * 1.5 + mix(tint, vec3(1., .97, .94), .75) * hot * 2.) * vTint.a;
    } else if (shape < 7.5) {
        vec2 q = abs(vUv);
        if (q.x < q.y) q = q.yx;
        // Distance to the outline of the plus, below 0 inside it.
        float edge = max(q.x - .62, q.y - .21);
        float w = aa * 1.2;
        float body = smoothstep(w, -w, edge);
        float rim = smoothstep(w, -w, abs(edge + .05) - .035);
        cover = smoothstep(.13 + w, .05, edge) * .75 * vTint.a;
        col = (tint * body * .75 + mix(tint, vec3(1.), .6) * rim * 1.2 + tint * pow(max(0., 1. - d), 3.) * .35) * vTint.a;
    } else if (shape < 8.5) {
        if (d > 1.) discard;
        float fine = max(aa, .003);
        float turns = ang / 6.2832;
        float ring = band(d, .97, .004, fine) + band(d, .8, .0015, fine) * .5;
        float ticks = step(.42, abs(fract(turns * 60.) - .5)) * band(d, .925, .03, fine);
        ticks += step(.46, abs(fract(turns * 12.) - .5)) * band(d, .885, .07, fine);
        // The hands run on for a moment, then stop.
        float hand = param < 1. ? -7. * (1. - (1. - param) * (1. - param)) : -7.;
        float hands = 0.;
        for (float i = 0.; i < 2.; i++) {
            float a = hand * (i + .3) + seed * 6.;
            vec2 along = vec2(cos(a), sin(a));
            float on = dot(vUv, along), off = abs(dot(vUv, vec2(-along.y, along.x)));
            hands += smoothstep(.006 + fine, .002, off) * step(0., on) * smoothstep(.78 - i * .24, .7 - i * .24, on) * smoothstep(.12, .2, on);
        }
        float wash = pow(clamp(d, 0., 1.), 10.) * .16;
        col = mix(tint, vec3(1.), .25) * (ring * 1.3 + ticks * .9 + hands * .8 + wash) * vTint.a;
    } else {
        // Six facets, each tilted a little differently to the light that crosses them.
        float side = floor((ang + 3.1416) / 1.0472);
        float a = (side + .5) * 1.0472 - 3.1416;
        float hex = dot(vUv, vec2(cos(a), sin(a))) / .866;
        if (hex > 1.) discard;
        float tilt = fract(sin((side + seed) * 91.7) * 4375.5) - .5;
        float sweep = (dot(vUv, vec2(.8, .6)) + tilt * .35 - mix(-1.5, 1.5, param)) * 6.5;
        float bar = exp(-sweep * sweep);
        float seams = smoothstep(.04, .0, abs(fract((ang + 3.1416) / 1.0472) - .5) - .47);
        float edge = band(hex, .96, .02, aa);
        float out1 = sin(3.1416 * clamp(param, 0., 1.));
        col = (tint * (.05 + .4 * pow(clamp(hex, 0., 1.), 4.)) * out1 + tint * edge * 1.6 * out1
            + mix(tint, vec3(1.), .7) * bar * 1.5 + tint * (1. - seams) * .5 * out1) * vTint.a;
    }
    gl_FragColor = vec4(max(col, 0.) * vNear, clamp(cover, 0., 1.) * vNear);
}`;

/** Camera-facing shapes that follow the simulation from frame to frame. */
export class Sprites {
    readonly mesh: THREE.Mesh;
    private readonly batch: Batch;
    private readonly geometry = stripGeometry();
    private readonly material: THREE.ShaderMaterial;

    constructor(quality: QualityTier, uniforms: FxUniforms, order: number) {
        this.batch = new Batch(this.geometry, { iPos: 4, iTint: 4, iMisc: 4 }, CAPACITY[quality]);
        this.material = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms,
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        this.mesh = fxMesh(this.geometry, this.material, order);
    }

    begin(): void {
        this.batch.count = 0;
    }

    add(
        shape: SpriteShape,
        x: number,
        y: number,
        z: number,
        radius: number,
        color: THREE.Color,
        gain: number,
        param = 0,
        turn = 0,
        seed = 0
    ): void {
        const at = this.batch.claim();
        if (at < 0) return;
        const d = this.batch.data;
        d[at] = x;
        d[at + 1] = y;
        d[at + 2] = z;
        d[at + 3] = radius;
        d[at + 4] = color.r;
        d[at + 5] = color.g;
        d[at + 6] = color.b;
        d[at + 7] = gain;
        d[at + 8] = shape;
        d[at + 9] = param;
        d[at + 10] = turn;
        d[at + 11] = seed;
    }

    end(): void {
        this.mesh.visible = this.batch.flush();
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}
