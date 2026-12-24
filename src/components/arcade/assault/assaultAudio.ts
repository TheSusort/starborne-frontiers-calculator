/**
 * Frontier Assault's sound: every effect is synthesised (`assaultSounds.ts`) into one graph
 * (`assaultVoice.ts`) that the soundtrack plays in as well (`assaultMusic.ts`). While it does,
 * the battle plays along: an effect's physical attack is instant, and its note lands on the
 * track's next sixteenth, in its key.
 *
 * All timing, including rate limits, reads the audio context's clock, so an `OfflineAudioContext`
 * renders exactly what a player hears. Nothing throws where Web Audio is missing or suspended.
 */
import { ABILITIES } from '../../../utils/arcade/assault/abilities';
import type { AbilityKind, AssaultEvent } from '../../../utils/arcade/assault/types';
import { BEATS_PER_BAR, noteHz } from '../../../utils/music/beats';
import {
    createAssaultMusic,
    LOW_HULL,
    type AssaultMusic,
    type MusicDeps,
    type MusicMood,
} from './assaultMusic';
import * as sounds from './assaultSounds';
import type { AssaultUiSound, Band } from './assaultSounds';
import {
    buildGraph,
    FX_DELAY_SECONDS,
    jitter,
    LEAD_SECONDS,
    startHum,
    Voice,
    type Graph,
    type Hum,
    type VoiceOptions,
} from './assaultVoice';

export type { AssaultMusic, AssaultUiSound, MusicMood };
export { DEATH_BLAST_SECONDS, WARNING_HIT_SECONDS } from './assaultSounds';

export interface AssaultAudio {
    /** Creates/unlocks the context; call from every user gesture. */
    prime(): void;
    /** Plays the sound for a simulation event; `pan` -1..1, `near` 0..1 loudness by distance. */
    event(e: AssaultEvent, pan?: number, near?: number): void;
    /** Interface sounds are heard over a pause. 'draft' is the draft opening, 'cleared' the
     *  sector's title, 'best' a debrief with a new record, instead of 'debrief'. */
    ui(sound: AssaultUiSound): void;
    /** A rising roar, a whoosh and a boom that lands after `seconds`. */
    warp(seconds: number): void;
    /** Every frame, in every phase: engine hum pitch by speed, filter down in stasis, low hull
     *  heartbeat, and the music's clock. `playing: false` mutes the game. */
    update(p: { speed: number; stasis: boolean; hullShare: number; playing: boolean }): void;
    /** 0..1: the heartbeat of a low hull as it is heard now, for the view to beat with. It beats
     *  without sound too. */
    readonly heartbeat: number;
    /** Volumes 0..1. The defaults of `ui/settings.ts` are the measured mix. */
    setVolumes(volumes: { music: number; effects: number }): void;
    /** A pause: the game falls silent where it is, a running ability with it, and the music goes
     *  under. `resume`, or an update with `playing: true`, carries on. A hidden page silences
     *  everything by itself. */
    suspend(): void;
    resume(): void;
    setEnabled(on: boolean): void;
    readonly music: AssaultMusic;
    dispose(): void;
}

type ContextFactory = () => BaseAudioContext | null;

/** Pickups closer together than this keep climbing the shard scale. */
const SHARD_CHAIN_SECONDS = 0.4;
/** Kills closer together than this keep the tune going. */
const KILL_CHAIN_SECONDS = 1.4;
/** The tune of a run of kills, as steps of the scale. */
const KILL_TUNE = [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 3];
/** The engine's pitch at cruising speed, which is brought to a note of the key. */
const CRUISE_HZ = 57.8;

/** Seconds between two heartbeats at a share of the hull below `LOW_HULL`. With music each waits
 *  for the next beat; read `AssaultAudio.heartbeat` to follow them. */
export function heartbeatPeriod(hullShare: number): number {
    return 0.55 + 1.5 * clamp(hullShare, 0, LOW_HULL, LOW_HULL);
}

