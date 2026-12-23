import { describe, expect, it, vi } from 'vitest';
import { AssaultEvent } from '../../../../utils/arcade/assault/types';
import { AssaultAudio, AssaultUiSound, createAssaultAudio } from '../assaultAudio';

const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
});

interface FakeNode {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
}

interface FakeSource extends FakeNode {
    kind: string;
    onended: (() => void) | null;
    startedAt: number | null;
    stoppedAt: number | null;
}

/** A Web Audio context with a settable clock that records every node and source. */
function fakeContext(state: AudioContextState = 'running') {
    const nodes: FakeNode[] = [];
    const sources: FakeSource[] = [];
    const node = <T extends object>(extra: T) => {
        const n = { connect: vi.fn(), disconnect: vi.fn(), ...extra };
        nodes.push(n);
        return n;
    };
    const source = <T extends object>(kind: string, extra: T) => {
        const s = node({
            kind,
            onended: null as (() => void) | null,
            startedAt: null as number | null,
            stoppedAt: null as number | null,
            ...extra,
        });
        const full = Object.assign(s, {
            start: vi.fn((at = 0) => {
                s.startedAt = at;
            }),
            stop: vi.fn((at = 0) => {
                s.stoppedAt = at;
            }),
        });
        sources.push(full);
        return full;
    };
    const destination = { connect: vi.fn(), disconnect: vi.fn() };
    const ctx = {
        state,
        currentTime: 10,
        sampleRate: 4000,
        destination,
        resume: vi.fn(() => Promise.resolve()),
        close: vi.fn(() => Promise.resolve()),
        createGain: () => node({ gain: param() }),
        createStereoPanner: () => node({ pan: param() }),
        createBiquadFilter: () => node({ type: '', frequency: param(), Q: param() }),
        createDynamicsCompressor: () =>
            node({
                threshold: param(),
                knee: param(),
                ratio: param(),
                attack: param(),
                release: param(),
            }),
        createWaveShaper: () => node({ curve: null }),
        createConvolver: () => node({ buffer: null }),
        createOscillator: () =>
            source('oscillator', { type: '', frequency: param(), detune: param() }),
        createBufferSource: () =>
            source('noise', { buffer: null, loop: false, playbackRate: param() }),
        createBuffer: (_channels: number, length: number) => {
            const data = new Float32Array(length);
            return { getChannelData: () => data };
        },
    };
    return { ctx: ctx as unknown as AudioContext, raw: ctx, nodes, sources };
}

function primed() {
    const fake = fakeContext();
    const audio = createAssaultAudio(() => fake.ctx);
    audio.prime();
    return { ...fake, audio };
}

const at = { x: 1, y: 2, z: -30 };
/** One of every event; the type makes a missing kind a compile error. */
const EVENTS: { [K in AssaultEvent['kind']]: Extract<AssaultEvent, { kind: K }>[] } = {
    shot: [{ kind: 'shot' }],
    hit: [
        { kind: 'hit', crit: false, enemy: 'drone', ...at },
        { kind: 'hit', crit: true, enemy: 'heavy', ...at },
    ],
    deflect: [{ kind: 'deflect', ...at }],
    kill: (['drone', 'seeker', 'fighter', 'heavy', 'node'] as const).map((enemy) => ({
        kind: 'kill',
        enemy,
        id: 1,
        points: 100,
        ...at,
    })),
    'rock-broken': [{ kind: 'rock-broken', r: 3, ...at }],
    'player-hit': [
        { kind: 'player-hit', damage: 10, shielded: true },
        { kind: 'player-hit', damage: 10, shielded: false },
    ],
    'player-dead': [{ kind: 'player-dead' }],
    graze: [{ kind: 'graze', x: 3, y: 1 }],
    roll: [{ kind: 'roll', dir: -1 }],
    reflect: [{ kind: 'reflect', ...at }],
    lock: [
        { kind: 'lock', count: 1 },
        { kind: 'lock', count: 40 },
    ],
    salvo: [{ kind: 'salvo', count: 8 }],
    'missile-hit': [{ kind: 'missile-hit', ...at }],
    ability: (['lance', 'bastion', 'stasis', 'swarm'] as const).map((ability) => ({
        kind: 'ability',
        ability,
    })),
    'ability-end': [{ kind: 'ability-end', ability: 'lance' }],
    'ability-ready': [{ kind: 'ability-ready' }],
    pickup: (['shard', 'repair', 'charge'] as const).map((pickup) => ({ kind: 'pickup', pickup })),
    ring: [
        { kind: 'ring', chain: 1 },
        { kind: 'ring', chain: 99 },
    ],
    'enemy-shot': [{ kind: 'enemy-shot' }],
    'beam-warn': [{ kind: 'beam-warn' }],
    'beam-fire': [{ kind: 'beam-fire' }],
    wave: [{ kind: 'wave', wave: 2 }],
    'boss-warning': [{ kind: 'boss-warning' }],
    'boss-start': [{ kind: 'boss-start' }],
    'boss-exposed': [{ kind: 'boss-exposed' }],
    'boss-enraged': [{ kind: 'boss-enraged' }],
    'boss-dead': [{ kind: 'boss-dead', ...at }],
    multiplier: [{ kind: 'multiplier', value: 2 }],
};

