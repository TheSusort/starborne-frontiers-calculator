/**
 * Kill Command and the Abyssal Major Grands' end-of-round strike (#519), on the real parsed kits:
 *   - Colosso's charged skill inflicts Kill Command once per cast, in either branch, on the living
 *     enemy with the highest current attack, through a normal landing roll;
 *   - at the end of the round every living Major Grand hits each Kill Command holder for 160% of
 *     its attack, then Kill Command is removed;
 *   - nothing but that end-of-round step removes it.
 * Every board runs with Colosso's side on the player side and on the enemy side.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { parsePattern, parseTarget } from '../../targetingParser';
import {
    boardInput,
    hitKit,
    NO_KIT,
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { bossShip, npcShip } from '../../../constants/bountyBosses';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { Position } from '../../../types/encounters';

beforeEach(() => setupKeyedRng(519));

/** A seed whose Kill Command roll at the Hacking Up III grant's 60% landing chance lands. */
const LANDING_SEED = 3;
const SIDES: Placement[] = ['player', 'enemy'];
/** 160% of a Major Grand's 1000 attack against a 0-defence holder. */
const MAJOR_HIT = 1600;

const colosso = (position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id: 'colosso',
    kit: buildShipAbilities(bossShip('colosso', 33)!),
    position,
    speed: 300,
    defence: 10_000,
    hacking: 100_000,
    chargeCount: 2,
    startCharged: true,
    target: parseTarget('marked-or-front'),
    pattern: parsePattern('Pattern-Horseshoe-Range-1'),
    ...extra,
});

/** A Major Grand that does nothing but its real passive: the end-of-round strike. */
const major = (id: string, position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => {
    const passive = buildShipAbilities(npcShip('major-grand', 135)!).slots.find(
        (s) => s.slot === 'passive'
    )!;
    return {
        id,
        kit: { slots: [{ slot: 'active', abilities: [] }, passive] },
        position,
        speed: 200,
        attack: 1000,
        ...extra,
    };
};

const dummy = (id: string, position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id,
    kit: NO_KIT,
    position,
    speed: 1,
    ...extra,
});

const markAbility = (): Ability => ({
    id: 'mark',
    type: 'debuff',
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'debuff',
        buffName: 'Marked',
        duration: 10,
        stacks: 1,
        isStackable: false,
        parsedEffects: {},
        application: 'apply',
    },
});

const attackUp = (): Ability => ({
    id: 'atk-up',
    type: 'buff',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'buff',
        buffName: 'Attack Up III',
        duration: 5,
        stacks: 1,
        isStackable: false,
        parsedEffects: { attack: 100 },
    },
});

const cleanseSelf = (): Ability => ({
    id: 'cleanse-self',
    type: 'cleanse',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: { type: 'cleanse', count: 5 },
});

const kitOf = (...abilities: Ability[]): ShipSkills => ({
    slots: [{ slot: 'active', abilities }],
});

interface Trace {
    /** Kill Command landings by victim id, per round. */
    landed: { victim: string; round: number }[];
    resisted: { victim: string; round: number }[];
    /** Hits by a Major Grand's id, with whether they came after `round-ended`. */
    strikes: { attacker: string; victim: string; round: number; taken: number }[];
    /** Whether a unit's debuffs held Kill Command at each round tail. */
    tail: Map<number, Set<string>>;
    expired: { actorId: string; round: number }[];
    destroyed: string[];
}

