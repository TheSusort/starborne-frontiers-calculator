/**
 * A ship's passive crit-power and defence-penetration modifiers apply to its counters and to its
 * gear and implant damage procs (owner ruling 2026-12-06), each gated live at the hit:
 *   - Lodolite's "10% more critical damage to defenders" (the real parsed modifier) raises a
 *     critical counter or proc on a Defender, and not on any other role;
 *   - Thresh's "7.5% defense penetration for each buff it has, up to 45%" (the real parsed
 *     modifier) counts the buffs it holds when the counter lands;
 *   - the same modifiers from a gear set or implant (`source: 'equipment'`) apply too, as does
 *     Menace's crit-gated amplification (owner ruling 2026-12-07).
 * Each arm differs from its control ONLY in the one reading the gate asks about.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { calculateDamageReduction } from '../../autogear/statResolution';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import {
    boardInput,
    hitKit,
    realKit,
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import type { Ability, ShipSkills } from '../../../types/abilities';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(11));

/** The one passive modifier of `ship` on `channel`, as the parser builds it. */
const passiveModifier = (ship: string, channel: string): Ability => {
    const passive = realKit(ship).slots.find((s) => s.slot === 'passive');
    const found = passive?.abilities.filter(
        (a) => a.config.type === 'modifier' && a.config.channel === channel
    );
    if (found?.length !== 1) throw new Error(`${ship}: expected one ${channel} modifier`);
    return found[0];
};

const counter: Ability = {
    id: 'rcp-counter',
    type: 'counter',
    target: 'enemy',
    trigger: 'on-attacked',
    conditions: [],
    config: { type: 'counter', multiplier: 100 },
};

/** "When debuffing an enemy, deal 100% damage", always firing: a gear proc's shape. */
const debuffProc: Ability = {
    id: 'rcp-proc',
    type: 'damage',
    target: 'enemy',
    trigger: 'on-debuff-inflicted',
    conditions: [],
    config: { type: 'damage', multiplier: 100 },
};

const marker: Ability = {
    id: 'rcp-marker',
    type: 'debuff',
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'debuff',
        buffName: 'Inert Marker',
        parsedEffects: {},
        stacks: 1,
        isStackable: false,
        duration: 2,
        application: 'apply',
    },
};

const selfBuff = (buffName: string): Ability => ({
    id: `rcp-${buffName}`,
    type: 'buff',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'buff',
        buffName,
        parsedEffects: {},
        stacks: 1,
        isStackable: false,
        duration: 5,
    },
});

/** The holder's reactive hits on the opponent, in a one-round fight unless `rounds` says
 *  otherwise. The holder acts first. */
const reactiveHits = (
    placement: Placement,
    holderKit: ShipSkills,
    holderStats: Partial<BoardUnit>,
    opponent: Partial<BoardUnit>,
    rounds = 1
): Extract<CombatEvent, { type: 'reactive-damage-performed' }>[] => {
    const holder: BoardUnit = {
        id: 'holder',
        kit: holderKit,
        position: 'M4',
        speed: 200,
        attack: 10_000,
        hp: 1e9,
        ...holderStats,
    };
    const foe: BoardUnit = {
        id: 'foe',
        kit: hitKit(1),
        position: 'M4',
        speed: 100,
        attack: 1,
        hp: 1e9,
        ...opponent,
    };
    const { input, id } = boardInput(placement, holder, [], [foe], rounds);
    const bus = createEventBus();
    const hits: Extract<CombatEvent, { type: 'reactive-damage-performed' }>[] = [];
    bus.on('reactive-damage-performed', (e) => {
        if (e.sourceId === id(holder) && e.targetId === id(foe)) hits.push(e);
    });
    runCombat({ ...input, bus });
    return hits;
};

const kit = (active: Ability[], passive: Ability[]): ShipSkills => ({
    slots: [
        { slot: 'active', abilities: active },
        { slot: 'passive', abilities: passive },
    ],
});

