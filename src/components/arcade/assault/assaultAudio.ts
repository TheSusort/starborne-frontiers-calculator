/**
 * Frontier Assault's sound effects, all synthesised with the Web Audio API (no files).
 *
 * Signal path: every voice feeds a `world` bus (which a lowpass closes while Stasis runs) or goes
 * straight to the mix, big sounds also send to a generated reverb, and the mix passes a
 * compressor and a soft clipper that keeps the output below full scale. The levels sit under the
 * game's soundtrack.
 *
 * All timing, including rate limits, reads the audio context's clock, so an `OfflineAudioContext`
 * renders exactly what a player hears. Nothing throws where Web Audio is missing or suspended.
 */
import { ABILITIES } from '../../../utils/arcade/assault/abilities';
import {
    DEATH_SECONDS,
    SALVO_STAGGER,
    WARNING_SECONDS,
} from '../../../utils/arcade/assault/constants';
import type {
    AbilityKind,
    AssaultEvent,
    EnemyKind,
    PickupKind,
} from '../../../utils/arcade/assault/types';

export type AssaultUiSound = 'hover' | 'select' | 'launch' | 'draft' | 'back';

export interface AssaultAudio {
    /** Creates/unlocks the context; call from a user gesture. */
    prime(): void;
    /** Plays the sound for a simulation event; `pan` -1..1, `near` 0..1 loudness by distance. */
    event(e: AssaultEvent, pan?: number, near?: number): void;
    ui(sound: AssaultUiSound): void;
    /** A rising roar, a whoosh and a boom that lands after `seconds`. */
    warp(seconds: number): void;
    /** Every frame: engine hum pitch by speed, filter down in stasis, low hull heartbeat. */
    update(p: { speed: number; stasis: boolean; hullShare: number; playing: boolean }): void;
    setEnabled(on: boolean): void;
    dispose(): void;
}

type ContextFactory = () => BaseAudioContext | null;

const MIX_VOLUME = 0.5;
const LEAD_SECONDS = 0.005;
const HUM_LEVEL = 0.6;
const SILENT = 0.0001;
/** Below this share of hull the heartbeat starts. */
const HEARTBEAT_HULL = 0.3;
/** Pickups closer together than this keep climbing the shard scale. */
const SHARD_CHAIN_SECONDS = 0.4;

/** Concurrent voices and the shortest gap between two starts, per sound family. */
const LIMITS = {
    shot: [3, 0.075],
    enemyShot: [2, 0.16],
    hit: [3, 0.045],
    crit: [3, 0.07],
    deflect: [2, 0.09],
    lock: [6, 0.03],
    salvo: [2, 0.2],
    missile: [4, 0.045],
    explosion: [6, 0.035],
    bigExplosion: [3, 0.08],
    rock: [3, 0.06],
    hurt: [2, 0.15],
    graze: [2, 0.12],
    roll: [2, 0.2],
    reflect: [3, 0.06],
    shard: [4, 0.045],
    pickup: [2, 0.12],
    ring: [5, 0.08],
    ability: [2, 0.2],
    release: [1, 0.2],
    ready: [1, 0.5],
    multiplier: [1, 0.3],
    beamWarn: [3, 0.12],
    beamFire: [3, 0.12],
    stinger: [3, 0.25],
    boss: [2, 1],
    death: [1, 1],
    heart: [2, 0.3],
    ui: [3, 0.04],
    warp: [1, 0.5],
} as const;
type Family = keyof typeof LIMITS;

/** Mix trim for families whose short sounds would otherwise vanish under the soundtrack. */
const LEVELS: Partial<Record<Family, number>> = {
    shot: 4.4,
    enemyShot: 4,
    hit: 4.2,
    crit: 2.2,
    deflect: 3,
    lock: 1.8,
    salvo: 2.4,
    missile: 1.7,
    explosion: 1.7,
    bigExplosion: 1.25,
    rock: 1.9,
    hurt: 1.7,
    graze: 3.2,
    roll: 1.4,
    reflect: 2,
    shard: 1.6,
    pickup: 1.2,
    beamWarn: 1.8,
    heart: 0.95,
};

/** The sustained roar of the Lance has to leave room for what it destroys. */
const ABILITY_LEVELS: Record<AbilityKind, number> = {
    lance: 0.7,
    bastion: 1,
    stasis: 0.9,
    swarm: 1.3,
};

const browserContext: ContextFactory = () => {
    if (typeof window === 'undefined') return null;
    const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return Ctor ? new Ctor({ latencyHint: 'interactive' }) : null;
};

const midi = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);
const PENTATONIC = [0, 2, 4, 7, 9];
/** The `step`th note of a major pentatonic scale from `root`, topping out three octaves up. */
const penta = (root: number, step: number): number => {
    const s = Math.max(0, Math.min(14, Math.floor(step)));
    return midi(root + 12 * Math.floor(s / 5) + PENTATONIC[s % 5]);
};
const clamp = (v: number, lo: number, hi: number, fallback: number): number =>
    Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
const jitter = (amount: number): number => 1 + (Math.random() * 2 - 1) * amount;

interface Buffers {
    white: AudioBuffer;
    /** Sparse decaying clicks: debris and fire crackle. */
    crackle: AudioBuffer;
}

function makeBuffers(ctx: BaseAudioContext): Buffers {
    const rate = ctx.sampleRate;
    const white = ctx.createBuffer(1, rate * 2, rate);
    const w = white.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    const crackle = ctx.createBuffer(1, rate * 2, rate);
    const c = crackle.getChannelData(0);
    let level = 0;
    const decay = Math.exp(-1 / (rate * 0.0016));
    for (let i = 0; i < c.length; i++) {
        if (Math.random() < 55 / rate) level = 0.35 + Math.random() * 0.65;
        c[i] = (Math.random() * 2 - 1) * level;
        level *= decay;
    }
    return { white, crackle };
}

/** A stereo tail of darkening noise. */
function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let channel = 0; channel < 2; channel++) {
        const data = impulse.getChannelData(channel);
        let low = 0;
        for (let i = 0; i < length; i++) {
            const t = i / length;
            const open = 0.6 * (1 - t) + 0.05;
            low += (Math.random() * 2 - 1 - low) * open;
            data[i] = low * Math.pow(1 - t, 2.6) * Math.min(1, i / (rate * 0.012));
        }
    }
    return impulse;
}

/** Linear up to the knee, then bending so the output never passes 0.94. */
function clipCurve(): Float32Array<ArrayBuffer> {
    const knee = 0.7;
    const room = 0.24;
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
        const x = (i / 1024 - 1) * 2;
        const a = Math.abs(x);
        const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
        curve[i] = Math.sign(x) * y;
    }
    return curve;
}

interface VoiceOptions {
    pan?: number;
    gain?: number;
    /** Reverb send, 0..1. */
    wet?: number;
    /** Skips the Stasis lowpass. */
    dry?: boolean;
}