/** Concurrent voices and the shortest gap between two starts, per sound family. */
const LIMITS = {
    shot: [3, 0.075],
    enemyShot: [2, 0.16],
    hit: [3, 0.045],
    crit: [3, 0.07],
    deflect: [2, 0.09],
    lock: [8, 0.03],
    salvo: [2, 0.2],
    missile: [4, 0.045],
    explosion: [6, 0.035],
    bigExplosion: [3, 0.08],
    note: [8, 0],
    rock: [3, 0.06],
    hurt: [2, 0.15],
    shieldGone: [1, 0.5],
    shieldBack: [1, 0.5],
    graze: [2, 0.12],
    roll: [2, 0.2],
    rollReady: [1, 0.3],
    reflect: [3, 0.06],
    counter: [1, 0.3],
    shard: [4, 0.045],
    pickup: [2, 0.12],
    ring: [5, 0.08],
    ringEnd: [2, 0.2],
    ability: [2, 0.2],
    release: [1, 0.2],
    ready: [1, 0.5],
    multiplier: [1, 0.3],
    multiplierLost: [1, 0.3],
    beamWarn: [3, 0.12],
    beamFire: [3, 0.12],
    beamOver: [2, 0.12],
    stinger: [3, 0.25],
    fork: [2, 0.05],
    part: [2, 0.1],
    boss: [2, 1],
    blast: [1, 1],
    death: [1, 1],
    heart: [2, 0.3],
    ui: [3, 0.04],
    cue: [3, 0.1],
    warp: [1, 0.5],
} as const;
type Family = keyof typeof LIMITS;

