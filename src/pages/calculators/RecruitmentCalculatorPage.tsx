import React, { useState, useMemo } from 'react';
import { useShipsData } from '../../hooks/useShipsData';
import { useCountUp } from '../../hooks/useCountUp';
import { CalculatorLayout, Modal, PageLayout, SegmentedControl } from '../../components/ui';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Loader } from '../../components/ui/Loader';
import { ResultCrown } from '../../components/ui/ResultCrown';
import { HexTile } from '../../components/ui/HexTile';
import { ChevronDownIcon, ChevronUpIcon } from '../../components/ui/icons';
import { RARITIES } from '../../constants';
import { ShipSelectionGrid } from '../../components/calculator/ShipSelectionGrid';
import { RecruitTargetSearch } from '../../components/calculator/RecruitTargetSearch';
import {
    BeaconOddsChart,
    OddsCurve,
    OwnedMarker,
} from '../../components/calculator/BeaconOddsChart';
import {
    BEACON_BG,
    BEACON_COLOR,
    BEACON_NAME,
    BEACON_ORDER,
} from '../../components/calculator/beaconStyle';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';
import {
    calculateRecruitmentResults,
    getRecruitableShips,
    getNonRecruitableShips,
    BeaconType,
    EventShip,
    FactionEvent,
    calculateProbabilityWithPulls,
    calculateProbabilityOfAllShipsAfterPulls,
    groupShipsByRarity,
    getBeaconDescription,
} from '../../utils/recruitmentCalculator';
import {
    BeaconOdds,
    canDrop,
    formatChance,
    sampleLogPulls,
    sortBeaconsByPullsFor90,
    summariseCrown,
} from '../../utils/calculators/recruitmentSummary';
import { FACTIONS, FactionName, asFactionName } from '../../constants/factions';

const BIG = 'text-[clamp(4rem,10vw,6rem)]';
const MESSAGE = 'text-[clamp(1.5rem,3.5vw,2.25rem)] !leading-tight';

const SECTION_HEADING = 'font-secondary text-sm uppercase tracking-[0.18em] text-theme-text';

const MODE_OPTIONS = [
    { value: 'or', label: 'Any of them' },
    { value: 'and', label: 'All of them' },
] as const;

const EVENT_MODE_OPTIONS = [
    { value: 'individual', label: 'Individual ships' },
    { value: 'faction', label: 'Faction event' },
] as const;

const formatPulls = (n: number) => (Number.isFinite(n) ? n.toLocaleString('en') : 'N/A');

const oneInCount = (probability: number): string =>
    probability > 0 ? Math.round(1 / probability).toLocaleString('en') : 'never';

const oneIn = (probability: number): string =>
    probability > 0 ? `1 in ${oneInCount(probability)}` : 'never';