interface Graph {
    ctx: BaseAudioContext;
    buffers: Buffers;
    mix: GainNode;
    world: GainNode;
    worldFilter: BiquadFilterNode;
    reverb: AudioNode;
    all: AudioNode[];
}

function buildGraph(ctx: BaseAudioContext): Graph {
    const mix = ctx.createGain();
    mix.gain.value = MIX_VOLUME;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 8;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    // The compressor adds its own make-up gain; the trim takes it back.
    const trim = ctx.createGain();
    trim.gain.value = 0.5 * 0.85;
    // The shaper's curve spans -2..2, so it is fed at half level.
    const shaper = ctx.createWaveShaper();
    shaper.curve = clipCurve();
    mix.connect(comp);
    comp.connect(trim);
    trim.connect(shaper);
    shaper.connect(ctx.destination);

    const worldFilter = ctx.createBiquadFilter();
    worldFilter.type = 'lowpass';
    worldFilter.frequency.value = 18000;
    worldFilter.Q.value = 0.5;
    const world = ctx.createGain();
    world.connect(worldFilter);
    worldFilter.connect(mix);

    const reverb = ctx.createConvolver();
    reverb.buffer = makeImpulse(ctx, 2.4);
    const wetLevel = ctx.createGain();
    wetLevel.gain.value = 0.7;
    reverb.connect(wetLevel);
    wetLevel.connect(worldFilter);

    return {
        ctx,
        buffers: makeBuffers(ctx),
        mix,
        world,
        worldFilter,
        reverb,
        all: [mix, comp, trim, shaper, worldFilter, world, reverb, wetLevel],
    };
}

interface ToneOptions {
    type?: OscillatorType;
    f: number;
    /** The pitch at the end of the sweep. */
    to?: number;
    at: number;
    dur: number;
    peak: number;
    attack?: number;
    /** Holds the peak until this long before the end. */
    release?: number;
    cents?: number;
    out?: AudioNode;
}

interface NoiseOptions {
    at: number;
    dur: number;
    peak: number;
    attack?: number;
    release?: number;
    type?: BiquadFilterType;
    f: number;
    to?: number;
    q?: number;
    crackle?: boolean;
    /** Playback rate, which also pitches the crackle. */
    rate?: number;
    out?: AudioNode;
}

/** One sound: its nodes and sources, disconnected together once every source has ended. */
class Voice {
    readonly input: GainNode;
    private readonly nodes: AudioNode[] = [];
    private readonly sources: AudioScheduledSourceNode[] = [];
    private live = 0;
    end: number;

    constructor(
        private readonly graph: Graph,
        options: VoiceOptions,
        private readonly done: (voice: Voice) => void
    ) {
        const { ctx } = graph;
        this.end = ctx.currentTime;
        this.input = this.keep(ctx.createGain());
        this.input.gain.value = options.gain ?? 1;
        let tail: AudioNode = this.input;
        if (options.pan && typeof ctx.createStereoPanner === 'function') {
            const panner = this.keep(ctx.createStereoPanner());
            panner.pan.value = options.pan;
            tail.connect(panner);
            tail = panner;
        }
        tail.connect(options.dry ? graph.mix : graph.world);
        if (options.wet) {
            const send = this.keep(ctx.createGain());
            send.gain.value = options.wet;
            tail.connect(send);
            send.connect(graph.reverb);
        }
    }

    private keep<T extends AudioNode>(node: T): T {
        this.nodes.push(node);
        return node;
    }

    private run(source: AudioScheduledSourceNode, at: number, dur: number, offset?: number): void {
        this.sources.push(source);
        this.live++;
        source.onended = () => {
            if (--this.live > 0) return;
            this.disconnect();
        };
        if (offset === undefined) source.start(at);
        else (source as AudioBufferSourceNode).start(at, offset);
        source.stop(at + dur + 0.02);
        this.end = Math.max(this.end, at + dur);
    }

    private disconnect(): void {
        for (const node of this.nodes) node.disconnect();
        for (const source of this.sources) source.disconnect();
        this.done(this);
    }

    /** Fades out over `seconds` and stops every source. */
    stop(seconds: number): void {
        const now = this.graph.ctx.currentTime;
        this.input.gain.cancelScheduledValues(now);
        this.input.gain.setTargetAtTime(0, now, seconds / 5);
        for (const source of this.sources) source.stop(now + seconds);
        this.end = Math.min(this.end, now + seconds);
    }

    /** A gain shaped as attack, optional hold, and exponential decay to silence. */
    envelope(
        at: number,
        dur: number,
        peak: number,
        attack: number,
        release: number | undefined,
        out: AudioNode = this.input
    ): GainNode {
        const gain = this.keep(this.graph.ctx.createGain());
        gain.gain.value = 0;
        gain.gain.setValueAtTime(0, at);
        const top = at + Math.min(attack, dur * 0.9);
        gain.gain.linearRampToValueAtTime(peak, top);
        if (release !== undefined) {
            gain.gain.setValueAtTime(peak, Math.max(top, at + dur - release));
        }
        gain.gain.exponentialRampToValueAtTime(SILENT, at + dur);
        gain.gain.setValueAtTime(0, at + dur);
        gain.connect(out);
        return gain;
    }

    filter(
        type: BiquadFilterType,
        f: number,
        q: number,
        out: AudioNode = this.input
    ): BiquadFilterNode {
        const filter = this.keep(this.graph.ctx.createBiquadFilter());
        filter.type = type;
        filter.frequency.value = f;
        filter.Q.value = q;
        filter.connect(out);
        return filter;
    }

    tone(o: ToneOptions): OscillatorNode {
        const osc = this.graph.ctx.createOscillator();
        osc.type = o.type ?? 'sine';
        osc.frequency.value = o.f;
        osc.frequency.setValueAtTime(o.f, o.at);
        if (o.to !== undefined) osc.frequency.exponentialRampToValueAtTime(o.to, o.at + o.dur);
        if (o.cents) osc.detune.value = o.cents;
        osc.connect(this.envelope(o.at, o.dur, o.peak, o.attack ?? 0.004, o.release, o.out));
        this.run(osc, o.at, o.dur);
        return osc;
    }

    noise(o: NoiseOptions): BiquadFilterNode {
        const { ctx, buffers } = this.graph;
        const source = ctx.createBufferSource();
        source.buffer = o.crackle ? buffers.crackle : buffers.white;
        source.loop = true;
        if (o.rate) source.playbackRate.value = o.rate;
        const env = this.envelope(o.at, o.dur, o.peak, o.attack ?? 0.003, o.release, o.out);
        const filter = this.filter(o.type ?? 'lowpass', o.f, o.q ?? 0.7, env);
        filter.frequency.setValueAtTime(o.f, o.at);
        if (o.to !== undefined) {
            filter.frequency.exponentialRampToValueAtTime(o.to, o.at + o.dur);
        }
        source.connect(filter);
        this.run(source, o.at, o.dur, Math.random() * 1.5);
        return filter;
    }

