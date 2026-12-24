import * as THREE from 'three';
import { ROLL_SECONDS } from '../../../../../utils/arcade/assault/constants';
import { smooth } from '../../../../../utils/arcade/assault/paths';
import { sectorAt } from '../../../../../utils/arcade/assault/sectors';
import type { AssaultState, Enemy, Vec3 } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import type { ShipAsset } from './hullAsset';
import { HullSlot, type HullLook } from './hullSlot';
import { Plumes } from './plumes';
import { WingTrails } from './wingTrails';

export type Slot = 'pilot' | 'wing0' | 'wing1' | 'fighter' | 'heavy' | 'boss';
export const SLOTS: readonly Slot[] = ['pilot', 'wing0', 'wing1', 'fighter', 'heavy', 'boss'];

/** World scale of each slot; an asset's bounding diagonal is 2. The pilot's own scale depends on
 *  its silhouette, see `heroScale`. The simulation places a boss's nodes for the scale here. */
export const SLOT_SCALE: Record<Slot, number> = {
    pilot: 1.8,
    wing0: 1.35,
    wing1: 1.35,
    fighter: 6.9,
    heavy: 13,
    boss: 66,
};

/** The scale at which a hull's silhouette from behind is as large as any other's: a slim ship is
 *  drawn bigger than one that is all wings. `half` are the asset's half extents. */
export function heroScale({ x, y }: { x: number; y: number }): number {
    const silhouette = Math.sqrt(x * Math.max(0.55 * x, 1.35 * y));
    return clamp(2.05 * (0.62 / Math.max(0.05, silhouette)) ** 0.9, 2.05, 3.6);
}

/** Living ships plus the wrecks still breaking up. */
const CAPACITY: Record<Slot, number> = {
    pilot: 1,
    wing0: 1,
    wing1: 1,
    fighter: 26,
    heavy: 9,
    boss: 1,
};
const LOOKS: Record<Slot, HullLook> = {
    pilot: { rimPower: 0.55, lamps: 1.1, spill: 1, dark: 0.3 },
    wing0: { rimPower: 0.4, lamps: 1.1, spill: 0.8, dark: 0.4 },
    wing1: { rimPower: 0.4, lamps: 1.1, spill: 0.8, dark: 0.4 },
    fighter: { rimPower: 1.1, lamps: 1.8 },
    heavy: { rimPower: 0.9, lamps: 1.8 },
    boss: { rimPower: 0.45, lamps: 1.7, studio: 0.8 },
};
const WRECK_SECONDS: Record<'fighter' | 'heavy' | 'boss', number> = {
    fighter: 1.5,
    heavy: 2.1,
    boss: 4.2,
};
/** Seconds the plates round a destroyed node take to come off, and between two of the small
 *  blasts that run over a beaten boss. */
const WOUND_SECONDS = 1.5;
const BURN_BLAST_SECONDS = 0.13;
/** Seconds the player's wreckage lasts, those it takes to become a ship again for the debrief, and
 *  how far apart it starts from. */
const WRECKED_SECONDS = 2.6;
const REBUILD_SECONDS = 1.5;
const REBUILT_FROM = 0.8;

interface Track {
    slot: Slot;
    yaw: number;
    pitch: number;
    roll: number;
    seen: boolean;
    matrix: THREE.Matrix4;
}

interface Wreck {
    slot: 'fighter' | 'heavy' | 'boss';
    matrix: THREE.Matrix4;
    velocity: THREE.Vector3;
    spin: THREE.Vector3;
    age: number;
    seed: number;
}

/** Small blasts that run over a burning wreck, for the effects. */
export type Blast = (at: Vec3, size: number) => void;

function clamp(n: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, n));
}

const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const turned = new THREE.Quaternion();
const scale = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const matrix = new THREE.Matrix4();

function place(
    out: THREE.Matrix4,
    at: Vec3,
    yaw: number,
    pitch: number,
    roll: number,
    size: number
): THREE.Matrix4 {
    euler.set(pitch, yaw, roll);
    return out.compose(
        position.set(at.x, at.y, at.z),
        quaternion.setFromEuler(euler),
        scale.setScalar(size)
    );
}

