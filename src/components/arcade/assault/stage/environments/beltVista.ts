import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl';
import { nextRandom } from '../../../../../utils/arcade/rng';
import type { Frame, StageContext } from '../contracts';
import { bakeTile, type BakedTile } from './bakeTile';

const BAND_SIZE = { low: 768, medium: 1408, high: 2048 } as const;
const ADVECT_STEPS = { low: 14, medium: 26, high: 40 } as const;
const RING_TEXELS = 4096;
/** Ring edges, in planet radii. */
const RING_INNER = 1.3;
const RING_OUTER = 2.55;

/** Where the show pieces hang for a wide and for a tall screen, as azimuth and elevation in
 *  degrees (positive to the right and up) and the planet's angular radius. */
const WIDE = { planet: [-45, 13.5, 35], sun: [31, 19.5] } as const;
const TALL = { planet: [-23, 24, 23], sun: [9.5, 25] } as const;

export function direction(azimuth: number, elevation: number): THREE.Vector3 {
    const a = THREE.MathUtils.degToRad(azimuth);
    const e = THREE.MathUtils.degToRad(elevation);
    return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

export const BELT_SUN = direction(WIDE.sun[0], WIDE.sun[1]);

/**
 * The planet's cloud tops as square roots of linear colour, with storm intensity in alpha. The
 * texture spans half a turn of longitude and repeats, so the side facing the viewer never shows
 * the same storm twice. Each texel is carried backwards through a turbulent wind field before
 * the bands are looked up, which folds their edges into eddies.
 */
function bakeBands(ctx: StageContext): BakedTile {
    const size = BAND_SIZE[ctx.quality];
    return bakeTile(
        ctx,
        size,
        size,
        /* glsl */ `
        const float PI = 3.14159265;
        // q = (longitude, latitude) in radians; noise coordinates repeat after half a turn.
        vec3 at(vec2 q, float k, float seed) {
            return vec3(cos(q.x * 2.) * k * .5, sin(q.x * 2.) * k * .5, q.y * k + seed);
        }
        float wind(float y) {
            return sin(y * 13. + 1.2 * sin(y * 5.)) * .6 + sin(y * 29. + 2.) * .25;
        }
        float psi(vec2 q) {
            float a = .55 * vnoise(at(q, 10., 3.) * vec3(1., 1., 1.7)) + .5 * vnoise(at(q, 24., 8.)) + .27 * vnoise(at(q, 58., 1.));
            return a;
        }
        const int STORMS = 7;
        vec4 storm(int i) {
            // longitude, latitude, radius, spin
            if (i == 0) return vec4(1.02, -.33, .21, 1.);
            if (i == 1) return vec4(1.62, .36, .085, -1.);
            if (i == 2) return vec4(1.9, .37, .06, -1.);
            if (i == 3) return vec4(2.12, .35, .05, -1.);
            if (i == 4) return vec4(2.62, -.52, .1, 1.);
            if (i == 5) return vec4(.42, .14, .06, 1.);
            return vec4(1.75, -.1, .05, 1.);
        }
        vec2 toStorm(vec2 q, vec4 s) {
            float dx = mod(q.x - s.x + PI * .5, PI) - PI * .5;
            return vec2(dx * cos(s.y) / 1.75, q.y - s.y) / s.z;
        }
        vec3 palette(float t) {
            vec3 c = mix(vec3(.05, .2, .24), vec3(.1, .34, .37), smoothstep(0., .2, t));
            c = mix(c, vec3(.46, .56, .48), smoothstep(.2, .38, t));
            c = mix(c, vec3(.78, .62, .40), smoothstep(.38, .55, t));
            c = mix(c, vec3(.56, .25, .1), smoothstep(.55, .74, t));
            return mix(c, vec3(.23, .07, .035), smoothstep(.74, 1., t));
        }
        vec4 tile(vec2 uv) {
            vec2 q0 = vec2(uv.x * PI, (uv.y - .5) * PI);
            vec2 q = q0;
            float stormy = 0.;
            for (int i = 0; i < ${ADVECT_STEPS[ctx.quality]}; i++) {
                float e = .012;
                float p0 = psi(q);
                vec2 v = vec2(psi(q + vec2(0., e)) - p0, -(psi(q + vec2(e, 0.)) - p0)) / e;
                float edge = .35 + .65 * abs(cos(q.y * 13. + 1.2 * sin(q.y * 5.)));
                q += (v * .00026 * edge + vec2(wind(q.y) * .011, 0.)) * ${(40 / ADVECT_STEPS[ctx.quality]).toFixed(3)};
            }
            for (int i = 0; i < STORMS; i++) {
                vec4 s = storm(i);
                vec2 r = toStorm(q0, s);
                float d = length(r);
                float in_ = 1. - smoothstep(.55, 1.7, d);
                if (in_ <= 0.) continue;
                float a = s.w * (5.5 * exp(-d * 1.4)) + d;
                vec2 w = mat2(cos(a), -sin(a), sin(a), cos(a)) * r;
                vec2 back = s.xy + vec2(w.x * 1.75 / cos(s.y), w.y * .8) * s.z;
                q = mix(q, back, in_);
                stormy = max(stormy, in_ * (1. - .5 * smoothstep(0., .9, d)));
            }
            float y = q.y + .018 * (vnoise(at(q, 14., 2.)) - .5);
            float band = .47 + .24 * sin(y * 21. + 1.6 * sin(y * 4.3)) + .17 * sin(y * 53. + 3.) + .1 * sin(y * 127.);
            float grain = fbm(vec3(at(q, 26., 5.)) * vec3(1., 1., 3.2));
            float fine = fbm(vec3(at(q, 80., 9.)) * vec3(1., 1., 2.));
            band += (grain - .5) * .42 + (fine - .5) * .22;
            band = mix(band, .74 + (grain - .5) * .7, stormy * .75);
            vec3 col = palette(clamp(band, 0., 1.));
            // Poles go steel blue and lose their banding.
            float pole = smoothstep(.75, 1.35, abs(q0.y) + (grain - .5) * .3);
            col = mix(col, vec3(.05, .13, .17) * (.6 + grain), pole * .85);
            // Bright ammonia tops ride the crests of the turbulence.
            col += vec3(.5, .46, .36) * pow(smoothstep(.52, .8, grain), 2.) * .45 * (1. - pole);
            col *= .72 + .56 * fine;
            return vec4(sqrt(clamp(col, 0., 1.)), clamp(stormy + smoothstep(.55, .75, grain) * .5, 0., 1.));
        }`
    );
}

/** The ring system along its radius: colour in rgb, opacity in alpha. */
function ringTexture(): THREE.DataTexture {
    const rng = { rngState: 0x51a7 };
    const rand = () => nextRandom(rng);
    const lattice = Array.from({ length: 4096 }, rand);
    const noise = (x: number) => {
        const i = Math.floor(x);
        const f = x - i;
        const s = f * f * (3 - 2 * f);
        return lattice[i & 4095] * (1 - s) + lattice[(i + 1) & 4095] * s;
    };
    const step = (a: number, b: number, x: number) => {
        const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
    };
    const gaps = Array.from({ length: 26 }, () => ({
        at: 0.12 + rand() * 0.86,
        half: 0.0006 + rand() ** 3 * 0.007,
        depth: 0.6 + rand() * 0.4,
    }));
    gaps.push({ at: 0.56, half: 0.022, depth: 0.97 }, { at: 0.86, half: 0.008, depth: 1 });
    const data = new Uint8Array(RING_TEXELS * 4);
    for (let i = 0; i < RING_TEXELS; i++) {
        const u = (i + 0.5) / RING_TEXELS;
        const broad = noise(u * 9 + 3);
        const mid = noise(u * 46 + 70);
        const thin = noise(u * 230 + 400);
        const hair = noise(u * 1100 + 900);
        let a = 0.25 + 0.55 * broad + 0.4 * (mid - 0.5) + 0.42 * (thin - 0.5) + 0.3 * (hair - 0.5);
        // A faint inner veil, a dense middle and a ragged outer edge.
        a *= 0.22 + 0.78 * step(0.1, 0.24, u);
        a *= 1 - 0.55 * step(0.6, 0.66, u) * (1 - 0.5 * mid);
        a *= step(0, 0.02, u) * (1 - step(0.985, 1, u));
        for (const gap of gaps) {
            const d = Math.abs(u - gap.at);
            a *= 1 - gap.depth * (1 - step(gap.half * 0.75, gap.half * 1.25, d));
        }
        const warm = Math.min(1, Math.max(0, 0.75 - u * 0.75 + 0.5 * (mid - 0.5)));
        const shade = 0.66 + 0.34 * thin;
        data[i * 4] = 255 * shade * (0.55 + 0.4 * warm);
        data[i * 4 + 1] = 255 * shade * (0.6 + 0.16 * warm);
        data[i * 4 + 2] = 255 * shade * (0.66 - 0.14 * warm);
        data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, a));
    }
    const texture = new THREE.DataTexture(data, RING_TEXELS, 1, THREE.RGBAFormat);
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
}

