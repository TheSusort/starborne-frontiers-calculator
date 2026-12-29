import type * as THREE from 'three';
import { runWhenIdle } from '../../../idle';
import { loadShipModelLoader, shipModelsEnabled } from '../../../ships/arcadeFlags';
import { createPinSet, setArcadeOpen } from '../../../ships/modelPins';
import {
    officialAsset,
    standInAsset,
    texturesOf,
    type ShipAsset,
    type StandInShape,
} from './hullAsset';

export { standInAsset, type ShipAsset, type StandInShape } from './hullAsset';

/** Which hull is worth waiting for most; lower comes first. */
export const LOAD_ORDER = { pilot: 0, fighter: 1, heavy: 2, boss: 3, wing: 4, later: 5 } as const;

/** Models on their way at once. The pilot's never waits for a place. */
const PARALLEL = 2;
/** Seconds until a failed download is tried again, each time. */
const RETRY_SECONDS = [2, 6, 15];
/** Without a `tick` for this long, nothing is being drawn. */
const IDLE_SECONDS = 0.5;

interface Entry {
    key: string;
    shape: StandInShape;
    order: number;
    state: 'waiting' | 'loading' | 'done';
    asset: Promise<ShipAsset | null>;
    settle: (asset: ShipAsset | null) => void;
    made: ShipAsset | null;
}

/**
 * Loads official hulls by render key, the most wanted first, and keeps each until `retain` leaves
 * it out. Textures go to the graphics card one per `tick`, so no frame pays for a whole ship.
 */
export class ShipLibrary {
    private readonly entries = new Map<string, Entry>();
    private readonly standIns = new Map<string, ShipAsset>();
    private readonly pins = createPinSet({ urgent: true });
    private readonly uploads: { texture: THREE.Texture; done?: () => void }[] = [];
    private readonly timers = new Set<number>();
    private trim: (() => void) | null = null;
    private heldUntil = 0;
    private ticked = -Infinity;
    private disposed = false;

    /** The plain hull shown until an official one is there. */
    standIn(shape: StandInShape, color: number): ShipAsset {
        const id = `${shape}:${color}`;
        let asset = this.standIns.get(id);
        if (!asset) {
            asset = standInAsset(shape, color);
            this.standIns.set(id, asset);
        }
        return asset;
    }

    /** The official hull if it is there already. */
    ready(key: string | null): ShipAsset | null {
        return (key && this.entries.get(key)?.made) || null;
    }

    /** The official hull once it has arrived; null when there is none to be had. */
    request(key: string | null, shape: StandInShape, order: number): Promise<ShipAsset | null> {
        if (!key || !shipModelsEnabled() || this.disposed) return Promise.resolve(null);
        let entry = this.entries.get(key);
        if (!entry) {
            let settle!: Entry['settle'];
            const asset = new Promise<ShipAsset | null>((resolve) => (settle = resolve));
            entry = { key, shape, order, state: 'waiting', asset, settle, made: null };
            this.entries.set(key, entry);
        }
        entry.order = Math.min(entry.order, order);
        this.pump();
        return entry.asset;
    }

    /** The official hull, or the stand-in when there is none. */
    async get(key: string | null, shape: StandInShape, color: number): Promise<ShipAsset> {
        return (await this.request(key, shape, LOAD_ORDER.pilot)) ?? this.standIn(shape, color);
    }

    /** Lets nothing but the pilot's ship load for this long, or until that is done. */
    favourPilot(seconds: number): void {
        this.heldUntil = performance.now() + seconds * 1000;
        this.later(seconds, () => this.pump());
    }

    /** Drops every ship but these, and what the graphics card holds of them. */
    retain(keys: Iterable<string | null>): void {
        const wanted = new Set(keys);
        for (const [key, entry] of this.entries) {
            if (wanted.has(key)) continue;
            this.entries.delete(key);
            entry.settle(null);
            entry.made?.geometry.dispose();
        }
        this.pin();
        this.trim?.();
        this.pump();
    }

