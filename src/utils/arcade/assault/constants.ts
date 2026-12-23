/** The step the game is tuned at. The simulation plays the same for any step from 1/240 to 1/60. */
export const ASSAULT_STEP = 1 / 120;

/** Half extents of the area the ship can reach on its plane. */
export const ARENA_X = 14;
export const ARENA_Y = 7.6;
/** Depth of the plane the pointer aims at. */
export const AIM_DEPTH = 70;
/** Enemies past this z have flown by the camera. */
export const BEHIND_Z = 16;

export const CRUISE_SPEED = 70;

export const PLAYER_RADIUS = 0.62;
export const PLAYER_HULL = 100;
export const PLAYER_SHIELD = 40;
export const SHIELD_DELAY = 2.5;
export const SHIELD_RECHARGE = 14;
/** Seconds without damage after a hit. */
export const HIT_GRACE = 0.7;

/** How long the barrel roll turns, and for how much of it, from its start, nothing can hurt the
 *  ship and shots bounce back. */
export const ROLL_SECONDS = 0.55;
export const ROLL_GUARD = 0.35;
export const ROLL_COOLDOWN = 1.5;
export const ROLL_PUSH = 30;
export const ROLL_REFLECT_RADIUS = 3.2;
/** A shot turned back this soon into a roll is a Counter, which launches this many missiles at
 *  least. */
export const COUNTER_WINDOW = 0.15;
export const COUNTER_MISSILES = 4;
export const FIRE_INTERVAL = 0.105;
export const SHOT_SPEED = 230;
export const SHOT_DAMAGE = 10;
/** How long a cannon shot flies, and a reflected one. */
export const SHOT_LIFE = 0.42;
export const REFLECT_LIFE = 0.9;
export const REFLECT_SPEED = 160;
export const REFLECT_DAMAGE = 24;
/** What a side gun's shot carries of the cannon's damage. */
export const SIDE_GUN_SHARE = 0.25;
export const CRIT_MULTIPLIER = 2.5;
export const WING_INTERVAL = 0.42;
export const WING_DAMAGE = 6;

/** Enemies further out than this cannot be aimed at, locked or hunted. The boss and its nodes
 *  always can. */
export const TARGET_RANGE = 92;
/** Aim assist and lock-on both take the target nearest the pointer ray, within its radius plus
 *  this much per unit of depth. */
export const ASSIST_SPREAD = 0.028;
export const LOCK_SPREAD = 0.05;
export const LOCK_INTERVAL = 0.075;
export const LOCK_SLOTS = 6;
/** Locks a big target (heavy, node, boss) can carry; anything smaller takes one. */
export const BIG_TARGET_LOCKS = 4;
export const SALVO_COOLDOWN = 0.9;
export const SALVO_STAGGER = 0.05;
export const MISSILE_DAMAGE = 34;
export const MISSILE_SPEED = 150;
/** Seconds a missile bursts outwards before it turns in on its target. */
export const MISSILE_DELAY = 0.1;
/** What everything else in reach of a blast takes of the missile's damage. */
export const BLAST_SHARE = 0.6;

export const GRAZE_RADIUS = 2.1;
export const GRAZE_POINTS = 25;
export const COMBO_SECONDS = 4;
/** Combo to each step of the multiplier; a hit costs the ship one step. */
export const COMBO_PER_STEP = 20;
export const MULTIPLIER_MAX = 8;
/** The combo grows by one each time the boss loses this share of its hull. */
export const COMBO_BOSS_SHARE = 0.05;

export const RING_POINTS = 200;
export const RINGS_PER_STRING = 5;
/** Charge for a string flown through without a miss. */
export const RING_CHAIN_CHARGE = 0.25;
export const SHARD_POINTS = 10;

export const WARNING_SECONDS = 5.2;
/** Seconds of a cleared sector, in the game's own time: the boss burns and blows apart in the
 *  first of them, then the ship flies on. */
export const CLEARED_SECONDS = 4.6;
export const DEATH_SECONDS = 2.4;
/** Real seconds a beaten boss burns before it blows apart. */
export const BLAST_SECONDS = 1.1;

/** The boss's station: the centre of its hull. */
export const BOSS_Z = -92;
export const BOSS_HOVER = 6.5;

export const POINTS = {
    drone: 100,
    seeker: 150,
    fighter: 400,
    heavy: 1500,
    node: 1000,
    boss: 15000,
} as const;
/** Every sector flown adds this share to the points of the next. */
export const SECTOR_SCORE = 0.2;
/** The boss bonus starts at this and drains to nothing over BOSS_PAR_SECONDS. */
export const BOSS_TIME_BONUS = 15000;
export const BOSS_PAR_SECONDS = 90;

/** The chase camera's vertical field of view in degrees, and its distance behind the ship. */
export const CAMERA_FOV = 60;
export const CAMERA_BACK = 11.5;
