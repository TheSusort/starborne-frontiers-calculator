import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import {
    Batch,
    CAPSULE_FRAG_GLSL,
    CAPSULE_GLSL,
    fxMesh,
    PREMULTIPLIED,
    stripGeometry,
    type FxUniforms,
} from './instancing';

const CAPACITY = { low: 700, medium: 1100, high: 1500 } as const;

const VERTEX = /* glsl */ `
attribute vec4 iHead;   // position, radius
attribute vec4 iTail;   // position, radius
attribute vec4 iTint;   // colour, brightness
attribute vec4 iStyle;  // core width 0..1, dark rim 0..1, tail fade 0..1, least radius in pixels
uniform float uPx;
centroid varying vec3 vLocal;
flat varying vec4 vTint;
flat varying vec3 vStyle;
centroid varying float vNear;
${CAPSULE_GLSL}
void main() {
    vec3 h = (viewMatrix * vec4(iHead.xyz, 1.)).xyz;
    vec3 t = (viewMatrix * vec4(iTail.xyz, 1.)).xyz;
    float least = uPx * iStyle.w;
    vTint = iTint;
    vStyle = iStyle.xyz;
    vNear = smoothstep(1.2, 7.5, position.y > .5 ? -h.z : -t.z);
    gl_Position = capsule(h, max(iHead.w, -h.z * least), t, max(iTail.w, -t.z * least * .5),
        position.xy, vLocal);
}`;

const FRAGMENT = /* glsl */ `
centroid varying vec3 vLocal;
flat varying vec4 vTint;
flat varying vec3 vStyle;
centroid varying float vNear;
${CAPSULE_FRAG_GLSL}
void main() {
    vec2 c = capsuleAt(vLocal);
    float d = c.x;
    if (!(d < 1.)) discard;
    float along = mix(1., c.y * c.y * (3. - 2. * c.y), vStyle.z) * clamp(vNear, 0., 1.);
    float wide = vStyle.x * mix(1., .3 + .7 * c.y, vStyle.z);
    float core = wide > 0. ? smoothstep(wide, wide * .35, d) : 0.;
    // Rimmed: a flat saturated body inside a dark outline. Plain: a glow that falls off.
    float body = mix(pow(1. - d, 2.2) * 1.15, smoothstep(.64, .5, d) + pow(1. - d, 3.) * .3, vStyle.y);
    // A hostile core keeps some of its colour, so a volley never turns into a white sheet.
    vec3 hot = mix(vec3(1., .97, .93), mix(vTint.rgb, vec3(1.), .5), vStyle.y);
    vec3 col = vTint.rgb * vTint.a * body + hot * core * vTint.a * mix(1.9, 1.3, vStyle.y);
    float cover = vStyle.y * smoothstep(1., .66, d) * .85;
    gl_FragColor = vec4(max(col, 0.) * along, cover * along);
}`;

/** Round-ended streaks of light between two points: bolts, needles, arcs, targeting lines. */
export class Streaks {
    readonly mesh: THREE.Mesh;
    private readonly batch: Batch;
    private readonly geometry = stripGeometry();
    private readonly material: THREE.ShaderMaterial;

    constructor(quality: QualityTier, uniforms: FxUniforms, order: number) {
        this.batch = new Batch(
            this.geometry,
            { iHead: 4, iTail: 4, iTint: 4, iStyle: 4 },
            CAPACITY[quality]
        );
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

    /** `core` is the white core's share of the width; `pixels` the least radius on screen. */
    add(
        hx: number,
        hy: number,
        hz: number,
        headRadius: number,
        tx: number,
        ty: number,
        tz: number,
        tailRadius: number,
        color: THREE.Color,
        gain: number,
        core: number,
        rim: number,
        tailFade: number,
        pixels: number
    ): void {
        const at = this.batch.claim();
        if (at < 0) return;
        const d = this.batch.data;
        d[at] = hx;
        d[at + 1] = hy;
        d[at + 2] = hz;
        d[at + 3] = headRadius;
        d[at + 4] = tx;
        d[at + 5] = ty;
        d[at + 6] = tz;
        d[at + 7] = tailRadius;
        d[at + 8] = color.r;
        d[at + 9] = color.g;
        d[at + 10] = color.b;
        d[at + 11] = gain;
        d[at + 12] = core;
        d[at + 13] = rim;
        d[at + 14] = tailFade;
        d[at + 15] = pixels;
    }

    end(): void {
        this.mesh.visible = this.batch.flush();
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}
