/**
 * Every sound of Frontier Assault as a recipe: what a `Voice` plays from time `t`. Anything with
 * a pitch takes it from the `Band`, so it is in the key of the soundtrack; a recipe's physical
 * attack is always at `t`, and only its notes wait for the band's next grid line.
 */
import {
    BLAST_SECONDS,
    DEATH_SECONDS,
    WARNING_SECONDS,
} from '../../../utils/arcade/assault/constants';
import type { AbilityKind, EnemyKind, PickupKind } from '../../../utils/arcade/assault/types';
import { jitter, type Voice } from './assaultVoice';

export type AssaultUiSound =
    | 'hover'
    | 'select'
    | 'launch'
    | 'draft'
    | 'back'
    | 'pause'
    | 'resume'
    | 'cleared'
    | 'debrief'
    | 'best';

/** Pitch and time as the soundtrack has them, or as they are without it. */
export interface Band {
    /** The `step`th note of the scale in play, from its root nearest the MIDI note `around`. */
    hz(step: number, around: number): number;
    /** The first grid line at or after `t`, `perBeat` lines to a beat; `t` itself without music. */
    line(t: number, perBeat: number): number;
    /** The gap between two such lines, or `fallback` without music. */
    gap(perBeat: number, fallback: number): number;
}

/** From the boss warning to the blow its name lands with; `Band.line` may move it an eighth. */
export const WARNING_HIT_SECONDS = 0.9;
/** From `player-dead` to the explosion; the ship breaks first. */
export const DEATH_BLAST_SECONDS = 0.25;
/** The Lance's beam burns at once, so its charge is no more than a click before the roar. */
const LANCE_CHARGE_SECONDS = 0.04;

/** Four notes of the scale that sound together, from its `degree` up. */
const chord = (band: Band, degree: number, around: number): number[] =>
    [0, 1, 3, 5].map((step) => band.hz(degree + step, around));

// ------------------------------------------------------------------------------------- building

/** A blast: a crack, noise through a falling lowpass, a sub sine drop and crackle. */
export function blast(v: Voice, t: number, size: number, level: number, open = 1): void {
    const dur = 0.22 + size * 1.05;
    v.noise({ at: t, dur: 0.035, peak: 0.5 * level, type: 'highpass', f: 1800 });
    v.noise({
        at: t,
        dur,
        peak: (0.55 + size * 0.2) * level,
        f: (2600 + 4200 * (1 - Math.min(1, size))) * open,
        to: 70,
        q: 1,
    });
    v.tone({
        f: (190 - Math.min(1.2, size) * 80) * jitter(0.05),
        to: 30,
        at: t,
        dur: 0.18 + size * 0.75,
        peak: (0.4 + size * 0.45) * level,
    });
    v.noise({
        at: t + 0.04,
        dur: dur * 1.15,
        peak: 0.34 * level,
        crackle: true,
        type: 'highpass',
        f: 900,
        rate: 1.25 - Math.min(1, size) * 0.6,
    });
}

/** A bell: a sine with two inharmonic partials that die sooner. */
function bell(v: Voice, t: number, f: number, dur: number, peak: number): void {
    v.tone({ f, at: t, dur, peak });
    v.tone({ f: f * 2.01, at: t, dur: dur * 0.6, peak: peak * 0.35 });
    v.tone({ f: f * 3.93, at: t, dur: dur * 0.28, peak: peak * 0.18 });
}

/** A plucked synth note: two saws through a lowpass that snaps shut, and its octave on top. */
export function pluck(v: Voice, t: number, f: number, dur: number, peak: number, bright = 1): void {
    const lp = v.filter('lowpass', f * 2, 3);
    lp.frequency.setValueAtTime(Math.min(13000, f * 10 * bright), t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + dur * 0.7);
    v.tone({ type: 'sawtooth', f, cents: -6, at: t, dur, peak: peak * 0.5, out: lp });
    v.tone({ type: 'square', f, cents: 7, at: t, dur, peak: peak * 0.34, out: lp });
    v.tone({ f: f * 2, at: t, dur: dur * 0.6, peak: peak * 0.4 });
}

/** A held chord of detuned saws behind one lowpass that opens and closes. */
function stab(
    v: Voice,
    t: number,
    notes: number[],
    dur: number,
    peak: number,
    bright = 2400
): void {
    const lp = v.filter('lowpass', 300, 1.5);
    lp.frequency.setValueAtTime(bright * 0.35, t);
    lp.frequency.exponentialRampToValueAtTime(bright, t + Math.min(0.09, dur * 0.2));
    lp.frequency.exponentialRampToValueAtTime(260, t + dur);
    for (const f of notes) {
        for (const cents of [-8, 9]) {
            v.tone({
                type: 'sawtooth',
                f,
                cents,
                at: t,
                dur,
                peak,
                attack: 0.012,
                release: dur * 0.75,
                out: lp,
            });
        }
    }
}

/** A detuned saw stack behind a swelling lowpass. */
function braam(v: Voice, t: number, root: number, dur: number, level: number): void {
    const lp = v.filter('lowpass', 160, 3);
    lp.frequency.setValueAtTime(160, t);
    lp.frequency.exponentialRampToValueAtTime(2400, t + dur * 0.3);
    lp.frequency.exponentialRampToValueAtTime(180, t + dur);
    for (const [ratio, cents] of [
        [1, -14],
        [1, 12],
        [1.5, -6],
        [2, 8],
        [0.5, 0],
    ]) {
        v.tone({
            type: 'sawtooth',
            f: root * ratio,
            cents,
            at: t,
            dur,
            peak: level,
            attack: 0.07,
            release: dur * 0.6,
            out: lp,
        });
    }
    v.tone({ f: root / 2, at: t, dur, peak: level * 2.2, attack: 0.03 });
}

// --------------------------------------------------------------------------------------- weapons

export function shot(v: Voice, t: number): void {
    const pitch = jitter(0.05);
    const lp = v.filter('lowpass', 3800, 1);
    v.tone({
        type: 'square',
        f: 1250 * pitch,
        to: 260 * pitch,
        at: t,
        dur: 0.075,
        peak: 0.042,
        out: lp,
    });
    v.tone({ type: 'triangle', f: 620 * pitch, to: 120, at: t, dur: 0.09, peak: 0.07 });
    v.noise({ at: t, dur: 0.022, peak: 0.035, type: 'highpass', f: 4000 });
}

