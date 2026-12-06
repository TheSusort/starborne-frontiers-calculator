/**
 * The Abyssal Major Grand's targeting (#519): front targeting over the enemies not holding
 * Marked, ignoring Taunt, Provoke, Concentrate Fire and Stealth while one is left; with every
 * enemy Marked it is the plain `front` rule, Taunt and the rest steering as they steer `front`.
 * Every board runs with the Major Grand on the player side and on the enemy side.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { parsePattern, parseTarget, type ParsedTarget } from '../../targetingParser';
import { boardInput, NO_KIT, type BoardUnit, type Placement } from '../__testutils__/realKitBoard';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { npcShip } from '../../../constants/bountyBosses';
import type { Ability } from '../../../types/abilities';
import type { Position } from '../../../types/encounters';

beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];

const ABYSSAL = npcShip('major-grand', 135)!;
const ABYSSAL_TARGET = parseTarget(ABYSSAL.activeTarget!);
const PLAIN_FRONT = parseTarget('front');

const grand = (target: ParsedTarget): BoardUnit => ({
    id: 'grand',
    kit: buildShipAbilities(ABYSSAL),
    position: 'M1',
    speed: 300,
    attack: 1000,
    // Marked lands on a 0-security victim whatever the roll.
    hacking: 100_000,
    target,
    pattern: parsePattern(ABYSSAL.activePattern!),
});

const selfBuff = (buffName: string): Ability => ({
    id: `self-${buffName}`,
    type: 'buff',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'buff',
        buffName,
        duration: 3,
        stacks: 1,
        isStackable: false,
        parsedEffects: {},
    },
});

const debuffAbility = (buffName: string): Ability => ({
    id: `hex-${buffName}`,
    type: 'debuff',
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'debuff',
        buffName,
        duration: 10,
        stacks: 1,
        isStackable: false,
        parsedEffects: {},
        application: 'apply',
    },
});

/** An opposing unit; `selfBuffs` are cast on its own turn, ahead of the Major Grand's (speed 350
 *  against 300). */
const foe = (id: string, position: Position, selfBuffs: string[] = []): BoardUnit => ({
    id,
    kit: selfBuffs.length
        ? { slots: [{ slot: 'active', abilities: selfBuffs.map(selfBuff) }] }
        : NO_KIT,
    position,
    speed: selfBuffs.length ? 350 : 1,
});

/** A fast ally of the Major Grand landing `buffName` on one opposing unit before it acts: the
 *  front-most of its row, or the back-most with `aim: 'back'`. */
const applier = (
    id: string,
    position: Position,
    buffName: string,
    aim: 'front' | 'back' = 'front'
): BoardUnit => ({
    id,
    kit: { slots: [{ slot: 'active', abilities: [debuffAbility(buffName)] }] },
    position,
    speed: 400,
    hacking: 100_000,
    target: parseTarget(aim),
});

/** Who the Major Grand struck as a primary target in round 1, and who held Marked by then. */
const round1 = (
    placement: Placement,
    target: ParsedTarget,
    allies: BoardUnit[],
    opponents: BoardUnit[]
) => {
    const caster = grand(target);
    const { input, id } = boardInput(placement, caster, allies, opponents, 1);
    const bus = createEventBus();
    const primary: string[] = [];
    const markedBeforeHit = new Set<string>();
    let firstHit = false;
    bus.on('debuff-applied', (e: Extract<CombatEvent, { type: 'debuff-applied' }>) => {
        if (!firstHit && e.round === 1 && e.buffName === 'Marked') markedBeforeHit.add(e.targetId);
    });
    bus.on('attacked', (e: Extract<CombatEvent, { type: 'attacked' }>) => {
        if (e.attackerId !== id(caster) || e.round !== 1) return;
        firstHit = true;
        if (e.isPrimaryTarget === true) primary.push(e.targetId);
    });
    runCombat({ ...input, bus });
    return { primary, markedBeforeHit, id, ids: (units: BoardUnit[]) => units.map(id) };
};

describe.each(SIDES)('Abyssal Major Grand targeting, on the %s side', (placement) => {
    it('is the front-unmarked rule', () => {
        expect(ABYSSAL_TARGET.selection).toBe('front-unmarked');
    });

    it('passes over a Marked front ship to the next unmarked one', () => {
        const opp = [foe('a', 'M4'), foe('b', 'M3'), foe('c', 'M2')];
        const allies = [applier('marker', 'T1', 'Marked')];
        const run = round1(placement, ABYSSAL_TARGET, allies, opp);
        expect(run.markedBeforeHit).toEqual(new Set([run.id(opp[0])]));
        expect(run.primary).toEqual([run.id(opp[1])]);
        // Control: the plain front rule strikes the Marked front ship.
        const control = round1(placement, PLAIN_FRONT, allies, opp);
        expect(control.primary).toEqual([control.id(opp[0])]);
    });

    it('is not steered onto a Taunting unmarked ship', () => {
        const opp = [foe('a', 'M4'), foe('b', 'M3', ['Taunt'])];
        const run = round1(placement, ABYSSAL_TARGET, [], opp);
        expect(run.primary).toEqual([run.id(opp[0])]);
        const control = round1(placement, PLAIN_FRONT, [], opp);
        expect(control.primary).toEqual([control.id(opp[1])]);
    });

    it('is not steered by a Stealthed unmarked front ship', () => {
        const opp = [foe('a', 'M4', ['Stealth']), foe('b', 'M3')];
        const run = round1(placement, ABYSSAL_TARGET, [], opp);
        expect(run.primary).toEqual([run.id(opp[0])]);
        const control = round1(placement, PLAIN_FRONT, [], opp);
        expect(control.primary).toEqual([control.id(opp[1])]);
    });

    it('is not steered onto a Concentrate Fire unmarked ship', () => {
        const opp = [foe('a', 'M4'), foe('b', 'M3'), foe('c', 'M2')];
        const allies = [applier('focus', 'T1', 'Concentrate Fire', 'back')];
        const run = round1(placement, ABYSSAL_TARGET, allies, opp);
        expect(run.primary).toEqual([run.id(opp[0])]);
        const control = round1(placement, PLAIN_FRONT, allies, opp);
        expect(control.primary).toEqual([control.id(opp[2])]);
    });

    describe('with every enemy Marked', () => {
        const markers = [
            applier('mark-front', 'T1', 'Marked'),
            applier('mark-back', 'B1', 'Marked', 'back'),
        ];

        it('falls back to the plain front rule', () => {
            const opp = [foe('a', 'M4'), foe('b', 'M3')];
            const run = round1(placement, ABYSSAL_TARGET, markers, opp);
            expect(run.markedBeforeHit).toEqual(new Set(run.ids(opp)));
            expect(run.primary).toEqual([run.id(opp[0])]);
        });

        it('lets a Taunt steer it as it steers plain front', () => {
            const opp = [foe('a', 'M4'), foe('b', 'M3', ['Taunt'])];
            const run = round1(placement, ABYSSAL_TARGET, markers, opp);
            expect(run.markedBeforeHit).toEqual(new Set(run.ids(opp)));
            expect(run.primary).toEqual([run.id(opp[1])]);
        });
    });
});
