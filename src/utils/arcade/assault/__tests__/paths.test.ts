import { describe, expect, it } from 'vitest';
import { ASSAULT_STEP, BEHIND_Z, CRUISE_SPEED } from '../constants';
import { pathPoint } from '../paths';
import { SECTORS, sectorAt } from '../sectors';
import { createAssault, stepAssault } from '../sim';
import type { Enemy, FlightPath, FormationId, Vec3 } from '../types';
import { spawnWave } from '../waves';
import { AWAY, hold, quiet, run, still, tick } from './helpers';

const out = (): Vec3 => ({ x: 0, y: 0, z: 0 });
const gap = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

interface Flown {
    sector: number;
    wave: number;
    formation: FormationId;
    enemies: Enemy[];
}

/** Every wave of several runs through three loops of the sectors. */
function waves(): Flown[] {
    const all: Flown[] = [];
    for (let seed = 1; seed <= 6; seed++) {
        const s = createAssault({ seed, ability: 'lance', wingmen: 0 });
        for (s.sector = 0; s.sector < 3 * SECTORS.length; s.sector++) {
            for (s.wave = 0; s.wave < sectorAt(s.sector).waves; s.wave++) {
                s.enemies = [];
                spawnWave(s);
                const { sector, wave, enemies } = s;
                all.push({ sector, wave, formation: s.formation!, enemies });
            }
        }
    }
    return all;
}

const flown = waves();

describe('waves', () => {
    it('never fly the same formation twice running', () => {
        const repeats = flown.filter((w, i) => i > 0 && w.formation === flown[i - 1].formation);
        // A run starts afresh every so often in the list.
        expect(repeats.filter((w) => w.wave > 0)).toEqual([]);
    });

    it('fly every formation, and each sector’s signature there alone', () => {
        const signatures = SECTORS.map((x) => x.signature);
        expect(new Set(signatures).size).toBe(SECTORS.length);
        expect(new Set(flown.map((w) => w.formation)).size).toBe(6 + SECTORS.length);
        SECTORS.forEach((sector, index) => {
            const here = flown.filter((w) => w.sector % SECTORS.length === index);
            const seen = new Set(here.map((w) => w.formation));
            expect(seen, sector.name).toContain(sector.signature);
            for (const other of signatures) {
                if (other !== sector.signature) expect(seen, sector.name).not.toContain(other);
            }
        });
    });

    it('open the same gentle way in every run, and end every sector with heavies', () => {
        const openings = flown.filter((w) => w.sector === 0 && w.wave < 3).map((w) => w.formation);
        expect(new Set(openings).size).toBe(3);
        expect(openings.slice(0, 3)).toEqual(openings.slice(3, 6));
        const last = flown.filter((w) => w.wave === sectorAt(w.sector).waves - 1);
        expect(last.every((w) => w.enemies.some((e) => e.kind === 'heavy'))).toBe(true);
    });

    it('grow with the loops', () => {
        const mean = (loop: number) => {
            const list = flown.filter((w) => Math.floor(w.sector / SECTORS.length) === loop);
            return list.reduce((sum, w) => sum + w.enemies.length, 0) / list.length;
        };
        expect(mean(1)).toBeGreaterThan(mean(0) * 1.1);
        expect(mean(2)).toBeGreaterThan(mean(1) * 1.1);
    });
});

describe('the next wave', () => {
    /** Seconds until the wave after this one comes, with `left` enemies that will not go away. */
    const waited = (left: number, last = false) => {
        const s = quiet();
        s.wave = last ? sectorAt(0).waves : 3;
        s.waveIn = 8;
        for (let i = 0; i < left; i++) still(s, 'heavy', 30 + i * 10, 30, -80, 1e6);
        const { wave } = s;
        let steps = 0;
        while (s.wave === wave && s.stage === 'waves' && steps < 120 * 12) {
            s.hazardIn = s.ringIn = 1e9;
            stepAssault(s, hold(s, { at: AWAY }), ASSAULT_STEP);
            steps++;
        }
        return steps * ASSAULT_STEP;
    };

    it('comes early once two or fewer enemies are left', () => {
        expect(waited(3)).toBeCloseTo(8, 0);
        expect(waited(2)).toBeLessThan(1.2);
        expect(waited(0)).toBeLessThan(1.2);
    });

    it('makes the boss wait for the last of them', () => {
        expect(waited(1, true)).toBeCloseTo(8, 0);
        expect(waited(0, true)).toBeLessThan(1.2);
    });
});

describe('flight paths', () => {
    const enemies = flown.flatMap((w) => w.enemies);
    const paths = [...new Set(enemies.flatMap((e) => (e.path ? [e.path] : [])))];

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
        // A share of them: they are alike by formation.
        paths.filter((_, i) => i % 7 === 0).forEach(sample);
        expect(worst).toBeLessThan(2);
        expect(nearestEnd).toBeGreaterThan(BEHIND_Z);
    });

    it('hides rockfall’s raiders behind their boulders', () => {
        const s = quiet();
        s.sector = SECTORS.findIndex((x) => x.signature === 'rockfall');
        s.wave = 1;
        spawnWave(s);
        const rocks = s.asteroids.map((a) => a.id);
        run(s, 1.2, { at: AWAY });
        const riders = s.enemies.filter((e) => e.age > 1);
        expect(riders.length).toBeGreaterThan(0);
        for (const e of riders) {
            const rock = s.asteroids.find(
                (a) => rocks.includes(a.id) && Math.hypot(a.x - e.x, a.y - e.y) < 1.5
            )!;
            expect(e.z).toBeLessThan(rock.z);
            expect(rock.z - e.z).toBeLessThan(CRUISE_SPEED * 0.2);
        }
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
