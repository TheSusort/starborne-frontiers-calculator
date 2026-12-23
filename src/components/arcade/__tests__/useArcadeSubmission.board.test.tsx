// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useArcadeSubmission, type FinishedRun } from '../useArcadeSubmission';
import type { ScoreTarget } from '../arcadeBoards';
import { BoardUnavailableError } from '../../../services/arcadeService';

const auth = {
    user: null as null | { id: string },
    loading: false,
    guestUserId: null as string | null,
    signInAsGuest: vi.fn(),
};
const profile = vi.fn();
const ownName = vi.fn();
const runnerSubmit = vi.fn();
vi.mock('../../../contexts/AuthProvider', () => ({ useAuth: () => auth }));
vi.mock('../../../services/userProfileService', () => ({
    getUserProfile: (...a: unknown[]) => profile(...a),
}));
vi.mock('../../../services/arcadeService', async () => ({
    ...(await vi.importActual<typeof import('../../../services/arcadeService')>(
        '../../../services/arcadeService'
    )),
    submitArcadeScore: (...a: unknown[]) => runnerSubmit(...a),
    getOwnGuestName: (...a: unknown[]) => ownName(...a),
}));

interface Run {
    score: number;
    sector: number;
}
const finished: FinishedRun<Run> = { result: { score: 10, sector: 2 }, shipName: 'Atlas' };

const submit = vi.fn();
const exists = vi.fn();
/** A new object with new functions on every call, as an inline `board` would be. */
const board = (): ScoreTarget<Run> => ({
    submit: (...a) => submit(...a),
    exists: () => exists(),
});
const render = () => renderHook(() => useArcadeSubmission(finished, board()));

describe('useArcadeSubmission with a board of its own', () => {
    let consoleError: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        auth.user = null;
        auth.guestUserId = null;
        for (const mock of [auth.signInAsGuest, profile, ownName, runnerSubmit, submit, exists]) {
            mock.mockReset();
        }
        exists.mockResolvedValue(true);
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => consoleError.mockRestore());

    it('submits to that board once, whatever the identity of the board object', async () => {
        auth.user = { id: 'u1' };
        profile.mockResolvedValue({ username: 'Ace' });
        submit.mockResolvedValue({ bestScore: 10, rank: 2 });
        const { result, rerender } = render();
        await waitFor(() => expect(result.current.status).toBe('submitted'));
        rerender();
        await act(async () => {});
        expect(submit).toHaveBeenCalledTimes(1);
        expect(submit).toHaveBeenCalledWith(finished.result, 'Atlas');
        expect(profile).toHaveBeenCalledTimes(1);
        expect(runnerSubmit).not.toHaveBeenCalled();
        expect(result.current.rank).toBe(2);
        expect(result.current.leaderboardVersion).toBe(1);
    });

    it('is unavailable, without an error, when the submit finds no board', async () => {
        auth.user = { id: 'u1' };
        profile.mockResolvedValue({ username: 'Ace' });
        submit.mockRejectedValue(new BoardUnavailableError('nf'));
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('unavailable'));
        expect(consoleError).not.toHaveBeenCalled();
        expect(result.current.leaderboardVersion).toBe(0);
    });

    it('never invites a visitor to a board that is not there', async () => {
        exists.mockResolvedValue(false);
        const seen: string[] = [];
        const { result } = renderHook(() => {
            const submission = useArcadeSubmission(finished, board());
            seen.push(submission.status);
            return submission;
        });
        await waitFor(() => expect(result.current.status).toBe('unavailable'));
        expect(seen).not.toContain('guest-invite');
        expect(submit).not.toHaveBeenCalled();
    });

    it('invites a visitor once the board is known to exist', async () => {
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('guest-invite'));
    });

    it('never asks for a name the missing board could not save', async () => {
        exists.mockResolvedValue(false);
        auth.user = { id: 'u1' };
        profile.mockResolvedValue({ username: null });
        const account = render();
        await waitFor(() => expect(account.result.current.status).toBe('unavailable'));

        auth.user = null;
        auth.guestUserId = 'g1';
        ownName.mockResolvedValue(null);
        const guest = render();
        await waitFor(() => expect(guest.result.current.status).toBe('unavailable'));
    });

    it('closes the guest-name prompt when the board turns out to be missing', async () => {
        const { result } = render();
        await waitFor(() => expect(result.current.status).toBe('guest-invite'));
        act(() => result.current.joinAsGuest());
        auth.signInAsGuest.mockResolvedValue('g1');
        submit.mockRejectedValue(new BoardUnavailableError('nf'));
        let outcome: string | undefined;
        await act(async () => {
            outcome = await result.current.saveGuestName('Ace');
        });
        expect(outcome).toBe('unavailable');
        expect(result.current.status).toBe('unavailable');
        expect(consoleError).not.toHaveBeenCalled();
    });
});
