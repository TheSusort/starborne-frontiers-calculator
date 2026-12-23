import { describe, expect, it } from 'vitest';
import {
    FIRE_INTERVAL,
    MISSILE_DAMAGE,
    PLAYER_SHIELD,
    SHIELD_DELAY,
    SHOT_DAMAGE,
} from '../constants';
import { hurtPlayer } from '../sim';
import type { AssaultState, Loadout } from '../types';
import { AWAY, kill, ofKind, orb, quiet, run, still, tick } from './helpers';

/** What one observable reads with the loadout field left alone, and with it changed. */
function both(patch: Partial<Loadout>, read: (s: AssaultState) => number): [number, number] {
    const measure = (change: Partial<Loadout>) => {
        const s = quiet({ guns: true });
        s.loadout.damage = 1;
        Object.assign(s.loadout, change);
        return read(s);
    };
    return [measure({}), measure(patch)];
}

const firstShot = (s: AssaultState) => {
    s.player.fireIn = 0;
    tick(s, { at: AWAY });
    return s.shots[0];
};

describe('every loadout field reaches the game', () => {
    it('damage: cannon shots and the Lance', () => {
        expect(both({ damage: 2 }, (s) => firstShot(s).damage)).toEqual([
            SHOT_DAMAGE,
            2 * SHOT_DAMAGE,
        ]);
        const [base, double] = both({ damage: 2 }, (s) => {
            s.player.abilityTime = 3;
            const e = still(s, 'heavy', 0, -1, -50, 1e6);
            run(s, 0.5, { at: e });
            return 1e6 - e.hp;
        });
        expect(double).toBeCloseTo(2 * base);
    });

    it('fireRate: shots per second', () => {
        const [base, fast] = both({ fireRate: 2 }, (s) => {
            s.player.fireIn = 0;
            return ofKind(run(s, 2, { at: AWAY }), 'shot').length;
        });
        expect(base).toBeCloseTo(2 / FIRE_INTERVAL, -1);
        expect(fast / base).toBeGreaterThan(1.8);
    });

    it('pierce: carried by cannon shots', () => {
        expect(both({ pierce: 2 }, (s) => firstShot(s).pierce)).toEqual([0, 2]);
    });

    it('handling: the ship closes on the pointer sooner', () => {
        const [base, quick] = both({ handling: 2 }, (s) => {
            run(s, 0.1, { nx: 1 });
            return s.player.x;
        });
        expect(quick).toBeGreaterThan(base * 1.3);
    });

    it('lockSlots: how many can be painted', () => {
        const painted = (s: AssaultState) => {
            const heavies = [-14, 0, 14].map((x) => still(s, 'heavy', x, 0, -60));
            for (const e of heavies) run(s, 1, { at: e, paint: true });
            return s.painted.length;
        };
        expect(both({ lockSlots: 9 }, painted)).toEqual([6, 9]);
    });

    it('missileDamage: salvo and Swarm missiles', () => {
        const salvo = (s: AssaultState) => {
            s.player.fireIn = 1e9;
            const e = still(s, 'heavy', 0, 0, -60);
            run(s, 0.05, { at: e, paint: true });
            run(s, 2, { at: AWAY });
            return e.maxHp - e.hp;
        };
        expect(both({ missileDamage: 2 }, salvo)).toEqual([MISSILE_DAMAGE, 2 * MISSILE_DAMAGE]);
        const [base, double] = both({ missileDamage: 2 }, (s) => {
            s.ability = 'swarm';
            s.player.abilityTime = 3;
            still(s, 'heavy', 0, 0, -60, 1e6);
            tick(s, { at: AWAY });
            return s.missiles[0].damage;
        });
        expect(double).toBeCloseTo(2 * base);
    });

    it('leech: hull back per kill', () => {
        const hull = (s: AssaultState) => {
            s.player.hull = 50;
            kill(s, still(s, 'drone', 30, 0));
            return s.player.hull;
        };
        expect(both({ leech: 3 }, hull)).toEqual([50, 53]);
    });

    it('rollRadius: how far a roll reflects', () => {
        const reflected = (s: AssaultState) => {
            s.player.roll = 0.5;
            orb(s, { x: s.player.x + 3.8 });
            return ofKind(tick(s), 'reflect').length;
        };
        expect(both({ rollRadius: 4.6 }, reflected)).toEqual([0, 1]);
    });

    it('rollCooldown: how soon the next roll comes', () => {
        const rolls = (s: AssaultState) => ofKind(run(s, 2, { at: AWAY, roll: 1 }), 'roll').length;
        expect(both({ rollCooldown: 0.5 }, rolls)).toEqual([2, 4]);
    });

    it('reflectDamage: what a reflected shot carries', () => {
        const damage = (s: AssaultState) => {
            s.player.roll = 0.5;
            orb(s);
            tick(s, { at: AWAY });
            return s.shots[0].damage;
        };
        expect(both({ reflectDamage: 2 }, damage)).toEqual([24, 48]);
    });

    it('shieldRegen: how fast the shield returns', () => {
        const regained = (s: AssaultState) => {
            hurtPlayer(s, 39);
            run(s, SHIELD_DELAY + 1, { at: AWAY });
            return s.player.shield - (PLAYER_SHIELD - 39);
        };
        const [base, double] = both({ shieldRegen: 28 }, regained);
        expect(double / base).toBeCloseTo(2, 1);
    });

    const collect = (s: AssaultState, kind: 'repair' | 'charge' | 'shard') => {
        const { x, y } = s.player;
        s.pickups.push({ id: 1, kind, x, y, z: 0, vx: 0, vy: 0, vz: 0, age: 0 });
        expect(ofKind(tick(s, { at: AWAY }), 'pickup')).toEqual([{ kind: 'pickup', pickup: kind }]);
        expect(s.pickups).toEqual([]);
    };

    it('repairPower: what a repair pickup heals', () => {
        const hull = (s: AssaultState) => {
            s.player.hull = 50;
            collect(s, 'repair');
            return s.player.hull;
        };
        expect(both({ repairPower: 1.5 }, hull)).toEqual([68, 77]);
    });

    it('pays shards in score and charge pickups in charge', () => {
        const s = quiet();
        s.player.charge = 0;
        collect(s, 'charge');
        expect(s.player.charge).toBeCloseTo(0.25);
        collect(s, 'shard');
        expect(s.score).toBe(10);
    });
});
