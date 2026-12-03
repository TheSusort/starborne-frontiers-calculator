import { z } from 'zod';
import { GEAR_SETS } from '../../constants/gearSets';
import { GEAR_SLOT_ORDER, IMPLANT_SLOT_ORDER } from '../../constants/gearTypes';
import { RARITIES, RARITY_ORDER, type RarityName } from '../../constants/rarities';
import { ALL_STAT_NAMES } from '../../constants/stats';
import { fetchEquippedOn, fetchInventory } from '../../services/fleetReads';
import { gearView } from '../gearView';
import type { McpTool } from '../types';
import { profileIdField, resolveProfileId } from './profiles';

const SLOT_NAMES = [...GEAR_SLOT_ORDER, ...IMPLANT_SLOT_ORDER] as [string, ...string[]];
const RARITY_NAMES = Object.keys(RARITIES) as [RarityName, ...RarityName[]];
const SET_IDS = Object.keys(GEAR_SETS) as [string, ...string[]];
const STAT_NAMES = ALL_STAT_NAMES as [string, ...string[]];

const getMyGearInput = z.object({
    profile_id: profileIdField,
    slot: z.enum(SLOT_NAMES).optional().describe('A gear slot or an implant slot.'),
    set: z.enum(SET_IDS).optional().describe('A gear set id from list_gear_sets.'),
    rarity: z.enum(RARITY_NAMES).optional(),
    min_stars: z.number().int().min(0).optional(),
    min_level: z.number().int().min(0).optional(),
    main_stat: z.enum(STAT_NAMES).optional().describe('The piece’s main stat.'),
    sub_stat: z.enum(STAT_NAMES).optional().describe('The piece has this substat.'),
    equipped: z
        .boolean()
        .optional()
        .describe('true: only pieces fitted to a ship. false: only spare pieces.'),
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).default(0).describe('Matches to skip, after sorting.'),
});

const rarityRank = (rarity: string) => RARITY_ORDER.indexOf(rarity);

export const getMyGear: McpTool<z.output<typeof getMyGearInput>> = {
    name: 'get_my_gear',
    description:
        'Search your gear and implant inventory by slot, set, rarity, stars, level, main stat, substat and whether it is equipped. Each piece says which ship it is equipped on and which ship it is calibrated for. Sorted by slot, then rarity, stars and level, best first. `total` counts every match before `offset` and `limit`.',
    input: getMyGearInput,
    run: async (input, ctx) => {
        const { slot, set, rarity, min_stars, min_level, main_stat, sub_stat, equipped } = input;
        const profileId = await resolveProfileId(ctx, input.profile_id);

        const [pieces, { shipNames, equippedOn }] = await Promise.all([
            fetchInventory(ctx.db, profileId, {
                filter: (query) => {
                    let q = query;
                    if (slot) q = q.eq('slot', slot);
                    if (set) q = q.eq('set_bonus', set);
                    if (min_stars !== undefined) q = q.gte('stars', min_stars);
                    if (min_level !== undefined) q = q.gte('level', min_level);
                    return q;
                },
            }),
            fetchEquippedOn(ctx.db, profileId),
        ]);

        const matches = (pieces ?? [])
            // `rarity` is matched after the read: the column can hold any case, and
            // `normaliseGearFields` lowercases it (unknown values read as common).
            .filter((piece) => !rarity || piece.rarity === rarity)
            .filter((piece) => !main_stat || piece.mainStat?.name === main_stat)
            .filter((piece) => !sub_stat || piece.subStats.some((s) => s.name === sub_stat))
            .filter((piece) => equipped === undefined || equippedOn.has(piece.id) === equipped)
            .sort(
                (a, b) =>
                    a.slot.localeCompare(b.slot) ||
                    rarityRank(a.rarity) - rarityRank(b.rarity) ||
                    b.stars - a.stars ||
                    b.level - a.level ||
                    a.id.localeCompare(b.id)
            );

        return {
            total: matches.length,
            offset: input.offset,
            gear: matches.slice(input.offset, input.offset + input.limit).map((piece) => {
                const fitted = equippedOn.get(piece.id);
                const { id, set: pieceSet, ...rest } = gearView(piece);
                return {
                    id,
                    slot: piece.slot,
                    set: pieceSet,
                    ...rest,
                    ...(piece.calibration && {
                        calibratedFor:
                            shipNames.get(piece.calibration.shipId) ?? piece.calibration.shipId,
                    }),
                    ...(fitted && {
                        equippedOn: { shipId: fitted.shipId, shipName: fitted.shipName },
                    }),
                };
            }),
        };
    },
};
