import { describe, expect, it } from 'vitest';
import { ABILITIES, abilityOfRole, STASIS_DAMAGE, STASIS_SCALE, SWARM_HEAL } from '../abilities';
import { spawnBoss } from '../boss';
import { ASSAULT_STEP } from '../constants';
import type { AbilityKind } from '../types';
import { AWAY, bullet, kill, ofKind, orb, quiet, run, still, tick } from './helpers';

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
        expect(bastion.player.maxHull).toBe(lance.player.maxHull + 30);
        expect(stasis.loadout.lockSlots).toBe(lance.loadout.lockSlots + 2);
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

    it('Stasis slows the boss nodes on their orbit', () => {
        const swept = (ability: boolean) => {
            const s = quiet({ ability: 'stasis' });
            spawnBoss(s);
            s.stage = 'boss';
            if (ability) s.player.abilityTime = 3;
            const node = s.enemies.find((e) => e.kind === 'node')!;
            const boss = s.enemies.find((e) => e.kind === 'boss')!;
            const angle = () => Math.atan2((node.y - boss.y) / 8, (node.x - boss.x) / 13);
            tick(s);
            const from = angle();
            run(s, 1);
            return Math.abs(angle() - from);
        };
        expect(swept(true)).toBeLessThan(swept(false) * 0.5);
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
