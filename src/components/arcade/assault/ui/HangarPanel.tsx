import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FACTION_NAMES, FACTIONS, getFaction } from '../../../../constants/factions';
import { getRarity } from '../../../../constants/rarities';
import { SHIP_TYPES } from '../../../../constants/shipTypes';
import type { Ship } from '../../../../types/ship';
import { ABILITIES, abilityOfRole } from '../../../../utils/arcade/assault/abilities';
import { Button } from '../../../ui/Button';
import { SearchInput } from '../../../ui/SearchInput';
import { Select } from '../../../ui/Select';
import { shipSmallPortraitUrl } from '../../../board/shipPortrait';
import { filterFleet, orderFleet } from '../../ships/fleetOrder';
import type { ShipVisual } from '../../ships/shipVisuals';
import { AbilityEmblem } from './AbilityEmblem';
import { ControlsHint } from './ControlsList';
import { FleetGrid } from './FleetGrid';
import { keyBelongsToFocus, usePanel, useRefocus } from './overlay';
import type { AssaultSettings } from './settings';
import { SettingsPanel } from './SettingsPanel';
import './assault.css';

const FACTION_OPTIONS = [
    { value: '', label: 'All factions' },
    ...FACTION_NAMES.map((k) => ({ value: k, label: FACTIONS[k].name })),
];

/** A run saved at its last draft. */
export interface SavedRunSummary {
    /** The sector it goes on in, counted like `AssaultState.sector`: 0 is the first. */
    sector: number;
    score: number;
}

interface HangarPanelProps {
    ships: Ship[];
    selectedId: string | null;
    /** Also called when a filter hides the selected ship, with the first one it leaves. */
    onSelect: (ship: Ship) => void;
    onLaunch: () => void;
    onQuit: () => void;
    visualOf: (ship: Ship) => ShipVisual;
    /** The ships that fly along, at most two. */
    wingmen: Ship[];
    best: number;
    settings: AssaultSettings;
    onSettings: (next: AssaultSettings) => void;
    touch: boolean;
    /** The pilot has yet to learn the controls (see `coachLearned`), so they are listed. */
    showHints?: boolean;
    /** With a saved run, Enter continues it, and launching a new one takes a click. */
    resume?: SavedRunSummary | null;
    onResume?: () => void;
    onDiscard?: () => void;
}

const ShipCard: React.FC<{ ship: Ship }> = ({ ship }) => {
    const rarity = getRarity(ship.rarity);
    const kind = abilityOfRole(ship.type);
    const ability = ABILITIES[kind];
    return (
        <div className="assault-pilot" key={ship.id}>
            <h2 className="assault-pilot-name assault-display">{ship.name}</h2>
            <p className="assault-pilot-facts">
                {rarity && <span className={rarity.textColor}>{rarity.label}</span>}
                <span>{getFaction(ship.faction)?.name ?? ship.faction}</span>
                {ship.level != null && <span>Level {ship.level}</span>}
                <span>{SHIP_TYPES[ship.type]?.name ?? ship.type}</span>
            </p>
            <div className={`assault-pilot-ability assault-ability-${kind}`}>
                <span className="assault-pilot-emblem">
                    <AbilityEmblem kind={kind} />
                </span>
                <div>
                    <p className="assault-pilot-ability-name">{ability.name}</p>
                    <p className="assault-pilot-ability-text">{ability.description}</p>
                    <p className="assault-pilot-perk">{ability.perk}</p>
                </div>
            </div>
        </div>
    );
};

interface ResumeCardProps {
    run: SavedRunSummary;
    onResume?: () => void;
    onDiscard?: () => void;
}

const ResumeCard: React.FC<ResumeCardProps> = ({ run, onResume, onDiscard }) => (
    <div className="assault-resume" role="group" aria-label="Saved run">
        <Button className="assault-btn assault-btn-hot" size="lg" onClick={onResume}>
            Continue
        </Button>
        <p className="assault-resume-text">
            <b>Sector {run.sector + 1}</b>
            <span>{run.score.toLocaleString('en-US')} points</span>
        </p>
        <Button className="assault-btn" variant="secondary" size="sm" onClick={onDiscard}>
            Discard
        </Button>
    </div>
);

/** Ship selection. It fills the left third of a landscape screen or the lower half of a portrait
 *  one, and leaves the rest clear for the ship itself. */
