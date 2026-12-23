import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl';
import { nextRandom } from '../../../../../utils/arcade/rng';
import type { StageContext } from '../contracts';
import { BEHIND, deckHeight, LAMP_GLSL, PERIOD, VAULT, type HullSurface } from './graveyardSurface';

const STREAM = /* glsl */ `
    float stream(float start, float scroll) {
        return mod(start + scroll, ${PERIOD.toFixed(1)}) - ${(PERIOD - BEHIND).toFixed(1)};
    }`;

export interface GraveyardLights {
    group: THREE.Group;
    dispose(): void;
}

/** Everything that glows on its own: lamp halos, sparking cables and shafts of haze. */
export function createGraveyardLights(ctx: StageContext, surface: HullSurface): GraveyardLights {
    const group = new THREE.Group();
    const owned: { dispose(): void }[] = [];
    const rng = { rngState: 0x5fa7 };
    const rand = () => nextRandom(rng);
    const card = (
        corners: number[],
        attributes: Record<string, [data: number[], size: number]>,
        count: number,
        vertexShader: string,
        fragmentShader: string,
        order: number
    ) => {
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        for (const [name, [data, size]] of Object.entries(attributes)) {
            geometry.setAttribute(
                name,
                new THREE.InstancedBufferAttribute(new Float32Array(data), size)
            );
        }
        geometry.instanceCount = count;
        const material = new THREE.ShaderMaterial({
            uniforms: surface.uniforms,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            toneMapped: false,
            vertexShader,
            fragmentShader,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        group.add(mesh);
        owned.push(geometry, material);
    };
    const square = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
    const ribbon = [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0];

    // Halos on the trench lamps.
    const lamps: number[] = [];
    for (let cell = 0; cell < PERIOD / 80; cell++) lamps.push(cell, -1, cell, 1);
    card(
        square,
        { lamp: [lamps, 2] },
        lamps.length / 2,
        /* glsl */ `
            attribute vec2 lamp;
            uniform float uTime, uScroll, uPulse;
            uniform sampler2D uScars;
            varying vec2 vAt;
            varying float vGlow, vCore;
            ${NOISE_GLSL}
            ${LAMP_GLSL}
            ${STREAM}
            void main() {
                vec3 at = vec3(lamp.y * 19., -12., stream((lamp.x + .5) * 80. + ${(PERIOD - BEHIND).toFixed(1)}, uScroll));
                float dist = length(at - cameraPosition);
                vGlow = lampGlow(lamp.x, lamp.y) * smoothstep(300., 60., dist);
                // Far lamps are seen among the targets, so they keep a soft halo and lose the
                // hard point that would read as a shot.
                vCore = smoothstep(95., 55., dist);
                vAt = position.xy;
                vec4 view = viewMatrix * vec4(at, 1.);
                view.xy += position.xy * 5.;
                view.z += 2.;
                gl_Position = projectionMatrix * view;
            }`,
        /* glsl */ `
            varying vec2 vAt;
            varying float vGlow, vCore;
            void main() {
                float r = length(vAt);
                float g = exp(-r * r * 260.) * 5. * vCore + exp(-r * 6.) * .4 * (1. - r);
                gl_FragColor = vec4(vec3(.16, .72, .95) * max(g, 0.) * vGlow, 1.);
            }`,
        5
    );

    // Severed cables: each site spits a burst, rests, and spits again.
    const sites = Array.from({ length: { low: 5, medium: 10, high: 16 }[ctx.quality] }, (_, i) => {
        if (i % 3 === 0) {
            const a = THREE.MathUtils.degToRad(112 + rand() * 45);
            const r = VAULT.radius - 12 - rand() * 12;
            return [VAULT.x + Math.cos(a) * r, VAULT.y + Math.sin(a) * r, rand() * PERIOD, rand()];
        }
        const x = (rand() < 0.5 ? -1 : 1) * (32 + rand() ** 1.6 * 60);
        return [x, deckHeight(x) + 1.5, rand() * PERIOD, rand()];
    });
    const each = { low: 10, medium: 18, high: 30 }[ctx.quality];
    const site: number[] = [];
    const kick: number[] = [];
    for (const s of sites) {
        for (let i = 0; i < each; i++) {
            site.push(...s);
            kick.push(rand(), rand(), rand(), i === 0 ? 1 : 0);
        }
    }
    card(
        ribbon,
        { site: [site, 4], kick: [kick, 4] },
        site.length / 4,
        /* glsl */ `
            attribute vec4 site, kick;
            uniform float uTime, uScroll, uPulse;
            varying vec2 vAt;
            varying vec4 vGlow;
            ${NOISE_GLSL}
            ${STREAM}
            void main() {
                // Seconds since this site's burst, and the burst's number.
                float gap = 1.1 + site.w * 2.3;
                float turn = uTime / gap + site.w * 7.;
                float age = fract(turn) * gap;
                vec3 at = vec3(site.xy, stream(site.z, uScroll));
                vAt = position.xy;
                vec3 h = hash33(vec3(kick.xy * 91., floor(turn) + site.w * 31.));
                if (kick.w > .5) {
                    // The arc's flash.
                    float flick = exp(-age * 5.) * (.55 + .45 * sin(age * 90. + h.x * 6.));
                    vAt = vec2(position.x, position.y * 2. - 1.);
                    vec4 view = viewMatrix * vec4(at, 1.);
                    view.xy += vAt * 7.;
                    vGlow = vec4(vec3(.4, .62, .9) * mix(.15 * exp(-age), flick, uPulse), 1.);
                    gl_Position = projectionMatrix * view;
                } else {
                    float t = age / (.35 + .75 * kick.z);
                    vec3 dir = normalize(vec3(h.x - .5, h.y * .9 - .1, h.z - .5));
                    float speed = 7. + 15. * kick.x;
                    vec3 fall = vec3(0., -11., 0.);
                    vec3 p = at + dir * speed * age + fall * age * age;
                    vec3 v = dir * speed + 2. * fall * age;
                    vec3 view = p - cameraPosition;
                    vec3 wide = normalize(cross(v, view)) * max(.035, length(view) * .0009);
                    p += wide * position.x - v * .045 * position.y;
                    vGlow = vec4(mix(vec3(5., 3.4, 1.9), vec3(2.2, .6, .12), t) * (1. - t), 0.);
                    gl_Position = t < 1. ? projectionMatrix * viewMatrix * vec4(p, 1.) : vec4(2., 2., 2., 1.);
                }
            }`,
        /* glsl */ `
            varying vec2 vAt;
            varying vec4 vGlow;
            void main() {
                float r = length(vAt);
                float star = (exp(-r * r * 90.) * 5. + exp(-r * 5.) * .6) * max(1. - r, 0.);
                float line = (1. - vAt.x * vAt.x) * (1. - vAt.y);
                gl_FragColor = vec4(vGlow.rgb * mix(line, star, vGlow.a), 1.);
            }`,
        6
    );

    // Pale light falling through the vault's wounds, kept to the left of the lane.
    const shafts: number[] = [];
    const shaftCount = { low: 5, medium: 10, high: 14 }[ctx.quality];
    for (let i = 0; i < shaftCount; i++) {
        const a = THREE.MathUtils.degToRad(100 + rand() * 48);
        shafts.push(
            VAULT.x + Math.cos(a) * VAULT.radius,
            VAULT.y + Math.sin(a) * VAULT.radius,
            ((i + rand() * 0.7) / shaftCount) * PERIOD,
            5 + rand() * 11
        );
    }
    card(
        ribbon,
        { shaft: [shafts, 4] },
        shaftCount,
        /* glsl */ `
            attribute vec4 shaft;
            uniform float uTime, uScroll, uPulse;
            varying vec2 vAt;
            varying float vGlow;
            ${STREAM}
            void main() {
                vec3 from = vec3(shaft.xy, stream(shaft.z, uScroll));
                vec3 dir = normalize(vec3(.34, -1., .3));
                vec3 p = from + dir * 78. * position.y;
                vec3 view = p - cameraPosition;
                p += normalize(cross(dir, view)) * shaft.w * (.7 + .8 * position.y) * position.x;
                float dist = length(view);
                vAt = position.xy;
                vGlow = smoothstep(18., 90., dist) * smoothstep(560., 240., dist);
                vGlow *= mix(1., .8 + .2 * sin(uTime * .5 + shaft.z), uPulse);
                gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
            }`,
        /* glsl */ `
            varying vec2 vAt;
            varying float vGlow;
            void main() {
                float across = 1. - vAt.x * vAt.x;
                float streaks = .7 + .3 * sin(vAt.x * 9. + 1.) * sin(vAt.x * 23.);
                float a = across * across * streaks * (1. - vAt.y) * smoothstep(0., .12, vAt.y);
                gl_FragColor = vec4(vec3(.24, .62, .6) * a * vGlow * .2, 1.);
            }`,
        4
    );
    return {
        group,
        dispose() {
            for (const thing of owned) thing.dispose();
        },
    };
}
