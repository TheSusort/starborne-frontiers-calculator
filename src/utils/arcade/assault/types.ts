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
    /** The hold's figure: amplitude, angular speed and phase per axis. A quarter turn between the
     *  phases, at equal speeds, flies a circle. */
    sway: { ax: number; ay: number; wx: number; wy: number; phase: number; phaseY: number };
    exit: Vec3;
    exitSeconds: number;
}

export type FirePattern = 'none' | 'single' | 'burst' | 'fan' | 'ring';

/** How a wave flies in; `waves.ts` describes each. */
export type FormationId =
    | 'snake'
    | 'helix'
    | 'vee'
    | 'pincer'
    | 'escort'
    | 'seekers'
    | 'convoy'
    | 'rockfall'
    | 'windmill'
    | 'maelstrom'
    | 'lancers';

export type BossPattern =
    'spiral' | 'volley' | 'curtain' | 'bloom' | 'sweep' | 'crossfire' | 'summon';

/** What only one boss does, once its core lies open; `boss.ts` describes each. */
export type BossSignature = 'furnace' | 'claw' | 'blade' | 'blossom' | 'tempest';
export type BossMove = BossPattern | BossSignature;

/** What hurt the ship. */
export type HitCause = 'shot' | 'beam' | 'lightning' | 'rock' | 'spar' | 'ram';

/** A harder flight path for one sector, taken for a better score; see `contracts.ts`. */
export type ContractKind = 'swarm' | 'storm' | 'elite' | 'bare';

/** Two gates across the lane at the start of a sector. Flying through the contract's gate takes
 *  it; the other gate, or neither, flies the sector as it is. */
export interface Fork {
    z: number;
    /** The gates' centres are at (±x, y). */
    x: number;
    y: number;
    r: number;
    contract: ContractKind;
    /** Which side the contract's gate is on: -1 left, 1 right. */
    side: -1 | 1;
    resolved: boolean;
}

/** What the debrief tells the player about a run. */
export interface RunStats {
    salvos: number;
    bestSalvo: number;
    rolls: number;
    reflects: number;
    counters: number;
    abilities: number;
    /** Seconds the ability sat ready and unused, in total and since it last became ready. */
    readySeconds: number;
    readySince: number;
    contracts: number;
    lastHit: HitCause | null;
}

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
    /** How far critical hits have pushed it back off its path, in units; it slides back. */
    kick: number;
    /** Missile locks painted on it and not yet launched. */
    locks: number;
    /** Which of the boss's hardpoints a node sits on; 0 for everything else. */
    mount: number;
    /** How many shots of its current burst a fighter has fired. */
    volley: number;
    /** The boss pattern a node plays; destroying the node takes the pattern from the boss. Null
     *  for everything else. */
    pattern: BossPattern | null;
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
    /** The id of the enemy that fired it. */
    from: number;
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
    /** Its place in its string, from 1, and how many rings the string has. */
    place: number;
    of: number;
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
    /** A boss's beam, whose `from` follows its owner; otherwise it is a bolt of lightning. */
    fromBoss: boolean;
    /** The id of the node or core that fires it; it goes out with its owner. 0 for the weather. */
    owner: number;
    /** Whether it has hurt the ship. */
    hit: boolean;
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
    /** Seconds since the last hit or roll; the shield recharges after SHIELD_DELAY. */
    sinceHit: number;
    /** Seconds left of the barrel roll, and which way it turns. Only its first ROLL_GUARD seconds
     *  protect the ship: ask `deflecting`. */
    roll: number;
    rollDir: -1 | 1;
    rollCooldown: number;
    /** Whether this roll has landed its Counter; a roll has one. */
    countered: boolean;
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
    /** Locks a big target can carry. */
    bigLocks: number;
    /** Seconds between two locks, and from one salvo to the first lock of the next. */
    lockInterval: number;
    salvoCooldown: number;
    /** Cannon damage added per target a shot has already pierced, as a share. */
    pierceGain: number;
    /** Further targets a critical shot pierces. */
    critPierce: number;
    /** Share of a missile's damage dealt again round every enemy that dies to a blast. */
    chain: number;
    /** Charge gained by each shot turned back. */
    reflectCharge: number;
    /** Cannon damage added at an empty hull, as a share; less the fuller it is. */
    revenge: number;
    /** Times the ship survives what would have destroyed it. */
    lastStands: number;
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
          /** Which kill of its salvo this is, from 1; 0 when no salvo made it. */
          salvo: number;
      }
    | { kind: 'rock-broken'; x: number; y: number; z: number; r: number }
    | { kind: 'player-hit'; damage: number; shielded: boolean; cause: HitCause }
    | { kind: 'player-dead' }
    | { kind: 'shield-down' }
    | { kind: 'shield-up' }
    | { kind: 'roll-ready' }
    /** A shot turned back in the first instant of a roll: time slows and a free salvo leaves. */
    | { kind: 'counter'; x: number; y: number; count: number }
    | { kind: 'fork'; contract: ContractKind }
    /** The fork is behind the ship; null when it took no contract. */
    | { kind: 'fork-taken'; contract: ContractKind | null }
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
    /** Every ring of a string flown through. */
    | { kind: 'ring-chain' }
    | { kind: 'ring-missed' }
    | { kind: 'enemy-shot' }
    | { kind: 'beam-warn' }
    | { kind: 'beam-fire' }
    /** A beam or strike has burnt out. */
    | { kind: 'beam-over'; hit: boolean }
    | { kind: 'wave'; wave: number }
    | { kind: 'boss-warning' }
    | { kind: 'boss-start' }
    | { kind: 'boss-exposed' }
    | { kind: 'boss-enraged' }
    /** A node is gone, and its pattern with it; `left` still stand. */
    | { kind: 'boss-part'; pattern: BossPattern; left: number }
    /** The boss is beaten: it burns until 'boss-blast'. */
    | { kind: 'boss-dead'; x: number; y: number; z: number }
    | { kind: 'boss-blast'; x: number; y: number; z: number }
    | { kind: 'multiplier'; value: number }
    /** The multiplier fell; `value` is what is left of it. */
    | { kind: 'multiplier-lost'; value: number };

