import * as THREE from 'three';

/** Lets other work in between two stretches of a long task. */
export type Pause = () => Promise<void>;

/** Triangles handled between two pauses: a millisecond or so of work. */
const STRETCH = 3000;

/**
 * Prepares a non-indexed hull for breaking apart: its triangles are grouped into `count` Voronoi
 * chunks, and every vertex learns its chunk's centre (`aChunk`), from which the hull's shader
 * makes up the chunk's tumble.
 */
export async function addFracture(
    geometry: THREE.BufferGeometry,
    count: number,
    pause?: Pause
): Promise<void> {
    const chunks = chunkSeeds(geometry, count);
    const triangles = geometry.getAttribute('position').count / 3;
    const chunk = new Float32Array(triangles * 9);
    for (let from = 0; from < triangles; from += STRETCH) {
        if (from > 0 && pause) await pause();
        assign(geometry, chunks, chunk, from, Math.min(triangles, from + STRETCH));
    }
    geometry.setAttribute('aChunk', new THREE.BufferAttribute(chunk, 3));
}

/** `addFracture` in one go, for a hull of a few triangles. */
export function addFractureNow(geometry: THREE.BufferGeometry, count: number): void {
    const triangles = geometry.getAttribute('position').count / 3;
    const chunk = new Float32Array(triangles * 9);
    assign(geometry, chunkSeeds(geometry, count), chunk, 0, triangles);
    geometry.setAttribute('aChunk', new THREE.BufferAttribute(chunk, 3));
}

/** The chunks' centres. They are vertices, so chunks are as dense as the hull is detailed. */
function chunkSeeds(geometry: THREE.BufferGeometry, count: number): Float32Array {
    const position = geometry.getAttribute('position');
    let state = 0x9e3779b9;
    const random = () => {
        state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x297a2d39;
        return ((state ^ (state >>> 13)) >>> 0) / 4294967296;
    };
    const seeds = new Float32Array(count * 3);
    for (let s = 0; s < count; s++) {
        const v = Math.floor(random() * position.count);
        seeds[s * 3] = position.getX(v) + (random() - 0.5) * 0.1;
        seeds[s * 3 + 1] = position.getY(v) + (random() - 0.5) * 0.1;
        seeds[s * 3 + 2] = position.getZ(v) + (random() - 0.5) * 0.1;
    }
    return seeds;
}

function assign(
    geometry: THREE.BufferGeometry,
    seeds: Float32Array,
    chunk: Float32Array,
    from: number,
    to: number
): void {
    const p = geometry.getAttribute('position').array;
    for (let t = from; t < to; t++) {
        const i = t * 9;
        const cx = (p[i] + p[i + 3] + p[i + 6]) / 3;
        const cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3;
        const cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
        let best = 0;
        let nearest = Infinity;
        for (let s = 0; s < seeds.length; s += 3) {
            const dx = seeds[s] - cx;
            const dy = seeds[s + 1] - cy;
            const dz = seeds[s + 2] - cz;
            const d = dx * dx + dy * dy + dz * dz;
            if (d < nearest) {
                nearest = d;
                best = s;
            }
        }
        for (let k = i; k < i + 9; k += 3) {
            chunk[k] = seeds[best];
            chunk[k + 1] = seeds[best + 1];
            chunk[k + 2] = seeds[best + 2];
        }
    }
}
