import React from 'react';

export const SidebarHeading: React.FC<{ dot: string; children: React.ReactNode }> = ({
    dot,
    children,
}) => (
    <h3 className="flex items-center gap-2 border-b border-dark-border pb-2 font-secondary text-sm uppercase tracking-[0.18em] text-theme-text">
        <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
        {children}
    </h3>
);

export const SectionHeading: React.FC<{ id: string; dot: string; children: React.ReactNode }> = ({
    id,
    dot,
    children,
}) => (
    <h2
        id={id}
        className="flex items-center gap-2 font-secondary text-sm uppercase tracking-[0.18em] text-theme-text"
    >
        <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
        {children}
    </h2>
);

export const QuietPrompt: React.FC<{ testId: string; text: string }> = ({ testId, text }) => (
    <div className="card text-sm text-theme-text-secondary" data-testid={testId} role="status">
        {text}
    </div>
);
