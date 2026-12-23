import { nextRandom } from '../rng';
import {
    LOCK_SLOTS,
    PLAYER_HULL,
    PLAYER_SHIELD,
    ROLL_REFLECT_RADIUS,
    SHIELD_RECHARGE,
} from './constants';
import type { AbilityKind, AssaultState, Loadout } from './types';

export interface Upgrade {
    id: string;
    /** Named after the game's gear sets. */
    name: string;
    description: string;
    rare?: boolean;
    max: number;
    apply(state: AssaultState): void;
}

const heal = (s: AssaultState, amount: number) => {
    s.player.hull = Math.min(s.player.maxHull, s.player.hull + amount);
};

export const UPGRADES: readonly Upgrade[] = [
    {
        id: 'attack',
        name: 'Attack',
        description: 'Cannons deal 25% more damage.',
        max: 4,
        apply: (s) => (s.loadout.damage *= 1.25),
    },
    {
        id: 'speed',
        name: 'Swiftness',
        description: 'Fires 18% faster and handles quicker.',
        max: 3,
        apply: (s) => {
            s.loadout.fireRate *= 1.18;
            s.loadout.handling *= 1.15;
        },
    },
    {
        id: 'critical',
        name: 'Critical',
        description: '15% of shots hit for 2.5 times the damage.',
        max: 4,
        apply: (s) => (s.loadout.critChance += 0.15),
    },
    {
        id: 'ambush',
        name: 'Ambush',
        description: 'Adds a pair of angled side guns.',
        max: 2,
        apply: (s) => (s.loadout.sideGuns += 1),
    },
    {
        id: 'hacking',
        name: 'Hacking',
        description: 'Locks 2 more targets per salvo.',
        max: 3,
        apply: (s) => (s.loadout.lockSlots += 2),
    },
    {
        id: 'burner',
        name: 'Burner',
        description: 'Missiles hit harder and burst over a wide area.',
        max: 3,
        apply: (s) => {
            s.loadout.missileDamage *= 1.2;
            s.loadout.missileBlast += 5;
        },
    },
    {
        id: 'boost',
        name: 'Boost',
        description: 'Your ability charges 35% faster.',
        max: 3,
        apply: (s) => (s.loadout.chargeRate *= 1.35),
    },
    {
        id: 'reflect',
        name: 'Reflect',
        description: 'Rolls recover faster, reach wider and send shots back harder.',
        max: 2,
        apply: (s) => {
            s.loadout.rollRadius += 1.4;
            s.loadout.rollCooldown *= 0.72;
            s.loadout.reflectDamage *= 2;
        },
    },
    {
        id: 'leech',
        name: 'Leech',
        description: 'Every kill repairs a little hull.',
        max: 3,
        apply: (s) => (s.loadout.leech += 0.8),
    },
    {
        id: 'shield',
        name: 'Shield',
        description: '+25 shield that recharges faster.',
        max: 3,
        apply: (s) => {
            s.player.maxShield += 25;
            s.player.shield = s.player.maxShield;
            s.loadout.shieldRegen *= 1.35;
        },
    },
    {
        id: 'fortitude',
        name: 'Fortitude',
        description: '+35 maximum hull, and 35 repaired now.',
        max: 3,
        apply: (s) => {
            s.player.maxHull += 35;
            heal(s, 35);
        },
    },
    {
        id: 'repair',
        name: 'Repair',
        description: 'Repairs 60% of your hull. Repair pickups heal more.',
        max: 3,
        apply: (s) => {
            s.loadout.repairPower *= 1.5;
            heal(s, s.player.maxHull * 0.6);
        },
    },
    {
        id: 'abyssal',
        name: 'Abyssal Assault',
        description: 'Cannon shots pierce through 2 more targets.',
        rare: true,
        max: 1,
        apply: (s) => (s.loadout.pierce += 2),
    },
    {
        id: 'omnicore',
        name: 'Omnicore',
        description: '10% better at everything.',
        rare: true,
        max: 2,
        apply: (s) => {
            const l = s.loadout;
            l.damage *= 1.1;
            l.fireRate *= 1.1;
            l.handling *= 1.1;
            l.critChance += 0.1;
            l.missileDamage *= 1.1;
            l.chargeRate *= 1.1;
            l.shieldRegen *= 1.1;
            s.player.maxHull = Math.round(s.player.maxHull * 1.1);
            heal(s, 10);
        },
    },
];

export const upgradeById = (id: string): Upgrade | undefined => UPGRADES.find((u) => u.id === id);

export function baseLoadout(ability: AbilityKind): Loadout {
    return {
        damage: ability === 'lance' ? 1.15 : 1,
        fireRate: 1,
        handling: 1,
        critChance: 0.05,
        sideGuns: 0,
        pierce: 0,
        lockSlots: LOCK_SLOTS + (ability === 'stasis' ? 2 : 0),
        missileDamage: 1,
        missileBlast: 0,
        leech: 0,
        chargeRate: 1,
        rollRadius: ROLL_REFLECT_RADIUS,
        rollCooldown: 1,
        reflectDamage: 1,
        shieldRegen: SHIELD_RECHARGE * (ability === 'swarm' ? 1.5 : 1),
        repairPower: 1,
    };
}

export const baseHull = (ability: AbilityKind) => PLAYER_HULL + (ability === 'bastion' ? 30 : 0);
export const baseShield = () => PLAYER_SHIELD;

const RARE_WEIGHT = 0.35;

/** Draws up to `count` different upgrades that are not yet at their maximum. */
export function draftUpgrades(state: AssaultState, count = 3): Upgrade[] {
    const owned = (id: string) => state.upgrades.filter((u) => u === id).length;
    const pool = UPGRADES.filter((u) => owned(u.id) < u.max);
    const out: Upgrade[] = [];
    while (out.length < count && pool.length > 0) {
        const weights = pool.map((u) => (u.rare ? RARE_WEIGHT : 1));
        let roll = nextRandom(state) * weights.reduce((a, b) => a + b, 0);
        let i = 0;
        while (i < pool.length - 1 && (roll -= weights[i]) > 0) i++;
        out.push(...pool.splice(i, 1));
    }
    return out;
}

/** Installs a drafted upgrade; an unknown or maxed one does nothing. */
export function installUpgrade(state: AssaultState, id: string): boolean {
    const upgrade = upgradeById(id);
    if (!upgrade || state.upgrades.filter((u) => u === id).length >= upgrade.max) return false;
    state.upgrades.push(id);
    upgrade.apply(state);
    return true;
}
