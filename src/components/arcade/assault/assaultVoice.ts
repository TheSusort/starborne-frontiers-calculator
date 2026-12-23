/**
 * The sound graph of Frontier Assault and the voices played into it. Everything is synthesised
 * with the Web Audio API; there are no sound files besides the soundtrack.
 *
 * Signal path of the effects: voices of the world pass a lowpass that Stasis closes, others go
 * straight on; both meet in `game`, which a pause mutes. Interface sounds skip that. Big sounds
 * also send to a generated reverb. The effects then pass a compressor, their volume and the
 * `master`, where the music joins them, so an explosion never pumps the music. Last is a soft
 * clipper that keeps the sum below full scale.
 */

const FX_VOLUME = 0.8;
export const LEAD_SECONDS = 0.005;
/** Browsers' compressors look ahead by delaying what they pass, so an effect leaves the graph
 *  this much after the music that was played with it. */
export const FX_DELAY_SECONDS = 0.006;
const SILENT = 0.0001;
const WORLD_OPEN = 18000;
const WORLD_STASIS = 900;

/** `amount` 0.1 gives 0.9..1.1. */
export const jitter = (amount: number): number => 1 + (Math.random() * 2 - 1) * amount;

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

export interface Graph {
    ctx: BaseAudioContext;
    buffers: Buffers;
    /** Where voices go: through the Stasis lowpass, past it, or past the pause as well. */
    world: AudioNode;
    game: GainNode;
    fx: GainNode;
    reverb: AudioNode;
    fxLevel: GainNode;
    /** Everything, music included, just before the clipper. */
    master: GainNode;
    setStasis(on: boolean): void;
    disconnect(): void;
}

export function buildGraph(ctx: BaseAudioContext): Graph {
    const fx = ctx.createGain();
    fx.gain.value = FX_VOLUME;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 8;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    // The compressor adds its own make-up gain; the trim takes it back, and leaves the
    // soundtrack room to be heard between the shots.
    const trim = ctx.createGain();
    trim.gain.value = 0.7;
    const fxLevel = ctx.createGain();
    const master = ctx.createGain();
    // The shaper's curve spans -2..2, so it is fed at half level.
    const half = ctx.createGain();
    half.gain.value = 0.5;
    const shaper = ctx.createWaveShaper();
    shaper.curve = clipCurve();
    fx.connect(comp);
    comp.connect(trim);
    trim.connect(fxLevel);
    fxLevel.connect(master);
    master.connect(half);
    half.connect(shaper);
    shaper.connect(ctx.destination);

    const game = ctx.createGain();
    game.connect(fx);
    const lowpass = (out: AudioNode) => {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = WORLD_OPEN;
        filter.Q.value = 0.5;
        filter.connect(out);
        return filter;
    };
    const world = lowpass(game);

    const reverb = ctx.createConvolver();
    reverb.buffer = makeImpulse(ctx, 2.4);
    const wetLevel = ctx.createGain();
    wetLevel.gain.value = 0.7;
    // The tail rings on over a pause, as an echo would.
    const wet = lowpass(fx);
    reverb.connect(wetLevel);
    wetLevel.connect(wet);

    const nodes = [fx, comp, trim, fxLevel, master, half, shaper, game, world, reverb];
    return {
        ctx,
        buffers: makeBuffers(ctx),
        world,
        game,
        fx,
        reverb,
        fxLevel,
        master,
        setStasis(on) {
            for (const filter of [world, wet]) {
                filter.frequency.setTargetAtTime(
                    on ? WORLD_STASIS : WORLD_OPEN,
                    ctx.currentTime,
                    0.15
                );
            }
        },
        disconnect() {
            for (const node of [...nodes, wetLevel, wet]) node.disconnect();
        },
    };
}

export interface VoiceOptions {
    pan?: number;
    gain?: number;
    /** Reverb send, 0..1. */
    wet?: number;
    /** Skips the Stasis lowpass. */
    dry?: boolean;
    /** An interface sound: heard over a pause too. */
    ui?: boolean;
}

export interface ToneOptions {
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

export interface NoiseOptions {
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
export class Voice {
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
        tail.connect(options.ui ? graph.fx : options.dry ? graph.game : graph.world);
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

// ----------------------------------------------------------------------------------- engine hum

const HUM_LEVEL = 0.6;
const HUM_FILTER = 240;

/** The ship's engine, for as long as it flies. */
export interface Hum {
    set(pitch: number, stasis: boolean): void;
    stop(): void;
}

export function startHum(graph: Graph): Hum {
    const { ctx } = graph;
    let pitch = 58;
    let stasis = false;
    const level = ctx.createGain();
    level.gain.value = 0;
    level.gain.setTargetAtTime(HUM_LEVEL, ctx.currentTime, 0.25);
    level.connect(graph.world);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = HUM_FILTER;
    filter.Q.value = 3;
    filter.connect(level);
    const nodes: AudioNode[] = [level, filter];
    const sources: AudioScheduledSourceNode[] = [];
    const layer = (type: OscillatorType, ratio: number, gain: number, out: AudioNode) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = pitch * ratio;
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

    return {
        set(nextPitch, nextStasis) {
            const now = ctx.currentTime;
            if (Math.abs(nextPitch - pitch) > 0.25) {
                pitch = nextPitch;
                for (const { osc, ratio } of oscs) {
                    osc.frequency.setTargetAtTime(pitch * ratio, now, 0.12);
                }
                air.frequency.setTargetAtTime(pitch * 12, now, 0.12);
            }
            if (nextStasis !== stasis) {
                stasis = nextStasis;
                filter.frequency.setTargetAtTime(stasis ? 110 : HUM_FILTER, now, 0.2);
            }
        },
        stop() {
            const now = ctx.currentTime;
            level.gain.cancelScheduledValues(now);
            level.gain.setTargetAtTime(0, now, 0.06);
            let live = sources.length;
            for (const source of sources) {
                source.onended = () => {
                    source.disconnect();
                    if (--live === 0) for (const node of nodes) node.disconnect();
                };
                source.stop(now + 0.35);
            }
        },
    };
}