export function enemyShot(v: Voice, t: number): void {
    v.tone({ f: 520 * jitter(0.08), to: 150, at: t, dur: 0.13, peak: 0.085 });
    v.tone({ type: 'sawtooth', f: 260, to: 90, at: t, dur: 0.1, peak: 0.025 });
}

export function hit(v: Voice, t: number): void {
    const pitch = jitter(0.12);
    v.noise({ at: t, dur: 0.04, peak: 0.22, type: 'bandpass', f: 3200 * pitch, q: 2 });
    v.tone({ type: 'triangle', f: 420 * pitch, to: 130, at: t, dur: 0.055, peak: 0.13 });
}

export function crit(v: Voice, t: number, band: Band): void {
    bell(v, t, band.hz(Math.floor(Math.random() * 3), 98), 0.22, 0.15);
}

export function deflect(v: Voice, t: number, band: Band): void {
    const f = band.hz(0, 90);
    v.tone({ f, at: t, dur: 0.2, peak: 0.11 });
    v.tone({ f: f * 1.5, at: t, dur: 0.13, peak: 0.07 });
    v.noise({ at: t, dur: 0.02, peak: 0.12, type: 'highpass', f: 5000 });
}

export function reflect(v: Voice, t: number): void {
    const pitch = jitter(0.06);
    for (const [f, dur, peak] of [
        [523, 0.34, 0.13],
        [1187, 0.26, 0.1],
        [1919, 0.19, 0.08],
        [2751, 0.12, 0.06],
    ]) {
        v.tone({ type: 'triangle', f: f * pitch, to: f * pitch * 0.97, at: t, dur, peak });
    }
    v.noise({ at: t, dur: 0.03, peak: 0.25, type: 'highpass', f: 3000 });
}

/** The tick of the reticle closing on a target. */
export function lockTick(v: Voice, t: number): void {
    v.noise({ at: t, dur: 0.018, peak: 0.3, type: 'bandpass', f: 3600, q: 2.5 });
    v.tone({ f: 2300, to: 1500, at: t, dur: 0.025, peak: 0.09 });
}

/** One whoosh per missile, `gap` apart, over the kick of the launcher. */
export function salvo(v: Voice, t: number, count: number, gap: number): void {
    for (let i = 0; i < count; i++) {
        const when = t + i * gap;
        v.noise({
            at: when,
            dur: 0.34,
            peak: 0.24,
            attack: 0.03,
            type: 'bandpass',
            f: 700 * jitter(0.15),
            to: 4200,
            q: 1.8,
        });
        v.tone({
            type: 'sawtooth',
            f: 170 * jitter(0.1),
            to: 620,
            at: when,
            dur: 0.2,
            peak: 0.04,
        });
    }
    v.tone({ f: 140, to: 48, at: t, dur: 0.24, peak: 0.34 });
}

export function missileHit(v: Voice, t: number): void {
    v.noise({ at: t, dur: 0.24, peak: 0.42, f: 4200 * jitter(0.15), to: 160 });
    v.tone({ f: 185 * jitter(0.1), to: 46, at: t, dur: 0.18, peak: 0.34 });
    v.noise({
        at: t,
        dur: 0.2,
        peak: 0.22,
        crackle: true,
        type: 'highpass',
        f: 2000,
        rate: 1.5,
    });
}

export const EXPLOSIONS: Record<Exclude<EnemyKind, 'boss'>, { size: number; level: number }> = {
    drone: { size: 0.18, level: 0.45 },
    seeker: { size: 0.26, level: 0.52 },
    fighter: { size: 0.5, level: 0.65 },
    node: { size: 0.85, level: 0.75 },
    heavy: { size: 1.2, level: 0.85 },
};

/** The note a kill leaves behind: bigger ships ring out as more of a chord. */
export function killNote(
    v: Voice,
    t: number,
    band: Band,
    enemy: keyof typeof EXPLOSIONS,
    step: number
): void {
    const f = band.hz(step, 67);
    switch (enemy) {
        case 'heavy':
            stab(v, t, chord(band, 0, 50), 1.1, 0.075, 2600);
            pluck(v, t, band.hz(5, 67), 0.7, 0.3);
            break;
        case 'node':
            pluck(v, t, band.hz(0, 43), 0.8, 0.5);
            break;
        case 'fighter':
            pluck(v, t, f, 0.42, 0.34);
            pluck(v, t, f / 2, 0.42, 0.22, 0.7);
            break;
        default:
            pluck(v, t, f, 0.26, 0.3);
    }
}

/** A salvo's impacts play their own line an octave and more below the kills. */
export function missileNote(v: Voice, t: number, band: Band, step: number): void {
    pluck(v, t, band.hz(step, 55), 0.34, 0.34, 0.6);
}

export function lockNote(v: Voice, t: number, band: Band, count: number): void {
    pluck(v, t, band.hz(Math.min(9, count - 1), 79), 0.2, 0.26, 0.8);
}

export function rockBroken(v: Voice, t: number, size: number): void {
    v.noise({ at: t, dur: 0.2 + size * 0.35, peak: 0.5, f: 1500 - size * 700, to: 110, q: 2 });
    v.noise({
        at: t,
        dur: 0.3 + size * 0.4,
        peak: 0.5,
        crackle: true,
        type: 'bandpass',
        f: 1100,
        rate: 0.55,
    });
    v.tone({ f: 130 - size * 50, to: 40, at: t, dur: 0.22, peak: 0.32 });
}

export function beamWarn(v: Voice, t: number, band: Band): void {
    const gate = v.group(0.65);
    v.lfo(gate.gain, t, 0.95, 9, 0.35, 34, 'square');
    for (const cents of [-10, 10]) {
        v.tone({
            type: 'triangle',
            f: band.hz(0, 75),
            to: band.hz(0, 96),
            cents,
            at: t,
            dur: 0.95,
            peak: 0.09,
            attack: 0.6,
            release: 0.04,
            out: gate,
        });
    }
}

