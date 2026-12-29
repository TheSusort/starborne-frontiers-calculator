import type { MusicClock, SynthwaveTrack } from './synthwaveMusic';

/** A track's beat grid: its tempo and the time of its first bar's downbeat, in seconds. */
export interface BeatGrid {
    bpm: number;
    firstBeat: number;
}

export const BEATS_PER_BAR = 4;

/**
 * Measured from the mp3s: the tempo that keeps the kick in phase over the whole track (each
 * holds within a few ms from the first bar to the last), and the downbeat as the strongest of
 * the bar's four beats.
 */
export const TRACK_BEATS: Record<SynthwaveTrack, BeatGrid> = {
    '/audio/disco.mp3': { bpm: 108, firstBeat: 0.049 },
    '/audio/disco2.mp3': { bpm: 100, firstBeat: 1.108 },
    '/audio/disco3.mp3': { bpm: 135, firstBeat: 1.183 },
    '/audio/disco4.mp3': { bpm: 122, firstBeat: 1.076 },
};

/** What a sound needs to know of a track to be played in it. */
export interface TrackSound {
    /** The home note's pitch class, 0 = C, and how far the recording is tuned from A = 440. */
    root: number;
    cents: number;
    /** Five notes that sit in the track from its first bar to its last, as semitones above the
     *  root. No two are a semitone apart, so any of them sound together. */
    scale: readonly number[];
    /** Where the hats' sixteenths fall against `TRACK_BEATS`, in seconds. The grid's `firstBeat`
     *  follows the kick's body, which is close enough to see by but not to play by. */
    attack: number;
    /** Integrated loudness of the file. */
    lufs: number;
    /** False where the file's bit rate varies: browsers then seek up to a second off, and the
     *  position they report no longer says what is playing. */
    seeks: boolean;
}

const MINOR_PENTATONIC = [0, 3, 5, 7, 10] as const;

/**
 * Measured from the mp3s. Tuning: the mean deviation of the tonal peaks from equal temperament.
 * Root: the note the bass rests on. Scale: every scale on every root, scored by how rough a note
 * with three partials sounds against each bar's own partials; these are smoother than a random
 * pitch in over 95% of the bars, and than the same scale a semitone or 50 cents away. `disco2` is
 * the weak case: a metallic loop over a G, so far from any tuning that 50 cents up fits as well.
 */
export const TRACK_SOUND: Record<SynthwaveTrack, TrackSound> = {
    '/audio/disco.mp3': {
        root: 3,
        cents: -14,
        scale: MINOR_PENTATONIC,
        attack: -0.036,
        lufs: -9.2,
        seeks: true,
    },
    '/audio/disco2.mp3': {
        root: 7,
        cents: -5,
        scale: [0, 3, 5, 8, 10],
        attack: -0.017,
        lufs: -11.2,
        seeks: true,
    },
    '/audio/disco3.mp3': {
        root: 3,
        cents: -4,
        scale: MINOR_PENTATONIC,
        attack: 0.016,
        lufs: -5.3,
        seeks: false,
    },
    '/audio/disco4.mp3': {
        root: 10,
        cents: -5,
        scale: MINOR_PENTATONIC,
        attack: -0.013,
        lufs: -7.5,
        seeks: true,
    },
};

export type TrackKey = Pick<TrackSound, 'root' | 'cents' | 'scale'>;

/** What tuned sounds are played in while no track is. */
export const DEFAULT_KEY: TrackKey = { root: 2, cents: 0, scale: MINOR_PENTATONIC };

/** The frequency of the `step`th note of `key`'s scale, counted from the root nearest the MIDI
 *  note `around`; steps past the scale's end carry on in the next octave, negative ones below. */
export function noteHz(key: TrackKey, step: number, around: number): number {
    const size = key.scale.length;
    const s = Math.floor(step);
    const octave = Math.floor(s / size);
    const root = around + ((((key.root - around + 6) % 12) + 12) % 12) - 6;
    const note = root + octave * 12 + key.scale[s - octave * size];
    return 440 * Math.pow(2, (note - 69 + key.cents / 100) / 12);
}

/** The gain that brings a track to `lufs`. */
export function trackGain(track: SynthwaveTrack, lufs: number): number {
    return Math.pow(10, (lufs - TRACK_SOUND[track].lufs) / 20);
}

const secondsPerBeat = (track: SynthwaveTrack) => 60 / TRACK_BEATS[track].bpm;

/** The first time at or after `time` in `track` that falls on its grid of `perBeat` lines a beat:
 *  4 for sixteenths, 0.5 for half bars, 1 / BEATS_PER_BAR for downbeats. */
export function nextOnGrid(track: SynthwaveTrack, time: number, perBeat: number): number {
    const first = TRACK_BEATS[track].firstBeat + TRACK_SOUND[track].attack;
    const line = secondsPerBeat(track) / perBeat;
    // A hair of slack, so the line a caller was just given is not passed over by rounding.
    return first + Math.ceil((time - first) / line - 1e-6) * line;
}

/** A thirty-second note while music plays, else `fallback`: the gap between the launches of a
 *  salvo that rolls in time. */
export function gridSeconds(clock: MusicClock, fallback = 0.05): number {
    return clock.playing ? secondsPerBeat(clock.track) / 8 : fallback;
}

/** Seconds from now at which a blow planned for `around` seconds from now should land: on the
 *  downbeat when one is within `reach` of it, else on the beat nearest to it. `untilBar` is the
 *  time to the next downbeat; without music (null) the plan stands. */
export function strikeSeconds(
    clock: MusicClock,
    untilBar: number | null,
    around: number,
    reach = 0.5
): number {
    if (untilBar === null || !clock.playing) return around;
    const beat = secondsPerBeat(clock.track);
    const nearest = (every: number) =>
        untilBar + Math.max(0, Math.round((around - untilBar) / every)) * every;
    const bar = nearest(beat * BEATS_PER_BAR);
    if (Math.abs(bar - around) <= reach) return bar;
    // The beats before the next downbeat are on the grid as well.
    const steps = Math.round((around - untilBar) / beat);
    return Math.max(0, untilBar + steps * beat);
}

/** How fast a beat's pulse decays, per beat: `exp(-PULSE_DECAY × fraction of the beat)`. */
export const PULSE_DECAY = 6;
/** A beat's peak against the bar's first beat, which peaks at 1. */
export const OFF_BAR_PEAK = 0.55;

/**
 * The beat pulse, 0..1, `time` seconds into a track on `grid`: it peaks on each beat and decays
 * through it, highest on the bar's first beat. There is none while the music is not playing,
 * before the first beat or for a track without a grid.
 */
export function beatPulse(time: number, grid: BeatGrid | undefined, playing: boolean): number {
    if (!playing || !grid || !(time >= grid.firstBeat)) return 0;
    const beats = ((time - grid.firstBeat) * grid.bpm) / 60;
    const beat = Math.floor(beats);
    const peak = beat % BEATS_PER_BAR === 0 ? 1 : OFF_BAR_PEAK;
    return peak * Math.exp(-PULSE_DECAY * (beats - beat));
}
