// @vitest-environment jsdom
import React, { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePanel } from '../overlay';

const Panel: React.FC<{ onEscape: () => void }> = ({ onEscape }) => {
    const ref = useRef<HTMLDivElement>(null);
    usePanel(ref, onEscape);
    return <div ref={ref} tabIndex={-1} />;
};

/** A browser lets React render between two listeners of one key press, so the panel is gone before
 *  the event has gone on. `flushSync` does the same here. */
const Closing: React.FC = () => {
    const [open, setOpen] = useState(true);
    return open ? <Panel onEscape={() => flushSync(() => setOpen(false))} /> : null;
};

const reached = vi.fn();
afterEach(() => {
    window.removeEventListener('keydown', reached);
    reached.mockClear();
});

describe('usePanel', () => {
    it('keeps an Escape from the game even when it closes the panel', () => {
        window.addEventListener('keydown', reached);
        const { container } = render(<Closing />);
        const press = () =>
            document.body.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
            );
        press();
        expect(container.childElementCount).toBe(0);
        expect(reached).not.toHaveBeenCalled();
        // With the panel gone the key is the game's again.
        press();
        expect(reached).toHaveBeenCalledTimes(1);
    });
});
