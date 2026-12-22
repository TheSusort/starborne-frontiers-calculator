// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { EngineeringStatsForm } from '../EngineeringStatsForm';
import type { EngineeringStat } from '../../../types/stats';

vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));

const { saved, chooseRole } = vi.hoisted(() => ({
    saved: { stats: [] as EngineeringStat[] },
    /** Calls the Select's `onChange` directly: a native one stays silent on its current value. */
    chooseRole: { current: (_role: string): void => {} },
}));
vi.mock('../../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ engineeringStats: saved }),
}));
// The shared Select is a custom popover; a native one lets a test pick a role.
vi.mock('../../ui', async () => {
    const actual = await vi.importActual<object>('../../ui');
    return {
        ...actual,
        Select: (props: {
            value: string;
            onChange: (v: string) => void;
            options: { value: string; label: string }[];
        }) => {
            chooseRole.current = props.onChange;
            return (
                <select
                    aria-label="Ship Type"
                    value={props.value}
                    onChange={(e) => props.onChange(e.target.value)}
                >
                    {props.options.map((o) => (
                        <option key={o.value} value={o.value}>
                            {o.label}
                        </option>
                    ))}
                </select>
            );
        },
    };
});

const entry = (shipType: EngineeringStat['shipType']): EngineeringStat => ({
    shipType,
    stats: [{ name: 'attack', value: 7, type: 'percentage' }],
});
const role = () => screen.getByLabelText<HTMLSelectElement>('Ship Type').value;
const firstInput = () => screen.getAllByRole('spinbutton')[0];
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save engineering stats' }));

beforeEach(() => {
    saved.stats = [];
});

describe('EngineeringStatsForm', () => {
    it('keeps the chosen role and submits under it', () => {
        const onSubmit = vi.fn();
        render(<EngineeringStatsForm onSubmit={onSubmit} />);
        fireEvent.change(screen.getByLabelText('Ship Type'), { target: { value: 'DEFENDER' } });
        expect(role()).toBe('DEFENDER');
        fireEvent.change(firstInput(), { target: { value: '4' } });
        save();
        expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ shipType: 'DEFENDER' }));
    });

    it('starts on the first role that has no saved stats', () => {
        saved.stats = [entry('ATTACKER')];
        const onSubmit = vi.fn();
        render(<EngineeringStatsForm onSubmit={onSubmit} />);
        save();
        expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ shipType: 'DEFENDER' }));
    });

    it('cannot save once every role has stats', () => {
        saved.stats = ['ATTACKER', 'DEFENDER', 'SUPPORTER', 'DEBUFFER'].map((r) =>
            entry(r as EngineeringStat['shipType'])
        );
        const onSubmit = vi.fn();
        render(<EngineeringStatsForm onSubmit={onSubmit} />);
        save();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('shows the values of the entry being edited', () => {
        saved.stats = [entry('ATTACKER')];
        render(<EngineeringStatsForm initialStats={saved.stats[0]} onSubmit={vi.fn()} />);
        expect(role()).toBe('ATTACKER');
        expect(screen.getByDisplayValue('7')).toBeTruthy();
    });

    it('keeps what was typed when the current role is chosen again', () => {
        const onSubmit = vi.fn();
        render(<EngineeringStatsForm onSubmit={onSubmit} />);
        fireEvent.change(firstInput(), { target: { value: '4' } });
        act(() => chooseRole.current(role()));
        expect(firstInput()).toHaveValue(4);
    });

    it('saves an edited sub-role under its own role', () => {
        saved.stats = [entry('ATTACKER'), entry('DEBUFFER_BOMBER')];
        const onSubmit = vi.fn();
        render(<EngineeringStatsForm initialStats={saved.stats[1]} onSubmit={onSubmit} />);
        expect(role()).toBe('DEBUFFER_BOMBER');
        save();
        expect(onSubmit).toHaveBeenCalledWith({
            shipType: 'DEBUFFER_BOMBER',
            stats: saved.stats[1].stats,
        });
    });
});
