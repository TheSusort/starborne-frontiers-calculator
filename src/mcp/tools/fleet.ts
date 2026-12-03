import { z } from 'zod';
import { AFFINITY_NAMES } from '../../constants/affinities';
import { factionMatchesSearch } from '../../constants/factions';
import { RARITIES, type RarityName } from '../../constants/rarities';
import { SHIP_TYPE_NAMES, type ShipTypeName } from '../../constants/shipTypes';
import {
    engineeringStatForShipType,
    fetchEngineeringStats,
    fetchGearByIds,
    fetchShips,
} from '../../services/fleetReads';
import type { GearPiece } from '../../types/gear';
import type { Ship } from '../../types/ship';
import { calculateTotalStats } from '../../utils/ship/statsCalculator';
import { playerStats } from '../playerStats';
import { gearSlots } from '../gearView';
import type { McpTool } from '../types';
import { profileIdField, resolveProfileId } from './profiles';

const TYPE_NAMES = SHIP_TYPE_NAMES as [ShipTypeName, ...ShipTypeName[]];
const RARITY_NAMES = Object.keys(RARITIES) as [RarityName, ...RarityName[]];

const gearOf = (ship: Ship, gearById: Map<string, GearPiece>) => ({
    gear: gearSlots(ship.equipment, gearById),
    implants: gearSlots(ship.implants, gearById),
});

const getMyFleetInput = z.object({
    profile_id: profileIdField,
    name: z.string().trim().min(1).optional().describe('Part of the ship name, any case.'),
    type: z.enum(TYPE_NAMES).optional(),
    affinity: z.enum(AFFINITY_NAMES as [string, ...string[]]).optional(),
    faction: z.string().trim().min(1).optional().describe('Faction name or part of it.'),
    rarity: z.enum(RARITY_NAMES).optional(),
    include_gear: z
        .boolean()
        .default(false)
        .describe('Also list each ship’s equipped gear and implants, with their stats.'),
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).default(0).describe('Matches to skip, after sorting.'),
});

export const getMyFleet: McpTool<z.output<typeof getMyFleetInput>> = {
    name: 'get_my_fleet',
    description:
        'Your ships with their final stats — gear, implants, refits and engineering applied, as the planner shows them. One row is a group of identical ships merged; `copies` is how many of that row you own. `total` counts rows and `totalCopies` counts ships, both over every match before `offset` and `limit`. Set include_gear for each ship’s equipped gear and implants.',
    input: getMyFleetInput,
    run: async (
        { profile_id, name, type, affinity, faction, rarity, include_gear, limit, offset },
        ctx
    ) => {
        const profileId = await resolveProfileId(ctx, profile_id);

        const [ships, engineering] = await Promise.all([
            fetchShips(ctx.db, profileId),
            fetchEngineeringStats(ctx.db, profileId),
        ]);

        const gearIds = ships
            .flatMap((ship) => [...Object.values(ship.equipment), ...Object.values(ship.implants)])
            .filter((id): id is string => Boolean(id));
        const equippedGear = await fetchGearByIds(ctx.db, profileId, gearIds);
        const gearById = new Map(equippedGear.map((piece) => [piece.id, piece]));
        const engineeringStats = engineering ?? { stats: [] };

        const q = name?.toLowerCase();
        const matches = ships
            .filter((ship) => !q || ship.name.toLowerCase().includes(q))
            .filter((ship) => !type || ship.type === type)
            .filter((ship) => !affinity || ship.affinity === affinity)
            .filter((ship) => !faction || factionMatchesSearch(ship.faction, faction))
            .filter((ship) => !rarity || ship.rarity === rarity)
            .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

        return {
            total: matches.length,
            totalCopies: matches.reduce((sum, ship) => sum + (ship.copies ?? 1), 0),
            offset,
            ships: matches.slice(offset, offset + limit).map((ship) => ({
                id: ship.id,
                name: ship.name,
                type: ship.type,
                rarity: ship.rarity,
                affinity: ship.affinity ?? null,
                faction: ship.faction,
                copies: ship.copies ?? 1,
                rank: ship.rank ?? null,
                starred: ship.starred ?? false,
                level: ship.level ?? null,
                refits: ship.refits.length,
                stats: playerStats(
                    calculateTotalStats(
                        ship.baseStats,
                        ship.equipment,
                        (id) => gearById.get(id),
                        ship.refits,
                        ship.implants,
                        engineeringStatForShipType(engineeringStats, ship.type),
                        ship.id
                    ).final
                ),
                ...(include_gear && gearOf(ship, gearById)),
            })),
        };
    },
};
