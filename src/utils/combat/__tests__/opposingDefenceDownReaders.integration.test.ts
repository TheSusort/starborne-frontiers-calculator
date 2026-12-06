/**
 * Owner ruling: Defense Down lowers a unit's defence STAT, so anything computed from that unit's
 * defence drops with it, whichever side applied the debuff. These readers take the holder's
 * defence as a value outside its own turn fold (`liveOwnDefenceOf`, `applierDefenceOf`):
 *
 *  - Terran Guard's "N% of the applying unit's Defense" snapshot (Makoli's charged);
 *  - Fenri's end-of-round Stasis on "the enemy with the highest Defense";
 *  - the per-turn `stats-snapshot` log row;
 *  - a reactive repair "equal to N% of its defense" before the owner's first turn;
 *  - a Protection protector's mitigation of its chunk.
 *
 * Every case runs with the debuffed unit on the player side and on the enemy side, and pairs a
 * Defense Down III (-45%) run with an inert-marker run of the same board.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { bossShip } from '../../../constants/bountyBosses';
import { calculateDamageReduction } from '../../autogear/statResolution';
import { payloadToSelectedBuff } from '../buffTotals';
import type { StatusEngine } from '../statusEngine';
import {
    boardInput,
    hitKit,
    NO_KIT,
    realKit,
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { ParsedBuffEffects } from '../../../types/calculator';
import { parseTarget } from '../../targetingParser';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(11));

const SIDES: Placement[] = ['player', 'enemy'];

let idc = 0;
const debuff = (
    buffName: string,
    parsedEffects: ParsedBuffEffects,
    target: Ability['target'] = 'enemy',
    duration = 20
): Ability => ({
    id: `odr${++idc}`,
    type: 'debuff',
    target,
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'debuff',
        buffName,
        parsedEffects,
        stacks: 1,
        isStackable: false,
        duration,
        application: 'apply',
    },
});

/** The holder's OWN Defense Down II (-30), held from the start: the same family as the
 *  opponent's III, so the III shadows it (highest tier wins) rather than adding to it. */
const OWN_DOWN_II: Ability = {
    id: 'odr-own-defense-down-ii',
    type: 'buff',
    target: 'self',
    trigger: 'pre-combat',
    conditions: [],
    config: {
        type: 'buff',
        buffName: 'Defense Down II',
        duration: 20,
        stacks: 1,
        isStackable: false,
        parsedEffects: { defense: -30 },
    },
};

type Marker = (target?: Ability['target']) => Ability;
const DOWN: Marker = (target) => debuff('Defense Down III', { defense: -45 }, target);
const INERT: Marker = (target) => debuff('Inert Marker', {}, target);

/** A unit whose only cast lands `clause`, fast enough to act first. */
const debuffer = (clause: Ability, over: Partial<BoardUnit> = {}): BoardUnit => ({
    id: 'debuffer',
    kit: { slots: [{ slot: 'active', abilities: [clause] }] },
    position: 'M4',
    speed: 300,
    hacking: 1e6,
    hp: 1e9,
    ...over,
});

// ---------------------------------------------------------------------------------------------
// Terran Guard snapshot (Makoli's charged: 120% defence repair + Terran Guard II in one cast)
// ---------------------------------------------------------------------------------------------

const MAKOLI_DEFENCE = 5000;
const MAKOLI_HP = 100_000;

interface MakoliCast {
    repair: number;
    terranGuardFlat: number;
}

const makoliCharged = (
    placement: Placement,
    marker: Marker,
    passive: Ability[] = []
): MakoliCast => {
    const makoli: BoardUnit = {
        id: 'makoli',
        kit: {
            slots: [
                ...realKit('Makoli').slots.filter((s) => s.slot !== 'passive'),
                { slot: 'passive', abilities: passive },
            ],
        },
        position: 'M4',
        speed: 100,
        defence: MAKOLI_DEFENCE,
        hp: MAKOLI_HP,
        chargeCount: 2,
        startCharged: true,
    };
    const { input, id } = boardInput(placement, makoli, [], [debuffer(marker())], 1);
    const bus = createEventBus();
    let engine: StatusEngine | undefined;
    const out: MakoliCast = { repair: 0, terranGuardFlat: NaN };
    bus.on('heal-performed', (e) => {
        if (e.casterId === id(makoli)) out.repair += e.amount;
    });
    bus.on('round-ended', () => {
        const tg = engine
            ?.timedAbilityStatuses('self', id(makoli))
            .map((s) => payloadToSelectedBuff(s.payload))
            .find((b) => b.buffName === 'Terran Guard II');
        out.terranGuardFlat = tg?.parsedEffects.defenceFlat ?? NaN;
    });
    runCombat({
        ...input,
        bus,
        __testTapStatusEngine: (e) => {
            engine = e;
        },
    });
    return out;
};

