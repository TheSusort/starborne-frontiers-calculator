import { describe, expect, it } from 'vitest';
import {
    ASSIST_SPREAD,
    ASSAULT_STEP,
    BIG_TARGET_LOCKS,
    CRIT_MULTIPLIER,
    LOCK_SLOTS,
    MISSILE_DAMAGE,
    SALVO_COOLDOWN,
    SHOT_DAMAGE,
    SHOT_LIFE,
    SHOT_SPEED,
    SIDE_GUN_SHARE,
    TARGET_RANGE,
    WING_DAMAGE,
} from '../constants';
import { chaseAim, targetOnRay } from '../sim';
import {
    AWAY,
    bareFight,
    bossOf,
    bullet,
    fight,
    kill,
    ofKind,
    quiet,
    run,
    still,
    tick,
} from './helpers';

describe('cannons', () => {
    it('fires at the fire interval, from alternating muzzles', () => {
        const s = quiet({ guns: true });
        s.player.fireIn = 0;
        const muzzles: number[] = [];
        for (let i = 0; i < 120; i++) {
            if (ofKind(tick(s, { at: AWAY }), 'shot').length === 0) continue;
            muzzles.push(s.player.muzzle);
        }
        expect(muzzles.length).toBeGreaterThanOrEqual(9);
        expect(muzzles.length).toBeLessThanOrEqual(11);
        expect(muzzles.every((m, i) => i === 0 || m !== muzzles[i - 1])).toBe(true);
    });

    it('damages what it is pointed at', () => {
        const s = quiet({ guns: true });
        s.loadout.damage = 1;
        const e = still(s, 'heavy', 4, 3);
        s.player.fireIn = 0;
        const events = [];
        for (let i = 0; i < 60 && e.hp === e.maxHp; i++) events.push(...tick(s, { at: e }));
        expect(e.maxHp - e.hp).toBe(SHOT_DAMAGE);
        expect(ofKind(events, 'hit')[0]).toMatchObject({ crit: false, enemy: 'heavy' });
    });

    it('crits for the multiplier', () => {
        const s = quiet({ guns: true });
        s.loadout.damage = 1;
        s.loadout.critChance = 1;
        s.player.fireIn = 0;
        tick(s, { at: AWAY });
        expect(s.shots[0]).toMatchObject({ crit: true, damage: SHOT_DAMAGE * CRIT_MULTIPLIER });
    });

    it('adds a pair of weaker angled shots per side gun', () => {
        const s = quiet({ guns: true });
        s.loadout.damage = 1;
        s.loadout.sideGuns = 2;
        s.player.fireIn = 0;
        tick(s, { at: { x: 0, y: 0, z: -70 } });
        expect(s.shots).toHaveLength(5);
        const side = SHOT_DAMAGE * SIDE_GUN_SHARE;
        expect(s.shots.filter((b) => b.damage === side)).toHaveLength(4);
        const vx = s.shots.map((b) => b.vx);
        expect(Math.min(...vx)).toBeLessThan(s.shots[0].vx - 10);
        expect(Math.max(...vx)).toBeGreaterThan(s.shots[0].vx + 10);
    });

    it('stops at the first enemy without pierce', () => {
        const s = quiet();
        const a = still(s, 'heavy', 0, 0, -40);
        const b = still(s, 'heavy', 0, 0, -60);
        bullet(s, { x: 0, y: 0, z: -30 }, 10, { vz: -230 });
        run(s, 0.3);
        expect([a.hp, b.hp]).toEqual([a.maxHp - 10, b.maxHp]);
        expect(s.shots).toEqual([]);
    });

    it('goes through as many further enemies as it pierces', () => {
        const s = quiet();
        const line = [-40, -60, -80].map((z) => still(s, 'heavy', 0, 0, z));
        bullet(s, { x: 0, y: 0, z: -30 }, 10, { vz: -230, pierce: 1 });
        run(s, 0.4);
        expect(line.map((e) => e.maxHp - e.hp)).toEqual([10, 10, 0]);
    });

    it('hits each of two overlapping enemies only once', () => {
        const s = quiet();
        const a = still(s, 'heavy', 0, 0, -50);
        const b = still(s, 'heavy', 1, 0, -50);
        bullet(s, { x: 0.5, y: 0, z: -30 }, 10, { vz: -230, pierce: 2 });
        run(s, 0.1);
        expect([a.maxHp - a.hp, b.maxHp - b.hp]).toEqual([10, 10]);
    });

    it('dies out just past the range it can be aimed at', () => {
        const reach = SHOT_LIFE * SHOT_SPEED;
        expect(reach).toBeGreaterThan(TARGET_RANGE);
        const s = quiet();
        const far = still(s, 'heavy', 0, 0, -reach - 20);
        bullet(s, { x: 0, y: 0, z: 0 }, 10, { vz: -SHOT_SPEED, life: SHOT_LIFE });
        run(s, 1, { at: AWAY });
        expect(far.hp).toBe(far.maxHp);
        expect(s.shots).toEqual([]);
    });

    it('pushes what it hits critically back off its path, and lets it slide back', () => {
        const at = (crit: boolean, seconds: number) => {
            const s = quiet();
            const e = still(s, 'heavy', 0, 0, -60);
            const station = { x: 0, y: 0, z: -60 };
            e.path = {
                entry: [station, station, station, station],
                entrySeconds: 0,
                holdSeconds: 100,
                sway: { ax: 0, ay: 0, wx: 0, wy: 0, phase: 0, phaseY: 0 },
                exit: station,
                exitSeconds: 1,
            };
            bullet(s, e, 1, { crit });
            run(s, seconds);
            return e.z;
        };
        expect(at(false, 0.05)).toBe(-60);
        expect(at(true, 0.05)).toBeLessThan(-60.1);
        expect(at(true, 1)).toBeCloseTo(-60, 2);
    });

    it('lets the wingmen fire on the nearest enemy', () => {
        const s = quiet({ wingmen: 2 });
        const e = still(s, 'heavy', 3, 0, -50);
        const events = run(s, 2.2, { at: AWAY });
        expect(ofKind(events, 'hit').length).toBeGreaterThan(2);
        expect((e.maxHp - e.hp) % WING_DAMAGE).toBe(0);
        expect(e.hp).toBeLessThan(e.maxHp);
    });
});

