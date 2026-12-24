import * as THREE from 'three';
import { smooth } from '../../../../utils/arcade/assault/paths';
import type { HangarLaunchPose } from './environments/hangar';
import { heroScale } from './ships/fleetView';
import type { ShipAsset } from './ships/hullAsset';
import { HullSlot, type HullLook } from './ships/hullSlot';
import { Plumes } from './ships/plumes';

const PAD_SCALE = 2.6;
/** The glossy floor shows what stands on it. */
const FLOOR = -1.6;
/** How the ship stands before it starts to turn. */
const FIRST_TURN = 0.7;
const LOOK: HullLook = { rimPower: 0.7, lamps: 2, spill: 0, studio: 0.55 };

const mirrored = new THREE.Matrix4()
    .makeTranslation(0, FLOOR * 2, 0)
    .multiply(new THREE.Matrix4().makeScale(1, -1, 1));

/** The ship on the hangar's pad, its reflection, and its flight out through the bay door. */
export class Pad {
    readonly group = new THREE.Group();
    private readonly ship = new HullSlot(this.group, 1);
    private readonly mirror = new HullSlot(this.group, 1);
    private readonly plumes = new Plumes(4);
    private readonly place = new THREE.Matrix4();
    private readonly below = new THREE.Matrix4();
    private turn = FIRST_TURN;
    private lift = 0;

    constructor() {
        this.group.add(this.plumes.mesh);
    }

    get asset(): ShipAsset | null {
        return this.ship.asset;
    }

    /** Puts a ship on the pad; the one there turns into it. */
    show(asset: ShipAsset, color: number, hologram: boolean): void {
        const first = this.ship.asset === null;
        const changed = this.ship.color.getHex() !== color;
        this.ship.put(asset, color, LOOK, { hologram });
        this.mirror.put(asset, color, { ...LOOK, rimPower: 0.5 }, { hologram });
        // The reflection is drawn under the glossy floor, before it.
        this.mirror.order = -1;
        if (first) this.lift = 1;
        else if (changed) this.lift = Math.max(this.lift, 0.35);
    }

    harden(): void {
        this.ship.harden();
        this.mirror.harden();
    }

    clear(): void {
        this.ship.clear();
        this.mirror.clear();
        this.turn = FIRST_TURN;
        this.lift = 0;
    }

    /** `pose` is set while the ship launches; `surge` is how hard its engines burn, 0..1. */
    update(
        frame: { time: number; realDt: number; calm: boolean },
        pose: HangarLaunchPose | null,
        surge: number
    ): void {
        const { time, realDt, calm } = frame;
        const { asset } = this.ship;
        this.group.visible = asset !== null;
        this.plumes.begin(time);
        if (!asset) return;
        this.lift = Math.max(0, this.lift - realDt * 1.4);
        const at = new THREE.Vector3(0, 0, 0);
        const euler = new THREE.Euler(0, this.turn, 0, 'YXZ');
        let size = PAD_SCALE;
        if (pose) {
            // Round by the shorter way to face the door, down -z.
            const door = Math.PI + Math.round((this.turn - Math.PI) / (2 * Math.PI)) * 2 * Math.PI;
            at.copy(pose.ship);
            euler.set(
                pose.pitch,
                THREE.MathUtils.lerp(this.turn, door, pose.turn),
                pose.roll,
                'YXZ'
            );
            // It leaves at the size it flies at.
            size = THREE.MathUtils.lerp(PAD_SCALE, heroScale(asset.half), smooth(-at.z / 120));
        } else {
            this.turn += calm ? 0 : realDt * 0.32;
            const bob = calm ? 0 : Math.sin(time * 1.1) * 0.07;
            at.y = bob + smooth(this.lift) * 0.5;
        }
        this.place.compose(
            at,
            new THREE.Quaternion().setFromEuler(euler),
            new THREE.Vector3().setScalar(size)
        );
        this.below.multiplyMatrices(mirrored, this.place);
        this.ship.begin(time, 0, realDt);
        this.mirror.begin(time, 0, realDt);
        for (const glow of this.ship.glows) glow.spill = surge;
        this.ship.add(this.place);
        // Past the door there is no floor to stand over.
        if (at.z > -58) this.mirror.add(this.below);
        this.ship.end();
        this.mirror.end();
        if (surge > 0) {
            const n = Math.min(asset.engines.length, 4);
            const width = n > 2 ? 0.1 : 0.13;
            for (let i = 0; i < n; i++) {
                this.plumes.add(
                    asset.engines[i],
                    this.place,
                    this.ship.color,
                    1 + 9 * surge,
                    width,
                    0.5 + 1.1 * surge
                );
            }
        }
        this.plumes.end();
    }

    dispose(): void {
        this.clear();
        this.plumes.dispose();
        this.group.removeFromParent();
    }
}
