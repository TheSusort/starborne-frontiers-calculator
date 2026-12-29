import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addFracture, addFractureNow, type Pause } from './fracture';

/** One ship's geometry and surface, ready to be drawn by a `ShipBatch`: centred, nose towards
 *  +z, up +y, bounding-box diagonal 2. */
export interface ShipAsset {
    geometry: THREE.BufferGeometry;
    surface: THREE.MeshStandardMaterialParameters;
    /** Engine positions, in the geometry's space. */
    engines: THREE.Vector3[];
    /** Half extents of the bounding box. */
    half: THREE.Vector3;
    /** The points furthest out on the left (+x, as the nose is towards +z) and on the right. */
    tips: [THREE.Vector3, THREE.Vector3];
    /** False for a stand-in, which has the edges a hologram is drawn from (`aEdge`). */
    official: boolean;
}

export type StandInShape = 'dart' | 'hauler' | 'dreadnought';

/** Chunks a hull breaks into. */
const CHUNKS: Record<StandInShape, number> = { dart: 26, hauler: 40, dreadnought: 110 };

function describe(
    geometry: THREE.BufferGeometry,
    surface: THREE.MeshStandardMaterialParameters,
    engines: THREE.Vector3[],
    official: boolean
): ShipAsset {
    geometry.computeBoundingBox();
    const half = (geometry.boundingBox ?? new THREE.Box3()).getSize(new THREE.Vector3());
    half.multiplyScalar(0.5);
    if (engines.length === 0) engines.push(new THREE.Vector3(0, 0, -half.z));
    return { geometry, surface, engines, half, tips: findTips(geometry), official };
}

function findTips(geometry: THREE.BufferGeometry): ShipAsset['tips'] {
    const position = geometry.getAttribute('position');
    let left = 0;
    let right = 0;
    for (let i = 1; i < position.count; i++) {
        // Of points about as far out, the one furthest back.
        const out = position.getX(i);
        const back = position.getZ(i) * 0.05;
        if (out - back > position.getX(left) - position.getZ(left) * 0.05) left = i;
        if (out + back < position.getX(right) + position.getZ(right) * 0.05) right = i;
    }
    return [
        new THREE.Vector3().fromBufferAttribute(position, left),
        new THREE.Vector3().fromBufferAttribute(position, right),
    ];
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, taper = 1) {
    const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
        // The nose end narrows by `taper`.
        if (p.getZ(i) > 0) p.setXY(i, p.getX(i) * taper, p.getY(i) * taper);
    }
    return g.translate(x, y, z);
}

/** Gives every corner its distance to the three sides of its triangle, 0 on a side and 1 at the
 *  corner opposite. The longest side of a triangle here is the diagonal of a flat face, which is
 *  no edge: it counts as far away. */
function addEdges(geometry: THREE.BufferGeometry): void {
    const position = geometry.getAttribute('position');
    const edges = new Float32Array(position.count * 3);
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < position.count; i += 3) {
        corners.forEach((c, k) => c.fromBufferAttribute(position, i + k));
        const sides = corners.map((_, k) => corners[(k + 1) % 3].distanceTo(corners[(k + 2) % 3]));
        const diagonal = sides.indexOf(Math.max(...sides));
        for (let k = 0; k < 3; k++) {
            edges[(i + k) * 3 + k] = 1;
            edges[(i + k) * 3 + diagonal] = 1;
        }
    }
    geometry.setAttribute('aEdge', new THREE.BufferAttribute(edges, 3));
}

