import type { SupabaseClient } from '@supabase/supabase-js';
import { getBaseRole } from '../constants/engineeringStats';
import type { GearSlotName, ImplantSlotName } from '../constants/gearTypes';
import { isShipTypeName, type ShipTypeName } from '../constants/shipTypes';
import type { GearPiece } from '../types/gear';
import type { Ship } from '../types/ship';
import type {
    EngineeringStat,
    EngineeringStats,
    FlexibleStats,
    Stat,
    StatName,
    StatType,
} from '../types/stats';
import { decodeGearStats } from '../utils/gear/statsCodec';
import { normaliseGearFields } from '../utils/gear/normaliseGearFields';
import { normaliseShipIdentity } from '../utils/ship/normaliseShipFields';

/**
 * The signed-in fleet read path: one profile's fleet data as the domain objects the app works
 * with. Every function takes the Supabase client it reads through, so the website passes its
 * global client and the MCP function passes a per-request client built from the caller's OAuth
 * token.
 *
 * Nothing here may import `src/config/supabase.ts` or anything else that reads `import.meta.env`:
 * this module runs inside a Netlify Function. `src/mcp/__tests__/nodeLoad.test.ts` is the
 * tripwire.
 */

interface RawShipStat {
    name: StatName;
    value: number;
    type: StatType;
    id: string;
}

interface RawShipEquipment {
    slot: GearSlotName;
    gear_id: string;
}

interface RawShipRefit {
    id: string;
    ship_refit_stats: RawShipStat[];
}

interface RawShipImplant {
    id: string;
    slot: ImplantSlotName;
    description?: string;
}

interface RawShipBaseStats {
    hp: number;
    attack: number;
    defence: number;
    hacking: number;
    security: number;
    crit: number;
    crit_damage: number;
    speed: number;
    heal_modifier: number;
    hp_regen: number;
    shield: number;
    defense_penetration: number;
}

interface RawShipData {
    id: string;
    name: string;
    // Raw Supabase columns, typed as what the database actually holds and narrowed by
    // `transformShipData` via the shared `normaliseShipIdentity`. `faction` stays `string` — the
    // honest type of `Ship.faction` — and is narrowed through `asFactionName` / `getFaction` at
    // read time rather than here, so an unrecognised faction is never dropped.
    rarity: string;
    faction: string;
    type: string;
    affinity: string | null;
    copies: number;
    rank: number;
    level: number;
    ship_base_stats: RawShipBaseStats;
    ship_equipment: RawShipEquipment[];
    equipment_locked: boolean;
    starred: boolean;
    ship_refits: RawShipRefit[];
    ship_implants: RawShipImplant[];
    ship_templates: {
        image_key: string;
        active_skill_text: string | null;
        charge_skill_text: string | null;
        charge_skill_charge: number | null;
        first_passive_skill_text: string | null;
        second_passive_skill_text: string | null;
        third_passive_skill_text: string | null;
        active_target: string | null;
        active_pattern: string | null;
        charged_target: string | null;
        charged_pattern: string | null;
    };
}

/** The nested select `fetchShips` reads: the ship row, its child tables, and the template's
 *  skill columns (inner join, so a ship whose template row is missing is not returned). */
const SHIPS_SELECT = `
    *,
    ship_base_stats (*),
    ship_equipment (*),
    ship_refits (
        *,
        ship_refit_stats (*)
    ),
    ship_implants (*),
    ship_templates!inner (
        image_key,
        active_skill_text,
        charge_skill_text,
        charge_skill_charge,
        first_passive_skill_text,
        second_passive_skill_text,
        third_passive_skill_text,
        active_target,
        active_pattern,
        charged_target,
        charged_pattern
    )
`;

