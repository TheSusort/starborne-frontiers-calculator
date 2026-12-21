import React from 'react';

interface RangeSliderProps {
    /** Names the slider for assistive tech. */
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onChange: (value: number) => void;
    className?: string;
}

/** A single-value slider. Reports the new value as a number. */
export const RangeSlider: React.FC<RangeSliderProps> = ({
    label,
    value,
    min,
    max,
    step,
    onChange,
    className = '',
}) => (
    <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className={`w-full accent-primary cursor-pointer ${className}`.trim()}
    />
);