/** The ship flown until its official model is there, or when there is none: a faceted hull. */
export function standInAsset(shape: StandInShape, color: number): ShipAsset {
    const parts: THREE.BufferGeometry[] = [];
    const engines: THREE.Vector3[] = [];
    if (shape === 'dart') {
        parts.push(box(0.26, 0.2, 1.5, 0, 0, 0.1, 0.12), box(0.12, 0.1, 0.5, 0, 0.12, 0.05, 0.4));
        for (const s of [-1, 1]) {
            const wing = box(0.62, 0.035, 0.6, s * 0.36, -0.02, -0.32, 0.35);
            wing.rotateZ(s * -0.14);
            parts.push(wing, box(0.14, 0.14, 0.6, s * 0.24, 0, -0.5, 0.7));
            engines.push(new THREE.Vector3(s * 0.24, 0, -0.82));
        }
        parts.push(box(0.05, 0.3, 0.36, 0, 0.2, -0.5, 0.3));
    } else if (shape === 'hauler') {
        parts.push(box(0.6, 0.42, 1.3, 0, 0, 0, 0.6), box(0.3, 0.2, 0.6, 0, 0.28, -0.1, 0.8));
        for (const s of [-1, 1]) {
            parts.push(box(0.22, 0.3, 1.1, s * 0.44, -0.06, -0.12, 0.8));
            engines.push(new THREE.Vector3(s * 0.44, -0.06, -0.7));
        }
    } else {
        parts.push(box(0.5, 0.3, 1.6, 0, 0, 0, 0.3), box(0.9, 0.12, 0.8, 0, -0.04, -0.3, 0.4));
        parts.push(box(0.2, 0.4, 0.5, 0, 0.26, -0.3, 0.6));
        for (const s of [-1, 1]) {
            parts.push(box(0.16, 0.24, 1.3, s * 0.52, 0, 0.05, 0.2));
            engines.push(new THREE.Vector3(s * 0.3, 0, -0.84));
        }
        engines.push(new THREE.Vector3(0, 0, -0.84));
    }
    const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
    parts.forEach((g) => g.dispose());
    merged.deleteAttribute('uv');
    merged.computeVertexNormals();
    addEdges(merged);
    addFractureNow(merged, CHUNKS[shape]);
    const tint = new THREE.Color(color);
    const surface = {
        color: tint.lerp(new THREE.Color(0x20242e), 0.75),
        metalness: 0.85,
        roughness: 0.38,
        flatShading: true,
    };
    return describe(merged, surface, engines, false);
}

/** Texture filtering along a surface seen at a slant. */
const ANISOTROPY = 4;

/** Bakes the loader's nested, scaled object into one plain geometry. */
export async function officialAsset(
    model: THREE.Group,
    shape: StandInShape,
    pause: Pause
): Promise<ShipAsset> {
    model.updateMatrixWorld(true);
    const toLocal = model.parent ? model.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
    const meshes: THREE.Mesh[] = [];
    const engines: THREE.Vector3[] = [];
    model.traverse((child) => {
        if (/engine/i.test(child.name)) {
            engines.push(child.getWorldPosition(new THREE.Vector3()).applyMatrix4(toLocal));
        }
        if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
    });
    if (meshes.length === 0) throw new Error('ship model has no mesh');
    const geometries = meshes.map((mesh) => {
        const whole = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
        const plain = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'uv']) {
            const attribute = whole.getAttribute(name);
            if (attribute) plain.setAttribute(name, attribute.clone());
        }
        return plain.applyMatrix4(mesh.matrixWorld.clone().premultiply(toLocal));
    });
    await pause();
    const geometry = geometries.length > 1 ? mergeGeometries(geometries) : geometries[0];
    if (!geometry) throw new Error('ship model has meshes of different kinds');
    await addFracture(geometry, CHUNKS[shape], pause);
    const m = meshes[0].material as THREE.MeshStandardMaterial;
    const surface = {
        map: m.map,
        normalMap: m.normalMap,
        roughnessMap: m.roughnessMap,
        metalnessMap: m.metalnessMap,
        roughness: 1,
        metalness: 1,
        emissiveMap: m.emissiveMap,
        emissive: new THREE.Color(0xffffff),
    };
    for (const map of texturesOf(surface)) map.anisotropy = ANISOTROPY;
    return describe(geometry, surface, engines, true);
}

/** Every texture a surface reads, once each. */
export function texturesOf(surface: THREE.MeshStandardMaterialParameters): THREE.Texture[] {
    const { map, normalMap, roughnessMap, metalnessMap, emissiveMap } = surface;
    const all = [map, normalMap, roughnessMap, metalnessMap, emissiveMap];
    return [...new Set(all.filter((t): t is THREE.Texture => !!t))];
}

/** A few triangles with the attributes and maps of a real hull, to compile its shader with before
 *  one is there. */
export function hullSample(official: boolean): ShipAsset {
    const sample = standInAsset('dart', 0xffffff);
    if (!official) return sample;
    const { position } = sample.geometry.attributes;
    sample.geometry.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array(position.count * 2), 2)
    );
    sample.geometry.deleteAttribute('aEdge');
    const pixel = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    pixel.needsUpdate = true;
    const lit = pixel.clone();
    lit.colorSpace = THREE.SRGBColorSpace;
    lit.needsUpdate = true;
    return {
        ...sample,
        official: true,
        surface: {
            map: lit,
            normalMap: pixel,
            roughnessMap: pixel,
            metalnessMap: pixel,
            roughness: 1,
            metalness: 1,
            emissiveMap: lit,
            emissive: new THREE.Color(0xffffff),
        },
    };
}
