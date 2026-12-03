import { z } from 'zod';
import { fetchGearByIds, fetchShipNames } from '../../services/fleetReads';
import { fetchAutogearTeams, fetchLoadouts, fetchTeamLoadouts } from '../../services/loadoutReads';
import type { GearPiece } from '../../types/gear';
import { gearSlots } from '../gearView';
import type { McpTool } from '../types';
import { profileIdField, resolveProfileId } from './profiles';

const KINDS = ['ship', 'team', 'autogear_team'] as const;

const getMyLoadoutsInput = z.object({
    profile_id: profileIdField,
    kind: z
        .enum(KINDS)
        .optional()
        .describe(
            'ship: one ship’s saved loadout. team: a saved team loadout. autogear_team: a saved Autogear ship selection. Omit for all three.'
        ),
    name: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe('Part of the loadout or team name, any case.'),
    ship: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe('Part of a ship name, any case: only loadouts and teams that include it.'),
    include_gear: z
        .boolean()
        .default(false)
        .describe('Also list the gear fitted in each saved loadout, with its stats.'),
});

export const getMyLoadouts: McpTool<z.output<typeof getMyLoadoutsInput>> = {
    name: 'get_my_loadouts',
    description:
        'Your saved loadouts and teams in the planner: a ship’s saved gear loadout, a saved team loadout (up to five ships with their gear) and a saved Autogear team (a ship selection). Ships are given by name; a ship that is no longer in your fleet is marked `missing`. Set include_gear for the gear in each loadout.',
    input: getMyLoadoutsInput,
    run: async ({ profile_id, kind, name, ship, include_gear }, ctx) => {
        const profileId = await resolveProfileId(ctx, profile_id);
        const want = (k: (typeof KINDS)[number]) => !kind || kind === k;

        const [loadouts, teamLoadouts, autogearTeams, shipNames] = await Promise.all([
            want('ship') ? fetchLoadouts(ctx.db, profileId) : [],
            want('team') ? fetchTeamLoadouts(ctx.db, profileId) : [],
            want('autogear_team') ? fetchAutogearTeams(ctx.db, profileId) : [],
            fetchShipNames(ctx.db, profileId),
        ]);

        const shipRef = (id: string) => {
            const shipName = shipNames.get(id);
            return shipName === undefined ? { id, missing: true } : { id, name: shipName };
        };
        const nameQuery = name?.toLowerCase();
        const shipQuery = ship?.toLowerCase();
        const nameMatches = (value: string) =>
            !nameQuery || value.toLowerCase().includes(nameQuery);
        const hasShip = (ids: string[]) =>
            !shipQuery ||
            ids.some((id) => shipNames.get(id)?.toLowerCase().includes(shipQuery) ?? false);
        const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

        const keptLoadouts = loadouts
            .filter((l) => nameMatches(l.name) && hasShip([l.shipId]))
            .sort(byName);
        const keptTeams = teamLoadouts
            .filter((t) => nameMatches(t.name) && hasShip(t.shipLoadouts.map((s) => s.shipId)))
            .sort(byName);
        const keptAutogear = autogearTeams
            .filter((t) => nameMatches(t.name) && hasShip(t.shipIds))
            .sort(byName);

        const gearById = new Map<string, GearPiece>();
        if (include_gear) {
            const ids = [
                ...keptLoadouts.flatMap((l) => Object.values(l.equipment)),
                ...keptTeams.flatMap((t) =>
                    t.shipLoadouts.flatMap((s) => Object.values(s.equipment))
                ),
            ].filter((id): id is string => Boolean(id));
            for (const piece of await fetchGearByIds(ctx.db, profileId, ids)) {
                gearById.set(piece.id, piece);
            }
        }
        const gearOf = (equipment: Partial<Record<string, string>>) =>
            include_gear ? { gear: gearSlots(equipment, gearById) } : {};

        return {
            ...(want('ship') && {
                loadouts: keptLoadouts.map((l) => ({
                    id: l.id,
                    name: l.name,
                    ship: shipRef(l.shipId),
                    ...gearOf(l.equipment),
                    createdAt: new Date(l.createdAt).toISOString(),
                })),
            }),
            ...(want('team') && {
                teamLoadouts: keptTeams.map((t) => ({
                    id: t.id,
                    name: t.name,
                    ships: [...t.shipLoadouts]
                        .sort((a, b) => a.position - b.position)
                        .map((s) => ({
                            position: s.position,
                            ship: shipRef(s.shipId),
                            ...gearOf(s.equipment),
                        })),
                    createdAt: new Date(t.createdAt).toISOString(),
                })),
            }),
            ...(want('autogear_team') && {
                autogearTeams: keptAutogear.map((t) => ({
                    id: t.id,
                    name: t.name,
                    ships: t.shipIds.map(shipRef),
                    createdAt: new Date(t.createdAt).toISOString(),
                })),
            }),
        };
    },
};
