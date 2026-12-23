import React, { memo, useEffect, useMemo, useRef } from 'react';
import { ABILITIES } from '../../../../utils/arcade/assault/abilities';
import { COMBO_PER_STEP, MULTIPLIER_MAX } from '../../../../utils/arcade/assault/constants';
import { CONTRACTS } from '../../../../utils/arcade/assault/contracts';
import { sectorAt, sectorLabel } from '../../../../utils/arcade/assault/sectors';
import type { AbilityKind, ContractKind } from '../../../../utils/arcade/assault/types';
import { Button } from '../../../ui/Button';
import { AbilityEmblem } from './AbilityEmblem';
import type { CoachGauge, CoachPrompt } from './coach';
import { CoachTag } from './CoachOverlay';
import { ContractEmblem, PatternEmblem } from './combatArt';
import { bossParts, type BossPart, type HudSnapshot } from './hudSnapshot';
import { Dial, KeyCap } from './OverlayParts';
import { cssHex, cssVars, useChangeCount, useReducedMotion, useStableCallback } from './overlay';
import { PATTERN_NAMES } from './patternNames';
import './assault.css';

/** Hull and shield points per segment of their bars. */
const POINTS_PER_SEGMENT = 10;
const SCORE_ROLL_MS = 260;
/** Ticks on the way to the next step of the multiplier. */
const COMBO_TICKS = 10;

