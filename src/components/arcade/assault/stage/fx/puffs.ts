import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import type { FxTextures } from './bake';
import { fxMesh, PREMULTIPLIED, RingPool, stripGeometry, type FxUniforms } from './instancing';

const CAPACITY = { low: 180, medium: 420, high: 800 } as const;

const VERTEX = /* glsl */ `
attribute vec4 iPos;    // birth position, birth time
attribute vec4 iVel;    // velocity, life
attribute vec4 iTint;   // fire or smoke colour, heat
attribute vec4 iSize;   // radius from, to; frame from, to (0..1)
attribute vec4 iMisc;   // rotation, spin, drift along +z, opacity
attribute vec4 iMore;   // smoke tint 0..1, drag, noise seed
uniform float uTime;
centroid varying vec2 vUv;
centroid varying vec2 vRaw;
flat varying vec4 vTint;
flat varying vec4 vState;  // frame 0..1, heat, opacity, age 0..1
flat varying vec2 vMore;
void main() {
    float age = uTime - iPos.w;
    float t = age / max(iVel.w, 1e-4);
    if (age < 0. || t >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    float drag = max(iMore.y, .001);
    vec3 at = iPos.xyz + iVel.xyz * (1. - exp(-drag * age)) / drag + vec3(0., 0., iMisc.z * age);
    float grow = 1. - pow(1. - t, 2.6);
    float size = mix(iSize.x, iSize.y, grow);
    vec4 view = viewMatrix * vec4(at, 1.);
    vec2 corner = vec2(position.x, (position.y + 1.) / 1.5 - 1.);
    float a = iMisc.x + iMisc.y * age;
    vec2 turned = mat2(cos(a), sin(a), -sin(a), cos(a)) * corner;
    view.xy += corner * size;
    float eye = -view.z;
    // Drawn nearer at the same size on screen, so the cloud does not cut into the ground or
    // the wreck inside it.
    view.xyz *= 1. - clamp(size * 1.1 / max(eye, .1), 0., .45);
    gl_Position = projectionMatrix * view;
    vUv = turned;
    vRaw = corner;
    vTint = iTint;
    float near = smoothstep(1.5, 8., eye - size * .5);
    vState = vec4(mix(iSize.z, iSize.w, t), iTint.w * (1. - t * t * .5),
        iMisc.w * near * smoothstep(1., .72, t), t);
    vMore = iMore.xz;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uBlast;
uniform sampler3D uNoise;
uniform float uGrid;
uniform float uTime;
uniform vec3 uSmoke;
uniform vec3 uSky;
centroid varying vec2 vUv;
centroid varying vec2 vRaw;
flat varying vec4 vTint;
flat varying vec4 vState;
flat varying vec2 vMore;
vec4 frameAt(float n, vec2 uv) {
    vec2 cell = vec2(mod(n, uGrid), floor(n / uGrid));
    return texture2D(uBlast, (cell + uv) / uGrid);
}
void main() {
    vec2 bend = texture(uNoise, vec3(vUv * .42 + vMore.y, vMore.y + vState.w * .5)).rb - .5;
    vec2 uv = vUv + bend * .22;
    if (dot(uv, uv) > .98) discard;
    uv = clamp(uv * .5 + .5, .004, .996);
    float f = clamp(vState.x, 0., 1.) * (uGrid * uGrid - 1.);
    vec4 s = mix(frameAt(floor(f), uv), frameAt(min(floor(f) + 1., uGrid * uGrid - 1.), uv), fract(f));
    if (s.g < .004) discard;
    float cover = s.g * vState.z;
    float heat = s.r / s.g * vState.y;
    float lit = s.b / s.g;
    // Tinted flame at the cool end, yellow where it is hottest.
    vec3 fire = vTint.rgb * (pow(heat, 1.8) * 1.9 + pow(heat, 5.) * 1.1)
        + vec3(1., .72, .36) * pow(heat, 5.) * 1.35;
    // The billows still shade the flames, so the hottest cloud keeps its form.
    fire *= .32 + 1.05 * lit;
    vec3 smoke = mix(uSmoke, vTint.rgb, vMore.x) * (.07 + lit * lit * 1.35)
        * mix(vec3(1.), uSky, .5 + .5 * vRaw.y);
    smoke += vTint.rgb * (1. - vMore.x) * lit * .07 * smoothstep(0., .6, vState.y);
    vec3 col = mix(smoke, fire, smoothstep(.12, .5, heat));
    gl_FragColor = vec4(max(col, 0.) * cover, cover * mix(1., .72, smoothstep(.4, .9, heat)));
}`;

/** Clouds of fire and smoke, all drawn in one call from the baked explosion. */
export class Puffs {
    readonly mesh: THREE.Mesh;
    private readonly pool: RingPool;
    private readonly geometry = stripGeometry();
    private readonly material: THREE.ShaderMaterial;
    private now = 0;

    /** `smoke` colours plain smoke, and may change. */
    constructor(
        quality: QualityTier,
        uniforms: FxUniforms,
        textures: FxTextures,
        smoke: THREE.Color
    ) {
        this.pool = new RingPool(
            this.geometry,
            { iPos: 4, iVel: 4, iTint: 4, iSize: 4, iMisc: 4, iMore: 4 },
            CAPACITY[quality]
        );
        this.material = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms: {
                ...uniforms,
                uBlast: { value: textures.blast },
                uGrid: { value: textures.grid },
                uSmoke: { value: smoke },
                uSky: { value: new THREE.Color(1.25, 1.25, 1.35) },
            },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        this.mesh = fxMesh(this.geometry, this.material, 10);
    }

    /**
     * One cloud, born `delay` seconds from now. `heat` 1 is a fireball and 0 plain smoke;
     * `from` and `to` pick the stretch of the baked explosion it plays, 0..1. `smokeTint` 1
     * colours the smoke itself with `color`, 0 only its fire.
     */
    add(
        x: number,
        y: number,
        z: number,
        vx: number,
        vy: number,
        vz: number,
        delay: number,
        life: number,
        size0: number,
        size1: number,
        color: THREE.Color,
        heat: number,
        from: number,
        to: number,
        opacity = 1,
        smokeTint = 0,
        drift = 12,
        drag = 2.4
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
        d[at + 11] = heat;
        d[at + 12] = size0;
        d[at + 13] = size1;
        d[at + 14] = from;
        d[at + 15] = to;
        d[at + 16] = Math.random() * 6.283;
        d[at + 17] = (Math.random() - 0.5) * 0.9;
        d[at + 18] = drift;
        d[at + 19] = opacity;
        d[at + 20] = smokeTint;
        d[at + 21] = drag;
        d[at + 22] = Math.random();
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
