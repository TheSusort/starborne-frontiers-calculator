import * as THREE from 'three';
import { AIM_DEPTH, CAMERA_FOV, WARNING_SECONDS } from '../../../../utils/arcade/assault/constants';
import { BOSS_ENTRANCE } from '../../../../utils/arcade/assault/boss';
import { cameraEye } from '../../../../utils/arcade/assault/sim';
import type { AssaultState, Vec3 } from '../../../../utils/arcade/assault/types';
import { smooth } from '../../../../utils/arcade/assault/paths';
import { hangarCamera, type HangarLaunchPose } from './environments/hangar';

/**
 * A camera position described round the player's ship: `around` is the angle about the vertical (0
 * behind the ship, a quarter turn on its right, half a turn ahead of it), `above` the angle over
 * the horizon, `away` the distance. `x` and `y` are where on the screen the ship stands, -1..1.
 * Moving from one shot to another in these terms never loses sight of the ship.
 */
export interface Shot {
    around: number;
    above: number;
    away: number;
    x: number;
    y: number;
    fov: number;
}

/** How fast the shake jitters, in swings a second, and how fast it dies down. */
const SHAKE_RATE = 16;
const SHAKE_FADE = 1.7;
/** At full trauma: radians of turning, radians of rolling and units of moving about. */
const SHAKE_TURN = 0.028;
const SHAKE_ROLL = 0.034;
const SHAKE_MOVE = 0.34;
/** Portrait screens see less to the sides, so they get a wider view. */
const PORTRAIT_FOV = 14;

/** The fly-past after a boss's blast, by seconds of the game's own time since: the camera swings
 *  round ahead of the ship, which comes at it, goes by close and burns away into the distance.
 *  Angles grow all the way, so it is one sweep round the ship, which keeps below the middle of the
 *  picture for the title there. */
const FLY_PAST: readonly (Shot & { at: number })[] = [
    { at: 0.45, around: 0, above: 0.2, away: 11.7, x: 0, y: -0.2, fov: 60 },
    { at: 1.2, around: 1.35, above: 0.1, away: 7, x: -0.12, y: -0.32, fov: 54 },
    { at: 1.9, around: 2.65, above: 0.14, away: 8.5, x: 0.05, y: -0.36, fov: 46 },
    { at: 2.5, around: 4.2, above: 0.1, away: 4.6, x: 0, y: -0.4, fov: 62 },
    { at: 3.6, around: 5.9, above: 0.24, away: 11, x: -0.05, y: -0.42, fov: 58 },
];
/** The drawn scale of a ship the fly-past's distances are meant for. */
const FLY_PAST_SIZE = 2.6;

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const TURN = Math.PI * 2;

/** Smooth noise over time, -1..1; `channel` picks one of many that have nothing to do with each
 *  other. */
export function jitter(time: number, channel: number): number {
    const at = (n: number) => {
        const s = Math.sin(n * 127.1 + channel * 311.7) * 43758.5453;
        return (s - Math.floor(s)) * 2 - 1;
    };
    const i = Math.floor(time);
    return mix(at(i), at(i + 1), smooth(time - i));
}

/** The fly-past's shot at `t`; before it starts and after it ends, its first and last. */
export function flyPast(t: number): Shot {
    const last = FLY_PAST.length - 1;
    let i = 0;
    while (i < last - 1 && t >= FLY_PAST[i + 1].at) i++;
    const p = [
        FLY_PAST[Math.max(0, i - 1)],
        FLY_PAST[i],
        FLY_PAST[i + 1],
        FLY_PAST[Math.min(last, i + 2)],
    ];
    const span = p[2].at - p[1].at;
    const u = clamp((t - p[1].at) / span, 0, 1);
    // A curve through every shot that does not stop at any of them.
    const through = (key: keyof Shot) => {
        const [a, b, c, d] = p.map((shot) => shot[key]);
        const into = i === 0 ? 0 : ((c - a) / (p[2].at - p[0].at)) * span;
        const out = i === last - 1 ? 0 : ((d - b) / (p[3].at - p[1].at)) * span;
        const u2 = u * u;
        const u3 = u2 * u;
        return (
            (2 * u3 - 3 * u2 + 1) * b +
            (u3 - 2 * u2 + u) * into +
            (3 * u2 - 2 * u3) * c +
            (u3 - u2) * out
        );
    };
    return {
        around: through('around'),
        above: through('above'),
        away: through('away'),
        x: through('x'),
        y: through('y'),
        fov: through('fov'),
    };
}

