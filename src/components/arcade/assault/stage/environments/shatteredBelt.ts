import * as THREE from 'three';
import { bakeSky } from '../skyBake';
import type { EnvironmentFactory } from '../contracts';
import { createBeltDust } from './beltDust';
import { createBeltRocks } from './beltRocks';
import { BELT_SUN, createBeltVista } from './beltVista';

/** Teal-to-amber nebula: warm towards the sun, cold behind the planet, dark ahead of the ship. */
const SKY = /* glsl */ `
uniform vec3 uSun;
vec3 sky(vec3 d) {
    float toSun = max(dot(d, uSun), 0.);
    vec3 q = d * 1.7 + vec3(4., 1., 7.);
    vec3 warp = vec3(fbm(q), fbm(q + 5.2), fbm(q + 9.1)) - .5;
    float body = fbm(d * 2.3 + warp * 2.4);
    float wisps = ridged(d * 3.1 + warp * 1.9 + 11.);
    float lanes = smoothstep(.42, .68, fbm(d * 4.2 + warp * 3. + 21.));
    float cloud = smoothstep(.36, .8, body) * 1.35 + .5 * smoothstep(.45, .95, wisps) * smoothstep(.3, .6, body);
    float warmth = clamp(pow(toSun, 5.) * 1.1 + warp.x * .9, 0., 1.);
    vec3 cold = mix(vec3(.004, .04, .06), vec3(.03, .27, .32), body);
    vec3 hot = mix(vec3(.12, .03, .018), vec3(.8, .29, .09), body);
    vec3 col = mix(cold, hot, warmth) * cloud;
    col *= 1. - .8 * lanes;
    // The fight is ahead; the sky there stays dim.
    float ahead = smoothstep(.86, .985, dot(d, normalize(vec3(0., .02, -1.))));
    col *= 1. - .72 * ahead;
    col += vec3(.0018, .0045, .0065);
    float veil = 1. - .85 * clamp(cloud, 0., 1.);
    col += (starField(d, 170., .1) * .8 + starField(d.zxy, 90., .05) * 1.1 + starField(d.yzx, 300., .12) * .3) * veil;
    col += vec3(1., .5, .19) * (pow(toSun, 60.) * .26 + pow(toSun, 9.) * .05);
    return col;
}`;

/** Sector 2: the debris belt of a ringed gas giant under a hard golden sun. */
export const shatteredBelt: EnvironmentFactory = (ctx) => {
    const sun = BELT_SUN.clone();
    const sky = bakeSky(ctx, SKY, { uSun: { value: sun } });
    const vista = createBeltVista(ctx);
    const rocks = createBeltRocks(ctx, sky.texture, sun, vista.planet);
    const dust = createBeltDust(ctx, sun);
    // Hulls take the sun from beside rather than beyond them, so the faces turned to the ship
    // are lit.
    const key = new THREE.Vector3(0.7, 0.58, 0.5).normalize();
    const group = new THREE.Group();
    group.add(rocks.group, vista.mesh, dust.group);
    return {
        group,
        sky: sky.texture,
        look: {
            sunDirection: [key.x, key.y, key.z],
            sunColor: 0xffd9a0,
            sunIntensity: 5.5,
            rimColor: 0x7fc4d6,
            rimIntensity: 1.6,
            skyLight: 4,
            fogColor: 0x0b1a20,
            fogDensity: 0.0016,
            grade: {
                exposure: 1.1,
                bloom: 0.5,
                contrast: 1.08,
                saturation: 1.1,
                shadows: [0.92, 1.02, 1.08],
                highlights: [1.05, 1, 0.94],
            },
        },
        update(frame) {
            vista.update(frame);
            rocks.update(frame);
            dust.update(frame);
        },
        dispose() {
            vista.dispose();
            rocks.dispose();
            dust.dispose();
            sky.dispose();
        },
    };
};
