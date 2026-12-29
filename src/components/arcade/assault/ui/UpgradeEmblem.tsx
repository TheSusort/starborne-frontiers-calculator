import React from 'react';
import { emblemOf } from './upgradeArt';

/** An upgrade's mark, drawn in the current colour. */
export const UpgradeEmblem: React.FC<{ id: string; className?: string }> = ({
    id,
    className = '',
}) => (
    <svg
        viewBox="0 0 64 64"
        aria-hidden="true"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
    >
        {emblemOf(id).art}
    </svg>
);