export function beamFire(v: Voice, t: number, band: Band): void {
    v.noise({ at: t, dur: 0.06, peak: 0.6, type: 'highpass', f: 1500 });
    const lp = v.filter('lowpass', 2600, 2);
    lp.frequency.setValueAtTime(5200, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 0.75);
    const root = band.hz(0, 43);
    for (const [f, cents] of [
        [root, -15],
        [root, 15],
        [root * 2, 0],
    ]) {
        v.tone({
            type: 'sawtooth',
            f,
            cents,
            at: t,
            dur: 0.75,
            peak: 0.17,
            release: 0.3,
            out: lp,
        });
    }
    v.noise({ at: t, dur: 0.6, peak: 0.34, type: 'bandpass', f: 3000, to: 500 });
    v.tone({ f: 120, to: 36, at: t, dur: 0.4, peak: 0.45 });
}

export function beamOver(v: Voice, t: number): void {
    v.tone({ type: 'triangle', f: 620, to: 90, at: t, dur: 0.28, peak: 0.1 });
    v.noise({ at: t, dur: 0.3, peak: 0.12, type: 'bandpass', f: 2600, to: 400, q: 1.5 });
}

// ------------------------------------------------------------------------------------- the ship

export function shieldHit(v: Voice, t: number): void {
    const arc = v.group(0.6);
    v.lfo(arc.gain, t, 0.3, 57, 0.4, 23, 'square');
    const zap = v.tone({
        type: 'sawtooth',
        f: 880,
        to: 110,
        at: t,
        dur: 0.28,
        peak: 0.3,
        out: arc,
    });
    v.lfo(zap.frequency, t, 0.3, 137, 420, 61, 'square');
    v.noise({
        at: t,
        dur: 0.24,
        peak: 0.4,
        type: 'bandpass',
        f: 5200,
        to: 1400,
        q: 1.5,
        out: arc,
    });
    v.tone({ f: 190, to: 70, at: t, dur: 0.18, peak: 0.34 });
}

export function hullHit(v: Voice, t: number, band: Band): void {
    v.tone({ f: 165, to: 34, at: t, dur: 0.42, peak: 0.8 });
    v.noise({ at: t, dur: 0.3, peak: 0.6, f: 2400, to: 130 });
    v.noise({ at: t, dur: 0.45, peak: 0.34, crackle: true, type: 'highpass', f: 700 });
    for (const [i, step] of [3, 1].entries()) {
        v.tone({
            type: 'square',
            f: band.hz(step, 74),
            at: t + 0.13 + i * 0.11,
            dur: 0.085,
            peak: 0.08,
            release: 0.02,
        });
    }
}

/** The shield bursts: glass, and its hum running out of power. */
export function shieldDown(v: Voice, t: number): void {
    const flutter = v.group(0.6);
    v.lfo(flutter.gain, t, 0.6, 38, 0.4, 7, 'square');
    v.tone({ type: 'sawtooth', f: 740, to: 55, at: t, dur: 0.6, peak: 0.24, out: flutter });
    v.noise({ at: t, dur: 0.16, peak: 0.5, type: 'highpass', f: 3200 });
    for (let i = 0; i < 9; i++) {
        v.tone({
            f: 2200 + Math.random() * 4600,
            at: t + Math.random() * Math.random() * 0.3,
            dur: 0.06 + Math.random() * 0.2,
            peak: 0.07,
        });
    }
    v.tone({ f: 150, to: 40, at: t, dur: 0.35, peak: 0.5 });
}

/** And comes back: a hum that swells into a fifth, closed by a bell. */
export function shieldUp(v: Voice, t: number, band: Band): void {
    const root = band.hz(0, 62);
    v.noise({
        at: t,
        dur: 0.5,
        peak: 0.13,
        attack: 0.4,
        type: 'bandpass',
        f: 400,
        to: 3600,
        q: 1.6,
    });
    for (const ratio of [1, 1.5, 2]) {
        v.tone({
            type: 'triangle',
            f: (root * ratio) / 2,
            to: root * ratio,
            at: t,
            dur: 0.55,
            peak: 0.11,
            attack: 0.35,
            release: 0.1,
        });
    }
    bell(v, t + 0.42, root * 4, 0.5, 0.13);
}

export function playerDeath(v: Voice, t: number): void {
    // The hull gives way, and only then the reactor.
    v.noise({ at: t, dur: 0.05, peak: 0.8, type: 'highpass', f: 2000 });
    v.noise({
        at: t,
        dur: 0.3,
        peak: 0.6,
        crackle: true,
        type: 'bandpass',
        f: 1800,
        to: 500,
        q: 1.5,
        rate: 0.8,
    });
    v.tone({ type: 'sawtooth', f: 1100, to: 180, at: t, dur: 0.24, peak: 0.12 });
    const boom = t + DEATH_BLAST_SECONDS;
    blast(v, boom, 1.5, 0.9);
    const dur = Math.max(1, DEATH_SECONDS - DEATH_BLAST_SECONDS);
    const lp = v.filter('lowpass', 3000, 4);
    lp.frequency.setValueAtTime(3000, boom);
    lp.frequency.exponentialRampToValueAtTime(120, boom + dur);
    const shudder = v.group(0.7, lp);
    v.lfo(shudder.gain, boom, dur, 19, 0.3, 3, 'square');
    for (const cents of [-12, 12]) {
        v.tone({
            type: 'sawtooth',
            f: 460,
            to: 28,
            cents,
            at: boom + 0.05,
            dur: dur - 0.1,
            peak: 0.13,
            attack: 0.03,
            release: dur * 0.55,
            out: shudder,
        });
    }
    v.tone({ f: 62, to: 24, at: boom + 0.1, dur: dur - 0.1, peak: 0.34, release: dur * 0.55 });
    for (const at of [0.2, 0.42, 0.66]) {
        blast(v, boom + dur * at * jitter(0.05), 0.2, 0.35, 0.5);
    }
}

export function graze(v: Voice, t: number, band: Band): void {
    v.noise({
        at: t,
        dur: 0.22,
        peak: 0.15,
        attack: 0.05,
        type: 'bandpass',
        f: 4000,
        to: 9500,
        q: 3,
    });
    v.tone({ f: band.hz(0, 100), at: t, dur: 0.18, peak: 0.035, attack: 0.04 });
    v.tone({ f: band.hz(2, 100), at: t + 0.03, dur: 0.18, peak: 0.028, attack: 0.04 });
}

