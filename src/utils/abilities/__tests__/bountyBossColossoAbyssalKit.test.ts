import { describe, it, expect } from 'vitest';
import { buildShipAbilities } from '../buildShipAbilities';
import { bossShip, npcShip } from '../../../constants/bountyBosses';
import { BUFFS } from '../../../constants/buffs';
import { UNREMOVABLE_STATUSES } from '../../combat/cheatDeathBuffs';
import { canonicaliseSkillSubject, classifyEnemyEffect } from '../../skillTextParser';
import { MANUAL_BUFF_ADDITIONS } from '../../dataUpdate/buffDataOverrides';
import { parseBuffEffects, isStackable } from '../../calculators/buffParser';
import type { Ability, ShipSkills } from '../../../types/abilities';

const abilitiesOf = (skills: ShipSkills, name: string): Ability[] =>
    skills.slots.find((s) => s.slot === name)?.abilities ?? [];

const noMarkedGate = {
    subject: 'enemy-debuff-holder-count',
    derivable: true,
    buffName: 'Marked',
    countComparator: 'eq',
    countThreshold: 0,
};

describe('Abyssal General Colosso kit (Lv33)', () => {
    const skills = buildShipAbilities(bossShip('colosso', 33)!);
    const active = abilitiesOf(skills, 'active');
    const charged = abilitiesOf(skills, 'charged');

    it('is immune to control and charge loss, and not to damage over time', () => {
        expect(skills).toMatchObject({ controlImmune: true, chargeLossImmune: true });
        expect(skills.dotImmune).toBeUndefined();
    });

    it('keeps the Lv32 boss DoT immunity and 100% shield penetration', () => {
        expect(buildShipAbilities(bossShip('colosso', 32)!).dotImmune).toBe(true);
        expect(bossShip('colosso', 32)!.baseStats.shieldPenetration).toBe(100);
        expect(bossShip('colosso', 33)!.baseStats.shieldPenetration).toBe(0);
    });

    it.each([
        ['active', 200],
        ['charged', 225],
    ])('%s hits for %i% of his defence', (slot, pct) => {
        const abilities = abilitiesOf(skills, slot);
        expect(abilities.find((a) => a.type === 'damage')!.config).toMatchObject({
            multiplier: 0,
        });
        expect(abilities.find((a) => a.type === 'additional-damage')!.config).toMatchObject({
            stat: 'defense',
            pct,
        });
    });

    it.each([
        ['active', active],
        ['charged', charged],
    ])('%s removes Marked from its targets and never inflicts it', (_slot, abilities) => {
        const removal = abilities.filter((a) => a.type === 'remove-target-status');
        expect(removal).toHaveLength(1);
        expect(removal[0].config).toMatchObject({ buffName: 'Marked' });
        expect(
            abilities.some(
                (a) =>
                    a.type === 'debuff' &&
                    a.config.type === 'debuff' &&
                    a.config.buffName === 'Marked'
            )
        ).toBe(false);
    });

    it.each([
        ['active', active],
        ['charged', charged],
    ])(
        '%s grants Hacking Up III to all allies for 1 turn only when no enemy is Marked',
        (_s, abilities) => {
            const grants = abilities.filter((a) => a.type === 'buff');
            expect(grants).toHaveLength(1);
            expect(grants[0]).toMatchObject({
                target: 'all-allies',
                conditions: [noMarkedGate],
                config: { buffName: 'Hacking Up III', duration: 1 },
            });
        }
    );

    it('mints no defence-penetration modifier: the 50% is the stat', () => {
        const modifiers = skills.slots.flatMap((s) =>
            s.abilities.filter(
                (a) => a.config.type === 'modifier' && a.config.channel === 'defensePenetration'
            )
        );
        expect(modifiers).toEqual([]);
        expect(bossShip('colosso', 33)!.baseStats.defensePenetration).toBe(50);
    });

    it('gains Defense Up III and Taunt for 2 turns when an ally is destroyed', () => {
        const passive = abilitiesOf(skills, 'passive');
        for (const buffName of ['Defense Up III', 'Taunt']) {
            const grants = passive.filter(
                (a) => a.config.type === 'buff' && a.config.buffName === buffName
            );
            expect(grants).toHaveLength(1);
            expect(grants[0]).toMatchObject({
                target: 'self',
                trigger: 'on-ally-destroyed',
                config: { duration: 2 },
            });
        }
    });
});

