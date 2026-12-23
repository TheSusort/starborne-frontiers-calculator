// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ship } from '../../../../../types/ship';
import { createAssault } from '../../../../../utils/arcade/assault/sim';
import { UPGRADES } from '../../../../../utils/arcade/assault/upgrades';
import { AssaultHud } from '../AssaultHud';
import { CommsBox, type CommsLine } from '../CommsBox';
import { DraftPanel } from '../DraftPanel';
import { fleetLayout } from '../fleetLayout';
import { HangarPanel } from '../HangarPanel';
import { hudSnapshot } from '../hudSnapshot';
import { UPGRADE_EMBLEMS } from '../upgradeArt';

const ship = (i: number, over: Partial<Ship> = {}) =>
    ({
        id: `s${i}`,
        name: `Ship ${i}`,
        rarity: 'legendary',
        faction: 'MPL',
        type: 'ATTACKER',
        level: 1000 - i,
        ...over,
    }) as Ship;

const wait = (ms: number) => {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
};

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe('UpgradeEmblem', () => {
    it('has a drawing for every upgrade', () => {
        expect(Object.keys(UPGRADE_EMBLEMS).sort()).toEqual(UPGRADES.map((u) => u.id).sort());
    });
});

describe('DraftPanel', () => {
    const open = () => {
        const onPick = vi.fn();
        render(
            <DraftPanel
                choices={UPGRADES.slice(0, 3)}
                owned={['attack']}
                sectorName="A"
                nextName="B"
                onPick={onPick}
            />
        );
        return onPick;
    };
    it('ignores input held over from the flight', () => {
        const onPick = open();
        fireEvent.keyDown(window, { code: 'Digit1', key: '1' });
        wait(2000);
        expect(onPick).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { code: 'Digit1', key: '1', repeat: true });
        wait(2000);
        expect(onPick).not.toHaveBeenCalled();
    });

    it('picks once by number', () => {
        const onPick = open();
        wait(600);
        fireEvent.keyDown(window, { code: 'Digit2', key: '2' });
        fireEvent.keyDown(window, { code: 'Digit3', key: '3' });
        wait(2000);
        expect(onPick.mock.calls).toEqual([[UPGRADES[1].id]]);
    });

    it('moves with the arrows and picks with Enter', () => {
        const onPick = open();
        wait(600);
        for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter']) {
            fireEvent.keyDown(window, { key, code: key });
        }
        wait(2000);
        expect(onPick.mock.calls).toEqual([[UPGRADES[2].id]]);
    });
});

describe('HangarPanel', () => {
    const onLaunch = vi.fn();
    const Hangar: React.FC<{ ships: Ship[] }> = ({ ships }) => {
        const [id, setId] = useState<string | null>(null);
        return (
            <HangarPanel
                ships={ships}
                selectedId={id}
                onSelect={(s) => setId(s.id)}
                onLaunch={onLaunch}
                onQuit={vi.fn()}
                visualOf={() => ({ portraitUrl: null, visualKey: null })}
                wingmen={[]}
                best={0}
            />
        );
    };
    const heading = () => screen.getByRole('heading', { level: 2 }).textContent;

    beforeEach(() => onLaunch.mockClear());

    it('selects the first ship, browses both ways around and launches', () => {
        render(<Hangar ships={[ship(0), ship(1), ship(2)]} />);
        expect(heading()).toBe('Ship 0');
        fireEvent.keyDown(window, { key: 'ArrowLeft' });
        expect(heading()).toBe('Ship 2');
        fireEvent.keyDown(window, { key: 'ArrowRight' });
        expect(heading()).toBe('Ship 0');
        fireEvent.keyDown(window, { key: 'Enter' });
        expect(onLaunch).toHaveBeenCalledOnce();
    });

    it('moves the selection to a match, and leaves the keys to the search field', () => {
        render(<Hangar ships={[ship(0), ship(1, { name: 'Refine' }), ship(2)]} />);
        const search = screen.getByPlaceholderText('Search ships...');
        fireEvent.change(search, { target: { value: 'refi' } });
        expect(heading()).toBe('Refine');
        search.focus();
        fireEvent.keyDown(search, { key: 'Enter' });
        expect(onLaunch).not.toHaveBeenCalled();
    });

    it('renders only a window of a big fleet', () => {
        render(<Hangar ships={Array.from({ length: 400 }, (_, i) => ship(i))} />);
        expect(screen.getAllByRole('button', { name: /^Ship/ }).length).toBeLessThan(80);
    });
});

describe('fleetLayout', () => {
    it('is a grid in a tall box and a strip in a low one', () => {
        expect(fleetLayout(440, 400, 100)).toMatchObject({ strip: false, columns: 4, lines: 25 });
        expect(fleetLayout(360, 110, 100)).toMatchObject({ strip: true, columns: 1, lines: 100 });
    });
});

describe('CommsBox', () => {
    it('closes after its line is taken away', () => {
        const line: CommsLine = {
            id: 1,
            speaker: 'Refine',
            portraitUrl: null,
            text: 'Weapons free.',
            tone: 'ally',
        };
        const { rerender, container } = render(<CommsBox line={line} />);
        expect(screen.getByRole('status')).toHaveTextContent('Weapons free.');
        rerender(<CommsBox line={null} />);
        expect(container).not.toBeEmptyDOMElement();
        wait(1000);
        expect(container).toBeEmptyDOMElement();
    });
});

describe('AssaultHud', () => {
    const props = {
        hud: hudSnapshot(createAssault({ seed: 1, ability: 'bastion', wingmen: 0 })),
        shipName: 'Nayra',
        onAbility: vi.fn(),
        onRoll: vi.fn(),
        onPause: vi.fn(),
        onToggleSound: vi.fn(),
    };

    it('has its gauges as buttons on touch screens only, which act as the finger lands', () => {
        const { rerender } = render(<AssaultHud {...props} soundOn touch={false} />);
        expect(screen.queryByRole('button', { name: 'Bastion' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Barrel roll' })).toBeNull();
        rerender(<AssaultHud {...props} soundOn touch />);
        fireEvent.pointerDown(screen.getByRole('button', { name: 'Bastion' }));
        fireEvent.pointerDown(screen.getByRole('button', { name: 'Barrel roll' }));
        expect(props.onAbility).toHaveBeenCalledOnce();
        expect(props.onRoll).toHaveBeenCalledOnce();
    });

    it('pauses and toggles the sound, whose button says what it will do', () => {
        const { rerender } = render(<AssaultHud {...props} soundOn touch={false} />);
        fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
        fireEvent.click(screen.getByRole('button', { name: 'Turn sound off' }));
        expect(props.onPause).toHaveBeenCalledOnce();
        expect(props.onToggleSound).toHaveBeenCalledOnce();
        rerender(<AssaultHud {...props} soundOn={false} touch={false} />);
        expect(screen.getByRole('button', { name: 'Turn sound on' })).toBeInTheDocument();
    });
});