export function roll(v: Voice, t: number): void {
    v.noise({
        at: t,
        dur: 0.4,
        peak: 0.4,
        attack: 0.16,
        type: 'bandpass',
        f: 420,
        to: 2800,
        q: 1.6,
    });
    v.tone({ f: 170, to: 340, at: t, dur: 0.36, peak: 0.09, attack: 0.14 });
}

export function rollReady(v: Voice, t: number, band: Band): void {
    v.noise({ at: t, dur: 0.012, peak: 0.16, type: 'highpass', f: 4500 });
    v.tone({ type: 'triangle', f: band.hz(3, 81), at: t + 0.01, dur: 0.09, peak: 0.13 });
}

/**
 * Time stops: a crack and everything falling away under it, then a chord played backwards that
 * is drawn into `strike`, where the free salvo leaves.
 */
export function counter(v: Voice, t: number, band: Band, strike: number): void {
    v.noise({ at: t, dur: 0.05, peak: 1, type: 'highpass', f: 1600 });
    for (const [f, dur] of [
        [1319, 0.5],
        [2093, 0.36],
        [3322, 0.24],
    ]) {
        v.tone({ type: 'triangle', f, to: f * 0.5, at: t, dur, peak: 0.13 });
    }
    v.tone({ f: 260, to: 28, at: t, dur: 0.6, peak: 0.8 });
    v.noise({ at: t, dur: 0.35, peak: 0.3, type: 'bandpass', f: 4200, to: 180, q: 3 });
    const from = t + 0.08;
    const dur = Math.max(0.1, strike - from);
    v.noise({
        at: from,
        dur,
        peak: 0.4,
        attack: dur * 0.88,
        release: 0.01,
        type: 'bandpass',
        f: 700,
        to: 7000,
        q: 1.2,
    });
    const lp = v.filter('lowpass', 300, 2);
    lp.frequency.setValueAtTime(300, from);
    lp.frequency.exponentialRampToValueAtTime(6000, strike);
    for (const f of chord(band, 0, 62)) {
        v.tone({
            type: 'sawtooth',
            f,
            at: from,
            dur,
            peak: 0.09,
            attack: dur * 0.88,
            release: 0.01,
            out: lp,
        });
    }
    stab(v, strike, chord(band, 0, 62), 0.7, 0.07, 5000);
    v.tone({ f: 120, to: 40, at: strike, dur: 0.3, peak: 0.45 });
}

/** The thump-thump of a hull about to go. */
export function heartbeat(v: Voice, t: number, level: number): void {
    for (const [offset, scale] of [
        [0, 1],
        [0.17, 0.7],
    ]) {
        const at = t + offset;
        const peak = level * scale;
        v.tone({ f: 82, to: 40, at, dur: 0.15, peak });
        v.tone({ type: 'triangle', f: 164, to: 70, at, dur: 0.08, peak: peak * 0.3 });
        // The knock that small speakers, which lose the bass, still play.
        v.tone({ type: 'triangle', f: 430, to: 310, at, dur: 0.07, peak: peak * 0.4 });
        v.noise({ at, dur: 0.05, peak: peak * 0.35, type: 'bandpass', f: 650, q: 1.2 });
    }
}

// ------------------------------------------------------------------------------------ abilities

/** An ability for `hold` seconds, which its end cuts short. `resumed` skips its opening. */
export function ability(
    v: Voice,
    kind: AbilityKind,
    t: number,
    hold: number,
    band: Band,
    resumed = false
): void {
    switch (kind) {
        case 'lance': {
            const fire = resumed ? t : t + LANCE_CHARGE_SECONDS;
            const swell = resumed ? 0.15 : 0.03;
            if (!resumed) {
                v.noise({
                    at: t,
                    dur: LANCE_CHARGE_SECONDS + 0.01,
                    peak: 0.4,
                    attack: LANCE_CHARGE_SECONDS,
                    type: 'highpass',
                    f: 2500,
                });
                blast(v, fire, 0.55, 0.55);
                // The discharge falls into the roar.
                v.tone({ type: 'sawtooth', f: 1500, to: 110, at: fire, dur: 0.4, peak: 0.13 });
            }
            const len = Math.max(0.3, hold - LANCE_CHARGE_SECONDS);
            const roar = v.group(0.8);
            v.lfo(roar.gain, fire, len, 31, 0.2);
            const lp = v.filter('lowpass', 1700, 5, roar);
            v.lfo(lp.frequency, fire, len, 7.3, 500);
            const root = band.hz(0, 38);
            for (const [ratio, cents] of [
                [1, -11],
                [1, 13],
                [2, 6],
                [3, -8],
            ]) {
                v.tone({
                    type: 'sawtooth',
                    f: root * ratio,
                    cents,
                    at: fire,
                    dur: len,
                    peak: 0.11,
                    attack: swell,
                    release: 0.3,
                    out: lp,
                });
            }
            v.noise({
                at: fire,
                dur: len,
                peak: 0.2,
                attack: swell,
                release: 0.3,
                type: 'bandpass',
                f: 2600,
                q: 0.8,
                out: roar,
            });
            v.tone({ f: 48, at: fire, dur: len, peak: 0.26, attack: swell, release: 0.4 });
            break;
        }
        case 'bastion': {
            const swell = resumed ? 0.15 : 0.5;
            if (!resumed) {
                v.tone({ f: 110, to: 36, at: t, dur: 1.2, peak: 0.6 });
                v.noise({ at: t, dur: 0.9, peak: 0.22, attack: 0.25, f: 200, to: 2400 });
                bell(v, t + 0.06, band.hz(0, 74), 1.4, 0.09);
            }
            const lp = v.filter('lowpass', 300, 2);
            lp.frequency.setValueAtTime(resumed ? 1500 : 300, t);
            lp.frequency.exponentialRampToValueAtTime(1900, t + Math.min(0.7, hold * 0.4));
            lp.frequency.exponentialRampToValueAtTime(500, t + hold);
            const glow = v.group(0.85, lp);
            v.lfo(glow.gain, t, hold, 2.2, 0.15);
            const root = band.hz(0, 38);
            for (const [i, f] of [root, root * 1.5, ...chord(band, 0, 50).slice(0, 3)].entries()) {
                v.tone({
                    type: 'sawtooth',
                    f,
                    cents: i % 2 ? 9 : -9,
                    at: t,
                    dur: hold,
                    peak: 0.065,
                    attack: swell,
                    release: hold * 0.5,
                    out: glow,
                });
            }
            break;
        }
        case 'stasis': {
            if (!resumed) {
                // Time winding down: a long fall under ticks that drift apart.
                v.tone({ type: 'triangle', f: 1400, to: 90, at: t, dur: 1.5, peak: 0.2 });
                v.tone({ f: 700, to: 45, at: t, dur: 1.7, peak: 0.24 });
                v.noise({ at: t, dur: 1.4, peak: 0.2, type: 'bandpass', f: 7000, to: 150, q: 5 });
                let at = 0.05;
                let gap = 0.07;
                while (at < Math.min(2.2, hold)) {
                    const peak = 0.1 * (1 - at / 3);
                    v.tone({ f: 2100 - at * 500, at: t + at, dur: 0.035, peak });
                    at += gap;
                    gap *= 1.24;
                }
            }
            const pad = v.group(0.8);
            v.lfo(pad.gain, t, hold, 1.1, 0.2);
            const from = resumed ? 0 : 0.3;
            for (const [step, cents] of [
                [0, -7],
                [2, 5],
                [4, -4],
            ]) {
                v.tone({
                    type: 'triangle',
                    f: band.hz(step, 50),
                    cents,
                    at: t + from,
                    dur: Math.max(0.3, hold - from),
                    peak: 0.06,
                    attack: resumed ? 0.15 : 0.9,
                    release: 0.8,
                    out: pad,
                });
            }
            break;
        }
        case 'swarm': {
            if (!resumed) {
                v.noise({ at: t, dur: 0.6, peak: 0.16, attack: 0.3, type: 'highpass', f: 3000 });
                v.tone({ f: 130, to: 65, at: t, dur: 0.6, peak: 0.3 });
            }
            // An arpeggio in thirty-seconds, running with the track.
            const steps = [0, 1, 3, 5, 6, 8, 10, 8, 6, 5, 3, 1];
            const gap = band.gap(8, 0.085);
            const from = band.line(t, 8);
            for (let i = 0; from - t + i * gap < hold - 0.3; i++) {
                const f = band.hz(steps[i % steps.length], 67);
                const fade = resumed || i >= 14 ? 0.55 : 1;
                v.tone({
                    type: 'triangle',
                    f,
                    cents: (i % 3) * 6 - 6,
                    at: from + i * gap,
                    dur: 0.28,
                    peak: 0.085 * fade * (i % 4 === 0 ? 1.25 : 1),
                });
                if (i % 2 === 0) {
                    v.tone({ f: f * 2, at: from + i * gap, dur: 0.16, peak: 0.03 * fade });
                }
            }
            break;
        }
        default: {
            const unknown: never = kind;
            void unknown;
        }
    }
}