/** Every ship on the stage: the player and wingmen, the enemy ships and their wrecks. */
export class FleetView {
    readonly group = new THREE.Group();
    readonly plumes = new Plumes();
    private readonly trails = new WingTrails();
    private readonly slots: Record<Slot, HullSlot>;
    private readonly tracks = new Map<number, Track>();
    private wrecks: Wreck[] = [];
    private readonly tips = [new THREE.Vector3(), new THREE.Vector3()];
    private hitFlash = 0;
    private bank = 0;
    private pitch = 0;
    private kick = 0;
    private pilotSize = SLOT_SCALE.pilot;
    /** 0..1 per node of the boss: how far the hull round a destroyed one has come apart. */
    private readonly wounds = [0, 0, 0, 0];
    /** Whether the wounds have been read from a fight yet: those found then are old. */
    private woundsKnown = false;
    private burning = false;
    private nextBlast = 0;
    private rebuilt = 0;

    /** Where a cinematic holds the player's ship, on top of where it flies. */
    readonly pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    /** How far the wingmen have fallen away to the sides, in units. */
    apart = 0;
    /** 0..1: an extra push of the player's engines, over what a warp asks of them. */
    boost = 0;
    /** 0..1: how far the player's ship is on show rather than in flight, which leaves no vapour. */
    posed = 0;
    /** Draws the player's ship whole even after it was destroyed. */
    whole = false;
    /** A colour docked on the player's ship, and its strength 0..1. */
    readonly wash = new THREE.Color();
    washPower = 0;

    constructor(private readonly blast: Blast) {
        const slot = (name: Slot) => new HullSlot(this.group, CAPACITY[name]);
        this.slots = {
            pilot: slot('pilot'),
            wing0: slot('wing0'),
            wing1: slot('wing1'),
            fighter: slot('fighter'),
            heavy: slot('heavy'),
            boss: slot('boss'),
        };
        this.group.add(this.plumes.mesh, this.trails.mesh);
    }

    has(slot: Slot): boolean {
        return this.slots[slot].asset !== null;
    }

    /** Puts a ship in a slot; the one there turns into it. A `hologram` is a stand-in still
     *  waiting for its official hull. */
    setShip(
        slot: Slot,
        asset: ShipAsset,
        color: number,
        options: { hologram?: boolean; instantly?: boolean } = {}
    ): void {
        const first = !this.has(slot);
        this.slots[slot].put(asset, color, LOOKS[slot], options);
        if (slot !== 'pilot') return;
        if (first || options.instantly) this.pilotSize = heroScale(asset.half);
    }

    /** No official hull will come: the slot's hologram becomes solid. */
    harden(slot: Slot): void {
        this.slots[slot].harden();
    }

    removeShip(slot: Slot): void {
        this.slots[slot].clear();
    }

    /** Forgets every enemy and wreck, for a new sector or run. */
    clear(): void {
        this.tracks.clear();
        this.wrecks = [];
        this.hitFlash = 0;
        this.kick = 0;
        this.burning = false;
        this.wounds.fill(0);
        this.woundsKnown = false;
        this.rebuilt = 0;
        this.whole = false;
        this.boost = 0;
        this.trails.reset();
    }

    hitPlayer(): void {
        this.hitFlash = 1;
    }

    /** The guns push the ship back a little. */
    recoil(): void {
        this.kick = Math.min(0.3, this.kick + 0.12);
    }

    /** The world size the player's ship is drawn at. */
    get heroSize(): number {
        return this.pilotSize;
    }

    /** Turns a killed enemy ship into a wreck, from where it was last drawn. */
    wreck(id: number): void {
        const track = this.tracks.get(id);
        if (!track || (track.slot !== 'fighter' && track.slot !== 'heavy')) return;
        this.tracks.delete(id);
        this.wrecks.push({
            slot: track.slot,
            matrix: track.matrix.clone(),
            velocity: new THREE.Vector3(0, 0, 16),
            spin: new THREE.Vector3(
                (id % 3) * 0.5 - 0.5,
                (id % 5) * 0.35 - 0.7,
                (id % 7) * 0.5 - 1.5
            ),
            age: 0,
            seed: id % 97,
        });
    }

