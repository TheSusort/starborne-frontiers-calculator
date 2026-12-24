// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ship } from '../../../../../types/ship';
import { CONTRACTS } from '../../../../../utils/arcade/assault/contracts';
import { createAssault } from '../../../../../utils/arcade/assault/sim';
import type { AssaultResult, Fork, Vec3 } from '../../../../../utils/arcade/assault/types';
import { OVERHAUL, UPGRADES } from '../../../../../utils/arcade/assault/upgrades';
import { Modal } from '../../../../ui/layout/Modal';
import { AssaultHud } from '../AssaultHud';
import type { CoachPrompt } from '../coach';
import { Coach } from '../CoachOverlay';
import { CommsBox, type CommsLine } from '../CommsBox';
import { DebriefPanel } from '../DebriefPanel';
import { DraftPanel } from '../DraftPanel';
import { fleetLayout } from '../fleetLayout';
import { ForkLabels } from '../ForkLabels';
import { forkLabels } from '../forkPlacement';
import { HangarPanel } from '../HangarPanel';
import { hudSnapshot, type HudSnapshot } from '../hudSnapshot';
import { PausePanel } from '../PausePanel';
import { DEFAULT_SETTINGS, type AssaultSettings } from '../settings';
import { SettingsPanel } from '../SettingsPanel';
import { synergyOf } from '../synergy';
import { emblemOf, UPGRADE_EMBLEMS } from '../upgradeArt';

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
const press = (key: string, init: KeyboardEventInit = {}) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
const button = (name: string | RegExp) => screen.getByRole('button', { name });

/** Keys that reach the window, where the game listens. */
const reached = vi.fn();
const onWindowKey = (e: KeyboardEvent) => reached(e.key);

beforeEach(() => {
    vi.useFakeTimers();
    reached.mockClear();
    window.addEventListener('keydown', onWindowKey);
});
afterEach(() => {
    window.removeEventListener('keydown', onWindowKey);
    vi.useRealTimers();
});

describe('UpgradeEmblem', () => {
    it('has a drawing for every upgrade', () => {
        expect(Object.keys(UPGRADE_EMBLEMS).sort()).toEqual(
            [...UPGRADES, OVERHAUL].map((u) => u.id).sort()
        );
    });

    it('is of the rare family exactly when the upgrade is rare', () => {
        for (const u of UPGRADES)
            expect([u.id, emblemOf(u.id).family === 'rare']).toEqual([u.id, !!u.rare]);
    });
});

describe('DraftPanel', () => {
    const open = (over: Partial<React.ComponentProps<typeof DraftPanel>> = {}) => {
        const onPick = vi.fn();
        const onHover = vi.fn();
        render(
            <DraftPanel
                choices={UPGRADES.slice(0, 3)}
                owned={['attack']}
                sectorName="A"
                nextName="B"
                hull={61.2}
                maxHull={135}
                onPick={onPick}
                onHover={onHover}
                {...over}
            />
        );
        return { onPick, onHover };
    };

    it('ignores input held over from the flight', () => {
        const { onPick } = open();
        fireEvent.keyDown(window, { code: 'Digit1', key: '1' });
        wait(2000);
        expect(onPick).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { code: 'Digit1', key: '1', repeat: true });
        wait(2000);
        expect(onPick).not.toHaveBeenCalled();
    });

    it('picks once by number', () => {
        const { onPick } = open();
        wait(600);
        fireEvent.keyDown(window, { code: 'Digit2', key: '2' });
        fireEvent.keyDown(window, { code: 'Digit3', key: '3' });
        wait(2000);
        expect(onPick.mock.calls).toEqual([[UPGRADES[1].id]]);
    });

    it('moves with the arrows, reports what they are on, and picks with Enter', () => {
        const { onPick, onHover } = open();
        wait(600);
        for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter']) {
            fireEvent.keyDown(window, { key, code: key });
        }
        wait(2000);
        expect(onHover.mock.calls.map(([id]) => id as string | null)).toEqual([
            null,
            ...UPGRADES.slice(0, 3).map((u) => u.id),
        ]);
        expect(onPick.mock.calls).toEqual([[UPGRADES[2].id]]);
    });

    it('shows the hull, and says when a contract paid', () => {
        open({ contractRare: true });
        expect(screen.getByText('62')).toBeInTheDocument();
        expect(screen.getByText(/Contract fulfilled/)).toBeInTheDocument();
    });
});

