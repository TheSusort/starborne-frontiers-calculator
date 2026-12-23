import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getRarity } from '../../../../constants/rarities';
import type { Ship } from '../../../../types/ship';
import type { ShipVisual } from '../../ships/shipVisuals';
import { fleetLayout, GAP } from './fleetLayout';
import { useReducedMotion } from './overlay';

/** Lines of tiles kept rendered beyond each edge of the view. */
const OVERSCAN = 2;
/** The size assumed until the box has been measured. */
const UNMEASURED = { width: 400, height: 420 };

interface TileProps {
    ship: Ship;
    portraitUrl: string | null;
    selected: boolean;
    left: number;
    top: number;
    width: number;
    height: number;
    onSelect: (ship: Ship) => void;
}

const Tile = memo<TileProps>(
    ({ ship, portraitUrl, selected, left, top, width, height, onSelect }) => (
        <button
            type="button"
            className={`assault-tile ${getRarity(ship.rarity)?.textColor ?? ''}`}
            style={{ transform: `translate(${left}px, ${top}px)`, width, height }}
            aria-pressed={selected}
            aria-label={ship.name}
            // The arrow keys browse from anywhere, so the fleet is a single tab stop.
            tabIndex={selected ? 0 : -1}
            data-launches={selected || undefined}
            onClick={() => onSelect(ship)}
        >
            {portraitUrl ? (
                <img src={portraitUrl} alt="" loading="lazy" decoding="async" draggable={false} />
            ) : (
                <span className="assault-tile-blank">{ship.name.slice(0, 2)}</span>
            )}
            <span className="assault-tile-name">{ship.name}</span>
        </button>
    )
);
Tile.displayName = 'Tile';

interface FleetGridProps {
    ships: readonly Ship[];
    selectedId: string | null;
    onSelect: (ship: Ship) => void;
    visualOf: (ship: Ship) => ShipVisual;
    /** Counts the keys that have moved the selection; the focus follows each of them. */
    browsed: number;
    /** Kept at the number of tiles in a row, for a step up or down. */
    columnsRef: React.MutableRefObject<number>;
}

/** The fleet's portraits, of which only those near the view, and the selected one, are rendered. */
export const FleetGrid: React.FC<FleetGridProps> = ({
    ships,
    selectedId,
    onSelect,
    visualOf,
    browsed,
    columnsRef,
}) => {
    const box = useRef<HTMLDivElement>(null);
    const reduced = useReducedMotion();
    const [size, setSize] = useState(UNMEASURED);
    const [firstLine, setFirstLine] = useState(0);
    const layout = useMemo(
        () => fleetLayout(size.width, size.height, ships.length),
        [size, ships.length]
    );
    const { strip, columns, tileWidth, tileHeight, pitch, lines } = layout;
    columnsRef.current = columns;

    useLayoutEffect(() => {
        const el = box.current;
        if (!el || typeof ResizeObserver !== 'function') return;
        const measure = () => {
            const width = el.clientWidth;
            const height = el.clientHeight;
            if (width === 0 || height === 0) return;
            setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const selectedIndex = ships.findIndex((s) => s.id === selectedId);
    const view = strip ? size.width : size.height;
    useEffect(() => {
        const el = box.current;
        if (!el || selectedIndex < 0 || typeof el.scrollTo !== 'function') return;
        const start = Math.floor(selectedIndex / columns) * pitch;
        const at = strip ? el.scrollLeft : el.scrollTop;
        if (start >= at && start + pitch <= at + view) return;
        const to = Math.max(0, start - (view - pitch) / 2);
        // A smooth scroll across a big fleet would render every tile on the way.
        const far = Math.abs(to - at) > view * 2;
        el.scrollTo({
            [strip ? 'left' : 'top']: to,
            behavior: reduced || far ? 'instant' : 'smooth',
        });
    }, [selectedIndex, strip, columns, pitch, view, reduced]);
    useEffect(() => {
        if (browsed === 0) return;
        box.current
            ?.querySelector<HTMLElement>('[aria-pressed=true]')
            ?.focus({ preventScroll: true });
    }, [browsed]);

    const from = Math.max(0, firstLine - OVERSCAN) * columns;
    const to = Math.min(ships.length, (firstLine + Math.ceil(view / pitch) + OVERSCAN) * columns);
    const shown = Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
    if (selectedIndex >= 0 && (selectedIndex < from || selectedIndex >= to)) {
        shown.push(selectedIndex);
    }
    const total = lines * pitch - GAP;
    return (
        <div
            ref={box}
            className="assault-fleet"
            data-strip={strip || undefined}
            onScroll={(e) => {
                const el = e.currentTarget;
                setFirstLine(Math.floor((strip ? el.scrollLeft : el.scrollTop) / pitch));
            }}
        >
            <div
                className="assault-fleet-run"
                style={strip ? { width: total, height: '100%' } : { height: total }}
            >
                {shown.map((index) => {
                    const ship = ships[index];
                    const line = Math.floor(index / columns);
                    return (
                        <Tile
                            key={ship.id}
                            ship={ship}
                            portraitUrl={visualOf(ship).portraitUrl}
                            selected={index === selectedIndex}
                            left={strip ? index * pitch : (index % columns) * (tileWidth + GAP)}
                            top={strip ? 0 : line * pitch}
                            width={tileWidth}
                            height={tileHeight}
                            onSelect={onSelect}
                        />
                    );
                })}
            </div>
        </div>
    );
};
