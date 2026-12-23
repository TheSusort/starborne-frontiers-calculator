import { describe, expect, it } from 'vitest';
import {
    ASSAULT_STEP,
    CRUISE_SPEED,
    PLAYER_SHIELD,
    RING_CHAIN_CHARGE,
    RING_POINTS,
    RINGS_PER_STRING,
} from '../constants';
import { CONTRACTS } from '../contracts';
import { FORK_SECONDS } from '../hazards';
import { SECTORS } from '../sectors';
import { enterNextSector, gravityPull, stepAssault } from '../sim';
import { spawnEnemy } from '../spawn';
import type { AssaultState, Beam, ContractKind } from '../types';
import { spawnWave } from '../waves';
import { AWAY, bullet, hold, ofKind, orb, quiet, run, still, tick } from './helpers';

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
        expect(count(hazardRun('gravity'))).toEqual([0, 0, 0]);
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

    it('bends hostile shots the way it drags the ship, and nobody else’s', () => {
        const bent = (sector: number) => {
            const s = quiet();
            s.sector = sector;
            s.time = Math.PI;
            const theirs = orb(s, { x: 20, y: -5, z: -60, vz: 40 });
            const mine = bullet(s, { x: 30, y: 0, z: -10 }, 1, { vz: -100 });
            run(s, 0.4, { at: AWAY });
            return [theirs.y + 5, mine.y];
        };
        const [theirs, mine] = bent(sectorOf('gravity'));
        expect(theirs).toBeGreaterThan(0.05);
        expect(mine).toBe(0);
        expect(bent(0)).toEqual([0, 0]);
    });

    it('asteroid hurts only on contact', () => {
        const hitBy = (dx: number) => {
            const s = quiet();
            const rock = { id: 1, vx: 0, vy: 0, r: 2, hp: 100, flash: 0 };
            s.asteroids.push({ ...rock, x: s.player.x + dx, y: s.player.y, z: -20 });
            return ofKind(run(s, 0.5), 'player-hit').map((hit) => hit.cause);
        };
        expect([hitBy(0), hitBy(2.4), hitBy(3.2)]).toEqual([['rock'], ['rock'], []]);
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

    it('holds its fire while a boss is announced', () => {
        const s = quiet();
        s.sector = sectorOf('lightning');
        s.stage = 'warning';
        s.hazardIn = 0;
        stepAssault(s, hold(s), ASSAULT_STEP);
        expect(s.beams).toEqual([]);
    });
});

describe('beams', () => {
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
            owner: 0,
            hit: false,
            ...extra,
        });

    it('is harmless during its warning, then burns once and tells whether it hit', () => {
        const s = quiet();
        beam(s);
        expect(run(s, 0.95)).toEqual([]);
        expect(s.player.shield).toBe(PLAYER_SHIELD);
        const events = run(s, 0.6);
        expect(ofKind(events, 'beam-fire')).toHaveLength(1);
        expect(ofKind(events, 'player-hit').map((hit) => hit.cause)).toEqual(['lightning']);
        expect(ofKind(events, 'beam-over')).toEqual([{ kind: 'beam-over', hit: true }]);
        expect(s.beams).toEqual([]);
    });

    it('misses a ship off its line', () => {
        const s = quiet();
        beam(s, { x: s.player.x + 3 });
        const events = run(s, 1.6);
        expect(ofKind(events, 'player-hit')).toEqual([]);
        expect(ofKind(events, 'beam-over')).toEqual([{ kind: 'beam-over', hit: false }]);
    });

    it('moves only while it burns', () => {
        const s = quiet();
        beam(s, { x: -10, vx: 20, burn: 2 });
        run(s, 0.9);
        expect(s.beams[0].x).toBe(-10);
        run(s, 0.6);
        expect(s.beams[0].x).toBeCloseTo(0, 0);
    });

    it('follows the enemy that fires it', () => {
        const s = quiet();
        const e = still(s, 'node', 12, 5, -80);
        beam(s, { fromBoss: true, owner: e.id });
        tick(s);
        expect(s.beams[0].from).toMatchObject({ x: 12, y: 5 });
    });
});