describe('aim assist', () => {
    const ray = (s: ReturnType<typeof quiet>, x: number, y: number, z: number) => ({
        eye: chaseAim(s, 0, 0).eye,
        aim: { x, y, z },
    });

    it('picks the target nearest the ray, not the nearest in depth', () => {
        const s = quiet();
        const near = still(s, 'drone', 2.5, 0, -30);
        const onRay = still(s, 'drone', 0, 0, -80);
        const input = ray(s, onRay.x, onRay.y, onRay.z);
        expect(targetOnRay(s, input, 0.05)?.id).toBe(onRay.id);
        expect(targetOnRay(s, ray(s, near.x, near.y, near.z), 0.05)?.id).toBe(near.id);
    });

    it('returns nothing when the ray passes wide', () => {
        const s = quiet();
        still(s, 'drone', 30, 0, -60);
        expect(targetOnRay(s, ray(s, 0, 0, -70), ASSIST_SPREAD)).toBeNull();
    });

    it('never picks a shielded boss, or one still arriving', () => {
        const s = fight();
        const boss = bossOf(s);
        s.enemies = [boss];
        const input = ray(s, boss.x, boss.y, boss.z);
        expect(targetOnRay(s, input, ASSIST_SPREAD)).toBeNull();
        s.boss!.exposed = true;
        expect(targetOnRay(s, input, ASSIST_SPREAD)).toBe(boss);
        s.stage = 'warning';
        expect(targetOnRay(s, input, ASSIST_SPREAD)).toBeNull();
    });

    it('leaves what is out of range alone, but never the boss', () => {
        const s = quiet();
        const far = still(s, 'fighter', 0, 0, -TARGET_RANGE - 1);
        expect(targetOnRay(s, ray(s, 0, 0, far.z), ASSIST_SPREAD)).toBeNull();
        far.z = -TARGET_RANGE + 1;
        expect(targetOnRay(s, ray(s, 0, 0, far.z), ASSIST_SPREAD)).toBe(far);
        const open = bareFight();
        const boss = bossOf(open);
        boss.z = -TARGET_RANGE - 15;
        const input = ray(open, boss.x, boss.y, boss.z);
        expect(targetOnRay(open, input, ASSIST_SPREAD)).toBe(boss);
    });

    it('ignores enemies not yet entered and ones already at the ship', () => {
        const s = quiet();
        const waiting = still(s, 'drone', 0, 0, -60);
        waiting.age = -1;
        still(s, 'drone', 0, 0, -2);
        expect(targetOnRay(s, ray(s, 0, 0, -60), ASSIST_SPREAD)).toBeNull();
    });
});

