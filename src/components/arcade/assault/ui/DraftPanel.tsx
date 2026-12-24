import React, { useEffect, useMemo, useRef, useState } from 'react';
import { upgradeById, type Upgrade } from '../../../../utils/arcade/assault/upgrades';
import { RevealText, KeyCap } from './OverlayParts';
import { UpgradeEmblem } from './UpgradeEmblem';
import { emblemOf, upgradeColor } from './upgradeArt';
import { cssHex, cssVars, useGrace, usePanel, useReducedMotion } from './overlay';
import { synergyOf } from './synergy';
import './assault.css';

/** Input is ignored this long after opening, as the player is still flying with held buttons. */
const GRACE_MS = 500;
/** The chosen card's flourish, before `onPick` is called. */
const PICK_MS = 460;

interface DraftPanelProps {
    /** At least one. */
    choices: Upgrade[];
    /** Ids of the upgrades installed so far, one entry per copy. */
    owned: string[];
    sectorName: string;
    nextName: string;
    hull: number;
    maxHull: number;
    /** A fulfilled contract put a rare upgrade among the choices. */
    contractRare?: boolean;
    /** Called once. */
    onPick: (id: string) => void;
    /** The upgrade under the pointer or the arrow keys, as it changes, and null once the panel is
     *  gone. `upgradeColor` gives its light. */
    onHover?: (id: string | null) => void;
}

interface CardProps {
    upgrade: Upgrade;
    index: number;
    have: number;
    /** The names of the upgrades already installed. */
    installed: ReadonlySet<string>;
    active: boolean;
    picked: boolean;
    onPick: () => void;
    onActive: () => void;
}

const Card = React.forwardRef<HTMLButtonElement, CardProps>(
    ({ upgrade: u, index, have, installed, active, picked, onPick, onActive }, ref) => {
        const { effect, pair, partners } = synergyOf(u.description);
        return (
            <button
                type="button"
                ref={ref}
                className="assault-draft-card"
                data-family={emblemOf(u.id).family}
                data-active={active || undefined}
                data-picked={picked || undefined}
                style={cssVars({ '--i': index, '--family': cssHex(upgradeColor(u.id)) })}
                onClick={onPick}
                onFocus={onActive}
                onPointerEnter={(e) => e.pointerType === 'mouse' && onActive()}
            >
                <span className="assault-draft-inner">
                    {u.rare && <span className="assault-draft-foil" />}
                    <span className="assault-draft-art">
                        <span className="assault-draft-glow" />
                        <UpgradeEmblem id={u.id} className="assault-draft-emblem" />
                    </span>
                    <span className="assault-draft-text">
                        <span className="assault-draft-name">
                            {u.name}
                            {u.rare && <span className="assault-draft-rare">Rare</span>}
                            {!u.endless && (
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
                            )}
                        </span>
                        {effect && <span className="assault-draft-desc">{effect}</span>}
                        {pair && (
                            <span
                                className="assault-draft-pair"
                                data-on={partners.some((p) => installed.has(p)) || undefined}
                            >
                                {pair}
                            </span>
                        )}
                    </span>
                    <span className="assault-draft-key">
                        <KeyCap>{index + 1}</KeyCap>
                    </span>
                </span>
            </button>
        );
    }
);
Card.displayName = 'Card';

/** Pick one upgrade between sectors: 1, 2, 3, or the arrows and Enter, or a click. It fills the
 *  left of a landscape screen or the lower half of a portrait one; the rest is the ship's. */
export const DraftPanel: React.FC<DraftPanelProps> = ({
    choices,
    owned,
    sectorName,
    nextName,
    hull,
    maxHull,
    contractRare = false,
    onPick,
    onHover,
}) => {
    const reduced = useReducedMotion();
    const [active, setActive] = useState(-1);
    const [picked, setPicked] = useState<number | null>(null);
    const panel = useRef<HTMLDivElement>(null);
    const cards = useRef<(HTMLButtonElement | null)[]>([]);
    const graceOver = useGrace(GRACE_MS);
    usePanel(panel);

    const pick = (index: number) => {
        if (!choices[index] || picked !== null || !graceOver()) return;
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

    const hoveredId = choices[picked ?? active]?.id ?? null;
    const onHoverRef = useRef(onHover);
    onHoverRef.current = onHover;
    useEffect(() => onHoverRef.current?.(hoveredId), [hoveredId]);
    useEffect(() => () => onHoverRef.current?.(null), []);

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

    const installed = useMemo(
        () => new Set(owned.map((id) => upgradeById(id)?.name ?? id)),
        [owned]
    );
    const left = maxHull > 0 ? Math.max(0, Math.min(1, hull / maxHull)) : 0;
    return (
        <div
            ref={panel}
            tabIndex={-1}
            className="assault-ui assault-draft assault-showcase"
            role="dialog"
            aria-label="Choose an upgrade"
            data-picked={picked !== null || undefined}
        >
            <div className="assault-draft-panel">
                <div className="assault-draft-head">
                    <div className="assault-draft-title assault-display">
                        <RevealText text="Choose an upgrade" step={0.018} />
                    </div>
                    <div className="assault-draft-route">
                        <span>{sectorName}</span>
                        <i aria-hidden="true" />
                        <b>{nextName}</b>
                    </div>
                    {contractRare && (
                        <div className="assault-draft-reward">
                            Contract fulfilled: a rare upgrade
                        </div>
                    )}
                </div>
                <div className="assault-draft-cards">
                    {choices.map((u, i) => (
                        <Card
                            key={u.id}
                            ref={(el) => {
                                cards.current[i] = el;
                            }}
                            upgrade={u}
                            index={i}
                            have={owned.filter((id) => id === u.id).length}
                            installed={installed}
                            active={active === i}
                            picked={picked === i}
                            onPick={() => pick(i)}
                            onActive={() => setActive(i)}
                        />
                    ))}
                </div>
                <div
                    className="assault-draft-hull"
                    data-state={left <= 0.25 ? 'critical' : left <= 0.5 ? 'hurt' : 'fine'}
                >
                    <span>Hull</span>
                    <span className="assault-draft-hull-bar" aria-hidden="true">
                        <i style={{ transform: `scaleX(${left})` }} />
                    </span>
                    <b>
                        {Math.ceil(hull)}
                        <small> / {Math.round(maxHull)}</small>
                    </b>
                </div>
            </div>
        </div>
    );
};