const RecruitmentCalculatorPage: React.FC = () => {
    const { ships: allShips, loading, error } = useShipsData();
    const [selectedShipNames, setSelectedShipNames] = useState<Set<string>>(new Set());
    const [eventShipNames, setEventShipNames] = useState<Set<string>>(new Set());
    const [eventShipRates, setEventShipRates] = useState<Record<string, number>>({});
    const [eventShipThresholds, setEventShipThresholds] = useState<Record<string, number>>({});
    const [beaconInventory, setBeaconInventory] = useState<Record<BeaconType, number>>({
        public: 0,
        specialist: 0,
        expert: 0,
        elite: 0,
    });
    const [isEventSettingsOpen, setIsEventSettingsOpen] = useState(false);
    const [isBrowseOpen, setIsBrowseOpen] = useState(false);
    const [calculationMode, setCalculationMode] = useState<'or' | 'and'>('or');
    const [eventMode, setEventMode] = useState<'individual' | 'faction'>('individual');
    const [factionEventFaction, setFactionEventFaction] = useState<FactionName | ''>('');
    const [factionEventMultiplier, setFactionEventMultiplier] = useState<number>(10);

    const recruitableShips = useMemo(() => getRecruitableShips(allShips), [allShips]);

    const selectedShips = useMemo(
        () => recruitableShips.filter((ship) => selectedShipNames.has(ship.name)),
        [recruitableShips, selectedShipNames]
    );
    const targetNames = useMemo(() => selectedShips.map((s) => s.name), [selectedShips]);

    // "All of them" only means something with several targets; one target is always "any".
    const effectiveMode = selectedShips.length >= 2 ? calculationMode : 'or';

    const eventEligibleShips = useMemo(
        () =>
            recruitableShips.filter(
                (ship) => ship.rarity === 'epic' || ship.rarity === 'legendary'
            ),
        [recruitableShips]
    );

    const eventShips = useMemo<EventShip[]>(() => {
        const ships: EventShip[] = [];
        Array.from(eventShipNames).forEach((name) => {
            const rate = eventShipRates[name];
            const threshold = eventShipThresholds[name];

            // Only include ships with either rate or threshold set
            if (rate !== undefined && rate > 0) {
                ships.push({ name, rate: rate / 100 }); // percentage to decimal
            } else if (threshold !== undefined && threshold > 0) {
                ships.push({ name, threshold });
            }
        });
        return ships;
    }, [eventShipNames, eventShipRates, eventShipThresholds]);

    const factionEvent = useMemo<FactionEvent | undefined>(() => {
        if (eventMode !== 'faction' || !factionEventFaction) {
            return undefined;
        }
        return { faction: factionEventFaction, multiplier: factionEventMultiplier };
    }, [eventMode, factionEventFaction, factionEventMultiplier]);

    const results = useMemo(() => {
        if (selectedShips.length === 0) {
            return [];
        }
        // Event ships and a faction event are mutually exclusive
        const activeEventShips = eventMode === 'individual' ? eventShips : [];
        return calculateRecruitmentResults(
            selectedShips,
            allShips,
            activeEventShips,
            effectiveMode,
            factionEvent
        );
    }, [selectedShips, allShips, eventShips, effectiveMode, eventMode, factionEvent]);

    /** The same per-beacon chance the inventory figure has always used, at `pulls` pulls. */
    const chanceAfter = useMemo(() => {
        const byType = new Map(results.map((r) => [r.beaconType, r]));
        return (beaconType: BeaconType, pulls: number): number => {
            const result = byType.get(beaconType);
            if (!result) return 0;
            const events =
                beaconType === 'specialist' && eventMode === 'individual' ? eventShips : [];
            return effectiveMode === 'or'
                ? calculateProbabilityWithPulls(
                      result.probability,
                      pulls,
                      beaconType,
                      events,
                      targetNames
                  )
                : calculateProbabilityOfAllShipsAfterPulls(
                      selectedShips,
                      beaconType,
                      allShips,
                      pulls,
                      events,
                      beaconType === 'specialist' ? factionEvent : undefined
                  );
        };
    }, [
        results,
        eventMode,
        eventShips,
        effectiveMode,
        targetNames,
        selectedShips,
        allShips,
        factionEvent,
    ]);

    const beacons = useMemo<BeaconOdds[]>(
        () =>
            sortBeaconsByPullsFor90(
                results.map((r) => ({
                    beaconType: r.beaconType,
                    probability: r.probability,
                    pullsFor90Percent: r.pullsFor90Percent,
                    pullsFor99Percent: r.pullsFor99Percent,
                    owned: beaconInventory[r.beaconType],
                    ownedChance: chanceAfter(r.beaconType, beaconInventory[r.beaconType]),
                }))
            ),
        [results, beaconInventory, chanceAfter]
    );
    const droppable = useMemo(() => beacons.filter(canDrop), [beacons]);
    const cannotDrop = useMemo(() => beacons.filter((b) => !canDrop(b)), [beacons]);

    /** The targets' pity guarantees, if an event sets any, earliest first. */
    const pityThresholds = useMemo(() => {
        if (eventMode !== 'individual') return [];
        return eventShips
            .filter((es) => es.threshold !== undefined && targetNames.includes(es.name))
            .map((es) => es.threshold as number)
            .sort((a, b) => a - b);
    }, [eventMode, eventShips, targetNames]);
    const pityAt = pityThresholds[0] ?? null;

    // The curves depend on the targets and events only, so typing a beacon count does not resample
    // them; the owned markers are merged in separately.
    const chart = useMemo(() => {
        const droppableResults = sortBeaconsByPullsFor90(results).filter(canDrop);
        if (droppableResults.length === 0) return null;
        const finite99 = droppableResults.map((b) =>
            Number.isFinite(b.pullsFor99Percent) ? b.pullsFor99Percent : b.pullsFor90Percent * 2
        );
        const max = Math.max(10, ...finite99);
        const specialistDrops = droppableResults.some((b) => b.beaconType === 'specialist');
        const extra =
            specialistDrops && pityThresholds.length > 0
                ? [
                      ...pityThresholds.flatMap((n) => [n - 1, n]),
                      ...droppableResults.map((b) => b.pullsFor90Percent),
                  ]
                : droppableResults.map((b) => b.pullsFor90Percent);
        const pulls = sampleLogPulls(max, extra);
        const curves: OddsCurve[] = droppableResults.map((b) => ({
            beaconType: b.beaconType,
            chances: pulls.map((n) => chanceAfter(b.beaconType, n)),
            pullsFor90: b.pullsFor90Percent,
        }));
        return { pulls, curves };
    }, [results, pityThresholds, chanceAfter]);

    const ownedMarkers = useMemo<OwnedMarker[]>(
        () =>
            droppable
                .filter((b) => b.owned > 0)
                .map((b) => ({
                    beaconType: b.beaconType,
                    owned: b.owned,
                    ownedChance: b.ownedChance,
                })),
        [droppable]
    );

    const summary = summariseCrown({
        beacons,
        targetCount: selectedShips.length,
        mode: effectiveMode,
    });
    // `probability` is the chance of any one target per pull, so with "all of them" it is not the
    // odds the 90%/99% columns describe.
    const anyTargetOdds = effectiveMode === 'and';

    const toggleShipSelection = (shipName: string) => {
        setSelectedShipNames((prev) => {
            const next = new Set(prev);
            if (next.has(shipName)) {
                next.delete(shipName);
            } else {
                next.add(shipName);
            }
            return next;
        });
    };

    const toggleEventShipSelection = (shipName: string) => {
        setEventShipNames((prev) => {
            const next = new Set(prev);
            if (next.has(shipName)) {
                next.delete(shipName);
                // Remove rate and threshold when deselecting
                setEventShipRates((rates) => {
                    const newRates = { ...rates };
                    delete newRates[shipName];
                    return newRates;
                });
                setEventShipThresholds((thresholds) => {
                    const newThresholds = { ...thresholds };
                    delete newThresholds[shipName];
                    return newThresholds;
                });
            } else {
                next.add(shipName);
            }
            return next;
        });
    };

    /** `raw` is the field's text; an emptied field leaves the rate unset so it can be retyped. */
    const updateEventShipRate = (shipName: string, raw: string) => {
        const rate = Math.min(100, Math.max(0, parseFloat(raw) || 0));
        setEventShipRates((prev) => {
            const next = { ...prev };
            if (raw === '') delete next[shipName];
            else next[shipName] = rate;
            return next;
        });
        // Clear threshold when rate is set (mutually exclusive)
        if (rate > 0) {
            setEventShipThresholds((prev) => {
                const newThresholds = { ...prev };
                delete newThresholds[shipName];
                return newThresholds;
            });
        }
    };

    const updateEventShipThreshold = (shipName: string, threshold: number) => {
        setEventShipThresholds((prev) => ({ ...prev, [shipName]: threshold }));
        // Clear rate when threshold is set (mutually exclusive)
        if (threshold > 0) {
            setEventShipRates((prev) => {
                const newRates = { ...prev };
                delete newRates[shipName];
                return newRates;
            });
        }
    };

    const clearEventShips = () => {
        setEventShipNames(new Set());
        setEventShipRates({});
        setEventShipThresholds({});
    };

    const shipsByRarity = useMemo(() => groupShipsByRarity(recruitableShips), [recruitableShips]);
    const eventShipsByRarity = useMemo(
        () => groupShipsByRarity(eventEligibleShips),
        [eventEligibleShips]
    );
    const selectedEventShips = useMemo(
        () => eventEligibleShips.filter((ship) => eventShipNames.has(ship.name)),
        [eventEligibleShips, eventShipNames]
    );

    if (loading) {
        return <Loader />;
    }

    if (error) {
        return (
            <div className="text-center text-red-500">
                <p>Error: {error}</p>
            </div>
        );
    }

    const eventSummary = factionEventFaction
        ? `${FACTIONS[factionEventFaction]?.name ?? factionEventFaction} ×${factionEventMultiplier}`
        : eventShipNames.size > 0
          ? `${eventShipNames.size} event ship${eventShipNames.size === 1 ? '' : 's'}`
          : 'None';
    const hasEvent = eventShipNames.size > 0 || Boolean(factionEventFaction);

    const setBeaconCount = (beaconType: BeaconType, raw: string) =>
        setBeaconInventory((prev) => ({
            ...prev,
            [beaconType]: Math.max(0, parseInt(raw) || 0),
        }));

    const sidebar = (
        <>
            <div className="space-y-3">
                <h2 className={SECTION_HEADING}>Targets</h2>
                <RecruitTargetSearch
                    ships={recruitableShips}
                    selectedNames={selectedShipNames}
                    onAdd={toggleShipSelection}
                    onRemove={toggleShipSelection}
                    onBrowse={() => setIsBrowseOpen(true)}
                />
                {selectedShips.length >= 2 && (
                    <SegmentedControl
                        label="With 2+ targets"
                        value={calculationMode}
                        options={MODE_OPTIONS}
                        onChange={(v) => setCalculationMode(v as 'or' | 'and')}
                        size="sm"
                        helpText="Any of them is the chance of getting at least one target. All of them is the chance of getting every target."
                    />
                )}
            </div>

            <div className="space-y-3">
                <h2 className={SECTION_HEADING}>Beacons you own</h2>
                {BEACON_ORDER.map((beaconType) => (
                    <div key={beaconType} className="flex items-end gap-3">
                        <div className="mb-2 h-7 w-6 flex-none" aria-hidden>
                            <HexTile rimClassName={BEACON_BG[beaconType]} />
                        </div>
                        <Input
                            label={BEACON_NAME[beaconType]}
                            type="number"
                            min="0"
                            value={beaconInventory[beaconType]}
                            className="font-numeric tabular-nums"
                            onChange={(e) => setBeaconCount(beaconType, e.target.value)}
                        />
                    </div>
                ))}
            </div>

            <div className="border-t border-dark-border pt-3">
                <button
                    type="button"
                    aria-expanded={isEventSettingsOpen}
                    onClick={() => setIsEventSettingsOpen(!isEventSettingsOpen)}
                    className="flex w-full items-center justify-between gap-2 text-left hover:text-primary transition-colors"
                >
                    <span className={SECTION_HEADING}>Event</span>
                    <span className="flex items-center gap-1 text-sm text-theme-text-secondary">
                        {eventSummary}
                        {isEventSettingsOpen ? (
                            <ChevronUpIcon className="h-4 w-4" />
                        ) : (
                            <ChevronDownIcon className="h-4 w-4" />
                        )}
                    </span>
                </button>
                <p className="mt-1 text-xs text-theme-text-secondary">
                    Individual rate-ups and pity, or a faction boost. The settings open above the
                    results.
                </p>
            </div>
        </>
    );

    const eventSettings = (
        <div className="card space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                    label="Event type"
                    value={eventMode}
                    options={EVENT_MODE_OPTIONS}
                    size="sm"
                    onChange={(v) => {
                        if (v === 'individual') {
                            setEventMode('individual');
                            setFactionEventFaction('');
                        } else {
                            setEventMode('faction');
                            clearEventShips();
                        }
                    }}
                />
                {hasEvent && (
                    <Button
                        variant="secondary"
                        onClick={() => {
                            clearEventShips();
                            setFactionEventFaction('');
                        }}
                        size="sm"
                    >
                        Clear event settings
                    </Button>
                )}
            </div>

            {eventMode === 'faction' && (
                <div className="bg-dark-lighter p-4">
                    <h3 className="text-lg font-semibold mb-2">Faction Event</h3>
                    <p className="text-sm text-theme-text-secondary mb-4">
                        Ships from the selected faction have their pull weight multiplied in the
                        specialist beacon pool.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md">
                        <Select
                            label="Select Faction"
                            value={factionEventFaction}
                            onChange={(value) => setFactionEventFaction(asFactionName(value) ?? '')}
                            options={Object.entries(FACTIONS).map(([key, faction]) => ({
                                value: key,
                                label: faction.name,
                            }))}
                            noDefaultSelection
                            defaultOption="-- Select Faction --"
                        />
                        <Select
                            label="Weight Multiplier"
                            value={String(factionEventMultiplier)}
                            onChange={(value) => setFactionEventMultiplier(Number(value))}
                            options={[
                                { value: '10', label: '10x' },
                                { value: '20', label: '20x' },
                            ]}
                        />
                    </div>
                    {factionEventFaction && (
                        <p className="text-sm text-primary mt-4">
                            {FACTIONS[factionEventFaction]?.name} ships will have{' '}
                            {factionEventMultiplier}x weight in specialist beacon pulls.
                        </p>
                    )}
                </div>
            )}

            {eventMode === 'individual' && (
                <div>
                    <h3 className="text-lg font-semibold mb-2">Event Ships (Epic & Legendary)</h3>
                    <p className="text-sm text-theme-text-secondary mb-4">
                        Select ships for events. Each ship can have either a rate change or be
                        guaranteed after a certain number of pulls (mutually exclusive).
                    </p>
                    <ShipSelectionGrid
                        ships={eventEligibleShips}
                        selectedShipNames={eventShipNames}
                        onToggleSelection={toggleEventShipSelection}
                        shipsByRarity={eventShipsByRarity}
                        rarities={['legendary', 'epic']}
                        headingLevel="h4"
                        headingSize="text-md"
                        searchLabel="Search Event Ships"
                        searchPlaceholder="Type to search epic and legendary ships..."
                    />
                </div>
            )}

            {eventMode === 'individual' && selectedEventShips.length > 0 && (
                <div>
                    <h3 className="text-lg font-semibold mb-4">Event Ship Configuration</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {selectedEventShips.map((ship) => {
                            const rarityInfo = RARITIES[ship.rarity];
                            const hasRate =
                                eventShipRates[ship.name] !== undefined &&
                                eventShipRates[ship.name] > 0;
                            const hasThreshold =
                                eventShipThresholds[ship.name] !== undefined &&
                                eventShipThresholds[ship.name] > 0;

                            return (
                                <div key={ship.name} className="space-y-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`font-semibold ${rarityInfo.textColor}`}>
                                            {ship.name}
                                        </span>
                                        <span className="text-sm text-theme-text-secondary">
                                            ({rarityInfo.label})
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Input
                                            label="Rate Change (%)"
                                            type="number"
                                            min="0"
                                            max="100"
                                            value={eventShipRates[ship.name] ?? ''}
                                            placeholder="0"
                                            onChange={(e) =>
                                                updateEventShipRate(ship.name, e.target.value)
                                            }
                                            disabled={hasThreshold}
                                            helpLabel={`Percentage chance that a ${ship.rarity} pull is ${ship.name} (usually 25% or 50%). Disabled if guaranteed threshold is set.`}
                                        />
                                        <Input
                                            label="Guaranteed After (Pulls)"
                                            type="number"
                                            min="1"
                                            value={eventShipThresholds[ship.name] || 0}
                                            onChange={(e) =>
                                                updateEventShipThreshold(
                                                    ship.name,
                                                    parseInt(e.target.value) || 0
                                                )
                                            }
                                            disabled={hasRate}
                                            helpLabel={`Number of specialist pulls needed to guarantee ${ship.name} (usually ${ship.rarity === 'legendary' ? '100-150' : '40'} pulls). Disabled if rate change is set.`}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );

    const bestName = 'best' in summary ? BEACON_NAME[summary.best] : null;
    const best = 'best' in summary ? beacons.find((b) => b.beaconType === summary.best) : undefined;
    const targetLabel =
        selectedShips.length === 1 ? selectedShips[0].name : `${selectedShips.length} target ships`;

    let crownValue: React.ReactNode;
    let crownSize = BIG;
    let caption: React.ReactNode;
    let sub: React.ReactNode = undefined;
    switch (summary.kind) {
        case 'noTargets':
            crownValue = 'Pick a ship';
            crownSize = MESSAGE;
            caption = 'Add a target to see your odds';
            break;
        case 'cannotDrop':
            crownValue = 'No beacon can drop this';
            crownSize = MESSAGE;
            caption = `Chance to get ${targetLabel}`;
            sub = 'None of the four beacon types has these ships in its pool.';
            break;
        case 'combined':
            crownValue = <CountUpValue key={summary.kind} value={summary.chance * 100} percent />;
            caption =
                selectedShips.length > 1
                    ? `Chance to get any of ${targetLabel}`
                    : `Chance to get ${targetLabel}`;
            sub = `spending all ${summary.totalOwned.toLocaleString('en')} beacons you own`;
            break;
        case 'bestSingle':
            crownValue = <CountUpValue key={summary.kind} value={summary.chance * 100} percent />;
            caption = `Chance to get all ${targetLabel}`;
            sub = `from your ${BEACON_NAME[summary.beaconType]} beacons, the best single beacon`;
            break;
        case 'ownedCannotDrop':
            crownValue = formatChance(0);
            caption = `Chance to get all ${targetLabel}`;
            sub = 'None of your beacons can drop all of these ships.';
            break;
        case 'pulls90':
            crownValue = <CountUpValue key={summary.kind} value={summary.pulls} />;
            caption = `${BEACON_NAME[summary.best]} pulls for 90%`;
            sub = 'Enter the beacons you own to see your chance.';
            break;
    }

    const figures =
        best && bestName
            ? [
                  {
                      label: 'Best beacon',
                      value: (
                          <span style={{ color: BEACON_COLOR[best.beaconType] }}>{bestName}</span>
                      ),
                  },
                  {
                      label: anyTargetOdds ? 'Any target, 1 in' : '1 in',
                      value: `${oneInCount(best.probability)} pulls`,
                  },
                  {
                      label: '90% sure after',
                      value: `${formatPulls(best.pullsFor90Percent)} ${bestName}`,
                  },
              ]
            : [];

    const nonRecruitable = getNonRecruitableShips();

    return (
        <>
            <Seo {...SEO_CONFIG.recruitment} />
            <PageLayout
                title="Ship Recruitment Calculator"
                description="Calculate the probability of recruiting specific ships from different beacon types."
            >
                <CalculatorLayout aside={sidebar} asideClassName="space-y-6">
                    {isEventSettingsOpen && eventSettings}

                    <ResultCrown
                        testId="recruit-crown-value"
                        title="Recruitment result"
                        value={crownValue}
                        valueClassName={crownSize}
                        caption={caption}
                        sub={sub}
                        figures={figures}
                    />

                    {summary.kind === 'noTargets' && (
                        <div className="card text-center text-theme-text-secondary">
                            Search for a ship, or browse them by rarity, to see how many pulls it
                            takes and what your beacons give you.
                        </div>
                    )}

                    {chart && (
                        <section aria-labelledby="recruit-odds-title" className="space-y-3">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h2 id="recruit-odds-title" className={SECTION_HEADING}>
                                    Odds by beacon
                                </h2>
                                <span className="text-xs text-theme-text-secondary">
                                    pulls on a log scale · ringed dot = what you own
                                </span>
                            </div>
                            <div className="card">
                                <BeaconOddsChart
                                    pulls={chart.pulls}
                                    curves={chart.curves}
                                    markers={ownedMarkers}
                                />
                            </div>
                        </section>
                    )}

                    {beacons.length > 0 && (
                        <section aria-labelledby="recruit-beacons-title" className="space-y-3">
                            <h2 id="recruit-beacons-title" className={SECTION_HEADING}>
                                Beacons
                            </h2>
                            <div>
                                {droppable.map((b) => (
                                    <BeaconRow
                                        key={b.beaconType}
                                        beacon={b}
                                        anyTargetOdds={anyTargetOdds}
                                        pityAt={b.beaconType === 'specialist' ? pityAt : null}
                                        factionLabel={
                                            b.beaconType === 'specialist' && factionEvent
                                                ? `${FACTIONS[factionEvent.faction]?.name} ×${factionEvent.multiplier ?? 20}`
                                                : null
                                        }
                                    />
                                ))}
                                {cannotDrop.map((b) => (
                                    <div
                                        key={b.beaconType}
                                        className="-mt-px flex items-center gap-3 border border-dark-border bg-dark-lighter/40 px-4 py-2 opacity-50"
                                    >
                                        <div className="h-7 w-6 flex-none" aria-hidden>
                                            <HexTile rimClassName={BEACON_BG[b.beaconType]} />
                                        </div>
                                        <span className="text-sm">
                                            {BEACON_NAME[b.beaconType]} can&apos;t drop{' '}
                                            {selectedShips.length === 1
                                                ? 'this ship'
                                                : 'these ships'}
                                        </span>
                                    </div>
                                ))}
                            </div>
                            <p className="text-xs text-theme-text-secondary">
                                Rows sort by fewest pulls for 90%. Within a rarity, every
                                non-antimatter ship has 10x the pull weight of an antimatter ship.
                                Not available from beacons: {nonRecruitable.join(', ')}.
                            </p>
                        </section>
                    )}
                </CalculatorLayout>
            </PageLayout>

            <Modal
                isOpen={isBrowseOpen}
                onClose={() => setIsBrowseOpen(false)}
                title="Browse ships by rarity"
                subtitle="Click a ship to add or remove it as a target."
            >
                <ShipSelectionGrid
                    ships={recruitableShips}
                    selectedShipNames={selectedShipNames}
                    onToggleSelection={toggleShipSelection}
                    shipsByRarity={shipsByRarity}
                    searchLabel="Search Ships"
                    searchPlaceholder="Type to search ships..."
                />
            </Modal>
        </>
    );
};

interface BeaconRowProps {
    beacon: BeaconOdds;
    /** The "1 in N" figure is the chance of any one target, not of all of them. */
    anyTargetOdds: boolean;
    pityAt: number | null;
    factionLabel: string | null;
}

/** A number that eases toward its value. It is mounted per unit (keyed by the crown's kind) so it
 *  never counts between a pull count and a percentage. */
const CountUpValue: React.FC<{ value: number; percent?: boolean }> = ({ value, percent }) => {
    const shown = useCountUp(value);
    return <>{percent ? formatChance(shown / 100) : Math.round(shown).toLocaleString('en')}</>;
};

const BeaconRow: React.FC<BeaconRowProps> = ({ beacon, anyTargetOdds, pityAt, factionLabel }) => {
    const { beaconType, owned, ownedChance } = beacon;
    return (
        <div className="-mt-px grid items-center gap-x-4 gap-y-2 border border-dark-border bg-dark-lighter/70 px-4 py-3 md:grid-cols-[12rem_1fr_6rem_6rem]">
            <div className="flex items-center gap-3">
                <div className="h-8 w-7 flex-none" aria-hidden>
                    <HexTile rimClassName={BEACON_BG[beaconType]} />
                </div>
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                        {BEACON_NAME[beaconType]}
                        {pityAt !== null && (
                            <span className="border border-primary/70 bg-primary/20 px-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                                Pity at {pityAt.toLocaleString('en')}
                            </span>
                        )}
                        {factionLabel && (
                            <span className="border border-primary/70 bg-primary/20 px-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                                {factionLabel}
                            </span>
                        )}
                    </div>
                    <div className="text-[11px] text-theme-text-secondary">
                        {getBeaconDescription(beaconType)}
                    </div>
                </div>
            </div>
            <div>
                <div
                    className="relative h-2.5 bg-dark-border/40"
                    role="progressbar"
                    aria-label={`${BEACON_NAME[beaconType]} chance with the beacons you own`}
                    aria-valuenow={Math.round(ownedChance * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                >
                    <div
                        className={`absolute inset-y-0 left-0 transition-[width] duration-500 motion-reduce:transition-none ${BEACON_BG[beaconType]}`}
                        style={{ width: `${Math.min(100, ownedChance * 100)}%` }}
                    />
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-theme-text-secondary">
                    <span>
                        {owned > 0 ? (
                            <>
                                Your {owned.toLocaleString('en')}:{' '}
                                <b className="font-numeric tabular-nums text-theme-text">
                                    {formatChance(ownedChance)}
                                </b>
                            </>
                        ) : (
                            'None owned'
                        )}
                    </span>
                    <span className="font-numeric tabular-nums">
                        {anyTargetOdds ? 'any target: ' : ''}
                        {oneIn(beacon.probability)}
                    </span>
                </div>
            </div>
            <PullCount value={beacon.pullsFor90Percent} label="for 90%" />
            <PullCount value={beacon.pullsFor99Percent} label="for 99%" />
        </div>
    );
};

const PullCount: React.FC<{ value: number; label: string }> = ({ value, label }) => (
    <div className="md:text-right">
        <b className="block font-numeric text-[15px] font-semibold tabular-nums">
            {formatPulls(value)}
        </b>
        <span className="text-[11px] uppercase tracking-[0.12em] text-theme-text-secondary">
            {label}
        </span>
    </div>
);

export default RecruitmentCalculatorPage;
