// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LoadoutForm } from '../LoadoutForm';
import { TeamLoadoutForm } from '../TeamLoadoutForm';
import type { Ship } from '../../../types/ship';

vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));

const ship = (id: string) => ({ id, name: id, equipment: { weapon: `${id}-now` } }) as Ship;
const other = ship('other');
vi.mock('../../ship/ShipSelector', () => ({
    ShipSelector: ({ onSelect }: { onSelect: (ship: Ship) => void }) => (
        <button type="button" onClick={() => onSelect(other)}>
            choose other
        </button>
    ),
}));

const REPLACE = /Replace the saved gear/;

describe('editing a loadout', () => {
    const edit = () => {
        const onSubmit = vi.fn();
        render(
            <LoadoutForm
                onSubmit={onSubmit}
                existingNames={[]}
                initialValues={{
                    name: 'Arena',
                    ship: ship('a'),
                    equipment: { weapon: 'a-saved' },
                }}
            />
        );
        return () => {
            fireEvent.click(screen.getByRole('button', { name: 'Save loadout' }));
            return onSubmit.mock.calls[0][0];
        };
    };

    it('keeps the saved gear when only the name changes', () => {
        const save = edit();
        fireEvent.change(screen.getByLabelText('Loadout Name'), { target: { value: 'Raid' } });
        expect(save()).toEqual({ name: 'Raid', shipId: 'a', equipment: { weapon: 'a-saved' } });
    });

    it('saves the current gear when asked to', () => {
        const save = edit();
        fireEvent.click(screen.getByLabelText(REPLACE));
        expect(save().equipment).toEqual({ weapon: 'a-now' });
    });

    it('takes the gear of a newly chosen ship', () => {
        const save = edit();
        fireEvent.click(screen.getByText('choose other'));
        expect(screen.queryByLabelText(REPLACE)).toBeNull();
        expect(save()).toMatchObject({ shipId: 'other', equipment: { weapon: 'other-now' } });
    });
});

describe('editing a team loadout', () => {
    it('keeps the saved gear of the ships that stay', () => {
        const onSubmit = vi.fn();
        render(
            <TeamLoadoutForm
                onSubmit={onSubmit}
                existingNames={[]}
                initialValues={{
                    name: 'Team',
                    ships: [ship('a'), ship('b')],
                    shipLoadouts: [
                        { position: 1, shipId: 'a', equipment: { weapon: 'a-saved' } },
                        { position: 2, shipId: 'b', equipment: { weapon: 'b-saved' } },
                    ],
                }}
            />
        );
        fireEvent.click(screen.getAllByText('choose other')[1]);
        fireEvent.click(screen.getByRole('button', { name: 'Save team loadout' }));
        expect(onSubmit.mock.calls[0][0].shipLoadouts).toEqual([
            { position: 1, shipId: 'a', equipment: { weapon: 'a-saved' } },
            { position: 2, shipId: 'other', equipment: { weapon: 'other-now' } },
        ]);
    });

    it('stops at a piece two ships would share, and keeps the form filled in', () => {
        const onSubmit = vi.fn();
        render(
            <TeamLoadoutForm
                onSubmit={onSubmit}
                existingNames={[]}
                initialValues={{
                    name: 'Team',
                    ships: [ship('a'), ship('b')],
                    shipLoadouts: [
                        { position: 1, shipId: 'a', equipment: { weapon: 'other-now' } },
                        { position: 2, shipId: 'b', equipment: { weapon: 'b-saved' } },
                    ],
                }}
            />
        );
        const save = () =>
            fireEvent.click(screen.getByRole('button', { name: 'Save team loadout' }));
        fireEvent.click(screen.getAllByText('choose other')[1]);
        save();
        expect(onSubmit).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent(/same piece of gear/);
        expect(screen.getByLabelText('Team Loadout Name')).toHaveValue('Team');

        fireEvent.click(screen.getByLabelText(REPLACE));
        expect(screen.queryByRole('alert')).toBeNull();
        save();
        expect(onSubmit.mock.calls[0][0].shipLoadouts).toEqual([
            { position: 1, shipId: 'a', equipment: { weapon: 'a-now' } },
            { position: 2, shipId: 'other', equipment: { weapon: 'other-now' } },
        ]);
    });
});
