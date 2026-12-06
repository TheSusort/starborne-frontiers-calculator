/**
 * A ship's standing passive "+50% Attack" / "+50% Defense" modifier (skill editor) reaches what
 * it does outside its own turn:
 *   - a start-of-round hit carries the raised attack (`effectiveOutgoingStatsOf`, which counters,
 *     reflects and reactive procs read);
 *   - a start-of-round shield sized from defence reads the raised defence (`liveOwnDefenceOf`).
 * Both arms differ ONLY in whether the holder carries the modifier.
 */
import { describe, it, expect } from 'vitest';
import { runCombat, type CombatEngineInput } from '../engine';
import { createEventBus } from '../events';
import type { Ability, ModifierChannel } from '../../../types/abilities';
import { bareEnemy } from '../__testutils__/bareRosterFixture';

const STAT = 10_000;

let idc = 0;
const ab = (p: Partial<Ability> & Pick<Ability, 'type' | 'config'>): Ability => ({
    id: `spm${++idc}`,
    target: 'enemy',
    trigger: 'on-cast',
    conditions: [],
    ...p,
});

const standing = (channel: ModifierChannel): Ability =>
    ab({
        type: 'modifier',
        target: 'self',
        config: { type: 'modifier', channel, value: 50, isMultiplicative: false },
    });

const roundHit = (): Ability =>
    ab({
        type: 'damage',
        trigger: 'start-of-round',
        config: { type: 'damage', multiplier: 100 },
    });

const roundDefenceShield = (): Ability =>
    ab({
        type: 'shield',
        target: 'self',
        trigger: 'start-of-round',
        config: { type: 'shield', pct: 100, basis: 'defense' },
    });

/** Holder stats: attack and defence both STAT. The other side has 0 defence, so a hit lands in
 *  full; 0 attack, so it never hurts the holder. */
const stats = (speed: number, attack: number, defence: number) => ({
    attack,
    crit: 0,
    critDamage: 0,
    defence,
    hp: 1_000_000_000,
    speed,
});

const BASE = {
    crit: 0,
    critDamage: 0,
    defensePenetration: 0,
    chargeCount: 0,
    selfBuffs: [],
    enemyDebuffs: [],
    hasChargedSkill: false,
    startCharged: false,
    affinityDamageModifier: 0,
    affinityCritCap: 100,
    affinityCritPenalty: 0,
    numRounds: 1,
    healTargetId: 'attacker',
    mode: 'healing',
} satisfies Partial<CombatEngineInput>;

type Measure = 'reactive-damage-performed' | 'shield-applied';

/** The holder's first out-of-turn figure of `kind`, with `passive` as its passive slot. */
const firstFigure = (
    side: 'player' | 'enemy',
    kind: Measure,
    passive: Ability[]
): number | undefined => {
    const bus = createEventBus();
    const holderId = side === 'player' ? 'attacker' : 'e1';
    let amount: number | undefined;
    if (kind === 'reactive-damage-performed') {
        bus.on('reactive-damage-performed', (e) => {
            if (e.sourceId === holderId && amount === undefined) amount = e.amount;
        });
    } else {
        bus.on('shield-applied', (e) => {
            if (e.granterId === holderId && amount === undefined) amount = e.amount;
        });
    }
    const holderSkills = { slots: [{ slot: 'passive' as const, abilities: passive }] };
    const otherSkills = { slots: [{ slot: 'active' as const, abilities: [] }] };
    if (side === 'player') {
        runCombat({
            ...BASE,
            ...stats(200, STAT, STAT),
            bus,
            shipSkills: holderSkills,
            enemyAttackers: bareEnemy({ stats: stats(50, 0, 0), shipSkills: otherSkills }),
        });
    } else {
        runCombat({
            ...BASE,
            ...stats(50, 0, 0),
            bus,
            shipSkills: otherSkills,
            enemyAttackers: [
                {
                    id: 'e1',
                    stats: stats(200, STAT, STAT),
                    chargeCount: 0,
                    startCharged: false,
                    shipSkills: holderSkills,
                },
            ],
        });
    }
    return amount;
};

describe.each(['player', 'enemy'] as const)(
    'standing passive modifiers out of turn (%s side)',
    (side) => {
        it('a start-of-round hit carries the holder’s standing attack modifier', () => {
            expect(firstFigure(side, 'reactive-damage-performed', [roundHit()])).toBe(STAT);
            expect(
                firstFigure(side, 'reactive-damage-performed', [roundHit(), standing('attack')])
            ).toBe(STAT * 1.5);
        });

        it('a start-of-round defence shield reads the holder’s standing defence modifier', () => {
            expect(firstFigure(side, 'shield-applied', [roundDefenceShield()])).toBe(STAT);
            expect(
                firstFigure(side, 'shield-applied', [roundDefenceShield(), standing('defense')])
            ).toBe(STAT * 1.5);
        });
    }
);
