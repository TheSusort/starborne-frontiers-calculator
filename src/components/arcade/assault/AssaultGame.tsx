import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../ui/Button';
import { useBodyScrollLock } from '../../ui/layout/useBodyScrollLock';
import { holdChunkReload } from '../../error/staleChunkRecovery';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useShipsData } from '../../../hooks/useShipsData';
import { useAuth } from '../../../contexts/AuthProvider';
import type { MusicClock } from '../../../utils/music/synthwaveMusic';
import { beatPulse, gridSeconds, strikeSeconds, TRACK_BEATS } from '../../../utils/music/beats';
import { ABILITIES, abilityOfRole } from '../../../utils/arcade/assault/abilities';
import {
    ASSAULT_STEP,
    BLAST_SECONDS,
    BOSS_PAR_SECONDS,
    BOSS_TIME_BONUS,
    CLEARED_SECONDS,
    POINTS,
} from '../../../utils/arcade/assault/constants';
import { sectorAt, sectorLabel } from '../../../utils/arcade/assault/sectors';
import {
    assaultResult,
    createAssault,
    enterNextSector,
    runOver,
    sectorComplete,
    slowDown,
    stepAssault,
} from '../../../utils/arcade/assault/sim';
import type {
    AssaultEvent,
    AssaultResult,
    AssaultState,
    ContractKind,
    Vec3,
} from '../../../utils/arcade/assault/types';
import {
    draftUpgrades,
    installUpgrade,
    type Upgrade,
} from '../../../utils/arcade/assault/upgrades';
import type { Ship } from '../../../types/ship';
import { shipSmallPortraitUrl } from '../../board/shipPortrait';
import { ArcadeUsernameModal } from '../ArcadeUsernameModal';
import { ASSAULT_BOARD } from '../arcadeBoards';
import { GameOverLeaderboard } from '../GameOverLeaderboard';
import { GuestNameModal } from '../GuestNameModal';
import { readMusicPref, writeMusicPref } from '../musicPref';
import { factionAccent } from '../ships/factionTint';
import { orderFleet, readLastShipId, writeLastShipId } from '../ships/fleetOrder';
import { useArcadeFleet } from '../ships/useArcadeFleet';
import { useShipVisuals } from '../ships/useShipVisuals';
import { SubmissionLine } from '../SubmissionLine';
import { useArcadeSubmission, type FinishedRun } from '../useArcadeSubmission';
import { createAssaultAudio, type AssaultAudio } from './assaultAudio';
import { readAssaultBest, writeAssaultBest } from './assaultBest';
import { createPilotInput, type PilotControls, type PilotDevice } from './assaultInput';
import {
    clearRun,
    readCoach,
    readRun,
    readSettings,
    writeCoach,
    writeRun,
    writeSettings,
    type StoredRun,
} from './assaultStorage';
import { GameShell } from './GameShell';
import { LiveOverlay } from './LiveOverlay';
import { pressMenuKey } from './padMenu';
import { AssaultStage, type StageShip } from './stage/AssaultStage';
import { AssaultHud } from './ui/AssaultHud';
import { BossWarning } from './ui/BossWarning';
import { pickChatter, type ChatterCue } from './ui/chatter';
import { coachLearned, createCoach, type Coach, type CoachPrompt } from './ui/coach';
import { CommsBox, type CommsLine } from './ui/CommsBox';
import { DebriefPanel } from './ui/DebriefPanel';
import { DraftPanel } from './ui/DraftPanel';
import { HangarPanel } from './ui/HangarPanel';
import { hudSnapshot, type HudSnapshot } from './ui/hudSnapshot';
import { runInsight } from './ui/insight';
import { PausePanel } from './ui/PausePanel';
import { ScorePopups, type ScorePopup } from './ui/ScorePopups';
import { SectorCleared } from './ui/SectorCleared';
import { SectorTitle } from './ui/SectorTitle';
import type { AssaultSettings } from './ui/settings';
import { upgradeColor } from './ui/upgradeArt';

type Phase = 'hangar' | 'warp' | 'playing' | 'paused' | 'draft' | 'over';

const HUD_SECONDS = 1 / 15;
/** How often a paused game is drawn, for a changed setting or window to show. */
const PAUSED_DRAW_MS = 250;
/** A long frame (a hitch, a tab switch) is clamped so the run never jumps ahead. */
const MAX_FRAME_SECONDS = 0.1;
const MAX_POPUPS = 8;
/** Popups that count something up: each takes the last one's place. */
const COUNTING_TONES: ReadonlySet<ScorePopup['tone']> = new Set(['salvo', 'ring']);
const COMMS_SECONDS = 3.6;
/** Radio silence between two lines, so the chatter never runs on. */
const COMMS_GAP_SECONDS = 4.5;
/** How long the hangar has been up before the first sector's scenery is built behind it. */
const PREPARE_MS = 1400;
/** Slowed time after a pause, to find the ship again. */
const RESUME_SECONDS = 0.9;
const GRAZE_POPUP_SECONDS = 0.8;
/** The sector's title waits this long after the wreck has blown apart. */
const CLEARED_TITLE_MS = 900;
/** How long the ship's end plays before a press skips the rest. */
const SKIP_DEATH_MS = 1200;

