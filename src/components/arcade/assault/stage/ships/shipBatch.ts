import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl';
import type { ShipAsset } from './hullAsset';

/** One drawn ship's condition. */
export interface ShipCondition {
    /** 0..1 hit: its outline burns white. */
    flash: number;
    /**
     * 0 absent, 1 fully there: a front of light builds it from nose to tail. From 1 to 2 the same
     * front takes it away again, so one ship at `p` and another at `1 + p` meet along it.
     */
    presence: number;
    /** 0..1 damage: glowing cracks open and spread. */
    heat: number;
    /** 0 whole, up to 1 blown apart and gone. */
    broken: number;
}

const WHOLE: ShipCondition = { flash: 0, presence: 1, heat: 0, broken: 0 };

/** Wounds a hull can carry at once: a boss loses this many parts. */
export const WOUNDS = 4;
/** Engines that light the hull round them. */
const ENGINES = 4;

export interface HullGlow {
    /** Light along the hull's outline, against the backdrop. */
    rim: THREE.Color;
    rimPower: number;
    /** The faction's colour: the light a ship is built in, and its engines'. */
    accent: THREE.Color;
    /** How strongly the engines light the hull round them. */
    spill: number;
    /** Strength of the studio light that models the hull, wherever the sector's sun is. */
    studio: number;
    /** Strength of the hull's own lamps. */
    lamps: number;
    /** How much of `Frame.dim` reaches the hull, 0..1. */
    dark: number;
    /** A second colour washing over the hull, and its strength. */
    wash: THREE.Color;
    washPower: number;
    /** 0 for a hologram, 1 for a solid hull. Only stand-ins can be holograms. */
    solid: number;
    /** Burnt-out spots in the hull's own space; `w` 0..1 is how far the plates round them have
     *  blown off. */
    wounds: THREE.Vector4[];
}

const VERTEX_HEAD = /* glsl */ `
    attribute vec3 aChunk;
    attribute vec4 aFx;
    attribute float aSeed;
    uniform vec4 uWounds[${WOUNDS}];
    centroid varying vec4 vFx;
    centroid varying vec3 vHull;
    #ifdef STAND_IN
    attribute vec3 aEdge;
    centroid varying vec3 vEdge;
    #endif
    vec3 turnAbout(vec3 v, vec3 axis, float a) {
        float c = cos(a), s = sin(a);
        return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1. - c);
    }
    vec3 chunkHash(vec3 p) {
        p = fract(p * vec3(13.1031, 11.1030, 12.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
    }`;

const VERTEX_NORMAL = /* glsl */ `#include <beginnormal_vertex>
    float broken = aFx.w;
    for (int i = 0; i < ${WOUNDS}; i++) {
        // Plates near a wound come off one after the other, the nearest first.
        float near = 1. - distance(aChunk, uWounds[i].xyz) / .18;
        if (uWounds[i].w > 0. && near > 0.) broken = max(broken, clamp(uWounds[i].w * 1.5 - (1. - near) * .5, 0., 1.));
    }
    vec3 toss = chunkHash(aChunk + aSeed * .013);
    vec3 tumble = normalize(toss - .5 + vec3(.001));
    float rate = 2. + 9. * toss.y;
    float tumbled = broken * rate * 1.3;
    if (broken > 0.) objectNormal = turnAbout(objectNormal, tumble, tumbled);`;

const VERTEX_PLACE = /* glsl */ `#include <begin_vertex>
    vFx = aFx;
    vFx.w = broken;
    vHull = position;
    #ifdef STAND_IN
    vEdge = aEdge;
    #endif
    if (broken > 0.) {
        float out1 = 1. - pow(1. - broken, 2.4);
        vec3 away = normalize(aChunk + vec3(.001, .12, 0.)) * (.55 + .16 * rate);
        float size = 1. - smoothstep(.45, 1., broken);
        transformed = aChunk + turnAbout(position - aChunk, tumble, tumbled) * size;
        transformed += away * out1 * 1.5;
    }`;

