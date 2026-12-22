import React, { useId, useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronUpIcon, ChevronDownIcon } from './icons';
import { InfoIcon } from './icons/InfoIcon';
import { Tooltip } from './layout/Tooltip';

// Shared portal root for all select dropdowns (so they escape ancestor overflow:hidden).
const getOrCreateSelectPortalRoot = () => {
    let portalRoot = document.getElementById('select-root');
    if (!portalRoot) {
        portalRoot = document.createElement('div');
        portalRoot.setAttribute('id', 'select-root');
        portalRoot.className = 'fixed inset-0 pointer-events-none z-[1100]';
        document.body.appendChild(portalRoot);
    }
    return portalRoot;
};

/** Marks the row the arrow keys are on; the filled row is the selected one. */
const ACTIVE_OPTION = 'outline outline-2 -outline-offset-2 outline-primary-hover';

interface Props {
    label?: string;
    error?: string;
    options: { value: string; label: string; group?: string }[];
    className?: string;
    noDefaultSelection?: boolean;
    defaultOption?: string;
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    id?: string;
    /** Accessible name for a Select that carries no visible `label` — e.g. one sitting under a
     *  section heading that already names it, where a `label` would duplicate that heading on
     *  screen. Ignored when `label` is set (the visible label already names the control). */
    'aria-label'?: string;
    'data-testid'?: string;
    helpLabel?: string;
    searchable?: boolean;
    searchPlaceholder?: string;
}