/** Seconds of a jump, and the share of it at which the tunnel is behind the ship. */
const JUMP_SECONDS = 3.3;
const QUICK_JUMP_SECONDS = 1.6;
const JUMP_LANDS = 0.64;

/** How often the graphics may be lost in one visit before the game stops trying. */
const MAX_LOSSES = 3;
const MAX_BROKEN_FRAMES = 30;

const newSeed = () => Math.floor(Math.random() * 2 ** 32) >>> 0;

/** A faction's neon as 0xrrggbb; `factionAccent` gives it as `rgb(r, g, b)`. */
function accentColor(faction: string): number {
    const [r, g, b] = (factionAccent(faction).core.match(/\d+/g) ?? ['255', '79', '216']).map(
        Number
    );
    return (r << 16) | (g << 8) | b;
}

/** What plays over the canvas once and then goes. */
type Card =
    | { kind: 'sector'; id: number; sector: number; fork: boolean }
    | { kind: 'boss'; id: number; sector: number }
    | {
          kind: 'cleared';
          id: number;
          sector: number;
          bonus: number | null;
          contract: ContractKind | null;
          seconds: number;
      };

/** A jump under way: what changes while the tunnel hides it, and whether it has. */
interface Jump {
    sector: number;
    arrive: () => void;
    arrived: boolean;
}

const musicClock: MusicClock = { track: '/audio/disco.mp3', time: 0, playing: false };

interface AssaultGameProps {
    onClose: () => void;
}

/** Holds the game closed until the fleet is resolved, as the hangar opens on it once. */
const AssaultGame: React.FC<AssaultGameProps> = (props) => {
    const { loading } = useArcadeFleet();
    const resolvedRef = useRef(false);
    if (!loading) resolvedRef.current = true;
    return resolvedRef.current ? <AssaultRun {...props} /> : <GameShell busy />;
};

