import * as THREE from 'three';

/** Everything hostile that can hurt: shots, beams, and the marks that announce them. It is the
 *  same in every sector, and nothing harmless wears it. */
export const DANGER = new THREE.Color(0xb6ff2e);
/** The player's fire, missiles and shields, whatever the ship's faction. */
export const ICE = new THREE.Color(0x8fe3ff);
/** ICE as light: deeper than the badge colour, or its glow would wash out to white. */
export const ICE_LIGHT = new THREE.Color(0.17, 0.66, 1);
/** Critical hits, rings and everything else worth celebrating. */
export const GOLD = new THREE.Color(0xffb52e);
/** Repairs: the pickup and the Repair Swarm. */
export const REPAIR = new THREE.Color(0xff9fb6);
export const CHARGE = new THREE.Color(0x6a4dff);
/** The contract's gate. */
export const AMBER = new THREE.Color(0xff9a1e);
export const WHITE = new THREE.Color(1, 0.96, 0.9);
