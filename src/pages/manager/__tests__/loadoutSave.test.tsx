// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { LoadoutsPage } from '../LoadoutsPage';

const { notify, pending, remove, saved } = vi.hoisted(() => ({
    saved: { loadouts: [] as unknown[], teamLoadouts: [] as unknown[] },
    notify: vi.fn(),
    remove: vi.fn(() => Promise.resolve()),
    pending: { reject: (_: Error) => {} },
}));

vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../hooks/useLoadouts', () => ({
    useLoadouts: () => ({
        ...saved,
        loading: false,
        deleteLoadout: remove,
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
vi.mock('../../../components/loadout/LoadoutList', () => ({
    LoadoutList: (props: {
        loadouts: unknown[];
        onDelete: (id: string) => void;
        onEdit: (loadout: unknown) => void;
    }) => (
        <>
            <button onClick={() => props.onDelete('l1')}>delete l1</button>
            <button onClick={() => props.onEdit(props.loadouts[0])}>edit loadout</button>
        </>
    ),
}));
vi.mock('../../../components/loadout/TeamLoadoutCard', () => ({
    TeamLoadoutCard: (props: { teamLoadout: unknown; onEdit: (loadout: unknown) => void }) => (
        <button onClick={() => props.onEdit(props.teamLoadout)}>edit team</button>
    ),
}));
vi.mock('../../../components/loadout/TeamLoadoutForm', () => ({
    TeamLoadoutForm: ({ initialValues }: { initialValues?: unknown }) => (
        <p data-testid="form">{JSON.stringify(initialValues)}</p>
    ),
}));
vi.mock('../../../components/loadout/LoadoutForm', () => ({
    LoadoutForm: (props: { onSubmit: (l: unknown) => void; initialValues?: unknown }) => (
        <>
            <p data-testid="form">{JSON.stringify(props.initialValues)}</p>
            <button onClick={() => props.onSubmit({ name: 'n', shipId: 's', equipment: {} })}>
                submit
            </button>
        </>
    ),
}));

const page = () => (
    <HelmetProvider>
        <MemoryRouter>
            <LoadoutsPage />
        </MemoryRouter>
    </HelmetProvider>
);
const renderPage = () => render(page());

describe('LoadoutsPage editing', () => {
    it('hands the form gear saved from the card while the form is open', () => {
        window.scrollTo = vi.fn();
        const save = (weapon: string) => {
            const equipment = { weapon };
            saved.loadouts = [{ id: 'l', name: 'L', shipId: 's', equipment }];
            saved.teamLoadouts = [
                { id: 't', name: 'T', shipLoadouts: [{ position: 1, shipId: 's', equipment }] },
            ];
        };
        save('first');
        const { rerender } = renderPage();
        fireEvent.click(screen.getByText('edit loadout'));
        expect(screen.getByTestId('form')).toHaveTextContent('first');
        save('second');
        rerender(page());
        expect(screen.getByTestId('form')).toHaveTextContent('second');

        fireEvent.click(screen.getByText('Team Loadouts'));
        fireEvent.click(screen.getByText('edit team'));
        expect(screen.getByTestId('form')).toHaveTextContent('second');
        save('third');
        rerender(page());
        expect(screen.getByTestId('form')).toHaveTextContent('third');
    });
});

describe('LoadoutsPage deleting', () => {
    it('deletes only after the player confirms', () => {
        renderPage();
        fireEvent.click(screen.getByText('delete l1'));
        expect(remove).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(remove).toHaveBeenCalledWith('l1');
    });
});

describe('LoadoutsPage saving', () => {
    it('claims no success for a save that fails', async () => {
        renderPage();
        fireEvent.click(screen.getByText('submit'));
        expect(notify).not.toHaveBeenCalled();
        await act(async () => pending.reject(new Error('down')));
        expect(notify).not.toHaveBeenCalledWith('success', expect.anything());
    });
});
