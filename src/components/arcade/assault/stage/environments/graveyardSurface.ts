import * as THREE from 'three';
import type { Frame, StageContext } from '../contracts';
import { bakeTile, type BakedTile } from './bakeTile';
import { createBeatWaves } from './beatWaves';
import type { Blackout } from './blackout';

/** Everything on the hulks repeats after this many units along the flight path, which is where
 *  the scroll wraps. Pattern sizes divide it. */
export const PERIOD = 640;
/** How far past the ship a piece travels before it starts again far ahead. */
export const BEHIND = 40;

/** The hulk overhead: an arc of a broken cylinder, seen from inside. */
export const VAULT = { x: -26, y: -6, radius: 64 } as const;

/** Damage above which the deck's plating is gone. */
export const WOUND = 0.75;

/** Where the lights along both edges of the trench stand. */
export const TRACK_X = 11.7;

/** Height of the derelict's deck across the flight path: a trench under the ship, flat decks
 *  beside it and armour falling away to either side. */
export function deckHeight(x: number): number {
    const a = Math.abs(x);
    if (a <= 8.5) return -27;
    if (a <= 11) return -27 + ((a - 8.5) / 2.5) * 13;
    if (a <= 29) return -14;
    if (a <= 31) return -14 + (a - 29);
    return -12 - (a - 31) ** 2 * 0.0011;
}

/**
 * Armour plating, packed as: r, g the surface normal's slope; b tone, dark in the seams;
 * a small light slits. Plates come from splitting the tile at random, twice, at two scales.
 */
const PANELS = /* glsl */ `
// Splits the unit square into rectangles; returns distance to the nearest seam and an id.
vec2 plates(vec2 p, float seed, int depth) {
    vec2 lo = vec2(0.), hi = vec2(1.);
    float id = seed;
    for (int i = 0; i < 12; i++) {
        if (i >= depth) break;
        vec2 size = hi - lo;
        float h = hash11(id * 17.31 + float(i) * 3.7);
        if (i > 5 && h < .22) break;
        float cut = .28 + .44 * hash11(id * 9.13 + float(i) * 11.1);
        if (size.x * (.75 + .5 * h) > size.y) {
            float c = lo.x + size.x * cut;
            if (p.x < c) { hi.x = c; id = id * 1.7 + 1.31; } else { lo.x = c; id = id * 1.3 + 7.77; }
        } else {
            float c = lo.y + size.y * cut;
            if (p.y < c) { hi.y = c; id = id * 1.9 + 3.17; } else { lo.y = c; id = id * 1.1 + 5.93; }
        }
        id = fract(id * .137) * 97.;
    }
    vec2 e = min(p - lo, hi - p);
    return vec2(min(e.x, e.y), id);
}
float height(vec2 p) {
    p = fract(p);
    vec2 a = plates(p, 3., 7);
    vec2 b = plates(p, 41., 12);
    float h = hash11(a.y) * .8 * smoothstep(.0, .004, a.x);
    h += (.35 + .5 * hash11(b.y + 5.)) * smoothstep(.0, .0022, b.x) * step(.35, hash11(a.y + 2.));
    // Louvres on some plates.
    if (hash11(b.y + 9.) > .8) h += .35 * smoothstep(-.3, .3, sin(p.y * 6.28318 * 96.)) * smoothstep(.002, .005, b.x);
    // Rivets along others.
    if (hash11(a.y + 4.) > .55) {
        vec2 g = abs(fract(p * 72.) - .5);
        h += .4 * (1. - smoothstep(.1, .22, length(g))) * step(a.x, .02) * step(.006, a.x);
    }
    return h;
}
vec4 tile(vec2 uv) {
    float e = 1. / 1400.;
    float h = height(uv);
    vec2 slope = vec2(height(uv + vec2(e, 0.)) - h, height(uv + vec2(0., e)) - h);
    vec2 a = plates(uv, 3., 7), b = plates(uv, 41., 12);
    float tone = .35 + .4 * hash11(a.y + 1.) + .25 * hash11(b.y + 3.);
    tone *= .3 + .7 * smoothstep(0., .005, a.x) * (.55 + .45 * smoothstep(0., .003, b.x));
    tone *= .7 + .5 * fbm(vec3(uv * 22., 1.));
    // A few plates carry a row of slits.
    vec2 g = fract(uv * vec2(128., 64.));
    float slit = step(.86, hash11(b.y + 21.)) * step(.012, b.x)
        * step(.3, g.x) * step(g.x, .7) * step(.35, g.y) * step(g.y, .65);
    return vec4(.5 - slope * .42, tone, slit * step(.45, hash21(floor(uv * vec2(128., 64.)))));
}`;

