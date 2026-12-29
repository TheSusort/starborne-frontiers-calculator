import * as THREE from 'three';
import {
    abilityActive,
    deflecting,
    isShielded,
} from '../../../../../utils/arcade/assault/targeting';
import { BASTION_RADIUS, LANCE_RADIUS } from '../../../../../utils/arcade/assault/abilities';
import type { AbilityKind, AssaultState } from '../../../../../utils/arcade/assault/types';
import { COLLAPSE_SECONDS } from './bursts';
import { clamp01, isCalm, type FxKit } from './fxKit';
import { stripGeometry } from './instancing';
import { ICE, ICE_LIGHT, REPAIR } from './palette';
import { HexShell, hexSphere, StasisField } from './shells';
import { SPARK } from './sparks';
import { SPRITE } from './sprites';

const SWARM_MOTES = 21;
const SWARM_TAIL = 6;
/** The colour of each ability's light. */
export const ABILITY_LIGHT: Record<AbilityKind, THREE.Color> = {
    lance: ICE_LIGHT,
    bastion: ICE_LIGHT,
    stasis: ICE,
    swarm: REPAIR,
};

/** The four abilities while they run. */
export function createAbilityFx(kit: FxKit) {
    const { ctx, uniforms, bursts, sparks, beams, friendly, lights } = kit;
    const { quality } = ctx;
    const dome = new HexShell(hexSphere(quality === 'low' ? 4 : 6), uniforms);
    dome.color.copy(ICE_LIGHT);
    const stasis = new StasisField(quality, uniforms, stripGeometry());
    let time = 0;
    let lanceAge = 0;
    let lancePower = 0;
    let domeAge = 0;
    let swarmPower = 0;
    let burnDebt = 0;
    /** Seconds until a spent ability's field has fallen in on the ship, or null. */
    let closing: number | null = null;

    const drawLance = (state: AssaultState, dt: number) => {
        const active = abilityActive(state, 'lance');
        lancePower = active ? Math.min(1, lancePower + dt * 9) : Math.max(0, lancePower - dt * 5);
        lanceAge = lancePower > 0 ? lanceAge + dt : 0;
        if (lancePower <= 0) return;
        const calm = isCalm(ctx);
        const { x, y } = state.player;
        // It burns where the simulation points it, which swings to a target near the pointer.
        const aim = state.lanceAt;
        const l = Math.hypot(aim.x - x, aim.y - y, aim.z) || 1;
        const dx = (aim.x - x) / l;
        const dy = (aim.y - y) / l;
        const dz = aim.z / l;
        const reach = 340;
        const kick = 1 + 0.5 * Math.exp(-lanceAge * 7);
        const breathe = calm ? 1 : 1 + 0.05 * Math.sin(time * 47);
        const r = LANCE_RADIUS * 1.4 * lancePower * kick * breathe;
        const nose = 2.4;
        const sx = x + dx * nose;
        const sy = y + dy * nose;
        const sz = dz * nose;
        const ex = x + dx * reach;
        const ey = y + dy * reach;
        const ez = dz * reach;
        beams.add(sx, sy, sz, ex, ey, ez, r, ICE_LIGHT, lancePower, 0.03, 1, 3, 0, 0.2);
        // A thin corona round it, wound the wide way.
        const halo = 0.4 * lancePower;
        beams.add(sx, sy, sz, ex, ey, ez, r * 1.6, ICE_LIGHT, halo, 0.03, 1.6, 9, 0, 0.7);
        const flare = lancePower * kick;
        lights.add(SPRITE.glow, sx, sy, sz, 2.6 * flare, ICE_LIGHT, 1.1, 0.6);
        const spin = time * 1.3;
        lights.add(SPRITE.muzzle, sx, sy, sz, 2.4 * flare, ICE_LIGHT, 0.45, 0, spin, time % 1);
        // Where it bites: the nearest enemy it passes through.
        let depth = Number.POSITIVE_INFINITY;
        for (const e of state.enemies) {
            if (e.age < 0) continue;
            const along = (e.x - x) * dx + (e.y - y) * dy + e.z * dz;
            const off = Math.hypot(e.x - x - dx * along, e.y - y - dy * along, e.z - dz * along);
            if (along < 4 || off > LANCE_RADIUS + Math.min(e.rx, e.ry)) continue;
            depth = Math.min(depth, along - e.rz * (isShielded(state, e) ? 1.1 : 0.7));
        }
        burnDebt += dt * 60;
        if (depth === Number.POSITIVE_INFINITY) {
            const size = 60 * lancePower;
            lights.add(SPRITE.glare, ex, ey, ez, size, ICE_LIGHT, 0.8, 0, time * 0.4, 0.8);
            return;
        }
        const hx = x + dx * depth;
        const hy = y + dy * depth;
        const hz = dz * depth;
        const size = (6 + depth * 0.05) * lancePower * kick;
        lights.add(SPRITE.glare, hx, hy, hz, size, ICE_LIGHT, 1, 0, time * 0.7, 0.8);
        if (burnDebt >= 1) {
            burnDebt %= 1;
            bursts.sizzle(hx, hy, hz, ICE_LIGHT, 4, 30);
        }
    };

    const drawSwarm = (state: AssaultState, dt: number) => {
        const active = abilityActive(state, 'swarm');
        swarmPower = active ? Math.min(1, swarmPower + dt * 4) : Math.max(0, swarmPower - dt * 2);
        if (swarmPower <= 0) return;
        const { x, y } = state.player;
        lights.add(SPRITE.glow, x, y, 0, 4.2 * swarmPower, REPAIR, 0.36 * swarmPower, 0);
        const turnRate = isCalm(ctx) ? 1.6 : 4.2;
        for (let i = 0; i < SWARM_MOTES; i++) {
            const lane = i % 3;
            const r = 1.9 + lane * 0.6 + 0.3 * Math.sin(time * 1.7 + i);
            const lean = 0.35 + lane * 0.8;
            const start = i * 2.4 + time * turnRate * (lane === 1 ? -1 : 1);
            const back = lane === 1 ? 0.2 : -0.2;
            const gain = 1.1 * (0.7 + 0.3 * Math.sin(time * 6 + i * 1.9)) * swarmPower;
            let hx = x + Math.cos(start) * r;
            let hy = y + Math.sin(start) * Math.sin(lean) * r * 0.8;
            let hz = Math.sin(start) * Math.cos(lean) * r;
            lights.add(SPRITE.glint, hx, hy, hz, 0.26, REPAIR, gain, 0, 0, i);
            for (let k = 0; k < SWARM_TAIL; k++) {
                const a = start + back * (k + 1);
                const tx = x + Math.cos(a) * r;
                const ty = y + Math.sin(a) * Math.sin(lean) * r * 0.8;
                const tz = Math.sin(a) * Math.cos(lean) * r;
                const w = 0.085 * (1 - k / SWARM_TAIL);
                const w2 = 0.085 * (1 - (k + 1) / SWARM_TAIL);
                const dim = gain * (1 - k / SWARM_TAIL) ** 1.6;
                const core = k === 0 ? 0.3 : 0;
                friendly.add(hx, hy, hz, w, tx, ty, tz, w2, REPAIR, dim, core, 0, 0, 0.8);
                hx = tx;
                hy = ty;
                hz = tz;
            }
        }
        if (Math.random() < dt * 26) {
            const a = Math.random() * 6.283;
            const rx = x + Math.cos(a) * 1.4;
            const ry = y + Math.sin(a) * 0.8;
            sparks.add(SPARK.glint, rx, ry, 0.5, 0, 3, 1, 0, 0.7, 0.34, REPAIR, 1.8);
        }
    };

    const drawDome = (state: AssaultState, dt: number) => {
        const { player: p } = state;
        const shielded = abilityActive(state, 'bastion') && deflecting(state);
        domeAge = shielded ? domeAge + dt : 0;
        dome.open = shielded ? clamp01(domeAge / 0.42) : dome.open;
        // It blinks as it runs out.
        const ending = p.abilityTime < 1 && !isCalm(ctx) ? 0.72 + 0.28 * Math.sin(time * 34) : 1;
        dome.power = shielded ? ending : Math.max(0, dome.power - dt * 5);
        // Spent, it falls in on the ship.
        const shrunk = shielded ? 1 : 0.35 + 0.65 * dome.power;
        const R = BASTION_RADIUS * (1 + 0.012 * Math.sin(time * 5)) * shrunk;
        dome.update(dt, p.x, p.y, 0, R, R, R);
    };

    return {
        meshes: [stasis.group, dome.mesh],
        /** Whether enemy fire hangs in stopped time. */
        frozen: (state: AssaultState) => abilityActive(state, 'stasis'),
        draw(state: AssaultState, now: number, dt: number) {
            time = now;
            drawLance(state, dt);
            drawSwarm(state, dt);
            drawDome(state, dt);
            const { x, y } = state.player;
            stasis.update(abilityActive(state, 'stasis'), dt, x, y);
            if (closing === null) return;
            closing -= dt;
            if (closing > 0) return;
            closing = null;
            bursts.collapsed(x, y, ABILITY_LIGHT[state.ability]);
        },
        /** The ability has run out. */
        end(state: AssaultState) {
            closing = COLLAPSE_SECONDS;
            const { x, y, vx, vy } = state.player;
            // It closes on where the ship will be by then, more or less.
            const ahead = COLLAPSE_SECONDS * 0.6;
            bursts.collapse(x + vx * ahead, y + vy * ahead, ABILITY_LIGHT[state.ability]);
        },
        /** A shot bounced off at this offset from the ship: the dome, if up, ripples there. */
        ripple(x: number, y: number, z: number) {
            if (dome.power > 0) dome.ripple(x, y, z);
        },
        clear() {
            dome.clear();
            stasis.clear();
            lancePower = lanceAge = swarmPower = domeAge = burnDebt = 0;
            closing = null;
        },
        dispose() {
            dome.mesh.geometry.dispose();
            dome.dispose();
            stasis.dispose();
        },
    };
}
