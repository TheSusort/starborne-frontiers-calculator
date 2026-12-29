import * as THREE from 'three';
import type { EnemyKind } from '../../../../../utils/arcade/assault/types';
import type { StageContext } from '../contracts';
import type { Debris } from './debris';
import { DANGER, GOLD, ICE, ICE_LIGHT, WHITE } from './palette';
import type { Puffs } from './puffs';
import { SPARK, type Sparks } from './sparks';

const FIRE = new THREE.Color(0xff6a18);
const EMBER = new THREE.Color(0xff7a22);
const RED_HOT = new THREE.Color(0xff3410);
const BLAZE = new THREE.Color(0xffb84a);
const DUST = new THREE.Color(0x6e5f55);
const STEEL = new THREE.Color(0xc8d8ff);
/** Bare metal and rock, for solid pieces. */
const PLATE = new THREE.Color(0x3a4150);
const STONE = new THREE.Color(0x4a413c);

/** How large a spark a blow strikes from each kind of enemy. */
const SPARK_SIZE: Record<EnemyKind, number> = {
    drone: 1.5,
    seeker: 1.5,
    fighter: 1.9,
    heavy: 2.5,
    node: 2.4,
    boss: 2.9,
};
/** Ways a small craft goes up. */
const POPS = 4;
/** How long an ability's field takes to fall in on the ship. */
export const COLLAPSE_SECONDS = 0.32;

const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** One-off compositions of flashes, fire, smoke, rings, sparks and flying pieces. */
export class Bursts {
    /** The sector's colour. */
    readonly accent = new THREE.Color(0xff3d81);
    private readonly tint = new THREE.Color();
    private readonly spark = new THREE.Color();
    private readonly density: number;
    private lastPop = 0;

    constructor(
        private readonly ctx: StageContext,
        private readonly puffs: Puffs,
        private readonly sparks: Sparks,
        private readonly debris: Debris
    ) {
        this.density = { low: 0.35, medium: 0.7, high: 1 }[ctx.quality];
    }

    /** Scales flashes down when the picture should stay calm. */
    private get flash(): number {
        return this.ctx.reducedMotion || this.ctx.reduceFlashes ? 0.35 : 1;
    }

    private count(n: number): number {
        const exact = n * this.density;
        return Math.floor(exact) + (Math.random() < exact % 1 ? 1 : 0);
    }

    /** Streaks thrown from a point; `forward` pushes them along z, `spread` sideways. */
    spray(
        x: number,
        y: number,
        z: number,
        n: number,
        color: THREE.Color,
        gain: number,
        speed: number,
        forward: number,
        life: number,
        size = 0.05,
        delay = 0,
        drift = 10
    ): void {
        for (let i = this.count(n); i > 0; i--) {
            const a = Math.random() * 6.283;
            const up = Math.random() * 2 - 1;
            const flat = Math.sqrt(1 - up * up);
            const v = speed * (0.25 + Math.random() ** 2 * 1.05);
            this.sparks.add(
                SPARK.streak,
                x,
                y,
                z,
                Math.cos(a) * flat * v,
                Math.sin(a) * flat * v,
                up * v * 0.8 + forward * rnd(0.4, 1),
                delay,
                life * rnd(0.35, 1),
                size * rnd(0.6, 1.3),
                color,
                gain,
                0.05,
                2.2,
                drift
            );
        }
    }

    /** Streaks in a cone about the direction (dx, dy, dz), `wide` 0..1 of it to the sides. */
    private jet(
        x: number,
        y: number,
        z: number,
        dx: number,
        dy: number,
        dz: number,
        wide: number,
        n: number,
        color: THREE.Color,
        gain: number,
        speed: number,
        life: number,
        size: number
    ): void {
        for (let i = this.count(n); i > 0; i--) {
            const v = speed * rnd(0.35, 1.1);
            this.sparks.add(
                SPARK.streak,
                x,
                y,
                z,
                (dx + rnd(-1, 1) * wide) * v,
                (dy + rnd(-1, 1) * wide) * v,
                (dz + rnd(-1, 1) * wide * 0.6) * v,
                0,
                life * rnd(0.4, 1),
                size * rnd(0.6, 1.3),
                color,
                gain,
                0.045,
                2.4,
                8
            );
        }
    }