/** Seamless clouds: r for the great wounds, g finer damage, b slow drift for the mist. */
const SCARS = /* glsl */ `
float seamless(vec2 uv, float k, float seed) {
    vec2 w = uv;
    float a = fbm(vec3(uv * k, seed)), b = fbm(vec3((uv - vec2(1., 0.)) * k, seed));
    float c = fbm(vec3((uv - vec2(0., 1.)) * k, seed)), d = fbm(vec3((uv - 1.) * k, seed));
    return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
vec4 tile(vec2 uv) {
    float r = clamp((seamless(uv, 5., 2.) - .5) * 2.6 + .5, 0., 1.);
    float g = clamp((seamless(uv, 17., 9.) - .5) * 2.6 + .5, 0., 1.);
    float b = clamp((seamless(uv, 7., 31.) - .5) * 2.8 + .5, 0., 1.);
    return vec4(r, g, b, 1.);
}`;

const FRONTS = 4;

/**
 * The derelict's failing power, and the beat that runs through it. `powered` is 1 while the
 * circuit `id` holds and stutters around the moment it fails or returns; `waveAt` is the light
 * the music's beats send down the trench, at a world depth. Declares its uniforms, among them
 * `uTime` and `uPulse`, and needs `NOISE_GLSL`.
 */
export const POWER_GLSL = /* glsl */ `
uniform float uTime, uPulse, uLevel, uDark, uUnrest, uBar;
uniform vec2 uFronts[${FRONTS}];
float powered(float id) {
    if (uDark <= 0.) return 1.;
    float fails = .08 + .80 * hash11(id * 7.31 + 3.);
    float on = 1. - smoothstep(fails - .03, fails + .03, uDark);
    float close = (uDark - fails) * 9.;
    float stutter = step(.5, hash11(floor(uTime * 18.) + id * 3.7)) * exp(-close * close);
    return on * (1. - stutter * uUnrest * uPulse);
}
float waveAt(float z) {
    float sum = 0.;
    for (int i = 0; i < ${FRONTS}; i++) {
        float behind = uFronts[i].x + z;
        sum += uFronts[i].y * (behind < 0. ? exp(-behind * behind * .012) : exp(-behind * .032));
    }
    return sum;
}`;

/**
 * How brightly an emergency lamp burns. One stands every 80 units on each side of the trench,
 * some of them dead and none where the deck under it is gone; it flares as a beat passes. Needs
 * `NOISE_GLSL`, `POWER_GLSL` and the surface's `uScars`.
 */
export const LAMP_GLSL = /* glsl */ `
float lampGlow(float cell, float side, float z) {
    float id = mod(cell, ${(PERIOD / 80).toFixed(1)}) + side * 13.;
    float alive = step(.3, hash11(id + 40.)) * powered(id)
        * step(textureLod(uScars, vec2(side * 19., (cell + .5) * 80.) / 320., 0.).r, ${WOUND.toFixed(3)});
    float throb = mix(1., .45 + .55 * sin(uTime * 1.7 + id * 2.4), uPulse);
    return alive * (max(throb, 0.) + 1.5 * waveAt(z)) * mix(uLevel, 1., .5);
}`;

/**
 * With the power gone, fires beyond the horizon light the smoke low in the sky, and everything
 * nearer stands against it. Needs `POWER_GLSL`.
 */
