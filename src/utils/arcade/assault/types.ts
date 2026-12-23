/**
 * Frontier Assault: a rail shooter. The player's ship sits on the plane z = 0 and moves in x and
 * y; the world comes at it along +z, so everything ahead has a negative z. Units are world units
 * and seconds.
 */

export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

export type AbilityKind = 'lance' | 'bastion' | 'stasis' | 'swarm';

export type EnemyKind = 'drone' | 'seeker' | 'fighter' | 'heavy' | 'node' | 'boss';

/** Three legs: a cubic Bézier in, a hold around its end point, and a Bézier out past the camera. */
export interface FlightPath {
    entry: [Vec3, Vec3, Vec3, Vec3];
    entrySeconds: number;
    holdSeconds: number;
    /** The hold's figure: amplitude and angular speed per axis, and a phase. */
    sway: { ax: number; ay: number; wx: number; wy: number; phase: number };
    exit: Vec3;
    exitSeconds: number;
}

export type FirePattern = 'none' | 'single' | 'burst' | 'fan' | 'ring';

export interface Enemy {
    id: number;
    kind: EnemyKind;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    hp: number;
    maxHp: number;
    /** Hit ellipsoid half extents. */
    rx: number;
    ry: number;
    rz: number;
    /** Seconds since it entered; negative while it still waits to. */
    age: number;
    /** Null for a seeker, a node and the boss, which steer themselves. */
    path: FlightPath | null;
    fire: FirePattern;
    fireIn: number;
    /** 1 just after a hit, decaying to 0. */
    flash: number;
    /** Missile locks painted on it and not yet launched. */
    locks: number;
    /** A node's place on the boss's orbit, in radians. */
    orbit: number;
    /** How many shots of its current burst a fighter has fired. */
    volley: number;
}

export type ShotOwner = 'player' | 'wing' | 'reflected';

export interface PlayerShot {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    damage: number;
    crit: boolean;
    pierce: number;
    owner: ShotOwner;
    /** Ids of the enemies it has already hit; a piercing shot hits each once. */
    hits: number[];
}

export interface Missile {
    id: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    targetId: number;
    age: number;
    damage: number;
    /** From a released lock: its kills count towards the salvo's bonus. */
    salvo: boolean;
}

export type EnemyShotKind = 'orb' | 'needle';

export interface EnemyShot {
    id: number;
    kind: EnemyShotKind;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    r: number;
    damage: number;
    grazed: boolean;
}

export interface Asteroid {
    id: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    r: number;
    hp: number;
    flash: number;
}

/** A wreck's spar across the whole arena; it cannot be shot. */
export interface Spar {
    id: number;
    axis: 'horizontal' | 'vertical';
    /** Its y (horizontal) or x (vertical). */
    at: number;
    z: number;
    half: number;
    resolved: boolean;
}

export interface Ring {
    id: number;
    x: number;
    y: number;
    z: number;
    r: number;
    /** 0 before the player reaches it, then 1 for flown through or -1 for missed. */
    result: -1 | 0 | 1;
}

/** A beam from `from` through the point (x, y) of the player's plane. It only marks its line
 *  until `warn` runs out, then burns for `burn` seconds. */
export interface Beam {
    id: number;
    from: Vec3;
    x: number;
    y: number;
    vx: number;
    vy: number;
    warn: number;
    burn: number;
    age: number;
    r: number;
    damage: number;
    /** Whether `from` follows the boss. */
    fromBoss: boolean;
}

export type PickupKind = 'shard' | 'repair' | 'charge';

export interface AssaultPickup {
    id: number;
    kind: PickupKind;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    age: number;
}

export interface AssaultPlayer {
    x: number;
    y: number;
    vx: number;
    vy: number;
    hull: number;
    maxHull: number;
    shield: number;
    maxShield: number;
    /** Seconds since the last hit; the shield recharges after SHIELD_DELAY. */
    sinceHit: number;
    /** Seconds left of the barrel roll, and which way it turns. */
    roll: number;
    rollDir: -1 | 1;
    rollCooldown: number;
    invulnerable: number;
    fireIn: number;
    muzzle: 0 | 1;
    /** 0..1; the ability is ready at 1. */
    charge: number;
    /** Seconds left of the running ability. */
    abilityTime: number;
}

export interface Wingman {
    x: number;
    y: number;
    fireIn: number;
}

/** What the drafted upgrades add up to. */
export interface Loadout {
    damage: number;
    fireRate: number;
    handling: number;
    critChance: number;
    sideGuns: number;
    pierce: number;
    lockSlots: number;
    missileDamage: number;
    missileBlast: number;
    leech: number;
    chargeRate: number;
    rollRadius: number;
    rollCooldown: number;
    reflectDamage: number;
    shieldRegen: number;
    repairPower: number;
}