    private drifters(
        x: number,
        y: number,
        z: number,
        n: number,
        color: THREE.Color,
        gain: number,
        speed: number,
        life: number,
        size: number,
        shape: typeof SPARK.ember | typeof SPARK.glint,
        delay = 0
    ): void {
        for (let i = this.count(n); i > 0; i--) {
            this.sparks.add(
                shape,
                x + rnd(-0.2, 0.2) * speed * 0.2,
                y + rnd(-0.2, 0.2) * speed * 0.2,
                z,
                rnd(-1, 1) * speed,
                rnd(-1, 1) * speed,
                rnd(-1, 1) * speed,
                delay,
                life * rnd(0.4, 1),
                size * rnd(0.5, 1.4),
                color,
                gain,
                0,
                1.6,
                rnd(4, 18)
            );
        }
    }

    /** Solid pieces thrown out from a point; `slender` 1 makes splinters of them. */
    private pieces(
        x: number,
        y: number,
        z: number,
        n: number,
        size: number,
        speed: number,
        life: number,
        color: THREE.Color,
        heat: number,
        slender: number,
        delay = 0
    ): void {
        for (let i = this.count(n); i > 0; i--) {
            const a = Math.random() * 6.283;
            const v = speed * rnd(0.35, 1);
            this.debris.add(
                x + Math.cos(a) * size,
                y + Math.sin(a) * size,
                z + rnd(-1, 1) * size,
                Math.cos(a) * v,
                Math.sin(a) * v,
                rnd(-0.5, 1.1) * v,
                delay,
                life * rnd(0.6, 1.1),
                size * rnd(0.45, 1.25),
                color,
                heat * rnd(0.6, 1.2),
                slender * rnd(0.4, 1)
            );
        }
    }

    private light(
        x: number,
        y: number,
        z: number,
        size: number,
        life: number,
        color: THREE.Color,
        gain: number,
        delay = 0,
        star = true
    ): void {
        const { sparks, flash } = this;
        sparks.add(SPARK.glow, x, y, z, 0, 0, 0, delay, life, size, color, gain * flash);
        if (!star) return;
        const quick = life * 0.6;
        sparks.add(SPARK.star, x, y, z, 0, 0, 0, delay, quick, size * 1.1, WHITE, gain * flash);
    }

    private ring(
        x: number,
        y: number,
        z: number,
        size: number,
        life: number,
        color: THREE.Color,
        gain: number,
        delay = 0,
        tilt = 0.6
    ): void {
        this.sparks.add(
            SPARK.ring,
            x,
            y,
            z,
            rnd(-tilt, tilt),
            rnd(-tilt, tilt) + tilt * 0.5,
            1,
            delay,
            life,
            size,
            color,
            gain,
            1,
            0,
            6
        );
    }

    /**
     * A shot landing: a crisp spark where it struck and a hot mark that stays on the hull, which
     * moves at (vx, vy, vz). `power` is the shot's damage against the plain cannon's.
     */
    hit(
        x: number,
        y: number,
        z: number,
        kind: EnemyKind,
        crit: boolean,
        power: number,
        vx: number,
        vy: number,
        vz: number
    ): void {
        const { sparks } = this;
        const gain = this.flash > 0.5 ? 1 : 0.55;
        // Grown a little with distance, so far blows still read.
        const size =
            SPARK_SIZE[kind] * (0.7 + 0.3 * Math.min(2, power)) * (0.75 + Math.min(0.75, -z / 130));
        const color = crit ? GOLD : ICE_LIGHT;
        const small = kind === 'drone' || kind === 'seeker';
        // Clear of the plating, which stands out past the ellipsoid it is hit by here and there.
        const front = z + (small ? 0.8 : 2.8);
        const big = crit ? 1.75 : 1;
        const life = crit ? 0.15 : 0.1;
        sparks.add(SPARK.impact, x, y, front, vx, vy, vz, 0, life, size * big, color, 1.5 * gain);
        sparks.add(SPARK.glow, x, y, front, vx, vy, vz, 0, 0.42, size * 0.8 * big, RED_HOT, 2);
        const wide = 0.9;
        this.jet(x, y, front, 0, 0.15, 0.75, wide, crit ? 10 : 5, color, 2.6, 30, 0.3, 0.055);
        this.jet(x, y, front, 0, 0.1, 0.8, wide, 3, EMBER, 2.4, 17, 0.5, 0.05);
        if (crit) {
            this.ring(x, y, front, size * 1.9, 0.26, GOLD, 1.5, 0, 0.25);
            sparks.add(SPARK.flare, x, y, front, vx, vy, vz, 0, 0.16, size * 3.4, GOLD, gain, 0.09);
        }
        if (!small && Math.random() < (crit ? 0.9 : 0.22)) {
            this.pieces(x, y, front, 1.6, 0.26, 17, 0.9, PLATE, 0.9, 0.5);
        }
    }

