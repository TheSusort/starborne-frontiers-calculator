import * as THREE from 'three';
import type { Frame } from '../contracts';

/** Strength of a front sent off by a beat that does not open a bar. */
const OFF_BAR = 0.36;
/** The front the scenery sends off by itself while there is no music. */
const IDLE = 0.6;
const IDLE_SECONDS = 1.9;
/** Peaks above this open a bar: `Frame.beat` never climbs so high on the others. */
const BAR_PEAK = 0.6;

export interface BeatWaves {
    /** Fronts on their way: x how far each has come, y its strength, 0..1. */
    readonly fronts: { value: THREE.Vector2[] };
    /** 1 as a bar opens, dying away through it. */
    readonly bar: { value: number };
    update(frame: Frame, calm: boolean): void;
}

export interface BeatWaveOptions {
    /** How many fronts can be under way at once. */
    count: number;
    from: number;
    reach: number;
    /** Units per second at a flight speed. */
    pace(speed: number): number;
    /** Share of a front's strength that is lost per second. */
    fade: number;
}

/** Fronts of light that set off on the music's beats and travel through the scenery. */
export function createBeatWaves(options: BeatWaveOptions): BeatWaves {
    const fronts = {
        value: Array.from({ length: options.count }, () => new THREE.Vector2(options.reach, 0)),
    };
    const bar = { value: 0 };
    let next = 0;
    let last = 0;
    let quiet = 0;
    return {
        fronts,
        bar,
        update({ beat, dt, speed }, calm) {
            quiet += dt;
            const struck = beat > 0.2 && beat > last + 0.1;
            last = beat;
            bar.value *= Math.exp(-dt * 2.6);
            if (struck || quiet > IDLE_SECONDS) {
                const strength = !struck ? IDLE : beat > BAR_PEAK ? 1 : OFF_BAR;
                if (strength === 1) bar.value = calm ? 0.3 : 1;
                fronts.value[next].set(options.from, strength * (calm ? 0.35 : 1));
                next = (next + 1) % options.count;
                quiet = 0;
            }
            for (const front of fronts.value) {
                if (front.y <= 0) continue;
                front.x += dt * options.pace(speed);
                front.y *= Math.exp(-dt * options.fade);
                if (front.x > options.reach) front.y = 0;
            }
        },
    };
}
