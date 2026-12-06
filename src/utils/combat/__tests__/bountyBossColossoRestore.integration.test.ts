/**
 * Abyssal General Colosso's restore and his "15% for each destroyed ally" (#519), on the real
 * Lv33 kit:
 *   - at the end of a round in which he cast his charged skill, every dead ally of his comes back:
 *     full HP, no statuses, on the turn meter again;
 *   - the restore comes after the Major Grands' end-of-round strike, so a restored Major neither
 *     strikes nor acts that round, and acts normally from the next;
 *   - a restored ally can die again and fires its death reaction again;
 *   - his outgoing bonus counts the allies dead right now, so a restore drops it.
 * Every board runs with Colosso's side on the player side and on the enemy side.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { parsePattern, parseTarget } from '../../targetingParser';
import { boardInput, NO_KIT, type BoardUnit, type Placement } from '../__testutils__/realKitBoard';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { bossShip, npcShip } from '../../../constants/bountyBosses';
import type { Ability, ShipSkills } from '../../../types/abilities';
import type { Position } from '../../../types/encounters';
import type { CombatActor } from '../state';

beforeEach(() => setupKeyedRng(519));

const SIDES: Placement[] = ['player', 'enemy'];
const MAJOR_HP = 5000;

const colossoKit = (level = 33): ShipSkills => buildShipAbilities(bossShip('colosso', level)!);

const colosso = (position: Position, extra: Partial<BoardUnit> = {}): BoardUnit => ({
    id: 'colosso',
    kit: colossoKit(),
    position,
    speed: 300,
    defence: 10_000,
    hacking: 100_000,
    chargeCount: 1,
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
        hp: MAJOR_HP,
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

const killCast: Ability = {
    id: 'kill',
    type: 'damage',
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    config: { type: 'damage', multiplier: 100 },
};

/** A fast, control-immune hitter whose only damage is its CHARGED skill, fired on its first turn
 *  and again every `every` turns (`every` charges), one-shotting the front of its row. */
const killer = (id: string, position: Position, every: number, attack = 1e6): BoardUnit => ({
    id,
    kit: {
        controlImmune: true,
        slots: [
            { slot: 'active', abilities: [] },
            { slot: 'charged', abilities: [killCast] },
        ],
    },
    position,
    speed: 500,
    attack,
    chargeCount: every,
    startCharged: true,
});

interface Trace {
    destroyed: { id: string; round: number }[];
    revived: { id: string; round: number }[];
    /** Hits by `attackerId`, with the round and what the victim took. */
    hits: { attacker: string; victim: string; round: number; taken: number; late: boolean }[];
    grants: { name: string; round: number }[];
    turns: { id: string; round: number }[];
    hpAtRevive: { id: string; hp: number }[];
    /** Statuses a revived unit held at the moment it came back. */
    statusAtRevive: { id: string; buffs: string[]; debuffs: string[] }[];
    snapshots: { id: string; round: number; buffs: string[]; debuffs: string[] }[];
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
    const t: Trace = {
        destroyed: [],
        revived: [],
        hits: [],
        grants: [],
        turns: [],
        hpAtRevive: [],
        statusAtRevive: [],
        snapshots: [],
    };
    let actors: CombatActor[] = [];
    const ended = new Set<number>();
    bus.on('round-ended', (e) => void ended.add(e.round));
    bus.on('ship-destroyed', (e) => t.destroyed.push({ id: e.actorId, round: e.round }));
    bus.on('ship-revived', (e: Extract<CombatEvent, { type: 'ship-revived' }>) => {
        t.revived.push({ id: e.actorId, round: e.round });
        t.hpAtRevive.push({
            id: e.actorId,
            hp: actors.find((a) => a.id === e.actorId)?.currentHp ?? NaN,
        });
    });
    bus.on('buff-applied', (e) => {
        if (e.actorId === id(carrier)) t.grants.push({ name: e.buffName, round: e.round });
    });
    bus.on('turn-started', (e) => t.turns.push({ id: e.actorId, round: e.round }));
    bus.on('attacked', (e: Extract<CombatEvent, { type: 'attacked' }>) =>
        t.hits.push({
            attacker: e.attackerId,
            victim: e.targetId,
            round: e.round,
            taken: Math.round(e.takenDamage ?? 0),
            late: ended.has(e.round),
        })
    );
    bus.on('status-snapshot', (e: Extract<CombatEvent, { type: 'status-snapshot' }>) =>
        t.snapshots.push({
            id: e.actorId,
            round: e.round,
            buffs: e.buffNames,
            debuffs: e.debuffNames,
        })
    );
    runCombat({ ...input, bus, __testTapActors: (all) => (actors = all) });
    const hp: Record<string, number> = {};
    for (const a of actors) hp[a.id] = a.currentHp;
    return { t, id, hp };
};

