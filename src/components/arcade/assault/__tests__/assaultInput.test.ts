// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    AUTO_LAUNCH_SECONDS,
    createPilotInput,
    type PilotControls,
    type PilotDevice,
    type PilotTuning,
} from '../assaultInput';

let element: HTMLDivElement;
let controls: PilotControls;
let active: boolean;
let devices: PilotDevice[];
let pauses: number;
let menu: string[];

interface PointerInit {
    x?: number;
    y?: number;
    buttons?: number;
    touch?: boolean;
    at?: number;
    id?: number;
    target?: EventTarget;
}

/** jsdom has no PointerEvent with a pointer type, so the fields are set on a MouseEvent. */
function pointer(type: string, init: PointerInit = {}) {
    const e = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x ?? 400,
        clientY: init.y ?? 200,
        buttons: init.buttons ?? 0,
    });
    Object.defineProperty(e, 'pointerType', { value: init.touch ? 'touch' : 'mouse' });
    Object.defineProperty(e, 'pointerId', { value: init.id ?? 1 });
    Object.defineProperty(e, 'timeStamp', { value: init.at ?? 0 });
    (init.target ?? element).dispatchEvent(e);
}
const finger = (type: string, init: PointerInit = {}) => pointer(type, { ...init, touch: true });

const key = (type: 'keydown' | 'keyup', name: string, target: EventTarget = window) =>
    target.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true }));

const tuned = (over: Partial<PilotTuning>): PilotTuning => ({
    sensitivity: 1,
    keySensitivity: 1,
    invertY: false,
    autoLaunch: 'auto',
    ...over,
});

beforeEach(() => {
    element = document.createElement('div');
    document.body.appendChild(element);
    Object.defineProperty(element, 'clientWidth', { value: 800 });
    Object.defineProperty(element, 'clientHeight', { value: 400 });
    element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 400 }) as DOMRect;
    active = true;
    devices = [];
    pauses = 0;
    menu = [];
    controls = createPilotInput(element, {
        active: () => active,
        onDevice: (d) => devices.push(d),
        onPause: () => pauses++,
        onMenu: (key) => menu.push(key),
    });
});
afterEach(() => {
    controls.dispose();
    element.remove();
    vi.unstubAllGlobals();
});

describe('mouse', () => {
    it('steers by position, up being positive', () => {
        pointer('pointermove', { x: 800, y: 0 });
        expect(controls.state).toMatchObject({ nx: 1, ny: 1 });
        pointer('pointermove', { x: 200, y: 300 });
        expect(controls.state).toMatchObject({ nx: -0.5, ny: -0.5 });
    });

    it('paints while the left button is held, even if it is let go elsewhere', () => {
        pointer('pointerdown', { buttons: 1 });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(true);
        pointer('pointerup', { buttons: 0, target: window });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(false);
    });

    it('rolls with the right button, the way the ship last moved', () => {
        pointer('pointermove', { x: 100 });
        pointer('pointerdown', { x: 100, buttons: 2 });
        expect(controls.state.roll).toBe(-1);
        controls.take();
        pointer('pointermove', { x: 90, buttons: 2 });
        expect(controls.state.roll).toBe(0);
    });

    // Between the first press and the last release a browser reports buttons only as moves.
    it('rolls while painting, and launches when left is let go before right', () => {
        pointer('pointerdown', { buttons: 1 });
        pointer('pointermove', { buttons: 3 });
        controls.update(0.01, 0);
        expect(controls.state.roll).not.toBe(0);
        expect(controls.state.paint).toBe(true);
        pointer('pointermove', { buttons: 2 });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(false);
        pointer('pointerup', { buttons: 0 });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(false);
    });

    it('starts painting with right already held', () => {
        pointer('pointerdown', { buttons: 2 });
        pointer('pointermove', { buttons: 3 });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(true);
    });

    it('ignores a press on a button of the overlay until it is let go', () => {
        const button = document.createElement('button');
        document.body.appendChild(button);
        pointer('pointerdown', { buttons: 1, target: button });
        pointer('pointermove', { buttons: 1 });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(false);
        pointer('pointerup', { buttons: 0 });
        pointer('pointerdown', { buttons: 1 });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(true);
        button.remove();
    });
});