describe('locks and salvo', () => {
    it('paints one lock on a small target and BIG_TARGET_LOCKS on a big one', () => {
        for (const [kind, locks] of [
            ['drone', 1],
            ['fighter', 1],
            ['heavy', BIG_TARGET_LOCKS],
        ] as const) {
            const s = quiet();
            const e = still(s, kind, 0, 0, -60);
            const events = run(s, 1.2, { at: e, paint: true });
            expect(e.locks, kind).toBe(locks);
            expect(s.painted, kind).toEqual(Array(locks).fill(e.id));
            expect(ofKind(events, 'lock').map((l) => l.count)).toHaveLength(locks);
        }
    });

    it('stops at the slot limit', () => {
        const s = quiet();
        const heavies = [0, 1, 2].map((i) => still(s, 'heavy', i * 14 - 14, 0, -60));
        for (const e of heavies) run(s, 1, { at: e, paint: true });
        expect(s.painted).toHaveLength(LOCK_SLOTS);
    });

    it('launches one missile per lock on release, then cools down', () => {
        const s = quiet();
        const e = still(s, 'heavy', 0, 0, -60);
        run(s, 1, { at: e, paint: true });
        const first = tick(s, { at: e });
        expect(ofKind(first, 'salvo')).toEqual([{ kind: 'salvo', count: BIG_TARGET_LOCKS }]);
        expect(s.painted).toEqual([]);
        expect(e.locks).toBe(0);
        run(s, 0.2, { at: AWAY });
        expect(s.missiles).toHaveLength(BIG_TARGET_LOCKS);
        expect(s.missiles.every((m) => m.damage === MISSILE_DAMAGE)).toBe(true);
        run(s, 0.3, { at: e, paint: true });
        expect(s.painted).toEqual([]);
        run(s, SALVO_COOLDOWN, { at: e, paint: true });
        expect(s.painted.length).toBeGreaterThan(0);
    });

    it('hits with every missile', () => {
        const s = quiet();
        const e = still(s, 'heavy', 6, 2, -60);
        run(s, 1, { at: e, paint: true });
        const events = run(s, 3, { at: AWAY });
        expect(ofKind(events, 'missile-hit')).toHaveLength(BIG_TARGET_LOCKS);
        expect(e.maxHp - e.hp).toBe(BIG_TARGET_LOCKS * MISSILE_DAMAGE);
    });

    it('drops locks on a target that dies before release', () => {
        const s = quiet();
        const e = still(s, 'drone', 0, 0, -60);
        run(s, 0.2, { at: e, paint: true });
        bullet(s, e, 1e6);
        run(s, 2 * ASSAULT_STEP, { at: AWAY, paint: true });
        expect(s.painted).toEqual([]);
    });

    it('retargets a missile whose target dies', () => {
        const s = quiet();
        const first = still(s, 'drone', 0, 0, -60);
        run(s, 0.2, { at: first, paint: true });
        tick(s, { at: AWAY });
        const second = still(s, 'heavy', 12, 4, -60);
        first.hp = 0;
        tick(s, { at: AWAY });
        expect(s.missiles[0].targetId).toBe(second.id);
        run(s, 3, { at: AWAY });
        expect(second.hp).toBe(second.maxHp - MISSILE_DAMAGE);
    });

    it('splashes enemies near the impact only with blast', () => {
        const hpLost = (blast: number) => {
            const s = quiet();
            s.loadout.missileBlast = blast;
            const target = still(s, 'heavy', 0, 0, -60);
            const beside = still(s, 'heavy', 10, 0, -60);
            run(s, 0.05, { at: target, paint: true });
            run(s, 3, { at: AWAY });
            return [target.maxHp - target.hp, beside.maxHp - beside.hp];
        };
        expect(hpLost(0)).toEqual([MISSILE_DAMAGE, 0]);
        const [direct, splash] = hpLost(10);
        expect(direct).toBe(MISSILE_DAMAGE);
        expect(splash).toBeCloseTo(MISSILE_DAMAGE * 0.6);
    });

    it('pays each further kill of a salvo 50% more, and starts over with the next salvo', () => {
        const s = quiet();
        const salvo = () => {
            const drones = [-8, 0, 8].map((x) => still(s, 'drone', x, 0, -60));
            for (const e of drones) run(s, 0.1, { at: e, paint: true });
            s.combo = 0;
            s.multiplier = 1;
            const kills = ofKind(run(s, 2, { at: AWAY }), 'kill');
            return kills.map((k) => [k.salvo, k.points]);
        };
        const paid = [
            [1, 100],
            [2, 150],
            [3, 200],
        ];
        expect(salvo()).toEqual(paid);
        expect(salvo()).toEqual(paid);
        expect(s.stats).toMatchObject({ salvos: 2, bestSalvo: 3 });
    });

    it('pays no salvo bonus for cannon kills', () => {
        const s = quiet();
        const kills = [0, 1].map(() => ofKind(kill(s, still(s, 'drone')), 'kill')[0]);
        expect(kills.map((k) => [k.salvo, k.points])).toEqual([
            [0, 100],
            [0, 100],
        ]);
    });

    it('spaces the missiles of a salvo as the game asks', () => {
        const launchedAfter = (stagger: number, seconds: number) => {
            const s = quiet();
            s.salvoStagger = stagger;
            const e = still(s, 'heavy', 0, 0, -60);
            run(s, 1, { at: e, paint: true });
            run(s, seconds, { at: AWAY });
            return BIG_TARGET_LOCKS - s.launching.length;
        };
        expect(launchedAfter(0.125, 0.01)).toBe(1);
        expect(launchedAfter(0.125, 0.3)).toBe(3);
        expect(launchedAfter(0.05, 0.3)).toBe(4);
    });
});

