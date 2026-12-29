import type { AbilityKind } from './types';

export interface Ability {
    kind: AbilityKind;
    /** The ships that have it, as the in-app docs name them (see `abilityOfRole`). */
    role: string;
    name: string;
    description: string;
    /** What the role adds for the whole run. */
    perk: string;
    seconds: number;
}

export const ABILITIES: Record<AbilityKind, Ability> = {
    lance: {
        kind: 'lance',
        role: 'Attackers',
        name: 'Annihilator Lance',
        description: 'A sustained beam that burns through everything you point it at.',
        perk: '+15% cannon damage',
        seconds: 2.8,
    },
    bastion: {
        kind: 'bastion',
        role: 'Defenders',
        name: 'Bastion',
        description: 'Nothing hurts you, every shot bounces back and you can ram.',
        perk: '+20 hull',
        seconds: 5,
    },
    stasis: {
        kind: 'stasis',
        role: 'Debuffers',
        name: 'Stasis Field',
        description: 'Enemies and their fire slow to a crawl, and all you do hurts them far more.',
        perk: '+3 missile locks',
        seconds: 8.5,
    },
    swarm: {
        kind: 'swarm',
        role: 'Supporters',
        name: 'Repair Swarm',
        description: 'Mends your hull and lets loose a storm of homing drones.',
        perk: 'Faster shield recharge',
        seconds: 5,
    },
};

/** How far Stasis slows hostile time, and what it adds to the damage they take. */
export const STASIS_SCALE = 0.16;
export const STASIS_DAMAGE = 2.8;
export const LANCE_DPS = 760;
export const LANCE_RADIUS = 2.4;
/** How fast the beam swings to the target under the pointer, per second. */
export const LANCE_TRACKING = 12;
export const BASTION_RADIUS = 4.4;
export const SWARM_HEAL = 24;
export const SWARM_INTERVAL = 0.11;
/** What one of the swarm's drones carries of a missile's damage. */
export const SWARM_MISSILE = 0.6;

/** A ship's role family decides its ability; sub-roles such as `DEBUFFER_BOMBER` follow their
 *  family, and an unknown role flies as an attacker. */
export function abilityOfRole(role: string | null | undefined): AbilityKind {
    if (role?.startsWith('DEFENDER')) return 'bastion';
    if (role?.startsWith('DEBUFFER')) return 'stasis';
    if (role?.startsWith('SUPPORTER')) return 'swarm';
    return 'lance';
}
