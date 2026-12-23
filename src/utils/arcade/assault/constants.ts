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
export const SHIELD_DELAY = 3.5;
export const SHIELD_RECHARGE = 14;
/** Seconds without damage after a hit. */
export const HIT_GRACE = 0.7;

export const ROLL_SECONDS = 0.55;
export const ROLL_COOLDOWN = 1.15;
export const ROLL_PUSH = 30;
export const ROLL_REFLECT_RADIUS = 3.2;

export const FIRE_INTERVAL = 0.105;
export const SHOT_SPEED = 230;
export const SHOT_DAMAGE = 10;
export const CRIT_MULTIPLIER = 2.5;
export const WING_INTERVAL = 0.42;
export const WING_DAMAGE = 6;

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
export const MISSILE_SPEED = 95;

export const GRAZE_RADIUS = 2.1;
export const GRAZE_POINTS = 25;
export const COMBO_SECONDS = 4;
export const COMBO_PER_STEP = 5;
export const MULTIPLIER_MAX = 8;

export const RING_POINTS = 200;
export const SHARD_POINTS = 10;

export const WARNING_SECONDS = 5.2;
export const CLEARED_SECONDS = 5.2;
export const DEATH_SECONDS = 3.4;
export const BOSS_Z = -76;

export const POINTS = {
    drone: 100,
    seeker: 150,
    fighter: 400,
    heavy: 1500,
    node: 1000,
    boss: 15000,
} as const;
/** The boss bonus starts at this and drains to nothing over BOSS_PAR_SECONDS. */
export const BOSS_TIME_BONUS = 15000;
export const BOSS_PAR_SECONDS = 90;

/** The chase camera's vertical field of view in degrees, and its distance behind the ship. */
export const CAMERA_FOV = 60;
export const CAMERA_BACK = 11.5;