    /** An oscillator that wobbles `target` by up to `depth`, sweeping its rate to `to`. */
    lfo(
        target: AudioParam,
        at: number,
        dur: number,
        rate: number,
        depth: number,
        to?: number,
        type: OscillatorType = 'sine'
    ): void {
        const { ctx } = this.graph;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = rate;
        osc.frequency.setValueAtTime(rate, at);
        if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
        const amount = this.keep(ctx.createGain());
        amount.gain.value = depth;
        osc.connect(amount);
        amount.connect(target);
        this.run(osc, at, dur);
    }

    /** A gain to route layers through, for tremolo and the like. */
    group(level: number, out: AudioNode = this.input): GainNode {
        const gain = this.keep(this.graph.ctx.createGain());
        gain.gain.value = level;
        gain.connect(out);
        return gain;
    }
}

// ---------------------------------------------------------------------------------------- sounds

type Make = (family: Family, options?: VoiceOptions) => Voice | null;

/** A blast: a crack, noise through a falling lowpass, a sub sine drop and crackle. */
function blast(v: Voice, t: number, size: number, level: number, open = 1): void {
    const dur = 0.22 + size * 1.05;
    v.noise({ at: t, dur: 0.035, peak: 0.5 * level, type: 'highpass', f: 1800 });
    v.noise({
        at: t,
        dur,
        peak: (0.55 + size * 0.2) * level,
        f: (2600 + 4200 * (1 - Math.min(1, size))) * open,
        to: 70,
        q: 1,
    });
    v.tone({
        f: (190 - Math.min(1.2, size) * 80) * jitter(0.05),
        to: 30,
        at: t,
        dur: 0.18 + size * 0.75,
        peak: (0.4 + size * 0.45) * level,
    });
    v.noise({
        at: t + 0.04,
        dur: dur * 1.15,
        peak: 0.34 * level,
        crackle: true,
        type: 'highpass',
        f: 900,
        rate: 1.25 - Math.min(1, size) * 0.6,
    });
}

const EXPLOSIONS: Record<Exclude<EnemyKind, 'boss'>, { size: number; level: number }> = {
    drone: { size: 0.18, level: 0.45 },
    seeker: { size: 0.26, level: 0.52 },
    fighter: { size: 0.5, level: 0.65 },
    node: { size: 0.85, level: 0.75 },
    heavy: { size: 1.2, level: 0.85 },
};

/** The boss: a chain of bursts, a held breath, then one enormous blast. */
function bossDetonation(v: Voice, t: number): void {
    blast(v, t, 0.8, 0.7);
    const pops = [0.32, 0.6, 0.83, 1.02, 1.2, 1.36, 1.5];
    pops.forEach((at, i) => blast(v, t + at * jitter(0.03), 0.25 + i * 0.07, 0.34 + i * 0.03));
    v.tone({ type: 'sawtooth', f: 60, to: 900, at: t + 0.9, dur: 1.05, peak: 0.09, attack: 1 });
    v.noise({ at: t + 1, dur: 0.95, peak: 0.3, attack: 0.93, type: 'bandpass', f: 300, to: 6000 });
    const boom = t + 2.05;
    blast(v, boom, 2.6, 1);
    v.tone({ f: 95, to: 22, at: boom, dur: 3, peak: 0.9 });
    v.tone({ type: 'triangle', f: 160, to: 34, at: boom, dur: 1.8, peak: 0.35 });
    v.noise({ at: boom, dur: 3.4, peak: 0.32, f: 500, to: 45, q: 2 });
    for (const [i, note] of [50, 57, 62, 66, 69].entries()) {
        v.tone({
            type: 'triangle',
            f: midi(note),
            at: boom + 0.45 + i * 0.09,
            dur: 2.4,
            peak: 0.05,
            attack: 0.25,
        });
    }
}

/** A detuned saw stack behind a swelling lowpass. */
function braam(v: Voice, t: number, note: number, dur: number, level: number): void {
    const lp = v.filter('lowpass', 160, 3);
    lp.frequency.setValueAtTime(160, t);
    lp.frequency.exponentialRampToValueAtTime(2400, t + dur * 0.3);
    lp.frequency.exponentialRampToValueAtTime(180, t + dur);
    for (const [n, cents] of [
        [note, -14],
        [note, 12],
        [note + 7, -6],
        [note + 12, 8],
        [note - 12, 0],
    ]) {
        v.tone({
            type: 'sawtooth',
            f: midi(n),
            cents,
            at: t,
            dur,
            peak: level,
            attack: 0.07,
            release: dur * 0.6,
            out: lp,
        });
    }
    v.tone({ f: midi(note - 12), at: t, dur, peak: level * 2.2, attack: 0.03 });
}

/** A bell: a sine with two inharmonic partials that die sooner. */
function bell(v: Voice, t: number, f: number, dur: number, peak: number): void {
    v.tone({ f, at: t, dur, peak });
    v.tone({ f: f * 2.01, at: t, dur: dur * 0.6, peak: peak * 0.35 });
    v.tone({ f: f * 3.93, at: t, dur: dur * 0.28, peak: peak * 0.18 });
}

function playerDeath(v: Voice, t: number): void {
    const dur = DEATH_SECONDS;
    blast(v, t, 1.5, 0.9);
    const lp = v.filter('lowpass', 3000, 4);
    lp.frequency.setValueAtTime(3000, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + dur);
    const shudder = v.group(0.7, lp);
    v.lfo(shudder.gain, t, dur, 19, 0.3, 3, 'square');
    for (const cents of [-12, 12]) {
        v.tone({
            type: 'sawtooth',
            f: 460,
            to: 28,
            cents,
            at: t + 0.08,
            dur: dur - 0.1,
            peak: 0.13,
            attack: 0.03,
            release: dur * 0.55,
            out: shudder,
        });
    }
    v.tone({ f: 62, to: 24, at: t + 0.2, dur: dur - 0.2, peak: 0.34, release: dur * 0.55 });
    for (const at of [0.7, 1.25, 1.95]) blast(v, t + at * jitter(0.05), 0.2, 0.35, 0.5);
}

