// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { LoadoutsPage } from '../LoadoutsPage';

const { notify, pending } = vi.hoisted(() => ({
    notify: vi.fn(),
    pending: { reject: (_: Error) => {} },
}));

vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../hooks/useLoadouts', () => ({
    useLoadouts: () => ({
        loadouts: [],
        teamLoadouts: [],
        loading: false,
        addLoadout: () => new Promise((_, reject) => (pending.reject = reject)),
    }),
}));
vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ inventory: [], getGearPiece: () => undefined }),
}));
vi.mock('../../../contexts/ShipsContext', () => ({ useShips: () => ({ ships: [] }) }));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: notify }),
}));
vi.mock('../../../components/loadout/LoadoutList', () => ({ LoadoutList: () => null }));
vi.mock('../../../components/loadout/LoadoutForm', () => ({
    LoadoutForm: (props: { onSubmit: (l: unknown) => void }) => (
        <button onClick={() => props.onSubmit({ name: 'n', shipId: 's', equipment: {} })}>
            submit
        </button>
    ),
}));

describe('LoadoutsPage saving', () => {
    it('claims no success for a save that fails', async () => {
        render(
            <HelmetProvider>
                <MemoryRouter>
                    <LoadoutsPage />
                </MemoryRouter>
            </HelmetProvider>
        );
        fireEvent.click(screen.getByText('submit'));
        expect(notify).not.toHaveBeenCalled();
        await act(async () => pending.reject(new Error('down')));
        expect(notify).not.toHaveBeenCalledWith('success', expect.anything());
    });
});
