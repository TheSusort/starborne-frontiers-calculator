import { describe, expect, it } from 'vitest';
import {
    ASSAULT_STEP,
    COMBO_PER_STEP,
    COUNTER_MISSILES,
    COUNTER_WINDOW,
    CRUISE_SPEED,
    DEATH_SECONDS,
    GRAZE_POINTS,
    HIT_GRACE,
    PLAYER_HULL,
    PLAYER_SHIELD,
    REFLECT_DAMAGE,
    ROLL_COOLDOWN,
    ROLL_GUARD,
    ROLL_SECONDS,
    SHIELD_DELAY,
    SHIELD_RECHARGE,
} from '../constants';
import { assaultResult, deflecting, hurtPlayer, runOver, untouchable } from '../sim';
import { installUpgrade } from '../upgrades';
import { AWAY, ofKind, orb, quiet, run, still, tick } from './helpers';

describe('shield and hull', () => {
    it('takes a hit on the shield first and spills the rest onto the hull', () => {
        const s = quiet();
        hurtPlayer(s, 10, 'shot');
        expect([s.player.shield, s.player.hull]).toEqual([PLAYER_SHIELD - 10, PLAYER_HULL]);
        expect(ofKind(s.events, 'player-hit')[0]).toMatchObject({ shielded: true, cause: 'shot' });
        s.player.invulnerable = 0;
        s.events.length = 0;
        hurtPlayer(s, PLAYER_SHIELD, 'spar');
        expect([s.player.shield, s.player.hull]).toEqual([0, PLAYER_HULL - 10]);
        expect(ofKind(s.events, 'player-hit')[0]).toMatchObject({ shielded: false, cause: 'spar' });
        expect(s.stats.lastHit).toBe('spar');
    });

    it('tells when the shield breaks and when it is whole again, once each', () => {
        const s = quiet();
        hurtPlayer(s, PLAYER_SHIELD, 'shot');
        expect(ofKind(s.events, 'shield-down')).toHaveLength(1);
        s.player.invulnerable = 0;
        s.events.length = 0;
        hurtPlayer(s, 5, 'shot');
        expect(ofKind(s.events, 'shield-down')).toEqual([]);
        const events = run(s, SHIELD_DELAY + PLAYER_SHIELD / SHIELD_RECHARGE + 1);
        expect(ofKind(events, 'shield-up')).toHaveLength(1);
        expect(s.player.shield).toBe(PLAYER_SHIELD);
    });

    it('recharges only after the delay, up to its maximum', () => {
        const s = quiet();
        hurtPlayer(s, 30, 'shot');
        run(s, SHIELD_DELAY - 0.1);
        expect(s.player.shield).toBe(PLAYER_SHIELD - 30);
        run(s, 1.1);
        expect(s.player.shield).toBeCloseTo(PLAYER_SHIELD - 30 + SHIELD_RECHARGE, 0);
        run(s, 5);
        expect(s.player.shield).toBe(PLAYER_SHIELD);
    });

    it('gives a grace period after a hit', () => {
        const s = quiet();
        hurtPlayer(s, 5, 'shot');
        hurtPlayer(s, 5, 'shot');
        expect(s.player.shield).toBe(PLAYER_SHIELD - 5);
        run(s, HIT_GRACE - 0.05);
        hurtPlayer(s, 5, 'shot');
        expect(s.player.shield).toBe(PLAYER_SHIELD - 5);
        run(s, 0.1);
        hurtPlayer(s, 5, 'shot');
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

describe('the roll', () => {
    it('turns, cools down, and reports itself and its return once', () => {
        const s = quiet();
        expect(ofKind(tick(s, { roll: 1 }), 'roll')).toEqual([{ kind: 'roll', dir: 1 }]);
        expect(ofKind(tick(s, { roll: -1 }), 'roll')).toEqual([]);
        const early = run(s, ROLL_COOLDOWN - 0.05);
        expect(ofKind(early, 'roll-ready')).toEqual([]);
        const late = run(s, 0.1);
        expect(ofKind(late, 'roll-ready')).toHaveLength(1);
        expect(ofKind(tick(s, { roll: -1 }), 'roll')).toHaveLength(1);
        expect(s.stats.rolls).toBe(2);
    });

    it('protects and deflects only in its first instants', () => {
        const s = quiet();
        tick(s, { roll: 1 });
        run(s, ROLL_GUARD - 0.05);
        expect([deflecting(s), untouchable(s)]).toEqual([true, true]);
        run(s, 0.1);
        expect(s.player.roll).toBeGreaterThan(0);
        expect([deflecting(s), untouchable(s)]).toEqual([false, false]);
        orb(s, { x: s.player.x });
        expect(ofKind(tick(s), 'player-hit')).toHaveLength(1);
    });

    it('cannot be mashed into lasting protection, even with Reflect twice over', () => {
        const s = quiet();
        s.loadout.rollCooldown = 0.85 ** 2;
        let safe = 0;
        const steps = 120 * 20;
        for (let i = 0; i < steps; i++) {
            tick(s, { roll: 1 });
            if (untouchable(s)) safe++;
        }
        expect(safe / steps).toBeLessThan(0.35);
    });

    it('pauses the shield’s recharge', () => {
        const recharged = (roll: 0 | 1) => {
            const s = quiet();
            s.player.shield = 0;
            s.player.sinceHit = SHIELD_DELAY;
            tick(s, { roll });
            run(s, SHIELD_DELAY - 0.1);
            return s.player.shield;
        };
        expect(recharged(0)).toBeGreaterThan(20);
        expect(recharged(1)).toBe(0);
    });

    it.each([
        ['a roll', 'lance' as const],
        ['Bastion', 'bastion' as const],
    ])('cannot be hurt during %s and reflects shots at the enemy', (_name, ability) => {
        const s = quiet({ ability });
        if (ability === 'bastion') s.player.abilityTime = 3;
        // Past the instant a Counter needs.
        else s.player.roll = ROLL_SECONDS - 0.2;
        expect(hurtPlayer(s, 500, 'shot')).toBe(false);
        expect(s.player.hull).toBe(s.player.maxHull);
        const e = still(s, 'heavy', 0, 0, -50);
        orb(s);
        const events = tick(s, { at: AWAY });
        expect(ofKind(events, 'reflect')).toHaveLength(1);
        expect(ofKind(events, 'counter')).toEqual([]);
        expect(s.enemyShots).toEqual([]);
        expect(s.shots[0]).toMatchObject({ owner: 'reflected', damage: REFLECT_DAMAGE });
        run(s, 0.6, { at: AWAY });
        expect(e.maxHp - e.hp).toBe(REFLECT_DAMAGE);
        expect(s.stats.reflects).toBe(1);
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

describe('the Counter', () => {
    /** Turns back a shot `into` seconds into a roll, with two of three enemies having fired. */
    const parry = (into: number) => {
        const s = quiet();
        const shooters = [-16, 16].map((x) => still(s, 'fighter', x, 0, -60, 500));
        const bystander = still(s, 'fighter', 0, 6, -60, 500);
        tick(s, { roll: 1, at: AWAY });
        run(s, into - 2 * ASSAULT_STEP, { at: AWAY });
        orb(s, { x: s.player.x, from: shooters[0].id });
        orb(s, { x: 40, z: -40, from: shooters[1].id });
        return { s, shooters, bystander, events: tick(s, { at: AWAY }) };
    };

    it('locks everything that has fired and sends a free salvo, at a step of multiplier', () => {
        const { s, shooters, bystander, events } = parry(0.1);
        expect(ofKind(events, 'counter')).toMatchObject([{ count: 2 }]);
        expect(ofKind(events, 'multiplier')).toEqual([{ kind: 'multiplier', value: 2 }]);
        expect(s.stats.counters).toBe(1);
        expect(s.slowTime).toBeGreaterThan(0.2);
        run(s, 0.4, { at: AWAY });
        const launched = [...s.missiles.map((m) => m.targetId), ...s.launching];
        expect(launched).toHaveLength(COUNTER_MISSILES);
        expect(new Set(launched)).toEqual(new Set(shooters.map((e) => e.id)));
        run(s, 2, { at: AWAY });
        expect(shooters.every((e) => e.hp < e.maxHp)).toBe(true);
        // The shot itself flies back at the nearest enemy, which is the bystander.
        expect(bystander.maxHp - bystander.hp).toBe(REFLECT_DAMAGE);
        // The missiles are free: nothing was painted, no salvo was spent.
        expect([s.stats.salvos, s.salvoCooldown]).toEqual([0, 0]);
    });

    it('needs the first instant of the roll', () => {
        expect(ofKind(parry(COUNTER_WINDOW - 0.01).events, 'counter')).toHaveLength(1);
        const late = parry(COUNTER_WINDOW + 0.02);
        expect(ofKind(late.events, 'counter')).toEqual([]);
        expect(ofKind(late.events, 'reflect')).toHaveLength(1);
    });

    it('rewards attack, never defence: neither shield nor hull nor the next roll gain by it', () => {
        const s = quiet();
        for (const id of ['reflect', 'reflect', 'shield', 'boost']) installUpgrade(s, id);
        s.player.shield = 10;
        s.player.hull = 50;
        tick(s, { roll: 1, at: AWAY });
        const { rollCooldown } = s.player;
        orb(s, { x: s.player.x });
        expect(ofKind(tick(s, { at: AWAY }), 'counter')).toHaveLength(1);
        expect([s.player.shield, s.player.hull]).toEqual([10, 50]);
        expect(s.player.rollCooldown).toBeLessThan(rollCooldown);
        expect(rollCooldown - s.player.rollCooldown).toBeLessThan(2 * ASSAULT_STEP);
    });

    it('comes once a roll', () => {
        const { s } = parry(0.05);
        orb(s, { x: s.player.x });
        const events = tick(s, { at: AWAY });
        expect(ofKind(events, 'reflect')).toHaveLength(1);
        expect(ofKind(events, 'counter')).toEqual([]);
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
            expect(
                ofKind(events, 'player-hit').map((hit) => hit.cause),
                kind
            ).toEqual(['ram']);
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

    it('plays the death stage out before the run is over, as the ship drifts to a halt', () => {
        const s = dying();
        s.painted = [still(s, 'drone').id];
        hurtPlayer(s, 50, 'beam');
        expect(s.stage).toBe('dead');
        expect(s.player.hull).toBe(0);
        expect(s.painted).toEqual([]);
        expect(ofKind(s.events, 'player-dead')).toHaveLength(1);
        expect(runOver(s)).toBe(false);
        const speeds = [s.speed];
        let steps = 0;
        while (!runOver(s) && steps < 5000) {
            tick(s);
            speeds.push(s.speed);
            steps++;
        }
        expect(s.stageAge).toBeGreaterThanOrEqual(DEATH_SECONDS);
        // Slowed at first, so it takes longer in real steps than in game time.
        expect(steps).toBeGreaterThan(DEATH_SECONDS * 120);
        expect(speeds[0]).toBe(CRUISE_SPEED);
        expect(speeds.every((v, i) => i === 0 || v <= speeds[i - 1])).toBe(true);
        expect(s.speed).toBe(0);
    });

    it('spends a last stand first', () => {
        const s = dying();
        s.loadout.lastStands = 1;
        hurtPlayer(s, 50, 'shot');
        expect(s.stage).toBe('waves');
        expect(s.player.hull).toBeCloseTo(s.player.maxHull * 0.35);
        expect(s.loadout.lastStands).toBe(0);
        s.player.invulnerable = 0;
        hurtPlayer(s, 1e4, 'shot');
        expect(s.stage).toBe('dead');
    });

    it('takes no more damage, input or score from grazes once dead', () => {
        const s = dying();
        hurtPlayer(s, 50, 'shot');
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
        s.stats.salvos = 5;
        const result = assaultResult(s);
        expect(result).toEqual({
            score: 12,
            sector: 3,
            kills: 4,
            grazes: 3,
            bestMultiplier: 1,
            bossesDown: 1,
            seconds: 61,
            stats: s.stats,
        });
        s.stats.salvos = 6;
        expect(result.stats.salvos).toBe(5);
    });

    it('keeps the multiplier a hit does not reach', () => {
        const s = quiet();
        s.combo = COMBO_PER_STEP * 3 + 2;
        s.multiplier = 4;
        hurtPlayer(s, 1, 'shot');
        expect([s.combo, s.multiplier]).toEqual([COMBO_PER_STEP * 2 + 2, 3]);
        expect(ofKind(s.events, 'multiplier-lost')).toEqual([
            { kind: 'multiplier-lost', value: 3 },
        ]);
    });
});