describe('touch', () => {
    it('steers by the drag, not by where the finger lands', () => {
        finger('pointerdown', { x: 700, y: 50 });
        expect(controls.state).toMatchObject({ nx: 0, ny: 0 });
        finger('pointermove', { x: 762, y: 50 });
        expect(controls.state.nx).toBeCloseTo(0.5);
        expect(controls.state.ny).toBeCloseTo(0);
    });

    it('follows the sensitivity', () => {
        controls.tune(tuned({ sensitivity: 2 }));
        finger('pointerdown', { x: 100, y: 100 });
        finger('pointermove', { x: 131, y: 100 });
        expect(controls.state.nx).toBeCloseTo(0.5);
    });

    it('launches by itself once no new lock comes, and goes on painting', () => {
        finger('pointerdown', { x: 100, y: 100 });
        controls.update(0.01, 1);
        controls.update(AUTO_LAUNCH_SECONDS - 0.02, 2);
        expect(controls.state.paint).toBe(true);
        controls.update(AUTO_LAUNCH_SECONDS + 0.01, 2);
        expect(controls.state.paint).toBe(false);
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(true);
    });

    it('waits for the finger to lift when auto-launch is off', () => {
        controls.tune(tuned({ autoLaunch: 'off' }));
        finger('pointerdown', { x: 100, y: 100 });
        controls.update(0.01, 3);
        controls.update(5, 3);
        expect(controls.state.paint).toBe(true);
        finger('pointerup', { x: 100, y: 100 });
        controls.update(0.01, 3);
        expect(controls.state.paint).toBe(false);
    });

    it('leaves the mouse to launch by hand unless asked', () => {
        pointer('pointerdown', { buttons: 1 });
        controls.update(0.01, 3);
        controls.update(5, 3);
        expect(controls.state.paint).toBe(true);
        controls.tune(tuned({ autoLaunch: 'on' }));
        controls.update(5, 3);
        expect(controls.state.paint).toBe(false);
    });

    it('rolls on a double tap but not on two slow taps', () => {
        const tap = (at: number) => {
            finger('pointerdown', { x: 100, y: 100, at });
            finger('pointerup', { x: 100, y: 100, at: at + 40 });
        };
        tap(1000);
        tap(1800);
        expect(controls.state.roll).toBe(0);
        tap(1950);
        expect(controls.state.roll).not.toBe(0);
    });

    it('rolls on a second finger, which does not steer', () => {
        finger('pointerdown', { x: 100, y: 100, id: 1 });
        finger('pointerdown', { x: 500, y: 100, id: 2 });
        expect(controls.state.roll).not.toBe(0);
        finger('pointermove', { x: 300, y: 100, id: 2 });
        expect(controls.state.nx).toBe(0);
    });

    it('lets go when the browser takes the finger away', () => {
        finger('pointerdown', { x: 100, y: 100 });
        finger('pointercancel', { x: 100, y: 100 });
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(false);
    });
});

describe('keyboard', () => {
    it('moves the pointer while a key is held and stops at the edge', () => {
        key('keydown', 'd');
        controls.update(0.1, 0);
        expect(controls.state.nx).toBeGreaterThan(0.1);
        controls.update(5, 0);
        expect(controls.state.nx).toBe(1);
        key('keyup', 'd');
        key('keydown', 'ArrowDown');
        controls.update(0.1, 0);
        expect(controls.state.nx).toBe(1);
        expect(controls.state.ny).toBeLessThan(0);
    });

    it('turns up and down over when asked', () => {
        controls.tune(tuned({ invertY: true }));
        key('keydown', 'w');
        controls.update(0.1, 0);
        expect(controls.state.ny).toBeLessThan(0);
    });

    it.each(['Shift', 'q'])('rolls towards the held key with %s', (roll) => {
        key('keydown', 'a');
        key('keydown', roll);
        key('keydown', 'e');
        expect(controls.state).toMatchObject({ roll: -1, ability: true });
        controls.take();
        expect(controls.state).toMatchObject({ roll: 0, ability: false });
    });

    it('leaves typing alone', () => {
        const input = document.createElement('input');
        document.body.appendChild(input);
        key('keydown', 'e', input);
        expect(controls.state.ability).toBe(false);
        input.remove();
    });
});

