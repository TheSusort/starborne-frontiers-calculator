import React, { useId, useState, useRef } from 'react';
import { CheckIcon } from './icons/CheckIcon';
import { Tooltip } from './layout/Tooltip';
import { InfoIcon } from './icons/InfoIcon';

interface CheckboxProps {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    className?: string;
    disabled?: boolean;
    id?: string;
    helpLabel?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({
    label,
    checked,
    onChange,
    className = '',
    disabled = false,
    id: providedId,
    helpLabel,
}) => {
    // Never derived from the label: the visible control is a `label htmlFor`, so two checkboxes
    // sharing an id would toggle each other.
    const generatedId = useId();
    const id = providedId || generatedId;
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

    return (
        <div className={`flex items-center space-x-2 ${className}`}>
            <input
                type="checkbox"
                id={id}
                checked={checked}
                onChange={(e) => !disabled && onChange(e.target.checked)}
                disabled={disabled}
                className="sr-only peer"
            />
            <label
                htmlFor={id}
                className={`
                    flex items-center space-x-2 flex-grow
                    peer-focus-visible:ring-2 peer-focus-visible:ring-primary
                    ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                `}
            >
                <div
                    role="presentation"
                    className={`
                        w-4 h-4 shrink-0
                        flex items-center justify-center
                        border
                        transition-colors duration-200
                        ${checked ? 'bg-primary border-primary' : 'border-dark-border bg-dark'}
                        ${disabled ? '' : 'hover:border-primary'}
                    `}
                >
                    <CheckIcon
                        className={`!w-3 !h-3 text-dark transition-opacity duration-200 ${
                            checked ? 'opacity-100' : 'opacity-0'
                        }`}
                    />
                </div>
                <span className=" select-none flex items-center justify-between gap-2 w-full">
                    {label.length > 0 && <>{label}</>}
                    {helpLabel && (
                        <>
                            <div
                                ref={infoIconRef}
                                onMouseEnter={() => setShowHelpTooltip(true)}
                                onMouseLeave={() => setShowHelpTooltip(false)}
                            >
                                <InfoIcon className="text-sm text-theme-text-secondary h-8 w-8 p-2" />
                            </div>
                            {tooltip}
                        </>
                    )}
                </span>
            </label>
        </div>
    );
};
