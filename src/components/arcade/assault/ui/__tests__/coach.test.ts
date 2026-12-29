import { describe, expect, it } from 'vitest';
import { spawnBoss } from '../../../../../utils/arcade/assault/boss';
import { createAssault } from '../../../../../utils/arcade/assault/sim';
import { addBeam, spawnEnemy } from '../../../../../utils/arcade/assault/spawn';
import type { AssaultEvent, AssaultState } from '../../../../../utils/arcade/assault/types';
import {
    coachLearned,
    createCoach,
    FORK_NEAR,
    MAX_SHOWS,
    parseCoachSeen,
    REPEAT_SECONDS,
    type Coach,
    type CoachInput,
    type CoachPrompt,
    type CoachSeen,
} from '../coach';

const MOUSE: CoachInput = { touch: false, device: 'mouse' };
const TOUCH: CoachInput = { touch: true };
const STEP = 1 / 60;

/** A quiet stretch of the first sector: no enemies, no fork, an ability that is not ready. */
function quiet(): AssaultState {
    const s = createAssault({ seed: 3, ability: 'stasis', wingmen: 0 });
    s.time = 10;
    s.fork = null;
    s.contract = null;
    s.player.charge = 0;
    s.player.x = 0;
    s.player.y = 0;
    return s;
}

const addTarget = (s: AssaultState) => {
    const e = spawnEnemy(s, 'fighter', { x: 0, y: 0, z: -60 }, null);
    e.age = 1;
    return e;
};

/** A shot that reaches the ship's plane `seconds` from now, `off` to its side. */
const addShot = (s: AssaultState, seconds: number, off = 0) =>
    s.enemyShots.push({
        id: s.nextId++,
        kind: 'orb',
        x: s.player.x + off,
        y: s.player.y,
        z: -40 * seconds,
        vx: 0,
        vy: 0,
        vz: 40,
        r: 0.6,
        damage: 10,
        grazed: false,
        from: 0,
    });

const addCircle = (s: AssaultState) =>
    addBeam(s, {
        from: { x: 0, y: 40, z: -100 },
        x: s.player.x,
        y: s.player.y,
        vx: 0,
        vy: 0,
        warn: 1.2,
        burn: 0.3,
        r: 1.6,
        damage: 10,
        fromBoss: false,
        owner: 0,
    });

/** Runs the coach for `seconds` over a state that stands still; the last prompt. */
function run(coach: Coach, s: AssaultState, seconds: number, input = MOUSE): CoachPrompt | null {
    let prompt: CoachPrompt | null = null;
    for (let t = 0; t < seconds; t += STEP) prompt = coach.update(s, STEP, input);
    return prompt;
}

const reflect: AssaultEvent = { kind: 'reflect', x: 0, y: 0, z: 0 };
/** Marks everything but `topics` as learned. */
const only = (...topics: (keyof CoachSeen)[]): CoachSeen => {
    const all = ['roll', 'beam', 'fork', 'boss-parts', 'ability', 'lock', 'ring', 'counter'];
    return Object.fromEntries(
        all
            .filter((t) => !topics.includes(t as keyof CoachSeen))
            .map((t) => [t, { shown: 1, proofs: 9 }])
    );
};