describe.each(SIDES)('Terran Guard snapshot, Makoli on the %s side', (placement) => {
    // Observed engine behaviour, not this test's subject: the repair also reads the Defense Up II
    // (+30%) and Terran Guard II that the same cast grants, so it reads base x (1 + 30% + p) +
    // Terran Guard, and Terran Guard reads base x (1 + 30% + p). What is pinned is that both
    // carry the same p: 0, or -45 under the opponent's Defense Down III.
    const expected = (p: number): MakoliCast => {
        const pctDefence = MAKOLI_DEFENCE * (1 + 0.3 + p);
        const terranGuardFlat = 0.1 * pctDefence;
        return {
            repair: 0.07 * MAKOLI_HP + 1.2 * (pctDefence + terranGuardFlat),
            terranGuardFlat,
        };
    };

    it('reads the same defence percentage on the repair and on Terran Guard, debuff or not', () => {
        const inert = makoliCharged(placement, INERT);
        const down = makoliCharged(placement, DOWN);
        expect(inert.terranGuardFlat).toBeCloseTo(expected(0).terranGuardFlat, 6);
        expect(inert.repair).toBeCloseTo(expected(0).repair, 6);
        expect(down.terranGuardFlat).toBeCloseTo(expected(-0.45).terranGuardFlat, 6);
        expect(down.repair).toBeCloseTo(expected(-0.45).repair, 6);
    });

    it("the opponent's Defense Down III shadows Makoli's own Defense Down II: -45, not -75", () => {
        const both = makoliCharged(placement, DOWN, [OWN_DOWN_II]);
        expect(both.terranGuardFlat).toBeCloseTo(expected(-0.45).terranGuardFlat, 6);
        expect(both.repair).toBeCloseTo(expected(-0.45).repair, 6);
    });
});

// ---------------------------------------------------------------------------------------------
// Fenri's end-of-round Stasis on the enemy with the highest Defense
// ---------------------------------------------------------------------------------------------

const fenriPassive = (): Ability[] =>
    buildShipAbilities(bossShip('fenri', 33)!).slots.find((s) => s.slot === 'passive')!.abilities;

/** Fenri's own cast lands `marker` on its front pick `a` (the higher base defence) before the
 *  round ends. */
const fenriStasised = (placement: Placement, marker: Marker): string[] => {
    const fenri: BoardUnit = {
        id: 'fenri',
        kit: {
            slots: [
                { slot: 'active', abilities: [marker()] },
                { slot: 'passive', abilities: fenriPassive() },
            ],
            controlImmune: true,
        },
        position: 'M4',
        speed: 130,
        hp: 1e9,
        hacking: 1e6,
    };
    const a: BoardUnit = { id: 'a', kit: hitKit(1), position: 'M4', speed: 100, defence: 1000 };
    const b: BoardUnit = { id: 'b', kit: hitKit(1), position: 'M3', speed: 100, defence: 800 };
    const { input, id } = boardInput(placement, fenri, [], [a, b], 1);
    const bus = createEventBus();
    const stasised: string[] = [];
    bus.on('debuff-applied', (e: Extract<CombatEvent, { type: 'debuff-applied' }>) => {
        if (e.buffName !== 'Stasis') return;
        stasised.push([a, b].find((u) => id(u) === e.targetId)?.id ?? e.targetId);
    });
    runCombat({ ...input, bus });
    return stasised;
};

describe.each(SIDES)('Fenri highest-Defense Stasis, Fenri on the %s side', (placement) => {
    it('skips the higher-base ship once a Defense Down III drops it below the other', () => {
        // a 1000 vs b 800; Defense Down III leaves a at 550.
        expect(fenriStasised(placement, INERT)).toEqual(['a']);
        expect(fenriStasised(placement, DOWN)).toEqual(['b']);
    });
});

// ---------------------------------------------------------------------------------------------
// stats-snapshot log row
// ---------------------------------------------------------------------------------------------

const SNAP_DEFENCE = 10_000;

