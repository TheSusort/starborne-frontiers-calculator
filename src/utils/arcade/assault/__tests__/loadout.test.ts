import { describe, expect, it } from 'vitest';
import {
    ASSAULT_STEP,
    BLAST_SHARE,
    FIRE_INTERVAL,
    MISSILE_DAMAGE,
    PLAYER_SHIELD,
    REFLECT_DAMAGE,
    ROLL_SECONDS,
    SHIELD_DELAY,
    SHOT_DAMAGE,
} from '../constants';
import { hurtPlayer } from '../sim';
import type { AssaultState, Loadout } from '../types';
import { AWAY, bullet, kill, ofKind, orb, quiet, run, still, tick } from './helpers';

/** The fields a test below has changed, which the last one checks against the whole loadout. */
const covered = new Set<string>();

/** What one observable reads with the loadout field left alone, and with it changed. */
function both(patch: Partial<Loadout>, read: (s: AssaultState) => number): [number, number] {
    for (const field of Object.keys(patch)) covered.add(field);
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
        const rolls = (s: AssaultState) =>
            ofKind(run(s, 2.8, { at: AWAY, roll: 1 }), 'roll').length;
        expect(both({ rollCooldown: 0.5 }, rolls)).toEqual([2, 4]);
    });

    it('critChance: how many shots are critical', () => {
        const crits = (s: AssaultState) => {
            s.player.fireIn = 0;
            run(s, 0.3, { at: AWAY });
            return s.shots.filter((b) => b.crit).length;
        };
        const [none, all] = both({ critChance: 1 }, crits);
        expect(none).toBe(0);
        expect(all).toBeGreaterThan(1);
    });

    it('critPierce: critical shots go further, the others do not', () => {
        const pierce = (critChance: number) => (s: AssaultState) => {
            s.loadout.critChance = critChance;
            return firstShot(s).pierce;
        };
        expect(both({ critPierce: 2 }, pierce(1))).toEqual([0, 2]);
        expect(both({ critPierce: 2 }, pierce(0))).toEqual([0, 0]);
    });

    it('sideGuns: more shots at once', () => {
        const shots = (s: AssaultState) => {
            firstShot(s);
            return s.shots.length;
        };
        expect(both({ sideGuns: 1 }, shots)).toEqual([1, 3]);
    });

    it('pierceGain: a shot hits harder for each enemy behind it', () => {
        const last = (s: AssaultState) => {
            const line = [-40, -60].map((z) => still(s, 'heavy', 0, 0, z));
            bullet(s, { x: 0, y: 0, z: -30 }, 10, { vz: -230, pierce: 1 });
            s.player.fireIn = 1e9;
            run(s, 0.4);
            return line[1].maxHp - line[1].hp;
        };
        expect(both({ pierceGain: 0.5 }, last)).toEqual([10, 15]);
    });

    it('revenge: the emptier the hull, the harder the cannons', () => {
        const damage = (share: number) => (s: AssaultState) => {
            s.player.hull = s.player.maxHull * share;
            return firstShot(s).damage / SHOT_DAMAGE;
        };
        expect(both({ revenge: 0.8 }, damage(1))).toEqual([1, 1]);
        const [plain, half] = both({ revenge: 0.8 }, damage(0.5));
        expect(plain).toBe(1);
        expect(half).toBeCloseTo(1.4);
    });

    it('bigLocks: how many one big target carries', () => {
        const locks = (s: AssaultState) => {
            const e = still(s, 'heavy', 0, 0, -60);
            run(s, 1.4, { at: e, paint: true });
            return e.locks;
        };
        expect(both({ bigLocks: 6 }, locks)).toEqual([4, 6]);
    });

    it('lockInterval and salvoCooldown: how fast locks and salvos follow each other', () => {
        const locked = (s: AssaultState) => {
            const e = still(s, 'heavy', 0, 0, -60);
            run(s, 0.32, { at: e, paint: true });
            return e.locks;
        };
        const [slow, fast] = both({ lockInterval: 0.0375 }, locked);
        expect(fast).toBeGreaterThan(slow);
        const wait = (s: AssaultState) => {
            const e = still(s, 'heavy', 0, 0, -60, 1e6);
            run(s, 0.1, { at: e, paint: true });
            tick(s, { at: e });
            let steps = 0;
            while (s.painted.length === 0 && steps < 500) {
                tick(s, { at: e, paint: true });
                steps++;
            }
            return steps * ASSAULT_STEP;
        };
        const [long, short] = both({ salvoCooldown: 0.45 }, wait);
        expect(long / short).toBeCloseTo(2, 0);
    });

    it('missileBlast and chain: a kill blows up in turn', () => {
        const fallen = (s: AssaultState) => {
            s.player.fireIn = 1e9;
            // A row in which each stands within reach of the next alone.
            const row = [0, 1, 2, 3].map((i) => still(s, 'fighter', i * 9, 0, -60, 20));
            run(s, 0.05, { at: row[0], paint: true });
            run(s, 2, { at: AWAY });
            return row.filter((e) => e.hp <= 0).length;
        };
        expect(MISSILE_DAMAGE * BLAST_SHARE).toBeGreaterThan(20);
        expect(both({ missileBlast: 8 }, fallen)).toEqual([1, 2]);
        expect(both({ missileBlast: 8, chain: 1 }, fallen)).toEqual([1, 4]);
        expect(both({ chain: 1 }, fallen)).toEqual([1, 1]);
    });

    it('chargeRate and reflectCharge: what a shot turned back gives', () => {
        const charge = (s: AssaultState) => {
            s.player.charge = 0;
            s.player.roll = ROLL_SECONDS - 0.2;
            orb(s);
            tick(s, { at: AWAY });
            return s.player.charge;
        };
        const [base, double] = both({ chargeRate: 2 }, charge);
        expect(double / base).toBeCloseTo(2);
        const [plain, boosted] = both({ reflectCharge: 0.08 }, charge);
        expect([plain, boosted]).toEqual([base, 0.08]);
    });

    it('lastStands: what would have been the end is not', () => {
        const hull = (s: AssaultState) => {
            hurtPlayer(s, 1e4, 'shot');
            return s.player.hull;
        };
        const [dead, saved] = both({ lastStands: 1 }, hull);
        expect(dead).toBe(0);
        expect(saved).toBeGreaterThan(0);
    });

    it('reflectDamage: what a reflected shot carries', () => {
        const damage = (s: AssaultState) => {
            s.player.roll = 0.5;
            orb(s);
            tick(s, { at: AWAY });
            return s.shots[0].damage;
        };
        expect(both({ reflectDamage: 2 }, damage)).toEqual([REFLECT_DAMAGE, 2 * REFLECT_DAMAGE]);
    });

    it('shieldRegen: how fast the shield returns', () => {
        const regained = (s: AssaultState) => {
            hurtPlayer(s, 39, 'shot');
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

    it('leaves no field untested', () => {
        expect([...covered].sort()).toEqual(Object.keys(quiet().loadout).sort());
    });
});
