import { describe, expect, it } from 'vitest';
import {
    ABILITIES,
    abilityOfRole,
    LANCE_DPS,
    STASIS_DAMAGE,
    STASIS_SCALE,
    SWARM_HEAL,
} from '../abilities';
import { ASSAULT_STEP } from '../constants';
import { chaseAim } from '../sim';
import type { AbilityKind } from '../types';
import {
    AWAY,
    bullet,
    fight,
    kill,
    nodesOf,
    ofKind,
    orb,
    quiet,
    run,
    still,
    tick,
} from './helpers';

const KINDS = Object.keys(ABILITIES) as AbilityKind[];

describe('role mapping', () => {
    it.each([
        ['ATTACKER', 'lance'],
        ['DEFENDER', 'bastion'],
        ['DEFENDER_SECURITY', 'bastion'],
        ['DEBUFFER', 'stasis'],
        ['DEBUFFER_BOMBER', 'stasis'],
        ['SUPPORTER', 'swarm'],
        ['SUPPORTER_BUFFER', 'swarm'],
        ['SOMETHING_ELSE', 'lance'],
        [undefined, 'lance'],
        [null, 'lance'],
    ])('%s flies with %s', (role, ability) => {
        expect(abilityOfRole(role)).toBe(ability);
    });

    it('gives each role its perk', () => {
        const [lance, bastion, stasis, swarm] = (
            ['lance', 'bastion', 'stasis', 'swarm'] as const
        ).map((ability) => quiet({ ability }));
        expect(lance.loadout.damage).toBeGreaterThan(bastion.loadout.damage);
        expect(bastion.player.maxHull).toBe(lance.player.maxHull + 20);
        expect(stasis.loadout.lockSlots).toBe(lance.loadout.lockSlots + 3);
        expect(swarm.loadout.shieldRegen).toBeGreaterThan(lance.loadout.shieldRegen);
    });
});

describe('charge', () => {
    it('grows with kills and grazes, scaled by the charge rate, and announces ready once', () => {
        const s = quiet();
        s.player.charge = 0;
        kill(s, still(s, 'heavy'));
        expect(s.player.charge).toBeCloseTo(0.14);
        s.loadout.chargeRate = 2;
        s.player.charge = 0;
        orb(s, { x: s.player.x + 1.6 });
        run(s, 0.05);
        expect(s.player.charge).toBeCloseTo(0.024);
        s.player.charge = 0.99;
        const events = kill(s, still(s, 'heavy', 20, 0));
        events.push(...kill(s, still(s, 'heavy', 20, 0)));
        expect(s.player.charge).toBe(1);
        expect(ofKind(events, 'ability-ready')).toHaveLength(1);
    });

    it('does not start an ability before it is full', () => {
        const s = quiet();
        s.player.charge = 0.99;
        tick(s, { ability: true });
        expect(s.player.abilityTime).toBe(0);
    });

    it.each(KINDS)('%s starts, spends the charge, gains none while running and ends', (ability) => {
        const s = quiet({ ability });
        s.player.charge = 1;
        const events = tick(s, { at: AWAY, ability: true });
        expect(ofKind(events, 'ability')).toEqual([{ kind: 'ability', ability }]);
        expect(s.player.abilityTime).toBe(ABILITIES[ability].seconds);
        kill(s, still(s, 'heavy', 30, 0));
        expect(s.player.charge).toBe(0);
        const rest = run(s, ABILITIES[ability].seconds + 0.3, { at: AWAY });
        expect(ofKind(rest, 'ability-end')).toEqual([{ kind: 'ability-end', ability }]);
        expect(s.player.abilityTime).toBe(0);
    });
});

