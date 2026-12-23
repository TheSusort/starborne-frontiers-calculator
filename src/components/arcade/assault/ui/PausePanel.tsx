import React, { useEffect, useRef } from 'react';
import { Button } from '../../../ui/Button';
import { ControlsList } from './ControlsList';
import { useCoarsePointer } from './overlay';
import './assault.css';

interface PausePanelProps {
    onResume: () => void;
    onQuit: () => void;
    musicOn: boolean;
    onToggleMusic: () => void;
}

/** The pause screen. The P, M and Esc keys it lists are its owner's to handle. */
export const PausePanel: React.FC<PausePanelProps> = ({
    onResume,
    onQuit,
    musicOn,
    onToggleMusic,
}) => {
    const touch = useCoarsePointer();
    const panel = useRef<HTMLDivElement>(null);
    // The panel takes focus rather than a button: a held Space would press that on release.
    useEffect(() => panel.current?.focus({ preventScroll: true }), []);
    return (
        <div className="assault-ui assault-screen">
            <div
                ref={panel}
                tabIndex={-1}
                role="dialog"
                aria-label="Paused"
                className="card assault-panel assault-pause"
            >
                <h2 className="assault-pause-title assault-display">Paused</h2>
                <ControlsList touch={touch} />
                <div className="assault-debrief-go">
                    <Button className="assault-btn assault-btn-hot" size="lg" onClick={onResume}>
                        Resume
                    </Button>
                    <Button
                        className="assault-btn"
                        variant="secondary"
                        size="lg"
                        aria-pressed={musicOn}
                        onClick={onToggleMusic}
                    >
                        Sound {musicOn ? 'on' : 'off'}
                    </Button>
                    <Button className="assault-btn" variant="secondary" size="lg" onClick={onQuit}>
                        Quit
                    </Button>
                </div>
            </div>
        </div>
    );
};