export function abilityEnd(v: Voice, t: number): void {
    v.tone({ f: 520, to: 110, at: t, dur: 0.3, peak: 0.1 });
    v.noise({ at: t, dur: 0.3, peak: 0.09, type: 'bandpass', f: 3000, to: 300 });
}

export function abilityReady(v: Voice, t: number, band: Band): void {
    v.noise({ at: t, dur: 0.25, peak: 0.08, attack: 0.18, type: 'highpass', f: 5000 });
    const from = band.line(t, 8);
    const gap = band.gap(8, 0.065);
    [0, 2, 3, 5, 7].forEach((step, i) =>
        bell(v, from + i * gap, band.hz(step, 74), i === 4 ? 0.7 : 0.3, 0.14)
    );
}

// ------------------------------------------------------------------------------ pickups and rings

export function pickup(v: Voice, kind: PickupKind, t: number, band: Band, step: number): void {
    switch (kind) {
        case 'shard': {
            const f = band.hz(Math.min(12, step), 81);
            v.tone({ f, at: t, dur: 0.14, peak: 0.12 });
            v.tone({ f: f * 2, at: t + 0.022, dur: 0.11, peak: 0.07 });
            v.tone({ type: 'triangle', f: f * 3, at: t + 0.04, dur: 0.07, peak: 0.03 });
            break;
        }
        case 'repair':
            [0, 1, 3, 5].forEach((s, i) =>
                v.tone({
                    type: 'triangle',
                    f: band.hz(s, 64),
                    at: t + i * 0.055,
                    dur: 0.36,
                    peak: 0.17,
                    attack: 0.015,
                })
            );
            break;
        case 'charge': {
            const f = band.hz(0, 57);
            v.tone({ type: 'sawtooth', f, to: f * 8, at: t, dur: 0.24, peak: 0.1 });
            v.tone({ f: f * 2, to: f * 16, at: t, dur: 0.28, peak: 0.12 });
            bell(v, t + 0.22, f * 16, 0.3, 0.1);
            break;
        }
        default: {
            const unknown: never = kind;
            void unknown;
        }
    }
}

/** The air through the ring at once, its bell on the beat. */
export function ring(v: Voice, t: number, at: number, band: Band, chain: number): void {
    v.noise({
        at: t,
        dur: 0.35,
        peak: 0.14,
        attack: 0.05,
        type: 'bandpass',
        f: 900,
        to: 5000,
        q: 1.5,
    });
    const step = Math.min(11, chain - 1);
    const f = band.hz(step, 74);
    v.tone({ f, at: t, dur: 0.12, peak: 0.05 });
    bell(v, at, f, 0.6, 0.18);
    bell(v, at + 0.07, band.hz(step + 3, 74), 0.55, 0.1);
}

/** A whole string of rings: a run up two octaves into a chord. */
export function ringChain(v: Voice, t: number, band: Band): void {
    const from = band.line(t + 0.02, 4);
    const gap = band.gap(8, 0.06);
    for (let i = 0; i < 8; i++) bell(v, from + i * gap, band.hz(i + 2, 74), 0.3, 0.11);
    const top = from + 8 * gap;
    for (const f of chord(band, 0, 74)) bell(v, top, f, 1.3, 0.09);
    v.noise({ at: from, dur: 8 * gap, peak: 0.1, attack: 7 * gap, type: 'highpass', f: 6000 });
}

