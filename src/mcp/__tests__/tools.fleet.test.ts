import { describe, it, expect } from 'vitest';
import { encodeGearStats } from '../../utils/gear/statsCodec';
import { getMyFleet } from '../tools/fleet';
import { McpToolError } from '../types';
import { ALT_PROFILE, AUTH_USER, STRANGER, call, ctxOver } from './fixtures';

/** A valid `inventory_items.id` — `fetchGearByIds` filters ids through `UUID_PATTERN`. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const users = [
    { id: AUTH_USER, username: 'main', in_game_id: '1', owner_auth_user_id: null },
    { id: ALT_PROFILE, username: 'alt', in_game_id: '2', owner_auth_user_id: AUTH_USER },
];

const shipRow = (id: string, name: string, userId: string, overrides = {}) => ({
    id,
    name,
    user_id: userId,
    rarity: 'legendary',
    faction: 'ATLAS_SYNDICATE',
    type: 'SUPPORTER_BUFFER',
    affinity: 'thermal',
    level: 60,
    rank: 6,
    ship_base_stats: { hp: 1000, attack: 100, crit: 10, crit_damage: 50, hp_regen: 5 },
    ship_equipment: [{ slot: 'weapon', gear_id: uuid(1) }],
    ship_implants: [],
    ship_refits: [{ id: 'r1', ship_refit_stats: [] }],
    ship_templates: { image_key: '', active_skill_text: 'x' },
    ...overrides,
});

const tables = () => ({
    users,
    ships: [
        shipRow('s1', 'Zeta', AUTH_USER, {
            ship_implants: [{ id: uuid(2), slot: 'implant_major' }],
        }),
        shipRow('s2', 'Alpha', AUTH_USER),
        shipRow('s3', 'Altfleet', ALT_PROFILE),
    ],
    inventory_items: [
        {
            id: uuid(1),
            user_id: AUTH_USER,
            slot: 'weapon',
            level: 16,
            stars: 6,
            rarity: 'legendary',
            set_bonus: null,
            calibration_ship_id: null,
            stats: encodeGearStats({
                mainStat: { name: 'attack', value: 50, type: 'flat' },
                subStats: [],
            }),
        },
        {
            id: uuid(2),
            user_id: AUTH_USER,
            slot: 'implant_major',
            level: 1,
            stars: 6,
            rarity: 'legendary',
            set_bonus: null,
            calibration_ship_id: null,
            stats: encodeGearStats({
                mainStat: { name: 'hacking', value: 0, type: 'flat' },
                subStats: [{ name: 'hacking', value: 5, type: 'flat' }],
            }),
        },
    ],
    engineering_stats: [
        {
            user_id: AUTH_USER,
            ship_type: 'SUPPORTER',
            stat_name: 'hp',
            value: 10,
            type: 'percentage',
        },
    ],
});

interface FleetResult {
    total: number;
    totalCopies: number;
    offset: number;
    ships: {
        id: string;
        name: string;
        refits: number;
        stats: Record<string, number>;
        affinity: string | null;
        faction: string;
        copies: number;
        rank: number | null;
        starred: boolean;
        gear?: Record<string, unknown>[];
        implants?: Record<string, unknown>[];
    }[];
}

const names = (result: FleetResult) => result.ships.map((ship) => ship.name);

describe('get_my_fleet', () => {
    it("defaults to the main account's ships, sorted by name", async () => {
        const { ctx } = ctxOver(tables());

        const result = (await call(getMyFleet, {}, ctx)) as FleetResult;

        expect(result.total).toBe(2);
        expect(result.ships.map((ship) => ship.name)).toEqual(['Alpha', 'Zeta']);
    });

    it('breaks a name tie by id, so offset pages neither repeat nor skip a row', async () => {
        const { ctx } = ctxOver({
            ...tables(),
            ships: [
                shipRow('s9', 'Twin', AUTH_USER),
                shipRow('s7', 'Twin', AUTH_USER),
                shipRow('s8', 'Twin', AUTH_USER),
            ],
        });

        const page = async (offset: number) =>
            ((await call(getMyFleet, { limit: 1, offset }, ctx)) as FleetResult).ships[0].id;

        expect([await page(0), await page(1), await page(2)]).toEqual(['s7', 's8', 's9']);
    });

    it('returns final stats: gear, refits and the SUPPORTER engineering tree applied', async () => {
        const { ctx } = ctxOver(tables());

        const [ship] = ((await call(getMyFleet, { name: 'alpha' }, ctx)) as FleetResult).ships;

        expect(ship).toMatchObject({ id: 's2', refits: 1 });
        // 1000 hp +10% engineering; 100 attack +50 flat from the weapon.
        expect(ship.stats).toMatchObject({ hp: 1100, attack: 150, crit: 10, critDamage: 50 });
        expect(ship.stats).not.toHaveProperty('hpRegen');
    });

    it('applies an equipped implant, not just equipped gear, to final stats', async () => {
        const { ctx } = ctxOver(tables());

        const [ship] = ((await call(getMyFleet, { name: 'zeta' }, ctx)) as FleetResult).ships;

        expect(ship.stats).toMatchObject({ hacking: 5 });
    });

    it('reads an alt profile when asked', async () => {
        const { ctx } = ctxOver(tables());

        const result = (await call(getMyFleet, { profile_id: ALT_PROFILE }, ctx)) as FleetResult;

        expect(result.ships.map((ship) => ship.name)).toEqual(['Altfleet']);
    });

    it('refuses a profile that is not one of yours', async () => {
        const { ctx } = ctxOver(tables());

        await expect(call(getMyFleet, { profile_id: STRANGER }, ctx)).rejects.toEqual(
            new McpToolError('not one of your profiles')
        );
    });

    it('caps at limit and keeps the full total', async () => {
        const { ctx } = ctxOver(tables());

        const result = (await call(getMyFleet, { limit: 1 }, ctx)) as FleetResult;

        expect(result.total).toBe(2);
        expect(result.ships).toHaveLength(1);
    });

    it('rejects a limit above 100', () => {
        expect(getMyFleet.input.safeParse({ limit: 101 }).success).toBe(false);
    });

    it('still resolves gear stats when an implant slot holds a description, not an id', async () => {
        const { ctx } = ctxOver({
            ...tables(),
            ships: [
                ...tables().ships,
                shipRow('s4', 'Nebula', AUTH_USER, {
                    ship_implants: [
                        { id: uuid(3), slot: 'implant_major', description: 'Some implant text' },
                    ],
                }),
            ],
        });

        const [ship] = ((await call(getMyFleet, { name: 'nebula' }, ctx)) as FleetResult).ships;

        // The weapon's gear id still resolves even though the implant slot's value
        // (the description) isn't a uuid and would otherwise fail the whole `in()` request.
        expect(ship.stats).toMatchObject({ attack: 150 });
    });

    it('reports affinity, faction, copies, rank and starred per ship', async () => {
        const base = tables();
        const { ctx } = ctxOver({
            ...base,
            ships: [
                shipRow('s2', 'Alpha', AUTH_USER, { copies: 3, starred: true }),
                shipRow('s5', 'Bare', AUTH_USER, { affinity: null, rank: undefined }),
            ],
        });

        const result = (await call(getMyFleet, {}, ctx)) as FleetResult;

        expect(result.ships[0]).toMatchObject({
            affinity: 'thermal',
            faction: 'ATLAS_SYNDICATE',
            copies: 3,
            rank: 6,
            starred: true,
        });
        expect(result.ships[1]).toMatchObject({
            affinity: null,
            copies: 1,
            rank: null,
            starred: false,
        });
    });

    it('filters by affinity, faction substring and rarity', async () => {
        const { ctx } = ctxOver({
            ...tables(),
            ships: [
                shipRow('a', 'A', AUTH_USER),
                shipRow('b', 'B', AUTH_USER, { affinity: 'chemical' }),
                shipRow('c', 'C', AUTH_USER, { faction: 'TIANCHAO', rarity: 'epic' }),
            ],
        });

        expect(
            names((await call(getMyFleet, { affinity: 'chemical' }, ctx)) as FleetResult)
        ).toEqual(['B']);
        expect(names((await call(getMyFleet, { faction: 'atlas' }, ctx)) as FleetResult)).toEqual([
            'A',
            'B',
        ]);
        expect(names((await call(getMyFleet, { rarity: 'epic' }, ctx)) as FleetResult)).toEqual([
            'C',
        ]);
        expect(getMyFleet.input.safeParse({ affinity: 'plasma' }).success).toBe(false);
    });

    it('applies offset after sorting, with total and totalCopies over every match', async () => {
        const { ctx } = ctxOver({
            ...tables(),
            ships: [
                shipRow('a', 'A', AUTH_USER, { copies: 2 }),
                shipRow('b', 'B', AUTH_USER, { copies: 3 }),
                shipRow('c', 'C', AUTH_USER),
            ],
        });

        const result = (await call(getMyFleet, { offset: 1, limit: 1 }, ctx)) as FleetResult;

        expect(names(result)).toEqual(['B']);
        expect(result).toMatchObject({ total: 3, totalCopies: 6, offset: 1 });
    });

    it('omits gear unless include_gear is set', async () => {
        const { ctx } = ctxOver(tables());

        const [ship] = ((await call(getMyFleet, { name: 'zeta' }, ctx)) as FleetResult).ships;

        expect(ship).not.toHaveProperty('gear');
        expect(ship).not.toHaveProperty('implants');
    });

    it('lists equipped gear and implants with include_gear', async () => {
        const { ctx } = ctxOver(tables());

        const [ship] = (
            (await call(getMyFleet, { name: 'zeta', include_gear: true }, ctx)) as FleetResult
        ).ships;

        expect(ship.gear).toEqual([
            {
                slot: 'weapon',
                id: uuid(1),
                set: null,
                rarity: 'legendary',
                stars: 6,
                level: 16,
                mainStat: { name: 'attack', value: 50, type: 'flat' },
                subStats: [],
            },
        ]);
        expect(ship.implants).toEqual([
            expect.objectContaining({
                slot: 'implant_major',
                id: uuid(2),
                subStats: [{ name: 'hacking', value: 5, type: 'flat' }],
            }),
        ]);
    });

    it('names an implant whose set is a known implant id', async () => {
        const t = tables();
        const inventory: Record<string, unknown>[] = [...t.inventory_items];
        inventory[1] = { ...inventory[1], set_bonus: 'MARTYRDOM' };
        const { ctx } = ctxOver({ ...t, inventory_items: inventory });

        const [ship] = (
            (await call(getMyFleet, { name: 'zeta', include_gear: true }, ctx)) as FleetResult
        ).ships;

        expect(ship.implants?.[0]).toMatchObject({ set: 'MARTYRDOM', name: 'Martyrdom' });
    });

    it('emits a description implant and a missing piece instead of dropping them', async () => {
        const { ctx } = ctxOver({
            ...tables(),
            ships: [
                shipRow('s4', 'Nebula', AUTH_USER, {
                    ship_equipment: [
                        { slot: 'weapon', gear_id: uuid(1) },
                        { slot: 'hull', gear_id: uuid(99) },
                    ],
                    ship_implants: [
                        { id: uuid(3), slot: 'implant_major', description: 'Some implant text' },
                    ],
                }),
            ],
        });

        const [ship] = ((await call(getMyFleet, { include_gear: true }, ctx)) as FleetResult).ships;

        expect(ship.gear).toContainEqual({ slot: 'hull', id: uuid(99), missing: true });
        expect(ship.implants).toEqual([
            { slot: 'implant_major', description: 'Some implant text' },
        ]);
    });
});
