/** The five sectors of Frontier Assault. Past the last one the run loops, harder each time. */

export type SectorTheme = 'neon' | 'belt' | 'graveyard' | 'horizon' | 'storm';
export type SectorHazard = 'none' | 'asteroids' | 'spars' | 'gravity' | 'lightning';
export type BossPattern =
    'spiral' | 'volley' | 'curtain' | 'bloom' | 'sweep' | 'crossfire' | 'summon';

export interface SectorCast {
    /** Official render keys; `name` is the unit's in-game name. */
    fighter: { name: string; visualKey: string };
    heavy: { name: string; visualKey: string };
    boss: { name: string; visualKey: string };
}

export interface Sector {
    theme: SectorTheme;
    name: string;
    faction: string;
    hazard: SectorHazard;
    /** The colour of its enemies' drones, shots and banners, as 0xrrggbb. */
    accent: number;
    waves: number;
    cast: SectorCast;
    bossTitle: string;
    /** Played in order, then repeated. */
    bossPatterns: readonly BossPattern[];
}

export const SECTORS: readonly Sector[] = [
    {
        theme: 'neon',
        name: 'Neon Frontier',
        faction: 'Marauders',
        hazard: 'none',
        accent: 0xff3d81,
        waves: 7,
        cast: {
            fighter: { name: 'Crusher', visualKey: 'Marauder_1' },
            heavy: { name: 'Tormenter', visualKey: 'Marauder_13' },
            boss: { name: 'Meatshield', visualKey: 'Marauder_16' },
        },
        bossTitle: 'The Furnace Grin',
        bossPatterns: ['volley', 'bloom', 'sweep', 'summon'],
    },
    {
        theme: 'belt',
        name: 'Shattered Belt',
        faction: 'MPL',
        hazard: 'asteroids',
        accent: 0xffb020,
        waves: 8,
        cast: {
            fighter: { name: 'Prospect', visualKey: 'MPL_3' },
            heavy: { name: 'Chisel', visualKey: 'MPL_2' },
            boss: { name: 'Zeolite', visualKey: 'MPL_1' },
        },
        bossTitle: 'The Grasping Claw',
        bossPatterns: ['curtain', 'volley', 'crossfire', 'bloom'],
    },
    {
        theme: 'graveyard',
        name: 'Armada Graveyard',
        faction: 'Everliving',
        hazard: 'spars',
        accent: 0x3dffb0,
        waves: 8,
        cast: {
            fighter: { name: 'Umayl', visualKey: 'Everliving_1' },
            heavy: { name: 'Tycho', visualKey: 'Everliving_3' },
            boss: { name: 'Tithonus', visualKey: 'Everliving_12' },
        },
        bossTitle: 'The Undying Blade',
        bossPatterns: ['sweep', 'spiral', 'summon', 'curtain'],
    },
    {
        theme: 'horizon',
        name: 'Event Horizon',
        faction: 'Gelecek',
        hazard: 'gravity',
        accent: 0xb45cff,
        waves: 9,
        cast: {
            fighter: { name: 'Carnation', visualKey: 'Gelecek_5' },
            heavy: { name: 'Forsythia', visualKey: 'Gelecek_2' },
            boss: { name: 'Asphodel', visualKey: 'Gelecek_12' },
        },
        bossTitle: 'The Flower at the Edge',
        bossPatterns: ['spiral', 'bloom', 'crossfire', 'volley'],
    },
    {
        theme: 'storm',
        name: 'Crimson Storm',
        faction: 'XAOC',
        hazard: 'lightning',
        accent: 0xff4a2e,
        waves: 9,
        cast: {
            fighter: { name: 'Rys', visualKey: 'XAOC_3' },
            heavy: { name: 'Laika', visualKey: 'XAOC_7' },
            boss: { name: 'Los', visualKey: 'XAOC_6' },
        },
        bossTitle: 'Warlord of the Storm',
        bossPatterns: ['crossfire', 'spiral', 'curtain', 'sweep', 'bloom'],
    },
];

/** The sector a run is in after clearing `index` of them. */
export function sectorAt(index: number): Sector {
    return SECTORS[index % SECTORS.length];
}

/** "Sector 3", or "Sector 8 · Loop 2" once the list has been round. */
export function sectorLabel(index: number): string {
    const loop = Math.floor(index / SECTORS.length);
    return loop === 0 ? `Sector ${index + 1}` : `Sector ${index + 1} · Loop ${loop + 1}`;
}

export interface Difficulty {
    hp: number;
    bossHp: number;
    shotSpeed: number;
    fireRate: number;
    /** Added to group sizes. */
    extra: number;
    damage: number;
}

export function difficultyAt(index: number): Difficulty {
    return {
        hp: 1 + 0.2 * index,
        bossHp: 1 + 0.3 * index,
        shotSpeed: Math.min(1.7, 1 + 0.07 * index),
        fireRate: Math.min(2.4, 1 + 0.12 * index),
        extra: Math.min(6, Math.floor(index * 0.8)),
        damage: Math.min(3, 1 + 0.13 * index),
    };
}
