import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../ui/Button';
import { useBodyScrollLock } from '../../ui/layout/useBodyScrollLock';
import { holdChunkReload } from '../../error/staleChunkRecovery';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useShipsData } from '../../../hooks/useShipsData';
import { useTheme } from '../../../contexts/ThemeContext';
import { getSynthwaveMusic, type MusicClock } from '../../../utils/music/synthwaveMusic';
import { beatPulse, TRACK_BEATS } from '../../../utils/music/beats';
import { useSynthwaveMusic } from '../../../utils/music/useSynthwaveMusic';
import { usePauseMusicOnUnmountOffTheme } from '../../../utils/music/usePauseMusicOffTheme';
import { ABILITIES, abilityOfRole } from '../../../utils/arcade/assault/abilities';
import { ASSAULT_STEP } from '../../../utils/arcade/assault/constants';
import { sectorAt, sectorLabel } from '../../../utils/arcade/assault/sectors';
import {
    assaultResult,
    createAssault,
    enterNextSector,
    runOver,
    sectorComplete,
    stepAssault,
} from '../../../utils/arcade/assault/sim';
import type {
    AssaultEvent,
    AssaultResult,
    AssaultState,
    Vec3,
} from '../../../utils/arcade/assault/types';
import {
    draftUpgrades,
    installUpgrade,
    type Upgrade,
} from '../../../utils/arcade/assault/upgrades';
import type { Ship } from '../../../types/ship';
import { shipSmallPortraitUrl } from '../../board/shipPortrait';
import { useAuth } from '../../../contexts/AuthProvider';
import { ArcadeUsernameModal } from '../ArcadeUsernameModal';
import { ASSAULT_BOARD } from '../arcadeBoards';
import { GameOverLeaderboard } from '../GameOverLeaderboard';
import { GuestNameModal } from '../GuestNameModal';
import { SubmissionLine } from '../SubmissionLine';
import { useArcadeSubmission, type FinishedRun } from '../useArcadeSubmission';
import { factionAccent } from '../ships/factionTint';
import { orderFleet, readLastShipId, writeLastShipId } from '../ships/fleetOrder';
import { useArcadeFleet } from '../ships/useArcadeFleet';
import { useShipVisuals } from '../ships/useShipVisuals';
import { readMusicPref, resumeArcadeMusic, writeMusicPref } from '../musicPref';
import { AssaultStage, guessQuality, type StageShip } from './stage/AssaultStage';
import { createPilotInput, type PilotControls } from './assaultInput';
import { readAssaultBest, writeAssaultBest } from './assaultBest';
import { createAssaultAudio, type AssaultAudio } from './assaultAudio';
import { AssaultHud } from './ui/AssaultHud';
import { BossWarning } from './ui/BossWarning';
import { pickChatter, type ChatterCue } from './ui/chatter';
import { CommsBox, type CommsLine } from './ui/CommsBox';
import { DebriefPanel } from './ui/DebriefPanel';
import { DraftPanel } from './ui/DraftPanel';
import { HangarPanel } from './ui/HangarPanel';
import { hudSnapshot, type HudSnapshot } from './ui/hudSnapshot';
import { PausePanel } from './ui/PausePanel';
import { ScorePopups, type ScorePopup } from './ui/ScorePopups';
import { SectorCleared } from './ui/SectorCleared';
import { SectorTitle } from './ui/SectorTitle';

type Phase = 'hangar' | 'warp' | 'playing' | 'paused' | 'draft' | 'over';

const HUD_SECONDS = 1 / 15;
/** A long frame (a hitch, a tab switch) is clamped so the run never jumps ahead. */
const MAX_FRAME_SECONDS = 0.1;
const MAX_POPUPS = 8;
const COMMS_SECONDS = 3.6;
/** Radio silence between two lines, so the chatter never runs on. */
const COMMS_GAP_SECONDS = 4.5;
/** How long the hangar has been up before the first sector's scenery is built behind it. */
const PREPARE_MS = 1400;
/** Slowed time after a pause, to find the ship again. */
const RESUME_SECONDS = 0.9;
const CLEARED_TITLE_MS = 3300;
const GRAZE_POPUP_SECONDS = 0.8;

