/**
 * Board position breaks every "highest/most X" selector tie: top row 1-4, then middle, then
 * bottom (`positionTurnRank`). `enemy-highest-attack`, `enemy-highest-speed` and
 * `enemy-most-buffs` all scan in that order, on both sides of the board.
 *
 * Each tie arm lists its tied ships in the REVERSE of board order (first listed at B4, second at
 * T1), so roster order and board order give opposite answers. Each control arm raises the stat on
 * the B4 ship, so the mark must follow the stat instead — the fixture can report both answers.
 */
import { describe, it, expect } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { StatusEngine } from '../statusEngine';
import type { Position } from '../../../types/encounters';

const MARK = 'Probe Mark';

const skills = (abilities: Ability[]): ShipSkills => ({ slots: [{ slot: 'active', abilities }] });

/** A self-buff with no stat effect, so it changes a ship's buff count and nothing else. */
const selfBuff = (buffName: string): Ability => ({
    id: `ab-selfbuff-${buffName}`,
    type: 'buff',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'buff',
        buffName,
        duration: 9,
        stacks: 1,
        isStackable: false,
        parsedEffects: {},
    },
});

/** `application: 'apply'` skips the landing roll, so a missed inflict never explains an empty
 *  store. */
const selectorDebuff = (target: Ability['target']): Ability => ({
    id: `ab-selector-${target}`,
    type: 'debuff',
    target,
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'debuff',
        buffName: MARK,
        duration: 5,
        stacks: 1,
        isStackable: false,
        application: 'apply',
        parsedEffects: {},
    },
});

interface Ship {
    id: string;
    position: Position;
    speed: number;
    attack: number;
    abilities?: Ability[];
}

const BASE: Omit<CombatEngineInput, 'enemyAttackers'> = {
    attack: 1000,
    crit: 0,
    critDamage: 0,
    defensePenetration: 0,
    chargeCount: 0,
    shipSkills: skills([]),
    numRounds: 2,
    selfBuffs: [],
    enemyDebuffs: [],
    hasChargedSkill: false,
    startCharged: false,
    affinityDamageModifier: 0,
    affinityCritCap: 100,
    affinityCritPenalty: 0,
    defence: 0,
    hp: 1_000_000_000,
    speed: 100,
};

const enemyActor = (e: Ship): NonNullable<CombatEngineInput['enemyAttackers']>[number] => ({
    id: e.id,
    position: e.position,
    stats: {
        attack: e.attack,
        crit: 0,
        critDamage: 0,
        speed: e.speed,
        hp: 1_000_000_000,
    },
    chargeCount: 0,
    startCharged: false,
    shipSkills: skills(e.abilities ?? []),
});

/** Marks per victim id, read from the per-victim debuff store the cast lands in. */
function marksByVictim(input: CombatEngineInput, victimIds: string[]): Record<string, boolean> {
    let engine: StatusEngine | undefined;
    runCombat({
        ...input,
        __testTapStatusEngine: (e) => {
            engine = e;
        },
    });
    return Object.fromEntries(
        victimIds.map((id) => [
            id,
            engine!
                .timedAbilityStatuses('enemy', undefined, id)
                .some((s) => s.payload.buffName === MARK),
        ])
    );
}

/** The player focus casts `selector` at an enemy pair listed B4-first, T1-second. */
function playerCasts(selector: Ability['target'], b4: Partial<Ship>, t1: Partial<Ship>) {
    const common = { speed: 150, attack: 10 };
    const enemies: Ship[] = [
        { id: 'e-b4', position: 'B4', ...common, ...b4 },
        { id: 'e-t1', position: 'T1', ...common, ...t1 },
    ];
    return marksByVictim(
        {
            ...BASE,
            shipSkills: skills([selectorDebuff(selector)]),
            enemyAttackers: enemies.map(enemyActor),
        },
        ['e-b4', 'e-t1']
    );
}

describe('board position breaks selector ties (player caster)', () => {
    it('enemy-highest-attack: tied attack goes to the T1 enemy, not the first listed (B4)', () => {
        const marks = playerCasts('enemy-highest-attack', {}, {});
        expect(marks).toEqual({ 'e-b4': false, 'e-t1': true });
    });

    it('enemy-highest-attack control: a higher-attack B4 enemy still wins', () => {
        const marks = playerCasts('enemy-highest-attack', { attack: 500 }, {});
        expect(marks).toEqual({ 'e-b4': true, 'e-t1': false });
    });

    it('enemy-highest-speed: tied speed goes to the T1 enemy, not the first listed (B4)', () => {
        const marks = playerCasts('enemy-highest-speed', {}, {});
        expect(marks).toEqual({ 'e-b4': false, 'e-t1': true });
    });

    it('enemy-highest-speed control: a faster B4 enemy still wins', () => {
        const marks = playerCasts('enemy-highest-speed', { speed: 300 }, {});
        expect(marks).toEqual({ 'e-b4': true, 'e-t1': false });
    });

    it('enemy-most-buffs: tied buff count goes to the T1 enemy, not the first listed (B4)', () => {
        const marks = playerCasts(
            'enemy-most-buffs',
            { abilities: [selfBuff('Boon One')] },
            { abilities: [selfBuff('Boon One')] }
        );
        expect(marks).toEqual({ 'e-b4': false, 'e-t1': true });
    });

    it('enemy-most-buffs control: a more-buffed B4 enemy still wins', () => {
        const marks = playerCasts(
            'enemy-most-buffs',
            { abilities: [selfBuff('Boon One'), selfBuff('Boon Two')] },
            { abilities: [selfBuff('Boon One')] }
        );
        expect(marks).toEqual({ 'e-b4': true, 'e-t1': false });
    });
});

describe('board position breaks selector ties (enemy caster, team symmetry)', () => {
    /** An enemy casts `enemy-highest-attack` at the player side: the focus (listed first, B4)
     *  against one team actor (listed second, T1). */
    function enemyCasts(focusAttack: number, teamAttack: number) {
        return marksByVictim(
            {
                ...BASE,
                attack: focusAttack,
                position: 'B4',
                enemyAttackers: [
                    enemyActor({
                        id: 'e-caster',
                        position: 'M2',
                        speed: 1000,
                        attack: 10,
                        abilities: [selectorDebuff('enemy-highest-attack')],
                    }),
                ],
                teamActors: [
                    {
                        id: 'p-t1',
                        speed: 5,
                        chargeCount: 0,
                        startCharged: false,
                        selfBuffs: [],
                        enemyDebuffs: [],
                        position: 'T1',
                        walk: {
                            shipSkills: { slots: [] },
                            stats: {
                                attack: teamAttack,
                                crit: 0,
                                critDamage: 0,
                                defensePenetration: 0,
                                hacking: 0,
                                defence: 0,
                                hp: 1_000_000_000,
                            },
                            affinityDamageModifier: 0,
                            affinityCritCap: 100,
                            affinityCritPenalty: 0,
                            hasChargedSkill: false,
                        },
                    },
                ],
            },
            ['attacker', 'p-t1']
        );
    }

    it('tied player attack goes to the T1 ship, not the earlier-listed B4 focus', () => {
        expect(enemyCasts(1000, 1000)).toEqual({ attacker: false, 'p-t1': true });
    });

    it('control: a higher-attack B4 focus still draws the mark', () => {
        expect(enemyCasts(2000, 1000)).toEqual({ attacker: true, 'p-t1': false });
    });

    it('control: a higher-attack T1 team actor draws the mark', () => {
        expect(enemyCasts(1000, 2000)).toEqual({ attacker: false, 'p-t1': true });
    });
});
