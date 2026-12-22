import type { TeamLoadout } from '../types/loadout';

/** A loadout's slots that hold a piece; an empty one can be `undefined` or ''. */
export const filledSlots = (equipment: Partial<Record<string, string>>): [string, string][] =>
    Object.entries(equipment).filter((entry): entry is [string, string] => !!entry[1]);

/** Whether a piece sits in more than one slot of the team, which no team loadout can be saved with. */
export const hasDuplicateGear = (shipLoadouts: TeamLoadout['shipLoadouts']): boolean => {
    const gearIds = shipLoadouts.flatMap(({ equipment }) =>
        filledSlots(equipment).map(([, gearId]) => gearId)
    );
    return new Set(gearIds).size < gearIds.length;
};
