// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameShell } from '../GameShell';

let page: HTMLDivElement;
let viewport: HTMLMetaElement;

beforeEach(() => {
    page = document.createElement('div');
    page.id = 'root';
    page.innerHTML = '<button type="button">Play</button>';
    viewport = document.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width';
    document.head.appendChild(viewport);
    document.body.appendChild(page);
});
afterEach(() => {
    page.remove();
    viewport.remove();
});

describe('GameShell', () => {
    it('covers the page, which cannot be reached while it is up', () => {
        const { unmount } = render(<GameShell>flying</GameShell>);
        const dialog = screen.getByRole('dialog', { name: 'Frontier Assault' });
        expect(dialog.textContent).toBe('flying');
        expect(page.contains(dialog)).toBe(false);
        expect(page.hasAttribute('inert')).toBe(true);
        expect(viewport.content).toContain('viewport-fit=cover');

        unmount();
        expect(page.hasAttribute('inert')).toBe(false);
        expect(viewport.content).toBe('width=device-width');
        expect(document.getElementById('assault-root')).toBeNull();
    });

    it('gives focus back to what opened it', () => {
        const button = page.querySelector('button');
        button?.focus();
        const { unmount } = render(<GameShell />);
        button?.blur();
        unmount();
        expect(document.activeElement).toBe(button);
    });
});