describe('coach: missiles', () => {
    it('waits for something to shoot', () => {
        const s = quiet();
        const coach = createCoach({});
        expect(run(coach, s, 3)).toBeNull();
        addTarget(s);
        expect(run(coach, s, STEP)).toMatchObject({
            topic: 'lock',
            keys: ['mouse-left'],
            at: 'ship',
            gauge: 'missiles',
            done: false,
        });
    });

    it('says to let go once three are locked, and to lift the finger on touch', () => {
        const s = quiet();
        const e = addTarget(s);
        const coach = createCoach({});
        const before = run(coach, s, STEP);
        s.painted = [e.id, e.id, e.id];
        const after = run(coach, s, STEP);
        expect(before?.text).toMatch(/^Hold/);
        expect(after?.text).toMatch(/^Let go/);
        expect(after?.id).toBe(before?.id);
        expect(run(coach, s, STEP, TOUCH)?.text).toMatch(/^Lift your finger/);
        expect(run(coach, s, STEP, { ...TOUCH, autoLaunch: true })?.text).toMatch(/^Keep/);
    });

    it('is learned by two salvos of three, and ticks each one off', () => {
        const s = quiet();
        addTarget(s);
        const coach = createCoach(only('lock'));
        run(coach, s, 1);
        coach.event({ kind: 'salvo', count: 2 }, s);
        expect(run(coach, s, STEP)?.done).toBe(false);
        coach.event({ kind: 'salvo', count: 3 }, s);
        expect(run(coach, s, STEP)?.done).toBe(true);
        expect(run(coach, s, 1.2)).toBeNull();
        expect(coachLearned(coach.seen)).toBe(false);
        coach.event({ kind: 'salvo', count: 6 }, s);
        expect(coachLearned(coach.seen)).toBe(true);
        expect(run(coach, s, REPEAT_SECONDS + 5)).toBeNull();
    });
});

describe('coach: the roll', () => {
    it('speaks up for a shot about to hit, and slows time for a moment', () => {
        const s = quiet();
        const coach = createCoach(only('roll'));
        addShot(s, 1.5);
        addShot(s, 0.5, 6);
        expect(run(coach, s, 1)).toBeNull();
        addShot(s, 0.5, 1);
        expect(run(coach, s, STEP)).toMatchObject({ topic: 'roll', keys: ['mouse-right'] });
        expect(run(coach, s, STEP)?.slow).toBeGreaterThan(0);
        expect(run(coach, s, 1.4)).toMatchObject({ topic: 'roll', slow: null });
    });

    it('keeps quiet while the roll is not to be had or not needed', () => {
        const s = quiet();
        addShot(s, 0.5);
        const coach = createCoach(only('roll'));
        s.player.rollCooldown = 0.4;
        expect(run(coach, s, 1)).toBeNull();
        s.player.rollCooldown = 0;
        s.player.invulnerable = 0.4;
        expect(run(coach, s, 1)).toBeNull();
        s.player.invulnerable = 0;
        expect(run(coach, s, STEP)?.topic).toBe('roll');
    });

    it('is learned by a shot turned back in a roll, not by one Bastion turns back', () => {
        const s = quiet();
        const coach = createCoach({});
        coach.event(reflect, s);
        expect(coach.seen.roll).toBeUndefined();
        s.player.roll = 0.3;
        coach.event(reflect, s);
        expect(coach.seen.roll).toEqual({ shown: 0, proofs: 1 });
    });

    it('takes the place of a hint that can wait, which then comes back early', () => {
        const s = quiet();
        addTarget(s);
        const coach = createCoach(only('roll', 'lock'));
        expect(run(coach, s, 0.5)?.topic).toBe('lock');
        addShot(s, 0.5);
        expect(run(coach, s, STEP)?.topic).toBe('roll');
        s.enemyShots = [];
        expect(coach.seen.lock).toBeUndefined();
        expect(run(coach, s, 6)?.topic).toBe('lock');
    });

    it('is followed by the counter, once, after a plain reflect', () => {
        const s = quiet();
        const coach = createCoach(only('roll', 'counter'));
        expect(run(coach, s, 2)).toBeNull();
        s.player.roll = 0.3;
        coach.event(reflect, s);
        expect(run(coach, s, STEP)).toBeNull();
        s.player.roll = 0;
        expect(run(coach, s, STEP)?.topic).toBe('counter');
        expect(run(coach, s, REPEAT_SECONDS * 2)).toBeNull();
        coach.event({ kind: 'counter', x: 0, y: 0, count: 2 }, s);
        expect(coach.seen.counter?.proofs).toBe(1);
    });
});

