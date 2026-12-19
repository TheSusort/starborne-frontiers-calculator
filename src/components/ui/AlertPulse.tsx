import React from 'react';

interface AlertPulseProps {
    children: React.ReactNode;
    className?: string;
}

/** The red pinging dot and uppercase label that marks what blocks or invalidates a result. The
 *  ping holds still under `prefers-reduced-motion`. */
export const AlertPulse: React.FC<AlertPulseProps> = ({ children, className = '' }) => (
    <span
        className={`inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-red-300 ${className}`}
    >
        <span className="relative flex h-2 w-2" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-red-400" />
        </span>
        {children}
    </span>
);
