import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextOnGrid, TRACK_BEATS, TRACK_SOUND } from '../../../../utils/music/beats';
import type { MusicClock } from '../../../../utils/music/synthwaveMusic';
import { createAssaultMusic, LOW_HULL, moodTargets, type MusicMood } from '../assaultMusic';
import { fakeContext, fakeElement, fakeShared, type FakeNode } from './fakeAudio';

const TRACK = '/audio/disco2.mp3';
const FLYING: MusicMood = { stasis: false, multiplier: 1, hull: 1, paused: false, warp: false };

function setup(at?: MusicClock) {
    const fake = fakeContext();
    const media = fakeElement();
    const shared = fakeShared(at);
    const makeElement = vi.fn(() => media.element);
    const out = fake.raw.createGain();
    const music = createAssaultMusic({ shared: () => shared, makeElement });
    music.attach(fake.ctx, out as unknown as AudioNode);
    /** Frames of play: both clocks move on together. */
    const run = (seconds: number, rate = 1) => {
        for (let t = 0; t < seconds; t += 1 / 60) {
            fake.raw.currentTime += 1 / 60;
            if (!media.element.paused) media.element.currentTime += rate / 60;
            music.tick();
        }
    };
    const lastTarget = (node: FakeNode | undefined) =>
        (node?.gain ?? node?.frequency)?.setTargetAtTime.mock.lastCall as number[];
    return { ...fake, ...media, shared, makeElement, music, run, lastTarget };
}

describe('assault music and the shared player', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('takes over track and position on its own element, once', () => {
        const { music, element, shared, makeElement, raw } = setup();
        expect(makeElement).not.toHaveBeenCalled();
        music.start();
        music.start();
        expect(makeElement).toHaveBeenCalledTimes(1);
        expect(raw.createMediaElementSource).toHaveBeenCalledWith(element);
        expect(shared.takeOver).toHaveBeenCalledTimes(1);
        expect(element.src).toBe(TRACK);
        expect(element.currentTime).toBe(30);
        expect(element.paused).toBe(false);
        expect(element.preservesPitch).toBe(false);
        expect(music.title).toBe('Disco 2');
    });

    it('hands both back on dispose, playing as it was found', () => {
        const { music, element, shared, run, listening } = setup();
        music.start();
        run(5);
        music.dispose();
        music.dispose();
        expect(element.paused).toBe(true);
        expect(listening()).toBe(0);
        expect(shared.handBack).toHaveBeenCalledTimes(1);
        const back = shared.handBack.mock.calls[0][0] as MusicClock;
        expect(back).toMatchObject({ track: TRACK, playing: true });
        expect(back.time).toBeCloseTo(35, 1);
    });

    it('hands back silence when it found silence or the player turned it off', () => {
        const quiet = setup({ track: TRACK, time: 0, playing: false });
        quiet.music.start();
        quiet.music.dispose();
        expect(quiet.shared.handBack).toHaveBeenCalledWith(
            expect.objectContaining({ playing: false })
        );
        const muted = setup();
        muted.music.start();
        muted.music.setEnabled(false);
        muted.music.dispose();
        expect(muted.shared.handBack).toHaveBeenCalledWith(
            expect.objectContaining({ playing: false })
        );
    });

    it('never touches the shared player when it was not started', () => {
        const { music, shared, makeElement } = setup();
        music.dispose();
        expect(shared.handBack).not.toHaveBeenCalled();
        expect(shared.takeOver).not.toHaveBeenCalled();
        expect(makeElement).not.toHaveBeenCalled();
    });

    it('silences the site’s music while the game’s sound is off, and gives it back', () => {
        const { music, shared, makeElement } = setup();
        music.setEnabled(false);
        expect(shared.takeOver).toHaveBeenCalledTimes(1);
        expect(makeElement).not.toHaveBeenCalled();
        music.dispose();
        expect(shared.handBack.mock.calls).toEqual([[{ track: TRACK, time: 30, playing: true }]]);
    });

    it('carries on from the silenced music when the sound comes on', () => {
        const { music, element, shared } = setup();
        music.setEnabled(false);
        music.setEnabled(true);
        music.start();
        expect(shared.takeOver).toHaveBeenCalledTimes(1);
        expect(element.currentTime).toBe(30);
        music.dispose();
        expect(shared.handBack).toHaveBeenCalledTimes(1);
        expect(shared.handBack).toHaveBeenCalledWith(expect.objectContaining({ playing: true }));
    });

    it('leaves a silent site alone when the sound is off', () => {
        const { music, shared } = setup({ track: TRACK, time: 0, playing: false });
        music.setEnabled(false);
        music.dispose();
        expect(shared.takeOver).not.toHaveBeenCalled();
        expect(shared.handBack).not.toHaveBeenCalled();
    });

    it('starts a track that cannot be sought from the top and leaves its position alone', () => {
        const at = { track: '/audio/disco3.mp3', time: 90, playing: true } as const;
        expect(TRACK_SOUND[at.track].seeks).toBe(false);
        const { music, element, shared, run } = setup(at);
        music.start();
        expect(element.currentTime).toBe(0);
        run(3);
        music.dispose();
        expect(shared.handBack).toHaveBeenCalledWith(expect.objectContaining({ time: 90 }));
    });

    it('goes through the playlist when a track ends or is skipped', () => {
        const { music, element, shared, fire, run } = setup();
        music.start();
        fire('ended');
        expect(element.src).toBe('/audio/disco3.mp3');
        music.next();
        expect(element.src).toBe('/audio/disco4.mp3');
        music.next();
        expect(element.src).toBe('/audio/disco.mp3');
        expect(shared.next).not.toHaveBeenCalled();
        element.currentTime = 0;
        run(2);
        music.dispose();
        expect(shared.handBack.mock.calls[0][0]).toMatchObject({ track: '/audio/disco.mp3' });
    });

    it('gives up when no track loads', () => {
        const { music, element, fire } = setup();
        music.start();
        for (let i = 0; i < 20; i++) fire('error');
        expect(element.play.mock.calls.length).toBeLessThan(6);
    });

    it('uses the shared player where an element cannot be routed', () => {
        for (const breakIt of [
            (raw: ReturnType<typeof fakeContext>['raw']) =>
                raw.createMediaElementSource.mockImplementation(() => {
                    throw new Error('unsupported');
                }),
            null,
        ]) {
            const fake = fakeContext();
            breakIt?.(fake.raw);
            const shared = fakeShared();
            const music = createAssaultMusic({
                shared: () => shared,
                makeElement: () => fakeElement().element,
            });
            if (breakIt) music.attach(fake.ctx, fake.raw.destination as unknown as AudioNode);
            music.start();
            expect(shared.play).toHaveBeenCalled();
            expect(shared.takeOver).not.toHaveBeenCalled();
            expect(music.title).toBe('Shared');
            expect(music.untilBar()).toBeGreaterThanOrEqual(0);
            music.next();
            expect(shared.next).toHaveBeenCalled();
            music.setEnabled(false);
            expect(shared.pause).toHaveBeenCalled();
            music.dispose();
            expect(shared.handBack).not.toHaveBeenCalled();
        }
    });
});