/** The score, rolling up to its value outside React. */
const Score: React.FC<{ value: number }> = ({ value }) => {
    const ref = useRef<HTMLSpanElement>(null);
    const shown = useRef(value);
    const reduced = useReducedMotion();
    useEffect(() => {
        const write = (n: number) => {
            shown.current = n;
            if (ref.current) ref.current.textContent = Math.round(n).toLocaleString('en-US');
        };
        const from = shown.current;
        if (reduced || value <= from) {
            write(value);
            return;
        }
        const start = performance.now();
        let frame = 0;
        const tick = (now: number) => {
            const t = Math.min(1, (now - start) / SCORE_ROLL_MS);
            write(from + (value - from) * t);
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [value, reduced]);
    return <span ref={ref} className="assault-score" />;
};

interface ScoreBlockProps {
    score: number;
    multiplier: number;
    combo: number;
    comboLeft: number;
}

const ScoreBlock = memo<ScoreBlockProps>(({ score, multiplier, combo, comboLeft }) => {
    const ups = useChangeCount(multiplier, 'up');
    const downs = useChangeCount(multiplier, 'down');
    const toNext = multiplier >= MULTIPLIER_MAX ? 1 : (combo % COMBO_PER_STEP) / COMBO_PER_STEP;
    return (
        <div className="assault-score-block" data-tier={multiplier}>
            <div className="assault-multiplier" style={cssVars({ '--m': multiplier })}>
                {ups > 0 && <span key={`up${ups}`} className="assault-burst" />}
                {downs > 0 && <span key={`down${downs}`} className="assault-drop" />}
                <Dial value={comboLeft}>
                    <span key={ups} className={`assault-times ${ups > 0 ? 'assault-pop' : ''}`}>
                        <small>×</small>
                        {multiplier}
                    </span>
                </Dial>
            </div>
            <div className="assault-score-text">
                <Score value={score} />
                <span className="assault-chain" data-on={combo > 0 || undefined}>
                    <span className="assault-ticks" aria-hidden="true">
                        {Array.from({ length: COMBO_TICKS }, (_, i) => (
                            <i key={i} data-on={i < toNext * COMBO_TICKS || undefined} />
                        ))}
                    </span>
                    <span>
                        <b>{combo}</b> chain
                    </span>
                </span>
            </div>
        </div>
    );
});
ScoreBlock.displayName = 'ScoreBlock';

interface GaugeBarProps {
    kind: 'hull' | 'shield' | 'boss';
    value: number;
    max: number;
    segments: number;
}

/** A row of slanted segments. The part just lost lingers for a moment, and the bar flashes; not the
 *  boss's, as cannons take from it without a pause. */
const GaugeBar = memo<GaugeBarProps>(({ kind, value, max, segments }) => {
    const drops = useChangeCount(value, 'down');
    const scale = { transform: `scaleX(${max > 0 ? Math.min(1, value / max) : 0})` };
    return (
        <span className={`assault-bar assault-bar-${kind}`} style={cssVars({ '--n': segments })}>
            <i className="assault-bar-ghost" style={scale} />
            <i className="assault-bar-fill" style={scale} />
            {drops > 0 && kind !== 'boss' && <i key={drops} className="assault-bar-flash" />}
        </span>
    );
});
GaugeBar.displayName = 'GaugeBar';

interface VitalsProps {
    shipName: string;
    hull: number;
    maxHull: number;
    shield: number;
    maxShield: number;
}

/** Hull and shield. A hit the shield takes flashes cyan, one that reaches the hull red. */
const Vitals = memo<VitalsProps>(({ shipName, hull, maxHull, shield, maxShield }) => {
    const hullHits = useChangeCount(hull, 'down');
    const shieldHits = useChangeCount(shield, 'down');
    const left = maxHull > 0 ? hull / maxHull : 0;
    const state = left <= 0.25 ? 'critical' : left <= 0.5 ? 'hurt' : 'fine';
    return (
        <div
            className="assault-vitals"
            data-state={state}
            role="group"
            aria-label={`Hull ${hull} of ${maxHull}, shield ${shield} of ${maxShield}`}
        >
            {shieldHits > 0 && (
                <i key={`shield${shieldHits}`} className="assault-hurt" data-kind="shield" />
            )}
            {hullHits > 0 && (
                <i key={`hull${hullHits}`} className="assault-hurt" data-kind="hull" />
            )}
            <span
                key={hullHits}
                className={`assault-hull ${hullHits > 0 ? 'assault-hull-hit' : ''}`}
            >
                {hull}
            </span>
            <div className="assault-bars">
                <span className="assault-bars-label">
                    <span className="assault-ship-name">{shipName}</span>
                    <span className="assault-shield-value" data-empty={shield <= 0 || undefined}>
                        {shield > 0 ? `Shield ${shield}` : 'Shield down'}
                    </span>
                </span>
                <GaugeBar
                    kind="shield"
                    value={shield}
                    max={maxShield}
                    segments={Math.max(2, Math.round(maxShield / POINTS_PER_SEGMENT))}
                />
                <GaugeBar
                    kind="hull"
                    value={hull}
                    max={maxHull}
                    segments={Math.max(4, Math.round(maxHull / POINTS_PER_SEGMENT))}
                />
            </div>
        </div>
    );
});
Vitals.displayName = 'Vitals';

/** The keys of a gauge, under it. Touch screens press the gauge itself. */
const Keys: React.FC<{ names: readonly string[] }> = ({ names }) => (
    <span className="assault-keys">
        {names.map((name) => (
            <KeyCap key={name}>{name}</KeyCap>
        ))}
    </span>
);

interface MissilesProps {
    painted: number;
    slots: number;
    touch: boolean;
    hinted: boolean;
}

const Missiles = memo<MissilesProps>(({ painted, slots, touch, hinted }) => (
    <div
        className="assault-missiles"
        data-full={painted >= slots || undefined}
        data-hinted={hinted || undefined}
        role="img"
        aria-label={`${painted} of ${slots} missiles locked`}
    >
        <span className="assault-missile-rack">
            {Array.from({ length: slots }, (_, i) => (
                <svg
                    key={i}
                    viewBox="0 0 12 22"
                    data-on={i < painted || undefined}
                    aria-hidden="true"
                >
                    <path d="M6 1l4 6v9l1 4-5-2-5 2 1-4V7z" />
                </svg>
            ))}
        </span>
        {!touch && <Keys names={['mouse-left', 'Space']} />}
    </div>
));
Missiles.displayName = 'Missiles';

interface ControlProps {
    touch: boolean;
    className: string;
    label: string;
    disabled: boolean;
    hinted: boolean;
    onPress: () => void;
    children: React.ReactNode;
}

/** A gauge that is also its own button on touch screens, where it acts as the finger lands. */
const Control: React.FC<ControlProps> = ({
    touch,
    className,
    label,
    disabled,
    hinted,
    onPress,
    children,
}) =>
    touch ? (
        <button
            type="button"
            tabIndex={-1}
            className={`assault-control assault-touch ${className}`}
            data-hinted={hinted || undefined}
            aria-label={label}
            aria-disabled={disabled}
            onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onPress();
            }}
            onContextMenu={(e) => e.preventDefault()}
        >
            {children}
        </button>
    ) : (
        <div
            className={`assault-control ${className}`}
            data-hinted={hinted || undefined}
            role="img"
            aria-label={label}
        >
            {children}
        </div>
    );

