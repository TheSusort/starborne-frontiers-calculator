import type { StageContext } from '../contracts';
import type { Beams } from './beams';
import type { Bursts } from './bursts';
import type { FxUniforms } from './instancing';
import type { Sparks } from './sparks';
import type { Sprites } from './sprites';
import type { Streaks } from './streaks';

/** What the parts of the combat effects draw with. The batches are refilled every frame. */
export interface FxKit {
    ctx: StageContext;
    uniforms: FxUniforms;
    bursts: Bursts;
    sparks: Sparks;
    beams: Beams;
    /** Streaks and shapes of the player's side. */
    friendly: Streaks;
    lights: Sprites;
    /** The hostile side's, drawn over everything else. */
    hostile: Streaks;
    orbs: Sprites;
}

/** Whether nothing should strobe or flicker. Read it where it is used: the player may change
 *  either flag in the middle of a run. */
export const isCalm = (ctx: StageContext): boolean => ctx.reducedMotion || ctx.reduceFlashes;

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Repeatable noise, -1..1: what it shapes holds still between frames. */
export const wild = (n: number): number => {
    const s = Math.sin(n * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
};

/** The same, running smoothly from one whole `n` to the next. */
export const smoothWild = (n: number, seed: number): number => {
    const i = Math.floor(n);
    const f = n - i;
    const a = wild(seed + i);
    return a + (wild(seed + i + 1) - a) * f * f * (3 - 2 * f);
};
