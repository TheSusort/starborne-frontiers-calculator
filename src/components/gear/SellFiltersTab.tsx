import React, { useMemo, useState } from 'react';
import { GearPiece } from '../../types/gear';
import { Stat } from '../../types/stats';
import { getGearSet, RARITIES } from '../../constants';
import { getEquipmentSlotLabel } from '../../constants/gearTypes';
import { SELL_FILTER_STATS } from '../../constants/sellFilter';
import { useInventory } from '../../contexts/InventoryProvider';
import { useShips } from '../../contexts/ShipsContext';
import { useLoadouts } from '../../hooks/useLoadouts';
import {
    filterStat,
    PlannedFilter,
    planSellFilters,
    scoreGear,
    SellFilter,
} from '../../utils/gear/sellFilters';
import { Button, Callout, Checkbox, SegmentedControl } from '../ui';
import { Loader } from '../ui/Loader';

const KEEP_OPTIONS = [5, 10, 20, 30].map((n) => ({ value: String(n), label: String(n) }));
const DEFAULT_KEEP = '10';
const MISTAKE_SHARE = 0.02;

const number = (value: number) => value.toLocaleString('en-US');
const pieces = (count: number) => `${number(count)} ${count === 1 ? 'piece' : 'pieces'}`;

const statLabel = (key: string) =>
    SELL_FILTER_STATS.find((stat) => stat.value === key)?.label ?? key;
const setName = (key: string | null) => getGearSet(key)?.name ?? 'No set';

/** The filter's categories in the order of the game's filter screen. */
const CATEGORIES: {
    label: string;
    picksOf: (filter: SellFilter) => { key: string; label: string; iconUrl?: string }[];
}[] = [
    {
        label: 'Slot',
        picksOf: (f) => f.slots.map((slot) => ({ key: slot, label: getEquipmentSlotLabel(slot) })),
    },
    {
        label: 'Rank',
        picksOf: (f) =>
            f.stars.map((n) => ({ key: String(n), label: n === 1 ? '1 star' : `${n} stars` })),
    },
    {
        label: 'Rarity',
        picksOf: (f) => f.rarities.map((key) => ({ key, label: RARITIES[key].label })),
    },
    {
        label: 'Set',
        picksOf: (f) =>
            f.sets.map((key) => ({ key, label: setName(key), iconUrl: getGearSet(key)?.iconUrl })),
    },
    {
        label: 'Primary stat',
        picksOf: (f) => f.mainStats.map((key) => ({ key, label: statLabel(key) })),
    },
    {
        label: 'Sub stat',
        picksOf: (f) => f.subStats.map((key) => ({ key, label: statLabel(key) })),
    },
];

const describeStat = (stat: Stat) => {
    const label = statLabel(filterStat(stat)).replace(' %', '');
    return `${label} ${number(stat.value)}${stat.type === 'percentage' ? '%' : ''}`;
};

const describePiece = (piece: GearPiece) =>
    `${setName(piece.setBonus)} ${getEquipmentSlotLabel(piece.slot)}, ${piece.stars} stars, ${
        RARITIES[piece.rarity].label
    }`;