    /** A shot that a boss's shield turned away. */
    deflect(x: number, y: number, z: number): void {
        const { sparks, flash } = this;
        sparks.add(SPARK.impact, x, y, z + 0.8, 0, 0, 0, 0, 0.09, 1.3, ICE_LIGHT, 0.75 * flash);
        this.jet(x, y, z + 0.8, 0, 0.1, 0.5, 1.1, 4, ICE, 1.3, 24, 0.2, 0.04);
    }

    missileHit(x: number, y: number, z: number): void {
        const { puffs, sparks, flash } = this;
        for (let i = 0; i < 4; i++) {
            const a = Math.random() * 6.283;
            puffs.add(
                x + Math.cos(a) * 0.9,
                y + Math.sin(a) * 0.9,
                z + 0.8,
                Math.cos(a) * 7,
                Math.sin(a) * 7,
                rnd(0, 7),
                i * 0.025,
                rnd(0.45, 0.75),
                1.6,
                rnd(3.4, 5.2),
                FIRE,
                1,
                0.03,
                0.85
            );
        }
        const size = rnd(3.6, 4.6);
        sparks.add(SPARK.impact, x, y, z + 1, 0, 0, 0, 0, 0.15, size, BLAZE, 1.6 * flash);
        this.light(x, y, z, 6.4, 0.2, FIRE, 1.1, 0, false);
        this.ring(x, y, z, rnd(6.4, 7.8), 0.36, ICE_LIGHT, 1.7);
        this.spray(x, y, z, 20, BLAZE, 3, 44, 12, 0.55, 0.07);
        this.pieces(x, y, z, 3, 0.34, 24, 1, PLATE, 1, 0.5);
    }

    /** A hostile shot thrown back. */
    reflect(x: number, y: number, z: number): void {
        const { sparks, flash } = this;
        sparks.add(SPARK.impact, x, y, z, 0, 0, 0, 0, 0.09, 1.25, ICE_LIGHT, 0.75 * flash);
        this.ring(x, y, z, 2.4, 0.28, ICE_LIGHT, 1.6, 0, 0.3);
        this.spray(x, y, z, 7, ICE_LIGHT, 2.6, 18, -26, 0.3, 0.05);
    }

    private fireball(x: number, y: number, z: number, size: number, delay: number, n = 3): void {
        for (let i = 0; i < n; i++) {
            this.puffs.add(
                x + rnd(-0.5, 0.5) * size,
                y + rnd(-0.5, 0.5) * size,
                z + rnd(-0.5, 0.5) * size,
                rnd(-4, 4),
                rnd(-4, 4),
                rnd(-2, 6),
                delay + i * 0.035,
                rnd(0.6, 0.95),
                1.1 * size,
                rnd(2.6, 3.7) * size,
                this.tint,
                1,
                0.02,
                0.9
            );
        }
    }

