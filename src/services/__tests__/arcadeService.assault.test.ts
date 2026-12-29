import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    assaultBoardExists,
    BoardUnavailableError,
    getAssaultLeaderboard,
    GuestNameRequiredError,
    GuestNameTakenError,
    submitAssaultScore,
} from '../arcadeService';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../config/supabase', () => ({ supabase: { rpc } }));

const run = {
    score: 2_400_000,
    sector: 7,
    kills: 312,
    grazes: 40,
    bestMultiplier: 8,
    bossesDown: 2,
    seconds: 610,
};
const missing = (code: string) => ({ data: null, error: { code, message: 'no such function' } });

beforeEach(() => rpc.mockReset());

describe('before any Assault call has succeeded', () => {
    it.each(['PGRST202', '42883'])('assaultBoardExists is false on %s', async (code) => {
        rpc.mockResolvedValue(missing(code));
        await expect(assaultBoardExists()).resolves.toBe(false);
        expect(rpc).toHaveBeenCalledWith('get_assault_leaderboard', { p_limit: 1 });
    });

    it('assaultBoardExists counts another failure as an existing board, and asks again', async () => {
        rpc.mockResolvedValue({ data: null, error: { code: '', message: 'Failed to fetch' } });
        await expect(assaultBoardExists()).resolves.toBe(true);
        await expect(assaultBoardExists()).resolves.toBe(true);
        expect(rpc).toHaveBeenCalledTimes(2);
    });

    it('assaultBoardExists asks once when the board answers', async () => {
        rpc.mockResolvedValue({ data: [], error: null });
        await expect(assaultBoardExists()).resolves.toBe(true);
        await expect(assaultBoardExists()).resolves.toBe(true);
        expect(rpc).toHaveBeenCalledTimes(1);
    });
});

describe('submitAssaultScore', () => {
    beforeEach(() => {
        rpc.mockResolvedValue({ data: [{ best: 2_400_000, player_rank: 4 }], error: null });
    });

    it('sends the score, sector, kills and flown ship', async () => {
        await expect(submitAssaultScore(run, 'Nayra')).resolves.toEqual({
            bestScore: 2_400_000,
            rank: 4,
        });
        expect(rpc).toHaveBeenCalledWith('submit_assault_score', {
            p_score: 2_400_000,
            p_sector: 7,
            p_kills: 312,
            p_ship: 'Nayra',
        });
    });

    it('omits a missing or unstorable ship and sends a guest name', async () => {
        await submitAssaultScore(run, null, 'Ace');
        await submitAssaultScore(run, 'x'.repeat(65), 'Ace');
        for (const call of rpc.mock.calls) {
            expect(call[1]).toEqual({
                p_score: 2_400_000,
                p_sector: 7,
                p_kills: 312,
                p_guest_name: 'Ace',
            });
        }
    });

    it.each(['PGRST202', '42883'])(
        'throws BoardUnavailableError on %s, without a retry',
        async (code) => {
            rpc.mockResolvedValue(missing(code));
            await expect(submitAssaultScore(run, 'Nayra')).rejects.toBeInstanceOf(
                BoardUnavailableError
            );
            expect(rpc).toHaveBeenCalledTimes(1);
        }
    );

    it('maps the guest-name errors as the runner does', async () => {
        const taken = { code: '23505', message: 'guest_name_taken' };
        rpc.mockResolvedValue({ data: null, error: taken });
        await expect(submitAssaultScore(run, null, 'Ace')).rejects.toBeInstanceOf(
            GuestNameTakenError
        );
        await expect(submitAssaultScore(run, null)).rejects.toBe(taken);
        rpc.mockResolvedValue({
            data: null,
            error: { code: 'P0001', message: 'guest_name_required' },
        });
        await expect(submitAssaultScore(run)).rejects.toBeInstanceOf(GuestNameRequiredError);
    });
});

describe('getAssaultLeaderboard', () => {
    it('returns validated rows', async () => {
        rpc.mockResolvedValue({
            data: [
                { player_rank: 1, username: 'Ace', best_score: 9, best_sector: 3, best_kills: 41 },
                'junk',
            ],
            error: null,
        });
        const rows = await getAssaultLeaderboard();
        expect(rpc).toHaveBeenCalledWith('get_assault_leaderboard', { p_limit: 20 });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ rank: 1, username: 'Ace', sector: 3, kills: 41 });
    });

    it('tells a missing board from a failed request', async () => {
        rpc.mockResolvedValue(missing('PGRST202'));
        await expect(getAssaultLeaderboard()).rejects.toBeInstanceOf(BoardUnavailableError);
        const denied = { code: '42501', message: 'permission denied' };
        rpc.mockResolvedValue({ data: null, error: denied });
        await expect(getAssaultLeaderboard()).rejects.toBe(denied);
    });
});
