import { nextRandom } from '../rng';
import {
    BIG_TARGET_LOCKS,
    LOCK_INTERVAL,
    LOCK_SLOTS,
    PLAYER_HULL,
    PLAYER_SHIELD,
    ROLL_REFLECT_RADIUS,
    SALVO_COOLDOWN,
    SECTOR_SCORE,
    SHIELD_RECHARGE,
} from './constants';
import type { AbilityKind, AssaultState, Loadout } from './types';

export interface Upgrade {
    id: string;
    /** Named after the game's gear sets. */
    name: string;
    /** What it does, and what it does together with another one. */
    description: string;
    rare?: boolean;
    max: number;
    /** Installs any number of times, whatever `max` says. */
    endless?: boolean;
    /** Whether a draft may offer it now; always, unless given. */
    offered?(state: AssaultState): boolean;
    apply(state: AssaultState): void;
}

const heal = (s: AssaultState, amount: number) => {
    s.player.hull = Math.min(s.player.maxHull, s.player.hull + amount);
};

/** Repair is only offered to a ship with less than this share of its hull. */
const REPAIR_BELOW = 0.6;

export const UPGRADES: readonly Upgrade[] = [
    {
        id: 'attack',
        name: 'Attack',
        description: 'Cannons deal 30% more damage.',
        max: 4,
        apply: (s) => (s.loadout.damage *= 1.3),
    },
    {
        id: 'speed',
        name: 'Swiftness',
        description: 'Fires 25% faster and handles quicker.',
        max: 3,
        apply: (s) => {
            s.loadout.fireRate *= 1.25;
            s.loadout.handling *= 1.15;
        },
    },
    {
        id: 'critical',
        name: 'Critical',
        description:
            '24% more shots hit for 2.5 times the damage. With Abyssal Assault, those pierce 2 more targets.',
        max: 4,
        apply: (s) => (s.loadout.critChance += 0.24),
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
        description:
            'Locks 2 more targets, 2 more on big ones, and reloads faster. With Burner, missile kills set off blasts of their own.',
        max: 3,
        apply: (s) => {
            s.loadout.lockSlots += 2;
            s.loadout.bigLocks += 2;
            s.loadout.lockInterval *= 0.75;
            s.loadout.salvoCooldown *= 0.75;
        },
    },
    {
        id: 'burner',
        name: 'Burner',
        description:
            'Missiles hit 25% harder and burst wide. With Hacking, their kills set off blasts of their own.',
        max: 3,
        apply: (s) => {
            s.loadout.missileDamage *= 1.25;
            s.loadout.missileBlast += 5;
        },
    },
    {
        id: 'boost',
        name: 'Boost',
        description:
            'Your ability charges 70% faster. With Reflect, every shot you turn back charges it far more.',
        max: 3,
        apply: (s) => (s.loadout.chargeRate *= 1.7),
    },
    {
        id: 'reflect',
        name: 'Reflect',
        description:
            'Rolls recover faster, reach wider and return shots twice as hard. With Boost, every shot returned charges your ability far more.',
        max: 2,
        apply: (s) => {
            s.loadout.rollRadius += 1.8;
            s.loadout.rollCooldown *= 0.85;
            s.loadout.reflectDamage *= 2;
        },
    },
    {
        id: 'leech',
        name: 'Leech',
        description: 'Every kill repairs a little hull, big ones more.',
        max: 3,
        apply: (s) => (s.loadout.leech += 0.7),
    },
    {
        id: 'shield',
        name: 'Shield',
        description: '+8 shield that recharges faster.',
        max: 3,
        apply: (s) => {
            s.player.maxShield += 8;
            s.player.shield = s.player.maxShield;
            s.loadout.shieldRegen *= 1.1;
        },
    },
    {
        id: 'fortitude',
        name: 'Fortitude',
        description: '+30 maximum hull, and 30 repaired now.',
        max: 3,
        apply: (s) => {
            s.player.maxHull += 30;
            heal(s, 30);
        },
    },
    {
        id: 'repair',
        name: 'Repair',
        description: 'Repairs 60% of your hull. Repair pickups heal more.',
        max: 3,
        offered: (s) => s.player.hull < s.player.maxHull * REPAIR_BELOW,
        apply: (s) => {
            s.loadout.repairPower *= 1.5;
            heal(s, s.player.maxHull * 0.6);
        },
    },
    {
        id: 'abyssal',
        name: 'Abyssal Assault',
        description:
            'Cannons deal 40% more damage and pierce 2 more targets, harder each time. With Critical, criticals pierce 2 more still.',
        rare: true,
        max: 1,
        apply: (s) => {
            s.loadout.damage *= 1.4;
            s.loadout.pierce += 2;
            s.loadout.pierceGain += 0.35;
        },
    },
    {
        id: 'revenge',
        name: 'Revenge',
        description:
            'The closer your hull is to breaking, the harder your cannons hit: up to 150%.',
        rare: true,
        max: 1,
        apply: (s) => (s.loadout.revenge += 1.5),
    },
    {
        id: 'ward',
        name: 'Abyssal Ward',
        description: 'Once, what would have destroyed you leaves you with 35% hull instead.',
        rare: true,
        max: 2,
        apply: (s) => (s.loadout.lastStands += 1),
    },
    {
        id: 'omnicore',
        name: 'Omnicore',
        description: '8% better at everything.',
        rare: true,
        max: 2,
        apply: (s) => {
            const l = s.loadout;
            l.damage *= 1.08;
            l.fireRate *= 1.08;
            l.handling *= 1.08;
            l.critChance += 0.08;
            l.missileDamage *= 1.08;
            l.chargeRate *= 1.08;
            l.shieldRegen *= 1.08;
            s.player.maxHull = Math.round(s.player.maxHull * 1.08);
            heal(s, 8);
        },
    },
];