const hitOn = (t: Trace, attacker: string, victim: string, round: number): number | undefined =>
    t.hits.find((h) => h.attacker === attacker && h.victim === victim && h.round === round)?.taken;

describe('parse', () => {
    const abilities = (kit: ShipSkills) => kit.slots.flatMap((s) => s.abilities);

    it('Lv33 carries one end-of-round restore gated on a charged cast; Lv32 carries none', () => {
        const found = abilities(colossoKit(33)).filter((a) => a.config.type === 'restore-allies');
        expect(found).toHaveLength(1);
        expect(found[0]).toMatchObject({
            target: 'self',
            trigger: 'end-of-round',
            conditions: [],
            config: { type: 'restore-allies', requiresChargedCast: true },
        });
        expect(abilities(colossoKit(32)).filter((a) => a.config.type === 'restore-allies')).toEqual(
            []
        );
    });

    it('Lv33 mints the per-destroyed-ally outgoing modifier like Lv32 does', () => {
        const modifiers = (kit: ShipSkills) =>
            abilities(kit).filter(
                (a) =>
                    a.config.type === 'modifier' &&
                    a.conditions.some((c) => c.subject === 'ally-destroyed')
            );
        const lv33 = modifiers(colossoKit(33));
        expect(lv33).toHaveLength(1);
        expect(lv33[0].config).toMatchObject({ type: 'modifier', channel: 'outgoingDamage' });
        expect(lv33[0].scaling).toMatchObject({ conditionIndex: 0, perUnit: 15 });
        expect(modifiers(colossoKit(32))).toHaveLength(1);
    });
});

describe.each(SIDES)('+15% per destroyed ally, Colosso on the %s side', (placement) => {
    /** Colosso's round-1 ACTIVE hit on the M1 victim with `dead` Majors killed before he acts. */
    const firstHit = (dead: number) => {
        const v = dummy('victim', 'M1');
        const spots: Position[] = ['T2', 'B2'];
        const lanes: Position[] = ['T1', 'B1'];
        const majors = spots.map((p, i) => major(`m${i}`, p, { hp: i < dead ? 1 : 1e9 }));
        const killers = lanes.map((p, i) => killer(`k${i}`, p, 9));
        const c = colosso('M1', { startCharged: false, chargeCount: 9 });
        const { t, id } = run(placement, c, majors, [v, ...killers], 1);
        return hitOn(t, id(c), id(v), 1)!;
    };

    it('0 dead: no bonus; each dead ally adds 15% of his 200% hit on top of Defense Up III', () => {
        const none = firstHit(0);
        const one = firstHit(1);
        const two = firstHit(2);
        // 10,000 defence, 200% hit, +45% defence from Defense Up III once an ally has died.
        const perAlly = Math.round(10_000 * 1.45 * 2.0 * 0.15);
        expect(none).toBe(22_000);
        expect(two - one).toBe(perAlly);
        expect(one).toBe(Math.round(10_000 * 1.45 * 2.0 * (1.1 + 0.15)));
    });
});

