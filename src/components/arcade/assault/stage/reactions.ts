import * as THREE from 'three';
import type { AssaultEvent, AssaultState, Vec3 } from '../../../../utils/arcade/assault/types';
import type { CameraRig } from './cameraRig';
import type { StageContext } from './contracts';
import type { CombatFx } from './fx/combatFx';
import type { Props } from './fx/props';
import type { Post } from './post';
import type { FleetView } from './ships/fleetView';

/** Everything on the stage that an event can set off. */
export interface Reacting {
    readonly ctx: StageContext;
    readonly rig: CameraRig;
    readonly post: Post;
    readonly fleet: FleetView;
    readonly fx: CombatFx;
    readonly props: Props;
}

/** Real seconds a destroyed ship comes apart before it blows up. */
const DEATH_BLAST_SECONDS = 0.25;
/** The kill of one salvo that gets a jolt of its own. */
const SALVO_FEAT = 4;

const SHIELD_LIGHT = new THREE.Color(0.02, 0.42, 0.72);
export const HULL_ALARM = new THREE.Color(0.48, 0.002, 0.005);
const FIRE = 0xffa050;

/** What the simulation's events do to the camera, the picture, the ships and the light. */
export class Reactions {
    readonly lights: THREE.PointLight[];
    private readonly power = [0, 0];
    /** 0..1: how strongly a hit still tints the picture's edges, and with what. */
    damage = 0;
    readonly tint = HULL_ALARM.clone();
    /** 0..1: a jolt of light through the whole picture. */
    pulse = 0;
    /** The game's own seconds since the boss blew apart, or below zero. */
    sinceBlast = -1;
    private deathBlastIn = 0;

    constructor(private readonly stage: Reacting) {
        this.lights = this.power.map(() => new THREE.PointLight(FIRE, 0, 130, 1.5));
    }

    clear(): void {
        this.damage = 0;
        this.pulse = 0;
        this.sinceBlast = -1;
        this.deathBlastIn = 0;
        this.power.fill(0);
    }

    private shake(amount: number): void {
        if (!this.stage.ctx.reducedMotion) this.stage.rig.shake(amount);
    }

    private flare(at: Vec3, color: number, power: number): void {
        const i = this.power[1] < this.power[0] ? 1 : 0;
        this.lights[i].color.set(color);
        this.lights[i].position.set(at.x, at.y, at.z + 6);
        this.power[i] = power;
    }

    /** One of the blasts that run over a burning wreck. */
    smallBlast(at: Vec3, size: number): void {
        const { fx, ctx } = this.stage;
        fx.explode(at, size, ctx.accent);
        this.flare(at, FIRE, 300 * size);
        this.shake(0.12 * size);
    }

    private hurt(color: THREE.Color, amount: number): void {
        if (amount < this.damage) return;
        this.damage = amount;
        this.tint.copy(color);
    }