export const HangarPanel: React.FC<HangarPanelProps> = ({
    ships,
    selectedId,
    onSelect,
    onLaunch,
    onQuit,
    visualOf,
    wingmen,
    best,
    settings,
    onSettings,
    touch,
    showHints = true,
    resume = null,
    onResume,
    onDiscard,
}) => {
    const [query, setQuery] = useState('');
    const [faction, setFaction] = useState('');
    const [setup, setSetup] = useState(false);
    const [browsed, setBrowsed] = useState(0);
    const columns = useRef(1);
    const panel = useRef<HTMLElement>(null);
    usePanel(panel, setup ? () => setSetup(false) : undefined);
    useRefocus(panel, setup);
    // Ordered by the ship chosen on arrival, so picking another does not reshuffle the fleet.
    const [firstId] = useState(selectedId);
    const ordered = useMemo(() => orderFleet(ships, firstId), [ships, firstId]);
    const visible = useMemo(() => filterFleet(ordered, query, faction), [ordered, query, faction]);
    const index = visible.findIndex((s) => s.id === selectedId);
    const current = index >= 0 ? visible[index] : null;
    // Without any ships the game flies one of its own.
    const ready = current !== null || ships.length === 0;

    const onSelectRef = useRef(onSelect);
    onSelectRef.current = onSelect;
    const stray = index < 0 && visible.length > 0 ? visible[0] : null;
    useEffect(() => {
        if (stray) onSelectRef.current(stray);
    }, [stray]);

    /** Steps through the fleet: round and round by one, and up to the edges by a row. */
    const browse = (delta: number) => {
        if (index < 0) return;
        const to = index + delta;
        const wraps = Math.abs(delta) === 1;
        if (!wraps && (to < 0 || to >= visible.length)) return;
        onSelect(visible[(to + visible.length) % visible.length]);
        setBrowsed((n) => n + 1);
    };
    // The window listener reads the latest closure through this ref, so it binds once.
    const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
    onKeyRef.current = (e) => {
        if (setup || keyBelongsToFocus(e.key)) return;
        if (e.key === 'ArrowLeft') browse(-1);
        else if (e.key === 'ArrowRight') browse(1);
        else if (e.key === 'ArrowUp' && columns.current > 1) browse(-columns.current);
        else if (e.key === 'ArrowDown' && columns.current > 1) browse(columns.current);
        else if (e.key !== 'Enter') return;
        else if (!e.repeat && resume) onResume?.();
        else if (!e.repeat && ready) onLaunch();
        e.preventDefault();
    };
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    if (setup) {
        return (
            <div className="assault-ui">
                <section
                    ref={panel}
                    tabIndex={-1}
                    className="assault-hangar assault-hangar-setup"
                    aria-label="Settings"
                >
                    <h2 className="assault-pilot-name assault-display">Settings</h2>
                    <div className="assault-hangar-settings">
                        <SettingsPanel settings={settings} onChange={onSettings} touch={touch} />
                    </div>
                    <div className="assault-hangar-go">
                        <Button
                            className="assault-btn assault-btn-hot assault-launch"
                            size="lg"
                            onClick={() => setSetup(false)}
                        >
                            Done
                        </Button>
                    </div>
                </section>
            </div>
        );
    }

    return (
        <div className="assault-ui">
            <section
                ref={panel}
                tabIndex={-1}
                className="assault-hangar"
                aria-label="Choose your ship"
                data-resume={resume ? true : undefined}
            >
                {current ? (
                    <ShipCard key={current.id} ship={current} />
                ) : (
                    <p className="assault-hangar-none">No ships match.</p>
                )}
                {wingmen.length > 0 && (
                    <div className="assault-wing">
                        <span>With you</span>
                        {wingmen.map((w) => {
                            const url = shipSmallPortraitUrl(w.imageKey) ?? visualOf(w).portraitUrl;
                            return (
                                <span key={w.id} className="assault-wingman">
                                    {url && <img src={url} alt="" draggable={false} />}
                                    {w.name}
                                </span>
                            );
                        })}
                    </div>
                )}
                <div className="assault-hangar-filters">
                    <SearchInput value={query} onChange={setQuery} placeholder="Search ships..." />
                    <Select
                        aria-label="Faction"
                        options={FACTION_OPTIONS}
                        value={faction}
                        onChange={setFaction}
                    />
                </div>
                <FleetGrid
                    ships={visible}
                    selectedId={selectedId}
                    onSelect={onSelect}
                    visualOf={visualOf}
                    browsed={browsed}
                    columnsRef={columns}
                />
                {showHints && <ControlsHint touch={touch} />}
                {resume && <ResumeCard run={resume} onResume={onResume} onDiscard={onDiscard} />}
                <div className="assault-hangar-go">
                    <Button
                        className={`assault-btn assault-launch ${resume ? '' : 'assault-btn-hot'}`}
                        variant={resume ? 'secondary' : 'primary'}
                        size="lg"
                        onClick={onLaunch}
                        disabled={!ready}
                    >
                        {resume ? 'New run' : 'Launch'}
                    </Button>
                    <Button
                        className="assault-btn assault-gear"
                        variant="secondary"
                        size="lg"
                        aria-label="Settings"
                        onClick={() => setSetup(true)}
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none">
                            <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
                            <circle cx="16" cy="7" r="2.6" />
                            <circle cx="8" cy="17" r="2.6" />
                        </svg>
                    </Button>
                    <Button className="assault-btn" variant="secondary" size="lg" onClick={onQuit}>
                        Quit
                    </Button>
                    {best > 0 && (
                        <span className="assault-hangar-best">
                            Best <b>{best.toLocaleString('en-US')}</b>
                        </span>
                    )}
                </div>
            </section>
        </div>
    );
};