describe('synergyOf', () => {
    it('takes the words about a partner apart from the effect', () => {
        expect(synergyOf('Guns hit harder. With Burner, they burn.')).toEqual({
            effect: 'Guns hit harder.',
            pair: 'With Burner, they burn.',
            partners: ['Burner'],
        });
        expect(
            synergyOf('Rolls faster. It heals, more so with Shield; with Abyssal Ward, twice.')
        ).toEqual({
            effect: 'Rolls faster.',
            pair: 'It heals, more so with Shield; with Abyssal Ward, twice.',
            partners: ['Shield', 'Abyssal Ward'],
        });
        const plain = 'Guns hit harder, with a bang. Twice.';
        expect(synergyOf(plain)).toEqual({ effect: plain, pair: null, partners: [] });
    });

    it('names upgrades that exist, and leaves none of a description out', () => {
        const names = UPGRADES.map((u) => u.name);
        for (const { description } of UPGRADES) {
            const { effect, pair, partners } = synergyOf(description);
            expect([effect, pair].filter(Boolean).join(' ')).toBe(description);
            for (const partner of partners) expect(names).toContain(partner);
        }
        expect(UPGRADES.some((u) => synergyOf(u.description).pair)).toBe(true);
    });
});

describe('HangarPanel', () => {
    const onLaunch = vi.fn();
    const onResume = vi.fn();
    const Hangar: React.FC<
        { ships: Ship[] } & Partial<React.ComponentProps<typeof HangarPanel>>
    > = ({ ships, ...over }) => {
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
                settings={DEFAULT_SETTINGS}
                onSettings={vi.fn()}
                touch={false}
                onResume={onResume}
                {...over}
            />
        );
    };
    const heading = () => screen.getByRole('heading', { level: 2 }).textContent;

    beforeEach(() => {
        onLaunch.mockClear();
        onResume.mockClear();
    });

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

    it('launches without any ships, but not while a search finds none', () => {
        const { unmount } = render(<Hangar ships={[]} />);
        expect(button('Launch')).toBeEnabled();
        fireEvent.keyDown(window, { key: 'Enter' });
        expect(onLaunch).toHaveBeenCalledOnce();
        unmount();
        render(<Hangar ships={[ship(0)]} />);
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'nothing like it' } });
        expect(button('Launch')).toBeDisabled();
    });

    it('moves the focus with the arrow keys, also onto a tile far out of view', () => {
        render(<Hangar ships={Array.from({ length: 400 }, (_, i) => ship(i))} />);
        press('ArrowRight');
        expect(document.activeElement).toBe(button('Ship 1'));
        press('ArrowLeft');
        press('ArrowLeft');
        expect(document.activeElement).toBe(button('Ship 399'));
    });

    it('steps a row up and down, and stops at the edges', () => {
        render(<Hangar ships={Array.from({ length: 30 }, (_, i) => ship(i))} />);
        press('ArrowUp');
        expect(heading()).toBe('Ship 0');
        press('ArrowDown');
        const below = heading();
        expect(below).not.toBe('Ship 0');
        press('ArrowUp');
        expect(heading()).toBe('Ship 0');
    });

    it('moves the selection to a match, and leaves the keys and focus to the search field', () => {
        render(<Hangar ships={[ship(0), ship(1, { name: 'Refine' }), ship(2)]} />);
        const search = screen.getByPlaceholderText('Search ships...');
        search.focus();
        fireEvent.change(search, { target: { value: 'refi' } });
        expect(heading()).toBe('Refine');
        expect(document.activeElement).toBe(search);
        fireEvent.keyDown(search, { key: 'Enter' });
        expect(onLaunch).not.toHaveBeenCalled();
    });

    it('renders only a window of a big fleet', () => {
        render(<Hangar ships={Array.from({ length: 400 }, (_, i) => ship(i))} />);
        expect(screen.getAllByRole('button', { name: /^Ship/ }).length).toBeLessThan(80);
    });

    it('continues a saved run with Enter, and starts a new one only by its button', () => {
        const onDiscard = vi.fn();
        render(
            <Hangar ships={[ship(0)]} resume={{ sector: 3, score: 182300 }} onDiscard={onDiscard} />
        );
        const saved = within(screen.getByRole('group', { name: 'Saved run' }));
        expect(saved.getByText('Sector 4')).toBeInTheDocument();
        expect(saved.getByText('182,300 points')).toBeInTheDocument();
        press('Enter');
        expect(onResume).toHaveBeenCalledOnce();
        expect(onLaunch).not.toHaveBeenCalled();
        fireEvent.click(button('New run'));
        fireEvent.click(button('Discard'));
        expect(onLaunch).toHaveBeenCalledOnce();
        expect(onDiscard).toHaveBeenCalledOnce();
    });

    it('lists the controls only until they are learned', () => {
        const { rerender } = render(<Hangar ships={[ship(0)]} />);
        expect(screen.getByRole('list', { name: 'Controls' })).toBeInTheDocument();
        rerender(<Hangar ships={[ship(0)]} showHints={false} />);
        expect(screen.queryByRole('list', { name: 'Controls' })).toBeNull();
    });

    it('keeps Tab inside, and Escape to itself only while the settings are open', () => {
        render(<Hangar ships={[ship(0)]} />);
        press('Tab', { shiftKey: true });
        expect(document.activeElement).toBe(button('Quit'));
        press('Tab');
        expect(document.activeElement).toBe(screen.getByPlaceholderText('Search ships...'));
        press('Escape');
        expect(reached).toHaveBeenLastCalledWith('Escape');
        reached.mockClear();
        fireEvent.click(button('Settings'));
        expect(heading()).toBe('Settings');
        press('Escape');
        expect(reached).not.toHaveBeenCalled();
        expect(heading()).toBe('Ship 0');
    });
});

