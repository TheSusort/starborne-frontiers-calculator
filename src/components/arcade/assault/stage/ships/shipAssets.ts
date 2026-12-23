import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadShipModelLoader, shipModelsEnabled } from '../../../ships/arcadeFlags';
import { createPinSet, setArcadeOpen } from '../../../ships/modelPins';
import { addFracture } from './fracture';

/** One ship's geometry and surface, ready to be drawn by a `ShipBatch`: centred, nose towards
 *  +z, up +y, bounding-box diagonal 2. */
export interface ShipAsset {
    geometry: THREE.BufferGeometry;
    surface: THREE.MeshStandardMaterialParameters;
    /** Engine positions, in the geometry's space. */
    engines: THREE.Vector3[];
    /** Half extents of the bounding box. */
    half: THREE.Vector3;
}

export type StandInShape = 'dart' | 'hauler' | 'dreadnought';

/** Chunks a hull breaks into. */
const CHUNKS: Record<StandInShape, number> = { dart: 22, hauler: 34, dreadnought: 70 };

function finish(
    geometry: THREE.BufferGeometry,
    surface: THREE.MeshStandardMaterialParameters,
    engines: THREE.Vector3[],
    shape: StandInShape
): ShipAsset {
    addFracture(geometry, CHUNKS[shape]);
    geometry.computeBoundingBox();
    const half = (geometry.boundingBox ?? new THREE.Box3()).getSize(new THREE.Vector3());
    half.multiplyScalar(0.5);
    if (engines.length === 0) engines.push(new THREE.Vector3(0, 0, -half.z));
    return { geometry, surface, engines, half };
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

/** The ship flown when no official model is available: a plain faceted hull. */
export function standInAsset(shape: StandInShape, color: number): ShipAsset {
    const parts: THREE.BufferGeometry[] = [];
    const engines: THREE.Vector3[] = [];
    if (shape === 'dart') {
        parts.push(box(0.26, 0.2, 1.5, 0, 0, 0.1, 0.12));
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
    merged.computeVertexNormals();
    const tint = new THREE.Color(color);
    return finish(
        merged,
        {
            color: tint.clone().lerp(new THREE.Color(0x20242e), 0.75),
            metalness: 0.85,
            roughness: 0.38,
            flatShading: true,
        },
        engines,
        shape
    );
}

/** Bakes the loader's nested, scaled object into one plain geometry. */
function fromModel(model: THREE.Group, shape: StandInShape): ShipAsset {
    model.updateMatrixWorld(true);
    const toLocal = model.parent ? model.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
    const geometries: THREE.BufferGeometry[] = [];
    const engines: THREE.Vector3[] = [];
    let source: THREE.MeshStandardMaterial | null = null;
    model.traverse((child) => {
        if (/engine/i.test(child.name)) {
            engines.push(child.getWorldPosition(new THREE.Vector3()).applyMatrix4(toLocal));
        }
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        source = mesh.material as THREE.MeshStandardMaterial;
        const whole = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
        const plain = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'uv']) {
            const attribute = whole.getAttribute(name);
            if (attribute) plain.setAttribute(name, attribute.clone());
        }
        geometries.push(plain.applyMatrix4(mesh.matrixWorld.clone().premultiply(toLocal)));
    });
    const geometry = geometries.length > 1 ? mergeGeometries(geometries) : geometries[0];
    const m = source as THREE.MeshStandardMaterial | null;
    if (!geometry || !m) throw new Error('ship model has no mesh');
    return finish(
        geometry,
        {
            map: m.map,
            normalMap: m.normalMap,
            roughnessMap: m.roughnessMap,
            metalnessMap: m.metalnessMap,
            roughness: 1,
            metalness: 1,
            emissiveMap: m.emissiveMap,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: 3,
        },
        engines,
        shape
    );
}

/**
 * Loads ship assets by official render key and keeps them for the session. A null key, a build
 * without the official models or a failed download gives the stand-in hull.
 */
export class ShipLibrary {
    private readonly assets = new Map<string, Promise<ShipAsset>>();
    private readonly made: ShipAsset[] = [];
    private readonly pins = createPinSet({ urgent: true });
    private readonly keys = new Set<string>();
    private disposed = false;

    get(visualKey: string | null, shape: StandInShape, color: number): Promise<ShipAsset> {
        const id = visualKey ?? `stand-in:${shape}:${color}`;
        let asset = this.assets.get(id);
        if (!asset) {
            asset = this.load(visualKey, shape, color);
            this.assets.set(id, asset);
        }
        return asset;
    }

    private async load(key: string | null, shape: StandInShape, color: number) {
        let asset: ShipAsset | null = null;
        if (key && shipModelsEnabled()) {
            setArcadeOpen(true);
            this.keys.add(key);
            this.pins.set(this.keys);
            try {
                const { loadShipModel } = await loadShipModelLoader();
                asset = fromModel(await loadShipModel(key), shape);
            } catch {
                this.keys.delete(key);
                this.pins.set(this.keys);
            }
        }
        asset ??= standInAsset(shape, color);
        if (this.disposed) asset.geometry.dispose();
        else this.made.push(asset);
        return asset;
    }

    dispose(): void {
        this.disposed = true;
        this.pins.clear();
        for (const asset of this.made) asset.geometry.dispose();
        this.assets.clear();
    }
}
