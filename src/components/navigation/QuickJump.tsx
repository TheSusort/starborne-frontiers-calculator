import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { NavigationItem } from '../../constants/navigation';
import { useShips } from '../../contexts/ShipsContext';
import {
    pageDestinations,
    searchDestinations,
    shipDestinations,
} from '../../utils/navigation/quickJump';
import { Input } from '../ui/Input';
import { Modal } from '../ui/layout/Modal';

const MAX_RESULTS = 50;

interface PanelProps {
    navigationLinks: NavigationItem[];
    onClose: () => void;
}

const QuickJumpPanel: React.FC<PanelProps> = ({ navigationLinks, onClose }) => {
    const { ships } = useShips();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const listId = useId();
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const activeRef = useRef<HTMLLIElement>(null);

    const destinations = useMemo(
        () =>
            [...pageDestinations(navigationLinks), ...shipDestinations(ships)].filter(
                // The autogear page reads its ship from the URL only when it opens.
                ({ to }) => pathname !== '/autogear' || !to.startsWith('/autogear?')
            ),
        [navigationLinks, ships, pathname]
    );
    const results = useMemo(
        () => searchDestinations(destinations, query, MAX_RESULTS),
        [destinations, query]
    );
    const active = Math.min(activeIndex, results.length - 1);

    useEffect(() => {
        activeRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    }, [active, results]);

    const goTo = (index: number) => {
        const destination = results[index];
        if (!destination) return;
        void navigate(destination.to);
        onClose();
    };

    const handleKeyDown = (event: React.KeyboardEvent) => {
        if (event.nativeEvent.isComposing) return;
        const { length } = results;
        if (event.key === 'Enter') {
            event.preventDefault();
            goTo(active);
        } else if (event.key === 'ArrowDown' && length > 0) {
            event.preventDefault();
            setActiveIndex((active + 1) % length);
        } else if (event.key === 'ArrowUp' && length > 0) {
            event.preventDefault();
            setActiveIndex((active - 1 + length) % length);
        }
    };

    return (
        <div className="space-y-3">
            <Input
                id={`${listId}-input`}
                autoFocus
                autoComplete="off"
                role="combobox"
                aria-label="Page or ship"
                aria-expanded
                aria-controls={listId}
                aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
                placeholder="Type a page or one of your ships"
                value={query}
                onChange={(event) => {
                    setQuery(event.target.value);
                    setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
            />
            <ul id={listId} role="listbox" aria-label="Results" className="h-80 overflow-y-auto">
                {results.map((destination, index) => (
                    <li
                        key={destination.to}
                        id={`${listId}-${index}`}
                        ref={index === active ? activeRef : undefined}
                        role="option"
                        aria-selected={index === active}
                        onClick={() => goTo(index)}
                        onMouseMove={() => setActiveIndex(index)}
                        className={`flex items-baseline justify-between gap-4 px-4 py-2 cursor-pointer ${
                            index === active ? 'bg-primary text-dark' : ''
                        }`}
                    >
                        <span className="truncate">{destination.label}</span>
                        <span
                            className={`text-xs whitespace-nowrap ${
                                index === active ? '' : 'text-theme-text-secondary'
                            }`}
                        >
                            {destination.detail}
                        </span>
                    </li>
                ))}
            </ul>
            <p role="status" className={results.length > 0 ? 'sr-only' : 'text-sm text-center'}>
                {results.length > 0 ? `${results.length} results` : 'No page or ship matches.'}
            </p>
        </div>
    );
};

interface Props {
    isOpen: boolean;
    onOpenChange: (isOpen: boolean) => void;
    navigationLinks: NavigationItem[];
}

/**
 * A search box for pages and the player's own ships. Cmd+K or Ctrl+K opens and closes it, but does
 * not open it over another dialog: the arcade reads its keys from the window, so it would take the
 * typing.
 */
export const QuickJump: React.FC<Props> = ({ isOpen, onOpenChange, navigationLinks }) => {
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() !== 'k' || event.shiftKey || event.altKey) return;
            if (event.metaKey === event.ctrlKey) return;
            event.preventDefault();
            if (!isOpen && document.querySelector('[aria-modal="true"]')) return;
            onOpenChange(!isOpen);
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onOpenChange]);

    const close = () => onOpenChange(false);

    return (
        <Modal isOpen={isOpen} onClose={close} title="Go to" maxWidth="max-w-xl" highZIndex>
            <QuickJumpPanel navigationLinks={navigationLinks} onClose={close} />
        </Modal>
    );
};
