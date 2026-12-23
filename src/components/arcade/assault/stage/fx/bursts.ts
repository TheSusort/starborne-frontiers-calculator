import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import type { Puffs } from './puffs';
import { SPARK, type Sparks } from './sparks';

const FIRE = new THREE.Color(0xff6a18);
const EMBER = new THREE.Color(0xff7a22);
const GOLD = new THREE.Color(0xffb84a);
const WHITE = new THREE.Color(1, 0.96, 0.9);
const DUST = new THREE.Color(0x6e5f55);
const STEEL = new THREE.Color(0xc8d8ff);

const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** One-off compositions of flashes, fire, smoke, rings and sparks. */
export class Bursts {
    readonly accent = new THREE.Color(0xff3d81);
    readonly player = new THREE.Color(0x66ccff);
    private readonly tint = new THREE.Color();
    private readonly density: number;
    /** Scales flashes down when the picture should stay calm. */
    private readonly flash: number;

    constructor(
        private readonly puffs: Puffs,
        private readonly sparks: Sparks,
        quality: QualityTier,
        calm: boolean
    ) {
        this.density = { low: 0.35, medium: 0.7, high: 1 }[quality];
        this.flash = calm ? 0.35 : 1;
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

    hit(x: number, y: number, z: number, crit: boolean, big: boolean): void {
        const color = crit ? GOLD : this.player;
        this.spray(x, y, z, crit ? 12 : 6, color, crit ? 3.4 : 2.4, 26, 22, 0.32, 0.06);
        this.spray(x, y, z, 2, EMBER, 2.2, 14, 14, 0.5, 0.05);
        this.light(x, y, z, crit ? 2.6 : big ? 1.5 : 1.2, 0.11, color, crit ? 1.7 : 1, 0, crit);
        if (crit) this.ring(x, y, z, 2.6, 0.26, GOLD, 1.3, 0, 0.2);
    }

    /** A shot that a shield turned away. */
    deflect(x: number, y: number, z: number): void {
        this.spray(x, y, z, 5, STEEL, 1.5, 20, 12, 0.22, 0.045);
        this.ring(x, y, z, 1.5, 0.2, STEEL, 0.7, 0, 0.3);
        this.light(x, y, z, 0.9, 0.08, STEEL, 0.6, 0, false);
    }

    missileHit(x: number, y: number, z: number): void {
        const { puffs } = this;
        for (let i = 0; i < 2; i++) {
            puffs.add(
                x + rnd(-0.6, 0.6),
                y + rnd(-0.6, 0.6),
                z,
                rnd(-3, 3),
                rnd(-3, 3),
                rnd(0, 6),
                i * 0.03,
                rnd(0.4, 0.6),
                1,
                rnd(2.4, 3.3),
                FIRE,
                1,
                0.03,
                0.8
            );
        }
        this.light(x, y, z, 3.4, 0.14, GOLD, 1.6);
        this.ring(x, y, z, 3.6, 0.3, this.player, 1.3);
        this.spray(x, y, z, 12, GOLD, 3, 34, 10, 0.45, 0.055);
    }

    /** A hostile shot thrown back. */
    reflect(x: number, y: number, z: number): void {
        this.light(x, y, z, 2.2, 0.12, this.player, 1.5);
        this.ring(x, y, z, 2.2, 0.25, this.player, 1.4, 0, 0.3);
        this.spray(x, y, z, 7, this.player, 2.6, 18, -26, 0.3, 0.05);
    }

    /** A drone or seeker popping in the sector's colour; `size` 1 is a drone. */
    pop(x: number, y: number, z: number, size: number): void {
        const { puffs, accent } = this;
        this.tint.copy(accent).lerp(FIRE, 0.35);
        this.light(x, y, z, 3.8 * size, 0.12, accent, 1.6);
        this.light(x, y, z, 1.6 * size, 0.14, WHITE, 1.2, 0, false);
        for (let i = 0; i < 3; i++) {
            puffs.add(
                x + rnd(-0.5, 0.5) * size,
                y + rnd(-0.5, 0.5) * size,
                z + rnd(-0.5, 0.5) * size,
                rnd(-4, 4),
                rnd(-4, 4),
                rnd(-2, 6),
                i * 0.035,
                rnd(0.6, 0.95),
                1.1 * size,
                rnd(2.6, 3.7) * size,
                this.tint,
                1,
                0.02,
                0.9
            );
        }
        this.ring(x, y, z, 5.4 * size, 0.36, accent, 1.9);
        this.spray(x, y, z, 18 * size, this.tint, 3.4, 40, 8, 0.6, 0.06);
        this.spray(x, y, z, 7 * size, WHITE, 2.2, 52, 6, 0.35, 0.05);
        this.drifters(x, y, z, 7 * size, accent, 1.8, 14, 0.9, 0.42, SPARK.glint);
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
                1,
                30
            );
        }
        this.light(x, y, z, r * 1.6, 0.12, GOLD, 0.9, 0, false);
        this.spray(x, y, z, 10 + r * 4, EMBER, 1.9, 22 + r * 3, 8, 0.7, 0.06, 0, 30);
        this.drifters(x, y, z, 6 + r * 5, DUST, 2.6, 9 + r * 2, 1.2, 0.3, SPARK.glint);
        this.ring(x, y, z, r * 2.4, 0.35, DUST, 1.2);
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
        this.light(x, y, 0.6, 1.9, 0.12, this.player, 1.1, 0, false);
        this.spray(x, y, 0.6, 14, this.player, 2.2, 20, 14, 0.3, 0.035);
    }

    ringPassed(x: number, y: number, chain: number): void {
        const size = 3.6 + chain * 0.5;
        this.ring(x, y, -0.5, size, 0.45, GOLD, 1.7, 0, 0.02);
        this.ring(x, y, -0.5, size * 1.5, 0.6, this.player, 1.1, 0.06, 0.02);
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

    /** The ship's hull struck without a shield to take it. */
    hullHit(x: number, y: number): void {
        const { puffs } = this;
        this.spray(x, y, -0.8, 34, EMBER, 3.2, 24, 18, 0.6, 0.045);
        this.spray(x, y, -0.8, 12, WHITE, 2.4, 30, 10, 0.3, 0.035);
        this.light(x, y, -1, 3, 0.16, FIRE, 1.5);
        for (let i = 0; i < 4; i++) {
            const heat = i < 2 ? 0.9 : 0.1;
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
                FIRE,
                heat,
                i < 2 ? 0.05 : 0.4,
                1,
                0.75,
                0,
                14
            );
        }
    }

    /** One wisp from a badly damaged hull. */
    hullSmoke(x: number, y: number, bad: number): void {
        this.puffs.add(
            x + rnd(-0.5, 0.5),
            y + rnd(-0.1, 0.3),
            rnd(0.6, 1.6),
            rnd(-1, 1),
            rnd(0, 2),
            10,
            0,
            rnd(0.4, 0.7),
            0.16,
            rnd(0.5, 0.9),
            FIRE,
            bad > 0.6 ? 0.7 : 0.2,
            0.3,
            1,
            0.55,
            0,
            10
        );
        this.spray(x, y, 0.8, 1, EMBER, 2.2, 7, 10, 0.4, 0.03);
    }

    /**
     * A ship going up: `size` 1 is a fighter and 6 a boss. The largest detonation comes at once;
     * a run of smaller ones round its rim follows a big one.
     */
    explode(x: number, y: number, z: number, size: number, color: THREE.Color): void {
        const chain = size >= 3 ? Math.round(size * 2.4) : 0;
        const reach = 2.2 * size;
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
        const R = 3.6 * size;
        const slow = 0.8 + 0.22 * size;
        this.tint.copy(FIRE).lerp(color, 0.22);
        this.light(x, y, z, R * 1.6, 0.09 + 0.018 * size, WHITE, 1.7, delay);
        this.light(x, y, z, R * 2.4, 0.34 * slow, this.tint, 0.7, delay, false);
        if (whole) this.light(x, y, z, R * 1.7, 1.3 * slow, FIRE, 0.22, delay + 0.08, false);
        if (whole) {
            const wide = R * 4.6;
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
        this.ring(x, y, z, R * (2 + 0.9 * big), 0.5 * slow, color, 1.1 + 0.8 * big, delay, 0.7);
        if (whole && size > 1.8) this.ring(x, y, z, R * 3.3, 0.7 * slow, WHITE, 0.5, delay + 0.05);
        const n = whole ? 34 + size * 26 : 14;
        const speed = 34 + size * 13;
        this.spray(x, y, z, n, GOLD, 3.6, speed, 8, 0.85 * slow, 0.06 + size * 0.015, delay);
        this.spray(x, y, z, n * 0.4, color, 3, speed * 1.25, 8, 0.6 * slow, 0.06, delay);
        this.drifters(
            x,
            y,
            z,
            n * 0.55,
            EMBER,
            2.6,
            7 * size + 6,
            2 * slow,
            0.16,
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
            9 * size + 8,
            1.6 * slow,
            0.4,
            SPARK.glint,
            delay
        );
    }

    /** A wave of colour from the boss when its guard falls or its temper goes. */
    surge(x: number, y: number, z: number, color: THREE.Color): void {
        this.light(x, y, z, 22, 0.35, color, 1.4);
        this.ring(x, y, z, 30, 0.8, color, 2.2, 0, 0.1);
        this.ring(x, y, z, 42, 1, WHITE, 0.7, 0.08, 0.1);
        this.spray(x, y, z, 60, color, 3, 70, 10, 0.9, 0.09);
    }

    /** What the lance or a strike throws up where it lands. */
    sizzle(x: number, y: number, z: number, color: THREE.Color, n: number, forward: number): void {
        this.spray(x, y, z, n, WHITE, 2.8, 34, forward, 0.4, 0.07);
        this.spray(x, y, z, n, color, 3, 46, forward, 0.55, 0.07);
    }
}