describe('leading a moving target', () => {
    it('still lands assisted shots on a crossing enemy under Stasis', () => {
        const s = quiet({ ability: 'stasis' });
        s.player.abilityTime = 100;
        const e = still(s, 'drone', -20, 0, -60, 1e6);
        e.path = {
            entry: [
                { x: -20, y: 0, z: -60 },
                { x: -20 / 3, y: 0, z: -60 },
                { x: 20 / 3, y: 0, z: -60 },
                { x: 20, y: 0, z: -60 },
            ],
            entrySeconds: 1.2,
            holdSeconds: 0,
            sway: { ax: 0, ay: 0, wx: 0, wy: 0, phase: 0, phaseY: 0 },
            exit: { x: 0, y: 0, z: 30 },
            exitSeconds: 1,
        };
        // Half a second of hostile time, so it is under way.
        run(s, 3, { at: AWAY });
        s.player.fireIn = 0;
        tick(s, { at: e });
        s.player.fireIn = 1e9;
        const events = run(s, 40 * ASSAULT_STEP, { at: AWAY });
        expect(ofKind(events, 'hit')).toHaveLength(1);
    });

    it('lands the same assisted shot without Stasis', () => {
        const s = quiet({ guns: true });
        const e = still(s, 'drone', -6, 0, -60, 1e6);
        for (let i = 0; i < 60; i++) {
            e.vx = 20;
            e.x += 20 * ASSAULT_STEP;
            s.player.fireIn = i === 0 ? 0 : 1e9;
            tick(s, { at: e });
        }
        expect(e.hp).toBeLessThan(e.maxHp);
    });
});