describe('rings', () => {
    const string = (s: AssaultState, offsets: readonly number[]) =>
        offsets.forEach((dx, i) =>
            s.rings.push({
                id: i + 1,
                x: s.player.x + dx,
                y: s.player.y,
                z: -2 - i * 18,
                r: 2.9,
                result: 0,
                place: i + 1,
                of: offsets.length,
            })
        );

    it('pays more for each in a row, and charges the ability for a full string', () => {
        const s = quiet();
        s.player.charge = 0;
        string(s, [0, 1, 0, -1, 0]);
        const events = run(s, 1.3);
        expect(ofKind(events, 'ring').map((r) => r.chain)).toEqual([1, 2, 3, 4, 5]);
        expect(ofKind(events, 'ring-chain')).toHaveLength(1);
        expect(ofKind(events, 'ring-missed')).toEqual([]);
        expect(s.score).toBe(RING_POINTS * 15);
        expect(s.player.charge).toBeCloseTo(RING_CHAIN_CHARGE + 5 * 0.03);
    });

    it('breaks the string on a miss, and tells once', () => {
        const s = quiet();
        string(s, [0, 0, 9, 0, 0]);
        const events = run(s, 1.3);
        expect(ofKind(events, 'ring').map((r) => r.chain)).toEqual([1, 2, 1, 2]);
        expect(ofKind(events, 'ring-missed')).toHaveLength(1);
        expect(ofKind(events, 'ring-chain')).toEqual([]);
    });

    it('says nothing of a string the pilot never flew', () => {
        const s = quiet();
        string(s, [9, 9, 9]);
        expect(ofKind(run(s, 1), 'ring-missed')).toEqual([]);
    });

    it('lays its strings past something that can hurt, in every sector', () => {
        SECTORS.forEach((sector, index) => {
            const s = quiet();
            s.sector = index;
            s.ringIn = 0;
            stepAssault(s, hold(s), ASSAULT_STEP);
            expect(s.rings, sector.name).toHaveLength(RINGS_PER_STRING);
            const guards = s.enemies.filter((e) => e.fire !== 'none').length;
            expect(s.asteroids.length + s.spars.length + guards, sector.name).toBeGreaterThan(0);
            for (const ring of s.rings) {
                expect(Math.abs(ring.x)).toBeLessThan(14);
                expect(Math.abs(ring.y)).toBeLessThan(7.6);
            }
        });
    });
});

describe('the fork', () => {
    /** Enters the sector after `sector` and flies its fork, through the contract's gate or not. */
    const flyFork = (sector: number, gate: 'contract' | 'plain' | 'between') => {
        const s = quiet();
        s.sector = sector;
        enterNextSector(s);
        const { fork } = s;
        const contract = fork?.contract ?? null;
        if (fork && gate !== 'between') {
            s.player.x = (gate === 'contract' ? fork.side : -fork.side) * fork.x;
            s.player.y = fork.y;
        }
        const events = [...s.events];
        events.push(...run(s, FORK_SECONDS + 0.5));
        return { s, events, contract };
    };

    it('opens every sector but the first', () => {
        expect(quiet().fork).toBeNull();
        for (let sector = 0; sector < 12; sector++) {
            const { events, contract } = flyFork(sector, 'plain');
            expect(ofKind(events, 'fork')).toEqual([{ kind: 'fork', contract }]);
            expect(CONTRACTS[contract!].kind).toBe(contract);
        }
    });

    it.each(['plain', 'between'] as const)('leaves the sector as it is flown %s', (gate) => {
        const { s, events } = flyFork(0, gate);
        expect(ofKind(events, 'fork-taken')).toEqual([{ kind: 'fork-taken', contract: null }]);
        expect([s.contract, s.fork, s.stats.contracts]).toEqual([null, null, 0]);
    });

    it('takes the contract flown through, for this sector only', () => {
        const { s, events, contract } = flyFork(0, 'contract');
        expect(ofKind(events, 'fork-taken')).toEqual([{ kind: 'fork-taken', contract }]);
        expect([s.contract, s.stats.contracts]).toEqual([contract, 1]);
        enterNextSector(s);
        expect(s.contract).toBeNull();
    });

    it('is behind the ship before the first wave', () => {
        const s = quiet();
        enterNextSector(s);
        expect(s.waveIn).toBeGreaterThan(FORK_SECONDS);
        expect(-s.fork!.z / CRUISE_SPEED).toBeCloseTo(FORK_SECONDS);
        const events = [];
        while (s.wave === 0) {
            s.events.length = 0;
            stepAssault(s, hold(s), ASSAULT_STEP);
            events.push(...s.events);
        }
        expect(ofKind(events, 'fork-taken')).toHaveLength(1);
    });

    /** What the forks of `seeds` runs offer in `sector`. */
    const offers = (sector: number, seeds = 60) => {
        const kinds = new Set<ContractKind>();
        for (let seed = 1; seed <= seeds; seed++) {
            const s = quiet({ seed });
            s.sector = sector - 1;
            enterNextSector(s);
            kinds.add(s.fork!.contract);
        }
        return [...kinds].sort();
    };

    it('offers rough skies only where there is weather, and only the hard kinds from loop 2', () => {
        expect(offers(1)).toEqual(['bare', 'elite', 'storm', 'swarm']);
        expect(offers(SECTORS.length)).toEqual(['bare', 'elite', 'swarm']);
        expect(offers(SECTORS.length + 1)).toEqual(['bare', 'elite', 'swarm']);
    });
});

