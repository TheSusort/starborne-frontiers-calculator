// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Checkbox } from '../Checkbox';
import { Dropdown } from '../Dropdown';
import { Select } from '../Select';
import { Modal } from '../layout/Modal';
import { Offcanvas } from '../layout/Offcanvas';

const key = (name: string, init: object = {}) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key: name, ...init });

describe('Checkbox', () => {
    it('toggles itself when another checkbox has the same label', () => {
        const first = vi.fn();
        const second = vi.fn();
        render(
            <>
                <Checkbox label="Public" checked={false} onChange={first} />
                <Checkbox label="Public" checked={false} onChange={second} />
            </>
        );
        fireEvent.click(screen.getAllByText('Public')[1]);
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledWith(true);
    });
});

describe('Dropdown', () => {
    const Menu = ({ onPick }: { onPick: () => void }) => (
        <Dropdown trigger={() => <span>Account</span>}>
            <Dropdown.Item onClick={onPick}>Profile</Dropdown.Item>
        </Dropdown>
    );

    it('opens from a real button and reports its state', () => {
        render(<Menu onPick={() => {}} />);
        const trigger = screen.getByRole('button', { name: 'Account' });
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(trigger);
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
    });

    it('closes after a choice and returns focus to the trigger', () => {
        const onPick = vi.fn();
        render(<Menu onPick={onPick} />);
        fireEvent.click(screen.getByRole('button', { name: 'Account' }));
        fireEvent.click(screen.getByText('Profile'));
        expect(onPick).toHaveBeenCalledTimes(1);
        expect(screen.queryByText('Profile')).toBeNull();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Account' }));
    });

    it('closes on Escape without closing the dialog around it', () => {
        const onClose = vi.fn();
        render(
            <Modal isOpen onClose={onClose} title="Outer">
                <Menu onPick={() => {}} />
            </Modal>
        );
        const trigger = screen.getByRole('button', { name: 'Account' });
        trigger.focus();
        fireEvent.click(trigger);
        key('Escape');
        expect(screen.queryByText('Profile')).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
        key('Escape');
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

const OPTIONS = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
    { value: 'c', label: 'Gamma' },
];

describe('Select', () => {
    const setup = (props: Partial<React.ComponentProps<typeof Select>> = {}) => {
        const onChange = vi.fn();
        render(<Select label="Stat" options={OPTIONS} value="a" onChange={onChange} {...props} />);
        return { onChange, trigger: screen.getByRole('combobox', { name: 'Stat' }) };
    };

    it('moves with the arrow keys and only changes the value on Enter', () => {
        const { onChange, trigger } = setup();
        trigger.focus();
        key('ArrowDown');
        key('ArrowDown');
        expect(onChange).not.toHaveBeenCalled();
        key('Enter');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('b');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(document.activeElement).toBe(trigger);
    });

    it('picks the first match with Enter from the search field', () => {
        const { onChange, trigger } = setup({ searchable: true });
        fireEvent.click(trigger);
        const search = screen.getByPlaceholderText('Search...');
        expect(document.activeElement).toBe(search);
        fireEvent.change(search, { target: { value: 'gam' } });
        key('Enter');
        expect(onChange).toHaveBeenCalledWith('c');
    });

    it('skips the "no selection" row when a search match is picked with Enter', () => {
        const { onChange, trigger } = setup({ searchable: true, noDefaultSelection: true });
        fireEvent.click(trigger);
        const search = screen.getByPlaceholderText('Search...');
        search.focus();
        fireEvent.change(search, { target: { value: 'bet' } });
        key('Enter');
        expect(onChange).toHaveBeenCalledWith('b');
    });

    it('leaves the value alone when Enter follows a search without matches', () => {
        const { onChange, trigger } = setup({ searchable: true });
        fireEvent.click(trigger);
        const search = screen.getByPlaceholderText('Search...');
        search.focus();
        fireEvent.change(search, { target: { value: 'zzz' } });
        key('Enter');
        expect(onChange).not.toHaveBeenCalled();
    });

    it('does not open when disabled', () => {
        const { trigger } = setup({ disabled: true });
        fireEvent.click(trigger);
        expect(screen.queryByRole('listbox')).toBeNull();
    });

    it('takes Escape for itself while open inside a dialog', () => {
        const onClose = vi.fn();
        render(
            <Modal isOpen onClose={onClose} title="Outer">
                <Select options={OPTIONS} value="a" onChange={() => {}} aria-label="Inner" />
            </Modal>
        );
        const trigger = screen.getByRole('combobox', { name: 'Inner' });
        trigger.focus();
        key('Enter');
        key('Escape');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('scrolls to the selected option once the list is on screen', () => {
        const scrolled: string[] = [];
        Element.prototype.scrollIntoView = function (this: Element) {
            scrolled.push(this.textContent ?? '');
        };
        const { trigger } = setup({ value: 'c' });
        fireEvent.click(trigger);
        expect(scrolled).toEqual(['Gamma']);
    });

    it('keeps Tab inside the dialog when it is the last control', () => {
        render(
            <Modal isOpen onClose={() => {}} title="Outer">
                <Select options={OPTIONS} value="a" onChange={() => {}} aria-label="Inner" />
            </Modal>
        );
        screen.getByRole('combobox', { name: 'Inner' }).focus();
        key('Enter');
        key('Tab');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close modal' }));
    });
});

describe('Modal', () => {
    const Harness = () => {
        const [outer, setOuter] = useState(false);
        const [inner, setInner] = useState(false);
        return (
            <>
                <button onClick={() => setOuter(true)}>open</button>
                <Modal isOpen={outer} onClose={() => setOuter(false)} title="Outer">
                    <button onClick={() => setInner(true)}>open inner</button>
                    <button>last</button>
                </Modal>
                <Modal isOpen={inner} onClose={() => setInner(false)} title="Inner" highZIndex>
                    <p>inner body</p>
                </Modal>
            </>
        );
    };

    const open = (name: string) => {
        const button = screen.getByText(name);
        button.focus();
        fireEvent.click(button);
        return button;
    };

    it('takes focus, keeps Tab inside, and gives focus back on close', () => {
        render(<Harness />);
        const opener = open('open');
        const dialog = screen.getByRole('dialog', { name: 'Outer' });
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect(document.activeElement).toBe(dialog);

        screen.getByText('last').focus();
        key('Tab');
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close modal' }));
        key('Tab', { shiftKey: true });
        expect(document.activeElement).toBe(screen.getByText('last'));

        key('Escape');
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('closes only the newest dialog on Escape', () => {
        render(<Harness />);
        open('open');
        open('open inner');
        key('Escape');
        expect(screen.queryByRole('dialog', { name: 'Inner' })).toBeNull();
        expect(screen.getByRole('dialog', { name: 'Outer' })).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByText('open inner'));
    });

    it('leaves focus on a field that asks for it', () => {
        render(
            <Modal isOpen onClose={() => {}} title="Form">
                <input aria-label="name" autoFocus />
            </Modal>
        );
        expect(document.activeElement).toBe(screen.getByLabelText('name'));
    });
});

describe('scroll position around an overlay', () => {
    const scrollTo = vi.fn();
    const at = (y: number) => {
        Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
        window.scrollTo = scrollTo;
        scrollTo.mockClear();
    };
    afterEach(() => {
        at(0);
        window.history.replaceState({}, '', '/');
    });

    const overlays: [string, (isOpen: boolean) => React.ReactElement][] = [
        [
            'Modal',
            (isOpen) => (
                <Modal isOpen={isOpen} onClose={() => {}} title="M">
                    body
                </Modal>
            ),
        ],
        [
            'Offcanvas',
            (isOpen) => (
                <Offcanvas isOpen={isOpen} onClose={() => {}}>
                    body
                </Offcanvas>
            ),
        ],
    ];

    it.each(overlays)('%s puts the page back where it was', (_, ui) => {
        at(900);
        const view = render(ui(true));
        view.rerender(ui(false));
        expect(scrollTo).toHaveBeenCalledTimes(1);
        expect(scrollTo).toHaveBeenCalledWith({ top: 900, behavior: 'instant' });
    });

    it.each(overlays)('%s leaves a page opened from it at its top', (_, ui) => {
        at(900);
        const view = render(ui(true));
        act(() => window.history.pushState({}, '', '/gear'));
        view.rerender(ui(false));
        expect(scrollTo).not.toHaveBeenCalled();
    });

    it.each(overlays)('%s does not scroll while it stays closed', (_, ui) => {
        at(900);
        render(ui(false));
        expect(scrollTo).not.toHaveBeenCalled();
    });
});
