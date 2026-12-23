import type { BossMove, BossPattern, BossSignature, FormationId, Vec3 } from './types';

export type { BossPattern };

/** The five sectors of Frontier Assault. Past the last one the run loops, harder each time. */

export type SectorTheme = 'neon' | 'belt' | 'graveyard' | 'horizon' | 'storm';
export type SectorHazard = 'none' | 'asteroids' | 'spars' | 'gravity' | 'lightning';

export interface SectorCast {
    /** Official render keys; `name` is the unit's in-game name. */
    fighter: { name: string; visualKey: string };
    heavy: { name: string; visualKey: string };
    boss: { name: string; visualKey: string };
}

/** Where a boss's node sits, and the pattern it plays. */
export interface Hardpoint {
    pattern: BossPattern;
    /** From the hull's centre in world units, x and y as the ship sees a boss that faces it, z
     *  towards the ship. Points on the surface of the official model at its drawn size. */
    at: Vec3;
}

export interface Sector {
    theme: SectorTheme;
    name: string;
    faction: string;
    hazard: SectorHazard;
    /** The colour of its enemies' drones and banners, as 0xrrggbb. */
    accent: number;
    waves: number;
    /** The formation only this sector flies. */
    signature: FormationId;
    cast: SectorCast;
    bossTitle: string;
    /** Its nodes, in the order they play. */
    hardpoints: readonly [Hardpoint, Hardpoint, Hardpoint, Hardpoint];
    /** What the bare core plays, in order, then again from the start: first its signature. */
    core: readonly [BossSignature, ...BossMove[]];
}

const node = (pattern: BossPattern, x: number, y: number, z: number): Hardpoint => ({
    pattern,
    at: { x, y, z },
});

export const SECTORS: readonly Sector[] = [
    {
        theme: 'neon',
        name: 'Neon Frontier',
        faction: 'Marauders',
        hazard: 'none',
        accent: 0xff3d81,
        waves: 8,
        signature: 'convoy',
        cast: {
            fighter: { name: 'Crusher', visualKey: 'Marauder_1' },
            heavy: { name: 'Tormenter', visualKey: 'Marauder_13' },
            boss: { name: 'Meatshield', visualKey: 'Marauder_16' },
        },
        bossTitle: 'The Furnace Grin',
        // The claw arm, both ends of the furnace's rim, and its chin.
        hardpoints: [
            node('volley', -23, -8, 32),
            node('sweep', 18, 13, 34),
            node('spiral', -9, 16, 37),
            node('bloom', 6, -3, 42),
        ],
        core: ['furnace', 'summon', 'furnace', 'crossfire'],
    },
    {
        theme: 'belt',
        name: 'Shattered Belt',
        faction: 'MPL',
        hazard: 'asteroids',
        accent: 0xffb020,
        waves: 9,
        signature: 'rockfall',
        cast: {
            fighter: { name: 'Prospect', visualKey: 'MPL_3' },
            heavy: { name: 'Chisel', visualKey: 'MPL_2' },
            boss: { name: 'Zeolite', visualKey: 'MPL_1' },
        },
        bossTitle: 'The Grasping Claw',
        // The tips of both pincers, and the two shoulders they hang from.
        hardpoints: [
            node('curtain', -25, -14, 54),
            node('volley', 20, -4, 18),
            node('crossfire', 25, -14, 54),
            node('bloom', -20, -4, 18),
        ],
        core: ['claw', 'spiral', 'summon'],
    },
    {
        theme: 'graveyard',
        name: 'Armada Graveyard',
        faction: 'Everliving',
        hazard: 'spars',
        accent: 0x3dffb0,
        waves: 9,
        signature: 'windmill',
        cast: {
            fighter: { name: 'Umayl', visualKey: 'Everliving_1' },
            heavy: { name: 'Tycho', visualKey: 'Everliving_3' },
            boss: { name: 'Tithonus', visualKey: 'Everliving_12' },
        },
        bossTitle: 'The Undying Blade',
        // One on each of its three blades, one on the hub.
        hardpoints: [
            node('sweep', 0, 22, 25),
            node('spiral', 0, -6, 42),
            node('summon', -21, -20, 35),
            node('curtain', 21, -20, 35),
        ],
        core: ['blade', 'bloom', 'blade', 'volley'],
    },
    {
        theme: 'horizon',
        name: 'Event Horizon',
        faction: 'Gelecek',
        hazard: 'gravity',
        accent: 0xb45cff,
        waves: 9,
        signature: 'maelstrom',
        cast: {
            fighter: { name: 'Carnation', visualKey: 'Gelecek_5' },
            heavy: { name: 'Forsythia', visualKey: 'Gelecek_2' },
            boss: { name: 'Asphodel', visualKey: 'Gelecek_12' },
        },
        bossTitle: 'The Flower at the Edge',
        // One on each of its four petals.
        hardpoints: [
            node('bloom', -31, 11, 36),
            node('crossfire', 29, -14, 27),
            node('spiral', 31, 11, 36),
            node('volley', -29, -14, 27),
        ],
        core: ['blossom', 'curtain', 'blossom', 'summon'],
    },
    {
        theme: 'storm',
        name: 'Crimson Storm',
        faction: 'XAOC',
        hazard: 'lightning',
        accent: 0xff4a2e,
        waves: 9,
        signature: 'lancers',
        cast: {
            fighter: { name: 'Rys', visualKey: 'XAOC_3' },
            heavy: { name: 'Laika', visualKey: 'XAOC_7' },
            boss: { name: 'Los', visualKey: 'XAOC_6' },
        },
        bossTitle: 'Warlord of the Storm',
        // Both gun arms, the eye above the prow, and the ram below it.
        hardpoints: [
            node('crossfire', -19, -5, 46),
            node('spiral', 0, 9, 51),
            node('sweep', 19, -5, 46),
            node('curtain', 0, -12, 58),
        ],
        core: ['tempest', 'volley', 'tempest', 'bloom'],
    },
];

/** The sector a run is in after clearing `index` of them. */
export function sectorAt(index: number): Sector {
    return SECTORS[index % SECTORS.length];
}

/** How many times a run has been round the list by then. */
export const loopAt = (index: number): number => Math.floor(index / SECTORS.length);

/** "Sector 3", or "Sector 8 · Loop 2" once the list has been round. */
export function sectorLabel(index: number): string {
    const loop = loopAt(index);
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

/** Sectors flown before the pressure starts to grow faster than any ship can. */
const LONG_RUN = 8;

/** Every step harder than the one before, without end: a run always meets a sector it cannot
 *  clear. */
export function difficultyAt(index: number): Difficulty {
    const late = Math.max(0, index - LONG_RUN);
    return {
        hp: 1 + 0.14 * index,
        bossHp: 1 + 0.2 * index,
        shotSpeed: Math.min(1.7, 1 + 0.03 * index + 0.02 * late),
        fireRate: Math.min(2.4, 1 + 0.05 * index + 0.05 * late),
        extra: Math.min(8, Math.floor(index * 0.4 + late * 0.4)),
        damage: 1.8 * (1 + 0.04 * index) + 0.09 * late ** 2,
    };
}
