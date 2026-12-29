import { ABILITIES } from '../../../../utils/arcade/assault/abilities';
import { targetable, untouchable } from '../../../../utils/arcade/assault/targeting';
import type { AssaultEvent, AssaultState, Beam } from '../../../../utils/arcade/assault/types';

export type CoachTopic =
    'roll' | 'beam' | 'fork' | 'boss-parts' | 'ability' | 'lock' | 'ring' | 'counter';

export interface CoachNote {
    /** Times it has been on screen long enough to read. */
    shown: number;
    /** Times the player has done what it asks. */
    proofs: number;
}

/** What the player has been taught, as plain JSON. */
export type CoachSeen = Partial<Record<CoachTopic, CoachNote>>;

export type CoachDevice = 'mouse' | 'touch' | 'keyboard' | 'gamepad';
export type CoachGauge = 'missiles' | 'roll' | 'ability' | 'boss';

export interface CoachInput {
    touch: boolean;
    /** The device last used. Without it a prompt names both the mouse button and the key. */
    device?: CoachDevice;
    /** Missiles leave by themselves, so nobody is told to let go. */
    autoLaunch?: boolean;
}

/** One hint on screen. The object is replaced only when something about it changes. */
export interface CoachPrompt {
    /** New for every showing. */
    id: number;
    topic: CoachTopic;
    /** What to press, as `KeyCap` names it. */
    keys: readonly string[];
    text: string;
    /** Where it hangs: by the ship (`Coach`) or on its gauge (`AssaultHud`). */
    at: 'ship' | 'gauge';
    /** The gauge it is about, which lights up. */
    gauge: CoachGauge | null;
    /** The player has just done it; the hint ticks off and goes. */
    done: boolean;
    /** While set, the game runs hostile and own time at this scale, to leave room to react. */
    slow: number | null;
}

export interface Coach {
    /** `dt` is in real seconds, whatever the run's own time does. */
    update(state: AssaultState, dt: number, input: CoachInput): CoachPrompt | null;
    /** Every event of the run, with the state after it. */
    event(e: AssaultEvent, state: AssaultState): void;
    /** A new object whenever it changes, so the owner stores it when the reference does. */
    readonly seen: CoachSeen;
}

/** Real seconds before a hint comes back, and before another one follows it. */
export const REPEAT_SECONDS = 20;
const GAP_SECONDS = 1.2;
/** A hint cut short before it could be read comes back sooner, and does not count as shown. */
const CUT_SHORT_SECONDS = 5;
/** How often a hint is shown to somebody who never does it. */
export const MAX_SHOWS = 3;
/** How long a hint stays up, ticked off, once the player has done it. */
const DONE_SECONDS = 0.8;

const LOCKS_TO_LAUNCH = 3;
const ROLL_SLOW = 0.25;
const ROLL_SLOW_SECONDS = 1.3;

/** A fork is explained, and its gates labelled, from this depth on: far enough to choose, and near
 *  enough that the sector's title has had the screen to itself. */
export const FORK_NEAR = -215;

/** Keys by device. `any` serves a desktop whose device is unknown. */
type Keys = Record<CoachDevice | 'any', readonly string[]>;
const NO_KEYS: Keys = { mouse: [], touch: [], keyboard: [], gamepad: [], any: [] };
const PAINT_KEYS: Keys = {
    mouse: ['mouse-left'],
    touch: [],
    keyboard: ['Space'],
    gamepad: ['A'],
    any: ['mouse-left', 'Space'],
};
const ROLL_KEYS: Keys = {
    mouse: ['mouse-right'],
    touch: [],
    keyboard: ['Q'],
    gamepad: ['B'],
    any: ['mouse-right', 'Q'],
};
const ABILITY_KEYS: Keys = {
    mouse: ['E'],
    touch: [],
    keyboard: ['E'],
    gamepad: ['X'],
    any: ['E'],
};

interface Memory {
    /** Real seconds the ability has been ready. */
    ready: number;
    /** A roll has turned a shot back since the counter was last explained. */
    reflected: boolean;
    /** Ids of the beams whose marked circle the ship stood in while the hint about it was up. */
    circles: Set<number>;
}