const FRAGMENT_HEAD = /* glsl */ `
    uniform vec3 uRim, uAccent, uWash;
    uniform vec4 uGlow; // rim, spill, studio, wash
    uniform float uTime, uDim, uSolid, uHurt;
    uniform vec3 uEngines[${ENGINES}];
    uniform vec4 uWounds[${WOUNDS}];
    // The same over a triangle, but not \`flat\`: some drivers rebuild a whole hull's indices for it.
    centroid varying vec4 vFx;
    centroid varying vec3 vHull;
    #ifdef STAND_IN
    centroid varying vec3 vEdge;
    #endif
    ${NOISE_GLSL}`;

/** Multisampling carries three's own varyings a little outside a sliver of a triangle, where the
 *  lighting can go wild; nothing on a hull is this bright. */
const FRAGMENT_OUT = /* glsl */ `outgoingLight = clamp(outgoingLight, vec3(0.), vec3(60.));
    #include <opaque_fragment>`;

const FRAGMENT_CUT = /* glsl */ `#include <clipping_planes_fragment>
    float grown = vFx.y > 1. ? vFx.y - 1. : vFx.y;
    bool changing = abs(vFx.y - 1.) > .0005;
    float fresh = 0.;
    if (changing) {
        fresh = vHull.z - mix(1.15, -1.15, grown) - (vnoise(vHull * 14.) - .5) * .16;
        if (vFx.y < 1. ? fresh < 0. : fresh > 0.) discard;
    }
    #ifdef STAND_IN
    float hologram = 1. - uSolid;
    vec3 wide = max(fwidth(vEdge), 1e-4);
    vec3 rim3 = 1. - smoothstep(wide * .6, wide * 1.7, vEdge);
    float wire = max(rim3.x, max(rim3.y, rim3.z));
    // Lines that sink through the hull; too fine to tell apart far away, they are left out there.
    float beam = vHull.y * 34. + uTime * 1.6;
    float fine = 1. - smoothstep(.2, .7, fwidth(beam));
    float scan = step(.62, fract(beam)) * fine;
    if (hologram > .5 && wire < .12 && scan < .5) discard;
    #endif`;

/** Light of its own, like a model on a photographer's table: a warm key from above left, seen
 *  from the camera, a sheen off the edges that face up, and the engines' light on the stern. */
const FRAGMENT_LIGHT = /* glsl */ `#include <lights_fragment_end>
    {
        vec3 V = normalize(vViewPosition), L = normalize(vec3(-.55, .72, .42)), H = normalize(L + V);
        vec3 base = diffuseColor.rgb, key = vec3(1., .95, .88) * uGlow.z * (1. - .65 * uDim);
        float left = 1. - .6 * uDim;
        reflectedLight.indirectDiffuse *= .5 * left;
        reflectedLight.directDiffuse *= .55 * left;
        reflectedLight.indirectSpecular *= .8 * left;
        reflectedLight.directSpecular *= .7 * left;
        float lit = max(dot(normal, L), 0.), shine = max(dot(normal, H), 0.);
        reflectedLight.directDiffuse += base * lit * sqrt(lit) * key * .34;
        reflectedLight.directSpecular += mix(vec3(.18), base * 1.6 + .1, metalnessFactor)
            * pow(shine, mix(110., 14., roughnessFactor)) * key * .75;
        float edge = 1. - clamp(dot(normal, V), 0., 1.);
        totalEmissiveRadiance += mix(uRim, vec3(1.), .35) * edge * edge * smoothstep(-.1, .85, normal.y)
            * .5 * uGlow.z * (1. - .7 * uDim);
        if (uGlow.y > 0.) {
            float spill = 0.;
            for (int i = 0; i < ${ENGINES}; i++) {
                vec3 d = vHull - uEngines[i];
                spill += exp(-dot(d, d) * 45.);
            }
            totalEmissiveRadiance += uAccent * uAccent * min(spill, 1.4) * (base + .08) * uGlow.y;
        }
        if (uGlow.w > 0.) {
            // A docked upgrade: its colour runs the length of the hull and stays on the edges.
            float run = fract(vHull.z * .32 - uTime * .55);
            float band = smoothstep(.55, 1., run) * smoothstep(0., .05, 1. - run);
            totalEmissiveRadiance += uWash * uGlow.w * (edge * edge * edge * 1.1 + band * (base * 2.4 + .05) + base * .12);
        }
    }`;