export type AssaultStage = 'waves' | 'warning' | 'boss' | 'cleared' | 'dead';

/** Something a step did, for the view, the sound and the HUD; the frame loop drains them. */
export type AssaultEvent =
    | { kind: 'shot' }
    | { kind: 'hit'; x: number; y: number; z: number; crit: boolean; enemy: EnemyKind }
    | { kind: 'deflect'; x: number; y: number; z: number }
    | {
          kind: 'kill';
          enemy: EnemyKind;
          id: number;
          x: number;
          y: number;
          z: number;
          points: number;
      }
    | { kind: 'rock-broken'; x: number; y: number; z: number; r: number }
    | { kind: 'player-hit'; damage: number; shielded: boolean }
    | { kind: 'player-dead' }
    | { kind: 'graze'; x: number; y: number }
    | { kind: 'roll'; dir: -1 | 1 }
    | { kind: 'reflect'; x: number; y: number; z: number }
    | { kind: 'lock'; count: number }
    | { kind: 'salvo'; count: number }
    | { kind: 'missile-hit'; x: number; y: number; z: number }
    | { kind: 'ability'; ability: AbilityKind }
    | { kind: 'ability-end'; ability: AbilityKind }
    | { kind: 'ability-ready' }
    | { kind: 'pickup'; pickup: PickupKind }
    | { kind: 'ring'; chain: number }
    | { kind: 'enemy-shot' }
    | { kind: 'beam-warn' }
    | { kind: 'beam-fire' }
    | { kind: 'wave'; wave: number }
    | { kind: 'boss-warning' }
    | { kind: 'boss-start' }
    | { kind: 'boss-exposed' }
    | { kind: 'boss-enraged' }
    | { kind: 'boss-dead'; x: number; y: number; z: number }
    | { kind: 'multiplier'; value: number };

export interface BossState {
    enemyId: number;
    /** Seconds since the fight started. */
    age: number;
    /** How far its nodes have orbited, in radians. */
    orbited: number;
    exposed: boolean;
    enraged: boolean;
    /** The pattern being played, its age and its own counter of shots fired. */
    pattern: number;
    patternAge: number;
    emitted: number;
    /** Seconds until the next pattern starts. */
    rest: number;
}

export interface AssaultState {
    seed: number;
    rngState: number;
    ability: AbilityKind;
    /** Counts up through every sector flown; `sectors.ts` cycles through its list by it. */
    sector: number;
    stage: AssaultStage;
    /** Seconds in the current stage. */
    stageAge: number;
    time: number;
    /** Seconds left of slowed time, in real seconds, and its scale. */
    slowTime: number;
    slowScale: number;
    /** World units flown; the view scrolls the scenery by it. */
    distance: number;
    speed: number;
    player: AssaultPlayer;
    wingmen: Wingman[];
    loadout: Loadout;
    upgrades: string[];
    /** Ids of the enemies painted, one entry per lock. */
    painted: number[];
    lockIn: number;
    salvoCooldown: number;
    /** Missiles still to leave the ship from the last salvo, as target ids. */
    launching: number[];
    launchIn: number;
    /** Kills of the current salvo, which pay more the more it takes out. */
    salvoKills: number;
    enemies: Enemy[];
    shots: PlayerShot[];
    missiles: Missile[];
    enemyShots: EnemyShot[];
    asteroids: Asteroid[];
    spars: Spar[];
    rings: Ring[];
    beams: Beam[];
    pickups: AssaultPickup[];
    boss: BossState | null;
    wave: number;
    waveIn: number;
    hazardIn: number;
    ringIn: number;
    ringChain: number;
    score: number;
    kills: number;
    grazes: number;
    combo: number;
    comboTime: number;
    multiplier: number;
    bestMultiplier: number;
    bossesDown: number;
    nextId: number;
    events: AssaultEvent[];
}

export interface AssaultInput {
    /** Where the pointer steers, -1..1 on both axes, +y up. */
    nx: number;
    ny: number;
    /** The camera's position and the point its pointer ray meets at z = -AIM_DEPTH. */
    eye: Vec3;
    aim: Vec3;
    /** Held: paints locks. Letting go launches them. */
    paint: boolean;
    /** Pressed this step. */
    roll: -1 | 0 | 1;
    ability: boolean;
}

export interface AssaultResult {
    score: number;
    sector: number;
    kills: number;
    grazes: number;
    bestMultiplier: number;
    bossesDown: number;
    seconds: number;
}
