import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings, type AssaultSettings } from '../settings';

const CHOSEN: AssaultSettings = {
    music: 0.35,
    effects: 0,
    sensitivity: 1.6,
    keySensitivity: 0.7,
    invertY: true,
    autoLaunch: 'off',
    quality: 'low',
    reduceFlashes: true,
};

describe('parseSettings', () => {
    it('reads back what was stored', () => {
        expect(parseSettings(JSON.parse(JSON.stringify(CHOSEN)))).toEqual(CHOSEN);
    });

    it.each([undefined, null, 'loud', 7, [], {}])('gives the defaults for %j', (value) => {
        expect(parseSettings(value)).toEqual(DEFAULT_SETTINGS);
    });

    it('replaces only the fields that are broken', () => {
        const parsed = parseSettings({
            ...CHOSEN,
            music: 'loud',
            sensitivity: null,
            invertY: 1,
            autoLaunch: 'sometimes',
            quality: 3,
        });
        expect(parsed).toEqual({
            ...CHOSEN,
            music: DEFAULT_SETTINGS.music,
            sensitivity: DEFAULT_SETTINGS.sensitivity,
            invertY: DEFAULT_SETTINGS.invertY,
            autoLaunch: DEFAULT_SETTINGS.autoLaunch,
            quality: DEFAULT_SETTINGS.quality,
        });
    });

    it('moves numbers into their range and refuses what is not a number', () => {
        expect(
            parseSettings({ music: 9, effects: -1, sensitivity: 0, keySensitivity: 50 })
        ).toEqual({
            ...DEFAULT_SETTINGS,
            music: 1,
            effects: 0,
            sensitivity: 0.5,
            keySensitivity: 2,
        });
        expect(parseSettings({ music: Number.NaN }).music).toBe(DEFAULT_SETTINGS.music);
        expect(parseSettings({ music: Number.POSITIVE_INFINITY }).music).toBe(
            DEFAULT_SETTINGS.music
        );
    });

    it('drops fields it does not know', () => {
        expect(parseSettings({ ...CHOSEN, admin: true })).toEqual(CHOSEN);
    });
});
