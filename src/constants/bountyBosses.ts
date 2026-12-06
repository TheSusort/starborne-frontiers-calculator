import type { Position } from '../types/encounters';
import type { AffinityName, Ship } from '../types/ship';
import type { BaseStats } from '../types/stats';
import type { BountyId } from './bounties';
import type { ShipTypeName } from './shipTypes';

/** A boss's skills at one level, for bosses whose kit changes between levels. */
export interface BountyBossKit {
    name: string;
    /** The portrait of a level whose kit renames the boss; looked up by `bountyImageKey`. */
    imageKey?: string;
    activeSkillText: string;
    chargeSkillText: string;
    chargeSkillCharge: number;
    passiveSkillText: string;
}

export interface BountyBoss {
    id: BountyId;
    name: string;
    affinity: AffinityName;
    type: ShipTypeName;
    /** Occupied board cells; the first is the anchor. */
    footprint: readonly Position[];
    /** A level's own footprint; a level without an entry uses `footprint`. */
    footprintByLevel?: Partial<Record<number, readonly Position[]>>;
    activeTarget: string;
    activePattern: string;
    chargedTarget: string;
    chargedPattern: string;
    activeSkillText: string;
    chargeSkillText: string;
    chargeSkillCharge: number;
    passiveSkillText: string;
    /** A level's own kit; a level without an entry uses the boss's fields above. */
    kitByLevel?: Partial<Record<number, BountyBossKit>>;
    statsByLevel: Partial<Record<number, BaseStats>>;
}