const PLAYING = { speed: 70, stasis: false, hullShare: 1, playing: true };

/** Fires `onended` on every source, as the browser does once they have all stopped. */
const endAll = (sources: FakeSource[]) => sources.forEach((s) => s.onended?.());

describe('assault audio events', () => {
    for (const [kind, events] of Object.entries(EVENTS)) {
        it(`plays ${kind} from the context clock and releases its nodes`, () => {
            for (const event of events as AssaultEvent[]) {
                const { audio, nodes, sources, ctx } = primed();
                const fixed = nodes.length;
                audio.event(event, 0.5, 0.7);
                expect(sources.length).toBeGreaterThan(0);
                for (const s of sources) {
                    expect(s.startedAt).toBeGreaterThanOrEqual(ctx.currentTime);
                    expect(s.stoppedAt).toBeGreaterThan(s.startedAt ?? Infinity);
                }
                endAll(sources);
                for (const n of nodes.slice(fixed)) expect(n.disconnect).toHaveBeenCalled();
            }
        });
    }

    it('leaves the boss kill to the boss-dead detonation', () => {
        const { audio, sources } = primed();
        audio.event({ kind: 'kill', enemy: 'boss', id: 1, points: 1, ...at });
        expect(sources).toHaveLength(0);
    });

    it('survives a pan and distance that are not numbers', () => {
        const { audio, sources } = primed();
        audio.event({ kind: 'missile-hit', ...at }, NaN, NaN);
        expect(sources.length).toBeGreaterThan(0);
    });

    it('bounds a burst of one kind and frees the limit as the clock moves', () => {
        const { audio, sources, raw } = primed();
        for (let i = 0; i < 50; i++) audio.event({ kind: 'missile-hit', ...at });
        const one = sources.length;
        expect(one).toBeLessThanOrEqual(4);
        for (let i = 0; i < 50; i++) {
            raw.currentTime += 0.05;
            audio.event({ kind: 'missile-hit', ...at });
        }
        // Four voices at once at most, however long the stream lasts.
        // A source stops a moment after its voice ends.
        const sounding = sources.filter((s) => (s.stoppedAt ?? 0) > raw.currentTime + 0.03);
        expect(sounding.length).toBeLessThanOrEqual(4 * one);
        const before = sources.length;
        raw.currentTime += 5;
        audio.event({ kind: 'missile-hit', ...at });
        expect(sources.length).toBe(before + one);
    });
});

describe('assault audio cues that arrive together', () => {
    const pairs: [string, AssaultEvent, AssaultEvent][] = [
        [
            'the multiplier step and the ready jingle',
            { kind: 'multiplier', value: 2 },
            { kind: 'ability-ready' },
        ],
        [
            'an ability ending and the ready jingle',
            { kind: 'ability-end', ability: 'lance' },
            { kind: 'ability-ready' },
        ],
        [
            'a shard and a repair',
            { kind: 'pickup', pickup: 'shard' },
            { kind: 'pickup', pickup: 'repair' },
        ],
    ];
    for (const [name, first, second] of pairs) {
        it(`plays both ${name}`, () => {
            const { audio, sources } = primed();
            audio.event(first);
            const before = sources.length;
            expect(before).toBeGreaterThan(0);
            audio.event(second);
            expect(sources.length).toBeGreaterThan(before);
        });
    }

    it('chimes every ring of a run of them', () => {
        const { audio, sources, raw } = primed();
        for (let chain = 1; chain <= 5; chain++) {
            const before = sources.length;
            audio.event({ kind: 'ring', chain });
            expect(sources.length).toBeGreaterThan(before);
            raw.currentTime += 0.2;
        }
    });
});

