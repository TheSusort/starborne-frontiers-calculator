import React, { useMemo } from 'react';
import { PageLayout } from '../../components/ui';
import { Input } from '../../components/ui/Input';
import { HexTile } from '../../components/ui/HexTile';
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
} from '../../utils/rankUpCalculator';
import { AscentCrown } from '../../components/rankUp/AscentCrown';
import { TierRow } from '../../components/rankUp/TierRow';
import { FlowConnector } from '../../components/rankUp/FlowConnector';
import { TIER_STYLE, fmt, fmtCompact } from '../../components/rankUp/tierStyle';
import { DEFAULT_SETTINGS, isRankUpSettings, RankUpSettings } from './rankUpSettings';

const nonNegative = (raw: string) => {
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) && n > 0 ? n : 0;
};

const TOWER_RANKS = [6, 5, 4, 3, 2, 1];

const Legend: React.FC = () => (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-theme-text-secondary">
        <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 bg-theme-text-secondary" aria-hidden />
            Ships you own
        </span>
        <span className="inline-flex items-center gap-1.5">
            <span
                className="h-2 w-4 shadow-[inset_0_0_0_1px_rgb(var(--color-text-secondary))] [background-image:repeating-linear-gradient(135deg,rgb(var(--color-text-secondary))_0_3px,transparent_3px_6px)]"
                aria-hidden
            />
            Mainframes
        </span>
        <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 bg-theme-text-secondary/50" aria-hidden />
            Made one rank down
        </span>
    </div>
);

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

    const owned = useMemo(() => {
        const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
        for (const s of pool) {
            if (s.rank >= MAX_RANK && s.level >= MAX_LEVEL) continue;
            const r = Math.min(MAX_RANK, Math.max(1, Math.floor(s.rank)));
            counts[r] += 1;
        }
        return counts;
    }, [pool]);

    const stepFor = (rank: number) => result.plan.steps.find((s) => s.rank === rank);
    const { bitsShort, shipsShort } = result.next;
    const hasShips = loading || pool.length > 0;

    return (
        <>
            <Seo {...SEO_CONFIG.rankUp} />
            <PageLayout
                title="Rank-Up Calculator"
                description="How many of your common and uncommon ships can climb to rank 6 and level 60."
            >
                <div className="grid gap-6 lg:grid-cols-[19rem_1fr] lg:items-start">
                    <aside className="card space-y-5 lg:sticky lg:top-4">
                        <h2 className="font-secondary text-sm uppercase tracking-[0.18em] text-theme-text">
                            Resources
                        </h2>
                        <Input
                            label="XP bits"
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={settings.bits}
                            hint={settings.bits > 0 ? fmtCompact(settings.bits) : undefined}
                            className="font-[Orbitron] tabular-nums"
                            onChange={(e) =>
                                setSettings({ ...settings, bits: nonNegative(e.target.value) })
                            }
                        />
                        <div className="space-y-3">
                            <h3 className="text-xs uppercase tracking-[0.16em] text-theme-text-secondary">
                                Mainframes
                            </h3>
                            {FODDER_RANKS.map((rank) => (
                                <div key={rank} className="flex items-end gap-3">
                                    <div className="mb-1 h-9 w-8 shrink-0">
                                        <HexTile
                                            rimClassName={TIER_STYLE[rank].rim}
                                            faceClassName="bg-dark"
                                        >
                                            <span
                                                className={`flex h-full w-full items-center justify-center font-[Orbitron] text-xs font-bold ${TIER_STYLE[rank].text}`}
                                            >
                                                {rank}
                                            </span>
                                        </HexTile>
                                    </div>
                                    <Input
                                        label={`Rank ${rank}`}
                                        helpLabel={`Each one replaces a rank ${rank} fodder ship. It can never be the ship that ranks up.`}
                                        type="number"
                                        min={0}
                                        inputMode="numeric"
                                        value={settings.mainframes[rank]}
                                        className="tabular-nums"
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
                                </div>
                            ))}
                        </div>
                        <p className="border-t border-dark-border pt-4 text-xs leading-relaxed text-theme-text-secondary">
                            Rank N to N+1 uses N fodder ships of rank N. Your {fmt(pool.length)}{' '}
                            common and uncommon ships come from your imported fleet.
                        </p>
                    </aside>

                    <div className="min-w-0 space-y-4">
                        <AscentCrown
                            achievable={result.achievable}
                            alreadyDone={result.alreadyDone}
                            bitsUsed={result.plan.bitsNeeded}
                            bitsAvailable={settings.bits}
                            bitsShort={bitsShort}
                            shipsShort={shipsShort}
                            hasShips={hasShips}
                        />

                        <section aria-labelledby="rankup-tower-title" className="space-y-3">
                            <div className="flex flex-wrap items-baseline justify-between gap-3">
                                <h2
                                    id="rankup-tower-title"
                                    className="font-secondary text-sm uppercase tracking-[0.18em] text-theme-text"
                                >
                                    The climb
                                </h2>
                                <Legend />
                            </div>
                            <div>
                                {TOWER_RANKS.map((rank) => (
                                    <React.Fragment key={rank}>
                                        <TierRow
                                            rank={rank}
                                            owned={owned[rank]}
                                            step={stepFor(rank)}
                                            madeFromBelow={
                                                rank > 1 ? (stepFor(rank - 1)?.count ?? 0) : 0
                                            }
                                            shortfall={
                                                rank === 1 && shipsShort > 0 && hasShips
                                                    ? `Short ${fmt(shipsShort)} for the next ship`
                                                    : undefined
                                            }
                                        />
                                        {rank > 1 && (
                                            <div className="sm:grid sm:grid-cols-[11rem_1fr_8rem] sm:gap-x-4 sm:px-4">
                                                <div className="sm:col-start-2">
                                                    <FlowConnector
                                                        fromRank={rank - 1}
                                                        count={stepFor(rank - 1)?.count ?? 0}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </React.Fragment>
                                ))}
                            </div>
                        </section>
                    </div>
                </div>
            </PageLayout>
        </>
    );
};

export default RankUpCalculatorPage;