/** The ship lit three-quarter in what the draft and debrief panels leave free: the right half of
 *  the screen, or the upper one in portrait. `size` is the ship's drawn scale. */
export function showcaseShot(aspect: number, size: number): Shot {
    const portrait = aspect < 1;
    return {
        // Looking ahead, where every sector has its sight, and never round to where the skies keep
        // the bare lamps that hulls gleam with. The ship turns instead.
        around: 0.1,
        above: 0.13,
        away: size * Math.max(3.4, 2.9 / aspect),
        x: portrait ? 0 : 0.46,
        y: portrait ? 0.46 : 0.02,
        fov: 38,
    };
}

export interface RunView {
    state: AssaultState;
    realDt: number;
    /** 0..1 how deep in a jump's tunnel the ship is, and how far its build-up has come. */
    depth: number;
    building: number;
    calm: boolean;
    /** The drawn ship's offset from where it flies, and its drawn scale. */
    offset: Vec3;
    size: number;
    /** 0..1: how much of the showcase shot is in place. */
    showcase: number;
    /** The game's own seconds since the boss blew apart; negative while it has not. */
    sinceBlast: number;
}

const AHEAD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);

/** Moves the stage's camera: behind the ship in flight, round it in cinematics. */
export class CameraRig {
    readonly camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 6000);
    /** The camera without its shake, which the pointer aims through. */
    private readonly steady = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 6000);
    private readonly eye = new THREE.Vector3(0, 2.3, 11.5);
    private readonly look = new THREE.Vector3(0, 0, -60);
    private readonly ship = new THREE.Vector3();
    private readonly ray = new THREE.Vector3();
    private readonly chase = new THREE.Quaternion();
    private readonly turned = new THREE.Quaternion();
    private readonly wander = new THREE.Euler();
    readonly aimPoint = new THREE.Vector3(0, 0, -AIM_DEPTH);
    private trauma = 0;
    /** A shake held up by something that goes on, like a boss's engines overhead. */
    rumble = 0;
    private lean = 0;
    private kick = 0;
    private squeeze = 0;
    private bossView = 0;
    private clock = 0;

    /** Adds to the shake; 1 is as hard as it gets. */
    shake(amount: number): void {
        this.trauma = Math.min(1, this.trauma + amount);
    }

    /** Throws the view open for a moment, 0..1; a negative amount draws it in. */
    push(amount: number): void {
        if (amount >= 0) this.kick = Math.max(this.kick, amount);
        else this.squeeze = Math.max(this.squeeze, -amount);
    }

    /** How open the view is thrown right now, 0..1. */
    get pushed(): number {
        return this.kick;
    }

    get shaking(): number {
        return Math.max(this.trauma, this.rumble);
    }

    /** Forgets what was going on, for a new run. */
    reset(): void {
        this.trauma = 0;
        this.rumble = 0;
        this.kick = 0;
        this.squeeze = 0;
        this.bossView = 0;
        this.lean = 0;
    }

    setAspect(aspect: number): void {
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();
    }

    /** The pointer's ray, for the simulation. */
    aim(nx: number, ny: number): { eye: Vec3; aim: Vec3 } {
        const { steady } = this;
        const d = this.ray.set(nx, ny, 0.5).unproject(steady).sub(steady.position);
        // Always ahead: an extreme pointer never turns the ray sideways.
        const t = (-AIM_DEPTH - steady.position.z) / Math.min(-0.2 * d.length(), d.z);
        this.aimPoint.copy(steady.position).addScaledVector(d, t);
        const { x, y, z } = steady.position;
        return { eye: { x, y, z }, aim: { x: this.aimPoint.x, y: this.aimPoint.y, z: -AIM_DEPTH } };
    }

    /** Where a world position lies on the drawn picture, -1..1, or null when it is out of view. */
    project(at: Vec3): { x: number; y: number } | null {
        const p = this.ray.set(at.x, at.y, at.z).project(this.camera);
        if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
        return { x: p.x, y: p.y };
    }

    /** The hangar at rest, or its launch when `pose` is given. `open` widens the view in the
     *  tunnel, 0..1. */
    inHangar(
        time: number,
        realDt: number,
        calm: boolean,
        pose: HangarLaunchPose | null,
        open: number
    ) {
        const { camera } = this;
        camera.up.copy(UP);
        if (pose) {
            const { position, target, fov } = pose.camera;
            camera.position.copy(position);
            camera.lookAt(target);
            camera.fov = fov + (calm ? 0 : open * 32);
        } else {
            const { position, target, fov } = hangarCamera(camera.aspect);
            const drift = calm ? 0 : 1;
            camera.position.fromArray([...position]);
            camera.position.x += Math.sin(time * 0.23) * 0.22 * drift;
            camera.position.y += Math.sin(time * 0.31) * 0.1 * drift;
            camera.lookAt(target[0], target[1], target[2]);
            camera.fov = fov;
        }
        // The chase takes over from the middle of the arena.
        this.eye.set(0, 1.6, 11.5);
        this.look.set(0, 0.1, -60);
        this.finish(realDt, calm);
    }

    inRun(view: RunView): void {
        const { state, realDt, calm, depth } = view;
        const { camera } = this;
        const { player: p } = state;
        this.followShip(view);
        camera.position.copy(this.eye);
        if (state.stage === 'dead') {
            // It hangs back from the wreck and sinks towards it.
            const t = smooth(state.stageAge / 2.4);
            camera.position.z += 4.5 * t;
            camera.position.y += 1.2 * t;
            this.look.lerp(this.ray.set(p.x, p.y, -8), t * 0.6);
        }
        const lean = calm ? 0 : clamp(-p.vx * 0.0028, -0.09, 0.09);
        this.lean += (lean - this.lean) * Math.min(1, realDt * 5);
        camera.up.set(Math.sin(-this.lean), Math.cos(this.lean), 0);
        camera.lookAt(this.look);
        this.kick = Math.max(0, this.kick - realDt * 1.4);
        this.squeeze = Math.max(0, this.squeeze - realDt * 2.2);
        const wide = camera.aspect < 1 ? PORTRAIT_FOV : 0;
        const pushed = calm ? 0 : this.kick ** 2 * 9 - this.squeeze ** 2 * 7;
        camera.fov = CAMERA_FOV + wide + pushed;
        this.frameShip(view);
        if (!calm) camera.fov += depth * 42;
        this.finish(realDt, calm, depth * 0.12);
    }

    /** The chase: it eases after the ship, and turns towards an arriving boss. */
    private followShip({ state, realDt, building, calm }: RunView): void {
        const { player: p } = state;
        const ease = Math.min(1, realDt * 9);
        const eye = cameraEye(state);
        this.eye.x += (eye.x - this.eye.x) * ease;
        this.eye.y += (eye.y - this.eye.y) * ease;
        this.eye.z += (eye.z - this.eye.z) * ease;
        let lookX = p.x * 0.8;
        let lookY = p.y * 0.72 + 0.8;
        const boss = state.enemies.find((e) => e.kind === 'boss');
        const entering = state.stage === 'warning' && boss && !building;
        const { over, title, leave } = BOSS_ENTRANCE;
        const t = state.stageAge;
        // It glances after the boss as that overtakes, then holds it on its side for its name.
        const held = entering ? smooth((t - over) / (title - over)) : 0;
        const wanted = held * (1 - smooth((t - leave) / (WARNING_SECONDS - leave)));
        this.bossView += (wanted - this.bossView) * Math.min(1, realDt * 6);
        this.rumble = 0;
        if (boss && this.bossView > 0.001) {
            const portrait = this.camera.aspect < 1;
            const wide = Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
            const depth = this.eye.z - boss.z;
            const side = portrait ? 0.18 : 0.38;
            const lift = portrait ? 0.42 : 0;
            const reach = 60 + this.eye.z;
            // Turned so that the boss lies at (side, lift) of the picture, and no further than
            // keeps the ship in it.
            const across = (boss.x - this.eye.x) / depth - side * wide * this.camera.aspect;
            const up = (boss.y - this.eye.y) / depth - lift * wide;
            const most = (portrait ? 0.45 : 0.72) * wide * this.camera.aspect;
            lookX = mix(lookX, this.eye.x + clamp(across, -most, most) * reach, this.bossView);
            lookY = mix(lookY, this.eye.y + clamp(up, -0.25, 0.25) * reach, this.bossView);
        }
        if (entering && Math.abs(boss.z) < 70 && t < BOSS_ENTRANCE.far && !calm) {
            this.rumble = 0.62 * (1 - Math.abs(boss.z) / 70);
        }
        this.look.x += (lookX - this.look.x) * ease;
        this.look.y += (lookY - this.look.y) * ease;
        this.look.z = -60;
    }

    /** Hands the camera from the chase over to a cinematic round the ship, and back. */
    private frameShip(view: RunView): void {
        const { state, building, calm, size, sinceBlast, showcase } = view;
        const { camera, ship } = this;
        const { player: p } = state;
        const home = 1 - smooth(building);
        const past = calm || state.stage !== 'cleared' ? 0 : smooth((sinceBlast - 0.45) / 0.7);
        const shown = smooth(showcase);
        if ((past === 0 && shown === 0) || home === 0) return;
        ship.set(p.x, p.y, 0).add(view.offset);

        camera.updateMatrixWorld();
        this.chase.copy(camera.quaternion);
        const here = this.shotNow();
        this.shoot(here);
        // What the shot's terms leave out of the chase's own view, a little lean.
        const rest = this.turned.copy(camera.quaternion).invert().multiply(this.chase);

        const blend = (a: Shot, b: Shot, t: number): Shot => ({
            around: mix(a.around, b.around, t),
            above: mix(a.above, b.above, t),
            away: a.away ** (1 - t) * b.away ** t,
            x: mix(a.x, b.x, t),
            y: mix(a.y, b.y, t),
            fov: mix(a.fov, b.fov, t),
        });
        let to = here;
        if (past > 0) {
            const shot = flyPast(sinceBlast);
            shot.away *= size / FLY_PAST_SIZE;
            if (camera.aspect < 1) shot.away *= 1.25;
            to = blend(to, shot, past);
        }
        if (shown > 0) {
            const target = showcaseShot(camera.aspect, size);
            // On round the ship whichever way is shorter.
            target.around += Math.round((to.around - target.around) / TURN) * TURN;
            to = blend(to, target, shown);
        }
        const target = blend(
            { ...here, around: here.around + Math.round(to.around / TURN) * TURN },
            to,
            home
        );
        this.shoot(target);
        const gone = Math.max(past, shown) * home;
        camera.quaternion.multiply(rest.slerp(IDENTITY, gone));
    }

    /** The camera as it stands, as a shot of the ship. */
    private shotNow(): Shot {
        const { camera, ship, ray } = this;
        const d = ray.subVectors(camera.position, ship);
        const away = Math.max(0.1, d.length());
        const around = Math.atan2(d.x, d.z);
        const above = Math.asin(clamp(d.y / away, -1, 1));
        const seen = ray.copy(ship).applyMatrix4(camera.matrixWorldInverse);
        const tall = Math.tan((camera.fov * Math.PI) / 360) * Math.max(0.1, -seen.z);
        return {
            around,
            above,
            away,
            x: seen.x / (tall * camera.aspect),
            y: seen.y / tall,
            fov: camera.fov,
        };
    }

    private shoot({ around, above, away, x, y, fov }: Shot): void {
        const { camera, ship, ray } = this;
        const flat = Math.cos(above) * away;
        camera.position.set(
            ship.x + Math.sin(around) * flat,
            ship.y + Math.sin(above) * away,
            ship.z + Math.cos(around) * flat
        );
        camera.up.copy(UP);
        camera.lookAt(ship);
        const tall = Math.tan((fov * Math.PI) / 360);
        // Turned off the ship by as much as puts it at (x, y).
        ray.set(x * tall * camera.aspect, y * tall, -1).normalize();
        camera.quaternion.multiply(this.aside.setFromUnitVectors(ray, AHEAD));
        camera.fov = fov;
    }
    private readonly aside = new THREE.Quaternion();

    /** Keeps the still view for the pointer, then shakes the drawn one. */
    private finish(realDt: number, calm: boolean, hum = 0): void {
        const { camera, steady } = this;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        steady.position.copy(camera.position);
        steady.quaternion.copy(camera.quaternion);
        steady.fov = camera.fov;
        steady.aspect = camera.aspect;
        steady.updateProjectionMatrix();
        steady.updateMatrixWorld();
        this.clock = (this.clock + realDt * SHAKE_RATE) % 4096;
        this.trauma = Math.max(0, this.trauma - realDt * SHAKE_FADE);
        const amount = calm ? 0 : this.shaking ** 1.6 + hum;
        if (amount <= 0) return;
        const wide = camera.fov / CAMERA_FOV;
        const at = (channel: number) => jitter(this.clock, channel) * amount;
        this.wander.set(at(1) * SHAKE_TURN * wide, at(2) * SHAKE_TURN * wide, at(3) * SHAKE_ROLL);
        camera.quaternion.multiply(this.turned.setFromEuler(this.wander));
        camera.position.x += at(4) * SHAKE_MOVE;
        camera.position.y += at(5) * SHAKE_MOVE;
        camera.updateMatrixWorld();
    }
}

const IDENTITY = new THREE.Quaternion();
