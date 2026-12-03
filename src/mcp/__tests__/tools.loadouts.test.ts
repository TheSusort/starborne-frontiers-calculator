import { describe, it, expect } from 'vitest';
import { encodeGearStats } from '../../utils/gear/statsCodec';
import { fetchAutogearTeams } from '../../services/loadoutReads';
import { getMyLoadouts } from '../tools/loadouts';
import { McpToolError } from '../types';
import { stubDb } from '../../__tests__/services/stubDb';
import { ALT_PROFILE, AUTH_USER, STRANGER, call, ctxOver } from './fixtures';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const users = [
    { id: AUTH_USER, username: 'main', in_game_id: '1', owner_auth_user_id: null },
    { id: ALT_PROFILE, username: 'alt', in_game_id: '2', owner_auth_user_id: AUTH_USER },
];

const tables = () => ({
    users,
    ships: [
        { id: 's1', name: 'Zeta', user_id: AUTH_USER },
        { id: 's2', name: 'Alpha', user_id: AUTH_USER },
        { id: 's9', name: 'Altship', user_id: ALT_PROFILE },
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
    ],
    loadouts: [
        {
            id: 'l2',
            user_id: AUTH_USER,
            name: 'Zeta PvE',
            ship_id: 's1',
            created_at: '2026-01-02T00:00:00Z',
            loadout_equipment: [
                { slot: 'weapon', gear_id: uuid(1) },
                { slot: 'shield', gear_id: uuid(7) },
            ],
        },
        {
            id: 'l1',
            user_id: AUTH_USER,
            name: 'Ghost',
            ship_id: 'gone',
            created_at: '2026-01-01T00:00:00Z',
            loadout_equipment: [],
        },
        {
            id: 'l3',
            user_id: ALT_PROFILE,
            name: 'Alt set',
            ship_id: 's9',
            created_at: '2026-01-01T00:00:00Z',
            loadout_equipment: [],
        },
    ],
    team_loadouts: [
        {
            id: 't1',
            user_id: AUTH_USER,
            name: 'Raid',
            created_at: '2026-02-01T00:00:00Z',
            team_loadout_ships: [
                { position: 2, ship_id: 's2' },
                { position: 1, ship_id: 's1' },
            ],
            team_loadout_equipment: [
                { position: 1, slot: 'weapon', gear_id: uuid(1), ship_id: 's1' },
            ],
        },
    ],
    autogear_teams: [
        {
            id: 'a1',
            user_id: AUTH_USER,
            name: 'Arena',
            ship_ids: ['s2', 5, null, 'gone'],
            created_at: '2026-03-01T00:00:00Z',
        },
        {
            id: 'a2',
            user_id: AUTH_USER,
            name: 'Bad',
            ship_ids: { not: 'an array' },
            created_at: '2026-03-02T00:00:00Z',
        },
    ],
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = any;

describe('get_my_loadouts', () => {
    it('returns all three kinds, sorted by name, with ship refs', async () => {
        const { ctx } = ctxOver(tables());

        const r = (await call(getMyLoadouts, {}, ctx)) as R;

        expect(r.loadouts.map((l: R) => l.name)).toEqual(['Ghost', 'Zeta PvE']);
        expect(r.loadouts[1]).toEqual({
            id: 'l2',
            name: 'Zeta PvE',
            ship: { id: 's1', name: 'Zeta' },
            createdAt: '2026-01-02T00:00:00.000Z',
        });
        expect(r.loadouts[0].ship).toEqual({ id: 'gone', missing: true });
        expect(r.teamLoadouts[0].ships.map((s: R) => [s.position, s.ship.name])).toEqual([
            [1, 'Zeta'],
            [2, 'Alpha'],
        ]);
        expect(r.autogearTeams.map((t: R) => t.name)).toEqual(['Arena', 'Bad']);
    });

    it('drops bad ship_ids entries', async () => {
        const { ctx } = ctxOver(tables());

        const r = (await call(getMyLoadouts, { kind: 'autogear_team' }, ctx)) as R;

        expect(r.autogearTeams[0].ships).toEqual([
            { id: 's2', name: 'Alpha' },
            { id: 'gone', missing: true },
        ]);
        expect(r.autogearTeams[1].ships).toEqual([]);
    });

    it('returns only the requested kind', async () => {
        const { ctx } = ctxOver(tables());

        const r = (await call(getMyLoadouts, { kind: 'team' }, ctx)) as R;

        expect(Object.keys(r as object)).toEqual(['teamLoadouts']);
    });

    it('filters by name and by ship', async () => {
        const { ctx } = ctxOver(tables());

        const byName = (await call(getMyLoadouts, { name: 'PVE' }, ctx)) as R;
        const byShip = (await call(getMyLoadouts, { ship: 'alph' }, ctx)) as R;

        expect(byName.loadouts.map((l: R) => l.id)).toEqual(['l2']);
        expect(byName.teamLoadouts).toEqual([]);
        expect(byShip.loadouts).toEqual([]);
        expect(byShip.teamLoadouts.map((t: R) => t.id)).toEqual(['t1']);
        expect(byShip.autogearTeams.map((t: R) => t.id)).toEqual(['a1']);
    });

    it('includes gear, marking an unresolved piece missing, in one inventory read', async () => {
        const { ctx, calls } = ctxOver(tables());

        const r = (await call(getMyLoadouts, { include_gear: true }, ctx)) as R;

        const gear = r.loadouts.find((l: R) => l.id === 'l2').gear;
        expect(gear[0]).toMatchObject({
            slot: 'weapon',
            id: uuid(1),
            mainStat: { name: 'attack' },
        });
        expect(gear[1]).toEqual({ slot: 'shield', id: uuid(7), missing: true });
        expect(r.teamLoadouts[0].ships[0].gear[0].id).toBe(uuid(1));
        expect(r.teamLoadouts[0].ships[1].gear).toEqual([]);
        expect(
            calls.filter((c) => c.table === 'inventory_items' && c.method === 'from')
        ).toHaveLength(1);
    });

    it('omits gear by default', async () => {
        const { ctx, calls } = ctxOver(tables());

        const r = (await call(getMyLoadouts, {}, ctx)) as R;

        expect(r.loadouts[1].gear).toBeUndefined();
        expect(calls.some((c) => c.table === 'inventory_items')).toBe(false);
    });

    it('reads an alt profile and refuses a stranger', async () => {
        const { ctx } = ctxOver(tables());

        const r = (await call(getMyLoadouts, { profile_id: ALT_PROFILE }, ctx)) as R;
        expect(r.loadouts.map((l: R) => l.name)).toEqual(['Alt set']);
        expect(r.loadouts[0].ship).toEqual({ id: 's9', name: 'Altship' });

        await expect(call(getMyLoadouts, { profile_id: STRANGER }, ctx)).rejects.toBeInstanceOf(
            McpToolError
        );
    });
});

describe('fetchAutogearTeams', () => {
    it('throws the database error', async () => {
        const { db } = stubDb({}, { errors: { autogear_teams: { message: 'boom' } } });

        await expect(fetchAutogearTeams(db, AUTH_USER)).rejects.toMatchObject({ message: 'boom' });
    });
});
