import { describe, expect, it } from 'vitest';
import {
    ASSAULT_STEP,
    BOSS_PAR_SECONDS,
    BOSS_TIME_BONUS,
    COMBO_BOSS_SHARE,
    COMBO_PER_STEP,
    COMBO_SECONDS,
    MULTIPLIER_MAX,
    POINTS,
    SECTOR_SCORE,
} from '../constants';
import { hurtPlayer } from '../sim';
import {
    bareFight,
    bossOf,
    bullet,
    fight,
    kill,
    nodesOf,
    ofKind,
    quiet,
    run,
    still,
    tick,
} from './helpers';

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

    it.each([
        ['from the middle', 4 * COMBO_PER_STEP + 7, 5, 4],
        ['from the top, however full', MULTIPLIER_MAX * COMBO_PER_STEP - 1, MULTIPLIER_MAX, 7],
        ['and never below one', 3, 1, 1],
    ])('a hit costs one step: %s', (_name, combo, multiplier, after) => {
        const s = quiet();
        Object.assign(s, { combo, multiplier });
        hurtPlayer(s, 1, 'shot');
        expect(s.multiplier).toBe(after);
        expect(ofKind(s.events, 'multiplier-lost')).toHaveLength(after < multiplier ? 1 : 0);
    });

    it('expires the combo when nothing dies in time, but only with something to shoot', () => {
        const s = quiet();
        kill(s, still(s, 'drone'));
        s.combo = COMBO_PER_STEP + 2;
        s.multiplier = 2;
        run(s, COMBO_SECONDS * 2);
        expect(s.combo).toBe(COMBO_PER_STEP + 2);
        still(s, 'heavy', 25, 8, -60, 1e6);
        run(s, COMBO_SECONDS - 0.1);
        expect(s.combo).toBe(COMBO_PER_STEP + 2);
        const events = run(s, 0.2);
        expect([s.combo, s.multiplier]).toEqual([0, 1]);
        expect(ofKind(events, 'multiplier-lost')).toEqual([{ kind: 'multiplier-lost', value: 1 }]);
    });

    it.each(['warning', 'cleared'] as const)('holds the combo during %s', (stage) => {
        const s = quiet();
        s.stage = stage;
        s.combo = 12;
        s.comboTime = COMBO_SECONDS;
        still(s, 'heavy', 25, 8, -60, 1e6);
        run(s, COMBO_SECONDS + 0.5);
        expect(s.combo).toBe(12);
    });
});

describe('the combo in a boss fight', () => {
    it.each([
        ['a node', () => fight(), (s: ReturnType<typeof fight>) => nodesOf(s)[0]],
        ['the core', () => bareFight(), bossOf],
    ])('lives on damage to %s', (_name, begin, pick) => {
        const s = begin();
        const target = pick(s);
        target.hp = target.maxHp = 1e7;
        s.combo = 8;
        for (let i = 0; i < 4; i++) {
            run(s, COMBO_SECONDS - 0.5);
            bullet(s, target, 1);
            tick(s);
        }
        expect(s.combo).toBe(8);
        run(s, COMBO_SECONDS + 0.1);
        expect(s.combo).toBe(0);
    });

    it('grows as the core wears down', () => {
        const s = bareFight();
        const boss = bossOf(s);
        const share = boss.maxHp * COMBO_BOSS_SHARE;
        bullet(s, boss, share * 0.6);
        tick(s);
        expect(s.combo).toBe(0);
        bullet(s, boss, share * 0.5);
        tick(s);
        expect(s.combo).toBe(1);
        bullet(s, boss, share * 3);
        tick(s);
        expect(s.combo).toBe(4);
    });
});

describe('points', () => {
    it('grow with the sector', () => {
        const paid = (sector: number) => {
            const s = quiet();
            s.sector = sector;
            return ofKind(kill(s, still(s, 'drone')), 'kill')[0].points;
        };
        expect(paid(0)).toBe(POINTS.drone);
        expect(paid(5)).toBe(POINTS.drone * (1 + 5 * SECTOR_SCORE));
    });
});

describe('boss time bonus', () => {
    const bossKill = (age: number) => {
        const s = bareFight();
        s.boss!.age = age;
        bossOf(s).hp = 1;
        // One step puts the boss where its flight has it at this age.
        run(s, ASSAULT_STEP);
        return ofKind(kill(s, bossOf(s)), 'kill')[0].points;
    };

    it('drains to nothing over the par time', () => {
        expect(bossKill(0)).toBeCloseTo(POINTS.boss + BOSS_TIME_BONUS, -3);
        expect(bossKill(BOSS_PAR_SECONDS / 2)).toBeCloseTo(POINTS.boss + BOSS_TIME_BONUS / 2, -3);
        expect(bossKill(BOSS_PAR_SECONDS * 2)).toBe(POINTS.boss);
    });
});
