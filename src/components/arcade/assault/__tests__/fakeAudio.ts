import { vi } from 'vitest';
import { SYNTHWAVE_TRACKS, type MusicClock } from '../../../../utils/music/synthwaveMusic';
import type { MusicElement } from '../assaultMusic';

export const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
});
export type FakeParam = ReturnType<typeof param>;

export interface FakeNode {
    kind: string;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    gain?: FakeParam;
    frequency?: FakeParam;
    type?: string;
}

export interface FakeSource extends FakeNode {
    onended: (() => void) | null;
    startedAt: number | null;
    stoppedAt: number | null;
}

/** A Web Audio context with a settable clock that records every node and source. */
export function fakeContext(state: AudioContextState = 'running') {
    const nodes: FakeNode[] = [];
    const sources: FakeSource[] = [];
    const node = <T extends object>(kind: string, extra: T) => {
        const n = { kind, connect: vi.fn(), disconnect: vi.fn(), ...extra };
        nodes.push(n);
        return n;
    };
    const source = <T extends object>(kind: string, extra: T) => {
        const s = node(kind, {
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
        state: state as string,
        currentTime: 10,
        sampleRate: 4000,
        destination,
        resume: vi.fn(() => Promise.resolve()),
        suspend: vi.fn(() => Promise.resolve()),
        close: vi.fn(() => Promise.resolve()),
        createGain: () => node('gain', { gain: { ...param(), value: 1 } }),
        createStereoPanner: () => node('panner', { pan: param() }),
        createBiquadFilter: () => node('filter', { type: '', frequency: param(), Q: param() }),
        createDynamicsCompressor: () =>
            node('compressor', {
                threshold: param(),
                knee: param(),
                ratio: param(),
                attack: param(),
                release: param(),
            }),
        createWaveShaper: () => node('shaper', { curve: null }),
        createConvolver: () => node('convolver', { buffer: null }),
        createOscillator: () =>
            source('oscillator', { type: '', frequency: param(), detune: param() }),
        createBufferSource: () =>
            source('noise', { buffer: null, loop: false, playbackRate: param() }),
        createBuffer: (_channels: number, length: number) => {
            const data = new Float32Array(length);
            return { getChannelData: () => data };
        },
        createMediaElementSource: vi.fn((_element: unknown) => node('element', {})),
    };
    return { ctx: ctx as unknown as AudioContext, raw: ctx, nodes, sources };
}

/** A media element whose position the test moves. */
export function fakeElement() {
    const listeners = new Map<string, Set<() => void>>();
    let paused = true;
    const element = {
        src: '',
        preload: '',
        currentTime: 0,
        playbackRate: 1,
        preservesPitch: true,
        get paused() {
            return paused;
        },
        play: vi.fn((): Promise<void> => {
            paused = false;
            return Promise.resolve();
        }),
        pause: vi.fn(() => {
            paused = true;
        }),
        addEventListener: (type: string, l: () => void) => {
            listeners.set(type, (listeners.get(type) ?? new Set()).add(l));
        },
        removeEventListener: (type: string, l: () => void) => {
            listeners.get(type)?.delete(l);
        },
    } satisfies MusicElement;
    return {
        element,
        fire: (type: string) => [...(listeners.get(type) ?? [])].forEach((l) => l()),
        listening: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
        /** The browser refuses to play, as it does outside a gesture. */
        refuse: () =>
            element.play.mockImplementationOnce(() =>
                Promise.reject(Object.assign(new Error('no gesture'), { name: 'NotAllowedError' }))
            ),
    };
}

/** The app's shared player, playing `at`. */
export function fakeShared(
    at: MusicClock = { track: SYNTHWAVE_TRACKS[1], time: 30, playing: true }
) {
    return {
        playlist: SYNTHWAVE_TRACKS,
        takeOver: vi.fn(() => ({ ...at })),
        handBack: vi.fn(),
        play: vi.fn(),
        pause: vi.fn(),
        next: vi.fn(),
        clock: vi.fn((out: MusicClock) => Object.assign(out, at)),
        getSnapshot: () => ({ isPlaying: at.playing, trackTitle: 'Shared' }),
    };
}
