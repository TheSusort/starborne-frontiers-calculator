// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { ImportButton } from '../ImportButton';

const { setShips, addNotification, auth, syncMigratedDataToSupabase } = vi.hoisted(() => ({
    setShips: vi.fn<(ships: unknown) => Promise<void>>(() => Promise.resolve()),
    addNotification: vi.fn(),
    auth: { user: null as { id: string } | null },
    syncMigratedDataToSupabase: vi.fn(),
}));

vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../config/supabase', () => ({
    supabase: {
        from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }),
    },
}));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({
        ships: [{ id: 'ship-1', type: 'DEFENDER_SECURITY', starred: true }],
        setData: setShips,
        loadShips: vi.fn(),
    }),
}));
vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ inventory: [], setData: vi.fn(), loadInventory: vi.fn() }),
}));
vi.mock('../../../contexts/EngineeringStatsProvider', () => ({
    useEngineeringStats: () => ({ setData: vi.fn() }),
}));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification }),
}));
vi.mock('../../../contexts/AuthProvider', () => ({ useAuth: () => auth }));
vi.mock('../../../utils/migratePlayerData', () => ({ syncMigratedDataToSupabase }));
vi.mock('../../../contexts/ActiveProfileProvider', () => ({
    useActiveProfile: () => ({ activeProfileId: null }),
}));
vi.mock('../../../contexts/GearWishlistProvider', () => ({
    useGearWishlistContext: () => ({ entries: [] }),
}));
vi.mock('../../../services/usageTracking', () => ({ trackDataImport: vi.fn() }));
vi.mock('../../../schemas/exportedPlayData', () => ({
    validateExportedPlayData: (data: unknown) => ({ success: true, data }),
}));
vi.mock('../../../utils/importPlayerData', () => ({
    importPlayerData: () =>
        Promise.resolve({
            success: true,
            data: {
                ships: [{ id: 'ship-1', type: 'DEFENDER' }],
                inventory: [],
                unreadGearIds: ['unread-1'],
                engineeringStats: { stats: [] },
            },
        }),
}));
vi.mock('../../../utils/import/computeImportDiff', () => ({ computeImportDiff: () => null }));

const importFile = () => {
    render(<ImportButton />);
    const input = document.querySelector('input[type="file"]')!;
    const file = new File(['{}'], 'export.json', { type: 'application/json' });
    // jsdom's File has no `text()`.
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('{}') });
    fireEvent.change(input, { target: { files: [file] } });
};

const warnings = () => addNotification.mock.calls.filter(([type]) => type === 'warning');

beforeEach(() => {
    vi.clearAllMocks();
    auth.user = null;
});

describe('ImportButton cloud sync', () => {
    it.each([
        { soldGearLeft: true, expected: 1 },
        { soldGearLeft: false, expected: 0 },
    ])('warns only when sold gear is left: $soldGearLeft', async ({ soldGearLeft, expected }) => {
        auth.user = { id: 'user-1' };
        syncMigratedDataToSupabase.mockResolvedValue({ success: true, soldGearLeft });
        const summary = vi.spyOn(Storage.prototype, 'getItem').mockReturnValue('false');

        importFile();

        // Read only after a successful sync, so the warning has been decided by then.
        await waitFor(() => expect(summary).toHaveBeenCalledWith('show_import_summary'));
        expect(warnings()).toHaveLength(expected);
        expect(syncMigratedDataToSupabase).toHaveBeenCalledWith(
            'user-1',
            expect.objectContaining({ unreadGearIds: ['unread-1'] })
        );
        summary.mockRestore();
    });
});

describe('ImportButton re-import', () => {
    it('keeps the role the player gave a ship', async () => {
        importFile();

        await waitFor(() => expect(setShips).toHaveBeenCalled());
        expect(setShips).toHaveBeenCalledWith([
            expect.objectContaining({ type: 'DEFENDER_SECURITY', starred: true }),
        ]);
    });
});
