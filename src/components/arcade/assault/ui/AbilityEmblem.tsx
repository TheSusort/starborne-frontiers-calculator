import React from 'react';
import type { AbilityKind } from '../../../../utils/arcade/assault/types';

const ART: Record<AbilityKind, React.ReactNode> = {
    lance: (
        <>
            <path d="M32 3v58" strokeWidth="5" />
            <path d="M25 58V24l7-14 7 14v34" opacity="0.55" />
            <path d="M13 52V36l6-9M51 52V36l-6-9" />
            <path d="M5 46v-6M59 46v-6" opacity="0.55" />
        </>
    ),
    bastion: (
        <>
            <path d="M32 4l24 14v28L32 60 8 46V18z" />
            <path d="M32 14l15 9v18l-15 9-15-9V23z" fill="currentColor" fillOpacity="0.28" />
            <path d="M32 4v10M56 18l-9 5M56 46l-9-5M32 60V50M8 46l9-5M8 18l9 5" opacity="0.6" />
        </>
    ),
    stasis: (
        <>
            <path d="M32 4v56M7.8 18l48.4 28M56.2 18L7.8 46" />
            <path
                d="M25 9l7 7 7-7M25 55l7-7 7 7M8.6 27l9.6-2.6L15.6 15M48.4 49l-2.6-9.4 9.6-2.6M55.4 27l-9.6-2.6L48.4 15M15.6 49l2.6-9.4L8.6 37"
                opacity="0.6"
            />
            <circle cx="32" cy="32" r="7" fill="currentColor" fillOpacity="0.35" />
        </>
    ),
    swarm: (
        <>
            <path d="M32 20v24M20 32h24" strokeWidth="6" />
            <path
                d="M32 3l5 9h-10zM61 32l-9 5V27zM32 61l-5-9h10zM3 32l9-5v10z"
                fill="currentColor"
            />
            <path
                d="M44 9a26 26 0 0 1 11 11M55 44a26 26 0 0 1-11 11M20 55A26 26 0 0 1 9 44M9 20A26 26 0 0 1 20 9"
                opacity="0.6"
            />
        </>
    ),
};

/** The mark of a ship's assault ability, drawn in the current colour. */
export const AbilityEmblem: React.FC<{ kind: AbilityKind; className?: string }> = ({
    kind,
    className = '',
}) => (
    <svg
        viewBox="0 0 64 64"
        aria-hidden="true"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
        strokeLinecap="round"
    >
        {ART[kind]}
    </svg>
);
