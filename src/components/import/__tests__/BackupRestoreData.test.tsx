// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BackupRestoreData } from '../BackupRestoreData';
import { StorageKey, inventoryCacheKey } from '../../../constants/storage';
import { clearIndexedDBStorage, getFromIndexedDB, setInIndexedDB } from '../../../hooks/useStorage';
import {
    reuploadLocalDataToSupabase,
    pruneSupabaseDataNotInLocal,
} from '../../../services/userDataService';
import { supabase } from '../../../config/supabase';

// ui/index → Sidebar → /favicon.ico?url which Vitest cannot resolve
vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));

const PROFILE_ID = '11111111-1111-4111-8111-111111111111';

let activeProfileId: string | null = PROFILE_ID;

vi.mock('../../../hooks/useStorage', () => ({
    getFromIndexedDB: vi.fn(),
    setInIndexedDB: vi.fn().mockResolvedValue(undefined),
    clearIndexedDBStorage: vi.fn().mockResolvedValue(undefined),
    removeFromIndexedDB: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../services/userDataService', () => ({
    reuploadLocalDataToSupabase: vi.fn().mockResolvedValue([]),
    pruneSupabaseDataNotInLocal: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../config/supabase', () => ({
    supabase: { from: vi.fn(), rpc: vi.fn() },
}));

// One stable spy, so a test can assert on what the restore actually told the user.
const addNotification = vi.fn();
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification }),
}));

const signOut = vi.fn(() => Promise.resolve());
vi.mock('../../../contexts/AuthProvider', () => ({
    useAuth: () => ({ user: { id: PROFILE_ID }, signOut }),
}));

vi.mock('../../../contexts/ActiveProfileProvider', () => ({
    useActiveProfile: () => ({ activeProfileId }),
}));

const GEAR = [
    {
        id: 'gear-1',
        slot: 'weapon',
        level: 12,
        stars: 5,
        rarity: 'legendary',
        setBonus: 'CRITICAL',
        mainStat: { name: 'attack', value: 120, type: 'flat' },
        subStats: [{ name: 'crit', value: 8, type: 'percentage' }],
    },
];

const SHIPS = [{ id: 'ship-1', name: 'Aegis', baseStats: { hp: 1000 }, equipment: {}, refits: [] }];

/** jsdom's Blob has no `.text()`; FileReader is the one reader it does implement. */
const readBlob = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
        reader.readAsText(blob);
    });

/** Drives the hidden file input with a backup file and waits for the async read. */
const restoreFile = async (backup: Record<string, string>) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [file] } });
};