describe('assault music in the browser’s hands', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('plays at the next gesture when it was refused', async () => {
        const { music, element, refuse } = setup();
        refuse();
        music.start();
        await vi.advanceTimersByTimeAsync(0);
        expect(element.paused).toBe(true);
        music.prime();
        expect(element.paused).toBe(false);
        // A pause that was asked for with a media key stands.
        element.pause();
        music.prime();
        expect(element.paused).toBe(true);
    });

    it('sleeps with the page and carries on where it was', async () => {
        const { music, element, run } = setup();
        music.start();
        run(2);
        const at = element.currentTime;
        music.setAsleep(true);
        await vi.advanceTimersByTimeAsync(200);
        expect(element.paused).toBe(true);
        expect(music.untilBar()).toBeNull();
        music.setAsleep(false);
        expect(element.paused).toBe(false);
        expect(element.currentTime).toBe(at);
    });

    it('fades before it stops, and a quick change of mind never stops it', async () => {
        const { music, element } = setup();
        music.start();
        music.stop();
        expect(element.paused).toBe(false);
        music.start();
        await vi.advanceTimersByTimeAsync(300);
        expect(element.paused).toBe(false);
        music.stop();
        await vi.advanceTimersByTimeAsync(300);
        expect(element.paused).toBe(true);
    });
});

describe('assault music’s beat', () => {
    it('finds grid lines by the context’s clock', () => {
        const { music, element, raw, run } = setup();
        expect(music.nextLine(raw.currentTime, 4)).toBeNull();
        music.start();
        expect(music.beat).toBeNull();
        run(1);
        expect(music.beat).toBeCloseTo(60 / TRACK_BEATS[TRACK].bpm);
        const line = music.nextLine(raw.currentTime, 4) ?? NaN;
        const inTrack = element.currentTime + (line - raw.currentTime);
        expect(inTrack).toBeCloseTo(nextOnGrid(TRACK, element.currentTime, 4), 2);
        const bar = music.untilBar() ?? NaN;
        expect(bar).toBeGreaterThanOrEqual(0);
        expect(bar).toBeLessThanOrEqual((4 * 60) / TRACK_BEATS[TRACK].bpm + 0.001);
        expect(element.currentTime + bar).toBeCloseTo(
            nextOnGrid(TRACK, element.currentTime, 1 / 4),
            2
        );
    });

    it('follows a jump and forgets the beat when it stops', () => {
        const { music, element, raw, run } = setup();
        music.start();
        run(1);
        element.currentTime += 7.3;
        run(0.2);
        const line = music.nextLine(raw.currentTime, 4) ?? NaN;
        expect(element.currentTime + line - raw.currentTime).toBeCloseTo(
            nextOnGrid(TRACK, element.currentTime, 4),
            2
        );
        element.pause();
        run(0.1);
        expect(music.nextLine(raw.currentTime, 4)).toBeNull();
        expect(music.beat).toBeNull();
    });

    it('reports what is heard, the device’s latency behind the graph', () => {
        const { music, element, raw, run } = setup();
        (raw as { outputLatency?: number }).outputLatency = 0.05;
        music.start();
        run(1);
        const out: MusicClock = { track: '/audio/disco.mp3', time: 0, playing: false };
        expect(music.clock(out)).toBe(out);
        expect(out).toMatchObject({ track: TRACK, playing: true });
        expect(out.time).toBeCloseTo(element.currentTime - 0.05, 2);
    });
});

