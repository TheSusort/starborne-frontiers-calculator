import React, { useCallback, useEffect, useState, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { Sidebar } from './components/ui';
import { NotificationProvider } from './contexts/NotificationProvider';
import { NotificationContainer } from './components/notification/NotificationContainer';
import { UpdatePrompt } from './components/notification/UpdatePrompt';
import { AuthProvider } from './contexts/AuthProvider';
import { InventoryProvider } from './contexts/InventoryProvider';
import { ShipsProvider } from './contexts/ShipsContext';
import { StorageKey } from './constants/storage';
import { PageTracking } from './components/tracking/PageTracking';
import { ScrollToTop } from './components/navigation/ScrollToTop';
import { CURRENT_VERSION, AUTHOR } from './constants';
import { ChangelogState } from './types/changelog';
import { EngineeringStatsProvider } from './contexts/EngineeringStatsProvider';
import Seo from './components/seo/Seo';
import { AutogearConfigProvider } from './contexts/AutogearConfigContext';
import { GearWishlistProvider } from './contexts/GearWishlistProvider';
import { TutorialProvider } from './contexts/TutorialContext';
import { ActiveProfileProvider } from './contexts/ActiveProfileProvider';
import { ThemeProvider } from './contexts/ThemeContext';
import { TutorialOverlay } from './components/tutorial/TutorialOverlay';
import { StarredShipAlerts } from './components/starred/StarredShipAlerts';
import { Loader } from './components/ui/Loader';
import ChunkErrorBoundary from './components/error/ChunkErrorBoundary';
import { startHeartbeat } from './services/heartbeatService';
import { SynthwaveCanvas } from './components/theme/SynthwaveCanvas';
import {
    FLIGHT_START_EVENT,
    type FlightStartDetail,
    announceFlightEnd,
} from './components/arcade/flightEvents';
// Lazy load components and pages
const FlightGame = lazy(() => import('./components/arcade/FlightGame'));
const AssaultGame = lazy(() => import('./components/arcade/assault/AssaultGame'));
const ArcadePage = lazy(() => import('./pages/ArcadePage'));
const ChangelogModal = lazy(() => import('./components/changelog/ChangelogModal'));
const JokeCorner = lazy(() => import('./components/home/JokeCorner'));
const ShipsPage = lazy(() => import('./pages/manager/ShipsPage'));
const GearPage = lazy(() => import('./pages/manager/GearPage'));
const SimulationPage = lazy(() => import('./pages/manager/SimulationPage'));
const AutogearPage = lazy(() => import('./pages/manager/AutogearPage'));
const EngineeringStatsPage = lazy(() => import('./pages/manager/EngineeringStatsPage'));
const LoadoutsPage = lazy(() => import('./pages/manager/LoadoutsPage'));
const EncounterNotesPage = lazy(() => import('./pages/manager/EncounterNotesPage'));
const HomePage = lazy(() => import('./pages/HomePage'));
const ShipDetailsPage = lazy(() => import('./pages/manager/ShipDetailsPage'));
const SharedEncountersPage = lazy(() => import('./pages/SharedEncountersPage'));
const DocumentationPage = lazy(() => import('./pages/DocumentationPage'));
const BasicsPage = lazy(() => import('./pages/BasicsPage'));
const StatisticsPage = lazy(() => import('./pages/manager/StatisticsPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

// Database pages
const ShipIndexPage = lazy(() => import('./pages/database/ShipIndexPage'));
const ShipLorePage = lazy(() => import('./pages/database/ShipLorePage'));
const ImplantIndexPage = lazy(() => import('./pages/database/ImplantIndexPage'));
const EffectIndexPage = lazy(() => import('./pages/database/EffectIndexPage'));
const SquadLeadersPage = lazy(() => import('./pages/database/SquadLeadersPage'));
const LeaderboardPage = lazy(() => import('./pages/database/LeaderboardPage'));

// Calculator pages
const DefenseCalculatorPage = lazy(() => import('./pages/calculators/DefenseCalculatorPage'));
const DPSCalculatorPage = lazy(() => import('./pages/calculators/DPSCalculatorPage'));
const HealingCalculatorPage = lazy(() => import('./pages/calculators/HealingCalculatorPage'));
const DamageDeconstructionPage = lazy(() => import('./pages/calculators/DamageDeconstructionPage'));
const JsonDiffCalculatorPage = lazy(() => import('./pages/calculators/JsonDiffCalculatorPage'));
const RecruitmentCalculatorPage = lazy(
    () => import('./pages/calculators/RecruitmentCalculatorPage')
);
const SpeedCalculatorPage = lazy(() => import('./pages/calculators/SpeedCalculatorPage'));
const ChronoReaverCalculatorPage = lazy(
    () => import('./pages/calculators/ChronoReaverCalculatorPage')
);
const BountyCreditsCalculatorPage = lazy(
    () => import('./pages/calculators/BountyCreditsCalculatorPage')
);
const RankUpCalculatorPage = lazy(() => import('./pages/calculators/RankUpCalculatorPage'));
const SimulatorPage = lazy(() => import('./pages/SimulatorPage'));
const AdminPanel = lazy(() => import('./pages/admin/AdminPanel'));
const ClassifiedPage = lazy(() => import('./pages/ClassifiedPage'));
const OAuthConsentPage = lazy(() => import('./pages/OAuthConsentPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

const App: React.FC = () => {
    const [showChangelog, setShowChangelog] = useState(false);
    // The modal (and the CHANGELOG it imports) is fetched only once there is something to show,
    // then stays mounted so its close transition can run.
    const [changelogMounted, setChangelogMounted] = useState(false);
    const [lastSeenVersion, setLastSeenVersion] = useState(CURRENT_VERSION);
    const [flight, setFlight] = useState<FlightStartDetail | null>(null);

    useEffect(() => {
        const onStart = (e: Event) => {
            const detail = (e as CustomEvent<FlightStartDetail>).detail ?? {};
            setFlight((current) => current ?? detail);
        };
        window.addEventListener(FLIGHT_START_EVENT, onStart);
        return () => window.removeEventListener(FLIGHT_START_EVENT, onStart);
    }, []);

    const closeFlight = useCallback(() => {
        setFlight(null);
        announceFlightEnd();
    }, []);

    useEffect(() => {
        const savedState = localStorage.getItem(StorageKey.CHANGELOG_STATE);

        let currentState: ChangelogState;

        if (savedState && JSON.parse(savedState)?.lastSeenVersion.match(/^\d+\.\d+\.\d+$/)) {
            currentState = { lastSeenVersion: JSON.parse(savedState).lastSeenVersion };
        } else {
            currentState = { lastSeenVersion: '0.0.0' };
        }

        if (currentState.lastSeenVersion !== CURRENT_VERSION) {
            setShowChangelog(true);
            setChangelogMounted(true);
            setLastSeenVersion(currentState.lastSeenVersion);
        }
    }, []);

    // Start heartbeat for live traffic tracking
    useEffect(() => {
        startHeartbeat(null); // Start with no user
    }, []);

    const handleCloseChangelog = () => {
        setShowChangelog(false);
        localStorage.setItem(
            StorageKey.CHANGELOG_STATE,
            JSON.stringify({
                lastSeenVersion: CURRENT_VERSION,
            })
        );
    };

    return (
        <HelmetProvider>
            <ThemeProvider>
                <NotificationProvider>
                    <AuthProvider>
                        <ActiveProfileProvider>
                            <InventoryProvider>
                                <ShipsProvider>
                                    <AutogearConfigProvider>
                                        <GearWishlistProvider>
                                            <EngineeringStatsProvider>
                                                <Router>
                                                    <TutorialProvider>
                                                        <Seo
                                                            title=""
                                                            description="Starborne Planner - Your comprehensive tool for ship management, gear optimization, and battle simulations."
                                                            keywords="starborne, frontiers, calculator, ships, gear, simulation"
                                                        />
                                                        <div id="synthwave-bg">
                                                            <img
                                                                src="/images/synthwave-bg2.webp"
                                                                alt=""
                                                                aria-hidden="true"
                                                            />
                                                            <SynthwaveCanvas animate={!flight} />
                                                        </div>
                                                        {flight && (
                                                            <ChunkErrorBoundary>
                                                                <Suspense fallback={null}>
                                                                    {flight.game === 'assault' ? (
                                                                        <AssaultGame
                                                                            onClose={closeFlight}
                                                                        />
                                                                    ) : (
                                                                        <FlightGame
                                                                            origin={flight.origin}
                                                                            onClose={closeFlight}
                                                                        />
                                                                    )}
                                                                </Suspense>
                                                            </ChunkErrorBoundary>
                                                        )}
                                                        <PageTracking />
                                                        <ScrollToTop />
                                                        <main className="flex">
                                                            <Sidebar />
                                                            <div className="flex-1 lg:pl-64 max-w-full">
                                                                <div className="min-h-screen py-8 px-4 mt-14 lg:mt-0 flex flex-col">
                                                                    <div className="max-w-7xl mx-auto w-full flex-grow">
                                                                        <ChunkErrorBoundary>
                                                                            <Suspense
                                                                                fallback={
                                                                                    <Loader />
                                                                                }
                                                                            >
                                                                                <Routes>
                                                                                    <Route
                                                                                        path="/ships"
                                                                                        element={
                                                                                            <ShipsPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/gear"
                                                                                        element={
                                                                                            <GearPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/simulation"
                                                                                        element={
                                                                                            <SimulationPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/autogear"
                                                                                        element={
                                                                                            <AutogearPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/engineering"
                                                                                        element={
                                                                                            <EngineeringStatsPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/loadouts"
                                                                                        element={
                                                                                            <LoadoutsPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/encounters"
                                                                                        element={
                                                                                            <EncounterNotesPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/"
                                                                                        element={
                                                                                            <HomePage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/ships/:shipId"
                                                                                        element={
                                                                                            <ShipDetailsPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/ships/index"
                                                                                        element={
                                                                                            <ShipIndexPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/ships/lore"
                                                                                        element={
                                                                                            <ShipLorePage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/ships/leaderboard/:shipName"
                                                                                        element={
                                                                                            <LeaderboardPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/defense"
                                                                                        element={
                                                                                            <DefenseCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/damage"
                                                                                        element={
                                                                                            <DPSCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/healing"
                                                                                        element={
                                                                                            <HealingCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/damage-deconstruction"
                                                                                        element={
                                                                                            <DamageDeconstructionPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/json-diff"
                                                                                        element={
                                                                                            <JsonDiffCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/recruitment"
                                                                                        element={
                                                                                            <RecruitmentCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/speed"
                                                                                        element={
                                                                                            <SpeedCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/chrono-reaver"
                                                                                        element={
                                                                                            <ChronoReaverCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/bounty-credits"
                                                                                        element={
                                                                                            <BountyCreditsCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/rank-up"
                                                                                        element={
                                                                                            <RankUpCalculatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/arcade"
                                                                                        element={
                                                                                            <ArcadePage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/simulator"
                                                                                        element={
                                                                                            <SimulatorPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/shared-encounters"
                                                                                        element={
                                                                                            <SharedEncountersPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/implants"
                                                                                        element={
                                                                                            <ImplantIndexPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/buffs"
                                                                                        element={
                                                                                            <EffectIndexPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/squad-leaders"
                                                                                        element={
                                                                                            <SquadLeadersPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/documentation"
                                                                                        element={
                                                                                            <DocumentationPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/basics"
                                                                                        element={
                                                                                            <BasicsPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/statistics"
                                                                                        element={
                                                                                            <StatisticsPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/profile"
                                                                                        element={
                                                                                            <ProfilePage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/admin"
                                                                                        element={
                                                                                            <AdminPanel />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/classified"
                                                                                        element={
                                                                                            <ClassifiedPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="/oauth/consent"
                                                                                        element={
                                                                                            <OAuthConsentPage />
                                                                                        }
                                                                                    />
                                                                                    <Route
                                                                                        path="*"
                                                                                        element={
                                                                                            <NotFoundPage />
                                                                                        }
                                                                                    />
                                                                                </Routes>
                                                                            </Suspense>
                                                                        </ChunkErrorBoundary>
                                                                    </div>

                                                                    {/* JokeCorner rendered in bottom-right stack below */}
                                                                    <footer className="text-center text-xs mt-auto pt-5">
                                                                        Made with ❤️ by {AUTHOR}
                                                                        <br />
                                                                        <br />
                                                                        <a
                                                                            href="https://www.buymeacoffee.com/starborneplanner"
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            className="hover:underline"
                                                                        >
                                                                            Buy me a coffee to keep
                                                                            me going! ☕
                                                                        </a>
                                                                    </footer>
                                                                </div>
                                                            </div>
                                                            {changelogMounted && (
                                                                <ChangelogModal
                                                                    isOpen={showChangelog}
                                                                    onClose={handleCloseChangelog}
                                                                    lastSeenVersion={
                                                                        lastSeenVersion
                                                                    }
                                                                />
                                                            )}
                                                            <NotificationContainer />
                                                            <UpdatePrompt />
                                                            <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2">
                                                                <JokeCorner />
                                                                <StarredShipAlerts />
                                                            </div>
                                                            <TutorialOverlay />
                                                        </main>
                                                    </TutorialProvider>
                                                </Router>
                                            </EngineeringStatsProvider>
                                        </GearWishlistProvider>
                                    </AutogearConfigProvider>
                                </ShipsProvider>
                            </InventoryProvider>
                        </ActiveProfileProvider>
                    </AuthProvider>
                </NotificationProvider>
            </ThemeProvider>
        </HelmetProvider>
    );
};

export default App;