describe('BackupRestoreData', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        activeProfileId = PROFILE_ID;
        localStorage.clear();
        (setInIndexedDB as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
        (getFromIndexedDB as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
        // Resolves to the sections that did NOT fully upload; [] is the all-clear.
        (reuploadLocalDataToSupabase as ReturnType<typeof vi.fn>).mockResolvedValue([]);
        (pruneSupabaseDataNotInLocal as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('backup', () => {
        it('includes the gear inventory, which lives in IndexedDB and not localStorage', async () => {
            localStorage.setItem(StorageKey.SHIPS, JSON.stringify(SHIPS));
            (getFromIndexedDB as ReturnType<typeof vi.fn>).mockImplementation((key: string) =>
                Promise.resolve(key === inventoryCacheKey(PROFILE_ID) ? GEAR : undefined)
            );

            // jsdom implements neither half of the object-URL API.
            const blobs: Blob[] = [];
            URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
                blobs.push(blob as Blob);
                return 'blob:stub';
            });
            URL.revokeObjectURL = vi.fn();

            render(<BackupRestoreData />);
            fireEvent.click(screen.getByRole('button', { name: /backup data/i }));

            await waitFor(() => expect(blobs).toHaveLength(1));

            const parsed = JSON.parse(await readBlob(blobs[0])) as Record<string, string>;
            expect(JSON.parse(parsed[StorageKey.INVENTORY])).toEqual(GEAR);
        });

        it('leaves out the upgrade cache, which is derived from the inventory', async () => {
            (getFromIndexedDB as ReturnType<typeof vi.fn>).mockResolvedValue([]);
            const blobs: Blob[] = [];
            URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
                blobs.push(blob as Blob);
                return 'blob:stub';
            });
            URL.revokeObjectURL = vi.fn();

            render(<BackupRestoreData />);
            fireEvent.click(screen.getByRole('button', { name: /backup data/i }));

            await waitFor(() => expect(blobs).toHaveLength(1));

            const parsed = JSON.parse(await readBlob(blobs[0])) as Record<string, string>;
            expect(parsed[StorageKey.GEAR_UPGRADES]).toBeUndefined();
            expect(getFromIndexedDB).not.toHaveBeenCalledWith(StorageKey.GEAR_UPGRADES);
        });
    });

    describe('restore', () => {
        it('writes the gear inventory to IndexedDB under the profile key, not to localStorage', async () => {
            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.INVENTORY]: JSON.stringify(GEAR) });

            await waitFor(() =>
                expect(setInIndexedDB).toHaveBeenCalledWith(inventoryCacheKey(PROFILE_ID), GEAR)
            );
            expect(localStorage.getItem(StorageKey.INVENTORY)).toBeNull();
        });

        it('never deletes cloud rows itself — the sync path owns every write', async () => {
            render(<BackupRestoreData />);
            await restoreFile({
                [StorageKey.SHIPS]: JSON.stringify(SHIPS),
                [StorageKey.INVENTORY]: JSON.stringify(GEAR),
            });

            await waitFor(() =>
                expect(reuploadLocalDataToSupabase).toHaveBeenCalledWith(PROFILE_ID, {
                    restoredWishlist: [],
                })
            );
            expect(supabase.from).not.toHaveBeenCalled();
        });

        it('prunes cloud rows the backup does not have, but only once every upload landed', async () => {
            const order: string[] = [];
            (reuploadLocalDataToSupabase as ReturnType<typeof vi.fn>).mockImplementation(() => {
                order.push('upload');
                return Promise.resolve([]);
            });
            (pruneSupabaseDataNotInLocal as ReturnType<typeof vi.fn>).mockImplementation(() => {
                order.push('prune');
                return Promise.resolve();
            });

            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.SHIPS]: JSON.stringify(SHIPS) });

            await waitFor(() => expect(order).toEqual(['upload', 'prune']));
            expect(pruneSupabaseDataNotInLocal).toHaveBeenCalledWith(PROFILE_ID, [
                StorageKey.SHIPS,
            ]);
        });

        it('tells the prune only the sections the file carried, so the rest is left alone', async () => {
            render(<BackupRestoreData />);
            await restoreFile({
                [StorageKey.SHIPS]: JSON.stringify(SHIPS),
                [StorageKey.LOADOUTS]: JSON.stringify([]),
            });

            await waitFor(() => expect(pruneSupabaseDataNotInLocal).toHaveBeenCalled());
            const sections = (pruneSupabaseDataNotInLocal as ReturnType<typeof vi.fn>).mock
                .calls[0][1] as string[];
            expect(sections).toContain(StorageKey.SHIPS);
            expect(sections).toContain(StorageKey.LOADOUTS);
            expect(sections).not.toContain(StorageKey.INVENTORY);
        });

        // A backup file carries every StorageKey the user had, autogear configs
        // included, so a restore names that section and the cloud is reconciled
        // against the file. A config created after the backup was taken is gone
        // — snapshot semantics, the same rule ships follow.
        it('names the autogear config section when the file carries it', async () => {
            render(<BackupRestoreData />);
            await restoreFile({
                [StorageKey.AUTOGEAR_CONFIGS]: JSON.stringify({ 'ship-1': {} }),
            });

            await waitFor(() => expect(pruneSupabaseDataNotInLocal).toHaveBeenCalled());
            const sections = (pruneSupabaseDataNotInLocal as ReturnType<typeof vi.fn>).mock
                .calls[0][1] as string[];
            expect(sections).toContain(StorageKey.AUTOGEAR_CONFIGS);
        });

        it('leaves cloud autogear configs alone when the file does not carry them', async () => {
            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.SHIPS]: JSON.stringify(SHIPS) });

            await waitFor(() => expect(pruneSupabaseDataNotInLocal).toHaveBeenCalled());
            const sections = (pruneSupabaseDataNotInLocal as ReturnType<typeof vi.fn>).mock
                .calls[0][1] as string[];
            expect(sections).not.toContain(StorageKey.AUTOGEAR_CONFIGS);
        });

        it('never prunes when the upload failed — a rejected upload must delete nothing', async () => {
            (reuploadLocalDataToSupabase as ReturnType<typeof vi.fn>).mockRejectedValue(
                new Error('PostgREST rejected the insert')
            );

            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.SHIPS]: JSON.stringify(SHIPS) });

            await waitFor(() => expect(reuploadLocalDataToSupabase).toHaveBeenCalled());
            expect(pruneSupabaseDataNotInLocal).not.toHaveBeenCalled();
        });

        // A section that failed to land locally must not reach the prune: the
        // prune compares the cloud against local state, so naming a section it
        // could not write would delete the very rows the backup carried.
        it('does not prune a section whose local write failed', async () => {
            (setInIndexedDB as ReturnType<typeof vi.fn>).mockRejectedValue(
                new Error('QuotaExceededError')
            );

            render(<BackupRestoreData />);
            await restoreFile({
                [StorageKey.SHIPS]: JSON.stringify(SHIPS),
                [StorageKey.INVENTORY]: JSON.stringify(GEAR),
            });

            await waitFor(() => expect(pruneSupabaseDataNotInLocal).toHaveBeenCalled());
            const sections = (pruneSupabaseDataNotInLocal as ReturnType<typeof vi.fn>).mock
                .calls[0][1] as string[];
            expect(sections).not.toContain(StorageKey.INVENTORY);
            expect(sections).toContain(StorageKey.SHIPS);
        });

        it('rejects a malformed inventory section instead of caching it', async () => {
            render(<BackupRestoreData />);
            await restoreFile({
                [StorageKey.SHIPS]: JSON.stringify(SHIPS),
                [StorageKey.INVENTORY]: JSON.stringify({ notAnArray: true }),
            });

            await waitFor(() => expect(pruneSupabaseDataNotInLocal).toHaveBeenCalled());
            expect(setInIndexedDB).not.toHaveBeenCalled();
            const sections = (pruneSupabaseDataNotInLocal as ReturnType<typeof vi.fn>).mock
                .calls[0][1] as string[];
            expect(sections).not.toContain(StorageKey.INVENTORY);
        });

        // Over-strict validation is its own data-loss path: a real backup whose
        // gear predates a field must still restore.
        it('accepts gear carrying unknown extra fields', async () => {
            const oddGear = [{ ...GEAR[0], somethingNewTheGameAdded: 42 }];

            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.INVENTORY]: JSON.stringify(oddGear) });

            await waitFor(() =>
                expect(setInIndexedDB).toHaveBeenCalledWith(inventoryCacheKey(PROFILE_ID), oddGear)
            );
        });

        it('leaves the cloud untouched when signed out', async () => {
            activeProfileId = null;
            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.SHIPS]: JSON.stringify(SHIPS) });

            await waitFor(() =>
                expect(localStorage.getItem(StorageKey.SHIPS)).toBe(JSON.stringify(SHIPS))
            );
            expect(reuploadLocalDataToSupabase).not.toHaveBeenCalled();
            expect(supabase.from).not.toHaveBeenCalled();
        });
    });

    // The restore names the sections its file carried; a section whose upload did not finish
    // must drop out of that list, or the prune reconciles the cloud to a local picture the
    // upload never wrote.
    describe('when a section does not fully upload', () => {
        beforeEach(() => {
            (reuploadLocalDataToSupabase as ReturnType<typeof vi.fn>).mockResolvedValue([
                StorageKey.SHIPS,
            ]);
        });

        it('leaves that section out of the prune', async () => {
            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.SHIPS]: JSON.stringify(SHIPS) });

            await waitFor(() => expect(pruneSupabaseDataNotInLocal).toHaveBeenCalled());
            expect(pruneSupabaseDataNotInLocal).toHaveBeenCalledWith(PROFILE_ID, []);
        });

        // Those sections are local-only afterwards, so a clean success sends the user away
        // believing the cloud has a copy it does not have.
        it('does not report a clean success', async () => {
            render(<BackupRestoreData />);
            await restoreFile({ [StorageKey.SHIPS]: JSON.stringify(SHIPS) });

            await waitFor(() => expect(pruneSupabaseDataNotInLocal).toHaveBeenCalled());
            expect(addNotification).toHaveBeenCalledWith(
                'warning',
                expect.stringContaining('could not be uploaded')
            );
            expect(addNotification).not.toHaveBeenCalledWith(
                'success',
                'Data restored and synced to cloud storage'
            );
        });
    });

    it('hands the wishlist in the file to the upload, and says how to retry it', async () => {
        const wishlist = [{ id: 'wish-1', name: 'Fast hull', filters: { slot: ['hull'] } }];
        vi.mocked(reuploadLocalDataToSupabase).mockResolvedValue([StorageKey.GEAR_WISHLIST]);
        render(<BackupRestoreData />);
        await restoreFile({ [StorageKey.GEAR_WISHLIST]: JSON.stringify(wishlist) });

        await waitFor(() =>
            expect(addNotification).toHaveBeenCalledWith(
                'warning',
                expect.stringContaining('Restore the same backup file again')
            )
        );
        expect(reuploadLocalDataToSupabase).toHaveBeenCalledWith(PROFILE_ID, {
            restoredWishlist: wishlist,
        });
    });

    it.each([
        ['a group that is not text', [{ id: 'x', name: 'x', filters: {}, group: 1 }]],
        ['no filters', [{ id: 'x', name: 'x' }]],
        ['a filter that is not a list', [{ id: 'x', name: 'x', filters: { slot: 'hull' } }]],
        ['no list at all', { id: 'x' }],
    ])('skips a wishlist with %s, locally and in the cloud', async (_, wishlist) => {
        localStorage.setItem(StorageKey.GEAR_WISHLIST, 'kept');
        render(<BackupRestoreData />);
        await restoreFile({
            [StorageKey.GEAR_WISHLIST]: JSON.stringify(wishlist),
            [StorageKey.SHIPS]: JSON.stringify(SHIPS),
        });

        await waitFor(() =>
            expect(reuploadLocalDataToSupabase).toHaveBeenCalledWith(PROFILE_ID, {
                restoredWishlist: [],
            })
        );
        expect(localStorage.getItem(StorageKey.GEAR_WISHLIST)).toBe('kept');
        expect(localStorage.getItem(StorageKey.SHIPS)).not.toBeNull();
        expect(addNotification).toHaveBeenCalledWith('error', expect.stringContaining('wishlist'));
    });

    describe('deleting the account', () => {
        const confirmDelete = async () => {
            localStorage.setItem(StorageKey.SHIPS, JSON.stringify(SHIPS));
            render(<BackupRestoreData />);
            // The last "Delete" is the account one.
            fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!);
            fireEvent.click(screen.getByRole('button', { name: 'Delete Account' }));
            await waitFor(() => expect(addNotification).toHaveBeenCalled());
        };

        it('keeps local data and reports the failure when the deletion is refused', async () => {
            (supabase.rpc as ReturnType<typeof vi.fn>).mockResolvedValue({
                error: { message: 'no' },
            });
            await confirmDelete();

            expect(addNotification).toHaveBeenCalledWith('error', expect.any(String));
            expect(addNotification).not.toHaveBeenCalledWith('success', expect.any(String));
            expect(localStorage.getItem(StorageKey.SHIPS)).not.toBeNull();
            expect(clearIndexedDBStorage).not.toHaveBeenCalled();
        });

        it('wipes local data once the account is gone', async () => {
            (supabase.rpc as ReturnType<typeof vi.fn>).mockResolvedValue({ error: null });
            await confirmDelete();

            expect(addNotification).toHaveBeenCalledWith('success', expect.any(String));
            expect(localStorage.getItem(StorageKey.SHIPS)).toBeNull();
            expect(clearIndexedDBStorage).toHaveBeenCalled();
        });

        it('signs out and says what is left when clearing this browser fails', async () => {
            vi.mocked(supabase.rpc).mockResolvedValue({ error: null } as never);
            vi.mocked(clearIndexedDBStorage).mockRejectedValueOnce(new Error('blocked'));
            await confirmDelete();

            await waitFor(() => expect(signOut).toHaveBeenCalled());
            expect(addNotification).toHaveBeenCalledWith(
                'warning',
                expect.stringContaining('Delete Local Storage')
            );
            expect(addNotification).not.toHaveBeenCalledWith('error', expect.any(String));
        });
    });
});
