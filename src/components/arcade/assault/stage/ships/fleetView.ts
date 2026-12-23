import * as THREE from 'three';
import { ROLL_SECONDS, WARNING_SECONDS } from '../../../../../utils/arcade/assault/constants';
import { smooth } from '../../../../../utils/arcade/assault/waves';
import type { AssaultState, Enemy, Vec3 } from '../../../../../utils/arcade/assault/types';
import type { Frame } from '../contracts';
import type { ShipAsset } from './shipAssets';
import { ShipBatch } from './shipBatch';
import { Plumes } from './plumes';
import { WingTrails } from './wingTrails';

export type Slot = 'pilot' | 'wing0' | 'wing1' | 'fighter' | 'heavy' | 'boss';

/** World scale of each slot; an asset's bounding diagonal is 2. */
export const SLOT_SCALE: Record<Slot, number> = {
    pilot: 1.8,
    wing0: 1.35,
    wing1: 1.35,
    fighter: 4.3,
    heavy: 8.4,
    boss: 27,
};
/** Living ships plus the wrecks still breaking up. */
const CAPACITY: Record<Slot, number> = {
    pilot: 1,
    wing0: 1,
    wing1: 1,
    fighter: 26,
    heavy: 9,
    boss: 1,
};
const WRECK_SECONDS: Partial<Record<Slot, number>> = { fighter: 1.5, heavy: 2.1, boss: 4.2 };
/** How long a beaten boss burns before it blows apart. */
const BOSS_BURN_SECONDS = 1.05;

interface Track {
    slot: Slot;
    yaw: number;
    pitch: number;
    roll: number;
    seen: boolean;
    matrix: THREE.Matrix4;
}

interface Wreck {
    slot: Slot;
    matrix: THREE.Matrix4;
    velocity: THREE.Vector3;
    spin: THREE.Vector3;
    age: number;
    seed: number;
    /** Seconds it burns whole before breaking. */
    burn: number;
    nextBlast: number;
}

