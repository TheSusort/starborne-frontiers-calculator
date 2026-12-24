import * as THREE from 'three';
import type { Environment, EnvironmentFactory, Frame, StageContext } from '../contracts';
import { NOISE_GLSL } from '../glsl';
import { bakeSky } from '../skyBake';
import { bakeTile } from './bakeTile';
import { createBeatWaves } from './beatWaves';
import { createBlackout } from './blackout';

/**
 * Lengths of the black hole are in Schwarzschild radii. The observer hangs `OBSERVER` of them
 * away, which sets how large the hole looks: its shadow spans about ±7 degrees.
 */
const OBSERVER = 21;
const CRITICAL_IMPACT = 1.5 * Math.sqrt(3);
const DISC_INNER = 2.35;
const DISC_OUTER = 11.5;
/** Half the lens quad's extent as the tangent of an angle; the bending fades out at its rim. */
const LENS_EXTENT = 0.92;
const LENS_DISTANCE = 1000;
const PATH_ANGLE = 3 * Math.PI;
const PATH_WIDTH = 1024;
const PATH_HEIGHT = 512;
/** Fronts of heat that can run out through the disc at once. */
const FRONTS = 4;
/** How long the hole takes to swallow the disc. */
const SWALLOW_SECONDS = 1.8;

/** `normalize` that has a value, zero, for a vector without a direction. */
const UNIT_GLSL = /* glsl */ `
vec3 unit(vec3 v) { return v / max(length(v), 1e-6); }`;

const SKY_GLSL = /* glsl */ `
vec3 sky(vec3 d) {
    // The galactic plane runs behind the hole, tilted, so that its light wraps the shadow.
    vec3 pole = normalize(vec3(.42, .86, -.30));
    float h = dot(d, pole);
    vec3 q = d * 1.9 + vec3(3.1, .4, 1.7);
    vec3 warp = vec3(fbm3(q * 1.3), fbm3(q * 1.3 + 9.2), fbm3(q * 1.3 + 17.9)) - .45;
    float cloud = fbm(q * 1.4 + warp * 2.1);
    float veil = fbm(q * 3.3 - warp * 1.7 + 5.);
    float lanes = ridged(q * 1.7 + warp * 1.3 + 11.);
    float band = exp(-h * h * 10.);
    float wide = exp(-h * h * 1.8);
    float gas = smoothstep(.28, .85, cloud) * (.30 + wide);
    float far = fbm(q * .9 + 31.), mist = fbm(q * 1.3 + warp + 57.);
    vec3 col = vec3(.0085, .0072, .0205) + vec3(.010, .007, .022) * wide;
    col += vec3(.070, .046, .150) * gas * .95;
    col += vec3(.26, .085, .27) * gas * gas * smoothstep(.36, .75, veil) * 1.0;
    col += vec3(.016, .055, .085) * smoothstep(.38, .8, far) * .7;
    col += vec3(.15, .055, .15) * smoothstep(.38, .85, mist) * smoothstep(-.5, .6, d.x) * .8;
    col += vec3(.52, .28, .34) * band * pow(smoothstep(.32, .85, veil), 1.5) * .55;
    float dark = smoothstep(.40, .74, lanes) * (.4 + .6 * band);
    col *= 1. - .72 * dark;
    // Below the horizon it stays dim, where ships and shots are seen against it.
    col *= mix(.42, 1., smoothstep(-.32, .3, d.y));
    vec3 stars = starField(d, 150., .04) * 1.0 + starField(d, 90., .02) * 1.8;
    stars += starField(d, 260., .07 + .22 * band) * .5;
    stars += starField(d, 34., .005) * vec3(1.5, 1.6, 2.6);
    col += stars * (1. - .7 * dark);
    // Behind the camera, which only ever looks ahead: the panels of light hulls gleam with.
    col += vec3(1.0, .56, .26) * 9. * smoothstep(.80, .95, dot(d, normalize(vec3(.75, .55, .62))));
    col += vec3(.42, .20, 1.0) * 6. * smoothstep(.72, .95, dot(d, normalize(vec3(-.8, .12, .62))));
    col += vec3(.25, .22, .6) * 1.1 * smoothstep(.2, .9, d.y) * smoothstep(-.1, .5, d.z);
    return col;
}`;

/** Periodic in x (the disc's azimuth); y runs from its inner edge to its outer one. */
const DISC_TILE_GLSL = /* glsl */ `
vec4 tile(vec2 uv) {
    float a = uv.x * 6.2831853;
    float r = uv.y;
    float s = a + r * 5.;
    vec2 c = vec2(cos(s), sin(s));
    float bend = fbm3(vec3(c * 1.7, r * 5.)) - .45;
    float fil = fbm(vec3(c * 2.6, r * 46. + bend * 9.));
    float fine = fbm(vec3(c * 6.5, r * 130. + bend * 22.));
    float cloud = fbm(vec3(vec2(cos(a + r * 2.), sin(a + r * 2.)) * 3.2, r * 9. + bend * 3.));
    float lane = ridged(vec3(c * 1.4, r * 17. + bend * 5.));
    return vec4(smoothstep(.22, .78, fil), smoothstep(.2, .8, fine), smoothstep(.25, .78, cloud), lane);
}`;

