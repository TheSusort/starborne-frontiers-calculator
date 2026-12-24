import { describe, expect, it } from 'vitest';
import { FULL_STEP, Governor, SCALES } from '../governor';

/**
 * A device on a display of `hz`: a frame costs `fixed` seconds plus `perPicture` for a picture at
 * full resolution, and is shown at the next refresh. Returns the step after `seconds`.
 */
function play(
    governor: Governor,
    seconds: number,
    { fixed = 0, perPicture = 0, hz = 60 }: { fixed?: number; perPicture?: number; hz?: number }
) {
    let changes = 0;
    let debt = 0;
    for (let t = 0; t < seconds;) {
        const cost = fixed + perPicture * SCALES[governor.step] ** 2;
        // With a spare buffer a device that is a little slow misses only some refreshes.
        debt += cost * hz;
        const refreshes = Math.max(1, Math.floor(debt));
        debt = Math.max(0, debt - refreshes);
        t += refreshes / hz;
        if (governor.frame(refreshes / hz)) changes++;
    }
    return { scale: governor.scale, step: governor.step, changes };
}

describe('Governor', () => {
    it('draws the whole picture and no more, whatever time is to spare', () => {
        const { scale, changes } = play(new Governor(), 200, { perPicture: 0.002 });
        expect(scale).toBe(1);
        expect(changes).toBe(0);
    });

    it('stands still on a device that only just keeps up', () => {
        expect(play(new Governor(), 200, { perPicture: 0.0166 }).changes).toBe(0);
    });

    it('tries a picture it cannot afford ever more rarely', () => {
        const governor = new Governor(1);
        const early = play(governor, 60, { perPicture: 0.0195 }).changes;
        const later = play(governor, 60, { perPicture: 0.0195 }).changes;
        expect(early).toBeLessThanOrEqual(8);
        expect(later).toBeLessThan(early);
        expect(governor.scale).toBeGreaterThanOrEqual(SCALES[1]);
    });

    it('finds a resolution a slow device keeps up with, and stays near it', () => {
        const governor = new Governor();
        const { scale } = play(governor, 20, { perPicture: 0.026 });
        expect(scale).toBeLessThan(0.8);
        expect(scale).toBeGreaterThanOrEqual(0.66);
        const { changes } = play(governor, 60, { perPicture: 0.026 });
        expect(changes).toBeLessThan(12);
    });

    it('comes back up once a costly scene is over', () => {
        const governor = new Governor();
        play(governor, 30, { perPicture: 0.04 });
        expect(governor.scale).toBeLessThan(0.7);
        expect(play(governor, 90, { perPicture: 0.006 }).scale).toBe(1);
    });

    it.each([30, 50, 90, 120, 144])('takes %i Hz for the pace of the display', (hz) => {
        const governor = new Governor();
        const { step } = play(governor, 30, { perPicture: 0.002, hz });
        expect(step).toBe(FULL_STEP);
    });

    it('gives up on the resolution when the processor is what is slow', () => {
        const governor = new Governor();
        const { step } = play(governor, 12, { fixed: 0.03, perPicture: 0.001 });
        expect(step).toBe(FULL_STEP);
    });

    it('does not count hitches', () => {
        const governor = new Governor();
        for (let i = 0; i < 400; i++) governor.frame(i % 10 === 0 ? 0.1 : 1 / 60);
        expect(governor.step).toBe(FULL_STEP);
    });

    it('asks for plainer scenery when the coarsest picture is still late, once', () => {
        const governor = new Governor();
        play(governor, 40, { perPicture: 0.14 });
        expect(governor.step).toBe(SCALES.length - 1);
        expect(governor.heed()).toBe(-1);
        expect(governor.heed()).toBe(0);
    });

    it('asks for richer scenery when the whole picture is easy', () => {
        const governor = new Governor();
        play(governor, 90, { perPicture: 0.002 });
        expect(governor.heed()).toBe(1);
    });

    it('keeps within its bounds', () => {
        const governor = new Governor(FULL_STEP, 2);
        expect(play(governor, 60, { perPicture: 0.2 }).step).toBe(2);
        expect(play(governor, 200, { perPicture: 0.001 }).step).toBe(FULL_STEP);
    });
});
