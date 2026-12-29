import React, { useEffect, useRef } from 'react';
import { sectorAt, sectorLabel } from '../../../../utils/arcade/assault/sectors';
import type { AssaultResult } from '../../../../utils/arcade/assault/types';
import { Button } from '../../../ui/Button';
import { KeyCap } from './OverlayParts';
import { cssVars, keyBelongsToFocus, useCountFromZero, useGrace, usePanel } from './overlay';
import './assault.css';

/** Keys are ignored this long after opening, as the player was still flying with them. */
const GRACE_MS = 600;
const SCORE_DELAY_MS = 350;
const SCORE_MS = 1300;
/** The sparks of a new personal best. */
const SPARKS = 22;

interface DebriefPanelProps {
    result: AssaultResult;
    best: number;
    isBest: boolean;
    shipName: string;
    /** One remark about the run; see `runInsight`. */
    insight?: string | null;
    /** Also called by Enter and R. */
    onRetry: () => void;
    /** Also called by Escape. */
    onHangar: () => void;
    onQuit: () => void;
    touch?: boolean;
    /** The leaderboard, below the numbers. */
    children?: React.ReactNode;
}

const clock = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const Fact: React.FC<{ label: string; index: number; children: React.ReactNode }> = ({
    label,
    index,
    children,
}) => (
    <div className="assault-fact" style={cssVars({ '--i': index })}>
        <dt>{label}</dt>
        <dd>{children}</dd>
    </div>
);

/** Shards that burst from the score, spread evenly with a little disorder. */
const Celebration: React.FC = () => (
    <span className="assault-sparks" aria-hidden="true">
        {Array.from({ length: SPARKS }, (_, i) => (
            <i
                key={i}
                style={cssVars({
                    '--a': `${(i / SPARKS) * 360 + ((i * 47) % 17)}deg`,
                    '--far': `${90 + ((i * 61) % 110)}px`,
                    '--late': `${((i * 29) % 12) * 0.02}s`,
                })}
            />
        ))}
    </span>
);

/** Whether another dialog, such as a name prompt, has the focus. */
function focusIsElsewhere(panel: HTMLElement | null): boolean {
    const dialog = document.activeElement?.closest('[role=dialog]');
    return !!dialog && !!panel && !dialog.contains(panel) && dialog !== panel;
}

/** The run's summary, on the left of a landscape screen or the lower half of a portrait one; the
 *  rest is the ship's. */
export const DebriefPanel: React.FC<DebriefPanelProps> = ({
    result,
    best,
    isBest,
    shipName,
    insight = null,
    onRetry,
    onHangar,
    onQuit,
    touch = false,
    children,
}) => {
    const score = useCountFromZero(result.score, SCORE_DELAY_MS, SCORE_MS);
    const panel = useRef<HTMLDivElement>(null);
    const graceOver = useGrace(GRACE_MS);
    usePanel(panel, () => graceOver() && onHangar());

    // The window listener reads the latest closure through this ref, so it binds once.
    const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
    onKeyRef.current = (e) => {
        if (e.key !== 'Enter' && e.key !== 'r' && e.key !== 'R') return;
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !graceOver()) return;
        if (keyBelongsToFocus(e.key) || focusIsElsewhere(panel.current)) return;
        e.preventDefault();
        onRetry();
    };
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const reached = result.sector - 1;
    const landed = isBest && score >= result.score;
    return (
        <div className="assault-ui assault-screen assault-showcase">
            <div
                ref={panel}
                tabIndex={-1}
                role="dialog"
                aria-label="Run summary"
                className="card assault-panel assault-debrief"
            >
                <header className="assault-debrief-head">
                    <h2 className="assault-debrief-ship assault-display">{shipName}</h2>
                    <p className="assault-debrief-end">
                        {sectorLabel(reached)}, {sectorAt(reached).name}
                    </p>
                    <p className="assault-debrief-score" data-best={isBest || undefined}>
                        {landed && <Celebration />}
                        <span>{score.toLocaleString('en-US')}</span>
                    </p>
                    <p className="assault-debrief-best" data-best={isBest || undefined}>
                        {isBest
                            ? 'New personal best'
                            : `Personal best ${best.toLocaleString('en-US')}`}
                    </p>
                </header>
                <div className="assault-debrief-body">
                    {insight && <p className="assault-insight">{insight}</p>}
                    <dl className="assault-facts">
                        <Fact label="Kills" index={0}>
                            {result.kills.toLocaleString('en-US')}
                        </Fact>
                        <Fact label="Bosses" index={1}>
                            {result.bossesDown}
                        </Fact>
                        <Fact label="Multiplier" index={2}>
                            ×{result.bestMultiplier}
                        </Fact>
                        <Fact label="Best salvo" index={3}>
                            {result.stats.bestSalvo}
                        </Fact>
                        <Fact label="Counters" index={4}>
                            {result.stats.counters}
                        </Fact>
                        <Fact label="Time" index={5}>
                            {clock(result.seconds)}
                        </Fact>
                    </dl>
                    {children && <div className="assault-debrief-board">{children}</div>}
                </div>
                <div className="assault-go assault-debrief-go">
                    <Button className="assault-btn assault-btn-hot" size="lg" onClick={onRetry}>
                        Fly again
                        {!touch && <KeyCap>R</KeyCap>}
                    </Button>
                    <Button
                        className="assault-btn"
                        variant="secondary"
                        size="lg"
                        onClick={onHangar}
                    >
                        Hangar
                    </Button>
                    <Button className="assault-btn" variant="secondary" size="lg" onClick={onQuit}>
                        Quit
                    </Button>
                </div>
            </div>
        </div>
    );
};
