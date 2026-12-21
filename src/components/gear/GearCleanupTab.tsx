import React, { useMemo, useState } from 'react';
import { GearPiece } from '../../types/gear';
import { Stat } from '../../types/stats';
import { getGearSet, RARITIES, STATS } from '../../constants';
import { GEAR_SLOT_ORDER, getEquipmentSlotLabel } from '../../constants/gearTypes';
import { useShips } from '../../contexts/ShipsContext';
import { useLoadouts } from '../../hooks/useLoadouts';
import { findOutclassedGear, OutclassedPiece } from '../../utils/gear/outclassedGear';
import { Button, Pagination, SegmentedControl, Select } from '../ui';
import { Loader } from '../ui/Loader';

const ITEMS_PER_PAGE = 24;

const KEEP_OPTIONS = [1, 2, 3, 5].map((n) => ({ value: String(n), label: String(n) }));

const setLabel = (piece: GearPiece) => getGearSet(piece.setBonus)?.name ?? 'No set';

const slotIndex = (piece: GearPiece) => (GEAR_SLOT_ORDER as string[]).indexOf(piece.slot);

const formatStat = (stat: Stat | undefined) =>
    stat ? `${stat.value}${stat.type === 'percentage' ? '%' : ''}` : '-';

/** Options for the values present in `items`, each with its number of pieces. */
const countedOptions = (
    items: OutclassedPiece[],
    getValue: (piece: GearPiece) => string,
    getLabel: (piece: GearPiece) => string,
    allLabel: string
) => {
    const options = new Map<string, { label: string; count: number }>();
    for (const { piece } of items) {
        const value = getValue(piece);
        const option = options.get(value) ?? { label: getLabel(piece), count: 0 };
        option.count += 1;
        options.set(value, option);
    }
    return [
        { value: '', label: allLabel },
        ...[...options]
            .sort(([, a], [, b]) => a.label.localeCompare(b.label))
            .map(([value, { label, count }]) => ({ value, label: `${label} (${count})` })),
    ];
};

const StatRow: React.FC<{ stat: Stat; other: Stat | undefined; isMain?: boolean }> = ({
    stat,
    other,
    isMain,
}) => (
    <tr className={isMain ? 'border-b border-dark-border font-semibold' : ''}>
        <th scope="row" className="py-1 pr-2 text-left font-normal text-theme-text-secondary">
            {STATS[stat.name].label}
        </th>
        <td className="py-1 px-2 text-right font-numeric">{formatStat(stat)}</td>
        <td
            className={`py-1 pl-2 text-right font-numeric ${
                other && other.value > stat.value ? 'text-green-400' : ''
            }`}
        >
            {formatStat(other)}
        </td>
    </tr>
);

