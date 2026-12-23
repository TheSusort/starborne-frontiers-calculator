import type * as THREE from 'three';

/**
 * What the parts of the Frontier Assault stage agree on. World space is the simulation's (see
 * `utils/arcade/assault/types.ts`): the ship flies on the plane z = 0 within about ±14 in x and
 * ±8 in y, everything ahead has a negative z, and the scenery streams towards +z at
 * `Frame.speed`. The chase camera sits near (0, 2.3, 11.5) and looks down -z.
 */

export type QualityTier = 'low' | 'medium' | 'high';

export interface StageContext {
    renderer: THREE.WebGLRenderer;
    quality: QualityTier;
    /** The sector's accent colour, 0xrrggbb. */
    accent: number;
    reducedMotion: boolean;
    /** Keeps large bright changes slow and small, whatever `reducedMotion` says. */
    reduceFlashes: boolean;
}

/** One drawn frame. `dt` follows the game's slow motion; `time` is its running sum. */
export interface Frame {
    time: number;
    dt: number;
    /** 0..1, peaking on every beat of the music and highest on the bar's first; 0 without music. */
    beat: number;
    /** World units the ship covers per second right now; it surges far above cruise in a warp. */
    speed: number;
    /** Running sum of `speed * dt`: scroll scenery by this. */
    distance: number;
    camera: THREE.PerspectiveCamera;
    playerX: number;
    playerY: number;
    reducedMotion: boolean;
    /** 0..1: how far the scenery has gone dark while an enraged boss fights. At 1 an environment
     *  shows a fifth of its light; ships, shots and effects keep theirs. */
    dim: number;
}

/** How the rest of the stage is lit and graded while an environment is up. Colours are 0xrrggbb. */
export interface EnvironmentLook {
    /** Unit vector from the ship towards the key light. */
    sunDirection: readonly [number, number, number];
    sunColor: number;
    sunIntensity: number;
    /** A second light from behind and below that separates hulls from the backdrop. */
    rimColor: number;
    rimIntensity: number;
    /** Strength of the baked sky as image-based light. */
    skyLight: number;
    fogColor: number;
    /** `FogExp2` density; 0.002 is faint, 0.008 swallows things 250 units away. */
    fogDensity: number;
    grade: Partial<Grade>;
}

export interface Grade {
    exposure: number;
    bloom: number;
    contrast: number;
    saturation: number;
    /** Tints multiplied into the dark and the bright end of the picture. */
    shadows: readonly [number, number, number];
    highlights: readonly [number, number, number];
}

/** A sector's scenery. */
export interface Environment {
    /** Everything it draws except the sky; the stage adds it to the scene. */
    group: THREE.Group;
    /** The baked sky (see `bakeSky`): the scene's background and its image-based light. */
    sky: THREE.CubeTexture;
    look: EnvironmentLook;
    update(frame: Frame): void;
    /** Frees every geometry, material, texture and render target it made, the sky included. */
    dispose(): void;
}

export type EnvironmentFactory = (ctx: StageContext) => Environment;
