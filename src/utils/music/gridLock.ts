import { TRACK_BEATS, TRACK_SOUND } from './beats';
import type { SynthwaveTrack } from './synthwaveMusic';

/**
 * Finds how far a media element's reported position is from what it really plays. Browsers start
 * an mp3, and land a seek in one, up to a few frames (26 ms each) from the position they report,
 * and each does so differently; a note played on the reported grid is then audibly beside the
 * beat.
 *
 * It listens to the hats: the rises of the track's level above a few kHz, folded over a
 * sixteenth, pile up where the sixteenths are. Two windows in a row must agree before it answers,
 * and a window that is quiet or has no one clear pile says nothing.
 */
export interface GridLock {
    /** The next stretch of the track above a few kHz: `samples` from index `from`, the first of
     *  them `at` seconds into the track as reported. */
    push(samples: Float32Array, from: number, sampleRate: number, at: number): void;
    /** Seconds to add to the reported position, or null while it is not known. */
    readonly skew: number | null;
}

const BLOCK_SECONDS = 0.002;
const WINDOW_SECONDS = 4;
/** What a window needs to be believed: its mean level, how far the pile's top stands above its
 *  mean, and how high the next best place may reach against the top. */
const FLOOR = 0.003;
const CONTRAST = 3;
const RUNNER_UP = 0.6;
/** The runner-up is looked for this many blocks away from the top. */
const SHOULDER = 5;
const AGREE_SECONDS = 0.006;
/** Anything further off is a misreading: it is close to half a sixteenth, where early and late
 *  look alike. */
const MAX_SKEW = 0.045;

export function createGridLock(track: SynthwaveTrack): GridLock {
    const sixteenth = 15 / TRACK_BEATS[track].bpm;
    const first = TRACK_BEATS[track].firstBeat + TRACK_SOUND[track].attack;
    const bins = Math.round(sixteenth / BLOCK_SECONDS);
    const pile = new Float64Array(bins);
    let level = -1;
    let block = -1;
    let energy = 0;
    let count = 0;
    let blocks = 0;
    let loudness = 0;
    let candidate: number | null = null;
    let skew: number | null = null;

    const height = (i: number) =>
        0.25 * pile[(i + bins - 1) % bins] + 0.5 * pile[i] + 0.25 * pile[(i + 1) % bins];

    /** Where the hats are against the grid, or null when this window does not say. */
    const read = (): number | null => {
        if (loudness / blocks < FLOOR) return null;
        let sum = 0;
        let best = 0;
        for (let i = 0; i < bins; i++) {
            sum += pile[i];
            if (height(i) > height(best)) best = i;
        }
        const top = height(best);
        if (top < (CONTRAST * sum) / bins) return null;
        for (let i = SHOULDER; i <= bins - SHOULDER; i++) {
            if (height((best + i) % bins) > RUNNER_UP * top) return null;
        }
        const phase = (best / bins) * sixteenth;
        const late = phase > sixteenth / 2 ? phase - sixteenth : phase;
        return Math.abs(late) <= MAX_SKEW ? late : null;
    };

    const judge = () => {
        const late = read();
        if (late !== null && candidate !== null && Math.abs(late - candidate) < AGREE_SECONDS) {
            // The hats come early by as much as the reported position runs late.
            skew = -(late + candidate) / 2;
        }
        candidate = late;
        pile.fill(0);
        blocks = 0;
        loudness = 0;
    };

    /** Ends the block being filled; `next` is the one that follows. */
    const close = (next: number) => {
        const now = Math.sqrt(energy / count);
        // A gap in what was heard is not a rise.
        const joined = next === block + 1;
        if (level >= 0 && joined && now > level) {
            const phase = (block * BLOCK_SECONDS - first) / sixteenth;
            const bin = Math.floor((phase - Math.floor(phase)) * bins);
            pile[Math.min(bins - 1, bin)] += now - level;
        }
        level = joined ? now : -1;
        loudness += now;
        blocks++;
        if (blocks * BLOCK_SECONDS >= WINDOW_SECONDS) judge();
    };

    return {
        get skew() {
            return skew;
        },
        push(samples, from, sampleRate, at) {
            for (let i = from; i < samples.length; i++) {
                const next = Math.floor((at + (i - from) / sampleRate) / BLOCK_SECONDS);
                if (next !== block) {
                    if (count > 0) close(next);
                    block = next;
                    energy = 0;
                    count = 0;
                }
                energy += samples[i] * samples[i];
                count++;
            }
        },
    };
}
