import { isTextTarget } from '../flightInput';

/** How far a finger must travel, as a share of the screen's smaller side, to cross the arena. */
const TOUCH_REACH = 0.62;
const DOUBLE_TAP_MS = 280;
const TAP_TRAVEL_PX = 14;
/** Screens per second the keyboard moves the pointer. */
const KEY_SPEED = 2.3;

export interface PilotInput {
    /** The pointer, -1..1 on both axes, +y up. */
    nx: number;
    ny: number;
    paint: boolean;
    /** Pressed since the last `take`. */
    roll: -1 | 0 | 1;
    ability: boolean;
}

const clamp1 = (n: number) => Math.max(-1, Math.min(1, n));

const STEER: Record<string, readonly [number, number]> = {
    arrowleft: [-1, 0],
    a: [-1, 0],
    arrowright: [1, 0],
    d: [1, 0],
    arrowup: [0, 1],
    w: [0, 1],
    arrowdown: [0, -1],
    s: [0, -1],
};

/**
 * Mouse, touch and keyboard, merged into one pilot. The mouse steers by position; a finger steers
 * by how far it drags, paints locks while down and launches them when lifted; keys push the
 * pointer around. The game listens on `element` and the window only while `active` returns true.
 */
export function createPilotInput(element: HTMLElement, active: () => boolean) {
    const state: PilotInput = { nx: 0, ny: 0, paint: false, roll: 0, ability: false };
    const held = new Set<string>();
    let touch: { id: number; x: number; y: number; travel: number } | null = null;
    let lastTap = 0;
    /** Which way the ship last moved sideways, for a roll without a direction. */
    let lean: -1 | 1 = 1;
    let mousePaint = false;
    let keyPaint = false;

    const steerTo = (nx: number, ny: number) => {
        if (Math.abs(nx - state.nx) > 0.004) lean = nx > state.nx ? 1 : -1;
        state.nx = clamp1(nx);
        state.ny = clamp1(ny);
    };
    const roll = () => {
        const keys = [...held].reduce((sum, k) => sum + (STEER[k]?.[0] ?? 0), 0);
        state.roll = keys !== 0 ? (keys > 0 ? 1 : -1) : lean;
    };

    const onMove = (e: PointerEvent) => {
        if (e.pointerType !== 'touch') {
            const box = element.getBoundingClientRect();
            steerTo(
                ((e.clientX - box.left) / box.width) * 2 - 1,
                1 - ((e.clientY - box.top) / box.height) * 2
            );
            return;
        }
        if (!touch || e.pointerId !== touch.id) return;
        const reach = (Math.min(element.clientWidth, element.clientHeight) * TOUCH_REACH) / 2;
        const dx = e.clientX - touch.x;
        const dy = e.clientY - touch.y;
        touch.travel += Math.abs(dx) + Math.abs(dy);
        touch.x = e.clientX;
        touch.y = e.clientY;
        steerTo(state.nx + dx / reach, state.ny - dy / reach);
    };
    const onDown = (e: PointerEvent) => {
        if (!active()) return;
        if (e.pointerType !== 'touch') {
            onMove(e);
            if (e.button === 0) mousePaint = true;
            if (e.button === 2) roll();
            return;
        }
        if (touch) return;
        touch = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 };
        element.setPointerCapture?.(e.pointerId);
        if (e.timeStamp - lastTap < DOUBLE_TAP_MS) {
            roll();
            lastTap = 0;
        }
    };
    const onUp = (e: PointerEvent) => {
        if (e.pointerType !== 'touch') {
            if (e.button === 0) mousePaint = false;
            return;
        }
        if (!touch || e.pointerId !== touch.id) return;
        if (touch.travel < TAP_TRAVEL_PX) lastTap = e.timeStamp;
        touch = null;
    };
    const onContextMenu = (e: Event) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => {
        if (!active() || e.ctrlKey || e.metaKey || e.altKey || isTextTarget(e.target)) return;
        const key = e.key.toLowerCase();
        if (key in STEER) held.add(key);
        else if (key === ' ') keyPaint = true;
        else if (key === 'shift') {
            if (!e.repeat) roll();
        } else if (key === 'e' || key === 'f') {
            if (!e.repeat) state.ability = true;
        } else return;
        e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
        const key = e.key.toLowerCase();
        held.delete(key);
        if (key === ' ') keyPaint = false;
    };
    const release = () => {
        held.clear();
        touch = null;
        mousePaint = false;
        keyPaint = false;
        state.paint = false;
        state.roll = 0;
        state.ability = false;
    };

    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    element.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);

    return {
        state,
        /** Moves the pointer for the keys held; once a frame. */
        update(dt: number): void {
            let x = 0;
            let y = 0;
            for (const key of held) {
                x += STEER[key]?.[0] ?? 0;
                y += STEER[key]?.[1] ?? 0;
            }
            if (x !== 0 || y !== 0) {
                steerTo(state.nx + x * KEY_SPEED * dt, state.ny + y * KEY_SPEED * dt);
            }
            state.paint = mousePaint || keyPaint || touch !== null;
        },
        /** Clears the presses a simulation step has used. */
        take(): void {
            state.roll = 0;
            state.ability = false;
        },
        pressAbility(): void {
            state.ability = true;
        },
        pressRoll(): void {
            roll();
        },
        centre(): void {
            state.nx = 0;
            state.ny = -0.1;
        },
        release,
        dispose(): void {
            element.removeEventListener('pointermove', onMove);
            element.removeEventListener('pointerdown', onDown);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            element.removeEventListener('contextmenu', onContextMenu);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('blur', release);
        },
    };
}

export type PilotControls = ReturnType<typeof createPilotInput>;
