import { describe, expect, it } from 'vitest';
import { HANGAR_LAUNCH_CROSSING } from '../environments/hangar';
import { Warp } from '../warp';

function jump(seconds: number, fromHangar: boolean, dt = 1 / 60) {
    const log: string[] = [];
    const warp = new Warp(
        {
            seconds,
            onSwap: () => log.push(`swap at depth ${warp.depth}`),
            onDone: () => log.push(`done at depth ${warp.depth}`),
        },
        fromHangar
    );
    let time = 0;
    let openings = 0;
    let deepest = 0;
    let jolt = 0;
    let last = warp.depth;
    for (let over = false; !over && time < 20; time += dt) {
        const step = warp.step(dt);
        over = step.over;
        if (step.opening) openings++;
        deepest = Math.max(deepest, warp.depth);
        jolt = Math.max(jolt, Math.abs(warp.depth - last));
        last = warp.depth;
    }
    return { log, time, openings, deepest, jolt };
}

describe('Warp', () => {
    it.each([
        [3.3, false],
        [3.3, true],
        [1.6, false],
    ])('of %d s, from the hangar: %s, swaps in the closed tunnel and ends on time', (s, from) => {
        const { log, time, openings, deepest, jolt } = jump(s, from);
        expect(log).toEqual(['swap at depth 1', 'done at depth 0']);
        expect(Math.abs(time - s)).toBeLessThan(0.05);
        expect(openings).toBe(1);
        expect(deepest).toBe(1);
        expect(jolt).toBeLessThan(0.12);
    });

    it('does not lose the rest of the jump to a long frame', () => {
        const warp = new Warp({ seconds: 3.3, onSwap: () => {}, onDone: () => {} }, false);
        while (!warp.swappedOver) warp.step(1 / 60);
        warp.step(2);
        expect(warp.depth).toBe(1);
    });

    it('closes the tunnel only once the ship is out of the bay door', () => {
        const warp = new Warp({ seconds: 3.3, onSwap: () => {}, onDone: () => {} }, true);
        while (warp.launch < HANGAR_LAUNCH_CROSSING - 0.01) {
            expect(warp.depth).toBe(0);
            warp.step(1 / 60);
        }
        for (let i = 0; i < 12; i++) warp.step(1 / 60);
        expect(warp.depth).toBeGreaterThan(0);
    });
});
