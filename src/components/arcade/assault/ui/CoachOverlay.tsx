import React, { useLayoutEffect, useRef } from 'react';
import type { CoachPrompt } from './coach';
import { KeyCap } from './OverlayParts';
import './assault.css';

/** The hint itself: what to press, and what it does. */
export const CoachTag: React.FC<{ prompt: CoachPrompt }> = ({ prompt }) => (
    <span className="assault-coach-tag" data-done={prompt.done || undefined}>
        {prompt.done ? (
            <svg viewBox="0 0 20 20" className="assault-coach-tick" aria-hidden="true">
                <path d="M3.5 10.5l4.5 4.5 9-10" pathLength={1} />
            </svg>
        ) : (
            prompt.keys.map((key) => <KeyCap key={key}>{key}</KeyCap>)
        )}
        <span>{prompt.text}</span>
    </span>
);

interface CoachProps {
    prompt: CoachPrompt | null;
    /** The ship on screen, in pixels from the layer's top left corner. */
    x: number;
    y: number;
}

/** Share of the layer's smaller side from the ship's centre down to the hint, and pixels on top. */
const DROP_SHARE = 0.07;
const DROP_PX = 14;
/** How far beside the ship the hint sits when there is no room below it. */
const ASIDE_SHARE = 0.17;
/** The strip along the bottom that belongs to the gauges; upright, thumb buttons and the missiles
 *  above them make it taller. */
const GAUGES_PX = 88;
const GAUGES_UPRIGHT_PX = 176;
/** Extra room the hint needs to move back below the ship, so it never flips to and fro. */
const HYSTERESIS_PX = 24;
const EDGE_PX = 12;

/**
 * The hints that hang by the ship: below it, as everything that matters comes from above, or beside
 * it when it flies low. Those about a gauge are drawn by `AssaultHud`.
 */
export const Coach: React.FC<CoachProps> = ({ prompt, x, y }) => {
    const layer = useRef<HTMLDivElement>(null);
    const tag = useRef<HTMLDivElement>(null);
    const aside = useRef(false);
    const shown = prompt?.at === 'ship' ? prompt : null;

    useLayoutEffect(() => {
        const box = layer.current;
        const el = tag.current;
        if (!box || !el) return;
        const { clientWidth: w, clientHeight: h } = box;
        const small = Math.min(w, h);
        const drop = small * DROP_SHARE + DROP_PX;
        const gauges = w < h ? GAUGES_UPRIGHT_PX : GAUGES_PX;
        const floor = h - gauges - (aside.current ? HYSTERESIS_PX : 0);
        aside.current = y + drop + el.offsetHeight > floor;
        const half = el.offsetWidth / 2;
        const reach = small * ASIDE_SHARE + half;
        const at = aside.current ? x + (x > w / 2 ? -reach : reach) : x;
        const left = Math.min(w - half - EDGE_PX, Math.max(half + EDGE_PX, at)) - half;
        const top = aside.current ? y - el.offsetHeight / 2 : y + drop;
        el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        el.dataset.aside = aside.current ? (x > w / 2 ? 'left' : 'right') : 'no';
    });

    return (
        <div ref={layer} className="assault-ui assault-coach" role="status">
            {shown && (
                <div key={shown.id} ref={tag} className="assault-coach-at">
                    <CoachTag prompt={shown} />
                </div>
            )}
        </div>
    );
};