/** Mix trim per family, so that each stands out from the soundtrack in its own band. */
const LEVELS: Partial<Record<Family, number>> = {
    shot: 2.5,
    enemyShot: 3,
    hit: 3.8,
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
    roll: 1.8,
    rollReady: 1.3,
    reflect: 2,
    shard: 1.6,
    pickup: 1.3,
    release: 1.5,
    multiplierLost: 1.8,
    beamWarn: 1.8,
    beamOver: 1.6,
    fork: 1.6,
    heart: 1.1,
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

const clamp = (v: number, lo: number, hi: number, fallback: number): number =>
    Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

type Make = (family: Family, options?: VoiceOptions) => Voice | null;

/** Notes of one kind that share the grid: when the last of them sounds, by the context's clock. */
interface Lane {
    last: number;
}

export function createAssaultAudio(
    makeContext: ContextFactory = browserContext,
    musicDeps?: MusicDeps
): AssaultAudio {
    const music = createAssaultMusic(musicDeps);
    let graph: Graph | null = null;
    let failed = false;
    let disposed = false;
    let enabled = true;
    /** The page is hidden, and the whole graph sleeps. */
    let asleep = false;
    let sleeping: ReturnType<typeof setTimeout> | undefined;
    /** The game is mute: `held` by a pause, or not being played. */
    let held = false;
    let frozen = false;
    let effects = 1;

    let hum: Hum | null = null;
    let stasis = false;
    /** The running ability. Its voice is gone while the game is mute; `spent` is how long it has
     *  sounded. */
    let sustain: {
        ability: AbilityKind;
        voice: Voice | null;
        since: number;
        spent: number;
    } | null = null;
    let burn: Voice | null = null;

    let nextBeat = 0;
    let beatAt = -Infinity;
    let beatClock: 'context' | 'page' = 'page';
    let shardStep = 0;
    let lastShard = -Infinity;
    let killStep = 0;
    let lastKill = -Infinity;
    let missileStep = 0;
    const lanes = {
        lock: { last: -Infinity },
        kill: { last: -Infinity },
        missile: { last: -Infinity },
        ring: { last: -Infinity },
    };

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

    /** When to play an effect so that it leaves the graph on the music's first grid line at or
     *  after `t`; null without a beat. */
    const onLine = (t: number, perBeat: number): number | null => {
        const line = music.nextLine(t + FX_DELAY_SECONDS, perBeat);
        return line === null ? null : line - FX_DELAY_SECONDS;
    };

    const band: Band = {
        hz: (step, around) => noteHz(music.key, step, around),
        line: (t, perBeat) => onLine(t, perBeat) ?? t,
        gap: (perBeat, fallback) => (music.beat === null ? fallback : music.beat / perBeat),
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

    /** When the next note of `lane` sounds. Each sixteenth takes one; a crowd either rolls on in
     *  thirty-seconds or is let go (null). */
    const slot = (lane: Lane, t: number, crowd: 'roll' | 'skip'): number | null => {
        const line = onLine(t, 4);
        if (line === null) {
            if (crowd === 'skip' && t - lane.last < 0.05) return null;
            lane.last = t;
            return t;
        }
        let at: number | null = line;
        if (line <= lane.last + 0.004) {
            at = crowd === 'roll' ? onLine(lane.last + 0.004, 8) : null;
            if (at !== null && at - t > 0.3) at = null;
        }
        if (at !== null) lane.last = at;
        return at;
    };

    const master = () => {
        if (!graph) return;
        const { gain } = graph.master;
        const now = graph.ctx.currentTime;
        gain.cancelScheduledValues(now);
        gain.setTargetAtTime(enabled && !asleep ? 1 : 0, now, 0.012);
    };

    // ----------------------------------------------------------------------- mute and carry on

    const releaseSustain = (seconds: number) => {
        sustain?.voice?.stop(seconds);
        sustain = null;
    };

    const playSustain = (g: Graph, resumed: boolean) => {
        if (!sustain) return;
        const { ability } = sustain;
        // Slowed time stretches an ability; `ability-end` releases the voice.
        const left = ABILITIES[ability].seconds + 1.5 - sustain.spent;
        const voice =
            left > 0.5
                ? make('ability', { wet: 0.25, dry: true, gain: ABILITY_LEVELS[ability] })
                : null;
        if (voice) {
            const t = g.ctx.currentTime + LEAD_SECONDS;
            sounds.ability(voice, ability, t, left, band, resumed);
        }
        sustain.voice = voice;
        sustain.since = g.ctx.currentTime;
    };

    const freeze = (g: Graph, tau: number) => {
        if (frozen) return;
        frozen = true;
        const now = g.ctx.currentTime;
        g.game.gain.cancelScheduledValues(now);
        g.game.gain.setTargetAtTime(0, now, tau);
        hum?.stop();
        hum = null;
        if (sustain?.voice) {
            sustain.spent += now - sustain.since;
            sustain.voice.stop(tau * 5);
            sustain.voice = null;
        }
    };

    const thaw = (g: Graph) => {
        if (!frozen) return;
        frozen = false;
        const now = g.ctx.currentTime;
        g.game.gain.cancelScheduledValues(now);
        g.game.gain.setTargetAtTime(1, now, 0.02);
        lastStart.delete('ability');
        if (sustain && !sustain.voice) playSustain(g, true);
    };

    const wake = () => {
        const ctx = graph?.ctx as AudioContext | undefined;
        // An offline context also reads as suspended, and must not be resumed here.
        if (!ctx || asleep || typeof ctx.close !== 'function') return;
        if (ctx.state !== 'running' && ctx.state !== 'closed') {
            void ctx.resume().catch(() => undefined);
        }
    };

    const setAsleep = (on: boolean) => {
        if (on === asleep) return;
        asleep = on;
        clearTimeout(sleeping);
        attempt(() => {
            master();
            if (on) {
                const ctx = graph?.ctx as AudioContext | undefined;
                sleeping = setTimeout(() => void ctx?.suspend().catch(() => undefined), 60);
            } else wake();
            music.setAsleep(on);
        });
    };
    const onVisibility = () => setAsleep(document.hidden);

    const prime = () => {
        if (disposed) return;
        attempt(() => {
            if (!graph && !failed) {
                failed = true;
                const ctx = makeContext();
                if (!ctx) return;
                graph = buildGraph(ctx);
                graph.master.gain.value = enabled ? 1 : 0;
                graph.fxLevel.gain.value = effects;
                music.attach(ctx, graph.master);
                if (typeof document !== 'undefined') {
                    document.addEventListener('visibilitychange', onVisibility);
                }
                failed = false;
            }
            wake();
            music.prime();
        });
    };

    // ------------------------------------------------------------------------------- the events

    function handle(g: Graph, e: AssaultEvent, pan: number, near: number): void {
        const t = g.ctx.currentTime + LEAD_SECONDS;
        const loud = 0.2 + 0.8 * near;
        const at = (family: Family, options: VoiceOptions = {}) =>
            make(family, { pan, ...options, gain: (options.gain ?? 1) * loud });
        /** A sound with neither place nor distance, past the Stasis lowpass. */
        const cue = (family: Family, wet: number, play: (v: Voice) => void) => {
            const v = make(family, { dry: true, wet });
            if (v) play(v);
        };

        switch (e.kind) {
            case 'shot': {
                const v = make('shot');
                if (v) sounds.shot(v, t);
                return;
            }
            case 'enemy-shot': {
                const v = at('enemyShot');
                if (v) sounds.enemyShot(v, t);
                return;
            }
            case 'hit': {
                const v = at('hit');
                if (v) sounds.hit(v, t);
                const ping = e.crit ? at('crit', { wet: 0.18 }) : null;
                if (ping) sounds.crit(ping, t, band);
                return;
            }
            case 'deflect': {
                const v = at('deflect', { wet: 0.12 });
                if (v) sounds.deflect(v, t, band);
                return;
            }
            case 'kill': {
                // `boss-dead` and `boss-blast` carry the boss's end.
                if (e.enemy === 'boss') return;
                const { size, level } = sounds.EXPLOSIONS[e.enemy];
                const big = size > 0.7;
                const v = at(big ? 'bigExplosion' : 'explosion', { wet: big ? 0.4 : 0.12 });
                if (v) sounds.blast(v, t, size * jitter(0.08), level, 0.4 + 0.6 * near);
                if (big) music.duck(0.5, 0.4);
                killStep = t - lastKill < KILL_CHAIN_SECONDS ? killStep + 1 : 0;
                lastKill = t;
                const when = slot(lanes.kill, t, big || e.salvo > 0 ? 'roll' : 'skip');
                const n =
                    when === null
                        ? null
                        : make('note', { pan: pan * 0.6, gain: 0.6 + 0.4 * near, wet: 0.22 });
                if (n && when !== null) {
                    // A salvo's kills climb; others walk around the tune.
                    const step =
                        e.salvo > 0 ? Math.min(9, e.salvo) : KILL_TUNE[killStep % KILL_TUNE.length];
                    sounds.killNote(n, when, band, e.enemy, step);
                }
                return;
            }
            case 'rock-broken': {
                const v = at('rock', { wet: 0.12 });
                if (v) sounds.rockBroken(v, t, clamp(e.r / 5, 0.15, 1, 0.4));
                return;
            }
            case 'player-hit': {
                if (!e.shielded) music.duck(0.6, 0.25);
                const v = make('hurt', { dry: true });
                if (!v) return;
                if (e.shielded) sounds.shieldHit(v, t);
                else sounds.hullHit(v, t, band);
                return;
            }
            case 'shield-down':
                cue('shieldGone', 0.2, (v) => sounds.shieldDown(v, t));
                return;
            case 'shield-up':
                cue('shieldBack', 0.2, (v) => sounds.shieldUp(v, t, band));
                return;
            case 'player-dead': {
                releaseSustain(0.1);
                burn?.stop(0.1);
                music.tapeStop();
                cue('death', 0.4, (v) => sounds.playerDeath(v, t));
                return;
            }
            case 'graze': {
                const v = make('graze', { pan: clamp((e.x / 14) * 0.6, -1, 1, 0), wet: 0.2 });
                if (v) sounds.graze(v, t, band);
                return;
            }
            case 'roll': {
                const v = make('roll', { pan: e.dir * 0.45 });
                if (v) sounds.roll(v, t);
                return;
            }
            case 'roll-ready':
                cue('rollReady', 0, (v) => sounds.rollReady(v, t, band));
                return;
            case 'reflect': {
                const v = at('reflect', { wet: 0.3 });
                if (v) sounds.reflect(v, t);
                return;
            }
            case 'counter': {
                const strike = onLine(t + 0.4, 4) ?? t + 0.45;
                music.duck(0.3, strike - t);
                cue('counter', 0.4, (v) => sounds.counter(v, t, band, strike));
                return;
            }
            case 'lock': {
                const v = make('lock', { pan: pan * 0.5, dry: true });
                if (!v) return;
                sounds.lockTick(v, t);
                const when = slot(lanes.lock, t, 'roll');
                if (when !== null) sounds.lockNote(v, when, band, e.count);
                return;
            }
            case 'salvo': {
                missileStep = 0;
                const v = make('salvo', { wet: 0.2 });
                const count = Math.floor(clamp(e.count, 1, 8, 1));
                if (v) sounds.salvo(v, t, count, band.gap(8, 0.05));
                return;
            }
            case 'missile-hit': {
                const v = at('missile', { wet: 0.14 });
                if (v) sounds.missileHit(v, t);
                const when = slot(lanes.missile, t, 'skip');
                const n =
                    when === null
                        ? null
                        : make('note', { pan: pan * 0.6, gain: 0.6 + 0.4 * near, wet: 0.15 });
                if (n && when !== null) sounds.missileNote(n, when, band, missileStep++ % 10);
                return;
            }
            case 'ability': {
                releaseSustain(0.1);
                sustain = { ability: e.ability, voice: null, since: t, spent: 0 };
                playSustain(g, false);
                return;
            }
            case 'ability-end': {
                if (sustain?.ability === e.ability) releaseSustain(0.35);
                cue('release', 0, (v) => sounds.abilityEnd(v, t));
                return;
            }
            case 'ability-ready':
                cue('ready', 0.25, (v) => sounds.abilityReady(v, t, band));
                return;
            case 'pickup': {
                const { pickup } = e;
                if (pickup === 'shard') {
                    shardStep = t - lastShard < SHARD_CHAIN_SECONDS ? shardStep + 1 : 0;
                    lastShard = t;
                }
                const v = make(pickup === 'shard' ? 'shard' : 'pickup', {
                    pan: pan * 0.6,
                    wet: 0.14,
                });
                if (v) sounds.pickup(v, pickup, t, band, shardStep);
                return;
            }
            case 'ring': {
                const v = make('ring', { wet: 0.35 });
                if (v) sounds.ring(v, t, slot(lanes.ring, t, 'roll') ?? t, band, e.chain);
                return;
            }
            case 'ring-chain':
                cue('ringEnd', 0.4, (v) => sounds.ringChain(v, t, band));
                return;
            case 'ring-missed':
                cue('ringEnd', 0.15, (v) => sounds.ringMissed(v, t, band));
                return;
            case 'beam-warn': {
                const v = at('beamWarn', { wet: 0.2 });
                if (v) sounds.beamWarn(v, t, band);
                return;
            }
            case 'beam-fire': {
                const v = at('beamFire', { wet: 0.25 });
                if (v) sounds.beamFire(v, t, band);
                return;
            }
            case 'beam-over': {
                const v = at('beamOver', { wet: 0.15 });
                if (v) sounds.beamOver(v, t);
                return;
            }
            case 'wave':
                cue('stinger', 0.2, (v) => sounds.wave(v, t, band));
                return;
            case 'fork':
                for (const side of [-1, 1] as const) {
                    lastStart.delete('fork');
                    const v = make('fork', { pan: side * 0.7, dry: true, wet: 0.35 });
                    const when = band.line(t, 4) + (side < 0 ? 0 : band.gap(2, 0.22));
                    if (v) sounds.forkGate(v, when, band, side);
                }
                return;
            case 'fork-taken':
                cue('stinger', 0.3, (v) =>
                    e.contract === null
                        ? sounds.plainTaken(v, t, band)
                        : sounds.contractTaken(v, t, band)
                );
                return;
            case 'boss-warning':
                cue('boss', 0.3, (v) => sounds.bossWarning(v, t, band));
                return;
            case 'boss-start':
                cue('stinger', 0.35, (v) => sounds.bossStart(v, t, band));
                return;
            case 'boss-part':
                music.duck(0.5, 0.4);
                cue('part', 0.45, (v) => sounds.bossPart(v, t, band, clamp(3 - e.left, 0, 3, 0)));
                return;
            case 'boss-exposed':
                cue('stinger', 0.5, (v) => sounds.bossExposed(v, t));
                return;
            case 'boss-enraged': {
                // The music goes down with the lights and comes back on the bar.
                const back = music.nextLine(t + 0.9, 0.25);
                music.duck(0.22, back === null ? 1.2 : back - t);
                cue('stinger', 0.35, (v) => sounds.blackout(v, t, band));
                return;
            }
            case 'boss-dead': {
                releaseSustain(0.3);
                music.holdBreath();
                burn = make('boss', { pan: pan * 0.4, wet: 0.45, dry: true });
                if (burn) sounds.bossBurn(burn, t, band);
                return;
            }
            case 'boss-blast': {
                burn?.stop(0.03);
                burn = null;
                music.release();
                music.duck(0.15, 1.2);
                const v = make('blast', { pan: pan * 0.4, wet: 0.55, dry: true });
                if (v) sounds.bossBlast(v, t, band);
                return;
            }
            case 'multiplier':
                cue('multiplier', 0.2, (v) => sounds.multiplierUp(v, t, band, e.value));
                return;
            case 'multiplier-lost':
                cue('multiplierLost', 0.15, (v) => sounds.multiplierLost(v, t, band));
                return;
            default: {
                const unknown: never = e;
                void unknown;
            }
        }
    }

    /** Beats while the hull is low, on the music's beat when there is one. */
    function beat(share: number, audible: boolean): void {
        if (!(share > 0 && share < LOW_HULL)) return;
        const now = pulseClock();
        if (now < nextBeat) return;
        const period = heartbeatPeriod(share);
        const line = audible ? onLine(now + LEAD_SECONDS, 1) : null;
        beatAt = line ?? now + LEAD_SECONDS;
        // With music the next beat after most of a period is close enough to it.
        nextBeat = beatAt + period * (line === null ? 1 : 0.7);
        const v = audible ? make('heart', { dry: true }) : null;
        if (v) sounds.heartbeat(v, beatAt, 0.34 + 0.2 * (1 - share / LOW_HULL));
    }

    const pulseClock = (): number => {
        const running = graph !== null && (graph.ctx.state ?? 'running') === 'running';
        const kind = running ? 'context' : 'page';
        if (kind !== beatClock) {
            beatClock = kind;
            nextBeat = 0;
            beatAt = -Infinity;
        }
        return graph && running ? graph.ctx.currentTime : performance.now() / 1000;
    };

    // ------------------------------------------------------------------------------------ the api

    const hold = (on: boolean) => {
        if (on === held) return;
        held = on;
        attempt(() => {
            music.setHeld(on);
            if (graph && on) freeze(graph, 0.012);
        });
    };

    return {
        prime,

        event(e, pan = 0, near = 1) {
            const g = graph;
            if (!g) return;
            if (!enabled) {
                // An ability started or over while the sound is off is still known when it is on.
                if (e.kind === 'ability') {
                    sustain = { ability: e.ability, voice: null, since: 0, spent: 0 };
                } else if (e.kind === 'ability-end' || e.kind === 'player-dead') sustain = null;
                return;
            }
            attempt(() => handle(g, e, clamp(pan, -1, 1, 0), clamp(near, 0, 1, 1)));
        },

        ui(sound) {
            attempt(() => {
                if (sound === 'launch') {
                    // A new run: nothing of the last one carries over.
                    releaseSustain(0.05);
                    burn?.stop(0.05);
                    burn = null;
                }
                if (sound === 'launch' || sound === 'cleared') music.release();
                if (sound === 'launch' || sound === 'debrief' || sound === 'best') music.revive();
                if (!graph || !enabled || asleep) return;
                const t = graph.ctx.currentTime + LEAD_SECONDS;
                const short = sound === 'hover' || sound === 'select' || sound === 'back';
                const v = make(short ? 'ui' : 'cue', {
                    ui: true,
                    wet: sound === 'hover' ? 0 : 0.2,
                });
                if (v) sounds.interfaceSound(v, sound, t, band);
            });
        },

        warp(seconds) {
            attempt(() => {
                music.release();
                music.revive();
                if (!graph || !enabled) return;
                hold(false);
                thaw(graph);
                const v = make('warp', { dry: true, wet: 0.35 });
                const t = graph.ctx.currentTime + LEAD_SECONDS;
                if (v) sounds.warp(v, t, clamp(seconds, 0.4, 8, 2), band);
            });
        },

        update({ speed, stasis: slowed, hullShare, playing }) {
            attempt(() => {
                const g = graph;
                if (playing) hold(false);
                music.tick();
                if (playing) beat(hullShare, g !== null && enabled);
                if (!g) return;
                if (!enabled || !playing) {
                    freeze(g, 0.12);
                    return;
                }
                thaw(g);
                hum ??= startHum(g);
                const root = band.hz(0, 34);
                // The nearest of the key's root and fifth to the engine's own pitch.
                let tuned = root;
                for (const f of [root * 0.75, root * 1.5]) {
                    const away = (x: number) => Math.abs(Math.log(x / CRUISE_HZ));
                    if (away(f) < away(tuned)) tuned = f;
                }
                hum.set((34 + clamp(speed, 0, 400, 70) * 0.34) * (tuned / CRUISE_HZ), slowed);
                if (slowed !== stasis) {
                    stasis = slowed;
                    g.setStasis(stasis);
                }
            });
        },

        get heartbeat() {
            const since = pulseClock() - beatAt;
            if (!(since >= 0)) return 0;
            const thump = (s: number) => (s < 0 ? 0 : Math.exp(-7 * s));
            return Math.max(thump(since), 0.7 * thump(since - 0.17));
        },

        setVolumes(volumes) {
            // Squared, so the slider moves evenly by ear.
            effects = Math.pow(clamp(volumes.effects, 0, 1, 1), 2);
            attempt(() => {
                music.setVolume(volumes.music);
                graph?.fxLevel.gain.setTargetAtTime(effects, graph.ctx.currentTime, 0.02);
            });
        },

        suspend: () => hold(true),
        resume: () => {
            hold(false);
            attempt(wake);
        },

        setEnabled(on) {
            if (on === enabled) return;
            enabled = on;
            attempt(() => {
                music.setEnabled(on);
                const g = graph;
                if (!g) return;
                master();
                if (on) return;
                freeze(g, 0.02);
                for (const v of all) v.stop(0.1);
                voices.clear();
                lastStart.clear();
            });
        },

        music: {
            start() {
                prime();
                attempt(() => music.start());
            },
            stop: () => attempt(() => music.stop()),
            next: () => attempt(() => music.next()),
            clock: (out) => music.clock(out),
            get title() {
                return music.title;
            },
            setMood: (mood) => attempt(() => music.setMood(mood)),
            untilBar() {
                if (!graph) return music.untilBar();
                // An event's sound starts LEAD_SECONDS after it.
                const now = graph.ctx.currentTime + LEAD_SECONDS;
                const line = onLine(now, 1 / BEATS_PER_BAR);
                return line === null ? music.untilBar() : line - now;
            },
        },

        dispose() {
            if (disposed) return;
            disposed = true;
            clearTimeout(sleeping);
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', onVisibility);
            }
            attempt(() => music.dispose());
            const g = graph;
            if (!g) return;
            attempt(() => {
                freeze(g, 0.01);
                for (const v of all) v.stop(0.02);
                all.clear();
                voices.clear();
                g.disconnect();
                const ctx = g.ctx as AudioContext;
                if (typeof ctx.close === 'function') void ctx.close().catch(() => undefined);
            });
            graph = null;
        },
    };
}
