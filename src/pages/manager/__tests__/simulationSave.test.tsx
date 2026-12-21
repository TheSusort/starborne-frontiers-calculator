// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { SimulationPage } from '../SimulationPage';
import type { Ship } from '../../../types/ship';

const { calls, notify, ctx, fleet } = vi.hoisted(() => {
    const calls: string[] = [];
    const record = (name: string) =>
        vi.fn((...args: unknown[]) => {
            calls.push(`${name} ${JSON.stringify(args)}`);
            return Promise.resolve();
        });
    return {
        calls,
        notify: vi.fn(),
        fleet: {
            ships: [] as unknown[],
        },
        ctx: {
            updateShip: record('updateShip'),
            equipMultipleGear: record('equipMultipleGear'),
            removeGear: record('removeGear'),
            equipImplant: record('equipImplant'),
            removeImplant: record('removeImplant'),
        },
    };
});

const ship = (id: string) =>
    ({
        id,
        name: id,
        type: 'ATTACKER',
        baseStats: {},
        equipment: { weapon: 'w1', hull: 'h1' },
        implants: { implant_major: 'i1', implant_alpha: 'i2' },
        refits: [],
    }) as unknown as Ship;

vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({
        ...ctx,
        getShipById: (id: string) => (fleet.ships as Ship[]).find((s) => s.id === id),
    }),
}));
vi.mock('../../../contexts/InventoryProvider', () => ({
    useInventory: () => ({ inventory: [], getGearPiece: () => undefined }),
}));
vi.mock('../../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ getEngineeringStatsForShipType: () => undefined }),
}));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: notify }),
}));
vi.mock('../../../components/ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../components/stats/StatList', () => ({ StatList: () => null }));
vi.mock('../../../components/gear/GearInventory', () => ({ GearInventory: () => null }));
vi.mock('../../../components/simulation/SimulationSettings', () => ({
    SimulationSettings: (props: { selectedShip: Ship | null; onShipSelect: (s: Ship) => void }) => (
        <>
            <p data-testid="selected">{props.selectedShip?.id}</p>
            <button onClick={() => props.onShipSelect((fleet.ships as Ship[])[1])}>pick b</button>
        </>
    ),
}));
vi.mock('../../../components/simulation/GearTesting', () => ({
    GearTesting: (props: {
        temporaryGear: Record<string, string>;
        hasChanges: boolean;
        onRemoveGear: (s: string) => void;
        onSaveChanges: () => void;
    }) => (
        <>
            <p data-testid="gear">{JSON.stringify(props.temporaryGear)}</p>
            <p data-testid="changed">{String(props.hasChanges)}</p>
            <button onClick={() => props.onRemoveGear('weapon')}>remove weapon</button>
            <button onClick={props.onSaveChanges}>save gear</button>
        </>
    ),
}));
vi.mock('../../../components/simulation/ImplantTesting', () => ({
    ImplantTesting: (props: {
        onRemoveImplant: (s: string) => void;
        onSaveChanges: () => void;
    }) => (
        <>
            <button onClick={() => props.onRemoveImplant('implant_major')}>remove major</button>
            <button onClick={props.onSaveChanges}>save implants</button>
        </>
    ),
}));

const Links = () => {
    const navigate = useNavigate();
    return (
        <>
            <button onClick={() => void navigate('/simulation')}>plain link</button>
            <button onClick={() => void navigate(-1)}>back</button>
        </>
    );
};

const tree = () => (
    <HelmetProvider>
        <MemoryRouter initialEntries={['/simulation?shipId=a']}>
            <Links />
            <SimulationPage />
        </MemoryRouter>
    </HelmetProvider>
);

beforeEach(() => {
    calls.length = 0;
    notify.mockClear();
    fleet.ships = [ship('a'), ship('b')];
});

describe('SimulationPage saving', () => {
    it('unequips an emptied gear slot and writes no empty gear id', async () => {
        render(tree());
        fireEvent.click(screen.getByText('remove weapon'));
        fireEvent.click(screen.getByText('save gear'));

        await waitFor(() => expect(notify).toHaveBeenCalledWith('success', expect.anything()));
        expect(calls).toEqual(['removeGear ["a","weapon"]']);
    });

    it('removes an emptied implant slot through the implant writer', async () => {
        render(tree());
        fireEvent.click(screen.getByText('remove major'));
        fireEvent.click(screen.getByText('save implants'));

        await waitFor(() => expect(notify).toHaveBeenCalledWith('success', expect.anything()));
        expect(calls).toEqual(['removeImplant ["a","implant_major"]']);
    });

    it('reports no success when the write fails', async () => {
        ctx.removeGear.mockImplementationOnce(() => Promise.reject(new Error('down')));
        render(tree());
        fireEvent.click(screen.getByText('remove weapon'));
        fireEvent.click(screen.getByText('save gear'));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(notify).not.toHaveBeenCalledWith('success', expect.anything());
    });

    it('keeps the draft when a save fails partway', async () => {
        // As the writers do: the ship is updated, then the write is refused.
        ctx.removeGear.mockImplementationOnce(() => {
            fleet.ships = [{ ...ship('a'), equipment: { hull: 'h1', sensor: 's1' } }, ship('b')];
            return Promise.reject(new Error('down'));
        });
        const view = render(tree());
        fireEvent.click(screen.getByText('remove weapon'));
        fireEvent.click(screen.getByText('save gear'));
        await new Promise((resolve) => setTimeout(resolve, 0));
        view.rerender(tree());

        expect(screen.getByTestId('gear')).toHaveTextContent('{"hull":"h1"}');
        expect(screen.getByTestId('changed')).toHaveTextContent('true');
    });

    it('follows the ship while the draft is untouched', () => {
        const view = render(tree());
        fleet.ships = [{ ...ship('a'), equipment: { hull: 'h2' } }, ship('b')];
        view.rerender(tree());

        expect(screen.getByTestId('gear')).toHaveTextContent('{"hull":"h2"}');
        expect(screen.getByTestId('changed')).toHaveTextContent('false');
    });

    it('selects the ship in the URL again after going back to it', () => {
        render(tree());
        fireEvent.click(screen.getByText('pick b'));
        fireEvent.click(screen.getByText('plain link'));
        expect(screen.getByTestId('selected').textContent).toBe('b');
        fireEvent.click(screen.getByText('back'));

        expect(screen.getByTestId('selected').textContent).toBe('a');
    });

    it('keeps the ship picked by hand when the fleet changes', () => {
        const view = render(tree());
        fireEvent.click(screen.getByText('pick b'));
        fleet.ships = [ship('a'), ship('b')];
        view.rerender(tree());

        expect(screen.getByTestId('selected').textContent).toBe('b');
    });
});