/** A tile of streaks along y: x across the stream, y along it. */
const STREAM_TILE_GLSL = /* glsl */ `
vec4 tile(vec2 uv) {
    vec2 a = uv * 6.2831853;
    vec2 across = vec2(cos(a.x), sin(a.x));
    vec2 along = vec2(cos(a.y), sin(a.y));
    float w = fbm3(vec3(across * 2.4, (along.x + along.y) * .9 + 4.)) - .45;
    float streak = fbm(vec3(across * 6. + w * 2. + along * .55, along.x * .4));
    float fine = fbm(vec3(across * 17. + w * 3. + vec2(along.y, 0.), along.x));
    float knots = fbm(vec3(across * 2.2 + w + along * 2.4, along.y * 2.));
    return vec4(smoothstep(.25, .75, streak), smoothstep(.3, .75, fine), smoothstep(.35, .75, knots), w + .5);
}`;

interface PathTables {
    /** Inverse radius along the light path: x by impact parameter (`impactToX`), y by the angle
     *  swept around the hole, up to `PATH_ANGLE`. */
    path: THREE.DataTexture;
    /** One row: how far a ray that gets away has been turned, in radians. */
    bend: THREE.DataTexture;
}

/** The greatest impact parameter in the tables, that of a ray at the lens quad's corner. */
const MAX_IMPACT = OBSERVER;

/**
 * Integrates light paths around a Schwarzschild black hole (u'' = 1.5 u^2 - u, u = 1/r) for
 * every impact parameter the quad can see. The field is spherically symmetric, so this one
 * table holds the way of every ray, and a pixel reads its crossings of the disc from it.
 */
