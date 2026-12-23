import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { Bloom } from './bloom';
import type { Grade, QualityTier } from './contracts';
import { sceneSamples, sceneTarget } from './hdr';

export const DEFAULT_GRADE: Grade = {
    exposure: 1,
    bloom: 0.55,
    contrast: 1.06,
    saturation: 1.08,
    shadows: [1, 1, 1],
    highlights: [1, 1, 1],
};

const WAVES = 4;
const BLOOM_DETAIL: Record<QualityTier, number> = { low: 0.5, medium: 0.7, high: 1 };
/** With `reduceFlashes`, the share left of a flash and the least time it takes to fade. */
const GENTLE_FLASH = 0.3;
const GENTLE_SECONDS = 0.6;

/** The last pass: lens effects, shock waves, grading, tone mapping and sRGB output. */
const finalUniforms = () => ({
    tDiffuse: { value: null as THREE.Texture | null },
    tBloom: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uExposure: { value: 1 },
    uContrast: { value: 1 },
    uSaturation: { value: 1 },
    uShadows: { value: new THREE.Vector3(1, 1, 1) },
    uHighlights: { value: new THREE.Vector3(1, 1, 1) },
    uAberration: { value: 0 },
    uRadialBlur: { value: 0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.03 },
    uHurt: { value: new THREE.Vector4(1, 0, 0, 0) },
    uStasis: { value: 0 },
    uFlash: { value: new THREE.Vector4(1, 1, 1, 0) },
    uImpact: { value: new THREE.Vector3(0.5, 0.5, 0) },
    uImpactTone: { value: new THREE.Color(1, 1, 1) },
    uFade: { value: 0 },
    uWaves: { value: Array.from({ length: WAVES }, () => new THREE.Vector4()) },
});

