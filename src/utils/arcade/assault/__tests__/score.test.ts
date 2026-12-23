import { describe, expect, it } from 'vitest';
import { spawnBoss } from '../boss';
import {
    ASSAULT_STEP,
    BOSS_PAR_SECONDS,
    BOSS_TIME_BONUS,
    COMBO_PER_STEP,
    COMBO_SECONDS,
    MULTIPLIER_MAX,
    POINTS,
} from '../constants';
import { hurtPlayer } from '../sim';
import { kill, ofKind, quiet, run, still } from './helpers';

describe('multiplier', () => {
    it('steps up every COMBO_PER_STEP kills, caps, and multiplies the points', () => {
        const s = quiet();
        const events = [];
        const multipliers = [];
        for (let i = 0; i < COMBO_PER_STEP * (MULTIPLIER_MAX + 1); i++) {
            events.push(...kill(s, still(s, 'drone', 0, 0, -60)));
            multipliers.push(s.multiplier);
        }
        expect(multipliers[COMBO_PER_STEP - 2]).toBe(1);
        expect(multipliers[COMBO_PER_STEP - 1]).toBe(2);
        expect(s.multiplier).toBe(MULTIPLIER_MAX);
        expect(s.bestMultiplier).toBe(MULTIPLIER_MAX);
        expect(ofKind(events, 'multiplier').map((e) => e.value)).toEqual([2, 3, 4, 5, 6, 7, 8]);
        const paid = ofKind(events, 'kill').map((k) => k.points);
        expect(paid[0]).toBe(POINTS.drone);
        expect(paid.at(-1)).toBe(POINTS.drone * MULTIPLIER_MAX);
    });

    it('counts a big target three times', () => {
        const s = quiet();
        kill(s, still(s, 'heavy'));
        expect(s.combo).toBe(3);
    });

    it('halves the combo on a hit', () => {
        const s = quiet();
        s.combo = 21;
        s.multiplier = 5;
        hurtPlayer(s, 1);
        expect([s.combo, s.multiplier]).toEqual([10, 3]);
    });

    it('expires the combo when nothing dies in time', () => {
        const s = quiet();
        kill(s, still(s, 'drone'));
        s.combo = 12;
        run(s, COMBO_SECONDS - 0.1);
        expect(s.combo).toBe(12);
        run(s, 0.2);
        expect([s.combo, s.multiplier]).toEqual([0, 1]);
        expect(s.bestMultiplier).toBe(1);
    });

    it.each(['warning', 'cleared'] as const)('holds the combo during %s', (stage) => {
        const s = quiet();
        s.stage = stage;
        s.combo = 12;
        s.comboTime = COMBO_SECONDS;
        run(s, COMBO_SECONDS + 1);
        expect(s.combo).toBe(12);
    });
});

describe('boss time bonus', () => {
    const bossKill = (age: number) => {
        const s = quiet();
        spawnBoss(s);
        s.stage = 'boss';
        const boss = s.enemies.find((e) => e.kind === 'boss')!;
        s.enemies = [boss];
        s.boss!.exposed = true;
        s.boss!.age = age;
        boss.z = -78;
        boss.hp = 1;
        s.boss!.rest = 100;
        // One step puts the boss where its flight has it at this age.
        run(s, ASSAULT_STEP);
        return ofKind(kill(s, boss), 'kill')[0].points;
    };

    it('drains to nothing over the par time', () => {
        expect(bossKill(0)).toBeCloseTo(POINTS.boss + BOSS_TIME_BONUS, -3);
        expect(bossKill(BOSS_PAR_SECONDS / 2)).toBeCloseTo(POINTS.boss + BOSS_TIME_BONUS / 2, -3);
        expect(bossKill(BOSS_PAR_SECONDS * 2)).toBe(POINTS.boss);
    });
});
