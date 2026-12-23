import React from 'react';
import { RevealText } from './OverlayParts';
import { useCountFromZero } from './overlay';
import './assault.css';

interface SectorClearedProps {
    name: string;
    /** Points for beating the boss quickly; null shows none. */
    bonus: number | null;
}

const Bonus: React.FC<{ value: number }> = ({ value }) => {
    const shown = useCountFromZero(value, 900, 900);
    return (
        <div className="assault-cleared-bonus">
            <span className="assault-cleared-points">+{shown.toLocaleString('en-US')}</span>
            <span>time bonus</span>
        </div>
    );
};

/** The beat after a boss falls. It plays once in 4.6 s and ends invisible; give it a new `key` to
 *  play it again. */
export const SectorCleared: React.FC<SectorClearedProps> = ({ name, bonus }) => (
    <div className="assault-ui" role="status">
        <div className="assault-cleared">
            <div className="assault-cleared-flare" aria-hidden="true" />
            <div className="assault-cleared-name">{name}</div>
            <div className="assault-cleared-title assault-display">
                <RevealText text="Sector cleared" from={0.12} step={0.025} />
            </div>
            <div className="assault-cleared-line" aria-hidden="true" />
            {bonus !== null && <Bonus value={bonus} />}
        </div>
    </div>
);