const newSeed = () => Math.floor(Math.random() * 2 ** 32) >>> 0;

/** A faction's neon as 0xrrggbb; `factionAccent` gives it as `rgb(r, g, b)`. */
function accentColor(faction: string): number {
    const [r, g, b] = (factionAccent(faction).core.match(/\d+/g) ?? ['255', '79', '216']).map(
        Number
    );
    return (r << 16) | (g << 8) | b;
}

/** What plays over the canvas once and then goes: a sector's title, the boss's entrance. */
type Card =
    | { kind: 'sector'; id: number; sector: number }
    | { kind: 'boss'; id: number; sector: number }
    | { kind: 'cleared'; id: number; sector: number; bonus: number | null };

const musicClock: MusicClock = { track: '/audio/disco.mp3', time: 0, playing: false };

interface AssaultGameProps {
    onClose: () => void;
}

const Shell: React.FC<{ busy?: boolean; children?: React.ReactNode }> = ({ busy, children }) => (
    <div
        className="fixed inset-0 z-50 bg-black select-none outline-none overflow-hidden text-white"
        role="dialog"
        aria-modal="true"
        aria-label="Frontier Assault"
        aria-busy={busy}
    >
        {children}
    </div>
);

/** Holds the game closed until the fleet is resolved, as the hangar opens on it once. */
const AssaultGame: React.FC<AssaultGameProps> = (props) => {
    const { loading } = useArcadeFleet();
    const resolvedRef = useRef(false);
    if (!loading) resolvedRef.current = true;
    return resolvedRef.current ? <AssaultRun {...props} /> : <Shell busy />;
};

