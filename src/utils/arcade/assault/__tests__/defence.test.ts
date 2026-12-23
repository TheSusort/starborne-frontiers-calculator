import { describe, expect, it } from 'vitest';
import {
    DEATH_SECONDS,
    GRAZE_POINTS,
    HIT_GRACE,
    PLAYER_HULL,
    PLAYER_SHIELD,
    ROLL_COOLDOWN,
    ROLL_SECONDS,
    SHIELD_DELAY,
    SHIELD_RECHARGE,
} from '../constants';
import { assaultResult, hurtPlayer, runOver, untouchable } from '../sim';
import { AWAY, ofKind, orb, quiet, run, still, tick } from './helpers';

describe('shield and hull', () => {
    it('takes a hit on the shield first and spills the rest onto the hull', () => {
        const s = quiet();
        hurtPlayer(s, 10);
        expect([s.player.shield, s.player.hull]).toEqual([PLAYER_SHIELD - 10, PLAYER_HULL]);
        expect(ofKind(s.events, 'player-hit')[0].shielded).toBe(true);
        s.player.invulnerable = 0;
        s.events.length = 0;
        hurtPlayer(s, PLAYER_SHIELD);
        expect([s.player.shield, s.player.hull]).toEqual([0, PLAYER_HULL - 10]);
        expect(ofKind(s.events, 'player-hit')[0].shielded).toBe(false);
    });

    it('recharges only after the delay, up to its maximum', () => {
        const s = quiet();
        hurtPlayer(s, 30);
        run(s, SHIELD_DELAY - 0.1);
        expect(s.player.shield).toBe(PLAYER_SHIELD - 30);
        run(s, 1.1);
        expect(s.player.shield).toBeCloseTo(PLAYER_SHIELD - 30 + SHIELD_RECHARGE, 0);
        run(s, 5);
        expect(s.player.shield).toBe(PLAYER_SHIELD);
    });

    it('gives a grace period after a hit', () => {
        const s = quiet();
        hurtPlayer(s, 5);
        hurtPlayer(s, 5);
        expect(s.player.shield).toBe(PLAYER_SHIELD - 5);
        run(s, HIT_GRACE - 0.05);
        hurtPlayer(s, 5);
        expect(s.player.shield).toBe(PLAYER_SHIELD - 5);
        run(s, 0.1);
        hurtPlayer(s, 5);
        expect(s.player.shield).toBe(PLAYER_SHIELD - 10);
    });

    it('is hit by an orb on the ship', () => {
        const s = quiet();
        orb(s);
        const events = tick(s);
        expect(ofKind(events, 'player-hit')).toHaveLength(1);
        expect(s.enemyShots).toEqual([]);
        expect(s.player.shield).toBe(PLAYER_SHIELD - 14);
    });
});

describe('roll and Bastion', () => {
    it('rolls, cools down and reports the roll once', () => {
        const s = quiet();
        expect(ofKind(tick(s, { roll: 1 }), 'roll')).toEqual([{ kind: 'roll', dir: 1 }]);
        expect(untouchable(s)).toBe(true);
        expect(ofKind(tick(s, { roll: -1 }), 'roll')).toEqual([]);
        run(s, ROLL_SECONDS + 0.01);
        expect(untouchable(s)).toBe(false);
        run(s, ROLL_COOLDOWN - ROLL_SECONDS);
        expect(ofKind(tick(s, { roll: -1 }), 'roll')).toHaveLength(1);
    });

    it.each([
        ['a roll', 'lance' as const],
        ['Bastion', 'bastion' as const],
    ])('cannot be hurt during %s and reflects shots at the enemy', (_name, ability) => {
        const s = quiet({ ability });
        if (ability === 'bastion') s.player.abilityTime = 3;
        else s.player.roll = 0.5;
        hurtPlayer(s, 500);
        expect(s.player.hull).toBe(s.player.maxHull);
        const e = still(s, 'heavy', 0, 0, -50);
        orb(s);
        const events = tick(s, { at: AWAY });
        expect(ofKind(events, 'reflect')).toHaveLength(1);
        expect(s.enemyShots).toEqual([]);
        expect(s.shots[0]).toMatchObject({ owner: 'reflected', damage: 24 });
        run(s, 0.6, { at: AWAY });
        expect(e.maxHp - e.hp).toBe(24);
    });

    it('reflects from further out in Bastion than in a roll', () => {
        const reflected = (bastion: boolean) => {
            const s = quiet({ ability: 'bastion' });
            if (bastion) s.player.abilityTime = 3;
            else s.player.roll = 0.5;
            orb(s, { x: s.player.x + 3.8 });
            return ofKind(tick(s), 'reflect').length;
        };
        expect([reflected(true), reflected(false)]).toEqual([1, 0]);
    });

    it('rams a fighter in Bastion and is not hurt', () => {
        const s = quiet({ ability: 'bastion' });
        s.player.abilityTime = 3;
        still(s, 'fighter', s.player.x, s.player.y, 0);
        const events = tick(s);
        expect(ofKind(events, 'kill')).toHaveLength(1);
        expect(ofKind(events, 'player-hit')).toEqual([]);
    });
});

