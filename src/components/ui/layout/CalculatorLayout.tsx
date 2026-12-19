import React from 'react';

interface CalculatorLayoutProps {
    /** Inputs. Rendered as a card that sticks to the top on wide screens and stacks above the
     *  results on small ones. */
    aside: React.ReactNode;
    /** Results. */
    children: React.ReactNode;
    /** Classes for the aside card, e.g. its vertical rhythm. */
    asideClassName?: string;
}

/** Sidebar-plus-results layout shared by the calculator pages. */
export const CalculatorLayout: React.FC<CalculatorLayoutProps> = ({
    aside,
    children,
    asideClassName = 'space-y-5',
}) => (
    <div className="grid gap-6 lg:grid-cols-[19rem_1fr] lg:items-start">
        <aside className={`card lg:sticky lg:top-4 ${asideClassName}`}>{aside}</aside>
        <div className="min-w-0 space-y-4">{children}</div>
    </div>
);
