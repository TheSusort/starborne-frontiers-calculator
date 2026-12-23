import { nextRandom } from '../rng';
import { ARENA_X, ARENA_Y, BOSS_Z, WARNING_SECONDS } from './constants';
import { difficultyAt, sectorAt, type BossPattern } from './sectors';
import type { AssaultState, Beam, Enemy, EnemyShotKind, Vec3 } from './types';
import { smooth, spawnEnemy } from './waves';

export const NODE_COUNT = 4;
const NODE_ORBIT_X = 21;
const NODE_ORBIT_Y = 13;
/** Share of the warning in which the boss overtakes the ship and flies on ahead. */
const OVERTAKE = 0.5;
/** Below this share of its hull the boss is enraged. */
export const ENRAGE_AT = 0.4;

export function fireEnemyShot(
    s: AssaultState,
    from: Vec3,
    targetX: number,
    targetY: number,
    speed: number,
    kind: EnemyShotKind = 'orb'
): void {
    const d = difficultyAt(s.sector);
    const dx = targetX - from.x;
    const dy = targetY - from.y;
    const dz = -from.z;
    const k = (speed * d.shotSpeed) / (Math.hypot(dx, dy, dz) || 1);
    s.enemyShots.push({
        id: s.nextId++,
        kind,
        x: from.x,
        y: from.y,
        z: from.z,
        vx: dx * k,
        vy: dy * k,
        vz: dz * k,
        r: kind === 'orb' ? 0.62 : 0.45,
        damage: (kind === 'orb' ? 14 : 11) * d.damage,
        grazed: false,
    });
}

export function addBeam(s: AssaultState, beam: Omit<Beam, 'id' | 'age'>): void {
    s.beams.push({ ...beam, id: s.nextId++, age: 0 });
    s.events.push({ kind: 'beam-warn' });
}

export const bossEnemy = (s: AssaultState): Enemy | undefined =>
    s.boss ? s.enemies.find((e) => e.id === s.boss?.enemyId) : undefined;

export function spawnBoss(s: AssaultState): void {
    const boss = spawnEnemy(s, 'boss', { x: -5, y: 25, z: 95 }, null);
    s.boss = {
        enemyId: boss.id,
        age: 0,
        orbited: 0,
        exposed: false,
        enraged: false,
        pattern: 0,
        patternAge: 0,
        emitted: 0,
        rest: 1.2,
    };
    for (let i = 0; i < NODE_COUNT; i++) {
        const node = spawnEnemy(s, 'node', boss, null);
        node.orbit = (i / NODE_COUNT) * Math.PI * 2 + Math.PI / 4;
    }
}

/** How long each pattern plays, in seconds. */
const PATTERN_SECONDS: Record<BossPattern, number> = {
    spiral: 4.5,
    volley: 3.2,
    curtain: 4.2,
    bloom: 3.8,
    sweep: 4.4,
    crossfire: 4,
    summon: 1.2,
};

/** Runs `emit` for every shot due by now, `every` seconds apart from the pattern's start. */
function emitEvery(s: AssaultState, every: number, max: number, emit: (i: number) => void) {
    const b = s.boss;
    if (!b) return;
    while (b.emitted < max && b.patternAge >= b.emitted * every) emit(b.emitted++);
}

