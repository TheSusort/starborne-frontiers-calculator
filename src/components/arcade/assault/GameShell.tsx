import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const ROOT_ID = 'assault-root';

/**
 * The full-screen layer the game lives in, outside the app's own root. While it is up the page
 * underneath is inert, so neither focus nor a screen reader wanders into it. Dialogs that open
 * over the game have roots of their own, above this one.
 */
export const GameShell: React.FC<{ busy?: boolean; children?: React.ReactNode }> = ({
    busy,
    children,
}) => {
    const [layer] = useState(() => {
        const el = document.createElement('div');
        el.id = ROOT_ID;
        el.className = 'relative z-50';
        return el;
    });
    useEffect(() => {
        const page = document.getElementById('root');
        const before = document.activeElement;
        document.body.appendChild(layer);
        page?.setAttribute('inert', '');
        // The game draws under a phone's notch and keeps clear of it itself; the page does not.
        const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
        const content = viewport?.content;
        if (viewport) viewport.content = `${viewport.content}, viewport-fit=cover`;
        return () => {
            if (viewport && content !== undefined) viewport.content = content;
            page?.removeAttribute('inert');
            layer.remove();
            // Focus goes back to what opened the game.
            if (before instanceof HTMLElement) before.focus({ preventScroll: true });
        };
    }, [layer]);
    return createPortal(
        <div
            className="fixed inset-0 bg-black select-none outline-none overflow-hidden overscroll-none text-white"
            role="dialog"
            aria-modal="true"
            aria-label="Frontier Assault"
            aria-busy={busy}
        >
            {children}
        </div>,
        layer
    );
};