    /**
     * A drone or a seeker shot down; `size` 1 suits a craft three units long. It goes one of
     * several ways, never the same twice running.
     */
    pop(x: number, y: number, z: number, size: number, mine: boolean): void {
        const { accent, sparks, flash } = this;
        const hue = mine ? RED_HOT : accent;
        // Mostly fire: a green sector's colour and yellow heat would add up to the lime of danger.
        this.tint.copy(FIRE).lerp(hue, mine ? 0.5 : 0.28);
        this.lastPop = (this.lastPop + 1 + Math.floor(Math.random() * (POPS - 1))) % POPS;
        const way = this.lastPop;
        const a = Math.random() * 6.283;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const s = size * rnd(0.88, 1.15);
        const splinters = mine ? 1 : 0.35;

        this.spark.copy(hue).lerp(WHITE, 0.5);
        sparks.add(SPARK.impact, x, y, z + 1, 0, 0, 0, 0, 0.1, 2.9 * s, this.spark, 1.3 * flash);
        this.light(x, y, z, 4.4 * s, 0.2, hue, 0.9, 0, false);
        if (way === 0) {
            // A clean burst.
            this.fireball(x, y, z, s, 0, 4);
            this.ring(x, y, z, 6.4 * s, 0.4, hue, 2.1, 0, 0.8);
            this.spray(x, y, z, 24 * s, this.tint, 3.4, 46, 8, 0.65, 0.07);
            this.pieces(x, y, z, 8, 0.42 * s, 24, 1.2, PLATE, 1, splinters);
        } else if (way === 1) {
            // Broken in two: the halves fly apart, each trailing fire.
            this.fireball(x, y, z, s * 0.85, 0, 2);
            for (const side of [-1, 1]) {
                const vx = dx * side * rnd(12, 18);
                const vy = dy * side * rnd(12, 18);
                this.debris.add(
                    x,
                    y,
                    z,
                    vx,
                    vy,
                    rnd(0, 10),
                    0,
                    1.3,
                    0.95 * s,
                    PLATE,
                    1.2,
                    0.7,
                    0.3
                );
                for (let k = 0; k < 5; k++) {
                    const t = k * 0.06;
                    this.puffs.add(
                        x + vx * t,
                        y + vy * t,
                        z + t * 6,
                        vx * 0.25,
                        vy * 0.25,
                        3,
                        t,
                        rnd(0.4, 0.6),
                        0.5 * s,
                        rnd(1.2, 1.7) * s,
                        this.tint,
                        0.95,
                        0.05,
                        0.95
                    );
                }
            }
            this.ring(x, y, z, 5.6 * s, 0.34, hue, 1.8, 0, 1.2);
            this.spray(x, y, z, 14 * s, WHITE, 2.4, 40, 6, 0.4, 0.05);
            this.pieces(x, y, z, 4, 0.3 * s, 26, 1, PLATE, 1, splinters);
        } else if (way === 2) {
            // Knocked off its line, it goes up a moment later.
            this.fireball(x, y, z, s * 0.6, 0, 1);
            this.jet(x, y, z, dx, dy, 0.3, 0.45, 20 * s, this.tint, 3.4, 52, 0.6, 0.07);
            const lag = 0.13;
            const ox = x + dx * 3.2 * s;
            const oy = y + dy * 3.2 * s;
            this.fireball(ox, oy, z + 1, s, lag, 3);
            sparks.add(
                SPARK.impact,
                ox,
                oy,
                z + 2,
                0,
                0,
                0,
                lag,
                0.11,
                2.3 * s,
                BLAZE,
                1.1 * flash
            );
            this.ring(ox, oy, z + 1, 6.6 * s, 0.4, hue, 2, lag, 0.6);
            this.pieces(ox, oy, z + 1, 7, 0.38 * s, 24, 1.1, PLATE, 1.1, splinters, lag);
        } else {
            // Its drive goes: a long flash and two crossed rings.
            this.fireball(x, y, z, s, 0, 3);
            sparks.add(SPARK.flare, x, y, z + 1, 0, 0, 0, 0, 0.3, 13 * s, hue, 1.7 * flash, 0.05);
            sparks.add(SPARK.ring, x, y, z, dx, dy, 0.55, 0, 0.42, 7 * s, hue, 1.9, 1, 0, 6);
            sparks.add(SPARK.ring, x, y, z, -dx, -dy, 0.55, 0.04, 0.46, 6 * s, hue, 1.4, 1, 0, 6);
            this.spray(x, y, z, 16 * s, this.tint, 3.4, 50, 8, 0.6, 0.06);
            this.pieces(x, y, z, 6, 0.4 * s, 28, 1.1, PLATE, 1, splinters);
        }
        this.drifters(x, y, z, 7 * s, hue, 1.8, 15, 0.9, 0.42, SPARK.glint);
    }

