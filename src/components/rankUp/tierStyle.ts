/** Per-rank colours for the rank-up tower. Ranks 1-5 take the rarity hues the game paints its
 *  mainframes in (rank 2 green, rank 3 blue, rank 4 purple); rank 6, the goal, takes the theme's
 *  primary colour. `hex` feeds SVG gradients, the classes feed Tailwind. */
export interface TierStyle {
    color: string;
    text: string;
    bg: string;
    rim: string;
}

export const TIER_STYLE: Record<number, TierStyle> = {
    1: {
        color: '#d1d5db',
        text: 'text-rarity-common',
        bg: 'bg-rarity-common',
        rim: 'bg-rarity-common',
    },
    2: {
        color: '#a3e635',
        text: 'text-rarity-uncommon',
        bg: 'bg-rarity-uncommon',
        rim: 'bg-rarity-uncommon',
    },
    3: { color: '#3b82f6', text: 'text-rarity-rare', bg: 'bg-rarity-rare', rim: 'bg-rarity-rare' },
    4: { color: '#a855f7', text: 'text-rarity-epic', bg: 'bg-rarity-epic', rim: 'bg-rarity-epic' },
    5: {
        color: '#f59e0b',
        text: 'text-rarity-legendary',
        bg: 'bg-rarity-legendary',
        rim: 'bg-rarity-legendary',
    },
    6: {
        color: 'rgb(var(--color-primary))',
        text: 'text-primary',
        bg: 'bg-primary',
        rim: 'bg-primary',
    },
};

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });

export const fmt = (n: number) => Math.round(n).toLocaleString('en');
export const fmtCompact = (n: number) => compact.format(Math.round(n));