const OVERHAUL_POINTS = 5000;

/** Fills a draft that has too little else to offer. */
export const OVERHAUL: Upgrade = {
    id: 'overhaul',
    name: 'Overhaul',
    description: 'Repairs 15% of your hull and pays a bonus.',
    max: 1,
    endless: true,
    apply: (s) => {
        heal(s, s.player.maxHull * 0.15);
        s.score += Math.round(OVERHAUL_POINTS * (1 + SECTOR_SCORE * s.sector));
    },
};

export const upgradeById = (id: string): Upgrade | undefined =>
    id === OVERHAUL.id ? OVERHAUL : UPGRADES.find((u) => u.id === id);

/** Charge a shot turned back is worth, and with both Reflect and Boost. */
const REFLECT_CHARGE = 0.015;
const REFLECT_BOOST_CHARGE = 0.08;

export function baseLoadout(ability: AbilityKind): Loadout {
    return {
        damage: ability === 'lance' ? 1.15 : 1,
        fireRate: 1,
        handling: 1,
        critChance: 0.05,
        sideGuns: 0,
        pierce: 0,
        lockSlots: LOCK_SLOTS + (ability === 'stasis' ? 3 : 0),
        missileDamage: 1,
        missileBlast: 0,
        leech: 0,
        chargeRate: 1,
        rollRadius: ROLL_REFLECT_RADIUS,
        rollCooldown: 1,
        reflectDamage: 1,
        shieldRegen: SHIELD_RECHARGE * (ability === 'swarm' ? 1.25 : 1),
        repairPower: 1,
        bigLocks: BIG_TARGET_LOCKS,
        lockInterval: LOCK_INTERVAL,
        salvoCooldown: SALVO_COOLDOWN,
        pierceGain: 0,
        critPierce: 0,
        chain: 0,
        reflectCharge: REFLECT_CHARGE,
        revenge: 0,
        lastStands: 0,
    };
}

export const baseHull = (ability: AbilityKind) => PLAYER_HULL + (ability === 'bastion' ? 20 : 0);
export const baseShield = () => PLAYER_SHIELD;

const owned = (s: AssaultState, id: string) => s.upgrades.filter((u) => u === id).length;

/** What pairs of upgrades add up to beyond their own effects. */
function applySynergies(s: AssaultState): void {
    const both = (a: string, b: string) => s.upgrades.includes(a) && s.upgrades.includes(b);
    const l = s.loadout;
    l.chain = both('hacking', 'burner') ? 1 : 0;
    l.critPierce = both('critical', 'abyssal') ? 2 : 0;
    l.reflectCharge = both('reflect', 'boost') ? REFLECT_BOOST_CHARGE : REFLECT_CHARGE;
}

const RARE_WEIGHT = 0.35;
const CHOICES = 3;

/**
 * The upgrades on offer: up to `count` different ones that are not yet at their maximum, one of
 * them rare after a sector flown under a contract. The offer stands until an upgrade is installed:
 * asking again gives the same cards.
 */
export function draftUpgrades(state: AssaultState, count = CHOICES): Upgrade[] {
    const stream = { rngState: state.draftRng };
    const pool = UPGRADES.filter((u) => owned(state, u.id) < u.max && (u.offered?.(state) ?? true));
    const take = (from: readonly Upgrade[]): Upgrade => {
        const weights = from.map((u) => (u.rare ? RARE_WEIGHT : 1));
        let roll = nextRandom(stream) * weights.reduce((a, b) => a + b, 0);
        let i = 0;
        while (i < from.length - 1 && (roll -= weights[i]) > 0) i++;
        pool.splice(pool.indexOf(from[i]), 1);
        return from[i];
    };
    const out: Upgrade[] = [];
    const rares = pool.filter((u) => u.rare);
    if (state.contract && rares.length > 0) out.push(take(rares));
    while (out.length < count && pool.length > 0) out.push(take([...pool]));
    if (out.length < count) out.push(OVERHAUL);
    return out;
}

/** Installs a drafted upgrade; an unknown or maxed one does nothing. */
export function installUpgrade(state: AssaultState, id: string): boolean {
    const upgrade = upgradeById(id);
    if (!upgrade || (!upgrade.endless && owned(state, id) >= upgrade.max)) return false;
    state.upgrades.push(id);
    upgrade.apply(state);
    applySynergies(state);
    const stream = { rngState: state.draftRng };
    nextRandom(stream);
    state.draftRng = stream.rngState;
    return true;
}
