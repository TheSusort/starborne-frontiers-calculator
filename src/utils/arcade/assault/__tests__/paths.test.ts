import { describe, expect, it } from 'vitest';
import { ASSAULT_STEP, BEHIND_Z } from '../constants';
import { sectorAt } from '../sectors';
import { createAssault, stepAssault } from '../sim';
import type { Enemy, FlightPath, Vec3 } from '../types';
import { pathPoint, spawnWave } from '../waves';
import { AWAY, hold, quiet, run, still, tick } from './helpers';

const out = (): Vec3 => ({ x: 0, y: 0, z: 0 });
const gap = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Every enemy any formation spawns over several seeds, sectors and wave slots. */
function spawned(): Enemy[] {
    const all: Enemy[] = [];
    for (let seed = 1; seed <= 6; seed++) {
        for (let sector = 0; sector < 7; sector++) {
            const s = createAssault({ seed, ability: 'lance', wingmen: 0 });
            s.sector = sector;
            for (s.wave = 0; s.wave < sectorAt(sector).waves; s.wave++) spawnWave(s);
            all.push(...s.enemies);
        }
    }
    return all;
}

describe('flight paths', () => {
    const enemies = spawned();
    const paths = [...new Set(enemies.flatMap((e) => (e.path ? [e.path] : [])))];

    it('covers every formation', () => {
        expect(new Set(paths.map((p) => p.holdSeconds))).toEqual(new Set([0, 0.5, 6.5, 5.5, 15]));
        expect(new Set(enemies.map((e) => e.kind))).toEqual(
            new Set(['drone', 'fighter', 'heavy', 'seeker'])
        );
    });

    it('has no jump at the entry, hold or exit joins', () => {
        let worst = 0;
        for (const path of paths) {
            for (const join of [path.entrySeconds, path.entrySeconds + path.holdSeconds]) {
                const before = out();
                const after = out();
                expect(pathPoint(path, join - 1e-6, before)).toBe(true);
                expect(pathPoint(path, join + 1e-6, after)).toBe(true);
                worst = Math.max(worst, gap(before, after));
            }
        }
        expect(worst).toBeLessThan(0.01);
    });

    it('moves less than 2 units per 120 Hz step and ends past the camera', () => {
        let worst = 0;
        let nearestEnd = Infinity;
        const sample = (path: FlightPath) => {
            const prev = out();
            const next = out();
            pathPoint(path, 0, prev);
            let age = ASSAULT_STEP;
            while (pathPoint(path, age, next)) {
                worst = Math.max(worst, gap(prev, next));
                Object.assign(prev, next);
                age += ASSAULT_STEP;
                if (age > 60) throw new Error('a path never ends');
            }
            nearestEnd = Math.min(nearestEnd, prev.z);
        };
        paths.forEach(sample);
        expect(worst).toBeLessThan(2);
        expect(nearestEnd).toBeGreaterThan(BEHIND_Z);
    });

    it('removes every enemy once it has flown past the camera', () => {
        const s = quiet();
        s.player.invulnerable = 1e9;
        spawnWave(s);
        const lastZ = new Map<number, number>();
        for (let i = 0; i < 120 * 20 && s.enemies.length > 0; i++) {
            tick(s, { at: AWAY });
            for (const e of s.enemies) lastZ.set(e.id, e.z);
        }
        expect(s.enemies).toEqual([]);
        expect(lastZ.size).toBeGreaterThan(5);
        expect(Math.min(...lastZ.values())).toBeGreaterThan(0);
    });

    it('removes a seeker that misses the ship', () => {
        const s = quiet();
        const seeker = still(s, 'seeker', 25, 12, -20);
        let lastZ = seeker.z;
        for (let i = 0; i < 120 * 3 && s.enemies.length > 0; i++) {
            // It steers at the ship, so keep it from turning back onto it.
            seeker.vx = 30;
            seeker.vy = 0;
            tick(s, { at: AWAY });
            lastZ = seeker.z;
        }
        expect(s.enemies).toEqual([]);
        expect(lastZ).toBeGreaterThan(BEHIND_Z);
    });

    it('lets the last wave fly out instead of vanishing at the boss warning', () => {
        const s = quiet();
        s.player.invulnerable = 1e9;
        s.wave = sectorAt(0).waves - 1;
        spawnWave(s);
        s.enemies = s.enemies.filter((e) => e.kind === 'heavy');
        run(s, 14, { at: AWAY });
        const heavy = s.enemies[0];
        expect(heavy.z).toBeLessThan(-50);

        s.wave = sectorAt(0).waves;
        s.waveIn = 0;
        // Not `tick`, which would hold the waves back.
        stepAssault(s, hold(s, { at: AWAY }), ASSAULT_STEP);
        expect(s.stage).toBe('warning');
        expect(s.enemies.map((e) => e.id)).toContain(heavy.id);
    });
});
