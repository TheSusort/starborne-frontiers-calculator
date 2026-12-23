/** Pixels between tiles. */
export const GAP = 8;
/** Width over height of a ship's portrait. */
const PORTRAIT_RATIO = 389 / 518;
const MIN_TILE_WIDTH = 82;

export interface FleetLayout {
    /** One line scrolling sideways, instead of a grid scrolling down. */
    strip: boolean;
    columns: number;
    tileWidth: number;
    tileHeight: number;
    /** Scroll distance from one line (a strip's column, a grid's row) to the next. */
    pitch: number;
    lines: number;
}

/** Fits the tiles to the box: a grid, or a single strip when it is too low for two rows. */
export function fleetLayout(width: number, height: number, count: number): FleetLayout {
    const columns = Math.max(3, Math.floor((width + GAP) / (MIN_TILE_WIDTH + GAP)));
    const tileWidth = (width - GAP * (columns - 1)) / columns;
    const tileHeight = tileWidth / PORTRAIT_RATIO;
    if (height < tileHeight * 1.6) {
        const stripWidth = height * PORTRAIT_RATIO;
        return {
            strip: true,
            columns: 1,
            tileWidth: stripWidth,
            tileHeight: height,
            pitch: stripWidth + GAP,
            lines: count,
        };
    }
    return {
        strip: false,
        columns,
        tileWidth,
        tileHeight,
        pitch: tileHeight + GAP,
        lines: Math.ceil(count / columns),
    };
}
