import { getImplantData } from '../constants/implants';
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
