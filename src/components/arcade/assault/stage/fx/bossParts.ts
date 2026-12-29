import type * as THREE from 'three';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';

/** Seconds of winding up that show before a source fires. */
const WINDUP_SECONDS = 0.4;
/** Seconds a pod torn off its hull tumbles before it is gone. */
export const WRECK_SECONDS = 1.9;

export interface Windup {
    /** 0 at rest, 1 as it opens fire and for as long as it does. */
    ready: number;
    firing: boolean;
}

/** Writes into `out` how far the pod or core `id` is into its next attack. */
export function windupOf(state: AssaultState, id: number, out: Windup): Windup {
    out.ready = 0;
    out.firing = false;
    for (const voice of state.boss?.voices ?? []) {
        if (voice.source !== id || !voice.move) continue;
        out.firing = voice.age >= 0;
        out.ready = out.firing ? 1 : Math.max(0, 1 + voice.age / WINDUP_SECONDS);
    }
    return out;
}

/** How far a pod has flown `age` seconds after it was torn off: out from the hull the way `dir`
 *  points, then into the wind. */
export function podDrift(out: THREE.Vector3, dir: THREE.Vector3, age: number): THREE.Vector3 {
    return out.set(
        dir.x * 13 * age,
        dir.y * 13 * age + 3 * age,
        (6 + dir.z * 6) * age + 21 * age * age
    );
}
