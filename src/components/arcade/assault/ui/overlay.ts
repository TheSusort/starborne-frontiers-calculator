import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useCountUp } from '../../../../hooks/useCountUp';
import { useMediaQuery } from '../../../../hooks/useMediaQuery';
import { useDialog } from '../../../ui/layout/useDialog';

/** A `0xrrggbb` colour, as sectors store theirs, in CSS form. */
export const cssHex = (rgb: number): string => `#${rgb.toString(16).padStart(6, '0')}`;

/** Inline style that carries custom properties. */
export const cssVars = (vars: Record<`--${string}`, string | number>): React.CSSProperties => vars;

export const useReducedMotion = (): boolean => useMediaQuery('(prefers-reduced-motion: reduce)');

/** A function that never changes and calls the latest `callback`, so memoised children keep still
 *  whatever their owner passes. */
export function useStableCallback(callback: () => void): () => void {
    const latest = useRef(callback);
    latest.current = callback;
    return useCallback(() => latest.current(), []);
}

/** Counts from 0 to `value` once, `delay` ms after mounting. */
export function useCountFromZero(value: number, delay: number, duration = 1100): number {
    const [target, setTarget] = useState(0);
    useEffect(() => {
        const id = window.setTimeout(() => setTarget(value), delay);
        return () => window.clearTimeout(id);
    }, [value, delay]);
    return Math.round(useCountUp(target, duration));
}

/** How many times `value` has gone down (or up) so far; a `key` made from it restarts a flash. */
export function useChangeCount(value: number, direction: 'down' | 'up'): number {
    const [seen, setSeen] = useState({ value, count: 0 });
    if (seen.value === value) return seen.count;
    const counts = direction === 'down' ? value < seen.value : value > seen.value;
    const next = { value, count: seen.count + (counts ? 1 : 0) };
    setSeen(next);
    return next.count;
}

/**
 * Whether a window-level key press is the focused element's own: any key in a text field or a
 * dropdown, and Enter on a button. An element inside `[data-launches]` leaves Enter to the window.
 */
export function keyBelongsToFocus(key: string): boolean {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return false;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return true;
    if (el.closest('[role=combobox], [aria-haspopup]')) return true;
    return key === 'Enter' && el.tagName === 'BUTTON' && !el.closest('[data-launches]');
}

/**
 * The keyboard behaviour of a panel over the game: focus moves into it and Tab stays inside. With
 * `onEscape` the Escape key is the panel's own and never reaches the game's window listener;
 * without it the game decides. An Escape still held from the press that opened the panel does
 * nothing.
 */
export function usePanel(panel: RefObject<HTMLElement>, onEscape?: () => void): void {
    const escape = useRef(onEscape);
    escape.current = onEscape;
    const pressed = useRef<KeyboardEvent | null>(null);
    useDialog(
        panel,
        true,
        useCallback(() => {
            // Stopped before it is answered: the answer may close this panel, and React then takes its
            // listeners down before the event has gone on.
            if (escape.current) pressed.current?.stopPropagation();
            if (!pressed.current?.repeat) escape.current?.();
        }, [])
    );
    useEffect(() => {
        let owned = false;
        // Read on the way down, as handling the key may take `onEscape` away.
        const claim = (e: KeyboardEvent) => {
            owned = e.key === 'Escape' && !!escape.current;
            pressed.current = e;
        };
        const keep = (e: KeyboardEvent) => {
            if (owned) e.stopPropagation();
        };
        document.addEventListener('keydown', claim, true);
        document.addEventListener('keydown', keep);
        return () => {
            document.removeEventListener('keydown', claim, true);
            document.removeEventListener('keydown', keep);
        };
    }, []);
}

/** Brings the focus back into a panel whose `view` has changed: the button that changed it is gone,
 *  and the focus with it. */
export function useRefocus(panel: RefObject<HTMLElement>, view: unknown): void {
    useEffect(() => {
        const el = panel.current;
        if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    }, [panel, view]);
}

/** False for the first `ms` after mounting, while keys and buttons held in flight still count. */
export function useGrace(ms: number): () => boolean {
    const openedAt = useRef(0);
    useEffect(() => {
        openedAt.current = performance.now();
    }, []);
    return useCallback(() => performance.now() - openedAt.current >= ms, [ms]);
}