// Type guard for valid ship data
const isValidShip = (ship: unknown): ship is Ship => {
    if (!ship || typeof ship !== 'object') {
        console.error('Invalid ship: Not an object or is null/undefined');
        return false;
    }

    const shipData = ship as Partial<Ship>;

    // Check required string properties
    const requiredStringProps = ['id', 'name', 'type', 'faction', 'rarity'] as const;
    const missingStringProps = requiredStringProps.filter(
        (prop) => typeof shipData[prop] !== 'string'
    );
    if (missingStringProps.length > 0) {
        console.error('Invalid ship: Missing or invalid string properties:', missingStringProps);
        return false;
    }

    // Check equipment object
    if (!shipData.equipment || typeof shipData.equipment !== 'object') {
        console.error('Invalid ship: Missing or invalid equipment object');
        return false;
    }

    // Check baseStats object
    const requiredBaseStats = [
        'hp',
        'attack',
        'defence',
        'speed',
        'hacking',
        'security',
        'crit',
        'critDamage',
        'healModifier',
    ] as const;
    if (!shipData.baseStats || typeof shipData.baseStats !== 'object') {
        console.error('Invalid ship: Missing or invalid baseStats object');
        return false;
    }

    const missingBaseStats = requiredBaseStats.filter(
        (stat) => typeof shipData.baseStats?.[stat] !== 'number'
    );
    if (missingBaseStats.length > 0) {
        console.error('Invalid ship: Missing or invalid base stats:', missingBaseStats);
        return false;
    }

    // Check arrays
    if (!Array.isArray(shipData.refits)) {
        console.error('Invalid ship: refits is not an array');
        return false;
    }

    // Check equipmentLocked boolean
    if (shipData.equipmentLocked !== undefined && typeof shipData.equipmentLocked !== 'boolean') {
        console.error('Invalid ship: equipmentLocked is not a boolean');
        return false;
    }

    // Check optional properties
    if (shipData.affinity !== undefined && typeof shipData.affinity !== 'string') {
        console.error('Invalid ship: affinity is not a string');
        return false;
    }

    return true;
};

// Helper function to transform Supabase data into Ship format
const transformShipData = (data: RawShipData): Ship | null => {
    try {
        const createStat = (stat: RawShipStat): Stat => {
            if (stat.type === 'percentage') {
                return {
                    name: stat.name,
                    value: stat.value,
                    type: 'percentage',
                    id: stat.id,
                };
            } else {
                return {
                    name: stat.name as FlexibleStats,
                    value: stat.value,
                    type: 'flat',
                    id: stat.id,
                };
            }
        };

        // See `normaliseShipIdentity` — the one place rarity/type/affinity get coerced (#568).
        const normalised = normaliseShipIdentity(data);

        const ship: Ship = {
            id: data.id,
            name: data.name,
            rarity: normalised.rarity,
            faction: data.faction,
            type: normalised.type,
            affinity: normalised.affinity,
            copies: data.copies || 1,
            rank: data.rank,
            level: data.level,
            baseStats: {
                hp: data.ship_base_stats?.hp || 0,
                attack: data.ship_base_stats?.attack || 0,
                defence: data.ship_base_stats?.defence || 0,
                hacking: data.ship_base_stats?.hacking || 0,
                security: data.ship_base_stats?.security || 0,
                crit: data.ship_base_stats?.crit || 0,
                critDamage: data.ship_base_stats?.crit_damage || 0,
                speed: data.ship_base_stats?.speed || 0,
                healModifier: data.ship_base_stats?.heal_modifier || 0,
                hpRegen: data.ship_base_stats?.hp_regen || 0,
                shield: data.ship_base_stats?.shield || 0,
                defensePenetration: data.ship_base_stats?.defense_penetration || 0,
                // Iridium's 35% damage reduction passive requires refit 2+
                damageReduction: data.name === 'Iridium' && data.ship_refits.length >= 2 ? 35 : 0,
            },
            equipment: data.ship_equipment.reduce(
                (acc: Partial<Record<GearSlotName, string>>, eq) => {
                    acc[eq.slot] = eq.gear_id;
                    return acc;
                },
                {} as Partial<Record<GearSlotName, string>>
            ),
            equipmentLocked: data.equipment_locked || false,
            starred: data.starred || false,
            refits: data.ship_refits.map((refit) => ({
                id: refit.id,
                stats: refit.ship_refit_stats.map(createStat),
            })),
            implants: data.ship_implants.reduce(
                (acc: Partial<Record<ImplantSlotName, string>>, implant) => {
                    acc[implant.slot] = implant.description || implant.id;
                    return acc;
                },
                {} as Partial<Record<ImplantSlotName, string>>
            ),
            imageKey: data.ship_templates.image_key,
            activeSkillText: data.ship_templates.active_skill_text ?? undefined,
            chargeSkillText: data.ship_templates.charge_skill_text ?? undefined,
            chargeSkillCharge: data.ship_templates.charge_skill_charge ?? undefined,
            firstPassiveSkillText: data.ship_templates.first_passive_skill_text ?? undefined,
            secondPassiveSkillText: data.ship_templates.second_passive_skill_text ?? undefined,
            thirdPassiveSkillText: data.ship_templates.third_passive_skill_text ?? undefined,
            activeTarget: data.ship_templates.active_target ?? undefined,
            activePattern: data.ship_templates.active_pattern ?? undefined,
            chargedTarget: data.ship_templates.charged_target ?? undefined,
            chargedPattern: data.ship_templates.charged_pattern ?? undefined,
        };
        return isValidShip(ship) ? ship : null;
    } catch (error) {
        console.error('Error transforming ship data:', error);
        return null;
    }
};

