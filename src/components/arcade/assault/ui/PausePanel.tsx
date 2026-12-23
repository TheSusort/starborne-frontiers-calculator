import React, { useRef, useState } from 'react';
import { Button } from '../../../ui/Button';
import { ControlsList } from './ControlsList';
import { usePanel, useRefocus } from './overlay';
import type { AssaultSettings } from './settings';
import { SettingsPanel } from './SettingsPanel';
import './assault.css';

interface PausePanelProps {
    /** Also called by Escape, which goes back one step first when the settings are open or the end
     *  of the run waits for a yes. The P key is the game's. */
    onResume: () => void;
    /** Ends the run with its score, as a destroyed ship does. Called after a second press. */
    onEndRun: () => void;
    soundOn: boolean;
    onToggleSound: () => void;
    settings: AssaultSettings;
    onSettings: (next: AssaultSettings) => void;
    touch: boolean;
}

/** The pause screen. */
export const PausePanel: React.FC<PausePanelProps> = ({
    onResume,
    onEndRun,
    soundOn,
    onToggleSound,
    settings,
    onSettings,
    touch,
}) => {
    const [view, setView] = useState<'controls' | 'settings' | 'ending'>('controls');
    const panel = useRef<HTMLDivElement>(null);
    const back = () => setView('controls');
    usePanel(panel, view === 'controls' ? onResume : back);
    useRefocus(panel, view);
    return (
        <div className="assault-ui assault-screen">
            <div
                ref={panel}
                tabIndex={-1}
                role="dialog"
                aria-label={view === 'settings' ? 'Settings' : 'Paused'}
                className="card assault-panel assault-pause"
            >
                <h2 className="assault-pause-title assault-display">
                    {view === 'settings' ? 'Settings' : 'Paused'}
                </h2>
                <div className="assault-pause-body">
                    {view === 'settings' ? (
                        <SettingsPanel settings={settings} onChange={onSettings} touch={touch} />
                    ) : (
                        <ControlsList touch={touch} />
                    )}
                </div>
                {view === 'settings' && (
                    <div className="assault-go assault-go-done">
                        <Button className="assault-btn assault-btn-hot" size="lg" onClick={back}>
                            Done
                        </Button>
                    </div>
                )}
                {view === 'ending' && (
                    <div className="assault-go assault-ending" role="group" aria-label="End run">
                        <p>End this run? Your score counts.</p>
                        <Button
                            className="assault-btn assault-btn-danger"
                            variant="secondary"
                            size="lg"
                            onClick={onEndRun}
                        >
                            End run
                        </Button>
                        <Button
                            className="assault-btn"
                            variant="secondary"
                            size="lg"
                            autoFocus
                            onClick={back}
                        >
                            Keep flying
                        </Button>
                    </div>
                )}
                {view === 'controls' && (
                    <div className="assault-go">
                        <Button
                            className="assault-btn assault-btn-hot"
                            size="lg"
                            onClick={onResume}
                        >
                            Resume
                        </Button>
                        <Button
                            className="assault-btn"
                            variant="secondary"
                            size="lg"
                            onClick={() => setView('settings')}
                        >
                            Settings
                        </Button>
                        <Button
                            className="assault-btn"
                            variant="secondary"
                            size="lg"
                            aria-pressed={soundOn}
                            onClick={onToggleSound}
                        >
                            Sound {soundOn ? 'on' : 'off'}
                        </Button>
                        <Button
                            className="assault-btn"
                            variant="secondary"
                            size="lg"
                            onClick={() => setView('ending')}
                        >
                            End run
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
};
