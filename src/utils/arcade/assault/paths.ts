import type { FlightPath, Vec3 } from './types';

export const smooth = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
};

function bezier(p: readonly [Vec3, Vec3, Vec3, Vec3], t: number, out: Vec3): Vec3 {
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    out.x = a * p[0].x + b * p[1].x + c * p[2].x + d * p[3].x;
    out.y = a * p[0].y + b * p[1].y + c * p[2].y + d * p[3].y;
    out.z = a * p[0].z + b * p[1].z + c * p[2].z + d * p[3].z;
    return out;
}

/** Writes the path's point at `age` seconds into `out`; false once the path has ended. */
export function pathPoint(path: FlightPath, age: number, out: Vec3): boolean {
    const [, , , station] = path.entry;
    const { sway } = path;
    const swayAt = (seconds: number) => {
        // The figure grows in from the station, so the entry flows into it.
        const grow = smooth(seconds / 1.2);
        out.x = station.x + grow * sway.ax * Math.sin(sway.wx * seconds + sway.phase);
        out.y = station.y + grow * sway.ay * Math.sin(sway.wy * seconds + sway.phaseY);
        out.z = station.z;
    };
    if (age < path.entrySeconds) {
        bezier(path.entry, age / path.entrySeconds, out);
        return true;
    }
    const held = age - path.entrySeconds;
    if (held < path.holdSeconds) {
        swayAt(held);
        return true;
    }
    const leaving = held - path.holdSeconds;
    if (leaving >= path.exitSeconds) return false;
    swayAt(path.holdSeconds);
    const t = leaving / path.exitSeconds;
    const ease = t * t;
    out.x += (path.exit.x - out.x) * ease;
    out.y += (path.exit.y - out.y) * ease;
    out.z += (path.exit.z - out.z) * ease;
    return true;
}

/** The path of an enemy `age` seconds along it that leaves now, or once it has entered. */
export function breakOff(path: FlightPath, age: number): FlightPath {
    const held = Math.max(0, age - path.entrySeconds);
    return { ...path, holdSeconds: Math.min(path.holdSeconds, held) };
}