/** Where and how big a wreck blows up, for the effects. */
export type Blast = (at: Vec3, size: number, final: boolean) => void;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const matrix = new THREE.Matrix4();
const turn = new THREE.Matrix4();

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
    private readonly batches = new Map<Slot, ShipBatch>();
    private readonly tracks = new Map<number, Track>();
    private wrecks: Wreck[] = [];
    private readonly colors: Record<Slot, THREE.Color> = {
        pilot: new THREE.Color(0xff4fd8),
        wing0: new THREE.Color(0xffffff),
        wing1: new THREE.Color(0xffffff),
        fighter: new THREE.Color(0xff3d81),
        heavy: new THREE.Color(0xff3d81),
        boss: new THREE.Color(0xff3d81),
    };
    private readonly tips = [new THREE.Vector3(), new THREE.Vector3()];
    private hitFlash = 0;
    private bank = 0;
    private pitch = 0;
    /** Sideways lean the stage adds in a cinematic. */
    pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };

    constructor(private readonly blast: Blast) {
        this.group.add(this.plumes.mesh, this.trails.mesh);
    }

    has(slot: Slot): boolean {
        return this.batches.has(slot);
    }

    /** Puts a ship in a slot, replacing the one there. */
    setShip(slot: Slot, asset: ShipAsset, color: number, rimPower: number): void {
        this.batches.get(slot)?.dispose();
        const batch = new ShipBatch(asset, CAPACITY[slot]);
        this.colors[slot].set(color);
        batch.glow.rim.set(color).lerp(new THREE.Color(0xffffff), 0.25);
        batch.glow.accent.set(color);
        batch.glow.rimPower = rimPower;
        this.batches.set(slot, batch);
        this.group.add(batch.mesh);
        if (slot === 'pilot') this.trails.setColor(this.colors.pilot);
    }

    removeShip(slot: Slot): void {
        this.batches.get(slot)?.dispose();
        this.batches.delete(slot);
    }

    /** Forgets every enemy and wreck, for a new sector or run. */
    clear(): void {
        this.tracks.clear();
        this.wrecks = [];
        this.hitFlash = 0;
    }

    hitPlayer(): void {
        this.hitFlash = 1;
    }

    /** Turns a killed enemy ship into a wreck, from where it was last drawn. */
    wreck(id: number, velocity: Vec3): void {
        const track = this.tracks.get(id);
        if (!track) return;
        this.tracks.delete(id);
        const boss = track.slot === 'boss';
        this.wrecks.push({
            slot: track.slot,
            matrix: track.matrix.clone(),
            velocity: new THREE.Vector3(velocity.x * 0.35, velocity.y * 0.35, boss ? 2 : 16),
            spin: new THREE.Vector3(
                (id % 3) * 0.5 - 0.5,
                (id % 5) * 0.35 - 0.7,
                boss ? 0.12 : (id % 7) * 0.5 - 1.5
            ),
            age: 0,
            seed: id % 97,
            burn: boss ? BOSS_BURN_SECONDS : 0,
            nextBlast: 0,
        });
    }

    private drawPlumes(
        slot: Slot,
        asset: ShipAsset,
        m: THREE.Matrix4,
        size: number,
        length: number,
        power: number
    ): void {
        const n = Math.min(asset.engines.length, 4);
        for (let i = 0; i < n; i++) {
            const width = size * (n > 2 ? 0.075 : 0.1);
            this.plumes.add(asset.engines[i], m, this.colors[slot], length, width, power);
        }
    }

    private drawPlayer(state: AssaultState, frame: Frame, surge: number): void {
        const batch = this.batches.get('pilot');
        const { player: p } = state;
        const dead = state.stage === 'dead';
        const ease = Math.min(1, frame.dt * 12);
        this.bank += (clamp(-p.vx * 0.032, -0.95, 0.95) - this.bank) * ease;
        this.pitch += (clamp(p.vy * 0.022, -0.5, 0.5) - this.pitch) * ease;
        this.hitFlash = Math.max(0, this.hitFlash - frame.dt * 4);
        if (!batch) return;
        let spin = 0;
        if (p.roll > 0) {
            const t = 1 - p.roll / ROLL_SECONDS;
            spin = -p.rollDir * Math.PI * 2 * (1 - (1 - t) ** 2.2);
        }
        const broken = dead ? Math.min(1, state.stageAge / 1.7) : 0;
        if (broken >= 1) return;
        const { pose } = this;
        const at = {
            x: p.x + pose.x,
            y: p.y + pose.y + Math.sin(frame.time * 1.9) * 0.06,
            z: pose.z,
        };
        const m = place(
            matrix,
            at,
            Math.PI + this.bank * 0.28 + pose.yaw,
            // The model is turned round to face away, which mirrors its pitch and roll.
            -this.pitch + pose.pitch,
            -(this.bank + spin) + pose.roll,
            SLOT_SCALE.pilot
        );
        const hurt = 1 - p.hull / p.maxHull;
        batch.add(m, {
            flash: this.hitFlash * 0.8,
            presence: 1,
            heat: dead ? 1 : clamp((hurt - 0.45) * 1.5, 0, 0.75),
            broken,
        });
        if (dead) return;
        const { half } = batch.asset;
        this.tips[0].set(half.x * 0.94, 0, -half.z * 0.35).applyMatrix4(m);
        this.tips[1].set(-half.x * 0.94, 0, -half.z * 0.35).applyMatrix4(m);
        const effort = Math.hypot(p.vx, p.vy) / 34 + (p.roll > 0 ? 0.8 : 0);
        this.trails.update(this.tips, clamp(0.03 + effort * 0.55, 0, 0.6), frame.dt);
        this.drawPlumes('pilot', batch.asset, m, SLOT_SCALE.pilot, 1.5 + surge * 5, 0.8 + surge);
    }

    private drawWings(state: AssaultState, frame: Frame, surge: number): void {
        state.wingmen.forEach((w, i) => {
            const slot = i === 0 ? 'wing0' : 'wing1';
            const batch = this.batches.get(slot);
            if (!batch) return;
            const bank = this.bank * 0.7 + Math.sin(frame.time * 0.9 + i * 2) * 0.06;
            // Out of the fight they fall away behind the camera.
            const away = state.stage === 'dead' ? state.stageAge * 9 : 0;
            const at = {
                x: w.x + (i === 0 ? -away : away) + this.pose.x,
                y: w.y + away * 0.4 + this.pose.y,
                z: 2.2 + this.pose.z * 0.9,
            };
            const m = place(matrix, at, Math.PI + bank * 0.2, -this.pitch * 0.6, -bank, 1.35);
            batch.add(m);
            this.drawPlumes(slot, batch.asset, m, 1.35, 1.1 + surge * 4, 0.7 + surge);
        });
    }

    private drawEnemy(e: Enemy, slot: Slot, state: AssaultState, frame: Frame): void {
        const batch = this.batches.get(slot);
        let track = this.tracks.get(e.id);
        if (!track) {
            track = { slot, yaw: 0, pitch: 0, roll: 0, seen: true, matrix: new THREE.Matrix4() };
            this.tracks.set(e.id, track);
        }
        track.seen = true;
        const speed = Math.hypot(e.vx, e.vy, e.vz);
        // Fast ships point where they fly; slow ones face the player.
        const fast = slot === 'boss' ? 0 : smooth((speed - 14) / 26);
        const p = state.player;
        const lookX = p.x * 0.4 - e.x;
        const lookY = p.y * 0.4 - e.y;
        const yawTo = Math.atan2(lookX, -e.z);
        const pitchTo = -Math.atan2(lookY, -e.z);
        const yawFly = Math.atan2(e.vx, e.vz);
        const pitchFly = -Math.atan2(e.vy, Math.hypot(e.vx, e.vz) || 1);
        const ease = Math.min(1, frame.dt * 5);
        let wantYaw = yawTo * (1 - fast) + yawFly * fast;
        if (slot === 'boss') {
            // Tail first as it overtakes, then about; in the fight it shows its flanks.
            wantYaw =
                state.stage === 'warning'
                    ? Math.PI * (1 - smooth((state.stageAge / WARNING_SECONDS - 0.42) / 0.42))
                    : yawTo + Math.sin(frame.time * 0.45) * 0.42;
            if (state.stage === 'warning') track.yaw = wantYaw;
        }
        track.yaw +=
            Math.atan2(Math.sin(wantYaw - track.yaw), Math.cos(wantYaw - track.yaw)) * ease;
        track.pitch += (pitchTo * (1 - fast) + pitchFly * fast - track.pitch) * ease;
        const lean = slot === 'boss' ? 0.012 : 0.03;
        track.roll += (clamp(-e.vx * lean, -1, 1) - track.roll) * ease;
        const size = SLOT_SCALE[slot];
        place(track.matrix, e, track.yaw, track.pitch, track.roll, size);
        if (!batch) return;
        const hurt = 1 - e.hp / e.maxHp;
        batch.add(
            track.matrix,
            {
                flash: e.flash * (slot === 'boss' ? 0.25 : 0.7),
                presence: slot === 'boss' ? 1 : smooth(e.age / 0.7),
                heat: hurt > 0.02 ? 0.25 + hurt * 0.75 : 0,
            },
            e.id % 97
        );
        this.drawPlumes(slot, batch.asset, track.matrix, size, size * 0.8, 0.7);
    }

    private drawWrecks(frame: Frame): void {
        this.wrecks = this.wrecks.filter((w) => {
            const batch = this.batches.get(w.slot);
            const seconds = WRECK_SECONDS[w.slot] ?? 1.5;
            const wasWhole = w.age < w.burn;
            w.age += frame.dt;
            const { dt } = frame;
            euler.set(w.spin.x * dt, w.spin.y * dt, w.spin.z * dt);
            w.matrix.decompose(position, quaternion, scale);
            turn.makeRotationFromEuler(euler);
            const at = position.clone().addScaledVector(w.velocity, dt);
            quaternion.multiply(new THREE.Quaternion().setFromRotationMatrix(turn));
            w.matrix.compose(at, quaternion, scale);
            if (w.age < w.burn && w.age >= w.nextBlast) {
                w.nextBlast = w.age + 0.13;
                const r = scale.x * 0.55;
                const a = w.age * 47;
                this.blast(
                    {
                        x: at.x + Math.sin(a) * r,
                        y: at.y + Math.cos(a * 1.7) * r * 0.5,
                        z: at.z + 4,
                    },
                    1.4,
                    false
                );
            }
            if (wasWhole && w.age >= w.burn && w.burn > 0) this.blast(at, 6, true);
            const broken = Math.max(0, (w.age - w.burn) / seconds);
            if (broken >= 1 || !batch) return false;
            batch.add(
                w.matrix,
                { heat: 1, broken: Math.max(broken, w.burn > 0 ? 0 : 0.01) },
                w.seed
            );
            return true;
        });
    }

    /** `surge` 0..1 is how hard the engines burn (a warp). `state` null draws no run at all. */
    update(state: AssaultState | null, frame: Frame, surge: number): void {
        for (const batch of this.batches.values()) batch.begin(frame.time);
        this.plumes.begin(frame.time);
        this.trails.mesh.visible = !!state && state.stage !== 'dead';
        if (state) {
            for (const t of this.tracks.values()) t.seen = false;
            for (const e of state.enemies) {
                if (e.age < 0) continue;
                if (e.kind === 'fighter' || e.kind === 'heavy' || e.kind === 'boss') {
                    this.drawEnemy(e, e.kind, state, frame);
                }
            }
            this.drawWrecks(frame);
            for (const [id, t] of this.tracks) if (!t.seen) this.tracks.delete(id);
            this.drawPlayer(state, frame, surge);
            this.drawWings(state, frame, surge);
        }
        for (const batch of this.batches.values()) batch.end();
        this.plumes.end();
    }

    dispose(): void {
        for (const batch of this.batches.values()) batch.dispose();
        this.batches.clear();
        this.plumes.dispose();
        this.trails.dispose();
        this.group.removeFromParent();
    }
}
