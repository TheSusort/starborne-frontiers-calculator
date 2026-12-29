import { isTextTarget } from '../flightInput';

/** How far a finger must travel, as a share of the screen's smaller side, to cross the arena. */
const TOUCH_REACH = 0.62;
const DOUBLE_TAP_MS = 280;
const TAP_TRAVEL_PX = 14;
/** Screens per second the keyboard and a full stick move the pointer. */
const KEY_SPEED = 2.3;
const STICK_SPEED = 3;
const STICK_DEAD_ZONE = 0.16;
/** With auto-launch, painted missiles leave this long after the last new lock. */
export const AUTO_LAUNCH_SECONDS = 0.35;

const LEFT_BUTTON = 1;
const RIGHT_BUTTON = 2;

export type PilotDevice = 'mouse' | 'touch' | 'keyboard' | 'gamepad';

export interface PilotInput {
    /** The pointer, -1..1 on both axes, +y up. */
    nx: number;
    ny: number;
    paint: boolean;
    /** Pressed since the last `take`. */
    roll: -1 | 0 | 1;
    ability: boolean;
}

export interface PilotTuning {
    /** Multiply the travel of a finger, and of the keys and the stick. */
    sensitivity: number;
    keySensitivity: number;
    /** Up steers down on the keys and the stick. */
    invertY: boolean;
    /** Launch painted missiles without letting go: always, never, or only for a finger. */
    autoLaunch: 'auto' | 'on' | 'off';
}

const DEFAULT_TUNING: PilotTuning = {
    sensitivity: 1,
    keySensitivity: 1,
    invertY: false,
    autoLaunch: 'auto',
};

export interface PilotOptions {
    /** Whether the ship can be flown right now. Steering and held buttons are followed anyway, so a
     *  finger or button already down when flight begins counts. */
    active: () => boolean;
    /** The device to go by until one is used; the mouse when left out. */
    device?: PilotDevice;
    /** The device last used, whenever it changes. */
    onDevice?: (device: PilotDevice) => void;
    /** The gamepad's start button. */
    onPause?: () => void;
    /** A gamepad press while the ship cannot be flown, as the key it stands for in a menu. */
    onMenu?: (
        key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Enter' | 'Escape'
    ) => void;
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
const ROLL_KEYS = new Set(['shift', 'q']);
const ABILITY_KEYS = new Set(['e', 'f']);

/** Standard-mapping gamepad buttons. */
const PAD = { paint: [0, 7], roll: [1, 4, 5], ability: [2, 3, 6], pause: [9] } as const;
/** The stick pushed right over, as buttons of its own. */
const STICK = { up: 100, down: 101, left: 102, right: 103 } as const;
const STICK_PRESS = 0.6;
const PAD_MENU = [
    ['ArrowUp', [12, STICK.up]],
    ['ArrowDown', [13, STICK.down]],
    ['ArrowLeft', [14, STICK.left]],
    ['ArrowRight', [15, STICK.right]],
    ['Enter', [0]],
    ['Escape', [1]],
] as const;

interface Finger {
    id: number;
    x: number;
    y: number;
    travel: number;
}

/**
 * Mouse, touch, keyboard and gamepad, merged into one pilot. The mouse steers by position; a finger
 * steers by how far it drags and paints locks while it is down; keys and the stick push the pointer
 * around. A second finger tapped anywhere on the canvas rolls.
 */
export function createPilotInput(
    element: HTMLElement,
    { active, device: initial = 'mouse', onDevice, onPause, onMenu }: PilotOptions
) {
    const state: PilotInput = { nx: 0, ny: 0, paint: false, roll: 0, ability: false };
    let tuning = DEFAULT_TUNING;
    const held = new Set<string>();
    let device = initial;
    let finger: Finger | null = null;
    let lastTap = Number.NEGATIVE_INFINITY;
    /** Which way the ship last moved sideways, for a roll without a direction. */
    let lean: -1 | 1 = 1;
    /** The mouse buttons down, as `MouseEvent.buttons`, less those pressed on something else. */
    let buttons = 0;
    let elsewhere = 0;
    let keyPaint = false;
    let padPaint = false;
    let padDown: ReadonlySet<number> = new Set();
    let stick: readonly [number, number] = [0, 0];
    let usedPad = -1;
    /** Locks painted when last asked, and seconds since they grew. */
    let locks = 0;
    let sinceLock = 0;

    const noteDevice = (next: PilotDevice) => {
        if (next === device) return;
        device = next;
        onDevice?.(next);
    };
    const steerTo = (nx: number, ny: number) => {
        if (Math.abs(nx - state.nx) > 0.004) lean = nx > state.nx ? 1 : -1;
        state.nx = clamp1(nx);
        state.ny = clamp1(ny);
    };
    const roll = (towards = 0) => {
        if (!active()) return;
        const keys = [...held].reduce((sum, k) => sum + (STEER[k]?.[0] ?? 0), towards);
        state.roll = keys !== 0 ? (keys > 0 ? 1 : -1) : lean;
    };
    const ability = () => {
        if (active()) state.ability = true;
    };

    // A browser sends `pointerdown` for the first mouse button only and `pointerup` for the last;
    // a button pressed or let go in between arrives as a `pointermove`. So every mouse event is
    // read for the buttons it reports.
    const readButtons = (e: PointerEvent) => {
        const pressed = e.buttons & ~buttons & ~elsewhere;
        if (pressed !== 0 && e.target !== element) elsewhere |= pressed;
        elsewhere &= e.buttons;
        const now = e.buttons & ~elsewhere;
        if ((now & RIGHT_BUTTON) !== 0 && (buttons & RIGHT_BUTTON) === 0) roll();
        buttons = now;
    };
    const onMouse = (e: PointerEvent) => {
        noteDevice('mouse');
        const box = element.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) {
            steerTo(
                ((e.clientX - box.left) / box.width) * 2 - 1,
                1 - ((e.clientY - box.top) / box.height) * 2
            );
        }
        readButtons(e);
    };