function abilityVoice(v: Voice, ability: AbilityKind, t: number, hold: number): void {
    switch (ability) {
        case 'lance': {
            // Charging for a third of a second, then the roar.
            v.tone({
                type: 'sawtooth',
                f: 90,
                to: 1300,
                at: t,
                dur: 0.36,
                peak: 0.16,
                attack: 0.3,
            });
            v.noise({
                at: t,
                dur: 0.36,
                peak: 0.3,
                attack: 0.33,
                type: 'bandpass',
                f: 500,
                to: 5000,
                q: 3,
            });
            const fire = t + 0.34;
            blast(v, fire, 0.55, 0.55);
            const len = hold - 0.34;
            const roar = v.group(0.8);
            v.lfo(roar.gain, fire, len, 31, 0.2);
            const lp = v.filter('lowpass', 1700, 5, roar);
            v.lfo(lp.frequency, fire, len, 7.3, 500);
            for (const [f, cents] of [
                [73.4, -11],
                [73.4, 13],
                [146.8, 6],
                [220.2, -8],
            ]) {
                v.tone({
                    type: 'sawtooth',
                    f,
                    cents,
                    at: fire,
                    dur: len,
                    peak: 0.11,
                    attack: 0.03,
                    release: 0.3,
                    out: lp,
                });
            }
            v.noise({
                at: fire,
                dur: len,
                peak: 0.2,
                attack: 0.03,
                release: 0.3,
                type: 'bandpass',
                f: 2600,
                q: 0.8,
                out: roar,
            });
            v.tone({ f: 48, at: fire, dur: len, peak: 0.26, release: 0.4 });
            break;
        }
        case 'bastion': {
            v.tone({ f: 110, to: 36, at: t, dur: 1.2, peak: 0.6 });
            v.noise({ at: t, dur: 0.9, peak: 0.22, attack: 0.25, f: 200, to: 2400 });
            const lp = v.filter('lowpass', 300, 2);
            lp.frequency.setValueAtTime(300, t);
            lp.frequency.exponentialRampToValueAtTime(1900, t + 0.7);
            lp.frequency.exponentialRampToValueAtTime(500, t + hold);
            const glow = v.group(0.85, lp);
            v.lfo(glow.gain, t, hold, 2.2, 0.15);
            for (const [i, note] of [38, 45, 50, 54, 57].entries()) {
                v.tone({
                    type: 'sawtooth',
                    f: midi(note),
                    cents: i % 2 ? 9 : -9,
                    at: t,
                    dur: hold,
                    peak: 0.065,
                    attack: 0.5,
                    release: hold * 0.5,
                    out: glow,
                });
            }
            bell(v, t + 0.06, midi(74), 1.4, 0.09);
            break;
        }
        case 'stasis': {
            // Time winding down: a long fall under ticks that drift apart.
            v.tone({ type: 'triangle', f: 1400, to: 90, at: t, dur: 1.5, peak: 0.2 });
            v.tone({ f: 700, to: 45, at: t, dur: 1.7, peak: 0.24 });
            v.noise({ at: t, dur: 1.4, peak: 0.2, type: 'bandpass', f: 7000, to: 150, q: 5 });
            let at = 0.05;
            let gap = 0.07;
            while (at < Math.min(2.2, hold)) {
                v.tone({ f: 2100 - at * 500, at: t + at, dur: 0.035, peak: 0.1 * (1 - at / 3) });
                at += gap;
                gap *= 1.24;
            }
            const pad = v.group(0.8);
            v.lfo(pad.gain, t, hold, 1.1, 0.2);
            for (const [note, cents] of [
                [45, -7],
                [52, 5],
                [59, -4],
            ]) {
                v.tone({
                    type: 'triangle',
                    f: midi(note),
                    cents,
                    at: t + 0.3,
                    dur: hold - 0.3,
                    peak: 0.055,
                    attack: 0.9,
                    release: 0.8,
                    out: pad,
                });
            }
            break;
        }
        case 'swarm': {
            v.noise({ at: t, dur: 0.6, peak: 0.16, attack: 0.3, type: 'highpass', f: 3000 });
            v.tone({ f: 130, to: 65, at: t, dur: 0.6, peak: 0.3 });
            const notes = [69, 73, 76, 81, 85, 88, 85, 81, 76, 73];
            const step = 0.085;
            for (let i = 0; i * step < hold - 0.3; i++) {
                const note = notes[i % notes.length];
                const fade = i < 12 ? 1 : 0.55;
                v.tone({
                    type: 'triangle',
                    f: midi(note),
                    cents: (i % 3) * 6 - 6,
                    at: t + i * step,
                    dur: 0.28,
                    peak: 0.085 * fade,
                });
                if (i % 2 === 0) {
                    v.tone({ f: midi(note + 12), at: t + i * step, dur: 0.16, peak: 0.03 * fade });
                }
            }
            break;
        }
        default: {
            const unknown: never = ability;
            void unknown;
        }
    }
}

function pickupSound(make: Make, kind: PickupKind, t: number, pan: number, step: number): void {
    const v = make(kind === 'shard' ? 'shard' : 'pickup', { pan, wet: 0.14 });
    if (!v) return;
    switch (kind) {
        case 'shard': {
            const f = penta(81, step);
            v.tone({ f, at: t, dur: 0.14, peak: 0.12 });
            v.tone({ f: f * 2, at: t + 0.022, dur: 0.11, peak: 0.07 });
            v.tone({ type: 'triangle', f: f * 3, at: t + 0.04, dur: 0.07, peak: 0.03 });
            break;
        }
        case 'repair':
            [64, 68, 71, 76].forEach((note, i) =>
                v.tone({
                    type: 'triangle',
                    f: midi(note),
                    at: t + i * 0.055,
                    dur: 0.36,
                    peak: 0.17,
                    attack: 0.015,
                })
            );
            break;
        case 'charge':
            v.tone({ type: 'sawtooth', f: 220, to: 1760, at: t, dur: 0.24, peak: 0.1 });
            v.tone({ f: 440, to: 3520, at: t, dur: 0.28, peak: 0.12 });
            bell(v, t + 0.22, midi(93), 0.3, 0.1);
            break;
        default: {
            const unknown: never = kind;
            void unknown;
        }
    }
}

function uiSound(v: Voice, sound: AssaultUiSound, t: number): void {
    switch (sound) {
        case 'hover':
            v.tone({ f: 1760, to: 2100, at: t, dur: 0.045, peak: 0.07 });
            break;
        case 'select':
            v.tone({ type: 'triangle', f: midi(76), at: t, dur: 0.09, peak: 0.22 });
            bell(v, t + 0.06, midi(83), 0.28, 0.16);
            break;
        case 'back':
            v.tone({ type: 'triangle', f: midi(76), at: t, dur: 0.08, peak: 0.18 });
            v.tone({ type: 'triangle', f: midi(69), at: t + 0.06, dur: 0.16, peak: 0.18 });
            break;
        case 'launch':
            v.noise({
                at: t,
                dur: 0.8,
                peak: 0.45,
                attack: 0.45,
                type: 'bandpass',
                f: 300,
                to: 5000,
                q: 1.4,
            });
            v.tone({ type: 'sawtooth', f: 80, to: 640, at: t, dur: 0.6, peak: 0.1, attack: 0.4 });
            v.tone({ f: 130, to: 34, at: t + 0.45, dur: 0.65, peak: 0.6 });
            [62, 69, 74, 81].forEach((note, i) =>
                bell(v, t + 0.42 + i * 0.045, midi(note), 0.7, 0.09)
            );
            break;
        case 'draft':
            [74, 78, 81, 86].forEach((note, i) => bell(v, t + i * 0.07, midi(note), 0.75, 0.12));
            v.noise({ at: t, dur: 0.6, peak: 0.07, attack: 0.25, type: 'highpass', f: 6000 });
            break;
        default: {
            const unknown: never = sound;
            void unknown;
        }
    }
}

