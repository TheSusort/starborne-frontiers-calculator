import React from 'react';
import { RevealText } from './OverlayParts';
import { cssHex, cssVars } from './overlay';
import './assault.css';

interface BossWarningProps {
    name: string;
    title: string;
    faction: string;
    quote: string | null;
    quoteAuthor: string | null;
    /** 0xrrggbb. */
    accent: number;
}

/** The game stores a quote with its quotation marks and stray whitespace. */
const bareQuote = (quote: string) => quote.trim().replace(/^["“”]+|["“”]+$/g, '');

/**
 * Announces a boss: letterbox and alarm at once, and at 0.9 s, as the boss passes overhead, its
 * name. The name keeps to the bottom left corner, clear of the player's ship in the middle and of
 * the boss on the right third. It plays once in 4.5 s and ends invisible; give it a new `key` to
 * play it again.
 */
export const BossWarning: React.FC<BossWarningProps> = ({
    name,
    title,
    faction,
    quote,
    quoteAuthor,
    accent,
}) => (
    <div
        className="assault-ui assault-warning"
        style={cssVars({ '--accent': cssHex(accent) })}
        role="status"
    >
        <div className="assault-letterbox assault-letterbox-top" />
        <div className="assault-letterbox assault-letterbox-bottom" />
        <div className="assault-alarm">
            <span className="sr-only">Warning</span>
            <div className="assault-alarm-run" aria-hidden="true">
                {Array.from({ length: 12 }, (_, i) => (
                    <span key={i}>Warning</span>
                ))}
            </div>
        </div>
        <div
            className="assault-boss-card"
            style={cssVars({ '--letters': Math.max(5, name.length) })}
        >
            <span className="assault-boss-strike" aria-hidden="true" />
            <div className="assault-boss-faction">{faction}</div>
            <div className="assault-boss-big assault-display">
                <RevealText text={name} from={0.9} step={0.012} />
            </div>
            <div className="assault-boss-epithet">{title}</div>
            {quote && (
                <blockquote className="assault-boss-quote">
                    <p>“{bareQuote(quote)}”</p>
                    {quoteAuthor && <cite>{quoteAuthor.trim()}</cite>}
                </blockquote>
            )}
        </div>
    </div>
);