function playPattern(s: AssaultState, boss: Enemy, pattern: BossPattern): void {
    const b = s.boss;
    if (!b) return;
    const { player: p } = s;
    const rate = Math.min(1.7, difficultyAt(s.sector).fireRate) * (b.enraged ? 1.3 : 1);
    const nose = { x: boss.x, y: boss.y, z: boss.z + 13 };
    const fromBoss = { x: boss.x, y: boss.y, z: boss.z };
    switch (pattern) {
        case 'spiral': {
            const arms = b.enraged ? 3 : 2;
            emitEvery(s, 0.1 / rate, Math.floor(42 * rate), (i) => {
                const reach = 2 + ((i * 0.31) % 12);
                for (let arm = 0; arm < arms; arm++) {
                    const a = i * 0.37 + (arm / arms) * Math.PI * 2;
                    fireEnemyShot(s, nose, Math.cos(a) * reach, Math.sin(a) * reach * 0.62, 44);
                }
            });
            break;
        }
        case 'volley':
            emitEvery(s, 0.09 / rate, Math.floor(33 * rate), (i) => {
                // Nine to a burst, with a breath between bursts.
                if (i % 12 >= 9) return;
                const spread = 1.6;
                fireEnemyShot(
                    s,
                    nose,
                    p.x + (nextRandom(s) - 0.5) * spread,
                    p.y + (nextRandom(s) - 0.5) * spread,
                    64,
                    'needle'
                );
            });
            break;
        case 'curtain':
            emitEvery(s, 1.35 / rate, b.enraged ? 4 : 3, () => {
                // A wall of shots with one hole to fly through.
                const gapX = (nextRandom(s) * 2 - 1) * (ARENA_X - 3);
                const gapY = (nextRandom(s) * 2 - 1) * (ARENA_Y - 2);
                for (let gx = -4; gx <= 4; gx++) {
                    for (let gy = -2; gy <= 2; gy++) {
                        const x = gx * 3.7;
                        const y = gy * 3.7;
                        if (Math.hypot(x - gapX, y - gapY) < 4) continue;
                        fireEnemyShot(s, nose, x, y, 40);
                    }
                }
            });
            break;
        case 'bloom':
            emitEvery(s, 0.55 / rate, Math.floor(6 * rate), (i) => {
                // Rings that close around the ship, then a few shots through the middle.
                if (i % 2 === 1) {
                    for (let k = -1; k <= 1; k++) {
                        fireEnemyShot(s, nose, p.x + k * 1.5, p.y, 56, 'needle');
                    }
                    return;
                }
                const n = 14;
                for (let k = 0; k < n; k++) {
                    const a = (k / n) * Math.PI * 2 + i;
                    fireEnemyShot(s, nose, p.x + Math.cos(a) * 4.4, p.y + Math.sin(a) * 4.4, 42);
                }
            });
            break;
        case 'sweep':
            emitEvery(s, 1.9 / rate, 2, (i) => {
                const dir = i % 2 === 0 ? 1 : -1;
                const lines = b.enraged ? [-4.2, 4.2] : [p.y];
                for (const y of lines) {
                    addBeam(s, {
                        from: fromBoss,
                        x: -dir * (ARENA_X + 2),
                        y,
                        vx: dir * 17,
                        vy: 0,
                        warn: 1,
                        burn: 1.9,
                        r: 1.5,
                        damage: 22,
                        fromBoss: true,
                    });
                }
            });
            break;
        case 'crossfire':
            emitEvery(s, 0.42 / rate, Math.floor(8 * rate), (i) => {
                const a = i * 2.4;
                const off = i % 2 === 0 ? 0 : 4.5;
                addBeam(s, {
                    from: fromBoss,
                    x: p.x + Math.cos(a) * off,
                    y: p.y + Math.sin(a) * off,
                    vx: 0,
                    vy: 0,
                    warn: 0.95,
                    burn: 0.4,
                    r: 1.35,
                    damage: 18,
                    fromBoss: true,
                });
            });
            break;
        case 'summon':
            emitEvery(s, 0.2, b.enraged ? 6 : 4, (i) => {
                const a = i * 1.9;
                spawnEnemy(
                    s,
                    'seeker',
                    { x: boss.x + Math.cos(a) * 10, y: boss.y + Math.sin(a) * 7, z: boss.z },
                    null
                );
            });
            break;
    }
}

/** Moves the boss and its nodes, and plays its patterns. `dt` is hostile time. */
export function stepBoss(s: AssaultState, dt: number): void {
    const b = s.boss;
    const boss = bossEnemy(s);
    if (!b || !boss) return;
    /** The nodes come out of its hull once it has come about. */
    let spread = 1;
    if (s.stage === 'warning') {
        // It thunders over the ship from behind the camera, then comes about to face it.
        const t = s.stageAge / (WARNING_SECONDS - 0.3);
        const ahead = 1 - Math.max(0, 1 - t / OVERTAKE) ** 1.5;
        const back = smooth((t - OVERTAKE) / (1 - OVERTAKE));
        boss.x = -5 + 17 * ahead - 12 * back;
        boss.y = 25 - 8 * ahead - 15.5 * back;
        boss.z = 95 - 300 * ahead + (205 + BOSS_Z) * back;
        spread = back;
    } else {
        b.age += dt;
        const t = b.age;
        const ease = smooth(t / 2);
        const near = b.enraged ? 10 : 0;
        boss.x = ease * 9 * Math.sin(t * 0.42);
        boss.y = 1.5 + ease * 2.6 * Math.sin(t * 0.61);
        boss.z += (BOSS_Z + near - boss.z) * Math.min(1, dt * 1.5);
    }
    b.orbited += dt * 0.55;
    let nodes = 0;
    for (const e of s.enemies) {
        if (e.kind !== 'node') continue;
        nodes++;
        const a = e.orbit + b.orbited;
        e.x = boss.x + Math.cos(a) * NODE_ORBIT_X * spread;
        e.y = boss.y + Math.sin(a) * NODE_ORBIT_Y * spread;
        e.z = boss.z + 11 + Math.sin(a * 2) * 4;
    }
    if (s.stage !== 'boss') return;
    if (nodes === 0 && !b.exposed) {
        b.exposed = true;
        s.events.push({ kind: 'boss-exposed' });
    }
    if (b.exposed && !b.enraged && boss.hp < boss.maxHp * ENRAGE_AT) {
        b.enraged = true;
        s.events.push({ kind: 'boss-enraged' });
    }
    if (b.rest > 0) {
        b.rest -= dt;
        if (b.rest <= 0) {
            b.patternAge = 0;
            b.emitted = 0;
        }
        return;
    }
    const patterns = sectorAt(s.sector).bossPatterns;
    const pattern = patterns[b.pattern % patterns.length];
    playPattern(s, boss, pattern);
    b.patternAge += dt;
    if (b.patternAge >= PATTERN_SECONDS[pattern]) {
        b.pattern++;
        b.rest = b.enraged ? 0.5 : 1.1;
    }
}