describe.each(SIDES)(
    'restore at the end of a charged round, Colosso on the %s side',
    (placement) => {
        /** Colosso charges on rounds 1, 3, ...; the two dead Majors die to `killers` in round 1 and a
         *  third Major stays alive throughout. */
        const board = (killEvery: number, c: BoardUnit = colosso('M1')) => {
            const v = dummy('victim', 'M1');
            const dead1 = major('d1', 'T2', { hp: 1 });
            const dead2 = major('d2', 'B2', { hp: MAJOR_HP });
            const live = major('live', 'M2');
            const killers = [killer('k0', 'T1', killEvery), killer('k1', 'B1', killEvery)];
            return {
                dead1,
                dead2,
                live,
                v,
                c,
                ...run(placement, c, [dead1, dead2, live], [v, ...killers], 3),
            };
        };

        it('brings back exactly the dead Majors at full HP with no statuses', () => {
            const { t, id, dead1, dead2, live } = board(99);
            expect(t.destroyed.map((d) => d.id).sort()).toEqual([id(dead1), id(dead2)].sort());
            expect(t.revived.map((r) => r.id).sort()).toEqual([id(dead1), id(dead2)].sort());
            expect(t.revived.every((r) => r.round === 1)).toBe(true);
            expect(t.revived.map((r) => r.id)).not.toContain(id(live));
            for (const h of t.hpAtRevive) expect(h.hp).toBe(h.id === id(dead1) ? 1 : MAJOR_HP);
        });

        it('after the restore the Majors stand: no Stealth, no statuses', () => {
            const { t, id, dead1 } = board(99);
            const round1 = t.snapshots.find((s) => s.round === 1 && s.id === id(dead1))!;
            expect(round1.buffs).toEqual([]);
            expect(round1.debuffs).toEqual([]);
        });

        it('validity: an active-only round restores nobody', () => {
            const c = colosso('M1', { startCharged: false, chargeCount: 99 });
            const { t } = board(99, c);
            expect(t.destroyed).toHaveLength(2);
            expect(t.revived).toEqual([]);
        });

        it('a restored Major does not strike that round, and acts in the next charged round', () => {
            const { t, id, dead1, dead2, live } = board(99);
            const strikers = (round: number) =>
                t.hits.filter((h) => h.late && h.round === round).map((h) => h.attacker);
            expect(strikers(1)).toContain(id(live));
            expect(strikers(1)).not.toContain(id(dead1));
            expect(strikers(1)).not.toContain(id(dead2));
            // Round 3 is Colosso's next charged round (1 charge): all three Majors strike.
            expect(strikers(3).sort()).toEqual([id(dead1), id(dead2), id(live)].sort());
        });

        it('a restored Major takes its turns again from the next round', () => {
            const { t, id, dead1 } = board(99);
            const rounds = t.turns.filter((x) => x.id === id(dead1)).map((x) => x.round);
            expect(rounds).not.toContain(1);
            expect(rounds).toEqual(expect.arrayContaining([2, 3]));
        });

        it('a restored Major killed again fires its death reaction again', () => {
            // The killers fire on rounds 1 and 3: the Majors restored at the end of round 1 die again in 3.
            const { t, id, dead1, dead2 } = board(1);
            const deaths = (u: BoardUnit) =>
                t.destroyed.filter((d) => d.id === id(u)).map((d) => d.round);
            expect(deaths(dead1)).toEqual([1, 3]);
            expect(deaths(dead2)).toEqual([1, 3]);
            const count = (name: string, round: number) =>
                t.grants.filter((g) => g.name === name && g.round === round).length;
            for (const name of ['Defense Up III', 'Taunt']) {
                expect(count(name, 1)).toBeGreaterThan(0);
                expect(count(name, 3)).toBeGreaterThan(0);
            }
        });

        /** Colosso's round-2 (active) hit on the victim, with the Majors dead in round 1. */
        const round2Hit = (c: BoardUnit) => {
            const r = board(99, c);
            return hitOn(r.t, r.id(r.c), r.id(r.v), 2)!;
        };
        const quietRound2Hit = () => {
            const q = { v: dummy('victim', 'M1'), c: colosso('M1') };
            const quiet = run(
                placement,
                q.c,
                [major('d1', 'T2'), major('d2', 'B2'), major('live', 'M2')],
                [q.v],
                3
            );
            return hitOn(quiet.t, quiet.id(q.c), quiet.id(q.v), 2)!;
        };

        it('drops the destroyed-ally bonus: after the restore only Defense Up III is left', () => {
            // Defense Up III (2 turns) outlasts the restore; the +15% per dead ally does not.
            expect(round2Hit(colosso('M1'))).toBe(Math.round(quietRound2Hit() * 1.45));
        });

        it('validity: without the restore the two dead Majors still add +30% in round 2', () => {
            const kit = colossoKit();
            const noRestore: ShipSkills = {
                ...kit,
                slots: kit.slots.map((sl) => ({
                    ...sl,
                    abilities: sl.abilities.filter((a) => a.config.type !== 'restore-allies'),
                })),
            };
            expect(round2Hit(colosso('M1', { kit: noRestore }))).toBeGreaterThan(
                Math.round(quietRound2Hit() * 1.45)
            );
        });
    }
);