export const SMOULDER_GLSL = /* glsl */ `
vec3 smoulder(vec3 d) {
    float level = d.y + .02;
    float glow = exp(-abs(level) * (level > 0. ? 6.5 : 14.)) * (.30 + .70 * smoothstep(.55, 1., -d.z));
    return vec3(.245, .038, .006) * glow * uDark * (.8 + .4 * uBar);
}`;

/**
 * Shared by every solid thing in the graveyard. `plate` reads the armour texture on the face a
 * normal points along; `finish` lights a surface and buries it in the haze. Both work in world
 * space, with `hullSpace` moving along with the streaming hulks.
 */
export const HULL_GLSL = /* glsl */ `
uniform samplerCube uSky;
uniform sampler2D uPanels, uScars;
uniform vec3 uKey, uShip;
uniform float uScroll;
${POWER_GLSL}
const float PERIOD = ${PERIOD.toFixed(1)};
const vec3 STARLIGHT = vec3(.54, .86, .9) * 1.85;
const vec3 LAMP = vec3(.12, .62, .8);
/** Colour of the lights along the trench. */
const vec3 TRACK = vec3(.30, 1., .92);

vec3 hullSpace(vec3 world) { return vec3(world.xy, world.z - uScroll); }

vec4 plate(vec3 p, vec3 n, float size, out vec3 bent) {
    vec3 a = abs(n);
    vec2 uv = a.y > a.x && a.y > a.z ? p.xz : (a.x > a.z ? p.zy : p.xy);
    vec4 t = texture2D(uPanels, uv / size);
    vec2 s = (t.rg - .5) * 2.;
    vec3 d = a.y > a.x && a.y > a.z ? vec3(s.x, 0., s.y) : (a.x > a.z ? vec3(0., s.y, s.x) : vec3(s, 0.));
    bent = normalize(n + d * .9);
    return t;
}

${LAMP_GLSL}
${SMOULDER_GLSL}
vec4 lampNear(vec3 world) {
    float cell = floor((world.z - uScroll) / 80.);
    float side = world.x > 0. ? 1. : -1.;
    float z = (cell + .5) * 80. + uScroll;
    return vec4(side * 19., -12., z, lampGlow(cell, side, z));
}

vec3 airTowards(vec3 d) {
    vec3 level = normalize(vec3(d.x, abs(d.y) * .6 + .03, d.z));
    return min(textureLod(uSky, level, 5.5).rgb, vec3(.42)) * uLevel + smoulder(d);
}

/** How hot the hull's wounds burn. As the power dies the fires spread, and take over the beat. */
float burning(float z) {
    return mix(mix(uLevel, 1., .5), .62 + .75 * waveAt(z) + .25 * uBar, uDark);
}

vec3 finish(vec3 world, vec3 n, vec3 albedo, float gloss, float open, vec3 glow) {
    vec3 to = world - cameraPosition;
    float dist = length(to);
    vec3 d = to / dist;
    float nv = clamp(dot(n, -d), 0., 1.);
    vec3 KEY = STARLIGHT * (1. - .45 * uDark);
    vec3 c = albedo * (textureLod(uSky, n, 6.).rgb * 1.7 + vec3(.018, .036, .052)) * open;
    float lit = max(dot(n, uKey), 0.);
    c += albedo * KEY * lit * open;
    float hot = max(dot(n, normalize(uKey - d)), 0.);
    c += KEY * pow(hot, mix(14., 70., gloss)) * mix(.05, .5, gloss) * open * step(0., dot(n, uKey));
    // The ghost star wraps a thin line of light round edges that stand against it.
    c += KEY * pow(1. - nv, 4.) * smoothstep(-.35, .5, dot(n, uKey)) * .22 * (1. - abs(n.y)) * open;
    c += textureLod(uSky, reflect(d, n), 4.).rgb * (.06 + .8 * pow(1. - nv, 5.)) * gloss * open;
    c *= uLevel;
    vec4 lamp = lampNear(world);
    vec3 l = lamp.xyz - world;
    float l2 = dot(l, l);
    float near = 1. / (1. + l2 * .018);
    c += (albedo * 9. + .06) * LAMP * lamp.w * near * (.2 + .8 * max(dot(n, l), 0.) / sqrt(l2 + 1e-4));
    // The ship's own floods, a pool of light sliding over the plates.
    vec3 s = uShip + vec3(0., 0., -14.) - world;
    float s2 = dot(s, s);
    c += albedo * vec3(.8, .95, 1.) * 5. * max(dot(n, s), 0.) / sqrt(s2 + 1e-4) / (1. + s2 * .012);
    c += glow;
    vec3 h = hullSpace(world);
    float edge = abs(world.x) - ${TRACK_X.toFixed(2)};
    float rise = world.y + 14.;
    if (uDark < 1. && edge < 20. && rise < 16.) {
        // The lights along the trench wash over whatever stands beside them as a beat runs by.
        float wash = waveAt(world.z) / (1. + (edge * edge + rise * rise) * .055);
        c += (albedo * 5. + .012) * TRACK * wash * (1. - uDark) * .9;
    }
    float fire = 0.;
    if (uDark > 0.) {
        // Fire down in the wounds lights the plates and the mist round them.
        fire = smoothstep(.45, .85, textureLod(uScars, h.xz / 320., 3.5).r) * smoothstep(6., 16., abs(world.x))
            * exp(-abs(rise) * .10) * uDark * burning(world.z);
        c += (albedo * 1.7 + .003) * vec3(1., .25, .045) * fire;
        // Their glow from below finds the undersides of the vault and its ribs.
        c += albedo * vec3(1., .20, .035) * (max(-n.y, 0.) * 1.3 + .10) * uDark * (.6 + .5 * uBar);
    }
    // Mist pools on the hull and in the trench, thicker with distance.
    float drift = texture2D(uScars, h.xz / 320. + vec2(uTime * .004 * uPulse, 0.)).b;
    float low = exp(-max(world.y + 15., 0.) * .16) * smoothstep(.25, .8, drift);
    float mist = low * (1. - exp(-dist * .009));
    float haze = 1. - exp(-pow(dist * .0041, 1.5));
    vec3 air = airTowards(d);
    c = mix(c, air * 1.15 + LAMP * .16 * lamp.w * near + vec3(.34, .070, .012) * fire, mist * .75);
    return max(mix(c, air, haze), 0.);
}`;

