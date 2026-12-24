import React from 'react';
import { KeyCap } from './OverlayParts';

interface ControlRow {
    keys: string[];
    does: string;
}

const MOUSE_CONTROLS: ControlRow[] = [
    { keys: ['mouse'], does: 'Steer and aim. Your cannons fire by themselves.' },
    { keys: ['mouse-left', 'Space'], does: 'Hold to lock on, let go to launch missiles.' },
    {
        keys: ['mouse-right', 'Q'],
        does: 'Barrel roll. It throws shots back; at the last instant, it counters.',
    },
    { keys: ['E'], does: 'Unleash your ability once it is charged.' },
    { keys: ['Esc', 'P'], does: 'Pause and resume' },
    { keys: ['M'], does: 'Sound on and off' },
];

const TOUCH_CONTROLS: ControlRow[] = [
    { keys: ['Drag'], does: 'Steer and aim. Your cannons fire by themselves.' },
    { keys: ['Finger down'], does: 'Locks on to what you sweep over. Missiles follow.' },
    {
        keys: ['Roll', 'Second finger'],
        does: 'Barrel roll. It throws shots back; at the last instant, it counters.',
    },
    { keys: ['Big dial'], does: 'Unleash your ability once it is charged.' },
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
        ['mouse', 'steer'],
        ['mouse-left', 'hold to lock, let go'],
        ['mouse-right', 'roll'],
        ['E', 'ability'],
    ],
    touch: [
        ['Drag', 'steer and lock'],
        ['Second finger', 'roll'],
        ['Big dial', 'ability'],
    ],
};

/** The controls in one line, for the hangar. */
export const ControlsHint: React.FC<{ touch: boolean }> = ({ touch }) => (
    <ul className="assault-hints" aria-label="Controls">
        {HINTS[touch ? 'touch' : 'mouse'].map(([key, does]) => (
            <li key={key}>
                <KeyCap>{key}</KeyCap> {does}
            </li>
        ))}
    </ul>
);