    rock(x: number, y: number, z: number, r: number): void {
        const { puffs } = this;
        for (let i = this.count(5) + 2; i > 0; i--) {
            const a = Math.random() * 6.283;
            const v = rnd(1, 4) * r;
            puffs.add(
                x + Math.cos(a) * r * 0.4,
                y + Math.sin(a) * r * 0.4,
                z + rnd(-0.4, 0.4) * r,
                Math.cos(a) * v,
                Math.sin(a) * v,
                rnd(0, 5),
                0,
                rnd(0.7, 1.3),
                r * 0.5,
                r * rnd(1.1, 1.7),
                DUST,
                0,
                0.22,
                1,
                0.8,
                0.45,
                30
            );
        }
        this.light(x, y, z, r * 1.6, 0.12, BLAZE, 0.9, 0, false);
        this.spray(x, y, z, 10 + r * 4, EMBER, 1.9, 22 + r * 3, 8, 0.7, 0.06, 0, 30);
        this.ring(x, y, z, r * 2.4, 0.35, DUST, 1.2);
        this.pieces(x, y, z, 7 + r * 2, r * 0.26, 9 + r * 3, 1.5, STONE, 0.15, 0.1);
        this.pieces(x, y, z, 6 + r * 2, r * 0.1, 15 + r * 3, 1.2, STONE, 0.3, 0.2);
    }

    graze(x: number, y: number, shipX: number, shipY: number): void {
        const dx = x - shipX;
        const dy = y - shipY;
        const px = shipX + dx * 0.55;
        const py = shipY + dy * 0.55;
        for (let i = this.count(12); i > 0; i--) {
            this.sparks.add(
                SPARK.streak,
                px,
                py,
                rnd(-1.4, 0),
                dx * rnd(0, 5) + rnd(-3, 3),
                dy * rnd(0, 5) + rnd(-3, 3),
                rnd(18, 46),
                0,
                rnd(0.12, 0.3),
                0.035,
                WHITE,
                1.8,
                0.045,
                1
            );
        }
        this.light(px, py, -0.4, 0.9, 0.1, WHITE, 0.7, 0, false);
    }

    /** Something flown into: `size` scales the ring it leaves round the ship. */
    collect(x: number, y: number, color: THREE.Color, size: number): void {
        if (size >= 1) this.ring(x, y, 0.4, 1.4 * size, 0.28, color, 1, 0, 0.15);
        this.light(x, y, 0.2, 1.3 * size, 0.14, color, 0.8, 0, false);
        for (let i = this.count(6 * size); i > 0; i--) {
            const a = Math.random() * 6.283;
            this.sparks.add(
                SPARK.glint,
                x + Math.cos(a) * 0.9,
                y + Math.sin(a) * 0.7,
                rnd(-0.6, 0.6),
                Math.cos(a) * rnd(1, 6),
                Math.sin(a) * rnd(1, 6) + 1,
                rnd(0, 8),
                0,
                rnd(0.25, 0.55),
                0.26,
                color,
                2,
                0,
                2
            );
        }
    }

    /** Missiles leaving the ship. */
    salvo(x: number, y: number): void {
        this.light(x, y, 0.6, 1.9, 0.12, ICE_LIGHT, 1.1, 0, false);
        this.spray(x, y, 0.6, 14, ICE_LIGHT, 2.2, 20, 14, 0.3, 0.035);
    }

    ringPassed(x: number, y: number, chain: number): void {
        const size = 3.6 + chain * 0.5;
        this.ring(x, y, -0.5, size, 0.45, GOLD, 1.7, 0, 0.02);
        this.ring(x, y, -0.5, size * 1.5, 0.6, ICE_LIGHT, 1.1, 0.06, 0.02);
        for (let i = this.count(26); i > 0; i--) {
            const a = Math.random() * 6.283;
            this.sparks.add(
                SPARK.streak,
                x + Math.cos(a) * 2.7,
                y + Math.sin(a) * 2.7,
                -0.5,
                Math.cos(a) * rnd(1, 9),
                Math.sin(a) * rnd(1, 9),
                rnd(-8, 26),
                0,
                rnd(0.25, 0.6),
                0.05,
                GOLD,
                2.4,
                0.06,
                1.5
            );
        }
    }

