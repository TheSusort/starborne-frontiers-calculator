// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LeaderboardPage } from '../LeaderboardPage';

const query = vi.hoisted(() => ({ ilike: vi.fn() }));
vi.mock('../../../config/supabase', () => ({
    supabase: { from: () => ({ select: () => ({ ilike: query.ilike }) }) },
}));
vi.mock('../../../contexts/ActiveProfileProvider', () => ({
    useActiveProfile: () => ({ activeProfileId: null }),
}));
// Sidebar imports /favicon.ico?url, which Vitest cannot resolve.
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/seo/Seo', () => ({ default: () => null }));

const openLeaderboard = async (shipName: string) => {
    render(
        <MemoryRouter initialEntries={[`/ships/leaderboard/${encodeURIComponent(shipName)}`]}>
            <Routes>
                <Route path="/ships/leaderboard/:shipName" element={<LeaderboardPage />} />
            </Routes>
        </MemoryRouter>
    );
    await waitFor(() => expect(query.ilike).toHaveBeenCalled());
    return query.ilike.mock.calls[0];
};

describe('LeaderboardPage ship lookup', () => {
    beforeEach(() => {
        query.ilike.mockReset().mockResolvedValue({ data: [], error: null });
    });

    it('matches the whole name, so a board does not list ships that only contain it', async () => {
        expect(await openLeaderboard('Rys')).toEqual(['name', 'Rys']);
    });

    it('treats pattern characters in the address as plain text', async () => {
        expect(await openLeaderboard('R_s%')).toEqual(['name', 'R\\_s\\%']);
    });
});
