/** What every arcade board shows of a pilot, whichever game the score is from. */
export interface LeaderboardEntry {
    rank: number;
    username: string;
    bestScore: number;
    isMe: boolean;
    /** The ship's template name for the best-score run; null for the neon fighter. */
    ship: string | null;
    /** A guest (anonymous) player; shown with a GUEST tag. */
    isGuest: boolean;
}

/** A row of the runner's board. */
export interface ArcadeLeaderboardEntry extends LeaderboardEntry {
    /** Metres flown on the best-score run; null when the database did not return a valid value. */
    distance: number | null;
    /** Credits collected on the best-score run; null when the database did not return a valid value. */
    credits: number | null;
}

/** A row of the Frontier Assault board. */
export interface AssaultLeaderboardEntry extends LeaderboardEntry {
    /** Sector reached on the best-score run, from 1; null when the database did not return a valid value. */
    sector: number | null;
    /** Kills on the best-score run; null when the database did not return a valid value. */
    kills: number | null;
}

export interface ArcadeSubmitResult {
    bestScore: number;
    rank: number;
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const intOrNull = (v: unknown, min: number): number | null => (isInt(v) && v >= min ? v : null);
/** The `arcade_scores.best_ship` bound; lengths count code points, as `char_length` does. */
export const SHIP_NAME_MAX = 64;

export const isValidShipName = (v: unknown): v is string =>
    typeof v === 'string' && v.length > 0 && [...v].length <= SHIP_NAME_MAX;

/** Mirrors the `arcade_guest_names.name` CHECK constraint. */
export const GUEST_NAME_PATTERN = /^[a-zA-Z0-9 _-]{3,20}$/;
export const isValidGuestName = (v: string): boolean => GUEST_NAME_PATTERN.test(v);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/**
 * Validates leaderboard RPC rows; a malformed row is dropped, never rendered. A malformed ship, or
 * a malformed value among the game's own columns (`own`), only nulls that field, so the row still
 * shows.
 */
function parseRows<T extends object>(
    data: unknown,
    own: (row: Record<string, unknown>) => T
): (LeaderboardEntry & T)[] {
    if (!Array.isArray(data)) return [];
    return data.flatMap((row) => {
        if (!isRecord(row)) return [];
        const { player_rank, username, best_score, is_me, best_ship, is_guest } = row;
        if (!isInt(player_rank) || typeof username !== 'string' || !isInt(best_score)) return [];
        return [
            {
                rank: player_rank,
                username,
                bestScore: best_score,
                isMe: is_me === true,
                ship: isValidShipName(best_ship) ? best_ship : null,
                isGuest: is_guest === true,
                ...own(row),
            },
        ];
    });
}

/** Validates `get_arcade_leaderboard` rows. */
export const parseLeaderboardRows = (data: unknown): ArcadeLeaderboardEntry[] =>
    parseRows(data, ({ best_distance, best_credits }) => ({
        distance: intOrNull(best_distance, 0),
        credits: intOrNull(best_credits, 0),
    }));

/** Validates `get_assault_leaderboard` rows. */
export const parseAssaultLeaderboardRows = (data: unknown): AssaultLeaderboardEntry[] =>
    parseRows(data, ({ best_sector, best_kills }) => ({
        sector: intOrNull(best_sector, 1),
        kills: intOrNull(best_kills, 0),
    }));

/** Validates the single row a submit RPC returns. */
export function parseSubmitResult(data: unknown): ArcadeSubmitResult | null {
    const row = Array.isArray(data) ? data[0] : data;
    if (!isRecord(row)) return null;
    const { best, player_rank } = row;
    if (!isInt(best) || !isInt(player_rank)) return null;
    return { bestScore: best, rank: player_rank };
}
