// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ProfilePage } from '../ProfilePage';
import {
    checkUsernameAvailability,
    getUserProfile,
    updateUserProfile,
    type UserProfile,
} from '../../services/userProfileService';

const USER_ID = '11111111-1111-4111-8111-111111111111';

vi.mock('../../services/userDataService', () => ({
    deleteUserSupabaseData: vi.fn().mockResolvedValue(undefined),
    reuploadLocalDataToSupabase: vi.fn().mockResolvedValue([]),
    pruneSupabaseDataNotInLocal: vi.fn().mockResolvedValue(undefined),
    PRUNABLE_SECTIONS: ['ships', 'inventory_items', 'autogear_teams'],
}));

vi.mock('../../utils/syncUtils', () => ({
    isSupabaseSyncEnabled: vi.fn().mockReturnValue(false),
    setSupabaseSyncEnabled: vi.fn(),
}));

vi.mock('../../contexts/AuthProvider', () => ({
    useAuth: () => ({ user: { id: USER_ID }, signOut: vi.fn() }),
}));

vi.mock('../../contexts/ActiveProfileProvider', () => ({
    useActiveProfile: () => ({
        activeProfileId: USER_ID,
        isOnAlt: false,
        refreshProfiles: vi.fn(),
    }),
}));

// One stable object: the page's load effect lists `addNotification` in its
// dependencies, so a fresh identity per render re-runs it forever and the page
// never leaves its loading state.
const notification = { addNotification: vi.fn() };
vi.mock('../../hooks/useNotification', () => ({
    useNotification: () => notification,
}));

vi.mock('../../services/userProfileService', () => ({
    getUserProfile: vi.fn().mockResolvedValue(null),
    updateUserProfile: vi.fn(),
    checkUsernameAvailability: vi.fn(),
    getUserStats: vi.fn().mockResolvedValue(null),
    getUserUsageStats: vi.fn().mockResolvedValue(null),
    getTopShipRankings: vi.fn().mockResolvedValue([]),
}));

// Children that pull in Supabase, charts or the sidebar; none of them take part
// in the ordering this file is about.
vi.mock('../../components/import/BackupRestoreData', () => ({
    BackupRestoreData: () => null,
}));
vi.mock('../../components/profile/AltAccountsSection', () => ({
    AltAccountsSection: () => null,
}));
vi.mock('../../components/engineering/EngineeringLeaderboards', () => ({
    EngineeringLeaderboards: () => null,
}));
vi.mock('../../components/auth/AuthModal', () => ({ AuthModal: () => null }));
vi.mock('../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../components/seo/Seo', () => ({ default: () => null }));

/** Availability replies the test releases by hand, keyed by the name asked about. */
const holdReplies = () => {
    const replies = new Map<string, (available: boolean) => void>();
    vi.mocked(checkUsernameAvailability).mockImplementation(
        (name) => new Promise<boolean>((resolve) => replies.set(name, resolve))
    );
    return async (name: string, available: boolean) => {
        await act(async () => replies.get(name)!(available));
    };
};

const typeName = async (value: string) => {
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value } });
};

describe('ProfilePage username availability', () => {
    beforeEach(() => vi.clearAllMocks());

    const renderPage = () =>
        render(
            <MemoryRouter initialEntries={['/profile']}>
                <ProfilePage />
            </MemoryRouter>
        );

    it('ignores a late reply for an earlier value', async () => {
        const reply = holdReplies();
        renderPage();
        await typeName('Old name');
        await typeName('New name');
        await reply('New name', true);
        await reply('Old name', false);

        expect(screen.queryByText('Username is already taken')).not.toBeInTheDocument();
    });

    it('ignores a late reply once the field is emptied', async () => {
        const reply = holdReplies();
        renderPage();
        await typeName('Old name');
        await typeName('');
        await reply('Old name', false);

        expect(screen.queryByText('Username is already taken')).not.toBeInTheDocument();
    });

    it('still reports the current value as taken', async () => {
        const reply = holdReplies();
        renderPage();
        await typeName('Old name');
        await typeName('New name');
        await reply('Old name', true);
        await reply('New name', false);

        expect(screen.getByText('Username is already taken')).toBeInTheDocument();
    });

    it('stays busy until a started save is done, whatever the field does', async () => {
        vi.mocked(getUserProfile).mockResolvedValueOnce({ username: 'Original' } as UserProfile);
        const reply = holdReplies();
        renderPage();
        await typeName('Candidate');
        await reply('Candidate', true);
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
        await typeName('');

        expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
        await reply('Candidate', true);
        expect(updateUserProfile).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeInTheDocument();
    });
});
