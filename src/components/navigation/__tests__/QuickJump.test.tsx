// @vitest-environment jsdom
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { NAVIGATION_LINKS } from '../../../constants/navigation';

vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ ships: [{ id: 's1', name: 'Meiying', level: 60 }] }),
}));

import { QuickJump } from '../QuickJump';

const Harness = () => {
    const [isOpen, setIsOpen] = useState(false);
    const { pathname, search } = useLocation();
    return (
        <>
            <output data-testid="location">{pathname + search}</output>
            <QuickJump
                isOpen={isOpen}
                onOpenChange={setIsOpen}
                navigationLinks={NAVIGATION_LINKS}
            />
        </>
    );
};

const renderAt = (path: string) =>
    render(
        <MemoryRouter initialEntries={[path]}>
            <Harness />
        </MemoryRouter>
    );
const shortcut = (init: object) => fireEvent.keyDown(document.body, { key: 'k', ...init });
const input = () => screen.getByRole('combobox');
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const options = () => screen.queryAllByRole('option').map((o) => o.firstChild?.textContent);
const location = () => screen.getByTestId('location').textContent;

describe('QuickJump', () => {
    beforeEach(() => {
        window.scrollTo = vi.fn();
    });

    it.each([{ metaKey: true }, { ctrlKey: true }])('opens and closes with %o', (modifier) => {
        renderAt('/gear');
        shortcut({});
        expect(screen.queryByRole('dialog')).toBeNull();
        shortcut(modifier);
        expect(document.activeElement).toBe(input());
        shortcut(modifier);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('goes to the best match on Enter, closes, and starts empty next time', () => {
        renderAt('/gear');
        shortcut({ metaKey: true });
        type('mei');
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(location()).toBe('/ships/s1');
        expect(screen.queryByRole('dialog')).toBeNull();
        shortcut({ metaKey: true });
        expect((input() as HTMLInputElement).value).toBe('');
    });

    it('moves with the arrow keys and wraps around', () => {
        renderAt('/gear');
        shortcut({ metaKey: true });
        type('mei');
        expect(options()).toEqual(['Meiying', 'Autogear Meiying']);
        fireEvent.keyDown(input(), { key: 'ArrowUp' });
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(location()).toBe('/autogear?shipId=s1');
    });

    it('does not open over another dialog', () => {
        renderAt('/gear');
        const other = document.body.appendChild(document.createElement('div'));
        other.setAttribute('aria-modal', 'true');
        shortcut({ metaKey: true });
        expect(screen.queryByRole('combobox')).toBeNull();
        other.remove();
        shortcut({ metaKey: true });
        expect(input()).toBeTruthy();
    });

    it('goes to the clicked result', () => {
        renderAt('/gear');
        shortcut({ metaKey: true });
        type('hit dec');
        fireEvent.click(screen.getByRole('option'));
        expect(location()).toBe('/damage-deconstruction');
    });

    it('says so when nothing matches, and Enter does nothing', () => {
        renderAt('/gear');
        shortcut({ metaKey: true });
        type('zzz');
        expect(screen.getByText('No page or ship matches.')).toBeTruthy();
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(location()).toBe('/gear');
    });

    it('does not offer autogear for a ship while already on the autogear page', () => {
        renderAt('/autogear');
        shortcut({ metaKey: true });
        type('mei');
        expect(options()).toEqual(['Meiying']);
    });
});