    /** The gold a whole string of rings pays, bursting off the ship. */
    jackpot(x: number, y: number): void {
        const { sparks, flash } = this;
        sparks.add(SPARK.impact, x, y, -0.8, 0, 0, 0, 0, 0.16, 2.7, GOLD, 0.9 * flash);
        this.ring(x, y, 0, 6.5, 0.5, GOLD, 2.2, 0, 0.05);
        this.ring(x, y, 0, 10, 0.7, GOLD, 1, 0.07, 0.05);
        this.spray(x, y, 0, 30, GOLD, 2.8, 26, 8, 0.6, 0.05);
        this.drifters(x, y, 0, 14, GOLD, 2, 9, 1, 0.3, SPARK.glint);
    }

    /** A blow the shield took: cold light only. */
    shieldHit(x: number, y: number): void {
        const { sparks, flash } = this;
        const a = rnd(0.4, 2.7);
        const px = x + Math.cos(a) * 1.5;
        const py = y + Math.sin(a) * 0.8;
        sparks.add(SPARK.impact, px, py, -1.4, 0, 0, 0, 0, 0.14, 2, ICE_LIGHT, 1.6 * flash);
        this.jet(
            px,
            py,
            -1.4,
            Math.cos(a),
            Math.sin(a),
            0.7,
            0.6,
            16,
            ICE_LIGHT,
            2.6,
            20,
            0.4,
            0.045
        );
        this.ring(x, y, -0.6, 3.6, 0.32, ICE_LIGHT, 1.3, 0, 0.2);
    }

    /** The ship's hull struck without a shield to take it. */
    hullHit(x: number, y: number): void {
        const { puffs, sparks, flash } = this;
        this.spray(x, y, -0.8, 34, EMBER, 3.2, 24, 18, 0.6, 0.045);
        this.spray(x, y, -0.8, 14, RED_HOT, 3.4, 30, 10, 0.45, 0.05);
        sparks.add(SPARK.impact, x, y, -1.2, 0, 0, 0, 0, 0.14, 2, RED_HOT, 1.5 * flash);
        this.light(x, y, -1, 3.4, 0.22, RED_HOT, 1.4, 0, false);
        this.pieces(x, y, -0.8, 5, 0.13, 11, 0.9, PLATE, 1.3, 0.6);
        for (let i = 0; i < 5; i++) {
            const heat = i < 3 ? 0.95 : 0.1;
            puffs.add(
                x + rnd(-0.8, 0.8),
                y + rnd(-0.3, 0.4),
                rnd(-1.4, 0.4),
                rnd(-3, 3),
                rnd(0, 4),
                rnd(2, 10),
                i * 0.05,
                rnd(0.4, 0.8),
                0.3,
                rnd(0.9, 1.5),
                RED_HOT,
                heat,
                i < 3 ? 0.05 : 0.4,
                1,
                0.75,
                0,
                14
            );
        }
    }

    /** One wisp of fire and smoke from something damaged; `size` 1 suits the player's ship. */
    burn(x: number, y: number, z: number, hot: boolean, size: number, drift = 10): void {
        this.puffs.add(
            x + rnd(-0.5, 0.5) * size,
            y + rnd(-0.1, 0.3) * size,
            z + rnd(-0.3, 0.7) * size,
            rnd(-1, 1) * size,
            rnd(0, 2) * size,
            drift,
            0,
            rnd(0.4, 0.7) * (0.8 + 0.2 * size),
            0.16 * size,
            rnd(0.5, 0.9) * size,
            FIRE,
            hot ? 0.8 : 0.2,
            hot ? 0.12 : 0.3,
            1,
            0.55,
            0,
            10
        );
        if (Math.random() < 0.6) this.spray(x, y, z, 1, EMBER, 2.2, 7 * size, 10, 0.4, 0.03 * size);
    }

    /** Light drawn into a gun about to fire. */
    gather(x: number, y: number, z: number, reach: number, n: number): void {
        for (let i = this.count(n); i > 0; i--) {
            const a = Math.random() * 6.283;
            const r = reach * rnd(0.6, 1.15);
            const life = rnd(0.16, 0.28);
            const cx = Math.cos(a) * r;
            const cy = Math.sin(a) * r;
            const cz = rnd(0, 0.7) * r;
            this.sparks.add(
                SPARK.streak,
                x + cx,
                y + cy,
                z + cz,
                (-cx / life) * 0.95,
                (-cy / life) * 0.95,
                (-cz / life) * 0.95,
                0,
                life,
                0.09,
                DANGER,
                1.7,
                0.06
            );
        }
    }