interface Lesson {
    topic: CoachTopic;
    /** Proofs that end it for good. */
    proofs: number;
    /** Takes the place of a hint that can wait. */
    urgent?: boolean;
    at: 'ship' | 'gauge';
    gauge: CoachGauge | null;
    /** Seconds on screen: at least, so it can be read, and at most. */
    least: number;
    most: number;
    /** Whether now is the moment for it. */
    wanted(s: AssaultState, m: Memory): boolean;
    /** Whether it stays once it has been read; as `wanted` when left out. */
    holds?(s: AssaultState, m: Memory): boolean;
    keys: Keys;
    words(s: AssaultState, touch: boolean, launch: boolean): string;
}

const fighting = (s: AssaultState) => s.stage === 'waves' || s.stage === 'boss';

/** A shot that will pass within `reach` of the ship in less than `seconds`. */
function threatened(s: AssaultState, seconds: number, reach: number): boolean {
    const p = s.player;
    for (const b of s.enemyShots) {
        if (b.vz <= 0 || b.z > -1) continue;
        const t = -b.z / b.vz;
        if (t < seconds && Math.hypot(b.x + b.vx * t - p.x, b.y + b.vy * t - p.y) < reach) {
            return true;
        }
    }
    return false;
}

function hasTarget(s: AssaultState): boolean {
    for (const e of s.enemies) if (targetable(s, e)) return true;
    return false;
}

/** Whether the ship stands in the marked circle of a beam that has yet to burn. */
const marks = ({ player: p }: AssaultState, b: Beam) =>
    b.age < b.warn && Math.hypot(b.x - p.x, b.y - p.y) < b.r + 1.2;

function inMarkedCircle(s: AssaultState): boolean {
    for (const b of s.beams) if (marks(s, b)) return true;
    return false;
}

/** Strikes the beams that have gone out from the circles stood in; whether there was one. */
function settleCircles(s: AssaultState, circles: Set<number>): boolean {
    let settled = false;
    for (const id of circles) {
        if (s.beams.some((b) => b.id === id)) continue;
        circles.delete(id);
        settled = true;
    }
    return settled;
}

function ringAhead(s: AssaultState, from: number): boolean {
    for (const r of s.rings) if (r.result === 0 && r.z < -4 && r.z > from) return true;
    return false;
}

/** In order of precedence. */
const LESSONS: readonly Lesson[] = [
    {
        topic: 'roll',
        proofs: 1,
        urgent: true,
        at: 'ship',
        gauge: 'roll',
        least: 1.6,
        most: 3,
        wanted: (s) =>
            fighting(s) && s.player.rollCooldown <= 0 && !untouchable(s) && threatened(s, 0.6, 3),
        keys: ROLL_KEYS,
        words: (_, touch) =>
            touch ? 'Tap Roll: it throws shots back' : 'Roll: it throws shots back',
    },
    {
        topic: 'beam',
        proofs: 2,
        urgent: true,
        at: 'ship',
        gauge: null,
        least: 1.1,
        most: 2.5,
        wanted: (s) => fighting(s) && inMarkedCircle(s),
        keys: NO_KEYS,
        words: () => 'Leave the circle',
    },
    {
        topic: 'fork',
        proofs: 1,
        at: 'ship',
        gauge: null,
        least: 1.8,
        most: 9,
        wanted: (s) => s.stage === 'waves' && !!s.fork && !s.fork.resolved && s.fork.z > FORK_NEAR,
        keys: NO_KEYS,
        words: () => 'Fly through a gate: amber pays more, and costs more',
    },
    {
        topic: 'boss-parts',
        proofs: 1,
        at: 'gauge',
        gauge: 'boss',
        least: 2.2,
        most: 7,
        wanted: (s) => s.stage === 'boss' && !!s.boss && !s.boss.exposed && s.boss.age > 1,
        keys: NO_KEYS,
        words: () => 'Destroy its weapons: each one takes an attack away',
    },
    {
        topic: 'ability',
        proofs: 1,
        at: 'gauge',
        gauge: 'ability',
        least: 1.5,
        most: 9,
        wanted: (s, m) => m.ready > 1 && hasTarget(s),
        holds: (_, m) => m.ready > 0,
        keys: ABILITY_KEYS,
        words: (s, touch) => `${touch ? 'Tap to unleash' : 'Unleash'} ${ABILITIES[s.ability].name}`,
    },
    {
        topic: 'lock',
        proofs: 2,
        at: 'ship',
        gauge: 'missiles',
        least: 1.6,
        most: 9,
        wanted: (s) => fighting(s) && s.time > 2.5 && (s.painted.length > 0 || hasTarget(s)),
        keys: PAINT_KEYS,
        words: (_, touch, launch) =>
            launch
                ? touch
                    ? 'Lift your finger to launch the missiles'
                    : 'Let go to launch the missiles'
                : touch
                  ? 'Keep your finger down and sweep over enemies'
                  : 'Hold, and sweep over enemies to lock missiles',
    },
    {
        topic: 'ring',
        proofs: 1,
        at: 'ship',
        gauge: null,
        least: 1.5,
        most: 5,
        // The first seconds of a run belong to the missiles and the roll.
        wanted: (s) =>
            s.time > 18 && s.stage === 'waves' && ringAhead(s, -150) && !threatened(s, 1, 4),
        holds: (s) => ringAhead(s, -400),
        keys: NO_KEYS,
        words: () => 'Fly through the rings',
    },
    {
        topic: 'counter',
        proofs: 1,
        at: 'ship',
        gauge: 'roll',
        least: 2.4,
        most: 4.5,
        wanted: (s, m) =>
            m.reflected && fighting(s) && s.player.roll <= 0 && !threatened(s, 0.6, 3),
        holds: () => true,
        keys: NO_KEYS,
        words: () => 'Roll at the last instant to counter',
    },
];

