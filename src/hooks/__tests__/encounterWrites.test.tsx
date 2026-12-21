// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useEncounterNotes } from '../useEncounterNotes';
import { fakeSupabase } from '../../__tests__/services/fakeSupabase';

vi.mock('../../config/supabase', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../useNotification', () => {
    const addNotification = vi.fn();
    return { useNotification: () => ({ addNotification }) };
});
vi.mock('../../contexts/ShipsContext', () => {
    const ships = [{ id: 's1', name: 'Valiant' }];
    return { useShips: () => ({ ships }) };
});
vi.mock('../../contexts/ActiveProfileProvider', () => ({
    useActiveProfile: () => ({ activeProfileId: 'user-1', profilesLoading: false }),
    PROFILE_SWITCH_EVENT: 'app:profile:switch',
}));

beforeEach(() => localStorage.clear());

describe('updating an encounter', () => {
    it.each([
        [true, 'Valiant'],
        [false, null],
    ])('with isPublic %s stores the ship name %s', async (isPublic, shipName) => {
        const ops = fakeSupabase({ encounter_notes: [], encounter_formations: [] });
        const view = renderHook(() => useEncounterNotes());
        await act(async () => {});
        await act(async () => {
            await view.result.current.updateEncounter({
                id: 'n1',
                name: 'Boss',
                createdAt: 1,
                isPublic,
                formation: [{ shipId: 's1', position: 'T1' }],
            });
        });
        const written = ops.find((op) => op.table === 'encounter_formations' && op.payload);
        expect(written?.payload).toEqual([
            expect.objectContaining({ ship_id: 's1', ship_name: shipName }),
        ]);
    });
});