function warpSound(v: Voice, t: number, seconds: number): void {
    const lp = v.filter('lowpass', 200, 6);
    lp.frequency.setValueAtTime(200, t);
    lp.frequency.exponentialRampToValueAtTime(5000, t + seconds);
    for (const [f, cents] of [
        [41, -10],
        [41, 14],
        [82, 5],
    ]) {
        v.tone({
            type: 'sawtooth',
            f,
            to: f * 6,
            cents,
            at: t,
            dur: seconds,
            peak: 0.11,
            attack: seconds * 0.85,
            release: 0.05,
            out: lp,
        });
    }
    const roar = v.group(0.75);
    v.lfo(roar.gain, t, seconds, 4, 0.25, 26);
    v.noise({
        at: t,
        dur: seconds,
        peak: 0.42,
        attack: seconds * 0.9,
        release: 0.04,
        type: 'bandpass',
        f: 160,
        to: 4200,
        q: 1.1,
        out: roar,
    });
    const whoosh = Math.max(0, seconds - 0.35);
    v.noise({
        at: t + whoosh,
        dur: 0.7,
        peak: 0.5,
        attack: 0.34,
        type: 'bandpass',
        f: 900,
        to: 9000,
        q: 0.8,
    });
    blast(v, t + seconds, 1.6, 0.85);
    v.tone({ f: 70, to: 26, at: t + seconds, dur: 1.6, peak: 0.55 });
}

// ---------------------------------------------------------------------------------------- engine

interface Hum {
    level: GainNode;
    filter: BiquadFilterNode;
    oscs: { osc: OscillatorNode; ratio: number }[];
    air: BiquadFilterNode;
    sources: AudioScheduledSourceNode[];
    nodes: AudioNode[];
    pitch: number;
    stasis: boolean;
}

function startHum(graph: Graph): Hum {
    const { ctx } = graph;
    const level = ctx.createGain();
    level.gain.value = 0;
    level.gain.setTargetAtTime(HUM_LEVEL, ctx.currentTime, 0.25);
    level.connect(graph.world);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;
    filter.Q.value = 3;
    filter.connect(level);
    const nodes: AudioNode[] = [level, filter];
    const sources: AudioScheduledSourceNode[] = [];
    const layer = (type: OscillatorType, ratio: number, gain: number, out: AudioNode) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = 58 * ratio;
        const amp = ctx.createGain();
        amp.gain.value = gain;
        osc.connect(amp);
        amp.connect(out);
        osc.start();
        nodes.push(amp);
        sources.push(osc);
        return { osc, ratio };
    };
    const oscs = [
        layer('sawtooth', 1, 0.045, filter),
        layer('sawtooth', 1.009, 0.045, filter),
        layer('sine', 0.5, 0.06, level),
    ];
    const air = ctx.createBiquadFilter();
    air.type = 'bandpass';
    air.frequency.value = 700;
    air.Q.value = 0.6;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.02;
    air.connect(airGain);
    airGain.connect(level);
    const noise = ctx.createBufferSource();
    noise.buffer = graph.buffers.white;
    noise.loop = true;
    noise.connect(air);
    noise.start();
    nodes.push(air, airGain);
    sources.push(noise);
    return { level, filter, oscs, air, sources, nodes, pitch: 58, stasis: false };
}

function stopHum(graph: Graph, hum: Hum): void {
    const now = graph.ctx.currentTime;
    hum.level.gain.cancelScheduledValues(now);
    hum.level.gain.setTargetAtTime(0, now, 0.06);
    let live = hum.sources.length;
    for (const source of hum.sources) {
        source.onended = () => {
            source.disconnect();
            if (--live === 0) for (const node of hum.nodes) node.disconnect();
        };
        source.stop(now + 0.35);
    }
}

