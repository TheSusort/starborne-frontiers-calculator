import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import { Batch, fxMesh, PREMULTIPLIED, type FxUniforms } from './instancing';

const CAPACITY = 48;

const VERTEX = /* glsl */ `
attribute vec4 iFrom;   // start, radius
attribute vec4 iTo;     // end, seed
attribute vec4 iTint;   // colour, brightness
attribute vec4 iForm;   // widening per unit, spiral 0..1, units it takes to reach full width, near fade 0..1
centroid varying vec3 vRadial;
centroid varying vec3 vWorld;
centroid varying float vAlong;
centroid varying vec2 vTurn;
flat varying vec3 vAxis;
flat varying vec4 vTint;
flat varying vec4 vForm;
flat varying float vSeed;
void main() {
    vec3 span = iTo.xyz - iFrom.xyz;
    float len = length(span);
    vAxis = span / max(len, 1e-3);
    vec3 u = normalize(cross(vAxis, abs(vAxis.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.)));
    vec3 v = cross(vAxis, u);
    vRadial = u * position.x + v * position.y;
    vTurn = position.xy;
    vAlong = position.z * len;
    float widen = iForm.z > 0. ? .16 + .84 * (1. - exp(-vAlong / iForm.z)) : 1.;
    widen *= 1. + vAlong * iForm.x;
    vWorld = iFrom.xyz + vAxis * vAlong + vRadial * iFrom.w * widen;
    vTint = iTint; vForm = iForm; vSeed = iTo.w;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
uniform float uTime;
uniform float uCalm;
centroid varying vec3 vRadial;
centroid varying vec3 vWorld;
centroid varying float vAlong;
centroid varying vec2 vTurn;
flat varying vec3 vAxis;
flat varying vec4 vTint;
flat varying vec4 vForm;
flat varying float vSeed;
void main() {
    // Distance from the beam's axis as the eye sees it, whatever angle it is seen from.
    vec3 toEye = normalize(cameraPosition - vWorld);
    vec3 facing = normalize(toEye - vAxis * dot(toEye, vAxis) + 1e-5);
    float f = clamp(dot(normalize(vRadial), facing), 0., 1.);
    float rho = sqrt(1. - f * f);
    float flow = uTime * mix(1., .35, uCalm);
    vec2 turn = normalize(vTurn);
    float n1 = texture(uNoise, vec3(turn * .16, vAlong * .022 - flow * 2.6) + vSeed).g;
    float n2 = texture(uNoise, vec3(turn * .34, vAlong * .05 - flow * 4.4) + vSeed + .3).r;
    float n3 = texture(uNoise, vec3(turn * .5, vAlong * .11 - flow * 7.) + vSeed + .6).a;
    float ragged = rho + (n1 - .55) * .55 + (n3 - .5) * .2;
    float edge = smoothstep(1., .62, ragged);
    float core = smoothstep(.24 + (n2 - .5) * .3, .03, rho) * (.5 + .7 * n1);
    // Hot gas streaming round a pale core, torn into bright threads and dark gaps.
    float gas = edge * (.25 + 1.1 * smoothstep(.35, .85, n1) + .4 * (1. - rho));
    float threads = smoothstep(.56, .7, n2) * edge + smoothstep(.6, .8, n3) * edge * .6;
    float a = atan(turn.y, turn.x);
    float wind = a * 2. + vAlong * .2 - flow * 16.;
    float strand = pow(max(0., sin(wind)), 14.) + .5 * pow(max(0., sin(-wind * .5 + vAlong * .31)), 22.);
    float lit = vTint.a;
    vec3 pale = mix(vTint.rgb, vec3(1.), .4);
    vec3 col = vTint.rgb * gas * .72 + pale * (threads * .24 + strand * vForm.y * edge * 1.1);
    col += mix(vTint.rgb, vec3(1., .98, .95), .5) * core * 1.15;
    // Pulses of light racing down it.
    col *= 1. + .5 * smoothstep(.7, 1., sin(vAlong * .12 - flow * 30.)) * (1. - uCalm);
    float near = mix(1., smoothstep(14., -3., vWorld.z) * smoothstep(3., 13., distance(cameraPosition, vWorld)), vForm.w);
    float k = lit * near * smoothstep(1., .8, rho);
    gl_FragColor = vec4(max(col * k, 0.), clamp((edge * .62 + core * .3) * k, 0., .92));
}`;

/** Thick beams of energy with a true round body, seen well from any angle. */
export class Beams {
    readonly mesh: THREE.Mesh;
    private readonly batch: Batch;
    private readonly geometry = new THREE.InstancedBufferGeometry();
    private readonly material: THREE.ShaderMaterial;

    constructor(quality: QualityTier, uniforms: FxUniforms) {
        const around = quality === 'low' ? 14 : 28;
        const rows = 20;
        const position: number[] = [];
        const index: number[] = [];
        for (let j = 0; j <= rows; j++) {
            for (let i = 0; i <= around; i++) {
                const a = (i / around) * Math.PI * 2;
                // Rows crowd towards the start, where a beam swells to its full width.
                position.push(Math.cos(a), Math.sin(a), (j / rows) ** 2.5);
                if (j === rows || i === around) continue;
                const k = j * (around + 1) + i;
                index.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1);
            }
        }
        this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        this.geometry.setIndex(index);
        this.batch = new Batch(this.geometry, { iFrom: 4, iTo: 4, iTint: 4, iForm: 4 }, CAPACITY);
        this.material = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            side: THREE.FrontSide,
            uniforms,
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        this.mesh = fxMesh(this.geometry, this.material, 12);
    }

    begin(): void {
        this.batch.count = 0;
    }

    /** `flare` widens the beam by that share of its radius per unit of length; `swell` is how
     *  many units it takes to reach full width; `nearFade` dims it as
     *  it passes the camera. */
    add(
        fx: number,
        fy: number,
        fz: number,
        tx: number,
        ty: number,
        tz: number,
        radius: number,
        color: THREE.Color,
        gain: number,
        flare: number,
        spiral: number,
        swell: number,
        nearFade: number,
        seed: number
    ): void {
        const at = this.batch.claim();
        if (at < 0) return;
        const d = this.batch.data;
        d[at] = fx;
        d[at + 1] = fy;
        d[at + 2] = fz;
        d[at + 3] = radius;
        d[at + 4] = tx;
        d[at + 5] = ty;
        d[at + 6] = tz;
        d[at + 7] = seed;
        d[at + 8] = color.r;
        d[at + 9] = color.g;
        d[at + 10] = color.b;
        d[at + 11] = gain;
        d[at + 12] = flare;
        d[at + 13] = spiral;
        d[at + 14] = swell;
        d[at + 15] = nearFade;
    }

    end(): void {
        this.mesh.visible = this.batch.flush();
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}
