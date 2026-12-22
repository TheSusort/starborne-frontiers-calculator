import type { StatName, StatType } from '../types/stats';
import { GEAR_SETS } from './gearSets';
import type { RarityName } from './rarities';

/** A stat as the game's gear filter lists it: flat and percentage are separate choices. */
export type FilterStat = `${StatName}:${StatType}`;

/** The choices of the game's gear filter, in the order the game shows them. */
export const SELL_FILTER_STARS = [1, 2, 3, 4, 5, 6] as const;

export const SELL_FILTER_RARITIES: readonly RarityName[] = [
    'common',
    'uncommon',
    'rare',
    'epic',
    'legendary',
];

export const SELL_FILTER_SETS: readonly (keyof typeof GEAR_SETS)[] = [
    'FORTITUDE',
    'ATTACK',
    'DEFENSE',
    'SPEED',
    'HACKING',
    'PROTECTION',
    'AMBUSH',
    'CRITICAL',
    'LEECH',
    'SHIELD',
    'DECIMATION',
    'CLOAKING',
    'REPAIR',
    'REFLECT',
    'REVENGE',
    'BOOST',
    'ABYSSAL_ASSAULT',
    'ABYSSAL_SAFEGUARD',
    'ABYSSAL_WARD',
    'ABYSSAL_BREACH',
    'BURNER',
    'OMNICORE',
    'RECOVERY',
    'EXPLOIT',
    'SWIFTNESS',
    'PIERCER',
    'HARDENED',
    'VIRAL',
];

export const SELL_FILTER_STATS: readonly { value: FilterStat; label: string }[] = [
    { value: 'hp:flat', label: 'HP' },
    { value: 'hp:percentage', label: 'HP %' },
    { value: 'attack:flat', label: 'Attack' },
    { value: 'attack:percentage', label: 'Attack %' },
    { value: 'defence:flat', label: 'Defense' },
    { value: 'defence:percentage', label: 'Defense %' },
    { value: 'hacking:flat', label: 'Hacking' },
    { value: 'security:flat', label: 'Security' },
    { value: 'crit:percentage', label: 'Crit Rate' },
    { value: 'critDamage:percentage', label: 'Crit Power' },
    { value: 'speed:flat', label: 'Speed' },
];