describe('fleetLayout', () => {
    it('is a grid in a tall box and a strip in a low one', () => {
        expect(fleetLayout(440, 400, 100)).toMatchObject({ strip: false, columns: 4, lines: 25 });
        expect(fleetLayout(360, 110, 100)).toMatchObject({ strip: true, columns: 1, lines: 100 });
    });
});

describe('SettingsPanel', () => {
    const Panel: React.FC<{ touch?: boolean; onChange: (s: AssaultSettings) => void }> = ({
        touch = false,
        onChange,
    }) => <SettingsPanel settings={DEFAULT_SETTINGS} onChange={onChange} touch={touch} />;

    it('hands back the settings with one field changed', () => {
        const onChange = vi.fn();
        render(<Panel onChange={onChange} />);
        fireEvent.change(screen.getByRole('slider', { name: 'Music' }), {
            target: { value: '0.25' },
        });
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, music: 0.25 });
        fireEvent.click(screen.getByRole('checkbox', { name: 'Reduce flashes' }));
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, reduceFlashes: true });
        fireEvent.click(
            within(screen.getByRole('group', { name: 'Graphics' })).getByText('Medium')
        );
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, quality: 'medium' });
        fireEvent.click(screen.getByRole('button', { name: 'Always' }));
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, autoLaunch: 'on' });
    });

    it('offers each device its own steering', () => {
        const { rerender } = render(<Panel onChange={vi.fn()} />);
        expect(screen.getByRole('slider', { name: 'Keys, stick' })).toBeInTheDocument();
        expect(screen.queryByRole('slider', { name: 'Finger' })).toBeNull();
        rerender(<Panel onChange={vi.fn()} touch />);
        expect(screen.getByRole('slider', { name: 'Finger' })).toBeInTheDocument();
        expect(screen.queryByRole('checkbox', { name: 'Invert up and down' })).toBeNull();
    });

    it('has a full screen box only where the browser can', () => {
        const { unmount } = render(<Panel onChange={vi.fn()} />);
        expect(screen.queryByRole('checkbox', { name: 'Full screen' })).toBeNull();
        unmount();
        const request = vi.fn(() => Promise.resolve());
        Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
        document.documentElement.requestFullscreen = request;
        render(<Panel onChange={vi.fn()} />);
        fireEvent.click(screen.getByRole('checkbox', { name: 'Full screen' }));
        expect(request).toHaveBeenCalledOnce();
        Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    });
});

