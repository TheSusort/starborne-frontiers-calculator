import React from 'react';

export interface CrownFigure {
    label: string;
    value: React.ReactNode;
    tone?: 'default' | 'good' | 'bad';
}

interface ResultCrownProps {
    /** The big number, or a short message when there is no number. */
    value: React.ReactNode;
    /** Tailwind size classes for the value; defaults to the largest size. */
    valueClassName?: string;
    /** Uppercase line under the value. */
    caption: React.ReactNode;
    /** Quiet line under the caption. */
    sub?: React.ReactNode;
    /** Key/value figures beside the value, in a column. */
    figures?: CrownFigure[];
    /** Free-form content in the figures column, below the figures. */
    alert?: React.ReactNode;
    /** Accessible name of the region. */
    title?: string;
    /** Test id of the value element. */
    testId?: string;
    /** Test id of the figures list. */
    figuresTestId?: string;
}

const TONE: Record<NonNullable<CrownFigure['tone']>, string> = {
    default: 'text-theme-text',
    good: 'text-rarity-uncommon',
    bad: 'text-red-300',
};

/** The headline panel of a calculator page: one large value with a caption, and a few figures
 *  beside it. */
export const ResultCrown: React.FC<ResultCrownProps> = ({
    value,
    valueClassName = 'text-[clamp(4rem,10vw,6rem)]',
    caption,
    sub,
    figures = [],
    alert,
    title = 'Result',
    testId,
    figuresTestId,
}) => {
    const titleId = React.useId();
    const hasSide = figures.length > 0 || Boolean(alert);
    return (
        <section
            className="relative overflow-hidden border border-dark-border bg-dark-lighter/60 px-5 py-6 sm:px-8"
            aria-labelledby={titleId}
        >
            <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgb(var(--color-primary)),transparent)]"
            />
            <div
                aria-hidden
                className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[36rem] -translate-x-1/2 bg-[radial-gradient(closest-side,rgb(var(--color-primary)/0.16),transparent)]"
            />

            <div
                className={`relative grid gap-6 ${hasSide ? 'md:grid-cols-[auto_1fr] md:items-end' : ''}`}
            >
                <div className="min-w-0">
                    <h2 id={titleId} className="sr-only">
                        {title}
                    </h2>
                    <div
                        className={`font-numeric font-bold leading-none tabular-nums text-primary ${valueClassName}`}
                        data-testid={testId}
                    >
                        {value}
                    </div>
                    <p className="mt-2 font-secondary text-sm uppercase tracking-[0.18em] text-theme-text">
                        {caption}
                    </p>
                    {sub && <p className="mt-1 text-xs text-theme-text-secondary">{sub}</p>}
                </div>

                {hasSide && (
                    <div className="space-y-4 md:pl-8">
                        {figures.length > 0 && (
                            <dl className="space-y-2" data-testid={figuresTestId}>
                                {figures.map((f) => (
                                    <div
                                        key={f.label}
                                        className="flex items-baseline justify-between gap-3"
                                    >
                                        <dt className="text-xs uppercase tracking-[0.14em] text-theme-text-secondary">
                                            {f.label}
                                        </dt>
                                        <dd
                                            className={`font-numeric text-sm tabular-nums ${TONE[f.tone ?? 'default']}`}
                                        >
                                            {f.value}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        )}
                        {alert}
                    </div>
                )}
            </div>
        </section>
    );
};
