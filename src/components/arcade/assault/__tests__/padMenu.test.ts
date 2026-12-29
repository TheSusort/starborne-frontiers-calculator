// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pressMenuKey } from '../padMenu';

const keys: string[] = [];
const listen = (e: KeyboardEvent) => keys.push(`${e.type} ${e.key}`);
const clicked = vi.fn();

function button(launches = false) {
    const el = document.createElement('button');
    if (launches) el.dataset.launches = 'true';
    el.addEventListener('click', clicked);
    document.body.appendChild(el);
    el.focus();
}

beforeEach(() => {
    window.addEventListener('keydown', listen);
    window.addEventListener('keyup', listen);
});
afterEach(() => {
    window.removeEventListener('keydown', listen);
    window.removeEventListener('keyup', listen);
    document.body.replaceChildren();
    keys.length = 0;
    clicked.mockClear();
});

describe('pressMenuKey', () => {
    it('sends a key down and up, so nothing stays held', () => {
        pressMenuKey('ArrowRight');
        expect(keys).toEqual(['keydown ArrowRight', 'keyup ArrowRight']);
    });

    it('presses the button in focus on Enter', () => {
        button();
        pressMenuKey('Enter', vi.fn());
        expect(clicked).toHaveBeenCalledOnce();
        expect(keys).toEqual([]);
    });

    it('leaves Enter to the panel on the selected ship, which launches', () => {
        button(true);
        pressMenuKey('Enter');
        expect(clicked).not.toHaveBeenCalled();
        expect(keys).toEqual(['keydown Enter', 'keyup Enter']);
    });

    it('falls back when no button has the focus', () => {
        const resume = vi.fn();
        pressMenuKey('Enter', resume);
        expect(resume).toHaveBeenCalledOnce();
        expect(keys).toEqual([]);
    });
});
