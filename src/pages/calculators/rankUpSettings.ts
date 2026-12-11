import { FODDER_RANKS, Mainframes } from '../../utils/rankUpCalculator';

export interface RankUpSettings {
    bits: number;
    mainframes: Mainframes;
}

export const DEFAULT_SETTINGS: RankUpSettings = {
    bits: 0,
    mainframes: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
};

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

export const isRankUpSettings = (v: unknown): v is RankUpSettings => {
    if (!v || typeof v !== 'object') return false;
    const s = v as Record<string, unknown>;
    const mf = s.mainframes as Record<string, unknown> | undefined;
    return (
        isCount(s.bits) &&
        !!mf &&
        typeof mf === 'object' &&
        FODDER_RANKS.every((r) => isCount(mf[r]))
    );
};