export interface HullSurface {
    uniforms: Record<string, THREE.IUniform>;
    update(frame: Frame): void;
    dispose(): void;
}

/** The textures and uniforms the graveyard's materials share. */
export function createHullSurface(
    ctx: StageContext,
    sky: THREE.CubeTexture,
    key: THREE.Vector3,
    blackout: Blackout
): HullSurface {
    const size = { low: 512, medium: 1024, high: 2048 }[ctx.quality];
    const panels: BakedTile = bakeTile(ctx, size, size, PANELS);
    const scars: BakedTile = bakeTile(ctx, 512, 512, SCARS);
    // Fronts are placed by their distance ahead of the ship, and outrun it down the trench.
    const waves = createBeatWaves({
        count: FRONTS,
        from: -14,
        reach: 380,
        pace: () => 190,
        fade: 0.7,
    });
    const uniforms = {
        uLevel: blackout.light,
        uDark: blackout.event,
        uUnrest: blackout.unrest,
        uFronts: waves.fronts,
        uBar: waves.bar,
        uSky: { value: sky },
        uPanels: { value: panels.texture },
        uScars: { value: scars.texture },
        uKey: { value: key },
        uShip: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uScroll: { value: 0 },
        /** 1 lets lamps throb, arcs flicker and mist drift. */
        uPulse: { value: 0 },
    };
    return {
        uniforms,
        update(frame) {
            const calm = ctx.reducedMotion || ctx.reduceFlashes || frame.reducedMotion;
            waves.update(frame, calm);
            uniforms.uTime.value = frame.time;
            uniforms.uPulse.value = calm ? 0 : 1;
            uniforms.uScroll.value = frame.distance % PERIOD;
            uniforms.uShip.value.set(frame.playerX, frame.playerY, 0);
        },
        dispose() {
            panels.dispose();
            scars.dispose();
        },
    };
}
