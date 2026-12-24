import { nextRandom } from '../rng';
import { addScore, dropPickup, gainCharge, hurtPlayer } from './combat';
import {
    ARENA_X,
    ARENA_Y,
    BEHIND_Z,
    CRUISE_SPEED,
    GRAZE_POINTS,
    PLAYER_RADIUS,
    RING_CHAIN_CHARGE,
    RING_POINTS,
    RINGS_PER_STRING,
} from './constants';
import { difficultyAt, loopAt, sectorAt } from './sectors';
import { addBeam, addRock, spawnEnemy } from './spawn';
import { again } from './targeting';
import type { AssaultState, Beam, ContractKind, Fork, Ring } from './types';

/** How far the black hole drags the ship off the pointer, at `time`. */
export function gravityPull(time: number): { x: number; y: number } {
    const surge = Math.max(0, Math.sin(time * 0.5)) ** 2;
    return { x: 4.5 * surge * Math.sin(time * 0.13 + 1), y: 2.2 * surge };
}

/** How much harder it pulls under the 'storm' contract. */
const STORM_PULL = 2.2;

/** The pull on the ship right now; it bends hostile shots the same way. */
export function pullNow(s: AssaultState): { x: number; y: number } {
    if (sectorAt(s.sector).hazard !== 'gravity' || s.stage === 'cleared') return { x: 0, y: 0 };
    const pull = gravityPull(s.time);
    const k = s.contract === 'storm' ? STORM_PULL : 1;
    return { x: pull.x * k, y: pull.y * k };
}

export function graze(s: AssaultState, points: number, x: number, y: number): void {
    s.grazes++;
    addScore(s, points);
    gainCharge(s, 0.012);
    s.events.push({ kind: 'graze', x, y });
}

// ----------------------------------------------------------------------------- rocks and weather

/** Spawns one of the sector's hazards and returns the seconds until its next. */
function spawnHazard(s: AssaultState): number {
    const p = s.player;
    const spread = () => nextRandom(s) * 2 - 1;
    switch (sectorAt(s.sector).hazard) {
        case 'asteroids': {
            const r = 1.6 + nextRandom(s) ** 2 * 4;
            addRock(s, {
                x: spread() * (ARENA_X + 5),
                y: spread() * (ARENA_Y + 3),
                z: -230,
                r,
                vx: spread() * 2.5,
                vy: spread() * 1.5,
            });
            return 0.45;
        }
        case 'spars': {
            const horizontal = nextRandom(s) < 0.6;
            // Half of them are aimed at where the ship is, so sitting still never works.
            const aimed = nextRandom(s) < 0.5;
            const reach = horizontal ? ARENA_Y - 1 : ARENA_X - 2;
            s.spars.push({
                id: s.nextId++,
                axis: horizontal ? 'horizontal' : 'vertical',
                at: aimed ? (horizontal ? p.y : p.x) : spread() * reach,
                z: -240,
                half: 1.3,
                resolved: false,
            });
            return 2.6;
        }
        case 'lightning': {
            const aimed = nextRandom(s) < 0.6;
            const x = aimed ? p.x : spread() * ARENA_X;
            const y = aimed ? p.y : spread() * ARENA_Y;
            strike(s, x, y, 1.15, 0.32, 20);
            return 1.9;
        }
        case 'gravity':
        case 'none':
            return 60;
    }
}

/** Marks (x, y) of the ship's plane for a bolt of lightning. */
export function strike(
    s: AssaultState,
    x: number,
    y: number,
    warn: number,
    burn: number,
    damage: number,
    owner = 0
): void {
    addBeam(s, {
        from: { x: x * 2.4 + (nextRandom(s) * 2 - 1) * 25, y: 46, z: -150 },
        x,
        y,
        vx: 0,
        vy: 0,
        warn,
        burn,
        r: 1.7,
        damage,
        fromBoss: false,
        owner,
    });
}

function stepRocks(s: AssaultState, dt: number, travel: number): void {
    const p = s.player;
    const d = difficultyAt(s.sector);
    for (const a of s.asteroids) {
        a.flash = Math.max(0, a.flash - dt * 7);
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.z += travel;
        if (a.hp > 0 && Math.hypot(a.x - p.x, a.y - p.y, a.z) < a.r + PLAYER_RADIUS) {
            hurtPlayer(s, 18 * d.damage, 'rock');
            a.hp = 0;
        }
        if (a.hp > 0) continue;
        s.events.push({ kind: 'rock-broken', x: a.x, y: a.y, z: a.z, r: a.r });
        addScore(s, 50);
        gainCharge(s, 0.006);
        if (nextRandom(s) < 0.35) dropPickup(s, 'shard', a);
    }
    s.asteroids = s.asteroids.filter((a) => a.hp > 0 && a.z < BEHIND_Z);
}

