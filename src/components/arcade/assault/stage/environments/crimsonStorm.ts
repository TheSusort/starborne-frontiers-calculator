import * as THREE from 'three';
import { CAMERA_BACK } from '../../../../../utils/arcade/assault/constants';
import type { EnvironmentFactory } from '../contracts';
import { bakeSky } from '../skyBake';
import { createStreaks } from './neonStreaks';
import { createStormClouds, type Strike } from './stormClouds';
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

const SOFT_SECONDS = 2.6;

interface Storm {
    strike: Strike;
    /** Seconds since it struck, and until the next one. */
    age: number;
    wait: number;
    peak: number;
}

/** A canyon of crimson cloud, lit from within by lightning and from ahead by a dying star. */
export const crimsonStorm: EnvironmentFactory = (ctx) => {
    const sky = bakeSky(ctx, STORM_SKY_GLSL);
    const clouds = createStormClouds(ctx.renderer, ctx.quality);
    const spires = createStormSpires(ctx.quality, clouds.strikes);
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
    });

    const group = new THREE.Group();
    group.add(clouds.mesh, spires.group, bolts.mesh, embers.mesh);

    const storms: Storm[] = clouds.strikes.map((strike, i) => ({
        strike,
        age: 99,
        wait: 0.6 + i * 1.3,
        peak: 0,
    }));

    const strikeAnew = (storm: Storm, calm: boolean) => {
        const side = Math.random() < 0.5 ? -1 : 1;
        // Always off to the side or overhead, never behind the fighting. Its place is set as a
        // slope from the camera, so a deep strike stays as far out on screen as a near one.
        const ahead = 95 + Math.random() * 130;
        const overhead = Math.random() < 0.3;
        const across = overhead ? 0.08 + Math.random() * 0.4 : 0.7 + Math.random() * 0.32;
        const up = overhead ? 0.66 + Math.random() * 0.1 : 0.05 + Math.random() * 0.3;
        storm.strike.at.set(
            side * across * (ahead + CAMERA_BACK),
            up * (ahead + CAMERA_BACK),
            -ahead,
            44 + Math.random() * 34
        );
        storm.age = 0;
        storm.peak = (calm ? 0.45 : 0.8) + Math.random() * (calm ? 0.15 : 0.5);
        storm.wait = (calm ? 5 : 2.4) + Math.random() * 4.2;
    };

    /** Two or three quick flickers and a long afterglow; one slow swell when motion is reduced. */
    const envelope = (age: number, calm: boolean): number => {
        if (calm) {
            const t = Math.min(1, age / SOFT_SECONDS);
            return Math.sin(t * Math.PI) ** 2;
        }
        const after = Math.exp(-age * 2.6) * 0.5;
        const first = Math.exp(-age * 17);
        const second = age > 0.13 ? Math.exp(-(age - 0.13) * 11) * 0.85 : 0;
        const third = age > 0.34 ? Math.exp(-(age - 0.34) * 9) * 0.5 : 0;
        return Math.min(1, first + second + third + after);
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
            for (const storm of storms) {
                storm.age += frame.dt;
                storm.wait -= frame.dt;
                if (storm.wait <= 0) strikeAnew(storm, calm);
                storm.strike.at.z += frame.speed * frame.dt;
                storm.strike.glow = envelope(storm.age, calm) * storm.peak;
            }
            clouds.update(frame.camera, frame.distance, frame.time, calm ? 0 : frame.beat);
            spires.update(frame.distance, frame.time);
            bolts.update(calm);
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