const TOPICS = LESSONS.map((l) => l.topic);
const EMPTY: CoachNote = { shown: 0, proofs: 0 };

const noteOf = (seen: CoachSeen, topic: CoachTopic): CoachNote => seen[topic] ?? EMPTY;
const learned = (seen: CoachSeen, l: Lesson) => noteOf(seen, l.topic).proofs >= l.proofs;
const BASICS: readonly CoachTopic[] = ['lock', 'roll', 'ability'];

/** Whether the player has used missiles, the roll and the ability. */
export const coachLearned = (seen: CoachSeen): boolean =>
    LESSONS.every((l) => !BASICS.includes(l.topic) || learned(seen, l));

const count = (value: unknown): number =>
    typeof value === 'number' && value > 0 ? Math.min(99, Math.floor(value)) : 0;

/** A record from storage; whatever is not one reads as nothing learned. */
export function parseCoachSeen(value: unknown): CoachSeen {
    if (typeof value !== 'object' || value === null) return {};
    const out: CoachSeen = {};
    for (const topic of TOPICS) {
        const note = (value as Record<string, unknown>)[topic];
        if (typeof note !== 'object' || note === null) continue;
        const { shown, proofs } = note as Record<string, unknown>;
        out[topic] = { shown: count(shown), proofs: count(proofs) };
    }
    return out;
}

/** The topic an event proves, or null. */
function provenBy(e: AssaultEvent, s: AssaultState, m: Memory): CoachTopic | null {
    switch (e.kind) {
        case 'salvo':
            return e.count >= LOCKS_TO_LAUNCH ? 'lock' : null;
        case 'reflect':
            // Bastion turns shots back without a roll.
            return s.player.roll > 0 ? 'roll' : null;
        case 'counter':
            return 'counter';
        case 'ability':
            return 'ability';
        case 'beam-over':
            // The event does not say which beam: only one the ship had to leave proves anything.
            return settleCircles(s, m.circles) && !e.hit ? 'beam' : null;
        case 'ring':
            // One ring may be luck.
            return e.chain >= 2 ? 'ring' : null;
        case 'fork-taken':
            return e.contract ? 'fork' : null;
        case 'boss-part':
            return 'boss-parts';
        default:
            return null;
    }
}

/**
 * Teaches one thing at a time, at the moment it is of use. A hint goes as soon as the player does
 * what it says; otherwise it returns after REPEAT_SECONDS, MAX_SHOWS times over all runs.
 */