const FRAGMENT_GLOW = /* glsl */ `#include <emissivemap_fragment>
    {
        // Clamped: a hair above 1 would make pow() return NaN, which bloom spreads.
        float facing = clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.);
        float rimmed = 1. - facing;
        // In the dark the outline is three times as bright and much finer, so the plates stay dark.
        float fine = rimmed * rimmed * rimmed;
        totalEmissiveRadiance += uRim * uGlow.x * mix(fine, fine * fine * 3., uDim);
        totalEmissiveRadiance += vec3(1., .93, .85) * vFx.x * 1.6 * rimmed * sqrt(rimmed);
        if (changing) totalEmissiveRadiance += uAccent * 6. * (1. - smoothstep(0., .16, abs(fresh)));
        #ifdef STAND_IN
        if (hologram > .001) {
            float sweep = exp(-8. * abs(fract(vHull.z * .5 - uTime * .45) - .5));
            vec3 light = uAccent + .06;
            totalEmissiveRadiance = mix(totalEmissiveRadiance,
                light * (wire * 2.4 + scan * .16 + rimmed * rimmed * .5) * (.65 + sweep * .9), hologram);
            diffuseColor.rgb *= 1. - hologram;
        }
        #endif
        float heat = vFx.z;
        float wound = 0.;
        if (uHurt > 0.) for (int i = 0; i < ${WOUNDS}; i++) {
            if (uWounds[i].w > 0.) wound = max(wound, 1. - smoothstep(.1, .34, distance(vHull, uWounds[i].xyz)));
        }
        heat = max(heat, wound);
        if (heat > .01) {
            // Cracks run where one noise crosses its middle; another decides how far they have got.
            vec3 at = vHull * 8. + vnoise(vHull * 5.) * 1.4;
            float line = abs(vnoise(at) - .5);
            float reach = smoothstep(.0, .22, heat * 1.15 - vnoise(vHull * 2.6 + 9.));
            float crack = (1. - smoothstep(.0, .012 + .02 * heat, line)) * reach;
            float around = (1. - smoothstep(.0, .06 + .07 * heat, line)) * reach;
            float flicker = .7 + .5 * vnoise(vHull * 6. + vec3(0., 0., uTime * 2.6));
            float cooling = max(1. - smoothstep(.05, .7, vFx.w), .12);
            totalEmissiveRadiance += (vec3(3.4, 1.05, .22) * crack + vec3(.5, .05, .008) * around) * flicker * cooling;
            diffuseColor.rgb *= 1. - .75 * around * min(1., heat * 1.5);
        }
        if (vFx.w > 0.) {
            // Torn open: the inside of every chunk is molten.
            float inner = gl_FrontFacing ? .08 : 1.;
            float burn = vnoise(vHull * 7. + vec3(0., 0., uTime * .7));
            totalEmissiveRadiance += mix(vec3(.9, .07, .01), vec3(2.6, .85, .2), burn * burn)
                * (1. - smoothstep(.05, .7, vFx.w)) * inner * 1.2;
        }
    }`;

function hullMaterial(asset: ShipAsset, uniforms: Record<string, THREE.IUniform>) {
    const material = new THREE.MeshStandardMaterial({ ...asset.surface, side: THREE.DoubleSide });
    if (!asset.official) material.defines = { ...material.defines, STAND_IN: '' };
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
            .replace('#include <beginnormal_vertex>', VERTEX_NORMAL)
            .replace('#include <begin_vertex>', VERTEX_PLACE);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
            .replace('#include <clipping_planes_fragment>', FRAGMENT_CUT)
            .replace('#include <emissivemap_fragment>', FRAGMENT_GLOW)
            .replace('#include <lights_fragment_end>', FRAGMENT_LIGHT)
            .replace('#include <opaque_fragment>', FRAGMENT_OUT);
    };
    // Every hull shares one program per set of texture maps.
    material.customProgramCacheKey = () => 'assault-hull';
    return material;
}

