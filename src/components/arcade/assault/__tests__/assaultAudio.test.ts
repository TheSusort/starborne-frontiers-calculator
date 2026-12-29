import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssaultEvent } from '../../../../utils/arcade/assault/types';
import { nextOnGrid, noteHz, TRACK_BEATS, TRACK_SOUND } from '../../../../utils/music/beats';
import {
    createAssaultAudio,
    heartbeatPeriod,
    type AssaultAudio,
    type AssaultUiSound,
} from '../assaultAudio';
import { FX_DELAY_SECONDS, LEAD_SECONDS } from '../assaultVoice';
import { fakeContext, fakeElement, fakeShared, type FakeSource } from './fakeAudio';

const TRACK = '/audio/disco4.mp3';

function primed() {
    const fake = fakeContext();
    const media = fakeElement();
    const shared = fakeShared({ track: TRACK, time: 20, playing: false });
    const audio = createAssaultAudio(() => fake.ctx, {
        shared: () => shared,
        makeElement: () => media.element,
    });
    audio.prime();
    /** Frames of flight with the music on, until the beat is known. */
    const fly = (seconds: number) => {
        for (let t = 0; t < seconds; t += 1 / 60) {
            fake.raw.currentTime += 1 / 60;
            if (!media.element.paused) media.element.currentTime += 1 / 60;
            audio.update(PLAYING);
        }
    };
    /** Where in the track an effect is heard that starts at a context time. */
    const inTrack = (at: number) =>
        media.element.currentTime + at - fake.raw.currentTime + FX_DELAY_SECONDS;
    return { ...fake, ...media, shared, audio, fly, inTrack };
}

const at = { x: 1, y: 2, z: -30 };
const kill = (
    enemy: Extract<AssaultEvent, { kind: 'kill' }>['enemy'],
    salvo = 0
): AssaultEvent => ({
    kind: 'kill',
    enemy,
    id: 1,
    points: 100,
    salvo,
    ...at,
});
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
        salvo: 0,
        ...at,
    })),
    'rock-broken': [{ kind: 'rock-broken', r: 3, ...at }],
    'player-hit': [
        { kind: 'player-hit', damage: 10, shielded: true, cause: 'shot' },
        { kind: 'player-hit', damage: 10, shielded: false, cause: 'beam' },
    ],
    'player-dead': [{ kind: 'player-dead' }],
    'shield-down': [{ kind: 'shield-down' }],
    'shield-up': [{ kind: 'shield-up' }],
    'roll-ready': [{ kind: 'roll-ready' }],
    counter: [{ kind: 'counter', x: 1, y: 1, count: 4 }],
    fork: [{ kind: 'fork', contract: 'swarm' }],
    'fork-taken': [
        { kind: 'fork-taken', contract: 'bare' },
        { kind: 'fork-taken', contract: null },
    ],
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
    'ring-chain': [{ kind: 'ring-chain' }],
    'ring-missed': [{ kind: 'ring-missed' }],
    'enemy-shot': [{ kind: 'enemy-shot' }],
    'beam-warn': [{ kind: 'beam-warn' }],
    'beam-fire': [{ kind: 'beam-fire' }],
    'beam-over': [{ kind: 'beam-over', hit: false }],
    wave: [{ kind: 'wave', wave: 2 }],
    'boss-warning': [{ kind: 'boss-warning' }],
    'boss-start': [{ kind: 'boss-start' }],
    'boss-exposed': [{ kind: 'boss-exposed' }],
    'boss-enraged': [{ kind: 'boss-enraged' }],
    'boss-part': [0, 1, 2, 3].map((left) => ({ kind: 'boss-part', pattern: 'spiral', left })),
    'boss-dead': [{ kind: 'boss-dead', ...at }],
    'boss-blast': [{ kind: 'boss-blast', ...at }],
    multiplier: [{ kind: 'multiplier', value: 2 }],
    'multiplier-lost': [{ kind: 'multiplier-lost', value: 1 }],
};

const PLAYING = { speed: 70, stasis: false, hullShare: 1, playing: true };

/** Fires `onended` on every source, as the browser does once they have all stopped. */
const endAll = (sources: FakeSource[]) => sources.forEach((s) => s.onended?.());

