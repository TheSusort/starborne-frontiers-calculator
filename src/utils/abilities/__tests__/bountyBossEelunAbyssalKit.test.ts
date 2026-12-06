import { describe, it, expect } from 'vitest';
import { buildShipAbilities } from '../buildShipAbilities';
import { bossShip, npcShip } from '../../../constants/bountyBosses';
import type { Ability, ShipSkills } from '../../../types/abilities';

const abilitiesOf = (skills: ShipSkills, name: string): Ability[] =>
    skills.slots.find((s) => s.slot === name)?.abilities ?? [];

const acidicDecayIII = (duration: number) => ({
    type: 'dot',
    dotType: 'corrosion',
    tier: 9,
    stacks: 1,
    duration,
    family: 'Acidic Decay',
    unremovable: true,
});

describe('Abyssal Eelun Naphula kit (Lv33)', () => {
    const skills = buildShipAbilities(bossShip('eelun', 33)!);

    it('is immune to control and charge loss', () => {
        expect(skills.controlImmune).toBe(true);
        expect(skills.chargeLossImmune).toBe(true);
    });

    it.each(['active', 'charged'])('%s shields every ally for 11% of her max HP', (slot) => {
        const shields = abilitiesOf(skills, slot).filter((a) => a.type === 'shield');
        expect(shields).toHaveLength(1);
        expect(shields[0]).toMatchObject({
            target: 'all-allies',
            trigger: 'on-cast',
            config: { type: 'shield', pct: 11, basis: 'hp' },
        });
    });

    it('the active inflicts Acidic Decay III for 2 turns', () => {
        const dots = abilitiesOf(skills, 'active').filter(
            (a) => a.type === 'dot' && a.conditions.length === 0
        );
        expect(dots).toHaveLength(1);
        expect(dots[0].config).toEqual(acidicDecayIII(2));
    });

    it('the charged inflicts Acidic Decay III for 3 turns and gives other allies an end-of-round action', () => {
        const charged = abilitiesOf(skills, 'charged');
        const dots = charged.filter((a) => a.type === 'dot');
        expect(dots).toHaveLength(1);
        expect(dots[0].config).toEqual(acidicDecayIII(3));
        const grants = charged.filter((a) => a.type === 'extra-action');
        expect(grants).toHaveLength(1);
        expect(grants[0].config).toEqual({
            type: 'extra-action',
            oncePerRound: false,
            endOfRound: true,
            recipients: 'other-allies',
        });
    });

    it('the passive has Enrage Hacking III and the charge grant, and no start-of-round repair', () => {
        const passive = abilitiesOf(skills, 'passive');
        expect(passive.map((a) => a.type).sort()).toEqual(['buff', 'charge']);
        expect(passive.find((a) => a.type === 'buff')).toMatchObject({
            target: 'self',
            trigger: 'end-of-turn',
            config: { buffName: 'Enrage Hacking III' },
        });
    });

    it('the ally-death charge grant resolves once per killing action', () => {
        const charge = abilitiesOf(skills, 'passive').find((a) => a.type === 'charge')!;
        expect(charge).toMatchObject({
            target: 'all-allies',
            trigger: 'on-ally-destroyed',
            oncePerRootCast: 'cast',
            config: { type: 'charge', amount: 1 },
        });
    });
});

describe('ally-death primed Acidic Decay', () => {
    it.each([32, 33])('level %i yields exactly one primed 1-turn copy on the active', (level) => {
        const skills = buildShipAbilities(bossShip('eelun', level)!);
        const dots = abilitiesOf(skills, 'active').filter((a) => a.type === 'dot');
        const primed = dots.filter((a) => a.conditions.length > 0);
        expect(primed).toHaveLength(1);
        expect(primed[0]).toMatchObject({
            trigger: 'on-cast',
            conditions: [{ subject: 'ally-died-since-own-active', derivable: true }],
        });
        expect(primed[0].config).toEqual(acidicDecayIII(1));
        expect(dots).toHaveLength(2);
    });

    it.each([32, 33])('level %i has no on-ally-death inflict from the passive', (level) => {
        const skills = buildShipAbilities(bossShip('eelun', level)!);
        const reactive = abilitiesOf(skills, 'passive').filter(
            (a) => a.type === 'dot' || a.type === 'debuff'
        );
        expect(reactive).toEqual([]);
    });
});