interface RollGaugeProps {
    ready: number;
    counters: number;
    touch: boolean;
    hinted: boolean;
    onRoll: () => void;
}

const RollGauge = memo<RollGaugeProps>(({ ready, counters, touch, hinted, onRoll }) => {
    const readied = useChangeCount(ready >= 1 ? 1 : 0, 'up');
    const landed = useChangeCount(counters, 'up');
    return (
        <Control
            touch={touch}
            className={`assault-roll ${ready >= 1 ? 'assault-is-ready' : ''}`}
            label="Barrel roll"
            disabled={ready < 1}
            hinted={hinted}
            onPress={onRoll}
        >
            <span className="assault-control-dial">
                {readied > 0 && <i key={`ready${readied}`} className="assault-ping" />}
                {landed > 0 && (
                    <i key={`counter${landed}`} className="assault-ping" data-counter="true" />
                )}
                <Dial value={ready}>
                    <svg
                        viewBox="0 0 64 64"
                        aria-hidden="true"
                        className="assault-roll-icon"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <path d="M12 27a21 21 0 0 1 38-6M52 37a21 21 0 0 1-38 6" />
                        <path d="M52 9l-1 13-13-2M12 55l1-13 13 2" />
                        <path d="M32 24l9 14H23z" fill="currentColor" strokeWidth="2" />
                    </svg>
                </Dial>
                {landed > 0 && (
                    <span key={landed} className="assault-counter" aria-hidden="true">
                        Counter
                    </span>
                )}
            </span>
            {touch ? (
                <span className="assault-control-name">Roll</span>
            ) : (
                <Keys names={['mouse-right', 'Q']} />
            )}
        </Control>
    );
});
RollGauge.displayName = 'RollGauge';

interface AbilityGaugeProps {
    kind: AbilityKind;
    charge: number;
    left: number;
    touch: boolean;
    hinted: boolean;
    onAbility: () => void;
}

const AbilityGauge = memo<AbilityGaugeProps>(({ kind, charge, left, touch, hinted, onAbility }) => {
    const active = left > 0;
    const ready = !active && charge >= 1;
    const { name } = ABILITIES[kind];
    return (
        <Control
            touch={touch}
            className={`assault-ability assault-ability-${kind} ${ready ? 'assault-is-ready' : ''} ${
                active ? 'assault-is-active' : ''
            }`}
            label={ready ? `${name}, ready` : name}
            disabled={!ready}
            hinted={hinted}
            onPress={onAbility}
        >
            {ready && (
                <span className="assault-eruption" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                </span>
            )}
            <Dial value={active ? left : charge}>
                <AbilityEmblem kind={kind} className="assault-ability-icon" />
            </Dial>
            <span className="assault-control-foot">
                {!touch && <KeyCap>E</KeyCap>}
                <span className="assault-control-name">
                    {active ? 'Active' : ready ? 'Ready' : `${Math.floor(charge * 100)}%`}
                </span>
            </span>
        </Control>
    );
});
AbilityGauge.displayName = 'AbilityGauge';

/** Announces a full charge over the gauge, again and again until it is used. */
const ReadyCall = memo<{ kind: AbilityKind; touch: boolean }>(({ kind, touch }) => (
    <div className={`assault-ready-call assault-ability-${kind}`} role="status">
        {!touch && <KeyCap>E</KeyCap>}
        <span>
            <b>{ABILITIES[kind].name}</b> ready
        </span>
    </div>
));
ReadyCall.displayName = 'ReadyCall';

interface IconButtonProps {
    label: string;
    onPress: () => void;
    children: React.ReactNode;
}

/**
 * Pause and sound. A finger presses them as it lands, as no click follows a second finger while the
 * first one steers; the click that does follow a lone finger is held back. The press must not steer
 * the ship, nor take the focus: Space would then press the button.
 */