/** One attack the boss is playing. */
export interface BossVoice {
    /** Null while it rests. */
    move: BossMove | null;
    /** The id of the node or core that plays it. */
    source: number;
    /** Seconds into the move; negative while the source winds up and nothing has left it yet. */
    age: number;
    /** Volleys it has fired. */
    emitted: number;
    /** Seconds until it picks its next move. */
    rest: number;
    /** What the move is built round, chosen as it starts or per volley: a point of the ship's
     *  plane, an angle and a direction. */
    x: number;
    y: number;
    angle: number;
    turn: -1 | 1;
}

export interface BossState {
    enemyId: number;
    /** Seconds since the fight started. */
    age: number;
    /** How far along its figure of flight it is, in radians. */
    phase: number;
    /** How far the hull is turned about the vertical (0 faces the ship, π shows its engines) and
     *  leant about its own length, in radians; the nodes sit on the hull so turned. It is never
     *  pitched. */
    yaw: number;
    bank: number;
    exposed: boolean;
    enraged: boolean;
    voices: BossVoice[];
    /** Counts the moves started, which picks the next one. */
    turn: number;
    /** Where the ship has been lately, oldest first, as x, y pairs a fixed time apart: the boss
     *  learns its habits from it. */
    trail: number[];
    /** Seconds until the next pair. */
    trailIn: number;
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
    /** Seconds left of slowed time, in real seconds, its scale, and how many of the last of them
     *  time takes to come back to full speed. */
    slowTime: number;
    slowScale: number;
    slowEase: number;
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
    /** Seconds between two missiles of a salvo. The game may set it, so they leave in time with
     *  the music. */
    salvoStagger: number;
    /** Kills of the current salvo, which pay more the more it takes out. */
    salvoKills: number;
    /** While the Lance burns: the point of the plane z = -AIM_DEPTH its beam passes through. */
    lanceAt: Vec3;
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
    /** Real seconds until a beaten boss blows apart, or null. The game may move it a little, so
     *  the blast lands on a beat of the music. */
    blastIn: number | null;
    /** Where the beaten boss burns. */
    blastAt: Vec3;
    /** The contract flown in this sector, or null. */
    contract: ContractKind | null;
    fork: Fork | null;
    stats: RunStats;
    /** The drafts' and forks' own random stream, so how a sector was fought never changes what is
     *  offered. */
    draftRng: number;
    /** The formation flown last; the next wave is another. */
    formation: FormationId | null;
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
    stats: RunStats;
}
