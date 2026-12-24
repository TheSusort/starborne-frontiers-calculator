import { CONTRACTS } from '../../../../utils/arcade/assault/contracts';
import type { ContractKind, Fork, Vec3 } from '../../../../utils/arcade/assault/types';
import { FORK_NEAR } from './coach';

export interface ForkLabel {
    /** Pixels from the layer's top left corner to the top of the gate. */
    x: number;
    y: number;
    title: string;
    text: string;
    /** The contract behind this gate; the plain gate has none. */
    contract?: ContractKind;
}

export interface ForkLabelPair {
    left: ForkLabel;
    right: ForkLabel;
}

type Project = (at: Vec3) => { x: number; y: number } | null | undefined;

/** The labels of a fork coming up, placed by the camera's `project`, or null. */
export function forkLabels(fork: Fork | null, project: Project): ForkLabelPair | null {
    if (!fork || fork.resolved || fork.z < FORK_NEAR || fork.z > -4) return null;
    const y = fork.y + fork.r;
    const left = project({ x: -fork.x, y, z: fork.z });
    const right = project({ x: fork.x, y, z: fork.z });
    if (!left || !right) return null;
    const { name, description, score } = CONTRACTS[fork.contract];
    const risky = {
        title: `${name} ×${score}`,
        text: description,
        contract: fork.contract,
    };
    const plain = { title: 'Clear path', text: 'The sector as it is.' };
    return {
        left: { ...left, ...(fork.side === -1 ? risky : plain) },
        right: { ...right, ...(fork.side === 1 ? risky : plain) },
    };
}
