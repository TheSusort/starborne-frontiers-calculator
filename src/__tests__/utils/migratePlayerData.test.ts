// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { migratePlayerData, syncMigratedDataToSupabase } from '../../utils/migratePlayerData';
import { deletedValues, deletesOn, fakeSupabase } from '../services/fakeSupabase';
import { EngineeringStats } from '../../types/stats';
import { StorageKey, inventoryCacheKey } from '../../constants/storage';
import { getFromIndexedDB, setInIndexedDB } from '../../hooks/useStorage';
import { GearPiece } from '../../types/gear';
import { Ship } from '../../types/ship';
import { Loadout, TeamLoadout } from '../../types/loadout';

vi.mock('../../config/supabase', () => ({
    supabase: {
        from: vi.fn(),
        auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
    },
}));
vi.mock('../../hooks/useStorage', () => ({
    getFromIndexedDB: vi.fn(),
    setInIndexedDB: vi.fn().mockResolvedValue(undefined),
}));

const USER_ID = '33333333-3333-4333-8333-333333333333';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Pre-UUID local ids, as a player who only ever used the app signed out has
 * them: every id is a hand-made string, so every one of them is remapped.
 */
const gear = (id: string, extra: Partial<GearPiece> = {}): GearPiece => ({
    id,
    slot: 'weapon',
    level: 16,
    stars: 6,
    rarity: 'legendary',
    mainStat: { name: 'attack', value: 100, type: 'flat' },
    subStats: [],
    setBonus: 'CRITICAL',
    ...extra,
});

const INVENTORY: GearPiece[] = [
    gear('gear-weapon'),
    gear('gear-implant', { slot: 'implant_major' }),
    gear('gear-calibrated', { slot: 'hull', calibration: { shipId: 'ship-local' } }),
];

const SHIPS: Ship[] = [
    {
        id: 'ship-local',
        name: 'Test Ship',
        rarity: 'legendary',
        faction: 'TERRAN',
        type: 'ATTACKER',
        baseStats: {
            hp: 1,
            attack: 1,
            defence: 1,
            hacking: 1,
            security: 1,
            crit: 1,
            critDamage: 1,
            speed: 1,
            healModifier: 1,
        },
        equipment: { weapon: 'gear-weapon' },
        implants: { implant_major: 'gear-implant' },
        refits: [],
    },
];

const LOADOUTS: Loadout[] = [
    {
        id: 'loadout-local',
        name: 'Loadout',
        shipId: 'ship-local',
        equipment: { weapon: 'gear-weapon' },
        createdAt: 0,
    },
];

const TEAM_LOADOUTS: TeamLoadout[] = [
    {
        id: 'team-local',
        name: 'Team',
        shipLoadouts: [
            {
                position: 1,
                shipId: 'ship-local',
                equipment: { weapon: 'gear-weapon' },
            },
        ],
        createdAt: 0,
    },
];

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

