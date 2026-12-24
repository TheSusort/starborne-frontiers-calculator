import {
    DEFAULT_KEY,
    nextOnGrid,
    TRACK_BEATS,
    TRACK_SOUND,
    trackGain,
    type TrackKey,
} from '../../../utils/music/beats';
import { createGridLock, type GridLock } from '../../../utils/music/gridLock';
import {
    getSynthwaveMusic,
    trackTitleOf,
    type MusicClock,
    type MusicController,
    type SynthwaveTrack,
} from '../../../utils/music/synthwaveMusic';
import { DEFAULT_SETTINGS } from './ui/settings';

/**
 * The soundtrack inside the game's sound graph, so it can duck, filter and stop with the action
 * and so tuned sounds can be played on its beat.
 *
 * It plays on its own `<audio>` element. The first time it plays it takes track and position over
 * from the app's shared player, which it pauses, and `dispose` hands both back. The shared
 * player's own element never enters a graph: an element that does can never leave it. Without Web
 * Audio everything here falls back to that shared player, unfiltered.
 *
 * Signal path: element -> loudness trim -> highpass -> lowpass -> mood and volume -> duck -> out.
 */

/** What the music follows. */
export interface MusicMood {
    stasis: boolean;
    /** 1..8: the higher, the brighter. */
    multiplier: number;
    /** Share of the hull left, 0..1. */
    hull: number;
    /** A menu is up: the pause or the draft. */
    paused: boolean;
    warp: boolean;
}

/** The part the game talks to. */
export interface AssaultMusic {
    /** Call from a user gesture, or the browser may refuse to play. */
    start(): void;
    stop(): void;
    next(): void;
    /** Writes the position of what is heard right now into `out` and returns it. */
    clock(out: MusicClock): MusicClock;
    readonly title: string;
    setMood(mood: Partial<MusicMood>): void;
    /** Seconds to the next downbeat, or null while nothing plays. A sound started then is on it. */
    untilBar(): number | null;
}

/** The part the sound effects use as well. */
export interface MusicEngine extends AssaultMusic {
    /** Puts the music into a graph; `out` is where it joins the mix. */
    attach(ctx: BaseAudioContext, out: AudioNode): void;
    /** Tries again what the browser refused outside a gesture. */
    prime(): void;
    /** Once a frame. */
    tick(): void;
    readonly key: TrackKey;
    /** Seconds per beat, or null while there is no beat to play on. */
    readonly beat: number | null;
    /** The context time of the first grid line at or after `after`, `perBeat` lines to a beat;
     *  null while there is no beat to play on. */
    nextLine(after: number, perBeat: number): number | null;
    /** Down to `depth` for `seconds`, then back up. */
    duck(depth: number, seconds: number): void;
    /** The bass drops out until `release`. */
    holdBreath(): void;
    release(): void;
    /** Winds down like a tape losing its motor, then stays silent until `revive`. */
    tapeStop(): void;
    revive(): void;
    setVolume(volume: number): void;
    setEnabled(on: boolean): void;
    /** Under a pause. */
    setHeld(on: boolean): void;
    /** Stops where it is, for a hidden page, and carries on. */
    setAsleep(on: boolean): void;
    dispose(): void;
}

/** The slice of `HTMLAudioElement` the music drives; tests supply a fake. */
export interface MusicElement {
    src: string;
    preload: string;
    currentTime: number;
    playbackRate: number;
    preservesPitch?: boolean;
    readonly paused: boolean;
    play(): Promise<void> | void;
    pause(): void;
    addEventListener(type: MusicElementEvent, listener: () => void): void;
    removeEventListener(type: MusicElementEvent, listener: () => void): void;
}
type MusicElementEvent = 'ended' | 'error' | 'playing' | 'loadedmetadata';

export interface MusicDeps {
    shared?: () => Pick<
        MusicController,
        'takeOver' | 'handBack' | 'playlist' | 'play' | 'pause' | 'next' | 'clock' | 'getSnapshot'
    >;
    makeElement?: () => MusicElement;
}