describe('Abyssal Corson kit (Lv135)', () => {
    const skills = buildShipAbilities(npcShip('corson', 135)!);
    const ship = npcShip('corson', 135)!;

    it.each([
        ['active', 6],
        ['charged', 9],
    ])(
        '%s hits for 130 percent of defence, ignoring targeting effects, Corrosion tier %i',
        (slot, tier) => {
            const abilities = abilitiesOf(skills, slot);
            expect(abilities.find((a) => a.type === 'damage')?.config).toMatchObject({
                multiplier: 0,
                ignoresTaunt: true,
                ignoresProvoke: true,
                ignoresConcentrateFire: true,
                ignoresStealth: true,
            });
            expect(abilities.find((a) => a.type === 'additional-damage')?.config).toEqual({
                type: 'additional-damage',
                stat: 'defense',
                pct: 130,
            });
            expect(abilities.find((a) => a.type === 'dot')?.config).toMatchObject({
                dotType: 'corrosion',
                tier,
                duration: 3,
            });
        }
    );

    it('the passive is a 40% ally damage aura and gives Corson no reduction of his own', () => {
        const passive = abilitiesOf(skills, 'passive');
        expect(passive.filter((a) => a.config.type === 'ally-damage-reduction')).toHaveLength(1);
        expect(passive.find((a) => a.config.type === 'ally-damage-reduction')?.config).toEqual({
            type: 'ally-damage-reduction',
            pct: 40,
        });
        expect(passive.filter((a) => a.config.type === 'incoming-reduction')).toEqual([]);
    });

    it('the passive applies Provoke to all enemies at the start of combat, with no landing roll', () => {
        const provokes = abilitiesOf(skills, 'passive').filter(
            (a) => a.config.type === 'debuff' && a.config.buffName === 'Provoke'
        );
        expect(provokes).toHaveLength(1);
        expect(provokes[0]).toMatchObject({
            target: 'all-enemies',
            trigger: 'start-of-round',
            config: { duration: 1, application: 'apply', oncePerCombat: true },
        });
    });

    it('skips defenders on both slots', () => {
        expect(ship.activeTarget).toBe('front-skip-defenders');
        expect(ship.chargedTarget).toBe('front-skip-defenders');
    });

    it('the charged skill gains Taunt for 2 turns before the hit', () => {
        const charged = abilitiesOf(skills, 'charged');
        const taunt = charged.findIndex(
            (a) => a.config.type === 'buff' && a.config.buffName === 'Taunt'
        );
        const hit = charged.findIndex((a) => a.type === 'damage');
        expect(taunt).toBeGreaterThanOrEqual(0);
        expect(taunt).toBeLessThan(hit);
        expect(charged[taunt].config).toMatchObject({ duration: 2 });
    });
});

describe('Abyssal Beleth kit (Lv135)', () => {
    const skills = buildShipAbilities(npcShip('beleth', 135)!);
    const order = (slot: string) => abilitiesOf(skills, slot).map((a) => a.type);

    it('the active cleanses 2 debuffs, then buffs, then repairs 20% of her max HP, all allies', () => {
        const active = abilitiesOf(skills, 'active');
        expect(order('active')).toEqual(['cleanse', 'buff', 'buff', 'heal']);
        expect(active.every((a) => a.target === 'all-allies')).toBe(true);
        expect(active[0].config).toMatchObject({ count: 2 });
        expect(active.slice(1, 3).map((a) => a.config)).toMatchObject([
            { buffName: 'Defense Up II', duration: 1 },
            { buffName: 'Attack Up II', duration: 1 },
        ]);
        expect(active[3].config).toMatchObject({ pct: 20, basis: 'hp' });
    });

    it('the charged adds 2 charges to all allies, then buffs, then repairs 30%', () => {
        const charged = abilitiesOf(skills, 'charged');
        expect(order('charged')).toEqual(['charge', 'buff', 'buff', 'heal']);
        expect(charged.every((a) => a.target === 'all-allies')).toBe(true);
        expect(charged[0]).toMatchObject({ trigger: 'on-cast', config: { amount: 2 } });
        expect(charged.slice(1, 3).map((a) => a.config)).toMatchObject([
            { buffName: 'Defense Up III', duration: 2 },
            { buffName: 'Attack Up III', duration: 2 },
        ]);
        expect(charged[3].config).toMatchObject({ pct: 30, basis: 'hp' });
    });
});

describe('Abyssal Sitri kit (Lv135)', () => {
    it('parses identically to Lv124', () => {
        const strip = (s: ShipSkills) =>
            JSON.parse(JSON.stringify(s.slots), (k, v) => (k === 'id' ? undefined : v));
        expect(strip(buildShipAbilities(npcShip('sitri', 135)!))).toEqual(
            strip(buildShipAbilities(npcShip('sitri', 124)!))
        );
    });
});
