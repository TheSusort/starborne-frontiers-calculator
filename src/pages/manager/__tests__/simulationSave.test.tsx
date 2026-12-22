// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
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
        onResetChanges: () => void;
    }) => (
        <>
            <p data-testid="gear">{JSON.stringify(props.temporaryGear)}</p>
            <p data-testid="changed">{String(props.hasChanges)}</p>
            <button onClick={() => props.onRemoveGear('weapon')}>remove weapon</button>
            <button onClick={props.onSaveChanges}>save gear</button>
            <button onClick={props.onResetChanges}>reset gear</button>
        </>
    ),
}));
vi.mock('../../../components/simulation/ImplantTesting', () => ({
    ImplantTesting: (props: {
        temporaryImplants: Record<string, string>;
        onRemoveImplant: (s: string) => void;
        onSaveChanges: () => void;
    }) => (
        <>
            <p data-testid="implants">{JSON.stringify(props.temporaryImplants)}</p>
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

    // As the writers do: the ship shows the change, then the write is refused and it is put back.
    it.each([
        {
            kind: 'gear' as const,
            writer: 'removeGear' as const,
            remove: 'remove weapon',
            save: 'save gear',
            shown: { equipment: { hull: 'h1' } },
            draft: '{"hull":"h1"}',
        },
        {
            kind: 'implants' as const,
            writer: 'removeImplant' as const,
            remove: 'remove major',
            save: 'save implants',
            shown: { implants: { implant_alpha: 'i2' } },
            draft: '{"implant_alpha":"i2"}',
        },
    ])(
        'keeps the $kind draft when the ship shows the change before the write is refused',
        async ({ kind, writer, remove, save, shown, draft }) => {
            let refuse!: () => void;
            ctx[writer].mockImplementationOnce(
                () => new Promise((_, reject) => (refuse = () => reject(new Error('down'))))
            );
            const view = render(tree());
            fireEvent.click(screen.getByText(remove));
            fireEvent.click(screen.getByText(save));
            fleet.ships = [{ ...ship('a'), ...shown }, ship('b')];
            view.rerender(tree());
            fleet.ships = [ship('a'), ship('b')];
            view.rerender(tree());
            await act(async () => refuse());

            expect(screen.getByTestId(kind)).toHaveTextContent(draft);
        }
    );

    it('follows the ship again after a save or a reset', async () => {
        const view = render(tree());
        const shipWears = (equipment: Record<string, string>) => {
            fleet.ships = [{ ...ship('a'), equipment }, ship('b')];
            view.rerender(tree());
        };
        fireEvent.click(screen.getByText('remove weapon'));
        fireEvent.click(screen.getByText('save gear'));
        shipWears({ hull: 'h1' });
        await waitFor(() => expect(notify).toHaveBeenCalledWith('success', expect.anything()));
        shipWears({ weapon: 'w2', hull: 'h2' });
        expect(screen.getByTestId('gear')).toHaveTextContent('{"weapon":"w2","hull":"h2"}');

        fireEvent.click(screen.getByText('remove weapon'));
        shipWears({ weapon: 'w3', hull: 'h3' });
        expect(screen.getByTestId('gear')).toHaveTextContent('{"hull":"h2"}');
        fireEvent.click(screen.getByText('reset gear'));
        shipWears({ hull: 'h4' });
        expect(screen.getByTestId('gear')).toHaveTextContent('{"hull":"h4"}');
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
