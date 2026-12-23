import { useCallback, useEffect, useRef, useState } from 'react';
import { useCountUp } from '../../../../hooks/useCountUp';
import { useMediaQuery } from '../../../../hooks/useMediaQuery';

/** A `0xrrggbb` colour, as sectors store theirs, in CSS form. */
export const cssHex = (rgb: number): string => `#${rgb.toString(16).padStart(6, '0')}`;

/** Inline style that carries custom properties. */
export const cssVars = (vars: Record<`--${string}`, string | number>): React.CSSProperties => vars;

export const useReducedMotion = (): boolean => useMediaQuery('(prefers-reduced-motion: reduce)');
export const useCoarsePointer = (): boolean => useMediaQuery('(pointer: coarse)');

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
