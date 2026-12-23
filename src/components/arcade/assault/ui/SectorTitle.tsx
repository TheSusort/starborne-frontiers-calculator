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
}

/** The title card on entering a sector. It plays once in 3.2 s and ends invisible; give it a new
 *  `key` to play it again. */
export const SectorTitle: React.FC<SectorTitleProps> = ({ label, name, faction, accent }) => (
    <div className="assault-ui" style={cssVars({ '--accent': cssHex(accent) })} role="status">
        <div className="assault-sector-card">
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
