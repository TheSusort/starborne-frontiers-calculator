import React, { useMemo, useState } from 'react';
import { Ship } from '../../../types/ship';
import { Checkbox } from '../../ui/Checkbox';
import { Input } from '../../ui/Input';
import { AlertPulse } from '../../ui/AlertPulse';
import { ResultCrown, type CrownFigure } from '../../ui/ResultCrown';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { ShipSelector } from '../../ship/ShipSelector';
import { ModifierList } from '../ModifierList';
import { useCountUp } from '../../../hooks/useCountUp';
import { useShipsData } from '../../../hooks/useShipsData';
import { useInventory } from '../../../contexts/InventoryProvider';
import { useEngineeringStats } from '../../../hooks/useEngineeringStats';
import { calculateTotalStats } from '../../../utils/ship/statsCalculator';
import { parseSkillDamage } from '../../../utils/skillTextParser';
import { formatCount } from '../../../utils/calculators/damageDeconstruction';
import {
    CRIT_DAMAGE_CAP,
    DefendedHit,
    DefenderDeconstructionForm,
    DefenderSolveCard,
    deconstructDefendedHit,
} from '../../../utils/calculators/defenderDeconstruction';
import { QuietPrompt, SectionHeading, SidebarHeading } from './DeconstructionHeadings';
import { type AttackerPick, type AttackerSkill } from './attackerPick';
import { DefenderTradeOffChart } from './DefenderTradeOffChart';
import { AttackerShipSearch } from './AttackerShipSearch';

type FormChange = <K extends keyof DefenderDeconstructionForm>(
    key: K,
    value: DefenderDeconstructionForm[K]
) => void;

const SKILL_OPTIONS = [
    { value: 'active', label: 'Active' },
    { value: 'charged', label: 'Charged' },
] as const;

const parsedSkill = (ship: Ship, skill: AttackerSkill) =>
    parseSkillDamage((skill === 'active' ? ship.activeSkillText : ship.chargeSkillText) ?? '');

