import React, { memo, useEffect, useRef } from 'react';
import { ABILITIES } from '../../../../utils/arcade/assault/abilities';
import { NODE_COUNT } from '../../../../utils/arcade/assault/boss';
import { COMBO_PER_STEP, MULTIPLIER_MAX } from '../../../../utils/arcade/assault/constants';
import { sectorAt, sectorLabel } from '../../../../utils/arcade/assault/sectors';
import type { AbilityKind } from '../../../../utils/arcade/assault/types';
import { Button } from '../../../ui/Button';
import { AbilityEmblem } from './AbilityEmblem';
import type { HudSnapshot } from './hudSnapshot';
import { Dial, KeyCap } from './OverlayParts';
import { cssHex, cssVars, useChangeCount, useReducedMotion, useStableCallback } from './overlay';
import './assault.css';

/** Hull and shield points per segment of their bars. */
const POINTS_PER_SEGMENT = 10;
const SCORE_ROLL_MS = 260;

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
    const toNext = multiplier >= MULTIPLIER_MAX ? COMBO_PER_STEP : combo % COMBO_PER_STEP;
    return (
        <div className="assault-score-block" data-tier={multiplier}>
            <div className="assault-multiplier" style={cssVars({ '--m': multiplier })}>
                {ups > 0 && <span key={`burst${ups}`} className="assault-burst" />}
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
                        {Array.from({ length: COMBO_PER_STEP }, (_, i) => (
                            <i key={i} data-on={i < toNext || undefined} />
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

/** A row of slanted segments. The part just lost lingers for a moment, and the bar flashes. */
const GaugeBar = memo<GaugeBarProps>(({ kind, value, max, segments }) => {
    const drops = useChangeCount(value, 'down');
    const scale = { transform: `scaleX(${max > 0 ? Math.min(1, value / max) : 0})` };
    return (
        <span className={`assault-bar assault-bar-${kind}`} style={cssVars({ '--n': segments })}>
            <i className="assault-bar-ghost" style={scale} />
            <i className="assault-bar-fill" style={scale} />
            {drops > 0 && <i key={drops} className="assault-bar-flash" />}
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

const Vitals = memo<VitalsProps>(({ shipName, hull, maxHull, shield, maxShield }) => {
    const drops = useChangeCount(hull, 'down');
    const left = maxHull > 0 ? hull / maxHull : 0;
    const state = left <= 0.25 ? 'critical' : left <= 0.5 ? 'hurt' : 'fine';
    return (
        <div
            className="assault-vitals"
            data-state={state}
            role="group"
            aria-label={`Hull ${hull} of ${maxHull}, shield ${shield} of ${maxShield}`}
        >
            <span key={drops} className={`assault-hull ${drops > 0 ? 'assault-hull-hit' : ''}`}>
                {hull}
            </span>
            <div className="assault-bars">
                <span className="assault-bars-label">
                    <span className="assault-ship-name">{shipName}</span>
                    <span className="assault-shield-value" data-empty={shield <= 0 || undefined}>
                        Shield {shield}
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

const Missiles = memo<{ painted: number; slots: number }>(({ painted, slots }) => (
    <div
        className="assault-missiles"
        data-full={painted >= slots || undefined}
        role="img"
        aria-label={`${painted} of ${slots} missiles locked`}
    >
        {Array.from({ length: slots }, (_, i) => (
            <svg key={i} viewBox="0 0 12 22" data-on={i < painted || undefined} aria-hidden="true">
                <path d="M6 1l4 6v9l1 4-5-2-5 2 1-4V7z" />
            </svg>
        ))}
    </div>
));
Missiles.displayName = 'Missiles';

interface ControlProps {
    touch: boolean;
    className: string;
    label: string;
    disabled: boolean;
    onPress: () => void;
    children: React.ReactNode;
}

/** A gauge that is also its own button on touch screens, where it acts as the finger lands. */
const Control: React.FC<ControlProps> = ({
    touch,
    className,
    label,
    disabled,
    onPress,
    children,
}) =>
    touch ? (
        <button
            type="button"
            className={`assault-control assault-touch ${className}`}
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
        <div className={`assault-control ${className}`} role="img" aria-label={label}>
            {children}
        </div>
    );

const RollGauge = memo<{ ready: number; touch: boolean; onRoll: () => void }>(
    ({ ready, touch, onRoll }) => (
        <Control
            touch={touch}
            className={`assault-roll ${ready >= 1 ? 'assault-is-ready' : ''}`}
            label="Barrel roll"
            disabled={ready < 1}
            onPress={onRoll}
        >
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
            {touch ? <span className="assault-control-name">Roll</span> : <KeyCap>Shift</KeyCap>}
        </Control>
    )
);
RollGauge.displayName = 'RollGauge';

interface AbilityGaugeProps {
    kind: AbilityKind;
    charge: number;
    left: number;
    touch: boolean;
    onAbility: () => void;
}

const AbilityGauge = memo<AbilityGaugeProps>(({ kind, charge, left, touch, onAbility }) => {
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
            <span className="assault-control-name">
                {active ? 'Active' : ready ? 'Ready' : `${Math.floor(charge * 100)}%`}
            </span>
            {!touch && <KeyCap>E</KeyCap>}
        </Control>
    );
});
AbilityGauge.displayName = 'AbilityGauge';

interface IconButtonProps {
    label: string;
    onPress: () => void;
    children: React.ReactNode;
}

const IconButton: React.FC<IconButtonProps> = ({ label, onPress, children }) => (
    <Button
        type="button"
        variant="secondary"
        className="assault-btn assault-icon-button"
        aria-label={label}
        // The press must not steer the ship, nor take the focus: Space would then press the button.
        onPointerDown={(e) => e.stopPropagation()}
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

interface BossBarProps {
    name: string;
    title: string;
    hp: number;
    nodes: number;
    enraged: boolean;
}

const BossBar = memo<BossBarProps>(({ name, title, hp, nodes, enraged }) => (
    <div
        className="assault-boss"
        data-enraged={enraged || undefined}
        data-shielded={nodes > 0 || undefined}
        role="group"
        aria-label={`${name}, ${Math.round(hp * 100)}% hull, ${nodes} nodes left`}
    >
        <div className="assault-boss-head">
            <span className="assault-boss-name">{name}</span>
            <span className="assault-boss-title">{enraged ? 'Enraged' : title}</span>
            <span className="assault-nodes" aria-hidden="true">
                {Array.from({ length: NODE_COUNT }, (_, i) => (
                    <i key={i} data-on={i < nodes || undefined} />
                ))}
            </span>
        </div>
        <div className="assault-boss-bar">
            <GaugeBar kind="boss" value={hp} max={1} segments={24} />
        </div>
        {nodes > 0 && <span className="assault-boss-hint">Shielded: destroy the nodes</span>}
    </div>
));
BossBar.displayName = 'BossBar';

interface AssaultHudProps {
    hud: HudSnapshot;
    shipName: string;
    /** Turns the ability and roll gauges into thumb buttons in the bottom corners. */
    touch: boolean;
    onAbility: () => void;
    onRoll: () => void;
    onPause: () => void;
    soundOn: boolean;
    onToggleSound: () => void;
}

/** The flight HUD. It steps aside once the ship is gone, and while a boss is announced, when only
 *  its pause and sound buttons stay. */
export const AssaultHud: React.FC<AssaultHudProps> = ({ hud, shipName, touch, soundOn, ...on }) => {
    const { boss } = hud;
    const onAbility = useStableCallback(on.onAbility);
    const onRoll = useStableCallback(on.onRoll);
    const onPause = useStableCallback(on.onPause);
    const onToggleSound = useStableCallback(on.onToggleSound);
    return (
        <div
            className="assault-ui assault-hud"
            data-stage={hud.stage}
            data-touch={touch || undefined}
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
            {boss && <BossBar {...boss} />}
            <Vitals
                shipName={shipName}
                hull={hud.hull}
                maxHull={hud.maxHull}
                shield={hud.shield}
                maxShield={hud.maxShield}
            />
            <div className="assault-arsenal">
                <Missiles painted={hud.painted} slots={hud.lockSlots} />
                <RollGauge ready={hud.rollReady} touch={touch} onRoll={onRoll} />
                <AbilityGauge
                    kind={hud.ability}
                    charge={hud.charge}
                    left={hud.abilityLeft}
                    touch={touch}
                    onAbility={onAbility}
                />
            </div>
        </div>
    );
};
