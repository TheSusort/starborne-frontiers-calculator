// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Ship } from '../../types/ship';
// vi.mock calls below are hoisted above these imports, so the page import is safe here.
import SimulatorPage from '../SimulatorPage';
import { SETUP_STORAGE_KEYS } from '../../utils/simulator/setupStorage';
import { SQUAD_LEADER_STORAGE_KEYS } from '../../utils/simulator/squadLeaderSelection';

const fakeShip = { id: 'fake-ship', name: 'Fake' } as unknown as Ship;
const { catalogue } = vi.hoisted(() => ({
    catalogue: {
        error: null as string | null,
        loading: false,
        ships: [] as { id: string; name: string }[],
        getAscensionStats: () => undefined,
    },
}));

// Stands in for the real board: exposes the two callbacks the page drives and renders the ship
// ids it was handed, so a restored board is observable.
vi.mock('../../components/simulator/PlacementBoard', () => ({
    default: ({
        title,
        formation,
        onSelectPosition,
        onPickShip,
        onRemoveShip,
    }: {
        title: string;
        formation: { shipId: string }[];
        onSelectPosition: (p: 'T1') => void;
        onPickShip: (s: Ship) => void;
        onRemoveShip: (p: 'T1') => void;
    }) => (
        <div>
            <button onClick={() => onSelectPosition('T1')}>select {title}</button>
            <button onClick={() => onPickShip(fakeShip)}>pick {title}</button>
            <button onClick={() => onRemoveShip('T1')}>remove {title}</button>
            <span data-testid={`formation-${title}`}>
                {formation.map((entry) => entry.shipId).join(',')}
            </span>
        </div>
    ),
}));

vi.mock('../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../components/seo/Seo', () => ({ default: () => null }));
vi.mock('../../contexts/ShipsContext', () => ({
    useShips: () => ({
        ships: [fakeShip, ...catalogue.ships],
        getShipById: (id: string) => [fakeShip, ...catalogue.ships].find((s) => s.id === id),
    }),
}));
vi.mock('../../hooks/useShipsData', () => ({
    useShipsData: () => catalogue,
}));
vi.mock('../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ getGearPiece: () => undefined }),
}));
vi.mock('../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ getEngineeringStatsForShipType: () => undefined }),
}));
vi.mock('../../utils/ship/combatStats', () => ({
    shipFinalStats: () => ({}),
    combatStatsFromShip: () => ({}),
}));

const renderPage = () =>
    render(
        <MemoryRouter>
            <SimulatorPage />
        </MemoryRouter>
    );

beforeEach(() => {
    localStorage.clear();
    Object.assign(catalogue, { error: null, loading: false, ships: [] });
});

describe('SimulatorPage setup autosave', () => {
    it('brings both boards back on a remount, without the user saving anything', async () => {
        const first = renderPage();
        fireEvent.click(screen.getByText(/select Your Team/i));
        fireEvent.click(screen.getByText(/pick Your Team/i));
        fireEvent.click(screen.getByText(/select Enemy Team/i));
        fireEvent.click(screen.getByText(/pick Enemy Team/i));

        await waitFor(() =>
            expect(localStorage.getItem(SETUP_STORAGE_KEYS.autosave)).not.toBeNull()
        );
        first.unmount();

        renderPage();
        await waitFor(() =>
            expect(screen.getByTestId('formation-Your Team (1)')).toHaveTextContent('fake-ship')
        );
        expect(screen.getByTestId('formation-Enemy Team (1)')).toHaveTextContent('fake-ship');
    });

    it('leaves out a ship that no longer resolves and says how many it skipped', async () => {
        localStorage.setItem(
            SETUP_STORAGE_KEYS.autosave,
            JSON.stringify({
                version: 1,
                name: '(autosave)',
                playerBoard: { T1: { shipId: fakeShip.id }, M2: { shipId: 'deleted-ship' } },
                enemyBoard: {},
                seed: 1,
                runCount: 1,
                savedAt: 1,
            })
        );

        renderPage();
        expect(screen.getByTestId('formation-Your Team (1)')).toHaveTextContent('fake-ship');
        expect(await screen.findByText(/could no longer be found/i)).toHaveTextContent(/^1 ship /);
    });

    it('does not overwrite a stored setup whose ships all failed to resolve', async () => {
        const stored = {
            version: 1,
            name: '(autosave)',
            playerBoard: { T1: { shipId: 'not-loaded-yet' } },
            enemyBoard: {},
            seed: 1,
            runCount: 1,
            savedAt: 1,
        };
        localStorage.setItem(SETUP_STORAGE_KEYS.autosave, JSON.stringify(stored));

        renderPage();
        expect(await screen.findByText(/could no longer be found/i)).toBeInTheDocument();
        // Long enough for the debounced write to have fired had it been allowed to.
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(JSON.parse(localStorage.getItem(SETUP_STORAGE_KEYS.autosave) ?? 'null')).toEqual(
            stored
        );
    });

    it.each([
        ['keeps', 'offline', true],
        ['drops', null, false],
    ])(
        '%s a missing ship in the stored setup when the catalogue error is %s',
        async (_, error, kept) => {
            catalogue.error = error;
            localStorage.setItem(
                SETUP_STORAGE_KEYS.autosave,
                JSON.stringify({
                    version: 1,
                    name: '(autosave)',
                    playerBoard: { T1: { shipId: fakeShip.id }, M2: { shipId: 'late-ship' } },
                    enemyBoard: {},
                    seed: 1,
                    runCount: 1,
                    savedAt: 1,
                })
            );
            renderPage();
            expect(
                await screen.findByText(/could (no longer be found|not be loaded)/i)
            ).toBeInTheDocument();
            await new Promise((resolve) => setTimeout(resolve, 400));
            const board = JSON.parse(localStorage.getItem(SETUP_STORAGE_KEYS.autosave) ?? '{}');
            expect('M2' in board.playerBoard).toBe(kept);
        }
    );

    it('puts missing ships back when their source recovers, and keeps edits made meanwhile', async () => {
        catalogue.error = 'offline';
        const stored = {
            version: 1,
            name: '(autosave)',
            playerBoard: { M2: { shipId: 'late-ship' }, B1: { shipId: fakeShip.id } },
            enemyBoard: {},
            seed: 1,
            runCount: 1,
            savedAt: 1,
        };
        localStorage.setItem(SETUP_STORAGE_KEYS.autosave, JSON.stringify(stored));
        const saved = () =>
            JSON.parse(
                localStorage.getItem(SETUP_STORAGE_KEYS.autosave) ?? 'null'
            ) as typeof stored;
        const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 400)));
        const page = () => (
            <MemoryRouter>
                <SimulatorPage />
            </MemoryRouter>
        );
        const { rerender } = render(page());
        expect(await screen.findByText(/not autosaved until your ships load/i)).toBeInTheDocument();
        fireEvent.click(screen.getByText(/select Your Team/i));
        fireEvent.click(screen.getByText(/pick Your Team/i));
        await wait();
        expect(saved()).toEqual(stored);

        // A retry clears the error before its ships arrive.
        Object.assign(catalogue, { error: null, loading: true });
        rerender(page());
        await wait();
        expect(saved()).toEqual(stored);

        Object.assign(catalogue, {
            loading: false,
            ships: [{ id: 'late-ship', name: 'Unit' }],
        });
        rerender(page());
        await wait();
        expect(Object.keys(saved().playerBoard).sort()).toEqual(['B1', 'M2', 'T1']);
        expect(screen.queryByText(/not autosaved/i)).toBeNull();
    });
});

