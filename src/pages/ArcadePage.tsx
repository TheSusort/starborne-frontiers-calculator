import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageLayout } from '../components/ui';
import { Button } from '../components/ui/Button';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { StatCard } from '../components/ui/StatCard';
import { CollapsibleAccordion } from '../components/ui/CollapsibleAccordion';
import { ChevronDownIcon } from '../components/ui/icons';
import Seo from '../components/seo/Seo';
import { SEO_CONFIG } from '../constants/seo';
import {
    FLIGHT_END_EVENT,
    requestAssault,
    requestFlight,
    type ArcadeGame,
} from '../components/arcade/flightEvents';
import { ArcadeLeaderboard } from '../components/arcade/ArcadeLeaderboard';
import { ASSAULT_BOARD } from '../components/arcade/arcadeBoards';
import { useArcadeLeaderboard } from '../components/arcade/useArcadeLeaderboard';
import { readAssaultBest } from '../components/arcade/assault/assaultBest';
import { readLocalBestRun } from '../components/arcade/localBest';
import { formatDistance, NO_VALUE, pickBestRun } from '../components/arcade/bestRunSource';
import { readLastShipId } from '../components/arcade/ships/fleetOrder';
import { useArcadeFleet } from '../components/arcade/ships/useArcadeFleet';

/** A score submit can still be in flight when the flight-end event fires; a second refetch picks it up. */
const LEADERBOARD_RECHECK_MS = 1500;

const LEADERBOARD_LIMIT = 20;

const GAME_NAMES: Record<ArcadeGame, string> = {
    assault: 'Frontier Assault',
    runner: 'Synthwave Run',
};

const HowTo: React.FC<{ game: ArcadeGame; children: React.ReactNode }> = ({ game, children }) => {
    const [open, setOpen] = useState(false);
    const id = `arcade-how-to-${game}`;
    return (
        <section className="card p-0">
            <button
                type="button"
                className="flex w-full items-center justify-between p-4 text-left font-semibold"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setOpen((o) => !o)}
            >
                How to play {GAME_NAMES[game]}
                <ChevronDownIcon
                    className={`h-5 w-5 transition-transform ${open ? 'rotate-180' : ''}`}
                />
            </button>
            <CollapsibleAccordion isOpen={open} id={id}>
                <div className="space-y-4 text-theme-text">{children}</div>
            </CollapsibleAccordion>
        </section>
    );
};

