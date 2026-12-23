import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../config/supabase';
import type { AssaultResult } from '../utils/arcade/assault/types';
import type { RunResult } from '../utils/arcade/types';
import {
    ArcadeLeaderboardEntry,
    ArcadeSubmitResult,
    AssaultLeaderboardEntry,
    isValidShipName,
    parseAssaultLeaderboardRows,
    parseLeaderboardRows,
    parseSubmitResult,
} from '../utils/arcade/leaderboardRows';

/** Another guest already holds the name (case-insensitive). Nothing was saved. */
export class GuestNameTakenError extends Error {}
/** The guest has no name yet; the score needs one before it can be saved. */
export class GuestNameRequiredError extends Error {}
/** The database has no such leaderboard: its migration is not applied. Nothing was saved. */
export class BoardUnavailableError extends Error {}

/** Throws the typed error the UI answers with a guest-name prompt, else the RPC error itself. */
function throwSubmitError(error: PostgrestError, guestName: string | null | undefined): never {
    // 23505 is a unique violation; with a guest name sent, it is the guest-name index.
    if (error.code === '23505' && guestName) throw new GuestNameTakenError(error.message);
    if (error.message === 'guest_name_required') throw new GuestNameRequiredError(error.message);
    throw error;
}

/**
 * Submits a finished run. `shipName` is the flown fleet ship's template name; it is sent only
 * when it fits the `best_ship` bound, so a neon-fighter run (or an unstorable name) still saves
 * its score with no ship. `guestName` claims or renames the anonymous caller's guest name in
 * the same call.
 */
export async function submitArcadeScore(
    run: RunResult,
    shipName?: string | null,
    guestName?: string | null
): Promise<ArcadeSubmitResult | null> {
    const base = {
        p_score: run.score,
        p_credits: run.credits,
        p_distance: run.distance,
        ...(guestName ? { p_guest_name: guestName } : {}),
    };
    const withShip = isValidShipName(shipName);
    let { data, error } = await supabase.rpc(
        'submit_arcade_score',
        withShip ? { ...base, p_ship: shipName } : base
    );
    // PGRST202: no function matches the sent argument names, i.e. the database has not
    // gained `p_ship` yet. The score still saves, without its ship.
    if (error?.code === 'PGRST202' && withShip) {
        ({ data, error } = await supabase.rpc('submit_arcade_score', base));
    }
    if (error) throwSubmitError(error, guestName);
    return parseSubmitResult(data);
}

/** The signed-in guest's own name, read through the own-row SELECT policy; null if unset. */
export async function getOwnGuestName(userId: string): Promise<string | null> {
    const { data, error } = await supabase
        .from('arcade_guest_names')
        .select('name')
        .eq('user_id', userId)
        .maybeSingle();
    if (error) throw error;
    return typeof data?.name === 'string' ? data.name : null;
}

export async function getArcadeLeaderboard(limit = 20): Promise<ArcadeLeaderboardEntry[]> {
    const { data, error } = await supabase.rpc('get_arcade_leaderboard', { p_limit: limit });
    if (error) throw error;
    return parseLeaderboardRows(data);
}

/** Set once an Assault RPC has answered; a board that exists does not disappear again. */
let assaultBoardSeen = false;

/** PGRST202: PostgREST knows no such function. 42883: Postgres does not. */
const isMissingFunction = (error: PostgrestError): boolean =>
    error.code === 'PGRST202' || error.code === '42883';

/** Submits a finished Frontier Assault run; `shipName` and `guestName` as in `submitArcadeScore`. */
export async function submitAssaultScore(
    run: Pick<AssaultResult, 'score' | 'sector' | 'kills'>,
    shipName?: string | null,
    guestName?: string | null
): Promise<ArcadeSubmitResult | null> {
    const { data, error } = await supabase.rpc('submit_assault_score', {
        p_score: run.score,
        p_sector: run.sector,
        p_kills: run.kills,
        ...(isValidShipName(shipName) ? { p_ship: shipName } : {}),
        ...(guestName ? { p_guest_name: guestName } : {}),
    });
    if (error && isMissingFunction(error)) throw new BoardUnavailableError(error.message);
    if (error) throwSubmitError(error, guestName);
    assaultBoardSeen = true;
    return parseSubmitResult(data);
}

export async function getAssaultLeaderboard(limit = 20): Promise<AssaultLeaderboardEntry[]> {
    const { data, error } = await supabase.rpc('get_assault_leaderboard', { p_limit: limit });
    if (error && isMissingFunction(error)) throw new BoardUnavailableError(error.message);
    if (error) throw error;
    assaultBoardSeen = true;
    return parseAssaultLeaderboardRows(data);
}

/**
 * Whether the database has the Assault board. Never rejects: any other failure counts as an
 * existing board, so the call that needs the board reports it.
 */
export async function assaultBoardExists(): Promise<boolean> {
    if (assaultBoardSeen) return true;
    try {
        await getAssaultLeaderboard(1);
        return true;
    } catch (error) {
        return !(error instanceof BoardUnavailableError);
    }
}