describe('SimulatorPage boss setups', () => {
    it('loads a stored boss on its anchor and drops one stored anywhere else', async () => {
        const stored = (cell: string) =>
            JSON.stringify({
                version: 1,
                name: '(autosave)',
                playerBoard: { T1: { shipId: fakeShip.id } },
                enemyBoard: { [cell]: { shipId: 'boss:fenri:32' } },
                seed: 1,
                runCount: 1,
                savedAt: 1,
            });
        localStorage.setItem(SETUP_STORAGE_KEYS.autosave, stored('M1'));
        const anchored = renderPage();
        expect(screen.getByTestId('formation-Enemy Team (1)')).toHaveTextContent('boss:fenri:32');
        anchored.unmount();

        localStorage.setItem(SETUP_STORAGE_KEYS.autosave, stored('T3'));
        renderPage();
        expect(screen.getByTestId('formation-Enemy Team')).toHaveTextContent(/^$/);
    });

    it('neither saves nor drops the hidden enemy leader while a boss is loaded', async () => {
        const leader = { faction: 'ATLAS_SYNDICATE', name: 'Intern', stage: 1 };
        localStorage.setItem(SQUAD_LEADER_STORAGE_KEYS.enemy, JSON.stringify(leader));
        localStorage.setItem(
            SETUP_STORAGE_KEYS.autosave,
            JSON.stringify({
                version: 1,
                name: '(autosave)',
                playerBoard: { T1: { shipId: fakeShip.id } },
                // A boss setup is saved without an enemy leader.
                enemyBoard: { M1: { shipId: 'boss:fenri:32' } },
                seed: 7,
                runCount: 1,
                savedAt: 1,
            })
        );
        renderPage();
        expect(screen.getByTestId('formation-Enemy Team (1)')).toHaveTextContent('boss:fenri:32');
        await waitFor(() =>
            expect(
                JSON.parse(localStorage.getItem(SETUP_STORAGE_KEYS.autosave) ?? 'null').savedAt
            ).not.toBe(1)
        );
        const written = JSON.parse(localStorage.getItem(SETUP_STORAGE_KEYS.autosave) ?? 'null');
        expect(written.enemyBoard).toEqual({ M1: { shipId: 'boss:fenri:32' } });
        expect(written.enemySquadLeader).toBeUndefined();
        expect(JSON.parse(localStorage.getItem(SQUAD_LEADER_STORAGE_KEYS.enemy) ?? 'null')).toEqual(
            leader
        );
    });
});

describe('SimulatorPage named setups', () => {
    it('saves the current boards under a name and loads them back', async () => {
        renderPage();
        fireEvent.click(screen.getByText(/select Your Team/i));
        fireEvent.click(screen.getByText(/pick Your Team/i));
        expect(screen.getByTestId('formation-Your Team (1)')).toHaveTextContent('fake-ship');

        fireEvent.change(screen.getByLabelText(/setup name/i), { target: { value: 'Wave 3' } });
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
        await waitFor(() => expect(localStorage.getItem(SETUP_STORAGE_KEYS.saved)).not.toBeNull());

        // The board must actually be EMPTY before the load, or the final assertion passes
        // whether or not loading does anything.
        fireEvent.click(screen.getByText(/remove Your Team/i));
        expect(screen.getByTestId('formation-Your Team')).toHaveTextContent('');

        fireEvent.click(screen.getByRole('combobox', { name: /saved setups/i }));
        fireEvent.click(screen.getByRole('option', { name: 'Wave 3' }));
        fireEvent.click(screen.getByRole('button', { name: /load/i }));
        expect(screen.getByTestId('formation-Your Team (1)')).toHaveTextContent('fake-ship');
    });
});