describe('coach: the rest', () => {
    it('points at the ability gauge once the charge has sat ready', () => {
        const s = quiet();
        addTarget(s);
        const coach = createCoach(only('ability'));
        s.player.charge = 1;
        expect(run(coach, s, 0.5)).toBeNull();
        expect(run(coach, s, 1)).toMatchObject({
            topic: 'ability',
            at: 'gauge',
            gauge: 'ability',
            keys: ['E'],
            text: 'Unleash Stasis Field',
        });
        expect(run(coach, s, STEP, TOUCH)).toMatchObject({
            keys: [],
            text: 'Tap to unleash Stasis Field',
        });
        coach.event({ kind: 'ability', ability: 'stasis' }, s);
        expect(run(coach, s, STEP)?.done).toBe(true);
    });

    it('asks to leave a marked circle, and counts only a circle it warned of', () => {
        const s = quiet();
        const coach = createCoach(only('beam'));
        s.player.x = -9;
        addCircle(s);
        s.player.x = 0;
        addCircle(s);
        const [elsewhere, here] = s.beams;
        expect(run(coach, s, STEP)).toMatchObject({ topic: 'beam', text: 'Leave the circle' });
        // One the ship was never in burns out first, and proves nothing.
        s.beams = [here];
        coach.event({ kind: 'beam-over', hit: false }, s);
        expect(elsewhere.id).not.toBe(here.id);
        expect(coach.seen.beam).toBeUndefined();
        s.player.x = 6;
        s.beams = [];
        coach.event({ kind: 'beam-over', hit: false }, s);
        expect(coach.seen.beam?.proofs).toBe(1);
    });

    it('does not take a circle that burnt the ship for one it left', () => {
        const s = quiet();
        const coach = createCoach(only('beam'));
        addCircle(s);
        run(coach, s, STEP);
        s.beams = [];
        coach.event({ kind: 'beam-over', hit: true }, s);
        coach.event({ kind: 'beam-over', hit: false }, s);
        expect(coach.seen.beam).toBeUndefined();
    });

    it('takes a ring for luck and two for the lesson', () => {
        const s = quiet();
        s.rings.push({ id: 1, x: 4, y: 2, z: -100, r: 2.9, result: 0, place: 1, of: 5 });
        const coach = createCoach(only('ring'));
        expect(run(coach, s, 1)).toBeNull();
        s.time = 25;
        expect(run(coach, s, STEP)?.topic).toBe('ring');
        coach.event({ kind: 'ring', chain: 1 }, s);
        expect(coach.seen.ring).toBeUndefined();
        coach.event({ kind: 'ring', chain: 2 }, s);
        expect(coach.seen.ring?.proofs).toBe(1);
    });

    it('explains the fork from up close until it is behind the ship', () => {
        const s = quiet();
        s.fork = {
            z: FORK_NEAR - 50,
            x: 6,
            y: 0,
            r: 4,
            contract: 'storm',
            side: 1,
            resolved: false,
        };
        const coach = createCoach(only('fork'));
        expect(run(coach, s, 1)).toBeNull();
        s.fork.z = -160;
        expect(run(coach, s, 3)?.topic).toBe('fork');
        s.fork.resolved = true;
        expect(run(coach, s, 0.1)).toBeNull();
        coach.event({ kind: 'fork-taken', contract: null }, s);
        expect(coach.seen.fork?.proofs).toBe(0);
        coach.event({ kind: 'fork-taken', contract: 'storm' }, s);
        expect(coach.seen.fork?.proofs).toBe(1);
    });

    it('explains a shielded boss, on its bar', () => {
        const s = quiet();
        spawnBoss(s);
        s.stage = 'boss';
        if (s.boss) s.boss.age = 2;
        const coach = createCoach(only('boss-parts'));
        expect(run(coach, s, STEP)).toMatchObject({ topic: 'boss-parts', gauge: 'boss' });
        coach.event({ kind: 'boss-part', pattern: 'spiral', left: 3 }, s);
        expect(run(coach, s, 1)).toBeNull();
    });

    it.each(['warning', 'cleared', 'dead'] as const)('is silent in stage %s', (stage) => {
        const s = quiet();
        addTarget(s);
        addShot(s, 0.4);
        const coach = createCoach({});
        expect(run(coach, s, STEP)).not.toBeNull();
        s.stage = stage;
        expect(run(coach, s, 3)).toBeNull();
    });
});

