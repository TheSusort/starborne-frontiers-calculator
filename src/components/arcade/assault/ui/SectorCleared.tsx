import React from 'react';
import { CONTRACTS } from '../../../../utils/arcade/assault/contracts';
import type { ContractKind } from '../../../../utils/arcade/assault/types';
import { RevealText } from './OverlayParts';
import { cssVars, useCountFromZero } from './overlay';
import './assault.css';

interface SectorClearedProps {
    name: string;
    /** Points for beating the boss quickly; null shows none. */
    bonus: number | null;
    /** The contract this sector was flown under, now fulfilled. */
    contract?: ContractKind | null;
    /** How long it is on screen before the draft opens. */
    seconds?: number;
}

const Bonus: React.FC<{ value: number }> = ({ value }) => {
    const shown = useCountFromZero(value, 450, 700);
    return (
        <span className="assault-cleared-bonus">
            <b>+{shown.toLocaleString('en-US')}</b> time bonus
        </span>
    );
};

/** The beat after a boss falls. It fades out over the last 0.3 s of its `seconds` and ends
 *  invisible; give it a new `key` to play it again. */
export const SectorCleared: React.FC<SectorClearedProps> = ({
    name,
    bonus,
    contract = null,
    seconds = 2.6,
}) => (
    <div className="assault-ui assault-over" role="status">
        <div className="assault-cleared" style={cssVars({ '--life': `${seconds}s` })}>
            <div className="assault-cleared-flare" aria-hidden="true" />
            <div className="assault-cleared-name">{name}</div>
            <div className="assault-cleared-title assault-display">
                <RevealText text="Sector cleared" from={0.05} step={0.018} />
            </div>
            <div className="assault-cleared-line" aria-hidden="true" />
            <div className="assault-cleared-pay">
                {bonus !== null && bonus > 0 && <Bonus value={bonus} />}
                {contract && (
                    <span className="assault-cleared-contract">
                        {CONTRACTS[contract].name} contract fulfilled
                    </span>
                )}
            </div>
        </div>
    </div>
);
