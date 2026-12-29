// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssault, enterNextSector } from '../../../../utils/arcade/assault/sim';
import {
    ASSAULT_KEYS,
    clearRun,
    readCoach,
    readRun,
    readSettings,
    writeCoach,
    writeRun,
    writeSettings,
} from '../assaultStorage';
import { DEFAULT_SETTINGS } from '../ui/settings';

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('settings', () => {
    it('come back as written, and as the defaults from nothing or nonsense', () => {
        expect(readSettings()).toEqual(DEFAULT_SETTINGS);
        writeSettings({ ...DEFAULT_SETTINGS, music: 0.3, invertY: true });
        expect(readSettings()).toMatchObject({ music: 0.3, invertY: true });
        localStorage.setItem(ASSAULT_KEYS.settings, '{broken');
        expect(readSettings()).toEqual(DEFAULT_SETTINGS);
    });
});

describe('what the coach has taught', () => {
    it('comes back as written', () => {
        expect(readCoach()).toEqual({});
        writeCoach({ roll: { shown: 1, proofs: 1 } });
        expect(readCoach()).toEqual({ roll: { shown: 1, proofs: 1 } });
    });
});

describe('a saved run', () => {
    const run = () => {
        const state = createAssault({ seed: 7, ability: 'stasis', wingmen: 2 });
        state.score = 4200;
        enterNextSector(state);
        return state;
    };

    it('comes back with its ship, sector and score', () => {
        writeRun('ship-1', run());
        const stored = readRun();
        expect(stored?.shipId).toBe('ship-1');
        expect(stored?.state).toMatchObject({ sector: 1, score: 4200, ability: 'stasis' });
    });

    it('is gone once forgotten', () => {
        writeRun(null, run());
        clearRun();
        expect(readRun()).toBeNull();
    });

    it.each(['', '{}', '[]', '{"shipId":"x","run":"{}"}', '{"run":5}'])(
        'reads %j as none',
        (stored) => {
            localStorage.setItem(ASSAULT_KEYS.run, stored);
            expect(readRun()).toBeNull();
        }
    );
});

it('survives blocked storage', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
        vi.spyOn(Storage.prototype, method).mockImplementation(() => {
            throw new Error('blocked');
        });
    }
    writeSettings(DEFAULT_SETTINGS);
    writeRun(null, createAssault({ seed: 1, ability: 'lance', wingmen: 0 }));
    clearRun();
    expect(readRun()).toBeNull();
    expect(readSettings()).toEqual(DEFAULT_SETTINGS);
});
