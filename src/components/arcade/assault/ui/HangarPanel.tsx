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
import { keyBelongsToFocus, useCoarsePointer } from './overlay';
import './assault.css';

const FACTION_OPTIONS = [
    { value: '', label: 'All factions' },
    ...FACTION_NAMES.map((k) => ({ value: k, label: FACTIONS[k].name })),
];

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
}) => {
    const [query, setQuery] = useState('');
    const [faction, setFaction] = useState('');
    const touch = useCoarsePointer();
    // Ordered by the ship chosen on arrival, so picking another does not reshuffle the fleet.
    const [firstId] = useState(selectedId);
    const ordered = useMemo(() => orderFleet(ships, firstId), [ships, firstId]);
    const visible = useMemo(() => filterFleet(ordered, query, faction), [ordered, query, faction]);
    const index = visible.findIndex((s) => s.id === selectedId);
    const current = index >= 0 ? visible[index] : null;

    const onSelectRef = useRef(onSelect);
    onSelectRef.current = onSelect;
    const stray = index < 0 && visible.length > 0 ? visible[0] : null;
    useEffect(() => {
        if (stray) onSelectRef.current(stray);
    }, [stray]);

    const browse = (delta: number) => {
        if (index < 0) return;
        onSelect(visible[(index + delta + visible.length) % visible.length]);
    };
    // The window listener reads the latest closure through this ref, so it binds once.
    const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
    onKeyRef.current = (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Enter') return;
        if (keyBelongsToFocus(e.key)) return;
        e.preventDefault();
        if (e.key === 'ArrowLeft') browse(-1);
        else if (e.key === 'ArrowRight') browse(1);
        else if (!e.repeat && current) onLaunch();
    };
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    return (
        <div className="assault-ui">
            <section className="assault-hangar" aria-label="Choose your ship">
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
                />
                <ControlsHint touch={touch} />
                <div className="assault-hangar-go">
                    <Button
                        className="assault-btn assault-btn-hot assault-launch"
                        size="lg"
                        onClick={onLaunch}
                        disabled={!current}
                    >
                        Launch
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
