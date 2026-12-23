import { describe, expect, it } from 'vitest';
import { createAutopilot } from '../autopilot';
import { ASSAULT_STEP } from '../constants';
import { SECTORS } from '../sectors';
import { createAssault, enterNextSector, sectorComplete, stepAssault } from '../sim';
import type { AbilityKind, AssaultEvent, AssaultState } from '../types';
import { draftUpgrades, installUpgrade } from '../upgrades';

/** Upper bounds well above what a run reaches, so only a leak trips them. */
const BOUNDS = {
    enemies: 120,
    shots: 120,
    missiles: 80,
    enemyShots: 400,
    asteroids: 80,
    spars: 12,
    rings: 16,
    beams: 30,
    pickups: 250,
    painted: 20,
    launching: 40,
    events: 250,
} as const;

/** The path to the first thing JSON would lose or change (NaN, Infinity, undefined, a class
 *  instance), or null for a plain value. */
function notPlain(value: unknown, path: string): string | null {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? null : `${path} = ${value}`;
    if (typeof value !== 'object') return `${path} is ${typeof value}`;
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== Array.prototype)
        return `${path} is no plain object`;
    for (const [key, child] of Object.entries(value)) {
        const found = notPlain(child, `${path}.${key}`);
        if (found) return found;
    }
    return null;
}

/** Every event a run can report. The type makes this list total; the last test here makes sure
 *  each of them happens. */
const EVENTS: Record<AssaultEvent['kind'], true> = {
    shot: true,
    hit: true,
    deflect: true,
    kill: true,
    'rock-broken': true,
    'player-hit': true,
    'player-dead': true,
    'shield-down': true,
    'shield-up': true,
    'roll-ready': true,
    counter: true,
    fork: true,
    'fork-taken': true,
    graze: true,
    roll: true,
    reflect: true,
    lock: true,
    salvo: true,
    'missile-hit': true,
    ability: true,
    'ability-end': true,
    'ability-ready': true,
    pickup: true,
    ring: true,
    'ring-chain': true,
    'ring-missed': true,
    'enemy-shot': true,
    'beam-warn': true,
    'beam-fire': true,
    'beam-over': true,
    wave: true,
    'boss-warning': true,
    'boss-start': true,
    'boss-exposed': true,
    'boss-enraged': true,
    'boss-part': true,
    'boss-dead': true,
    'boss-blast': true,
    multiplier: true,
    'multiplier-lost': true,
};
const seen = new Set<string>();

interface FlyOptions {
    from?: number;
    immortal?: boolean;
    dt?: number;
    contracts?: boolean;
}

/** Flies until the run dies or clears `sectors` sectors, checking the state as it goes. */
function fly(
    seed: number,
    ability: AbilityKind,
    sectors: number,
    wingmen: number,
    { from = 0, immortal = false, dt = ASSAULT_STEP, contracts = false }: FlyOptions = {}
) {
    const s = createAssault({ seed, ability, wingmen });
    s.sector = from;
    const pilot = createAutopilot({ contracts });
    const problems: string[] = [];
    const kinds = new Set<string>();
    let cleared = 0;
    for (let step = 0; step < (400 * sectors) / dt && s.stage !== 'dead'; step++) {
        if (immortal) s.player.invulnerable = 1;
        stepAssault(s, pilot.input(s), dt);
        for (const [key, max] of Object.entries(BOUNDS)) {
            const size = s[key as keyof typeof BOUNDS].length;
            if (size > max) problems.push(`${key} ${size}`);
        }
        if (step % 60 === 0) {
            const odd = notPlain(s, 'state');
            if (odd) problems.push(odd);
        }
        for (const event of s.events) {
            kinds.add(event.kind);
            seen.add(event.kind);
            const odd = notPlain(event, event.kind);
            if (odd) problems.push(odd);
        }
        s.events.length = 0;
        if (problems.length > 0) break;
        if (sectorComplete(s)) {
            if (++cleared === sectors) break;
            for (const u of draftUpgrades(s).slice(0, 1)) installUpgrade(s, u.id);
            enterNextSector(s);
        }
    }
    return { s, cleared, problems, kinds };
}

