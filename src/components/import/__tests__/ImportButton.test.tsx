// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { ImportButton } from '../ImportButton';

const { setShips } = vi.hoisted(() => ({
    setShips: vi.fn<(ships: unknown) => Promise<void>>(() => Promise.resolve()),
}));

vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../config/supabase', () => ({ supabase: { from: vi.fn() } }));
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
    useNotification: () => ({ addNotification: vi.fn() }),
}));
vi.mock('../../../contexts/AuthProvider', () => ({ useAuth: () => ({ user: null }) }));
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
                engineeringStats: { stats: [] },
            },
        }),
}));
vi.mock('../../../utils/import/computeImportDiff', () => ({ computeImportDiff: () => null }));

describe('ImportButton re-import', () => {
    it('keeps the role the player gave a ship', async () => {
        render(<ImportButton />);
        const input = document.querySelector('input[type="file"]')!;
        const file = new File(['{}'], 'export.json', { type: 'application/json' });
        // jsdom's File has no `text()`.
        Object.defineProperty(file, 'text', { value: () => Promise.resolve('{}') });
        fireEvent.change(input, { target: { files: [file] } });

        await waitFor(() => expect(setShips).toHaveBeenCalled());
        expect(setShips).toHaveBeenCalledWith([
            expect.objectContaining({ type: 'DEFENDER_SECURITY', starred: true }),
        ]);
    });
});
