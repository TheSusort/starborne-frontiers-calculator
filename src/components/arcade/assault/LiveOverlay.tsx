import React, { useEffect, useState } from 'react';
import type { AssaultState } from '../../../utils/arcade/assault/types';
import type { AssaultStage } from './stage/AssaultStage';
import { Coach } from './ui/CoachOverlay';
import type { CoachPrompt } from './ui/coach';
import { ForkLabels } from './ui/ForkLabels';
import { forkLabels, type ForkLabelPair } from './ui/forkPlacement';

interface LiveOverlayProps {
    stage: React.RefObject<AssaultStage | null>;
    state: React.RefObject<AssaultState | null>;
    prompt: CoachPrompt | null;
}

/** What of the overlay is pinned to things in the scene: it follows them every frame, on its own,
 *  so the rest of the game never renders at that rate. */
export const LiveOverlay: React.FC<LiveOverlayProps> = ({ stage, state, prompt }) => {
    const [fork, setFork] = useState<ForkLabelPair | null>(null);
    const [ship, setShip] = useState({ x: 0, y: 0 });
    const following = prompt?.at === 'ship';
    useEffect(() => {
        let raf = 0;
        const frame = () => {
            raf = requestAnimationFrame(frame);
            const s = state.current;
            const project = (at: { x: number; y: number; z: number }) =>
                stage.current?.project(at) ?? null;
            // Null stays the same null, so a sector without a fork ahead renders nothing.
            setFork(s ? forkLabels(s.fork, project) : null);
            if (!s || !following) return;
            const at = project({ x: s.player.x, y: s.player.y, z: 0 });
            if (at) setShip((p) => (Math.hypot(p.x - at.x, p.y - at.y) < 0.5 ? p : at));
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, [stage, state, following]);
    return (
        <>
            <ForkLabels labels={fork} />
            <Coach prompt={following ? prompt : null} x={ship.x} y={ship.y} />
        </>
    );
};