/** The soundtrack's loudness under the effects, before mood and volume. */
const TARGET_LUFS = -24;
const NEUTRAL_LOW = 20;
const NEUTRAL_HIGH = 18000;
/** Below this share of the hull the music thins out and the heartbeat starts. */
export const LOW_HULL = 0.3;
const PAUSED_GAIN = 0.35;
const FADE_MS = 90;
const TAPE_STOP_SECONDS = 1.3;
/** Chrome refuses to play any slower. */
const SLOWEST = 0.0625;
/** A reported position this far from the expected one is a jump, not jitter. */
const JUMP_SECONDS = 0.08;
/** The analyser window the hats are read from; longer than two frames. */
const LISTEN_SAMPLES = 2048;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export interface MoodTargets {
    gain: number;
    /** Highpass and lowpass cutoffs in Hz, and the lowpass's resonance in dB. */
    low: number;
    high: number;
    q: number;
}

/** How the music sounds in a mood. `breath`: a beaten boss burns; `held`: the game is paused. */
export function moodTargets(
    mood: MusicMood,
    { breath = false, held = false }: { breath?: boolean; held?: boolean } = {}
): MoodTargets {
    const climb = clamp01((mood.multiplier - 1) / 7);
    let gain = 1;
    let low = NEUTRAL_LOW;
    // From a room next door to all of it, evenly by ear.
    let high = 4500 * Math.pow(NEUTRAL_HIGH / 4500, Math.pow(climb, 0.7));
    let q = 0.5;
    // A wreck is past worrying about.
    if (mood.hull > 0 && mood.hull < LOW_HULL) {
        const need = 1 - mood.hull / LOW_HULL;
        low = 150 + 210 * need;
        q = 3;
    }
    if (mood.warp) {
        gain = 1.35;
        high = NEUTRAL_HIGH;
        low = 260;
    }
    if (breath) {
        gain = 0.9;
        low = 1100;
        high = NEUTRAL_HIGH;
    }
    if (mood.stasis) {
        gain *= 1.25;
        low = NEUTRAL_LOW;
        high = 420;
        q = 5;
    }
    if (mood.paused || held) {
        gain = PAUSED_GAIN;
        low = NEUTRAL_LOW;
        high = 1800;
        q = 0.5;
    }
    return { gain, low, high, q };
}

interface Rig {
    ctx: BaseAudioContext;
    element: MusicElement;
    source: AudioNode;
    trim: GainNode;
    lowCut: BiquadFilterNode;
    highCut: BiquadFilterNode;
    level: GainNode;
    duck: GainNode;
    /** Feeds the grid lock; null where the browser cannot. */
    hats: AnalyserNode | null;
    nodes: AudioNode[];
}

function buildRig(ctx: BaseAudioContext, out: AudioNode, element: MusicElement): Rig {
    const source = (ctx as AudioContext).createMediaElementSource(
        element as unknown as HTMLMediaElement
    );
    const trim = ctx.createGain();
    const lowCut = ctx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = NEUTRAL_LOW;
    lowCut.Q.value = 0.7;
    const highCut = ctx.createBiquadFilter();
    highCut.type = 'lowpass';
    highCut.frequency.value = NEUTRAL_HIGH;
    const level = ctx.createGain();
    level.gain.value = 0;
    const duck = ctx.createGain();
    source.connect(trim);
    trim.connect(lowCut);
    lowCut.connect(highCut);
    highCut.connect(level);
    level.connect(duck);
    duck.connect(out);
    const nodes: AudioNode[] = [source, trim, lowCut, highCut, level, duck];
    let hats: AnalyserNode | null = null;
    if (typeof ctx.createAnalyser === 'function') {
        const above = ctx.createBiquadFilter();
        above.type = 'highpass';
        above.frequency.value = 6000;
        hats = ctx.createAnalyser();
        hats.fftSize = LISTEN_SAMPLES;
        source.connect(above);
        above.connect(hats);
        nodes.push(above, hats);
    }
    return { ctx, element, source, trim, lowCut, highCut, level, duck, hats, nodes };
}

const browserElement = (): MusicElement => new Audio();

