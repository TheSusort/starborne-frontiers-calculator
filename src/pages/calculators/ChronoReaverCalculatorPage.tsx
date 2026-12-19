import React, { useState, useMemo, useEffect, useRef, useId } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ship } from '../../types/ship';
import { CalculatorLayout, CloseIcon, PageLayout, SegmentedControl } from '../../components/ui';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { ResultCrown } from '../../components/ui/ResultCrown';
import { HexTile } from '../../components/ui/HexTile';
import { Image } from '../../components/ui/Image';
import { Tooltip } from '../../components/ui/layout/Tooltip';
import { CollapsibleForm } from '../../components/ui/layout/CollapsibleForm';
import { ChevronDownIcon } from '../../components/ui/icons/ChevronIcons';
import { ShipSelector } from '../../components/ship/ShipSelector';
import { ShipSkillList } from '../../components/ship/ShipSkillList';
import { useShips } from '../../contexts/ShipsContext';
import { useCountUp } from '../../hooks/useCountUp';
import { parseSkillDamage } from '../../utils/skillTextParser';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';
import {
    compareChronoResults,
    simulateChronoReaver,
    type CRRarity,
    type CRRoundData,
    type CRSimulationResult,
} from '../../utils/calculators/chronoReaver';

type AutoField = 'activeSkillPercent' | 'chargedSkillPercent';

interface ShipConfig {
    id: string;
    name: string;
    shipId?: string;
    chargesRequired: number;
    crRarity: CRRarity;
    activeSkillPercent: number;
    chargedSkillPercent: number;
    autoFilledFields?: Set<AutoField>;
}

const DEFAULT_ROUNDS = 20;
const MAX_ROUNDS = 200;

const DEFAULT_CONFIG: Omit<ShipConfig, 'id' | 'name' | 'shipId' | 'autoFilledFields'> = {
    chargesRequired: 4,
    crRarity: 'legendary',
    activeSkillPercent: 150,
    chargedSkillPercent: 350,
};

const CR_RARITY_OPTIONS = [
    { value: 'none', label: 'None' },
    { value: 'epic', label: 'Epic' },
    { value: 'legendary', label: 'Legendary' },
] as const;

const RARITY_LABEL: Record<CRRarity, string> = {
    none: 'No Chrono',
    epic: 'Epic',
    legendary: 'Legendary',
};

const BIG = 'text-[clamp(4rem,10vw,6rem)]';
const MESSAGE = 'text-[clamp(1.5rem,3.5vw,2.25rem)] !leading-tight';

const fmtFrequency = (n: number) => n.toFixed(1);
const fmtPercent = (n: number) => `${Math.round(n)}%`;

/** Signed percentage for a damage gain; "—" when the value is not a finite number. */
const formatGain = (n: number) => {
    if (!Number.isFinite(n)) return '—';
    const text = Math.abs(n).toFixed(1);
    if (Number(text) === 0) return `${text}%`;
    return `${n > 0 ? '+' : '−'}${text}%`;
};

const gainSign = (n: number) => (Number.isFinite(n) ? Math.sign(Number(n.toFixed(1))) : 0);

const summaryLine = (c: ShipConfig) =>
    `${c.chargesRequired} charges · ${c.crRarity === 'none' ? 'No Chrono' : RARITY_LABEL[c.crRarity]} · ${c.activeSkillPercent} / ${c.chargedSkillPercent}%`;

function buildSkillAutoFill(ship: Ship) {
    const activeParsed = parseSkillDamage(ship.activeSkillText ?? '');
    const chargedParsed = parseSkillDamage(ship.chargeSkillText ?? '');
    const autoFilledFields = new Set<AutoField>();
    if (activeParsed > 0) autoFilledFields.add('activeSkillPercent');
    if (chargedParsed > 0) autoFilledFields.add('chargedSkillPercent');
    return { activeParsed, chargedParsed, autoFilledFields };
}

interface Analysis {
    config: ShipConfig;
    result: CRSimulationResult;
    /** The same ship without Chrono: the "charged without Chrono" ghost row and the baseline. */
    baseline: CRSimulationResult;
}