    /**
     * A ship going up: `size` 1.5 suits a fighter, 3 a heavy, 6 a boss. The largest detonation
     * comes at once; a run of smaller ones round its rim follows a big one.
     */
    explode(x: number, y: number, z: number, size: number, color: THREE.Color): void {
        const chain = size >= 3 ? Math.round(size * 2.4) : 0;
        const reach = 3 * size;
        for (let i = 0; i < chain; i++) {
            const a = i * 2.4;
            const far = reach * (0.8 + 0.7 * ((i * 0.618) % 1));
            this.blast(
                x + Math.cos(a) * far,
                y + Math.sin(a) * far * 0.6,
                z + rnd(-0.3, 0.6) * reach,
                rnd(0.7, 1.3),
                color,
                0.12 + (i / chain) * 0.6,
                false
            );
        }
        this.blast(x, y, z, size, color, 0, true);
        // Pieces of the hull, some of them straight past the camera.
        const n = 5 + size * 7;
        const piece = 0.3 + 0.2 * size;
        this.pieces(x, y, z, n, piece, 16 + 9 * size, 1.4 + 0.25 * size, PLATE, 1.3, 0.35);
        this.pieces(x, y, z, n, piece * 0.4, 26 + 10 * size, 1.1 + 0.2 * size, PLATE, 1.1, 0.6);
    }

    private blast(
        x: number,
        y: number,
        z: number,
        size: number,
        color: THREE.Color,
        delay: number,
        whole: boolean
    ): void {
        const { puffs, sparks, flash } = this;
        const R = (3.4 + 0.2 * size) * size;
        const slow = 0.8 + 0.22 * size;
        this.tint.copy(FIRE).lerp(color, 0.1);
        // A heavy kill nearly stops time, so the first flash is over in a few hundredths of it.
        const quick = 0.045 + 0.012 * size;
        sparks.add(SPARK.star, x, y, z, 0, 0, 0, delay, quick, R * 1.25, BLAZE, 1.4 * flash);
        this.light(x, y, z, R * 2, 0.3 * slow, this.tint, 0.65, delay, false);
        if (whole) this.light(x, y, z, R * 1.7, 1.3 * slow, FIRE, 0.22, delay + 0.08, false);
        if (whole) {
            const wide = R * 3.8;
            const life = 0.42 * slow;
            sparks.add(SPARK.flare, x, y, z, 0, 0, 0, delay, life, wide, color, 1.7 * flash, 0.05);
        }
        // Later clouds draw over earlier ones: dark smoke first, then the tongues, then the heart.
        for (let i = this.count(whole ? 2 + size * 0.7 : 1); i > 0; i--) {
            const a = Math.random() * 6.283;
            puffs.add(
                x + Math.cos(a) * R * 0.3,
                y + Math.sin(a) * R * 0.3,
                z - R * 0.2,
                Math.cos(a) * R * 0.6,
                Math.sin(a) * R * 0.6,
                rnd(0, 6),
                delay + 0.16 * slow,
                rnd(1.2, 1.8) * slow,
                R * 0.5,
                R * rnd(0.9, 1.3),
                this.tint,
                0.5,
                0.3,
                1,
                0.55,
                0,
                9
            );
        }
        // Tongues of fire thrown out of it, each dragging a tail of smaller clouds.
        const jets = whole ? this.count(5 + size * 1.5) : 1;
        for (let j = 0; j < jets; j++) {
            const a = (j / jets) * 6.283 + rnd(-0.4, 0.4);
            const v = R * rnd(2.2, 3.6);
            const vz = rnd(-0.4, 0.9) * v;
            for (let k = 0; k < 4; k++) {
                const s = 1 - k * 0.2;
                puffs.add(
                    x,
                    y,
                    z,
                    Math.cos(a) * v * s,
                    Math.sin(a) * v * s,
                    vz * s,
                    delay + 0.03 + k * 0.02,
                    rnd(0.7, 1.2) * slow,
                    R * 0.12,
                    R * (0.24 + k * 0.06),
                    this.tint,
                    0.95,
                    0.05,
                    0.95,
                    0.95,
                    0,
                    9,
                    2.6
                );
            }
        }
        // The heart: overlapping fireballs.
        const cores = this.count(whole ? 4 + size * 2 : 2) + 2;
        for (let i = 0; i < cores; i++) {
            const a = i * 2.4;
            const off = R * 0.34 * Math.sqrt(i / cores);
            puffs.add(
                x + Math.cos(a) * off,
                y + Math.sin(a) * off,
                z + rnd(-0.3, 0.3) * R,
                Math.cos(a) * R * 0.7,
                Math.sin(a) * R * 0.7,
                rnd(-0.3, 0.8) * R,
                delay + i * 0.018 * slow,
                rnd(1, 1.5) * slow,
                R * 0.4,
                R * rnd(0.95, 1.35),
                this.tint,
                1,
                0.02,
                0.95,
                1,
                0,
                9
            );
        }
        const big = Math.min(1, size / 2.5);
        this.ring(x, y, z, R * (1.9 + 0.7 * big), 0.5 * slow, color, 1.1 + 0.8 * big, delay, 0.7);
        if (whole && size > 4) this.ring(x, y, z, R * 2.7, 0.7 * slow, BLAZE, 0.9, delay + 0.05);
        const n = whole ? 34 + size * 26 : 14;
        const speed = 40 + size * 15;
        this.spray(x, y, z, n, BLAZE, 3.6, speed, 8, 0.85 * slow, 0.06 + size * 0.018, delay);
        this.spray(x, y, z, n * 0.4, color, 3, speed * 1.25, 8, 0.6 * slow, 0.07, delay);
        this.drifters(
            x,
            y,
            z,
            n * 0.55,
            EMBER,
            2.6,
            9 * size + 6,
            2 * slow,
            0.18,
            SPARK.ember,
            delay
        );
        this.drifters(
            x,
            y,
            z,
            n * 0.35,
            STEEL,
            1.7,
            11 * size + 8,
            1.6 * slow,
            0.45,
            SPARK.glint,
            delay
        );
    }

