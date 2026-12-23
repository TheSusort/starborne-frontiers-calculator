import { describe, expect, it, vi } from 'vitest';
import {
    createMusicController,
    getSynthwaveMusic,
    SYNTHWAVE_TRACKS,
    trackTitleOf,
    type AudioLike,
} from '../synthwaveMusic';

function fakeAudio() {
    const handlers: Array<() => void> = [];
    const audio = {
        src: '',
        volume: 1,
        preload: '',
        currentTime: 0,
        paused: true as boolean,
        play: vi.fn(() => Promise.resolve()),
        pause: vi.fn(),
        addEventListener: (_t: 'ended', l: () => void) => handlers.push(l),
        removeEventListener: vi.fn(),
    } satisfies AudioLike;
    return { audio, end: () => handlers.forEach((h) => h()) };
}

const inOrder = () => 0.999999; // shuffle swaps nothing relevant: deterministic
const make = () => {
    const f = fakeAudio();
    return { ...f, c: createMusicController(() => f.audio, inOrder) };
};

describe('synthwave music controller', () => {
    it('plays a shuffle of exactly the four tracks, preloading nothing until played', () => {
        const { c, audio } = make();
        expect(audio.src).toBe('');
        c.play();
        expect(audio.preload).toBe('none');
        expect(audio.volume).toBe(0.3);
        expect([...SYNTHWAVE_TRACKS]).toContain(audio.src);
        const seen = new Set([audio.src]);
        for (let i = 0; i < 3; i++) {
            c.next();
            seen.add(audio.src);
        }
        expect(seen.size).toBe(4);
    });

    it('reports the playing track and its position for the beat clock', () => {
        const { c, audio } = make();
        const out = { track: SYNTHWAVE_TRACKS[0], time: -1, playing: true };
        expect(c.clock(out)).toBe(out);
        expect(out.time).toBe(0);
        expect(out.playing).toBe(false);
        c.play();
        audio.paused = false;
        audio.currentTime = 12.5;
        c.clock(out);
        expect(out).toEqual({ track: audio.src, time: 12.5, playing: true });
        // The browser pausing it (or a refused play) is not playing, whatever was requested.
        audio.paused = true;
        expect(c.clock(out).playing).toBe(false);
        audio.paused = false;
        c.pause();
        expect(c.clock(out).playing).toBe(false);
        c.next();
        expect(c.clock(out).track).toBe(audio.src);
    });

    it('next wraps around the playlist', () => {
        const { c, audio } = make();
        c.play();
        const first = audio.src;
        for (let i = 0; i < 4; i++) c.next();
        expect(audio.src).toBe(first);
    });

    it('toggle plays then pauses and reports state', () => {
        const { c, audio } = make();
        c.toggle();
        expect(c.getSnapshot().isPlaying).toBe(true);
        expect(audio.play).toHaveBeenCalledTimes(1);
        c.toggle();
        expect(c.getSnapshot().isPlaying).toBe(false);
        expect(audio.pause).toHaveBeenCalledTimes(1);
    });

    it('next while paused changes the title without starting playback', () => {
        const { c, audio } = make();
        const before = c.getSnapshot().trackTitle;
        c.next();
        expect(c.getSnapshot().trackTitle).not.toBe(before);
        expect(audio.play).not.toHaveBeenCalled();
    });

    it('a finished track advances and keeps playing', () => {
        const { c, audio, end } = make();
        c.play();
        const first = audio.src;
        end();
        expect(audio.src).not.toBe(first);
        expect(audio.play).toHaveBeenCalledTimes(2);
    });

    it('makes one Audio and registers one ended handler across play, pause, play and next', () => {
        const f = fakeAudio();
        const addSpy = vi.spyOn(f.audio, 'addEventListener');
        const makeAudio = vi.fn(() => f.audio);
        const c = createMusicController(makeAudio, inOrder);
        c.play();
        c.pause();
        c.play();
        c.next();
        expect(makeAudio).toHaveBeenCalledTimes(1);
        expect(addSpy).toHaveBeenCalledTimes(1);
    });

    it('a refused play reverts to paused', async () => {
        const f = fakeAudio();
        f.audio.play.mockReturnValueOnce(Promise.reject(new Error('NotAllowedError')));
        const c = createMusicController(() => f.audio, inOrder);
        c.play();
        await Promise.resolve();
        await Promise.resolve();
        expect(c.getSnapshot().isPlaying).toBe(false);
    });

    it('notifies subscribers until they unsubscribe', () => {
        const { c } = make();
        const l = vi.fn();
        const off = c.subscribe(l);
        c.play();
        expect(l).toHaveBeenCalled();
        off();
        l.mockClear();
        c.pause();
        expect(l).not.toHaveBeenCalled();
    });

    describe('lending the music to another player', () => {
        it('pauses, says where it was, and carries on from where the other got to', () => {
            const { c, audio } = make();
            c.play();
            audio.currentTime = 40;
            const track = c.playlist[0];
            expect(c.takeOver()).toEqual({ track, time: 40, playing: true });
            expect(audio.pause).toHaveBeenCalledTimes(1);
            expect(c.getSnapshot().isPlaying).toBe(false);
            c.handBack({ track: c.playlist[2], time: 12, playing: true });
            expect(audio.src).toBe(c.playlist[2]);
            expect(audio.currentTime).toBe(12);
            expect(c.getSnapshot()).toEqual({
                isPlaying: true,
                trackTitle: trackTitleOf(c.playlist[2]),
            });
            c.next();
            expect(audio.src).toBe(c.playlist[3]);
        });

        it('does not reload or seek a track it still has at that position', () => {
            const { c, audio } = make();
            c.play();
            audio.currentTime = 40;
            const at = c.takeOver();
            const src = vi.fn();
            const seek = vi.fn();
            Object.defineProperty(audio, 'src', { get: () => at.track, set: src });
            Object.defineProperty(audio, 'currentTime', { get: () => 40, set: seek });
            c.handBack(at);
            expect(src).not.toHaveBeenCalled();
            expect(seek).not.toHaveBeenCalled();
            expect(c.getSnapshot().isPlaying).toBe(true);
        });

        it('remembers the place without building an Audio, until it is played', () => {
            const f = fakeAudio();
            const makeAudio = vi.fn(() => f.audio);
            const c = createMusicController(makeAudio, inOrder);
            expect(c.takeOver()).toEqual({ track: c.playlist[0], time: 0, playing: false });
            c.handBack({ track: c.playlist[1], time: 33, playing: false });
            expect(makeAudio).not.toHaveBeenCalled();
            expect(c.takeOver()).toEqual({ track: c.playlist[1], time: 33, playing: false });
            c.play();
            expect(f.audio.src).toBe(c.playlist[1]);
            expect(f.audio.currentTime).toBe(33);
        });

        it('starts the next track from its top', () => {
            const f = fakeAudio();
            const c = createMusicController(() => f.audio, inOrder);
            c.handBack({ track: c.playlist[1], time: 33, playing: false });
            c.next();
            c.play();
            expect(f.audio.src).toBe(c.playlist[2]);
            expect(f.audio.currentTime).toBe(0);
        });
    });

    it('two consumers of the shared instance see one player', () => {
        expect(getSynthwaveMusic()).toBe(getSynthwaveMusic());
    });

    it('titles derive from the file name', () => {
        expect(trackTitleOf('/audio/disco.mp3')).toBe('Disco');
        expect(trackTitleOf('/audio/disco3.mp3')).toBe('Disco 3');
    });
});
