import { z } from 'zod';
import { McpToolError, type McpTool, type McpToolContext } from '../types';

export interface McpProfile {
    id: string;
    username: string | null;
    in_game_id: string | null;
    is_main: boolean;
}

interface ProfileRow {
    id: string;
    username: string | null;
    in_game_id: string | null;
}

/** The caller's main account and its alts — the same predicate as `altAccountService`'s
 *  profile list. Main account first. */
export async function fetchProfiles({ db, authUserId }: McpToolContext): Promise<McpProfile[]> {
    const { data, error } = await db
        .from('users')
        .select('id, username, in_game_id')
        .or(`id.eq.${authUserId},owner_auth_user_id.eq.${authUserId}`);
    if (error) throw error;
    return (data as ProfileRow[])
        .map((row) => ({
            id: row.id,
            username: row.username,
            in_game_id: row.in_game_id,
            is_main: row.id === authUserId,
        }))
        .sort((a, b) => Number(b.is_main) - Number(a.is_main));
}

/** The `profile_id` input every profile-scoped tool takes. Resolve it with `resolveProfileId`. */
export const profileIdField = z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('A profile id from list_profiles. Defaults to your main account.');

/** The profile a profile-scoped tool reads: `profileId`, or the main account when omitted.
 *  Refuses an id that is not the caller's own main account or one of its alts. */
export async function resolveProfileId(
    ctx: McpToolContext,
    profileId: string | undefined
): Promise<string> {
    const id = profileId ?? ctx.authUserId;
    const profiles = await fetchProfiles(ctx);
    if (!profiles.some((profile) => profile.id === id)) {
        throw new McpToolError('not one of your profiles');
    }
    return id;
}

const listProfilesInput = z.object({});

export const listProfiles: McpTool<z.output<typeof listProfilesInput>> = {
    name: 'list_profiles',
    description:
        'Your planner profiles: your main account and any alt accounts. Pass an id as profile_id to get_my_fleet, get_my_gear, get_my_engineering, get_my_loadouts, simulate_battle or sweep_stat.',
    input: listProfilesInput,
    run: async (_input, ctx) => ({ profiles: await fetchProfiles(ctx) }),
};