export function createAssaultAudio(makeContext: ContextFactory = browserContext): AssaultAudio {
    let graph: Graph | null = null;
    let failed = false;
    let disposed = false;
    let enabled = true;
    let hum: Hum | null = null;
    let sustain: { ability: AbilityKind; voice: Voice } | null = null;
    let nextBeat = 0;
    let shardStep = 0;
    let lastShard = -Infinity;
    const voices = new Map<Family, Voice[]>();
    const lastStart = new Map<Family, number>();
    const all = new Set<Voice>();

    const attempt = (work: () => void) => {
        try {
            work();
        } catch {
            // Sound is decoration: the game carries on without it.
        }
    };

    const make: Make = (family, options = {}) => {
        if (!graph) return null;
        const now = graph.ctx.currentTime;
        const [max, gap] = LIMITS[family];
        if (now - (lastStart.get(family) ?? -Infinity) < gap) return null;
        const active = (voices.get(family) ?? []).filter((v) => v.end > now);
        voices.set(family, active);
        if (active.length >= max) return null;
        const gain = (options.gain ?? 1) * (LEVELS[family] ?? 1);
        const voice = new Voice(graph, { ...options, gain }, (v) => all.delete(v));
        active.push(voice);
        all.add(voice);
        lastStart.set(family, now);
        return voice;
    };

    const releaseSustain = (seconds: number) => {
        sustain?.voice.stop(seconds);
        sustain = null;
    };

    const silence = () => {
        if (!graph) return;
        if (hum) {
            stopHum(graph, hum);
            graph.worldFilter.frequency.setTargetAtTime(18000, graph.ctx.currentTime, 0.05);
        }
        hum = null;
        releaseSustain(0.15);
    };

    function handle(g: Graph, e: AssaultEvent, pan: number, near: number): void {
        const t = g.ctx.currentTime + LEAD_SECONDS;
        const loud = 0.2 + 0.8 * near;
        const at = (family: Family, options: VoiceOptions = {}) =>
            make(family, { pan, ...options, gain: (options.gain ?? 1) * loud });

        switch (e.kind) {
            case 'shot': {
                const v = make('shot');
                if (!v) return;
                const pitch = jitter(0.05);
                const lp = v.filter('lowpass', 3400, 1);
                v.tone({
                    type: 'square',
                    f: 1250 * pitch,
                    to: 260 * pitch,
                    at: t,
                    dur: 0.075,
                    peak: 0.042,
                    out: lp,
                });
                v.tone({ type: 'triangle', f: 620 * pitch, to: 120, at: t, dur: 0.09, peak: 0.07 });
                v.noise({ at: t, dur: 0.022, peak: 0.035, type: 'highpass', f: 4000 });
                return;
            }
            case 'enemy-shot': {
                const v = at('enemyShot');
                if (!v) return;
                v.tone({ f: 520 * jitter(0.08), to: 150, at: t, dur: 0.13, peak: 0.085 });
                v.tone({ type: 'sawtooth', f: 260, to: 90, at: t, dur: 0.1, peak: 0.025 });
                return;
            }
            case 'hit': {
                const v = at('hit');
                if (v) {
                    const pitch = jitter(0.12);
                    v.noise({
                        at: t,
                        dur: 0.04,
                        peak: 0.22,
                        type: 'bandpass',
                        f: 3200 * pitch,
                        q: 2,
                    });
                    v.tone({
                        type: 'triangle',
                        f: 420 * pitch,
                        to: 130,
                        at: t,
                        dur: 0.055,
                        peak: 0.13,
                    });
                }
                const ping = e.crit ? at('crit', { wet: 0.18 }) : null;
                if (ping) bell(ping, t, 2350 * jitter(0.02), 0.22, 0.15);
                return;
            }
            case 'deflect': {
                const v = at('deflect', { wet: 0.12 });
                if (!v) return;
                v.tone({ f: 1480, at: t, dur: 0.2, peak: 0.11 });
                v.tone({ f: 2217, at: t, dur: 0.13, peak: 0.07 });
                v.noise({ at: t, dur: 0.02, peak: 0.12, type: 'highpass', f: 5000 });
                return;
            }
            case 'kill': {
                // `boss-dead` carries the boss's detonation.
                if (e.enemy === 'boss') return;
                const { size, level } = EXPLOSIONS[e.enemy];
                const big = size > 0.7;
                const v = at(big ? 'bigExplosion' : 'explosion', { wet: big ? 0.4 : 0.12 });
                if (v) blast(v, t, size * jitter(0.08), level, 0.4 + 0.6 * near);
                return;
            }
            case 'boss-dead': {
                releaseSustain(0.3);
                const v = make('boss', { pan: pan * 0.4, wet: 0.55, dry: true });
                if (v) bossDetonation(v, t);
                return;
            }
            case 'rock-broken': {
                const v = at('rock', { wet: 0.12 });
                if (!v) return;
                const size = clamp(e.r / 5, 0.15, 1, 0.4);
                v.noise({
                    at: t,
                    dur: 0.2 + size * 0.35,
                    peak: 0.5,
                    f: 1500 - size * 700,
                    to: 110,
                    q: 2,
                });
                v.noise({
                    at: t,
                    dur: 0.3 + size * 0.4,
                    peak: 0.5,
                    crackle: true,
                    type: 'bandpass',
                    f: 1100,
                    rate: 0.55,
                });
                v.tone({ f: 130 - size * 50, to: 40, at: t, dur: 0.22, peak: 0.32 });
                return;
            }
            case 'player-hit': {
                const v = make('hurt', { dry: true });
                if (!v) return;
                if (e.shielded) {
                    const arc = v.group(0.6);
                    v.lfo(arc.gain, t, 0.3, 57, 0.4, 23, 'square');
                    const zap = v.tone({
                        type: 'sawtooth',
                        f: 880,
                        to: 110,
                        at: t,
                        dur: 0.28,
                        peak: 0.3,
                        out: arc,
                    });
                    v.lfo(zap.frequency, t, 0.3, 137, 420, 61, 'square');
                    v.noise({
                        at: t,
                        dur: 0.24,
                        peak: 0.4,
                        type: 'bandpass',
                        f: 5200,
                        to: 1400,
                        q: 1.5,
                        out: arc,
                    });
                    v.tone({ f: 190, to: 70, at: t, dur: 0.18, peak: 0.34 });
                } else {
                    v.tone({ f: 165, to: 34, at: t, dur: 0.42, peak: 0.8 });
                    v.noise({ at: t, dur: 0.3, peak: 0.6, f: 2400, to: 130 });
                    v.noise({
                        at: t,
                        dur: 0.45,
                        peak: 0.34,
                        crackle: true,
                        type: 'highpass',
                        f: 700,
                    });
                    for (const [i, f] of [987, 740].entries()) {
                        v.tone({
                            type: 'square',
                            f,
                            at: t + 0.13 + i * 0.11,
                            dur: 0.085,
                            peak: 0.08,
                            release: 0.02,
                        });
                    }
                }
                return;
            }
            case 'player-dead': {
                releaseSustain(0.1);
                const v = make('death', { wet: 0.4, dry: true });
                if (v) playerDeath(v, t);
                return;
            }
            case 'graze': {
                const v = make('graze', {
                    pan: clamp((e.x / 14) * 0.6, -1, 1, 0),
                    wet: 0.2,
                });
                if (!v) return;
                v.noise({
                    at: t,
                    dur: 0.22,
                    peak: 0.15,
                    attack: 0.05,
                    type: 'bandpass',
                    f: 4000,
                    to: 9500,
                    q: 3,
                });
                v.tone({ f: 3136, at: t, dur: 0.18, peak: 0.035, attack: 0.04 });
                v.tone({ f: 4186, at: t + 0.03, dur: 0.18, peak: 0.028, attack: 0.04 });
                return;
            }
            case 'roll': {
                const v = make('roll', { pan: e.dir * 0.45 });
                if (!v) return;
                v.noise({
                    at: t,
                    dur: 0.4,
                    peak: 0.4,
                    attack: 0.16,
                    type: 'bandpass',
                    f: 420,
                    to: 2800,
                    q: 1.6,
                });
                v.tone({ f: 170, to: 340, at: t, dur: 0.36, peak: 0.09, attack: 0.14 });
                return;
            }
            case 'reflect': {
                const v = at('reflect', { wet: 0.3 });
                if (!v) return;
                const pitch = jitter(0.06);
                for (const [f, dur, peak] of [
                    [523, 0.34, 0.13],
                    [1187, 0.26, 0.1],
                    [1919, 0.19, 0.08],
                    [2751, 0.12, 0.06],
                ]) {
                    v.tone({
                        type: 'triangle',
                        f: f * pitch,
                        to: f * pitch * 0.97,
                        at: t,
                        dur,
                        peak,
                    });
                }
                v.noise({ at: t, dur: 0.03, peak: 0.25, type: 'highpass', f: 3000 });
                return;
            }
            case 'lock': {
                const v = make('lock', { pan: pan * 0.5, dry: true });
                if (!v) return;
                const f = penta(76, e.count - 1);
                v.tone({ type: 'square', f, at: t, dur: 0.045, peak: 0.055 });
                v.tone({ f: f * 2, at: t + 0.035, dur: 0.09, peak: 0.11 });
                return;
            }
            case 'salvo': {
                const v = make('salvo', { wet: 0.2 });
                if (!v) return;
                const n = Math.floor(clamp(e.count, 1, 8, 1));
                for (let i = 0; i < n; i++) {
                    const when = t + i * SALVO_STAGGER;
                    v.noise({
                        at: when,
                        dur: 0.34,
                        peak: 0.24,
                        attack: 0.035,
                        type: 'bandpass',
                        f: 700 * jitter(0.15),
                        to: 4200,
                        q: 1.8,
                    });
                    v.tone({
                        type: 'sawtooth',
                        f: 170 * jitter(0.1),
                        to: 620,
                        at: when,
                        dur: 0.2,
                        peak: 0.04,
                    });
                }
                v.tone({ f: 140, to: 48, at: t, dur: 0.24, peak: 0.34 });
                return;
            }
            case 'missile-hit': {
                const v = at('missile', { wet: 0.14 });
                if (!v) return;
                v.noise({ at: t, dur: 0.24, peak: 0.42, f: 4200 * jitter(0.15), to: 160 });
                v.tone({ f: 185 * jitter(0.1), to: 46, at: t, dur: 0.18, peak: 0.34 });
                v.noise({
                    at: t,
                    dur: 0.2,
                    peak: 0.22,
                    crackle: true,
                    type: 'highpass',
                    f: 2000,
                    rate: 1.5,
                });
                return;
            }
            case 'ability': {
                releaseSustain(0.1);
                const gain = ABILITY_LEVELS[e.ability];
                const v = make('ability', { wet: 0.25, dry: true, gain });
                if (!v) return;
                const { seconds } = ABILITIES[e.ability];
                // Slowed time stretches an ability; `ability-end` releases the voice.
                abilityVoice(v, e.ability, t, seconds + 1.5);
                sustain = { ability: e.ability, voice: v };
                return;
            }
            case 'ability-end': {
                if (sustain?.ability === e.ability) releaseSustain(0.35);
                const v = make('release', { dry: true });
                if (!v) return;
                v.tone({ f: 520, to: 110, at: t, dur: 0.3, peak: 0.1 });
                v.noise({ at: t, dur: 0.3, peak: 0.09, type: 'bandpass', f: 3000, to: 300 });
                return;
            }
            case 'ability-ready': {
                const v = make('ready', { dry: true, wet: 0.25 });
                if (!v) return;
                [69, 76, 81, 85, 88].forEach((note, i) =>
                    bell(v, t + i * 0.065, midi(note), i === 4 ? 0.7 : 0.3, 0.14)
                );
                return;
            }
            case 'pickup': {
                if (e.pickup === 'shard') {
                    const now = g.ctx.currentTime;
                    shardStep = now - lastShard < SHARD_CHAIN_SECONDS ? shardStep + 1 : 0;
                    lastShard = now;
                }
                pickupSound(make, e.pickup, t, pan * 0.6, shardStep);
                return;
            }
            case 'ring': {
                const v = make('ring', { wet: 0.35 });
                if (!v) return;
                const f = penta(72, e.chain - 1);
                bell(v, t, f, 0.6, 0.18);
                bell(v, t + 0.07, f * 1.5, 0.55, 0.11);
                v.noise({
                    at: t,
                    dur: 0.35,
                    peak: 0.14,
                    attack: 0.1,
                    type: 'bandpass',
                    f: 900,
                    to: 5000,
                    q: 1.5,
                });
                return;
            }
            case 'beam-warn': {
                const v = at('beamWarn', { wet: 0.2 });
                if (!v) return;
                const gate = v.group(0.65);
                v.lfo(gate.gain, t, 0.95, 9, 0.35, 34, 'square');
                for (const cents of [-10, 10]) {
                    v.tone({
                        type: 'triangle',
                        f: 620,
                        to: 2100,
                        cents,
                        at: t,
                        dur: 0.95,
                        peak: 0.09,
                        attack: 0.6,
                        release: 0.04,
                        out: gate,
                    });
                }
                return;
            }
            case 'beam-fire': {
                const v = at('beamFire', { wet: 0.25 });
                if (!v) return;
                v.noise({ at: t, dur: 0.06, peak: 0.6, type: 'highpass', f: 1500 });
                const lp = v.filter('lowpass', 2600, 2);
                lp.frequency.setValueAtTime(5200, t);
                lp.frequency.exponentialRampToValueAtTime(300, t + 0.75);
                for (const [f, cents] of [
                    [98, -15],
                    [98, 15],
                    [196, 0],
                ]) {
                    v.tone({
                        type: 'sawtooth',
                        f,
                        cents,
                        at: t,
                        dur: 0.75,
                        peak: 0.17,
                        release: 0.3,
                        out: lp,
                    });
                }
                v.noise({ at: t, dur: 0.6, peak: 0.34, type: 'bandpass', f: 3000, to: 500 });
                v.tone({ f: 120, to: 36, at: t, dur: 0.4, peak: 0.45 });
                return;
            }
            case 'wave': {
                const v = make('stinger', { dry: true, wet: 0.2 });
                if (!v) return;
                v.tone({ type: 'square', f: midi(69), at: t, dur: 0.09, peak: 0.055 });
                v.tone({ type: 'square', f: midi(76), at: t + 0.11, dur: 0.16, peak: 0.055 });
                v.tone({ f: midi(88), at: t + 0.11, dur: 0.3, peak: 0.08 });
                return;
            }
            case 'boss-warning': {
                const v = make('boss', { dry: true, wet: 0.3 });
                if (!v) return;
                const lp = v.filter('lowpass', 2200, 2);
                const beats = WARNING_SECONDS * 0.11;
                for (let i = 0; i < 4; i++) {
                    const when = t + i * beats;
                    for (const [f, cents] of [
                        [466, -8],
                        [622, 8],
                    ]) {
                        v.tone({
                            type: 'sawtooth',
                            f: f * 0.8,
                            to: f,
                            cents,
                            at: when,
                            dur: beats * 0.7,
                            peak: 0.2,
                            attack: 0.02,
                            release: 0.06,
                            out: lp,
                        });
                    }
                }
                const hit = t + WARNING_SECONDS * 0.48;
                braam(v, hit, 38, WARNING_SECONDS * 0.5, 0.1);
                blast(v, hit, 0.9, 0.45, 0.4);
                return;
            }
            case 'boss-start': {
                const v = make('stinger', { dry: true, wet: 0.35 });
                if (!v) return;
                braam(v, t, 33, 1.1, 0.09);
                blast(v, t, 0.6, 0.4);
                return;
            }
            case 'boss-exposed': {
                const v = make('stinger', { dry: true, wet: 0.5 });
                if (!v) return;
                v.noise({ at: t, dur: 0.4, peak: 0.55, type: 'highpass', f: 2500 });
                for (let i = 0; i < 16; i++) {
                    v.tone({
                        f: 1800 + Math.random() * 5200,
                        at: t + Math.random() * Math.random() * 0.45,
                        dur: 0.08 + Math.random() * 0.25,
                        peak: 0.07,
                    });
                }
                v.noise({
                    at: t + 0.05,
                    dur: 0.9,
                    peak: 0.4,
                    crackle: true,
                    type: 'highpass',
                    f: 3000,
                    rate: 1.8,
                });
                v.tone({ f: 130, to: 32, at: t, dur: 0.7, peak: 0.6 });
                return;
            }
            case 'boss-enraged': {
                const v = make('stinger', { dry: true, wet: 0.35 });
                if (!v) return;
                const throat = v.group(0.65);
                v.lfo(throat.gain, t, 1.5, 34, 0.35, 19);
                const formant = v.filter('lowpass', 260, 9, throat);
                formant.frequency.setValueAtTime(220, t);
                formant.frequency.exponentialRampToValueAtTime(950, t + 0.5);
                formant.frequency.exponentialRampToValueAtTime(200, t + 1.5);
                for (const cents of [-30, 0, 35]) {
                    const osc = v.tone({
                        type: 'sawtooth',
                        f: 58,
                        to: 46,
                        cents,
                        at: t,
                        dur: 1.5,
                        peak: 0.24,
                        attack: 0.15,
                        release: 0.5,
                        out: formant,
                    });
                    v.lfo(osc.frequency, t, 1.5, 47, 9);
                }
                v.noise({
                    at: t,
                    dur: 1.4,
                    peak: 0.2,
                    attack: 0.3,
                    type: 'bandpass',
                    f: 500,
                    to: 250,
                    out: throat,
                });
                v.tone({ f: 46, to: 30, at: t, dur: 1.4, peak: 0.4, attack: 0.05 });
                return;
            }
            case 'multiplier': {
                const v = make('multiplier', { dry: true, wet: 0.2 });
                if (!v) return;
                const step = e.value - 2;
                v.tone({ type: 'square', f: penta(64, step), at: t, dur: 0.08, peak: 0.06 });
                v.tone({
                    type: 'square',
                    f: penta(64, step + 3),
                    at: t + 0.07,
                    dur: 0.2,
                    peak: 0.06,
                });
                bell(v, t + 0.07, penta(76, step + 3), 0.4, 0.11);
                return;
            }
            default: {
                const unknown: never = e;
                void unknown;
            }
        }
    }

    function heartbeat(t: number, share: number): void {
        const v = make('heart', { dry: true });
        if (!v) return;
        const level = 0.34 + 0.2 * (1 - share / HEARTBEAT_HULL);
        for (const [offset, scale] of [
            [0, 1],
            [0.17, 0.7],
        ]) {
            v.tone({ f: 82, to: 40, at: t + offset, dur: 0.15, peak: level * scale });
            v.tone({
                type: 'triangle',
                f: 164,
                to: 70,
                at: t + offset,
                dur: 0.08,
                peak: level * scale * 0.3,
            });
            // The knock that small speakers, which lose the bass, still play.
            v.tone({
                type: 'triangle',
                f: 430,
                to: 310,
                at: t + offset,
                dur: 0.07,
                peak: level * scale * 0.4,
            });
            v.noise({
                at: t + offset,
                dur: 0.05,
                peak: level * scale * 0.35,
                type: 'bandpass',
                f: 650,
                q: 1.2,
            });
        }
    }

    return {
        prime() {
            if (disposed) return;
            attempt(() => {
                if (!graph && !failed) {
                    failed = true;
                    const ctx = makeContext();
                    if (!ctx) return;
                    graph = buildGraph(ctx);
                    graph.mix.gain.value = enabled ? MIX_VOLUME : 0;
                    failed = false;
                }
                const ctx = graph?.ctx as AudioContext | undefined;
                // An offline context also reads as suspended, and must not be resumed here.
                if (ctx?.state === 'suspended' && typeof ctx.close === 'function') {
                    void ctx.resume().catch(() => undefined);
                }
            });
        },

        event(e, pan = 0, near = 1) {
            const g = graph;
            if (!g || !enabled) return;
            attempt(() => handle(g, e, clamp(pan, -1, 1, 0), clamp(near, 0, 1, 1)));
        },

        ui(sound) {
            if (!graph || !enabled) return;
            const t = graph.ctx.currentTime + LEAD_SECONDS;
            attempt(() => {
                const hover = sound === 'hover';
                const options = { dry: true, wet: hover ? 0 : 0.2, gain: hover ? 4 : 1.2 };
                const v = make('ui', options);
                if (v) uiSound(v, sound, t);
            });
        },

        warp(seconds) {
            if (!graph || !enabled) return;
            const t = graph.ctx.currentTime + LEAD_SECONDS;
            attempt(() => {
                const v = make('warp', { dry: true, wet: 0.35 });
                if (v) warpSound(v, t, clamp(seconds, 0.4, 8, 2));
            });
        },

        update({ speed, stasis, hullShare, playing }) {
            const g = graph;
            if (!g) return;
            attempt(() => {
                if (!enabled || !playing) {
                    silence();
                    return;
                }
                const now = g.ctx.currentTime;
                if (!hum) {
                    hum = startHum(g);
                }
                const pitch = 34 + clamp(speed, 0, 400, 70) * 0.34;
                if (Math.abs(pitch - hum.pitch) > 0.25) {
                    hum.pitch = pitch;
                    for (const { osc, ratio } of hum.oscs) {
                        osc.frequency.setTargetAtTime(pitch * ratio, now, 0.12);
                    }
                    hum.air.frequency.setTargetAtTime(pitch * 12, now, 0.12);
                }
                if (stasis !== hum.stasis) {
                    hum.stasis = stasis;
                    g.worldFilter.frequency.setTargetAtTime(stasis ? 900 : 18000, now, 0.15);
                    hum.filter.frequency.setTargetAtTime(stasis ? 110 : 240, now, 0.2);
                }
                if (hullShare > 0 && hullShare < HEARTBEAT_HULL && now >= nextBeat) {
                    heartbeat(now + LEAD_SECONDS, hullShare);
                    nextBeat = now + 0.55 + 1.5 * hullShare;
                }
            });
        },

        setEnabled(on) {
            if (on === enabled) return;
            enabled = on;
            const g = graph;
            if (!g) return;
            attempt(() => {
                const now = g.ctx.currentTime;
                g.mix.gain.cancelScheduledValues(now);
                g.mix.gain.setTargetAtTime(on ? MIX_VOLUME : 0, now, 0.02);
                if (on) return;
                silence();
                for (const v of all) v.stop(0.1);
                voices.clear();
                lastStart.clear();
            });
        },

        dispose() {
            if (disposed) return;
            disposed = true;
            const g = graph;
            if (!g) return;
            attempt(() => {
                silence();
                for (const v of all) v.stop(0.02);
                all.clear();
                voices.clear();
                for (const node of g.all) node.disconnect();
                const ctx = g.ctx as AudioContext;
                if (typeof ctx.close === 'function') void ctx.close().catch(() => undefined);
            });
            graph = null;
        },
    };
}
