import type * as THREE from 'three';
import { sectorAt } from '../../../../utils/arcade/assault/sectors';
import type { Pad } from './pad';
import type { FleetView, Slot } from './ships/fleetView';
import { LOAD_ORDER, ShipLibrary, type StandInShape } from './ships/shipAssets';

/** A ship as the game hands it to the stage. */
export interface StageShip {
    visualKey: string | null;
    color: number;
}

const SHAPES: Record<Slot, StandInShape> = {
    pilot: 'dart',
    wing0: 'dart',
    wing1: 'dart',
    fighter: 'dart',
    heavy: 'hauler',
    boss: 'dreadnought',
};
const ENEMIES = ['fighter', 'heavy', 'boss'] as const;
const WINGS = ['wing0', 'wing1'] as const;
/** How long the choice of a ship has to rest before its model is worth downloading. */
const BROWSE_SECONDS = 0.15;
/** How long everything else waits for the pilot's own ship: as the hangar opens, before that is
 *  known, and once it is on its way. */
const OPENING_SECONDS = 1;
const PILOT_SECONDS = 8;

const enemyKeys = (sector: number | null): string[] =>
    sector === null ? [] : ENEMIES.map((slot) => sectorAt(sector).cast[slot].visualKey);

/**
 * Decides which ships are on the stage and which are downloaded. A slot shows a hologram at once
 * and turns into the official hull when that arrives; a later choice for the same slots always
 * wins, however late an earlier one's hull comes in.
 */
export class Casting {
    private readonly library = new ShipLibrary();
    private closed = false;
    /** Render keys worth keeping: the ships flown, the sector's and the next one's, the pad's. */
    private squad: (string | null)[] = [];
    private sector: number | null = null;
    private next: number | null = null;
    private onPad: string | null = null;
    private squadRequest = 0;
    private castRequest = 0;
    private padRequest = 0;
    private browsing = 0;

    constructor(
        private readonly fleet: FleetView,
        private readonly pad: Pad
    ) {}

    private async fill(
        slot: Slot,
        { visualKey, color }: StageShip,
        order: number,
        current: () => boolean
    ): Promise<void> {
        const shape = SHAPES[slot];
        const ready = this.library.ready(visualKey);
        if (ready) {
            this.fleet.setShip(slot, ready, color, { instantly: true });
            return;
        }
        this.fleet.setShip(slot, this.library.standIn(shape, color), color, {
            instantly: true,
            hologram: visualKey !== null,
        });
        const asset = await this.library.request(visualKey, shape, order);
        if (this.closed || !current()) return;
        if (asset) this.fleet.setShip(slot, asset, color);
        else this.fleet.harden(slot);
    }

    /** Lets go of every ship that is neither flown, fought, on the pad nor up next. */
    private keep(): void {
        this.library.retain([
            ...this.squad,
            ...enemyKeys(this.sector),
            ...enemyKeys(this.next),
            this.onPad,
        ]);
    }

    /** Puts a sector's enemy ships into the fleet, and lets go of the last sector's. */
    async cast(sector: number, current: () => boolean): Promise<void> {
        const request = ++this.castRequest;
        const { cast, accent } = sectorAt(sector);
        this.sector = sector;
        this.next = null;
        this.keep();
        await Promise.all(
            ENEMIES.map((slot) =>
                this.fill(
                    slot,
                    { visualKey: cast[slot].visualKey, color: accent },
                    LOAD_ORDER[slot],
                    () => request === this.castRequest && current()
                )
            )
        );
    }

    /** Downloads and decodes a sector's enemy ships without showing them. */
    preload(sector: number): void {
        this.next = sector;
        const { cast } = sectorAt(sector);
        for (const slot of ENEMIES) {
            void this.library.request(cast[slot].visualKey, SHAPES[slot], LOAD_ORDER[slot]);
        }
    }

    /** Puts the flown ship and its wingmen into the fleet. */
    async crew(pilot: StageShip, wings: readonly StageShip[]): Promise<void> {
        const request = ++this.squadRequest;
        const current = () => request === this.squadRequest;
        const flown = wings.slice(0, WINGS.length);
        this.squad = [pilot, ...flown].map((ship) => ship.visualKey);
        this.keep();
        for (const slot of WINGS.slice(flown.length)) this.fleet.removeShip(slot);
        await Promise.all([
            this.fill('pilot', pilot, LOAD_ORDER.pilot, current),
            ...flown.map((ship, i) => this.fill(WINGS[i], ship, LOAD_ORDER.wing, current)),
        ]);
    }

    /** The hangar is open: its ship comes before any other. */
    openPad(): void {
        this.sector = null;
        this.library.favourPilot(OPENING_SECONDS);
    }

    /** Puts a ship on the hangar's pad. Only one the choice rests on is downloaded. */
    async show({ visualKey, color }: StageShip): Promise<void> {
        const request = ++this.padRequest;
        const current = () => request === this.padRequest && !this.closed;
        window.clearTimeout(this.browsing);
        const ready = this.library.ready(visualKey);
        this.pad.show(ready ?? this.library.standIn('dart', color), color, !ready && !!visualKey);
        if (!ready && visualKey) {
            await new Promise<void>((resolve) => {
                this.browsing = window.setTimeout(resolve, BROWSE_SECONDS * 1000);
            });
            if (!current()) return;
        }
        this.onPad = visualKey;
        this.keep();
        if (ready || !visualKey) return;
        this.library.favourPilot(PILOT_SECONDS);
        const asset = await this.library.request(visualKey, 'dart', LOAD_ORDER.pilot);
        if (!current()) return;
        if (asset) this.pad.show(asset, color, false);
        else this.pad.harden();
    }

    /** Clears the pad. What it was waiting for no longer matters. */
    closePad(): void {
        this.padRequest++;
        window.clearTimeout(this.browsing);
        this.onPad = null;
        this.pad.clear();
    }

    /** Once per frame, before it is drawn. */
    tick(renderer: THREE.WebGLRenderer): void {
        this.library.tick(renderer);
    }

    dispose(): void {
        this.closed = true;
        this.closePad();
        this.library.dispose();
    }
}