    private drawPlumes(
        slot: Slot,
        m: THREE.Matrix4,
        size: number,
        length: number,
        power: number
    ): void {
        const { asset, color } = this.slots[slot];
        if (!asset) return;
        const n = Math.min(asset.engines.length, 4);
        for (let i = 0; i < n; i++) {
            const width = size * (n > 2 ? 0.042 : 0.056);
            this.plumes.add(asset.engines[i], m, color, length, width, power);
        }
    }

    private drawPlayer(state: AssaultState, frame: Frame, surge: number, realDt: number): void {
        const slot = this.slots.pilot;
        const { player: p } = state;
        const dead = state.stage === 'dead' && !this.whole;
        const ease = Math.min(1, frame.dt * 12);
        this.bank += (clamp(-p.vx * 0.032, -0.95, 0.95) - this.bank) * ease;
        this.pitch += (clamp(p.vy * 0.022, -0.5, 0.5) - this.pitch) * ease;
        this.hitFlash = Math.max(0, this.hitFlash - realDt * 4);
        this.kick *= Math.exp(-30 * realDt);
        if (!slot.asset) return;
        const size = heroScale(slot.asset.half);
        this.pilotSize += (size - this.pilotSize) * Math.min(1, realDt * 6);
        this.rebuilt =
            state.stage === 'dead' && this.whole
                ? Math.min(1, this.rebuilt + realDt / REBUILD_SECONDS)
                : 0;
        let spin = 0;
        if (p.roll > 0) {
            const t = 1 - p.roll / ROLL_SECONDS;
            spin = -p.rollDir * Math.PI * 2 * (1 - (1 - t) ** 2.2);
        }
        // For the debrief the wreckage flies back together.
        const back = state.stage === 'dead' && this.whole ? 1 - smooth(this.rebuilt) : 0;
        const broken = dead ? 0.02 + state.stageAge / WRECKED_SECONDS : back * REBUILT_FROM;
        if (broken >= 1) return;
        const { pose } = this;
        const at = {
            x: p.x + pose.x,
            y: p.y + pose.y + Math.sin(frame.time * 1.9) * 0.06,
            z: pose.z + this.kick,
        };
        const m = place(
            matrix,
            at,
            Math.PI + this.bank * 0.28 + pose.yaw,
            // The model is turned round to face away, which mirrors its pitch and roll.
            -this.pitch + pose.pitch,
            -(this.bank + spin) + pose.roll,
            this.pilotSize
        );
        const hurt = 1 - p.hull / p.maxHull;
        for (const glow of slot.glows) {
            glow.wash.copy(this.wash);
            glow.washPower = this.washPower;
        }
        slot.add(m, {
            flash: this.hitFlash * 1.2,
            heat: dead ? 1 : this.whole ? back : clamp((hurt - 0.35) * 1.5, 0, 0.85),
            broken,
        });
        if (dead) return;
        this.tips.forEach((tip, i) => tip.copy(slot.asset!.tips[i]).applyMatrix4(m));
        const effort = Math.hypot(p.vx, p.vy) / 34 + (p.roll > 0 ? 0.8 : 0);
        const vapour = clamp(0.015 + effort * 0.65 + this.boost * 0.4, 0, 0.8) * (1 - this.posed);
        this.trails.update(this.tips, vapour, frame.dt, frame.camera.position);
        const push = Math.max(surge, this.boost * 0.7);
        const burn = this.whole ? smooth(this.rebuilt * 2 - 1) : 1;
        this.drawPlumes(
            'pilot',
            m,
            SLOT_SCALE.pilot,
            2.4 + push * 8,
            (0.64 + push * 0.8) * (state.stage === 'dead' ? burn : 1)
        );
    }