export function createCoach(initial: CoachSeen): Coach {
    let seen = initial;
    const memory: Memory = { ready: 0, reflected: false, circles: new Set() };
    /** Real seconds until a topic may be shown again. */
    const wait = new Map<CoachTopic, number>();
    let gap = 0;
    let nextId = 1;
    let current: { lesson: Lesson; id: number; age: number; read: boolean; done: number } | null =
        null;
    let prompt: CoachPrompt | null = null;

    const note = (topic: CoachTopic, change: Partial<CoachNote>) => {
        seen = { ...seen, [topic]: { ...noteOf(seen, topic), ...change } };
    };

    const close = () => {
        if (!current) return;
        const { lesson, read, done } = current;
        wait.set(lesson.topic, read || done > 0 ? REPEAT_SECONDS : CUT_SHORT_SECONDS);
        gap = GAP_SECONDS;
        current = null;
    };

    const open = (lesson: Lesson) => {
        current = { lesson, id: nextId++, age: 0, read: false, done: 0 };
        if (lesson.topic === 'counter') memory.reflected = false;
    };

    const next = (s: AssaultState): Lesson | undefined =>
        LESSONS.find(
            (l) =>
                !learned(seen, l) &&
                noteOf(seen, l.topic).shown < MAX_SHOWS &&
                (wait.get(l.topic) ?? 0) <= 0 &&
                (l.urgent ? !current?.lesson.urgent : !current && gap <= 0) &&
                l.wanted(s, memory)
        );

    /** Whether the hint on screen has had its time. */
    const over = (s: AssaultState): boolean => {
        if (!current) return false;
        const { lesson, age, done } = current;
        if (done > 0) return age - done > DONE_SECONDS;
        if (!fighting(s) || age > lesson.most) return true;
        return age > lesson.least && !(lesson.holds ?? lesson.wanted)(s, memory);
    };

    const describe = (s: AssaultState, input: CoachInput): CoachPrompt | null => {
        if (!current) return null;
        const { lesson, id, age, done } = current;
        const device = input.device ?? (input.touch ? 'touch' : 'any');
        const touch = device === 'touch';
        const launch =
            lesson.topic === 'lock' && !input.autoLaunch && s.painted.length >= LOCKS_TO_LAUNCH;
        const text = lesson.words(s, touch, launch);
        const keys = lesson.keys[device];
        const slow =
            lesson.topic === 'roll' && done === 0 && age < ROLL_SLOW_SECONDS ? ROLL_SLOW : null;
        if (
            prompt?.id === id &&
            prompt.text === text &&
            prompt.keys === keys &&
            prompt.done === done > 0 &&
            prompt.slow === slow
        ) {
            return prompt;
        }
        const { topic, at, gauge } = lesson;
        return { id, topic, keys, text, at, gauge, done: done > 0, slow };
    };

    return {
        get seen() {
            return seen;
        },
        event(e, s) {
            const topic = provenBy(e, s, memory);
            if (e.kind === 'reflect' && s.player.roll > 0) memory.reflected = true;
            if (!topic) return;
            const lesson = LESSONS.find((l) => l.topic === topic);
            if (lesson && !learned(seen, lesson)) {
                note(topic, { proofs: noteOf(seen, topic).proofs + 1 });
            }
            // A ticked-off hint keeps the age it was ticked off at.
            if (current?.lesson.topic === topic && current.done === 0) {
                current.done = Math.max(current.age, 0.001);
            }
        },
        update(s, dt, input) {
            for (const [topic, left] of wait) wait.set(topic, left - dt);
            gap -= dt;
            const p = s.player;
            memory.ready =
                p.charge >= 1 && p.abilityTime <= 0 && fighting(s) ? memory.ready + dt : 0;
            if (current) {
                current.age += dt;
                if (!current.read && current.done === 0 && current.age >= current.lesson.least) {
                    current.read = true;
                    const { topic } = current.lesson;
                    note(topic, { shown: noteOf(seen, topic).shown + 1 });
                }
                if (over(s)) close();
            }
            const lesson = next(s);
            if (lesson) {
                close();
                open(lesson);
            }
            if (current?.lesson.topic === 'beam') {
                for (const b of s.beams) if (marks(s, b)) memory.circles.add(b.id);
            }
            prompt = describe(s, input);
            return prompt;
        },
    };
}