    /** A wave of colour from the boss when its guard falls or its temper goes. */
    surge(x: number, y: number, z: number, color: THREE.Color): void {
        this.light(x, y, z, 30, 0.45, color, 0.9, 0, false);
        this.ring(x, y, z, 44, 0.8, color, 2, 0, 0.1);
        this.ring(x, y, z, 60, 1, WHITE, 0.5, 0.08, 0.1);
        this.spray(x, y, z, 60, color, 3, 90, 10, 0.9, 0.12);
    }

    /** An ability running out: its field falls in on the ship, and a last ring leaves. */
    collapse(x: number, y: number, color: THREE.Color): void {
        const { sparks } = this;
        const life = COLLAPSE_SECONDS;
        sparks.add(SPARK.closing, x, y, 0.2, 0, 0.12, 1, 0, life, 9, color, 2.2, 1);
        sparks.add(SPARK.closing, x, y, 0.2, 0.2, -0.1, 1, 0.05, life, 6.4, WHITE, 0.8, 1);
        for (let i = this.count(18); i > 0; i--) {
            const a = Math.random() * 6.283;
            const r = rnd(4, 8);
            sparks.add(
                SPARK.streak,
                x + Math.cos(a) * r,
                y + Math.sin(a) * r,
                rnd(-1.5, 1.5),
                (-Math.cos(a) * r) / life,
                (-Math.sin(a) * r) / life,
                0,
                rnd(0, 0.08),
                life * 0.9,
                0.045,
                color,
                2,
                0.05
            );
        }
    }

    /** The ring that leaves the ship once a field has fallen in on it. */
    collapsed(x: number, y: number, color: THREE.Color): void {
        this.ring(x, y, 0.2, 5.4, 0.4, color, 2, 0, 0.1);
        this.light(x, y, 0.4, 2.4, 0.18, color, 0.7, 0, false);
        this.drifters(x, y, 0, 8, color, 1.8, 7, 0.7, 0.26, SPARK.glint);
    }

    /** What the lance or a strike throws up where it lands. */
    sizzle(x: number, y: number, z: number, color: THREE.Color, n: number, forward: number): void {
        this.spray(x, y, z, n, WHITE, 2.4, 34, forward, 0.4, 0.07);
        this.spray(x, y, z, n, color, 3, 46, forward, 0.55, 0.07);
    }
}
