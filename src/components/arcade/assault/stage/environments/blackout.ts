import * as THREE from 'three';
import type { Frame } from '../contracts';

/** Share of its light the scenery keeps in the deepest dark. The stage lowers the baked sky, the
 *  sun and the image-based light along the same line, so a surface that fades into the sky has
 *  to multiply what it reads from it by `Blackout.light`. */
const DARKEST = 0.2;

export interface Blackout {
    /** Light left, from 1 down to `DARKEST`, straight along `Frame.dim`. */
    readonly light: { value: number };
    /**
     * 0..1: how far the sector's own set piece has run (a sunset, an eclipse, a power cut). It
     * stays at 0 while the picture is only dimmed as a backdrop (`Frame.dim` up to a half).
     */
    readonly event: { value: number };
    /** 0..1 while `event` moves, either way: for power that stutters as it fails and returns. */
    readonly unrest: { value: number };
    /** `steady` keeps `unrest` at 0, as reduced motion does. */
    update(frame: Frame, steady?: boolean): void;
}

/**
 * Turns `Frame.dim` into what a sector's shaders need. The set piece takes at least `seconds`
 * to run, whatever pace the light falls at, and runs backwards when the light comes back.
 */
export function createBlackout(seconds: number): Blackout {
    const light = { value: 1 };
    const event = { value: 0 };
    const unrest = { value: 0 };
    let started = false;
    return {
        light,
        event,
        unrest,
        update(frame, steady = false) {
            light.value = 1 - (1 - DARKEST) * frame.dim;
            const target = THREE.MathUtils.smoothstep(frame.dim, 0.5, 0.8);
            const step = started ? frame.dt / seconds : 1;
            const move = THREE.MathUtils.clamp(target - event.value, -step, step);
            event.value += move;
            const moving = started && !steady && !frame.reducedMotion && Math.abs(move) > 1e-5;
            unrest.value += ((moving ? 1 : 0) - unrest.value) * Math.min(1, frame.dt * 8);
            started = true;
        },
    };
}
