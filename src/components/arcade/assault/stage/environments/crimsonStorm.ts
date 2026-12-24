import * as THREE from 'three';
import { CAMERA_BACK } from '../../../../../utils/arcade/assault/constants';
import type { EnvironmentFactory } from '../contracts';
import { bakeSky } from '../skyBake';
import { createBeatWaves } from './beatWaves';
import { createBlackout } from './blackout';
import { createStreaks } from './neonStreaks';
import { createStormClouds, type StormMood, type Strike } from './stormClouds';
import { createStormBolts, createStormSpires } from './stormSpires';

const EMBERS = { low: 90, medium: 220, high: 420 } as const;

/** What hulls reflect: the canyon walls, dark, with the star's fire ahead. */
const STORM_SKY_GLSL = /* glsl */ `
vec3 sky(vec3 dir) {
    vec3 star = normalize(vec3(.05, .335, -1.));
    vec3 q = dir * 2.4 + 5.;
    vec3 warp = vec3(fbm3(q + 3.), fbm3(q + 19.), fbm3(q + 31.)) - .45;
    float mass = fbm(q + warp * 2.2);
    float edge = ridged(q * 1.6 + warp * 1.7);
    float lit = max(dot(dir, star), 0.);
    vec3 col = vec3(.020, .0025, .005) + vec3(.20, .014, .016) * smoothstep(.36, .70, mass);
    col += vec3(1., .13, .04) * pow(edge, 3.) * smoothstep(.40, .68, mass) * (.08 + .9 * pow(lit, 3.));
    col += vec3(2.6, .42, .12) * pow(lit, 90.) + vec3(.34, .035, .016) * pow(lit, 9.);
    return col;
}
`;

/** How long the star takes to die. */
const DEATH_SECONDS = 1.6;
/** Length of a strike's one slow swell while flashes or motion are reduced. */
const SOFT_SECONDS = 3.2;
/**
 * Least time between two strikes. One is a flash and a weaker echo of it, so with this gap no
 * second ever holds more than three flashes; a swell is over before the next one starts.
 */
const STRIKE_GAP = 1.1;
const SOFT_GAP = SOFT_SECONDS + 0.4;

interface Storm {
    strike: Strike;
    /** Seconds since it struck, and until it wants to strike again. */
    age: number;
    wait: number;
    peak: number;
    /** Struck as one slow swell. */
    soft: boolean;
}

/** A flash, its echo and an afterglow that lingers in the dark; or one slow swell. */
function envelope(age: number, soft: boolean, dark: number): number {
    if (soft) return Math.sin(Math.min(1, age / SOFT_SECONDS) * Math.PI) ** 2;
    const after = 0.42 * Math.exp(-age * (2.1 - 0.9 * dark));
    const first = 0.58 * Math.exp(-age * 13);
    const echo = age > 0.16 ? 0.42 * Math.exp(-(age - 0.16) * 7) : 0;
    return Math.min(1, first + echo + after);
}

