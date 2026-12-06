/**
 * Abyssal General Colosso's Corrosion reduction and the "Every turn ... gains N stack(s) of <X>"
 * timing (#519), on the real kits:
 *   - "takes 50% less damage from Corrosion" halves Corrosion and Acidic Decay ticks and leaves
 *     Inferno ticks alone;
 *   - an "Every turn, this Unit gains N stack(s) of <X>" grant lands at the END of the owner's own
 *     turn: Colosso's Enrage Damage V and Nemesis's Warding Screen carry none on the first action;
 *   - the stack-less "Every turn, the Boss gains <X>" (Fenri's Pressing Onslaught) keeps its timing.
 * Every board runs with the carrier on the player side and on the enemy side.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { parsePattern, parseTarget } from '../../targetingParser';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import {
    boardInput,
    hitKit,
    NO_KIT,
    realKit,
    type BoardUnit,
    type Placement,
} from '../__testutils__/realKitBoard';
import { textKit } from '../__testutils__/textKit';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { bossShip } from '../../../constants/bountyBosses';
import type { Position } from '../../../types/encounters';
import type { ShipSkills } from '../../../types/abilities';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];
const abilitiesOf = (kit: ShipSkills) => kit.slots.flatMap((s) => s.abilities);

const colosso = (position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id: 'colosso',
    kit: buildShipAbilities(bossShip('colosso', 33)!),
    position,
    speed: 300,
    defence: 10_000,
    hp: 1e9,
    chargeCount: 99,
    target: parseTarget('marked-or-front'),
    pattern: parsePattern('Pattern-Horseshoe-Range-1'),
    ...extra,
});

const dummy = (id: string, position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id,
    kit: NO_KIT,
    position,
    speed: 1,
    hp: 1e9,
    security: 0,
    ...extra,
});

interface Trace {
    hits: { attacker: string; victim: string; round: number; taken: number }[];
    ticks: { target: string; round: number; type: string; damage: number }[];
    grants: { actor: string; name: string; round: number; turnsStarted: number }[];
    /** Shield grants, with how many casts the granter had fired when each landed. */
    shields: { granter: string; round: number; castsBefore: number }[];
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
    const t: Trace = { hits: [], ticks: [], grants: [], shields: [] };
    const started = new Map<string, number>();
    bus.on('turn-started', (e) => started.set(e.actorId, (started.get(e.actorId) ?? 0) + 1));
    const casts = new Map<string, number>();
    bus.on('skill-fired', (e) => casts.set(e.actorId, (casts.get(e.actorId) ?? 0) + 1));
    bus.on('shield-applied', (e) =>
        t.shields.push({
            granter: e.granterId,
            round: e.round,
            castsBefore: casts.get(e.granterId) ?? 0,
        })
    );
    bus.on('buff-applied', (e) =>
        t.grants.push({
            actor: e.actorId,
            name: e.buffName,
            round: e.round,
            turnsStarted: started.get(e.actorId) ?? 0,
        })
    );
    bus.on('attacked', (e: Extract<CombatEvent, { type: 'attacked' }>) =>
        t.hits.push({
            attacker: e.attackerId,
            victim: e.targetId,
            round: e.round,
            taken: Math.round(e.takenDamage ?? 0),
        })
    );
    bus.on('dot-ticked', (e: Extract<CombatEvent, { type: 'dot-ticked' }>) =>
        t.ticks.push({
            target: e.targetId,
            round: e.round,
            type: e.dotType,
            damage: e.damage,
        })
    );
    runCombat({ ...input, bus });
    return { t, id };
};

const hitOn = (t: Trace, attacker: string, victim: string, round: number) =>
    t.hits.find((h) => h.attacker === attacker && h.victim === victim && h.round === round)?.taken;

describe('parse', () => {
    it('Colosso Lv33 Corrosion reduction is a DoT reduction gated on Corrosion ticks', () => {
        const found = abilitiesOf(buildShipAbilities(bossShip('colosso', 33)!)).filter(
            (a) => a.config.type === 'incoming-reduction'
        );
        expect(found.map((a) => a.config)).toEqual([
            expect.objectContaining({ scope: 'dot', condition: 'dot-corrosion', pct: 50 }),
        ]);
    });

    it("Nemesis's per-turn shield rides her stack sentence; Kinetik's keeps start-of-turn", () => {
        const shield = abilitiesOf(realKit('Nemesis')).find((a) => a.config.type === 'shield')!;
        expect(shield.trigger).toBe('end-of-turn');
        const kinetik = abilitiesOf(realKit('Kinetik')).filter((a) => a.config.type === 'shield');
        expect(kinetik.map((a) => a.trigger)).toContain('start-of-turn');
        expect(kinetik.map((a) => a.trigger)).not.toContain('end-of-turn');
    });

    it('the "1 stack of" grants fire at the end of the owner turn, with no round accumulator', () => {
        const enrage = abilitiesOf(buildShipAbilities(bossShip('colosso', 33)!)).find(
            (a) => a.config.type === 'buff' && a.config.buffName === 'Enrage Damage V'
        )!;
        expect(enrage.trigger).toBe('end-of-turn');
        expect(enrage.config).toMatchObject({ stacks: 1, isStackable: true });
        expect((enrage.config as { stackTrigger?: string }).stackTrigger).toBeUndefined();
        const ward = abilitiesOf(realKit('Nemesis')).find(
            (a) => a.config.type === 'buff' && a.config.buffName === 'Warding Screen'
        )!;
        expect(ward.trigger).toBe('end-of-turn');
    });

    it.each([32, 33])('Fenri Lv%i Pressing Onslaught keeps its per-round grant', (level) => {
        const onslaught = abilitiesOf(buildShipAbilities(bossShip('fenri', level)!)).find(
            (a) => a.config.type === 'buff' && a.config.buffName === 'Pressing Onslaught'
        )!;
        expect(onslaught.trigger).toBe('on-cast');
        expect(onslaught.config).toMatchObject({ stacks: 1, stackTrigger: 'per-round' });
    });
});

