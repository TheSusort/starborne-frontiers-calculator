import React, { useState, useEffect, useMemo, useRef } from 'react';
import { GearPiece } from '../../types/gear';
import {
    SHIP_TYPES,
    ShipTypeName,
    isShipTypeName,
    GEAR_SLOTS,
    GearSlotName,
    STATS,
    getGearSet,
    GearSetName,
} from '../../constants';
import { analyzePotentialUpgrades } from '../../utils/gear/potentialCalculator';
import { Button, Input, ProgressBar, Select, CheckboxGroup } from '../ui';
import { useGearUpgrades } from '../../hooks/useGearUpgrades';
import { useNotification } from '../../hooks/useNotification';
import { Tabs } from '../ui/layout/Tabs';
import { CloseIcon, GearIcon } from '../ui/icons';
import { StatName, EngineeringStat } from '../../types/stats';
import { Offcanvas } from '../ui/layout/Offcanvas';
import { useShips } from '../../contexts/ShipsContext';
import { useEngineeringStats } from '../../hooks/useEngineeringStats';
import { engineeringStatForShipType } from '../../services/fleetReads';
import { useTutorialTrigger } from '../../hooks/useTutorialTrigger';
import { GEAR_ANALYSIS_TUTORIAL } from '../../constants/tutorialSteps';
import { buildCoverageMatrix } from '../../utils/gear/roleSlotCoverage';
import { usePersistedCoverageSampleSize } from '../../hooks/usePersistedCoverageSampleSize';
import type { WishlistEntry } from '../../types/wishlist';
import { analysisConfigToWishlistDraft } from '../../utils/wishlist/analysisEntryMapping';
import { GearPieceDisplay } from './GearPieceDisplay';
import { GearCoverageGrid } from './GearCoverageGrid';

interface Props {
    inventory: GearPiece[];
    shipRoles: ShipTypeName[];
    mode: 'analysis' | 'simulation';
    onEdit?: (piece: GearPiece) => void;
    initialShipId?: string;
    initialRole?: ShipTypeName;
    initialStats?: StatName[];
    initialStatFilterMode?: 'AND' | 'OR';
    initialGearSets?: GearSetName[];
    /** Offered in the config panel when a ship or role is selected. */
    onSaveAsWishlist?: (draft: Omit<WishlistEntry, 'id'>) => void;
}

const winnerColors = ['text-yellow-500', 'text-theme-text-secondary', 'text-amber-600'];

const RARITY_OPTIONS = [
    { value: 'rare', label: 'Rare', description: 'Rare and above' },
    { value: 'epic', label: 'Epic', description: 'Epic and above' },
    { value: 'legendary', label: 'Legendary', description: 'Legendary only' },
] as const;

// When the user narrows scope to a single role, the fast-potential path has
// headroom for higher-precision Monte Carlo. 3× shrinks variance by ~42% on
// legendary (40 → 120 simulations) and keeps wall-clock under 1s/role.
const ROLE_FOCUSED_SIMULATION_MULTIPLIER = 3;

