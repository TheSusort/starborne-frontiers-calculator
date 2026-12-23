// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPilotInput, type PilotControls } from '../assaultInput';

let element: HTMLDivElement;
let controls: PilotControls;
let active: boolean;

/** jsdom has no PointerEvent with a pointer type, so the fields are set on a MouseEvent. */
function pointer(
    type: string,
    init: { x: number; y: number; button?: number; touch?: boolean; at?: number; id?: number }
) {
    const e = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x,
        clientY: init.y,
        button: init.button ?? 0,
    });
    Object.defineProperty(e, 'pointerType', { value: init.touch ? 'touch' : 'mouse' });
    Object.defineProperty(e, 'pointerId', { value: init.id ?? 1 });
    Object.defineProperty(e, 'timeStamp', { value: init.at ?? 0 });
    element.dispatchEvent(e);
}

const key = (type: 'keydown' | 'keyup', name: string, target: EventTarget = window) =>
    target.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true }));

beforeEach(() => {
    element = document.createElement('div');
    document.body.appendChild(element);
    Object.defineProperty(element, 'clientWidth', { value: 800 });
    Object.defineProperty(element, 'clientHeight', { value: 400 });
    element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 400 }) as DOMRect;
    active = true;
    controls = createPilotInput(element, () => active);
});
afterEach(() => {
    controls.dispose();
    element.remove();
});

describe('mouse', () => {
    it('steers by position, up being positive', () => {
        pointer('pointermove', { x: 800, y: 0 });
        expect(controls.state).toMatchObject({ nx: 1, ny: 1 });
        pointer('pointermove', { x: 200, y: 300 });
        expect(controls.state).toMatchObject({ nx: -0.5, ny: -0.5 });
    });

    it('paints while the left button is held, even if it is let go elsewhere', () => {
        pointer('pointerdown', { x: 400, y: 200 });
        controls.update(0.01);
        expect(controls.state.paint).toBe(true);
        const up = new MouseEvent('pointerup', { button: 0 });
        Object.defineProperty(up, 'pointerType', { value: 'mouse' });
        window.dispatchEvent(up);
        controls.update(0.01);
        expect(controls.state.paint).toBe(false);
    });

    it('rolls with the right button, the way the ship last moved', () => {
        pointer('pointermove', { x: 100, y: 200 });
        pointer('pointerdown', { x: 100, y: 200, button: 2 });
        expect(controls.state.roll).toBe(-1);
        controls.take();
        expect(controls.state.roll).toBe(0);
    });
});

describe('touch', () => {
    it('steers by the drag, not by where the finger lands', () => {
        pointer('pointerdown', { x: 700, y: 50, touch: true });
        expect(controls.state).toMatchObject({ nx: 0, ny: 0 });
        pointer('pointermove', { x: 762, y: 50, touch: true });
        expect(controls.state.nx).toBeCloseTo(0.5);
        expect(controls.state.ny).toBeCloseTo(0);
    });

    it('paints while the finger is down and launches when it lifts', () => {
        pointer('pointerdown', { x: 100, y: 100, touch: true });
        controls.update(0.01);
        expect(controls.state.paint).toBe(true);
        pointer('pointerup', { x: 100, y: 100, touch: true });
        controls.update(0.01);
        expect(controls.state.paint).toBe(false);
    });

    it('rolls on a double tap but not on two slow taps', () => {
        const tap = (at: number) => {
            pointer('pointerdown', { x: 100, y: 100, touch: true, at });
            pointer('pointerup', { x: 100, y: 100, touch: true, at: at + 40 });
        };
        tap(1000);
        tap(1800);
        expect(controls.state.roll).toBe(0);
        tap(1950);
        expect(controls.state.roll).not.toBe(0);
    });

    it('follows one finger only', () => {
        pointer('pointerdown', { x: 100, y: 100, touch: true, id: 1 });
        pointer('pointermove', { x: 300, y: 100, touch: true, id: 2 });
        expect(controls.state.nx).toBe(0);
    });
});

describe('keyboard', () => {
    it('moves the pointer while a key is held and stops at the edge', () => {
        key('keydown', 'd');
        controls.update(0.1);
        expect(controls.state.nx).toBeGreaterThan(0.1);
        controls.update(5);
        expect(controls.state.nx).toBe(1);
        key('keyup', 'd');
        key('keydown', 'ArrowDown');
        controls.update(0.1);
        expect(controls.state.nx).toBe(1);
        expect(controls.state.ny).toBeLessThan(0);
    });

    it('rolls towards the held key and uses the ability once per press', () => {
        key('keydown', 'a');
        key('keydown', 'Shift');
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

describe('when the game is not flying', () => {
    it('takes no presses', () => {
        active = false;
        key('keydown', 'e');
        key('keydown', ' ');
        pointer('pointerdown', { x: 1, y: 1 });
        controls.update(0.1);
        expect(controls.state).toMatchObject({ ability: false, paint: false });
    });

    it('lets go of everything on release and when the window loses focus', () => {
        key('keydown', 'd');
        key('keydown', ' ');
        window.dispatchEvent(new Event('blur'));
        controls.update(0.2);
        expect(controls.state).toMatchObject({ nx: 0, paint: false });
    });
});