describe('contact', () => {
    it('hurts both ships, but leaves a heavy standing', () => {
        for (const [kind, survives] of [
            ['fighter', false],
            ['heavy', true],
        ] as const) {
            const s = quiet();
            const e = still(s, kind, s.player.x, s.player.y, 0);
            const events = tick(s);
            expect(ofKind(events, 'player-hit'), kind).toHaveLength(1);
            expect(s.enemies.includes(e), kind).toBe(survives);
        }
    });
});

describe('graze', () => {
    it('pays once per shot', () => {
        const s = quiet();
        orb(s, { x: s.player.x + 1.6 });
        const events = run(s, 0.2);
        expect(ofKind(events, 'graze')).toHaveLength(1);
        expect(s.score).toBe(GRAZE_POINTS);
        expect(s.grazes).toBe(1);
        expect(s.player.shield).toBe(PLAYER_SHIELD);
    });

    it('does not count a shot passing wide or one far from the plane', () => {
        const s = quiet();
        orb(s, { x: s.player.x + 2.5 });
        orb(s, { x: s.player.x + 1.6, z: -5 });
        expect(ofKind(tick(s), 'graze')).toEqual([]);
    });
});

describe('death', () => {
    const dying = () => {
        const s = quiet({ ability: 'bastion' });
        s.player.shield = 0;
        s.player.hull = 1;
        return s;
    };

    it('plays the death stage out before the run is over', () => {
        const s = dying();
        s.painted = [still(s, 'drone').id];
        hurtPlayer(s, 50);
        expect(s.stage).toBe('dead');
        expect(s.player.hull).toBe(0);
        expect(s.painted).toEqual([]);
        expect(ofKind(s.events, 'player-dead')).toHaveLength(1);
        expect(runOver(s)).toBe(false);
        let steps = 0;
        while (!runOver(s) && steps < 5000) {
            tick(s);
            steps++;
        }
        expect(s.stageAge).toBeGreaterThanOrEqual(DEATH_SECONDS);
        // Slowed at first, so it takes longer in real steps than in game time.
        expect(steps).toBeGreaterThan(DEATH_SECONDS * 120);
    });

    it('takes no more damage, input or score from grazes once dead', () => {
        const s = dying();
        hurtPlayer(s, 50);
        const x = s.player.x;
        orb(s, { x: x + 1.6 });
        const events = run(s, 1, { nx: 1, roll: 1 });
        expect(s.player.x).toBe(x);
        expect(events).toEqual([]);
    });

    it('reports the run', () => {
        const s = quiet();
        Object.assign(s, { score: 12.7, sector: 2, kills: 4, grazes: 3, bossesDown: 1 });
        s.time = 61.9;
        expect(assaultResult(s)).toEqual({
            score: 12,
            sector: 3,
            kills: 4,
            grazes: 3,
            bestMultiplier: 1,
            bossesDown: 1,
            seconds: 61,
        });
    });
});
