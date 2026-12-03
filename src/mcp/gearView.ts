import { getImplantData } from '../constants/implants';
import { UUID_PATTERN } from '../services/fleetReads';
import type { GearPiece } from '../types/gear';
import type { Stat } from '../types/stats';

export interface StatView {
    name: string;
    value: number;
    type: string;
}

/** A stat as the tools report it: no editor bounds or row ids. */
export const statView = ({ name, value, type }: Stat): StatView => ({ name, value, type });

/** One gear piece or implant as the tools report it. `set` is the stored set name (a gear set id,
 *  or the implant id for an implant); an implant also carries its display `name`. */
export const gearView = (piece: GearPiece) => {
    const implant = getImplantData(piece.setBonus);
    return {
        id: piece.id,
        set: piece.setBonus,
        ...(implant && { name: implant.name }),
        rarity: piece.rarity,
        stars: piece.stars,
        level: piece.level,
        mainStat: piece.mainStat ? statView(piece.mainStat) : null,
        subStats: piece.subStats.map(statView),
    };
};

/** One equipped slot: the piece, `missing` when its id no longer resolves, or (implants only)
 *  the description text a slot can hold in place of an id. */
export function slotView(slot: string, value: string, piece: GearPiece | undefined) {
    if (piece) return { slot, ...gearView(piece) };
    if (!UUID_PATTERN.test(value)) return { slot, description: value };
    return { slot, id: value, missing: true };
}

/** A slot map as a list of `slotView`s, empty slots skipped. */
export const gearSlots = (
    slots: Partial<Record<string, string>>,
    gearById: Map<string, GearPiece>
) =>
    Object.entries(slots)
        .filter((entry): entry is [string, string] => Boolean(entry[1]))
        .map(([slot, value]) => slotView(slot, value, gearById.get(value)));