describe('assault audio events', () => {
    for (const withMusic of [false, true]) {
        for (const [kind, events] of Object.entries(EVENTS)) {
            it(`plays ${kind} ${withMusic ? 'over music' : 'alone'} at once, and releases it`, () => {
                for (const event of events as AssaultEvent[]) {
                    const { audio, nodes, sources, ctx, fly } = primed();
                    if (withMusic) audio.music.start();
                    fly(0.5);
                    const fixed = nodes.length;
                    const before = sources.length;
                    audio.event(event, 0.5, 0.7);
                    const made = sources.slice(before);
                    expect(made.length).toBeGreaterThan(0);
                    for (const s of made) {
                        expect(s.startedAt).toBeGreaterThanOrEqual(ctx.currentTime);
                        expect(s.stoppedAt).toBeGreaterThan(s.startedAt ?? Infinity);
                    }
                    // These are announcements, or come with an event that answers at once.
                    if (!['fork', 'wave', 'ring-chain'].includes(event.kind)) {
                        const first = Math.min(...made.map((s) => s.startedAt ?? Infinity));
                        expect(first - ctx.currentTime).toBeLessThan(0.02);
                    }
                    endAll(made);
                    for (const n of nodes.slice(fixed)) expect(n.disconnect).toHaveBeenCalled();
                }
            });
        }
    }

    it('leaves the boss kill to its own events', () => {
        const { audio, sources } = primed();
        audio.event(kill('boss'));
        expect(sources).toHaveLength(0);
    });

    it('survives a pan and distance that are not numbers', () => {
        const { audio, sources } = primed();
        audio.event({ kind: 'missile-hit', ...at }, NaN, NaN);
        expect(sources.length).toBeGreaterThan(0);
    });

    it('bounds a burst of one kind and frees the limit as the clock moves', () => {
        const { audio, sources, raw } = primed();
        for (let i = 0; i < 50; i++) audio.event({ kind: 'shot' });
        const one = sources.length;
        expect(one).toBeLessThanOrEqual(4);
        for (let i = 0; i < 50; i++) {
            raw.currentTime += 0.05;
            audio.event({ kind: 'shot' });
        }
        // Three voices at once at most, however long the stream lasts.
        // A source stops a moment after its voice ends.
        const sounding = sources.filter((s) => (s.stoppedAt ?? 0) > raw.currentTime + 0.03);
        expect(sounding.length).toBeLessThanOrEqual(3 * one);
        const before = sources.length;
        raw.currentTime += 5;
        audio.event({ kind: 'shot' });
        expect(sources.length).toBe(before + one);
    });

    it('fires the Lance’s roar with its beam', () => {
        const { audio, sources, raw } = primed();
        audio.event({ kind: 'ability', ability: 'lance' });
        // What sounds to the end is the roar, and it is there within 0.05 s.
        const longest = Math.max(...sources.map((s) => s.stoppedAt ?? 0));
        const roar = sources.filter((s) => (s.stoppedAt ?? 0) > longest - 0.1);
        for (const s of roar) {
            expect((s.startedAt ?? Infinity) - raw.currentTime).toBeLessThanOrEqual(0.05);
        }
    });

    it('cuts the burning boss off with the blast, which booms on the event', () => {
        const { audio, sources, raw } = primed();
        audio.event({ kind: 'boss-dead', ...at });
        const burning = [...sources];
        raw.currentTime += 1.1;
        audio.event({ kind: 'boss-blast', ...at });
        for (const s of burning) expect(s.stoppedAt).toBeLessThan(raw.currentTime + 0.1);
        const blast = sources.slice(burning.length);
        const atOnce = blast.filter((s) => (s.startedAt ?? Infinity) < raw.currentTime + 0.01);
        expect(atOnce.length).toBeGreaterThan(4);
    });
});