const FINAL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const FINAL_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse, tBloom;
uniform float uTime, uAspect, uExposure, uContrast, uSaturation, uAberration, uRadialBlur;
uniform float uVignette, uGrain, uStasis, uFade;
uniform vec3 uShadows, uHighlights, uImpact, uImpactTone;
uniform vec4 uFlash, uHurt;
uniform vec4 uWaves[${WAVES}];
varying vec2 vUv;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 aces(vec3 x) {
    const mat3 A = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777);
    const mat3 B = mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602);
    x = A * x; x = (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .432951) + .238081);
    return clamp(B * x, 0., 1.);
}
vec3 pick(vec2 uv, vec2 off) {
    return vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
}
/** Undefined and negative pixels show as black. */
vec3 sane(vec3 c) { return dot(c, vec3(1.)) < 1e5 && min(c.r, min(c.g, c.b)) >= 0. ? c : vec3(0.); }
/** One frame of a comic strip: the picture in two flat tones, with speed lines out of the blow. */
vec3 impact(float l) {
    vec2 d = (vUv - uImpact.xy) * vec2(uAspect, 1.);
    float r = length(d);
    float turn = atan(d.y, d.x) / 6.2831853 + .5;
    float n = floor(turn * 110.);
    float inside = abs(fract(turn * 110.) - .5) * 2.;
    float start = .2 + .55 * hash(vec2(n, 3.));
    float line = step(.45, hash(vec2(n, 7.))) * step(start, r) * step(inside, min(1., (r - start) * 1.7));
    float lit = max(smoothstep(.30, .33, l), line);
    return mix(vec3(.012, .012, .02), uImpactTone, lit);
}
void main() {
    vec2 uv = vUv;
    vec2 c = uv - .5;
    float edge = dot(c, c);
    float ripple = 0.;
    for (int i = 0; i < ${WAVES}; i++) {
        vec4 w = uWaves[i];
        if (w.w <= 0.) continue;
        vec2 d = (uv - w.xy) * vec2(uAspect, 1.);
        float r = length(d);
        float band = 1. - smoothstep(0., .07 + w.z * .12, abs(r - w.z));
        vec2 push = d / max(r, 1e-4) * band * w.w * .06;
        uv -= push / vec2(uAspect, 1.);
        ripple += band * w.w;
    }
    uv += c * uStasis * .03 * sin(edge * 40. - uTime * 6.);
    vec2 off = c * (edge * uAberration + ripple * .02 + uStasis * .008);
    vec3 col = sane(pick(uv, off));
    if (uRadialBlur > .001) {
        float jitter = hash(vUv * 917. + uTime);
        for (int i = 1; i < 9; i++) {
            float t = (float(i) + jitter) / 9.;
            col += sane(pick(uv - c * t * uRadialBlur * (.35 + edge), off));
        }
        col /= 9.;
    }
    // Judged without the bloom, which would melt every outline.
    float bare = dot(aces(col * uExposure), vec3(.2126, .7152, .0722));
    col += sane(texture2D(tBloom, uv).rgb);
    // A flash opens the iris: what is lit burns out first and the darks stay rich.
    col *= uExposure * (1. + 6. * uFlash.a);
    col += uFlash.rgb * uFlash.a * .12;
    col = aces(col);
    float l = dot(col, vec3(.2126, .7152, .0722));
    col = mix(vec3(l), col, uSaturation * (1. - .75 * uStasis));
    col = (col - .5) * uContrast + .5;
    col *= mix(uShadows, uHighlights, smoothstep(0., .75, l));
    col = mix(col, col * vec3(.7, .95, 1.35), uStasis * .8);
    col *= 1. - uVignette * smoothstep(.12, .62, edge);
    col = mix(col, uHurt.rgb, uHurt.a * smoothstep(.06, .45, edge) * .75);
    if (uImpact.z > 0.) col = impact(bare);
    col *= 1. - uFade;
    col = clamp(col, 0., 1.);
    col = mix(col * 12.92, 1.055 * pow(col, vec3(1. / 2.4)) - .055, step(.0031308, col));
    // Grain goes on last, so it dithers dark gradients instead of flooding them.
    col += (hash(gl_FragCoord.xy + fract(uTime) * 913.) - .5) * uGrain;
    gl_FragColor = vec4(col, 1.);
}`;

interface Wave {
    at: THREE.Vector3;
    age: number;
    seconds: number;
    size: number;
    strength: number;
}

interface At {
    x: number;
    y: number;
    z: number;
}

/** The post-processing chain, and the momentary screen effects the game triggers on it. */
export class Post {
    private target: THREE.WebGLRenderTarget;
    private readonly bloom: Bloom;
    private readonly uniforms = finalUniforms();
    private readonly material: THREE.ShaderMaterial;
    private readonly quad: FullScreenQuad;
    private readonly waves: Wave[] = [];
    private readonly projected = new THREE.Vector3();
    private readonly impactAt = new THREE.Vector3();
    private readonly buffer = { width: 1, height: 1 };
    private grade: Grade = { ...DEFAULT_GRADE };
    /** Target values the stage sets each frame. */
    aberration = 0.008;
    radialBlur = 0;
    /** The vignette of a hurt ship: its strength 0..1 and its colour. */
    damage = 0;
    readonly damageColor = new THREE.Color(0.72, 0.003, 0.006);
    stasis = 0;
    /** 0 shows the picture, 1 is black. */
    fade = 0;
    /** Added to the grade's bloom. */
    bloomBoost = 0;
    /** Added to the grade's exposure, as a share of it. */
    exposureBoost = 0;
    /** Keeps flashes faint and slow, and leaves the impact frame out. */
    reduceFlashes = false;
    private flashAmount = 0;
    private flashDecay = 4;
    private impactLeft = 0;

    constructor(
        private readonly renderer: THREE.WebGLRenderer,
        private readonly scene: THREE.Scene,
        private readonly camera: THREE.Camera,
        private quality: QualityTier,
        private readonly phone = false
    ) {
        this.target = sceneTarget(renderer, sceneSamples(quality, phone));
        this.bloom = new Bloom(renderer);
        this.material = new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            vertexShader: FINAL_VERTEX,
            fragmentShader: FINAL_FRAGMENT,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
        });
        this.quad = new FullScreenQuad(this.material);
    }

    setSize(width: number, height: number, pixelRatio: number): void {
        this.buffer.width = Math.max(1, Math.floor(width * pixelRatio));
        this.buffer.height = Math.max(1, Math.floor(height * pixelRatio));
        this.uniforms.uAspect.value = width / Math.max(1, height);
        this.fit();
    }

    private fit(): void {
        const { width, height } = this.buffer;
        this.target.setSize(width, height);
        this.bloom.fit(width, height, BLOOM_DETAIL[this.quality]);
    }

    setQuality(quality: QualityTier): void {
        if (quality === this.quality) return;
        this.quality = quality;
        this.target.dispose();
        this.target = sceneTarget(this.renderer, sceneSamples(quality, this.phone));
        this.fit();
    }

    setGrade(grade: Partial<Grade>): void {
        this.grade = { ...DEFAULT_GRADE, ...grade };
        const u = this.uniforms;
        u.uContrast.value = this.grade.contrast;
        u.uSaturation.value = this.grade.saturation;
        u.uShadows.value.fromArray([...this.grade.shadows]);
        u.uHighlights.value.fromArray([...this.grade.highlights]);
    }

    /** A ring of bent light spreading from a world position. `size` is its final radius as a
     *  share of the screen's height. */
    shockwave(at: At, size = 0.5, strength = 1, seconds = 0.7): void {
        if (this.waves.length >= WAVES) this.waves.shift();
        this.waves.push({
            at: new THREE.Vector3(at.x, at.y, at.z),
            age: 0,
            seconds,
            size,
            strength,
        });
    }

    /** Overexposes the picture for a moment, tinted a little; a stronger flash in progress wins. */
    flash(color: number, amount: number, seconds = 0.25): void {
        const gentle = this.reduceFlashes;
        const strength = gentle ? amount * GENTLE_FLASH : amount;
        if (strength < this.flashAmount) return;
        this.flashAmount = strength;
        this.flashDecay = strength / (gentle ? Math.max(GENTLE_SECONDS, seconds) : seconds);
        const c = new THREE.Color(color);
        this.uniforms.uFlash.value.set(c.r, c.g, c.b, strength);
    }

    /** Shows the picture in two flat tones for `seconds`, with speed lines out of `at`. */
    impact(at: At, color: number, seconds = 0.12): void {
        if (this.reduceFlashes) return;
        this.impactLeft = seconds;
        this.impactAt.set(at.x, at.y, at.z);
        this.uniforms.uImpactTone.value.set(color).lerp(new THREE.Color(1, 1, 1), 0.72);
    }

    /** Ends every effect in progress. */
    clear(): void {
        this.waves.length = 0;
        this.flashAmount = 0;
        this.impactLeft = 0;
        this.damage = 0;
        this.stasis = 0;
    }

    private stepWaves(dt: number, camera: THREE.Camera): void {
        for (let i = this.waves.length - 1; i >= 0; i--) {
            const w = this.waves[i];
            w.age += dt;
            if (w.age >= w.seconds) this.waves.splice(i, 1);
        }
        this.uniforms.uWaves.value.forEach((slot, i) => {
            const w = this.waves[i];
            if (!w) {
                slot.w = 0;
                return;
            }
            const t = w.age / w.seconds;
            const p = this.projected.copy(w.at).project(camera);
            const behind = p.z > 1;
            slot.set(
                p.x * 0.5 + 0.5,
                p.y * 0.5 + 0.5,
                w.size * (1 - (1 - t) ** 2),
                // It swells in, or its first frames would magnify the blast's flash into a disc.
                behind ? 0 : w.strength * (1 - t) * Math.min(1, t * 8)
            );
        });
    }

    render(dt: number, realDt: number, camera: THREE.Camera = this.camera): void {
        const u = this.uniforms;
        u.uTime.value = (u.uTime.value + realDt) % 1000;
        u.uAberration.value = this.aberration;
        u.uRadialBlur.value = this.radialBlur;
        const { r, g, b } = this.damageColor;
        u.uHurt.value.set(r, g, b, this.damage);
        u.uStasis.value = this.stasis;
        u.uFade.value = this.fade;
        u.uExposure.value = this.grade.exposure * (1 + this.exposureBoost);
        this.bloom.strength = this.grade.bloom + this.bloomBoost;
        this.flashAmount = Math.max(0, this.flashAmount - this.flashDecay * realDt);
        u.uFlash.value.w = this.flashAmount;
        const p = this.projected.copy(this.impactAt).project(camera);
        u.uImpact.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, this.impactLeft > 0 ? 1 : 0);
        this.impactLeft -= realDt;
        this.stepWaves(dt, camera);

        const { renderer, target } = this;
        renderer.setRenderTarget(target);
        renderer.render(this.scene, camera);
        this.bloom.gather(renderer, target.texture);
        u.tDiffuse.value = target.texture;
        u.tBloom.value = this.bloom.texture;
        renderer.setRenderTarget(null);
        this.quad.render(renderer);
    }

    dispose(): void {
        this.target.dispose();
        this.bloom.dispose();
        this.material.dispose();
        this.quad.dispose();
    }
}
