import React from 'react';

/** What an upgrade improves, which picks its colour. */
export type UpgradeFamily = 'weapon' | 'system' | 'survival' | 'rare';

interface Emblem {
    family: UpgradeFamily;
    art: React.ReactNode;
}

const solid = { fill: 'currentColor', fillOpacity: 0.3 } as const;

/** By upgrade id. */
export const UPGRADE_EMBLEMS: Record<string, Emblem> = {
    attack: {
        family: 'weapon',
        art: (
            <>
                <path d="M32 3l8 21-4 22h-8l-4-22z" {...solid} />
                <path d="M32 3v36" opacity="0.6" />
                <path d="M15 20l5 14-3 14h-4l-3-14zM49 20l5 14-3 14h-4l-3-14z" />
                <path d="M32 52v9M15 54v5M49 54v5" opacity="0.6" />
            </>
        ),
    },
    speed: {
        family: 'weapon',
        art: (
            <>
                <path d="M32 6L54 28v12L32 18 10 40V28z" {...solid} />
                <path d="M32 26l17 17v9L32 35 15 52v-9z" opacity="0.8" />
                <path d="M32 45l11 11v5L32 50 21 61v-5z" opacity="0.5" />
            </>
        ),
    },
    critical: {
        family: 'weapon',
        art: (
            <>
                <path d="M32 12l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" {...solid} />
                <path d="M54.3 23A24 24 0 0 0 41 9.7M23 9.7A24 24 0 0 0 9.7 23M9.7 41A24 24 0 0 0 23 54.3M41 54.3A24 24 0 0 0 54.3 41" />
                <path d="M32 2v6M32 56v6M2 32h6M56 32h6" opacity="0.6" />
            </>
        ),
    },
    ambush: {
        family: 'weapon',
        art: (
            <>
                <path d="M32 34l6 14-6 12-6-12z" {...solid} />
                <path d="M24 42L9 13M40 42l15-29" />
                <path d="M4 22L8 8l12 8M60 22L56 8l-12 8" />
                <path d="M32 26V6" opacity="0.5" strokeDasharray="5 6" />
            </>
        ),
    },
    hacking: {
        family: 'system',
        art: (
            <>
                <path d="M5 19V5h14M45 5h14v14M59 45v14H45M19 59H5V45" />
                <path d="M32 16l16 16-16 16-16-16z" {...solid} />
                <circle cx="32" cy="32" r="4" fill="currentColor" stroke="none" />
                <path d="M32 5v6M32 53v6M5 32h6M53 32h6" opacity="0.6" />
            </>
        ),
    },
    burner: {
        family: 'weapon',
        art: (
            <>
                <path d="M34 4c2 12 18 18 18 36 0 12-9 20-20 20s-20-8-20-19c0-9 6-13 8-21 5 3 7 7 7 11 5-6 8-14 7-27z" />
                <path
                    d="M33 33c1 6 8 8 8 15a9 9 0 0 1-18 0c0-5 3-7 4-11 3 1 4 3 4 5 2-2 2-5 2-9z"
                    {...solid}
                />
            </>
        ),
    },
    boost: {
        family: 'system',
        art: (
            <>
                <path d="M37 7L18 36h12l-3 21 19-30H34z" {...solid} />
                <path d="M14 14a26 26 0 0 0-3 33M50 50a26 26 0 0 0 3-33" />
                <path d="M7 24l-4 8 5 7M57 40l4-8-5-7" opacity="0.6" />
            </>
        ),
    },
    reflect: {
        family: 'system',
        art: (
            <>
                <path d="M43 5c12 15 12 39 0 54" strokeWidth="4" />
                <path d="M52 8c10 15 10 33 0 48" opacity="0.5" />
                <path d="M6 14l36 18L8 50" />
                <path d="M20 53L7 50l7-12" />
                <circle cx="42" cy="32" r="5" {...solid} />
            </>
        ),
    },
    leech: {
        family: 'survival',
        art: (
            <>
                <path d="M32 22c8 11 13 17 13 25a13 13 0 0 1-26 0c0-8 5-14 13-25z" {...solid} />
                <path d="M6 6c1 14 6 23 14 28 0-11-1-19-6-27M58 6c-1 14-6 23-14 28 0-11 1-19 6-27" />
                <path d="M32 41v12M26 47h12" />
            </>
        ),
    },
    shield: {
        family: 'survival',
        art: (
            <>
                <path d="M32 4l24 9v18c0 14-10 24-24 29C18 55 8 45 8 31V13z" />
                <path d="M32 14l14 5v13c0 8-5 14-14 18-9-4-14-10-14-18V19z" {...solid} />
                <path d="M32 14v36" opacity="0.6" />
            </>
        ),
    },
    fortitude: {
        family: 'survival',
        art: (
            <>
                <path d="M32 4l25 13-25 13L7 17z" {...solid} />
                <path d="M7 27l25 13 25-13" />
                <path d="M7 37l25 13 25-13" opacity="0.75" />
                <path d="M7 47l25 13 25-13" opacity="0.5" />
            </>
        ),
    },
    repair: {
        family: 'survival',
        art: (
            <>
                <path d="M24 6h16v18h18v16H40v18H24V40H6V24h18z" {...solid} />
                <path d="M10 10l6 6M54 10l-6 6M10 54l6-6M54 54l-6-6" opacity="0.6" />
            </>
        ),
    },
    abyssal: {
        family: 'rare',
        art: (
            <>
                <path d="M32 2l5 12-5 47-5-47z" fill="currentColor" fillOpacity="0.55" />
                <path d="M26 15c-9 1-15 3-15 6s9 6 21 6 21-3 21-6-6-5-15-6" />
                <path d="M27 31c-12 1-20 4-20 8s11 7 25 7 25-3 25-7-8-7-20-8" opacity="0.75" />
                <path d="M29 50c-8 0-13 2-13 4s7 4 16 4 16-2 16-4-5-4-13-4" opacity="0.5" />
            </>
        ),
    },
    revenge: {
        family: 'rare',
        art: (
            <>
                <path d="M32 58C14 46 6 36 6 24 6 15 13 9 20 9c5 0 9 3 12 8" opacity="0.75" />
                <path
                    d="M32 58l6-13-9-8 8-9-6-7 13-12c8 0 14 6 14 15 0 12-8 22-26 34z"
                    {...solid}
                />
                <path d="M14 26h8l4-7 4 12 3-5" opacity="0.6" />
            </>
        ),
    },
    ward: {
        family: 'rare',
        art: (
            <>
                <path d="M32 4l24 9v18c0 14-10 24-24 29C18 55 8 45 8 31V13z" />
                <path d="M32 17l5 11 11 3-11 4-5 13-5-13-11-4 11-3z" {...solid} />
                <path d="M32 4v6M8 24h6M50 24h6M32 60v-6" opacity="0.6" />
            </>
        ),
    },
    overhaul: {
        family: 'survival',
        art: (
            <>
                <path d="M51 13l-9 9-6-1-1-6 9-9a15 15 0 0 0-20 18L7 41a7 7 0 0 0 10 10l17-17a15 15 0 0 0 17-21z" />
                <circle cx="13" cy="46" r="2.5" {...solid} />
                <path d="M44 44v14M37 51h14" />
            </>
        ),
    },
    omnicore: {
        family: 'rare',
        art: (
            <>
                <circle cx="32" cy="32" r="8" fill="currentColor" fillOpacity="0.55" />
                <ellipse cx="32" cy="32" rx="28" ry="11" />
                <ellipse cx="32" cy="32" rx="28" ry="11" transform="rotate(60 32 32)" />
                <ellipse cx="32" cy="32" rx="28" ry="11" transform="rotate(120 32 32)" />
                <path
                    d="M32 18v-4M32 50v-4M20 25l-3-2M47 41l-3-2M20 39l-3 2M47 23l-3 2"
                    opacity="0.6"
                />
            </>
        ),
    },
};

/** Stands in for an id that has no drawing. */
const FALLBACK: Emblem = {
    family: 'system',
    art: <path d="M32 6l26 26-26 26L6 32zM32 20l12 12-12 12-12-12z" />,
};

export const emblemOf = (id: string): Emblem => UPGRADE_EMBLEMS[id] ?? FALLBACK;

const FAMILY_COLORS: Record<UpgradeFamily, number> = {
    weapon: 0xff7a45,
    system: 0x5fe3ff,
    survival: 0x5df2a6,
    rare: 0xffd76a,
};

/** The colour of an upgrade's card, 0xrrggbb, for its light on the ship as well. */
export const upgradeColor = (id: string): number => FAMILY_COLORS[emblemOf(id).family];