const snapshotDefence = (
    placement: Placement,
    marker: Marker,
    over: Partial<BoardUnit> = {}
): number => {
    const holder: BoardUnit = {
        id: 'holder',
        kit: NO_KIT,
        position: 'M4',
        speed: 100,
        defence: SNAP_DEFENCE,
        ...over,
    };
    const { input, id } = boardInput(placement, holder, [], [debuffer(marker())], 1);
    const bus = createEventBus();
    let defence = NaN;
    bus.on('stats-snapshot', (e) => {
        if (e.actorId === id(holder)) defence = e.stats.defence;
    });
    runCombat({ ...input, bus });
    return defence;
};

describe.each(SIDES)('stats-snapshot, holder on the %s side', (placement) => {
    it("reports defence after an opponent's Defense Down III", () => {
        expect(snapshotDefence(placement, INERT)).toBe(SNAP_DEFENCE);
        expect(snapshotDefence(placement, DOWN)).toBeCloseTo(SNAP_DEFENCE * 0.55, 6);
    });

    it("the opponent's Defense Down III shadows the holder's own Defense Down II: 0.55x", () => {
        const ownDownKit: ShipSkills = {
            slots: [
                { slot: 'active', abilities: [] },
                { slot: 'passive', abilities: [OWN_DOWN_II] },
            ],
        };
        expect(snapshotDefence(placement, INERT, { kit: ownDownKit })).toBeCloseTo(
            SNAP_DEFENCE * 0.7,
            6
        );
        expect(snapshotDefence(placement, DOWN, { kit: ownDownKit })).toBeCloseTo(
            SNAP_DEFENCE * 0.55,
            6
        );
    });

    // Vindicator's Magnetized Shielding is a durationless self status ("Increases Defense by 10
    // times the Unit's Security"): 2000 defence + 10 x 100 security.
    it("folds Vindicator's Magnetized Shielding into the reported defence", () => {
        const vindicator: Partial<BoardUnit> = {
            kit: {
                slots: [
                    { slot: 'active', abilities: [] },
                    {
                        slot: 'passive',
                        abilities: realKit('Vindicator').slots.find((sl) => sl.slot === 'passive')!
                            .abilities,
                    },
                ],
            },
            defence: 2000,
            security: 100,
        };
        expect(snapshotDefence(placement, INERT, vindicator)).toBeCloseTo(3000, 6);
        expect(snapshotDefence(placement, DOWN, vindicator)).toBeCloseTo(0.55 * 2000 + 1000, 6);
    });
});

// ---------------------------------------------------------------------------------------------
// Reactive defence-based repair, read when it resolves
// ---------------------------------------------------------------------------------------------

const REPAIR_DEFENCE = 10_000;

const reactiveDefenceRepair = (trigger: Ability['trigger']): ShipSkills => ({
    slots: [
        { slot: 'active', abilities: [] },
        {
            slot: 'passive',
            abilities: [
                {
                    id: `odr-reactive-repair-${trigger}`,
                    type: 'heal',
                    target: 'self',
                    trigger,
                    conditions: [],
                    config: { type: 'heal', pct: 100, basis: 'defense' },
                },
            ],
        },
    ],
});

/** The owner is slower than both opponents, so its repair fires with no turn of its own yet. */
const reactiveRepair = (placement: Placement, marker: Marker): number => {
    const owner: BoardUnit = {
        id: 'owner',
        kit: reactiveDefenceRepair('on-attacked'),
        position: 'M4',
        speed: 10,
        defence: REPAIR_DEFENCE,
        hp: 1e9,
    };
    const hitter: BoardUnit = {
        id: 'hitter',
        kit: hitKit(1),
        position: 'M3',
        speed: 200,
        attack: 1000,
    };
    const { input, id } = boardInput(placement, owner, [], [debuffer(marker()), hitter], 1);
    const bus = createEventBus();
    const amounts: number[] = [];
    let ownerActed = false;
    bus.on('turn-started', (e) => {
        if (e.actorId === id(owner)) ownerActed = true;
    });
    bus.on('reactive-heal-performed', (e) => {
        if (e.casterId === id(owner) && !ownerActed) amounts.push(e.amount);
    });
    runCombat({ ...input, bus });
    expect(amounts).toHaveLength(1);
    return amounts[0];
};

describe.each(SIDES)('reactive defence repair, owner on the %s side', (placement) => {
    it("an opponent's Defense Down III cuts it to 0.55x before the owner has acted", () => {
        expect(reactiveRepair(placement, INERT)).toBe(REPAIR_DEFENCE);
        expect(reactiveRepair(placement, DOWN)).toBeCloseTo(REPAIR_DEFENCE * 0.55, 6);
    });
});

/** The owner's end-of-turn repair, after an opponent landed `debuffAbility` on it before its
 *  turn. The owner's Post Turn decrements that debuff before `turn-ended` fires. */
