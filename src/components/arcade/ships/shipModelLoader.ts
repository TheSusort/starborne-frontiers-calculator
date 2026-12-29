import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { abortError, runWhenIdle } from '../idle';
import { fetchLeanFbx } from './fbxLean';
import { createLoadCache } from './loadCache';
import { isArcadeOpen, isModelPinned, isModelUrgent } from './modelPins';

const BASE = 'https://starborne.com/ship-renders';
/** A download that has not moved for this long is given up. */
const STALL_MS = 10_000;
/** An FBX file larger than this holds more than a hull; see `fbxLean`. */
const LARGE_FBX_BYTES = 2.5e6;
/** Decoded models kept at once (each holds roughly 10 MB of textures); pinned ones are extra. */
export const MODEL_CACHE_SIZE = 8;
/** Decoded models kept while the arcade is closed. */
export const MODEL_CACHE_CLOSED_SIZE = 2;
/** The FBX's own texture references are replaced below, so its requests resolve to nothing. */
const EMPTY_PIXEL =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

export function modelUrls(key: string) {
    const k = encodeURIComponent(key);
    const at = (suffix: string) => `${BASE}/${k}/${k}_${suffix}`;
    return {
        fbx: at('LOD0.fbx'),
        albedo: at('A.webp'),
        emissive: at('E.webp'),
        normal: at('N.webp'),
        orm: at('ORM.webp'),
    };
}

interface Vec3 {
    x: number;
    y: number;
    z: number;
}

/**
 * Renders face +Z with +Y up and their `EngineFX*` markers at the rear, except a few authored
 * standing on their tail: longest along Y with the engines at one end of it. Returns the
 * rotation about X that turns such a model nose-forward (engines toward -Z), else 0.
 * `engineOffset` is the engine markers' centroid relative to the model's centre.
 */
export function noseUpCorrection(size: Vec3, engineOffset: Vec3 | null): number {
    if (!engineOffset) return 0;
    const tallest = size.y > size.x && size.y > size.z;
    const enginesAlongY =
        Math.abs(engineOffset.y) > Math.abs(engineOffset.x) &&
        Math.abs(engineOffset.y) > Math.abs(engineOffset.z);
    if (!tallest || !enginesAlongY) return 0;
    return engineOffset.y < 0 ? Math.PI / 2 : -Math.PI / 2;
}

function engineCentroid(object: THREE.Object3D): THREE.Vector3 | null {
    const sum = new THREE.Vector3();
    let n = 0;
    object.updateMatrixWorld(true);
    object.traverse((child) => {
        if (!/engine/i.test(child.name)) return;
        sum.add(child.getWorldPosition(new THREE.Vector3()));
        n++;
    });
    return n > 0 ? sum.divideScalar(n) : null;
}

/** Runs `task`, and rejects once `STALL_MS` pass without it calling `progress`; its signal then
 *  aborts. A slow download that still moves is never cut off. */
function withStallTimeout<T>(
    what: string,
    task: (progress: () => void, signal: AbortSignal) => Promise<T>
): Promise<T> {
    return new Promise((resolve, reject) => {
        const abort = new AbortController();
        let id: ReturnType<typeof setTimeout> | undefined;
        const progress = () => {
            clearTimeout(id);
            id = setTimeout(() => {
                reject(new Error(`${what} timed out`));
                abort.abort();
            }, STALL_MS);
        };
        progress();
        task(progress, abort.signal).then(
            (v) => {
                clearTimeout(id);
                resolve(v);
            },
            (e: unknown) => {
                clearTimeout(id);
                reject(e instanceof Error ? e : new Error(String(e)));
            }
        );
    });
}

/** Downloads the model's file; one with far more in it than a hull is cut down on the way. */
function loadFbx(
    url: string,
    manager: THREE.LoadingManager,
    progress: () => void,
    signal: AbortSignal
): Promise<ArrayBuffer> {
    const loader = new THREE.FileLoader(manager).setResponseType('arraybuffer');
    return new Promise((resolve, reject) => {
        let lean = false;
        signal.addEventListener('abort', () => loader.abort());
        const plain = loader.loadAsync(url, (e) => {
            progress();
            // A compressed answer does not say how long it is; then it shows as it arrives.
            if (lean || Math.max(e.total, e.loaded) < LARGE_FBX_BYTES) return;
            lean = true;
            loader.abort();
            resolve(fetchLeanFbx(url, { signal, onProgress: progress }));
        }) as Promise<ArrayBuffer>;
        // Once `lean`, the promise is settled and the aborted download's failure is of no interest.
        plain.then(resolve, reject);
    });
}

/** Turned upside down, as WebGL wants pictures, with their colours left alone. */
const BITMAP_OPTIONS: ImageBitmapOptions = {
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
};

/** Tries `BITMAP_OPTIONS` on a red pixel over a black one: some browsers have `createImageBitmap`
 *  but ignore or reject its options. */
async function testBitmaps(): Promise<boolean> {
    if (typeof createImageBitmap === 'undefined') return false;
    try {
        const pixels = new ImageData(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 255]), 1, 2);
        const bitmap = await createImageBitmap(pixels, BITMAP_OPTIONS);
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 2;
        const context = canvas.getContext('2d');
        context?.drawImage(bitmap, 0, 0);
        bitmap.close();
        return context?.getImageData(0, 0, 1, 1).data[0] === 0;
    } catch {
        return false;
    }
}