describe('assault audio sustained sounds', () => {
    const lance: AssaultEvent = { kind: 'ability', ability: 'lance' };
    const cuts: [string, (audio: AssaultAudio) => void][] = [
        ['ability-end', (a) => a.event({ kind: 'ability-end', ability: 'lance' })],
        ['player-dead', (a) => a.event({ kind: 'player-dead' })],
        ['a pause', (a) => a.update({ ...PLAYING, playing: false })],
        ['sound off', (a) => a.setEnabled(false)],
        ['dispose', (a) => a.dispose()],
    ];
    for (const [name, cut] of cuts) {
        it(`cuts the ability voice short on ${name}`, () => {
            const { audio, sources, raw } = primed();
            audio.event(lance);
            const voice = [...sources];
            raw.currentTime += 0.5;
            cut(audio);
            for (const s of voice) expect(s.stoppedAt).toBeLessThan(raw.currentTime + 0.5);
        });
    }

    it('starts the engine once, and stops it when play stops', () => {
        const { audio, sources } = primed();
        audio.update(PLAYING);
        const engine = sources.length;
        expect(engine).toBeGreaterThan(0);
        audio.update({ ...PLAYING, speed: 140, stasis: true });
        expect(sources).toHaveLength(engine);
        audio.update({ ...PLAYING, playing: false });
        for (const s of sources) expect(s.stoppedAt).not.toBeNull();
        endAll(sources);
        for (const s of sources) expect(s.disconnect).toHaveBeenCalled();
    });

    it('beats like a heart only while the hull is low', () => {
        const { audio, sources, raw } = primed();
        audio.update(PLAYING);
        const engine = sources.length;
        audio.update({ ...PLAYING, hullShare: 0.2 });
        const beat = sources.length;
        expect(beat).toBeGreaterThan(engine);
        audio.update({ ...PLAYING, hullShare: 0.2 });
        expect(sources).toHaveLength(beat);
        raw.currentTime += 2;
        audio.update({ ...PLAYING, hullShare: 0.2 });
        expect(sources.length).toBeGreaterThan(beat);
    });
});

describe('assault audio controls', () => {
    it('plays every interface sound and the warp', () => {
        const { audio, sources, raw } = primed();
        const sounds: AssaultUiSound[] = ['hover', 'select', 'launch', 'draft', 'back'];
        for (const sound of sounds) {
            const before = sources.length;
            audio.ui(sound);
            expect(sources.length).toBeGreaterThan(before);
            raw.currentTime += 3;
        }
        const before = sources.length;
        audio.warp(2);
        expect(sources.length).toBeGreaterThan(before);
        expect(Math.max(...sources.map((s) => s.stoppedAt ?? 0))).toBeGreaterThan(
            raw.currentTime + 2
        );
    });

    it('is silent before it is primed and while turned off', () => {
        const fake = fakeContext();
        const audio = createAssaultAudio(() => fake.ctx);
        audio.event({ kind: 'shot' });
        audio.ui('select');
        audio.update(PLAYING);
        expect(fake.sources).toHaveLength(0);
        audio.setEnabled(false);
        audio.prime();
        audio.event({ kind: 'shot' });
        audio.ui('select');
        audio.warp(2);
        audio.update(PLAYING);
        expect(fake.sources).toHaveLength(0);
        audio.setEnabled(true);
        audio.event({ kind: 'shot' });
        expect(fake.sources.length).toBeGreaterThan(0);
    });

    it('builds one context and resumes it while the browser holds it suspended', () => {
        const { ctx, raw } = fakeContext('suspended');
        const make = vi.fn(() => ctx);
        const audio = createAssaultAudio(make);
        audio.prime();
        audio.prime();
        expect(make).toHaveBeenCalledTimes(1);
        expect(raw.resume).toHaveBeenCalledTimes(2);
    });

    it('closes the context on dispose and stays quiet afterwards', () => {
        const { audio, raw, sources } = primed();
        audio.dispose();
        audio.dispose();
        expect(raw.close).toHaveBeenCalledTimes(1);
        audio.prime();
        audio.event({ kind: 'shot' });
        expect(sources).toHaveLength(0);
    });

    it('does nothing, and does not throw, without Web Audio', () => {
        const factories = [
            undefined,
            () => null,
            () => {
                throw new Error('no audio');
            },
        ];
        for (const factory of factories) {
            const audio = createAssaultAudio(factory);
            expect(() => {
                audio.prime();
                audio.event({ kind: 'player-dead' });
                audio.ui('launch');
                audio.warp(3);
                audio.update(PLAYING);
                audio.setEnabled(false);
                audio.dispose();
            }).not.toThrow();
        }
    });
});
