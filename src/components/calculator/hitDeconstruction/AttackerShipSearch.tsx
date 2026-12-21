import React, { useMemo, useState } from 'react';
import { Ship } from '../../../types/ship';
import { RARITIES } from '../../../constants';
import { Button } from '../../ui/Button';
import { SearchInput } from '../../ui/SearchInput';

const MAX_MATCHES = 8;

interface AttackerShipSearchProps {
    /** Every game ship, not the player's fleet. */
    ships: Ship[];
    selected: Ship | null;
    onSelect: (ship: Ship) => void;
    onClear: () => void;
}

/** Single-select search over all game ships. */
export const AttackerShipSearch: React.FC<AttackerShipSearchProps> = ({
    ships,
    selected,
    onSelect,
    onClear,
}) => {
    const [query, setQuery] = useState('');

    const matches = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        return ships.filter((s) => s.name.toLowerCase().includes(q)).slice(0, MAX_MATCHES);
    }, [ships, query]);

    if (selected) {
        return (
            <div className="flex items-center gap-2 border border-dark-border px-2 py-1.5 text-sm">
                <span className="min-w-0 flex-1">
                    <span className="block truncate" data-testid="attacker-ship-name">
                        {selected.name}
                    </span>
                    <span className={`block text-[11px] ${RARITIES[selected.rarity].textColor}`}>
                        {RARITIES[selected.rarity].label}
                    </span>
                </span>
                <Button
                    variant="danger"
                    size="xs"
                    aria-label={`Clear ${selected.name}`}
                    onClick={onClear}
                >
                    ×
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-2">
            <SearchInput value={query} onChange={setQuery} placeholder="Find the attacking ship…" />
            {query.trim() !== '' && (
                <ul className="border border-dark-border bg-dark" aria-label="Matching ships">
                    {matches.length === 0 && (
                        <li className="px-3 py-2 text-sm text-theme-text-secondary">
                            No ships match
                        </li>
                    )}
                    {matches.map((ship) => (
                        <li key={ship.name}>
                            <button
                                type="button"
                                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-dark-border"
                                onClick={() => {
                                    onSelect(ship);
                                    setQuery('');
                                }}
                            >
                                <span>{ship.name}</span>
                                <span className={`text-xs ${RARITIES[ship.rarity].textColor}`}>
                                    {RARITIES[ship.rarity].label}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};
