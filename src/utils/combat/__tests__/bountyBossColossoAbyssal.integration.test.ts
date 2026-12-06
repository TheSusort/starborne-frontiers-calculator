/**
 * Abyssal General Colosso (Lv33) and the Abyssal Major Grand (Lv135) on their real parsed kits
 * (#519), covering what the Lv33 texts word differently from Lv32:
 *   - Colosso: 200% of his defence on each Marked enemy, then their Marked is removed and no Hacking
 *     Up; with no Marked enemy, Hacking Up III to all allies, then one front hit with the five
 *     surrounding hexes at 50%;
 *   - his 50% defence penetration is the stat, never a second modifier on top;
 *   - the Major Grand: "If it has 2 or more debuffs it instead ..." makes the whole 2+ turn a
 *     cleanse and Security Up II, and the normal cast exclusive with it.
 * Every board runs with the unit on the player side and on the enemy side.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import { parsePattern, parseTarget } from '../../targetingParser';
import { boardInput, NO_KIT, type BoardUnit, type Placement } from '../__testutils__/realKitBoard';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { bossShip, npcShip } from '../../../constants/bountyBosses';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { Position } from '../../../types/encounters';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];
const COLOSSO_DEFENCE = 10_000;
/** 200% of his defence against a 0-defence victim. */
const FULL = 20_000;

/** His real kit minus the Enrage Damage V grant, so every number below is his unstacked first
 *  cast; the grant's timing is pinned where Enrage is tested. */
const colossoKit = (): ShipSkills => {
    const kit = buildShipAbilities(bossShip('colosso', 33)!);
    return {
        ...kit,
        slots: kit.slots.map((slot) => ({
            ...slot,
            abilities: slot.abilities.filter(
                (a) => !(a.config.type === 'buff' && a.config.buffName === 'Enrage Damage V')
            ),
        })),
    };
};
const grandKit = () => buildShipAbilities(npcShip('major-grand', 135)!);

const colosso = (position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id: 'colosso',
    kit: colossoKit(),
    position,
    speed: 300,
    defence: COLOSSO_DEFENCE,
    chargeCount: 2,
    target: parseTarget('marked-or-front'),
    pattern: parsePattern('Pattern-Horseshoe-Range-1'),
    ...extra,
});

const grand = (position: Position): BoardUnit => ({
    id: 'grand',
    kit: grandKit(),
    position,
    speed: 300,
    attack: 1000,
    hacking: 100_000,
    target: parseTarget('front'),
    pattern: parsePattern('Pattern-Line-Range-1'),
});

const dummy = (id: string, position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id,
    kit: NO_KIT,
    position,
    speed: 1,
    ...extra,
});

const debuffAbility = (buffName: string, application = 'apply', duration = 3): Ability =>
    ({
        id: `hex-${buffName}`,
        type: 'debuff',
        target: 'enemy',
        trigger: 'on-cast',
        conditions: [],
        config: {
            type: 'debuff',
            buffName,
            duration,
            stacks: 1,
            isStackable: false,
            parsedEffects: {},
            application,
        },
    }) as Ability;

/** A fast ally of Colosso's that Marks the front-most opposing ship of its row. */
const marker = (id: string, position: Position): BoardUnit => ({
    id,
    kit: { slots: [{ slot: 'active', abilities: [debuffAbility('Marked', 'apply', 10)] }] },
    position,
    speed: 400,
    hacking: 100_000,
});

const hexer = (id: string, position: Position, count: number): BoardUnit => ({
    id,
    kit: {
        slots: [
            {
                slot: 'active',
                abilities: ['Attack Down I', 'Defense Down I', 'Crit Rate Down I']
                    .slice(0, count)
                    .map((name) => debuffAbility(name)),
            },
        ],
    },
    position,
    speed: 400,
    hacking: 100_000,
});

interface Round1 {
    hits: Map<string, { taken: number; primary: boolean[] }>;
    granted: Map<string, string[]>;
    debuffs: Map<string, string[]>;
    cleansed: number;
}

const runRound1 = (input: CombatEngineInput, casterId: string): Round1 => {
    const bus = createEventBus();
    const out: Round1 = { hits: new Map(), granted: new Map(), debuffs: new Map(), cleansed: 0 };
    bus.on('attacked', (e: Extract<CombatEvent, { type: 'attacked' }>) => {
        if (e.attackerId !== casterId || e.round !== 1) return;
        const prior = out.hits.get(e.targetId) ?? { taken: 0, primary: [] };
        prior.taken += e.takenDamage ?? 0;
        prior.primary.push(e.isPrimaryTarget === true);
        out.hits.set(e.targetId, prior);
    });
    bus.on('buff-applied', (e: Extract<CombatEvent, { type: 'buff-applied' }>) => {
        if (e.round !== 1 || e.granterId !== casterId) return;
        out.granted.set(e.actorId, [...(out.granted.get(e.actorId) ?? []), e.buffName]);
    });
    bus.on('cleanse-performed', (e: Extract<CombatEvent, { type: 'cleanse-performed' }>) => {
        if (e.casterId === casterId && e.round === 1) out.cleansed += e.count;
    });
    bus.on('status-snapshot', (e: Extract<CombatEvent, { type: 'status-snapshot' }>) => {
        if (e.round === 1) out.debuffs.set(e.actorId, e.debuffNames);
    });
    runCombat({ ...input, bus });
    for (const h of out.hits.values()) h.taken = Math.round(h.taken);
    return out;
};