const summary = (s: AssaultState) => ({
    score: s.score,
    kills: s.kills,
    time: s.time,
    hull: s.player.hull,
    x: s.player.x,
});

describe('whole runs', () => {
    const cases = (['lance', 'bastion', 'stasis', 'swarm'] as const).flatMap((ability) =>
        [1, 2, 3].map((seed) => [ability, seed] as const)
    );

    it.each(cases)('the autopilot clears sector 1 with %s, seed %i', (ability, seed) => {
        const { s, cleared, problems, kinds } = fly(seed, ability, 1, 2);
        expect(problems).toEqual([]);
        expect(cleared).toBe(1);
        expect(s.bossesDown).toBe(1);
        expect(s.kills).toBeGreaterThan(50);
        for (const kind of ['shot', 'kill', 'salvo', 'boss-exposed', 'boss-dead', 'ability']) {
            expect(kinds).toContain(kind);
        }
        // A sector is a sitting of its own, neither a sprint nor a slog.
        expect(s.time).toBeGreaterThan(55);
        expect(s.time).toBeLessThan(130);
    });

    it('clears sector 1 without wingmen', () => {
        expect(fly(5, 'lance', 1, 0).cleared).toBe(1);
    });

    it.each([1 / 240, 1 / 60])('is sound and cleared at a step of %f', (dt) => {
        const { problems, cleared } = fly(6, 'lance', 1, 2, { dt });
        expect(problems).toEqual([]);
        expect(cleared).toBe(1);
    });

    // Every hazard again a loop in; by index 14 the speed and fire-rate caps bind.
    it.each([5, 6, 7, 8, 9, 14])('stays sound and clearable at sector index %i', (from) => {
        const { s, problems, cleared } = fly(1, 'lance', 1, 2, { from, immortal: true });
        expect(problems).toEqual([]);
        expect(s.sector).toBe(from);
        expect(cleared).toBe(1);
    });

    it.each([false, true])('carries a run through every sector, contracts: %s', (contracts) => {
        const sectors = SECTORS.length + 1;
        const options = { immortal: true, contracts };
        const { s, problems, cleared } = fly(2, 'bastion', sectors, 2, options);
        expect(problems).toEqual([]);
        expect(cleared).toBe(sectors);
        expect(s.sector).toBe(sectors - 1);
        expect(s.upgrades).toHaveLength(sectors - 1);
        expect(s.stats.contracts).toBe(contracts ? sectors - 1 : 0);
    });

    it('ends: nobody holds out against the late sectors', () => {
        for (const ability of ['bastion', 'swarm'] as const) {
            expect(fly(3, ability, 30, 2, { from: 16 }).cleared).toBeLessThan(6);
        }
    });

    it('reports everything that happens in it', () => {
        expect(Object.keys(EVENTS).filter((kind) => !seen.has(kind))).toEqual([]);
    });
});

describe('determinism', () => {
    it('gives the same state for the same seed and inputs', () => {
        const a = fly(7, 'swarm', 1, 2).s;
        const b = fly(7, 'swarm', 1, 2).s;
        expect(a).toEqual(b);
    });

    it('differs for a different seed', () => {
        expect(summary(fly(8, 'swarm', 1, 2).s)).not.toEqual(summary(fly(9, 'swarm', 1, 2).s));
    });

    it('spawns differently for a different seed', () => {
        const field = (seed: number) => {
            const s = createAssault({ seed, ability: 'lance', wingmen: 0 });
            const pilot = createAutopilot();
            for (let i = 0; i < 300; i++) stepAssault(s, pilot.input(s), ASSAULT_STEP);
            return s.enemies.map((e) => [e.x, e.y, e.z]);
        };
        expect(field(1)).toEqual(field(1));
        expect(field(1)).not.toEqual(field(2));
    });
});
