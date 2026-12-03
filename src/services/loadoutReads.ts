import type { SupabaseClient } from '@supabase/supabase-js';
import type { GearSlotName } from '../constants/gearTypes';
import type { AutogearTeam } from '../types/autogearTeam';
import type { Loadout, TeamLoadout } from '../types/loadout';

/**
 * The signed-in read path for saved loadouts, team loadouts and Autogear teams: one profile's rows
 * as the domain objects the app works with. Every function takes the Supabase client it reads
 * through, so the website passes its global client and the MCP function passes a per-request one.
 *
 * Nothing here may import `src/config/supabase.ts` or anything else that reads `import.meta.env`:
 * this module runs inside a Netlify Function. `src/mcp/__tests__/nodeLoad.test.ts` is the
 * tripwire.
 */

interface RawLoadoutEquipment {
    slot: GearSlotName;
    gear_id: string;
}

export interface RawLoadout {
    id: string;
    user_id: string;
    name: string;
    ship_id: string;
    created_at: string;
    updated_at: string;
    loadout_equipment: RawLoadoutEquipment[];
}

interface RawTeamLoadoutShip {
    position: number;
    ship_id: string;
}

interface RawTeamLoadoutEquipment {
    position: number;
    slot: GearSlotName;
    gear_id: string;
    ship_id: string;
}

export interface RawTeamLoadout {
    id: string;
    user_id: string;
    name: string;
    created_at: string;
    updated_at: string;
    team_loadout_ships: RawTeamLoadoutShip[];
    team_loadout_equipment: RawTeamLoadoutEquipment[];
}

export interface RawAutogearTeam {
    id: string;
    name: string;
    // jsonb: nothing in the database guarantees an array of strings.
    ship_ids: unknown;
    created_at: string;
}

export const transformLoadout = (data: RawLoadout): Loadout => ({
    id: data.id,
    name: data.name,
    shipId: data.ship_id,
    equipment: data.loadout_equipment.reduce(
        (acc, eq) => {
            acc[eq.slot] = eq.gear_id;
            return acc;
        },
        {} as Partial<Record<GearSlotName, string>>
    ),
    createdAt: new Date(data.created_at).getTime(),
});

export const transformTeamLoadout = (data: RawTeamLoadout): TeamLoadout => ({
    id: data.id,
    name: data.name,
    shipLoadouts: data.team_loadout_ships.map((ship) => ({
        position: ship.position,
        shipId: ship.ship_id,
        equipment: data.team_loadout_equipment
            .filter((eq) => eq.ship_id === ship.ship_id)
            .reduce(
                (acc, eq) => {
                    acc[eq.slot] = eq.gear_id;
                    return acc;
                },
                {} as Partial<Record<GearSlotName, string>>
            ),
    })),
    createdAt: new Date(data.created_at).getTime(),
});

/** `ship_ids` is jsonb: anything that is not an array reads as empty, and a non-string entry is
 *  dropped rather than thrown on. */
export const transformAutogearTeam = (data: RawAutogearTeam): AutogearTeam => ({
    id: data.id,
    name: data.name,
    shipIds: Array.isArray(data.ship_ids)
        ? data.ship_ids.filter((id): id is string => typeof id === 'string')
        : [],
    createdAt: new Date(data.created_at).getTime(),
});

export async function fetchLoadouts(db: SupabaseClient, profileId: string): Promise<Loadout[]> {
    const { data, error } = await db
        .from('loadouts')
        .select('*, loadout_equipment (*)')
        .eq('user_id', profileId);
    if (error) throw error;
    return (data as unknown as RawLoadout[]).map(transformLoadout);
}

export async function fetchTeamLoadouts(
    db: SupabaseClient,
    profileId: string
): Promise<TeamLoadout[]> {
    const { data, error } = await db
        .from('team_loadouts')
        .select('*, team_loadout_ships (*), team_loadout_equipment (*)')
        .eq('user_id', profileId);
    if (error) throw error;
    return (data as unknown as RawTeamLoadout[]).map(transformTeamLoadout);
}

export async function fetchAutogearTeams(
    db: SupabaseClient,
    profileId: string
): Promise<AutogearTeam[]> {
    const { data, error } = await db
        .from('autogear_teams')
        .select('*')
        .eq('user_id', profileId)
        .order('created_at', { ascending: true });
    if (error) throw error;
    return (data as unknown as RawAutogearTeam[]).map(transformAutogearTeam);
}