/** Every ship of `profileId`, transformed and guarded. A row that fails the guard is dropped
 *  (logged); a Supabase error is thrown for the caller to report. */
export async function fetchShips(db: SupabaseClient, profileId: string): Promise<Ship[]> {
    const { data, error } = await db.from('ships').select(SHIPS_SELECT).eq('user_id', profileId);

    if (error) throw error;

    return (data as RawShipData[])
        .map(transformShipData)
        .filter((ship): ship is Ship => ship !== null)
        .map((ship) => ({
            ...ship,
            equipment: ship.equipment || {},
        }));
}

/** The raw `inventory_items` row. Exported for `InventoryProvider.addGear`, which transforms the
 *  row its insert returns. */
export interface RawGearData {
    id: string;
    // Raw Supabase columns; see `normaliseGearFields` for what each may carry.
    slot: string;
    level: number;
    stars: number;
    rarity: string;
    set_bonus: string | null;
    calibration_ship_id?: string | null;
    stats: unknown;
}

/** Rows per keyset page of `inventory_items`. */
export const INVENTORY_BATCH_SIZE = 5000;
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;

// Type guard for valid gear piece
const isValidGearPiece = (gear: unknown): gear is GearPiece => {
    if (!gear || typeof gear !== 'object') return false;

    const gearData = gear as Partial<GearPiece>;

    // Check required string properties
    const requiredStringProps = ['id', 'slot', 'rarity'] as const;
    if (!requiredStringProps.every((prop) => typeof gearData[prop] === 'string')) return false;
    if (gearData.setBonus !== null && typeof gearData.setBonus !== 'string') return false;

    // Check required number properties
    const requiredNumberProps = ['level', 'stars'] as const;
    if (!requiredNumberProps.every((prop) => typeof gearData[prop] === 'number')) return false;

    // Check mainStat object
    if (!gearData.mainStat || typeof gearData.mainStat !== 'object') return false;
    if (typeof gearData.mainStat.name !== 'string' || typeof gearData.mainStat.value !== 'number') {
        return false;
    }

    // Check subStats array
    if (!Array.isArray(gearData.subStats)) return false;
    if (
        !gearData.subStats.every(
            (stat) => typeof stat.name === 'string' && typeof stat.value === 'number'
        )
    ) {
        return false;
    }

    return true;
};

