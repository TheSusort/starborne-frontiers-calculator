import { describe, expect, it } from 'vitest';
import { nextOnGrid, TRACK_BEATS } from '../beats';
import { createGridLock } from '../gridLock';
import type { SynthwaveTrack } from '../synthwaveMusic';

const RATE = 8000;
const TRACK: SynthwaveTrack = '/audio/disco.mp3';

/** Noise with a hat on every sixteenth of `track`, from `from` seconds in. `hats` 0 leaves the
 *  noise alone. */
function sound(track: SynthwaveTrack, from: number, seconds: number, hats = 1) {
    const out = new Float32Array(Math.round(seconds * RATE));
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < out.length; i++) out[i] = random() * 0.02;
    const sixteenth = 15 / TRACK_BEATS[track].bpm;
    for (let t = nextOnGrid(track, from, 4); t < from + seconds; t += sixteenth) {
        const start = Math.round((t - from) * RATE);
        for (let i = 0; i < 0.03 * RATE; i++) {
            if (start + i >= out.length) break;
            out[start + i] += hats * random() * 0.5 * Math.exp(-i / (0.006 * RATE));
        }
    }
    return out;
}

/** Feeds it as a frame loop does, `late` seconds behind what the browser reports. */
function listen(track: SynthwaveTrack, samples: Float32Array, from: number, late: number) {
    const lock = createGridLock(track);
    const size = 512;
    for (let end = size; end < samples.length && lock.skew === null; end += 133) {
        const window = samples.slice(end - size, end);
        lock.push(window, size - 133, RATE, from + (end - 133) / RATE + late);
    }
    return lock.skew;
}

describe('grid lock', () => {
    it('finds how far the reported position is off', () => {
        const samples = sound(TRACK, 20, 20);
        for (const late of [0, 0.026, -0.026, 0.012]) {
            expect(listen(TRACK, samples, 20, late)).toBeCloseTo(-late, 2);
        }
    });

    it('says nothing without hats to go by', () => {
        expect(listen(TRACK, sound(TRACK, 20, 20, 0), 20, 0.026)).toBeNull();
    });

    it('waits while a track is still fading in', () => {
        const quiet = sound(TRACK, 20, 20).map((v) => v * 0.02);
        expect(listen(TRACK, quiet, 20, 0.026)).toBeNull();
    });

    it('does not trust a reading that is nearly half a sixteenth off', () => {
        expect(listen(TRACK, sound(TRACK, 20, 20), 20, 0.06)).toBeNull();
    });
});