describe('migratePlayerData', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        mocked(setInIndexedDB).mockResolvedValue(undefined);
        // A signed-out player's gear sits under the unscoped inventory cache key.
        mocked(getFromIndexedDB).mockImplementation((key: string) =>
            Promise.resolve(key === inventoryCacheKey(null) ? INVENTORY : undefined)
        );
        localStorage.setItem(StorageKey.SHIPS, JSON.stringify(SHIPS));
        localStorage.setItem(StorageKey.LOADOUTS, JSON.stringify(LOADOUTS));
        localStorage.setItem(StorageKey.TEAM_LOADOUTS, JSON.stringify(TEAM_LOADOUTS));
    });

    it('reads the inventory from the IndexedDB cache, not localStorage', async () => {
        const result = await migratePlayerData(USER_ID);

        expect(result.inventory).toHaveLength(3);
        expect(result.inventory.map((piece) => piece.slot)).toEqual([
            'weapon',
            'implant_major',
            'hull',
        ]);
        expect(result.inventory.every((piece) => UUID.test(piece.id))).toBe(true);
    });

    it('migrates nothing when the cache holds no gear', async () => {
        mocked(getFromIndexedDB).mockResolvedValue(undefined);

        const result = await migratePlayerData(USER_ID);

        expect(result.inventory).toEqual([]);
    });

    it('writes the migrated inventory to the signed-in profile cache key', async () => {
        const result = await migratePlayerData(USER_ID);

        expect(setInIndexedDB).toHaveBeenCalledWith(inventoryCacheKey(USER_ID), result.inventory);
        expect(localStorage.getItem(StorageKey.INVENTORY)).toBeNull();
    });

    it('falls back to the unscoped cache key when there is no profile yet', async () => {
        const result = await migratePlayerData(null);

        expect(setInIndexedDB).toHaveBeenCalledWith(inventoryCacheKey(null), result.inventory);
    });

    it('remaps the gear ids equipped on ships', async () => {
        const result = await migratePlayerData(USER_ID);

        expect(result.ships[0].equipment.weapon).toBe(result.inventory[0].id);
    });

    it('remaps the gear ids slotted as ship implants', async () => {
        const result = await migratePlayerData(USER_ID);

        expect(result.ships[0].implants.implant_major).toBe(result.inventory[1].id);
    });

    it('remaps the gear ids in loadouts', async () => {
        const result = await migratePlayerData(USER_ID);

        expect(result.loadouts[0].equipment.weapon).toBe(result.inventory[0].id);
        expect(result.loadouts[0].shipId).toBe(result.ships[0].id);
    });

    it('remaps the gear ids in team loadouts', async () => {
        const result = await migratePlayerData(USER_ID);

        expect(result.teamLoadouts[0].shipLoadouts[0].equipment.weapon).toBe(
            result.inventory[0].id
        );
        expect(result.teamLoadouts[0].shipLoadouts[0].shipId).toBe(result.ships[0].id);
    });

    it('remaps the ship a gear piece is calibrated to', async () => {
        const result = await migratePlayerData(USER_ID);

        expect(result.inventory[2].calibration?.shipId).toBe(result.ships[0].id);
    });

    // See `normaliseShipFields` — a stored ship is a trust boundary; the migrated payload this
    // function hands to `syncMigratedDataToSupabase` for upload must already be normalised (#568).
    it("normalises a legacy ship's rarity/type/affinity before migration", async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const legacyShip: Ship = {
            ...SHIPS[0],
            id: 'ship-legacy',
            rarity: 'Epic' as Ship['rarity'],
            type: 'RETIRED_ROLE' as Ship['type'],
            affinity: null as unknown as Ship['affinity'],
        };
        localStorage.setItem(StorageKey.SHIPS, JSON.stringify([...SHIPS, legacyShip]));

        const result = await migratePlayerData(USER_ID);
        const migrated = result.ships[1];

        expect(migrated.rarity).toBe('epic');
        expect(migrated.type).toBe('ATTACKER');
        expect(migrated.affinity).toBeUndefined();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('RETIRED_ROLE'));

        warn.mockRestore();
    });
});

/**
 * The sign-in and import paths run no `pruneSupabaseDataNotInLocal` afterwards, so this step
 * is the only thing that removes an engineering stat the user dropped locally. It replaced
 * the section with a delete followed by an insert, inside a `catch` that logs and continues:
 * a rejected insert emptied the user's cloud stats silently.
 */