describe.each(['player', 'enemy'] as const)(
    'passive crit and penetration on reactive hits (%s)',
    (placement) => {
        const lodolite = passiveModifier('Lodolite', 'critDamage');
        const crits = { crit: 100, critDamage: 100 };

        it('Lodolite’s crit power reaches a critical counter on a Defender only', () => {
            const amount = (role: BoardUnit['role']) => {
                const hits = reactiveHits(placement, kit([], [lodolite, counter]), crits, { role });
                expect(hits).toHaveLength(1);
                expect(hits[0].didCrit).toBe(true);
                return hits[0].amount;
            };
            // A crit deals 1 + crit power: 2.0x at 100%, 2.1x with the +10.
            expect(amount('DEFENDER') / amount('SUPPORTER')).toBeCloseTo(2.1 / 2.0, 10);
        });

        it('Lodolite’s crit power reaches a critical gear proc on a Defender only', () => {
            const amount = (role: BoardUnit['role']) => {
                const hits = reactiveHits(placement, kit([marker], [lodolite, debuffProc]), crits, {
                    role,
                });
                expect(hits).toHaveLength(1);
                expect(hits[0].didCrit).toBe(true);
                return hits[0].amount;
            };
            expect(amount('DEFENDER') / amount('SUPPORTER')).toBeCloseTo(2.1 / 2.0, 10);
        });

        it('a debuff-count gate counts the DoT stacks the owner carries', () => {
            // "+10% crit power while this Unit has no debuffs": the opponent's round-1 Corrosion is
            // still on the holder when its round-2 hit wakes the counter, so the gate is shut.
            const noDebuffs: Ability = {
                id: 'rcp-no-debuffs',
                type: 'modifier',
                target: 'self',
                trigger: 'on-cast',
                conditions: [
                    {
                        subject: 'self-debuff',
                        derivable: true,
                        countComparator: 'eq',
                        countThreshold: 0,
                    },
                ],
                config: {
                    type: 'modifier',
                    channel: 'critDamage',
                    value: 10,
                    isMultiplicative: true,
                },
            };
            const corrosion: Ability = {
                id: 'rcp-corrosion',
                type: 'dot',
                target: 'enemy',
                trigger: 'on-cast',
                conditions: [],
                config: {
                    type: 'dot',
                    dotType: 'corrosion',
                    tier: 3,
                    stacks: 1,
                    duration: 2,
                    application: 'apply',
                },
            };
            const amount = (opening: Ability[]) => {
                const hits = reactiveHits(
                    placement,
                    kit([], [noDebuffs, counter]),
                    crits,
                    { kit: kit([...opening, ...hitKit(1).slots[0].abilities], []), hacking: 1e6 },
                    2
                );
                expect(hits).toHaveLength(2);
                expect(hits[1].didCrit).toBe(true);
                return hits[1].amount;
            };
            expect(amount([corrosion]) / amount([])).toBeCloseTo(2.0 / 2.1, 10);
        });

        it('Thresh’s penetration counts the buffs he holds when the counter lands', () => {
            const thresh = passiveModifier('Thresh', 'defensePenetration');
            const DEF = 3500;
            const amount = (buffs: Ability[]) => {
                const hits = reactiveHits(
                    placement,
                    kit(buffs, [thresh, counter]),
                    {},
                    {
                        defence: DEF,
                    }
                );
                expect(hits).toHaveLength(1);
                return hits[0].amount;
            };
            const taken = (pen: number) =>
                1 - calculateDamageReduction(DEF * (1 - pen / 100)) / 100;
            // Two buffs: 15% penetration.
            expect(amount([selfBuff('Buff A'), selfBuff('Buff B')]) / amount([])).toBeCloseTo(
                taken(15) / taken(0),
                10
            );
        });

        it('a crit-power modifier from equipment reaches a critical counter', () => {
            const gearLodolite: Ability = {
                ...lodolite,
                id: 'rcp-gear-lodolite',
                source: 'equipment',
            };
            const amount = (passive: Ability[]) => {
                const hits = reactiveHits(placement, kit([], [...passive, counter]), crits, {
                    role: 'DEFENDER',
                });
                expect(hits).toHaveLength(1);
                expect(hits[0].didCrit).toBe(true);
                return hits[0].amount;
            };
            expect(amount([gearLodolite]) / amount([])).toBeCloseTo(2.1 / 2.0, 10);
        });

        describe('Menace amplifies a critical counter and gear proc', () => {
            /** Menace with its proc chance at 100%, so every eligible hit is amplified. */
            const menace: Ability = {
                id: 'rcp-menace',
                type: 'outgoing-amplification',
                target: 'self',
                trigger: 'on-cast',
                conditions: [],
                source: 'equipment',
                config: {
                    type: 'outgoing-amplification',
                    condition: 'amplify-on-crit',
                    ampPct: 45,
                    procChance: 1,
                },
            };
            const amount = (
                active: Ability[],
                reaction: Ability,
                withMenace: boolean,
                crit: number
            ) => {
                const passive = withMenace ? [menace, reaction] : [reaction];
                const hits = reactiveHits(
                    placement,
                    kit(active, passive),
                    { crit, critDamage: 100 },
                    {}
                );
                expect(hits).toHaveLength(1);
                expect(hits[0].didCrit).toBe(crit > 0);
                return hits[0].amount;
            };
            it.each([
                ['counter', [] as Ability[], counter],
                ['gear proc', [marker], debuffProc],
            ])('%s: +45% on a crit, nothing on a non-crit', (_label, active, reaction) => {
                expect(
                    amount(active, reaction, true, 100) / amount(active, reaction, false, 100)
                ).toBeCloseTo(1.45, 10);
                expect(
                    amount(active, reaction, true, 0) / amount(active, reaction, false, 0)
                ).toBeCloseTo(1, 10);
            });
        });
    }
);
