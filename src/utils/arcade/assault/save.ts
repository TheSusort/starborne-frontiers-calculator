import { z } from 'zod';
import { CLEARED_SECONDS, COMBO_PER_STEP, MULTIPLIER_MAX } from './constants';
import { beginSector, createAssault } from './sim';
import type { AssaultState } from './types';
import { installUpgrade } from './upgrades';

/** Raised whenever an older save would no longer mean the same run. */
const SAVE_VERSION = 1;

const count = z.number().int().min(0).max(1e9);
const uint32 = z.number().int().min(0).max(0xffffffff);
const amount = z.number().min(0).max(1e9);

/** What of a run outlives its sectors. Everything else is rebuilt: the loadout and the ship's
 *  maximums from the upgrades, the field from scratch. */
const savedRun = z.strictObject({
    version: z.literal(SAVE_VERSION),
    seed: uint32,
    rngState: uint32,
    draftRng: uint32,
    ability: z.enum(['lance', 'bastion', 'stasis', 'swarm']),
    wingmen: z.number().int().min(0).max(2),
    /** Whether `sector` is behind the ship: then its draft comes next. */
    cleared: z.boolean(),
    sector: z.number().int().min(0).max(9999),
    contract: z.enum(['swarm', 'storm', 'elite', 'bare']).nullable(),
    formation: z
        .enum([
            'snake',
            'helix',
            'vee',
            'pincer',
            'escort',
            'seekers',
            'convoy',
            'rockfall',
            'windmill',
            'maelstrom',
            'lancers',
        ])
        .nullable(),
    upgrades: z.array(z.string().max(32)).max(10_000),
    lastStands: count,
    hull: amount,
    shield: amount,
    charge: z.number().min(0).max(1),
    time: amount,
    distance: z.number().min(0).max(1e12),
    score: z.number().min(0).max(1e12),
    kills: count,
    grazes: count,
    combo: z
        .number()
        .int()
        .min(0)
        .max(COMBO_PER_STEP * MULTIPLIER_MAX - 1),
    bestMultiplier: z.number().int().min(1).max(MULTIPLIER_MAX),
    bossesDown: count,
    nextId: count,
    stats: z.strictObject({
        salvos: count,
        bestSalvo: count,
        rolls: count,
        reflects: count,
        counters: count,
        abilities: count,
        readySeconds: amount,
        readySince: amount,
        contracts: count,
        lastHit: z.enum(['shot', 'beam', 'lightning', 'rock', 'spar', 'ram']).nullable(),
    }),
});
type SavedRun = z.infer<typeof savedRun>;

/** The run as text. One saved at a draft comes back at that draft; one saved within a sector comes
 *  back at the sector's start. */
export function saveRun(s: AssaultState): string {
    const saved: SavedRun = {
        version: SAVE_VERSION,
        seed: s.seed,
        rngState: s.rngState,
        draftRng: s.draftRng,
        ability: s.ability,
        wingmen: s.wingmen.length,
        cleared: s.stage === 'cleared',
        sector: s.sector,
        contract: s.contract,
        formation: s.formation,
        upgrades: [...s.upgrades],
        lastStands: s.loadout.lastStands,
        hull: s.player.hull,
        shield: s.player.shield,
        charge: s.player.charge,
        time: s.time,
        distance: s.distance,
        score: s.score,
        kills: s.kills,
        grazes: s.grazes,
        combo: s.combo,
        bestMultiplier: s.bestMultiplier,
        bossesDown: s.bossesDown,
        nextId: s.nextId,
        stats: { ...s.stats },
    };
    return JSON.stringify(saved);
}

function parse(text: unknown): SavedRun | null {
    if (typeof text !== 'string') return null;
    try {
        const result = savedRun.safeParse(JSON.parse(text));
        return result.success ? result.data : null;
    } catch {
        return null;
    }
}

/** The run `saveRun` wrote, or null for anything else: a run no ship could have flown is refused,
 *  never mended. */
export function restoreRun(text: unknown): AssaultState | null {
    const saved = parse(text);
    if (!saved) return null;
    const { seed, ability, wingmen } = saved;
    const s = createAssault({ seed, ability, wingmen });
    s.sector = saved.sector;
    if (!saved.upgrades.every((id) => installUpgrade(s, id))) return null;
    // One upgrade a draft, one draft a sector.
    if (saved.upgrades.length > saved.sector) return null;
    const { player: p } = s;
    if (!(saved.hull > 0) || saved.hull > p.maxHull || saved.shield > p.maxShield) return null;
    if (saved.lastStands > s.loadout.lastStands) return null;

    const { rngState, draftRng, formation, time, distance, score, kills, grazes } = saved;
    Object.assign(s, { rngState, draftRng, formation, time, distance, score, kills, grazes });
    s.combo = saved.combo;
    s.multiplier = 1 + Math.floor(saved.combo / COMBO_PER_STEP);
    if (saved.bestMultiplier < s.multiplier) return null;
    s.bestMultiplier = saved.bestMultiplier;
    s.bossesDown = saved.bossesDown;
    s.nextId = Math.max(1, saved.nextId);
    s.stats = { ...saved.stats };
    s.loadout.lastStands = saved.lastStands;
    p.hull = saved.hull;
    p.shield = saved.shield;
    p.charge = saved.charge;
    if (!saved.cleared) {
        beginSector(s);
        return s;
    }
    s.stage = 'cleared';
    s.stageAge = CLEARED_SECONDS;
    s.contract = saved.contract;
    return s;
}