const AssaultRun: React.FC<AssaultGameProps> = ({ onClose: close }) => {
    const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
    const coarse = useMediaQuery('(pointer: coarse)');
    const { fleet } = useArcadeFleet();
    const { ships: templates } = useShipsData();
    const visualOf = useShipVisuals();
    const { user } = useAuth();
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
    /** Why the game cannot be drawn: it never could, or the graphics were lost for good. */
    const [failure, setFailure] = useState<'unsupported' | 'lost' | null>(null);
    /** A new value mounts a new canvas and builds a new stage on it. */
    const [canvasKey, setCanvasKey] = useState(0);
    const lossesRef = useRef(0);
    const [stageReady, setStageReady] = useState(false);
    const [soundOn, setSoundOn] = useState(readMusicPref);
    const soundRef = useRef(soundOn);
    const [settings, setSettings] = useState(readSettings);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const [device, setDevice] = useState<PilotDevice>(coarse ? 'touch' : 'mouse');
    const deviceRef = useRef(device);
    deviceRef.current = device;
    const touch = device === 'touch';

    const [hud, setHud] = useState<HudSnapshot | null>(null);
    const hudInRef = useRef(0);
    const [popups, setPopups] = useState<ScorePopup[]>([]);
    const [comms, setComms] = useState<CommsLine | null>(null);
    const [card, setCard] = useState<Card | null>(null);
    const [draft, setDraft] = useState<{ choices: Upgrade[]; rare: boolean } | null>(null);
    const jumpRef = useRef<Jump | null>(null);
    const [storedRun, setStoredRun] = useState<StoredRun | null>(readRun);

    const coachRef = useRef<Coach | null>(null);
    coachRef.current ??= createCoach(readCoach());
    const [learned, setLearned] = useState(() => coachLearned(readCoach()));
    const [prompt, setPrompt] = useState<CoachPrompt | null>(null);
    const promptRef = useRef<CoachPrompt | null>(null);

    /** The run on the debrief; one object per run, as each new one is submitted. */
    const [finished, setFinished] = useState<FinishedRun<AssaultResult> | null>(null);
    const [verdict, setVerdict] = useState<{ isBest: boolean; insight: string | null }>({
        isBest: false,
        insight: null,
    });
    const submission = useArcadeSubmission(finished, ASSAULT_BOARD);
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
    const wingmenOf = useCallback(
        (flown: Ship | null) => {
            const names = new Set([flown?.name]);
            const out: Ship[] = [];
            for (const ship of orderFleet(fleet, null)) {
                if (names.has(ship.name)) continue;
                names.add(ship.name);
                out.push(ship);
                if (out.length === 2) break;
            }
            return out;
        },
        [fleet]
    );
    const wingmen = useMemo(() => wingmenOf(pilot), [wingmenOf, pilot]);

    const toStage = useCallback(
        (ship: Ship | null): StageShip => ({
            visualKey: ship ? visualOf(ship).visualKey : null,
            color: accentColor(ship?.faction ?? ''),
        }),
        [visualOf]
    );
    // The loop and the callbacks read the latest squad through a ref, so a fleet update never
    // restarts them.
    const squadRef = useRef({ pilot, wingmen, templates, toStage });
    squadRef.current = { pilot, wingmen, templates, toStage };

    const sendSquad = useCallback((flown: Ship | null, wings: readonly Ship[]) => {
        const { toStage: stageShip } = squadRef.current;
        void stageRef.current?.setSquad(stageShip(flown), wings.map(stageShip));
    }, []);

    // ------------------------------------------------------------------------ comms and popups

    const commsAtRef = useRef(-99);
    const saidRef = useRef(new Set<string>());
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
            Math.random,
            saidRef.current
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
        const next = { id: ++idRef.current, x: p.x, y: p.y, text, tone };
        const kept = (p: ScorePopup) => !(COUNTING_TONES.has(tone) && p.tone === tone);
        setPopups((all) => [...all.filter(kept).slice(1 - MAX_POPUPS), next]);
    }, []);
    const dropPopup = useCallback(
        (id: number) => setPopups((all) => all.filter((p) => p.id !== id)),
        []
    );

    const grazedAtRef = useRef(0);
    /** A saved run was picked up and has not flown on into a sector yet. */
    const resumedRef = useRef(false);
    const deadAtRef = useRef(0);
    const titleTimerRef = useRef(0);
    useEffect(() => () => window.clearTimeout(titleTimerRef.current), []);
    /** The part of the last boss kill's points its speed earned. */
    const timeBonusRef = useRef<number | null>(null);

    /** Everything a simulation event sets off besides the picture and the sound. */
    const react = useCallback(
        (e: AssaultEvent, s: AssaultState) => {
            const ship = { x: s.player.x, y: s.player.y + 2, z: 0 };
            switch (e.kind) {
                case 'kill':
                    if (e.enemy === 'boss' && s.boss) {
                        const early = Math.max(0, 1 - s.boss.age / BOSS_PAR_SECONDS);
                        const bonus = BOSS_TIME_BONUS * early;
                        const share = bonus / (POINTS.boss + bonus);
                        timeBonusRef.current = bonus > 0 ? Math.round(e.points * share) : null;
                    }
                    if (e.enemy !== 'drone' && e.enemy !== 'seeker') {
                        const big = e.enemy === 'boss' || e.enemy === 'heavy';
                        popup(e, `+${e.points.toLocaleString('en-US')}`, big ? 'big' : 'score');
                    }
                    if (e.enemy === 'heavy') say('heavy');
                    if (e.salvo >= 4) popup(e, `SALVO x${e.salvo}`, 'salvo');
                    if (e.salvo === 4) say('salvo-big');
                    break;
                case 'hit':
                case 'lock':
                    hudInRef.current = 0;
                    break;
                case 'graze':
                    // A volley grazes many times at once; one word says it.
                    if (s.time - grazedAtRef.current < GRAZE_POPUP_SECONDS) break;
                    grazedAtRef.current = s.time;
                    popup({ x: e.x, y: e.y, z: 0 }, 'GRAZE', 'graze');
                    break;
                case 'counter':
                    popup(ship, 'COUNTER', 'counter');
                    controlsRef.current?.rumble(0.6, 140);
                    say('counter');
                    break;
                case 'ring':
                    popup(ship, `RING CHAIN x${e.chain}`, 'ring');
                    break;
                case 'ring-chain':
                    say('rings');
                    break;
                case 'multiplier':
                    hudInRef.current = 0;
                    if (e.value === 5) say('combo');
                    break;
                case 'player-hit':
                    hudInRef.current = 0;
                    controlsRef.current?.rumble(e.shielded ? 0.4 : 0.9, e.shielded ? 90 : 180);
                    if (s.player.hull > 0 && s.player.hull < s.player.maxHull * 0.35) {
                        say('hull-low', true);
                    }
                    break;
                case 'ability-ready':
                    say('ability-ready');
                    break;
                case 'fork-taken':
                    if (e.contract) say('contract-taken', true);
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
                case 'boss-part':
                    say('boss-part');
                    break;
                case 'boss-exposed':
                    say('boss-exposed', true);
                    break;
                case 'boss-enraged':
                    say(Math.random() < 0.5 ? 'boss-enraged' : 'blackout', true);
                    break;
                case 'boss-dead': {
                    setCard(null);
                    // The blast lands on a beat of the music.
                    const until = audioRef.current?.music.untilBar() ?? null;
                    s.blastIn = strikeSeconds(musicClock, until, s.blastIn ?? BLAST_SECONDS);
                    break;
                }
                case 'boss-blast': {
                    controlsRef.current?.rumble(1, 600);
                    const { sector, contract } = s;
                    titleTimerRef.current = window.setTimeout(() => {
                        audioRef.current?.ui('cleared');
                        setCard({
                            kind: 'cleared',
                            id: ++idRef.current,
                            sector,
                            bonus: timeBonusRef.current,
                            contract,
                            seconds: Math.max(1.6, CLEARED_SECONDS - s.stageAge),
                        });
                        say(contract ? 'contract-cleared' : 'boss-dead', true);
                    }, CLEARED_TITLE_MS);
                    break;
                }
                case 'player-dead':
                    // Its end is not something to come back from by reloading.
                    clearRun();
                    deadAtRef.current = performance.now();
                    controlsRef.current?.rumble(1, 500);
                    say('player-dead', true);
                    break;
            }
        },
        [popup, say]
    );

    // ------------------------------------------------------------------------- a run's phases

    const showPrompt = useCallback((next: CoachPrompt | null) => {
        if (promptRef.current === next) return;
        promptRef.current = next;
        setPrompt(next);
    }, []);

    const pause = useCallback(() => {
        if (phaseRef.current !== 'playing' || stateRef.current?.stage === 'dead') return;
        controlsRef.current?.release();
        audioRef.current?.ui('pause');
        audioRef.current?.suspend();
        setPhase('paused');
    }, [setPhase]);
    const resume = useCallback(() => {
        const state = stateRef.current;
        if (phaseRef.current !== 'paused' || !state) return;
        slowDown(state, RESUME_SECONDS, 0.3);
        audioRef.current?.resume();
        audioRef.current?.ui('resume');
        setPhase('playing');
    }, [setPhase]);

    /** Ends a jump: the tunnel is behind the ship, and the run goes on in its sector. */
    const arrived = useCallback(
        (sector: number) => {
            const state = stateRef.current;
            jumpRef.current = null;
            setPhase('playing');
            // A run saved at a draft goes straight on to that draft.
            if (state && state.stage !== 'cleared') {
                const fork = !!state.fork && !state.fork.resolved;
                setCard({ kind: 'sector', id: ++idRef.current, sector, fork });
                const first = sector === 0 && !coachLearned(coachRef.current?.seen ?? {});
                const teach = deviceRef.current === 'touch' ? 'teach-touch' : 'teach';
                const cue = first ? teach : (`sector-${sectorAt(sector).theme}` as const);
                say(resumedRef.current ? 'saved-run' : cue, true);
                resumedRef.current = false;
            }
            // Nobody was looking when the fight began.
            if (document.hidden || !document.hasFocus()) pause();
        },
        [pause, say, setPhase]
    );

    /** Flies the run into `sector` through hyperspace; `arrive` changes the state while the
     *  tunnel hides it. */
    const jumpTo = useCallback(
        (sector: number, arrive: () => void, seconds = JUMP_SECONDS) => {
            const stage = stageRef.current;
            if (!stage) return;
            const jump: Jump = { sector, arrive, arrived: false };
            jumpRef.current = jump;
            setPhase('warp');
            window.clearTimeout(titleTimerRef.current);
            setCard(null);
            showPrompt(null);
            stage.showcase(null);
            audioRef.current?.warp(seconds * JUMP_LANDS);
            stage.playWarp({
                seconds,
                onSwap: () => {
                    arrive();
                    jump.arrived = true;
                    stage.enterSector(sector);
                    void stage.castSector(sector, () => stateRef.current?.sector === sector);
                    setHud(stateRef.current && hudSnapshot(stateRef.current));
                },
                onDone: () => arrived(sector),
            });
        },
        [arrived, setPhase, showPrompt]
    );

    const startMusic = useCallback(() => {
        if (soundRef.current) audioRef.current?.music.start();
    }, []);

    const launch = useCallback(() => {
        if (!stageRef.current || phaseRef.current === 'warp') return;
        const { pilot: flown, wingmen: wings } = squadRef.current;
        const quick = phaseRef.current === 'over';
        audioRef.current?.prime();
        audioRef.current?.ui('launch');
        startMusic();
        if (flown) writeLastShipId(flown.id);
        clearRun();
        setStoredRun(null);
        sendSquad(flown, wings);
        controlsRef.current?.centre();
        const arrive = () => {
            grazedAtRef.current = 0;
            resumedRef.current = false;
            stateRef.current = createAssault({
                seed: newSeed(),
                ability: abilityOfRole(flown?.type),
                wingmen: wings.length,
            });
            setFinished(null);
        };
        jumpTo(0, arrive, quick ? QUICK_JUMP_SECONDS : JUMP_SECONDS);
    }, [jumpTo, sendSquad, startMusic]);

    /** Goes on with the saved run, in the ship that flew it while the fleet still has it. */
    const continueRun = useCallback(() => {
        if (!stageRef.current || phaseRef.current === 'warp') return;
        // Read again, as another tab may have flown on with it since the hangar opened.
        const stored = readRun();
        if (!stored) {
            setStoredRun(null);
            return;
        }
        const { state, shipId } = stored;
        const flown = fleet.find((s) => s.id === shipId) ?? squadRef.current.pilot;
        if (flown) setSelectedId(flown.id);
        audioRef.current?.prime();
        audioRef.current?.ui('launch');
        startMusic();
        // It can be picked up once; the next one is kept when this sector is cleared.
        clearRun();
        setStoredRun(null);
        sendSquad(flown, wingmenOf(flown).slice(0, state.wingmen.length));
        controlsRef.current?.centre();
        jumpTo(state.sector, () => {
            grazedAtRef.current = state.time;
            stateRef.current = state;
            setFinished(null);
        });
        resumedRef.current = true;
    }, [fleet, jumpTo, sendSquad, startMusic, wingmenOf]);

    const openHangar = useCallback(() => {
        stateRef.current = null;
        setHud(null);
        setFinished(null);
        setCard(null);
        setComms(null);
        showPrompt(null);
        setStoredRun(readRun());
        stageRef.current?.showcase(null);
        stageRef.current?.openHangar();
        setPhase('hangar');
    }, [setPhase, showPrompt]);

    /** Ends the run with its score: the ship is destroyed, or the player has had enough. */
    const endRun = useCallback(
        (retired: boolean) => {
            const state = stateRef.current;
            if (!state || phaseRef.current === 'over') return;
            const result = assaultResult(state);
            const isBest = writeAssaultBest(result);
            if (isBest) setBest(result.score);
            clearRun();
            showPrompt(null);
            setCard(null);
            setVerdict({
                isBest,
                insight: runInsight(result, { ability: state.ability, retired }),
            });
            setFinished({ result, shipName: squadRef.current.pilot?.name ?? null });
            audioRef.current?.resume();
            audioRef.current?.ui(isBest ? 'best' : 'debrief');
            stageRef.current?.showcase('debrief');
            setPhase('over');
        },
        [setPhase, showPrompt]
    );

    const openDraft = useCallback(
        (state: AssaultState) => {
            setCard(null);
            showPrompt(null);
            setDraft({ choices: draftUpgrades(state), rare: state.contract !== null });
            writeRun(squadRef.current.pilot?.id ?? null, state);
            audioRef.current?.ui('draft');
            stageRef.current?.showcase('draft');
            setPhase('draft');
        },
        [setPhase, showPrompt]
    );

    const pickUpgrade = useCallback(
        (id: string) => {
            const state = stateRef.current;
            if (!state || phaseRef.current !== 'draft' || !installUpgrade(state, id)) return;
            audioRef.current?.ui('select');
            jumpTo(state.sector + 1, () => {
                enterNextSector(state);
                writeRun(squadRef.current.pilot?.id ?? null, state);
            });
        },
        [jumpTo]
    );
    const hoverUpgrade = useCallback((id: string | null) => {
        stageRef.current?.glow(id ? upgradeColor(id) : null);
        if (id) audioRef.current?.ui('hover');
    }, []);

    /** A run that is left, by closing the game or the tab, still counts for the best on this
     *  device. */
    const keepBest = useCallback(() => {
        if (stateRef.current && phaseRef.current !== 'over') {
            writeAssaultBest(assaultResult(stateRef.current));
        }
    }, []);
    // The page reads the best as soon as it hears that the game has closed.
    const onClose = useCallback(() => {
        keepBest();
        close();
    }, [close, keepBest]);

    // ------------------------------------------------------------------------------ settings

    const toggleSound = useCallback(() => {
        const on = !soundRef.current;
        soundRef.current = on;
        setSoundOn(on);
        writeMusicPref(on);
        const audio = audioRef.current;
        audio?.prime();
        audio?.setEnabled(on);
        if (on) audio?.music.start();
    }, []);

    const applySettings = useCallback((s: AssaultSettings) => {
        controlsRef.current?.tune(s);
        audioRef.current?.setVolumes(s);
        stageRef.current?.setQuality(s.quality);
    }, []);
    const changeSettings = useCallback(
        (next: AssaultSettings) => {
            setSettings(next);
            writeSettings(next);
            applySettings(next);
        },
        [applySettings]
    );
    useEffect(() => {
        stageRef.current?.setFlags({ reducedMotion, reduceFlashes: settings.reduceFlashes });
    }, [reducedMotion, settings.reduceFlashes]);

    // ------------------------------------------------------------------- the stage and its loop

    /** Puts a new stage where the lost one was in the run. */
    const restoreStage = useCallback(
        (stage: AssaultStage) => {
            const { pilot: flown, wingmen: wings } = squadRef.current;
            const jump = jumpRef.current;
            if (jump && !jump.arrived) jump.arrive();
            const now = stateRef.current;
            if (!now) return;
            sendSquad(flown, wings);
            stage.enterSector(now.sector);
            void stage.castSector(now.sector, () => stateRef.current?.sector === now.sector);
            void stage.prepareRun();
            if (jump) arrived(jump.sector);
            if (phaseRef.current === 'playing') pause();
            if (phaseRef.current === 'draft') stage.showcase('draft');
            if (phaseRef.current === 'over') stage.showcase('debrief');
        },
        [arrived, pause, sendSquad]
    );

    // The stage and the frame loop live as long as their canvas.
    useEffect(() => {
        const canvas = canvasRef.current;
        const root = rootRef.current;
        if (!canvas || !root) return;
        let stage: AssaultStage;
        try {
            stage = new AssaultStage({
                canvas,
                quality: settingsRef.current.quality,
                reducedMotion,
                reduceFlashes: settingsRef.current.reduceFlashes,
            });
        } catch (error) {
            console.error('Frontier Assault could not start:', error);
            setFailure(lossesRef.current > 0 ? 'lost' : 'unsupported');
            return;
        }
        stageRef.current = stage;
        audioRef.current?.setEnabled(soundRef.current);
        const controls = createPilotInput(canvas, {
            active: () => phaseRef.current === 'playing' && stateRef.current?.stage !== 'dead',
            device: deviceRef.current,
            onDevice: setDevice,
            onPause: () => (phaseRef.current === 'paused' ? resume() : pause()),
            onMenu: (key) => pressMenuKey(key, phaseRef.current === 'paused' ? resume : null),
        });
        controlsRef.current = controls;
        applySettings(settingsRef.current);
        const resize = () => stage.resize(root.clientWidth, root.clientHeight);
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(root);

        let prepare = 0;
        // A jump out of the hangar has no run yet, but is about to.
        if (stateRef.current || jumpRef.current) restoreStage(stage);
        else {
            stage.openHangar();
            prepare = window.setTimeout(() => {
                void stage.prepareSector(0).then(() => stage.prepareRun());
            }, PREPARE_MS);
        }
        setStageReady(true);

        let raf = 0;
        let last = performance.now();
        let broken = 0;
        let drawnAt = 0;

        /** Steps the run through one frame and hands its events round. */
        const play = (state: AssaultState, realDt: number) => {
            controls.update(realDt, state.painted.length);
            const { state: held } = controls;
            const rays = stage.aim(held.nx, held.ny);
            state.salvoStagger = gridSeconds(musicClock);
            // Whole steps that fill the frame exactly, so motion is even at any refresh rate.
            const steps = Math.max(1, Math.round(realDt / ASSAULT_STEP));
            for (let i = 0; i < steps; i++) {
                stepAssault(state, { ...held, ...rays }, realDt / steps);
                controls.take();
            }
            const coach = coachRef.current;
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
                coach?.event(e, state);
            }
            state.events.length = 0;
            if (coach) {
                const { seen } = coach;
                const { autoLaunch } = settingsRef.current;
                const byTouch = controls.device === 'touch';
                const next = coach.update(state, realDt, {
                    touch: byTouch,
                    device: controls.device,
                    autoLaunch: autoLaunch === 'on' || (autoLaunch === 'auto' && byTouch),
                });
                showPrompt(next);
                if (next?.slow) slowDown(state, 0.1, next.slow);
                if (coach.seen !== seen) {
                    writeCoach(coach.seen);
                    setLearned(coachLearned(coach.seen));
                }
            }
            if (sectorComplete(state)) {
                openDraft(state);
                stage.preloadCast(state.sector + 1);
                // Two frames later, with the draft painted, building the next sector goes unseen.
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => void stage.prepareSector(state.sector + 1))
                );
            } else if (runOver(state)) endRun(false);
        };

        const draw = (now: number) => {
            const realDt = Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
            last = now;
            const state = stateRef.current;
            const before = state?.time ?? 0;
            const audio = audioRef.current;
            audio?.music.clock(musicClock);
            controls.poll();
            const p = phaseRef.current;
            if (p === 'playing' && state && realDt > 0) play(state, realDt);
            const running = p === 'playing' || p === 'paused';
            const dt = running && state ? state.time - before : realDt;
            const { nx, ny } = controls.state;
            // A pause can last for hours behind another window, and its picture stands still.
            if (p !== 'paused' || now - drawnAt >= PAUSED_DRAW_MS) {
                drawnAt = now;
                stage.draw({
                    state,
                    realDt,
                    dt,
                    beat: beatPulse(
                        musicClock.time,
                        TRACK_BEATS[musicClock.track],
                        musicClock.playing
                    ),
                    nx,
                    ny,
                    heartbeat: audio?.heartbeat,
                });
            }
            const hullShare = state ? state.player.hull / state.player.maxHull : 1;
            const stasis = state?.ability === 'stasis' && state.player.abilityTime > 0;
            audio?.update({
                speed: (state?.speed ?? 0) * (stage.warping ? 4 : 1),
                stasis,
                hullShare,
                playing: p === 'playing' || p === 'warp',
            });
            audio?.music.setMood({
                stasis: p === 'playing' && stasis,
                multiplier: p === 'playing' ? (state?.multiplier ?? 1) : 1,
                hull: p === 'playing' ? hullShare : 1,
                paused: p === 'paused' || p === 'draft',
                warp: p === 'warp',
            });
            hudInRef.current -= realDt;
            if (state && p === 'playing' && hudInRef.current <= 0) {
                hudInRef.current = HUD_SECONDS;
                setHud(hudSnapshot(state));
            }
        };

        const frame = (now: number) => {
            if (stage.contextLost) {
                lossesRef.current++;
                if (lossesRef.current >= MAX_LOSSES) {
                    endRun(false);
                    setFailure('lost');
                } else setCanvasKey((k) => k + 1);
                return;
            }
            // Asked for first, so one bad frame never freezes the game.
            raf = requestAnimationFrame(frame);
            try {
                draw(now);
                broken = 0;
            } catch (error) {
                if (broken++ === 0) console.error('Frontier Assault dropped a frame:', error);
                if (broken < MAX_BROKEN_FRAMES) return;
                cancelAnimationFrame(raf);
                endRun(false);
                setFailure('lost');
            }
        };
        raf = requestAnimationFrame(frame);
        const onHidden = () => stage.suspend(document.hidden);
        document.addEventListener('visibilitychange', onHidden);
        if (import.meta.env.DEV) {
            // The handle the screenshot scripts drive the game by.
            Object.assign(window, {
                __assault: { stage, stateRef, controls, phaseRef, audioRef, coachRef },
            });
        }
        return () => {
            cancelAnimationFrame(raf);
            window.clearTimeout(prepare);
            document.removeEventListener('visibilitychange', onHidden);
            observer.disconnect();
            controls.dispose();
            controlsRef.current = null;
            stage.dispose();
            stageRef.current = null;
        };
        // `reducedMotion` has an effect of its own above; the stage never restarts for it. Every
        // callback here is stable.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [canvasKey]);

    // The hangar shows the selected ship. Visual keys need the ship templates, which may arrive
    // after mount. The first enemies download once the player's own ship has.
    useEffect(() => {
        if (phase !== 'hangar' || !stageReady) return;
        const stage = stageRef.current;
        void stage?.showShip(toStage(pilot)).then(() => {
            if (stageRef.current === stage) stage.preloadCast(0);
        });
    }, [phase, stageReady, canvasKey, pilot, toStage]);

    useEffect(() => {
        window.addEventListener('pagehide', keepBest);
        return () => {
            window.removeEventListener('pagehide', keepBest);
            keepBest();
        };
    }, [keepBest]);

    // A reload for a stale chunk waits for the hangar, so it never ends a run.
    useEffect(() => holdChunkReload(phase !== 'hangar'), [phase]);
    useEffect(() => () => holdChunkReload(false), []);

    // ------------------------------------------------------------------------------- the window

    useEffect(() => {
        rootRef.current?.focus();
        const onGesture = () => {
            const state = stateRef.current;
            audioRef.current?.prime();
            // The soundtrack starts with the first press in the hangar.
            if (phaseRef.current === 'hangar') startMusic();
            // A press skips the rest of the ship's end.
            const dying = phaseRef.current === 'playing' && state?.stage === 'dead';
            if (dying && performance.now() - deadAtRef.current > SKIP_DEATH_MS) endRun(false);
        };
        window.addEventListener('pointerdown', onGesture, { passive: true });
        window.addEventListener('keydown', onGesture);
        return () => {
            window.removeEventListener('pointerdown', onGesture);
            window.removeEventListener('keydown', onGesture);
        };
    }, [endRun, startMusic]);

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

    const leaveTimerRef = useRef(0);
    // The browser's Back pauses a flight, and leaves from everywhere else. A run left in the
    // middle of a sector waits in the hangar as it was when the sector began.
    useEffect(() => {
        const entered = () => (window.history.state as { assault?: boolean } | null)?.assault;
        const enter = () => {
            if (entered()) return;
            window.history.pushState({ ...window.history.state, assault: true }, '');
        };
        window.clearTimeout(leaveTimerRef.current);
        enter();
        const onBack = () => {
            const p = phaseRef.current;
            if (p === 'playing' || p === 'warp') {
                pause();
                enter();
            } else onClose();
        };
        window.addEventListener('popstate', onBack);
        return () => {
            window.removeEventListener('popstate', onBack);
            // Closed by other means than Back, the game takes its own entry with it. A remount that
            // follows at once keeps the entry instead.
            leaveTimerRef.current = window.setTimeout(() => {
                if (entered()) window.history.back();
            });
        };
    }, [onClose, pause]);

    // Panels keep the Escape that is theirs, so what arrives here is the flight's or the hangar's.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || namingRef.current) return;
            const typing = e.target instanceof HTMLInputElement;
            const p = phaseRef.current;
            if (e.key === 'Escape') {
                if (p === 'playing') pause();
                else if (p === 'hangar' && !typing) onClose();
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

    if (failure) {
        return (
            <GameShell>
                <div className="absolute inset-0 flex items-center justify-center p-4">
                    <div className="card max-w-md space-y-4 text-center">
                        <p className="text-lg font-semibold">
                            {failure === 'lost'
                                ? 'The graphics stopped'
                                : 'Frontier Assault needs WebGL 2'}
                        </p>
                        <p className="text-sm text-theme-text-secondary">
                            {failure === 'lost'
                                ? 'Your browser took the 3D graphics away and could not bring them back. Your score was kept.'
                                : 'Your browser could not start 3D graphics. Turn on hardware acceleration or try another browser.'}
                        </p>
                        <Button onClick={onClose}>Close</Button>
                    </div>
                </div>
            </GameShell>
        );
    }

    const state = stateRef.current;
    const inRun = phase === 'playing' || phase === 'paused';
    const cardSector = card ? sectorAt(card.sector) : null;
    const bossShip = cardSector
        ? (templates.find((s) => s.name === cardSector.cast.boss.name) ?? null)
        : null;
    const shipName = pilot?.name ?? 'Neon Fighter';

    return (
        <GameShell busy={!stageReady}>
            <div ref={rootRef} tabIndex={-1} className="absolute inset-0 outline-none">
                <canvas
                    key={`canvas-${canvasKey}`}
                    ref={canvasRef}
                    className={`absolute inset-0 h-full w-full touch-none ${
                        phase === 'playing' && !touch ? 'cursor-none' : ''
                    }`}
                />
                {inRun && hud && (
                    <AssaultHud
                        hud={hud}
                        shipName={shipName}
                        touch={touch}
                        onAbility={() => controlsRef.current?.pressAbility()}
                        onRoll={() => controlsRef.current?.pressRoll()}
                        onPause={pause}
                        soundOn={soundOn}
                        onToggleSound={toggleSound}
                        hint={prompt}
                    />
                )}
                {inRun && <ScorePopups popups={popups} onDone={dropPopup} />}
                {phase === 'playing' && (
                    <LiveOverlay stage={stageRef} state={stateRef} prompt={prompt} />
                )}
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
                        fork={card.fork}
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
                    <SectorCleared
                        key={card.id}
                        name={cardSector.name}
                        bonus={card.bonus}
                        contract={card.contract}
                        seconds={card.seconds}
                    />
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
                        settings={settings}
                        onSettings={changeSettings}
                        touch={touch}
                        showHints={!learned}
                        resume={
                            storedRun && {
                                sector: storedRun.state.sector,
                                score: Math.floor(storedRun.state.score),
                            }
                        }
                        onResume={continueRun}
                        onDiscard={() => {
                            clearRun();
                            setStoredRun(null);
                        }}
                    />
                )}
                {phase === 'draft' && state && draft && (
                    <DraftPanel
                        choices={draft.choices}
                        owned={state.upgrades}
                        sectorName={sectorAt(state.sector).name}
                        nextName={sectorAt(state.sector + 1).name}
                        hull={Math.ceil(state.player.hull)}
                        maxHull={Math.round(state.player.maxHull)}
                        contractRare={draft.rare}
                        onPick={pickUpgrade}
                        onHover={hoverUpgrade}
                    />
                )}
                {phase === 'paused' && (
                    <PausePanel
                        onResume={resume}
                        onEndRun={() => endRun(true)}
                        soundOn={soundOn}
                        onToggleSound={toggleSound}
                        settings={settings}
                        onSettings={changeSettings}
                        touch={touch}
                    />
                )}
                {phase === 'over' && finished && (
                    <DebriefPanel
                        result={finished.result}
                        best={best}
                        isBest={verdict.isBest}
                        shipName={shipName}
                        insight={verdict.insight}
                        onRetry={launch}
                        onHangar={openHangar}
                        onQuit={onClose}
                        touch={touch}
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
                </p>
            </div>
        </GameShell>
    );
};

export default AssaultGame;