const AssaultRun: React.FC<AssaultGameProps> = ({ onClose }) => {
    const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
    const touch = useMediaQuery('(pointer: coarse)');
    const { fleet } = useArcadeFleet();
    const { ships: templates } = useShipsData();
    const visualOf = useShipVisuals();
    const music = useSynthwaveMusic();
    usePauseMusicOnUnmountOffTheme(useTheme().theme === 'synthwave');
    useBodyScrollLock(true);

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<AssaultStage | null>(null);
    const controlsRef = useRef<PilotControls | null>(null);
    const stateRef = useRef<AssaultState | null>(null);
    const audioRef = useRef<AssaultAudio | null>(null);
    // Declared before every other effect, so they find it. Each mount has its own.
    useEffect(() => {
        const audio = createAssaultAudio();
        audioRef.current = audio;
        return () => {
            audio.dispose();
            audioRef.current = null;
        };
    }, []);

    const [phase, setPhaseState] = useState<Phase>('hangar');
    const phaseRef = useRef<Phase>('hangar');
    const setPhase = useCallback((p: Phase) => {
        phaseRef.current = p;
        setPhaseState(p);
    }, []);
    const [failed, setFailed] = useState(false);
    const [stageReady, setStageReady] = useState(false);
    const [soundOn, setSoundOn] = useState(readMusicPref);
    const soundRef = useRef(soundOn);
    const [hud, setHud] = useState<HudSnapshot | null>(null);
    const [popups, setPopups] = useState<ScorePopup[]>([]);
    const [comms, setComms] = useState<CommsLine | null>(null);
    const [card, setCard] = useState<Card | null>(null);
    const [choices, setChoices] = useState<Upgrade[]>([]);
    /** The run on the debrief; one object per run, as each new one is submitted. */
    const [finished, setFinished] = useState<FinishedRun<AssaultResult> | null>(null);
    const [isBest, setIsBest] = useState(false);
    const submission = useArcadeSubmission(finished, ASSAULT_BOARD);
    const { user } = useAuth();
    const naming =
        phase === 'over' &&
        (submission.status === 'needs-username' || submission.status === 'needs-guest-name');
    /** While a name prompt is open, the keyboard belongs to it. */
    const namingRef = useRef(naming);
    namingRef.current = naming;
    const [best, setBest] = useState(() => readAssaultBest()?.score ?? 0);
    const idRef = useRef(0);

    // --------------------------------------------------------------------------- the squad

    const [selectedId, setSelectedId] = useState<string | null>(() => {
        const last = readLastShipId();
        return (fleet.find((s) => s.id === last) ?? orderFleet(fleet, null)[0])?.id ?? null;
    });
    const pilot = useMemo(
        () => fleet.find((s) => s.id === selectedId) ?? null,
        [fleet, selectedId]
    );
    /** The best two others of the fleet, by name so no ship flies beside its double. */
    const wingmen = useMemo(() => {
        const names = new Set([pilot?.name]);
        const out: Ship[] = [];
        for (const ship of orderFleet(fleet, null)) {
            if (names.has(ship.name)) continue;
            names.add(ship.name);
            out.push(ship);
            if (out.length === 2) break;
        }
        return out;
    }, [fleet, pilot]);

    const toStage = useCallback(
        (ship: Ship | null): StageShip => ({
            visualKey: ship ? visualOf(ship).visualKey : null,
            color: accentColor(ship?.faction ?? ''),
        }),
        [visualOf]
    );
    // The loop and the callbacks read the latest squad through a ref, so a fleet update never
    // restarts them.
    const squadRef = useRef({ pilot, wingmen, templates });
    squadRef.current = { pilot, wingmen, templates };

    // ----------------------------------------------------------------------------- comms

    const commsAtRef = useRef(-99);
    const say = useCallback((cue: ChatterCue, urgent = false) => {
        const state = stateRef.current;
        const now = performance.now() / 1000;
        const gap = urgent ? 1.2 : COMMS_SECONDS + COMMS_GAP_SECONDS;
        if (!state || now - commsAtRef.current < gap) return;
        const { pilot: flown, wingmen: wings, templates: all } = squadRef.current;
        const { cast, faction } = sectorAt(state.sector);
        const line = pickChatter(
            cue,
            {
                pilot: flown?.name ?? 'Pilot',
                ally: wings[0]?.name ?? 'Control',
                boss: cast.boss.name,
                faction,
            },
            Math.random
        );
        if (!line) return;
        const speaker =
            line.speaker === 'enemy'
                ? (all.find((s) => s.name === cast.boss.name) ?? null)
                : (wings[line.speaker === 'ally2' ? 1 : 0] ?? wings[0] ?? null);
        // A fleet ship may lack an image key; its template has it.
        const imageKey =
            speaker?.imageKey ?? all.find((s) => s.name === speaker?.name)?.imageKey ?? null;
        commsAtRef.current = now;
        setComms({
            id: ++idRef.current,
            speaker: speaker?.name ?? (line.speaker === 'enemy' ? cast.boss.name : 'Control'),
            portraitUrl: shipSmallPortraitUrl(imageKey),
            text: line.text,
            tone: line.speaker === 'enemy' ? 'enemy' : 'ally',
        });
    }, []);
    useEffect(() => {
        if (!comms) return;
        const id = window.setTimeout(
            () => setComms((c) => (c?.id === comms.id ? null : c)),
            COMMS_SECONDS * 1000
        );
        return () => window.clearTimeout(id);
    }, [comms]);

    const popup = useCallback((at: Vec3, text: string, tone: ScorePopup['tone']) => {
        const p = stageRef.current?.project(at);
        if (!p) return;
        const id = ++idRef.current;
        setPopups((all) => [...all.slice(1 - MAX_POPUPS), { id, x: p.x, y: p.y, text, tone }]);
        window.setTimeout(() => setPopups((all) => all.filter((q) => q.id !== id)), 1100);
    }, []);

    const grazedAtRef = useRef(0);
    const clearedTimerRef = useRef(0);
    useEffect(() => () => window.clearTimeout(clearedTimerRef.current), []);

    /** Everything a simulation event sets off besides the picture and the sound. */
    const react = useCallback(
        (e: AssaultEvent, s: AssaultState) => {
            const ship = { x: s.player.x, y: s.player.y + 2, z: 0 };
            switch (e.kind) {
                case 'kill':
                    if (e.enemy !== 'drone' && e.enemy !== 'seeker') {
                        popup(e, `+${e.points.toLocaleString('en-US')}`, 'score');
                    }
                    if (e.enemy === 'heavy') say('heavy');
                    if (s.salvoKills === 4) {
                        popup(e, 'SALVO x4', 'salvo');
                        say('salvo-big');
                    }
                    break;
                case 'graze':
                    // A volley grazes many times at once; one word says it.
                    if (s.time - grazedAtRef.current < GRAZE_POPUP_SECONDS) break;
                    grazedAtRef.current = s.time;
                    popup({ x: e.x, y: e.y, z: 0 }, 'GRAZE', 'graze');
                    break;
                case 'ring':
                    popup(ship, `RING CHAIN x${e.chain}`, 'ring');
                    if (e.chain === 5) say('rings');
                    break;
                case 'multiplier':
                    if (e.value === 5) say('combo');
                    break;
                case 'player-hit':
                    if (s.player.hull > 0 && s.player.hull < s.player.maxHull * 0.35) {
                        say('hull-low', true);
                    }
                    break;
                case 'ability-ready':
                    say('ability-ready');
                    break;
                case 'wave':
                    if (e.wave > 1) say('wave');
                    break;
                case 'boss-warning':
                    setCard({ kind: 'boss', id: ++idRef.current, sector: s.sector });
                    break;
                case 'boss-start':
                    say('boss-warning', true);
                    break;
                case 'boss-exposed':
                    say('boss-exposed', true);
                    break;
                case 'boss-enraged':
                    say('boss-enraged', true);
                    break;
                case 'boss-dead':
                    setCard(null);
                    // Its title waits until the wreck has blown apart.
                    clearedTimerRef.current = window.setTimeout(
                        () =>
                            setCard({
                                kind: 'cleared',
                                id: ++idRef.current,
                                sector: s.sector,
                                bonus: null,
                            }),
                        CLEARED_TITLE_MS
                    );
                    say('boss-dead', true);
                    break;
                case 'player-dead':
                    say('player-dead', true);
                    break;
            }
        },
        [popup, say]
    );

    // ----------------------------------------------------------------------------- the stage

    /** Flies the run into `sector` through hyperspace; `arrive` changes the state while the
     *  tunnel hides it. */
    const jumpTo = useCallback(
        (sector: number, arrive: () => void) => {
            const stage = stageRef.current;
            if (!stage) return;
            setPhase('warp');
            window.clearTimeout(clearedTimerRef.current);
            setCard(null);
            audioRef.current?.warp(2.2);
            stage.playWarp(
                () => {
                    arrive();
                    stage.enterSector(sector);
                    void stage.castSector(sector, () => stateRef.current?.sector === sector);
                    setHud(stateRef.current && hudSnapshot(stateRef.current));
                },
                () => {
                    setPhase('playing');
                    setCard({ kind: 'sector', id: ++idRef.current, sector });
                    say(`sector-${sectorAt(sector).theme}`, true);
                }
            );
        },
        [say, setPhase]
    );

    const launch = useCallback(() => {
        const stage = stageRef.current;
        if (!stage || phaseRef.current === 'warp') return;
        const { pilot: flown, wingmen: wings } = squadRef.current;
        audioRef.current?.prime();
        audioRef.current?.ui('launch');
        if (soundRef.current) resumeArcadeMusic(getSynthwaveMusic());
        if (flown) writeLastShipId(flown.id);
        void stage.setSquad(toStage(flown), wings.map(toStage));
        controlsRef.current?.centre();
        jumpTo(0, () => {
            grazedAtRef.current = 0;
            stateRef.current = createAssault({
                seed: newSeed(),
                ability: abilityOfRole(flown?.type),
                wingmen: wings.length,
            });
            setFinished(null);
        });
    }, [jumpTo, toStage]);

    const openHangar = useCallback(() => {
        stateRef.current = null;
        setHud(null);
        setFinished(null);
        setCard(null);
        setComms(null);
        stageRef.current?.openHangar();
        setPhase('hangar');
    }, [setPhase]);

    const pickUpgrade = useCallback(
        (id: string) => {
            const state = stateRef.current;
            if (!state || phaseRef.current !== 'draft' || !installUpgrade(state, id)) return;
            audioRef.current?.ui('draft');
            jumpTo(state.sector + 1, () => enterNextSector(state));
        },
        [jumpTo]
    );

    const pause = useCallback(() => {
        if (phaseRef.current !== 'playing') return;
        controlsRef.current?.release();
        setPhase('paused');
    }, [setPhase]);
    const resume = useCallback(() => {
        const state = stateRef.current;
        if (phaseRef.current !== 'paused' || !state) return;
        state.slowTime = Math.max(state.slowTime, RESUME_SECONDS);
        state.slowScale = 0.3;
        setPhase('playing');
    }, [setPhase]);

    const toggleSound = useCallback(() => {
        const on = !soundRef.current;
        soundRef.current = on;
        setSoundOn(on);
        writeMusicPref(on);
        audioRef.current?.prime();
        audioRef.current?.setEnabled(on);
        if (on) getSynthwaveMusic().play();
        else getSynthwaveMusic().pause();
    }, []);

    // Mount: the stage, its input and the frame loop live as long as the game is open.
    useEffect(() => {
        const canvas = canvasRef.current;
        const root = rootRef.current;
        if (!canvas || !root) return;
        let stage: AssaultStage;
        try {
            stage = new AssaultStage({ canvas, quality: guessQuality(), reducedMotion });
        } catch (error) {
            console.error('Frontier Assault could not start:', error);
            setFailed(true);
            return;
        }
        stageRef.current = stage;
        audioRef.current?.setEnabled(soundRef.current);
        const controls = createPilotInput(canvas, () => phaseRef.current === 'playing');
        controlsRef.current = controls;
        const resize = () => stage.resize(root.clientWidth, root.clientHeight);
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(root);
        stage.openHangar();
        setStageReady(true);
        stage.preloadCast(0);
        const prepare = window.setTimeout(
            () => void stage.prepareSector(0).then(() => stage.prepareRun()),
            PREPARE_MS
        );

        let raf = 0;
        let last = performance.now();
        let acc = 0;
        let hudIn = 0;

        const play = (state: AssaultState, realDt: number) => {
            controls.update(realDt);
            acc += realDt;
            const { state: held } = controls;
            const rays = stage.aim(held.nx, held.ny);
            while (acc >= ASSAULT_STEP) {
                acc -= ASSAULT_STEP;
                stepAssault(state, { ...held, ...rays }, ASSAULT_STEP);
                controls.take();
            }
            for (const e of state.events) {
                stage.handle(e, state);
                const x = 'x' in e ? e.x : state.player.x;
                const z = 'z' in e ? e.z : 0;
                audioRef.current?.event(
                    e,
                    Math.max(-1, Math.min(1, x / 26)),
                    1 / (1 + Math.abs(z) / 70)
                );
                react(e, state);
            }
            state.events.length = 0;
            if (sectorComplete(state)) {
                setChoices(draftUpgrades(state));
                setPhase('draft');
                stage.preloadCast(state.sector + 1);
                // Two frames later, with the draft painted, building the next sector goes unseen.
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => void stage.prepareSector(state.sector + 1))
                );
            } else if (runOver(state)) {
                const run = assaultResult(state);
                const beaten = writeAssaultBest(run);
                if (beaten) setBest(run.score);
                setIsBest(beaten);
                setFinished({ result: run, shipName: squadRef.current.pilot?.name ?? null });
                setPhase('over');
            }
        };

        const frame = (now: number) => {
            const realDt = Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
            last = now;
            if (stage.contextLost) {
                setFailed(true);
                return;
            }
            const state = stateRef.current;
            const before = state?.time ?? 0;
            const p = phaseRef.current;
            if (p === 'playing' && state) play(state, realDt);
            else acc = 0;
            const running = p === 'playing' || p === 'paused';
            const dt = running && state ? state.time - before : realDt;
            const clock = getSynthwaveMusic().clock(musicClock);
            const beat = beatPulse(clock.time, TRACK_BEATS[clock.track], clock.playing);
            const { nx, ny } = controls.state;
            stage.draw({ state, realDt, dt, beat, nx, ny });
            audioRef.current?.update({
                speed: (state?.speed ?? 0) * (stage.warping ? 4 : 1),
                stasis: state?.ability === 'stasis' && state.player.abilityTime > 0,
                hullShare: state ? state.player.hull / state.player.maxHull : 1,
                playing: p === 'playing' || p === 'warp',
            });
            hudIn -= realDt;
            if (state && p === 'playing' && hudIn <= 0) {
                hudIn = HUD_SECONDS;
                setHud(hudSnapshot(state));
            }
            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        if (import.meta.env.DEV) {
            // The handle the screenshot scripts drive the game by.
            Object.assign(window, { __assault: { stage, stateRef, controls, phaseRef } });
        }
        return () => {
            cancelAnimationFrame(raf);
            window.clearTimeout(prepare);
            observer.disconnect();
            controls.dispose();
            controlsRef.current = null;
            stage.dispose();
            stageRef.current = null;
        };
        // `reducedMotion` is followed by its own effect below; the stage never restarts for it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [react, setPhase]);

    useEffect(() => stageRef.current?.setReducedMotion(reducedMotion), [reducedMotion]);

    // The hangar shows the selected ship. Visual keys need the ship templates, which may arrive
    // after mount.
    useEffect(() => {
        if (phase === 'hangar' && stageReady) void stageRef.current?.showShip(toStage(pilot));
    }, [phase, stageReady, pilot, toStage]);

    // A reload for a stale chunk waits for the hangar, so it never ends a run.
    useEffect(() => holdChunkReload(phase !== 'hangar'), [phase]);
    useEffect(() => () => holdChunkReload(false), []);

    useEffect(() => {
        rootRef.current?.focus();
        const prime = () => audioRef.current?.prime();
        window.addEventListener('pointerdown', prime, { passive: true });
        window.addEventListener('keydown', prime);
        return () => {
            window.removeEventListener('pointerdown', prime);
            window.removeEventListener('keydown', prime);
        };
    }, []);

    useEffect(() => {
        const onHidden = () => {
            if (document.hidden) pause();
        };
        document.addEventListener('visibilitychange', onHidden);
        window.addEventListener('blur', pause);
        return () => {
            document.removeEventListener('visibilitychange', onHidden);
            window.removeEventListener('blur', pause);
        };
    }, [pause]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.repeat || e.ctrlKey || e.metaKey || namingRef.current) return;
            const typing = e.target instanceof HTMLInputElement;
            const p = phaseRef.current;
            if (e.key === 'Escape') {
                // In flight it pauses first, so one stray press never costs a run.
                if (p === 'playing') pause();
                else if (p === 'paused' || (p === 'hangar' && !typing)) onClose();
            } else if (typing) return;
            else if (e.key === 'p' || e.key === 'P') {
                if (p === 'paused') resume();
                else pause();
            } else if (e.key === 'm' || e.key === 'M') toggleSound();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, pause, resume, toggleSound]);

    // ------------------------------------------------------------------------------ overlay

    if (failed) {
        return (
            <Shell>
                <div className="absolute inset-0 flex items-center justify-center p-4">
                    <div className="card max-w-md space-y-4 text-center">
                        <p className="text-lg font-semibold">Frontier Assault needs WebGL 2</p>
                        <p className="text-sm text-theme-text-secondary">
                            Your browser could not start 3D graphics. Turn on hardware acceleration
                            or try another browser.
                        </p>
                        <Button onClick={onClose}>Close</Button>
                    </div>
                </div>
            </Shell>
        );
    }

    const state = stateRef.current;
    const inRun = phase === 'playing' || phase === 'paused';
    const cardSector = card ? sectorAt(card.sector) : null;
    const bossShip = cardSector
        ? (templates.find((s) => s.name === cardSector.cast.boss.name) ?? null)
        : null;

    return (
        <Shell busy={!stageReady}>
            <div ref={rootRef} tabIndex={-1} className="absolute inset-0 outline-none">
                <canvas
                    ref={canvasRef}
                    className={`absolute inset-0 h-full w-full touch-none ${
                        phase === 'playing' && !touch ? 'cursor-none' : ''
                    }`}
                />
                {inRun && hud && (
                    <AssaultHud
                        hud={hud}
                        shipName={pilot?.name ?? 'Neon Fighter'}
                        touch={touch}
                        onAbility={() => controlsRef.current?.pressAbility()}
                        onRoll={() => controlsRef.current?.pressRoll()}
                        onPause={pause}
                        soundOn={soundOn}
                        onToggleSound={toggleSound}
                    />
                )}
                {inRun && <ScorePopups popups={popups} />}
                {(inRun || phase === 'warp') && (
                    <CommsBox line={state?.stage === 'warning' ? null : comms} />
                )}
                {inRun && card?.kind === 'sector' && cardSector && (
                    <SectorTitle
                        key={card.id}
                        label={sectorLabel(card.sector)}
                        name={cardSector.name}
                        faction={cardSector.faction}
                        accent={cardSector.accent}
                    />
                )}
                {inRun && card?.kind === 'boss' && cardSector && state?.stage === 'warning' && (
                    <BossWarning
                        key={card.id}
                        name={cardSector.cast.boss.name}
                        title={cardSector.bossTitle}
                        faction={cardSector.faction}
                        quote={bossShip?.quote ?? null}
                        quoteAuthor={bossShip?.quoteAuthor ?? null}
                        accent={cardSector.accent}
                    />
                )}
                {inRun && card?.kind === 'cleared' && cardSector && (
                    <SectorCleared key={card.id} name={cardSector.name} bonus={card.bonus} />
                )}
                {phase === 'hangar' && (
                    <HangarPanel
                        ships={fleet}
                        selectedId={selectedId}
                        onSelect={(ship) => {
                            setSelectedId(ship.id);
                            audioRef.current?.ui('select');
                        }}
                        onLaunch={launch}
                        onQuit={onClose}
                        visualOf={visualOf}
                        wingmen={wingmen}
                        best={best}
                    />
                )}
                {phase === 'draft' && state && (
                    <DraftPanel
                        choices={choices}
                        owned={state.upgrades}
                        sectorName={sectorAt(state.sector).name}
                        nextName={sectorAt(state.sector + 1).name}
                        onPick={pickUpgrade}
                    />
                )}
                {phase === 'paused' && (
                    <PausePanel
                        onResume={resume}
                        onQuit={onClose}
                        musicOn={soundOn}
                        onToggleMusic={toggleSound}
                    />
                )}
                {phase === 'over' && finished && (
                    <DebriefPanel
                        result={finished.result}
                        best={best}
                        isBest={isBest}
                        shipName={pilot?.name ?? 'Neon Fighter'}
                        onRetry={launch}
                        onHangar={openHangar}
                        onQuit={onClose}
                    >
                        {submission.status !== 'unavailable' && (
                            <div className="space-y-3">
                                <SubmissionLine
                                    status={submission.status}
                                    rank={submission.rank}
                                    onRetry={submission.retry}
                                    onJoinGuest={submission.joinAsGuest}
                                />
                                <GameOverLeaderboard
                                    board={ASSAULT_BOARD}
                                    refreshKey={submission.leaderboardVersion}
                                />
                            </div>
                        )}
                    </DebriefPanel>
                )}
                {user ? (
                    <ArcadeUsernameModal
                        isOpen={phase === 'over' && submission.status === 'needs-username'}
                        userId={user.id}
                        onSaved={submission.onUsernameSaved}
                        onCancel={submission.skip}
                    />
                ) : (
                    <GuestNameModal
                        isOpen={phase === 'over' && submission.status === 'needs-guest-name'}
                        onSave={submission.saveGuestName}
                        onCancel={submission.skip}
                    />
                )}
                <p className="sr-only" aria-live="polite">
                    {pilot ? `${pilot.name}: ${ABILITIES[abilityOfRole(pilot.type)].name}` : ''}
                    {music.isPlaying ? '' : ' Music off.'}
                </p>
            </div>
        </Shell>
    );
};

export default AssaultGame;
