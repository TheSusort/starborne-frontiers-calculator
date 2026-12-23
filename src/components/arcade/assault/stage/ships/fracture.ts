import * as THREE from 'three';

/**
 * Prepares a non-indexed hull for breaking apart. Its triangles are grouped into `count` Voronoi
 * chunks; every vertex learns its chunk's centre (`aChunk`), the chunk's tumble (`aSpin`: axis and
 * rate) and how near it lies to a chunk border (`aSeam`, 1 on the border), where a damaged hull
 * glows.
 */
export function addFracture(geometry: THREE.BufferGeometry, count: number): void {
    const position = geometry.getAttribute('position');
    const triangles = position.count / 3;
    let state = 0x9e3779b9;
    const random = () => {
        state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x297a2d39;
        return ((state ^ (state >>> 13)) >>> 0) / 4294967296;
    };
    // Seeds are vertices, so chunks are as dense as the hull is detailed.
    const seeds = new Float32Array(count * 3);
    for (let s = 0; s < count; s++) {
        const v = Math.floor(random() * position.count);
        seeds[s * 3] = position.getX(v) + (random() - 0.5) * 0.1;
        seeds[s * 3 + 1] = position.getY(v) + (random() - 0.5) * 0.1;
        seeds[s * 3 + 2] = position.getZ(v) + (random() - 0.5) * 0.1;
    }
    const spins = new Float32Array(count * 4);
    const axis = new THREE.Vector3();
    for (let s = 0; s < count; s++) {
        axis.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
        spins.set([axis.x, axis.y, axis.z, 2 + random() * 9], s * 4);
    }
    /** Nearest seed, and how much nearer it is than the second. */
    const nearest = (x: number, y: number, z: number): [number, number] => {
        let best = 0;
        let d1 = Infinity;
        let d2 = Infinity;
        for (let s = 0; s < count; s++) {
            const dx = seeds[s * 3] - x;
            const dy = seeds[s * 3 + 1] - y;
            const dz = seeds[s * 3 + 2] - z;
            const d = dx * dx + dy * dy + dz * dz;
            if (d < d1) {
                d2 = d1;
                d1 = d;
                best = s;
            } else if (d < d2) d2 = d;
        }
        return [best, Math.sqrt(d2) - Math.sqrt(d1)];
    };
    const chunk = new Float32Array(position.count * 3);
    const spin = new Float32Array(position.count * 4);
    const seam = new Float32Array(position.count);
    for (let t = 0; t < triangles; t++) {
        const i = t * 3;
        const cx = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
        const cy = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
        const cz = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
        const [s] = nearest(cx, cy, cz);
        for (let k = i; k < i + 3; k++) {
            chunk.set(seeds.subarray(s * 3, s * 3 + 3), k * 3);
            spin.set(spins.subarray(s * 4, s * 4 + 4), k * 4);
            const [, gap] = nearest(position.getX(k), position.getY(k), position.getZ(k));
            seam[k] = Math.max(0, 1 - gap / 0.05);
        }
    }
    geometry.setAttribute('aChunk', new THREE.BufferAttribute(chunk, 3));
    geometry.setAttribute('aSpin', new THREE.BufferAttribute(spin, 4));
    geometry.setAttribute('aSeam', new THREE.BufferAttribute(seam, 1));
}