const IconButton: React.FC<IconButtonProps> = ({ label, onPress, children }) => (
    <Button
        type="button"
        variant="secondary"
        tabIndex={-1}
        className="assault-btn assault-icon-button"
        aria-label={label}
        onPointerDown={(e) => {
            e.stopPropagation();
            if (e.pointerType === 'touch') onPress();
        }}
        onTouchEnd={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPress}
    >
        <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {children}
        </svg>
    </Button>
);

interface ProgressProps {
    sector: number;
    wave: number;
    waves: number;
    atBoss: boolean;
    soundOn: boolean;
    onPause: () => void;
    onToggleSound: () => void;
}

const Progress = memo<ProgressProps>((props) => {
    const { sector, wave, waves, atBoss, soundOn, onPause, onToggleSound } = props;
    return (
        <div className="assault-progress">
            <div className="assault-progress-text">
                <span className="assault-sector-name">{sectorAt(sector).name}</span>
                <span className="assault-wave-text">
                    <span className="assault-sector-label">{sectorLabel(sector)} · </span>
                    {atBoss ? 'Boss' : `Wave ${Math.max(1, wave)}/${waves}`}
                </span>
                <span className="assault-waves" aria-hidden="true">
                    {Array.from({ length: waves }, (_, i) => (
                        <i
                            key={i}
                            data-on={i < wave || undefined}
                            data-now={(!atBoss && i === wave - 1) || undefined}
                        />
                    ))}
                    <b data-on={atBoss || undefined} />
                </span>
            </div>
            <div className="assault-buttons">
                <IconButton
                    label={soundOn ? 'Turn sound off' : 'Turn sound on'}
                    onPress={onToggleSound}
                >
                    <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z" fill="currentColor" />
                    <path
                        d={
                            soundOn
                                ? 'M15 9.2a4 4 0 0 1 0 5.6M17.5 6.5a7.5 7.5 0 0 1 0 11'
                                : 'M15.5 9.5l5 5M20.5 9.5l-5 5'
                        }
                    />
                </IconButton>
                <IconButton label="Pause" onPress={onPause}>
                    <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none" />
                </IconButton>
            </div>
        </div>
    );
});
Progress.displayName = 'Progress';

/** The contract flown: what it pays, and what it costs. */
const ContractChip = memo<{ kind: ContractKind }>(({ kind }) => {
    const { name, description, score } = CONTRACTS[kind];
    return (
        <div className="assault-contract" role="status">
            <span className="assault-contract-head">
                <ContractEmblem kind={kind} />
                {name}
                <b>×{score}</b>
            </span>
            <span className="assault-contract-rule">{description}</span>
        </div>
    );
});
ContractChip.displayName = 'ContractChip';

/** One of the boss's weapons. It is drawn as two halves, which spring apart when it is destroyed. */
const BossWeapon = memo<BossPart>(({ pattern, standing }) => (
    <span className="assault-part" data-standing={standing || undefined}>
        <span className="assault-part-plate">
            {[0, 1].map((half) => (
                <i key={half} data-half={half}>
                    <PatternEmblem pattern={pattern} />
                </i>
            ))}
            {!standing && <i className="assault-part-flash" />}
        </span>
        <span className="assault-part-name">{PATTERN_NAMES[pattern]}</span>
    </span>
));
BossWeapon.displayName = 'BossWeapon';

interface BossBarProps {
    name: string;
    hp: number;
    parts: string;
    enraged: boolean;
}

const BossBar = memo<BossBarProps>(({ name, hp, parts, enraged }) => {
    const weapons = useMemo(() => bossParts(parts), [parts]);
    const standing = weapons.filter((w) => w.standing);
    const shielded = standing.length > 0;
    const state = shielded ? 'Shielded: destroy its weapons' : enraged ? 'Enraged' : 'Core exposed';
    return (
        <div
            className="assault-boss"
            data-enraged={enraged || undefined}
            data-shielded={shielded || undefined}
            role="group"
            aria-label={
                shielded
                    ? `${name}, shielded by ${standing.length} weapons: ${standing
                          .map((w) => PATTERN_NAMES[w.pattern])
                          .join(', ')}`
                    : `${name}, ${Math.round(hp * 100)}% hull`
            }
        >
            <div className="assault-boss-head">
                <span className="assault-boss-name">{name}</span>
                <span key={state} className="assault-boss-state">
                    {state}
                </span>
            </div>
            <div className="assault-boss-bar">
                <GaugeBar kind="boss" value={hp} max={1} segments={24} />
            </div>
            <div className="assault-parts" aria-hidden="true">
                {weapons.map((w) => (
                    <BossWeapon key={w.pattern} {...w} />
                ))}
            </div>
        </div>
    );
});
BossBar.displayName = 'BossBar';