    private drawWings(state: AssaultState, frame: Frame, surge: number): void {
        state.wingmen.forEach((w, i) => {
            const name = i === 0 ? 'wing0' : 'wing1';
            const slot = this.slots[name];
            if (!slot.asset) return;
            const bank = this.bank * 0.7 + Math.sin(frame.time * 0.9 + i * 2) * 0.06;
            // Out of the fight they fall away behind the camera.
            const away = (state.stage === 'dead' ? state.stageAge * 9 : 0) + this.apart;
            if (away > 40) return;
            const at = {
                x: w.x + (i === 0 ? -away : away) + this.pose.x,
                y: w.y + away * 0.4 + this.pose.y,
                z: 2.2 + this.pose.z * 0.9,
            };
            const size = SLOT_SCALE[name];
            const m = place(matrix, at, Math.PI + bank * 0.2, -this.pitch * 0.6, -bank, size);
            slot.add(m);
            const push = Math.max(surge, this.boost * 0.5);
            this.drawPlumes(name, m, size, 1.8 + push * 6, 0.56 + push * 0.8);
        });
    }

    private trackOf(id: number, slot: Slot): Track {
        let track = this.tracks.get(id);
        if (!track) {
            track = { slot, yaw: 0, pitch: 0, roll: 0, seen: true, matrix: new THREE.Matrix4() };
            this.tracks.set(id, track);
        }
        track.seen = true;
        return track;
    }

    private drawEnemy(e: Enemy, name: 'fighter' | 'heavy', state: AssaultState, frame: Frame) {
        const track = this.trackOf(e.id, name);
        const speed = Math.hypot(e.vx, e.vy, e.vz);
        // Fast ships point where they fly; slow ones face the player.
        const fast = smooth((speed - 14) / 26);
        const p = state.player;
        const lookX = p.x * 0.4 - e.x;
        const lookY = p.y * 0.4 - e.y;
        const yawTo = Math.atan2(lookX, -e.z);
        const pitchTo = -Math.atan2(lookY, -e.z);
        const yawFly = Math.atan2(e.vx, e.vz);
        const pitchFly = -Math.atan2(e.vy, Math.hypot(e.vx, e.vz) || 1);
        const ease = Math.min(1, frame.dt * 5);
        const wantYaw = yawTo * (1 - fast) + yawFly * fast;
        track.yaw +=
            Math.atan2(Math.sin(wantYaw - track.yaw), Math.cos(wantYaw - track.yaw)) * ease;
        track.pitch += (pitchTo * (1 - fast) + pitchFly * fast - track.pitch) * ease;
        track.roll += (clamp(-e.vx * 0.03, -1, 1) - track.roll) * ease;
        const size = SLOT_SCALE[name];
        place(track.matrix, e, track.yaw, track.pitch, track.roll, size);
        const hurt = 1 - e.hp / e.maxHp;
        this.slots[name].add(
            track.matrix,
            {
                flash: e.flash * 0.9,
                presence: smooth(e.age / 0.7),
                heat: hurt > 0.02 ? 0.25 + hurt * 0.75 : 0,
            },
            e.id % 97
        );
        this.drawPlumes(name, track.matrix, size, size * 1.1, 0.56);
    }

    /** The boss in its fight, turned as the simulation has it, for its nodes sit on the hull. */
    private drawBoss(e: Enemy, state: AssaultState): void {
        const { yaw, bank } = state.boss ?? { yaw: 0, bank: 0 };
        const m = place(matrix, e, yaw, 0, bank, SLOT_SCALE.boss);
        const hurt = 1 - e.hp / e.maxHp;
        const heat = hurt > 0.02 ? 0.2 + hurt * 0.65 + (state.boss?.enraged ? 0.1 : 0) : 0;
        this.slots.boss.add(m, { flash: e.flash * 0.16, heat });
        this.drawPlumes('boss', m, SLOT_SCALE.boss, SLOT_SCALE.boss * 0.8, 0.6);
    }

    /** Opens the hull where nodes used to sit. */
    private stepWounds(state: AssaultState, dt: number): void {
        const fighting = state.stage === 'boss' || state.stage === 'cleared';
        if (!state.boss || !fighting) {
            this.woundsKnown = false;
            this.wounds.fill(0);
        } else {
            const left = new Set<number>();
            for (const e of state.enemies) if (e.kind === 'node' && e.hp > 0) left.add(e.mount);
            this.wounds.forEach((age, mount) => {
                const open = !left.has(mount);
                const next = this.woundsKnown ? Math.min(1, age + dt / WOUND_SECONDS) : 1;
                this.wounds[mount] = open ? next : 0;
            });
            this.woundsKnown = true;
        }
        const { hardpoints } = sectorAt(state.sector);
        for (const glow of this.slots.boss.glows) {
            glow.wounds.forEach((wound, i) => {
                const { at } = hardpoints[i];
                const k = 1 / SLOT_SCALE.boss;
                wound.set(at.x * k, at.y * k, at.z * k, this.wounds[i]);
            });
        }
    }