describe('gamepad', () => {
    interface FakePad {
        axes?: number[];
        pressed?: number[];
    }
    const plug = (...pads: FakePad[]) =>
        vi.stubGlobal('navigator', {
            getGamepads: () =>
                pads.map(({ axes = [0, 0], pressed = [] }, index) => ({
                    index,
                    connected: true,
                    mapping: 'standard',
                    axes,
                    buttons: Array.from({ length: 16 }, (_, i) => ({
                        pressed: pressed.includes(i),
                    })),
                })),
        });
    const frame = () => {
        controls.poll();
        controls.update(0.1, 0);
    };

    it('steers with the stick, up being up, past a dead zone', () => {
        plug({ axes: [0.1, 0.05] });
        frame();
        expect(controls.state).toMatchObject({ nx: 0, ny: 0 });
        plug({ axes: [1, -1] });
        frame();
        expect(controls.state.nx).toBeGreaterThan(0.1);
        expect(controls.state.ny).toBeGreaterThan(0.1);
        expect(devices).toEqual(['gamepad']);
    });

    it('paints while held and acts once per press', () => {
        plug({ pressed: [0, 1, 3] });
        frame();
        expect(controls.state).toMatchObject({ paint: true, ability: true });
        expect(controls.state.roll).not.toBe(0);
        controls.take();
        frame();
        expect(controls.state).toMatchObject({ paint: true, ability: false, roll: 0 });
        plug({ pressed: [9] });
        frame();
        frame();
        expect(pauses).toBe(1);
    });

    it('listens to every pad plugged in', () => {
        plug({}, { axes: [1, 0], pressed: [3] });
        frame();
        expect(controls.state.nx).toBeGreaterThan(0.1);
        expect(controls.state.ability).toBe(true);
    });

    it('works the menus instead while the ship cannot be flown, and start resumes', () => {
        active = false;
        plug({ pressed: [0, 15] });
        frame();
        expect(menu).toEqual(['ArrowRight', 'Enter']);
        plug({ axes: [0, 1] });
        frame();
        frame();
        plug({ pressed: [1, 3] });
        frame();
        expect(menu).toEqual(['ArrowRight', 'Enter', 'ArrowDown', 'Escape']);
        expect(controls.state).toMatchObject({ roll: 0, ability: false });
        plug({ pressed: [9] });
        frame();
        expect(pauses).toBe(1);
    });
});

describe('when the ship cannot be flown', () => {
    it('takes no presses', () => {
        active = false;
        key('keydown', 'e');
        key('keydown', 'q');
        finger('pointerdown', { id: 1 });
        finger('pointerdown', { id: 2 });
        expect(controls.state).toMatchObject({ ability: false, roll: 0 });
    });

    it('keeps following a finger and a button that went down before flight began', () => {
        active = false;
        finger('pointerdown', { x: 100, y: 100 });
        active = true;
        finger('pointermove', { x: 162, y: 100 });
        controls.update(0.01, 0);
        expect(controls.state.nx).toBeCloseTo(0.5);
        expect(controls.state.paint).toBe(true);
        finger('pointerup', { x: 162, y: 100 });
        active = false;
        pointer('pointerdown', { buttons: 1 });
        active = true;
        controls.update(0.01, 0);
        expect(controls.state.paint).toBe(true);
    });

    it('lets go of everything on release and when the window loses focus', () => {
        key('keydown', 'd');
        key('keydown', ' ');
        pointer('pointerdown', { buttons: 1 });
        window.dispatchEvent(new Event('blur'));
        const { nx } = controls.state;
        controls.update(0.2, 0);
        expect(controls.state).toMatchObject({ nx, paint: false });
    });
});

it('reports the device in use when it changes', () => {
    finger('pointerdown', { x: 1, y: 1 });
    finger('pointermove', { x: 2, y: 1 });
    key('keydown', 'd');
    pointer('pointermove', { x: 5 });
    expect(devices).toEqual(['touch', 'keyboard', 'mouse']);
});

it('goes by the device it is given until another is used', () => {
    controls.dispose();
    devices = [];
    controls = createPilotInput(element, {
        active: () => true,
        device: 'touch',
        onDevice: (d) => devices.push(d),
    });
    expect(controls.device).toBe('touch');
    finger('pointerdown', { x: 1, y: 1 });
    expect(devices).toEqual([]);
    key('keydown', 'd');
    expect(controls.device).toBe('keyboard');
});