export const Select: React.FC<Props> = ({
    label,
    error,
    options,
    className = '',
    noDefaultSelection = false,
    defaultOption = 'Select',
    value,
    onChange,
    disabled = false,
    id,
    'aria-label': ariaLabel,
    'data-testid': testId,
    helpLabel,
    searchable = false,
    searchPlaceholder = 'Search...',
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [coords, setCoords] = useState<{ left: number; top: number; width: number } | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const generatedId = useId();
    const selectId = id || generatedId;
    const listboxId = `${selectId}-listbox`;
    const [activeIndex, setActiveIndex] = useState(-1);
    const [showHelpTooltip, setShowHelpTooltip] = useState(false);
    const infoIconRef = useRef<HTMLDivElement>(null);

    const tooltip = (
        <Tooltip
            isVisible={showHelpTooltip}
            className="bg-dark border border-dark-lighter p-2 w-[80%] max-w-[400px]"
            targetElement={infoIconRef.current}
        >
            <p>{helpLabel}</p>
        </Tooltip>
    );

    const selectedOption =
        value === '' && noDefaultSelection
            ? defaultOption
            : options.find((opt) => opt.value === value)?.label || defaultOption;

    const filteredOptions =
        searchable && searchQuery
            ? options.filter((opt) => opt.label.toLowerCase().includes(searchQuery.toLowerCase()))
            : options;

    // The rows in display order, with the "no selection" row first when there is one. Arrow keys
    // move `activeIndex` over these.
    const choices = [...(noDefaultSelection ? [''] : []), ...filteredOptions.map((o) => o.value)];
    // The list is in the DOM only once its position is known.
    const isPositioned = coords !== null;
    const optionId = (index: number) => `${listboxId}-${index}`;

    const open = () => {
        if (disabled) return;
        setActiveIndex(choices.indexOf(value));
        setIsOpen(true);
    };

    const close = () => {
        setIsOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
    };

    const choose = (next: string) => {
        onChange(next);
        close();
    };

    useEffect(() => {
        if (!isPositioned || activeIndex < 0) return;
        document.getElementById(`${listboxId}-${activeIndex}`)?.scrollIntoView?.({
            block: 'nearest',
            behavior: 'instant',
        });
    }, [isPositioned, activeIndex, listboxId]);

    useEffect(() => {
        if (isOpen && isPositioned) {
            searchInputRef.current?.focus({ preventScroll: true });
        }
        if (!isOpen) {
            setSearchQuery('');
        }
    }, [isOpen, isPositioned]);

    // Track trigger position so the portaled dropdown can pin under it.
    useEffect(() => {
        if (!isOpen) {
            setCoords(null);
            return;
        }
        const updatePosition = () => {
            const trigger = triggerRef.current;
            if (!trigger) return;
            const rect = trigger.getBoundingClientRect();
            setCoords({
                left: rect.left,
                top: rect.bottom + 4, // 4px gap (matches translate-y-1 in old layout)
                width: rect.width,
            });
        };
        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
        };
    }, [isOpen]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            const inTrigger = containerRef.current?.contains(target);
            const inDropdown = dropdownRef.current?.contains(target);
            if (!inTrigger && !inDropdown) {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    /** Shared by the trigger and the search field, whichever has focus while the list is open. */
    const handleKeyDown = (event: React.KeyboardEvent) => {
        if (disabled) return;
        const inSearch = event.target === searchInputRef.current;

        if (!isOpen) {
            if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
                event.preventDefault();
                open();
            }
            return;
        }

        // An open list owns its keys, so a dialog around the select ignores them. Tab leaves the
        // list, and the dialog keeps it inside.
        if (event.key !== 'Tab') event.stopPropagation();
        const last = choices.length - 1;
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                setActiveIndex(activeIndex >= last ? 0 : activeIndex + 1);
                break;
            case 'ArrowUp':
                event.preventDefault();
                setActiveIndex(activeIndex <= 0 ? last : activeIndex - 1);
                break;
            case ' ':
            case 'Enter':
                // A space typed into the search field is part of the search.
                if (event.key === ' ' && inSearch) break;
                event.preventDefault();
                if (activeIndex >= 0 && activeIndex <= last) choose(choices[activeIndex]);
                else if (!inSearch) close();
                break;
            case 'Escape':
                event.preventDefault();
                close();
                break;
            case 'Tab':
                close();
                break;
        }
    };

    const dropdown = isOpen && coords && (
        <div
            ref={dropdownRef}
            className="pointer-events-auto bg-dark-lighter border border-dark-border shadow-lg max-h-60 overflow-y-auto overflow-x-hidden"
            style={{
                position: 'fixed',
                left: `${coords.left}px`,
                top: `${coords.top}px`,
                minWidth: `${coords.width}px`,
            }}
            role="listbox"
            id={listboxId}
        >
            {searchable && (
                <div className="sticky top-0 bg-dark-lighter border-b border-dark-border p-2">
                    <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                            setSearchQuery(e.target.value);
                            // The first match, so Enter picks it. Row 0 is the "no selection" row
                            // when there is one.
                            setActiveIndex(e.target.value === '' ? -1 : noDefaultSelection ? 1 : 0);
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder={searchPlaceholder}
                        aria-label={searchPlaceholder}
                        aria-controls={listboxId}
                        aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
                        className="w-full px-3 py-1.5 text-sm bg-dark border border-dark-border focus:outline-none focus:ring-1 focus:ring-primary text-theme-text"
                    />
                </div>
            )}
            {noDefaultSelection && (
                <div
                    role="option"
                    id={optionId(0)}
                    aria-selected={value === ''}
                    onClick={() => choose('')}
                    className={`
                        px-4 py-2 cursor-pointer
                        transition-colors duration-150
                        ${activeIndex === 0 ? ACTIVE_OPTION : ''}
                        ${
                            value === ''
                                ? 'bg-primary text-dark'
                                : ' hover:bg-primary hover:text-dark'
                        }
                    `}
                >
                    {defaultOption}
                </div>
            )}
            {filteredOptions.map((option, index) => {
                const prevGroup = index > 0 ? filteredOptions[index - 1].group : undefined;
                const showGroupHeader = option.group && option.group !== prevGroup;
                const choiceIndex = noDefaultSelection ? index + 1 : index;
                return (
                    <React.Fragment key={option.value}>
                        {showGroupHeader && (
                            <div className="px-4 py-1 text-xs font-semibold text-theme-text-secondary uppercase tracking-wider bg-dark border-t border-dark-border">
                                {option.group}
                            </div>
                        )}
                        <div
                            role="option"
                            id={optionId(choiceIndex)}
                            aria-selected={option.value === value}
                            onClick={() => choose(option.value)}
                            className={`
                                px-4 py-2 cursor-pointer
                                transition-colors duration-150
                                ${activeIndex === choiceIndex ? ACTIVE_OPTION : ''}
                                ${
                                    option.value === value
                                        ? 'bg-primary text-dark'
                                        : ' hover:bg-primary hover:text-dark'
                                }
                            `}
                        >
                            {option.label}
                        </div>
                    </React.Fragment>
                );
            })}
        </div>
    );

    return (
        <div className="space-y-1 grow" ref={containerRef}>
            {label && (
                <label
                    htmlFor={selectId}
                    aria-label={label}
                    className="flex text-sm font-medium items-center gap-2 justify-between"
                >
                    {label}
                    {helpLabel && (
                        <>
                            <div
                                ref={infoIconRef}
                                onMouseEnter={() => setShowHelpTooltip(true)}
                                onMouseLeave={() => setShowHelpTooltip(false)}
                            >
                                <InfoIcon className="text-sm text-theme-text-secondary h-5 w-5 p-0.5" />
                            </div>
                            {tooltip}
                        </>
                    )}
                </label>
            )}
            <div className="relative">
                <button
                    type="button"
                    role="combobox"
                    id={selectId}
                    ref={triggerRef}
                    onClick={() => (isOpen ? close() : open())}
                    onKeyDown={handleKeyDown}
                    disabled={disabled}
                    aria-haspopup="listbox"
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? listboxId : undefined}
                    aria-activedescendant={
                        isOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined
                    }
                    aria-labelledby={label ? selectId : undefined}
                    aria-label={label ? undefined : ariaLabel}
                    data-testid={testId}
                    className={`
                        w-full px-4 py-2 text-left
                        bg-dark-lighter border border-dark-border
                        focus:outline-none focus:ring-2 focus:ring-primary
                        h-10 hover:bg-dark-border
                        flex items-center justify-between
                        transition-colors duration-150
                        ${error ? 'border-red-500' : 'focus:border-primary'}
                        ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
                        ${className}
                    `}
                >
                    <span className="whitespace-nowrap overflow-hidden overflow-ellipsis">
                        {selectedOption}
                    </span>
                    <span className="transition-transform duration-200">
                        {isOpen ? <ChevronUpIcon /> : <ChevronDownIcon />}
                    </span>
                </button>
                {dropdown && createPortal(dropdown, getOrCreateSelectPortalRoot())}
            </div>
            {error && <p className="text-sm text-red-500">{error}</p>}
        </div>
    );
};
