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

/** One key or button of the controls lists. */
export const KeyCap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <kbd className="assault-key">{children}</kbd>
);