function tracePaths(): PathTables {
    const path = new Uint16Array(PATH_WIDTH * PATH_HEIGHT);
    const bend = new Uint16Array(PATH_WIDTH);
    const half = THREE.DataUtils.toHalfFloat;
    const u0 = 1 / OBSERVER;
    const SUB = 4;
    const h = PATH_ANGLE / (PATH_HEIGHT - 1) / SUB;
    for (let i = 0; i < PATH_WIDTH; i++) {
        const x = (i / (PATH_WIDTH - 1)) * 2 - 1;
        const range = x < 0 ? CRITICAL_IMPACT : MAX_IMPACT - CRITICAL_IMPACT;
        const b = Math.max(0.02, CRITICAL_IMPACT + x * x * x * range);
        let u = u0;
        let v = Math.sqrt(Math.max(0, 1 / (b * b) - u0 * u0 * (1 - u0)));
        let end = -1;
        for (let j = 0; j < PATH_HEIGHT; j++) {
            path[j * PATH_WIDTH + i] = half(Math.min(1.2, Math.max(-0.3, u)));
            for (let k = 0; k < SUB; k++) {
                if (u > 1.2 || u < -0.3) break;
                const a1 = 1.5 * u * u - u;
                const u2 = u + (h / 2) * v;
                const v2 = v + (h / 2) * a1;
                const a2 = 1.5 * u2 * u2 - u2;
                const u3 = u + (h / 2) * v2;
                const v3 = v + (h / 2) * a2;
                const a3 = 1.5 * u3 * u3 - u3;
                const u4 = u + h * v3;
                const v4 = v + h * a3;
                const a4 = 1.5 * u4 * u4 - u4;
                const next = u + (h / 6) * (v + 2 * v2 + 2 * v3 + v4);
                v += (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
                if (next < 0 && u >= 0 && end < 0) {
                    end = (j * SUB + k + u / (u - next)) * h;
                }
                u = next;
            }
        }
        const sinView = Math.min(1, (b / OBSERVER) * Math.sqrt(1 - 1 / OBSERVER));
        bend[i] = half(end < 0 ? PATH_ANGLE : end - (Math.PI - Math.asin(sinView)));
    }
    const table = (data: Uint16Array<ArrayBuffer>, height: number) => {
        const t = new THREE.DataTexture(
            data,
            PATH_WIDTH,
            height,
            THREE.RedFormat,
            THREE.HalfFloatType
        );
        t.minFilter = THREE.LinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.needsUpdate = true;
        return t;
    };
    return { path: table(path, PATH_HEIGHT), bend: table(bend, 1) };
}

const LENS_VERTEX = /* glsl */ `
uniform vec3 uRight, uUp, uToHole;
varying vec3 vRay;
varying vec2 vPos;
void main() {
    vPos = position.xy * ${LENS_EXTENT.toFixed(3)};
    vRay = uToHole + uRight * vPos.x + uUp * vPos.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + vRay * ${LENS_DISTANCE.toFixed(1)}, 1.);
    gl_Position.z = gl_Position.w * .999999;
}`;

const LENS_FRAGMENT = /* glsl */ `
uniform samplerCube uSky;
uniform sampler2D uPath, uBend, uDisc;
uniform vec3 uToHole, uNormal, uAxisA, uAxisB, uAccent;
uniform float uTime, uSkySize, uLight, uEvent, uBar;
uniform vec2 uFronts[${FRONTS}];
varying vec3 vRay;
varying vec2 vPos;

const float D = ${OBSERVER.toFixed(1)};
const float BC = ${CRITICAL_IMPACT.toFixed(6)};
const float BMAX = ${MAX_IMPACT.toFixed(4)};
const float R_IN = ${DISC_INNER.toFixed(3)};
const float R_OUT = ${DISC_OUTER.toFixed(3)};
const float PI = 3.14159265;

float impactToX(float b) {
    float s = b - BC;
    float k = pow(abs(s) / (s < 0. ? BC : BMAX - BC), 1. / 3.);
    return .5 + .5 * sign(s) * k * ${((PATH_WIDTH - 1) / PATH_WIDTH).toFixed(6)};
}

vec3 heat(float t) {
    vec3 c = mix(vec3(.16, .018, .10), vec3(.95, .15, .025), smoothstep(.0, .36, t));
    c = mix(c, vec3(1.25, .50, .11), smoothstep(.28, .68, t));
    c = mix(c, vec3(1.25, .88, .50), smoothstep(.62, 1.05, t));
    return mix(c, vec3(.50, .82, 1.60), smoothstep(.95, 1.5, t));
}

/**
 * Radiance and opacity of the disc at radius r and azimuth a, for light shifted by g. While the
 * hole swallows it, uEvent draws all of it in towards the inner edge.
 */
vec4 disc(float r, float a, vec4 grad, float g) {
    float ring = (r - R_IN) / (R_OUT - R_IN);
    float gone = uEvent * uEvent * (3. - 2. * uEvent);
    float left = max(1. - gone, .02);
    // Where the matter now at this radius circled before it began to fall.
    float v = ring / left;
    if (v > 1.) return vec4(0.);
    grad.yw /= left;
    float spin = .62 * pow(R_IN / r, 1.5);
    a -= gone * gone * 26. * spin;
    // Two copies of the pattern wind up in turn, each fading out before its shear shows.
    const float T = 16.;
    float p1 = fract(uTime / T), p2 = fract(uTime / T + .5);
    float w = abs(p1 * 2. - 1.);
    vec2 uv = vec2(a / (2. * PI), v);
    float k = T / (2. * PI);
    vec4 n1 = textureGrad(uDisc, uv - vec2(spin * (p1 - .5) * k, 0.), grad.xy, grad.zw);
    #ifdef RICH
    vec4 n2 = textureGrad(uDisc, uv - vec2(spin * (p2 - .5) * k + .37, 0.), grad.xy, grad.zw);
    vec4 n = mix(n1, n2, w);
    #else
    vec4 n = n1;
    n.rgb = mix(n.rgb, vec3(.5), w * w * w);
    #endif
    float inner = smoothstep(0., .035 + length(grad.yw), v);
    float outer = 1. - smoothstep(.30, 1., v + (n.b - .5) * .38);
    float body = n.r * (.45 + .85 * n.g) * mix(1., n.b * 1.6, smoothstep(.05, .7, v));
    float gaps = mix(1., .30, smoothstep(.45, .95, n.a) * smoothstep(.02, .25, v));
    float fall = pow(R_IN / r, 1.55);
    float dens = inner * outer * gaps * (.03 + 1.3 * pow(body, 1.35));
    float beam = pow(g, 1.9);
    float temp = (.20 + 1.15 * pow(fall, .62)) * mix(1., g, 1.15) * (.72 + .5 * n.r);
    vec3 col = heat(temp) * dens * fall * beam * 2.3;
    float lip = (r - R_IN - .12) * 5.5;
    col += vec3(1.3, .95, .62) * exp(-lip * lip) * inner * beam * .7;
    // Every beat sends a front of heat outwards through the matter.
    float front = 0.;
    for (int i = 0; i < ${FRONTS}; i++) {
        float d = (ring - uFronts[i].x) * mix(16., 9., ring);
        front += uFronts[i].y * exp(-d * d);
    }
    col += (col * 2.8 + heat(temp + .45) * (.05 + dens) * 1.1 * outer * inner) * front;
    // What falls in last of all burns brightest.
    float edge = (v - .86) * 7.;
    float falling = uEvent * (1. - uEvent) * 4.;
    col *= 1. + falling * .8;
    col += vec3(1.5, .52, .13) * exp(-edge * edge) * falling * (.35 + n.r) * beam * .8;
    float fade = 1. - smoothstep(.82, 1., uEvent);
    // Capped, or a front on the hot inner edge would throw a bloom over half the picture.
    col = min(col * mix(uLight, 1., falling * .8), 11.) * fade;
    return vec4(col, clamp(dens * 1.9, 0., .97) * outer * fade);
}

void main() {
    vec3 d = normalize(vRay);
    float cosView = dot(d, uToHole);
    vec3 side = d - uToHole * cosView;
    float sinView = length(side);
    vec3 e1 = -uToHole;
    vec3 e2 = side / max(sinView, 1e-5);
    // The hole grows on what it swallows.
    float b = D * sinView / (${Math.sqrt(1 - 1 / OBSERVER).toFixed(6)} * (1. + .16 * uEvent));
    float x = impactToX(min(b, BMAX));
    float rim = max(abs(vPos.x), abs(vPos.y)) / ${LENS_EXTENT.toFixed(3)};
    float window = 1. - smoothstep(.55, .985, max(rim, length(vPos) / ${LENS_EXTENT.toFixed(3)}));
    float bend = texture2D(uBend, vec2(x, .5)).r * window;
    // Sky: turned by the bend within the ray's plane, sharp where it is not squeezed.
    vec3 away = e2 * cosView - uToHole * sinView;
    vec3 exitDir = d * cos(bend) - away * sin(bend);
    float px = max(length(dFdx(exitDir)), length(dFdy(exitDir)));
    float lod = clamp(log2(max(px * uSkySize * .5, 1e-4)), 0., 6.);
    float aa = max(fwidth(b), 1e-4);
    float open = smoothstep(-aa, aa, b - BC - .008);
    // Light from behind the camera, wrapped round the hole, would outshine the thread of its ring.
    vec3 behind = min(textureLod(uSky, exitDir, lod).rgb, vec3(mix(12., .16, uEvent)));
    vec3 col = behind * open * uLight;
    // The clouds nearest the starving hole take its colour.
    col += vec3(1., .060, .055) * dot(behind, vec3(.4, .5, .2)) * open * window * uEvent * .42;

    float tilt = dot(uNormal, e1);
    float phi = atan(-tilt, dot(uNormal, e2));
    if (phi < 0.) phi += PI;
    float spinSide = -dot(cross(e1, e2), uNormal);
    vec3 glow = vec3(0.);
    float through = 1.;
    for (int k = 0; k < CROSSINGS; k++) {
        // Nothing of the disc is left, or no ray this far out meets it.
        if (uEvent >= 1. || b > ${(DISC_OUTER * 1.25).toFixed(2)}) break;
        float at = phi + float(k) * PI;
        float u = texture2D(uPath, vec2(x, at / ${PATH_ANGLE.toFixed(6)})).r;
        vec3 p = e1 * cos(at) + e2 * sin(at);
        float r = 1. / max(u, .02);
        float a = atan(dot(p, uAxisB), dot(p, uAxisA));
        // The azimuth jumps where it wraps, so its derivatives come from a copy that wraps
        // on the other side there.
        float a2 = a < 0. ? a + 2. * PI : a;
        vec2 ga = vec2(dFdx(a), dFdy(a)), gb = vec2(dFdx(a2), dFdy(a2));
        ga = dot(ga, ga) < dot(gb, gb) ? ga : gb;
        vec2 gr = vec2(dFdx(r), dFdy(r)) / (R_OUT - R_IN);
        vec4 grad = vec4(ga.x / (2. * PI), gr.x, ga.y / (2. * PI), gr.y);
        if (u > 1. / R_OUT && u < 1. / R_IN) {
            float omega = sqrt(.5 * u * u * u);
            float g = sqrt(max(1. - 1.5 * u, .02)) / max(1. - omega * b * spinSide, .12);
            vec4 s = disc(r, a, grad, g * 1.12);
            glow += through * s.rgb * window;
            through *= 1. - s.a * window;
        }
    }
    col = col * through + glow;
    // The light that circles the hole before it gets away, gathered at the shadow's very edge.
    float wide = max(mix(.028, .015, uEvent), aa * 1.2);
    float q = (b - BC) / wide;
    float beamRing = pow(clamp(1. + spinSide * .62, .2, 2.), 2.2);
    // Starved, it cools to a thread the colour of blood that breathes with the music.
    vec3 gold = vec3(1.25, .92, .66) * 1.15 * uLight * (1. + .35 * uBar);
    vec3 blood = vec3(1.05, .030, .022) * (.62 + .12 * sin(uTime * 1.3) + .95 * uBar);
    vec3 thread = mix(gold, blood, uEvent) * mix(1., .55 + .45 / max(beamRing, .3), uEvent);
    col += thread * exp(-q * q) * beamRing * mix(.25, 1., through);
    // Scattered light hangs around the disc and never quite lets the sky go black beside it.
    float haze = exp(-max(b - BC, 0.) * .42) * open;
    float plane = exp(-abs(dot(side, uNormal)) * 13.) * exp(-sinView * 4.2) * open;
    vec3 veil = vec3(.62, .25, .20) * haze * .035 + mix(vec3(.75, .28, .14), uAccent, .35) * plane * .07;
    veil *= uLight * beamRing;
    // The dark hole stands against a stain of dying light.
    float stain = haze * haze * .16 + exp(-max(b - BC, 0.) * .20) * open * .030;
    veil = mix(veil, vec3(1., .045, .040) * stain * (1. + .7 * uBar), uEvent);
    col += veil * window * .8;
    gl_FragColor = vec4(max(col, 0.), 1.);
}`;

/** The torn matter's reach ahead, and behind the ship before it wraps to the front again. */
const REACH = 1000;
const BEHIND = 40;

/**
 * Where torn matter runs: `s` is the distance ahead of the ship, `lane` an angle around the
 * flight path. A lane keeps clear of the corridor ships fight in and winds up into the hole.
 */
const STREAM_GLSL = /* glsl */ `
uniform vec3 uHole;
${UNIT_GLSL}
vec3 streamAt(float s, float lane, float width) {
    float k = clamp(s / ${REACH.toFixed(1)}, 0., 1.);
    // Lanes on the left climb clockwise and those on the right the other way, so both reach
    // the disc by its tips and neither crosses the field ahead.
    float a = lane + (cos(lane) < 0. ? -1.55 : .42) * k * (.55 + .45 * k);
    vec2 axis = uHole.xy * pow(k, 1.5);
    float r = width * mix(1., 7.6, pow(k, .8));
    return vec3(axis + vec2(cos(a), sin(a) * .82) * r, -s);
}`;

const RIVER_VERTEX = /* glsl */ `
${STREAM_GLSL}
uniform vec4 uLane;
varying vec2 vAt;
varying float vS;
void main() {
    vS = mix(-${BEHIND.toFixed(1)}, ${REACH.toFixed(1)}, position.y * position.y);
    float lane = uLane.x + position.x * uLane.y * mix(1., .32, position.y);
    float lift = 1. + .07 * sin(position.x * 3.1 + vS * .011) * (1. - position.y);
    vAt = position.xy;
    gl_Position = projectionMatrix * viewMatrix * vec4(streamAt(vS, lane, uLane.z * lift), 1.);
}`;

const RIVER_FRAGMENT = /* glsl */ `
uniform sampler2D uTile;
uniform vec4 uLane;
uniform vec3 uAccent;
uniform float uDistance, uTime, uLight, uEvent;
uniform vec2 uFronts[${FRONTS}];
varying vec2 vAt;
varying float vS;
void main() {
    float x = vAt.x * uLane.w;
    float run = vS + uDistance;
    vec4 a = texture2D(uTile, vec2(x * .5 + uLane.x, run / 420.));
    vec4 b = texture2D(uTile, vec2(x * 1.1 + a.a * .25 + uTime * .006, run / 233.));
    float edge = 1. - smoothstep(.35, 1., abs(vAt.x) + (a.b - .5) * .55);
    vec4 c = texture2D(uTile, vec2(x * .23 - a.a * .3, run / 640.));
    float gas = smoothstep(.15, 1., c.b * .6 + a.r * .5) * (.4 + .6 * b.r);
    float fil = b.r * b.r * (.3 + .9 * b.g) * mix(.15, 1., a.b);
    float near = smoothstep(-20., 45., vS);
    float end = 1. - smoothstep(.62, .97, vS / ${REACH.toFixed(1)});
    float hot = smoothstep(60., 620., vS);
    vec3 body = mix(mix(vec3(.10, .12, .62), uAccent, .18), vec3(.85, .25, .08), hot);
    vec3 core = mix(vec3(.34, .36, 1.15), vec3(1.2, .66, .32), hot);
    vec3 col = body * (.55 * gas + .35 * fil) + core * fil * fil * .75;
    float fade = edge * near * end * mix(.70, .55, hot);
    // The disc's fronts of heat come down the stream towards the ship.
    float front = 0.;
    for (int i = 0; i < ${FRONTS}; i++) {
        float d = (vS - ${REACH.toFixed(1)} * (1. - .8 * uFronts[i].x)) / 70.;
        front += uFronts[i].y * exp(-d * d);
    }
    col *= 1. + front * 1.3;
    col += core * fil * front * .5;
    // Without the disc's light it is cold smoke with a little blood in it.
    vec3 cold = mix(vec3(.30, .030, .085), vec3(.85, .050, .030), hot) * (.42 * gas + .55 * fil);
    col = mix(col * uLight, cold * (.8 + 1.1 * front), uEvent);
    fade *= mix(1., .8, uEvent);
    gl_FragColor = vec4(max(col * fade, 0.), clamp(fade * (gas * .7 + fil * .3) * .6, 0., 1.));
}`;

const ROCK_VERTEX = /* glsl */ `
${STREAM_GLSL}
uniform float uDistance, uTime;
attribute vec4 aSeed;
attribute vec4 aSpin;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vHeat;
void main() {
    float s = mod(aSeed.x * ${REACH.toFixed(1)} - uDistance, ${REACH.toFixed(1)}) - ${BEHIND.toFixed(1)};
    vec3 c = streamAt(max(s, 0.), aSeed.y, aSeed.z);
    c.z = -s;
    vec3 q = streamAt(max(s, 0.) + 20., aSeed.y, aSeed.z);
    vec3 axis = unit(aSpin.xyz);
    float t = aSpin.w * 6.28 + uTime * (aSpin.w - .5) * 1.6;
    vec3 p = position * vec3(1., .72, .84);
    vLocal = p + aSpin.xyz * 9.;
    p = p * cos(t) + cross(axis, p) * sin(t) + axis * dot(axis, p) * (1. - cos(t));
    // Tides draw it out along its fall, the harder the nearer it is to the hole.
    vec3 fall = unit(q - vec3(c.xy, -max(s, 0.)));
    p += fall * dot(p, fall) * (.5 + 3.2 * smoothstep(100., 900., s));
    float grow = smoothstep(${(REACH - BEHIND).toFixed(1)}, 820., s);
    vec3 w = c + p * aSeed.w * grow;
    vWorld = w;
    vHeat = smoothstep(120., 850., s);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;

const ROCK_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
${UNIT_GLSL}
uniform vec3 uHole;
uniform float uLight, uEvent, uBar;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vHeat;
void main() {
    vec3 n = unit(cross(dFdx(vWorld), dFdy(vWorld)));
    float grain = vnoise(vLocal * 5.);
    n = unit(n + (vec3(grain, vnoise(vLocal * 5. + 7.), vnoise(vLocal * 5. + 13.)) - .5) * .9);
    vec3 l = unit(uHole - vWorld);
    // The hole's glow wraps in from ahead; what faces the camera has only the fill lights.
    float lit = max(dot(n, l) + .22, 0.) / 1.22;
    vec3 ahead = mix(vec3(2.6, 1.25, .55) * uLight, vec3(.85, .035, .030) * (1. + .8 * uBar), uEvent);
    vec3 light = ahead * lit * lit;
    vec3 fill = vec3(1.0, .72, .50) * max(dot(n, vec3(.55, .72, .42)), 0.) * .85;
    fill += vec3(.42, .26, 1.0) * max(dot(n, vec3(-.80, .10, .58)), 0.) * .55;
    light += (fill + vec3(.10, .08, .16)) * uLight;
    float coarse = vnoise(vLocal * 1.7 + 3.);
    vec3 col = vec3(.22, .185, .185) * mix(.35, 1.1, grain) * mix(.55, 1.1, coarse) * light;
    // Their molten veins outlast the light, dull red.
    vec3 vein = mix(vec3(1.2, .32, .06) * uLight, vec3(.42, .030, .012), uEvent);
    col += vein * smoothstep(.60, .78, coarse) * grain * (.10 + 1.1 * vHeat);
    float d = length(cameraPosition - vWorld);
    float haze = 1. - exp(-d * d * 2.2e-6);
    vec3 air = mix(vec3(.020, .010, .045), vec3(.12, .050, .050) * (1. - .8 * uEvent), vHeat);
    col = mix(col, air * uLight, haze);
    gl_FragColor = vec4(max(col, 0.), 1.);
}`;

/** Glowing grit in the streams: a sprite drawn out along the lane it falls in. */
const EMBER_VERTEX = /* glsl */ `
${STREAM_GLSL}
uniform float uDistance, uSpeed;
attribute vec4 aSeed;
varying vec2 vAt;
varying float vHeat;
varying float vGlow;
void main() {
    float s = mod(aSeed.x * 900. - uDistance, 900.);
    vec3 c = streamAt(s, aSeed.y, aSeed.z);
    vec3 fall = streamAt(s + 12., aSeed.y, aSeed.z) - c;
    vec3 to = c - cameraPosition;
    float d = length(to);
    vec3 side = unit(cross(fall, to));
    float size = (.03 + .11 * aSeed.w * aSeed.w) * (1. + d * .013);
    float len = size * (1.5 + 5. * smoothstep(150., 900., s)) + uSpeed * .03;
    vec3 w = c + side * position.x * size + unit(fall) * position.y * len;
    vAt = position.xy;
    vHeat = smoothstep(60., 560., s);
    vGlow = smoothstep(900., 700., s) * smoothstep(4., 30., d) * (.3 + aSeed.w);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`;

const EMBER_FRAGMENT = /* glsl */ `
uniform float uLight, uEvent;
varying vec2 vAt;
varying float vHeat;
varying float vGlow;
void main() {
    float a = max(1. - dot(vAt, vAt), 0.);
    vec3 col = mix(vec3(.38, .40, 1.3), vec3(1.5, .72, .28), vHeat);
    col = mix(col * uLight, vec3(.62, .045, .020), uEvent);
    gl_FragColor = vec4(max(col * a * a * vGlow * mix(.8, 1.5, vHeat), 0.), 0.);
}`;

const STREAK_VERTEX = /* glsl */ `
${UNIT_GLSL}
uniform float uDistance, uSpeed;
attribute vec4 aSeed;
varying float vAlong;
varying float vAcross;
varying float vGlow;
varying float vTint;
void main() {
    const float RANGE = 420.;
    float z = mod(aSeed.x * RANGE + uDistance * (1.05 + .5 * aSeed.w), RANGE) - RANGE + 20.;
    float a = aSeed.y * 6.2831853;
    float r = 17. + 62. * aSeed.z * aSeed.z;
    vec3 c = vec3(cos(a) * r * 1.25, sin(a) * r + 2., z);
    float len = 1.2 + uSpeed * (.035 + .05 * aSeed.w);
    vec3 p = c + vec3(0., 0., position.y * len);
    vec3 side = unit(cross(vec3(0., 0., 1.), cameraPosition - c));
    float d = max(cameraPosition.z - z, 1.);
    p += side * position.x * (.022 + d * .0009);
    vAlong = position.y; vAcross = position.x; vTint = aSeed.w;
    vGlow = smoothstep(-RANGE + 20., -RANGE + 330., z) * smoothstep(3., 26., d);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;

const STREAK_FRAGMENT = /* glsl */ `
uniform vec3 uAccent;
uniform float uSpeed, uLight;
varying float vAlong;
varying float vAcross;
varying float vGlow;
varying float vTint;
void main() {
    // Multisampling extrapolates past the quad's edge on slivers, hence the clamp.
    float a = max(1. - abs(vAcross), 0.) * smoothstep(-1., .7, vAlong)
        * (1. - smoothstep(.8, 1., vAlong)) * vGlow;
    vec3 col = mix(uAccent * .8 + .18, vec3(1.1, .62, .34), step(.62, vTint));
    float rush = smoothstep(90., 420., uSpeed);
    gl_FragColor = vec4(max(col * a * mix(.55, 1.5, rush) * mix(uLight, 1., rush), 0.), 0.);
}`;

/** Each stream of gas: its lane, half its spread in radians, its width factor in `streamAt`, and
 *  how often its pattern repeats across it. */
const RIVERS: readonly (readonly [number, number, number, number])[] = [
    [-2.2, 0.7, 42, 1.3],
    [-0.6, 0.42, 58, 0.9],
];

/** A small seeded generator, so the field looks the same every run. */
function mulberry(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A shard: an icosahedron whose shared corners are pushed about, so it stays closed. */
function shardGeometry(detail: number): THREE.InstancedBufferGeometry {
    const base = new THREE.IcosahedronGeometry(1, detail);
    const at = base.getAttribute('position') as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).normalize();
        const n =
            Math.sin(v.x * 3.1 + v.y * 2.3) * 0.2 +
            Math.abs(Math.sin(v.y * 3.7 - v.z * 2.9 + 1.3)) * 0.34 +
            Math.sin(v.z * 7.3 + v.x * 6.1 + 4) * 0.1;
        v.multiplyScalar(0.78 + n);
        at.setXYZ(i, v.x, v.y, v.z);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', at.clone());
    base.dispose();
    return g;
}

export const eventHorizon: EnvironmentFactory = (ctx: StageContext): Environment => {
    const { quality } = ctx;
    const low = quality === 'low';
    const group = new THREE.Group();
    const accent = new THREE.Color(ctx.accent);
    const sky = bakeSky(ctx, SKY_GLSL);
    const tables = tracePaths();
    const discTile = bakeTile(ctx, low ? 1024 : 2048, low ? 256 : 512, DISC_TILE_GLSL);
    const streamTile = bakeTile(ctx, 512, 512, STREAM_TILE_GLSL);
    const hole = new THREE.Vector3();
    const blackout = createBlackout(SWALLOW_SECONDS);
    // x runs from the disc's inner edge at 0 to its outer one at 1, and on down the streams.
    const waves = createBeatWaves({
        count: FRONTS,
        from: -0.08,
        reach: 1.35,
        pace: () => 0.95,
        fade: 0.8,
    });

    const lensUniforms = {
        uSky: { value: sky.texture },
        uPath: { value: tables.path },
        uBend: { value: tables.bend },
        uDisc: { value: discTile.texture },
        uToHole: { value: new THREE.Vector3() },
        uRight: { value: new THREE.Vector3() },
        uUp: { value: new THREE.Vector3() },
        uNormal: { value: new THREE.Vector3() },
        uAxisA: { value: new THREE.Vector3() },
        uAxisB: { value: new THREE.Vector3() },
        uAccent: { value: accent },
        uTime: { value: 0 },
        uLight: blackout.light,
        uEvent: blackout.event,
        uFronts: waves.fronts,
        uBar: waves.bar,
        uSkySize: { value: { low: 512, medium: 1024, high: 1536 }[quality] },
    };
    const lens = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({
            uniforms: lensUniforms,
            defines: { CROSSINGS: low ? 2 : 3, ...(low ? {} : { RICH: 1 }) },
            vertexShader: LENS_VERTEX,
            fragmentShader: LENS_FRAGMENT,
            depthWrite: false,
            toneMapped: false,
            fog: false,
        })
    );
    lens.frustumCulled = false;
    lens.renderOrder = 900;
    group.add(lens);

    const shared = {
        uHole: { value: hole },
        uAccent: { value: accent },
        uTime: lensUniforms.uTime,
        uLight: blackout.light,
        uEvent: blackout.event,
        uFronts: waves.fronts,
        uBar: waves.bar,
        uDistance: { value: 0 },
        uSpeed: { value: 0 },
        uTile: { value: streamTile.texture },
    };
    const place = (mesh: THREE.Mesh, order: number) => {
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        group.add(mesh);
    };
    const premultiplied = {
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
    } as const;

    const sheet = new THREE.PlaneGeometry(2, 1, low ? 10 : 18, low ? 48 : 110);
    sheet.translate(0, 0.5, 0);
    for (const lane of RIVERS) {
        const material = new THREE.ShaderMaterial({
            ...premultiplied,
            side: THREE.DoubleSide,
            uniforms: { ...shared, uLane: { value: new THREE.Vector4(...lane) } },
            vertexShader: RIVER_VERTEX,
            fragmentShader: RIVER_FRAGMENT,
        });
        place(new THREE.Mesh(sheet, material), -30);
    }

    const random = mulberry(7);
    const rockCount = { low: 160, medium: 420, high: 760 }[quality];
    const rocks = shardGeometry({ low: 1, medium: 2, high: 3 }[quality]);
    const rockSeed = new Float32Array(rockCount * 4);
    const rockSpin = new Float32Array(rockCount * 4);
    for (let i = 0; i < rockCount; i++) {
        const lane = RIVERS[random() < 0.6 ? 0 : 1];
        const spread = (random() + random() - 1) * 1.5;
        const big = random() < 0.06;
        rockSeed.set(
            [
                random(),
                lane[0] + spread * lane[1],
                lane[2] * (0.92 + random() * 0.5) + (big ? 26 : 0),
                big ? 5 + random() * 6 : 0.35 + 2.4 * random() ** 3,
            ],
            i * 4
        );
        rockSpin.set([random() - 0.5, random() - 0.5, random() - 0.5, random()], i * 4);
    }
    rocks.instanceCount = rockCount;
    rocks.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rockSeed, 4));
    rocks.setAttribute('aSpin', new THREE.InstancedBufferAttribute(rockSpin, 4));
    place(
        new THREE.Mesh(
            rocks,
            new THREE.ShaderMaterial({
                uniforms: shared,
                toneMapped: false,
                vertexShader: ROCK_VERTEX,
                fragmentShader: ROCK_FRAGMENT,
            })
        ),
        0
    );

    const sprites = (seeds: Float32Array, vertexShader: string, fragmentShader: string) => {
        const geometry = new THREE.InstancedBufferGeometry();
        const quad = new THREE.PlaneGeometry(2, 2);
        geometry.index = quad.index;
        geometry.setAttribute('position', quad.getAttribute('position'));
        geometry.instanceCount = seeds.length / 4;
        geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
        const material = new THREE.ShaderMaterial({
            ...premultiplied,
            uniforms: shared,
            side: THREE.DoubleSide,
            vertexShader,
            fragmentShader,
        });
        place(new THREE.Mesh(geometry, material), -20);
    };
    const emberCount = { low: 300, medium: 1100, high: 2200 }[quality];
    const embers = new Float32Array(emberCount * 4);
    for (let i = 0; i < emberCount; i++) {
        const lane = RIVERS[random() < 0.6 ? 0 : 1];
        const spread = (random() + random() + random() - 1.5) / 1.5;
        embers.set(
            [
                random(),
                lane[0] + spread * lane[1] * 1.3,
                lane[2] * (0.8 + 0.45 * random()),
                random(),
            ],
            i * 4
        );
    }
    sprites(embers, EMBER_VERTEX, EMBER_FRAGMENT);
    const streakCount = { low: 110, medium: 260, high: 420 }[quality];
    sprites(
        Float32Array.from({ length: streakCount * 4 }, () => random()),
        STREAK_VERTEX,
        STREAK_FRAGMENT
    );

    /** Seconds the disc's axis has swayed for; it stands still while motion is reduced. */
    let sway = 0;
    const aim = (frame: Frame | null) => {
        const u = lensUniforms;
        const aspect = frame ? frame.camera.aspect : 16 / 9;
        const wide = THREE.MathUtils.smoothstep(aspect, 0.6, 1.5);
        const azimuth = THREE.MathUtils.degToRad(2 + 10 * wide);
        const elevation = THREE.MathUtils.degToRad(17.5 - 2.8 * wide);
        hole.set(
            Math.sin(azimuth) * Math.cos(elevation),
            Math.sin(elevation),
            -Math.cos(azimuth) * Math.cos(elevation)
        ).multiplyScalar(LENS_DISTANCE);
        const to = u.uToHole.value.copy(hole);
        if (frame) to.sub(frame.camera.position);
        to.normalize();
        const right = u.uRight.value.set(-to.z, 0, to.x).normalize();
        const up = u.uUp.value.crossVectors(right, to);
        const incline = 0.098 + 0.022 * Math.sin(sway * 0.11);
        const roll = 0.3 + 0.03 * Math.sin(sway * 0.07);
        u.uNormal.value
            .copy(up)
            .multiplyScalar(Math.cos(roll))
            .addScaledVector(right, Math.sin(roll))
            .multiplyScalar(Math.cos(incline))
            .addScaledVector(to, -Math.sin(incline));
        u.uAxisA.value.crossVectors(u.uNormal.value, to).normalize();
        u.uAxisB.value.crossVectors(u.uNormal.value, u.uAxisA.value);
    };
    aim(null);

    return {
        group,
        sky: sky.texture,
        look: {
            sunDirection: [0.508, 0.75, 0.423],
            sunColor: 0xffc890,
            sunIntensity: 2.6,
            rimColor: 0x9a5cff,
            rimIntensity: 2.2,
            skyLight: 1.6,
            fogColor: 0x0b0618,
            fogDensity: 0.0022,
            grade: {
                exposure: 1.05,
                bloom: 0.34,
                contrast: 1.03,
                saturation: 1.05,
                shadows: [0.96, 0.94, 1.1],
                highlights: [1.03, 1, 0.97],
            },
        },
        update(frame) {
            const calm = ctx.reducedMotion || frame.reducedMotion;
            if (!calm) sway += frame.dt;
            aim(frame);
            blackout.update(frame);
            waves.update(frame, calm);
            lensUniforms.uTime.value += frame.dt * (calm ? 0.35 : 1);
            shared.uDistance.value = frame.distance;
            shared.uSpeed.value = frame.speed;
        },
        dispose() {
            group.traverse((o) => {
                if (!(o instanceof THREE.Mesh)) return;
                (o.geometry as THREE.BufferGeometry).dispose();
                (o.material as THREE.Material).dispose();
            });
            tables.path.dispose();
            tables.bend.dispose();
            discTile.dispose();
            streamTile.dispose();
            sky.dispose();
        },
    };
};
