import { ABILITIES } from '../../../../utils/arcade/assault/abilities';
import type {
    AbilityKind,
    AssaultResult,
    HitCause,
    RunStats,
} from '../../../../utils/arcade/assault/types';

export interface InsightContext {
    /** The ability flown; without it the line says "Your ability". */
    ability?: AbilityKind | null;
    /** The player ended the run from the pause screen, so nothing shot the ship down. */
    retired?: boolean;
}

/** What ended the run. */
const ENDINGS: Record<HitCause, string> = {
    shot: 'Enemy fire ended the run.',
    beam: 'A beam circle ended the run.',
    lightning: 'Lightning ended the run.',
    rock: 'An asteroid ended the run.',
    spar: 'A drifting spar ended the run.',
    ram: 'A collision ended the run.',
};

/** What to do about it, when the run holds no better lesson. */
const REMEDIES: Record<HitCause, string> = {
    shot: 'A roll at the last instant throws shots back at whoever fired them.',
    beam: 'A circle marks the spot a second before the beam burns there.',
    lightning: 'It strikes where the circle glows, a second later. Keep moving.',
    rock: 'Your cannons break asteroids before they reach you.',
    spar: 'Spars cannot be shot. Change height as soon as you see one.',
    ram: 'A ship in the middle of a roll wins every collision.',
};

/** Seconds the ability has to sit ready before it is worth a remark. */
const IDLE_SECONDS = 8;

function duration(seconds: number): string {
    const s = Math.round(seconds);
    if (s < 100) return `${s} seconds`;
    return `${Math.round(s / 60)} minutes`;
}

/** The most useful thing the numbers say, or null. */
function lesson(result: AssaultResult, stats: RunStats, ability: string): string | null {
    const { seconds, sector } = result;
    if (stats.readySince >= IDLE_SECONDS) {
        return `${ability} had been ready for ${duration(stats.readySince)}.`;
    }
    if (seconds >= 40 && stats.salvos === 0) {
        return 'You never fired a missile: hold to lock on, let go to launch.';
    }
    if (seconds >= 40 && stats.rolls === 0) {
        return 'You never rolled: a roll turns enemy fire back at them.';
    }
    if (seconds >= 60 && stats.abilities === 0 && stats.readySeconds >= IDLE_SECONDS) {
        return `${ability} was ready for ${duration(stats.readySeconds)} in all, and never used.`;
    }
    if (stats.rolls >= 12 && stats.reflects < stats.rolls * 0.3) {
        const back = stats.reflects === 1 ? '1 shot' : `${stats.reflects} shots`;
        return `Only ${back} came back from ${stats.rolls} rolls. Wait until the fire is close.`;
    }
    if (stats.reflects >= 8 && stats.counters === 0) {
        return `You turned back ${stats.reflects} shots. Roll at the last instant and it becomes a counter.`;
    }
    if (stats.salvos >= 6 && stats.bestSalvo > 0 && stats.bestSalvo < 4) {
        return `Your best salvo took ${stats.bestSalvo}. Lock more before you let go: every extra kill pays more.`;
    }
    if (seconds > 0 && stats.readySeconds > seconds * 0.35) {
        return `${ability} sat ready for ${duration(stats.readySeconds)} in all. It charges again as soon as you use it.`;
    }
    if (sector >= 3 && stats.contracts === 0) {
        return 'You flew every sector without a contract. An amber gate pays half as much again.';
    }
    if (stats.counters >= 5) {
        return `You countered ${stats.counters} times. Few pilots time a roll that well.`;
    }
    if (stats.bestSalvo >= 6)
        return `Your best salvo took ${stats.bestSalvo}. That is fine shooting.`;
    return null;
}

/** One specific, useful, kind remark about a finished run for the debrief. */
export function runInsight(
    result: AssaultResult,
    { ability, retired = false }: InsightContext = {}
): string | null {
    const { stats } = result;
    const name = ability ? `Your ${ABILITIES[ability].name}` : 'Your ability';
    const learned = lesson(result, stats, name);
    const cause = retired ? null : stats.lastHit;
    if (!cause) return learned;
    return `${ENDINGS[cause]} ${learned ?? REMEDIES[cause]}`;
}
