import { describe, expect, it } from 'vitest';
import { FIRE_INTERVAL, SHOT_DAMAGE, WING_INTERVAL } from '../constants';
import { SECTORS } from '../sectors';
import { createAssault, stepAssault } from '../sim';
import type { AssaultEvent, AssaultState, Vec3 } from '../types';
import { spawnWave } from '../waves';
import { AWAY, bareFight, fight, hold, hush, ofKind, orb, quiet, still } from './helpers';

/** The game steps `realDt / n`, so a screen's refresh rate must not change how it plays. */
const STEPS = [1 / 240, 1 / 144, 1 / 120, 1 / 75, 1 / 60];

/** Steps a hushed run for `seconds` at `dt`. */
function runAt(
    s: AssaultState,
    seconds: number,
    dt: number,
    extra: Parameters<typeof hold>[1] = {}
): AssaultEvent[] {
    const events: AssaultEvent[] = [];
    for (let i = 0; i < Math.round(seconds / dt); i++) {
        hush(s);
        stepAssault(s, hold(s, extra), dt);
        events.push(...s.events.splice(0));
    }
    return events;
}

/** The spread of what `measure` reads across the steps, as a share of its mean. */
function spread(measure: (dt: number) => number): number {
    const values = STEPS.map(measure);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return (Math.max(...values) - Math.min(...values)) / Math.abs(mean);
}

describe('any step from 1/240 to 1/60 plays the same', () => {
    it('steering: the ship is where it was at every moment', () => {
        for (const seconds of [0.05, 0.1, 0.25, 0.6]) {
            const x = (dt: number) => {
                const s = quiet();
                s.sector = 3;
                s.time = 2;
                // Rounded, so whole steps of every size end on the same moment.
                runAt(s, seconds, seconds / Math.round(seconds / dt), { nx: 0.8, ny: 0.5 });
                return s.player.x;
            };
            expect(spread(x)).toBeLessThan(0.002);
        }
    });

    it('rates of fire, at any upgrade', () => {
        for (const fireRate of [1, 1.2, 1.7, 2.1]) {
            const shots = (dt: number) => {
                const s = quiet({ guns: true });
                s.loadout.fireRate = fireRate;
                return ofKind(runAt(s, 10, dt, { at: AWAY }), 'shot').length;
            };
            expect(spread(shots)).toBeLessThan(0.02);
            expect(shots(1 / 60)).toBeCloseTo((9.5 * fireRate) / FIRE_INTERVAL, -1);
        }
    });

    it('wingmen, locks and salvos', () => {
        const wings = (dt: number) => {
            const s = quiet({ wingmen: 2 });
            still(s, 'heavy', 0, 0, -50, 1e6);
            runAt(s, 10, dt, { at: AWAY });
            return 1e6 - s.enemies[0].hp;
        };
        expect(spread(wings)).toBeLessThan(0.05);
        expect(wings(1 / 60) / 6).toBeGreaterThan((2 * 8.5) / WING_INTERVAL);
        const locks = (dt: number) => {
            const s = quiet();
            s.loadout.lockSlots = s.loadout.bigLocks = 1000;
            s.loadout.lockInterval = 0.04;
            const e = still(s, 'heavy', 0, 0, -60);
            runAt(s, 3, dt, { at: e, paint: true });
            return s.painted.length;
        };
        expect(spread(locks)).toBeLessThan(0.04);
        const launched = (dt: number) => {
            const s = quiet();
            const e = still(s, 'heavy', 0, 0, -60, 1e9);
            s.launching = Array(40).fill(e.id);
            runAt(s, 1.2, dt, { at: AWAY });
            return 40 - s.launching.length;
        };
        expect(spread(launched)).toBeLessThan(0.05);
    });

    it('shots hit what they cross, however far they fly in one step', () => {
        const hits = (dt: number) => {
            const s = quiet({ guns: true });
            const e = still(s, 'drone', 9, 3, -70, 1e6);
            runAt(s, 6, dt, { at: e });
            return (1e6 - e.hp) / SHOT_DAMAGE;
        };
        expect(spread(hits)).toBeLessThan(0.03);
    });

    it('missiles arrive together', () => {
        const flight = (dt: number) => {
            const s = quiet();
            const e = still(s, 'heavy', 8, 3, -60, 1e9);
            s.launching = [e.id];
            let steps = 0;
            while (e.hp === e.maxHp && steps * dt < 3) {
                runAt(s, dt, dt, { at: AWAY });
                steps++;
            }
            return steps * dt;
        };
        expect(spread(flight)).toBeLessThan(0.06);
    });

    it('a boss’s moves send the same number of shots at the same time', () => {
        for (const [sector, core] of [
            [0, false],
            [1, false],
            [0, true],
            [2, true],
            [3, true],
        ] as const) {
            const fired = (dt: number) => {
                const s = core ? bareFight(sector, { loud: true }) : fight(sector, { loud: true });
                const before = s.nextId;
                runAt(s, 12, dt, { at: AWAY });
                return s.nextId - before;
            };
            expect(spread(fired)).toBeLessThan(0.05);
        }
    });

    it('slow motion takes as much time out', () => {
        const passed = (seconds: number, scale: number, ease: number) => (dt: number) => {
            const s = quiet();
            Object.assign(s, { slowTime: seconds, slowScale: scale, slowEase: ease });
            const n = Math.round(1.5 / dt);
            for (let i = 0; i < n; i++) stepAssault(s, hold(s), 1.5 / n);
            return s.time;
        };
        for (const [seconds, scale, ease] of [
            [0.035, 0.1, 0],
            [0.12, 0.05, 0],
            [0.9, 0.25, 0.35],
        ] as const) {
            expect(spread(passed(seconds, scale, ease))).toBeLessThan(0.003);
        }
        expect(passed(0.035, 0.1, 0)(1 / 60)).toBeCloseTo(1.5 - 0.035 * 0.9, 3);
    });

    it('an enemy flies the same path, and a hostile shot lands or misses alike', () => {
        const at = (dt: number): Vec3 => {
            const s = quiet();
            s.sector = SECTORS.length - 1;
            s.wave = 1;
            spawnWave(s);
            runAt(s, 2.5, dt, { at: AWAY });
            return { ...s.enemies[0] };
        };
        const [first, ...others] = STEPS.map(at);
        for (const { x, y, z } of others) {
            expect(Math.hypot(x - first.x, y - first.y, z - first.z)).toBeLessThan(1.5);
        }
        for (const off of [0.6, 1.1, 1.35, 1.9, 2.3]) {
            const outcome = (dt: number) => {
                const s = quiet();
                orb(s, { x: s.player.x + off, z: -20, vz: 60 });
                const events = runAt(s, 0.6, dt);
                return [ofKind(events, 'player-hit').length, ofKind(events, 'graze').length];
            };
            expect(new Set(STEPS.map((dt) => outcome(dt).join())).size).toBe(1);
        }
    });

    it('a whole sector lasts as long and pays about as much', () => {
        const flown = (dt: number) => {
            const s = createAssault({ seed: 4, ability: 'lance', wingmen: 2 });
            const events: AssaultEvent[] = [];
            for (let t = 0; t < 40; t += dt) {
                s.player.invulnerable = 1;
                stepAssault(s, { ...hold(s), nx: 0, ny: 0, paint: t % 1.2 < 1 }, dt);
                events.push(...s.events.splice(0));
            }
            return ofKind(events, 'kill').length;
        };
        expect(spread(flown)).toBeLessThan(0.25);
    });
});