// Helper function to transform Supabase data into GearPiece format
export const transformGearData = (data: RawGearData): GearPiece | null => {
    try {
        const { mainStat, subStats } = decodeGearStats(data.stats);

        const gear: GearPiece = normaliseGearFields({
            id: data.id,
            slot: data.slot,
            level: data.level,
            stars: data.stars,
            rarity: data.rarity,
            setBonus: data.set_bonus,
            // A piece with no main stat reads as hp 0 here, unlike the other
            // decode sites which keep it null. `isValidGearPiece` below rejects
            // a null mainStat, so the fallback is what keeps such rows loadable.
            mainStat: mainStat ?? { name: 'hp', value: 0, type: 'flat' },
            subStats,
            // Include calibration if calibration_ship_id exists
            ...(data.calibration_ship_id && {
                calibration: {
                    shipId: data.calibration_ship_id,
                },
            }),
        });

        return isValidGearPiece(gear) ? gear : null;
    } catch (error) {
        console.error('Error transforming gear data:', error);
        return null;
    }
};

/** `transformGearData` plus the guard, over a page of raw rows — the one place both
 *  `fetchInventoryBatch` and `fetchGearByIds` turn `inventory_items` rows into `GearPiece`s. */
const transformGearRows = (rows: RawGearData[]): GearPiece[] =>
    rows
        .map(transformGearData)
        .filter((gear): gear is GearPiece => gear !== null)
        .map((gear) => ({
            ...gear,
            subStats: gear.subStats || [],
        }));

/** The `inventory_items` select as `fetchInventory` builds it, for a caller's column filters. */
export type InventoryQuery = ReturnType<ReturnType<SupabaseClient['from']>['select']>;

/** Adds column filters (`eq`, `gte`, ...) to every page of a `fetchInventory` walk. Must not add
 *  `order` or `limit`: the keyset walk owns both. */
export type InventoryQueryFilter = (query: InventoryQuery) => InventoryQuery;

/** One keyset page: the pieces with `id` after `lastId`, in `id` order. `rowCount` counts the rows
 *  the page returned before invalid ones are dropped. A failed page is retried `MAX_RETRIES` times,
 *  `retryDelayMs` apart, before its error is thrown. */
async function fetchInventoryBatch(
    db: SupabaseClient,
    profileId: string,
    lastId: string | null,
    retryDelayMs: number,
    filter: InventoryQueryFilter | undefined,
    retryCount = 0
): Promise<{ items: GearPiece[]; rowCount: number; lastId: string | null }> {
    try {
        let query = db.from('inventory_items').select('*').eq('user_id', profileId);
        if (filter) query = filter(query);
        query = query.order('id').limit(INVENTORY_BATCH_SIZE);

        // Only add gt condition if we have a lastId
        if (lastId) {
            query = query.gt('id', lastId);
        }

        const { data, error } = await query;

        if (error) throw error;

        const rows = data as unknown as RawGearData[];

        return {
            items: transformGearRows(rows),
            rowCount: rows.length,
            lastId: rows[rows.length - 1]?.id || null,
        };
    } catch (error) {
        if (retryCount < MAX_RETRIES) {
            await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
            return fetchInventoryBatch(db, profileId, lastId, retryDelayMs, filter, retryCount + 1);
        }
        throw error;
    }
}

export interface FetchInventoryOptions {
    /** Called after each page with every piece read so far. */
    onBatch?: (itemsSoFar: GearPiece[]) => void;
    /** Checked before AND right after each page's await resolves; returning true stops the walk
     *  and makes `fetchInventory` resolve to `null` without reaching `onBatch` for that page. */
    isCancelled?: () => boolean;
    /** Wait between retries of a failed page. */
    retryDelayMs?: number;
    /** Narrows every page's query, so the walk reads only the matching rows. */
    filter?: InventoryQueryFilter;
}

