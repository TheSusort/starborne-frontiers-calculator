/** The player's preferences for Frontier Assault. The game keeps them as JSON and reads them back
 *  through `parseSettings`. */
export interface AssaultSettings {
    /** Volumes, 0..1. */
    music: number;
    effects: number;
    /** Multiply how far a finger, and the keys and a stick, move the ship. */
    sensitivity: number;
    keySensitivity: number;
    /** Up steers down on the keys and the stick. */
    invertY: boolean;
    /** Launch painted missiles without letting go: only for a finger, always, or never. */
    autoLaunch: 'auto' | 'on' | 'off';
    quality: 'auto' | 'low' | 'medium' | 'high';
    /** Keeps large bright changes slow and small. */
    reduceFlashes: boolean;
}

export const DEFAULT_SETTINGS: Readonly<AssaultSettings> = {
    music: 0.8,
    effects: 1,
    sensitivity: 1,
    keySensitivity: 1,
    invertY: false,
    autoLaunch: 'auto',
    quality: 'auto',
    reduceFlashes: false,
};

interface Range {
    min: number;
    max: number;
    step: number;
}

const VOLUME: Range = { min: 0, max: 1, step: 0.05 };
const SENSITIVITY: Range = { min: 0.5, max: 2, step: 0.1 };

export const SETTING_RANGES = {
    music: VOLUME,
    effects: VOLUME,
    sensitivity: SENSITIVITY,
    keySensitivity: SENSITIVITY,
} as const;

const AUTO_LAUNCH: readonly AssaultSettings['autoLaunch'][] = ['auto', 'on', 'off'];
const QUALITY: readonly AssaultSettings['quality'][] = ['auto', 'low', 'medium', 'high'];

function within(value: unknown, { min, max }: Range, fallback: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
}

const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

const oneOf = <T>(value: unknown, options: readonly T[], fallback: T): T =>
    options.find((o) => o === value) ?? fallback;

/** Settings from storage. Each field stands alone: a missing or broken one takes its default, and
 *  a number outside its range is moved to the nearest end. */
export function parseSettings(value: unknown): AssaultSettings {
    const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<
        keyof AssaultSettings,
        unknown
    >;
    const d = DEFAULT_SETTINGS;
    return {
        music: within(raw.music, SETTING_RANGES.music, d.music),
        effects: within(raw.effects, SETTING_RANGES.effects, d.effects),
        sensitivity: within(raw.sensitivity, SETTING_RANGES.sensitivity, d.sensitivity),
        keySensitivity: within(raw.keySensitivity, SETTING_RANGES.keySensitivity, d.keySensitivity),
        invertY: flag(raw.invertY, d.invertY),
        autoLaunch: oneOf(raw.autoLaunch, AUTO_LAUNCH, d.autoLaunch),
        quality: oneOf(raw.quality, QUALITY, d.quality),
        reduceFlashes: flag(raw.reduceFlashes, d.reduceFlashes),
    };
}
