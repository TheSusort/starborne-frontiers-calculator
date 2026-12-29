import React from 'react';
import { cssVars } from './overlay';

/** Text whose letters arrive one after another. Words stay whole when the line wraps. */
export const RevealText: React.FC<{ text: string; from?: number; step?: number }> = ({
    text,
    from = 0,
    step = 0.03,
}) => {
    let i = 0;
    return (
        <>
            <span className="sr-only">{text}</span>
            <span aria-hidden="true" className="assault-reveal">
                <span className="assault-glow" style={cssVars({ '--d': `${from}s` })}>
                    {text}
                </span>
                <span className="assault-letters">
                    {text.split(' ').map((word, w) => (
                        <React.Fragment key={w}>
                            {w > 0 && ' '}
                            <span className="inline-block whitespace-nowrap">
                                {[...word].map((letter, l) => (
                                    <span
                                        key={l}
                                        className="assault-letter"
                                        style={cssVars({
                                            '--d': `${(from + i++ * step).toFixed(3)}s`,
                                        })}
                                    >
                                        {letter}
                                    </span>
                                ))}
                            </span>
                        </React.Fragment>
                    ))}
                </span>
            </span>
        </>
    );
};

interface DialProps {
    /** 0..1 of the ring that is lit. */
    value: number;
    className?: string;
    children?: React.ReactNode;
}

/** A thin ring gauge that fills clockwise from the top, in the current colour. */
export const Dial: React.FC<DialProps> = ({ value, className = '', children }) => (
    <span className={`assault-dial ${className}`}>
        <svg viewBox="0 0 100 100" aria-hidden="true" className="assault-dial-svg">
            <circle className="assault-dial-back" cx="50" cy="50" r="45" />
            <circle className="assault-dial-ticks" cx="50" cy="50" r="38" pathLength={120} />
            <circle
                className="assault-dial-arc"
                cx="50"
                cy="50"
                r="45"
                pathLength={100}
                strokeDashoffset={100 - value * 100}
            />
        </svg>
        <span className="assault-dial-face">{children}</span>
    </span>
);

/** Names that `KeyCap` draws as a mouse, with the button in question filled in. */
const MOUSE: Record<string, { label: string; button: string | null }> = {
    mouse: { label: 'Mouse', button: null },
    'mouse-left': { label: 'Left mouse button', button: 'M9.2 2.2A6.4 6.4 0 0 0 3.6 8.6V10h5.6z' },
    'mouse-right': {
        label: 'Right mouse button',
        button: 'M10.8 2.2a6.4 6.4 0 0 1 5.6 6.4V10h-5.6z',
    },
};

/** One key or button: its name, or a mouse for `mouse`, `mouse-left` and `mouse-right`. */
export const KeyCap: React.FC<{ children: string | number }> = ({ children }) => {
    const mouse = typeof children === 'string' ? MOUSE[children] : undefined;
    if (!mouse) return <kbd className="assault-key">{children}</kbd>;
    return (
        <kbd className="assault-key assault-key-mouse">
            <svg viewBox="0 0 20 26" role="img" aria-label={mouse.label}>
                <rect x="2.4" y="1" width="15.2" height="24" rx="7.6" />
                {mouse.button ? <path d={mouse.button} /> : <path d="M10 6v5" />}
            </svg>
        </kbd>
    );
};