export const BOUNTY_BOSSES: readonly BountyBoss[] = [
    {
        id: 'fenri',
        name: 'Fenri Khaliriz',
        affinity: 'antimatter',
        type: 'ATTACKER',
        footprint: ['M1', 'M2'],
        activeTarget: 'front',
        activePattern: 'Pattern-Line-Range-2',
        chargedTarget: 'front',
        chargedPattern: 'Pattern-Line-Range-2',
        activeSkillText:
            'The Boss deals <unit-damage>350% damage</unit-damage> and inflicts <unit-skill>Inferno II</unit-skill> for 3 turns.',
        chargeSkillText:
            "The Boss deals <unit-damage>400% damage</unit-damage> and inflicts <unit-skill>White Phosphorus III</unit-skill> for 3 turns.<br />When the Boss's HP drops below 66%, the damage increases by 50%.<br />When the Boss's HP falls below 33%, <unit-skill>White Phosphorus III</unit-skill> duration increases to 4 turns.",
        chargeSkillCharge: 2,
        passiveSkillText:
            'The Boss is immune to Control debuffs and Charge Loss effects and takes <unit-damage>50% less damage</unit-damage> from DoTs.<br />Every turn, the Boss gains <unit-skill>Pressing Onslaught</unit-skill>.<br />Whenever any enemy unit dies, the Boss <unit-damage>repairs 10%</unit-damage> of its MAX HP and gains <unit-skill>Attack Up II</unit-skill> for 2 turns.<br />Additionally, on kill, the Boss clears <unit-skill>Pressing Onslaught</unit-skill>.',
        kitByLevel: {
            33: {
                name: 'Abyssal Fenri Khaliriz',
                imageKey: 'Abyssal_Fenri_Khaliriz',
                activeSkillText:
                    'The Boss deals <unit-damage>400% damage</unit-damage> and inflicts <unit-skill>White Phosphorus II</unit-skill> for 3 turns.',
                chargeSkillText:
                    "The Boss deals <unit-damage>450% damage</unit-damage>, inflicts <unit-skill>White Phosphorus III</unit-skill> for 3 turns, and summons two torpedoes in the top row.<br />When the Boss's HP drops below 66%, the damage increases by 50%.<br />When the Boss's HP falls below 33%, <unit-skill>White Phosphorus III</unit-skill> duration increases to 4 turns.",
                chargeSkillCharge: 2,
                passiveSkillText:
                    'The Boss is immune to Control debuffs and Charge Loss effects, takes <unit-damage>50% less damage</unit-damage> from damage over time effects and Bombs.<br />Every turn, the Boss gains <unit-skill>Pressing Onslaught</unit-skill>.<br />Whenever any enemy unit dies, the Boss <unit-damage>repairs 12%</unit-damage> of its Max HP and gains <unit-skill>Attack Up II</unit-skill> for 3 turns.<br />When debuffed and having 6 or more debuffs, the Boss <unit-aid>cleanses all but 5</unit-aid> debuffs.<br />At the end of the round, the Boss inflicts <unit-skill>Stasis</unit-skill> for 1 turn on the enemy with the highest Defense.',
            },
        },
        statsByLevel: {
            33: {
                hp: 499108,
                // Stats are read off the in-game stat screen.
                attack: 29298,
                defence: 15949,
                hacking: 286,
                security: 191,
                crit: 24,
                critDamage: 72,
                speed: 130,
                hpRegen: 0,
                shield: 0,
                shieldPenetration: 0,
                defensePenetration: 0,
                damageReduction: 0,
            },
            32: {
                hp: 321459,
                // Stats are read off the in-game stat screen.
                attack: 26390,
                defence: 14674,
                hacking: 257,
                security: 164,
                crit: 24,
                critDamage: 71,
                speed: 130,
                hpRegen: 0,
                shield: 0,
                shieldPenetration: 0,
                defensePenetration: 0,
                damageReduction: 0,
            },
        },
    },
    {
        id: 'maglienza',
        name: 'Mamma Maglienza',
        affinity: 'electric',
        type: 'DEBUFFER',
        footprint: ['T1', 'M2', 'M3', 'B1'],
        footprintByLevel: { 33: ['M2', 'M3'] },
        activeTarget: 'row-most',
        activePattern: 'Pattern-Row',
        chargedTarget: 'row-most',
        chargedPattern: 'Pattern-Row',
        activeSkillText:
            'The Boss targets the row with the most enemies, dealing <unit-damage>120% damage</unit-damage> and inflicting <unit-skill>Inferno II</unit-skill> twice for 12 turns each.',
        chargeSkillText:
            'The Boss deals <unit-damage>155% damage</unit-damage> to all enemies in the row with the most enemies, <unit-aid>purges 3</unit-aid> buffs from each enemy, and inflicts <unit-skill>Reverse Repairs</unit-skill> on them for 3 turns.',
        chargeSkillCharge: 2,
        passiveSkillText:
            'The Boss has infinite Hacking, is immune to Control debuffs and Charge Loss effects, and takes <unit-damage>50% less damage</unit-damage> from DoTs and Detonations. Whenever any ship dies, the Boss gains <unit-skill>Repair Self Over Time I</unit-skill> for 6 turns, and after attacking, gains <unit-skill>Enrage Attack III</unit-skill>.',
        kitByLevel: {
            33: {
                name: 'Abyssal Mamma Maglienza',
                imageKey: 'Abyssal_Mamma_Maglienza',
                activeSkillText:
                    'The Boss targets the row with the most enemies, dealing <unit-damage>120% damage</unit-damage> and inflicting <unit-skill>Inferno II</unit-skill> twice for 12 turns each, then <unit-skill>purges 1 buff</unit-skill> from the enemy.',
                chargeSkillText:
                    'The Boss deals <unit-damage>155% damage</unit-damage> to all enemies in the row with the most enemies, <unit-aid>purges 3</unit-aid> buffs from each enemy, and inflicts <unit-skill>Reverse Repairs</unit-skill> on them for 3 turns.',
                chargeSkillCharge: 2,
                passiveSkillText:
                    'The Boss has infinite Hacking, is immune to Control debuffs and Charge Loss effects, takes <unit-damage>50% less damage</unit-damage> from damage over time effects and Detonations, and has all incoming damage reduced by 30% for each alive ally. Whenever any ship dies, the Boss gains <unit-skill>Repair Self Over Time II</unit-skill> for 6 turns, and after attacking, gains <unit-skill>Enrage Attack V</unit-skill>.',
            },
        },
        statsByLevel: {
            33: {
                hp: 415633,
                // Read off the in-game stat screen. Hacking is shown as 9,339 and is infinite per
                // the passive, which the engine applies from its text.
                attack: 24256,
                defence: 15949,
                hacking: 9339,
                security: 209,
                crit: 28,
                critDamage: 33,
                speed: 121,
                hpRegen: 0,
                shield: 0,
                shieldPenetration: 0,
                defensePenetration: 0,
                damageReduction: 0,
            },
            32: {
                hp: 225450,
                // Attack, defence and crit damage are fitted to measured in-game hits (#519).
                attack: 21958,
                defence: 14675,
                hacking: 270,
                security: 160,
                crit: 22,
                critDamage: 32,
                speed: 121,
                hpRegen: 0,
                shield: 0,
                shieldPenetration: 0,
                defensePenetration: 0,
                damageReduction: 0,
            },
        },
    },
    {
        id: 'colosso',
        name: 'General Colosso',
        affinity: 'thermal',
        type: 'DEFENDER',
        footprint: ['T3', 'M3', 'M4', 'B3'],
        activeTarget: 'marked-or-front',
        activePattern: 'Pattern-Horseshoe-Range-1',
        chargedTarget: 'marked-or-front',
        chargedPattern: 'Pattern-Horseshoe-Range-1',
        activeSkillText:
            "The Boss deals <unit-damage>damage equal to 175%</unit-damage> of the unit's defense to all <unit-skill>Marked</unit-skill> enemies and removes their <unit-skill>Marked</unit-skill> status. If there are no <unit-skill>Marked</unit-skill> enemies present, all allies are granted <unit-skill>Hacking Up II</unit-skill> for 1 turn, and the Boss deals <unit-damage>damage equal to 175%</unit-damage> of the unit's defense. This ability has <unit-damage>50% defense penetration</unit-damage>.",
        chargeSkillText:
            "The Boss deals <unit-damage>damage equal to 200%</unit-damage> of the unit's defense to all <unit-skill>Marked</unit-skill> enemies and removes their <unit-skill>Marked</unit-skill> status. If there are no <unit-skill>Marked</unit-skill> enemies present, all allies are granted <unit-skill>Hacking Up III</unit-skill> for 1 turn, and the Boss deals <unit-damage>damage equal to 200%</unit-damage> of the unit's defense. This ability has <unit-damage>50% defense penetration</unit-damage>.",
        chargeSkillCharge: 2,
        passiveSkillText:
            'The Boss is immune to Control, damage over time effects and Charge Loss effects and has 100% Shield Penetration. Outgoing damage increases by 15% for each dead ally ship. With each ally death, the Boss gains <unit-skill>Defense Up III</unit-skill> and <unit-skill>Taunt</unit-skill> for 2 turns. After attacking, the Boss gains <unit-skill>Enrage Damage III</unit-skill>.',
        kitByLevel: {
            33: {
                name: 'Abyssal General Colosso',
                imageKey: 'Abyssal_General_Colosso',
                activeSkillText:
                    'General Colosso deals <unit-damage>damage equal to 200%</unit-damage> of his defense to all <unit-skill>Marked</unit-skill> enemies and removes the <unit-skill>Marked</unit-skill> status. If no enemies are <unit-skill>Marked</unit-skill>, General Colosso grants all allies <unit-skill>Hacking Up III</unit-skill> for 1 turn and deals <unit-damage>damage equal to 200%</unit-damage> of his defense.',
                chargeSkillText:
                    'General Colosso deals <unit-damage>damage equal to 225%</unit-damage> of his defense to all <unit-skill>Marked</unit-skill> enemies and removes the <unit-skill>Marked</unit-skill> status. Then inflicts <unit-skill>Kill Command</unit-skill> on the enemy with the highest attack. If no enemies are <unit-skill>Marked</unit-skill>, General Colosso grants all allies <unit-skill>Hacking Up III</unit-skill> for 1 turn and deals <unit-damage>damage equal to 225%</unit-damage> of his defense. Then inflicts <unit-skill>Kill Command</unit-skill> on the enemy with the highest attack.',
                chargeSkillCharge: 2,
                passiveSkillText:
                    'General Colosso is immune to Control and Charge Loss effects. General Colosso has <unit-damage>50% defense penetration</unit-damage> and takes <unit-damage>50% less damage</unit-damage> from <unit-skill>Corrosion</unit-skill>.<br />General Colosso increases <unit-damage>outgoing damage by 15%</unit-damage> for each destroyed ally. When an ally is destroyed, General Colosso gains <unit-skill>Defense Up III</unit-skill> and <unit-skill>Taunt</unit-skill> for 2 turns. Every turn General Colosso gains 1 stack of <unit-skill>Enrage Damage V</unit-skill>. At the end of the round, if General Colosso used his charged skill, all dead allies are restored.',
            },
        },
        statsByLevel: {
            33: {
                hp: 529831,
                // Stats are read off the in-game stat screen. His damage scales with defence, so attack never reaches a hit.
                attack: 10016,
                defence: 34075,
                hacking: 255,
                security: 230,
                crit: 21,
                critDamage: 13,
                speed: 94,
                hpRegen: 0,
                shield: 0,
                shieldPenetration: 0,
                // Hardcoded Systems: "has 50% defense penetration". The unit-subject passive mints no
                // modifier (refit-stat rule), so the stat is the only source.
                defensePenetration: 50,
                damageReduction: 0,
            },
            32: {
                hp: 251155,
                // Stats are read off the in-game stat screen. His damage scales with defence, so attack never reaches a hit.
                attack: 8378,
                defence: 25137,
                hacking: 234,
                security: 219,
                crit: 20,
                critDamage: 13,
                speed: 93,
                hpRegen: 0,
                shield: 0,
                // Assimilated Armor: "has 100% Shield Penetration".
                shieldPenetration: 100,
                defensePenetration: 0,
                damageReduction: 0,
            },
        },
    },
    {
        id: 'eelun',
        name: 'Eelun Naphula',
        affinity: 'chemical',
        type: 'SUPPORTER',
        footprint: ['T1', 'M1', 'M2', 'B1'],
        activeTarget: 'all',
        activePattern: 'Pattern-All',
        chargedTarget: 'all',
        chargedPattern: 'Pattern-All',
        activeSkillText:
            'The Boss grants all allies a <unit-damage>shield equal to 10.5%</unit-damage> of its max HP and inflicts <unit-skill>Acidic Decay III</unit-skill> on all enemies for 3 turns.',
        chargeSkillText:
            'The Boss grants a <unit-damage>Shield equal to 10%</unit-damage> of its Max HP to all allies and gives one extra end of round action to all other allies. Additionally, it inflicts <unit-skill>Acidic Decay III</unit-skill> on all enemies for 3 turns.',
        chargeSkillCharge: 3,
        passiveSkillText:
            'When an ally dies, the next Active also applies a second <unit-skill>Acidic Decay III</unit-skill> for 1 turn, all allies <unit-aid>add 1 charge</unit-aid> to their Charged Skill. At the start of each round, the Boss <unit-damage>repairs 12% of its Max HP</unit-damage> for each other living ally. At the end of each turn, the Boss gains <unit-skill>Enrage Hacking III</unit-skill>. The Boss is immune to Control debuffs and Charge Loss effects.',
        kitByLevel: {
            33: {
                name: 'Abyssal Eelun Naphula',
                imageKey: 'Abyssal_Eelun_Naphula',
                activeSkillText:
                    'The Boss grants all allies a <unit-damage>Shield equal to 11%</unit-damage> of its Max HP and inflicts <unit-skill>Acidic Decay III</unit-skill> on all enemies for 2 turns.',
                chargeSkillText:
                    'The Boss revives Beleth, grants a <unit-damage>Shield equal to 11%</unit-damage> of its Max HP to all allies, and gives <unit-skill>one extra end of round action</unit-skill> to all other allies. Additionally, it inflicts <unit-skill>Acidic Decay III</unit-skill> on all enemies for 3 turns.',
                chargeSkillCharge: 3,
                passiveSkillText:
                    'When an ally dies, the next Active also inflicts <unit-skill>Acidic Decay III</unit-skill> for 1 turn, all allies <unit-aid>add 1 charge</unit-aid> to their Charged Skill.<br />At the end of each turn, The Boss gains <unit-skill>Enrage Hacking III</unit-skill>.<br />The Boss is immune to Control debuffs and Charge Loss effects.',
            },
        },
        statsByLevel: {
            33: {
                hp: 428966,
                // Read off the in-game stat screen.
                attack: 9535,
                defence: 18530,
                hacking: 301,
                security: 244,
                crit: 7,
                critDamage: 13,
                speed: 140,
                hpRegen: 0,
                shield: 0,
                shieldPenetration: 0,
                defensePenetration: 0,
                damageReduction: 0,
            },
            32: {
                hp: 219155,
                // Stats are read off the in-game stat screen. She deals no damage.
                attack: 7975,
                defence: 17007,
                hacking: 277,
                security: 223,
                crit: 6,
                critDamage: 13,
                speed: 130,
                hpRegen: 0,
                shield: 0,
                shieldPenetration: 0,
                defensePenetration: 0,
                damageReduction: 0,
            },
        },
    },
];