export const DefenderDeconstructionSidebar: React.FC<{
    form: DefenderDeconstructionForm;
    onChange: FormChange;
    pick: AttackerPick;
    onPickChange: (pick: AttackerPick) => void;
}> = ({ form, onChange: set, pick, onPickChange }) => {
    const { ships } = useShipsData();
    const { getGearPiece } = useInventory();
    const { getEngineeringStatsForShipType } = useEngineeringStats();
    const [ownShip, setOwnShip] = useState<Ship | null>(null);

    const attacker = useMemo(
        () => ships.find((s) => s.name === pick.shipName) ?? null,
        [ships, pick.shipName]
    );

    const selectOwnShip = (ship: Ship) => {
        setOwnShip(ship);
        const engineeringStats = ship.type ? getEngineeringStatsForShipType(ship.type) : undefined;
        const { final } = calculateTotalStats(
            ship.baseStats,
            ship.equipment || {},
            getGearPiece,
            ship.refits,
            ship.implants,
            engineeringStats,
            ship.id
        );
        set('defense', Math.round(final.defence));
    };

    // A parse of 0 leaves the field as it was.
    const applySkill = (ship: Ship, skill: AttackerSkill) => {
        const parsed = parsedSkill(ship, skill);
        if (parsed > 0) set('skillAttackPercent', parsed);
        onPickChange({ shipName: ship.name, skill, fromSkill: parsed > 0 });
    };

    return (
        <>
            <div className="space-y-3">
                <div className="space-y-1.5">
                    <Input
                        label="Observed hit"
                        type="number"
                        value={form.observedHit}
                        className="border-primary bg-primary/5 font-numeric text-xl font-semibold tabular-nums"
                        onChange={(e) => set('observedHit', Number(e.target.value))}
                    />
                    <p className="text-[0.6875rem] text-theme-text-secondary">
                        The number you saw in the battle log
                    </p>
                </div>
                <Checkbox
                    label="The hit was a crit"
                    checked={form.observedIsCrit}
                    onChange={(checked) => set('observedIsCrit', checked)}
                />
                {form.observedIsCrit && (
                    <div className="space-y-1.5">
                        <Input
                            label="Non-crit hit (same skill)"
                            type="number"
                            value={form.nonCritHit}
                            className="font-numeric tabular-nums"
                            onChange={(e) => set('nonCritHit', Number(e.target.value))}
                        />
                        <p className="text-[0.6875rem] text-theme-text-secondary">
                            Optional. A hit from the same skill that did not crit pins down attack
                            and crit damage.
                        </p>
                    </div>
                )}
            </div>

            <div className="space-y-3">
                <SidebarHeading dot="bg-red-400">You</SidebarHeading>
                <ShipSelector selected={ownShip} onSelect={selectOwnShip} variant="compact" />
                <Input
                    label="Defence"
                    type="number"
                    value={form.defense}
                    className="font-numeric tabular-nums"
                    onChange={(e) => set('defense', Number(e.target.value))}
                />
                <ModifierList
                    title="Defence buffs/debuffs %"
                    helpText="Positive = defence buff, negative = debuff (Defense Down 2 = -20)."
                    value={form.defenseBuffs}
                    onChange={(v) => set('defenseBuffs', v)}
                />
                <ModifierList
                    title="Incoming damage %"
                    helpText="Negative = damage reduction (-45), positive = amplification."
                    value={form.incomingDamageBuffs}
                    onChange={(v) => set('incomingDamageBuffs', v)}
                />
                <div className="space-y-1.5">
                    <Input
                        label="Crit damage reduction %"
                        type="number"
                        value={form.critDamageReduction}
                        className="font-numeric tabular-nums"
                        onChange={(e) => set('critDamageReduction', Number(e.target.value))}
                    />
                    <p className="text-[0.6875rem] text-theme-text-secondary">
                        Less damage from crits only, such as Hardened&apos;s 5% per set.
                    </p>
                </div>
            </div>

            <div className="space-y-3">
                <SidebarHeading dot="bg-blue-400">Attacker</SidebarHeading>
                <AttackerShipSearch
                    ships={ships}
                    selected={attacker}
                    onSelect={(ship) => applySkill(ship, pick.skill)}
                    onClear={() => onPickChange({ ...pick, shipName: null, fromSkill: false })}
                />
                {attacker && (
                    <SegmentedControl
                        label="Skill used"
                        size="sm"
                        value={pick.skill}
                        options={SKILL_OPTIONS}
                        onChange={(v) => applySkill(attacker, v as AttackerSkill)}
                    />
                )}
                <div className="grid grid-cols-2 gap-3">
                    <Input
                        label="Skill %"
                        type="number"
                        value={form.skillAttackPercent}
                        hint={pick.fromSkill ? 'from skill' : undefined}
                        className="font-numeric tabular-nums"
                        onChange={(e) => {
                            set('skillAttackPercent', Number(e.target.value));
                            if (pick.fromSkill) onPickChange({ ...pick, fromSkill: false });
                        }}
                    />
                    <Input
                        label="Assumed defence pen %"
                        type="number"
                        value={form.defensePenetration}
                        className="font-numeric tabular-nums"
                        onChange={(e) => set('defensePenetration', Number(e.target.value))}
                    />
                </div>
                <p className="text-[0.6875rem] text-theme-text-secondary">
                    Their pen is a guess: you cannot see it. Leave it at 0 if unsure; real pen means
                    the attacker&apos;s attack is lower than shown.
                </p>
                <ModifierList
                    title="Attack buffs/debuffs %"
                    value={form.attackBuffs}
                    onChange={(v) => set('attackBuffs', v)}
                />
                <ModifierList
                    title="Outgoing damage %"
                    value={form.outgoingDamageBuffs}
                    onChange={(v) => set('outgoingDamageBuffs', v)}
                />
            </div>
        </>
    );
};

export const DefenderDeconstructionResults: React.FC<{
    form: DefenderDeconstructionForm;
    pick: AttackerPick;
}> = ({ form, pick }) => {
    const { ships } = useShipsData();
    const attacker = useMemo(
        () => ships.find((s) => s.name === pick.shipName) ?? null,
        [ships, pick.shipName]
    );
    const baseAttack = attacker?.baseStats.attack;
    const hit = useMemo(() => deconstructDefendedHit(form, baseAttack), [form, baseAttack]);
    return <Results hit={hit} baseAttack={baseAttack} />;
};

const crownFor = (hit: Extract<DefendedHit, { state: 'ok' }>) => {
    const reduction: CrownFigure = {
        label: 'Damage reduction',
        value: `${hit.damageReduction.toFixed(2)}%`,
    };
    if (hit.kind === 'crit-only') {
        return {
            value: hit.critProduct ?? 0,
            caption: 'Attack × crit multiplier',
            sub: 'a crit alone cannot split attack from crit damage; see the trade-off below',
            figures: [
                reduction,
                ...(hit.maxCritDamage !== undefined && hit.maxCritDamage < CRIT_DAMAGE_CAP
                    ? [
                          {
                              label: 'At most',
                              value: `${hit.maxCritDamage.toFixed(0)}% crit damage`,
                          },
                      ]
                    : []),
            ],
        };
    }
    const figures: CrownFigure[] = [reduction];
    if (hit.critDamage !== undefined) {
        figures.unshift({ label: 'Crit damage', value: `${hit.critDamage.toFixed(1)}%` });
    }
    return {
        value: hit.attack ?? 0,
        caption: 'Attacker attack, estimated',
        sub: 'assuming the pen and buffs you entered',
        figures,
    };
};