const ChronoReaverCalculatorPage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { getShipById } = useShips();
    const shipInitialized = useRef(false);

    const getInitialConfig = (): { configs: ShipConfig[]; nextId: number } => {
        const shipId = searchParams.get('shipId');
        if (shipId) {
            const ship = getShipById(shipId);
            if (ship) {
                const { activeParsed, chargedParsed, autoFilledFields } = buildSkillAutoFill(ship);
                return {
                    configs: [
                        {
                            id: '1',
                            name: ship.name,
                            shipId: ship.id,
                            chargesRequired:
                                ship.chargeSkillCharge ?? DEFAULT_CONFIG.chargesRequired,
                            crRarity: DEFAULT_CONFIG.crRarity,
                            activeSkillPercent:
                                activeParsed > 0 ? activeParsed : DEFAULT_CONFIG.activeSkillPercent,
                            chargedSkillPercent:
                                chargedParsed > 0
                                    ? chargedParsed
                                    : DEFAULT_CONFIG.chargedSkillPercent,
                            autoFilledFields,
                        },
                    ],
                    nextId: 2,
                };
            }
        }
        return {
            configs: [{ id: '1', name: 'Ship 1', ...DEFAULT_CONFIG }],
            nextId: 2,
        };
    };

    const [initialState] = useState(getInitialConfig);
    const [configs, setConfigs] = useState<ShipConfig[]>(initialState.configs);
    const [nextId, setNextId] = useState(initialState.nextId);
    const [rounds, setRounds] = useState(DEFAULT_ROUNDS);
    const [selectedId, setSelectedId] = useState(initialState.configs[0].id);
    const [skillRefOpenIds, setSkillRefOpenIds] = useState<Set<string>>(new Set());

    useEffect(() => {
        if (shipInitialized.current) return;
        shipInitialized.current = true;
        if (searchParams.has('shipId')) {
            searchParams.delete('shipId');
            setSearchParams(searchParams, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    const ranked = useMemo<Analysis[]>(() => {
        const analyses = configs.map((config) => {
            const input = {
                chargesRequired: config.chargesRequired,
                crRarity: config.crRarity,
                activeSkillPercent: config.activeSkillPercent,
                chargedSkillPercent: config.chargedSkillPercent,
                rounds,
            };
            return {
                config,
                result: simulateChronoReaver(input),
                baseline: simulateChronoReaver({ ...input, crRarity: 'none' }),
            };
        });
        return analyses.sort((a, b) => compareChronoResults(a.result, b.result));
    }, [configs, rounds]);

    const addConfig = () => {
        const id = nextId.toString();
        setConfigs([...configs, { id, name: `Ship ${nextId}`, ...DEFAULT_CONFIG }]);
        setNextId(nextId + 1);
        setSelectedId(id);
    };

    const removeConfig = (id: string) => {
        const remaining = configs.filter((c) => c.id !== id);
        setConfigs(remaining);
        if (selectedId === id) setSelectedId(remaining[0].id);
    };

    const updateConfig = (
        id: string,
        field: keyof Omit<ShipConfig, 'id' | 'shipId' | 'autoFilledFields'>,
        value: string | number
    ) => {
        setConfigs(
            configs.map((c) => {
                if (c.id !== id) return c;
                const updated = { ...c, [field]: value };
                if (field === 'activeSkillPercent' || field === 'chargedSkillPercent') {
                    const next = new Set(c.autoFilledFields);
                    next.delete(field);
                    updated.autoFilledFields = next;
                }
                return updated;
            })
        );
    };

    const selectShipForConfig = (id: string, ship: Ship) => {
        const { activeParsed, chargedParsed, autoFilledFields } = buildSkillAutoFill(ship);
        setConfigs(
            configs.map((c) => {
                if (c.id !== id) return c;
                return {
                    ...c,
                    shipId: ship.id,
                    name: ship.name,
                    chargesRequired: ship.chargeSkillCharge ?? c.chargesRequired,
                    activeSkillPercent: activeParsed > 0 ? activeParsed : c.activeSkillPercent,
                    chargedSkillPercent: chargedParsed > 0 ? chargedParsed : c.chargedSkillPercent,
                    autoFilledFields,
                };
            })
        );
    };

    const toggleSkillRef = (id: string) => {
        setSkillRefOpenIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const sidebar = (
        <>
            <div className="space-y-2">
                <h3 className="text-xs uppercase tracking-[0.16em] text-theme-text-secondary">
                    Fight
                </h3>
                <Input
                    label="Rounds"
                    type="number"
                    min="1"
                    max={MAX_ROUNDS}
                    value={rounds}
                    className="font-numeric tabular-nums"
                    onChange={(e) =>
                        setRounds(Math.min(MAX_ROUNDS, Math.max(1, parseInt(e.target.value) || 1)))
                    }
                />
                <p className="text-xs text-theme-text-secondary">
                    Shared by every ship so they compare like for like.
                </p>
            </div>

            <div className="space-y-2">
                <div className="flex items-center justify-between">
                    <h3 className="text-xs uppercase tracking-[0.16em] text-theme-text-secondary">
                        Ships
                    </h3>
                    <Button variant="link" onClick={addConfig}>
                        + Add ship
                    </Button>
                </div>
                {configs.map((config) => {
                    const open = config.id === selectedId;
                    const selectedShip = config.shipId ? getShipById(config.shipId) : undefined;
                    const skillRefOpen = skillRefOpenIds.has(config.id);
                    return (
                        <div
                            key={config.id}
                            className={`border ${open ? 'border-primary/60' : 'border-dark-border'}`}
                        >
                            <div className="flex items-center gap-2 px-2 py-2">
                                <button
                                    type="button"
                                    aria-expanded={open}
                                    onClick={() => setSelectedId(config.id)}
                                    className="min-w-0 flex-1 text-left"
                                >
                                    <span className="block truncate text-sm text-theme-text">
                                        {config.name}
                                    </span>
                                    <span className="block text-[11px] text-theme-text-secondary font-numeric tabular-nums">
                                        {summaryLine(config)}
                                    </span>
                                </button>
                                {configs.length > 1 && (
                                    <Button
                                        variant="link"
                                        onClick={() => removeConfig(config.id)}
                                        aria-label={`Remove ${config.name}`}
                                    >
                                        <CloseIcon />
                                    </Button>
                                )}
                            </div>
                            {open && (
                                <div className="space-y-3 border-t border-dark-border px-2 pb-3 pt-3">
                                    <ShipSelector
                                        selected={selectedShip ?? null}
                                        onSelect={(ship) => selectShipForConfig(config.id, ship)}
                                        variant="compact"
                                    />
                                    <Input
                                        label="Name"
                                        value={config.name}
                                        onChange={(e) =>
                                            updateConfig(config.id, 'name', e.target.value)
                                        }
                                    />
                                    <SegmentedControl
                                        label="Chrono Reaver"
                                        size="sm"
                                        value={config.crRarity}
                                        options={CR_RARITY_OPTIONS}
                                        onChange={(v) => updateConfig(config.id, 'crRarity', v)}
                                    />
                                    <div className="grid grid-cols-2 gap-3">
                                        <Input
                                            label="Active %"
                                            type="number"
                                            value={config.activeSkillPercent}
                                            hint={
                                                config.autoFilledFields?.has('activeSkillPercent')
                                                    ? 'from skill'
                                                    : undefined
                                            }
                                            className="font-numeric tabular-nums"
                                            onChange={(e) =>
                                                updateConfig(
                                                    config.id,
                                                    'activeSkillPercent',
                                                    parseInt(e.target.value) || 0
                                                )
                                            }
                                        />
                                        <Input
                                            label="Charged %"
                                            type="number"
                                            value={config.chargedSkillPercent}
                                            hint={
                                                config.autoFilledFields?.has('chargedSkillPercent')
                                                    ? 'from skill'
                                                    : undefined
                                            }
                                            className="font-numeric tabular-nums"
                                            onChange={(e) =>
                                                updateConfig(
                                                    config.id,
                                                    'chargedSkillPercent',
                                                    parseInt(e.target.value) || 0
                                                )
                                            }
                                        />
                                    </div>
                                    <Input
                                        label="Charges required"
                                        type="number"
                                        value={config.chargesRequired}
                                        className="font-numeric tabular-nums"
                                        onChange={(e) =>
                                            updateConfig(
                                                config.id,
                                                'chargesRequired',
                                                Math.min(
                                                    20,
                                                    Math.max(1, parseInt(e.target.value) || 1)
                                                )
                                            )
                                        }
                                    />
                                    {selectedShip && (
                                        <>
                                            <Button
                                                variant="link"
                                                onClick={() => toggleSkillRef(config.id)}
                                                className="w-full flex justify-between items-center"
                                            >
                                                <span className="flex items-center gap-2">
                                                    <ChevronDownIcon
                                                        className={`text-sm text-theme-text-secondary h-8 w-8 p-2 transition-transform duration-300 ${skillRefOpen ? 'rotate-180' : ''}`}
                                                    />
                                                    Skill text
                                                </span>
                                            </Button>
                                            <CollapsibleForm isVisible={skillRefOpen}>
                                                <div className="pt-2">
                                                    <ShipSkillList ship={selectedShip} />
                                                </div>
                                            </CollapsibleForm>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            <p className="border-t border-dark-border pt-3 text-xs leading-relaxed text-theme-text-secondary">
                Chrono Reaver adds a charge to the charged skill: every 2nd round at Legendary,
                every 3rd at Epic. A proc on a full meter is lost.
            </p>
        </>
    );

    const best = ranked[0];

    return (
        <>
            <Seo {...SEO_CONFIG.chronoReaver} />
            <PageLayout
                title="Chrono Reaver Calculator"
                description="Simulate Chrono Reaver charge mechanics to compare efficiency across ships and rarities"
            >
                <CalculatorLayout aside={sidebar} asideClassName="space-y-5">
                    <Crown best={best} rounds={rounds} shipCount={ranked.length} />
                    <section aria-labelledby="chrono-lanes-title" className="space-y-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h2
                                id="chrono-lanes-title"
                                className="font-secondary text-sm uppercase tracking-[0.18em] text-theme-text"
                            >
                                The fight, round by round
                            </h2>
                            <Legend />
                        </div>
                        {ranked.map((analysis, index) => (
                            <Lane
                                key={analysis.config.id}
                                analysis={analysis}
                                rank={index + 1}
                                isBest={index === 0 && ranked.length > 1}
                                imageKey={
                                    analysis.config.shipId
                                        ? getShipById(analysis.config.shipId)?.imageKey
                                        : undefined
                                }
                            />
                        ))}
                    </section>
                </CalculatorLayout>
            </PageLayout>
        </>
    );
};

const Crown: React.FC<{ best: Analysis; rounds: number; shipCount: number }> = ({
    best,
    rounds,
    shipCount,
}) => {
    const { config, result, baseline } = best;
    const { chargedFrequency, avgDamagePerRound, dpsIncreasePercent, wastedProcs, totalProcs } =
        result.summary;
    const never = chargedFrequency === 0;
    const shown = useCountUp(chargedFrequency);
    const hasChrono = config.crRarity !== 'none';
    const baselineFrequency = baseline.summary.chargedFrequency;

    const figures = [
        ...(hasChrono
            ? [
                  {
                      label: 'Damage gain',
                      value: formatGain(dpsIncreasePercent),
                      tone:
                          gainSign(dpsIncreasePercent) > 0
                              ? ('good' as const)
                              : gainSign(dpsIncreasePercent) < 0
                                ? ('bad' as const)
                                : ('default' as const),
                  },
              ]
            : []),
        { label: 'Avg damage / round', value: fmtPercent(avgDamagePerRound) },
        ...(hasChrono
            ? [
                  {
                      label: 'Procs wasted',
                      value: `${wastedProcs} of ${totalProcs}`,
                      tone: wastedProcs > 0 ? ('bad' as const) : ('default' as const),
                  },
              ]
            : []),
    ];

    const sub =
        !never && hasChrono && baselineFrequency > 0 ? (
            <span data-testid="chrono-crown-sub">
                {chargedFrequency < baselineFrequency ? (
                    <>
                        down from{' '}
                        <span className="font-numeric tabular-nums">
                            {fmtFrequency(baselineFrequency)}
                        </span>{' '}
                        without Chrono
                    </>
                ) : (
                    'same as without Chrono'
                )}
                {shipCount > 1 ? ` · best of ${shipCount} ships` : ''}
            </span>
        ) : shipCount > 1 ? (
            <span data-testid="chrono-crown-sub-ships">best of {shipCount} ships</span>
        ) : undefined;

    return (
        <ResultCrown
            testId="chrono-crown-value"
            value={
                never ? (
                    `Never charges in ${rounds} rounds`
                ) : (
                    <>
                        {fmtFrequency(shown)}
                        <span className="ml-2 text-[clamp(1.25rem,3vw,2rem)] font-medium text-theme-text-secondary">
                            rounds
                        </span>
                    </>
                )
            }
            valueClassName={never ? MESSAGE : BIG}
            caption={
                <>
                    {never ? 'Charged skill' : 'Per charged skill'} · {config.name}
                </>
            }
            sub={sub}
            figures={figures}
            title="Best ship"
            figuresTestId="chrono-crown-figures"
        />
    );
};

const Legend: React.FC = () => (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-theme-text-secondary">
        <li className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3 bg-primary [clip-path:polygon(50%_0,100%_25%,100%_75%,50%_100%,0_75%,0_25%)]" />
            Charged skill
        </li>
        <li className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-3.5 bg-theme-text-secondary" />
            Charge
        </li>
        <li className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-3.5 bg-purple-500" />
            Charge from Chrono
        </li>
        <li className="text-red-300">× Wasted proc</li>
        <li className="flex items-center gap-1.5">
            <span className="inline-block h-1.5 w-3.5 border border-primary/60" />
            Charged, no Chrono
        </li>
    </ul>
);

const Lane: React.FC<{
    analysis: Analysis;
    rank: number;
    isBest: boolean;
    imageKey?: string;
}> = ({ analysis, rank, isBest, imageKey }) => {
    const { config, result, baseline } = analysis;
    const { chargedFrequency, avgDamagePerRound, dpsIncreasePercent, wastedProcs, totalProcs } =
        result.summary;
    const hasChrono = config.crRarity !== 'none';
    const stat = (label: string, value: React.ReactNode, className = 'text-theme-text') => (
        <div className="flex items-baseline gap-1.5">
            <dt className="text-[11px] uppercase tracking-[0.1em] text-theme-text-secondary">
                {label}
            </dt>
            <dd className={`font-numeric text-sm font-semibold tabular-nums ${className}`}>
                {value}
            </dd>
        </div>
    );

    return (
        <article
            data-testid="chrono-lane"
            data-ship={config.name}
            data-best={isBest}
            className={`border bg-dark-lighter/60 ${
                isBest
                    ? 'border-primary/55 shadow-[0_6px_24px_-10px_rgb(var(--color-primary)/0.45)]'
                    : 'border-dark-border'
            }`}
        >
            <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-dark-border/60 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                    <span
                        className={`border px-1.5 py-0.5 font-secondary text-[11px] tracking-[0.14em] ${
                            isBest
                                ? 'border-primary bg-primary text-dark'
                                : 'border-dark-border text-theme-text-secondary'
                        }`}
                    >
                        #{rank}
                    </span>
                    <div className="h-6 w-[22px] shrink-0">
                        <HexTile>
                            {imageKey && (
                                <Image
                                    src={imageKey}
                                    width={48}
                                    className="h-full w-full"
                                    imageClassName="h-full w-full object-cover object-top"
                                />
                            )}
                        </HexTile>
                    </div>
                    <h3 className="text-sm text-theme-text">{config.name}</h3>
                </div>
                <dl className="flex flex-wrap gap-x-5 gap-y-1">
                    {hasChrono &&
                        stat(
                            'Gain',
                            formatGain(dpsIncreasePercent),
                            gainSign(dpsIncreasePercent) > 0
                                ? 'text-rarity-uncommon'
                                : gainSign(dpsIncreasePercent) < 0
                                  ? 'text-red-300'
                                  : 'text-theme-text'
                        )}
                    {stat('Avg', fmtPercent(avgDamagePerRound))}
                    {stat(
                        'Charged every',
                        chargedFrequency > 0 ? fmtFrequency(chargedFrequency) : 'never'
                    )}
                    {hasChrono &&
                        stat(
                            'Wasted',
                            `${wastedProcs}/${totalProcs}`,
                            wastedProcs > 0 ? 'text-red-300' : 'text-theme-text'
                        )}
                </dl>
            </header>
            <div className="overflow-x-auto px-3.5 pb-2 pt-2.5">
                <div
                    className="grid gap-1"
                    style={{
                        gridTemplateColumns: `repeat(${result.rounds.length}, minmax(2rem, 1fr))`,
                    }}
                >
                    {result.rounds.map((round) => (
                        <RoundColumn
                            key={round.round}
                            round={round}
                            chargesRequired={config.chargesRequired}
                        />
                    ))}
                </div>
                {hasChrono && (
                    <div
                        data-testid="chrono-ghost"
                        className="mt-1.5 border-t border-dashed border-dark-border pt-1.5"
                    >
                        <div
                            className="grid gap-1"
                            style={{
                                gridTemplateColumns: `repeat(${baseline.rounds.length}, minmax(2rem, 1fr))`,
                            }}
                        >
                            {baseline.rounds.map((round) => (
                                <span
                                    key={round.round}
                                    className={`mx-auto block h-1.5 w-[22px] ${
                                        round.action === 'charged' ? 'border border-primary/60' : ''
                                    }`}
                                    {...(round.action === 'charged'
                                        ? { 'data-ghost-charged': true }
                                        : {})}
                                />
                            ))}
                        </div>
                        <div className="mt-0.5 text-[11px] text-theme-text-secondary">
                            without Chrono
                        </div>
                    </div>
                )}
            </div>
        </article>
    );
};

const RoundColumn: React.FC<{ round: CRRoundData; chargesRequired: number }> = ({
    round,
    chargesRequired,
}) => {
    const [target, setTarget] = useState<HTMLElement | null>(null);
    const [shown, setShown] = useState(false);
    const tooltipId = `${useId()}-round-${round.round}`;
    const charged = round.action === 'charged';
    const gained = round.crProc && !round.wastedProc;

    return (
        <div
            ref={setTarget}
            tabIndex={0}
            data-testid={`chrono-round-${round.round}`}
            aria-label={`Round ${round.round}: ${round.action} skill, ${round.damage}%`}
            aria-describedby={shown ? tooltipId : undefined}
            className="flex flex-col items-center gap-1 outline-none focus-visible:ring-1 focus-visible:ring-primary"
            onMouseEnter={() => setShown(true)}
            onMouseLeave={() => setShown(false)}
            onFocus={() => setShown(true)}
            onBlur={() => setShown(false)}
        >
            <span className="font-numeric text-[11px] tabular-nums text-theme-text-secondary">
                {round.round}
            </span>
            <div
                data-action={round.action}
                className={`h-[25px] w-[22px] ${charged ? 'drop-shadow-[0_0_6px_rgb(var(--color-primary))]' : ''}`}
            >
                <HexTile
                    rimClassName={charged ? 'bg-primary' : 'bg-dark-border'}
                    faceClassName={charged ? 'bg-primary' : 'bg-dark-lighter'}
                />
            </div>
            <div className="flex flex-col-reverse gap-0.5">
                {Array.from({ length: chargesRequired }, (_, i) => {
                    const filled = i < round.endCharges;
                    const fromChrono = gained && filled && i === round.endCharges - 1;
                    return (
                        <span
                            key={i}
                            className={`block h-1 w-3.5 ${
                                fromChrono
                                    ? 'bg-purple-500'
                                    : filled
                                      ? 'bg-theme-text-secondary'
                                      : 'bg-dark-border/60'
                            }`}
                        />
                    );
                })}
            </div>
            <span
                className={`h-3.5 font-numeric text-[11px] font-bold leading-[14px] ${
                    round.wastedProc ? 'text-red-300' : 'text-purple-400'
                }`}
                {...(round.crProc ? { 'data-proc': round.wastedProc ? 'wasted' : 'landed' } : {})}
            >
                {round.crProc ? (round.wastedProc ? '×' : '+1') : ''}
            </span>
            <Tooltip
                isVisible={shown}
                targetElement={target}
                className="bg-dark border border-dark-border px-2.5 py-2 text-xs shadow-lg whitespace-nowrap"
            >
                <div
                    id={tooltipId}
                    role="tooltip"
                    className="font-numeric tabular-nums space-y-0.5"
                >
                    <div className="font-semibold text-theme-text">
                        Round {round.round} · {charged ? 'Charged skill' : 'Active skill'}
                    </div>
                    <div className="text-theme-text-secondary">
                        Charges {round.startCharges} → {round.endCharges}
                        {round.crProc
                            ? round.wastedProc
                                ? ' (Chrono wasted)'
                                : ' (Chrono +1)'
                            : ''}
                    </div>
                    <div className="text-theme-text-secondary">Damage {round.damage}%</div>
                    <div className="text-theme-text-secondary">Total {round.totalDamage}%</div>
                </div>
            </Tooltip>
        </div>
    );
};

export default ChronoReaverCalculatorPage;
