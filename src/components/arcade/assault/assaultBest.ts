/** Deliberately not in `StorageKey`: that map feeds the data backup, and a game score is not
 *  player data. */
export const ASSAULT_BEST_KEY = 'arcade_assault_best';

export interface AssaultBest {
    score: number;
    sector: number;
}

const wholePositive = (v: unknown): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v > 0;

export function readAssaultBest(): AssaultBest | null {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(ASSAULT_BEST_KEY) ?? 'null');
        if (typeof parsed !== 'object' || parsed === null) return null;
        const { score, sector } = parsed as Record<string, unknown>;
        return wholePositive(score) && wholePositive(sector) ? { score, sector } : null;
    } catch {
        return null;
    }
}

/** Stores the run if it beats the best; true when it does. */
export function writeAssaultBest(run: AssaultBest): boolean {
    const best = readAssaultBest();
    if (!wholePositive(run.score) || (best && run.score <= best.score)) return false;
    try {
        localStorage.setItem(
            ASSAULT_BEST_KEY,
            JSON.stringify({ score: run.score, sector: run.sector })
        );
    } catch {
        // Storage unavailable (private mode, quota): the best holds for this session's panel only.
    }
    return true;
}