const Results: React.FC<{ hit: DefendedHit; baseAttack?: number }> = ({ hit, baseAttack }) => {
    const headline = useCountUp(hit.state === 'ok' ? (crownFor(hit).value ?? 0) : 0);

    if (hit.state === 'incomplete')
        return <QuietPrompt testId="deconstruction-prompt" text="Fill in the skill %" />;
    if (hit.state === 'no-observed')
        return <QuietPrompt testId="deconstruction-prompt" text="Enter the hit you took" />;
    if (hit.state === 'invalid-modifiers')
        return (
            <div
                className="space-y-2 border border-red-400/60 bg-red-400/5 px-5 py-4"
                data-testid="deconstruction-error"
                role="alert"
            >
                <AlertPulse>Those modifiers leave nothing to work back from</AlertPulse>
                <p className="text-sm text-theme-text-secondary">
                    Attack and outgoing damage debuffs must each add up to more than −100%.
                </p>
            </div>
        );
    if (hit.state === 'noncrit-too-big')
        return (
            <div
                className="space-y-2 border border-red-400/60 bg-red-400/5 px-5 py-4"
                data-testid="deconstruction-error"
                role="alert"
            >
                <AlertPulse>These can&apos;t be the same skill</AlertPulse>
                <p className="text-sm text-theme-text-secondary">
                    The non-crit hit (
                    <span className="font-numeric tabular-nums text-theme-text">
                        {formatCount(hit.nonCrit)}
                    </span>
                    ) is not below the crit hit (
                    <span className="font-numeric tabular-nums text-theme-text">
                        {formatCount(hit.observed)}
                    </span>
                    ). A crit always hits harder than a non-crit of the same skill.
                </p>
            </div>
        );

    const crown = crownFor(hit);
    const showChart = hit.critProduct !== undefined;
    return (
        <>
            <ResultCrown
                testId="deconstruction-crown-value"
                value={formatCount(headline)}
                valueClassName="text-[clamp(3rem,8vw,5rem)]"
                caption={crown.caption}
                sub={crown.sub}
                figures={crown.figures}
                alert={
                    <>
                        {hit.kind === 'two-hit' && (
                            <p className="text-xs text-theme-text-secondary">
                                The crit damage comes straight from the ratio of the two hits, so it
                                needs no defence or pen assumptions.
                            </p>
                        )}
                        {hit.belowBaseAttack && (
                            <p
                                className="text-xs text-red-300"
                                data-testid="below-base-warning"
                                role="alert"
                            >
                                This is probably too low for that ship: its level 60 attack is{' '}
                                {formatCount(baseAttack ?? 0)}. Check for a missing defence buff or
                                damage reduction on you, a debuff on the attacker, or a lower skill
                                %.
                            </p>
                        )}
                    </>
                }
            />

            {showChart && hit.critProduct !== undefined && (
                <section aria-labelledby="tradeoff-title" className="space-y-3">
                    <SectionHeading id="tradeoff-title" dot="bg-primary">
                        Attack against crit damage
                    </SectionHeading>
                    <DefenderTradeOffChart
                        critProduct={hit.critProduct}
                        baseAttack={baseAttack}
                        solved={
                            hit.kind === 'two-hit' &&
                            hit.attack !== undefined &&
                            hit.critDamage !== undefined
                                ? { attack: hit.attack, critDamage: hit.critDamage }
                                : undefined
                        }
                    />
                </section>
            )}

            <section aria-labelledby="hit-solve-title" className="space-y-3">
                <SectionHeading id="hit-solve-title" dot="bg-red-400">
                    Back to their attack
                </SectionHeading>
                <SolveChain cards={hit.solve} />
                <p className="text-xs text-theme-text-secondary">
                    This is an estimate from an approximation of the damage reduction.
                </p>
            </section>
        </>
    );
};

const formatCard = (card: DefenderSolveCard) =>
    card.key === 'reduction' ? `${card.value.toFixed(2)}%` : formatCount(card.value);

const SolveChain: React.FC<{ cards: DefenderSolveCard[] }> = ({ cards }) => (
    <ol className="grid grid-cols-2 gap-px md:grid-flow-col md:auto-cols-fr">
        {cards.map((card, i) => {
            const last = i === cards.length - 1;
            return (
                <li
                    key={card.key}
                    className={`relative border px-3 py-3 ${
                        last ? 'border-primary/60 bg-primary/10' : 'border-dark-border bg-dark/50'
                    }`}
                >
                    <div className="text-[0.6875rem] uppercase tracking-[0.14em] text-theme-text-secondary">
                        {card.label}
                    </div>
                    <div
                        className={`mt-1 font-numeric text-xl font-semibold tabular-nums ${last ? 'text-primary' : 'text-theme-text'}`}
                    >
                        {formatCard(card)}
                    </div>
                    <div className="mt-1.5 font-numeric text-[0.6875rem] tabular-nums text-theme-text-secondary">
                        {card.op}
                    </div>
                </li>
            );
        })}
    </ol>
);
