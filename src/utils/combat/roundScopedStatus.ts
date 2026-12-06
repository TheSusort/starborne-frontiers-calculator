import { EXPOSED } from './exposedStatus';

/** Colosso's encounter debuff: "making them vulnerable to attacks by enemy forces at the end of
 *  the round. The mark is removed at the end of the round and is otherwise unremovable." */
export const KILL_COMMAND = 'Kill Command';

/**
 * Statuses whose own definition ends them at the end of the round. They land as a timed entry
 * that no Post-Turn countdown touches (`statusEngine.decrementEnemy`); the engine's round-tail
 * loop over this set (engine.ts, just after `drainEndOfRound`) removes them after the round's
 * end-of-round effects have resolved. A cast's durationless grant of one of these parses as a
 * 1-turn timed status, because a durationless cast grant otherwise parses 'recurring' and registers as an aura.
 */
export const ROUND_SCOPED_STATUSES: ReadonlySet<string> = new Set([EXPOSED, KILL_COMMAND]);