/** Draws up to `capacity` copies of one ship in one call. Refill it every frame: `begin`, `add`
 *  for each ship, `end`. */
export class ShipBatch {
    readonly mesh: THREE.InstancedMesh;
    readonly glow: HullGlow = {
        rim: new THREE.Color(0xffffff),
        rimPower: 0.4,
        accent: new THREE.Color(),
        spill: 0,
        studio: 1,
        lamps: 1.8,
        dark: 1,
        wash: new THREE.Color(),
        washPower: 0,
        solid: 1,
        wounds: Array.from({ length: WOUNDS }, () => new THREE.Vector4(0, 0, 0, 0)),
    };
    private readonly fx: THREE.InstancedBufferAttribute;
    private readonly seeds: THREE.InstancedBufferAttribute;
    private readonly strengths = new THREE.Vector4();
    private readonly uniforms: Record<string, THREE.IUniform>;
    private readonly material: THREE.MeshStandardMaterial;
    private readonly geometry: THREE.BufferGeometry;
    private count = 0;

    constructor(
        readonly asset: ShipAsset,
        private readonly capacity: number
    ) {
        const { engines } = asset;
        this.uniforms = {
            uRim: { value: this.glow.rim },
            uAccent: { value: this.glow.accent },
            uWash: { value: this.glow.wash },
            uGlow: { value: this.strengths },
            uTime: { value: 0 },
            uDim: { value: 0 },
            uSolid: { value: 1 },
            uHurt: { value: 0 },
            // A ship with fewer engines has its last one listed again, far away.
            uEngines: {
                value: Array.from(
                    { length: ENGINES },
                    (_, i) => engines[i] ?? new THREE.Vector3(99, 99, 99)
                ),
            },
            uWounds: { value: this.glow.wounds },
        };
        // Shares the hull's vertex buffers; the per-ship attributes are its own.
        this.geometry = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(asset.geometry.attributes)) {
            this.geometry.setAttribute(name, attribute);
        }
        this.fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        this.seeds = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
        this.fx.setUsage(THREE.DynamicDrawUsage);
        this.seeds.setUsage(THREE.DynamicDrawUsage);
        this.geometry.setAttribute('aFx', this.fx);
        this.geometry.setAttribute('aSeed', this.seeds);
        this.material = hullMaterial(asset, this.uniforms);
        this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.mesh.visible = false;
    }

    /** `dim` is `Frame.dim`. */
    begin(time: number, dim = 0): void {
        const { glow, uniforms } = this;
        this.count = 0;
        // Wrapped, or the noise that it moves through would lose its precision.
        uniforms.uTime.value = time % 1000;
        uniforms.uDim.value = dim * glow.dark;
        uniforms.uSolid.value = glow.solid;
        uniforms.uHurt.value = glow.wounds.some((w) => w.w > 0) ? 1 : 0;
        this.strengths.set(glow.rimPower, glow.spill, glow.studio, glow.washPower);
        this.material.emissiveIntensity = glow.lamps;
    }

    add(matrix: THREE.Matrix4, condition: Partial<ShipCondition> = WHOLE, seed = 0): void {
        if (this.count >= this.capacity) return;
        const i = this.count++;
        const { flash = 0, presence = 1, heat = 0, broken = 0 } = condition;
        this.mesh.setMatrixAt(i, matrix);
        this.fx.setXYZW(i, flash, presence, heat, broken);
        this.seeds.setX(i, seed);
    }

    end(): void {
        this.mesh.count = this.count;
        this.mesh.visible = this.count > 0;
        if (this.count === 0) return;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.fx.needsUpdate = true;
        this.seeds.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.dispose();
        this.material.dispose();
        this.geometry.dispose();
    }
}
