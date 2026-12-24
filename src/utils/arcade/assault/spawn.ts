import { difficultyAt } from './sectors';
import type {
    Asteroid,
    AssaultState,
    Beam,
    Enemy,
    EnemyKind,
    EnemyShotKind,
    FirePattern,
    FlightPath,
    Vec3,
} from './types';

interface KindSpec {
    hp: number;
    r: [number, number, number];
}

export const ENEMY_SPECS: Record<EnemyKind, KindSpec> = {
    drone: { hp: 10, r: [2, 1.7, 2.1] },
    seeker: { hp: 18, r: [1.7, 1.7, 1.7] },
    fighter: { hp: 46, r: [4.3, 3, 4.4] },
    heavy: { hp: 270, r: [7, 5.7, 8.3] },
    node: { hp: 420, r: [4.2, 4.2, 4.2] },
    boss: { hp: 3300, r: [31, 22, 36] },
};

/** What the 'elite' contract does to fighters and heavies. */
const ELITE_HP = 1.6;
export const ELITE_FIRE = 1.5;
export const isElite = (s: AssaultState, kind: EnemyKind) =>
    s.contract === 'elite' && (kind === 'fighter' || kind === 'heavy');

export function spawnEnemy(
    s: AssaultState,
    kind: EnemyKind,
    at: Vec3,
    path: FlightPath | null,
    delay = 0,
    fire: FirePattern = 'none',
    fireIn = 1.5
): Enemy {
    const spec = ENEMY_SPECS[kind];
    const scale = difficultyAt(s.sector);
    const elite = isElite(s, kind);
    const tough = (kind === 'boss' ? scale.bossHp : scale.hp) * (elite ? ELITE_HP : 1);
    const hp = Math.round(spec.hp * tough);
    // In a swarm the drones that would only fly past have a gun as well.
    const armed = s.contract === 'swarm' && kind === 'drone' && fire === 'none';
    const enemy: Enemy = {
        id: s.nextId++,
        kind,
        x: at.x,
        y: at.y,
        z: at.z,
        vx: 0,
        vy: 0,
        vz: 0,
        hp,
        maxHp: hp,
        rx: spec.r[0],
        ry: spec.r[1],
        rz: spec.r[2],
        age: -delay,
        path,
        fire: armed ? 'single' : fire,
        fireIn: fireIn / (scale.fireRate * (elite ? ELITE_FIRE : 1)),
        flash: 0,
        kick: 0,
        locks: 0,
        mount: 0,
        volley: 0,
        pattern: null,
    };
    s.enemies.push(enemy);
    return enemy;
}

/** Fires at the point (x, y) of the ship's plane, at `speed` before the sector's own pace. */
export function fireEnemyShot(
    s: AssaultState,
    shooter: Enemy,
    from: Vec3,
    x: number,
    y: number,
    speed: number,
    kind: EnemyShotKind = 'orb'
): void {
    const d = difficultyAt(s.sector);
    const dx = x - from.x;
    const dy = y - from.y;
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
        from: shooter.id,
    });
}

/** `damage` is before the sector's own. */
export function addBeam(s: AssaultState, beam: Omit<Beam, 'id' | 'age' | 'hit'>): void {
    const damage = beam.damage * difficultyAt(s.sector).damage;
    s.beams.push({ ...beam, damage, id: s.nextId++, age: 0, hit: false });
    s.events.push({ kind: 'beam-warn' });
}

/** A rock carried along by the scenery, with a drift of its own if it has a velocity. */
export function addRock(
    s: AssaultState,
    rock: Pick<Asteroid, 'x' | 'y' | 'z' | 'r'> & Partial<Pick<Asteroid, 'vx' | 'vy'>>
): void {
    s.asteroids.push({
        vx: 0,
        vy: 0,
        ...rock,
        id: s.nextId++,
        hp: 14 * rock.r * difficultyAt(s.sector).hp,
        flash: 0,
    });
}
