import { describe, it, expect } from 'vitest';
import { encodeGearStats } from '../../utils/gear/statsCodec';
import { getMyGear } from '../tools/myGear';
import { McpToolError } from '../types';
import { ALT_PROFILE, AUTH_USER, STRANGER, call, ctxOver } from './fixtures';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const users = [
    { id: AUTH_USER, username: 'main', in_game_id: '1', owner_auth_user_id: null },
    { id: ALT_PROFILE, username: 'alt', in_game_id: '2', owner_auth_user_id: AUTH_USER },
];

const piece = (n: number, overrides: Record<string, unknown> = {}) => ({
    id: uuid(n),
    user_id: AUTH_USER,
    slot: 'weapon',
    level: 16,
    stars: 5,
    rarity: 'epic',
    set_bonus: 'ATTACK',
    calibration_ship_id: null,
    stats: encodeGearStats({
        mainStat: { name: 'attack', value: 50, type: 'flat' },
        subStats: [{ name: 'crit', value: 5, type: 'percentage' }],
    }),
    ...overrides,
});

const tables = () => ({
    users,
    ships: [
        {
            id: 's1',
            name: 'Zeta',
            user_id: AUTH_USER,
            ship_equipment: [{ slot: 'weapon', gear_id: uuid(1) }],
            ship_implants: [{ slot: 'implant_major', id: uuid(5) }],
        },
        { id: 's2', name: 'Alt', user_id: ALT_PROFILE, ship_equipment: [], ship_implants: [] },
    ],
    inventory_items: [
        piece(1, { rarity: 'legendary', stars: 6, calibration_ship_id: 's1' }),
        piece(2),
        piece(3, {
            slot: 'hull',
            set_bonus: 'DEFENSE',
            level: 10,
            stats: encodeGearStats({
                mainStat: { name: 'hp', value: 500, type: 'flat' },
                subStats: [{ name: 'speed', value: 4, type: 'flat' }],
            }),
        }),
        piece(4, { calibration_ship_id: 'gone' }),
        piece(5, { slot: 'implant_major', set_bonus: 'MARTYRDOM', rarity: 'legendary' }),
        piece(6, { user_id: ALT_PROFILE }),
    ],
});

interface GearResult {
    total: number;
    offset: number;
    gear: {
        id: string;
        slot: string;
        calibratedFor?: string;
        equippedOn?: { shipId: string; shipName: string };
    }[];
}

const ids = (r: GearResult) => r.gear.map((g) => g.id);
const run = async (input: object, t = tables()) =>
    (await call(getMyGear, input, ctxOver(t).ctx)) as GearResult;

describe('get_my_gear', () => {
    it('lists the profile inventory sorted by slot, rarity, stars, level, id', async () => {
        const result = await run({});

        expect(result.total).toBe(5);
        expect(ids(result)).toEqual([uuid(3), uuid(5), uuid(1), uuid(2), uuid(4)]);
        expect(result.gear[2]).toMatchObject({
            slot: 'weapon',
            set: 'ATTACK',
            rarity: 'legendary',
            mainStat: { name: 'attack', value: 50, type: 'flat' },
            subStats: [{ name: 'crit', value: 5, type: 'percentage' }],
        });
    });

    it('pushes the column filters into the query', async () => {
        const { ctx, calls } = ctxOver(tables());

        await call(
            getMyGear,
            { slot: 'weapon', rarity: 'epic', set: 'ATTACK', min_stars: 5, min_level: 12 },
            ctx
        );

        const inventory = calls.filter((c) => c.table === 'inventory_items');
        expect(inventory).toEqual(
            expect.arrayContaining([
                { table: 'inventory_items', method: 'eq', args: ['slot', 'weapon'] },
                { table: 'inventory_items', method: 'eq', args: ['set_bonus', 'ATTACK'] },
                { table: 'inventory_items', method: 'gte', args: ['stars', 5] },
                { table: 'inventory_items', method: 'gte', args: ['level', 12] },
            ])
        );
    });

    it('applies the column filters to the result', async () => {
        expect(ids(await run({ slot: 'hull' }))).toEqual([uuid(3)]);
        expect(ids(await run({ set: 'DEFENSE' }))).toEqual([uuid(3)]);
        expect(ids(await run({ rarity: 'legendary', slot: 'weapon' }))).toEqual([uuid(1)]);
        expect(ids(await run({ min_stars: 6 }))).toEqual([uuid(1)]);
    });

    it('matches rarity whatever case the column holds', async () => {
        const { ctx } = ctxOver({
            ...tables(),
            inventory_items: [piece(9, { rarity: 'LEGENDARY', slot: 'engine' })],
        });

        const result = (await call(getMyGear, { rarity: 'legendary' }, ctx)) as GearResult;

        expect(result.gear.map((g) => g.id)).toEqual([uuid(9)]);
        expect(ids(await run({ min_level: 16, slot: 'weapon' }))).toHaveLength(3);
    });

    it('filters by main and sub stat after decoding', async () => {
        expect(ids(await run({ main_stat: 'hp' }))).toEqual([uuid(3)]);
        expect(ids(await run({ sub_stat: 'speed' }))).toEqual([uuid(3)]);
        expect(await run({ sub_stat: 'hacking' })).toMatchObject({ total: 0 });
    });

    it('reports where a piece is equipped, including implants', async () => {
        const result = await run({});

        const byId = Object.fromEntries(result.gear.map((g) => [g.id, g]));
        expect(byId[uuid(1)].equippedOn).toEqual({ shipId: 's1', shipName: 'Zeta' });
        expect(byId[uuid(5)].equippedOn).toEqual({ shipId: 's1', shipName: 'Zeta' });
        expect(byId[uuid(2)]).not.toHaveProperty('equippedOn');
    });

    it('filters on equipped true and false', async () => {
        expect(ids(await run({ equipped: true })).sort()).toEqual([uuid(1), uuid(5)]);
        expect(ids(await run({ equipped: false })).sort()).toEqual([uuid(2), uuid(3), uuid(4)]);
    });

    it('names the calibration ship, or falls back to its id', async () => {
        const byId = Object.fromEntries((await run({})).gear.map((g) => [g.id, g]));

        expect(byId[uuid(1)].calibratedFor).toBe('Zeta');
        expect(byId[uuid(4)].calibratedFor).toBe('gone');
        expect(byId[uuid(2)]).not.toHaveProperty('calibratedFor');
    });

    it('pages with offset and limit over the full total', async () => {
        const result = await run({ offset: 1, limit: 2 });

        expect(result).toMatchObject({ total: 5, offset: 1 });
        expect(ids(result)).toEqual([uuid(5), uuid(1)]);
    });

    it('reads an alt profile', async () => {
        const { ctx } = ctxOver(tables());

        const result = (await call(getMyGear, { profile_id: ALT_PROFILE }, ctx)) as GearResult;

        expect(ids(result)).toEqual([uuid(6)]);
    });

    it('refuses a profile that is not yours', async () => {
        const { ctx } = ctxOver(tables());

        await expect(call(getMyGear, { profile_id: STRANGER }, ctx)).rejects.toEqual(
            new McpToolError('not one of your profiles')
        );
    });

    it('rejects an unknown set, slot or limit', () => {
        expect(getMyGear.input.safeParse({ set: 'NOPE' }).success).toBe(false);
        expect(getMyGear.input.safeParse({ slot: 'cockpit' }).success).toBe(false);
        expect(getMyGear.input.safeParse({ limit: 101 }).success).toBe(false);
    });
});