describe('assault music’s moods', () => {
    it('brightens with the multiplier, thins with the hull and goes under water in stasis', () => {
        const highs = [1, 3, 5, 8].map((multiplier) => moodTargets({ ...FLYING, multiplier }).high);
        expect(highs).toEqual([...highs].sort((a, b) => a - b));
        expect(new Set(highs).size).toBe(4);
        const thin = [LOW_HULL, 0.2, 0.05].map((hull) => moodTargets({ ...FLYING, hull }).low);
        expect(thin[0]).toBeLessThan(thin[1]);
        expect(thin[1]).toBeLessThan(thin[2]);
        expect(moodTargets({ ...FLYING, stasis: true, multiplier: 8 }).high).toBeLessThan(600);
        expect(moodTargets(FLYING, { breath: true }).low).toBeGreaterThan(800);
        expect(moodTargets({ ...FLYING, warp: true }).gain).toBeGreaterThan(1);
        for (const under of [
            moodTargets({ ...FLYING, paused: true }),
            moodTargets(FLYING, { held: true }),
        ]) {
            expect(under.gain).toBeCloseTo(0.35);
        }
    });

    it('moves its filters only when the mood does', () => {
        const { music, nodes } = setup();
        music.start();
        music.setMood(FLYING);
        const filters = nodes.filter((n) => n.kind === 'filter');
        const calls = () =>
            filters.reduce((n, f) => n + (f.frequency?.setTargetAtTime.mock.calls.length ?? 0), 0);
        const before = calls();
        for (let i = 0; i < 100; i++) music.setMood({ ...FLYING });
        expect(calls()).toBe(before);
        music.setMood({ stasis: true });
        expect(calls()).toBeGreaterThan(before);
    });

    it('lets the deeper of two ducks win', () => {
        const { music, nodes, raw, lastTarget } = setup();
        music.start();
        const duck = nodes.filter((n) => n.kind === 'gain').at(-1);
        music.duck(0.15, 1.2);
        const until = lastTarget(duck);
        expect(until[0]).toBe(1);
        expect(until[1]).toBeCloseTo(raw.currentTime + 1.2);
        raw.currentTime += 0.3;
        music.duck(0.5, 0.4);
        expect(lastTarget(duck)).toEqual(until);
        raw.currentTime += 1;
        music.duck(0.5, 0.4);
        expect(lastTarget(duck)[1]).toBeCloseTo(raw.currentTime + 0.4);
    });

    it('stops like a tape, without a beat, and comes back at speed', () => {
        const { music, element, raw, run } = setup();
        music.start();
        run(1);
        music.tapeStop();
        run(0.6, 0.5);
        expect(element.playbackRate).toBeLessThan(0.7);
        expect(music.nextLine(raw.currentTime, 4)).toBeNull();
        run(1, 0.1);
        // Chrome throws below a sixteenth.
        expect(element.playbackRate).toBeGreaterThanOrEqual(0.0625);
        expect(element.paused).toBe(false);
        music.revive();
        expect(element.playbackRate).toBe(1);
        run(1);
        expect(music.beat).not.toBeNull();
    });

    it('leaves the filters to a stopping tape, whatever the mood does meanwhile', () => {
        const { music, nodes, run } = setup();
        music.start();
        run(1);
        const highCut = nodes.find((n) => n.kind === 'filter' && n.type === 'lowpass');
        music.tapeStop();
        for (let i = 0; i < 60; i++) {
            music.setMood({ ...FLYING, multiplier: 1 + (i % 8), hull: 0 });
            run(1 / 60, 0.5);
        }
        expect(highCut?.frequency?.setTargetAtTime.mock.lastCall?.[0]).toBe(500);
        run(1, 0.1);
        music.revive();
        expect(highCut?.frequency?.setTargetAtTime.mock.lastCall?.[0]).toBeGreaterThan(4000);
        // The debrief of a lost run is not thinned out like its last seconds were.
        expect(moodTargets({ ...FLYING, hull: 0 }).low).toBeLessThan(50);
    });

    it('starts a new run from a clean slate', () => {
        const { music, element, nodes, run } = setup();
        music.start();
        run(1);
        music.holdBreath();
        music.tapeStop();
        run(2, 0.1);
        music.stop();
        music.start();
        run(1);
        expect(element.playbackRate).toBe(1);
        const lowCut = nodes.find((n) => n.kind === 'filter' && n.type === 'highpass');
        expect(lowCut?.frequency?.setTargetAtTime.mock.lastCall?.[0]).toBeLessThan(50);
    });
});
