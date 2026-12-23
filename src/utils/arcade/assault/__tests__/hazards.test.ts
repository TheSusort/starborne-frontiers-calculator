import { describe, expect, it } from 'vitest';
import { ASSAULT_STEP, PLAYER_SHIELD, RING_POINTS } from '../constants';
import { SECTORS } from '../sectors';
import { gravityPull, stepAssault } from '../sim';
import type { AssaultState, Beam } from '../types';
import { bullet, hold, ofKind, quiet, run } from './helpers';

const sectorOf = (hazard: string) => SECTORS.findIndex((x) => x.hazard === hazard);

/** Spawns one hazard in the sector that has `hazard`. */
function hazardRun(hazard: string): AssaultState {
    const s = quiet();
    s.sector = sectorOf(hazard);
    s.waveIn = 1e9;
    s.ringIn = 1e9;
    s.hazardIn = 0;
    stepAssault(s, hold(s), ASSAULT_STEP);
    return s;
}

describe('sector hazards', () => {
    it('spawns each sector its own', () => {
        const count = (s: AssaultState) => [s.asteroids.length, s.spars.length, s.beams.length];
        expect(count(hazardRun('none'))).toEqual([0, 0, 0]);
        expect(count(hazardRun('asteroids'))).toEqual([1, 0, 0]);
        expect(count(hazardRun('spars'))).toEqual([0, 1, 0]);
        expect(count(hazardRun('lightning'))).toEqual([0, 0, 1]);
        expect(ofKind(hazardRun('lightning').events, 'beam-warn')).toHaveLength(1);
    });

    it('drags the ship off the pointer only in the gravity sector', () => {
        const drift = (sector: number) => {
            const s = quiet();
            s.sector = sector;
            s.time = Math.PI;
            run(s, 0.5, { nx: 0, ny: 0 });
            return s.player.y;
        };
        expect(gravityPull(Math.PI).y).toBeGreaterThan(1.5);
        expect(drift(sectorOf('gravity'))).toBeGreaterThan(drift(0) + 0.5);
    });

    it('asteroid hurts only on contact', () => {
        const hitBy = (dx: number) => {
            const s = quiet();
            const rock = { id: 1, vx: 0, vy: 0, r: 2, hp: 100, flash: 0 };
            s.asteroids.push({ ...rock, x: s.player.x + dx, y: s.player.y, z: -20 });
            return ofKind(run(s, 0.5), 'player-hit').length;
        };
        expect([hitBy(0), hitBy(2.4), hitBy(3.2)]).toEqual([1, 1, 0]);
    });

    it('can be shot to pieces', () => {
        const s = quiet();
        s.asteroids.push({ id: 1, x: 20, y: 0, z: -60, vx: 0, vy: 0, r: 2, hp: 10, flash: 0 });
        bullet(s, { x: 20, y: 0, z: -60 }, 10);
        expect(ofKind(run(s, 0.05), 'rock-broken')).toHaveLength(1);
        expect(s.asteroids).toEqual([]);
        expect(s.shots).toEqual([]);
    });

    it('spar hurts in line, pays a near miss and ignores a wide one, once', () => {
        const pass = (axis: 'horizontal' | 'vertical', off: number) => {
            const s = quiet();
            const at = (axis === 'horizontal' ? s.player.y : s.player.x) + off;
            s.spars.push({ id: 1, axis, at, z: -5, half: 1.3, resolved: false });
            const events = run(s, 0.3);
            return [ofKind(events, 'player-hit').length, ofKind(events, 'graze').length];
        };
        for (const axis of ['horizontal', 'vertical'] as const) {
            expect(pass(axis, 0)).toEqual([1, 0]);
            expect(pass(axis, 2.5)).toEqual([0, 1]);
            expect(pass(axis, 4)).toEqual([0, 0]);
        }
    });

    it('rings chain while flown through and break on a miss', () => {
        const s = quiet();
        const ring = (id: number, dx: number, z: number) =>
            s.rings.push({ id, x: s.player.x + dx, y: s.player.y, z, r: 2.9, result: 0 });
        ring(1, 0, -2);
        ring(2, 1, -20);
        ring(3, 8, -40);
        ring(4, 0, -60);
        const events = run(s, 1.1);
        expect(ofKind(events, 'ring').map((r) => r.chain)).toEqual([1, 2, 1]);
        expect(s.score).toBe(RING_POINTS * (1 + 2 + 1));
    });

    const beam = (s: AssaultState, extra: Partial<Beam> = {}) =>
        s.beams.push({
            id: 1,
            from: { x: 0, y: 40, z: -100 },
            x: s.player.x,
            y: s.player.y,
            vx: 0,
            vy: 0,
            warn: 1,
            burn: 0.4,
            age: 0,
            r: 1.5,
            damage: 20,
            fromBoss: false,
            ...extra,
        });

    it('beam is harmless during its warning, then burns once', () => {
        const s = quiet();
        beam(s);
        expect(run(s, 0.95)).toEqual([]);
        expect(s.player.shield).toBe(PLAYER_SHIELD);
        const events = run(s, 0.6);
        expect(ofKind(events, 'beam-fire')).toHaveLength(1);
        expect(ofKind(events, 'player-hit')).toHaveLength(1);
        expect(s.beams).toEqual([]);
    });

    it('beam misses a ship off its line', () => {
        const s = quiet();
        beam(s, { x: s.player.x + 3 });
        expect(ofKind(run(s, 1.6), 'player-hit')).toEqual([]);
    });
});