    const onMove = (e: PointerEvent) => {
        if (e.pointerType !== 'touch') {
            onMouse(e);
            return;
        }
        if (!finger || e.pointerId !== finger.id) return;
        const reach = (Math.min(element.clientWidth, element.clientHeight) * TOUCH_REACH) / 2;
        const dx = e.clientX - finger.x;
        const dy = e.clientY - finger.y;
        finger.travel += Math.abs(dx) + Math.abs(dy);
        finger.x = e.clientX;
        finger.y = e.clientY;
        const gain = tuning.sensitivity / Math.max(1, reach);
        steerTo(state.nx + dx * gain, state.ny - dy * gain);
    };
    const onDown = (e: PointerEvent) => {
        if (e.pointerType !== 'touch') {
            onMouse(e);
            return;
        }
        if (e.target !== element) return;
        noteDevice('touch');
        if (finger) {
            roll();
            return;
        }
        finger = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 };
        if (e.timeStamp - lastTap < DOUBLE_TAP_MS) {
            roll();
            lastTap = Number.NEGATIVE_INFINITY;
        }
    };
    const onUp = (e: PointerEvent) => {
        if (e.pointerType !== 'touch') {
            readButtons(e);
            return;
        }
        if (!finger || e.pointerId !== finger.id) return;
        if (e.type === 'pointerup' && finger.travel < TAP_TRAVEL_PX) lastTap = e.timeStamp;
        finger = null;
    };
    const onContextMenu = (e: Event) => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey || isTextTarget(e.target)) return;
        const key = e.key.toLowerCase();
        if (key in STEER) held.add(key);
        else if (key === ' ') keyPaint = true;
        else if (ROLL_KEYS.has(key)) {
            if (!e.repeat) roll();
        } else if (ABILITY_KEYS.has(key)) {
            if (!e.repeat) ability();
        } else return;
        // Outside flight the keys belong to the menus.
        if (!active()) return;
        noteDevice('keyboard');
        e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
        const key = e.key.toLowerCase();
        held.delete(key);
        if (key === ' ') keyPaint = false;
    };
    const release = () => {
        held.clear();
        finger = null;
        buttons = 0;
        elsewhere = 0;
        keyPaint = false;
        padPaint = false;
        locks = 0;
        sinceLock = 0;
        state.paint = false;
        state.roll = 0;
        state.ability = false;
    };

    /** Reads every gamepad as one: all their buttons, and the stick pushed furthest. */
    const poll = () => {
        const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
        const down = new Set<number>();
        let push = 0;
        stick = [0, 0];
        for (const pad of pads) {
            if (!pad?.connected || pad.mapping !== 'standard') continue;
            pad.buttons.forEach((b, i) => {
                if (b.pressed) down.add(i);
            });
            const [x = 0, y = 0] = pad.axes;
            const far = Math.hypot(x, y);
            if (far > STICK_DEAD_ZONE || pad.buttons.some((b) => b.pressed)) usedPad = pad.index;
            if (far <= Math.max(push, STICK_DEAD_ZONE)) continue;
            push = far;
            // The dead zone's edge is zero, so the ship never jumps as the stick leaves it.
            const gain = (Math.min(1, far) - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE) / far;
            stick = [x * gain, -y * gain];
        }
        if (stick[0] < -STICK_PRESS) down.add(STICK.left);
        if (stick[0] > STICK_PRESS) down.add(STICK.right);
        if (stick[1] > STICK_PRESS) down.add(STICK.up);
        if (stick[1] < -STICK_PRESS) down.add(STICK.down);
        if (down.size > 0 || push > 0) noteDevice('gamepad');
        const before = padDown;
        // Set before anything is answered, so a press counts once whatever it sets off.
        padDown = down;
        const pressed = (codes: readonly number[]) =>
            codes.some((i) => down.has(i) && !before.has(i));
        padPaint = PAD.paint.some((i) => down.has(i));
        if (pressed(PAD.pause)) onPause?.();
        else if (active()) {
            if (pressed(PAD.roll)) roll(stick[0]);
            if (pressed(PAD.ability)) ability();
        } else for (const [key, codes] of PAD_MENU) if (pressed(codes)) onMenu?.(key);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    element.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);

    return {
        state,
        get device() {
            return device;
        },
        tune(next: PilotTuning): void {
            tuning = next;
        },
        /** Reads the gamepads; once a frame in every phase, before `update`. */
        poll,
        /** Moves the pointer for the keys and stick held, and settles whether the ship paints.
         *  Once a frame; `painted` is how many locks the ship holds. */
        update(dt: number, painted: number): void {
            let x = stick[0] * STICK_SPEED;
            let y = stick[1] * STICK_SPEED;
            for (const key of held) {
                x += (STEER[key]?.[0] ?? 0) * KEY_SPEED;
                y += (STEER[key]?.[1] ?? 0) * KEY_SPEED;
            }
            if (x !== 0 || y !== 0) {
                const step = tuning.keySensitivity * dt;
                steerTo(state.nx + x * step, state.ny + y * step * (tuning.invertY ? -1 : 1));
            }
            state.paint = (buttons & LEFT_BUTTON) !== 0 || keyPaint || padPaint || finger !== null;

            sinceLock = painted > locks || painted === 0 ? 0 : sinceLock + dt;
            locks = painted;
            const auto =
                tuning.autoLaunch === 'on' || (tuning.autoLaunch === 'auto' && finger !== null);
            // Letting go for one frame launches what is painted.
            if (auto && painted > 0 && sinceLock >= AUTO_LAUNCH_SECONDS) {
                state.paint = false;
                sinceLock = 0;
            }
        },
        /** Clears the presses a simulation step has used. */
        take(): void {
            state.roll = 0;
            state.ability = false;
        },
        pressAbility: ability,
        pressRoll: () => roll(),
        centre(): void {
            state.nx = 0;
            state.ny = -0.1;
        },
        release,
        /** A short rumble on the pad in use, where the browser has one. */
        rumble(strength: number, ms: number): void {
            if (device !== 'gamepad' || typeof navigator.getGamepads !== 'function') return;
            const pad = navigator.getGamepads()[usedPad];
            const motor = (pad as { vibrationActuator?: GamepadHapticActuator } | null | undefined)
                ?.vibrationActuator;
            void motor
                ?.playEffect?.('dual-rumble', {
                    duration: ms,
                    strongMagnitude: strength,
                    weakMagnitude: strength * 0.6,
                })
                .catch(() => undefined);
        },
        dispose(): void {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerdown', onDown);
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