/** Every piece `options.select` returns for `profileId` — the whole inventory by default, walked
 *  page by page. Resolves to `null` when `isCancelled` stopped the walk. The walk ends at the
 *  first page returning fewer than `INVENTORY_BATCH_SIZE` rows, valid or not (#576). */
export async function fetchInventory(
    db: SupabaseClient,
    profileId: string,
    options: FetchInventoryOptions = {}
): Promise<GearPiece[] | null> {
    const retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
    let allItems: GearPiece[] = [];
    let lastId: string | null = null;

    while (true) {
        if (options.isCancelled?.()) return null;
        const batch = await fetchInventoryBatch(
            db,
            profileId,
            lastId,
            retryDelayMs,
            options.filter
        );
        // Re-check right away: cancellation (e.g. sign-out) may have landed while that page
        // was in flight, and a page already read must not reach onBatch/accumulation after it.
        if (options.isCancelled?.()) return null;

        if (batch.rowCount === 0) break;

        allItems = [...allItems, ...batch.items];
        lastId = batch.lastId;
        options.onBatch?.(allItems);

        if (batch.rowCount < INVENTORY_BATCH_SIZE) break;
    }

    return allItems;
}

/** `fetchGearByIds` request size: ids go in the request URL, so they are sent in chunks. Reading
 *  by primary key is also why this does not embed-join `ship_equipment` — it has no index on
 *  `gear_id`, and a PostgREST `!inner` embed scans it once per inventory row. */
const GEAR_ID_CHUNK_SIZE = 150;

/** `inventory_items.id` is a uuid column: one non-uuid value in an `in` filter fails the whole
 *  request, and a ship's implant slot can hold the implant's description instead of its id. */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const chunk = <T>(items: T[], size: number): T[][] => {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
    }
    return chunks;
};

/** The `inventory_items` rows named by `ids`, scoped to `profileId` — the gear/implant pieces a
 *  caller already knows it wants (e.g. `get_my_fleet` reading `ship.equipment`/`ship.implants`
 *  values), not a join-derived "what's equipped" set. De-duplicated and chunked at
 *  `GEAR_ID_CHUNK_SIZE`, chunks requested in parallel. Guarded and transformed the same as
 *  `fetchInventory`; a failed chunk is retried like a `fetchInventory` page, then its error is
 *  thrown for the caller to report. */
export async function fetchGearByIds(
    db: SupabaseClient,
    profileId: string,
    ids: readonly string[],
    options: { retryDelayMs?: number } = {}
): Promise<GearPiece[]> {
    const retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
    const uniqueIds = [...new Set(ids)].filter((id) => UUID_PATTERN.test(id));
    if (uniqueIds.length === 0) return [];

    /** One chunk, retried `MAX_RETRIES` times, `retryDelayMs` apart, before its error is thrown. */
    const readChunk = async (idsChunk: string[], retryCount = 0): Promise<GearPiece[]> => {
        const { data, error } = await db
            .from('inventory_items')
            .select('*')
            .eq('user_id', profileId)
            .in('id', idsChunk);

        if (!error) return transformGearRows(data as RawGearData[]);
        if (retryCount >= MAX_RETRIES) throw error;
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        return readChunk(idsChunk, retryCount + 1);
    };

    const results = await Promise.all(
        chunk(uniqueIds, GEAR_ID_CHUNK_SIZE).map((idsChunk) => readChunk(idsChunk))
    );

    return results.flat();
}

/** Where a piece of gear or an implant is fitted. */
export interface EquippedOn {
    shipId: string;
    shipName: string;
    slot: string;
}

interface RawEquippedShip {
    id: string;
    name: string;
    ship_equipment: { slot: string; gear_id: string }[];
    ship_implants: { slot: string; id: string }[];
}

