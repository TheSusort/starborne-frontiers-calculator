import React, { useEffect, useRef } from 'react';
import { sectorAt, sectorLabel } from '../../../../utils/arcade/assault/sectors';
import type { AssaultResult } from '../../../../utils/arcade/assault/types';
import { Button } from '../../../ui/Button';
import { cssVars, useCountFromZero } from './overlay';
import './assault.css';

interface DebriefPanelProps {
    result: AssaultResult;
    best: number;
    isBest: boolean;
    shipName: string;
    onRetry: () => void;
    onHangar: () => void;
    onQuit: () => void;
    /** The leaderboard; it takes the panel's right half where there is room. */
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

/** The run's summary. */
export const DebriefPanel: React.FC<DebriefPanelProps> = ({
    result,
    best,
    isBest,
    shipName,
    onRetry,
    onHangar,
    onQuit,
    children,
}) => {
    const score = useCountFromZero(result.score, 350, 1500);
    const panel = useRef<HTMLDivElement>(null);
    // The panel takes focus rather than a button: a held Space would press that on release.
    useEffect(() => panel.current?.focus({ preventScroll: true }), []);
    const reached = result.sector - 1;
    return (
        <div className="assault-ui assault-screen">
            <div
                ref={panel}
                tabIndex={-1}
                role="dialog"
                aria-label="Run summary"
                className="card assault-panel assault-debrief"
                data-wide={children ? true : undefined}
            >
                <div className="assault-debrief-main">
                    <h2 className="assault-debrief-ship assault-display">{shipName}</h2>
                    <p className="assault-debrief-end">
                        {sectorLabel(reached)}, {sectorAt(reached).name}
                    </p>
                    <p className="assault-debrief-score" data-best={isBest || undefined}>
                        {score.toLocaleString('en-US')}
                    </p>
                    <p className="assault-debrief-best" data-best={isBest || undefined}>
                        {isBest
                            ? 'New personal best'
                            : `Personal best ${best.toLocaleString('en-US')}`}
                    </p>
                    <dl className="assault-facts">
                        <Fact label="Kills" index={0}>
                            {result.kills.toLocaleString('en-US')}
                        </Fact>
                        <Fact label="Best multiplier" index={1}>
                            ×{result.bestMultiplier}
                        </Fact>
                        <Fact label="Bosses" index={2}>
                            {result.bossesDown}
                        </Fact>
                        <Fact label="Grazes" index={3}>
                            {result.grazes}
                        </Fact>
                        <Fact label="Time" index={4}>
                            {clock(result.seconds)}
                        </Fact>
                    </dl>
                    <div className="assault-debrief-go">
                        <Button className="assault-btn assault-btn-hot" size="lg" onClick={onRetry}>
                            Fly again
                        </Button>
                        <Button
                            className="assault-btn"
                            variant="secondary"
                            size="lg"
                            onClick={onHangar}
                        >
                            Hangar
                        </Button>
                        <Button
                            className="assault-btn"
                            variant="secondary"
                            size="lg"
                            onClick={onQuit}
                        >
                            Quit
                        </Button>
                    </div>
                </div>
                {children && <div className="assault-debrief-side">{children}</div>}
            </div>
        </div>
    );
};
