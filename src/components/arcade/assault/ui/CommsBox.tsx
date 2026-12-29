import React, { useEffect, useState } from 'react';
import { useReducedMotion } from './overlay';
import './assault.css';

export interface CommsLine {
    id: number;
    speaker: string;
    portraitUrl: string | null;
    text: string;
    tone: 'ally' | 'enemy';
}

const LETTERS_PER_SECOND = 48;
/** The closing animation's length. */
const CLOSE_MS = 240;

/** `text` typed out letter by letter; screen readers get it whole. */
const Typed: React.FC<{ text: string; onTyping: (typing: boolean) => void }> = ({
    text,
    onTyping,
}) => {
    const reduced = useReducedMotion();
    const [count, setCount] = useState(0);
    const typed = reduced ? text.length : count;
    const typing = typed < text.length;
    useEffect(() => {
        const start = performance.now();
        const id = window.setInterval(() => {
            const n = Math.floor(((performance.now() - start) / 1000) * LETTERS_PER_SECOND);
            setCount(Math.min(text.length, n));
            if (n >= text.length) window.clearInterval(id);
        }, 33);
        return () => window.clearInterval(id);
    }, [text]);
    useEffect(() => onTyping(typing), [typing, onTyping]);
    return (
        <p className="assault-comms-text">
            <span className="sr-only">{text}</span>
            <span aria-hidden="true">
                {text.slice(0, typed)}
                {/* Holds the untyped words' place, so the lines never re-wrap. */}
                <span className="assault-comms-rest">{text.slice(typed)}</span>
            </span>
        </p>
    );
};

/** The radio: opens for a line, types it out, and closes when `line` becomes null. */
export const CommsBox: React.FC<{ line: CommsLine | null }> = ({ line }) => {
    const [shown, setShown] = useState(line);
    const [typing, setTyping] = useState(false);
    if (line && line !== shown) setShown(line);
    const closing = !line && shown !== null;
    useEffect(() => {
        if (!closing) return;
        const id = window.setTimeout(() => setShown(null), CLOSE_MS);
        return () => window.clearTimeout(id);
    }, [closing]);

    if (!shown) return null;
    return (
        <div className="assault-ui assault-over" role="status">
            <div
                key={shown.speaker}
                className="assault-comms"
                data-tone={shown.tone}
                data-closing={closing || undefined}
            >
                <div className="assault-comms-portrait">
                    {shown.portraitUrl ? (
                        <img src={shown.portraitUrl} alt="" draggable={false} />
                    ) : (
                        <span aria-hidden="true">{shown.speaker.charAt(0)}</span>
                    )}
                    <i className="assault-comms-static" aria-hidden="true" />
                </div>
                <div className="assault-comms-body">
                    <div className="assault-comms-speaker">
                        <span>{shown.speaker}</span>
                        <span
                            className="assault-comms-voice"
                            data-on={typing || undefined}
                            aria-hidden="true"
                        >
                            <i />
                            <i />
                            <i />
                            <i />
                            <i />
                        </span>
                    </div>
                    <Typed key={shown.id} text={shown.text} onTyping={setTyping} />
                </div>
            </div>
        </div>
    );
};
