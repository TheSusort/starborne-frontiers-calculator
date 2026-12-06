/**
 * The Abyssal Major Grand's death passive (#519), on its real parsed kit: it cleanses 3 debuffs
 * from every ally except General Colosso, then grants General Colosso a shield of 10% of his max
 * HP. The Lv124 Major's death cleanses every ally, Colosso included, and shields nobody. The same
 * sentence on an ordinary ship names its ally the same way. Every board runs with the dying unit
 * on the player side and on the enemy side.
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
import { npcShip } from '../../../constants/bountyBosses';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { Position } from '../../../types/encounters';
import type { Ship } from '../../../types/ship';

beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];
const COLOSSO_HP = 529_831;
const COLOSSO_SHIELD = 52_983;
const DEBUFFS = ['Attack Down I', 'Defense Down I', 'Crit Rate Down I', 'Hacking Down I'];

const debuffAbility = (buffName: string): Ability => ({
    id: `hex-${buffName}`,
    type: 'debuff',
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'debuff',
        buffName,
        duration: 3,
        stacks: 1,
        isStackable: false,
        parsedEffects: {},
        application: 'apply',
    },
});

/** A fast unit that lands four debuffs on the front-most opposing ship of its row. */
const hexer = (id: string, position: Position): BoardUnit => ({
    id,
    kit: { slots: [{ slot: 'active', abilities: DEBUFFS.map(debuffAbility) }] },
    position,
    speed: 400,
    hacking: 100_000,
});

const killer = (): BoardUnit => ({
    id: 'killer',
    kit: { ...hitKit(100), controlImmune: true },
    position: 'M3',
    speed: 350,
    attack: 10_000,
    hacking: 100_000,
});

const named = (id: string, name: string, position: Position, extra: Partial<BoardUnit> = {}) =>
    ({
        id,
        name,
        kit: NO_KIT,
        position,
        speed: 1,
        ...extra,
    }) satisfies BoardUnit;

const dying = (kit: ShipSkills, name: string): BoardUnit => ({
    id: 'dying',
    name,
    kit,
    position: 'M1',
    speed: 1,
    hp: 1000,
    attack: 1000,
    target: parseTarget('front'),
    pattern: parsePattern('Pattern-Line-Range-1'),
});

interface Outcome {
    debuffs: Map<string, string[]>;
    shields: Extract<CombatEvent, { type: 'shield-applied' }>[];
}

/** The dying unit with an ally (T1), a second ally standing in for Colosso (B1) and each ally
 *  hexed with four debuffs; the killer ends the unit in round 1. */
function run(placement: Placement, kit: ShipSkills, dyingName: string, colossoName: string) {
    const ally = named('ally', 'Abyssal Major Grand', 'T1');
    const colosso = named('colosso', colossoName, 'B1', { hp: COLOSSO_HP });
    const caster = dying(kit, dyingName);
    const { input, id } = boardInput(
        placement,
        caster,
        [ally, colosso],
        [hexer('hex-t', 'T3'), hexer('hex-b', 'B3'), killer()],
        1
    );
    const bus = createEventBus();
    const out: Outcome = { debuffs: new Map(), shields: [] };
    bus.on('status-snapshot', (e: Extract<CombatEvent, { type: 'status-snapshot' }>) => {
        if (e.round === 1) out.debuffs.set(e.actorId, e.debuffNames);
    });
    bus.on('shield-applied', (e: Extract<CombatEvent, { type: 'shield-applied' }>) => {
        out.shields.push(e);
    });
    runCombat({ ...input, bus });
    return { out, ally: id(ally), colosso: id(colosso), caster: id(caster) };
}

const major135 = () => buildShipAbilities(npcShip('major-grand', 135)!);
const major124 = () => buildShipAbilities(npcShip('major-grand', 124)!);

describe.each(SIDES)('Abyssal Major Grand dying, on the %s side', (placement) => {
    const r = () => run(placement, major135(), 'Abyssal Major Grand', 'Abyssal General Colosso');

    it('cleanses 3 debuffs from its other allies and none from General Colosso', () => {
        const { out, ally, colosso } = r();
        expect(out.debuffs.get(ally)).toHaveLength(1);
        expect(out.debuffs.get(colosso)).toHaveLength(4);
    });

    it('grants General Colosso one shield of 10% of his max HP', () => {
        const { out, colosso, caster } = r();
        expect(out.shields).toHaveLength(1);
        expect(out.shields[0].granterId).toBe(caster);
        expect(out.shields[0].recipientIds).toEqual([colosso]);
        expect(Math.round(out.shields[0].amount)).toBe(COLOSSO_SHIELD);
    });

    it('shields and spares nobody when no ally carries the named unit', () => {
        const { out, ally, colosso } = run(
            placement,
            major135(),
            'Abyssal Major Grand',
            'Someone Else'
        );
        expect(out.shields).toEqual([]);
        expect(out.debuffs.get(ally)).toHaveLength(1);
        expect(out.debuffs.get(colosso)).toHaveLength(1);
    });
});

describe.each(SIDES)('Lv124 Major Grand dying, on the %s side', (placement) => {
    it('cleanses General Colosso too and shields nobody', () => {
        const { out, ally, colosso } = run(placement, major124(), 'Major Grand', 'General Colosso');
        expect(out.debuffs.get(ally)).toHaveLength(1);
        expect(out.debuffs.get(colosso)).toHaveLength(1);
        expect(out.shields).toEqual([]);
    });
});

describe.each(SIDES)(
    'an ordinary ship naming an ally in its death passive, on the %s side',
    (placement) => {
        const kit = buildShipAbilities({
            ...({} as Ship),
            refits: [{}, {}, {}, {}],
            firstPassiveSkillText:
                "When This Unit is destroyed it <unit-aid>cleanses 3 debuffs</unit-aid> from all allies except Zed Prime and then grants Zed Prime a <unit-damage>shield equal to 10%</unit-damage> of Zed Prime's max HP.",
        } as Ship);

        it('spares and shields the named ally, whatever the prefix on its name', () => {
            const { out, ally, colosso } = run(placement, kit, 'Blorp', 'Abyssal Zed Prime');
            expect(out.debuffs.get(ally)).toHaveLength(1);
            expect(out.debuffs.get(colosso)).toHaveLength(4);
            expect(out.shields.map((s) => s.recipientIds)).toEqual([[colosso]]);
            expect(Math.round(out.shields[0].amount)).toBe(COLOSSO_SHIELD);
        });
    }
);
