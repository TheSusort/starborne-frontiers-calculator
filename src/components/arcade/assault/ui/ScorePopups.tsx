import React, { memo } from 'react';
import { cssVars } from './overlay';
import './assault.css';

export type PopupTone = 'score' | 'big' | 'salvo' | 'counter' | 'graze' | 'ring' | 'warning';

export interface ScorePopup {
    id: number;
    /** Pixels from the layer's top left corner to the popup's centre. */
    x: number;
    y: number;
    text: string;
    tone: PopupTone;
}

/** Popups on screen at once; the oldest give way. */
const MAX_POPUPS = 8;

const Popup = memo<{ popup: ScorePopup; onDone?: (id: number) => void }>(({ popup, onDone }) => (
    <span
        className="assault-popup"
        style={cssVars({ '--x': `${Math.round(popup.x)}px`, '--y': `${Math.round(popup.y)}px` })}
    >
        <span
            className="assault-popup-text"
            data-tone={popup.tone}
            onAnimationEnd={() => onDone?.(popup.id)}
        >
            {popup.text}
        </span>
    </span>
));
Popup.displayName = 'Popup';

interface ScorePopupsProps {
    popups: readonly ScorePopup[];
    /** Called once a popup has faded, so its owner can drop it. */
    onDone?: (id: number) => void;
}

/** Floats points and call-outs off the spot they were earned. */
export const ScorePopups: React.FC<ScorePopupsProps> = ({ popups, onDone }) => (
    <div className="assault-ui assault-over" aria-hidden="true">
        {popups.slice(-MAX_POPUPS).map((p) => (
            <Popup key={p.id} popup={p} onDone={onDone} />
        ))}
    </div>
);
