import * as THREE from 'three';
import type { Blackout } from './blackout';

/** Tangent-plane height of the sun's centre over the horizon by day and once it has set, and its
 *  radius. */
const SUN_HEIGHT = 0.17;
const SUN_SET = -0.255;
const SUN_RADIUS = 0.3;

/**
 * Colours the sky, the sun and the ground of the neon frontier share, so the terrain dissolves
 * into the very colour the baked sky has behind it. Needs nothing else.
 */
export const NEON_LIGHT_GLSL = /* glsl */ `
/** The air right on the horizon: warm towards the sun, violet away from it. */
vec3 hazeColor(vec3 dir) {
    float a = max(-dir.z / max(length(dir.xz), 1e-4), 0.);
    vec3 far = vec3(.022, .010, .090);
    vec3 side = vec3(.135, .018, .190);
    vec3 warm = vec3(.180, .024, .130);
    vec3 c = mix(far, side, smoothstep(0., .9, a));
    return mix(c, warm, pow(a, 30.) * .9);
}
vec3 duskGradient(vec3 dir) {
    float h = max(dir.y, 0.);
    vec3 zenith = vec3(.0035, .0035, .020);
    vec3 high = vec3(.012, .010, .070);
    vec3 mid = vec3(.040, .010, .110);
    vec3 c = mix(mid, high, smoothstep(.10, .42, h));
    c = mix(c, zenith, smoothstep(.35, .95, h));
    return mix(hazeColor(dir), c, smoothstep(-.01, .20, h));
}
/** Where a direction lies on the sun's disc, in radii; 'set' 1 leaves a sliver over the horizon. */
vec2 onSun(vec3 dir, float set) {
    return (vec2(dir.x, dir.y) / -dir.z - vec2(0., mix(${SUN_HEIGHT}, ${SUN_SET}, set))) / ${SUN_RADIUS};
}
/** The striped sun as rgb and coverage. 'soft' widens its edges, for a rough reflection. */
vec4 stripedSun(vec3 dir, float soft, float drift, float set) {
    if (dir.z > -.05) return vec4(0.);
    vec2 p = onSun(dir, set);
    float r = length(p);
    float disc = 1. - smoothstep(1. - soft, 1. + soft * .5, r);
    if (disc <= 0.) return vec4(0.);
    float y = p.y;
    float down = clamp((.34 - y) / 1.34, 0., 1.);
    float bands = down * 7.5 - drift;
    float gap = mix(.10, .62, down) * step(.001, down);
    float f = abs(fract(bands) - .5) * 2.;
    float edge = soft * 7.;
    float cut = smoothstep(1. - gap - edge, 1. - gap + edge, f) * smoothstep(0., .03, down);
    vec3 c = mix(vec3(.95, .016, .270), vec3(1.05, .105, .110), smoothstep(-.70, -.15, y));
    c = mix(c, vec3(1.08, .33, .055), smoothstep(-.25, .30, y));
    c = mix(c, vec3(1.12, .64, .150), smoothstep(.15, .95, y));
    float rim = smoothstep(.78, 1., r);
    c *= .80 + .55 * rim * rim * smoothstep(-.4, .6, y);
    // Low in the air only its red gets through.
    c = mix(c, vec3(1., .085, .03) * dot(c, vec3(.5, .4, .1)), set * .9);
    return vec4(c, disc * (1. - cut));
}
`;

/**
 * The valley's power grid as it fails. Needs `uTime`; the uniforms come from a `Blackout`:
 * `uLight` for ordinary light, `uSet` for the event, `uUnrest` for the stutter.
 */
export const NEON_POWER_GLSL = /* glsl */ `
uniform float uLight, uSet, uUnrest;
/**
 * Share of its power a block has left. 'seed' tells blocks apart and 'near' runs from 0 on the
 * horizon to 1 at the ship: the failure rolls in from far away and goes back the way it came.
 */
float power(float seed, float near) {
    float at = clamp(near, 0., 1.) * .58 + seed * .27;
    float left = 1. - smoothstep(at, at + .15, uSet);
    float stutter = step(.45, fract(sin(floor(uTime * 22.) * 12.9898 + seed * 78.233) * 43758.5453));
    return left * mix(1., stutter, uUnrest * step(left, .999));
}
`;

/** The uniforms `NEON_POWER_GLSL` reads. */
export function neonPower(blackout: Blackout) {
    return { uLight: blackout.light, uSet: blackout.event, uUnrest: blackout.unrest };
}