export interface BeltVista {
    mesh: THREE.Mesh;
    /** Unit direction to the planet's centre, kept current as the view's shape changes. */
    planet: THREE.Vector3;
    update(frame: Frame): void;
    dispose(): void;
}

/**
 * The gas giant, its rings and the sun, ray-traced per pixel on one screen-covering triangle at
 * the far end of the depth range, so nearer opaque scenery hides them. They sit at a fixed
 * direction from the camera, as something thousands of kilometres off would.
 */
export function createBeltVista(ctx: StageContext): BeltVista {
    const bands = bakeBands(ctx);
    const ring = ringTexture();
    const uniforms = {
        uBands: { value: bands.texture },
        uRing: { value: ring },
        uCentre: { value: new THREE.Vector3() },
        uAxis: { value: new THREE.Vector3(0.36, 0.9, 0.24).normalize() },
        uLight: { value: new THREE.Vector3() },
        uSun: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        /** 1 lets lightning flicker on the night side. */
        uStorms: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        defines: ctx.quality === 'low' ? {} : { DETAIL: 1 },
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        toneMapped: false,
        vertexShader: /* glsl */ `
            varying vec3 vDir;
            void main() {
                vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1., 1.);
                vDir = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
                gl_Position = vec4(position.xy, .9999995, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform sampler2D uBands, uRing;
            uniform vec3 uCentre, uAxis, uLight, uSun;
            uniform float uTime, uStorms;
            varying vec3 vDir;
            ${NOISE_GLSL}
            const float PI = 3.14159265;
            const vec3 SUNLIGHT = vec3(1., .84, .6);

            vec4 ringAt(float r) {
                float u = (r - ${RING_INNER}) / ${(RING_OUTER - RING_INNER).toFixed(3)};
                vec4 c = texture2D(uRing, vec2(u, .5));
                float soft = max(fwidth(u), 1e-4);
                c.a *= smoothstep(0., soft, u) * (1. - smoothstep(1. - soft, 1., u));
                return c;
            }

            void main() {
                vec3 d = normalize(vDir);
                vec3 col = vec3(0.);
                float alpha = 0.;

                // The sun: a hard disc, a tight corona and faint shafts through the dust.
                vec3 off = d - uSun;
                float ang = length(off) * 57.2958;
                if (dot(d, uSun) > 0.) {
                    float disc = 1. - smoothstep(.8, .92, ang);
                    float flare = .9 * exp(-ang * .9) + .16 * exp(-ang * .2);
                    vec3 up = normalize(cross(uSun, vec3(1., 0., 0.)));
                    vec3 side = cross(up, uSun);
                    float turn = atan(dot(off, up), dot(off, side));
                    float shafts = vnoise(vec3(cos(turn) * 7., sin(turn) * 7., uTime * .05));
                    shafts = smoothstep(.45, .95, shafts) * exp(-ang * .085) * smoothstep(.8, 6., ang);
                    col += SUNLIGHT * vec3(1., .93, .8) * disc * 14.;
                    col += vec3(1., .54, .2) * (flare + shafts * .15);
                }

                float b = dot(d, uCentre);
                float h2 = dot(uCentre, uCentre) - b * b;
                float h = sqrt(max(h2, 0.));
                float tS = 1e5;

                // The far part of the rings, then the planet, then the near part.
                float slope = dot(d, uAxis);
                float tR = dot(uCentre, uAxis) / slope;
                vec4 rings = vec4(0.);
                if (tR > 0.) {
                    vec3 p = d * tR - uCentre;
                    float r = length(p);
                    rings = ringAt(r);
                    float along = dot(p, uLight);
                    float miss = sqrt(max(r * r - along * along, 0.));
                    float lit = along > 0. ? 1. : smoothstep(.965, 1.035, miss);
                    // Ice and dust scatter light forwards, so the rings flare up towards the sun.
                    float forward = pow(max(dot(d, uSun), 0.), 14.);
                    #ifdef DETAIL
                    float near = 1. - smoothstep(.15, 1.1, tR);
                    if (near > 0.) {
                        float grit = vnoise(p * 260.) * .55 + vnoise(p * 90.) * .45;
                        rings.a *= 1. + near * (grit - .5) * 1.5;
                    }
                    #endif
                    rings.a = clamp(rings.a, 0., 1.);
                    vec3 shine = rings.rgb * SUNLIGHT * (.36 + 1.3 * forward);
                    vec3 veil = vec3(.012, .03, .036);
                    rings.rgb = mix(veil * rings.rgb, shine, lit);
                    // Grazing rays cross more of the sheet.
                    rings.a = 1. - pow(1. - min(rings.a, .97), clamp(.35 / max(abs(slope), .04), .7, 3.));
                    rings.a *= .9 * smoothstep(.02, .3, tR);
                }

                float soft = max(fwidth(h), 1e-5);
                float body = b > 0. ? 1. - smoothstep(1. - soft, 1. + soft, h) : 0.;
                vec4 globe = vec4(0.);
                if (body > 0.) {
                    tS = b - sqrt(max(1. - h2, 0.));
                    vec3 n = normalize(d * tS - uCentre);
                    vec3 back = normalize(uCentre - uAxis * dot(uCentre, uAxis));
                    vec3 east = cross(uAxis, back);
                    float lat = asin(clamp(dot(n, uAxis), -1., 1.));
                    // Longitude runs from the meridian facing the viewer, so its seam is behind.
                    float lon = atan(dot(n, east), -dot(n, back));
                    vec2 uv = vec2(lon / PI + uTime * .0011, lat / PI + .5);
                    vec4 cloud = texture2D(uBands, uv);
                    #ifdef DETAIL
                    // Relief: storm tops catch the light on the side that faces it.
                    vec4 ahead = texture2D(uBands, uv + vec2(dot(uLight, east), dot(uLight, uAxis)) * .0022);
                    float relief = (cloud.g - ahead.g) * 2.6;
                    #else
                    float relief = 0.;
                    #endif
                    cloud.rgb *= cloud.rgb;
                    float sun = dot(n, uLight);
                    float day = smoothstep(-.1, .55, sun + relief * .22) * (.35 + .65 * max(sun, 0.));
                    // The rings' shadow, cast back along the light onto the cloud tops.
                    float tShade = -dot(n, uAxis) / dot(uLight, uAxis);
                    if (tShade > 0.) {
                        float shade = ringAt(length(n + uLight * tShade)).a;
                        day *= 1. - .86 * shade;
                    }
                    float dusk = exp(-pow((sun - .06) / .13, 2.));
                    float facing = max(-dot(n, d), 0.);
                    float rim = pow(1. - facing, 3.2);
                    vec3 c = cloud.rgb * SUNLIGHT * day * .8;
                    c += cloud.rgb * vec3(1., .3, .08) * dusk * .22;
                    c += vec3(.16, .55, .75) * rim * smoothstep(-.25, .5, sun) * .62;
                    c += cloud.rgb * vec3(.05, .1, .125);
                    // Lightning deep in the night side.
                    float night = smoothstep(.02, -.3, sun);
                    if (night > 0. && uStorms > 0.) {
                        vec2 cell = floor(uv * vec2(14., 16.));
                        float tick = uTime * .7 + hash21(cell) * 9.;
                        float strike = hash31(vec3(cell, floor(tick)));
                        float glow = exp(-dot(fract(uv * vec2(14., 16.)) - .5, fract(uv * vec2(14., 16.)) - .5) * 26.);
                        float t = fract(tick);
                        float pulse = exp(-t * 9.) * (.6 + .4 * sin(t * 70.));
                        c += vec3(.45, .75, 1.) * step(.9, strike) * glow * pulse * cloud.g * night * 1.6;
                    }
                    globe = vec4(c, 1.) * body;
                }

                // Air glowing past the limb, strongest where the sun shines through it.
                vec3 limb = normalize(d * b - uCentre);
                float shell = b > 0. ? smoothstep(-.35, .55, dot(limb, uLight)) : 0.;
                float height = max(h - 1., 0.);
                float halo = shell * (.8 * exp(-height * 130.) + .13 * exp(-height * 30.)) * (1. - body);
                float through = pow(max(dot(d, uSun), 0.), 12.);
                vec3 air = mix(vec3(.18, .62, .85), vec3(1., .62, .28), through) * halo;

                vec4 front = tR < tS ? rings : vec4(0.);
                vec4 behind = tR < tS ? vec4(0.) : rings;
                // Nothing seen past the globe shines through it; rings only veil what is behind.
                col *= (1. - body);
                col = mix(col, behind.rgb, behind.a * (1. - body));
                alpha = behind.a * (1. - body);
                col = col * (1. - globe.a) + globe.rgb + air;
                alpha = alpha * (1. - globe.a) + globe.a;
                col = mix(col, front.rgb, front.a);
                alpha = mix(alpha, 1., front.a);
                gl_FragColor = vec4(col, alpha);
            }`,
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;

    const planet = new THREE.Vector3();
    let placedFor = -1;
    const place = (aspect: number) => {
        if (Math.abs(aspect - placedFor) < 0.01) return;
        placedFor = aspect;
        const k = THREE.MathUtils.smoothstep(aspect, 0.55, 1.5);
        const mix = (a: number, b: number) => THREE.MathUtils.lerp(a, b, k);
        planet.copy(
            direction(mix(TALL.planet[0], WIDE.planet[0]), mix(TALL.planet[1], WIDE.planet[1]))
        );
        const radius = THREE.MathUtils.degToRad(mix(TALL.planet[2], WIDE.planet[2]));
        uniforms.uCentre.value.copy(planet).divideScalar(Math.sin(radius));
        const sun = direction(mix(TALL.sun[0], WIDE.sun[0]), mix(TALL.sun[1], WIDE.sun[1]));
        uniforms.uSun.value.copy(sun);
        // The planet's light comes from the sun's side but nearer the viewer, which shows more
        // than a crescent of its day side.
        uniforms.uLight.value.set(sun.x + 0.2, sun.y + 0.12, mix(0.35, -0.42)).normalize();
    };
    place(1.78);
    return {
        mesh,
        planet,
        update(frame) {
            uniforms.uTime.value = frame.time;
            uniforms.uStorms.value = frame.reducedMotion ? 0 : 1;
            place(frame.camera.aspect);
        },
        dispose() {
            bands.dispose();
            ring.dispose();
            geometry.dispose();
            material.dispose();
        },
    };
}