function stepSpars(s: AssaultState, travel: number): void {
    const p = s.player;
    for (const spar of s.spars) {
        spar.z += travel;
        if (spar.resolved || spar.z < 0) continue;
        spar.resolved = true;
        if (s.stage === 'dead') continue;
        const off = Math.abs((spar.axis === 'horizontal' ? p.y : p.x) - spar.at);
        if (off < spar.half + PLAYER_RADIUS * 0.8) {
            hurtPlayer(s, 24 * difficultyAt(s.sector).damage, 'spar');
        } else if (off < spar.half + 1.8) graze(s, GRAZE_POINTS * 2, p.x, p.y);
    }
    s.spars = s.spars.filter((b) => b.z < BEHIND_Z + 10);
}

// ---------------------------------------------------------------------------------------- rings

const RING_RADIUS = 2.9;
const RING_GAP = 40;

/** Lays a string of rings where flying it costs something: out along the arena's edge, from side
 *  to side, or straight through it corner to corner, past rocks, spars or guards of its own. */
function spawnRings(s: AssaultState): void {
    const { hazard } = sectorAt(s.sector);
    const shape = Math.floor(nextRandom(s) * 3);
    const a = nextRandom(s) * Math.PI * 2;
    const dir = nextRandom(s) < 0.5 ? -1 : 1;
    const last = RINGS_PER_STRING - 1;
    for (let i = 0; i <= last; i++) {
        const t = i / last;
        let x = Math.cos(a + dir * i * 0.62) * 10.6;
        let y = Math.sin(a + dir * i * 0.62) * 5.4;
        if (shape === 1) {
            x = (i % 2 === 0 ? dir : -dir) * 7.5;
            y = Math.sin(a) * 4.5 + (t - 0.5) * 3;
        } else if (shape === 2) {
            x = dir * (t * 2 - 1) * 10.5;
            y = Math.cos(t * Math.PI) * 5 * Math.sign(Math.sin(a) || 1);
        }
        const ring: Ring = {
            id: s.nextId++,
            x,
            y,
            z: -215 - i * RING_GAP,
            r: RING_RADIUS,
            result: 0,
            place: i + 1,
            of: RINGS_PER_STRING,
        };
        s.rings.push(ring);
        if (i % 2 === 0) continue;
        if (hazard === 'asteroids') {
            // A boulder grinds past the hoop on the side the string comes from.
            const r = 3.4;
            const from = x > 0 ? -1 : 1;
            addRock(s, { x: x + from * (RING_RADIUS + r + 0.4), y, z: ring.z, r });
        } else if (hazard === 'spars') {
            const above = y > 0 ? -1 : 1;
            s.spars.push({
                id: s.nextId++,
                axis: 'horizontal',
                at: y + above * (RING_RADIUS + 1.5),
                z: ring.z,
                half: 1.3,
                resolved: false,
            });
        } else {
            // A guard that holds station on the line and shoots down it.
            const at = { x: x * 1.25, y: y * 1.25, z: -62 };
            spawnEnemy(
                s,
                'drone',
                { x: at.x * 3, y: at.y * 3 + 10, z: -190 },
                {
                    entry: [
                        { x: at.x * 3, y: at.y * 3 + 10, z: -190 },
                        { x: at.x * 2, y: at.y * 2 + 4, z: -140 },
                        { x: at.x * 1.2, y: at.y * 1.2, z: -90 },
                        at,
                    ],
                    entrySeconds: 2.2,
                    holdSeconds: 2.6,
                    sway: { ax: 1.5, ay: 1, wx: 2.2, wy: 2.9, phase: i, phaseY: i },
                    exit: { x: at.x * 3, y: at.y * 2 + 8, z: BEHIND_Z + 8 },
                    exitSeconds: 1.6,
                },
                i * 0.3,
                'single',
                2.6
            );
        }
    }
}

function stepRings(s: AssaultState, travel: number): void {
    const p = s.player;
    for (const ring of s.rings) {
        ring.z += travel;
        if (ring.result !== 0 || ring.z < 0 || s.stage === 'dead') continue;
        if (Math.hypot(ring.x - p.x, ring.y - p.y) >= ring.r) {
            ring.result = -1;
            // Only a string the pilot was on is a miss worth telling.
            if (s.ringChain > 0 && ring.place > 1) s.events.push({ kind: 'ring-missed' });
            s.ringChain = 0;
            continue;
        }
        ring.result = 1;
        s.ringChain = ring.place === 1 ? 1 : s.ringChain + 1;
        addScore(s, RING_POINTS * s.ringChain);
        gainCharge(s, 0.03);
        s.events.push({ kind: 'ring', chain: s.ringChain });
        if (s.ringChain < ring.of) continue;
        gainCharge(s, RING_CHAIN_CHARGE);
        s.events.push({ kind: 'ring-chain' });
        s.ringChain = 0;
    }
    s.rings = s.rings.filter((r) => r.z < BEHIND_Z);
}