describe('Abyssal Major Grand kit (Lv135)', () => {
    const skills = buildShipAbilities(npcShip('major-grand', 135)!);
    const under2 = { subject: 'self-debuff', countComparator: 'lte', countThreshold: 1 };
    const twoPlus = { subject: 'self-debuff', countComparator: 'gte', countThreshold: 2 };
    const gates = (a: Ability) =>
        a.conditions.map(({ subject, countComparator, countThreshold }) => ({
            subject,
            countComparator,
            countThreshold,
        }));

    it('active: under 2 own debuffs Hacking Up III, an 80% hit and Marked; 2+ cleanse and Security Up II', () => {
        const rows = abilitiesOf(skills, 'active').map((a) => [
            a.type,
            a.config.type === 'buff' || a.config.type === 'debuff' ? a.config.buffName : undefined,
            gates(a),
        ]);
        expect(rows).toEqual([
            ['buff', 'Hacking Up III', [under2]],
            ['damage', undefined, [under2]],
            ['debuff', 'Marked', [under2]],
            ['cleanse', undefined, [twoPlus]],
            ['buff', 'Security Up II', [twoPlus]],
        ]);
        const hit = abilitiesOf(skills, 'active').find((a) => a.type === 'damage')!;
        expect(hit.config).toMatchObject({ multiplier: 80 });
    });

    it('passive: its own death cleanses 3 debuffs from all allies', () => {
        const cleanse = abilitiesOf(skills, 'passive').find((a) => a.type === 'cleanse')!;
        expect(cleanse).toMatchObject({
            target: 'all-allies',
            trigger: 'on-destroyed',
            config: { count: 3 },
        });
    });

    it('passive: "At the end of each round" strikes every enemy holding Kill Command at end of round', () => {
        const strike = abilitiesOf(skills, 'passive').find((a) => a.type === 'damage')!;
        expect(strike).toMatchObject({
            target: 'all-enemies',
            trigger: 'end-of-round',
            config: { multiplier: 160 },
        });
        expect(strike.conditions).toMatchObject([
            { subject: 'enemy-debuff', buffName: 'Kill Command' },
        ]);
    });

    it('has no charged slot abilities', () => {
        expect(abilitiesOf(skills, 'charged')).toEqual([]);
    });
});

describe('Lv124 Major Grand keeps its own gates', () => {
    it('still pairs the two sentences', () => {
        const active = abilitiesOf(buildShipAbilities(npcShip('major-grand', 124)!), 'active');
        expect(active.filter((a) => a.conditions.length > 0)).toHaveLength(5);
    });
});

describe('canonicaliseSkillSubject with an own name', () => {
    it('rewrites the own name, his and a bare he; leaves another unit named', () => {
        expect(
            canonicaliseSkillSubject(
                'Major Grand deals 80% of his defense, then he gains X. It grants General Colosso a shield. When Major Grand dies.',
                'Abyssal Major Grand'
            )
        ).toBe(
            'This Unit deals 80% of its defense, then it gains X. It grants General Colosso a shield. When this Unit dies.'
        );
    });

    it('does nothing to the name without an own name; The Boss still rewrites', () => {
        expect(canonicaliseSkillSubject('Major Grand deals damage. The Boss acts.')).toBe(
            'Major Grand deals damage. This Unit acts.'
        );
    });
});

describe('Enrage Damage V and Kill Command (statuses)', () => {
    it('Enrage Damage V is +10% outgoing, stackable and unremovable, like Enrage Damage III', () => {
        const def = BUFFS.find((b) => b.name === 'Enrage Damage V')!;
        expect(def).toMatchObject({ type: 'buff', description: '+10% Outgoing Damage, Stackable' });
        expect(parseBuffEffects(def.name, def.description)).toEqual({ outgoingDamage: 10 });
        expect(isStackable(def.description)).toEqual({ stackable: true, maxStacks: undefined });
        expect(UNREMOVABLE_STATUSES.has('Enrage Damage V')).toBe(true);
        expect(MANUAL_BUFF_ADDITIONS.find((b) => b.name === def.name)).toEqual(def);
    });

    it('Colosso inflicts Kill Command once per charged cast, as a round-length timed debuff', () => {
        const charged = abilitiesOf(buildShipAbilities(bossShip('colosso', 33)!), 'charged');
        const inflicts = charged.filter(
            (a) => a.config.type === 'debuff' && a.config.buffName === 'Kill Command'
        );
        expect(inflicts).toHaveLength(1);
        expect(inflicts[0]).toMatchObject({
            target: 'enemy-highest-attack',
            config: { duration: 1, application: 'inflict' },
        });
    });

    it('Kill Command is an unremovable debuff', () => {
        const def = BUFFS.find((b) => b.name === 'Kill Command')!;
        expect(def.type).toBe('debuff');
        expect(classifyEnemyEffect('Kill Command')).toBe('debuff');
        expect(UNREMOVABLE_STATUSES.has('Kill Command')).toBe(true);
        expect(MANUAL_BUFF_ADDITIONS.find((b) => b.name === def.name)).toEqual(def);
    });
});