describe('syncMigratedDataToSupabase engineering stats', () => {
    const EMPTY = {
        ships: [],
        inventory: [],
        encounters: [],
        loadouts: [],
        teamLoadouts: [],
        wishlistEntries: [],
        autogearTeams: [],
    };

    const section = (entries: Array<{ shipType: string; names: string[] }>) => ({
        stats: entries.map(({ shipType, names }) => ({
            shipType,
            stats: names.map((name) => ({ name, value: 1, type: 'flat' })),
        })),
    });

    const cloudRow = (shipType: string, statName: string) => ({
        user_id: USER_ID,
        ship_type: shipType,
        stat_name: statName,
        value: 1,
        type: 'flat',
    });

    const sync = async (
        entries: Array<{ shipType: string; names: string[] }>,
        cloud: Array<Record<string, unknown>>
    ) => {
        const ops = fakeSupabase({ engineering_stats: cloud });
        await syncMigratedDataToSupabase(USER_ID, {
            ...EMPTY,
            engineeringStats: section(entries) as EngineeringStats,
        });
        return ops.filter((op) => op.table === 'engineering_stats');
    };

    it('upserts on the composite key and never deletes the whole section', async () => {
        const ops = await sync(
            [{ shipType: 'ATTACKER', names: ['attack'] }],
            [cloudRow('ATTACKER', 'attack')]
        );

        const upsert = ops.find((op) => op.kind === 'upsert');
        expect(upsert?.onConflict).toBe('user_id,ship_type,stat_name');
        // The old shape: a delete keyed on user_id alone, taking every row the user has.
        expect(ops.filter((op) => op.kind === 'delete' && op.filters?.length === 1)).toHaveLength(
            0
        );
    });

    it('writes before it removes, so a rejected write leaves the cloud standing', async () => {
        const ops = await sync(
            [{ shipType: 'ATTACKER', names: ['attack'] }],
            [cloudRow('ATTACKER', 'attack')]
        );

        expect(ops.findIndex((op) => op.kind === 'upsert')).toBeLessThan(
            ops.findIndex((op) => op.kind === 'delete')
        );
    });

    it('removes a stat name the section no longer carries for a ship type it names', async () => {
        const ops = await sync(
            [{ shipType: 'ATTACKER', names: ['attack'] }],
            [cloudRow('ATTACKER', 'attack'), cloudRow('ATTACKER', 'hp')]
        );

        expect(ops.filter((op) => op.kind === 'delete')).toContainEqual(
            expect.objectContaining({
                filters: [
                    { column: 'user_id', values: [USER_ID] },
                    { column: 'ship_type', values: ['ATTACKER'] },
                    { column: 'stat_name', values: ['attack'], negated: true },
                ],
            })
        );
    });

    it('removes a ship type the section drops entirely, which no per-type delete names', async () => {
        const ops = await sync(
            [{ shipType: 'ATTACKER', names: ['attack'] }],
            [cloudRow('ATTACKER', 'attack'), cloudRow('DEFENDER', 'hp')]
        );

        expect(ops.filter((op) => op.kind === 'delete')).toContainEqual(
            expect.objectContaining({
                filters: [
                    { column: 'user_id', values: [USER_ID] },
                    { column: 'ship_type', values: ['ATTACKER'], negated: true },
                ],
            })
        );
    });
});

describe('syncMigratedDataToSupabase encounter order', () => {
    it('keeps the order of an encounter formation', async () => {
        const ops = fakeSupabase({ ships: [{ id: 's1', user_id: USER_ID }] });

        await syncMigratedDataToSupabase(USER_ID, {
            ships: [],
            inventory: [],
            encounters: [
                {
                    id: 'note-1',
                    name: 'n',
                    createdAt: 0,
                    formation: [{ shipId: 's1', position: 'T1', sortOrder: 2 }],
                },
            ],
            loadouts: [],
            teamLoadouts: [],
            engineeringStats: { stats: [] },
            wishlistEntries: [],
            autogearTeams: [],
        });

        const insert = ops.find((op) => op.table === 'encounter_formations');
        expect(insert?.payload).toMatchObject({ sort_order: 2 });
    });
});

