import type { BeaconType } from '../../utils/recruitmentCalculator';

export const BEACON_ORDER: readonly BeaconType[] = ['public', 'specialist', 'expert', 'elite'];

export const BEACON_NAME: Record<BeaconType, string> = {
    public: 'Public',
    specialist: 'Specialist',
    expert: 'Expert',
    elite: 'Elite',
};

/** Rarity-matched colours for chart strokes and text on the dark background. Specialist is a
 *  lighter blue than the rare rarity colour so its line and labels stay readable. */
export const BEACON_COLOR: Record<BeaconType, string> = {
    public: '#a3e635',
    specialist: '#60a5fa',
    expert: '#a855f7',
    elite: '#f59e0b',
};

/** Tailwind background class of the beacon's rarity, for hexes and bars. */
export const BEACON_BG: Record<BeaconType, string> = {
    public: 'bg-rarity-uncommon',
    specialist: 'bg-rarity-rare',
    expert: 'bg-rarity-epic',
    elite: 'bg-rarity-legendary',
};
