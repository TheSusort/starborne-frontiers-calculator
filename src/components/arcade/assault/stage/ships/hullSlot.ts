import * as THREE from 'three';
import type { ShipAsset } from './hullAsset';
import { ShipBatch, type HullGlow, type ShipCondition } from './shipBatch';

/** Seconds the front of light takes from nose to tail when one hull replaces another. */
const CHANGE_SECONDS = 0.7;

/** How a hull is lit, besides its colour. */
export type HullLook = Partial<Omit<HullGlow, 'rim' | 'accent' | 'wash' | 'wounds'>>;

interface Layer {
    batch: ShipBatch;
    /** 0..1 how far it has been built. */
    grown: number;
}

const WHITE = new THREE.Color(0xffffff);

/**
 * A place for one kind of ship. Putting another hull in it changes the ships drawn there along a
 * front of light that runs down them, so a hologram turns into the official hull in flight.
 */
export class HullSlot {
    private layers: Layer[] = [];
    private solid = 1;
    readonly color = new THREE.Color(0xffffff);

    constructor(
        private readonly parent: THREE.Object3D,
        private readonly capacity: number
    ) {}

    /** The hull that is there, or on its way in. */
    get asset(): ShipAsset | null {
        return this.layers.at(-1)?.batch.asset ?? null;
    }

    /** The light of every hull in the slot; changes last until the next `put`. */
    get glows(): HullGlow[] {
        return this.layers.map((l) => l.batch.glow);
    }

    /** `instantly` leaves the front of light out. */
    put(
        asset: ShipAsset,
        color: number,
        look: HullLook,
        { instantly = false, hologram = false } = {}
    ): void {
        this.color.set(color);
        const top = this.layers.at(-1);
        if (top?.batch.asset === asset) {
            this.light(top.batch, look);
            this.solid = hologram ? 0 : 1;
            return;
        }
        const batch = new ShipBatch(asset, this.capacity);
        this.light(batch, look);
        this.solid = hologram ? 0 : 1;
        batch.glow.solid = asset.official ? 1 : this.solid;
        if (instantly) this.clear();
        // Never more than two: what an interrupted change was turning into gives way.
        else if (this.layers.length > 1) this.layers.splice(0, 1)[0].batch.dispose();
        if (this.layers.length > 0) this.layers[0].grown = 1;
        this.layers.push({ batch, grown: this.layers.length === 0 ? 1 : 0 });
        this.parent.add(batch.mesh);
    }

    private light({ glow }: ShipBatch, look: HullLook): void {
        glow.rim.copy(this.color).lerp(WHITE, 0.25);
        glow.accent.copy(this.color);
        Object.assign(glow, look);
    }

    /** Hardens a hologram into a plain solid hull, when no official one will come. */
    harden(): void {
        this.solid = 1;
    }

    /** Before the frame's ships are added. `realDt` runs the change of hulls. */
    begin(time: number, dim: number, realDt: number): void {
        const top = this.layers.at(-1);
        if (top && top.grown < 1) {
            top.grown = Math.min(1, top.grown + realDt / CHANGE_SECONDS);
            if (top.grown >= 1 && this.layers.length > 1) {
                this.layers.splice(0, 1)[0].batch.dispose();
            }
        }
        for (const { batch } of this.layers) {
            const { glow, asset } = batch;
            if (!asset.official) {
                const step = realDt / 0.6;
                glow.solid += THREE.MathUtils.clamp(this.solid - glow.solid, -step, step);
            }
            batch.begin(time, dim);
        }
    }

    add(matrix: THREE.Matrix4, condition: Partial<ShipCondition> = {}, seed = 0): void {
        const { presence = 1 } = condition;
        const top = this.layers.at(-1);
        for (const layer of this.layers) {
            const t = top?.grown ?? 1;
            // A ship on its own way in or out shows whichever hull has got further.
            const share = layer === top ? Math.min(presence, t) : presence < 1 ? 0 : 1 + t;
            if (share > 0 && share < 2) {
                layer.batch.add(matrix, { ...condition, presence: share }, seed);
            }
        }
    }

    end(): void {
        for (const { batch } of this.layers) batch.end();
    }

    /** `renderOrder` of its hulls. */
    set order(order: number) {
        for (const { batch } of this.layers) batch.mesh.renderOrder = order;
    }

    clear(): void {
        for (const { batch } of this.layers) batch.dispose();
        this.layers = [];
    }
}