describe('ability effects', () => {
    it('Lance burns everything on its line, clears shots and rocks, and silences the cannons', () => {
        const s = quiet({ guns: true });
        s.player.abilityTime = 2;
        s.player.fireIn = 0;
        const front = still(s, 'heavy', 0, -1, -40, 1e5);
        const behind = still(s, 'heavy', 0, -1, -90, 1e5);
        const aside = still(s, 'heavy', 20, -1, -60, 1e5);
        orb(s, { x: 0, y: -1, z: -30 });
        s.asteroids.push({ id: 900, x: 0, y: -1, z: -50, vx: 0, vy: 0, r: 2, hp: 5, flash: 0 });
        const events = run(s, 0.5, { at: { x: 0, y: -1, z: -70 } });
        expect(front.hp).toBeLessThan(1e5 - 300);
        expect(behind.hp).toBeLessThan(1e5 - 300);
        expect(aside.hp).toBe(1e5);
        expect(s.enemyShots).toEqual([]);
        expect(ofKind(events, 'rock-broken')).toHaveLength(1);
        expect(ofKind(events, 'shot')).toEqual([]);
    });

    it('Stasis slows hostile fire and enemies but not the player shots', () => {
        const s = quiet({ ability: 'stasis' });
        s.player.abilityTime = 3;
        const shot = orb(s, { x: 20, z: -50, vz: 40 });
        const mine = bullet(s, { x: 30, y: 0, z: -50 }, 1, { vz: -100 });
        const e = still(s, 'seeker', -20, 0, -100);
        tick(s, { at: AWAY });
        expect(shot.z + 50).toBeCloseTo(40 * ASSAULT_STEP * STASIS_SCALE);
        expect(e.z + 100).toBeCloseTo(48 * ASSAULT_STEP * STASIS_SCALE);
        expect(mine.z + 50).toBeCloseTo(-100 * ASSAULT_STEP);
    });

    it('Stasis adds to the damage enemies take', () => {
        const s = quiet({ ability: 'stasis' });
        s.player.abilityTime = 3;
        const e = still(s, 'heavy');
        bullet(s, e, 10);
        tick(s);
        expect(e.maxHp - e.hp).toBe(10 * STASIS_DAMAGE);
    });

    it('Stasis slows the boss, its nodes and its attacks', () => {
        const flown = (stasis: boolean) => {
            const s = fight(0, { loud: true });
            s.ability = 'stasis';
            if (stasis) s.player.abilityTime = 3;
            const { phase, age } = s.boss!;
            const node = { ...nodesOf(s)[0] };
            run(s, 1, { at: AWAY });
            const moved = Math.hypot(nodesOf(s)[0].x - node.x, nodesOf(s)[0].y - node.y);
            return [s.boss!.phase - phase, s.boss!.age - age, moved];
        };
        const [fast, slow] = [flown(false), flown(true)];
        slow.forEach((v, i) => expect(v).toBeLessThan(fast[i] * 0.4));
    });

    it('Lance bends to the target under the pointer, and stays where it is pointed without one', () => {
        const burnt = (at: { x: number; y: number; z: number }) => {
            const s = quiet();
            s.player.abilityTime = 3;
            const e = still(s, 'drone', 6, 2, -60, 1e6);
            const input = { eye: chaseAim(s, 0, 0).eye, aim: at };
            s.lanceAt = { ...at };
            run(s, 0.8, input);
            return [e.maxHp - e.hp, s.lanceAt.x];
        };
        const target = { x: 6, y: 2, z: -60 };
        // The pointer's ray runs through the drone, but the ship's own line to that point misses it.
        const { eye } = chaseAim(quiet(), 0, 0);
        const k = (-70 - eye.z) / (target.z - eye.z);
        const onRay = {
            x: eye.x + (target.x - eye.x) * k,
            y: eye.y + (target.y - eye.y) * k,
            z: -70,
        };
        const [damage] = burnt(onRay);
        expect(damage).toBeGreaterThan(LANCE_DPS * 0.8 * 0.8);
        const [none, x] = burnt({ x: -30, y: 10, z: -70 });
        expect(none).toBe(0);
        expect(x).toBe(-30);
    });

    it('counts its uses and the seconds it waits', () => {
        const s = quiet();
        s.player.charge = 1;
        run(s, 1.5, { at: AWAY });
        expect(s.stats.readySince).toBeCloseTo(1.5, 1);
        tick(s, { at: AWAY, ability: true });
        run(s, 0.5, { at: AWAY });
        expect(s.stats).toMatchObject({ abilities: 1, readySince: 0 });
        expect(s.stats.readySeconds).toBeCloseTo(1.5, 1);
    });

    it('Swarm repairs the hull and launches missiles at targets on its own', () => {
        const s = quiet({ ability: 'swarm' });
        s.player.hull = 20;
        s.player.charge = 1;
        const e = still(s, 'heavy', 0, 0, -60, 1e5);
        tick(s, { at: AWAY, ability: true });
        expect(s.player.hull).toBe(20 + SWARM_HEAL);
        const events = run(s, 3, { at: AWAY });
        expect(ofKind(events, 'missile-hit').length).toBeGreaterThan(10);
        expect(e.hp).toBeLessThan(1e5);
    });
});
