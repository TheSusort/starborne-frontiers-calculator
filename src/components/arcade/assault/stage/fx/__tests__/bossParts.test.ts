import { describe, expect, it } from 'vitest';
import { createAssault } from '../../../../../../utils/arcade/assault/sim';
import type { AssaultState, BossVoice } from '../../../../../../utils/arcade/assault/types';
import { windupOf } from '../bossParts';
import { POD_PATTERNS, podGeometry, stumpGeometry } from '../propsPods';

/** A fight in which pod 7 plays a move it is `age` seconds into. */
function fight(age: number, move: BossVoice['move'] = 'spiral'): AssaultState {
    const state = createAssault({ seed: 1, ability: 'lance', wingmen: 0 });
    const voice = { move, source: 7, age, emitted: 0, rest: 0, x: 0, y: 0, angle: 0, turn: 1 };
    state.boss = { voices: [voice] } as unknown as AssaultState['boss'];
    return state;
}

describe('windupOf', () => {
    const at = (age: number, id = 7, move?: BossVoice['move']) =>
        windupOf(fight(age, move), id, { ready: 0.5, firing: true });

    it('winds up over the last 0.4 s before a pod fires', () => {
        expect(at(-0.5)).toEqual({ ready: 0, firing: false });
        expect(at(-0.2).ready).toBeCloseTo(0.5);
        expect(at(0)).toEqual({ ready: 1, firing: true });
    });

    it('leaves every other pod, and a resting one, shut', () => {
        expect(at(1, 8)).toEqual({ ready: 0, firing: false });
        expect(at(1, 7, null)).toEqual({ ready: 0, firing: false });
    });
});

describe('the pods', () => {
    it.each(POD_PATTERNS)('has a sound shape for %s', (pattern) => {
        const { position, normal, aPart, aMove } = podGeometry(pattern).attributes;
        expect(position.count).toBeGreaterThan(300);
        for (const a of [normal, aPart, aMove]) expect(a.count).toBe(position.count);
        expect([...position.array, ...normal.array].every(Number.isFinite)).toBe(true);
    });

    it('leaves a stump that moves with the same shader', () => {
        const { position, aMove } = stumpGeometry().attributes;
        expect(aMove?.count).toBe(position.count);
    });
});
