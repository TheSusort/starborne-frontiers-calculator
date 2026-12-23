import React, { useEffect, useRef, useState } from 'react';
import type { Upgrade } from '../../../../utils/arcade/assault/upgrades';
import { RevealText, KeyCap } from './OverlayParts';
import { UpgradeEmblem } from './UpgradeEmblem';
import { emblemOf } from './upgradeArt';
import { cssVars, useReducedMotion } from './overlay';
import './assault.css';

/** Input is ignored this long after opening, as the player is still flying with held buttons. */
const GRACE_MS = 500;
/** The chosen card's flourish, before `onPick` is called. */
const PICK_MS = 460;

interface DraftPanelProps {
    choices: Upgrade[];
    /** Ids of the upgrades installed so far, one entry per copy. */
    owned: string[];
    sectorName: string;
    nextName: string;
    /** Called once. */
    onPick: (id: string) => void;
}

/** Pick one upgrade between sectors: 1, 2, 3, or the arrows and Enter, or a click. */
export const DraftPanel: React.FC<DraftPanelProps> = ({
    choices,
    owned,
    sectorName,
    nextName,
    onPick,
}) => {
    const reduced = useReducedMotion();
    const [active, setActive] = useState(-1);
    const [picked, setPicked] = useState<number | null>(null);
    const cards = useRef<(HTMLButtonElement | null)[]>([]);
    const openedAt = useRef(0);

    useEffect(() => {
        openedAt.current = performance.now();
    }, []);

    const pick = (index: number) => {
        if (!choices[index] || picked !== null) return;
        if (performance.now() - openedAt.current < GRACE_MS) return;
        setPicked(index);
    };

    const pickedId = picked === null ? null : choices[picked].id;
    const onPickRef = useRef(onPick);
    onPickRef.current = onPick;
    useEffect(() => {
        if (pickedId === null) return;
        const id = window.setTimeout(() => onPickRef.current(pickedId), reduced ? 0 : PICK_MS);
        return () => window.clearTimeout(id);
    }, [pickedId, reduced]);

    const move = (delta: number) => {
        if (choices.length === 0 || picked !== null) return;
        const next = active < 0 ? 0 : (active + delta + choices.length) % choices.length;
        setActive(next);
        cards.current[next]?.focus({ preventScroll: true });
    };

    // The window listener reads the latest closure through this ref, so it binds once.
    const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
    onKeyRef.current = (e) => {
        const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1] ?? '';
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(-1);
        else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(1);
        else if (e.key === 'Enter' && !e.repeat) pick(Math.max(0, active));
        else if (digit && !e.repeat) pick(Number(digit) - 1);
        else return;
        e.preventDefault();
    };
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    return (
        <div
            className="assault-ui assault-draft"
            role="dialog"
            aria-label="Choose an upgrade"
            data-picked={picked !== null || undefined}
        >
            <div className="assault-draft-head">
                <div className="assault-draft-title assault-display">
                    <RevealText text="Choose an upgrade" step={0.018} />
                </div>
                <div className="assault-draft-route">
                    <span>{sectorName}</span>
                    <i aria-hidden="true" />
                    <b>{nextName}</b>
                </div>
            </div>
            <div className="assault-draft-cards">
                {choices.map((u, i) => {
                    const have = owned.filter((id) => id === u.id).length;
                    return (
                        <button
                            key={u.id}
                            type="button"
                            ref={(el) => {
                                cards.current[i] = el;
                            }}
                            className="assault-draft-card"
                            data-family={u.rare ? 'rare' : emblemOf(u.id).family}
                            data-active={active === i || undefined}
                            data-picked={picked === i || undefined}
                            style={cssVars({ '--i': i })}
                            onClick={() => pick(i)}
                            onFocus={() => setActive(i)}
                            onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(i)}
                        >
                            <span className="assault-draft-inner">
                                {u.rare && <span className="assault-draft-foil" />}
                                <span className="assault-draft-art">
                                    <span className="assault-draft-glow" />
                                    <UpgradeEmblem id={u.id} className="assault-draft-emblem" />
                                </span>
                                <span className="assault-draft-text">
                                    <span className="assault-draft-name">{u.name}</span>
                                    <span className="assault-draft-desc">{u.description}</span>
                                </span>
                                <span className="assault-draft-foot">
                                    <span
                                        className="assault-pips"
                                        role="img"
                                        aria-label={`${have} of ${u.max} installed`}
                                    >
                                        {Array.from({ length: u.max }, (_, p) => (
                                            <i
                                                key={p}
                                                data-on={p < have || undefined}
                                                data-next={p === have || undefined}
                                            />
                                        ))}
                                    </span>
                                    {u.rare && <span className="assault-draft-rare">Rare</span>}
                                    <span className="assault-draft-key">
                                        <KeyCap>{i + 1}</KeyCap>
                                    </span>
                                </span>
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
};