/** The chain slips away: two dull notes down. */
export function ringMissed(v: Voice, t: number, band: Band): void {
    const lp = v.filter('lowpass', 1100, 0.7);
    v.tone({ type: 'triangle', f: band.hz(2, 62), at: t, dur: 0.16, peak: 0.26, out: lp });
    v.tone({ type: 'triangle', f: band.hz(0, 62), at: t + 0.12, dur: 0.32, peak: 0.26, out: lp });
}

// ------------------------------------------------------------------------------------- the score

export function multiplierUp(v: Voice, t: number, band: Band, value: number): void {
    v.noise({ at: t, dur: 0.02, peak: 0.1, type: 'highpass', f: 5000 });
    const step = value - 2;
    const from = band.line(t, 4);
    const gap = band.gap(4, 0.07);
    pluck(v, from, band.hz(step, 69), 0.22, 0.26);
    pluck(v, from + gap, band.hz(step + 3, 69), 0.45, 0.32, 1.3);
    bell(v, from + gap, band.hz(step + 5, 74), 0.5, 0.11);
}

/** The combo is gone: the climb runs back down and closes. */
export function multiplierLost(v: Voice, t: number, band: Band): void {
    const lp = v.filter('lowpass', 2600, 2);
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.6);
    [5, 3, 1, 0].forEach((step, i) =>
        v.tone({
            type: 'sawtooth',
            f: band.hz(step, 62),
            at: t + i * 0.075,
            dur: i === 3 ? 0.4 : 0.12,
            peak: 0.16,
            out: lp,
        })
    );
    v.tone({ f: 110, to: 45, at: t + 0.22, dur: 0.3, peak: 0.22 });
}

export function wave(v: Voice, t: number, band: Band): void {
    const from = band.line(t, 4);
    const gap = band.gap(4, 0.11);
    v.tone({ type: 'square', f: band.hz(0, 69), at: from, dur: 0.09, peak: 0.085 });
    v.tone({ type: 'square', f: band.hz(3, 69), at: from + gap, dur: 0.16, peak: 0.085 });
    v.tone({ f: band.hz(3, 81), at: from + gap, dur: 0.3, peak: 0.12 });
}

// -------------------------------------------------------------------------------- the crossroads

/** One of the two gates ahead: a call from its side. */
export function forkGate(v: Voice, t: number, band: Band, side: -1 | 1): void {
    const [low, high] = side < 0 ? [0, 3] : [2, 5];
    bell(v, t, band.hz(low, 69), 0.7, 0.13);
    bell(v, t + band.gap(8, 0.07), band.hz(high, 69), 0.8, 0.1);
    v.noise({ at: t, dur: 0.5, peak: 0.05, attack: 0.2, type: 'highpass', f: 4000 });
}

/** The contract is signed: a seal and a low, dangerous chord. */
export function contractTaken(v: Voice, t: number, band: Band): void {
    for (const at of [0, 0.09]) {
        v.noise({ at: t + at, dur: 0.045, peak: 0.6, type: 'bandpass', f: 1700, q: 2 });
        v.tone({ type: 'square', f: 180, to: 90, at: t + at, dur: 0.06, peak: 0.13 });
    }
    const from = band.line(t + 0.12, 4);
    braam(v, from, band.hz(0, 38), 1.5, 0.11);
    stab(v, from, [band.hz(3, 50), band.hz(5, 50), band.hz(6, 50)], 1.3, 0.07, 2200);
}

/** The plain gate, or neither: the way ahead is clear. */
export function plainTaken(v: Voice, t: number, band: Band): void {
    v.noise({
        at: t,
        dur: 0.4,
        peak: 0.12,
        attack: 0.12,
        type: 'bandpass',
        f: 1200,
        to: 4200,
        q: 1.4,
    });
    bell(v, t + 0.05, band.hz(3, 69), 0.5, 0.17);
}

// -------------------------------------------------------------------------------------- the boss

/** Two calls of the klaxon, then the blow the boss's name lands with. */
export function bossWarning(v: Voice, t: number, band: Band): void {
    const lp = v.filter('lowpass', 2200, 2);
    const root = band.hz(0, 62);
    const klaxon = (at: number, dur: number) => {
        for (const [ratio, cents] of [
            [1.5, -8],
            [2, 8],
        ]) {
            v.tone({
                type: 'sawtooth',
                f: root * ratio * 0.8,
                to: root * ratio,
                cents,
                at,
                dur,
                peak: 0.2,
                attack: 0.02,
                release: 0.06,
                out: lp,
            });
        }
    };
    klaxon(t, 0.3);
    klaxon(t + 0.42, 0.3);
    const strike = band.line(t + WARNING_HIT_SECONDS - band.gap(2, 0) / 2, 2);
    v.noise({
        at: t + 0.3,
        dur: strike - t - 0.3,
        peak: 0.3,
        attack: (strike - t - 0.3) * 0.88,
        release: 0.01,
        type: 'bandpass',
        f: 300,
        to: 3000,
        q: 1,
    });
    braam(v, strike, band.hz(0, 38), Math.min(3, WARNING_SECONDS * 0.6), 0.12);
    blast(v, strike, 1.1, 0.6, 0.5);
    // The klaxon goes on far away while it closes in.
    for (let i = 0; i < 3; i++) {
        const at = band.line(strike + 1.6 + i * 0.75, 2);
        v.tone({
            type: 'sawtooth',
            f: root * 1.2,
            to: root * 1.5,
            at,
            dur: 0.32,
            peak: 0.07,
            attack: 0.03,
            release: 0.08,
            out: lp,
        });
    }
}

export function bossStart(v: Voice, t: number, band: Band): void {
    braam(v, t, band.hz(0, 33), 1.1, 0.09);
    blast(v, t, 0.6, 0.4);
}

/**
 * A piece of the boss torn off with its weapon: metal and a power cut at once, and on the beat a
 * chord that climbs with every piece, `gone` of them so far.
 */
