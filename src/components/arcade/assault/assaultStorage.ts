import { restoreRun, saveRun } from '../../../utils/arcade/assault/save';
import type { AssaultState } from '../../../utils/arcade/assault/types';
import { parseCoachSeen, type CoachSeen } from './ui/coach';
import { parseSettings, type AssaultSettings } from './ui/settings';

/** Deliberately not in `StorageKey`: that map feeds the data backup, and what a game remembers is
 *  not player data. */
export const ASSAULT_KEYS = {
    settings: 'arcade_assault_settings',
    coach: 'arcade_assault_coach',
    run: 'arcade_assault_run',
} as const;

function read(key: string): unknown {
    try {
        return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
        return null;
    }
}

function write(key: string, value: unknown): void {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Storage unavailable (private mode, quota): it holds for this session only.
    }
}

export const readSettings = (): AssaultSettings => parseSettings(read(ASSAULT_KEYS.settings));
export const writeSettings = (next: AssaultSettings): void => write(ASSAULT_KEYS.settings, next);

export const readCoach = (): CoachSeen => parseCoachSeen(read(ASSAULT_KEYS.coach));
export const writeCoach = (seen: CoachSeen): void => write(ASSAULT_KEYS.coach, seen);

/** A run picked up where its last sector ended, and the ship that flew it. */
export interface StoredRun {
    shipId: string | null;
    state: AssaultState;
}

export function readRun(): StoredRun | null {
    const stored = read(ASSAULT_KEYS.run);
    if (typeof stored !== 'object' || stored === null) return null;
    const { shipId, run } = stored as Record<string, unknown>;
    const state = restoreRun(run);
    return state && { shipId: typeof shipId === 'string' ? shipId : null, state };
}

/** Keeps the run as it stands between two sectors. */
export const writeRun = (shipId: string | null, state: AssaultState): void =>
    write(ASSAULT_KEYS.run, { shipId, run: saveRun(state) });

export function clearRun(): void {
    try {
        localStorage.removeItem(ASSAULT_KEYS.run);
    } catch {
        // Storage unavailable: there was no run to forget.
    }
}