describe('coach: pacing', () => {
    it('comes back after a pause, three times in all, over several runs', () => {
        const s = quiet();
        addTarget(s);
        let seen: CoachSeen = only('lock');
        for (let i = 0; i < MAX_SHOWS; i++) {
            const coach = createCoach(seen);
            expect(run(coach, s, 1)?.topic).toBe('lock');
            expect(run(coach, s, REPEAT_SECONDS - 1)).toBeNull();
            seen = coach.seen;
        }
        expect(seen.lock).toEqual({ shown: MAX_SHOWS, proofs: 0 });
        expect(run(createCoach(seen), s, REPEAT_SECONDS * 2)).toBeNull();
    });

    it('comes back within one run too', () => {
        const s = quiet();
        addTarget(s);
        const coach = createCoach(only('lock'));
        const first = run(coach, s, 1);
        run(coach, s, 8.5 + REPEAT_SECONDS);
        const second = run(coach, s, 1);
        expect(second?.topic).toBe('lock');
        expect(second?.id).not.toBe(first?.id);
    });

    it('returns the same object, and the same record, while nothing changes', () => {
        const s = quiet();
        addTarget(s);
        const coach = createCoach(only('lock'));
        const prompt = run(coach, s, 0.2);
        const { seen } = coach;
        expect(run(coach, s, 0.2)).toBe(prompt);
        expect(coach.seen).toBe(seen);
        run(coach, s, 2);
        expect(coach.seen).not.toBe(seen);
    });

    it('names both the button and the key when the device is unknown', () => {
        const s = quiet();
        addTarget(s);
        const keys = (input: CoachInput) => run(createCoach({}), s, STEP, input)?.keys;
        expect(keys({ touch: false })).toEqual(['mouse-left', 'Space']);
        expect(keys({ touch: false, device: 'keyboard' })).toEqual(['Space']);
        expect(keys({ touch: false, device: 'gamepad' })).toEqual(['A']);
        expect(keys(TOUCH)).toEqual([]);
    });
});

describe('parseCoachSeen', () => {
    it('reads back what was stored', () => {
        const seen: CoachSeen = { lock: { shown: 2, proofs: 1 }, roll: { shown: 0, proofs: 3 } };
        expect(parseCoachSeen(JSON.parse(JSON.stringify(seen)))).toEqual(seen);
    });

    it.each([undefined, null, 'x', 4, [], { lock: 3, cheat: { shown: 1, proofs: 1 } }])(
        'reads %j as nothing learned',
        (value) => expect(parseCoachSeen(value)).toEqual({})
    );

    it('repairs broken counts', () => {
        expect(parseCoachSeen({ lock: { shown: -2, proofs: 'many' } })).toEqual({
            lock: { shown: 0, proofs: 0 },
        });
    });
});

describe('coachLearned', () => {
    it('asks for missiles, the roll and the ability only', () => {
        expect(coachLearned({})).toBe(false);
        const basics = {
            lock: { shown: 0, proofs: 2 },
            roll: { shown: 0, proofs: 1 },
            ability: { shown: 0, proofs: 1 },
        };
        expect(coachLearned(basics)).toBe(true);
        expect(coachLearned({ ...basics, ability: { shown: 3, proofs: 0 } })).toBe(false);
    });
});
