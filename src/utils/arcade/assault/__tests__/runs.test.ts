import { describe, expect, it } from 'vitest';
import { createAutopilot } from '../autopilot';
import { ASSAULT_STEP } from '../constants';
import { createAssault, enterNextSector, sectorComplete, stepAssault } from '../sim';
import type { AbilityKind, AssaultState } from '../types';
import { draftUpgrades, installUpgrade } from '../upgrades';

/** Upper bounds well above what a run reaches, so only a leak trips them. */
const BOUNDS = {
    enemies: 80,
    shots: 120,
    missiles: 80,
    enemyShots: 400,
    asteroids: 80,
    spars: 12,
    rings: 20,
    beams: 30,
    pickups: 250,
    painted: 20,
    launching: 20,
    events: 250,
} as const;

/** The first NaN in the state, as a path. Infinity is used on purpose by the spawn timers. */
function findNaN(value: unknown, path: string): string | null {
    if (typeof value === 'number') return Number.isNaN(value) ? path : null;
    if (value === null || typeof value !== 'object') return null;
    for (const [key, child] of Object.entries(value)) {
        const found = findNaN(child, `${path}.${key}`);
        if (found) return found;
    }
    return null;
}

const isPlain = (event: object) =>
    Object.values(event).every(
        (v) => typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)
    );

/** Flies until the run dies or clears `sectors` sectors, checking the state as it goes. */
function fly(
    seed: number,
    ability: AbilityKind,
    sectors: number,
    wingmen: number,
    { from = 0, immortal = false } = {}
) {
    const s = createAssault({ seed, ability, wingmen });
    s.sector = from;
    const pilot = createAutopilot();
    const problems: string[] = [];
    const kinds = new Set<string>();
    let cleared = 0;
    for (let step = 0; step < 120 * 400 * sectors && s.stage !== 'dead'; step++) {
        if (immortal) s.player.invulnerable = 1;
        stepAssault(s, pilot.input(s), ASSAULT_STEP);
        for (const [key, max] of Object.entries(BOUNDS)) {
            const size = s[key as keyof typeof BOUNDS].length;
            if (size > max) problems.push(`${key} ${size}`);
        }
        for (const event of s.events) {
            kinds.add(event.kind);
            if (!isPlain(event)) problems.push(`event ${JSON.stringify(event)}`);
        }
        s.events.length = 0;
        if (step % 60 === 0) {
            const nan = findNaN(s, 'state');
            if (nan) problems.push(nan);
        }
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
    });

    it('clears sector 1 without wingmen', () => {
        expect(fly(5, 'lance', 1, 0).cleared).toBe(1);
    });

    // Sectors 5 to 9 are every hazard again, a loop in; by 14 the speed and fire-rate caps bind.
    it.each([5, 6, 7, 8, 9, 14])('stays sound and clearable at sector index %i', (from) => {
        const { s, problems, cleared } = fly(1, 'lance', 1, 2, { from, immortal: true });
        expect(problems).toEqual([]);
        expect(s.sector).toBe(from);
        expect(cleared).toBe(1);
    });

    it('carries a run through draft and next sector', () => {
        const { s, problems, cleared } = fly(2, 'bastion', 3, 2, { immortal: true });
        expect(problems).toEqual([]);
        expect(cleared).toBe(3);
        expect(s.sector).toBe(2);
        expect(s.upgrades).toHaveLength(2);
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