describe('assault audio in time and in tune with the music', () => {
    const lock = (count: number): AssaultEvent => ({ kind: 'lock', count });

    it('puts the note of a lock on the next sixteenth and its tick at once', () => {
        const { audio, sources, raw, fly, inTrack } = primed();
        audio.music.start();
        fly(1.03);
        const before = sources.length;
        audio.event(lock(1));
        const starts = [...new Set(sources.slice(before).map((s) => s.startedAt ?? 0))].sort();
        expect(starts).toHaveLength(2);
        expect(starts[0] - raw.currentTime).toBeLessThan(0.01);
        const now = inTrack(starts[0]);
        expect(inTrack(starts[1])).toBeCloseTo(nextOnGrid(TRACK, now, 4), 3);
    });

    it('rolls a run of locks up the scale, one grid line each', () => {
        const { audio, sources, fly, inTrack } = primed();
        audio.music.start();
        fly(1);
        const before = sources.length;
        const notes: number[] = [];
        for (let i = 1; i <= 6; i++) {
            const from = sources.length;
            audio.event(lock(i));
            notes.push(inTrack(Math.max(...sources.slice(from).map((s) => s.startedAt ?? 0))));
            fly(0.075);
        }
        expect(sources.length).toBeGreaterThan(before);
        const thirtySecond = 60 / TRACK_BEATS[TRACK].bpm / 8;
        for (let i = 1; i < notes.length; i++) {
            const step = (notes[i] - notes[i - 1]) / thirtySecond;
            expect(step).toBeGreaterThan(0.9);
            expect(Math.abs(step - Math.round(step))).toBeLessThan(0.12);
        }
        const pitches = sources
            .slice(before)
            .filter((s) => s.type === 'sawtooth')
            .map((s) => s.frequency?.value ?? 0);
        expect(pitches).toEqual([...pitches].sort((a, b) => a - b));
        for (const f of pitches) {
            const steps = Array.from({ length: 16 }, (_, s) => noteHz(TRACK_SOUND[TRACK], s, 79));
            expect(steps.some((n) => Math.abs(n / f - 1) < 1e-6)).toBe(true);
        }
    });

    it('gives a crowd of kills one note a sixteenth, and a salvo’s all of theirs', () => {
        const count = (salvo: boolean) => {
            const { audio, sources, fly } = primed();
            audio.music.start();
            fly(1);
            const starts = new Set<number>();
            for (let i = 0; i < 4; i++) {
                const from = sources.length;
                audio.event(kill('drone', salvo ? i + 1 : 0));
                for (const s of sources.slice(from)) {
                    if (s.type === 'square') starts.add(s.startedAt ?? 0);
                }
                fly(0.02);
            }
            return starts.size;
        };
        expect(count(false)).toBeLessThanOrEqual(2);
        expect(count(true)).toBe(4);
    });

    it('plays every note at once when there is no music', () => {
        const { audio, sources, raw, fly } = primed();
        fly(0.5);
        const before = sources.length;
        audio.event(lock(1));
        for (const s of sources.slice(before)) {
            expect((s.startedAt ?? Infinity) - raw.currentTime).toBeLessThan(0.02);
        }
    });

    it('says when the next bar is, for a blow to land on', () => {
        const { audio, fly, raw, inTrack } = primed();
        expect(audio.music.untilBar()).toBeNull();
        audio.music.start();
        fly(1);
        const bar = audio.music.untilBar() ?? NaN;
        expect(bar).toBeGreaterThanOrEqual(0);
        // The sound of an event that comes then is heard on the downbeat.
        const heard = inTrack(raw.currentTime + bar + LEAD_SECONDS);
        expect(heard).toBeCloseTo(nextOnGrid(TRACK, inTrack(raw.currentTime), 1 / 4), 3);
        expect(audio.music.title).toBe('Disco 4');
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
        [
            'the last shield hit and the shield bursting',
            { kind: 'player-hit', damage: 9, shielded: true, cause: 'shot' },
            { kind: 'shield-down' },
        ],
        [
            'a node blowing up and its piece of the boss',
            kill('node'),
            { kind: 'boss-part', pattern: 'volley', left: 2 },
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
        ['a pause', (a) => a.suspend()],
        ['leaving the flight', (a) => a.update({ ...PLAYING, playing: false })],
        ['sound off', (a) => a.setEnabled(false)],
        ['dispose', (a) => a.dispose()],
    ];
    for (const [name, cut] of cuts) {
        it(`cuts the ability voice short on ${name}`, () => {
            const { audio, sources, raw } = primed();
            audio.update(PLAYING);
            audio.event(lance);
            const voice = sources.slice(4);
            raw.currentTime += 0.5;
            cut(audio);
            for (const s of voice) expect(s.stoppedAt).toBeLessThan(raw.currentTime + 0.7);
        });
    }

    for (const [name, pause, carryOn] of [
        ['a pause', (a) => a.suspend(), (a) => a.resume()],
        [
            'a mute',
            (a) => a.setEnabled(false),
            (a) => {
                a.setEnabled(true);
                a.update(PLAYING);
            },
        ],
        [
            'a pause that is only ever ended by playing on',
            (a) => a.suspend(),
            (a) => a.update(PLAYING),
        ],
    ] as [string, (a: AssaultAudio) => void, (a: AssaultAudio) => void][]) {
        it(`carries a running ability over ${name}`, () => {
            const { audio, sources, raw } = primed();
            audio.update(PLAYING);
            audio.event({ kind: 'ability', ability: 'bastion' });
            raw.currentTime += 1;
            pause(audio);
            audio.update({ ...PLAYING, playing: false });
            const paused = sources.length;
            raw.currentTime += 60;
            carryOn(audio);
            audio.update(PLAYING);
            const again = sources.slice(paused);
            // The engine starts again too; the ability is what ends by itself.
            const ability = again.filter((s) => s.stoppedAt !== null);
            expect(ability.length).toBeGreaterThan(0);
            for (const s of ability) {
                expect(s.stoppedAt).toBeLessThan(raw.currentTime + 6);
                expect(s.stoppedAt).toBeGreaterThan(raw.currentTime + 4);
            }
        });
    }

    it('does not carry an ability into a new run, or past its end', () => {
        for (const over of [
            (a: AssaultAudio) => a.ui('launch'),
            (a: AssaultAudio) => a.event({ kind: 'ability-end', ability: 'bastion' }),
        ]) {
            const { audio, sources, raw } = primed();
            audio.update(PLAYING);
            audio.event({ kind: 'ability', ability: 'bastion' });
            audio.suspend();
            over(audio);
            raw.currentTime += 10;
            const before = sources.length;
            audio.update(PLAYING);
            for (const s of sources.slice(before)) expect(s.stoppedAt).toBeNull();
        }
    });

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
});

describe('the heartbeat of a low hull', () => {
    it('beats only while the hull is low, and quicker the lower it is', () => {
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
        expect(heartbeatPeriod(0.05)).toBeLessThan(heartbeatPeriod(0.25));
    });

    it('gives the view the pulse it plays', () => {
        const { audio, raw } = primed();
        expect(audio.heartbeat).toBe(0);
        audio.update({ ...PLAYING, hullShare: 0.2 });
        raw.currentTime += 0.01;
        expect(audio.heartbeat).toBeGreaterThan(0.9);
        raw.currentTime += 0.14;
        const between = audio.heartbeat;
        raw.currentTime += 0.03;
        expect(audio.heartbeat).toBeGreaterThan(between);
        raw.currentTime += 0.6;
        expect(audio.heartbeat).toBeLessThan(0.05);
    });

    it('beats on the music’s beat', () => {
        const { audio, sources, fly, inTrack } = primed();
        audio.music.start();
        fly(1.2);
        const before = sources.length;
        audio.update({ ...PLAYING, hullShare: 0.1 });
        const first = Math.min(...sources.slice(before).map((s) => s.startedAt ?? Infinity));
        expect(inTrack(first)).toBeCloseTo(nextOnGrid(TRACK, inTrack(first) - 0.01, 1), 3);
    });

    it('beats for the view without any sound', () => {
        vi.useFakeTimers();
        try {
            const audio = createAssaultAudio(() => null);
            audio.update({ ...PLAYING, hullShare: 0.2 });
            vi.advanceTimersByTime(10);
            expect(audio.heartbeat).toBeGreaterThan(0.5);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('assault audio controls', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const SOUNDS: AssaultUiSound[] = [
        'hover',
        'select',
        'launch',
        'draft',
        'back',
        'pause',
        'resume',
        'cleared',
        'debrief',
        'best',
    ];

    it('plays every interface sound and the warp', () => {
        const { audio, sources, raw } = primed();
        for (const sound of SOUNDS) {
            const before = sources.length;
            audio.ui(sound);
            expect(sources.length).toBeGreaterThan(before);
            raw.currentTime += 5;
        }
        const before = sources.length;
        audio.warp(2);
        expect(sources.length).toBeGreaterThan(before);
        expect(Math.max(...sources.map((s) => s.stoppedAt ?? 0))).toBeGreaterThan(
            raw.currentTime + 2
        );
    });

    it('still answers the menu during a pause, with the game itself mute', () => {
        const { audio, sources, nodes } = primed();
        audio.update(PLAYING);
        audio.suspend();
        const muted = nodes.filter((n) => n.gain?.setTargetAtTime.mock.lastCall?.[0] === 0);
        expect(muted.length).toBeGreaterThan(0);
        const before = sources.length;
        audio.ui('hover');
        expect(sources.length).toBeGreaterThan(before);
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

    it('builds one context and resumes it while the browser holds it', () => {
        for (const state of ['suspended', 'interrupted']) {
            const { ctx, raw } = fakeContext(state as AudioContextState);
            const make = vi.fn(() => ctx);
            const audio = createAssaultAudio(make);
            audio.prime();
            audio.prime();
            expect(make).toHaveBeenCalledTimes(1);
            expect(raw.resume).toHaveBeenCalledTimes(2);
        }
    });

    it('starts the music from the same gesture that unlocks it', () => {
        const fake = fakeContext('suspended');
        const media = fakeElement();
        const audio = createAssaultAudio(() => fake.ctx, {
            shared: () => fakeShared(),
            makeElement: () => media.element,
        });
        audio.music.start();
        expect(fake.raw.resume).toHaveBeenCalled();
        expect(media.element.play).toHaveBeenCalled();
    });

    it('turns the music off with the sound, and back on', async () => {
        const { audio, element } = primed();
        audio.music.start();
        audio.setEnabled(false);
        await vi.advanceTimersByTimeAsync(200);
        expect(element.paused).toBe(true);
        audio.setEnabled(true);
        expect(element.paused).toBe(false);
    });

    it('sleeps while the page is hidden', async () => {
        const listeners = new Set<() => void>();
        const page = {
            hidden: false,
            addEventListener: (_: string, l: () => void) => listeners.add(l),
            removeEventListener: (_: string, l: () => void) => listeners.delete(l),
        };
        vi.stubGlobal('document', page);
        try {
            const { audio, raw, element } = primed();
            audio.music.start();
            page.hidden = true;
            listeners.forEach((l) => l());
            await vi.advanceTimersByTimeAsync(200);
            expect(raw.suspend).toHaveBeenCalledTimes(1);
            expect(element.paused).toBe(true);
            raw.state = 'suspended';
            page.hidden = false;
            listeners.forEach((l) => l());
            expect(raw.resume).toHaveBeenCalledTimes(1);
            expect(element.paused).toBe(false);
            audio.dispose();
            expect(listeners.size).toBe(0);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('closes the context on dispose, hands the music back and stays quiet', () => {
        const { audio, raw, sources, shared } = primed();
        audio.music.start();
        audio.dispose();
        audio.dispose();
        expect(raw.close).toHaveBeenCalledTimes(1);
        expect(shared.handBack).toHaveBeenCalledTimes(1);
        audio.prime();
        audio.event({ kind: 'shot' });
        audio.music.start();
        expect(sources).toHaveLength(0);
    });

    it('survives a mount that is undone at once', () => {
        const shared = fakeShared();
        const deps = { shared: () => shared, makeElement: () => fakeElement().element };
        createAssaultAudio(() => fakeContext().ctx, deps).dispose();
        expect(shared.handBack).not.toHaveBeenCalled();
        const audio = createAssaultAudio(() => fakeContext().ctx, deps);
        audio.music.start();
        expect(shared.takeOver).toHaveBeenCalledTimes(1);
    });

    it('does nothing with effects, and does not throw, without Web Audio', () => {
        const factories = [
            () => null,
            () => {
                throw new Error('no audio');
            },
        ];
        for (const factory of factories) {
            const shared = fakeShared();
            const audio = createAssaultAudio(factory, { shared: () => shared });
            expect(() => {
                audio.prime();
                audio.event({ kind: 'player-dead' });
                audio.ui('launch');
                audio.warp(3);
                audio.music.setMood({ stasis: true });
                audio.setVolumes({ music: 1, effects: 1 });
                audio.update(PLAYING);
                audio.suspend();
                audio.resume();
                audio.music.start();
                audio.setEnabled(false);
                audio.dispose();
            }).not.toThrow();
            // The soundtrack still plays, through the app's own player.
            expect(shared.play).toHaveBeenCalled();
        }
    });
});