/** Every ship of `profileId` by id and name, plus each inventory piece id fitted to one of them.
 *  A light read of `ships` and its two child tables; it does not join from `inventory_items`
 *  (see `GEAR_ID_CHUNK_SIZE`). A piece fitted twice (stale rows) keeps its first ship. */
export async function fetchEquippedOn(
    db: SupabaseClient,
    profileId: string
): Promise<{ shipNames: Map<string, string>; equippedOn: Map<string, EquippedOn> }> {
    const { data, error } = await db
        .from('ships')
        .select('id, name, ship_equipment (slot, gear_id), ship_implants (slot, id)')
        .eq('user_id', profileId);
    if (error) throw error;

    const shipNames = new Map<string, string>();
    const equippedOn = new Map<string, EquippedOn>();
    for (const ship of data as unknown as RawEquippedShip[]) {
        shipNames.set(ship.id, ship.name);
        const fitted = [
            ...(ship.ship_equipment ?? []).map((row) => ({ slot: row.slot, pieceId: row.gear_id })),
            ...(ship.ship_implants ?? []).map((row) => ({ slot: row.slot, pieceId: row.id })),
        ];
        for (const { slot, pieceId } of fitted) {
            if (pieceId && !equippedOn.has(pieceId)) {
                equippedOn.set(pieceId, { shipId: ship.id, shipName: ship.name, slot });
            }
        }
    }
    return { shipNames, equippedOn };
}

interface RawEngineeringStat {
    user_id: string;
    ship_type: string;
    stat_name: StatName;
    value: number;
    type: StatType;
}

const transformEngineeringStats = (data: RawEngineeringStat[]): EngineeringStats => {
    const statsByShipType = data.reduce(
        (acc, stat) => {
            // A row's `ship_type` crosses the Supabase trust boundary — skip a row whose value
            // fell out of the `ShipTypeName` union (a retired/renamed role) rather than crash.
            if (!isShipTypeName(stat.ship_type)) {
                console.warn(
                    `Unrecognised ship type "${stat.ship_type}" — skipping engineering stat`
                );
                return acc;
            }
            const shipType = stat.ship_type;
            if (!acc[shipType]) {
                acc[shipType] = {
                    shipType,
                    stats: [],
                };
            }
            acc[shipType].stats.push({
                name: stat.stat_name,
                value: stat.value,
                type: stat.type,
            } as Stat);
            return acc;
        },
        {} as Partial<Record<ShipTypeName, EngineeringStat>>
    );

    return {
        stats: Object.values(statsByShipType),
    };
};

/** The engineering stats of `profileId`, grouped by ship type; `null` when the read returned no
 *  data and no error. */
export async function fetchEngineeringStats(
    db: SupabaseClient,
    profileId: string
): Promise<EngineeringStats | null> {
    const { data, error } = await db.from('engineering_stats').select('*').eq('user_id', profileId);

    if (error) throw error;

    return data ? transformEngineeringStats(data as RawEngineeringStat[]) : null;
}

/** The engineering entry a ship of `shipType` uses: one stored under that type if there is one,
 *  else the base role's. A sub-role has no engineering tree of its own in game. */
export const engineeringStatForShipType = (
    stats: EngineeringStats,
    shipType: ShipTypeName
): EngineeringStat | undefined => {
    const baseRole = getBaseRole(shipType);
    return (
        stats.stats.find((stat) => stat.shipType === shipType) ??
        stats.stats.find((stat) => stat.shipType === baseRole)
    );
};

/** Every ship name on one profile, by ship id. Lighter than `fetchEquippedOn`, which also reads
 *  each ship's equipment. */
export async function fetchShipNames(
    db: SupabaseClient,
    profileId: string
): Promise<Map<string, string>> {
    const { data, error } = await db.from('ships').select('id, name').eq('user_id', profileId);
    if (error) throw error;
    return new Map((data as { id: string; name: string }[]).map((ship) => [ship.id, ship.name]));
}
