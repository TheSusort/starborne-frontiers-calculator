import type { GearPiece } from '../../types/gear';
import type { Stat, StatName, StatType } from '../../types/stats';
import { SUBSTAT_RANGES } from '../../constants/statValues';
import { calculateMainStatValue } from './mainStatValueFetcher';
import { getAvailableStats, UPGRADE_LEVELS } from './potentialCalculator';

const MAX_GEAR_LEVEL = 16;

const averageRoll = (name: StatName, type: StatType, rarity: string): number => {
    const range = SUBSTAT_RANGES[name]?.[type]?.[rarity as 'rare' | 'epic' | 'legendary'];
    return range ? (range.min + range.max) / 2 : 0;
};

/**
 * The piece as it is expected to look at level 16: every random upgrade counts with its average
 * roll times its chance, so the substats hold fractions, and a substat the piece may still gain is
 * spread over all the stats it could be. `simulateUpgrade` rolls one possible outcome of the same
 * rules; this gives the same answer every time.
 *
 * Pieces the game rules here do not cover (below 3 stars, or below rare) are returned as they are.
 */
export const expectedUpgrade = (piece: GearPiece): GearPiece => {
    const config = UPGRADE_LEVELS[piece.rarity as keyof typeof UPGRADE_LEVELS];
    if (!config || !piece.mainStat || piece.stars < 3 || piece.level >= MAX_GEAR_LEVEL) {
        return piece;
    }

    const { name, type, value } = piece.mainStat;
    const mainStat = {
        ...piece.mainStat,
        value: Math.max(value, calculateMainStatValue(name, type, piece.stars, MAX_GEAR_LEVEL)),
    };
    const increases = config.increases.filter((level) => level > piece.level).length;
    const additions = config.additions.filter((level) => level > piece.level).length;

    const subStats = piece.subStats.map((stat) => ({
        ...stat,
        value:
            stat.value +
            (increases / piece.subStats.length) * averageRoll(stat.name, stat.type, piece.rarity),
    }));

    if (additions > 0) {
        const available = getAvailableStats(piece.subStats, piece.mainStat);
        for (const option of available) {
            const chance = additions / available.length / option.types.length;
            for (const statType of option.types) {
                subStats.push({
                    name: option.name,
                    type: statType,
                    value: chance * averageRoll(option.name, statType, piece.rarity),
                } as Stat);
            }
        }
    }

    return { ...piece, level: MAX_GEAR_LEVEL, mainStat, subStats };
};
