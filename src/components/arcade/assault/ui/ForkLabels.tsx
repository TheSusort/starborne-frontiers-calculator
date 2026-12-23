import React from 'react';
import { ContractEmblem } from './combatArt';
import type { ForkLabel, ForkLabelPair } from './forkPlacement';
import { cssVars } from './overlay';
import './assault.css';

const Label: React.FC<{ label: ForkLabel; side: 'left' | 'right' }> = ({ label, side }) => (
    <div
        className="assault-fork-label"
        data-side={side}
        data-contract={label.contract}
        style={cssVars({ '--x': `${Math.round(label.x)}px`, '--y': `${Math.round(label.y)}px` })}
    >
        <div className="assault-fork-plate">
            <span className="assault-fork-title">
                {label.contract && <ContractEmblem kind={label.contract} />}
                {label.title}
            </span>
            <span className="assault-fork-text">{label.text}</span>
        </div>
        <i aria-hidden="true" />
    </div>
);

/** What waits behind each of a fork's two gates, on the gates themselves (see `forkLabels`). The
 *  labels keep to their own half of the screen, however near each other the gates still look. */
export const ForkLabels: React.FC<{ labels: ForkLabelPair | null }> = ({ labels }) =>
    labels && (
        <div className="assault-ui assault-over" role="status">
            <Label label={labels.left} side="left" />
            <Label label={labels.right} side="right" />
        </div>
    );
