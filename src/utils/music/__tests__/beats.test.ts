import { describe, expect, it } from 'vitest';
import {
    BEATS_PER_BAR,
    beatPulse,
    DEFAULT_KEY,
    gridSeconds,
    nextOnGrid,
    noteHz,
    OFF_BAR_PEAK,
    PULSE_DECAY,
    strikeSeconds,
    TRACK_BEATS,
    TRACK_SOUND,
    trackGain,
} from '../beats';
import { SYNTHWAVE_TRACKS } from '../synthwaveMusic';

const grid = { bpm: 120, firstBeat: 0.5 };
/** Seconds per beat at 120 bpm. */
const BEAT = 0.5;

describe('beatPulse', () => {
    it('peaks at 1 on the bar’s first beat and lower on the others', () => {
        expect(beatPulse(0.5, grid, true)).toBeCloseTo(1);
        expect(beatPulse(0.5 + BEAT, grid, true)).toBeCloseTo(OFF_BAR_PEAK);
        expect(beatPulse(0.5 + 3 * BEAT, grid, true)).toBeCloseTo(OFF_BAR_PEAK);
        expect(beatPulse(0.5 + BEATS_PER_BAR * BEAT, grid, true)).toBeCloseTo(1);
    });

    it('decays through the beat', () => {
        const early = beatPulse(0.5 + 0.1 * BEAT, grid, true);
        const late = beatPulse(0.5 + 0.9 * BEAT, grid, true);
        expect(early).toBeCloseTo(Math.exp(-PULSE_DECAY * 0.1));
        expect(late).toBeLessThan(early);
        expect(late).toBeLessThan(0.01);
    });

    it('is 0 before the first beat, with the music off or without a grid', () => {
        expect(beatPulse(0.49, grid, true)).toBe(0);
        expect(beatPulse(0.5, grid, false)).toBe(0);
        expect(beatPulse(0.5, undefined, true)).toBe(0);
        expect(beatPulse(NaN, grid, true)).toBe(0);
    });

    it('has a grid for every track', () => {
        for (const track of SYNTHWAVE_TRACKS) {
            const g = TRACK_BEATS[track];
            expect(g.bpm).toBeGreaterThan(60);
            expect(g.firstBeat).toBeGreaterThanOrEqual(0);
            expect(g.firstBeat).toBeLessThan((BEATS_PER_BAR * 60) / g.bpm);
        }
    });
});

describe('playing along with a track', () => {
    const TRACK = '/audio/disco4.mp3';
    const beat = 60 / TRACK_BEATS[TRACK].bpm;
    const first = TRACK_BEATS[TRACK].firstBeat + TRACK_SOUND[TRACK].attack;

    it('knows every track’s sound, in notes that all go together', () => {
        for (const track of SYNTHWAVE_TRACKS) {
            const { root, cents, scale, attack, lufs } = TRACK_SOUND[track];
            expect(root).toBeGreaterThanOrEqual(0);
            expect(root).toBeLessThan(12);
            expect(Math.abs(cents)).toBeLessThanOrEqual(50);
            expect(scale[0]).toBe(0);
            // The scale carries on into the next octave.
            [...scale, 12].reduce((below, note) => {
                expect(note - below).toBeGreaterThan(1);
                return note;
            });
            // Closer to its own sixteenth than to a neighbour.
            expect(Math.abs(attack)).toBeLessThan(60 / TRACK_BEATS[track].bpm / 8);
            expect(lufs).toBeLessThan(0);
        }
    });

    it('counts notes up the scale from the root nearest a pitch', () => {
        const key = { root: 9, cents: 0, scale: [0, 3, 5, 7, 10] };
        expect(noteHz(key, 0, 69)).toBeCloseTo(440);
        expect(noteHz(key, 5, 69)).toBeCloseTo(880);
        expect(noteHz(key, -5, 69)).toBeCloseTo(220);
        expect(noteHz(key, 3, 69)).toBeCloseTo(440 * 2 ** (7 / 12));
        expect(noteHz(key, -1, 69)).toBeCloseTo(440 * 2 ** (-2 / 12));
        // From half an octave below the pitch to just under half an octave above.
        for (let around = 40; around < 100; around++) {
            const away = 12 * Math.log2(noteHz(key, 0, around) / noteHz(key, 0, 69)) + 69 - around;
            expect(away).toBeGreaterThanOrEqual(-6.001);
            expect(away).toBeLessThan(6);
        }
        expect(noteHz({ ...key, cents: 50 }, 0, 69)).toBeCloseTo(440 * 2 ** (0.5 / 12));
        expect(noteHz(DEFAULT_KEY, 0, 62)).toBeCloseTo(293.66, 1);
    });

    it('finds the next line of the grid, and stays on one it is given', () => {
        expect(nextOnGrid(TRACK, first, 4)).toBeCloseTo(first);
        expect(nextOnGrid(TRACK, first + 0.001, 4)).toBeCloseTo(first + beat / 4);
        expect(nextOnGrid(TRACK, first + 0.001, 1 / BEATS_PER_BAR)).toBeCloseTo(first + 4 * beat);
        expect(nextOnGrid(TRACK, first + 17.3 * beat, 1)).toBeCloseTo(first + 18 * beat);
        // Before the first bar the grid is already there.
        expect(nextOnGrid(TRACK, 0, 4)).toBeGreaterThanOrEqual(0);
        for (let i = 0; i < 500; i++) {
            const line = nextOnGrid(TRACK, i * 0.37, 8);
            expect(nextOnGrid(TRACK, line, 8)).toBeCloseTo(line, 6);
        }
    });

    it('spaces a salvo in thirty-seconds of what plays', () => {
        const clock = { track: TRACK, time: 5, playing: true } as const;
        expect(gridSeconds(clock)).toBeCloseTo(beat / 8);
        expect(gridSeconds({ ...clock, playing: false })).toBe(0.05);
        expect(gridSeconds({ ...clock, playing: false }, 0.08)).toBe(0.08);
    });

    it('moves a blow to the downbeat within reach, else to the nearest beat', () => {
        const clock = { track: TRACK, time: 5, playing: true } as const;
        const bar = 4 * beat;
        expect(strikeSeconds(clock, 1.3, 1.1)).toBeCloseTo(1.3);
        expect(strikeSeconds(clock, 0.1, 1.9)).toBeCloseTo(0.1 + bar);
        // The downbeat is too far either way: a beat before or after it does.
        expect(strikeSeconds(clock, 0.1, 1.1)).toBeCloseTo(0.1 + 2 * beat);
        expect(strikeSeconds(clock, 1.9, 1.1, 0.3)).toBeCloseTo(1.9 - 2 * beat);
        for (let untilBar = 0; untilBar < bar; untilBar += 0.05) {
            const at = strikeSeconds(clock, untilBar, 1.1);
            expect(Math.abs(at - 1.1)).toBeLessThanOrEqual(0.5);
            const beats = (at - untilBar) / beat;
            expect(beats).toBeCloseTo(Math.round(beats));
        }
        expect(strikeSeconds(clock, null, 1.1)).toBe(1.1);
        expect(strikeSeconds({ ...clock, playing: false }, 1, 1.1)).toBe(1.1);
    });

    it('brings every track to one loudness', () => {
        for (const track of SYNTHWAVE_TRACKS) {
            const loudness = TRACK_SOUND[track].lufs + 20 * Math.log10(trackGain(track, -24));
            expect(loudness).toBeCloseTo(-24);
        }
    });
});