let bitmaps: Promise<boolean> | null = null;
/** Whether pictures can be decoded off the main thread the way WebGL wants them. */
const decodesBitmaps = (): Promise<boolean> => (bitmaps ??= testBitmaps());

/** Uploading a decoded bitmap takes a fraction of the time an image element does, which the
 *  browser decodes inside the frame that first draws it. */
async function loadTexture(
    url: string,
    progress: () => void,
    signal: AbortSignal
): Promise<THREE.Texture> {
    if (!(await decodesBitmaps())) {
        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin('anonymous');
        const texture = await loader.loadAsync(url);
        progress();
        return texture;
    }
    const loader = new THREE.FileLoader().setResponseType('blob');
    // `FileLoader` joins a new request to one under way for the same file, so a stalled one has to
    // end before a retry can start its own.
    signal.addEventListener('abort', () => loader.abort());
    const blob = (await loader.loadAsync(url, progress)) as unknown as Blob;
    const bitmap = await createImageBitmap(blob, BITMAP_OPTIONS);
    progress();
    const texture = new THREE.Texture(bitmap);
    texture.flipY = false;
    texture.needsUpdate = true;
    return texture;
}

async function load(key: string): Promise<THREE.Group> {
    const urls = modelUrls(key);
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => (url === urls.fbx ? url : EMPTY_PIXEL));
    const [buffer, albedo, emissive, normal, orm] = await withStallTimeout(
        `ship model ${key}`,
        (progress, signal) =>
            Promise.all([
                loadFbx(urls.fbx, manager, progress, signal),
                loadTexture(urls.albedo, progress, signal),
                loadTexture(urls.emissive, progress, signal),
                loadTexture(urls.normal, progress, signal),
                loadTexture(urls.orm, progress, signal),
            ])
    );
    // The parse is one long synchronous block, so it waits for idle time, and while the queue
    // holds heavy work back (mid-run) for any ship but the one being flown. A parse still
    // queued when the arcade closes is dropped unless the model is pinned.
    const object = await runWhenIdle(
        () => {
            if (!isArcadeOpen() && !isModelPinned(key)) throw abortError();
            return new FBXLoader(manager).parse(buffer, '');
        },
        { heavy: () => !isModelUrgent(key) }
    );
    albedo.colorSpace = THREE.SRGBColorSpace;
    emissive.colorSpace = THREE.SRGBColorSpace;
    normal.colorSpace = THREE.NoColorSpace;
    orm.colorSpace = THREE.NoColorSpace;
    // The material matches the official viewer's: ORM's roughness (G) and metalness (B) at full
    // scale, its occlusion channel (R) unused, the emissive lights at the game's HDR strength,
    // and the hull casting and receiving its own shadows.
    const material = new THREE.MeshStandardMaterial({
        map: albedo,
        normalMap: normal,
        roughnessMap: orm,
        metalnessMap: orm,
        roughness: 1,
        metalness: 1,
        envMapIntensity: 0.35,
        emissiveMap: emissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 2,
    });
    object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.material = material;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
    });
    // Orient, centre and normalise so callers can frame any ship the same way: nose toward +Z,
    // up +Y, bounding-box diagonal 2.
    const raw = new THREE.Box3().setFromObject(object);
    const engines = engineCentroid(object);
    object.rotateX(
        noseUpCorrection(
            raw.getSize(new THREE.Vector3()),
            engines && engines.sub(raw.getCenter(new THREE.Vector3()))
        )
    );
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3()).length() || 1;
    object.position.sub(box.getCenter(new THREE.Vector3()));
    const wrapper = new THREE.Group();
    wrapper.add(object);
    wrapper.scale.setScalar(2 / size);
    return wrapper;
}

/** Frees the GPU copies of `model`'s geometry, materials and textures in every renderer; a
 *  renderer that draws the model again uploads them afresh. */
export function releaseGpu(model: THREE.Object3D): void {
    const materials = new Set<THREE.Material>();
    model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material;
        if (!material) return;
        for (const m of Array.isArray(material) ? material : [material]) materials.add(m);
    });
    for (const material of materials) {
        for (const value of Object.values(material)) {
            if (value instanceof THREE.Texture) value.dispose();
        }
        material.dispose();
    }
}

const evictionListeners = new Set<(model: THREE.Group, key: string) => void>();

/** Calls `listener` with every model the cache evicts, after its GPU copies are released. */
export function onShipModelEvicted(listener: (model: THREE.Group, key: string) => void) {
    evictionListeners.add(listener);
    return () => evictionListeners.delete(listener);
}

const cache = createLoadCache<THREE.Group>({
    size: MODEL_CACHE_SIZE,
    load,
    isPinned: isModelPinned,
    onEvict: (model, key) => {
        releaseGpu(model);
        for (const listener of evictionListeners) listener(model, key);
    },
});

/**
 * Cached by key, the least recently used evicted beyond `MODEL_CACHE_SIZE` unless pinned (see
 * `modelPins`); a failed or stalled load is dropped so a later call retries. `STALL_MS` bounds
 * the wait for the next bytes, not the whole download or the wait for idle time to parse it.
 * Callers fall back to the portrait on rejection.
 */
export function loadShipModel(key: string): Promise<THREE.Group> {
    return cache.get(key);
}

/** Evicts unpinned models down to `MODEL_CACHE_CLOSED_SIZE`, `keep`'s among them. */
export function trimShipModelsToClosedSize(keep?: string | null): void {
    cache.trim(MODEL_CACHE_CLOSED_SIZE, keep ?? undefined);
}
