import * as THREE from 'three';
import {
    COUNTER_WINDOW,
    ROLL_GUARD,
    ROLL_SECONDS,
} from '../../../../../utils/arcade/assault/constants';
import type { AssaultState, Vec3 } from '../../../../../utils/arcade/assault/types';
import { clamp01, isCalm, smoothWild, type FxKit } from './fxKit';
import { GOLD, ICE_LIGHT, WHITE } from './palette';
import { PlateShell } from './plates';
import { HexShell, hexSphere, RollSwirl } from './shells';
import { SPARK } from './sparks';
import { SPRITE } from './sprites';

/** Half extents of the shield that hugs the player's hull. */
const HULL = [2.3, 1.2, 2.7] as const;
const DOWN_SECONDS = 0.95;
const UP_SECONDS = 0.7;
/** How fast a gun's flash dies, per second: the pace at which the hull comes back from the kick. */
const MUZZLE_FADE = 30;
const GLINT_SECONDS = 0.34;
/** A Counter's stopped clock and its beams, in the game's own time, which it slows. */
const COUNTER_SECONDS = 0.5;
const BEAM_SECONDS = 0.3;
const CHAIN_SECONDS = 0.62;
const CHAIN_MOTES = 18;
const CHAIN_TAIL = 7;

/** What happens on and round the player's own ship. */
export function createShipFx(kit: FxKit) {
    const { ctx, uniforms, bursts, sparks, friendly, lights } = kit;
    const hull = new HexShell(hexSphere(5), uniforms);
    const plates = new PlateShell(ctx.quality === 'low' ? 3 : 4, 15, 1.7, 9);
    const swirl = new RollSwirl(uniforms);
    hull.color.copy(ICE_LIGHT);
    plates.color.copy(ICE_LIGHT);
    swirl.color.copy(ICE_LIGHT);
    const place = new THREE.Matrix4();
    /** Brightness left in each gun's flash, left and right, and which way round it is drawn. */
    const muzzle = [0, 0];
    const muzzleTurn = [0, 0];
    let time = 0;
    let hullPower = 0;
    let smokeDebt = 0;
    let glintAge = GLINT_SECONDS;
    let counterAge = COUNTER_SECONDS;
    let chainAge = CHAIN_SECONDS;
    /** Where a Counter's beams reach: the ids it locked. */
    const locked: number[] = [];
    const lockedAt = new Map<number, Vec3>();

    const drawGuns = (state: AssaultState, dt: number) => {
        const { player: p } = state;
        for (let side = 0; side < 2; side++) {
            const k = muzzle[side];
            if (k <= 0.02) continue;
            const x = p.x + (side === 0 ? -0.75 : 0.75);
            const size = 0.42 + 0.62 * k;
            const turn = muzzleTurn[side];
            lights.add(
                SPRITE.muzzle,
                x,
                p.y - 0.1,
                -1.7 - 0.4 * k,
                size,
                ICE_LIGHT,
                0.8 * k,
                0,
                turn,
                k
            );
            // The tongue of flame ahead of the barrel.
            friendly.add(
                x,
                p.y - 0.1,
                -1.6 - 2.3 * k,
                0.03,
                x,
                p.y - 0.1,
                -1.5,
                0.17 * k + 0.02,
                ICE_LIGHT,
                1.3 * k,
                0.4,
                0,
                0,
                0.8
            );
            muzzle[side] *= Math.exp(-dt * MUZZLE_FADE);
        }
    };

    const drawRoll = (state: AssaultState) => {
        const { player: p } = state;
        const age = p.roll > 0 ? ROLL_SECONDS - p.roll : -1;
        const sharp = age >= 0 && age < COUNTER_WINDOW ? 1 : 0;
        swirl.update(age / ROLL_GUARD, p.rollDir, state.loadout.rollRadius, p.x, p.y, sharp);
    };

    const drawShield = (state: AssaultState, dt: number) => {
        const { x, y } = state.player;
        const [sx, sy, sz] = HULL;
        hullPower *= Math.exp(-dt * 4.2);
        hull.power = hullPower > 0.02 && !plates.playing ? hullPower : 0;
        hull.update(dt, x, y, 0.1, sx, sy, sz);
        plates.update(dt, place.makeScale(sx, sy, sz).setPosition(x, y, 0.1));
    };

    /** The roll is ready again: a point of light runs across the wings. */
    const drawGlint = (state: AssaultState, dt: number) => {
        if (glintAge >= GLINT_SECONDS) return;
        glintAge += dt;
        const t = clamp01(glintAge / GLINT_SECONDS);
        const { x, y } = state.player;
        const across = -1.7 + 3.4 * t;
        const gain = Math.sin(Math.PI * t);
        const at = y + 0.28 * Math.sin(Math.PI * t);
        lights.add(SPRITE.glint, x + across, at, 0.6, 0.95 * gain, ICE_LIGHT, 1.7 * gain, 0, 0.3);
    };

    const drawCounter = (state: AssaultState, dt: number) => {
        if (counterAge >= COUNTER_SECONDS) return;
        const age = counterAge;
        counterAge += dt;
        const { x, y } = state.player;
        const calm = isCalm(ctx);
        const t = age / COUNTER_SECONDS;
        const open = 1 - (1 - t) ** 4;
        const fade = (1 - t) ** 1.4;
        // Time stops: a clock face opens from the ship over the whole sky.
        const dial = 1.5 + 21 * open;
        const gain = calm ? 0.45 : 0.85;
        lights.add(SPRITE.dial, x, y, -3, dial, ICE_LIGHT, gain * fade, open, 0.4 * open, 0.3);
        // The shot met a mirror.
        const flash = clamp01(age / 0.085);
        if (flash < 1) {
            const size = 2.3 + 0.5 * flash;
            lights.add(SPRITE.mirror, x, y, 0.8, size, ICE_LIGHT, calm ? 0.3 : 0.55, flash, 0.52);
        }
        // Beams snap on to everything that fired.
        const reach = clamp01(age / 0.035);
        const left = clamp01(1 - (age - 0.05) / BEAM_SECONDS);
        if (left <= 0) return;
        for (const id of locked) {
            const e = state.enemies.find((other) => other.id === id);
            const to = lockedAt.get(id);
            if (!to) continue;
            if (e) Object.assign(to, { x: e.x, y: e.y, z: e.z });
            const tx = x + (to.x - x) * reach;
            const ty = y + (to.y - y) * reach;
            const tz = to.z * reach;
            const power = left * left;
            friendly.add(
                tx,
                ty,
                tz,
                0.16,
                x,
                y,
                -0.6,
                0.05,
                ICE_LIGHT,
                1.5 * power,
                0.5,
                0,
                0,
                1.6
            );
            friendly.add(tx, ty, tz, 0.9, x, y, -0.6, 0.25, ICE_LIGHT, 0.28 * power, 0, 0, 0, 5);
            if (reach >= 1) {
                const size = 2.4 + 2.5 * power;
                lights.add(SPRITE.glint, tx, ty, tz + 1, size, WHITE, 1.2 * power, 0, 0.785);
            }
        }
    };

    /** A whole string of rings: their gold winds in on the ship. */
    const drawChain = (state: AssaultState, dt: number) => {
        if (chainAge >= CHAIN_SECONDS) return;
        chainAge += dt;
        const { x, y } = state.player;
        const at = (i: number, t: number) => {
            const lag = (i % 6) * 0.035;
            const own = clamp01((t - lag) / (1 - 0.2));
            const r = 9.5 * (1 - own) ** 1.5 + 0.25;
            const a = (i / CHAIN_MOTES) * Math.PI * 2 + own * own * 7.5;
            return {
                x: x + Math.cos(a) * r,
                y: y + Math.sin(a) * r * 0.85,
                z: -7 * (1 - own),
                own,
            };
        };
        const t = chainAge / CHAIN_SECONDS;
        for (let i = 0; i < CHAIN_MOTES; i++) {
            let head = at(i, t);
            if (head.own <= 0 || head.own >= 1) continue;
            const shine = 0.6 + 0.8 * head.own;
            lights.add(SPRITE.glint, head.x, head.y, head.z, 0.6, GOLD, shine);
            for (let k = 1; k <= CHAIN_TAIL; k++) {
                const next = at(i, t - k * 0.022);
                const w = 0.13 * (1 - (k - 1) / CHAIN_TAIL);
                const dim = 1.5 * (1 - (k - 1) / CHAIN_TAIL) ** 1.5;
                friendly.add(
                    head.x,
                    head.y,
                    head.z,
                    w,
                    next.x,
                    next.y,
                    next.z,
                    w * 0.85,
                    GOLD,
                    dim,
                    k < 3 ? 0.35 : 0,
                    0,
                    0,
                    1
                );
                head = next;
            }
        }
        if (chainAge >= CHAIN_SECONDS) bursts.jackpot(x, y);
    };

    const drawSmoke = (state: AssaultState, dt: number) => {
        const { player: p } = state;
        const health = p.hull / p.maxHull;
        if (state.stage === 'dead' || health >= 0.35) return;
        const bad = 1 - health / 0.35;
        smokeDebt += dt * (10 + 14 * bad);
        for (; smokeDebt >= 1; smokeDebt--) bursts.burn(p.x, p.y, 0.8, bad > 0.6, 1);
    };

    return {
        meshes: [hull.mesh, plates.mesh, swirl.mesh],
        draw(state: AssaultState, now: number, dt: number) {
            time = now;
            drawGuns(state, dt);
            drawRoll(state);
            drawShield(state, dt);
            drawGlint(state, dt);
            drawCounter(state, dt);
            drawChain(state, dt);
            drawSmoke(state, dt);
        },
        /** The gun on this side has just fired. */
        fire(side: 0 | 1) {
            muzzle[side] = 1;
            muzzleTurn[side] = Math.random() * 1.57;
        },
        shieldHit(state: AssaultState) {
            hullPower = 1.2;
            hull.ripple(smoothWild(time * 7, 0) * 0.6, 0.5 + smoothWild(time * 3, 9) * 0.4, -0.5);
            hull.ripple(smoothWild(time * 9, 5) * 0.8, 0.6, 0.5);
            bursts.shieldHit(state.player.x, state.player.y);
        },
        shieldDown(state: AssaultState) {
            const { x, y } = state.player;
            plates.play(DOWN_SECONDS, false, 1.15, smoothWild(time * 5, 3), 0.4, -1);
            const life = 0.3;
            sparks.add(SPARK.ring, x, y, 0, 0, 0.1, 1, 0, life, 5.4, ICE_LIGHT, 1.7, 1, 0, 6);
            bursts.collect(x, y, ICE_LIGHT, 2);
        },
        shieldUp() {
            plates.play(UP_SECONDS, true, 1, 0, 0, -1);
            // What is left of this when the last plate locks is the sheen of the closed shell.
            hullPower = 12;
        },
        rollReady: () => void (glintAge = 0),
        /** Time stops round a shot thrown back at once; `ids` are who it calls to account. */
        counter(state: AssaultState, ids: readonly number[]) {
            counterAge = 0;
            locked.length = 0;
            lockedAt.clear();
            for (const id of ids) {
                const e = state.enemies.find((other) => other.id === id);
                if (!e || lockedAt.has(id)) continue;
                locked.push(id);
                lockedAt.set(id, { x: e.x, y: e.y, z: e.z });
            }
        },
        chain: () => void (chainAge = 0),
        clear() {
            hull.clear();
            plates.clear();
            muzzle.fill(0);
            hullPower = smokeDebt = 0;
            glintAge = GLINT_SECONDS;
            counterAge = COUNTER_SECONDS;
            chainAge = CHAIN_SECONDS;
            locked.length = 0;
            lockedAt.clear();
        },
        dispose() {
            hull.mesh.geometry.dispose();
            hull.dispose();
            plates.dispose();
            swirl.dispose();
        },
    };
}
