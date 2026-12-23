import { describe, it, expect } from 'vitest';
import {
    isValidGuestName,
    parseAssaultLeaderboardRows,
    parseLeaderboardRows,
    parseSubmitResult,
} from '../leaderboardRows';

describe('parseLeaderboardRows', () => {
    it('maps RPC rows', () => {
        expect(
            parseLeaderboardRows([
                { player_rank: 1, username: 'Ace', best_score: 900, is_me: false },
                { player_rank: 7, username: 'Me', best_score: 100, is_me: true },
            ])
        ).toEqual([
            {
                rank: 1,
                username: 'Ace',
                bestScore: 900,
                isMe: false,
                ship: null,
                isGuest: false,
                distance: null,
                credits: null,
            },
            {
                rank: 7,
                username: 'Me',
                bestScore: 100,
                isMe: true,
                ship: null,
                isGuest: false,
                distance: null,
                credits: null,
            },
        ]);
    });
    it('drops malformed rows and tolerates non-arrays', () => {
        expect(parseLeaderboardRows(null)).toEqual([]);
        expect(
            parseLeaderboardRows([
                { player_rank: '1', username: 'A', best_score: 1 },
                { player_rank: 1, username: null, best_score: 1 },
                { player_rank: 1, username: 'B', best_score: 1.5 },
                'junk',
            ])
        ).toEqual([]);
    });
    it('treats a missing is_me as false', () => {
        expect(
            parseLeaderboardRows([{ player_rank: 2, username: 'X', best_score: 5 }])[0].isMe
        ).toBe(false);
    });
});

describe('parseLeaderboardRows ship', () => {
    const row = (best_ship: unknown) =>
        parseLeaderboardRows([{ player_rank: 1, username: 'Ace', best_score: 9, best_ship }])[0];

    it('reads a valid ship name', () => {
        expect(row('Nayra').ship).toBe('Nayra');
        expect(row('x'.repeat(64)).ship).toBe('x'.repeat(64));
    });
    it('treats a missing ship as null', () => {
        expect(
            parseLeaderboardRows([{ player_rank: 1, username: 'Ace', best_score: 9 }])[0].ship
        ).toBeNull();
        expect(row(null).ship).toBeNull();
    });
    it('keeps the row with a null ship when the ship is malformed', () => {
        for (const bad of [42, {}, ['Nayra'], true, '', 'x'.repeat(65)]) {
            expect(row(bad)).toEqual({
                rank: 1,
                username: 'Ace',
                bestScore: 9,
                isMe: false,
                ship: null,
                isGuest: false,
                distance: null,
                credits: null,
            });
        }
    });
    it('counts characters as the database does, not UTF-16 units', () => {
        const astral = '\u{1F680}'.repeat(64);
        expect(row(astral).ship).toBe(astral);
    });
});

describe('parseLeaderboardRows is_guest', () => {
    const row = { player_rank: 1, username: 'Ace', best_score: 10, is_me: false, best_ship: null };
    it('reads is_guest', () => {
        expect(parseLeaderboardRows([{ ...row, is_guest: true }])[0].isGuest).toBe(true);
    });
    it('treats a missing or non-boolean is_guest as an account', () => {
        expect(parseLeaderboardRows([row])[0].isGuest).toBe(false);
        expect(parseLeaderboardRows([{ ...row, is_guest: 'yes' }])[0].isGuest).toBe(false);
    });
});

describe('parseLeaderboardRows distance and credits', () => {
    const row = (extra: Record<string, unknown>) =>
        parseLeaderboardRows([{ player_rank: 1, username: 'Ace', best_score: 9, ...extra }])[0];

    it('reads distance and credits of the best run', () => {
        expect(row({ best_distance: 6420, best_credits: 312 })).toMatchObject({
            distance: 6420,
            credits: 312,
        });
        expect(row({ best_distance: 0, best_credits: 0 })).toMatchObject({
            distance: 0,
            credits: 0,
        });
    });
    it('is null when the database does not return them', () => {
        expect(row({})).toMatchObject({ distance: null, credits: null });
    });
    it.each([-1, 1.5, '6420', NaN, null])(
        'nulls invalid value %s without dropping the row',
        (v) => {
            expect(row({ best_distance: v, best_credits: v })).toMatchObject({
                username: 'Ace',
                distance: null,
                credits: null,
            });
        }
    );
});

describe('parseAssaultLeaderboardRows', () => {
    const base = { player_rank: 1, username: 'Ace', best_score: 2_400_000 };

    it('maps RPC rows', () => {
        expect(
            parseAssaultLeaderboardRows([
                {
                    ...base,
                    is_me: true,
                    best_ship: 'Nayra',
                    is_guest: true,
                    best_sector: 7,
                    best_kills: 312,
                },
            ])
        ).toEqual([
            {
                rank: 1,
                username: 'Ace',
                bestScore: 2_400_000,
                isMe: true,
                ship: 'Nayra',
                isGuest: true,
                sector: 7,
                kills: 312,
            },
        ]);
    });
    it('drops malformed rows and tolerates non-arrays', () => {
        expect(parseAssaultLeaderboardRows(null)).toEqual([]);
        expect(parseAssaultLeaderboardRows([{ ...base, best_score: '1' }, 'junk'])).toEqual([]);
    });
    it.each([-1, 1.5, '7', NaN, null, undefined])(
        'nulls invalid value %s without dropping the row',
        (v) => {
            expect(
                parseAssaultLeaderboardRows([{ ...base, best_sector: v, best_kills: v }])[0]
            ).toMatchObject({ username: 'Ace', sector: null, kills: null });
        }
    );
    it('counts sectors from 1 and kills from 0', () => {
        expect(
            parseAssaultLeaderboardRows([{ ...base, best_sector: 0, best_kills: 0 }])[0]
        ).toMatchObject({ sector: null, kills: 0 });
    });
});

describe('isValidGuestName', () => {
    it('accepts the username alphabet at 3-20 characters', () => {
        expect(isValidGuestName('Ace Pilot_1')).toBe(true);
        expect(isValidGuestName('ab')).toBe(false);
        expect(isValidGuestName('a'.repeat(21))).toBe(false);
        expect(isValidGuestName('bad!')).toBe(false);
    });
});

describe('parseSubmitResult', () => {
    it('reads the first row of the RPC table', () => {
        expect(parseSubmitResult([{ best: 500, player_rank: 3 }])).toEqual({
            bestScore: 500,
            rank: 3,
        });
    });
    it('returns null for an empty or malformed result', () => {
        expect(parseSubmitResult([])).toBeNull();
        expect(parseSubmitResult([{ best: 'x', player_rank: 1 }])).toBeNull();
    });
});