const run = (
    placement: Placement,
    carrier: BoardUnit,
    allies: BoardUnit[],
    opponents: BoardUnit[],
    rounds: number
) => {
    const { input, id } = boardInput(placement, carrier, allies, opponents, rounds);
    const bus = createEventBus();
    const trace: Trace = {
        landed: [],
        resisted: [],
        strikes: [],
        tail: new Map(),
        expired: [],
        destroyed: [],
    };
    const ended = new Set<number>();
    bus.on('round-ended', (e: Extract<CombatEvent, { type: 'round-ended' }>) => {
        ended.add(e.round);
    });
    bus.on('debuff-applied', (e: Extract<CombatEvent, { type: 'debuff-applied' }>) => {
        if (e.buffName === 'Kill Command')
            trace.landed.push({ victim: e.targetId, round: e.round });
    });
    bus.on('debuff-resisted', (e: Extract<CombatEvent, { type: 'debuff-resisted' }>) => {
        if (e.buffName === 'Kill Command')
            trace.resisted.push({ victim: e.targetId, round: e.round });
    });
    bus.on('buff-expired', (e: Extract<CombatEvent, { type: 'buff-expired' }>) => {
        if (e.buffName === 'Kill Command')
            trace.expired.push({ actorId: e.actorId, round: e.round });
    });
    bus.on('ship-destroyed', (e: Extract<CombatEvent, { type: 'ship-destroyed' }>) => {
        trace.destroyed.push(e.actorId);
    });
    bus.on('attacked', (e: Extract<CombatEvent, { type: 'attacked' }>) => {
        if (ended.has(e.round))
            trace.strikes.push({
                attacker: e.attackerId,
                victim: e.targetId,
                round: e.round,
                taken: Math.round(e.takenDamage ?? 0),
            });
    });
    bus.on('status-snapshot', (e: Extract<CombatEvent, { type: 'status-snapshot' }>) => {
        if (!e.debuffNames.includes('Kill Command')) return;
        const holders = trace.tail.get(e.round) ?? new Set<string>();
        holders.add(e.actorId);
        trace.tail.set(e.round, holders);
    });
    runCombat({ ...input, bus });
    return { trace, id };
};

describe.each(SIDES)('Kill Command target, Colosso on the %s side', (placement) => {
    it('lands once on the highest attack, in the no-Marked branch', () => {
        const low = dummy('low', 'M3', { attack: 100 });
        const top = dummy('top', 'M2', { attack: 500 });
        const mid = dummy('mid', 'T3', { attack: 300 });
        const { trace, id } = run(placement, colosso('M1'), [], [low, top, mid], 1);
        expect(trace.landed).toEqual([{ victim: id(top), round: 1 }]);
    });

    it('lands once, not twice, in the Marked branch', () => {
        const low = dummy('low', 'M3', { attack: 100 });
        const top = dummy('top', 'B3', { attack: 500 });
        const markerUnit: BoardUnit = {
            id: 'marker',
            kit: kitOf(markAbility()),
            position: 'T1',
            speed: 400,
            hacking: 100_000,
        };
        const { trace, id } = run(placement, colosso('M1'), [markerUnit], [low, top], 1);
        expect(trace.landed).toHaveLength(1);
        expect(trace.landed[0].victim).toBe(id(top));
    });

    it('reads current attack: a buffed enemy outranks a higher base attack', () => {
        const buffed = dummy('buffed', 'M3', {
            attack: 300,
            speed: 400,
            kit: kitOf(attackUp()),
        });
        const stronger = dummy('stronger', 'M2', { attack: 500 });
        const { trace, id } = run(placement, colosso('M1'), [], [buffed, stronger], 1);
        expect(trace.landed).toEqual([{ victim: id(buffed), round: 1 }]);
    });

    it('is resistible: a resisted landing leaves no Kill Command and no end-of-round hit', () => {
        const top = dummy('top', 'M2', { attack: 500, security: 1e9 });
        const { trace, id } = run(
            placement,
            colosso('M1', { hacking: 0 }),
            [major('maj', 'T1')],
            [top],
            1
        );
        expect(trace.landed).toEqual([]);
        expect(trace.resisted.map((r) => r.victim)).toEqual([id(top)]);
        expect(trace.strikes.filter((s) => s.attacker === 'maj')).toEqual([]);
    });
});

describe.each(SIDES)(
    'Kill Command lands after the Hacking Up III grant, Colosso on the %s side',
    (placement) => {
        const hackingUp = () => {
            const grant = colosso('M1')
                .kit.slots.find((s) => s.slot === 'charged')!
                .abilities.find(
                    (a) => a.config.type === 'buff' && a.config.buffName === 'Hacking Up III'
                )!;
            return grant.config.type === 'buff' ? (grant.config.parsedEffects.hacking ?? 0) : 0;
        };

        it('no-Marked branch: the landing roll reads hacking including Hacking Up III', () => {
            const bonus = hackingUp();
            expect(bonus).toBeGreaterThan(0);
            // Base hacking equals the target's security: it lands only on the grant's bonus.
            setupKeyedRng(LANDING_SEED);
            const top = dummy('top', 'M2', { attack: 500, security: 40 });
            const { trace, id } = run(placement, colosso('M1', { hacking: 40 }), [], [top], 1);
            expect(trace.resisted).toEqual([]);
            expect(trace.landed).toEqual([{ victim: id(top), round: 1 }]);
        });

        it('validity: without the grant the same board resists', () => {
            setupKeyedRng(LANDING_SEED);
            const top = dummy('top', 'M2', { attack: 500, security: 40 });
            const noGrant = colosso('M1', { hacking: 40 });
            noGrant.kit = {
                slots: noGrant.kit.slots.map((sl) => ({
                    ...sl,
                    abilities: sl.abilities.filter(
                        (a) => !(a.config.type === 'buff' && a.config.buffName === 'Hacking Up III')
                    ),
                })),
            };
            const { trace } = run(placement, noGrant, [], [top], 1);
            expect(trace.landed).toEqual([]);
            expect(trace.resisted).toHaveLength(1);
        });

        it('Marked branch: no grant, hits then Kill Command', () => {
            const top = dummy('top', 'M2', { attack: 500 });
            const markerUnit: BoardUnit = {
                id: 'marker',
                kit: kitOf(markAbility()),
                position: 'T1',
                speed: 400,
                hacking: 100_000,
            };
            const { trace, id } = run(placement, colosso('M1'), [markerUnit], [top], 1);
            expect(trace.landed).toEqual([{ victim: id(top), round: 1 }]);
        });
    }
);

