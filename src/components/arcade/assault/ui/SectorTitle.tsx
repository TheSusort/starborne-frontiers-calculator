import React from 'react';
import { RevealText } from './OverlayParts';
import { cssHex, cssVars } from './overlay';
import './assault.css';

interface SectorTitleProps {
    /** "Sector 3" */
    label: string;
    name: string;
    faction: string;
    /** 0xrrggbb. */
    accent: number;
    /** A fork is coming up: the card makes way for the labels on its gates. */
    fork?: boolean;
}

const SECONDS = 3.2;
const SECONDS_BEFORE_FORK = 1.8;

/** The title card on entering a sector. It plays once in SECONDS and ends invisible; give it a new
 *  `key` to play it again. */
export const SectorTitle: React.FC<SectorTitleProps> = ({
    label,
    name,
    faction,
    accent,
    fork = false,
}) => (
    <div
        className="assault-ui assault-over"
        style={cssVars({ '--accent': cssHex(accent) })}
        role="status"
    >
        <div
            className="assault-sector-card"
            style={cssVars({ '--life': `${fork ? SECONDS_BEFORE_FORK : SECONDS}s` })}
        >
            <div className="assault-sector-top">
                <i aria-hidden="true" />
                <span>{label}</span>
            </div>
            <div className="assault-sector-title assault-display">
                <RevealText text={name} from={0.28} />
            </div>
            <div className="assault-sector-bottom">
                <span>{faction} space</span>
                <i aria-hidden="true" />
            </div>
        </div>
    </div>
);