    /** A beaten boss burns where it stopped until the simulation says it blows apart. */
    private drawBeaten(state: AssaultState, frame: Frame, realDt: number): void {
        const burning = state.stage === 'cleared' && state.blastIn !== null;
        const { yaw, bank } = state.boss ?? { yaw: 0, bank: 0 };
        if (burning) {
            const { blastAt: at } = state;
            // It shudders, but stays where the simulation has it: the stumps on it burn too.
            const shudder = frame.reducedMotion ? 0 : 0.35;
            const x = at.x + Math.sin(frame.time * 53) * shudder;
            const y = at.y + Math.sin(frame.time * 47) * shudder;
            const m = place(matrix, { x, y, z: at.z }, yaw, 0, bank, SLOT_SCALE.boss);
            this.slots.boss.add(m, { heat: 1 });
            this.nextBlast -= realDt;
            if (this.nextBlast <= 0 && state.stageAge > 0.01) {
                this.nextBlast = BURN_BLAST_SECONDS;
                const a = state.blastIn! * 41;
                this.blast(
                    { x: at.x + Math.sin(a) * 26, y: at.y + Math.cos(a * 1.7) * 15, z: at.z + 22 },
                    1.6
                );
            }
        } else if (this.burning && state.stage === 'cleared') {
            const { blastAt: at } = state;
            this.wrecks.push({
                slot: 'boss',
                matrix: place(new THREE.Matrix4(), at, yaw, 0, bank, SLOT_SCALE.boss),
                velocity: new THREE.Vector3(0, -1.5, 9),
                spin: new THREE.Vector3(0.05, 0.08, 0.12),
                age: 0,
                seed: 5,
            });
        }
        this.burning = burning;
    }

    private drawWrecks(dt: number): void {
        this.wrecks = this.wrecks.filter((w) => {
            w.age += dt;
            const broken = Math.max(0.01, w.age / WRECK_SECONDS[w.slot]);
            if (broken >= 1) return false;
            w.matrix.decompose(position, quaternion, scale);
            position.addScaledVector(w.velocity, dt);
            quaternion.multiply(
                turned.setFromEuler(euler.set(w.spin.x * dt, w.spin.y * dt, w.spin.z * dt))
            );
            w.matrix.compose(position, quaternion, scale);
            this.slots[w.slot].add(w.matrix, { heat: 1, broken }, w.seed);
            return true;
        });
    }

    /** `surge` 0..1 is how hard the engines burn (a warp). `state` null draws no run at all. */
    update(state: AssaultState | null, frame: Frame, surge: number, realDt: number): void {
        for (const name of SLOTS) this.slots[name].begin(frame.time, frame.dim, realDt);
        this.plumes.begin(frame.time);
        this.trails.mesh.visible = !!state && (state.stage !== 'dead' || this.whole);
        if (state) {
            this.stepWounds(state, frame.dt);
            for (const t of this.tracks.values()) t.seen = false;
            for (const e of state.enemies) {
                if (e.age < 0) continue;
                if (e.kind === 'fighter' || e.kind === 'heavy') {
                    this.drawEnemy(e, e.kind, state, frame);
                } else if (e.kind === 'boss') this.drawBoss(e, state);
            }
            this.drawBeaten(state, frame, realDt);
            this.drawWrecks(frame.dt);
            for (const [id, t] of this.tracks) if (!t.seen) this.tracks.delete(id);
            this.drawPlayer(state, frame, surge, realDt);
            this.drawWings(state, frame, surge);
        }
        for (const name of SLOTS) this.slots[name].end();
        this.plumes.end();
    }

    dispose(): void {
        for (const name of SLOTS) this.slots[name].clear();
        this.plumes.dispose();
        this.trails.dispose();
        this.group.removeFromParent();
    }
}