    private pin(): void {
        this.pins.set(
            [...this.entries.values()].filter((e) => e.state !== 'waiting').map((e) => e.key)
        );
    }

    private later(seconds: number, run: () => void): void {
        const id = window.setTimeout(() => {
            this.timers.delete(id);
            if (!this.disposed) run();
        }, seconds * 1000);
        this.timers.add(id);
    }

    private pump(): void {
        if (this.disposed) return;
        const all = [...this.entries.values()];
        const waiting = all.filter((e) => e.state === 'waiting').sort((a, b) => a.order - b.order);
        let busy = all.filter((e) => e.state === 'loading').length;
        const held = performance.now() < this.heldUntil;
        for (const entry of waiting) {
            const urgent = entry.order === LOAD_ORDER.pilot;
            if (!urgent && (held || busy >= PARALLEL)) break;
            busy++;
            void this.load(entry, 0);
        }
    }

    private async load(entry: Entry, attempt: number): Promise<void> {
        entry.state = 'loading';
        setArcadeOpen(true);
        this.pin();
        const current = () => !this.disposed && this.entries.get(entry.key) === entry;
        let asset: ShipAsset | null = null;
        try {
            const loader = await loadShipModelLoader();
            this.trim ??= () => loader.trimShipModelsToClosedSize();
            const model = await loader.loadShipModel(entry.key);
            if (current()) {
                asset = await runWhenIdle((slice) =>
                    officialAsset(model, entry.shape, () => slice.next())
                );
                await this.upload(texturesOf(asset.surface));
            }
        } catch {
            if (current() && attempt < RETRY_SECONDS.length) {
                this.later(RETRY_SECONDS[attempt], () => {
                    if (current()) void this.load(entry, attempt + 1);
                });
                return;
            }
        }
        if (!current()) {
            asset?.geometry.dispose();
            return;
        }
        if (entry.order === LOAD_ORDER.pilot) this.heldUntil = 0;
        entry.state = 'done';
        entry.made = asset;
        // Given up on for now: the next one to ask for it starts over.
        if (!asset) this.entries.delete(entry.key);
        this.pin();
        entry.settle(asset);
        this.pump();
    }

    /** Resolves once `tick` has uploaded them all, or when nothing ticks: a hull is not held back
     *  for a stage that does not draw. */
    private upload(textures: THREE.Texture[]): Promise<void> {
        if (textures.length === 0) return Promise.resolve();
        return new Promise((resolve) => {
            textures.forEach((texture, i) =>
                this.uploads.push({
                    texture,
                    done: i === textures.length - 1 ? resolve : undefined,
                })
            );
            const watch = () => {
                if (this.uploads.length === 0) return;
                if (performance.now() - this.ticked < IDLE_SECONDS * 1000) {
                    this.later(IDLE_SECONDS, watch);
                    return;
                }
                for (const { done } of this.uploads.splice(0)) done?.();
            };
            this.later(IDLE_SECONDS, watch);
        });
    }

    /** Once per frame: hands the graphics card one texture. */
    tick(renderer: THREE.WebGLRenderer): void {
        this.ticked = performance.now();
        const next = this.uploads.shift();
        if (!next) return;
        renderer.initTexture(next.texture);
        next.done?.();
    }

    dispose(): void {
        this.disposed = true;
        for (const id of this.timers) window.clearTimeout(id);
        this.timers.clear();
        for (const { done } of this.uploads.splice(0)) done?.();
        for (const entry of this.entries.values()) {
            entry.settle(null);
            entry.made?.geometry.dispose();
        }
        this.entries.clear();
        for (const asset of this.standIns.values()) asset.geometry.dispose();
        this.standIns.clear();
        this.pins.clear();
        // Models still on their way are then dropped, instead of parsed in front of the page.
        setArcadeOpen(false);
        this.trim?.();
    }
}