// ----------------------------------------------------------------------------------------- fork

const FORK_Z = -330;
/** What the first round of sectors offers, and what every later one does. */
const EASY_CONTRACTS: readonly ContractKind[] = ['swarm', 'storm', 'elite', 'bare'];
const HARD_CONTRACTS: readonly ContractKind[] = ['swarm', 'elite', 'bare'];

/** The gates at the start of the sector, drawn from the drafts' stream; the first sector has
 *  none. */
export function makeFork(s: AssaultState): Fork | null {
    if (s.sector === 0) return null;
    // A branch of the stream, not a draw from it: entering a sector again finds the same fork and
    // leaves the drafts to come alone.
    const stream = { rngState: (s.draftRng ^ 0x9e3779b1) >>> 0 };
    const offered = (loopAt(s.sector) > 0 ? HARD_CONTRACTS : EASY_CONTRACTS).filter(
        (kind) => kind !== 'storm' || sectorAt(s.sector).hazard !== 'none'
    );
    const contract = offered[Math.floor(nextRandom(stream) * offered.length)];
    const side = nextRandom(stream) < 0.5 ? -1 : 1;
    return { z: FORK_Z, x: 7.6, y: 0.4, r: 5, contract, side, resolved: false };
}

/** Seconds from the start of a sector until its fork is behind the ship. */
export const FORK_SECONDS = -FORK_Z / CRUISE_SPEED;

function stepFork(s: AssaultState, travel: number): void {
    const { fork, player: p } = s;
    if (!fork) return;
    fork.z += travel;
    if (fork.z > BEHIND_Z) s.fork = null;
    if (fork.resolved || fork.z < 0) return;
    fork.resolved = true;
    const taken = Math.hypot(p.x - fork.side * fork.x, p.y - fork.y) < fork.r;
    if (taken) {
        s.contract = fork.contract;
        s.stats.contracts++;
    }
    s.events.push({ kind: 'fork-taken', contract: s.contract });
}

// ----------------------------------------------------------------------------------------- step

/** The hazards keep coming in a boss fight, but thinned out by this. */
const BOSS_PACE = 3;

export function stepHazards(s: AssaultState, dt: number): void {
    const travel = s.speed * dt;
    if (!s.fork && (s.stage === 'waves' || s.stage === 'boss')) {
        s.hazardIn -= dt;
        if (s.hazardIn <= 0) {
            const pace =
                ((s.stage === 'boss' ? BOSS_PACE : 1) * (s.contract === 'storm' ? 0.5 : 1)) /
                Math.sqrt(difficultyAt(s.sector).fireRate);
            s.hazardIn = again(s.hazardIn, dt, spawnHazard(s) * pace);
        }
    }
    if (s.stage === 'waves') {
        s.ringIn -= dt;
        if (s.ringIn <= 0) {
            s.ringIn = 13 + nextRandom(s) * 5;
            spawnRings(s);
        }
    }
    stepFork(s, travel);
    stepRocks(s, dt, travel);
    stepSpars(s, travel);
    stepRings(s, travel);
}

export function stepBeams(s: AssaultState, dt: number): void {
    const p = s.player;
    const over = (b: Beam) => {
        s.events.push({ kind: 'beam-over', hit: b.hit });
        return false;
    };
    s.beams = s.beams.filter((b) => {
        const warning = b.age < b.warn;
        b.age += dt;
        if (b.fromBoss) {
            const owner = s.enemies.find((e) => e.id === b.owner);
            if (owner) b.from = { x: owner.x, y: owner.y, z: owner.z + owner.rz * 0.9 };
        }
        if (b.age < b.warn) return true;
        if (warning) s.events.push({ kind: 'beam-fire' });
        // Only what lies past the warning burns, and moves.
        const burnt = Math.min(dt, b.age - b.warn);
        b.x += b.vx * burnt;
        b.y += b.vy * burnt;
        if (b.age > b.warn + b.burn) return over(b);
        if (Math.hypot(b.x - p.x, b.y - p.y) < b.r + PLAYER_RADIUS * 0.7) {
            if (hurtPlayer(s, b.damage, b.fromBoss ? 'beam' : 'lightning')) b.hit = true;
        }
        return true;
    });
}
