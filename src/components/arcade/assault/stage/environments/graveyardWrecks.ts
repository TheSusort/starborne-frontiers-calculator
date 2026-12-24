import * as THREE from 'three';
import { loadShipModelLoader, shipModelsEnabled } from '../../../ships/arcadeFlags';
import { createPinSet } from '../../../ships/modelPins';
import type { Frame, StageContext } from '../contracts';
import type { Blackout } from './blackout';

interface Wreck {
    key: string;
    /** World length of its bounding diagonal. */
    length: number;
    position: readonly [number, number, number];
    rotation: readonly [number, number, number];
    /** How much of the haze between it and the ship it wears, 0..1. */
    haze: number;
}

const WRECKS: readonly Wreck[] = [
    {
        key: 'Binderburg_13',
        length: 330,
        position: [262, 62, -430],
        rotation: [0.22, -1.15, 0.34],
        haze: 0.4,
    },
    {
        key: 'Everliving_9',
        length: 300,
        position: [60, 215, -720],
        rotation: [-0.35, 1.9, -0.5],
        haze: 0.68,
    },
];

export interface Wrecks {
    group: THREE.Group;
    update(frame: Frame): void;
    dispose(): void;
}

/**
 * Dead giants hanging in the haze, the game's own ship models in silhouette. They arrive when
 * their downloads do and are simply absent if one fails, or on the `low` tier. Geometry and
 * textures belong to the shared model cache; only the materials made here are freed here.
 */
export function createWrecks(
    ctx: StageContext,
    sky: THREE.CubeTexture,
    key: THREE.Vector3,
    blackout: Blackout
): Wrecks {
    const group = new THREE.Group();
    const materials: THREE.Material[] = [];
    const hulls: { model: THREE.Object3D; wreck: Wreck; phase: number }[] = [];
    const pins = createPinSet();
    let disposed = false;

    const hullMaterial = (source: THREE.MeshStandardMaterial, wreck: Wreck) => {
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uSky: { value: sky },
                uKey: { value: key },
                uMap: { value: source.map ?? null },
                uLights: { value: source.emissiveMap ?? null },
                uHaze: { value: wreck.haze },
                uLevel: blackout.light,
                uDark: blackout.event,
            },
            toneMapped: false,
            vertexShader: /* glsl */ `
                varying vec3 vWorld, vNormal2;
                varying vec2 vUv;
                void main() {
                    vec4 world = modelMatrix * vec4(position, 1.);
                    vWorld = world.xyz;
                    vNormal2 = mat3(modelMatrix) * normal;
                    vUv = uv;
                    gl_Position = projectionMatrix * viewMatrix * world;
                }`,
            fragmentShader: /* glsl */ `
                uniform samplerCube uSky;
                uniform sampler2D uMap, uLights;
                uniform vec3 uKey;
                uniform float uHaze, uLevel, uDark;
                varying vec3 vWorld, vNormal2;
                varying vec2 vUv;
                void main() {
                    vec3 d = normalize(vWorld - cameraPosition);
                    vec3 n = normalize(vNormal2);
                    float tone = dot(texture2D(uMap, vUv).rgb, vec3(.3, .6, .1));
                    vec3 c = (tone * .5 + .03) * (textureLod(uSky, n, 6.).rgb * 1.2 + vec3(.01, .026, .03));
                    c += (tone * .6 + .06) * vec3(.42, .9, .86) * 1.9 * pow(max(dot(n, uKey), 0.), 1.4);
                    float edge = pow(clamp(1. - dot(n, -d), 0., 1.), 3.5);
                    c += vec3(.3, .75, .7) * edge * smoothstep(-.2, .7, dot(n, uKey)) * .5;
                    c *= uLevel;
                    // A handful of its lights still burn, while there is power.
                    float lamps = dot(texture2D(uLights, vUv).rgb, vec3(.33));
                    float some = step(.6, fract(sin(dot(floor(vUv * 24.), vec2(12.99, 78.23))) * 43758.5));
                    float fails = fract(sin(dot(floor(vUv * 8.), vec2(41.3, 17.9))) * 9731.7);
                    c += vec3(1., .6, .3) * lamps * some * .35 * step(uDark, .1 + .8 * fails) * uLevel;
                    // The haze is deepest at its feet.
                    float haze = clamp(uHaze + .4 * smoothstep(90., -30., vWorld.y), 0., 1.);
                    // Then only the fires below it still find its belly.
                    c += tone * vec3(.55, .10, .018) * max(-n.y, 0.) * uDark;
                    vec3 air = min(textureLod(uSky, d, 5.5).rgb, vec3(.4)) * .85 * uLevel;
                    air += vec3(.12, .020, .003) * exp(-abs(d.y) * 6.5) * uDark;
                    gl_FragColor = vec4(max(mix(c, air, haze), 0.), 1.);
                }`,
        });
        materials.push(material);
        return material;
    };

    const dress = (model: THREE.Object3D, wreck: Wreck) => {
        const mine = new Map<THREE.Material, THREE.Material>();
        model.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const old = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            const own = mine.get(old) ?? hullMaterial(old as THREE.MeshStandardMaterial, wreck);
            mine.set(old, own);
            mesh.material = own;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
        });
    };

    const summon = async (wreck: Wreck, phase: number) => {
        const loader = await loadShipModelLoader();
        const shared = await loader.loadShipModel(wreck.key);
        if (disposed) return;
        const model = shared.clone();
        dress(model, wreck);
        model.scale.multiplyScalar(wreck.length / 2);
        model.position.set(...wreck.position);
        model.rotation.set(...wreck.rotation);
        group.add(model);
        hulls.push({ model, wreck, phase });
    };
    if (shipModelsEnabled() && ctx.quality !== 'low') {
        // Pinned, so the cache cannot free buffers these clones still draw from.
        pins.set(WRECKS.map((wreck) => wreck.key));
        WRECKS.forEach((wreck, i) => {
            summon(wreck, i * 2.1).catch(() => undefined);
        });
    }

    return {
        group,
        update(frame) {
            const sway = frame.reducedMotion ? 0.3 : 1;
            for (const { model, wreck, phase } of hulls) {
                const t = frame.time * 0.05 + phase;
                model.rotation.x = wreck.rotation[0] + Math.sin(t) * 0.05 * sway;
                model.rotation.z = wreck.rotation[2] + Math.sin(t * 0.7) * 0.06 * sway;
                model.position.x = wreck.position[0] + Math.sin(t * 0.8) * 9 * sway;
                model.position.y = wreck.position[1] + Math.cos(t * 0.6) * 6 * sway;
            }
        },
        dispose() {
            disposed = true;
            pins.clear();
            group.clear();
            hulls.length = 0;
            for (const material of materials) material.dispose();
        },
    };
}
