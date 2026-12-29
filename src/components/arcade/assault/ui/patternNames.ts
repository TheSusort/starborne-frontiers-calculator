import type { BossPattern } from '../../../../utils/arcade/assault/types';

/** What the HUD calls a boss's attacks. */
export const PATTERN_NAMES: Record<BossPattern, string> = {
    spiral: 'Spiral',
    volley: 'Volley',
    curtain: 'Curtain',
    bloom: 'Bloom',
    sweep: 'Sweep',
    crossfire: 'Crossfire',
    summon: 'Summon',
};
