import React, { useMemo, useState } from 'react';
import { Ship } from '../../types/ship';
import { RARITIES } from '../../constants';
import { Button } from '../ui/Button';
import { SearchInput } from '../ui/SearchInput';

const MAX_MATCHES = 8;

interface RecruitTargetSearchProps {
    /** Every ship a beacon can drop. */
    ships: Ship[];
    selectedNames: ReadonlySet<string>;
    onAdd: (name: string) => void;
    onRemove: (name: string) => void;
    onBrowse: () => void;
}

/** Search box, match list and chips for the recruitment targets. Unlike `ShipSelector` it draws
 *  from the whole recruitable pool, not the player's fleet. */
export const RecruitTargetSearch: React.FC<RecruitTargetSearchProps> = ({
    ships,
    selectedNames,
    onAdd,
    onRemove,
    onBrowse,
}) => {
    const [query, setQuery] = useState('');

    const matches = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        return ships
            .filter((s) => !selectedNames.has(s.name) && s.name.toLowerCase().includes(q))
            .slice(0, MAX_MATCHES);
    }, [ships, selectedNames, query]);

    const selected = useMemo(
        () => ships.filter((s) => selectedNames.has(s.name)),
        [ships, selectedNames]
    );

    return (
        <div className="space-y-2">
            <SearchInput value={query} onChange={setQuery} placeholder="Add a ship…" />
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
                                    onAdd(ship.name);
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
            <Button variant="link" size="sm" onClick={onBrowse} className="!text-primary">
                Browse all by rarity
            </Button>
            {selected.length > 0 && (
                <ul className="space-y-1.5" aria-label="Target ships">
                    {selected.map((ship) => (
                        <li
                            key={ship.name}
                            className="flex items-center gap-2 border border-dark-border px-2 py-1.5 text-sm"
                        >
                            <span className="flex-1 min-w-0">
                                <span className="block truncate">{ship.name}</span>
                                <span
                                    className={`block text-[11px] ${RARITIES[ship.rarity].textColor}`}
                                >
                                    {RARITIES[ship.rarity].label}
                                </span>
                            </span>
                            <Button
                                variant="danger"
                                size="xs"
                                aria-label={`Remove ${ship.name}`}
                                onClick={() => onRemove(ship.name)}
                            >
                                ×
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};
