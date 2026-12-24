export const FLIGHT_START_EVENT = 'app:flight:start';
export const FLIGHT_END_EVENT = 'app:flight:end';

/** Viewport coordinates and size of the background fighter the player clicked. */
export interface FlightOrigin {
    x: number;
    y: number;
    size: number;
}

/** The arcade's games: the synthwave lane runner and the 3D rail shooter. */
export type ArcadeGame = 'runner' | 'assault';

export interface FlightStartDetail {
    /** Only the runner has an entrance from the background fighter. */
    origin?: FlightOrigin;
    /** The runner unless set. */
    game?: ArcadeGame;
}

export function requestFlight(origin?: FlightOrigin): void {
    window.dispatchEvent(
        new CustomEvent<FlightStartDetail>(FLIGHT_START_EVENT, { detail: { origin } })
    );
}

/** Opens Frontier Assault. */
export function requestAssault(): void {
    window.dispatchEvent(
        new CustomEvent<FlightStartDetail>(FLIGHT_START_EVENT, { detail: { game: 'assault' } })
    );
}

export function announceFlightEnd(): void {
    window.dispatchEvent(new Event(FLIGHT_END_EVENT));
}