const OutclassedCard: React.FC<OutclassedPiece> = ({ piece, betterPieces }) => {
    const [best] = betterPieces;
    const rarity = RARITIES[piece.rarity];
    const gearSet = getGearSet(piece.setBonus);
    const sameKind = (stat: Stat) => (other: Stat) =>
        other.name === stat.name && other.type === stat.type;
    const extraStats = best.subStats.filter((stat) => !piece.subStats.some(sameKind(stat)));

    return (
        <li className={`card ${rarity.borderColor} text-sm`}>
            <div className="flex items-center gap-2">
                {gearSet?.iconUrl && <img src={gearSet.iconUrl} alt="" className="w-6 h-auto" />}
                <div className="min-w-0">
                    <h3 className={`font-semibold ${rarity.textColor}`}>
                        {setLabel(piece)} {getEquipmentSlotLabel(piece.slot)}
                    </h3>
                    <p className="text-xs text-theme-text-secondary">
                        {rarity.label}, {piece.stars} stars, level {piece.level}
                    </p>
                </div>
            </div>
            <table className="w-full mt-3">
                <thead className="text-xs text-theme-text-secondary">
                    <tr>
                        <th scope="col" className="pb-1 text-left font-normal">
                            Stat
                        </th>
                        <th scope="col" className="pb-1 px-2 text-right font-normal">
                            This piece
                        </th>
                        <th scope="col" className="pb-1 pl-2 text-right font-normal">
                            Better piece
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {piece.mainStat && (
                        <StatRow stat={piece.mainStat} other={best.mainStat ?? undefined} isMain />
                    )}
                    {piece.subStats.map((stat, index) => (
                        <StatRow
                            key={`${stat.name}-${stat.type}-${index}`}
                            stat={stat}
                            other={best.subStats.find(sameKind(stat))}
                        />
                    ))}
                    {extraStats.map((stat) => (
                        <tr key={`${stat.name}-${stat.type}`}>
                            <th
                                scope="row"
                                className="py-1 pr-2 text-left font-normal text-theme-text-secondary"
                            >
                                {STATS[stat.name].label}
                            </th>
                            <td className="py-1 px-2 text-right font-numeric">-</td>
                            <td className="py-1 pl-2 text-right font-numeric text-green-400">
                                {formatStat(stat)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <p className="mt-3 text-xs text-theme-text-secondary">
                {best.stars > piece.stars && `The better piece has ${best.stars} stars. `}
                {betterPieces.length === 1
                    ? '1 spare piece beats this one.'
                    : `${betterPieces.length} spare pieces beat this one.`}
            </p>
        </li>
    );
};

interface Props {
    inventory: GearPiece[];
}

/**
 * Lists spare gear that other spare gear beats, so the player can find and scrap it in the game.
 * Gear in use (equipped, calibrated or in a saved loadout) is neither listed nor counted as the
 * better piece. Read-only: the planner cannot scrap gear in the game.
 */
export const GearCleanupTab: React.FC<Props> = ({ inventory }) => {
    const { gearToShipMap, loading: shipsLoading, error: shipsError } = useShips();
    const { loadouts, teamLoadouts, loading: loadoutsLoading, loadFailed } = useLoadouts();
    const [keep, setKeep] = useState('1');
    const [chosenSlot, setChosenSlot] = useState('');
    const [chosenSet, setChosenSet] = useState('');
    const [page, setPage] = useState(1);

    const spareGear = useMemo(() => {
        const inLoadout = new Set(
            [...loadouts, ...teamLoadouts.flatMap((team) => team.shipLoadouts)].flatMap((loadout) =>
                Object.values(loadout.equipment)
            )
        );
        return inventory.filter(
            (piece) =>
                !piece.slot.startsWith('implant_') &&
                !gearToShipMap.has(piece.id) &&
                !piece.calibration?.shipId &&
                !inLoadout.has(piece.id)
        );
    }, [inventory, gearToShipMap, loadouts, teamLoadouts]);

    const outclassed = useMemo(
        () =>
            findOutclassedGear(spareGear, Number(keep)).sort(
                ({ piece: a }, { piece: b }) =>
                    setLabel(a).localeCompare(setLabel(b)) ||
                    slotIndex(a) - slotIndex(b) ||
                    b.level - a.level ||
                    a.stars - b.stars ||
                    a.id.localeCompare(b.id)
            ),
        [spareGear, keep]
    );

    const setOptions = countedOptions(
        outclassed,
        (piece) => piece.setBonus ?? 'none',
        setLabel,
        'All sets'
    );
    const slotOptions = countedOptions(
        outclassed,
        (piece) => piece.slot,
        (piece) => getEquipmentSlotLabel(piece.slot),
        'All slots'
    );
    // A choice that has no pieces left is no longer an option, and filters nothing.
    const available = (options: { value: string }[], chosen: string) =>
        options.some((option) => option.value === chosen) ? chosen : '';
    const gearSet = available(setOptions, chosenSet);
    const slot = available(slotOptions, chosenSlot);

    const shown = outclassed.filter(
        ({ piece }) =>
            (slot === '' || piece.slot === slot) &&
            (gearSet === '' || (piece.setBonus ?? 'none') === gearSet)
    );
    const totalPages = Math.max(1, Math.ceil(shown.length / ITEMS_PER_PAGE));
    const currentPage = Math.min(page, totalPages);

    const changeFilter = (apply: () => void) => {
        apply();
        setPage(1);
    };

    // Until both are known, gear in use would be listed as spare.
    if (shipsLoading || loadoutsLoading) return <Loader />;
    if (shipsError || loadFailed) {
        return (
            <div className="card space-y-4 text-center">
                <p>
                    Your ships or loadouts could not be loaded, so gear in use cannot be told from
                    spare gear.
                </p>
                <Button onClick={() => window.location.reload()}>Reload page</Button>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="card space-y-4">
                <p className="text-sm text-theme-text-secondary max-w-prose">
                    Spare gear you can scrap in the game: other spare pieces with the same slot,
                    set, main stat and level match or beat it on every stat. Gear that is equipped,
                    calibrated or in a loadout is left out. Nothing is deleted here.
                </p>
                <div className="flex flex-wrap items-end gap-4">
                    <SegmentedControl
                        label="Better pieces to keep"
                        value={keep}
                        options={KEEP_OPTIONS}
                        onChange={(value) => changeFilter(() => setKeep(value))}
                        helpText="List a piece only when you own at least this many better spare pieces"
                    />
                    <div className="w-full sm:w-56">
                        <Select
                            label="Set"
                            value={gearSet}
                            onChange={(value) => changeFilter(() => setChosenSet(value))}
                            options={setOptions}
                        />
                    </div>
                    <div className="w-full sm:w-56">
                        <Select
                            label="Slot"
                            value={slot}
                            onChange={(value) => changeFilter(() => setChosenSlot(value))}
                            options={slotOptions}
                        />
                    </div>
                </div>
                <p role="status" className="text-sm">
                    <span className="font-numeric font-semibold text-primary">
                        {shown.length.toLocaleString('en-US')}
                    </span>{' '}
                    of {spareGear.length.toLocaleString('en-US')} spare pieces can go
                </p>
            </div>

            {shown.length === 0 ? (
                <p className="text-center text-theme-text-secondary py-8">
                    {outclassed.length === 0
                        ? keep === '1'
                            ? 'No spare gear is beaten by another spare piece.'
                            : 'No spare gear is beaten by enough other pieces. Try keeping fewer.'
                        : 'No pieces match this set and slot.'}
                </p>
            ) : (
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {shown
                        .slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE)
                        .map((entry) => (
                            <OutclassedCard key={entry.piece.id} {...entry} />
                        ))}
                </ul>
            )}
            <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setPage} />
        </div>
    );
};
