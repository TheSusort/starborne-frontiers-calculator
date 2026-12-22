import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../Button';
import { CloseIcon } from '../icons/CloseIcon';
import { useBodyScrollLock } from './useBodyScrollLock';
import { useDialog } from './useDialog';

// Create a single portal root for all offcanvases
const getOrCreatePortalRoot = () => {
    let portalRoot = document.getElementById('offcanvas-root');
    if (!portalRoot) {
        portalRoot = document.createElement('div');
        portalRoot.setAttribute('id', 'offcanvas-root');
        portalRoot.className = 'z-[70] relative';
        document.body.appendChild(portalRoot);
    }
    return portalRoot;
};

interface Props {
    isOpen: boolean;
    onClose: () => void;
    title?: string;
    children: React.ReactNode;
    position?: 'left' | 'right';
    width?: string;
    hideCloseButton?: boolean;
    className?: string;
    scrollable?: boolean;
}

export const Offcanvas: React.FC<Props> = ({
    isOpen,
    onClose,
    title,
    children,
    position = 'right',
    width = 'w-80',
    hideCloseButton = false,
    className,
    scrollable = true,
}) => {
    const [isAnimating, setIsAnimating] = useState(false);
    const [shouldRender, setShouldRender] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);
    useBodyScrollLock(isOpen);
    // The panel mounts one render after `isOpen`, so the dialog behaviour waits for it.
    useDialog(panelRef, isOpen && shouldRender, onClose);

    useEffect(() => {
        if (isOpen) {
            setShouldRender(true);
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    setIsAnimating(true);
                });
            });
        } else {
            setIsAnimating(false);
            const timer = setTimeout(() => setShouldRender(false), 300);
            return () => clearTimeout(timer);
        }
    }, [isOpen]);

    if (!shouldRender) return null;

    const translateClass =
        position === 'left'
            ? `${isAnimating ? 'translate-x-0' : '-translate-x-full'}`
            : `${isAnimating ? 'translate-x-0' : 'translate-x-full'}`;

    return createPortal(
        <div
            className={`
                fixed inset-0 z-50
                transition-opacity duration-300 ease-in-out
                ${isAnimating ? 'opacity-100' : 'opacity-0'}
            `}
        >
            {/* Backdrop */}
            <div
                data-testid="offcanvas-backdrop"
                className="absolute inset-0 bg-black bg-opacity-50"
                onClick={onClose}
            />

            {/* Panel */}
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-label={title ?? 'Menu'}
                tabIndex={-1}
                data-testid="offcanvas-panel"
                className={`
                    fixed ${position}-0 top-0 h-full ${width}
                    bg-dark p-6 shadow-lg focus:outline-none
                    transform transition-transform duration-300 ease-in-out
                    ${scrollable ? 'overflow-y-auto' : ''}
                    ${translateClass}
                    ${className ?? ''}
                `}
                onClick={(e) => e.stopPropagation()}
            >
                {(title || !hideCloseButton) && (
                    <div className="flex justify-between items-center mb-6">
                        {title && <h3 className="text-xl font-semibold ">{title}</h3>}
                        {!hideCloseButton && (
                            <Button
                                aria-label="Close offcanvas"
                                variant="secondary"
                                onClick={onClose}
                            >
                                <CloseIcon />
                            </Button>
                        )}
                    </div>
                )}
                <div
                    className={`
                    transition-opacity duration-200 ease-in-out delay-150 h-full
                    ${isAnimating ? 'opacity-100' : 'opacity-0'}
                `}
                >
                    {children}
                </div>
            </div>
        </div>,
        getOrCreatePortalRoot()
    );
};