/** A non-boss unit an encounter places beside its boss: one hex, fixed level. */
export interface BountyAdd {
    id: string;
    name: string;
    affinity: AffinityName;
    type: ShipTypeName;
    /** The unit's portrait: a Cloudinary public id of full-size art, scaled on delivery like a
     *  bounty boss's (`bountyPortraitUrl`). */
    imageKey: string;
    level: number;
    activeTarget: string;
    activePattern: string;
    chargedTarget: string;
    chargedPattern: string;
    activeSkillText: string;
    chargeSkillText: string;
    chargeSkillCharge: number;
    passiveSkillText: string;
    stats: BaseStats;
}

export const BOUNTY_ADDS: readonly BountyAdd[] = [
    {
        id: 'torpedo',
        name: 'Torpedo',
        affinity: 'antimatter',
        type: 'ATTACKER',
        imageKey: 'Torpedo',
        level: 135,
        activeTarget: '',
        activePattern: '',
        chargedTarget: '',
        chargedPattern: '',
        activeSkillText: '',
        chargeSkillText: '',
        chargeSkillCharge: 0,
        passiveSkillText:
            'This Unit is immune to damage, debuffs, and purge.<br />At the start of combat, it gains <unit-skill>Stealth</unit-skill> for 10 turns.<br />At the end of a round, if this Unit is the first in the row, it destroys itself to deal <unit-damage>150% damage</unit-damage> that cannot critically hit, bypasses enemy Defense, and ignores all targeting changing effects.<br />This Unit deals 100% more direct damage to Defenders.',
        stats: {
            hp: 38163,
            // Stats are read off the in-game stat screen. It takes no damage, so defence never reaches a hit.
            attack: 29082,
            defence: 4505,
            hacking: 213,
            security: 76,
            crit: 22,
            critDamage: 72,
            speed: 93,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'capo',
        name: 'Capo',
        affinity: 'electric',
        type: 'DEFENDER',
        imageKey: 'Capo',
        level: 124,
        activeTarget: 'row-least',
        activePattern: 'Pattern-Row',
        chargedTarget: 'row-least',
        chargedPattern: 'Pattern-Row',
        activeSkillText:
            'This Unit deals <unit-damage>damage equal to 100%</unit-damage> of its Defense to all enemies in the row with the least enemies and <unit-skill>removes 2 charges</unit-skill> from the enemy.',
        chargeSkillText:
            'This Unit deals <unit-damage>damage equal to 120%</unit-damage> of its Defense to all enemies in the row with the least enemies and inflicts <unit-skill>Disable</unit-skill> on them for 1 turn.',
        chargeSkillCharge: 2,
        passiveSkillText:
            'This Unit inflicts <unit-skill>Stasis</unit-skill> for 2 turns when killed by direct Damage.',
        stats: {
            hp: 60170,
            // Its damage scales with defence, so attack never reaches a hit.
            attack: 10000,
            defence: 10943,
            hacking: 270,
            security: 160,
            crit: 22,
            critDamage: 71,
            speed: 83,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'capo',
        name: 'Abyssal Capo',
        affinity: 'electric',
        type: 'DEFENDER',
        imageKey: 'Abyssal_Capo',
        level: 135,
        activeTarget: 'row-least',
        activePattern: 'Pattern-Row',
        chargedTarget: 'row-least',
        chargedPattern: 'Pattern-Row',
        activeSkillText:
            'This Unit deals <unit-damage>damage equal to 110%</unit-damage> of its Defense to all enemies in the row with the least enemies and <unit-skill>removes 2 charges</unit-skill> from the enemy.',
        chargeSkillText:
            'This Unit deals <unit-damage>damage equal to 130%</unit-damage> of its Defense to all enemies in the row with the least enemies and inflicts <unit-skill>Disable</unit-skill> on them for 2 turns.',
        chargeSkillCharge: 2,
        passiveSkillText:
            'This Unit inflicts <unit-skill>Disable</unit-skill> for 2 turns when killed by direct Damage.',
        stats: {
            hp: 105793,
            // Its damage scales with defence, so attack never reaches a hit.
            attack: 8508,
            defence: 14896,
            hacking: 213,
            security: 147,
            crit: 10,
            critDamage: 4,
            speed: 87,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'major-grand',
        name: 'Major Grand',
        affinity: 'thermal',
        type: 'DEBUFFER',
        imageKey: 'Major_Grand',
        level: 124,
        activeTarget: 'front',
        activePattern: 'Pattern-Line-Range-1',
        chargedTarget: 'front',
        chargedPattern: 'Pattern-Line-Range-1',
        activeSkillText:
            'This Unit grants <unit-skill>Hacking Up III</unit-skill> for 1 turn and deals <unit-damage>60% damage</unit-damage>, ignoring the <unit-skill>Marked</unit-skill> effect, then inflicts <unit-skill>Marked</unit-skill> for 10 turns if it has less than 2 debuffs. If it has 2 or more debuffs, this Unit <unit-aid>cleanses 2 debuffs</unit-aid> and grants <unit-skill>Security Up II</unit-skill> for 2 turns.',
        chargeSkillText: '',
        chargeSkillCharge: 0,
        passiveSkillText:
            'Upon dying, this Unit <unit-aid>cleanses 3 debuffs</unit-aid> from all allies.',
        stats: {
            hp: 42052,
            // Stats are read off the in-game stat screen.
            attack: 10472,
            defence: 9086,
            hacking: 233,
            security: 80,
            crit: 10,
            critDamage: 32,
            speed: 106,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'major-grand',
        name: 'Abyssal Major Grand',
        affinity: 'thermal',
        type: 'DEBUFFER',
        imageKey: 'Abyssal_Major_Grand',
        level: 135,
        activeTarget: 'front-unmarked',
        activePattern: 'Pattern-Line-Range-1',
        chargedTarget: 'front-unmarked',
        chargedPattern: 'Pattern-Line-Range-1',
        activeSkillText:
            'Major Grand gains <unit-skill>Hacking Up III</unit-skill> for 1 turn, deals <unit-damage>80% damage</unit-damage>, and inflicts <unit-skill>Marked</unit-skill> for 10 turns, ignoring <unit-skill>Marked</unit-skill> enemies and all targeting changing effects. If Major Grand has 2 or more debuffs he instead <unit-aid>cleanses 2 debuffs</unit-aid> and gains <unit-skill>Security Up II</unit-skill> for 2 turns.',
        chargeSkillText: '',
        chargeSkillCharge: 0,
        passiveSkillText:
            "When Major Grand is destroyed he <unit-aid>cleanses 3 debuffs</unit-aid> from all allies except General Colosso and then grants General Colosso a <unit-damage>shield equal to 10%</unit-damage> of General Colosso's max HP. At the end of each round, Major Grand deals <unit-damage>160% damage</unit-damage> to any enemies with <unit-skill>Kill Command</unit-skill>.",
        stats: {
            hp: 72219,
            // Stats are read off the in-game stat screen.
            attack: 14607,
            defence: 11149,
            hacking: 266,
            security: 88,
            crit: 0,
            critDamage: 0,
            speed: 111,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'sitri',
        name: 'Sitri',
        affinity: 'chemical',
        type: 'ATTACKER',
        imageKey: 'Sitri',
        level: 124,
        activeTarget: 'front-skip-defenders',
        activePattern: 'Pattern-Cone-Range-1',
        chargedTarget: 'front-skip-defenders',
        chargedPattern: 'Pattern-Cone-Range-1',
        activeSkillText:
            'This attack ignores Defenders, deals <unit-damage>140% damage</unit-damage>, and inflicts <unit-skill>Corrosion II</unit-skill> for 2 turns.',
        chargeSkillText:
            'This attack ignores Defenders, deals <unit-damage>200% damage</unit-damage>, and inflicts <unit-skill>Corrosion II</unit-skill> for 2 turns.',
        chargeSkillCharge: 3,
        passiveSkillText: '',
        stats: {
            hp: 31920,
            // Stats are read off the in-game stat screen.
            attack: 16669,
            defence: 7102,
            hacking: 193,
            security: 70,
            crit: 17,
            critDamage: 54,
            speed: 109,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'beleth',
        name: 'Beleth',
        affinity: 'chemical',
        type: 'SUPPORTER',
        imageKey: 'Beleth',
        level: 124,
        activeTarget: 'all-allies',
        activePattern: 'Pattern-Support-All',
        chargedTarget: 'all-allies',
        chargedPattern: 'Pattern-Support-All',
        activeSkillText:
            'This Unit grants <unit-skill>Defense Up II</unit-skill> and <unit-skill>Attack Up II</unit-skill> to all allies for 1 turn.',
        chargeSkillText:
            'This Unit grants all allies <unit-skill>Defense Up III</unit-skill> and <unit-skill>Attack Up III</unit-skill> for 2 turns and <unit-aid>adds 2 charges</unit-aid> to its Charged Skill.',
        chargeSkillCharge: 2,
        passiveSkillText: '',
        stats: {
            hp: 63032,
            // Stats are read off the in-game stat screen. She deals no damage.
            attack: 4968,
            defence: 10891,
            hacking: 208,
            security: 124,
            crit: 9,
            critDamage: 21,
            speed: 119,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'corson',
        name: 'Corson',
        affinity: 'chemical',
        type: 'DEFENDER',
        imageKey: 'Corson',
        level: 124,
        activeTarget: 'front-skip-defenders',
        activePattern: 'Pattern-Cone-Range-1',
        chargedTarget: 'front-skip-defenders',
        chargedPattern: 'Pattern-Cone-Range-1',
        activeSkillText:
            "This attack ignores Defenders, deals <unit-damage>damage equal to 120%</unit-damage> of this Unit's defense, and inflicts <unit-skill>Corrosion II</unit-skill> for 2 turns.",
        chargeSkillText:
            'This Unit gains <unit-skill>Taunt</unit-skill> for 2 turns, and this attack ignores Defenders, deals <unit-damage>damage equal to 120%</unit-damage> of its defense, and inflicts <unit-skill>Corrosion II</unit-skill> for 2 turns.',
        chargeSkillCharge: 2,
        passiveSkillText: '',
        stats: {
            hp: 73940,
            // Stats are read off the in-game stat screen. His damage scales with defence, so attack never reaches a hit.
            attack: 7720,
            defence: 15263,
            hacking: 193,
            security: 139,
            crit: 1,
            critDamage: 21,
            speed: 83,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'sitri',
        name: 'Abyssal Sitri',
        affinity: 'chemical',
        type: 'ATTACKER',
        imageKey: 'Abyssal_Sitri',
        level: 135,
        activeTarget: 'front-skip-defenders',
        activePattern: 'Pattern-Cone-Range-1',
        chargedTarget: 'front-skip-defenders',
        chargedPattern: 'Pattern-Cone-Range-1',
        activeSkillText:
            'This attack ignores Defenders, deals <unit-damage>140% damage</unit-damage>, and inflicts <unit-skill>Corrosion II</unit-skill> for 2 turns.',
        chargeSkillText:
            'This attack ignores Defenders, deals <unit-damage>200% damage</unit-damage>, and inflicts <unit-skill>Corrosion II</unit-skill> for 2 turns.',
        chargeSkillCharge: 3,
        passiveSkillText: '',
        stats: {
            hp: 46857,
            // Read off the in-game stat screen.
            attack: 17112,
            defence: 8492,
            hacking: 250,
            security: 88,
            crit: 17,
            critDamage: 55,
            speed: 130,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'beleth',
        name: 'Abyssal Beleth',
        affinity: 'chemical',
        type: 'SUPPORTER',
        imageKey: 'Abyssal_Beleth',
        level: 135,
        activeTarget: 'all-allies',
        activePattern: 'Pattern-Support-All',
        chargedTarget: 'all-allies',
        chargedPattern: 'Pattern-Support-All',
        activeSkillText:
            'This Unit <unit-aid>cleanses 2 debuffs</unit-aid> from all allies, grants all allies <unit-skill>Defense Up II</unit-skill> and <unit-skill>Attack Up II</unit-skill> for 1 turn and then repairs all allies for <unit-damage>repairs 20%</unit-damage> of its Max HP',
        chargeSkillText:
            'This Unit <unit-aid>adds 2 charges</unit-aid> to all allies, grants all allies <unit-skill>Defense Up III</unit-skill> and <unit-skill>Attack Up III</unit-skill> for 2 turns and then repairs all allies for <unit-damage>repairs 30%</unit-damage> of its Max HP',
        chargeSkillCharge: 2,
        passiveSkillText: '',
        stats: {
            hp: 66664,
            // Read off the in-game stat screen.
            attack: 5939,
            defence: 13021,
            hacking: 241,
            security: 169,
            crit: 9,
            critDamage: 22,
            speed: 135,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
    {
        id: 'corson',
        name: 'Abyssal Corson',
        affinity: 'chemical',
        type: 'DEFENDER',
        imageKey: 'Abyssal_Corson',
        level: 135,
        activeTarget: 'front-skip-defenders',
        activePattern: 'Pattern-Cone-Range-1',
        chargedTarget: 'front-skip-defenders',
        chargedPattern: 'Pattern-Cone-Range-1',
        activeSkillText:
            "This attack ignores Defenders and all targeting changing effects, deals <unit-damage>damage equal to 130%</unit-damage> of this Unit's Defense, and inflicts <unit-skill>Corrosion II</unit-skill> for 3 turns.",
        chargeSkillText:
            'This Unit gains <unit-skill>Taunt</unit-skill> for 2 turns and deals <unit-damage>damage equal to 130%</unit-damage> of its Defense, ignoring Defenders and all targeting changing effects, then inflicts <unit-skill>Corrosion III</unit-skill> for 3 turns.',
        chargeSkillCharge: 2,
        passiveSkillText:
            'At the start of combat, this Unit applies <unit-skill>Provoke</unit-skill> to all enemies for 1 turn.<br />While this unit is alive, all other allies take <unit-damage>40% less damage</unit-damage>.',
        stats: {
            hp: 151386,
            // Read off the in-game stat screen.
            attack: 9230,
            defence: 15734,
            hacking: 250,
            security: 184,
            crit: 1,
            critDamage: 22,
            speed: 116,
            hpRegen: 0,
            shield: 0,
            shieldPenetration: 0,
            defensePenetration: 0,
            damageReduction: 0,
        },
    },
];

export interface BountyEncounter {
    bountyId: BountyId;
    level: number;
    /** Each add stands on one cell; an add is the `(addId, level)` entry of `BOUNTY_ADDS`. */
    adds: readonly { addId: string; level: number; position: Position }[];
}

export const BOUNTY_ENCOUNTERS: readonly BountyEncounter[] = [
    { bountyId: 'fenri', level: 32, adds: [] },
    {
        bountyId: 'fenri',
        level: 33,
        adds: [
            { addId: 'torpedo', level: 135, position: 'T2' },
            { addId: 'torpedo', level: 135, position: 'T4' },
        ],
    },
    {
        bountyId: 'maglienza',
        level: 32,
        adds: [
            { addId: 'capo', level: 124, position: 'T2' },
            { addId: 'capo', level: 124, position: 'M4' },
            { addId: 'capo', level: 124, position: 'B2' },
        ],
    },
    {
        bountyId: 'maglienza',
        level: 33,
        adds: [
            { addId: 'capo', level: 135, position: 'T2' },
            { addId: 'capo', level: 135, position: 'M4' },
            { addId: 'capo', level: 135, position: 'B2' },
        ],
    },
    {
        bountyId: 'colosso',
        level: 32,
        adds: [
            { addId: 'major-grand', level: 124, position: 'T1' },
            { addId: 'major-grand', level: 124, position: 'M2' },
            { addId: 'major-grand', level: 124, position: 'B1' },
        ],
    },
    {
        bountyId: 'colosso',
        level: 33,
        adds: [
            { addId: 'major-grand', level: 135, position: 'T1' },
            { addId: 'major-grand', level: 135, position: 'M1' },
            { addId: 'major-grand', level: 135, position: 'M2' },
            { addId: 'major-grand', level: 135, position: 'B1' },
        ],
    },
    {
        bountyId: 'eelun',
        level: 32,
        adds: [
            { addId: 'sitri', level: 124, position: 'T3' },
            { addId: 'beleth', level: 124, position: 'M3' },
            { addId: 'corson', level: 124, position: 'M4' },
            { addId: 'sitri', level: 124, position: 'B3' },
        ],
    },
    {
        bountyId: 'eelun',
        level: 33,
        adds: [
            { addId: 'sitri', level: 135, position: 'T4' },
            { addId: 'beleth', level: 135, position: 'M3' },
            { addId: 'corson', level: 135, position: 'M4' },
            { addId: 'sitri', level: 135, position: 'B4' },
        ],
    },
];

const BOSS_ID_PREFIX = 'boss:';
const NPC_ID_PREFIX = 'npc:';

/** True for the id of a bounty boss; adds and owned ships are not bosses. */
export const isBossShipId = (shipId: string): boolean => parseBossShipId(shipId) !== null;

/** The add entry for `id` at `level`; the same id can exist at several levels. */
export const bountyAdd = (id: string, level: number): BountyAdd | undefined =>
    BOUNTY_ADDS.find((candidate) => candidate.id === id && candidate.level === level);

export const npcShipId = (id: string, level: number): string => `${NPC_ID_PREFIX}${id}:${level}`;

/** `null` for any id that is not an npc id of a known add with an integer level. */
export function parseNpcShipId(shipId: string): { id: string; level: number } | null {
    if (!shipId.startsWith(NPC_ID_PREFIX)) return null;
    const [id, levelText, ...extra] = shipId.slice(NPC_ID_PREFIX.length).split(':');
    if (extra.length > 0 || !/^\d+$/.test(levelText ?? '')) return null;
    const add = BOUNTY_ADDS.find((candidate) => candidate.id === id);
    return add ? { id: add.id, level: Number(levelText) } : null;
}

/** `null` when the add does not exist at that level. */
export function npcShip(id: string, level: number): Ship | null {
    const add = bountyAdd(id, level);
    if (!add) return null;
    return {
        id: npcShipId(id, level),
        name: add.name,
        rarity: 'legendary',
        faction: '',
        type: add.type,
        affinity: add.affinity,
        baseStats: { ...add.stats },
        equipment: {},
        implants: {},
        refits: [],
        level: 60,
        activeSkillText: add.activeSkillText,
        chargeSkillText: add.chargeSkillText,
        chargeSkillCharge: add.chargeSkillCharge,
        firstPassiveSkillText: add.passiveSkillText,
        activeTarget: add.activeTarget,
        activePattern: add.activePattern,
        chargedTarget: add.chargedTarget,
        chargedPattern: add.chargedPattern,
    };
}

export const bossShipId = (id: BountyId, level: number): string =>
    `${BOSS_ID_PREFIX}${id}:${level}`;

/** `null` for any id that is not a boss id of a known bounty with an integer level. */
export function parseBossShipId(shipId: string): { id: BountyId; level: number } | null {
    if (!shipId.startsWith(BOSS_ID_PREFIX)) return null;
    const [id, levelText, ...extra] = shipId.slice(BOSS_ID_PREFIX.length).split(':');
    if (extra.length > 0 || !/^\d+$/.test(levelText ?? '')) return null;
    const boss = BOUNTY_BOSSES.find((candidate) => candidate.id === id);
    return boss ? { id: boss.id, level: Number(levelText) } : null;
}

/** `null` when the boss has no stats at that level. */
export function bossShip(id: BountyId, level: number): Ship | null {
    const boss = BOUNTY_BOSSES.find((candidate) => candidate.id === id);
    const stats = boss?.statsByLevel[level];
    if (!boss || !stats) return null;
    const kit: BountyBossKit = boss.kitByLevel?.[level] ?? {
        name: boss.name,
        activeSkillText: boss.activeSkillText,
        chargeSkillText: boss.chargeSkillText,
        chargeSkillCharge: boss.chargeSkillCharge,
        passiveSkillText: boss.passiveSkillText,
    };
    return {
        id: bossShipId(id, level),
        name: kit.name,
        rarity: 'legendary',
        faction: '',
        type: boss.type,
        affinity: boss.affinity,
        baseStats: { ...stats },
        equipment: {},
        implants: {},
        refits: [],
        level: 60,
        activeSkillText: kit.activeSkillText,
        chargeSkillText: kit.chargeSkillText,
        chargeSkillCharge: kit.chargeSkillCharge,
        firstPassiveSkillText: kit.passiveSkillText,
        activeTarget: boss.activeTarget,
        activePattern: boss.activePattern,
        chargedTarget: boss.chargedTarget,
        chargedPattern: boss.chargedPattern,
    };
}

/** The cells a boss ship occupies; `undefined` for any ship whose id is not a boss id. */
export function bossFootprint(ship: Ship): readonly Position[] | undefined {
    return bossFootprintOfId(ship.id);
}

/** The cells a boss occupies, by ship id; `undefined` for any id that is not a boss id. */
export function bossFootprintOfId(shipId: string): readonly Position[] | undefined {
    const parsed = parseBossShipId(shipId);
    if (!parsed) return undefined;
    const boss = BOUNTY_BOSSES.find((candidate) => candidate.id === parsed.id);
    return boss?.footprintByLevel?.[parsed.level] ?? boss?.footprint;
}

/** Every cell a boss can be anchored on across its levels. */
export const bossAnchors = (boss: BountyBoss): Position[] => [
    ...new Set(
        [boss.footprint, ...Object.values(boss.footprintByLevel ?? {})].flatMap((cells) =>
            cells ? [cells[0]] : []
        )
    ),
];