const FilterCard: React.FC<{
    index: number;
    planned: PlannedFilter;
    done: boolean;
    onDone: (done: boolean) => void;
}> = ({ index, planned, done, onDone }) => {
    const [showMistakes, setShowMistakes] = useState(false);
    const { filter, sells, mistakes, credits, taps } = planned;

    return (
        <li className={`card space-y-4 ${done ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h3 className="text-lg font-semibold">Filter {index}</h3>
                <Checkbox
                    id={`sell-filter-done-${index}`}
                    label="Done"
                    checked={done}
                    onChange={onDone}
                />
            </div>
            <p className="text-sm text-theme-text-secondary">
                Sells{' '}
                <span className="font-numeric font-semibold text-primary">
                    {pieces(sells.length + mistakes.length)}
                </span>{' '}
                for <span className="font-numeric text-theme-text">{number(credits)}</span> credits,
                with <span className="font-numeric text-theme-text">{taps}</span>{' '}
                {taps === 1 ? 'choice' : 'choices'} to pick
            </p>
            <dl className="space-y-3 text-sm">
                {CATEGORIES.map(({ label, picksOf }) => {
                    const picks = picksOf(filter);
                    return (
                        <div key={label} className="sm:flex sm:gap-4">
                            <dt className="mb-1 shrink-0 text-theme-text-secondary sm:mb-0 sm:w-28 sm:py-1">
                                {label}
                            </dt>
                            <dd className="flex flex-wrap gap-2">
                                {picks.length === 0 ? (
                                    <span className="py-1 text-theme-text-secondary">
                                        Leave empty
                                    </span>
                                ) : (
                                    picks.map((pick) => (
                                        <span
                                            key={pick.key}
                                            className="inline-flex items-center gap-2 border border-primary/60 bg-primary/10 px-2 py-1"
                                        >
                                            {pick.iconUrl && (
                                                <img
                                                    src={pick.iconUrl}
                                                    alt=""
                                                    className="h-4 w-4"
                                                />
                                            )}
                                            {pick.label}
                                        </span>
                                    ))
                                )}
                            </dd>
                        </div>
                    );
                })}
            </dl>
            {mistakes.length > 0 && (
                <div className="space-y-2 text-sm">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <p className="text-yellow-500">
                            Includes {pieces(mistakes.length)} worth keeping. To save{' '}
                            {mistakes.length === 1 ? 'it' : 'them'}, lock{' '}
                            {mistakes.length === 1 ? 'it' : 'them'} in the game and set Locked to
                            Hide.
                        </p>
                        <Button
                            variant="secondary"
                            size="sm"
                            aria-expanded={showMistakes}
                            onClick={() => setShowMistakes(!showMistakes)}
                        >
                            {showMistakes ? 'Hide pieces' : 'Show pieces'}
                        </Button>
                    </div>
                    {showMistakes && (
                        <ul className="space-y-2">
                            {mistakes.map((piece) => (
                                <li key={piece.id} className="border-l-2 border-dark-border pl-3">
                                    <span className={RARITIES[piece.rarity].textColor}>
                                        {describePiece(piece)}
                                    </span>
                                    <span className="block text-theme-text-secondary">
                                        {[
                                            ...(piece.mainStat ? [piece.mainStat] : []),
                                            ...piece.subStats,
                                        ]
                                            .map(describeStat)
                                            .join(', ')}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </li>
    );
};

/**
 * Lists settings for the game's gear filter that sell off useless gear. Read-only: the planner
 * cannot sell gear in the game.
 */
export const SellFiltersTab: React.FC = () => {
    const {
        inventory,
        loading: inventoryLoading,
        syncing,
        loadFailed: inventoryFailed,
    } = useInventory();
    const { gearToShipMap, loading: shipsLoading, error: shipsError } = useShips();
    const { loadouts, teamLoadouts, loading: loadoutsLoading, loadFailed } = useLoadouts();
    const [keep, setKeep] = useState(DEFAULT_KEEP);
    const [allowMistakes, setAllowMistakes] = useState(false);
    const [done, setDone] = useState<{ plan: unknown; filters: number[] }>({
        plan: null,
        filters: [],
    });

    // A filter is only safe when all gear is known: it can match a piece that is not here yet.
    const isLoading = inventoryLoading || syncing || shipsLoading || loadoutsLoading;
    const isReady = !isLoading && !inventoryFailed && !shipsError && !loadFailed;
    const gear = useMemo(() => (isReady ? scoreGear(inventory) : []), [isReady, inventory]);

    const plan = useMemo(() => {
        const inLoadout = [
            ...loadouts,
            ...teamLoadouts.flatMap((team) => team.shipLoadouts),
        ].flatMap((loadout) => Object.values(loadout.equipment));
        const calibrated = inventory
            .filter((piece) => piece.calibration?.shipId)
            .map((piece) => piece.id);
        return planSellFilters(gear, {
            equippedIds: new Set(gearToShipMap.keys()),
            protectedIds: new Set([...inLoadout, ...calibrated]),
            keepPerRole: Number(keep),
            mistakeShare: allowMistakes ? MISTAKE_SHARE : 0,
        });
    }, [gear, inventory, gearToShipMap, loadouts, teamLoadouts, keep, allowMistakes]);

    if (isLoading) return <Loader />;
    if (!isReady) {
        return (
            <div className="card space-y-4 text-center">
                <p>
                    Your gear, ships or loadouts could not be loaded, so gear in use cannot be told
                    from spare gear.
                </p>
                <Button onClick={() => window.location.reload()}>Reload page</Button>
            </div>
        );
    }

    // Ticks belong to the plan they were made for.
    const doneFilters = done.plan === plan ? done.filters : [];
    const sold = plan.filters.reduce((sum, f) => sum + f.sells.length + f.mistakes.length, 0);
    const credits = plan.filters.reduce((sum, f) => sum + f.credits, 0);

    return (
        <div className="space-y-6">
            <div className="card space-y-4">
                <p className="max-w-prose text-sm text-theme-text-secondary">
                    Filters to set in the game when you sell gear. Each one picks out pieces that
                    are not among your best for any role. Use them in order, and import again when
                    you are done. Nothing is deleted here.
                </p>
                <Callout title="Before you sell">
                    Import your latest game data first. In the game, set both Equipped and Levelled
                    to Hide before you sell, or gear you use can be sold too.
                </Callout>
                <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
                    <SegmentedControl
                        label="Best pieces to keep"
                        value={keep}
                        options={KEEP_OPTIONS}
                        onChange={setKeep}
                        helpText="How many of the best pieces to keep for each slot and role, counting gear you already use. As many again are kept for the best mix of speed and the role's stats. The best pieces of each set are always kept too."
                    />
                    <Checkbox
                        id="sell-filter-mistakes"
                        label="Allow up to 2% good pieces"
                        checked={allowMistakes}
                        onChange={setAllowMistakes}
                        helpLabel="Sells more, but up to 2% of what each filter sells can be gear worth keeping. Those pieces are listed so you can lock them first."
                    />
                </div>
                <p role="status" className="text-sm">
                    <span className="font-numeric font-semibold text-primary">{number(sold)}</span>{' '}
                    of {pieces(plan.spareCount)} of spare gear can go, for {number(credits)} credits
                </p>
            </div>

            {plan.filters.length === 0 ? (
                <p className="py-8 text-center text-theme-text-secondary">
                    No filter sells enough useless gear without catching pieces worth keeping.
                    {keep !== KEEP_OPTIONS[0].value && ' Try keeping fewer.'}
                </p>
            ) : (
                <ol className="grid items-start gap-4 xl:grid-cols-2">
                    {plan.filters.map((planned, i) => (
                        <FilterCard
                            key={i}
                            index={i + 1}
                            planned={planned}
                            done={doneFilters.includes(i)}
                            onDone={(isDone) =>
                                setDone({
                                    plan,
                                    filters: isDone
                                        ? [...doneFilters, i]
                                        : doneFilters.filter((other) => other !== i),
                                })
                            }
                        />
                    ))}
                </ol>
            )}
        </div>
    );
};