interface AssaultHudProps {
    hud: HudSnapshot;
    shipName: string;
    /** The last pointer used was a finger: the ability and roll gauges are thumb buttons in the
     *  bottom corners. */
    touch: boolean;
    onAbility: () => void;
    onRoll: () => void;
    onPause: () => void;
    soundOn: boolean;
    onToggleSound: () => void;
    /** The coach's current hint. Its gauge lights up, and carries it when it does not hang by the
     *  ship. */
    hint?: CoachPrompt | null;
}

/** The flight HUD. It steps aside once the ship is gone, and while a boss is announced, when only
 *  its pause and sound buttons stay. */
export const AssaultHud: React.FC<AssaultHudProps> = ({
    hud,
    shipName,
    touch,
    soundOn,
    hint = null,
    ...on
}) => {
    const { boss } = hud;
    const onAbility = useStableCallback(on.onAbility);
    const onRoll = useStableCallback(on.onRoll);
    const onPause = useStableCallback(on.onPause);
    const onToggleSound = useStableCallback(on.onToggleSound);
    const hinted = (gauge: CoachGauge) => hint?.gauge === gauge && !hint.done;
    const tagAt = (gauge: CoachGauge) =>
        hint?.at === 'gauge' && hint.gauge === gauge ? hint : null;
    const abilityTag = tagAt('ability');
    const bossTag = tagAt('boss');
    const abilityReady = hud.charge >= 1 && hud.abilityLeft <= 0;
    return (
        <div
            className="assault-ui assault-hud"
            data-stage={hud.stage}
            data-touch={touch || undefined}
            data-dark={hud.blackout || undefined}
            style={cssVars({ '--accent': cssHex(sectorAt(hud.sector).accent) })}
        >
            <div className="assault-shade" aria-hidden="true" />
            <ScoreBlock
                score={hud.score}
                multiplier={hud.multiplier}
                combo={hud.combo}
                comboLeft={hud.comboLeft}
            />
            <Progress
                sector={hud.sector}
                wave={hud.wave}
                waves={hud.waves}
                atBoss={hud.stage !== 'waves'}
                soundOn={soundOn}
                onPause={onPause}
                onToggleSound={onToggleSound}
            />
            {hud.contract && <ContractChip key={hud.contract} kind={hud.contract} />}
            {boss && <BossBar {...boss} />}
            {boss && bossTag && (
                <div key={bossTag.id} className="assault-boss-coach" role="status">
                    <CoachTag prompt={bossTag} />
                </div>
            )}
            <Vitals
                shipName={shipName}
                hull={hud.hull}
                maxHull={hud.maxHull}
                shield={hud.shield}
                maxShield={hud.maxShield}
            />
            <div className="assault-arsenal">
                {abilityTag ? (
                    <div key={abilityTag.id} className="assault-ability-coach" role="status">
                        <CoachTag prompt={abilityTag} />
                    </div>
                ) : (
                    abilityReady && <ReadyCall kind={hud.ability} touch={touch} />
                )}
                <Missiles
                    painted={hud.painted}
                    slots={hud.lockSlots}
                    touch={touch}
                    hinted={hinted('missiles')}
                />
                <RollGauge
                    ready={hud.rollReady}
                    counters={hud.counters}
                    touch={touch}
                    hinted={hinted('roll')}
                    onRoll={onRoll}
                />
                <AbilityGauge
                    kind={hud.ability}
                    charge={hud.charge}
                    left={hud.abilityLeft}
                    touch={touch}
                    hinted={hinted('ability')}
                    onAbility={onAbility}
                />
            </div>
        </div>
    );
};
