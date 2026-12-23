import * as THREE from 'three';
import type { EnvironmentFactory } from '../contracts';
import { bakeSky } from '../skyBake';
import { createNeonCity } from './neonCity';
import { createNeonGates } from './neonGates';
import { createNeonSkyShow, NEON_SKY_GLSL } from './neonSky';
import { createStreaks } from './neonStreaks';
import { createNeonTerrain } from './neonTerrain';

const MOTES = { low: 60, medium: 130, high: 220 } as const;

/** A synthwave dusk: a striped sun at the end of a mirror-dark, glowing valley. */
export const neonFrontier: EnvironmentFactory = (ctx) => {
    const sky = bakeSky(ctx, NEON_SKY_GLSL);
    const show = createNeonSkyShow(ctx.quality === 'low');
    const terrain = createNeonTerrain(ctx.quality, sky.texture);
    const city = createNeonCity(ctx.quality);
    const gates = createNeonGates(ctx.quality);
    const motes = createStreaks({
        count: MOTES[ctx.quality],
        halfWidth: 75,
        halfHeight: 34,
        length: 300,
        clearX: 24,
        clearY: 14,
        colorA: [0.25, 0.75, 1.3],
        colorB: [1.2, 0.25, 0.75],
        width: 0.05,
        exposure: 0.05,
        swirl: 0.8,
    });

    const group = new THREE.Group();
    group.add(show.group, terrain.mesh, city.group, gates.group, motes.mesh);

    return {
        group,
        sky: sky.texture,
        look: {
            // Higher than the painted sun, so the tops of hulls catch it.
            sunDirection: [0.12, 0.52, -0.846],
            sunColor: 0xff9a6a,
            sunIntensity: 4.5,
            rimColor: 0x3a7dff,
            rimIntensity: 3.6,
            skyLight: 3,
            fogColor: 0x5a1a4a,
            fogDensity: 0.0016,
            grade: {
                exposure: 1.05,
                bloom: 0.5,
                contrast: 1.03,
                saturation: 1.06,
                shadows: [0.94, 0.96, 1.12],
                highlights: [1.03, 1, 0.98],
            },
        },
        update(frame) {
            const calm = ctx.reducedMotion || frame.reducedMotion;
            show.update(frame.camera, frame.time, frame.beat, calm);
            terrain.update(frame.distance, frame.time, frame.dt, frame.speed, frame.beat, calm);
            city.update(frame.distance, frame.time);
            gates.update(frame.distance, frame.beat, calm);
            motes.update(frame.distance, frame.time, frame.speed);
        },
        dispose() {
            show.dispose();
            terrain.dispose();
            city.dispose();
            gates.dispose();
            motes.dispose();
            sky.dispose();
        },
    };
};