export function bossPart(v: Voice, t: number, band: Band, gone: number): void {
    v.noise({ at: t, dur: 0.08, peak: 0.7, type: 'highpass', f: 1500 });
    const squeal = v.group(0.6);
    v.lfo(squeal.gain, t, 0.7, 61, 0.4, 17, 'square');
    v.tone({ type: 'sawtooth', f: 1400, to: 120, at: t, dur: 0.7, peak: 0.16, out: squeal });
    v.tone({ type: 'square', f: 930, to: 95, at: t, dur: 0.6, peak: 0.08, out: squeal });
    v.noise({
        at: t + 0.05,
        dur: 1.1,
        peak: 0.5,
        crackle: true,
        type: 'bandpass',
        f: 2200,
        to: 700,
        q: 1,
        rate: 0.9,
    });
    v.tone({ f: 120, to: 30, at: t, dur: 0.8, peak: 0.6 });
    const from = band.line(t + 0.02, 4);
    const notes = chord(band, gone, 55);
    stab(v, from, notes, 1.7, 0.08, 3400);
    notes.forEach((f, i) => pluck(v, from + i * band.gap(8, 0.06), f * 2, 0.6, 0.24));
}

export function bossExposed(v: Voice, t: number): void {
    v.noise({ at: t, dur: 0.4, peak: 0.55, type: 'highpass', f: 2500 });
    for (let i = 0; i < 16; i++) {
        v.tone({
            f: 1800 + Math.random() * 5200,
            at: t + Math.random() * Math.random() * 0.45,
            dur: 0.08 + Math.random() * 0.25,
            peak: 0.07,
        });
    }
    v.noise({
        at: t + 0.05,
        dur: 0.9,
        peak: 0.4,
        crackle: true,
        type: 'highpass',
        f: 3000,
        rate: 1.8,
    });
    v.tone({ f: 130, to: 32, at: t, dur: 0.7, peak: 0.6 });
}

/** The boss roars, and the lights go out row by row until only a sub drone is left. */
export function blackout(v: Voice, t: number, band: Band): void {
    const throat = v.group(0.65);
    v.lfo(throat.gain, t, 1.5, 34, 0.35, 19);
    const formant = v.filter('lowpass', 260, 9, throat);
    formant.frequency.setValueAtTime(220, t);
    formant.frequency.exponentialRampToValueAtTime(950, t + 0.5);
    formant.frequency.exponentialRampToValueAtTime(200, t + 1.5);
    for (const cents of [-30, 0, 35]) {
        const osc = v.tone({
            type: 'sawtooth',
            f: 58,
            to: 46,
            cents,
            at: t,
            dur: 1.5,
            peak: 0.24,
            attack: 0.15,
            release: 0.5,
            out: formant,
        });
        v.lfo(osc.frequency, t, 1.5, 47, 9);
    }
    v.noise({
        at: t,
        dur: 1.4,
        peak: 0.2,
        attack: 0.3,
        type: 'bandpass',
        f: 500,
        to: 250,
        out: throat,
    });
    [0.1, 0.45, 0.72, 0.94].forEach((at, i) => {
        v.noise({ at: t + at, dur: 0.05, peak: 0.6, type: 'bandpass', f: 1300 - i * 230, q: 2 });
        v.tone({ type: 'square', f: 150 - i * 20, to: 50, at: t + at, dur: 0.12, peak: 0.16 });
    });
    v.tone({ type: 'sawtooth', f: 520, to: 26, at: t + 0.1, dur: 1.2, peak: 0.09 });
    v.tone({ f: band.hz(0, 26), at: t + 1, dur: 2.6, peak: 0.45, attack: 0.25, release: 1.8 });
}

/** A beaten boss burns for about BLAST_SECONDS, moved to land its blast on the beat; the blast
 *  cuts this short. */
const BURN_SECONDS = BLAST_SECONDS + 1.6;

/** Beaten: one blow, then it burns and strains towards the blast. */
export function bossBurn(v: Voice, t: number, band: Band): void {
    blast(v, t, 0.8, 0.8);
    v.noise({ at: t, dur: 0.05, peak: 0.8, type: 'highpass', f: 1400 });
    const top = t + BLAST_SECONDS + 0.15;
    for (let at = 0.26, i = 0; at < BURN_SECONDS; i++) {
        blast(v, t + at * jitter(0.03), 0.22 + Math.min(6, i) * 0.06, 0.34 + Math.min(6, i) * 0.03);
        at += Math.max(0.14, 0.26 - i * 0.035);
    }
    const root = band.hz(0, 38);
    const strain = v.group(0.7);
    v.lfo(strain.gain, t, BURN_SECONDS, 8, 0.3, 30);
    const osc = v.tone({
        type: 'sawtooth',
        f: root,
        at: t + 0.1,
        dur: BURN_SECONDS - 0.1,
        peak: 0.1,
        attack: BLAST_SECONDS * 0.9,
        release: 0.1,
        out: strain,
    });
    osc.frequency.exponentialRampToValueAtTime(root * 8, top);
    const rush = v.noise({
        at: t + 0.1,
        dur: BURN_SECONDS - 0.1,
        peak: 0.28,
        attack: BLAST_SECONDS,
        release: 0.1,
        type: 'bandpass',
        f: 300,
    });
    rush.frequency.exponentialRampToValueAtTime(6000, top);
}

/** The detonation, and the chord of it being over. */
export function bossBlast(v: Voice, t: number, band: Band): void {
    blast(v, t, 2.6, 1);
    v.tone({ f: 95, to: 22, at: t, dur: 3, peak: 0.9 });
    v.tone({ type: 'triangle', f: 160, to: 34, at: t, dur: 1.8, peak: 0.35 });
    v.noise({ at: t, dur: 3.4, peak: 0.32, f: 500, to: 45, q: 2 });
    const from = band.line(t + 0.45, 4);
    const gap = band.gap(4, 0.09);
    [0, 2, 3, 5, 6].forEach((step, i) =>
        v.tone({
            type: 'triangle',
            f: band.hz(step, 50),
            at: from + i * gap,
            dur: 2.4,
            peak: 0.06,
            attack: 0.2,
        })
    );
}

// -------------------------------------------------------------------------- flight and interface