const ArcadePage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { fleet: ships } = useArcadeFleet();
    const [localRun, setLocalRun] = useState(readLocalBestRun);
    const [assaultLocal, setAssaultLocal] = useState(readAssaultBest);
    const [lastShipId, setLastShipId] = useState(readLastShipId);
    const [boardVersion, setBoardVersion] = useState(0);
    const [picked, setPicked] = useState<ArcadeGame>('assault');
    const recheckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const runnerBoard = useArcadeLeaderboard(LEADERBOARD_LIMIT, boardVersion);
    const assaultBoard = useArcadeLeaderboard(LEADERBOARD_LIMIT, boardVersion, ASSAULT_BOARD);
    // Until the database has the Assault board there is only the runner's to show.
    const shownBoard: ArcadeGame = assaultBoard.unavailable ? 'runner' : picked;

    const shipName = useMemo(
        () => (lastShipId ? (ships.find((s) => s.id === lastShipId)?.name ?? null) : null),
        [ships, lastShipId]
    );
    const bestRun = useMemo(
        () => pickBestRun(runnerBoard.rows, localRun),
        [runnerBoard.rows, localRun]
    );
    const assaultMine = assaultBoard.rows.find((r) => r.isMe);
    const assaultBest = Math.max(assaultMine?.bestScore ?? 0, assaultLocal?.score ?? 0);

    useEffect(() => {
        const play = searchParams.get('play');
        if (play === null) return;
        if (play === 'assault') requestAssault();
        else if (play === '1') requestFlight();
        const next = new URLSearchParams(searchParams);
        next.delete('play');
        setSearchParams(next, { replace: true });
    }, [searchParams, setSearchParams]);

    useEffect(() => {
        const onEnd = () => {
            setLocalRun(readLocalBestRun());
            setAssaultLocal(readAssaultBest());
            setLastShipId(readLastShipId());
            setBoardVersion((v) => v + 1);
            if (recheckTimer.current) clearTimeout(recheckTimer.current);
            recheckTimer.current = setTimeout(
                () => setBoardVersion((v) => v + 1),
                LEADERBOARD_RECHECK_MS
            );
        };
        window.addEventListener(FLIGHT_END_EVENT, onEnd);
        return () => {
            window.removeEventListener(FLIGHT_END_EVENT, onEnd);
            if (recheckTimer.current) clearTimeout(recheckTimer.current);
        };
    }, []);

    return (
        <>
            <Seo {...SEO_CONFIG.arcade} />
            <PageLayout title="Arcade" hideHeader>
                <div className="mx-auto w-full max-w-5xl space-y-6">
                    <section
                        aria-label="Frontier Assault"
                        className="relative isolate flex min-h-[28rem] flex-col justify-end overflow-hidden border border-dark-border bg-dark sm:aspect-video sm:min-h-0"
                    >
                        <img
                            src="/images/arcade-assault.webp"
                            alt="A fleet ship fighting a boss in front of a black hole in Frontier Assault"
                            className="absolute inset-0 -z-10 h-full w-full object-cover object-[52%_50%]"
                        />
                        <div className="space-y-4 bg-gradient-to-t from-black via-black/75 to-transparent p-5 pt-24 sm:p-8 sm:pt-28">
                            <h1 className="arcade-title !pl-0">Frontier Assault</h1>
                            <p className="max-w-xl text-theme-text">
                                Take your own ships into five sectors of deep space. Paint targets,
                                roll through the fire and bring down the boss at the end of each.
                            </p>
                            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                                <Button size="lg" onClick={requestAssault}>
                                    Play
                                </Button>
                                {shipName && (
                                    <p className="text-sm text-theme-text-secondary">
                                        Flying: {shipName}
                                    </p>
                                )}
                                {assaultBest > 0 && (
                                    <p className="text-sm text-theme-text-secondary">
                                        Your best:{' '}
                                        <span className="font-numeric font-semibold text-theme-text">
                                            {assaultBest.toLocaleString()}
                                        </span>
                                    </p>
                                )}
                            </div>
                        </div>
                    </section>

                    <section aria-label="Synthwave Run" className="card space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="space-y-1">
                                <h2 className="text-xl font-semibold">Synthwave Run</h2>
                                <p className="text-theme-text-secondary">
                                    Dodge walls, jump lasers, duck blocks and grab credits. The
                                    speed keeps rising.
                                </p>
                            </div>
                            <Button variant="secondary" onClick={() => requestFlight()}>
                                Play
                            </Button>
                        </div>
                        {bestRun && (
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                                <StatCard
                                    title="Your best"
                                    value={bestRun.score.toLocaleString()}
                                />
                                <StatCard
                                    title="Distance"
                                    value={formatDistance(bestRun.distance)}
                                    color="blue"
                                />
                                <StatCard
                                    title="Credits"
                                    value={
                                        bestRun.credits === null
                                            ? NO_VALUE
                                            : bestRun.credits.toLocaleString()
                                    }
                                    color="yellow"
                                />
                                <StatCard
                                    title="Rank"
                                    value={bestRun.rank === null ? NO_VALUE : `#${bestRun.rank}`}
                                />
                            </div>
                        )}
                    </section>

                    <section className="space-y-3">
                        <div className="flex flex-wrap items-end justify-between gap-3">
                            <h2 className="text-xl font-semibold">High scores</h2>
                            {!assaultBoard.unavailable && (
                                <SegmentedControl
                                    label="Game"
                                    value={shownBoard}
                                    options={[
                                        { value: 'assault', label: GAME_NAMES.assault },
                                        { value: 'runner', label: GAME_NAMES.runner },
                                    ]}
                                    onChange={(v) =>
                                        setPicked(v === 'runner' ? 'runner' : 'assault')
                                    }
                                />
                            )}
                        </div>
                        {shownBoard === 'assault' ? (
                            <ArcadeLeaderboard
                                layout={ASSAULT_BOARD.layout}
                                rows={assaultBoard.rows}
                                loading={assaultBoard.loading}
                                failed={assaultBoard.failed}
                                unavailable={assaultBoard.unavailable}
                                onRetry={assaultBoard.retry}
                            />
                        ) : (
                            <ArcadeLeaderboard
                                rows={runnerBoard.rows}
                                loading={runnerBoard.loading}
                                failed={runnerBoard.failed}
                                onRetry={runnerBoard.retry}
                            />
                        )}
                    </section>

                    <HowTo game="assault">
                        <p>
                            Your cannons fire by themselves; you steer, aim and stay alive. Destroy
                            a boss&apos;s four weapons to open its core: each one you take out ends
                            one of its attacks. After every boss you pick one of three upgrades.
                            Your ship&apos;s role decides its special ability.
                        </p>
                        <ul className="list-inside list-disc space-y-1">
                            <li>
                                <strong>Mouse, arrow keys, WASD, or drag a finger</strong> steer and
                                aim
                            </li>
                            <li>
                                <strong>Hold the left button or Space</strong> to paint targets, let
                                go to launch missiles. On a touch screen a finger paints while it is
                                down and the missiles leave by themselves
                            </li>
                            <li>
                                <strong>Right button, Q, or a second finger</strong> is a barrel
                                roll that bounces shots back
                            </li>
                            <li>
                                <strong>E</strong>, or the button in the corner, uses your ability
                                once it is charged
                            </li>
                            <li>
                                <strong>P or Esc</strong> pauses, <strong>M</strong> toggles sound.
                                A gamepad works too
                            </li>
                        </ul>
                    </HowTo>
                    <HowTo game="runner">
                        <p>
                            Dodge walls, jump over lasers, duck under raised blocks and collect
                            credits. The speed keeps rising. Shields absorb one hit; magnets pull in
                            credits from the next lane. Pick a ship from your fleet to fly, and fly
                            through a duel gate at a checkpoint to fight one of your other ships for
                            points, credits or a power-up.
                        </p>
                        <ul className="list-inside list-disc space-y-1">
                            <li>
                                <strong>Left / Right, A / D, swipe sideways</strong> change lane
                            </li>
                            <li>
                                <strong>Up, W, Space, swipe up</strong> jump
                            </li>
                            <li>
                                <strong>Down, S, swipe down</strong> duck
                            </li>
                            <li>
                                <strong>P</strong> pauses, <strong>M</strong> toggles music,{' '}
                                <strong>Esc</strong> quits
                            </li>
                        </ul>
                    </HowTo>
                </div>
            </PageLayout>
        </>
    );
};

export default ArcadePage;