/** The part of the sky that never moves: dusk, glow, nebula, stars. */
export const NEON_SKY_GLSL = /* glsl */ `
${NEON_LIGHT_GLSL}
vec3 sky(vec3 dir) {
    vec3 col = duskGradient(dir);
    float up = smoothstep(.02, .5, dir.y);
    vec2 s = dir.z < -.05 ? vec2(dir.x, dir.y) / -dir.z - vec2(0., ${SUN_HEIGHT}) : vec2(9.);
    float d = max(length(s) - ${SUN_RADIUS}, 0.);
    float inside = 1. - smoothstep(${SUN_RADIUS} - .015, ${SUN_RADIUS}, length(s));
    float ahead = smoothstep(.05, .4, -dir.z) * (1. - inside * .8);
    col += (vec3(.60, .070, .17) * exp(-d * 9.) * .50 + vec3(.115, .012, .15) * exp(-d * 3.2)) * ahead;
    // Behind the disc the air is dark, so its cut-away bands read as gaps.
    col *= mix(1., .75, inside * smoothstep(.0, .10, dir.y));

    vec3 q = dir * vec3(2.2, 3.4, 2.2) + vec3(4., 1., 7.);
    vec3 warp = vec3(fbm3(q + 11.), fbm3(q + 23.), fbm3(q + 37.)) - .45;
    float neb = fbm(q * 1.15 + warp * 2.1);
    float fil = ridged(q * 1.7 + warp * 2.6);
    float mask = smoothstep(.34, .72, neb) * up;
    vec3 nebCol = mix(vec3(.10, .02, .22), vec3(.015, .085, .26), smoothstep(-.5, .6, dir.x + warp.x));
    col += nebCol * mask * (.35 + 1.5 * fil * fil);
    col += vec3(.50, .07, .36) * pow(max(fil - .48, 0.) * 2.6, 2.) * mask;

    float streak = fbm(vec3(dir.x * 3.2 / max(.2, length(dir.xz)), dir.y * 34., dir.z * 3.2) + warp * .6);
    float layer = smoothstep(.025, .07, dir.y) * smoothstep(.30, .10, dir.y);
    float cloud = smoothstep(.44, .66, streak) * layer;
    col = mix(col, hazeColor(dir) * .62 + vec3(.55, .10, .16) * exp(-d * 5.) * ahead * .5, cloud * .62);

    float dim = smoothstep(.10, .42, dir.y) * (1. - mask * .55);
    col += starField(dir, 90., .12) * dim * 1.1;
    col += starField(dir.zxy, 170., .22) * dim * .8;
    return col;
}
`;

