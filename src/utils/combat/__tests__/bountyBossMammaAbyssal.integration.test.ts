/**
 * Abyssal Mamma Maglienza (Lv 33) and the Abyssal Capo (Lv 135) on their real built kits (#519):
 * Purging Blaze's trailing purge resolves after the damage and both Infernos on every ship in
 * the row, and Arc-Retribution Nexus disables the killer of a direct-damage death only.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { bossShip, npcShip } from '../../../constants/bountyBosses';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import {
    boardInput,
    hitKit,
    NO_KIT,
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import { parsePattern, parseTarget } from '../../targetingParser';
import type { ShipSkills } from '../../../types/abilities';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];

type Ev<T extends CombatEvent['type']> = Extract<CombatEvent, { type: T }>;

const runEvents = (input: Parameters<typeof runCombat>[0]): CombatEvent[] => {
    const bus = createEventBus();
    const events: CombatEvent[] = [];
    const capture = (e: CombatEvent) => events.push(e);
    for (const type of [
        'debuff-applied',
        'dot-applied',
        'purge-performed',
        'ship-destroyed',
        'skill-fired',
        'attacked',
    ] as const) {
        bus.on(type, capture);
    }
    runCombat({ ...input, bus });
    return events;
};

const ofType = <T extends CombatEvent['type']>(events: CombatEvent[], type: T): Ev<T>[] =>
    events.filter((e): e is Ev<T> => e.type === type);

const buffer = (id: string, position: BoardUnit['position']): BoardUnit => ({
    id,
    position,
    speed: 500,
    security: 0,
    hp: 1e12,
    kit: {
        slots: [
            {
                slot: 'active',
                abilities: [
                    {
                        id: `self-up-${id}`,
                        type: 'buff',
                        target: 'self',
                        trigger: 'on-cast',
                        conditions: [],
                        config: {
                            type: 'buff',
                            buffName: 'Attack Up I',
                            duration: 5,
                            stacks: 1,
                            isStackable: false,
                            parsedEffects: {},
                        },
                    },
                ],
            },
        ],
    },
});

describe.each(SIDES)('Purging Blaze, Mamma on the %s side', (placement) => {
    const activeOnly = (): ShipSkills => {
        const kit = buildShipAbilities(bossShip('maglienza', 33)!);
        return { ...kit, slots: kit.slots.filter((s) => s.slot === 'active') };
    };

    it('purges 1 buff from every ship in the row, after the damage and both Infernos', () => {
        const mamma: BoardUnit = {
            id: 'mamma',
            kit: activeOnly(),
            position: 'M1',
            speed: 300,
            attack: 1000,
            hacking: 10_000,
            target: parseTarget('row-most'),
            pattern: parsePattern('Pattern-Row'),
        };
        const victims = [buffer('v1', 'M1'), buffer('v2', 'M2')];
        const { input, id } = boardInput(placement, mamma, [], victims, 1);
        const events = runEvents(input);
        const mammaId = id(mamma);
        for (const victim of victims) {
            const victimId = id(victim);
            const indexOf = (pred: (e: CombatEvent) => boolean) => events.findIndex(pred);
            const hit = indexOf(
                (e) => e.type === 'attacked' && e.attackerId === mammaId && e.targetId === victimId
            );
            const infernos = events
                .map((e, i) =>
                    e.type === 'dot-applied' && e.sourceId === mammaId && e.targetId === victimId
                        ? i
                        : -1
                )
                .filter((i) => i >= 0);
            const purge = indexOf(
                (e) => e.type === 'purge-performed' && e.targetId === victimId && e.count > 0
            );
            expect(hit).toBeGreaterThanOrEqual(0);
            expect(infernos.length).toBeGreaterThanOrEqual(1);
            expect(purge).toBeGreaterThan(hit);
            expect(purge).toBeGreaterThan(Math.max(...infernos));
        }
    });
});

describe.each(SIDES)('Arc-Retribution Nexus, Abyssal Capo on the %s side', (placement) => {
    const capoKit = (): ShipSkills => buildShipAbilities(npcShip('capo', 135)!);
    const capo = (): BoardUnit => ({
        id: 'capo',
        kit: capoKit(),
        position: 'M1',
        speed: 1,
        hp: 100,
        hacking: 10_000,
        chargeCount: 2,
    });
    const anchor = (): BoardUnit => ({
        id: 'anchor',
        kit: NO_KIT,
        position: 'M2',
        speed: 1,
        hp: 1e12,
    });
    const killerAt = (kit: ShipSkills): BoardUnit => ({
        id: 'killer',
        kit,
        position: 'M1',
        speed: 300,
        attack: 1_000_000,
        security: 0,
        target: parseTarget('row-most'),
        pattern: parsePattern('Pattern-Row'),
    });

    it('a direct kill disables the killer', () => {
        const c = capo();
        const killer = killerAt(hitKit(100));
        const { input, id } = boardInput(placement, c, [anchor()], [killer], 4);
        const events = runEvents(input);
        const disables = ofType(events, 'debuff-applied').filter(
            (e) => e.targetId === id(killer) && e.buffName === 'Disable'
        );
        expect(disables).toHaveLength(1);
        expect(ofType(events, 'debuff-applied').filter((e) => e.buffName === 'Stasis')).toEqual([]);
    });

    it('a bomb death disables nobody', () => {
        const c = capo();
        const bomber = killerAt({
            slots: [
                {
                    slot: 'active',
                    abilities: [
                        {
                            id: 'probe-bomb',
                            type: 'dot',
                            target: 'enemy',
                            trigger: 'on-cast',
                            conditions: [],
                            config: {
                                type: 'dot',
                                dotType: 'bomb',
                                tier: 100,
                                stacks: 1,
                                duration: 1,
                            },
                        },
                    ],
                },
            ],
        });
        bomber.hacking = 10_000;
        const { input, id } = boardInput(placement, c, [anchor()], [bomber], 4);
        const events = runEvents(input);
        const death = ofType(events, 'ship-destroyed').find((e) => e.actorId === id(c));
        expect(death).toMatchObject({ byDetonation: true });
        expect(ofType(events, 'debuff-applied').filter((e) => e.buffName === 'Disable')).toEqual(
            []
        );
    });
});
