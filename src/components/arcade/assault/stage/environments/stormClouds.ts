import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import { NOISE_GLSL } from '../glsl';

/** World length after which the cloud pattern repeats, along every axis. */
export const CLOUD_TILE = 220;
/** Lightning strikes that can glow at once. */
export const STRIKES = 3;

/** Direction of the dying star, high enough that its core clears the fighting below it. */
export const STAR_DIRECTION = new THREE.Vector3(0.05, 0.335, -1).normalize();
/** Radius of its core as the tangent of an angle. */
const STAR_RADIUS = 0.105;

const TIERS = {
    low: { noise: 48, scale: 0.2, steps: 20, shafts: 6, detail: 0 },
    medium: { noise: 64, scale: 0.22, steps: 24, shafts: 8, detail: 1 },
    high: { noise: 96, scale: 0.42, steps: 38, shafts: 14, detail: 1 },
} as const;

/** The air behind the fighting stays in shadow, whatever burns above it. */
const SHADOW_GLSL = /* glsl */ `
float shadow(vec3 dir) {
    return 1. - .74 * exp(-dir.x * dir.x * 5.) * (1. - smoothstep(.0, .29, dir.y));
}`;

const SCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/** Tileable cloud density: billows in red, fine wisps in green. */
function bakeNoise(renderer: THREE.WebGLRenderer, size: number): THREE.WebGL3DRenderTarget {
    const target = new THREE.WebGL3DRenderTarget(size, size, size, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: false,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
    });
    target.texture.wrapS = THREE.RepeatWrapping;
    target.texture.wrapT = THREE.RepeatWrapping;
    target.texture.wrapR = THREE.RepeatWrapping;
    const material = new THREE.ShaderMaterial({
        uniforms: { uSlice: { value: 0 } },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        vertexShader: SCREEN_VERTEX,
        fragmentShader: /* glsl */ `
            uniform float uSlice;
            varying vec2 vUv;
            ${NOISE_GLSL}
            float wrapNoise(vec3 p, float n) {
                vec3 i = floor(p), f = fract(p);
                f = f * f * (3. - 2. * f);
                vec3 a = mod(i, n), b = mod(i + 1., n);
                return mix(mix(mix(hash31(a), hash31(vec3(b.x, a.yz)), f.x),
                               mix(hash31(vec3(a.x, b.y, a.z)), hash31(vec3(b.xy, a.z)), f.x), f.y),
                           mix(mix(hash31(vec3(a.xy, b.z)), hash31(vec3(b.x, a.y, b.z)), f.x),
                               mix(hash31(vec3(a.x, b.yz)), hash31(b), f.x), f.y), f.z);
            }
            float cells(vec3 p, float n) {
                vec3 i = floor(p), f = fract(p);
                float best = 1.;
                for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
                    vec3 o = vec3(float(x), float(y), float(z));
                    vec3 d = o + hash33(mod(i + o, n) + n) - f;
                    best = min(best, dot(d, d));
                }
                return 1. - sqrt(best);
            }
            void main() {
                vec3 p = vec3(vUv, uSlice);
                float soft = 0., a = .5;
                for (int i = 0; i < 4; i++) {
                    float n = 4. * exp2(float(i));
                    soft += a * wrapNoise(p * n + float(i) * 7., n);
                    a *= .5;
                }
                float billow = cells(p * 4., 4.) * .58 + cells(p * 8., 8.) * .28 + cells(p * 16., 16.) * .14;
                float shape = clamp(billow * .78 + (soft - .47) * 1.15 + .05, 0., 1.);
                float wisp = cells(p * 10., 10.) * .55 + cells(p * 20., 20.) * .30 + wrapNoise(p * 32., 32.) * .15;
                gl_FragColor = vec4(shape, wisp, soft, 1.);
            }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const camera = new THREE.Camera();
    const before = renderer.getRenderTarget();
    for (let i = 0; i < size; i++) {
        material.uniforms.uSlice.value = (i + 0.5) / size;
        renderer.setRenderTarget(target, i);
        renderer.render(quad, camera);
    }
    renderer.setRenderTarget(before);
    quad.geometry.dispose();
    material.dispose();
    return target;
}

export interface Strike {
    /** Place in the world, and how far its light reaches. */
    readonly at: THREE.Vector4;
    glow: number;
}

export interface StormClouds {
    /** Draws the clouds behind everything else. */
    mesh: THREE.Mesh;
    readonly strikes: readonly Strike[];
    update(camera: THREE.PerspectiveCamera, distance: number, time: number): void;
    dispose(): void;
}

/** Uniforms the storm's materials share. */
export interface StormMood {
    /** See `Blackout`: light left, and how dead the star is. */
    readonly light: { value: number };
    readonly event: { value: number };
    /** See `BeatWaves`: x of a front is its angle from the star in radians. */
    readonly fronts: { value: THREE.Vector2[] };
    readonly bar: { value: number };
}

/**
 * A canyon of storm cloud around the flight path. The clouds are ray-marched into a small buffer
 * in `update`, so call it after the camera has moved; the mesh puts them on screen together with
 * the star that burns behind them.
 */
export function createStormClouds(
    renderer: THREE.WebGLRenderer,
    quality: QualityTier,
    mood: StormMood
): StormClouds {
    const tier = TIERS[quality];
    const noise = bakeNoise(renderer, tier.noise);
    const options: THREE.RenderTargetOptions = {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        generateMipmaps: false,
    };
    const clouds = new THREE.WebGLRenderTarget(8, 8, options);
    const lit = new THREE.WebGLRenderTarget(8, 8, options);
    const screenCamera = new THREE.Camera();
    const plane = new THREE.PlaneGeometry(2, 2);

    const strikes: Strike[] = Array.from({ length: STRIKES }, () => ({
        at: new THREE.Vector4(0, 0, -200, 60),
        glow: 0,
    }));
    const view = {
        uUnproject: { value: new THREE.Matrix4() },
        uEye: { value: new THREE.Vector3() },
        uStar: { value: STAR_DIRECTION },
        uLight: mood.light,
        uEvent: mood.event,
        uBar: mood.bar,
    };
    const march = new THREE.ShaderMaterial({
        uniforms: {
            ...view,
            uNoise: { value: noise.texture },
            uScroll: { value: 0 },
            uTime: { value: 0 },
            uStrikes: { value: strikes.map((s) => s.at) },
            uGlow: { value: strikes.map(() => 0) },
            uFronts: mood.fronts,
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        defines: {
            STEPS: tier.steps,
            DETAIL: tier.detail,
            FRONTS: mood.fronts.value.length,
        },
        vertexShader: SCREEN_VERTEX,
        fragmentShader: /* glsl */ `
            precision highp sampler3D;
            uniform sampler3D uNoise;
            uniform mat4 uUnproject;
            uniform vec3 uEye, uStar;
            uniform float uScroll, uTime, uLight, uEvent;
            uniform vec4 uStrikes[${STRIKES}];
            uniform float uGlow[${STRIKES}];
            uniform vec2 uFronts[FRONTS];
            varying vec2 vUv;

            ${SHADOW_GLSL}
            /** How deep inside the canyon wall a point is; negative in the open. */
            float wall(vec3 p) {
                return (length((p.xy - vec2(0., 6.)) * vec2(.80, 1.12)) - 58.) / 46.;
            }
            float density(vec3 p, float depth, float far) {
                vec3 q = vec3(p.xy, p.z - uScroll) / ${CLOUD_TILE}.;
                float d = texture(uNoise, q + vec3(0., uTime * .0015, 0.)).r * 1.75 - 1.02 + clamp(depth, -.6, 1.1) * .66;
                // Whole multiples of q keep the finer layers seamless where the scroll wraps.
                #if DETAIL == 1
                if (d > 0. && far < 520.) {
                    float wisp = texture(uNoise, q * 4. + vec3(uTime * .004, 0., uTime * .003)).g;
                    d -= (1. - wisp) * .46 * (1. - far / 520.);
                    if (d > 0. && far < 220.) {
                        d -= (1. - texture(uNoise, q * 11. + vec3(0., uTime * .01, 0.)).g) * .20 * (1. - far / 220.);
                    }
                }
                #else
                d -= .17;
                #endif
                return d;
            }
            void main() {
                vec4 h = uUnproject * vec4(vUv * 2. - 1., 1., 1.);
                vec3 dir = normalize(h.xyz / h.w - uEye);
                float across = length(dir.xy * vec2(.80, 1.12));
                // Nothing hangs in the open middle, so the march starts near the canyon wall.
                float near = clamp(26. / max(across, .02), 14., 230.);
                float reach = 640.;
                float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
                float ratio = pow(reach / near, 1. / float(STEPS));
                float t = near * pow(ratio, dither);
                float clear = 1.;
                vec3 sum = vec3(0.);
                float toStar = max(dot(dir, uStar), 0.);
                float window = smoothstep(.930, .988, toStar) * 1.25;
                // Crimson out at the sides, fire around the star.
                vec3 ember = mix(vec3(.62, .012, .050), vec3(1.0, .165, .040), smoothstep(.70, .97, toStar));
                float shine = .34 + 1.7 * pow(toStar, 9.);
                // A pulse of the star's runs outwards over the edges of the clouds.
                float angle = acos(clamp(dot(dir, uStar), -1., 1.));
                float front = 0.;
                for (int i = 0; i < FRONTS; i++) {
                    float a = (angle - uFronts[i].x) * 7.;
                    front += uFronts[i].y * exp(-a * a);
                }
                shine *= 1. + 1.5 * front;
                // Dead, it leaves the clouds to the lightning.
                float last = uEvent * (1. - uEvent) * 4.;
                shine *= mix(uLight * (1. + last * .8), .16, uEvent);
                ember = mix(ember, vec3(.8, .035, .040), uEvent);
                float dull = mix(uLight, 1.35, uEvent);
                float calm = shadow(dir);
                for (int i = 0; i < STEPS; i++) {
                    float len = t * (ratio - 1.);
                    vec3 p = uEye + dir * t;
                    // Far ahead the canyon closes, and a window stays torn open around the star.
                    float depth = wall(p) + smoothstep(300., 620., t) * 1.5;
                    float d = density(p, depth, t) - window;
                    if (d > 0.) {
                        d = min(d * 4.5, 1.);
                        float block = 1. - exp(-d * len * .10);
                        // Light arrives from the star ahead: compare with the density towards it.
                        vec3 q = p + uStar * 13.;
                        float shade = max(density(q, wall(q), 999.) - window, 0.);
                        float rim = exp(-shade * 7.) * (.35 + .65 * exp(-d * 1.4));
                        vec3 light = vec3(.0085, .0009, .0022) * dull;
                        light += ember * rim * shine * exp(-t * .0014);
                        // Deep in the walls the storm smoulders.
                        light += vec3(.36, .010, .022) * smoothstep(.45, 1.1, depth) * (1. - rim) * .06 * dull;
                        light *= calm;
                        for (int k = 0; k < ${STRIKES}; k++) {
                            vec3 to = p - uStrikes[k].xyz;
                            float fall = uGlow[k] / (1. + dot(to, to) / (uStrikes[k].w * uStrikes[k].w) * 6.);
                            light += mix(vec3(1.7, .16, .10), vec3(2.0, .85, .75), fall * fall) * fall * (.35 + .65 * d);
                        }
                        // The far end of the canyon sinks into darkness.
                        light *= mix(1., .30, smoothstep(180., 560., t));
                        sum += clear * block * light;
                        clear *= 1. - block;
                        if (clear < .015) break;
                    }
                    t *= ratio;
                }
                gl_FragColor = vec4(max(sum, 0.), clear);
            }`,
    });

    const shafts = new THREE.ShaderMaterial({
        uniforms: {
            tClouds: { value: clouds.texture },
            uTexel: { value: new THREE.Vector2() },
            uSpot: { value: new THREE.Vector3() },
            uAspect: { value: 1 },
            uDisc: { value: 0.1 },
            uLight: mood.light,
            uEvent: mood.event,
            uBar: mood.bar,
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        defines: { SHAFTS: tier.shafts },
        vertexShader: SCREEN_VERTEX,
        fragmentShader: /* glsl */ `
            uniform sampler2D tClouds;
            uniform vec2 uTexel;
            uniform vec3 uSpot;
            uniform float uAspect, uDisc, uLight, uEvent, uBar;
            varying vec2 vUv;
            void main() {
                // A tent filter takes the dither out of the march.
                vec4 c = texture2D(tClouds, vUv) * .25;
                c += (texture2D(tClouds, vUv + uTexel * vec2(1., 0.)) + texture2D(tClouds, vUv - uTexel * vec2(1., 0.)) +
                      texture2D(tClouds, vUv + uTexel * vec2(0., 1.)) + texture2D(tClouds, vUv - uTexel * vec2(0., 1.))) * .125;
                c += (texture2D(tClouds, vUv + uTexel) + texture2D(tClouds, vUv - uTexel) +
                      texture2D(tClouds, vUv + uTexel * vec2(1., -1.)) + texture2D(tClouds, vUv - uTexel * vec2(1., -1.))) * .0625;
                if (uEvent >= 1.) {
                    gl_FragColor = c;
                    return;
                }
                // Shafts: how much of the star shows through along the way to it.
                float beam = 0., weight = 1., total = 0.;
                float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
                vec2 stride = (uSpot.xy - vUv) / float(SHAFTS);
                // Nothing filters this pass, and a coarse buffer would show the dither as a weave.
                vec2 at = vUv + stride * ${quality === 'high' ? 'dither' : '.5'};
                for (int i = 0; i < SHAFTS; i++) {
                    vec2 o = (at - uSpot.xy) * vec2(uAspect, 1.);
                    beam += texture2D(tClouds, at).a * exp(-dot(o, o) * 34.) * weight;
                    total += weight;
                    at += stride;
                }
                vec2 away = (vUv - uSpot.xy) * vec2(uAspect, 1.);
                // They start at the corona and leave the core black.
                beam = beam / total * exp(-dot(away, away) * 6.) * uSpot.z * smoothstep(.55, 1.25, length(away) / uDisc);
                beam *= uLight * (1. - uEvent) * (1. + .5 * uBar);
                gl_FragColor = vec4(c.rgb + vec3(1., .105, .038) * beam, c.a);
            }`,
    });

    const show = new THREE.ShaderMaterial({
        uniforms: {
            ...view,
            tClouds: { value: lit.texture },
            uNoise: { value: noise.texture },
            uTime: { value: 0 },
        },
        depthWrite: false,
        toneMapped: false,
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() { vUv = uv; gl_Position = vec4(position.xy, .999999, 1.); }`,
        fragmentShader: /* glsl */ `
            precision highp sampler3D;
            uniform sampler3D uNoise;
            uniform sampler2D tClouds;
            uniform mat4 uUnproject;
            uniform vec3 uEye, uStar;
            uniform float uTime, uLight, uEvent, uBar;
            varying vec2 vUv;
            ${NOISE_GLSL}
            ${SHADOW_GLSL}
            vec3 star(vec3 dir) {
                vec3 side = normalize(cross(uStar, vec3(0., 1., 0.)));
                vec3 up = cross(side, uStar);
                float front = dot(dir, uStar);
                vec3 back = vec3(.016, .0022, .0045) * uLight;
                if (front < .2) return back;
                vec2 p = vec2(dot(dir, side), dot(dir, up)) / front / ${STAR_RADIUS};
                float r = length(p);
                vec2 n = p / max(r, 1e-3);
                // It flares once more while its fire falls back onto it, then goes out.
                float last = uEvent * (1. - uEvent) * 4.;
                float live = uLight * (1. - smoothstep(.55, 1., uEvent)) * (1. + 1.3 * last);
                float fall = 1. + 6. * uEvent * uEvent;
                float out0 = max(r - 1., 0.) * fall;
                vec3 col = vec3(.30, .022, .014) * exp(-r * .62 * fall) + vec3(.9, .10, .03) * exp(-out0 * 2.3) * .55;
                col = back + col * live * (1. + .45 * uBar);
                // The dead star keeps a stain of red about it.
                col += vec3(.075, .0045, .0035) * exp(-out0 * .32) * uEvent * (1. + .8 * uBar);
                if (r < 7.) {
                    // Streamers torn out of the corona.
                    float t = uTime * .05;
                    float flow = texture(uNoise, vec3(n * .65, r * .14 - t * .5)).b * .93;
                    float fine = texture(uNoise, vec3(n * 1.87, r * .22 - t * .75)).b * .93;
                    float flame = pow(clamp(flow * .75 + fine * .55, 0., 1.), 3.);
                    float reach = (1.9 - flame * (1.2 + .25 * uBar)) * fall;
                    float shell = exp(-max(r - .96, 0.) * reach) * smoothstep(.90, 1.02, r);
                    col += vec3(3.4, .62, .16) * shell * (flame * 1.7 + .10) * live * (.92 + .7 * uBar);
                    float px = fwidth(r) * 1.5;
                    float disc = 1. - smoothstep(1. - px, 1. + px, r);
                    if (disc > 0.) {
                        // The core has gone out: black crust, split by the last of its fire.
                        vec3 ball = vec3(p, sqrt(max(1. - r * r, 0.)));
                        float crack = ridged(ball * 2.1 + vec3(t * .5, 0., t * .3));
                        float glow = pow(clamp(crack * 1.35 - .42, 0., 1.), 3.);
                        vec3 crust = vec3(.020, .0025, .003) * uLight;
                        // Its cracks outlast it, a dull red that swells with the music.
                        float swell = .62 + .10 * sin(uTime * 1.7 + ball.x * 3.) + 1.1 * uBar;
                        vec3 seam = mix(vec3(2.4, .30, .05) * uLight, vec3(1.15, .052, .012) * swell, uEvent);
                        crust += seam * glow;
                        float limb = pow(clamp(1. - ball.z, 0., 1.), 3.5);
                        vec3 edge = mix(vec3(3.52, .94, .33) * live, vec3(.34, .016, .010) * swell, uEvent);
                        crust += edge * limb;
                        col = mix(col, crust, disc);
                    }
                }
                return col;
            }
            void main() {
                vec4 h = uUnproject * vec4(vUv * 2. - 1., 1., 1.);
                vec3 dir = normalize(h.xyz / h.w - uEye);
                vec4 c = texture2D(tClouds, vUv);
                vec3 col = c.rgb;
                if (c.a > .004) col += star(dir) * c.a * shadow(dir);
                gl_FragColor = vec4(max(col, 0.), 1.);
            }`,
    });
    const mesh = new THREE.Mesh(plane, show);
    mesh.frustumCulled = false;
    mesh.renderOrder = -100;

    const pass = new THREE.Mesh(plane, march);
    pass.frustumCulled = false;
    const size = new THREE.Vector2();
    const spot = new THREE.Vector3();
    const facing = new THREE.Vector3();
    const inverse = new THREE.Matrix4();

    return {
        mesh,
        strikes,
        update(camera, distance, time) {
            renderer.getDrawingBufferSize(size);
            const width = Math.max(8, Math.round(size.x * tier.scale));
            const height = Math.max(8, Math.round(size.y * tier.scale));
            if (clouds.width !== width || clouds.height !== height) {
                clouds.setSize(width, height);
                lit.setSize(width, height);
                // Fewer steps leave a coarser dither, which takes a wider filter to hide.
                const reach = quality === 'high' ? 1 : 1.6;
                shafts.uniforms.uTexel.value.set(reach / width, reach / height);
                shafts.uniforms.uAspect.value = width / height;
            }
            camera.updateMatrixWorld();
            inverse.copy(camera.projectionMatrixInverse);
            view.uUnproject.value.multiplyMatrices(camera.matrixWorld, inverse);
            view.uEye.value.setFromMatrixPosition(camera.matrixWorld);
            march.uniforms.uScroll.value = distance % CLOUD_TILE;
            march.uniforms.uTime.value = time % 4000;
            strikes.forEach((s, i) => {
                (march.uniforms.uGlow.value as number[])[i] = s.glow;
            });
            show.uniforms.uTime.value = time % 4000;

            const toStar = camera.getWorldDirection(facing).dot(STAR_DIRECTION);
            spot.copy(view.uEye.value).addScaledVector(STAR_DIRECTION, 100).project(camera);
            shafts.uniforms.uSpot.value.set(
                spot.x * 0.5 + 0.5,
                spot.y * 0.5 + 0.5,
                THREE.MathUtils.smoothstep(toStar, 0.3, 0.7)
            );

            // The core's radius as a share of the picture's height.
            shafts.uniforms.uDisc.value = (camera.projectionMatrix.elements[5] * STAR_RADIUS) / 2;

            const before = renderer.getRenderTarget();
            pass.material = march;
            renderer.setRenderTarget(clouds);
            renderer.render(pass, screenCamera);
            pass.material = shafts;
            renderer.setRenderTarget(lit);
            renderer.render(pass, screenCamera);
            renderer.setRenderTarget(before);
        },
        dispose() {
            noise.dispose();
            clouds.dispose();
            lit.dispose();
            plane.dispose();
            march.dispose();
            shafts.dispose();
            show.dispose();
        },
    };
}