describe.each(SIDES)('Abyssal Colosso with Marked enemies, on the %s side', (placement) => {
    const opponents = () => [
        dummy('t4', 'T4'),
        dummy('m3', 'M3'),
        dummy('m2', 'M2'),
        dummy('b3', 'B3'),
    ];
    const allies = () => [marker('mark-t', 'T1'), marker('mark-b', 'B1')];

    it('hits each Marked enemy once at 200% as a primary target and removes their Marked, no Hacking Up', () => {
        const opp = opponents();
        const caster = colosso('M1');
        const { input, id } = boardInput(placement, caster, allies(), opp, 1);
        const r = runRound1(input, id(caster));
        const marked = [id(opp[0]), id(opp[3])];
        expect([...r.hits.keys()].sort()).toEqual([...marked].sort());
        for (const victim of marked) {
            expect(r.hits.get(victim)).toEqual({ taken: FULL, primary: [true] });
            expect(r.debuffs.get(victim)).not.toContain('Marked');
        }
        expect([...r.granted.values()].flat()).not.toContain('Hacking Up III');
    });

    it('validity: without Colosso the Marks stand', () => {
        const opp = opponents();
        const caster = { ...colosso('M1'), kit: NO_KIT };
        const { input, id } = boardInput(placement, caster, allies(), opp, 1);
        const r = runRound1(input, id(caster));
        expect(r.debuffs.get(id(opp[0]))).toContain('Marked');
    });
});

describe.each(SIDES)('Abyssal Colosso with no Marked enemy, on the %s side', (placement) => {
    const opponents = () => [
        dummy('m3', 'M3'),
        dummy('m2', 'M2'),
        dummy('t3', 'T3'),
        dummy('t2', 'T2'),
        dummy('b3', 'B3'),
        dummy('b2', 'B2'),
        dummy('t1', 'T1'),
    ];

    it('grants Hacking Up III to every ally, himself included, then hits front at 200% and the five hexes at 50%', () => {
        const opp = opponents();
        const caster = colosso('M1');
        const friend = dummy('ally', 'T2');
        const { input, id } = boardInput(placement, caster, [friend], opp, 1);
        const r = runRound1(input, id(caster));
        expect(r.granted).toEqual(
            new Map([
                [id(caster), ['Hacking Up III']],
                [id(friend), ['Hacking Up III']],
            ])
        );
        expect(r.hits.get(id(opp[0]))).toEqual({ taken: FULL, primary: [true] });
        for (const covered of opp.slice(1, 6))
            expect(r.hits.get(id(covered))).toEqual({ taken: FULL / 2, primary: [false] });
        expect(r.hits.has(id(opp[6]))).toBe(false);
    });
});

describe('Abyssal Colosso defence penetration', () => {
    /** His first hit on a lone victim of `defence`, with his own penetration stat set to `pen`. */
    const hitOn = (defence: number, pen: number): number => {
        const victim = dummy('victim', 'M3', { defence });
        const caster = colosso('M1');
        const { input, id } = boardInput('player', caster, [], [victim], 1);
        const r = runRound1({ ...input, defensePenetration: pen }, id(caster));
        return r.hits.get(id(victim))!.taken;
    };
    const statPen = bossShip('colosso', 33)!.baseStats.defensePenetration ?? 0;

    it('reads half the victim defence: the stat is the only source', () => {
        expect(statPen).toBe(50);
        expect(hitOn(7000, statPen)).toBe(hitOn(3500, 0));
    });

    it('validity: the stat does change the hit', () => {
        expect(hitOn(7000, statPen)).not.toBe(hitOn(7000, 0));
    });
});

describe.each(SIDES)('Abyssal Major Grand, on the %s side', (placement) => {
    it.each([0, 1])(
        'with %i own debuffs: Hacking Up III, an 80% hit on target and hex behind, Marked on both',
        (own) => {
            const front = own > 0 ? hexer('m3', 'M3', own) : dummy('m3', 'M3');
            const opp = [front, dummy('m2', 'M2'), dummy('t3', 'T3')];
            const caster = grand('M1');
            const { input, id } = boardInput(placement, caster, [], opp, 1);
            const r = runRound1(input, id(caster));
            expect(r.granted.get(id(caster))).toEqual(['Hacking Up III']);
            expect([...r.hits.keys()].sort()).toEqual([id(opp[0]), id(opp[1])].sort());
            expect(r.debuffs.get(id(opp[0]))).toContain('Marked');
            expect(r.debuffs.get(id(opp[1]))).toContain('Marked');
            expect(r.debuffs.get(id(opp[2]))).not.toContain('Marked');
            expect(r.cleansed).toBe(0);
        }
    );

    it.each([2, 3])(
        'with %i own debuffs the whole turn is a cleanse of 2 and Security Up II',
        (own) => {
            const opp = [hexer('m3', 'M3', own), dummy('m2', 'M2')];
            const caster = grand('M1');
            const { input, id } = boardInput(placement, caster, [], opp, 1);
            const r = runRound1(input, id(caster));
            expect(r.cleansed).toBe(2);
            expect(r.debuffs.get(id(caster))).toHaveLength(own - 2);
            expect(r.granted.get(id(caster))).toEqual(['Security Up II']);
            expect(r.granted.size).toBe(1);
            expect(r.hits.size).toBe(0);
            for (const o of opp) expect(r.debuffs.get(id(o)) ?? []).not.toContain('Marked');
        }
    );
});
