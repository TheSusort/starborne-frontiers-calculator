import { describe, it, expect, vi, beforeEach } from 'vitest';
import { supabase } from '../../config/supabase';
import {
    INVENTORY_BATCH_SIZE,
    engineeringStatForShipType,
    fetchEngineeringStats,
    fetchGearByIds,
    fetchInventory,
    fetchShips,
    transformGearData,
} from '../../services/fleetReads';
import { encodeGearStats } from '../../utils/gear/statsCodec';
import { fakeSupabase } from './fakeSupabase';
import { stubDb } from './stubDb';

vi.mock('../../config/supabase', () => ({ supabase: { from: vi.fn() } }));

const USER = '55555555-5555-4555-8555-555555555555';

/** The same joined `ships` row shape `rawShipUnionGuards.test.tsx` mounts `ShipsProvider` over. */
const rawShipRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'ship-1',
    name: 'Test Ship',
    rarity: 'legendary',
    faction: 'ATLAS_SYNDICATE',
    type: 'SUPPORTER',
    affinity: null,
    user_id: USER,
    ship_base_stats: {},
    ship_equipment: [],
    ship_implants: [],
    ship_refits: [],
    ship_templates: { image_key: '', active_skill_text: 'x', active_target: 'enemy' },
    ...overrides,
});

const gearRow = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    user_id: USER,
    slot: 'weapon',
    level: 16,
    stars: 6,
    rarity: 'legendary',
    set_bonus: 'ATTACK',
    calibration_ship_id: null,
    stats: encodeGearStats({
        mainStat: { name: 'attack', value: 100, type: 'flat' },
        subStats: [{ name: 'crit', value: 5, type: 'percentage' }],
    }),
    ...overrides,
});

/** Zero-padded so string order is numeric order, the way keyset paging on uuids is. */
const gearId = (n: number) => `gear-${String(n).padStart(6, '0')}`;