export function createAssaultMusic({
    shared = getSynthwaveMusic,
    makeElement = browserElement,
}: MusicDeps = {}): MusicEngine {
    let place: { ctx: BaseAudioContext; out: AudioNode } | null = null;
    let rig: Rig | null = null;
    /** Playing through the shared player, as this browser cannot route an element. */
    let borrowed = false;
    /** What the shared player was doing when it was taken over. */
    let found: MusicClock | null = null;
    /** The same, when it was silenced because the game's sound is off. */
    let silenced: MusicClock | null = null;
    let track: SynthwaveTrack | null = null;
    let seekTo = 0;
    let failures = 0;

    let wanted = false;
    let enabled = true;
    let held = false;
    let asleep = false;
    let refused = false;
    let fading: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    const mood: MusicMood = {
        stasis: false,
        multiplier: 8,
        hull: 1,
        paused: false,
        warp: false,
    };
    let volume = 1;
    let breath = false;
    /** When the tape began to stop, by the context's clock. */
    let stopping: number | null = null;
    let dead = false;
    let applied: MoodTargets | null = null;
    let duckDepth = 1;
    let duckUntil = 0;

    /** Track time minus context time, or null while it is not known. */
    let anchor: number | null = null;
    let readings = 0;
    let lock: GridLock | null = null;
    let listenedTo = 0;
    const heard = new Float32Array(LISTEN_SAMPLES);

    const running = () => wanted && enabled && !asleep && !disposed;

    // ------------------------------------------------------------------------------ playback

    const play = () => {
        if (!rig || !running() || !rig.element.paused) return;
        refused = false;
        try {
            void Promise.resolve(rig.element.play()).catch((error: unknown) => {
                // A pause or a new track cuts a start short; that is no refusal.
                refused = (error as { name?: string } | null)?.name !== 'AbortError';
            });
        } catch {
            refused = true;
        }
    };

    const loseGrid = () => {
        anchor = null;
        readings = 0;
    };

    const load = (next: SynthwaveTrack, time: number) => {
        if (!rig) return;
        track = next;
        seekTo = time;
        rig.element.src = next;
        if (time > 0) rig.element.currentTime = time;
        const { currentTime } = rig.ctx;
        rig.trim.gain.setValueAtTime(trackGain(next, TARGET_LUFS), currentTime);
        lock = rig.hats ? createGridLock(next) : null;
        listenedTo = currentTime;
        loseGrid();
    };

    const advance = () => {
        const list = shared().playlist;
        load(list[(list.indexOf(track ?? list[0]) + 1) % list.length], 0);
        play();
    };

    const listeners: [MusicElementEvent, () => void][] = [
        ['ended', advance],
        [
            'error',
            () => {
                // One broken file is skipped; when none of them loads, silence it is.
                if (++failures < shared().playlist.length) advance();
            },
        ],
        ['playing', () => (failures = 0)],
        [
            'loadedmetadata',
            () => {
                // A browser that forgets a seek made before it knew the file gets it again.
                if (rig && seekTo > 1 && Math.abs(rig.element.currentTime - seekTo) > 1) {
                    rig.element.currentTime = seekTo;
                }
                seekTo = 0;
            },
        ],
    ];

    /** Takes the music over from the shared player. False where this browser cannot. */
    const engage = (): boolean => {
        if (rig) return true;
        if (borrowed || disposed) return false;
        try {
            const { ctx, out } = place ?? {};
            if (ctx && out && typeof (ctx as AudioContext).createMediaElementSource === 'function')
                rig = buildRig(ctx, out, makeElement());
        } catch {
            rig = null;
        }
        if (!rig) {
            borrowed = true;
            return false;
        }
        const { element } = rig;
        element.preload = 'auto';
        // Slowing down has to lower the pitch, or a stopping tape only stutters.
        element.preservesPitch = false;
        (element as { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
        for (const [type, listener] of listeners) element.addEventListener(type, listener);
        found = silenced ?? shared().takeOver();
        silenced = null;
        load(found.track, TRACK_SOUND[found.track].seeks ? found.time : 0);
        return true;
    };

    /** Brings what plays in line with what is asked for. */
    const follow = () => {
        if (running()) {
            if (engage()) {
                play();
                apply(0.12);
            } else {
                silenced = null;
                shared().play();
            }
        } else if (rig) {
            // Faded before it stops, so it does not click.
            ramp(rig.level.gain, 0, FADE_MS / 5000);
            applied = null;
            loseGrid();
            clearTimeout(fading);
            fading = setTimeout(() => {
                if (!running()) rig?.element.pause();
            }, FADE_MS);
        } else if (borrowed) shared().pause();
        else if (!enabled && !silenced && shared().getSnapshot().isPlaying) {
            silenced = shared().takeOver();
        }
    };

    const revive = () => {
        if (!rig || (!dead && stopping === null)) return;
        dead = false;
        stopping = null;
        rig.element.playbackRate = 1;
        loseGrid();
        apply(0.5, true);
    };

    // ---------------------------------------------------------------------------------- mood

    const ramp = (param: AudioParam, value: number, tau: number) => {
        if (!rig) return;
        const now = rig.ctx.currentTime;
        param.cancelScheduledValues(now);
        param.setTargetAtTime(value, now, tau);
    };

    /** Moves the filters and the level to the mood, each with the time constant `tau`. */
    function apply(tau: number, always = false): void {
        // A stopping tape has the filters to itself.
        if (!rig || stopping !== null) return;
        const next = moodTargets(mood, { breath, held });
        if (dead) next.gain = 0;
        next.gain *= volume;
        const moved = (a: number, b: number) => Math.abs(a - b) > 0.01 * Math.abs(b);
        if (always || !applied || moved(next.gain, applied.gain))
            ramp(rig.level.gain, next.gain, tau);
        if (always || !applied || moved(next.low, applied.low)) {
            // The build of a warp takes its time; everything the bass comes back from is a drop.
            const slow = mood.warp && !breath ? 0.9 : tau;
            ramp(rig.lowCut.frequency, next.low, next.low < (applied?.low ?? 0) ? 0.02 : slow);
        }
        if (always || !applied || moved(next.high, applied.high)) {
            ramp(rig.highCut.frequency, next.high, tau);
        }
        if (always || !applied || next.q !== applied.q) ramp(rig.highCut.Q, next.q, tau);
        applied = next;
    }

    // --------------------------------------------------------------------------------- clock

    const onAir = () =>
        !!rig &&
        running() &&
        !dead &&
        stopping === null &&
        !rig.element.paused &&
        (rig.ctx.state ?? 'running') === 'running';

    /** Listens for the hats until the grid is where they are. */
    const listen = (now: number) => {
        if (!rig?.hats || !lock || lock.skew !== null || anchor === null) return;
        const { sampleRate } = rig.ctx;
        if (typeof rig.hats.getFloatTimeDomainData !== 'function') return;
        const fresh = Math.floor((now - listenedTo) * sampleRate);
        if (fresh <= 0) return;
        rig.hats.getFloatTimeDomainData(heard);
        // Held up between the two readings, it no longer knows when what it heard was played.
        if (rig.ctx.currentTime !== now) return;
        const from = Math.max(0, LISTEN_SAMPLES - fresh);
        lock.push(heard, from, sampleRate, now + anchor - (LISTEN_SAMPLES - from) / sampleRate);
        listenedTo = now;
    };

    const tick = () => {
        if (!rig) return;
        const now = rig.ctx.currentTime;
        if (stopping !== null) {
            const left = 1 - (now - stopping) / TAPE_STOP_SECONDS;
            if (left > 0) {
                const rate = Math.max(SLOWEST, Math.pow(left, 1.3));
                if (Math.abs(rate - rig.element.playbackRate) > 0.01) {
                    rig.element.playbackRate = rate;
                }
            } else {
                // It crawls on unheard: a paused element may need a gesture to start again.
                stopping = null;
                dead = true;
                apply(0.02, true);
            }
        }
        if (!onAir()) {
            loseGrid();
            listenedTo = now;
            return;
        }
        // The two clocks are read a moment apart and the element's moves in steps, so the
        // difference settles by averaging.
        const read = rig.element.currentTime - now;
        if (anchor === null || Math.abs(read - anchor) > JUMP_SECONDS) {
            anchor = read;
            readings = 1;
        } else anchor += (read - anchor) / Math.min(60, ++readings);
        listen(now);
    };

    /** The track's position at a context time, by the grid's own clock. */
    const position = (at: number): number | null =>
        rig && anchor !== null && readings > 3 && onAir() ? at + anchor + (lock?.skew ?? 0) : null;

    const nextLine = (after: number, perBeat: number): number | null => {
        const time = position(after);
        if (time === null || !track) return null;
        return after + nextOnGrid(track, time, perBeat) - time;
    };

    // ------------------------------------------------------------------------------------ api

    const sound = () => (onAir() && track ? TRACK_SOUND[track] : DEFAULT_KEY);
    const elapsed: MusicClock = { track: '/audio/disco.mp3', time: 0, playing: false };

    return {
        attach(ctx, out) {
            place = { ctx, out };
        },

        start() {
            if (disposed) return;
            wanted = true;
            breath = false;
            revive();
            follow();
        },

        stop() {
            wanted = false;
            breath = false;
            follow();
        },

        next() {
            if (rig) advance();
            else shared().next();
        },

        clock(out) {
            if (!rig || !track) return shared().clock(out);
            const now = rig.ctx.currentTime;
            const { outputLatency = 0 } = rig.ctx as AudioContext;
            out.track = track;
            out.playing = onAir();
            // What leaves the graph now is heard once the device has played its buffer.
            out.time = Math.max(0, position(now - outputLatency) ?? rig.element.currentTime);
            return out;
        },

        get title() {
            return track ? trackTitleOf(track) : shared().getSnapshot().trackTitle;
        },

        setMood(next) {
            const was = { ...mood };
            Object.assign(mood, next);
            if (mood.stasis !== was.stasis) apply(0.15);
            else if (mood.paused !== was.paused) apply(0.08);
            else if (mood.warp !== was.warp) apply(mood.warp ? 0.3 : 0.05);
            else apply(0.35);
        },

        untilBar() {
            if (!rig) {
                if (!borrowed) return null;
                const { track: at, time, playing } = shared().clock(elapsed);
                return playing ? nextOnGrid(at, time, 0.25) - time : null;
            }
            const now = rig.ctx.currentTime;
            const line = nextLine(now, 0.25);
            return line === null ? null : line - now;
        },

        prime() {
            // Only what was refused: a player who stopped it with a media key means it.
            if (refused) play();
        },

        tick,

        get key() {
            return sound();
        },

        get beat() {
            if (!track || !rig || position(rig.ctx.currentTime) === null) return null;
            return 60 / TRACK_BEATS[track].bpm;
        },

        nextLine,

        duck(depth, seconds) {
            if (!rig) return;
            const now = rig.ctx.currentTime;
            if (now < duckUntil && depth > duckDepth) return;
            duckDepth = depth;
            duckUntil = now + seconds;
            ramp(rig.duck.gain, depth, 0.012);
            rig.duck.gain.setTargetAtTime(1, duckUntil, 0.12);
        },

        holdBreath() {
            breath = true;
            apply(0.06);
        },

        release() {
            if (!breath) return;
            breath = false;
            apply(0.02);
        },

        tapeStop() {
            breath = false;
            if (!rig || dead || stopping !== null) return;
            stopping = rig.ctx.currentTime;
            // The bass a low hull took away is back for the fall.
            ramp(rig.lowCut.frequency, NEUTRAL_LOW, 0.05);
            ramp(rig.highCut.frequency, 500, TAPE_STOP_SECONDS / 2.5);
            applied = null;
        },

        revive,

        setVolume(next) {
            // Squared, so the slider moves evenly by ear; its default is the measured mix.
            const v = Math.max(0, Number.isFinite(next) ? next : 0) / DEFAULT_SETTINGS.music;
            volume = v * v;
            apply(0.05);
        },

        setEnabled(on) {
            if (on === enabled) return;
            enabled = on;
            follow();
        },

        setHeld(on) {
            if (on === held) return;
            held = on;
            apply(0.08);
        },

        setAsleep(on) {
            if (on === asleep) return;
            asleep = on;
            if (wanted) follow();
        },

        dispose() {
            if (disposed) return;
            const { playing } = found ?? { playing: false };
            const carryOn = playing && wanted && enabled;
            disposed = true;
            clearTimeout(fading);
            if (silenced) shared().handBack(silenced);
            if (!rig || !track || !found) return;
            const { element, nodes } = rig;
            for (const [type, listener] of listeners) element.removeEventListener(type, listener);
            let time = element.currentTime;
            element.pause();
            element.src = '';
            for (const node of nodes) node.disconnect();
            rig = null;
            // Left where it was found, or at the top, a track that cannot be sought keeps time.
            if (!TRACK_SOUND[track].seeks) time = track === found.track ? found.time : 0;
            shared().handBack({ track, time, playing: carryOn });
        },
    };
}