const FULL_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.);
    vDir = world.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * world;
    gl_Position.z = gl_Position.w * .999999;
}`;

export interface NeonSkyShow {
    group: THREE.Group;
    update(camera: THREE.Camera, time: number): void;
    dispose(): void;
}

/** The striped sun, the ringed planet with its moon, and the aurora: crisp, and alive. `bar`
 *  swells the sun's corona. */
export function createNeonSkyShow(
    low: boolean,
    blackout: Blackout,
    bar: { value: number }
): NeonSkyShow {
    const group = new THREE.Group();
    const time = { value: 0 };
    const power = neonPower(blackout);
    const common = { transparent: true, depthWrite: false, toneMapped: false } as const;

    const quad = (width: number, height: number, x: number, y: number) => {
        const g = new THREE.PlaneGeometry(width, height);
        g.translate(x, y, -1);
        g.scale(1000, 1000, 1000);
        return g;
    };

    const sun = new THREE.Mesh(
        quad(1.5, 1.2, 0, 0.42),
        new THREE.ShaderMaterial({
            ...common,
            uniforms: { ...power, uTime: time, uBar: bar },
            vertexShader: FULL_VERTEX,
            fragmentShader: /* glsl */ `
                uniform float uTime, uBar, uLight, uSet;
                varying vec3 vDir;
                ${NEON_LIGHT_GLSL}
                float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
                float n2(vec2 x) {
                    vec2 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
                    return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y);
                }
                void main() {
                    vec3 dir = normalize(vDir);
                    vec2 p = onSun(dir, uSet);
                    float r = length(p);
                    float soft = max(fwidth(r) * 1.2, .002);
                    vec4 s = stripedSun(dir, soft, uTime * .035, uSet);
                    // It dims towards the ground, where the fighting is.
                    float sink = smoothstep(-.02, .20, dir.y);
                    vec3 col = s.rgb * mix(.36, 1., max(sink, uSet));
                    // Thin bars of cloud drift across the disc.
                    float bar = n2(vec2(p.x * 1.3 + uTime * .012, p.y * 15.)) * .62 + n2(vec2(p.x * 4. - uTime * .02, p.y * 31.)) * .38;
                    bar = smoothstep(.60, .76, bar) * smoothstep(.55, .1, p.y) * smoothstep(-.9, -.4, p.y);
                    col = mix(col, vec3(.20, .018, .13), bar * .7);
                    float ring = exp(-abs(r - 1.) * 34.) * smoothstep(-.6, .7, p.y);
                    float halo = exp(-max(r - 1., 0.) * 5.) * step(1., r + .02);
                    col = col * s.a + mix(vec3(1.6, .50, .30), vec3(1.5, .16, .04), uSet) * ring * (.62 + .45 * uBar);
                    col += mix(vec3(.36, .035, .10), vec3(.42, .035, .03), uSet) * halo * (.42 + .40 * uBar);
                    col *= mix(uLight, .62, uSet);
                    // The baked sky is dark where the sun hangs by day; once it is gone the glow
                    // closes over the place.
                    float day = length(onSun(dir, 0.));
                    col += vec3(.36, .043, .20) * (1. - smoothstep(.95, 1., day)) * smoothstep(.05, .5, uSet) * uLight * (1. - s.a)
                        * smoothstep(-.02, .10, dir.y);
                    // What is left of the day lies along the horizon, behind the dark towers.
                    vec2 low = vec2(dir.x, max(dir.y, 0.)) / -dir.z;
                    float edge = smoothstep(.75, .35, abs(low.x));
                    col += (vec3(.62, .050, .016) * exp(-low.y * 26.) + vec3(.16, .012, .030) * exp(-low.y * 8.)) * exp(-low.x * low.x * 5.) * edge
                        * uSet * (.72 + .5 * uBar);
                    gl_FragColor = vec4(max(col, 0.), clamp(s.a, 0., 1.));
                }`,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        })
    );
    sun.renderOrder = -90;

    const planet = new THREE.Mesh(
        quad(1.2, 0.8, 0.62, 0.4),
        new THREE.ShaderMaterial({
            ...common,
            uniforms: power,
            vertexShader: FULL_VERTEX,
            fragmentShader: /* glsl */ `
                uniform float uLight, uSet;
                varying vec3 vDir;
                ${NEON_LIGHT_GLSL}
                float h1(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
                float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.), f * f * (3. - 2. * f)); }
                vec4 ball(vec2 p, float radius, float bands, vec3 air) {
                    float r = length(p) / radius;
                    float px = fwidth(r) * 1.2;
                    float a = 1. - smoothstep(1. - px, 1. + px, r);
                    vec3 n = vec3(p / radius, sqrt(max(1. - r * r, 0.)));
                    float light = max(dot(n, normalize(vec3(.72, -.50, -.22))), 0.);
                    float lat = n.y * .94 + n.x * .34;
                    float band = n1(lat * bands + 3.) * .6 + n1(lat * bands * 3.1) * .4;
                    vec3 c = mix(vec3(.60, .10, .26), vec3(1., .46, .30), band);
                    vec3 col = c * c * pow(light, .8) * 2.1 + air * (1. + .5 * band);
                    col += vec3(.95, .25, .42) * pow(max(1. - n.z, 0.), 4.) * smoothstep(-.35, .6, dot(n.xy, vec2(.82, -.57))) * .75;
                    return vec4(col, a);
                }
                void main() {
                    vec3 dir = normalize(vDir);
                    vec2 s = vec2(-dir.x, dir.y) / -dir.z;
                    vec2 p = s - vec2(-.71, .375);
                    vec3 air = duskGradient(dir) + vec3(.006, .005, .030);
                    vec4 body = ball(p, .150, 8., air);
                    float ca = cos(.36), sa = sin(.36);
                    vec2 e = mat2(ca, sa, -sa, ca) * p; e.y /= .20;
                    float rr = length(e) / .150;
                    float px = max(fwidth(rr), 1e-4);
                    float rings = smoothstep(1.32, 1.36 + px, rr) * (1. - smoothstep(2.18, 2.22 + px, rr));
                    float groove = mix(n1(rr * 46.) * .55 + n1(rr * 17.) * .45, .5, smoothstep(.02, .06, px));
                    rings *= (.22 + .78 * groove) * (1. - .85 * smoothstep(.02, .0, abs(rr - 1.86)));
                    float front = step(e.y, 0.);
                    // The planet's own shadow lies across the far side of its rings.
                    float shadow = (1. - smoothstep(.135, .155, abs(dot(p, vec2(.571, .821))))) * smoothstep(.04, -.06, dot(p, vec2(.821, -.571))) * (1. - front);
                    vec3 dust = mix(vec3(.80, .24, .42), vec3(1., .62, .50), groove);
                    vec4 ring = vec4(mix(dust * .72, air, shadow * .9), rings * .7);
                    vec4 c = vec4(0.);
                    c = mix(c, vec4(ring.rgb, 1.), ring.a * (1. - front));
                    c = mix(c, vec4(body.rgb, 1.), body.a);
                    c = mix(c, vec4(ring.rgb, 1.), ring.a * front);
                    vec4 moon = ball(s - vec2(-.36, .505), .017, 2., air);
                    c = mix(c, vec4(moon.rgb, 1.), moon.a);
                    gl_FragColor = vec4(max(c.rgb, 0.) * .9 * uLight * mix(1., 1.35, uSet), clamp(c.a, 0., 1.));
                }`,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        })
    );
    planet.renderOrder = -89;

    const curtain = new THREE.PlaneGeometry(1, 1, low ? 48 : 110, 1);
    const auroraMaterial = new THREE.ShaderMaterial({
        ...common,
        uniforms: { ...power, uTime: time },
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            attribute vec4 ribbon;
            uniform float uTime;
            varying vec2 vUv;
            varying float vSeed;
            void main() {
                vUv = uv; vSeed = ribbon.w;
                float t = uTime * .05 + ribbon.w;
                float az = mix(ribbon.x, ribbon.y, uv.x);
                float wave = sin(az * 4.1 + t) * .5 + sin(az * 9.3 - t * 1.4) * .22 + sin(az * 19. + t * 2.1) * .08;
                float el = ribbon.z + wave * .075 + uv.y * (.20 + .08 * sin(az * 6. + t));
                float bend = az + uv.y * wave * .10;
                vec3 dir = vec3(sin(bend) * cos(el), sin(el), -cos(bend) * cos(el));
                gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * dir * 1000., 1.);
                gl_Position.z = gl_Position.w * .999999;
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime, uLight;
            varying vec2 vUv;
            varying float vSeed;
            float h1(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
            float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.), f * f * (3. - 2. * f)); }
            void main() {
                float x = vUv.x * 60. + vSeed * 40.;
                float rays = n1(x + uTime * .35) * .5 + n1(x * 2.7 - uTime * .5) * .3 + n1(x * .31 + uTime * .1) * .6;
                float y = vUv.y;
                float body = smoothstep(0., .10, y) * pow(max(1. - y, 0.), 2.2);
                float ends = smoothstep(0., .22, vUv.x) * smoothstep(1., .78, vUv.x);
                vec3 c = mix(vec3(.03, .60, .62), vec3(.42, .06, .72), smoothstep(.02, .62, y));
                gl_FragColor = vec4(max(c * body * ends * rays * rays * .42 * uLight, 0.), 1.);
            }`,
    });
    const ribbons = new THREE.InstancedBufferGeometry();
    ribbons.index = curtain.index;
    ribbons.setAttribute('position', curtain.attributes.position);
    ribbons.setAttribute('uv', curtain.attributes.uv);
    const ribbon = new Float32Array([-1.15, 0.05, 0.3, 1.7, -0.3, 1.3, 0.44, 4.1]);
    ribbons.setAttribute('ribbon', new THREE.InstancedBufferAttribute(ribbon, 4));
    ribbons.instanceCount = 2;
    const aurora = new THREE.Mesh(ribbons, auroraMaterial);
    aurora.renderOrder = -95;

    const meshes = [aurora, sun, planet];
    for (const mesh of meshes) {
        mesh.frustumCulled = false;
        group.add(mesh);
    }
    return {
        group,
        update(camera, now) {
            sun.position.copy(camera.position);
            planet.position.copy(camera.position);
            time.value = now;
        },
        dispose() {
            curtain.dispose();
            for (const mesh of meshes) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
        },
    };
}
