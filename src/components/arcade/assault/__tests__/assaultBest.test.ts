// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSAULT_BEST_KEY, readAssaultBest, writeAssaultBest } from '../assaultBest';

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('the stored best Assault run', () => {
    it('keeps the higher score', () => {
        expect(readAssaultBest()).toBeNull();
        expect(writeAssaultBest({ score: 500, sector: 1 })).toBe(true);
        expect(writeAssaultBest({ score: 400, sector: 3 })).toBe(false);
        expect(writeAssaultBest({ score: 500, sector: 3 })).toBe(false);
        expect(readAssaultBest()).toEqual({ score: 500, sector: 1 });
        expect(writeAssaultBest({ score: 501, sector: 2 })).toBe(true);
        expect(readAssaultBest()).toEqual({ score: 501, sector: 2 });
    });

    it.each(['', 'nonsense', '[]', '{"score":-1,"sector":1}', '{"score":"9","sector":1}', '{}'])(
        'reads %j as no best',
        (stored) => {
            localStorage.setItem(ASSAULT_BEST_KEY, stored);
            expect(readAssaultBest()).toBeNull();
        }
    );

    it('never stores a run without points', () => {
        expect(writeAssaultBest({ score: 0, sector: 1 })).toBe(false);
        expect(localStorage.getItem(ASSAULT_BEST_KEY)).toBeNull();
    });

    it('survives blocked storage', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('quota');
        });
        expect(writeAssaultBest({ score: 10, sector: 1 })).toBe(true);
    });
});