/** A canyon of crimson cloud, lit from within by lightning and from ahead by a dying star. */
export const crimsonStorm: EnvironmentFactory = (ctx) => {
    const sky = bakeSky(ctx, STORM_SKY_GLSL);
    const blackout = createBlackout(DEATH_SECONDS);
    // Fronts leave the star's rim and cross the clouds in view.
    const waves = createBeatWaves({
        count: 3,
        from: 0.06,
        reach: 1.15,
        pace: () => 1.15,
        fade: 1.6,
    });
    const mood: StormMood = {
        light: blackout.light,
        event: blackout.event,
        fronts: waves.fronts,
        bar: waves.bar,
    };
    const emberLight = { value: 1 };
    const clouds = createStormClouds(ctx.renderer, ctx.quality, mood);
    const spires = createStormSpires(ctx.quality, clouds.strikes, mood);
    const bolts = createStormBolts(clouds.strikes);
    const embers = createStreaks({
        count: EMBERS[ctx.quality],
        halfWidth: 60,
        halfHeight: 36,
        length: 240,
        clearX: 17,
        clearY: 10,
        colorA: [1.5, 0.3, 0.05],
        colorB: [0.9, 0.09, 0.03],
        width: 0.055,
        exposure: 0.022,
        swirl: 2.4,
        light: emberLight,
    });

    const group = new THREE.Group();
    group.add(clouds.mesh, spires.group, bolts.mesh, embers.mesh);

    const storms: Storm[] = clouds.strikes.map((strike, i) => ({
        strike,
        age: 99,
        wait: 0.6 + i * 1.3,
        peak: 0,
        soft: false,
    }));
    let sinceStrike = 99;

    const strikeAnew = (storm: Storm, soft: boolean, dark: number, aspect: number) => {
        const side = Math.random() < 0.5 ? -1 : 1;
        // Always off to the side or overhead, never behind the fighting. Its place is set as a
        // slope from the camera, so a deep strike stays as far out on screen as a near one. On a
        // tall screen most are overhead, where there is room.
        const wide = THREE.MathUtils.smoothstep(aspect, 0.5, 1.5);
        const ahead = 95 + Math.random() * 130;
        const overhead = Math.random() < 0.7 - 0.4 * wide;
        const across =
            (overhead ? 0.08 + Math.random() * 0.4 : 0.7 + Math.random() * 0.32) *
            (0.45 + 0.55 * wide);
        const up = overhead ? 0.66 + Math.random() * 0.1 : 0.05 + Math.random() * 0.3;
        storm.strike.at.set(
            side * across * (ahead + CAMERA_BACK),
            up * (ahead + CAMERA_BACK),
            -ahead,
            // With the star dead a strike has to light more of the canyon.
            (44 + Math.random() * 34) * (1 + 0.5 * dark)
        );
        storm.age = 0;
        storm.soft = soft;
        storm.peak = (soft ? 0.45 : 0.8) + Math.random() * (soft ? 0.15 : 0.5);
        storm.wait = ((soft ? 5 : 2.4) + Math.random() * 4.2) * (1 - 0.45 * dark);
        sinceStrike = 0;
    };

    return {
        group,
        sky: sky.texture,
        look: {
            sunDirection: [0.15, 0.62, -0.77],
            sunColor: 0xff8a58,
            sunIntensity: 5,
            // Cold against all the red, so hulls never sink into the clouds.
            rimColor: 0x9fb0ff,
            rimIntensity: 4,
            skyLight: 3.2,
            fogColor: 0x1c0508,
            fogDensity: 0.0026,
            grade: {
                exposure: 1.1,
                // The small bloom buffer of the low tier spreads far wider.
                bloom: ctx.quality === 'low' ? 0.36 : 0.52,
                contrast: 1.01,
                saturation: 1.04,
                shadows: [1.04, 0.94, 1],
                highlights: [1.03, 0.99, 0.96],
            },
        },
        update(frame) {
            const calm = ctx.reducedMotion || frame.reducedMotion;
            const soft = calm || ctx.reduceFlashes;
            blackout.update(frame);
            waves.update(frame, soft);
            const dark = blackout.event.value;
            const light = blackout.light.value;
            emberLight.value = light + (0.45 - light) * dark;
            sinceStrike += frame.dt;
            for (const storm of storms) {
                storm.age += frame.dt;
                storm.wait -= frame.dt;
                if (storm.wait <= 0 && sinceStrike > (soft ? SOFT_GAP : STRIKE_GAP)) {
                    strikeAnew(storm, soft, dark, frame.camera.aspect);
                }
                storm.strike.at.z += frame.speed * frame.dt;
                // Lightning keeps its light in the dark, where nothing else is left to see by.
                storm.strike.glow =
                    envelope(storm.age, storm.soft, dark) *
                    storm.peak *
                    (light + (0.9 - light) * dark);
            }
            clouds.update(frame.camera, frame.distance, frame.time);
            spires.update(frame.distance, frame.time);
            bolts.update(soft);
            embers.update(frame.distance, frame.time, frame.speed);
        },
        dispose() {
            clouds.dispose();
            spires.dispose();
            bolts.dispose();
            embers.dispose();
            sky.dispose();
        },
    };
};
