import { useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';

/** Eases a displayed number toward `value` over `duration` ms (exponential ease-out). Jumps
 *  straight to the value under `prefers-reduced-motion`. */
export const useCountUp = (value: number, duration = 700): number => {
    const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
    const [shown, setShown] = useState(value);
    const fromRef = useRef(value);

    useEffect(() => {
        if (reduced) {
            fromRef.current = value;
            setShown(value);
            return;
        }
        const from = fromRef.current;
        if (from === value) return;
        const start = performance.now();
        let frame = 0;
        const tick = (now: number) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(2, -10 * t);
            const next = t >= 1 ? value : from + (value - from) * eased;
            fromRef.current = next;
            setShown(next);
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [value, duration, reduced]);

    return shown;
};