describe('PausePanel', () => {
    const open = () => {
        const on = { onResume: vi.fn(), onEndRun: vi.fn(), onToggleSound: vi.fn() };
        render(
            <PausePanel
                {...on}
                soundOn
                settings={DEFAULT_SETTINGS}
                onSettings={vi.fn()}
                touch={false}
            />
        );
        return on;
    };

    it('resumes on Escape, which the game never sees, but not on one still held', () => {
        const { onResume } = open();
        press('Escape', { repeat: true });
        expect(onResume).not.toHaveBeenCalled();
        press('Escape');
        expect(onResume).toHaveBeenCalledOnce();
        expect(reached).not.toHaveBeenCalled();
    });

    it('ends the run only when asked twice, and Escape takes the first one back', () => {
        const { onResume, onEndRun } = open();
        fireEvent.click(button('End run'));
        expect(onEndRun).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(button('Keep flying'));
        press('Escape');
        expect(screen.queryByRole('button', { name: 'Keep flying' })).toBeNull();
        expect(onResume).not.toHaveBeenCalled();
        fireEvent.click(button('End run'));
        fireEvent.click(button('End run'));
        expect(onEndRun).toHaveBeenCalledOnce();
    });

    it('goes back from the settings before it resumes', () => {
        const { onResume } = open();
        fireEvent.click(button('Settings'));
        expect(screen.getByRole('slider', { name: 'Effects' })).toBeInTheDocument();
        press('Escape');
        expect(onResume).not.toHaveBeenCalled();
        expect(screen.queryByRole('slider')).toBeNull();
        press('Escape');
        expect(onResume).toHaveBeenCalledOnce();
    });

    it('keeps the focus inside', () => {
        open();
        press('Tab', { shiftKey: true });
        expect(document.activeElement).toBe(button('End run'));
        press('Tab');
        expect(document.activeElement).toBe(button('Resume'));
    });
});