    handle(e: AssaultEvent, state: AssaultState): void {
        const { rig, post, fleet, fx, props, ctx } = this.stage;
        const { accent } = ctx;
        const ship = { x: state.player.x, y: state.player.y, z: 0 };
        fx.handle(e, state);
        switch (e.kind) {
            case 'shot':
                fleet.recoil();
                break;
            case 'deflect':
                props.onDeflect(e.x, e.y, e.z);
                break;
            case 'kill':
                this.onKill(e);
                break;
            case 'missile-hit':
                this.shake(0.12);
                break;
            case 'player-hit':
                if (e.shielded) {
                    this.shake(0.4);
                    this.hurt(SHIELD_LIGHT, 0.55);
                } else {
                    fleet.hitPlayer();
                    this.shake(0.75);
                    this.hurt(HULL_ALARM, ctx.reduceFlashes ? 0.4 : 0.75);
                }
                break;
            case 'shield-down':
                this.hurt(SHIELD_LIGHT, 0.8);
                post.shockwave(ship, 0.45, 0.8, 0.5);
                break;
            case 'player-dead':
                // The hull comes apart first; the blast follows out of it.
                this.shake(0.6);
                fleet.hitPlayer();
                this.deathBlastIn = DEATH_BLAST_SECONDS;
                break;
            case 'counter':
                // Time holds its breath: the view draws in on the ship.
                rig.push(-1);
                this.shake(0.35);
                this.pulse = 1;
                post.shockwave({ ...ship, x: e.x, y: e.y }, 1.1, 1.5, 0.5);
                post.flash(0x8fe3ff, 0.16, 0.35);
                break;
            case 'multiplier':
                rig.push(0.42);
                fleet.boost = 1;
                this.pulse = Math.max(this.pulse, 0.6);
                post.shockwave(ship, 0.34, 0.55, 0.5);
                break;
            case 'multiplier-lost':
                this.pulse = Math.max(this.pulse, 0.35);
                break;
            case 'boss-part':
                this.shake(0.35);
                break;
            case 'boss-exposed':
                post.flash(accent, 0.08, 0.6);
                this.shake(0.5);
                break;
            case 'boss-enraged':
                post.flash(0xff2010, 0.2, 0.7);
                this.shake(0.7);
                break;
            case 'boss-dead':
                if (!ctx.reducedMotion) post.impact(e, accent);
                this.shake(0.5);
                break;
            case 'boss-blast':
                this.sinceBlast = 0;
                fx.explode(e, 6, accent);
                this.flare(e, 0xffa860, 1800);
                this.shake(1);
                post.shockwave(e, 1.6, 1.8, 0.9);
                post.flash(0xfff0dc, 0.3, 0.5);
                break;
            case 'ability':
                rig.push(1);
                this.shake(0.35);
                post.shockwave(ship, 1, 1, 0.8);
                break;
            case 'ability-end':
                post.shockwave(ship, 0.6, 0.7, 0.5);
                break;
            case 'beam-fire':
                this.shake(0.3);
                break;
            case 'ring':
                rig.push(0.4);
                break;
            case 'ring-chain':
                rig.push(0.8);
                fleet.boost = 1;
                break;
        }
    }

    private onKill(e: Extract<AssaultEvent, { kind: 'kill' }>): void {
        const { post, fx, fleet, ctx } = this.stage;
        const { accent } = ctx;
        switch (e.enemy) {
            case 'drone':
            case 'seeker':
                this.shake(0.2);
                break;
            case 'fighter':
                fleet.wreck(e.id);
                fx.explode(e, 1.5, accent);
                this.flare(e, FIRE, 260);
                this.shake(0.3);
                post.shockwave(e, 0.22, 0.6, 0.6);
                break;
            case 'heavy':
                fleet.wreck(e.id);
                fx.explode(e, 3, accent);
                this.flare(e, FIRE, 700);
                this.shake(0.7);
                post.shockwave(e, 0.5, 1, 0.6);
                break;
            case 'node':
                fx.explode(e, 2.6, accent);
                this.flare(e, accent, 700);
                this.shake(0.7);
                post.shockwave(e, 0.6, 1.1, 0.7);
                break;
            case 'boss':
                // It burns first; 'boss-blast' takes it apart.
                break;
        }
        if (e.salvo === SALVO_FEAT) this.shake(0.4);
    }

    /** Moves on what events left behind. `run` is null while there is no run on the stage. */
    step(run: AssaultState | null, dt: number, realDt: number): void {
        this.damage = Math.max(0, this.damage - realDt * 1.9);
        this.pulse = Math.max(0, this.pulse - realDt * 2.4);
        this.lights.forEach((light, i) => {
            this.power[i] *= Math.exp(-dt * 6);
            light.intensity = this.power[i];
        });
        if (run?.stage !== 'cleared') this.sinceBlast = -1;
        else if (this.sinceBlast >= 0) this.sinceBlast += dt;
        // A stage that never saw the blast takes the fly-past up where it should be.
        else if (run.blastIn === null) this.sinceBlast = Math.max(0, run.stageAge - 1);
        if (run?.stage !== 'dead' || this.deathBlastIn <= 0) return;
        this.deathBlastIn -= realDt;
        if (this.deathBlastIn <= 0) this.blowUp({ x: run.player.x, y: run.player.y, z: 0 });
    }

    private blowUp(at: Vec3): void {
        const { fx, post } = this.stage;
        fx.explode(at, 1.5, 0xffb070);
        this.flare(at, 0xffb070, 900);
        this.shake(0.9);
        post.shockwave(at, 1.3, 1.6, 1.1);
        post.flash(0xffe2c0, 0.28, 0.4);
    }

    dispose(): void {
        for (const light of this.lights) light.dispose();
    }
}
