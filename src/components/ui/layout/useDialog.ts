import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open dialogs, oldest first. Only the last one answers Escape and Tab. */
const openDialogs: symbol[] = [];

const focusableIn = (panel: HTMLElement): HTMLElement[] =>
    Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.checkVisibility?.({ visibilityProperty: true }) ?? true
    );

/**
 * Keyboard behaviour shared by every overlay: focus moves into the panel when it opens, Tab stays
 * inside it, Escape closes it, and focus returns to where it was when it closes. Overlays nest:
 * the newest open one handles the keys. A control inside the panel that uses Escape itself (an
 * open listbox or menu) calls `preventDefault()` or stops the event, and the dialog stays open.
 *
 * `panelRef` points at the dialog element, which needs `tabIndex={-1}`.
 */
export function useDialog(
    panelRef: RefObject<HTMLElement>,
    isOpen: boolean,
    onClose: () => void
): void {
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    });

    // Read during the opening render: a child with `autoFocus` takes focus before effects run.
    const returnFocusRef = useRef<Element | null>(null);
    const wasOpenRef = useRef(false);
    if (isOpen !== wasOpenRef.current) {
        if (isOpen) returnFocusRef.current = document.activeElement;
        wasOpenRef.current = isOpen;
    }

    useEffect(() => {
        if (!isOpen) return;
        const token = Symbol('dialog');
        openDialogs.push(token);

        const panel = panelRef.current;
        if (panel && !panel.contains(document.activeElement)) {
            panel.focus({ preventScroll: true });
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (openDialogs[openDialogs.length - 1] !== token || event.defaultPrevented) return;
            if (event.key === 'Escape') {
                onCloseRef.current();
                return;
            }
            if (event.key !== 'Tab' || !panelRef.current) return;

            const focusable = focusableIn(panelRef.current);
            if (focusable.length === 0) {
                event.preventDefault();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;
            const outside = !panelRef.current.contains(active) || active === panelRef.current;
            if (event.shiftKey && (outside || active === first)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (outside || active === last)) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            openDialogs.splice(openDialogs.indexOf(token), 1);

            // Focus that has already moved elsewhere on purpose is left alone.
            const active = document.activeElement;
            const focusIsLost =
                !active || active === document.body || Boolean(panel?.contains(active));
            const target = returnFocusRef.current;
            if (focusIsLost && target instanceof HTMLElement && target.isConnected) {
                target.focus({ preventScroll: true });
            }
        };
    }, [isOpen, panelRef]);
}