describe('DebriefPanel', () => {
    const RESULT: AssaultResult = {
        score: 1284500,
        sector: 4,
        kills: 612,
        grazes: 88,
        bestMultiplier: 8,
        bossesDown: 3,
        seconds: 754,
        stats: {
            salvos: 40,
            bestSalvo: 7,
            rolls: 31,
            reflects: 25,
            counters: 4,
            abilities: 9,
            readySeconds: 80,
            readySince: 31,
            contracts: 1,
            lastHit: 'beam',
        },
    };
    const open = (children?: React.ReactNode) => {
        const on = { onRetry: vi.fn(), onHangar: vi.fn(), onQuit: vi.fn() };
        render(
            <>
                <DebriefPanel
                    {...on}
                    result={RESULT}
                    best={2000000}
                    isBest={false}
                    shipName="Nayra"
                    insight="Lightning ended the run."
                />
                {children}
            </>
        );
        return on;
    };

    it('shows the numbers and the remark', () => {
        open();
        // The score waits a moment, then counts up.
        wait(400);
        wait(2000);
        expect(screen.getByText('1,284,500')).toBeInTheDocument();
        expect(screen.getByText('Personal best 2,000,000')).toBeInTheDocument();
        expect(screen.getByText('Lightning ended the run.')).toBeInTheDocument();
        expect(screen.getByText('12:34')).toBeInTheDocument();
    });

    it.each(['Enter', 'r', 'R'])('flies again on %s, once the keys of the flight are up', (key) => {
        const { onRetry } = open();
        press(key);
        press(key, { repeat: true });
        expect(onRetry).not.toHaveBeenCalled();
        wait(700);
        press(key, { repeat: true });
        press(key, { ctrlKey: true });
        expect(onRetry).not.toHaveBeenCalled();
        press(key);
        expect(onRetry).toHaveBeenCalledOnce();
    });

    it('leaves Enter to a focused button, and Escape goes to the hangar', () => {
        const { onRetry, onHangar } = open();
        press('Escape');
        expect(onHangar).not.toHaveBeenCalled();
        wait(700);
        button('Quit').focus();
        press('Enter');
        expect(onRetry).not.toHaveBeenCalled();
        press('Escape');
        expect(onHangar).toHaveBeenCalledOnce();
    });

    it('leaves the keys to a prompt that opens over it', () => {
        const { onRetry, onHangar } = open(
            <Modal isOpen onClose={vi.fn()} title="Your name">
                <input aria-label="Name" />
                <button type="button">Save</button>
            </Modal>
        );
        wait(700);
        screen.getByLabelText('Name').focus();
        press('r');
        press('Enter');
        button('Save').focus();
        press('r');
        press('Escape');
        expect(onRetry).not.toHaveBeenCalled();
        expect(onHangar).not.toHaveBeenCalled();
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

describe('ForkLabels', () => {
    const fork = (over: Partial<Fork> = {}): Fork => ({
        z: -100,
        x: 7,
        y: 1,
        r: 5,
        contract: 'bare',
        side: -1,
        resolved: false,
        ...over,
    });
    const project = ({ x, y }: Vec3) => ({ x: 800 + x * 10, y: 450 - y * 10 });

    it('puts the contract on its own gate, over the rim', () => {
        const labels = forkLabels(fork(), project);
        expect(labels?.left).toMatchObject({ x: 730, y: 390, contract: 'bare' });
        expect(labels?.left.title).toBe(`${CONTRACTS.bare.name} ×${CONTRACTS.bare.score}`);
        expect(labels?.right).toMatchObject({ x: 870, y: 390, title: 'Clear path' });
        expect(forkLabels(fork({ side: 1 }), project)?.right.contract).toBe('bare');
        render(<ForkLabels labels={labels} />);
        expect(screen.getByRole('status')).toHaveTextContent(CONTRACTS.bare.description);
    });

    it('has none too far off, once past, or behind the camera', () => {
        expect(forkLabels(null, project)).toBeNull();
        expect(forkLabels(fork({ z: -300 }), project)).toBeNull();
        expect(forkLabels(fork({ resolved: true }), project)).toBeNull();
        expect(forkLabels(fork(), () => null)).toBeNull();
    });
});

describe('AssaultHud', () => {
    const snapshot = hudSnapshot(createAssault({ seed: 1, ability: 'bastion', wingmen: 0 }));
    const props = {
        hud: snapshot,
        shipName: 'Nayra',
        onAbility: vi.fn(),
        onRoll: vi.fn(),
        onPause: vi.fn(),
        onToggleSound: vi.fn(),
    };
    const hud = (over: Partial<HudSnapshot>) => ({ ...snapshot, ...over });
    const prompt = (over: Partial<CoachPrompt>): CoachPrompt => ({
        id: 1,
        topic: 'ability',
        keys: ['E'],
        text: 'Unleash Bastion',
        at: 'gauge',
        gauge: 'ability',
        done: false,
        slow: null,
        ...over,
    });
    beforeEach(() => vi.clearAllMocks());

    it('has its gauges as buttons on touch screens only, which act as the finger lands', () => {
        const { rerender } = render(<AssaultHud {...props} soundOn touch={false} />);
        expect(screen.queryByRole('button', { name: 'Bastion' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Barrel roll' })).toBeNull();
        rerender(<AssaultHud {...props} soundOn touch />);
        fireEvent.pointerDown(button('Bastion'));
        fireEvent.pointerDown(button('Barrel roll'));
        expect(props.onAbility).toHaveBeenCalledOnce();
        expect(props.onRoll).toHaveBeenCalledOnce();
    });

    it('pauses and toggles the sound, whose button says what it will do', () => {
        const { rerender } = render(<AssaultHud {...props} soundOn touch={false} />);
        fireEvent.click(button('Pause'));
        fireEvent.click(button('Turn sound off'));
        expect(props.onPause).toHaveBeenCalledOnce();
        expect(props.onToggleSound).toHaveBeenCalledOnce();
        rerender(<AssaultHud {...props} soundOn={false} touch={false} />);
        expect(button('Turn sound on')).toBeInTheDocument();
    });

    it('acts once for a finger, as it lands, and holds back the click that would follow', () => {
        render(<AssaultHud {...props} soundOn touch />);
        const sound = button('Turn sound off');
        // jsdom has no PointerEvent, so the type is set on a plain event.
        const down = new MouseEvent('pointerdown', { bubbles: true });
        Object.defineProperty(down, 'pointerType', { value: 'touch' });
        fireEvent(sound, down);
        expect(props.onToggleSound).toHaveBeenCalledOnce();
        // `fireEvent` returns false when the default, here the click, was prevented.
        expect(fireEvent.touchEnd(sound)).toBe(false);
    });

    it('names the contract flown and its rule', () => {
        render(<AssaultHud {...props} hud={hud({ contract: 'elite' })} soundOn touch={false} />);
        expect(screen.getByText(CONTRACTS.elite.name)).toBeInTheDocument();
        expect(screen.getByText(CONTRACTS.elite.description)).toBeInTheDocument();
    });

    it('says how to hurt a boss, and which attacks it has left', () => {
        const boss = { name: 'Los', hp: 1, parts: 'volley+ sweep-', enraged: false };
        const { rerender } = render(
            <AssaultHud {...props} hud={hud({ stage: 'boss', boss })} soundOn touch={false} />
        );
        expect(screen.getByText('Shielded: destroy its weapons')).toBeInTheDocument();
        expect(
            screen.getByRole('group', { name: 'Los, shielded by 1 weapons: Volley' })
        ).toBeInTheDocument();
        const bare = { ...boss, hp: 0.5, parts: 'volley- sweep-' };
        rerender(
            <AssaultHud {...props} hud={hud({ stage: 'boss', boss: bare })} soundOn touch={false} />
        );
        expect(screen.getByText('Core exposed')).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Los, 50% hull' })).toBeInTheDocument();
    });

    it('calls out a ready ability, and gives way to the coach there', () => {
        const ready = hud({ charge: 1 });
        const { rerender } = render(<AssaultHud {...props} hud={ready} soundOn touch={false} />);
        expect(screen.getByRole('status')).toHaveTextContent('Bastion ready');
        rerender(<AssaultHud {...props} hud={ready} soundOn touch={false} hint={prompt({})} />);
        expect(screen.getByRole('status')).toHaveTextContent('Unleash Bastion');
        expect(screen.queryByText(/ready/)).toBeNull();
    });

    it('leaves the hints about flying to the coach by the ship, and only those', () => {
        const lock = prompt({ topic: 'lock', text: 'Hold', at: 'ship', gauge: 'missiles' });
        const { container } = render(
            <>
                <AssaultHud {...props} soundOn touch={false} hint={lock} />
                <Coach prompt={lock} x={400} y={300} />
            </>
        );
        expect(screen.getAllByText('Hold')).toHaveLength(1);
        expect(container.querySelector('.assault-missiles')).toHaveAttribute('data-hinted');
        const { container: other } = render(<Coach prompt={prompt({})} x={400} y={300} />);
        expect(other).toHaveTextContent('');
    });
});