export const GearUpgradeAnalysis: React.FC<Props> = ({
    inventory,
    shipRoles,
    mode,
    onEdit,
    initialShipId,
    initialRole,
    initialStats,
    initialStatFilterMode,
    initialGearSets,
    onSaveAsWishlist,
}) => {
    useTutorialTrigger(mode === 'analysis' ? GEAR_ANALYSIS_TUTORIAL.id : '');
    const { simulateUpgrades, clearUpgrades } = useGearUpgrades();
    const { addNotification } = useNotification();
    const { ships } = useShips();
    const { engineeringStats } = useEngineeringStats();
    const [isLoading, setIsLoading] = useState(false);
    const [optimizationProgress, setOptimizationProgress] = useState<{
        current: number;
        total: number;
        percentage: number;
    } | null>(null);
    const [selectedRarity, setSelectedRarity] = useState<'rare' | 'epic' | 'legendary'>('rare');
    const [maxLevel, setMaxLevel] = useState<number>(16);
    const [selectedRole, setSelectedRole] = useState<ShipTypeName | 'all'>(initialRole ?? 'all');
    const [selectedStats, setSelectedStats] = useState<StatName[]>(initialStats ?? []);
    const [statFilterMode, setStatFilterMode] = useState<'AND' | 'OR'>(
        initialStatFilterMode ?? (initialStats?.length ? 'OR' : 'AND')
    );
    const [selectedGearSets, setSelectedGearSets] = useState<string[]>(initialGearSets ?? []);
    const [selectedShipId, setSelectedShipId] = useState<string | 'none'>(initialShipId ?? 'none');
    const hasAutoStarted = useRef(false);
    const [isConfigOpen, setIsConfigOpen] = useState(false);
    const [results, setResults] = useState<
        Partial<
            Record<
                ShipTypeName,
                Record<GearSlotName | 'all', ReturnType<typeof analyzePotentialUpgrades>>
            >
        >
    >({});
    const [selectedSlots, setSelectedSlots] = useState<Record<ShipTypeName, GearSlotName | 'all'>>(
        Object.fromEntries(shipRoles.map((role) => [role, 'all'])) as Record<
            ShipTypeName,
            GearSlotName | 'all'
        >
    );

    // Create gear lookup function from inventory
    const getGearPiece = useMemo(
        () =>
            (id: string): GearPiece | undefined => {
                return inventory.find((piece) => piece.id === id);
            },
        [inventory]
    );

    // The grid's own parameter — deliberately not part of the Upgrade Config
    // offcanvas, which shapes the upgrade search rather than this
    // filter-independent grid.
    const [coverageSampleSize, setCoverageSampleSize] = usePersistedCoverageSampleSize(
        'gear-coverage-sample-size'
    );

    // Inventory-only, so it is available before any Analyze run. Drives the
    // coverage grid, the role card order and each card's slot tab order.
    const coverage = useMemo(
        () => buildCoverageMatrix(inventory, coverageSampleSize),
        [inventory, coverageSampleSize]
    );

    // The grid's own roleOrder, restricted to shipRoles and the active Role
    // Filter: coverage.roleOrder spans every SHIP_TYPES role, but shipRoles
    // may be a caller-supplied subset, and selectedRole may narrow further
    // to one role's card. A grid row for a role with no rendered
    // `role-card-<role>` (see the card list below, which applies the same
    // two filters) would update selectedSlots on click and then find
    // nothing to scroll to. Filters, never reorders, so this still matches
    // the role-card ordering built from the same `coverage.roleOrder`.
    const visibleCoverage = useMemo(
        () => ({
            ...coverage,
            roleOrder: coverage.roleOrder.filter(
                (role) =>
                    shipRoles.includes(role) && (selectedRole === 'all' || role === selectedRole)
            ),
        }),
        [coverage, shipRoles, selectedRole]
    );

    // Create engineering stats lookup function
    const getEngineeringStatsForShipType = useMemo(
        () =>
            (shipType: ShipTypeName): EngineeringStat | undefined => {
                return engineeringStatForShipType(engineeringStats, shipType);
            },
        [engineeringStats]
    );

    // Get selected ship
    const selectedShip = useMemo(() => {
        if (selectedShipId === 'none') return undefined;
        return ships.find((ship) => ship.id === selectedShipId);
    }, [selectedShipId, ships]);

    // Sync updated gear pieces from inventory into results
    useEffect(() => {
        if (Object.keys(results).length === 0) return;

        // Create a map of current inventory for O(1) lookups
        const inventoryMap = new Map(inventory.map((piece) => [piece.id, piece]));

        let hasChanges = false;
        const updatedResults = { ...results };

        // Iterate through all results and update any gear pieces that have changed
        (Object.keys(updatedResults) as ShipTypeName[]).forEach((role) => {
            const roleResults = updatedResults[role];
            if (!roleResults) return;
            (Object.keys(roleResults) as (GearSlotName | 'all')[]).forEach((slot) => {
                const slotResults = roleResults[slot];

                slotResults.forEach((result, index) => {
                    const updatedPiece = inventoryMap.get(result.piece.id);

                    // Check if the piece exists in inventory and has changed
                    if (
                        updatedPiece &&
                        (updatedPiece.level !== result.piece.level ||
                            updatedPiece.stars !== result.piece.stars ||
                            updatedPiece.mainStat?.value !== result.piece.mainStat?.value ||
                            JSON.stringify(updatedPiece.subStats) !==
                                JSON.stringify(result.piece.subStats))
                    ) {
                        slotResults[index] = {
                            ...result,
                            piece: updatedPiece,
                        };
                        hasChanges = true;
                    }
                });
            });
        });

        if (hasChanges) {
            setResults(updatedResults);
        }
    }, [inventory, results]);

    const processRole = async (
        role: ShipTypeName,
        roleIndex: number,
        newResults: Partial<
            Record<
                ShipTypeName,
                Record<GearSlotName | 'all', ReturnType<typeof analyzePotentialUpgrades>>
            >
        >,
        totalSteps: number,
        completedSteps: number
    ): Promise<number> => {
        // Determine simulation count based on filters
        let simulationCount = 10; // Default for rare+
        if (selectedRarity === 'legendary') {
            simulationCount = 40; // High accuracy for legendary pieces
        } else if (selectedRarity === 'epic') {
            simulationCount = 20; // Medium accuracy for epic pieces
        }
        if (selectedRole !== 'all') {
            simulationCount *= ROLE_FOCUSED_SIMULATION_MULTIPLIER;
        }

        // Filter inventory by maxLevel
        const filteredInventory = inventory.filter((piece) => piece.level <= maxLevel);

        // Get slot entries - GEAR_SLOTS already excludes implants
        const slotEntries = Object.entries(GEAR_SLOTS);

        // Process each slot individually FIRST - this populates the baseline cache
        // When we process 'all' last, it can use the cached baselines for much faster execution
        // Built to completeness by the loop below, which walks every GEAR_SLOTS key — the
        // cast names that guarantee rather than claiming one TS can't itself verify.
        const slotResults = {} as Record<GearSlotName, ReturnType<typeof analyzePotentialUpgrades>>;
        for (const [slotNameKey] of slotEntries) {
            const slotName = slotNameKey as GearSlotName;
            await new Promise((resolve) => setTimeout(resolve, 0));
            slotResults[slotName] = analyzePotentialUpgrades(
                filteredInventory,
                role,
                6,
                slotName,
                selectedRarity,
                simulationCount,
                selectedStats,
                statFilterMode,
                selectedGearSets,
                selectedShip,
                getGearPiece,
                getEngineeringStatsForShipType
            );
            completedSteps++;
            setOptimizationProgress({
                current: completedSteps,
                total: totalSteps,
                percentage: Math.round((completedSteps / totalSteps) * 100),
            });
        }

        // Process 'all' LAST - now all slot baselines are cached, so this should be fast
        await new Promise((resolve) => setTimeout(resolve, 0));
        const roleResults = analyzePotentialUpgrades(
            filteredInventory,
            role,
            6,
            undefined,
            selectedRarity,
            simulationCount,
            selectedStats,
            statFilterMode,
            selectedGearSets,
            selectedShip,
            getGearPiece,
            getEngineeringStatsForShipType
        );
        completedSteps++;
        setOptimizationProgress({
            current: completedSteps,
            total: totalSteps,
            percentage: Math.round((completedSteps / totalSteps) * 100),
        });

        newResults[role] = {
            all: roleResults,
            ...slotResults,
        };
        setResults({ ...newResults });

        return completedSteps;
    };

    const handleSimulateUpgrades = async () => {
        try {
            setIsLoading(true);

            // Filter roles based on selection
            const rolesToProcess =
                selectedRole === 'all'
                    ? shipRoles
                    : shipRoles.filter((role) => role === selectedRole);

            // Calculate total steps: for each role, we process 'all' + each gear slot
            // GEAR_SLOTS contains only the 6 gear slots (weapon, hull, generator, sensor, software, thrusters)
            // Implants are in IMPLANT_SLOTS, so no filtering needed
            const slotsPerRole = 1 + Object.keys(GEAR_SLOTS).length; // 1 for 'all' + 6 gear slots = 7
            const totalSteps = rolesToProcess.length * slotsPerRole;

            setOptimizationProgress({ current: 0, total: totalSteps, percentage: 0 });

            await simulateUpgrades(inventory);

            // Process each role sequentially with UI updates
            let completedSteps = 0;
            for (let i = 0; i < rolesToProcess.length; i++) {
                const role = rolesToProcess[i];
                completedSteps = await processRole(role, i, results, totalSteps, completedSteps);
            }

            addNotification('success', 'Gear upgrades simulated successfully');
        } catch {
            addNotification('error', 'Failed to simulate gear upgrades');
        } finally {
            // Small delay to show 100% completion before hiding progress bar
            await new Promise((resolve) => setTimeout(resolve, 500));
            setIsLoading(false);
            setOptimizationProgress(null);
        }
    };

    const handleClearUpgrades = async () => {
        try {
            await clearUpgrades();
            addNotification('success', 'Gear upgrades cleared');
        } catch {
            addNotification('error', 'Failed to clear gear upgrades');
        }
    };

    const handleAnalyze = async () => {
        setIsLoading(true);

        // Clear baseline caches at the start of a new analysis session
        // This ensures we start fresh, but the caches persist across calls within the session
        const { baselineStatsCache, baselineBreakdownCache } =
            await import('../../utils/gear/potentialCalculator');
        baselineStatsCache.clear();
        baselineBreakdownCache.clear();

        // Filter roles based on selection
        const rolesToProcess =
            selectedRole === 'all' ? shipRoles : shipRoles.filter((role) => role === selectedRole);

        // Calculate total steps: for each role, we process 'all' + each gear slot
        // GEAR_SLOTS contains only the 6 gear slots (weapon, hull, generator, sensor, software, thrusters)
        // Implants are in IMPLANT_SLOTS, so no filtering needed
        const slotsPerRole = 1 + Object.keys(GEAR_SLOTS).length; // 1 for 'all' + 6 gear slots = 7
        const totalSteps = rolesToProcess.length * slotsPerRole;

        setOptimizationProgress({ current: 0, total: totalSteps, percentage: 0 });

        const newResults: Partial<
            Record<
                ShipTypeName,
                Record<GearSlotName | 'all', ReturnType<typeof analyzePotentialUpgrades>>
            >
        > = {};

        // Process each role sequentially with UI updates between each
        let completedSteps = 0;
        for (let i = 0; i < rolesToProcess.length; i++) {
            const role = rolesToProcess[i];
            completedSteps = await processRole(role, i, newResults, totalSteps, completedSteps);
        }

        // Small delay to show 100% completion before hiding progress bar
        await new Promise((resolve) => setTimeout(resolve, 500));
        setIsLoading(false);
        setOptimizationProgress(null);
    };

    // Removed automatic analysis - now requires manual button click

    useEffect(() => {
        if (!(initialStats?.length || initialGearSets?.length) || hasAutoStarted.current) return;
        hasAutoStarted.current = true;
        void handleAnalyze();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSlotChange = (role: ShipTypeName, slot: GearSlotName | 'all') => {
        setSelectedSlots((prev) => ({
            ...prev,
            [role]: slot,
        }));
    };

    // Get unique gear sets from inventory
    const uniqueGearSets = React.useMemo(() => {
        const sets = new Set(
            inventory
                .map((piece) =>
                    piece.setBonus && getGearSet(piece.setBonus) ? piece.setBonus : null
                )
                .filter((set): set is GearSetName => set !== null)
        );
        return Array.from(sets).sort(
            (a, b) => getGearSet(a)?.name.localeCompare(getGearSet(b)?.name || '') || 0
        );
    }, [inventory]);

    // Calculate if there are active filters
    const hasActiveFilters =
        selectedShipId !== 'none' ||
        selectedRole !== 'all' ||
        selectedRarity !== 'rare' ||
        maxLevel !== 16 ||
        selectedStats.length > 0 ||
        selectedGearSets.length > 0;

    const wishlistDraft = useMemo(
        () =>
            analysisConfigToWishlistDraft({
                shipId: selectedShipId === 'none' ? undefined : selectedShipId,
                role: selectedRole === 'all' ? undefined : selectedRole,
                stats: selectedStats,
                statFilterMode,
                gearSets: selectedGearSets.filter(
                    (name): name is GearSetName => getGearSet(name) !== undefined
                ),
                minRarity: selectedRarity,
            }),
        [
            selectedShipId,
            selectedRole,
            selectedStats,
            statFilterMode,
            selectedGearSets,
            selectedRarity,
        ]
    );

    const handleClearFilters = () => {
        setSelectedShipId('none');
        setSelectedRole('all');
        setSelectedRarity('rare');
        setMaxLevel(16);
        setSelectedStats([]);
        setStatFilterMode('AND');
        setSelectedGearSets([]);
    };

    return (
        <div className="space-y-8">
            {mode === 'analysis' && (
                <>
                    <div className="flex justify-between items-center flex-wrap gap-2">
                        <span className="text-sm text-theme-text-secondary">
                            Find the best gear pieces to upgrade for maximum stat improvements.
                        </span>
                        <div className="flex gap-2">
                            <Button
                                variant="primary"
                                onClick={() => void handleAnalyze()}
                                disabled={isLoading}
                                data-tutorial="gear-analysis-run-button"
                            >
                                {isLoading ? 'Analyzing...' : 'Analyze Gear'}
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={() => setIsConfigOpen(true)}
                                aria-label="Upgrade config"
                                title="Upgrade config"
                                data-tutorial="gear-analysis-config-button"
                            >
                                <GearIcon />
                            </Button>
                        </div>
                    </div>
                    {hasActiveFilters && (
                        <div className="flex flex-wrap gap-2">
                            {selectedShipId !== 'none' && selectedShip && (
                                <Button
                                    aria-label={`Remove ${selectedShip.name} filter`}
                                    className="relative flex items-center"
                                    variant="secondary"
                                    onClick={() => setSelectedShipId('none')}
                                >
                                    <div className="flex items-center">
                                        <div className="flex flex-col items-start mr-3">
                                            <span className="text-xxs">Ship</span>
                                            <span className="text-xs">{selectedShip.name}</span>
                                        </div>
                                        <CloseIcon />
                                    </div>
                                </Button>
                            )}
                            {selectedRole !== 'all' && (
                                <Button
                                    aria-label={`Remove ${SHIP_TYPES[selectedRole].name} filter`}
                                    className="relative flex items-center"
                                    variant="secondary"
                                    onClick={() => setSelectedRole('all')}
                                >
                                    <div className="flex items-center">
                                        <div className="flex flex-col items-start mr-3">
                                            <span className="text-xxs">Role</span>
                                            <span className="text-xs">
                                                {SHIP_TYPES[selectedRole].name}
                                            </span>
                                        </div>
                                        <CloseIcon />
                                    </div>
                                </Button>
                            )}
                            {selectedRarity !== 'rare' && (
                                <Button
                                    aria-label={`Remove ${RARITY_OPTIONS.find((o) => o.value === selectedRarity)?.label} filter`}
                                    className="relative flex items-center"
                                    variant="secondary"
                                    onClick={() => setSelectedRarity('rare')}
                                >
                                    <div className="flex items-center">
                                        <div className="flex flex-col items-start mr-3">
                                            <span className="text-xxs">Rarity</span>
                                            <span className="text-xs">
                                                {
                                                    RARITY_OPTIONS.find(
                                                        (o) => o.value === selectedRarity
                                                    )?.label
                                                }
                                            </span>
                                        </div>
                                        <CloseIcon />
                                    </div>
                                </Button>
                            )}
                            {maxLevel !== 16 && (
                                <Button
                                    aria-label="Remove max level filter"
                                    className="relative flex items-center"
                                    variant="secondary"
                                    onClick={() => setMaxLevel(16)}
                                >
                                    <div className="flex items-center">
                                        <div className="flex flex-col items-start mr-3">
                                            <span className="text-xxs">Max Level</span>
                                            <span className="text-xs">≤{maxLevel}</span>
                                        </div>
                                        <CloseIcon />
                                    </div>
                                </Button>
                            )}
                            {selectedStats.map((stat) => (
                                <Button
                                    key={stat}
                                    aria-label={`Remove ${STATS[stat].label} filter`}
                                    className="relative flex items-center"
                                    variant="secondary"
                                    onClick={() =>
                                        setSelectedStats(selectedStats.filter((s) => s !== stat))
                                    }
                                >
                                    <div className="flex items-center">
                                        <div className="flex flex-col items-start mr-3">
                                            <span className="text-xxs">Stat</span>
                                            <span className="text-xs">{STATS[stat].label}</span>
                                        </div>
                                        <CloseIcon />
                                    </div>
                                </Button>
                            ))}
                            {selectedGearSets.map((setName) => (
                                <Button
                                    key={setName}
                                    aria-label={`Remove ${getGearSet(setName)?.name} filter`}
                                    className="relative flex items-center"
                                    variant="secondary"
                                    onClick={() =>
                                        setSelectedGearSets(
                                            selectedGearSets.filter((s) => s !== setName)
                                        )
                                    }
                                >
                                    <div className="flex items-center">
                                        <div className="flex flex-col items-start mr-3">
                                            <span className="text-xxs">Set</span>
                                            <span className="text-xs">
                                                {getGearSet(setName)?.name || setName}
                                            </span>
                                        </div>
                                        <CloseIcon />
                                    </div>
                                </Button>
                            ))}
                        </div>
                    )}
                    <div
                        className="text-sm text-theme-text-secondary"
                        data-tutorial="gear-analysis-description"
                    >
                        Click &quot;Analyze Gear&quot; to find the 6 best gear upgrades for each
                        ship role. The analysis simulates upgrading each piece to level 16 multiple
                        times and averages the results (10 runs for rare+, 20 runs for epic+, 40
                        runs for legendary). Use the rarity and level filters to narrow your search.
                        {selectedShip && (
                            <span className="block mt-2 text-cyan-400">
                                Analyzing with {selectedShip.name}&apos;s actual stats, gear,
                                implants, and engineering. When analyzing a slot, any currently
                                equipped gear in that slot will be removed for comparison.
                            </span>
                        )}
                        The improvement percentages show the average improvement to the role score.
                        Results are sorted by total improvement to the role score.
                    </div>
                </>
            )}

            {mode === 'simulation' && (
                <>
                    <div className="flex justify-between items-center">
                        <span className="text-sm text-theme-text-secondary">
                            Simulate random upgrades on your gear to preview potential stats.
                        </span>
                        <div className="space-x-4">
                            <Button
                                variant="primary"
                                onClick={() => void handleSimulateUpgrades()}
                                disabled={isLoading}
                                data-track="gear.simulate-upgrades"
                            >
                                Simulate Upgrades
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={() => void handleClearUpgrades()}
                                disabled={isLoading}
                            >
                                Clear Simulations
                            </Button>
                        </div>
                    </div>
                    <span className="text-sm text-theme-text-secondary">
                        &quot;Simulate Upgrades&quot; will randomly upgrade all your gear pieces,
                        just like in the game. The upgraded stats will be displayed on gear cards
                        throughout the app, with original stats shown in gray. Use &quot;Clear
                        Simulations&quot; to reset all gear back to their actual stats.
                    </span>
                </>
            )}

            {/* Config Offcanvas - only show for analysis mode */}
            {mode === 'analysis' && (
                <Offcanvas
                    isOpen={isConfigOpen}
                    onClose={() => setIsConfigOpen(false)}
                    title="Upgrade Config"
                >
                    <div className="space-y-6 pb-6">
                        {/* Ship Selector */}
                        <div>
                            <Select
                                label="Ship (Optional)"
                                value={selectedShipId}
                                onChange={(value) => setSelectedShipId(value)}
                                options={[
                                    { value: 'none', label: 'None (Use dummy values)' },
                                    ...ships
                                        .sort((a, b) => a.name.localeCompare(b.name))
                                        .map((ship) => ({
                                            value: ship.id,
                                            label: `${ship.name} R${ship.refits?.length ?? 0} (${SHIP_TYPES[ship.type].name})`,
                                        })),
                                ]}
                                helpLabel="Select a ship to analyze upgrades using its actual stats, gear, implants, and engineering. Leave as 'None' to use generic dummy values."
                                searchable
                                searchPlaceholder="Search ships..."
                            />
                        </div>

                        {/* Role Filter */}
                        <div>
                            <Select
                                label="Role Filter"
                                value={selectedRole}
                                onChange={(value) => {
                                    if (value === 'all' || isShipTypeName(value)) {
                                        setSelectedRole(value);
                                    }
                                }}
                                options={[
                                    { value: 'all', label: 'All Roles' },
                                    ...shipRoles.map((role) => ({
                                        value: role,
                                        label: SHIP_TYPES[role].name,
                                    })),
                                ]}
                                helpLabel="Select which ship role(s) to analyze"
                            />
                        </div>

                        {/* Rarity Filter */}
                        <div className="space-y-2">
                            <p className="text-sm font-medium">Rarity Filter</p>
                            <div className="flex flex-wrap gap-2">
                                {RARITY_OPTIONS.map((option) => (
                                    <Button
                                        key={option.value}
                                        onClick={() => setSelectedRarity(option.value)}
                                        className={`text-sm font-medium transition-colors h-auto text-left`}
                                        variant={
                                            selectedRarity === option.value
                                                ? 'primary'
                                                : 'secondary'
                                        }
                                    >
                                        <div>
                                            <div>{option.label}</div>
                                            <div className="text-xs opacity-75">
                                                {option.description}
                                            </div>
                                        </div>
                                    </Button>
                                ))}
                            </div>
                        </div>

                        {/* Level Filter */}
                        <div>
                            <Input
                                label="Max Level Filter"
                                type="number"
                                value={maxLevel}
                                onChange={(e) => setMaxLevel(parseInt(e.target.value))}
                                min={0}
                                max={16}
                                helpLabel="Gear with level above this will be excluded"
                            />
                        </div>

                        {/* Gear Set Filter */}
                        {uniqueGearSets.length > 0 && (
                            <div>
                                <CheckboxGroup
                                    label="Gear Sets"
                                    values={selectedGearSets}
                                    onChange={setSelectedGearSets}
                                    options={uniqueGearSets.map((setName) => ({
                                        value: setName,
                                        label: getGearSet(setName)?.name || setName,
                                    }))}
                                />
                            </div>
                        )}

                        {/* Stat Priorities */}
                        <div className="space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                <h3 className="text-lg font-medium">Stat Priorities</h3>
                            </div>
                            <div className="space-y-4">
                                <div className="space-y-2">
                                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                        <h4 className="text-sm font-semibold">
                                            Filter by stats (optional)
                                        </h4>
                                        <div className="flex gap-2">
                                            <Button
                                                variant={
                                                    statFilterMode === 'AND'
                                                        ? 'primary'
                                                        : 'secondary'
                                                }
                                                size="sm"
                                                onClick={() => setStatFilterMode('AND')}
                                            >
                                                AND
                                            </Button>
                                            <Button
                                                variant={
                                                    statFilterMode === 'OR'
                                                        ? 'primary'
                                                        : 'secondary'
                                                }
                                                size="sm"
                                                onClick={() => setStatFilterMode('OR')}
                                            >
                                                OR
                                            </Button>
                                        </div>
                                    </div>
                                    <p className="text-xs text-theme-text-secondary">
                                        {statFilterMode === 'AND'
                                            ? 'Only show pieces that have ALL selected stats (as main stat or substat).'
                                            : 'Only show pieces that have at least ONE of the selected stats (as main stat or substat).'}
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                        {[
                                            'attack',
                                            'defence',
                                            'hp',
                                            'speed',
                                            'crit',
                                            'critDamage',
                                            'hacking',
                                            'security',
                                            'healModifier',
                                            'shield',
                                        ].map((stat) => {
                                            const statName = stat as StatName;
                                            const isSelected = selectedStats.includes(statName);
                                            return (
                                                <Button
                                                    key={stat}
                                                    variant={isSelected ? 'primary' : 'secondary'}
                                                    size="sm"
                                                    onClick={() => {
                                                        if (isSelected) {
                                                            setSelectedStats(
                                                                selectedStats.filter(
                                                                    (s) => s !== statName
                                                                )
                                                            );
                                                        } else {
                                                            setSelectedStats([
                                                                ...selectedStats,
                                                                statName,
                                                            ]);
                                                        }
                                                    }}
                                                >
                                                    {STATS[statName].label}
                                                </Button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {onSaveAsWishlist && wishlistDraft && (
                            <div className="pt-4">
                                <Button
                                    variant="secondary"
                                    fullWidth
                                    onClick={() => {
                                        setIsConfigOpen(false);
                                        onSaveAsWishlist(wishlistDraft);
                                    }}
                                >
                                    Save as wishlist entry
                                </Button>
                            </div>
                        )}

                        {hasActiveFilters && (
                            <div className="pt-4">
                                <Button
                                    aria-label="Clear filters"
                                    variant="secondary"
                                    fullWidth
                                    onClick={handleClearFilters}
                                >
                                    Clear Filters
                                </Button>
                            </div>
                        )}
                    </div>
                </Offcanvas>
            )}

            {mode === 'analysis' && (
                <GearCoverageGrid
                    matrix={visibleCoverage}
                    sampleSize={coverageSampleSize}
                    onSampleSizeChange={setCoverageSampleSize}
                    onCellClick={(role, slot) => {
                        handleSlotChange(role, slot);
                        document
                            .getElementById(`role-card-${role}`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                />
            )}

            {mode === 'analysis' && optimizationProgress && (
                <ProgressBar
                    current={optimizationProgress.current}
                    total={optimizationProgress.total}
                    percentage={optimizationProgress.percentage}
                />
            )}

            {mode === 'analysis' && Object.keys(results).length === 0 && !isLoading && (
                <div className="text-center py-12 text-theme-text-secondary">
                    <p className="text-lg">No analysis results yet.</p>
                    <p className="text-sm mt-2">
                        Click &quot;Analyze Gear&quot; to find the best upgrade candidates.
                    </p>
                </div>
            )}

            {mode === 'analysis' &&
                (selectedRole === 'all'
                    ? coverage.roleOrder.filter((role) => shipRoles.includes(role))
                    : [selectedRole]
                ).map((role) => {
                    const roleResults: Partial<
                        Record<GearSlotName | 'all', ReturnType<typeof analyzePotentialUpgrades>>
                    > = results[role] || {};
                    const selectedSlot = selectedSlots[role] || 'all';
                    const currentResults = roleResults[selectedSlot] || [];

                    // Check if there are any results for any slot in this role
                    const hasAnyResults = Object.values(roleResults).some(
                        (slotResults) => slotResults && slotResults.length > 0
                    );

                    if (!hasAnyResults) return null;

                    const slotTabs = [
                        { id: 'all', label: 'All Slots' },
                        ...coverage.slotOrderByRole[role].map((slotName) => ({
                            id: slotName,
                            label: GEAR_SLOTS[slotName].label,
                            badge: (
                                <span title="Owned level-16+ pieces in this slot · % still needing farming">
                                    {`${coverage.cells[role][slotName].count} · ${Math.round(
                                        coverage.cells[role][slotName].priority * 100
                                    )}%`}
                                </span>
                            ),
                            badgeDescription: `${coverage.cells[role][slotName].count} pieces owned at level 16, ${Math.round(coverage.cells[role][slotName].priority * 100)} percent levelling priority`,
                        })),
                    ];

                    return (
                        <div key={role} id={`role-card-${role}`} className="space-y-4 card">
                            <h3 className="text-lg font-medium">{SHIP_TYPES[role].name}</h3>
                            <span className="text-sm text-theme-text-secondary">
                                {SHIP_TYPES[role].description}
                            </span>
                            <Tabs
                                tabs={slotTabs}
                                activeTab={selectedSlot}
                                onChange={(tab) =>
                                    handleSlotChange(role, tab as GearSlotName | 'all')
                                }
                            />
                            {currentResults.length > 0 ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {currentResults.map((result, index) => (
                                        <div key={result.piece.id} className="space-y-2">
                                            <GearPieceDisplay
                                                gear={result.piece}
                                                mode="manage"
                                                onEdit={onEdit}
                                            />
                                            <div className="text-sm px-4 pb-4">
                                                <div
                                                    className={`flex justify-between ${winnerColors[index]}`}
                                                >
                                                    <span>Avg. gear improvement:</span>
                                                    <span>
                                                        {' +'}
                                                        {Math.round(
                                                            (result.improvement /
                                                                result.currentScore) *
                                                                100
                                                        )}
                                                        %
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center py-8 text-theme-text-secondary">
                                    <p className="text-sm">
                                        No upgrade candidates found for this slot with the current
                                        filters.
                                    </p>
                                </div>
                            )}
                        </div>
                    );
                })}
        </div>
    );
};