describe.each(SIDES)(
    'Major Grand end-of-round strike, Colosso side on the %s side',
    (placement) => {
        const board = () => ({
            top: dummy('top', 'M2', { attack: 500 }),
            other: dummy('other', 'M3', { attack: 100 }),
        });

        it('four living Majors each hit the holder once for 160%, after the turns', () => {
            const { top, other } = board();
            const majors = ['m1', 'm2', 'm3', 'm4'].map((n, i) =>
                major(n, (['T1', 'M1', 'M2', 'B1'] as Position[])[i])
            );
            const { trace, id } = run(placement, colosso('B3'), majors, [top, other], 1);
            const strikes = trace.strikes.filter((s) => majors.some((m) => m.id === s.attacker));
            expect(strikes).toHaveLength(4);
            for (const s of strikes) {
                expect(s.victim).toBe(id(top));
                expect(s.taken).toBe(MAJOR_HIT);
            }
            expect(new Set(strikes.map((s) => s.attacker)).size).toBe(4);
        });

        it('a dead Major does not strike', () => {
            const { top, other } = board();
            const doomed = major('doomed', 'T1', { hp: 1 });
            const alive = major('alive', 'M4');
            const killer = dummy('killer', 'T3', {
                attack: 10,
                speed: 400,
                kit: hitKit(100_000),
            });
            const { trace } = run(
                placement,
                colosso('B3'),
                [doomed, alive],
                [killer, top, other],
                1
            );
            expect(trace.destroyed).toEqual(['doomed']);
            const strikers = trace.strikes.map((s) => s.attacker);
            expect(strikers).toContain('alive');
            expect(strikers).not.toContain('doomed');
        });

        it('validity: without a Kill Command nobody is struck', () => {
            const { top, other } = board();
            const noCharge = colosso('B3', { startCharged: false, chargeCount: 9 });
            const { trace } = run(placement, noCharge, [major('maj', 'T1')], [top, other], 1);
            expect(trace.landed).toEqual([]);
            expect(trace.strikes.filter((s) => s.attacker === 'maj')).toEqual([]);
        });

        it('Kill Command is there for the strike and gone at the round tail and next round', () => {
            const { top, other } = board();
            const { trace, id } = run(
                placement,
                colosso('B3'),
                [major('maj', 'T1')],
                [top, other],
                2
            );
            expect(trace.strikes.filter((s) => s.round === 1 && s.attacker === 'maj')).toHaveLength(
                1
            );
            expect(trace.landed).toEqual([{ victim: id(top), round: 1 }]);
            expect(trace.expired).toEqual([{ actorId: id(top), round: 1 }]);
            expect(trace.tail.get(1)?.has(id(top)) ?? false).toBe(false);
            expect(trace.tail.get(2)?.has(id(top)) ?? false).toBe(false);
            expect(trace.strikes.filter((s) => s.round === 2 && s.attacker === 'maj')).toEqual([]);
        });

        it('a cleanse cannot take it off the holder before the strike', () => {
            const { other } = board();
            const holder = dummy('top', 'M2', { attack: 500, kit: kitOf(cleanseSelf()), speed: 1 });
            const { trace, id } = run(
                placement,
                colosso('B3'),
                [major('maj', 'T1')],
                [holder, other],
                1
            );
            const strikes = trace.strikes.filter((s) => s.attacker === 'maj');
            expect(strikes.map((s) => s.victim)).toEqual([id(holder)]);
        });
    }
);