/** An import is the player's whole inventory, so cloud gear it does not name was sold or scrapped. */
describe('syncMigratedDataToSupabase sold gear', () => {
    const sync = (inventory: GearPiece[], unreadGearIds?: string[]) =>
        syncMigratedDataToSupabase(USER_ID, {
            ships: [],
            inventory,
            unreadGearIds,
            encounters: [],
            loadouts: [],
            teamLoadouts: [],
            engineeringStats: { stats: [] },
            wishlistEntries: [],
            autogearTeams: [],
        });

    const cloudGear = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
            id: `gear-${i}`,
            user_id: USER_ID,
            created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
        }));

    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('removes sold gear beyond the first page of stored gear', async () => {
        const ops = fakeSupabase({ inventory_items: cloudGear(2500), users: [{ id: USER_ID }] });

        const result = await sync([gear('gear-0'), gear('gear-2400')]);

        const removed = deletedValues(ops, 'inventory_items');
        expect(removed).toHaveLength(2498);
        expect(removed).toContain('gear-2499');
        expect(removed).not.toContain('gear-0');
        expect(removed).not.toContain('gear-2400');
        expect(result).toEqual({ success: true, soldGearLeft: false });
    });

    it('writes the imported gear before it removes any', async () => {
        const ops = fakeSupabase({ inventory_items: cloudGear(3), users: [{ id: USER_ID }] });

        await sync([gear('gear-0')]);

        const firstDelete = ops.indexOf(deletesOn(ops, 'inventory_items')[0]);
        const upsert = ops.findIndex(
            (op) => op.table === 'inventory_items' && op.kind === 'upsert'
        );
        expect(upsert).toBeGreaterThanOrEqual(0);
        expect(upsert).toBeLessThan(firstDelete);
    });

    it('removes nothing when the imported gear could not be written', async () => {
        const ops = fakeSupabase(
            { inventory_items: cloudGear(3), users: [{ id: USER_ID }] },
            { failOn: (op) => op.table === 'inventory_items' && op.kind === 'upsert' }
        );

        const result = await sync([gear('gear-0')]);

        expect(result.success).toBe(false);
        expect(deletesOn(ops, 'inventory_items')).toHaveLength(0);
    });

    it('keeps the import and reports it when removing sold gear fails', async () => {
        fakeSupabase(
            { inventory_items: cloudGear(3), users: [{ id: USER_ID }] },
            { failOn: (op) => op.table === 'inventory_items' && op.kind === 'delete' }
        );

        expect(await sync([gear('gear-0')])).toEqual({ success: true, soldGearLeft: true });
    });

    it('removes nothing when the stored gear cannot be read in full', async () => {
        const ops = fakeSupabase(
            { inventory_items: cloudGear(2500), users: [{ id: USER_ID }] },
            { failOn: (op) => op.kind === 'select' && op.range?.[0] === 1000 }
        );

        expect(await sync([gear('gear-0')])).toEqual({ success: true, soldGearLeft: true });
        expect(deletesOn(ops, 'inventory_items')).toHaveLength(0);
    });

    it('keeps gear whose imported id differs from the stored one only in case', async () => {
        const ops = fakeSupabase({
            inventory_items: [{ ...cloudGear(1)[0], id: 'aaaa-bbbb' }],
            users: [{ id: USER_ID }],
        });

        await sync([gear('AAAA-BBBB')]);

        expect(deletesOn(ops, 'inventory_items')).toHaveLength(0);
    });

    it('keeps stored gear the import named but could not read', async () => {
        const ops = fakeSupabase({ inventory_items: cloudGear(3), users: [{ id: USER_ID }] });

        await sync([gear('gear-0')], ['gear-1']);

        expect(deletedValues(ops, 'inventory_items')).toEqual(['gear-2']);
    });

    it('picks what to remove before it writes, so gear added meanwhile is kept', async () => {
        const ops = fakeSupabase({ inventory_items: cloudGear(3), users: [{ id: USER_ID }] });

        await sync([gear('gear-0')]);

        const onGear = ops.filter((op) => op.table === 'inventory_items');
        const firstWrite = onGear.findIndex((op) => op.kind !== 'select');
        expect(firstWrite).toBeGreaterThan(0);
        expect(onGear.slice(firstWrite).filter((op) => op.kind === 'select')).toHaveLength(0);
    });

    it('leaves out gear added while the stored gear is still being read', async () => {
        const stored = cloudGear(2500);
        const ops = fakeSupabase({ inventory_items: stored, users: [{ id: USER_ID }] });

        await sync([gear('gear-0')]);

        const reads = ops.filter((op) => op.table === 'inventory_items' && op.kind === 'select');
        const pages = reads.filter((op) => op.range);
        expect(pages).toHaveLength(3);
        expect(reads.indexOf(pages[0])).toBeGreaterThan(0);
        for (const page of pages) {
            expect(page.upperBounds).toEqual({ created_at: stored[2499].created_at });
        }
    });

    it('removes nothing when the newest stored gear cannot be read', async () => {
        const ops = fakeSupabase(
            { inventory_items: cloudGear(3), users: [{ id: USER_ID }] },
            { failOn: (op) => op.kind === 'select' && op.limit === 1 }
        );

        expect(await sync([gear('gear-0')])).toEqual({ success: true, soldGearLeft: true });
        expect(deletesOn(ops, 'inventory_items')).toHaveLength(0);
    });

    it('removes only gear that still belongs to the user', async () => {
        const ops = fakeSupabase({ inventory_items: cloudGear(3), users: [{ id: USER_ID }] });

        await sync([gear('gear-0')]);

        for (const op of deletesOn(ops, 'inventory_items')) {
            expect(op.filters).toContainEqual({ column: 'user_id', values: [USER_ID] });
        }
        expect(deletesOn(ops, 'inventory_items').length).toBeGreaterThan(0);
    });

    it('leaves the stored gear alone when there is no inventory to sync', async () => {
        const ops = fakeSupabase({ inventory_items: cloudGear(3), users: [{ id: USER_ID }] });

        await sync([]);

        expect(deletesOn(ops, 'inventory_items')).toHaveLength(0);
    });
});
