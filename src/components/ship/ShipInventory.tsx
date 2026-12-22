import React, { useMemo, useState } from 'react';
import { Ship, AffinityName } from '../../types/ship';
import { SHIP_FILTER_TARGETING_RULES, PATTERN_SHAPES } from '../../constants/targetingRules';
import { PatternShape } from '../../utils/targetingParser';
import {
    getShipTargetingFacets,
    matchesTargetingFilters,
    buildTargetingSearchText,
} from '../../utils/targeting/targetingFilter';
import { GearPiece } from '../../types/gear';
import { useInventory } from '../../contexts/InventoryProvider';
import {
    getFaction,
    factionMatchesSearch,
    GearSlotName,
    RARITIES,
    SHIP_TYPES,
    RARITY_ORDER,
    sortRarities,
    ALL_STAT_NAMES,
} from '../../constants';
import { GEAR_SLOT_ORDER, IMPLANT_SLOT_ORDER } from '../../constants/gearTypes';
import { FilterPanel, FilterConfig } from '../filters/FilterPanel';
import { SortConfig } from '../filters/SortPanel';
import { FilterState, usePersistedFilters } from '../../hooks/usePersistedFilters';
import { usePersistedViewMode } from '../../hooks/usePersistedViewMode';
import { useShipComparison } from '../../hooks/useShipComparison';
import { Pagination, Modal, Button, Input } from '../ui';
import { useLoadouts } from '../../hooks/useLoadouts';
import { useNotification } from '../../hooks/useNotification';
import { calculateTotalStats } from '../../utils/ship/statsCalculator';
import { STATS } from '../../constants/stats';
import { StatName } from '../../types/stats';
import { ShipComparisonPanel } from './ShipComparisonPanel';
import { ShipCard } from './ShipCard';

const ITEMS_PER_PAGE = 48;

/** Compares two raw `Ship.faction` strings by display name, falling back to the raw string for
 *  a faction `getFaction` doesn't recognise rather than sorting it out of the list. */
const compareFactionNames = (a: string, b: string): number =>
    (getFaction(a)?.name ?? a).localeCompare(getFaction(b)?.name ?? b);

const RARITY_POWER: Record<string, number> = {
    common: 1,
    uncommon: 1.5,
    rare: 2,
    epic: 3,
    legendary: 5,
};

const getShipPower = (ship: Ship): number => {
    const level = ship.level || 0;
    const gearCount = Object.values(ship.equipment).filter(Boolean).length;
    const implantCount = Object.values(ship.implants).filter(Boolean).length;
    const base = level + gearCount * 12 + implantCount * 4;
    const refitMult = 1 + ship.refits.length * 0.15;
    const rarityMult = RARITY_POWER[ship.rarity] || 1;
    return base * refitMult * rarityMult;
};

interface Props {
    ships: Ship[];
    onRemove: (id: string) => void;
    onEdit: (ship: Ship) => void;
    onEquipGear: (shipId: string, slot: GearSlotName, gearId: string) => void;
    onRemoveGear: (shipId: string, slot: GearSlotName, showNotification?: boolean) => void;
    onToggleStarred?: (shipId: string) => Promise<void>;
    onLockEquipment: (ship: Ship) => Promise<void>;
    onUnequipAll: (shipId: string) => void;
    availableGear: GearPiece[];
}

