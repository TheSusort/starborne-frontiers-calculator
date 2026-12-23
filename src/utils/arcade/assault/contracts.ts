import type { ContractKind } from './types';

export interface Contract {
    kind: ContractKind;
    name: string;
    /** What it changes for the sector, on the gate and in the HUD. */
    description: string;
    /** Points earned in a sector flown under it are multiplied by this. */
    score: number;
}

/** Risks a pilot can take on at the start of a sector. Clearing the sector puts a rare upgrade in
 *  the next draft. Swarm multiplies points the least, as its extra enemies are worth points
 *  themselves. */
export const CONTRACTS: Record<ContractKind, Contract> = {
    swarm: {
        kind: 'swarm',
        name: 'Swarm',
        description: 'Half again as many enemies in every wave, and all of them shoot.',
        score: 1.2,
    },
    storm: {
        kind: 'storm',
        name: 'Rough Skies',
        description: "The sector's hazards come twice as often.",
        score: 1.5,
    },
    elite: {
        kind: 'elite',
        name: 'Elite Wing',
        description: 'Fighters and heavies are tougher and shoot faster.',
        score: 1.5,
    },
    bare: {
        kind: 'bare',
        name: 'Bare Hull',
        description: 'Your shield recharges at half its pace.',
        score: 1.5,
    },
};
