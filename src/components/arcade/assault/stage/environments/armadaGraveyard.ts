import * as THREE from 'three';
import { bakeSky } from '../skyBake';
import type { EnvironmentFactory } from '../contracts';
import { createStreaks } from './beltDust';
import { direction } from './beltVista';
import { createBlackout } from './blackout';
import { createGreeble } from './graveyardGreeble';
import { createHulks } from './graveyardHulks';
import { createGraveyardLights } from './graveyardLights';
import { createHullSurface } from './graveyardSurface';
import { createWrecks } from './graveyardWrecks';

/** A dead star's ghost behind veils of green and teal, going to deep blue ahead of the ship. */
const SKY = /* glsl */ `
uniform vec3 uKey;
vec3 sky(vec3 d) {
    float toKey = max(dot(d, uKey), 0.);
    vec3 q = d * vec3(1.6, 2.4, 1.6) + vec3(2., 9., 4.);
    vec3 warp = vec3(fbm(q), fbm(q + 3.7), fbm(q + 8.3)) - .5;
    float veil = fbm(d * vec3(2., 3.2, 2.) + warp * 2.6);
    float strands = ridged(d * vec3(2.6, 4., 2.6) + warp * 2.2 + 5.);
    float dark = smoothstep(.45, .72, fbm(d * 3.6 + warp * 2.8 + 17.));
    float level = exp(-abs(d.y - .06) * 3.2);
    // Clear of the horizon, or hulks fading into the haze there would stand out against it.
    dark *= smoothstep(.04, .3, abs(d.y - .02));
    vec3 cold = mix(vec3(.007, .015, .036), vec3(.035, .085, .17), veil);
    vec3 ghost = mix(vec3(.02, .09, .1), vec3(.18, .5, .42), veil);
    float near = pow(toKey, 9.);
    vec3 col = mix(cold, ghost, clamp(near * 1.1 + warp.y * .7 - .06, 0., 1.));
    col *= .25 + 1.5 * smoothstep(.34, .8, veil) + .7 * smoothstep(.5, .95, strands) * near;
    col *= 1. - .72 * dark;
    col += vec3(.02, .044, .07) * level;
    col += vec3(.36, .8, .74) * (pow(toKey, 26.) * .34 + pow(toKey, 9.) * .1) * (.55 + .9 * veil) * (1. - .45 * dark);
    col += vec3(.75, 1., .93) * (pow(toKey, 700.) * .5 + pow(toKey, 9000.) * 5.) * (1. - .5 * dark);
    float ahead = smoothstep(.84, .985, dot(d, normalize(vec3(-.05, .02, -1.))));
    col *= 1. - .7 * ahead;
    float stars = 1. - smoothstep(.3, .6, veil) * .9;
    col += (starField(d, 160., .07) * .5 + starField(d.zxy, 260., .1) * .25) * stars;
    return col;
}`;

/** Seconds from the first lamp that dies to the last. */
const POWER_CUT_SECONDS = 1.5;

/** Sector 3: low over a derelict capital ship, under the ribs of another. In a blackout its
 *  emergency power fails, and only sparks and the fires in its wounds are left. */
export const armadaGraveyard: EnvironmentFactory = (ctx) => {
    const ghostStar = direction(27.5, 18.5);
    const sky = bakeSky(ctx, SKY, { uKey: { value: ghostStar } });
    const blackout = createBlackout(POWER_CUT_SECONDS);
    const surface = createHullSurface(ctx, sky.texture, ghostStar, blackout);
    const hulks = createHulks(ctx, surface);
    const greeble = createGreeble(ctx, surface);
    const lights = createGraveyardLights(ctx, surface);
    const wrecks = createWrecks(ctx, sky.texture, ghostStar, blackout);
    const motes = createStreaks(
        ctx,
        { sun: ghostStar, level: blackout.light, eclipse: blackout.event },
        new THREE.Vector3(0.2, 0.3, 0.33),
        new THREE.Vector3(0.45, 0.75, 0.7)
    );
    const group = new THREE.Group();
    group.add(hulks.group, greeble.group, wrecks.group, lights.group, motes.mesh);
    // Hulls take the key light from beside rather than beyond them, so the faces turned to the
    // ship are lit.
    const key = new THREE.Vector3(0.68, 0.52, 0.5).normalize();
    return {
        group,
        sky: sky.texture,
        look: {
            sunDirection: [key.x, key.y, key.z],
            sunColor: 0xcfeee8,
            sunIntensity: 5,
            rimColor: 0x58b8d8,
            rimIntensity: 2,
            skyLight: 4,
            fogColor: 0x0a1c22,
            fogDensity: 0.0022,
            grade: {
                exposure: 1.15,
                bloom: 0.55,
                contrast: 1.08,
                saturation: 1.02,
                shadows: [0.9, 1.02, 1.1],
                highlights: [1, 1.02, 0.98],
            },
        },
        update(frame) {
            blackout.update(frame);
            surface.update(frame);
            lights.update();
            wrecks.update(frame);
            motes.update(frame);
        },
        dispose() {
            wrecks.dispose();
            lights.dispose();
            greeble.dispose();
            hulks.dispose();
            surface.dispose();
            motes.geometry.dispose();
            motes.material.dispose();
            sky.dispose();
        },
    };
};