describe('contracts', () => {
    const under = (contract: ContractKind | null, sector = 1) => {
        const s = quiet();
        s.sector = sector;
        s.contract = contract;
        return s;
    };

    it('pay more for everything', () => {
        const paid = (contract: ContractKind | null) => {
            const s = under(contract);
            bullet(s, still(s, 'heavy', 20, 0), 1e6);
            tick(s);
            return s.score;
        };
        for (const { kind, score } of Object.values(CONTRACTS)) {
            expect(score).toBeGreaterThan(1);
            expect(paid(kind) / paid(null)).toBeCloseTo(score, 2);
        }
    });

    it('swarm: half again as many enemies, and more of them shoot', () => {
        const wave = (contract: ContractKind | null) => {
            const s = under(contract);
            spawnWave(s);
            return [s.enemies.length, s.enemies.filter((e) => e.fire !== 'none').length];
        };
        const [plain, armed] = wave(null);
        const [swarm, swarmArmed] = wave('swarm');
        expect(swarm).toBe(Math.ceil(plain * 1.5));
        expect(swarmArmed / swarm).toBeGreaterThan(armed / plain);
    });

    it('storm: hazards twice as often, and a harder pull', () => {
        const rocks = (contract: ContractKind | null) => {
            const s = under(contract);
            s.hazardIn = 0;
            for (let i = 0; i < 480; i++) {
                s.waveIn = s.ringIn = 1e9;
                stepAssault(s, hold(s), ASSAULT_STEP);
            }
            return s.nextId;
        };
        expect(rocks('storm') / rocks(null)).toBeGreaterThan(1.6);
        const pulled = (contract: ContractKind | null) => {
            const s = under(contract, sectorOf('gravity'));
            s.time = Math.PI;
            run(s, 0.5, { nx: 0, ny: 0 });
            return s.player.y;
        };
        expect(pulled('storm')).toBeGreaterThan(pulled(null) + 0.5);
    });

    it('elite: fighters and heavies are tougher and shoot sooner; drones are not', () => {
        for (const kind of ['fighter', 'heavy', 'drone'] as const) {
            const [plain, elite] = [null, 'elite' as const].map((contract) =>
                spawnEnemy(under(contract), kind, { x: 0, y: 0, z: -60 }, null, 0, 'burst')
            );
            const harder = kind !== 'drone';
            expect(elite.maxHp > plain.maxHp, kind).toBe(harder);
            expect(elite.fireIn < plain.fireIn, kind).toBe(harder);
        }
    });

    it('bare: the shield comes back at half its pace', () => {
        const regained = (contract: ContractKind | null) => {
            const s = under(contract);
            s.player.shield = 0;
            s.player.sinceHit = 99;
            run(s, 1);
            return s.player.shield;
        };
        expect(regained('bare')).toBeCloseTo(regained(null) / 2);
    });
});
