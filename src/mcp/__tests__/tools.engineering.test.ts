import { describe, it, expect } from 'vitest';
import { getMyEngineering } from '../tools/engineering';
import { McpToolError } from '../types';
import { ALT_PROFILE, AUTH_USER, STRANGER, call, ctxOver } from './fixtures';

const tables = () => ({
    users: [
        { id: AUTH_USER, username: 'main', in_game_id: '1', owner_auth_user_id: null },
        { id: ALT_PROFILE, username: 'alt', in_game_id: '2', owner_auth_user_id: AUTH_USER },
    ],
    engineering_stats: [
        {
            user_id: AUTH_USER,
            ship_type: 'SUPPORTER',
            stat_name: 'hp',
            value: 10,
            type: 'percentage',
        },
        {
            user_id: AUTH_USER,
            ship_type: 'SUPPORTER',
            stat_name: 'attack',
            value: 20,
            type: 'flat',
        },
        {
            user_id: AUTH_USER,
            ship_type: 'ATTACKER',
            stat_name: 'crit',
            value: 3,
            type: 'percentage',
        },
        {
            user_id: ALT_PROFILE,
            ship_type: 'DEFENDER',
            stat_name: 'defence',
            value: 5,
            type: 'flat',
        },
    ],
});

describe('get_my_engineering', () => {
    it('groups the main account stats by ship type', async () => {
        const { ctx } = ctxOver(tables());

        const result = (await call(getMyEngineering, {}, ctx)) as {
            engineering: { shipType: string; stats: unknown[] }[];
        };

        expect(result.engineering).toEqual([
            {
                shipType: 'SUPPORTER',
                stats: [
                    { name: 'hp', value: 10, type: 'percentage' },
                    { name: 'attack', value: 20, type: 'flat' },
                ],
            },
            { shipType: 'ATTACKER', stats: [{ name: 'crit', value: 3, type: 'percentage' }] },
        ]);
    });

    it('reads an alt profile', async () => {
        const { ctx } = ctxOver(tables());

        const result = await call(getMyEngineering, { profile_id: ALT_PROFILE }, ctx);

        expect(result).toEqual({
            engineering: [
                { shipType: 'DEFENDER', stats: [{ name: 'defence', value: 5, type: 'flat' }] },
            ],
        });
    });

    it('returns an empty list when there are no stats', async () => {
        const { ctx } = ctxOver({ ...tables(), engineering_stats: [] });

        expect(await call(getMyEngineering, {}, ctx)).toEqual({ engineering: [] });
    });

    it('refuses a profile that is not yours', async () => {
        const { ctx } = ctxOver(tables());

        await expect(call(getMyEngineering, { profile_id: STRANGER }, ctx)).rejects.toEqual(
            new McpToolError('not one of your profiles')
        );
    });
});