/** A valid `inventory_items.id` — `fetchGearByIds` filters ids through `UUID_PATTERN`. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('fetchShips', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('builds the Ship the provider stores, from the joined row', async () => {
        fakeSupabase({
            ships: [
                rawShipRow({
                    affinity: 'chemical',
                    level: 60,
                    rank: 6,
                    ship_base_stats: { hp: 1000, attack: 200, crit: 10, crit_damage: 50 },
                    ship_equipment: [{ slot: 'weapon', gear_id: 'g1' }],
                    ship_implants: [{ id: 'imp-row', slot: 'implant_major', description: 'g9' }],
                    ship_refits: [
                        {
                            id: 'r1',
                            ship_refit_stats: [
                                { id: 's1', name: 'attack', value: 5, type: 'percentage' },
                            ],
                        },
                    ],
                }),
            ],
        });

        const ships = await fetchShips(supabase, USER);

        expect(ships).toEqual([
            {
                id: 'ship-1',
                name: 'Test Ship',
                rarity: 'legendary',
                faction: 'ATLAS_SYNDICATE',
                type: 'SUPPORTER',
                affinity: 'chemical',
                copies: 1,
                rank: 6,
                level: 60,
                baseStats: {
                    hp: 1000,
                    attack: 200,
                    defence: 0,
                    hacking: 0,
                    security: 0,
                    crit: 10,
                    critDamage: 50,
                    speed: 0,
                    healModifier: 0,
                    hpRegen: 0,
                    shield: 0,
                    defensePenetration: 0,
                    damageReduction: 0,
                },
                equipment: { weapon: 'g1' },
                equipmentLocked: false,
                starred: false,
                refits: [
                    {
                        id: 'r1',
                        stats: [{ id: 's1', name: 'attack', value: 5, type: 'percentage' }],
                    },
                ],
                implants: { implant_major: 'g9' },
                imageKey: '',
                activeSkillText: 'x',
                chargeSkillText: undefined,
                chargeSkillCharge: undefined,
                firstPassiveSkillText: undefined,
                secondPassiveSkillText: undefined,
                thirdPassiveSkillText: undefined,
                activeTarget: 'enemy',
                activePattern: undefined,
                chargedTarget: undefined,
                chargedPattern: undefined,
            },
        ]);
    });

    it('keeps a null affinity as undefined and falls an unknown type back to ATTACKER', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        fakeSupabase({ ships: [rawShipRow({ type: 'RETIRED_ROLE' })] });

        const [ship] = await fetchShips(supabase, USER);

        expect(ship.affinity).toBeUndefined();
        expect(ship.type).toBe('ATTACKER');
        warn.mockRestore();
    });

    it('reads only the given profile', async () => {
        const { db, calls } = stubDb({ ships: [rawShipRow()] });

        await fetchShips(db, USER);

        expect(calls).toContainEqual({ table: 'ships', method: 'eq', args: ['user_id', USER] });
    });

    it('throws the Supabase error', async () => {
        const { db } = stubDb({}, { errors: { ships: { message: 'boom' } } });

        await expect(fetchShips(db, USER)).rejects.toEqual({ message: 'boom' });
    });
});

describe('fetchInventory', () => {
    it('walks past one page, keyset on the last id', async () => {
        const rows = Array.from({ length: INVENTORY_BATCH_SIZE + 1 }, (_, i) => gearRow(gearId(i)));
        const { db, calls } = stubDb({ inventory_items: rows });

        const items = await fetchInventory(db, USER);

        expect(items).toHaveLength(INVENTORY_BATCH_SIZE + 1);
        expect(calls.filter((call) => call.method === 'gt')).toEqual([
            {
                table: 'inventory_items',
                method: 'gt',
                args: ['id', gearId(INVENTORY_BATCH_SIZE - 1)],
            },
        ]);
    });

    it('keeps walking past a full page that holds an invalid row (#576)', async () => {
        const rows = Array.from({ length: INVENTORY_BATCH_SIZE + 1 }, (_, i) =>
            i === 0 ? { ...gearRow(gearId(i)), level: 'not-a-number' } : gearRow(gearId(i))
        );
        const { db, calls } = stubDb({ inventory_items: rows });

        const items = await fetchInventory(db, USER);

        expect(items).toHaveLength(INVENTORY_BATCH_SIZE);
        expect(items?.at(-1)?.id).toBe(gearId(INVENTORY_BATCH_SIZE));
        expect(calls.filter((call) => call.method === 'gt')).toEqual([
            {
                table: 'inventory_items',
                method: 'gt',
                args: ['id', gearId(INVENTORY_BATCH_SIZE - 1)],
            },
        ]);
    });

    it('keeps walking past a full page of only invalid rows', async () => {
        const rows = Array.from({ length: INVENTORY_BATCH_SIZE + 1 }, (_, i) =>
            i < INVENTORY_BATCH_SIZE
                ? { ...gearRow(gearId(i)), level: 'not-a-number' }
                : gearRow(gearId(i))
        );
        const { db } = stubDb({ inventory_items: rows });

        const items = await fetchInventory(db, USER);

        expect(items?.map((item) => item.id)).toEqual([gearId(INVENTORY_BATCH_SIZE)]);
    });

    it('reports every page to onBatch with the items read so far', async () => {
        const rows = Array.from({ length: INVENTORY_BATCH_SIZE + 1 }, (_, i) => gearRow(gearId(i)));
        const { db } = stubDb({ inventory_items: rows });
        const seen: number[] = [];

        await fetchInventory(db, USER, { onBatch: (itemsSoFar) => seen.push(itemsSoFar.length) });

        expect(seen).toEqual([INVENTORY_BATCH_SIZE, INVENTORY_BATCH_SIZE + 1]);
    });

    it('resolves to null when cancelled before a page', async () => {
        const { db, calls } = stubDb({ inventory_items: [gearRow(gearId(0))] });

        const items = await fetchInventory(db, USER, { isCancelled: () => true });

        expect(items).toBeNull();
        expect(calls).toEqual([]);
    });

    it('resolves to null and never calls onBatch when cancelled while awaiting the first page', async () => {
        const rows = Array.from({ length: INVENTORY_BATCH_SIZE + 1 }, (_, i) => gearRow(gearId(i)));
        const { db } = stubDb({ inventory_items: rows });
        const onBatch = vi.fn();
        // False on the pre-fetch check (lets the first page start), true on the post-await
        // check (simulates cancellation landing while that page was in flight).
        let calls = 0;
        const isCancelled = () => {
            calls += 1;
            return calls > 1;
        };

        const items = await fetchInventory(db, USER, { isCancelled, onBatch });

        expect(items).toBeNull();
        expect(onBatch).not.toHaveBeenCalled();
    });

    it('retries a failed page, then succeeds', async () => {
        const { db } = stubDb(
            { inventory_items: [gearRow(gearId(0))] },
            { failTimes: { inventory_items: 2 } }
        );

        const items = await fetchInventory(db, USER, { retryDelayMs: 0 });

        expect(items).toHaveLength(1);
    });

    it('throws once the retries are spent', async () => {
        const { db } = stubDb(
            { inventory_items: [gearRow(gearId(0))] },
            { failTimes: { inventory_items: 4 } }
        );

        await expect(fetchInventory(db, USER, { retryDelayMs: 0 })).rejects.toEqual({
            message: 'inventory_items is unavailable',
        });
    });
});

describe('fetchGearByIds', () => {
    it('returns only the requested pieces, scoped to the profile', async () => {
        const { db } = stubDb({
            inventory_items: [
                gearRow(uuid(1)),
                gearRow(uuid(2)),
                gearRow(uuid(1), { user_id: 'other-user' }),
            ],
        });

        const pieces = await fetchGearByIds(db, USER, [uuid(1)]);

        // The other user's row shares the id but is filtered out by the `user_id` scope
        // before the `in()` match, so only the caller's own piece comes back.
        expect(pieces.map((piece) => piece.id)).toEqual([uuid(1)]);
    });

    it('de-duplicates ids before querying', async () => {
        const { db, calls } = stubDb({ inventory_items: [gearRow(uuid(1))] });

        const pieces = await fetchGearByIds(db, USER, [uuid(1), uuid(1)]);

        expect(pieces.map((piece) => piece.id)).toEqual([uuid(1)]);
        expect(calls.filter((call) => call.method === 'in')).toEqual([
            { table: 'inventory_items', method: 'in', args: ['id', [uuid(1)]] },
        ]);
    });

    it('chunks more than 150 ids into multiple requests', async () => {
        const ids = Array.from({ length: 151 }, (_, i) => uuid(i));
        const rows = ids.map((id) => gearRow(id));
        const { db, calls } = stubDb({ inventory_items: rows });

        const pieces = await fetchGearByIds(db, USER, ids);

        expect(pieces).toHaveLength(151);
        expect(calls.filter((call) => call.method === 'in')).toHaveLength(2);
    });

    it('makes no request and returns [] for empty ids', async () => {
        const { db, calls } = stubDb({ inventory_items: [gearRow(uuid(1))] });

        const pieces = await fetchGearByIds(db, USER, []);

        expect(pieces).toEqual([]);
        expect(calls).toEqual([]);
    });

    it('drops an invalid row through the same guard fetchInventory uses', async () => {
        const badRow = { ...gearRow(uuid(1)), level: 'not-a-number' };
        const { db } = stubDb({ inventory_items: [badRow] });

        const pieces = await fetchGearByIds(db, USER, [uuid(1)]);

        expect(pieces).toEqual([]);
    });

    it('throws the Supabase error', async () => {
        const { db } = stubDb(
            { inventory_items: [gearRow(uuid(1))] },
            { errors: { inventory_items: { message: 'boom' } } }
        );

        await expect(fetchGearByIds(db, USER, [uuid(1)], { retryDelayMs: 0 })).rejects.toEqual({
            message: 'boom',
        });
    });

    it('retries a failed chunk, then succeeds', async () => {
        const { db } = stubDb(
            { inventory_items: [gearRow(uuid(1))] },
            { failTimes: { inventory_items: 2 } }
        );

        const pieces = await fetchGearByIds(db, USER, [uuid(1)], { retryDelayMs: 0 });

        expect(pieces.map((piece) => piece.id)).toEqual([uuid(1)]);
    });

    it('throws once the retries are spent', async () => {
        const { db } = stubDb(
            { inventory_items: [gearRow(uuid(1))] },
            { failTimes: { inventory_items: 4 } }
        );

        await expect(fetchGearByIds(db, USER, [uuid(1)], { retryDelayMs: 0 })).rejects.toEqual({
            message: 'inventory_items is unavailable',
        });
    });

    it('drops a non-uuid id (an implant slot holding a description) and keeps the rest', async () => {
        const { db, calls } = stubDb({ inventory_items: [gearRow(uuid(1))] });

        const pieces = await fetchGearByIds(db, USER, [uuid(1), 'Some implant description text']);

        expect(pieces.map((piece) => piece.id)).toEqual([uuid(1)]);
        expect(calls.filter((call) => call.method === 'in')).toEqual([
            { table: 'inventory_items', method: 'in', args: ['id', [uuid(1)]] },
        ]);
    });

    it('makes no request and returns [] when every id is non-uuid', async () => {
        const { db, calls } = stubDb({ inventory_items: [gearRow(uuid(1))] });

        const pieces = await fetchGearByIds(db, USER, ['not-a-uuid']);

        expect(pieces).toEqual([]);
        expect(calls).toEqual([]);
    });
});

describe('transformGearData', () => {
    it('decodes the stats column and keeps the calibration', () => {
        const piece = transformGearData(gearRow('g1', { calibration_ship_id: 'ship-1' }));

        expect(piece).toEqual({
            id: 'g1',
            slot: 'weapon',
            level: 16,
            stars: 6,
            rarity: 'legendary',
            setBonus: 'ATTACK',
            mainStat: { name: 'attack', value: 100, type: 'flat' },
            subStats: [{ name: 'crit', value: 5, type: 'percentage' }],
            calibration: { shipId: 'ship-1' },
        });
    });
});

describe('fetchEngineeringStats', () => {
    it('groups rows by ship type and skips an unknown type', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { db } = stubDb({
            engineering_stats: [
                {
                    user_id: USER,
                    ship_type: 'ATTACKER',
                    stat_name: 'attack',
                    value: 10,
                    type: 'percentage',
                },
                {
                    user_id: USER,
                    ship_type: 'ATTACKER',
                    stat_name: 'crit',
                    value: 5,
                    type: 'percentage',
                },
                { user_id: USER, ship_type: 'RETIRED', stat_name: 'hp', value: 1, type: 'flat' },
            ],
        });

        const stats = await fetchEngineeringStats(db, USER);

        expect(stats).toEqual({
            stats: [
                {
                    shipType: 'ATTACKER',
                    stats: [
                        { name: 'attack', value: 10, type: 'percentage' },
                        { name: 'crit', value: 5, type: 'percentage' },
                    ],
                },
            ],
        });
        warn.mockRestore();
    });

    it('throws the Supabase error', async () => {
        const { db } = stubDb({}, { errors: { engineering_stats: { message: 'boom' } } });

        await expect(fetchEngineeringStats(db, USER)).rejects.toEqual({ message: 'boom' });
    });
});

describe('engineeringStatForShipType', () => {
    const stats = {
        stats: [
            {
                shipType: 'SUPPORTER' as const,
                stats: [{ name: 'hp' as const, value: 5, type: 'percentage' as const }],
            },
        ],
    };

    it('gives SUPPORTER_BUFFER the SUPPORTER tree', () => {
        expect(engineeringStatForShipType(stats, 'SUPPORTER_BUFFER')).toBe(stats.stats[0]);
    });

    it('is undefined for a type with no entry', () => {
        expect(engineeringStatForShipType(stats, 'ATTACKER')).toBeUndefined();
    });
});

describe('engineeringStatForShipType with sub-roles', () => {
    const entry = (shipType: 'DEFENDER' | 'DEBUFFER' | 'DEBUFFER_BOMBER') => ({
        shipType,
        stats: [{ name: 'hp' as const, value: 5, type: 'percentage' as const }],
    });

    it("gives a sub-role its base role's tree", () => {
        const stats = { stats: [entry('DEFENDER'), entry('DEBUFFER')] };

        expect(engineeringStatForShipType(stats, 'DEFENDER_SECURITY')).toBe(stats.stats[0]);
        expect(engineeringStatForShipType(stats, 'DEBUFFER_CORROSION')).toBe(stats.stats[1]);
    });

    it('prefers an entry stored under the sub-role itself', () => {
        const stats = { stats: [entry('DEBUFFER'), entry('DEBUFFER_BOMBER')] };

        expect(engineeringStatForShipType(stats, 'DEBUFFER_BOMBER')).toBe(stats.stats[1]);
    });
});
