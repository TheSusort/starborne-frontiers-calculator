import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Grade, QualityTier } from './contracts';

export const DEFAULT_GRADE: Grade = {
    exposure: 1,
    bloom: 0.55,
    contrast: 1.06,
    saturation: 1.08,
    shadows: [1, 1, 1],
    highlights: [1, 1, 1],
};

const WAVES = 4;

/** The last pass: lens effects, shock waves, grading, tone mapping and sRGB output. */
const FinalShader = {
    uniforms: {
        tDiffuse: { value: null },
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
        uDamage: { value: 0 },
        uStasis: { value: 0 },
        uFlash: { value: new THREE.Vector4(1, 1, 1, 0) },
        uFade: { value: 0 },
        uWaves: { value: Array.from({ length: WAVES }, () => new THREE.Vector4()) },
    },
    vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime, uAspect, uExposure, uContrast, uSaturation, uAberration, uRadialBlur;
        uniform float uVignette, uGrain, uDamage, uStasis, uFade;
        uniform vec3 uShadows, uHighlights;
        uniform vec4 uFlash;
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
            vec3 col = pick(uv, off);
            if (uRadialBlur > .001) {
                vec3 sum = col;
                float jitter = hash(vUv * 917. + uTime);
                for (int i = 1; i < 9; i++) {
                    float t = (float(i) + jitter) / 9.;
                    sum += pick(uv - c * t * uRadialBlur * (.35 + edge), off);
                }
                col = sum / 9.;
            }
            if (!(dot(col, vec3(1.)) < 1e5)) col = vec3(0.);
            col *= uExposure;
            col = aces(col);
            float l = dot(col, vec3(.2126, .7152, .0722));
            col = mix(vec3(l), col, uSaturation * (1. - .75 * uStasis));
            col = (col - .5) * uContrast + .5;
            col *= mix(uShadows, uHighlights, smoothstep(0., .75, l));
            col = mix(col, col * vec3(.7, .95, 1.35), uStasis * .8);
            col *= 1. - uVignette * smoothstep(.12, .62, edge);
            col = mix(col, vec3(.85, .04, .07), uDamage * smoothstep(.06, .45, edge) * .75);
            col = mix(col, uFlash.rgb, uFlash.a);
            col *= 1. - uFade;
            col = clamp(col, 0., 1.);
            col = mix(col * 12.92, 1.055 * pow(col, vec3(1. / 2.4)) - .055, step(.0031308, col));
            // Grain goes on last, so it dithers dark gradients instead of flooding them.
            col += (hash(gl_FragCoord.xy + fract(uTime) * 913.) - .5) * uGrain;
            gl_FragColor = vec4(col, 1.);
        }`,
};

interface Wave {
    at: THREE.Vector3;
    age: number;
    seconds: number;
    size: number;
    strength: number;
}

/** The post-processing chain, and the momentary screen effects the game triggers on it. */
export class Post {
    readonly composer: EffectComposer;
    private readonly bloom: UnrealBloomPass;
    private readonly final: ShaderPass;
    private readonly waves: Wave[] = [];
    private readonly projected = new THREE.Vector3();
    private grade: Grade = { ...DEFAULT_GRADE };
    /** Target values the stage sets each frame. */
    aberration = 0.008;
    radialBlur = 0;
    damage = 0;
    stasis = 0;
    /** 0 shows the picture, 1 is black. */
    fade = 0;
    /** Added to the grade's bloom. */
    bloomBoost = 0;
    private flashAmount = 0;
    private flashDecay = 4;

    constructor(
        renderer: THREE.WebGLRenderer,
        scene: THREE.Scene,
        camera: THREE.Camera,
        private readonly quality: QualityTier
    ) {
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        const target = new THREE.WebGLRenderTarget(size.x, size.y, {
            type: THREE.HalfFloatType,
            samples: quality === 'low' ? 0 : 4,
        });
        this.composer = new EffectComposer(renderer, target);
        this.composer.addPass(new RenderPass(scene, camera));
        this.bloom = new UnrealBloomPass(size.clone(), this.grade.bloom, 0.62, 0.92);
        // One undefined pixel would spread through the blur over the whole picture.
        const { materialHighPassFilter: highPass } = this.bloom;
        highPass.fragmentShader = highPass.fragmentShader.replace(
            /vec4 texel = ([^;]+);/,
            'vec4 texel = $1; if (!(dot(texel.rgb, vec3(1.)) < 1e5)) texel = vec4(0.);'
        );
        this.composer.addPass(this.bloom);
        this.final = new ShaderPass(FinalShader);
        this.composer.addPass(this.final);
    }

    setSize(width: number, height: number, pixelRatio: number): void {
        this.composer.setPixelRatio(pixelRatio);
        this.composer.setSize(width, height);
        if (this.quality !== 'high') {
            const k = this.quality === 'low' ? 0.35 : 0.6;
            this.bloom.setSize(width * pixelRatio * k, height * pixelRatio * k);
        }
        this.final.uniforms.uAspect.value = width / Math.max(1, height);
    }

    setGrade(grade: Partial<Grade>): void {
        this.grade = { ...DEFAULT_GRADE, ...grade };
        const u = this.final.uniforms;
        u.uExposure.value = this.grade.exposure;
        u.uContrast.value = this.grade.contrast;
        u.uSaturation.value = this.grade.saturation;
        (u.uShadows.value as THREE.Vector3).fromArray([...this.grade.shadows]);
        (u.uHighlights.value as THREE.Vector3).fromArray([...this.grade.highlights]);
    }

    /** A ring of bent light spreading from a world position. `size` is its final radius as a
     *  share of the screen's height. */
    shockwave(at: { x: number; y: number; z: number }, size = 0.5, strength = 1, seconds = 0.7) {
        if (this.waves.length >= WAVES) this.waves.shift();
        this.waves.push({
            at: new THREE.Vector3(at.x, at.y, at.z),
            age: 0,
            seconds,
            size,
            strength,
        });
    }

    /** Tints the whole picture for a moment; a stronger flash in progress wins. */
    flash(color: number, amount: number, seconds = 0.25): void {
        if (amount < this.flashAmount) return;
        this.flashAmount = amount;
        this.flashDecay = amount / seconds;
        const c = new THREE.Color(color);
        const f = this.final.uniforms.uFlash.value as THREE.Vector4;
        f.set(c.r, c.g, c.b, amount);
    }

    render(dt: number, realDt: number, camera: THREE.Camera): void {
        const u = this.final.uniforms;
        u.uTime.value = ((u.uTime.value as number) + realDt) % 1000;
        u.uAberration.value = this.aberration;
        u.uRadialBlur.value = this.radialBlur;
        u.uDamage.value = this.damage;
        u.uStasis.value = this.stasis;
        u.uFade.value = this.fade;
        this.bloom.strength = this.grade.bloom + this.bloomBoost;
        this.flashAmount = Math.max(0, this.flashAmount - this.flashDecay * realDt);
        (u.uFlash.value as THREE.Vector4).w = this.flashAmount;
        const slots = u.uWaves.value as THREE.Vector4[];
        for (let i = this.waves.length - 1; i >= 0; i--) {
            const w = this.waves[i];
            w.age += dt;
            if (w.age >= w.seconds) this.waves.splice(i, 1);
        }
        slots.forEach((slot, i) => {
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
        this.composer.render(realDt);
    }

    dispose(): void {
        for (const pass of this.composer.passes) pass.dispose();
        this.composer.dispose();
    }
}
