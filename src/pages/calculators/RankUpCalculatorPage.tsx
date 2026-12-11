import React, { useMemo } from 'react';
import { PageLayout } from '../../components/ui';
import { Input } from '../../components/ui/Input';
import { StatCard } from '../../components/ui/StatCard';
import { DataTable, Column } from '../../components/ui/tables/DataTable';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';
import { useShips } from '../../contexts/ShipsContext';
import { usePersistedPreference } from '../../hooks/usePersistedPreference';
import {
    calculateRankUps,
    FODDER_RANKS,
    fleetPool,
    MAX_LEVEL,
    MAX_RANK,
    RankStep,
} from '../../utils/rankUpCalculator';
import { DEFAULT_SETTINGS, isRankUpSettings, RankUpSettings } from './rankUpSettings';

const fmt = (n: number) => Math.round(n).toLocaleString();
const nonNegative = (raw: string) => {
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) && n > 0 ? n : 0;
};

const stepLabel = (rank: number) =>
    rank === MAX_RANK ? `Level 50 → ${MAX_LEVEL}` : `Rank ${rank} → ${rank + 1}`;

const STEP_COLUMNS: Column<RankStep>[] = [
    { key: 'step', label: 'Step', render: (s) => stepLabel(s.rank) },
    { key: 'count', label: 'Ships', align: 'right', render: (s) => fmt(s.count) },
    {
        key: 'existing',
        label: 'Already at rank',
        align: 'right',
        render: (s) => fmt(s.existingBases),
    },
    {
        key: 'made',
        label: 'Made from lower rank',
        align: 'right',
        render: (s) => fmt(s.count - s.existingBases),
    },
    {
        key: 'mainframes',
        label: 'Mainframes used',
        align: 'right',
        render: (s) => (s.rank === MAX_RANK ? '—' : fmt(s.mainframesUsed)),
    },
    {
        key: 'fodder',
        label: 'Ships as fodder',
        align: 'right',
        render: (s) => (s.rank === MAX_RANK ? '—' : fmt(s.shipsAsFodder)),
    },
    { key: 'bits', label: 'XP bits', align: 'right', render: (s) => fmt(s.bits) },
];

interface RankRow {
    rank: number;
    count: number;
}

const RANK_COLUMNS: Column<RankRow>[] = [
    { key: 'rank', label: 'Rank', render: (r) => `Rank ${r.rank}` },
    { key: 'count', label: 'Ships', align: 'right', render: (r) => fmt(r.count) },
];

const RankUpCalculatorPage: React.FC = () => {
    const { ships, loading } = useShips();
    const [settings, setSettings] = usePersistedPreference<RankUpSettings>(
        'rankUp:settings',
        DEFAULT_SETTINGS,
        isRankUpSettings
    );

    const pool = useMemo(() => fleetPool(ships), [ships]);
    const result = useMemo(
        () => calculateRankUps(pool, settings.bits, settings.mainframes),
        [pool, settings]
    );

    const rankRows = useMemo<RankRow[]>(
        () =>
            [1, 2, 3, 4, 5, 6].map((rank) => ({
                rank,
                count: pool.filter(
                    (s) => s.rank === rank && !(rank === MAX_RANK && s.level >= MAX_LEVEL)
                ).length,
            })),
        [pool]
    );

    const steps = result.plan.steps.filter((s) => s.count > 0);
    const { bitsShort, shipsShort } = result.next;

    return (
        <>
            <Seo {...SEO_CONFIG.rankUp} />
            <PageLayout
                title="Rank-Up Calculator"
                description="How many of your common and uncommon ships can reach rank 6 and level 60."
            >
                <div className="space-y-4">
                    <section className="card grid grid-cols-2 md:grid-cols-3 gap-4">
                        <h2 className="col-span-2 md:col-span-3 text-lg text-theme-text">
                            Resources
                        </h2>
                        <Input
                            label="XP bits"
                            type="number"
                            min={0}
                            value={settings.bits}
                            onChange={(e) =>
                                setSettings({ ...settings, bits: nonNegative(e.target.value) })
                            }
                        />
                        {FODDER_RANKS.map((rank) => (
                            <Input
                                key={rank}
                                label={`Rank ${rank} mainframes`}
                                helpLabel={`Each one replaces a rank ${rank} fodder ship. It can never be the ship that ranks up.`}
                                type="number"
                                min={0}
                                value={settings.mainframes[rank]}
                                onChange={(e) =>
                                    setSettings({
                                        ...settings,
                                        mainframes: {
                                            ...settings.mainframes,
                                            [rank]: nonNegative(e.target.value),
                                        },
                                    })
                                }
                            />
                        ))}
                    </section>

                    {!loading && pool.length === 0 ? (
                        <section className="card">
                            <p className="text-theme-text">
                                No common or uncommon ships found. Import your game data to use this
                                calculator.
                            </p>
                        </section>
                    ) : (
                        <>
                            <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <StatCard
                                    title="Can reach rank 6 / 60"
                                    value={fmt(result.achievable)}
                                    color="green"
                                />
                                <StatCard
                                    title="XP bits used"
                                    value={fmt(result.plan.bitsNeeded)}
                                />
                                <StatCard
                                    title="XP bits left"
                                    value={fmt(settings.bits - result.plan.bitsNeeded)}
                                />
                                <StatCard
                                    title="Already rank 6 / 60"
                                    value={fmt(result.alreadyDone)}
                                />
                            </section>

                            <section className="card space-y-2">
                                <h2 className="text-lg text-theme-text">For one more ship</h2>
                                <p className="text-theme-text">
                                    {shipsShort > 0 && (
                                        <>
                                            You need {fmt(shipsShort)} more rank 1 ships (or the
                                            same value in higher-rank ships and mainframes).{' '}
                                        </>
                                    )}
                                    {bitsShort > 0 && <>You need {fmt(bitsShort)} more XP bits.</>}
                                </p>
                            </section>

                            {steps.length > 0 && (
                                <section className="card space-y-2">
                                    <h2 className="text-lg text-theme-text">Rank-up plan</h2>
                                    <DataTable
                                        data={steps}
                                        columns={STEP_COLUMNS}
                                        getRowKey={(s) => String(s.rank)}
                                    />
                                </section>
                            )}

                            <section className="card space-y-2">
                                <h2 className="text-lg text-theme-text">
                                    Your common and uncommon ships
                                </h2>
                                <DataTable
                                    data={rankRows}
                                    columns={RANK_COLUMNS}
                                    loading={loading}
                                    getRowKey={(r) => String(r.rank)}
                                />
                            </section>
                        </>
                    )}
                </div>
            </PageLayout>
        </>
    );
};

export default RankUpCalculatorPage;