export const ShipInventory: React.FC<Props> = ({
    ships,
    onRemove,
    onEdit,
    onEquipGear,
    onRemoveGear,
    onToggleStarred,
    onLockEquipment,
    onUnequipAll,
    availableGear,
}) => {
    const [hoveredGear, setHoveredGear] = useState<GearPiece | null>(null);
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = usePersistedViewMode('ship-inventory-view-mode');
    const [saveLoadoutShip, setSaveLoadoutShip] = useState<Ship | null>(null);
    const [loadoutName, setLoadoutName] = useState('');
    const [loadoutNameError, setLoadoutNameError] = useState<string | null>(null);
    const { loadouts, addLoadout } = useLoadouts();
    const { addNotification } = useNotification();
    const existingLoadoutNames = loadouts.map((l) => l.name);

    const handleSaveAsLoadout = (ship: Ship) => {
        setSaveLoadoutShip(ship);
        setLoadoutName(`${ship.name} Loadout`);
        setLoadoutNameError(null);
    };

    const handleConfirmSaveLoadout = () => {
        if (!saveLoadoutShip) return;
        const trimmed = loadoutName.trim();
        if (existingLoadoutNames.includes(trimmed)) {
            setLoadoutNameError('A loadout with this name already exists');
            return;
        }
        // `addLoadout` reports its own failure.
        void addLoadout({
            name: trimmed,
            shipId: saveLoadoutShip.id,
            equipment: saveLoadoutShip.equipment,
        }).then(
            () => addNotification('success', `Loadout "${trimmed}" saved`),
            (error) => console.error('Error saving loadout:', error)
        );
        setSaveLoadoutShip(null);
    };

    const {
        comparisonShips,
        addToComparison,
        removeFromComparison,
        clearComparison,
        isInComparison,
    } = useShipComparison(ships);

    const { state, setState, clearFilters } = usePersistedFilters('ship-inventory-filters', {
        sort: { field: 'power', direction: 'desc' },
    });
    const { getGearPiece, inventory, loading: inventoryLoading } = useInventory();
    // Null while no gear has loaded: an id cannot be told from a deleted piece's yet.
    const knownGearIds = useMemo(
        () =>
            inventoryLoading || inventory.length === 0
                ? null
                : new Set(inventory.map((piece) => piece.id)),
        [inventory, inventoryLoading]
    );

    const hasActiveFilters =
        (state.filters.factions?.length ?? 0) > 0 ||
        (state.filters.shipTypes?.length ?? 0) > 0 ||
        (state.filters.rarities?.length ?? 0) > 0 ||
        (state.filters.affinities?.length ?? 0) > 0 ||
        (state.filters.targetSelections?.length ?? 0) > 0 ||
        (state.filters.patternShapes?.length ?? 0) > 0 ||
        state.filters.equipmentLocked ||
        state.filters.starred ||
        state.filters.emptyGearSlots ||
        state.filters.emptyImplantSlots ||
        searchQuery.length > 0;

    const setSelectedFactions = (factions: string[]) => {
        setState((prev: FilterState) => ({
            ...prev,
            filters: { ...prev.filters, factions },
        }));
    };

    const setSelectedShipTypes = (shipTypes: string[]) => {
        setState((prev: FilterState) => ({
            ...prev,
            filters: { ...prev.filters, shipTypes },
        }));
    };

    const setSelectedRarities = (rarities: string[]) => {
        setState((prev: FilterState) => ({
            ...prev,
            filters: { ...prev.filters, rarities },
        }));
    };

    const setSelectedAffinities = (affinities: string[]) => {
        setState((prev: FilterState) => ({
            ...prev,
            filters: { ...prev.filters, affinities },
        }));
    };

    const setSelectedTargetSelections = (targetSelections: string[]) => {
        setState((prev: FilterState) => ({
            ...prev,
            filters: { ...prev.filters, targetSelections },
        }));
    };

    const setSelectedPatternShapes = (patternShapes: string[]) => {
        setState((prev: FilterState) => ({
            ...prev,
            filters: { ...prev.filters, patternShapes },
        }));
    };

    const setShipStatus = (values: string[]) => {
        setState((prev: FilterState) => ({
            ...prev,
            filters: {
                ...prev.filters,
                equipmentLocked: values.includes('locked'),
                starred: values.includes('starred'),
                emptyGearSlots: values.includes('emptyGear'),
                emptyImplantSlots: values.includes('emptyImplants'),
            },
        }));
    };

    const setSort = (sort: SortConfig) => {
        setState((prev: FilterState) => ({ ...prev, sort }));
    };

    const filteredInventory = useMemo(() => {
        const isEmptySlot = (id: string | undefined) =>
            !id || (knownGearIds !== null && !knownGearIds.has(id));
        return ships.filter((ship) => {
            const matchesFaction =
                (state.filters.factions?.length ?? 0) === 0 ||
                (state.filters.factions?.includes(ship.faction) ?? false);
            const matchesType =
                (state.filters.shipTypes?.length ?? 0) === 0 ||
                (state.filters.shipTypes?.includes(ship.type) ?? false);
            const matchesRarity =
                (state.filters.rarities?.length ?? 0) === 0 ||
                (state.filters.rarities?.includes(ship.rarity) ?? false);
            const matchesAffinity =
                (state.filters.affinities?.length ?? 0) === 0 ||
                ((ship.affinity && state.filters.affinities?.includes(ship.affinity)) ?? false);
            const matchesEquipmentLocked = !state.filters.equipmentLocked || ship.equipmentLocked;
            const matchesStarred = !state.filters.starred || ship.starred;
            const matchesEmptyGear =
                !state.filters.emptyGearSlots ||
                GEAR_SLOT_ORDER.some((slot) => isEmptySlot(ship.equipment?.[slot]));
            const matchesEmptyImplants =
                !state.filters.emptyImplantSlots ||
                IMPLANT_SLOT_ORDER.some((slot) => isEmptySlot(ship.implants?.[slot]));
            const matchesSearch =
                searchQuery === '' ||
                ship.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                SHIP_TYPES[ship.type]?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                factionMatchesSearch(ship.faction, searchQuery) ||
                ship.affinity?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                buildTargetingSearchText(ship).includes(searchQuery.toLowerCase());
            const matchesTargeting = matchesTargetingFilters(ship, {
                selections: state.filters.targetSelections,
                shapes: state.filters.patternShapes,
            });

            return (
                matchesFaction &&
                matchesType &&
                matchesRarity &&
                matchesAffinity &&
                matchesEquipmentLocked &&
                matchesStarred &&
                matchesEmptyGear &&
                matchesEmptyImplants &&
                matchesTargeting &&
                matchesSearch
            );
        });
    }, [ships, state.filters, searchQuery, knownGearIds]);

    const sortedInventory = useMemo(() => {
        const filtered = filteredInventory.filter((ship) => ship !== undefined && ship !== null);
        return [...filtered].sort((a, b) => {
            if (!a || !b) return 0;
            switch (state.sort.field) {
                case 'power': {
                    const aPower = getShipPower(a);
                    const bPower = getShipPower(b);
                    return state.sort.direction === 'asc' ? aPower - bPower : bPower - aPower;
                }
                case 'type':
                    return state.sort.direction === 'asc'
                        ? SHIP_TYPES[a.type]?.name.localeCompare(SHIP_TYPES[b.type]?.name)
                        : SHIP_TYPES[b.type]?.name.localeCompare(SHIP_TYPES[a.type]?.name);
                case 'faction':
                    return state.sort.direction === 'asc'
                        ? compareFactionNames(a.faction, b.faction)
                        : compareFactionNames(b.faction, a.faction);
                case 'rarity':
                    return state.sort.direction === 'asc'
                        ? RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity)
                        : RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity);
                case 'level':
                    return state.sort.direction === 'asc'
                        ? (a.level || 0) - (b.level || 0)
                        : (b.level || 0) - (a.level || 0);
                case 'gearCount': {
                    const aCount = Object.values(a.equipment).filter(Boolean).length;
                    const bCount = Object.values(b.equipment).filter(Boolean).length;
                    return state.sort.direction === 'asc' ? aCount - bCount : bCount - aCount;
                }
                case 'name':
                    return state.sort.direction === 'asc'
                        ? (a.name || '').localeCompare(b.name || '')
                        : (b.name || '').localeCompare(a.name || '');
                default:
                    // Handle stat-based sorting
                    if (ALL_STAT_NAMES.includes(state.sort.field as StatName)) {
                        const aStats = calculateTotalStats(
                            a.baseStats,
                            a.equipment,
                            getGearPiece,
                            a.refits,
                            a.implants,
                            undefined, // engineering stats
                            a.id
                        );
                        const bStats = calculateTotalStats(
                            b.baseStats,
                            b.equipment,
                            getGearPiece,
                            b.refits,
                            b.implants,
                            undefined, // engineering stats
                            b.id
                        );
                        const statName = state.sort.field as StatName;
                        const aValue = aStats.final[statName] || 0;
                        const bValue = bStats.final[statName] || 0;
                        return state.sort.direction === 'asc' ? aValue - bValue : bValue - aValue;
                    }
                    return state.sort.direction === 'asc'
                        ? a.id.localeCompare(b.id)
                        : b.id.localeCompare(a.id);
            }
        });
    }, [filteredInventory, state.sort, getGearPiece]);

    // Calculate pagination
    const totalPages = Math.ceil(sortedInventory.length / ITEMS_PER_PAGE);
    // The list can shrink below the open page, for example when its last item stops matching.
    const page = Math.min(currentPage, Math.max(1, totalPages));
    const visibleItems = useMemo(() => {
        const start = (page - 1) * ITEMS_PER_PAGE;
        const end = start + ITEMS_PER_PAGE;
        return sortedInventory.slice(start, end);
    }, [sortedInventory, page]);

    // Reset to first page when filters change
    React.useEffect(() => {
        setCurrentPage(1);
    }, [state.filters, state.sort, searchQuery]);

    const uniqueFactions = useMemo(() => {
        const factions = new Set(ships.map((ship) => ship.faction));
        return Array.from(factions).sort(compareFactionNames);
    }, [ships]);

    const uniqueShipTypes = useMemo(() => {
        const shipTypes = new Set(ships.map((ship) => ship.type));
        return Array.from(shipTypes).sort((a, b) =>
            SHIP_TYPES[a]?.name.localeCompare(SHIP_TYPES[b]?.name)
        );
    }, [ships]);

    const uniqueRarities = useMemo(() => {
        const rarities = new Set(ships.map((ship) => ship.rarity));
        return sortRarities(Array.from(rarities));
    }, [ships]);

    const uniqueAffinities = useMemo(() => {
        const affinities = new Set(
            ships
                .map((ship) => ship.affinity)
                .filter((affinity): affinity is AffinityName => affinity !== undefined)
        );
        return Array.from(affinities).sort((a, b) => a.localeCompare(b));
    }, [ships]);

    const uniquePatternShapes = useMemo(() => {
        const shapes = new Set<PatternShape>();
        ships.forEach((ship) => {
            getShipTargetingFacets(ship).shapes.forEach((s) => shapes.add(s));
        });
        return Array.from(shapes).sort((a, b) =>
            PATTERN_SHAPES[a].label.localeCompare(PATTERN_SHAPES[b].label)
        );
    }, [ships]);

    const filters: FilterConfig[] = [
        {
            id: 'faction',
            label: 'Factions',
            values: state.filters.factions ?? [],
            onChange: setSelectedFactions,
            options: uniqueFactions.map((faction) => ({
                value: faction,
                label: getFaction(faction)?.name ?? faction,
            })),
        },
        {
            id: 'shipType',
            label: 'Ship Type',
            values: state.filters.shipTypes ?? [],
            onChange: setSelectedShipTypes,
            options: uniqueShipTypes.map((shipType) => ({
                value: shipType,
                label: SHIP_TYPES[shipType]?.name,
            })),
        },
        {
            id: 'rarity',
            label: 'Rarity',
            values: state.filters.rarities ?? [],
            onChange: setSelectedRarities,
            options: uniqueRarities.map((rarity) => ({
                value: rarity,
                label: RARITIES[rarity]?.label,
            })),
        },
        {
            id: 'affinity',
            label: 'Affinity',
            values: state.filters.affinities ?? [],
            onChange: setSelectedAffinities,
            options: uniqueAffinities.map((affinity) => ({
                value: affinity,
                label: affinity.charAt(0).toUpperCase() + affinity.slice(1),
            })),
        },
        {
            id: 'shipStatus',
            label: 'Ship Status',
            values: [
                ...(state.filters.equipmentLocked ? ['locked'] : []),
                ...(state.filters.starred ? ['starred'] : []),
                ...(state.filters.emptyGearSlots ? ['emptyGear'] : []),
                ...(state.filters.emptyImplantSlots ? ['emptyImplants'] : []),
            ],
            onChange: setShipStatus,
            options: [
                { value: 'locked', label: 'Locked' },
                { value: 'starred', label: 'Starred' },
                { value: 'emptyGear', label: 'Empty gear slot' },
                { value: 'emptyImplants', label: 'Empty implant slot' },
            ],
        },
        {
            id: 'targetSelection',
            label: 'Target',
            values: state.filters.targetSelections ?? [],
            onChange: setSelectedTargetSelections,
            options: SHIP_FILTER_TARGETING_RULES.map((rule) => ({
                value: rule.id,
                label: rule.label,
            })),
        },
        {
            id: 'patternShape',
            label: 'Pattern',
            values: state.filters.patternShapes ?? [],
            onChange: setSelectedPatternShapes,
            options: uniquePatternShapes.map((shape) => ({
                value: shape,
                label: PATTERN_SHAPES[shape].label,
            })),
        },
    ];

    const sortOptions = [
        { value: 'power', label: 'Power' },
        { value: 'id', label: 'Date Added' },
        { value: 'name', label: 'Name' },
        { value: 'level', label: 'Level' },
        { value: 'type', label: 'Type' },
        { value: 'faction', label: 'Faction' },
        { value: 'rarity', label: 'Rarity' },
        { value: 'gearCount', label: 'Gear' },
        // Add stat-based sort options
        ...ALL_STAT_NAMES.map((stat) => ({
            value: stat,
            label: STATS[stat].label,
            group: 'Stats',
        })),
    ];

    const handlePageChange = (page: number) => {
        setCurrentPage(page);
    };

    const handleClearFilters = () => {
        clearFilters();
        setSearchQuery('');
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col" data-tutorial="ships-filter-panel">
                {sortedInventory.length > 0 && (
                    <span className="text-sm text-theme-text-secondary">
                        <span data-testid="ship-count">{sortedInventory.length}</span>
                        {ships.length !== sortedInventory.length && ` of ${ships.length}`} ships
                    </span>
                )}
                <FilterPanel
                    filters={filters}
                    isOpen={isFilterOpen}
                    onToggle={() => setIsFilterOpen(!isFilterOpen)}
                    onClear={handleClearFilters}
                    hasActiveFilters={hasActiveFilters}
                    sortOptions={sortOptions}
                    sort={state.sort}
                    setSort={setSort}
                    searchValue={searchQuery}
                    onSearchChange={setSearchQuery}
                    searchPlaceholder="Search ships by name or targeting…"
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                />
            </div>

            <ShipComparisonPanel
                ships={comparisonShips}
                onRemove={removeFromComparison}
                onClearAll={clearComparison}
                renderShip={(ship) => (
                    <ShipCard
                        ship={ship}
                        allShips={ships}
                        hoveredGear={hoveredGear}
                        availableGear={availableGear}
                        getGearPiece={getGearPiece}
                        onEdit={onEdit}
                        onRemove={onRemove}
                        onToggleStarred={onToggleStarred}
                        onLockEquipment={onLockEquipment}
                        onEquipGear={onEquipGear}
                        onRemoveGear={onRemoveGear}
                        onUnequipAll={onUnequipAll}
                        onHoverGear={setHoveredGear}
                        viewMode={viewMode}
                        onSaveAsLoadout={handleSaveAsLoadout}
                    />
                )}
            />

            {sortedInventory.length === 0 ? (
                <div className="text-center py-8 text-theme-text-secondary bg-dark-lighter border-2 border-dashed">
                    {ships.length === 0 ? 'No ships created yet' : 'No matching ships found'}
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {visibleItems.map((ship, index) => (
                            <div
                                key={ship.id}
                                {...(index === 0 ? { 'data-tutorial': 'ships-first-card' } : {})}
                                className="flex"
                            >
                                <ShipCard
                                    ship={ship}
                                    allShips={ships}
                                    hoveredGear={hoveredGear}
                                    availableGear={availableGear}
                                    getGearPiece={getGearPiece}
                                    onEdit={onEdit}
                                    onRemove={onRemove}
                                    onToggleStarred={onToggleStarred}
                                    onLockEquipment={onLockEquipment}
                                    onEquipGear={onEquipGear}
                                    onRemoveGear={onRemoveGear}
                                    onUnequipAll={onUnequipAll}
                                    onHoverGear={setHoveredGear}
                                    viewMode={viewMode}
                                    onAddToComparison={addToComparison}
                                    isInComparison={isInComparison(ship.id)}
                                    onSaveAsLoadout={handleSaveAsLoadout}
                                />
                            </div>
                        ))}
                    </div>

                    <Pagination
                        currentPage={page}
                        totalPages={totalPages}
                        onPageChange={handlePageChange}
                    />
                </>
            )}
            <Modal
                isOpen={saveLoadoutShip !== null}
                onClose={() => setSaveLoadoutShip(null)}
                title="Save as Loadout"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        handleConfirmSaveLoadout();
                    }}
                    className="space-y-4"
                >
                    <Input
                        label="Loadout Name"
                        value={loadoutName}
                        onChange={(e) => {
                            setLoadoutName(e.target.value);
                            setLoadoutNameError(null);
                        }}
                        error={loadoutNameError || undefined}
                        required
                    />
                    <div className="flex justify-end gap-2">
                        <Button
                            aria-label="Cancel"
                            type="button"
                            variant="secondary"
                            onClick={() => setSaveLoadoutShip(null)}
                        >
                            Cancel
                        </Button>
                        <Button
                            aria-label="Save loadout"
                            data-track="loadout.save-from-ship"
                            type="submit"
                            disabled={!loadoutName.trim()}
                        >
                            Save Loadout
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