export function warp(v: Voice, t: number, seconds: number, band: Band): void {
    const lp = v.filter('lowpass', 200, 6);
    lp.frequency.setValueAtTime(200, t);
    lp.frequency.exponentialRampToValueAtTime(5000, t + seconds);
    const root = band.hz(0, 28);
    for (const [ratio, cents] of [
        [1, -10],
        [1, 14],
        [2, 5],
    ]) {
        v.tone({
            type: 'sawtooth',
            f: root * ratio,
            to: root * ratio * 8,
            cents,
            at: t,
            dur: seconds,
            peak: 0.11,
            attack: seconds * 0.85,
            release: 0.05,
            out: lp,
        });
    }
    const roar = v.group(0.75);
    v.lfo(roar.gain, t, seconds, 4, 0.25, 26);
    v.noise({
        at: t,
        dur: seconds,
        peak: 0.42,
        attack: seconds * 0.9,
        release: 0.04,
        type: 'bandpass',
        f: 160,
        to: 4200,
        q: 1.1,
        out: roar,
    });
    const whoosh = Math.max(0, seconds - 0.35);
    v.noise({
        at: t + whoosh,
        dur: 0.7,
        peak: 0.5,
        attack: 0.34,
        type: 'bandpass',
        f: 900,
        to: 9000,
        q: 0.8,
    });
    blast(v, t + seconds, 1.6, 0.85);
    v.tone({ f: 70, to: 26, at: t + seconds, dur: 1.6, peak: 0.55 });
}

/** A cadence: the chord below home, then home, each on the beat. */
function cadence(v: Voice, t: number, band: Band): void {
    v.noise({
        at: t,
        dur: 0.7,
        peak: 0.12,
        attack: 0.5,
        type: 'bandpass',
        f: 800,
        to: 7000,
        q: 1,
    });
    const first = band.line(t + 0.06, 2);
    const beat = band.gap(1, 0.5);
    const home = band.line(first + beat * 0.7, 1);
    stab(
        v,
        first,
        [-6, -1, 2, 4].map((s) => band.hz(s, 62)),
        home - first + 0.15,
        0.075,
        2600
    );
    stab(
        v,
        home,
        [-5, 0, 1, 3, 5].map((s) => band.hz(s, 62)),
        2.4,
        0.08,
        4200
    );
    v.tone({ f: band.hz(0, 38), at: home, dur: 1.6, peak: 0.4, release: 1.2 });
    [0, 1, 3, 5, 6, 8].forEach((step, i) =>
        bell(v, home + i * band.gap(4, 0.11), band.hz(step, 74), 0.9, 0.09)
    );
}

export function interfaceSound(v: Voice, sound: AssaultUiSound, t: number, band: Band): void {
    const note = (step: number, at: number, dur: number, peak: number) =>
        v.tone({ type: 'triangle', f: band.hz(step, 74), at, dur, peak });
    switch (sound) {
        case 'hover':
            v.tone({ f: 1760, to: 2100, at: t, dur: 0.045, peak: 0.28 });
            break;
        case 'select':
            note(0, t, 0.09, 0.22);
            bell(v, t + 0.06, band.hz(3, 74), 0.28, 0.16);
            break;
        case 'back':
            note(2, t, 0.08, 0.18);
            note(0, t + 0.06, 0.16, 0.18);
            break;
        case 'pause':
            note(5, t, 0.1, 0.2);
            note(3, t + 0.07, 0.1, 0.2);
            note(0, t + 0.14, 0.4, 0.22);
            v.noise({ at: t, dur: 0.35, peak: 0.12, type: 'bandpass', f: 3000, to: 300, q: 1.5 });
            break;
        case 'resume':
            note(0, t, 0.1, 0.2);
            note(3, t + 0.07, 0.1, 0.2);
            note(5, t + 0.14, 0.32, 0.22);
            v.noise({
                at: t,
                dur: 0.4,
                peak: 0.14,
                attack: 0.3,
                type: 'bandpass',
                f: 300,
                to: 4000,
                q: 1.5,
            });
            break;
        case 'launch':
            v.noise({
                at: t,
                dur: 0.8,
                peak: 0.45,
                attack: 0.45,
                type: 'bandpass',
                f: 300,
                to: 5000,
                q: 1.4,
            });
            v.tone({ type: 'sawtooth', f: 80, to: 640, at: t, dur: 0.6, peak: 0.1, attack: 0.4 });
            v.tone({ f: 130, to: 34, at: t + 0.45, dur: 0.65, peak: 0.6 });
            [0, 3, 5, 8].forEach((step, i) =>
                bell(v, t + 0.42 + i * 0.045, band.hz(step, 62), 0.7, 0.09)
            );
            break;
        case 'draft': {
            v.noise({ at: t, dur: 0.6, peak: 0.07, attack: 0.25, type: 'highpass', f: 6000 });
            const from = band.line(t, 8);
            [0, 2, 3, 5, 7].forEach((step, i) =>
                bell(v, from + i * band.gap(8, 0.07), band.hz(step, 74), 0.75, 0.12)
            );
            stab(v, from, chord(band, 0, 50), 1.6, 0.045, 1500);
            break;
        }
        case 'cleared':
            cadence(v, t, band);
            break;
        case 'debrief':
            // The dust settles: a low chord and three notes left hanging.
            stab(v, t, [band.hz(-5, 50), ...chord(band, 0, 50)], 3, 0.05, 1100);
            v.tone({ f: band.hz(0, 38), at: t, dur: 2.6, peak: 0.3, attack: 0.05, release: 2 });
            [5, 3, 1].forEach((step, i) =>
                bell(v, t + 0.35 + i * 0.32, band.hz(step, 74), 1.3, 0.1)
            );
            break;
        case 'best': {
            const from = band.line(t + 0.03, 4);
            const gap = band.gap(4, 0.11);
            [0, 1, 3, 5].forEach((step, i) =>
                pluck(v, from + i * gap, band.hz(step, 69), 0.3, 0.4, 1.2)
            );
            const top = from + 4 * gap;
            stab(
                v,
                top,
                [-5, 0, 1, 3, 5].map((s) => band.hz(s, 69)),
                2.6,
                0.085,
                5200
            );
            v.tone({ f: band.hz(0, 38), at: top, dur: 1.8, peak: 0.45, release: 1.4 });
            for (let i = 0; i < 10; i++) {
                bell(v, top + i * gap, band.hz(5 + ((i * 3) % 6), 81), 0.5, 0.07);
            }
            break;
        }
        default: {
            const unknown: never = sound;
            void unknown;
        }
    }
}