describe.each(SIDES)('Corrosion reduction, Colosso on the %s side', (placement) => {
    const tickOn = (attackerKit: ShipSkills, type: string, extra: Partial<BoardUnit> = {}) => {
        const c = colosso('M1', { speed: 1 });
        const control = dummy('control', 'M2');
        const attacker: BoardUnit = {
            id: 'zapper',
            kit: attackerKit,
            position: 'M1',
            speed: 500,
            attack: 1000,
            hacking: 1e6,
            chargeCount: 99,
            pattern: parsePattern('Pattern-All'),
            target: parseTarget('all'),
            ...extra,
        };
        const { t, id } = run(placement, attacker, [], [c, control], 2);
        const first = (u: BoardUnit) =>
            t.ticks.find((k) => k.target === id(u) && k.type === type)?.damage;
        return { onColosso: first(c), onControl: first(control) };
    };

    it.each([
        [
            'Corrosion',
            'corrosion',
            'This Unit inflicts <unit-skill>Corrosion I</unit-skill> for 3 turns.',
        ],
    ])('a %s tick on Colosso is halved', (_n, type, text) => {
        const { onColosso, onControl } = tickOn(textKit('Corroder', { active: text }), type);
        expect(onControl).toBeGreaterThan(0);
        expect(onColosso).toBeCloseTo(onControl! * 0.5, 5);
    });

    it('an Acidic Decay tick on Colosso is halved', () => {
        const { onColosso, onControl } = tickOn(
            buildShipAbilities(bossShip('eelun', 32)!),
            'corrosion',
            {
                hp: 1e9,
            }
        );
        expect(onControl).toBeGreaterThan(0);
        expect(onColosso).toBeCloseTo(onControl! * 0.5, 5);
    });

    it('an Inferno tick on Colosso is full', () => {
        const { onColosso, onControl } = tickOn(
            textKit('Burner', {
                active: 'This Unit inflicts <unit-skill>Inferno I</unit-skill> for 3 turns.',
            }),
            'inferno'
        );
        expect(onControl).toBeGreaterThan(0);
        expect(onColosso).toBeCloseTo(onControl!, 5);
    });
});

describe.each(SIDES)('Colosso Enrage Damage V timing, on the %s side', (placement) => {
    const hits = () => {
        const v = dummy('victim', 'M1');
        const c = colosso('M1', { startCharged: false });
        const { t, id } = run(placement, c, [], [v], 2);
        return { first: hitOn(t, id(c), id(v), 1), second: hitOn(t, id(c), id(v), 2) };
    };

    it('his first hit carries no stack and his second carries one (+10%)', () => {
        const { first, second } = hits();
        expect(first).toBe(20_000);
        expect(second).toBe(22_000);
    });
});

describe.each(SIDES)('Nemesis Warding Screen timing, on the %s side', (placement) => {
    it('no stack before her first action, one after it', () => {
        const nemesis: BoardUnit = {
            id: 'nemesis',
            kit: realKit('Nemesis'),
            position: 'M1',
            speed: 300,
            hp: 1e9,
            attack: 1000,
            chargeCount: 99,
        };
        const striker: BoardUnit = {
            id: 'striker',
            kit: hitKit(100),
            position: 'M1',
            speed: 500,
            attack: 1000,
        };
        const { t, id } = run(placement, nemesis, [], [striker], 2);
        const grants = t.grants.filter(
            (g) => g.actor === id(nemesis) && g.name === 'Warding Screen'
        );
        expect(grants.map((g) => [g.round, g.turnsStarted])).toEqual([
            [1, 1],
            [2, 2],
        ]);
        const shields = t.shields.filter((x) => x.granter === id(nemesis));
        expect(shields.length).toBeGreaterThan(0);
        expect(shields[0]).toMatchObject({ round: 1, castsBefore: 1 });
        const r1 = hitOn(t, id(striker), id(nemesis), 1)!;
        const r2 = hitOn(t, id(striker), id(nemesis), 2)!;
        expect(r2).toBeLessThan(r1);
    });
});
