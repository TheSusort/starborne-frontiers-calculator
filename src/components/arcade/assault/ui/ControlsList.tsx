import React from 'react';
import { KeyCap } from './OverlayParts';

interface ControlRow {
    keys: string[];
    does: string;
}

const MOUSE_CONTROLS: ControlRow[] = [
    { keys: ['Mouse'], does: 'Steer and aim. Your cannons fire by themselves.' },
    { keys: ['Left button', 'Space'], does: 'Hold to paint locks, let go to launch missiles.' },
    { keys: ['Right button', 'Shift'], does: 'Barrel roll. It bounces shots back.' },
    { keys: ['E'], does: 'Unleash your ability once it is charged.' },
    { keys: ['Esc', 'P'], does: 'Pause' },
    { keys: ['M'], does: 'Sound' },
];

const TOUCH_CONTROLS: ControlRow[] = [
    { keys: ['Drag'], does: 'Steer and aim. Your cannons fire by themselves.' },
    { keys: ['Finger down'], does: 'Paints locks. Lift it to launch missiles.' },
    { keys: ['Double tap', 'Left corner'], does: 'Barrel roll. It bounces shots back.' },
    { keys: ['Right corner'], does: 'Unleash your ability once it is charged.' },
];

/** Every control, for the pause screen. */
export const ControlsList: React.FC<{ touch: boolean }> = ({ touch }) => (
    <dl className="assault-controls">
        {(touch ? TOUCH_CONTROLS : MOUSE_CONTROLS).map((row) => (
            <div key={row.does}>
                <dt>
                    {row.keys.map((k) => (
                        <KeyCap key={k}>{k}</KeyCap>
                    ))}
                </dt>
                <dd>{row.does}</dd>
            </div>
        ))}
    </dl>
);

const HINTS: Record<'mouse' | 'touch', [string, string][]> = {
    mouse: [
        ['Mouse', 'steer'],
        ['Hold left', 'lock missiles'],
        ['Right', 'roll'],
        ['E', 'ability'],
    ],
    touch: [
        ['Drag', 'steer and lock'],
        ['Lift', 'launch missiles'],
        ['Double tap', 'roll'],
    ],
};

/** The controls in one line, for the hangar. */
export const ControlsHint: React.FC<{ touch: boolean }> = ({ touch }) => (
    <ul className="assault-hints">
        {HINTS[touch ? 'touch' : 'mouse'].map(([key, does]) => (
            <li key={key}>
                <KeyCap>{key}</KeyCap> {does}
            </li>
        ))}
    </ul>
);