const endOfTurnRepair = (placement: Placement, debuffAbility: Ability): number => {
    const owner: BoardUnit = {
        id: 'owner',
        kit: reactiveDefenceRepair('end-of-turn'),
        position: 'M4',
        speed: 10,
        defence: REPAIR_DEFENCE,
        hp: 1e9,
    };
    const { input, id } = boardInput(placement, owner, [], [debuffer(debuffAbility)], 1);
    const bus = createEventBus();
    const amounts: number[] = [];
    bus.on('reactive-heal-performed', (e) => {
        if (e.casterId === id(owner)) amounts.push(e.amount);
    });
    runCombat({ ...input, bus });
    expect(amounts).toHaveLength(1);
    return amounts[0];
};

describe.each(SIDES)('end-of-turn defence repair, owner on the %s side', (placement) => {
    it('reads full defence once a 1-turn Defense Down III has expired at Post Turn', () => {
        const oneTurn = debuff('Defense Down III', { defense: -45 }, 'enemy', 1);
        expect(endOfTurnRepair(placement, oneTurn)).toBe(REPAIR_DEFENCE);
    });

    it('reads 0.55x while the Defense Down III is still held', () => {
        expect(endOfTurnRepair(placement, DOWN())).toBeCloseTo(REPAIR_DEFENCE * 0.55, 6);
    });
});

// ---------------------------------------------------------------------------------------------
// Protection: the protector's chunk mitigation
// ---------------------------------------------------------------------------------------------

const HIT = 10_000;
const TARGET_DEFENCE = 4000;
const PROTECTOR_DEFENCE = 6000;
const PROTECTION_STACKS = 5; // 50% of the hit to the protector

const protectionAura: ShipSkills = {
    slots: [
        { slot: 'active', abilities: [] },
        {
            slot: 'passive',
            abilities: [
                {
                    id: 'odr-protection',
                    type: 'buff',
                    target: 'self',
                    trigger: 'on-cast',
                    conditions: [],
                    config: {
                        type: 'buff',
                        buffName: 'Protection',
                        parsedEffects: {},
                        stacks: PROTECTION_STACKS,
                        isStackable: true,
                    },
                },
            ],
        },
    ],
};

/** What the hit put on the target and on its protector. Both carry `marker`: one debuffer
 *  targets the front (the target), the other the back (the protector). */
const protectedHit = (
    placement: Placement,
    marker: Marker,
    defences: { target: number; protector: number }
): { target: number; protector: number } => {
    const target: BoardUnit = {
        id: 'target',
        kit: NO_KIT,
        position: 'M4',
        speed: 10,
        defence: defences.target,
    };
    const protector: BoardUnit = {
        id: 'protector',
        kit: protectionAura,
        position: 'M1',
        speed: 10,
        defence: defences.protector,
    };
    const hitter: BoardUnit = {
        id: 'hitter',
        kit: hitKit(100),
        position: 'M3',
        speed: 200,
        attack: HIT,
    };
    const { input, id } = boardInput(
        placement,
        target,
        [protector],
        [
            debuffer(marker()),
            debuffer(marker(), {
                id: 'back-debuffer',
                position: 'M2',
                speed: 290,
                target: parseTarget('back'),
            }),
            hitter,
        ],
        1
    );
    const out = { target: 0, protector: 0 };
    for (const rd of runCombat(input).rounds) {
        out.target += rd.perActorIncoming?.[id(target)]?.incoming ?? 0;
        out.protector += rd.perActorIncoming?.[id(protector)]?.incoming ?? 0;
    }
    return out;
};

const through = (defence: number) => 1 - calculateDamageReduction(defence) / 100;

describe.each(SIDES)('Protection, target and protector on the %s side', (placement) => {
    it('each ship mitigates its own part on its debuffed defence, once', () => {
        const down = protectedHit(placement, DOWN, {
            target: TARGET_DEFENCE,
            protector: PROTECTOR_DEFENCE,
        });
        // Control: the same board with 0.55x base defence and no debuff.
        const control = protectedHit(placement, INERT, {
            target: 0.55 * TARGET_DEFENCE,
            protector: 0.55 * PROTECTOR_DEFENCE,
        });
        expect(down.target).toBeCloseTo(0.5 * HIT * through(0.55 * TARGET_DEFENCE), 6);
        expect(down.protector).toBeCloseTo(0.5 * HIT * through(0.55 * PROTECTOR_DEFENCE), 6);
        expect(down.target).toBeCloseTo(control.target, 6);
        expect(down.protector).toBeCloseTo(control.protector, 6);
    });
});
