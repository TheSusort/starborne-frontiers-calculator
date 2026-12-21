import React, { useMemo } from 'react';
import { Checkbox } from '../../ui/Checkbox';
import { Input } from '../../ui/Input';
import { AlertPulse } from '../../ui/AlertPulse';
import { ResultCrown } from '../../ui/ResultCrown';
import { WaterfallLadder, WaterfallRow } from '../../ui/charts/WaterfallLadder';
import { ModifierList } from '../ModifierList';
import { useCountUp } from '../../../hooks/useCountUp';
import {
    DamageDeconstructionForm,
    Deconstruction,
    deconstructHit,
    formatCount,
    HitStep,
    SolveCard,
} from '../../../utils/calculators/damageDeconstruction';
import { QuietPrompt, SectionHeading, SidebarHeading } from './DeconstructionHeadings';

type FormChange = <K extends keyof DamageDeconstructionForm>(
    key: K,
    value: DamageDeconstructionForm[K]
) => void;

export const AttackerDeconstructionSidebar: React.FC<{
    form: DamageDeconstructionForm;
    onChange: FormChange;
}> = ({ form, onChange: set }) => (
    <>
        <div className="space-y-1.5">
            <Input
                label="Observed hit"
                type="number"
                value={form.actualDamage}
                className="border-primary bg-primary/5 font-numeric text-xl font-semibold tabular-nums"
                onChange={(e) => set('actualDamage', Number(e.target.value))}
            />
            <p className="text-[0.6875rem] text-theme-text-secondary">
                The number you saw in the battle log
            </p>
        </div>

        <div className="space-y-3">
            <SidebarHeading dot="bg-blue-400">Attacker</SidebarHeading>
            <div className="grid grid-cols-2 gap-3">
                <Input
                    label="Attack"
                    type="number"
                    value={form.shipAttack}
                    className="font-numeric tabular-nums"
                    onChange={(e) => set('shipAttack', Number(e.target.value))}
                />
                <Input
                    label="Skill %"
                    type="number"
                    value={form.skillAttackPercent}
                    className="font-numeric tabular-nums"
                    onChange={(e) => set('skillAttackPercent', Number(e.target.value))}
                />
                <Input
                    label="Defence pen %"
                    type="number"
                    value={form.defensePenetration}
                    className="font-numeric tabular-nums"
                    onChange={(e) => set('defensePenetration', Number(e.target.value))}
                />
                <Input
                    label="Crit damage %"
                    type="number"
                    value={form.critDamagePercent}
                    className="font-numeric tabular-nums"
                    onChange={(e) => set('critDamagePercent', Number(e.target.value))}
                />
            </div>
            <Checkbox
                label="The hit was a crit"
                checked={form.isCrit}
                onChange={(checked) => set('isCrit', checked)}
            />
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

        <div className="space-y-3">
            <SidebarHeading dot="bg-red-400">Defender</SidebarHeading>
            <ModifierList
                title="Defence buffs/debuffs %"
                helpText="Positive = defence buff, negative = debuff (Defense Down 2 = -20)."
                value={form.enemyDefenseBuffs}
                onChange={(v) => set('enemyDefenseBuffs', v)}
            />
            <ModifierList
                title="Incoming damage %"
                helpText="Negative = damage reduction (-45), positive = amplification."
                value={form.enemyIncomingDamageBuffs}
                onChange={(v) => set('enemyIncomingDamageBuffs', v)}
            />
        </div>
    </>
);

const multiplierText = (factor: number) => `× ${String(Number(factor.toFixed(2)))}`;

const buildRows = (hit: Exclude<Deconstruction, { state: 'incomplete' }>): WaterfallRow[] => {
    let previous = 0;
    const rows: WaterfallRow[] = hit.steps.map((step: HitStep) => {
        const from = previous;
        previous = step.after;
        if (step.skipped) {
            return {
                key: step.key,
                label: step.label,
                from,
                to: from,
                valueLabel: '',
                tone: 'skipped',
            };
        }
        const first = step.key === 'attack';
        return {
            key: step.key,
            label: step.label,
            detail: first ? formatCount(step.after) : multiplierText(step.factor),
            from,
            to: step.after,
            valueLabel: formatCount(step.after),
            tone: first ? 'neutral' : step.after >= from ? 'gain' : 'loss',
        };
    });
    if (hit.state === 'ok') {
        rows.push({
            key: 'seen',
            label: 'What you saw',
            detail: `${hit.damageReduction.toFixed(1)}% blocked`,
            from: 0,
            to: hit.observed,
            lossTo: hit.undefended,
            valueLabel: formatCount(hit.observed),
            tone: 'total',
        });
    } else if (hit.state === 'over') {
        rows.push({
            key: 'seen',
            label: 'What you saw',
            from: 0,
            to: hit.observed,
            valueLabel: formatCount(hit.observed),
            tone: 'total',
        });
    }
    return rows;
};

export const AttackerDeconstructionResults: React.FC<{ form: DamageDeconstructionForm }> = ({
    form,
}) => {
    const hit = useMemo(() => deconstructHit(form), [form]);
    return <Results hit={hit} />;
};

const Results: React.FC<{ hit: Deconstruction }> = ({ hit }) => {
    const defence = useCountUp(hit.state === 'ok' ? hit.enemyDefense : 0);

    if (hit.state === 'incomplete')
        return <QuietPrompt testId="deconstruction-prompt" text="Fill in attack and skill %" />;

    return (
        <>
            {hit.state === 'ok' && (
                <ResultCrown
                    testId="deconstruction-crown-value"
                    value={formatCount(defence)}
                    caption="Enemy defence, estimated"
                    sub="before your pen and their defence buffs and debuffs"
                    figures={[
                        { label: 'Damage reduction', value: `${hit.damageReduction.toFixed(2)}%` },
                        { label: 'Defence ate', value: formatCount(hit.eaten) },
                        ...(hit.hasModifiers
                            ? [
                                  {
                                      label: 'Unbuffed reduction',
                                      value: `${hit.baseDamageReduction.toFixed(2)}%`,
                                  },
                              ]
                            : []),
                    ]}
                />
            )}
            {hit.state === 'no-observed' && (
                <QuietPrompt testId="deconstruction-prompt" text="Enter the damage you saw" />
            )}
            {hit.state === 'over' && (
                <div
                    className="space-y-2 border border-red-400/60 bg-red-400/5 px-5 py-4"
                    data-testid="deconstruction-error"
                    role="alert"
                >
                    <AlertPulse>This hit can&apos;t be explained by defence</AlertPulse>
                    <p className="text-sm text-theme-text-secondary">
                        You saw{' '}
                        <span className="font-numeric tabular-nums text-theme-text">
                            {formatCount(hit.observed)}
                        </span>
                        , but with these inputs the hit tops out at{' '}
                        <span className="font-numeric tabular-nums text-theme-text">
                            {formatCount(hit.undefended)}
                        </span>{' '}
                        before defence, so it is{' '}
                        <span className="font-numeric tabular-nums text-theme-text">
                            {formatCount(hit.over)}
                        </span>{' '}
                        over. Something is missing: a crit, a buff, or the skill %.
                    </p>
                </div>
            )}
            {hit.state === 'invalid-modifiers' && (
                <div
                    className="space-y-2 border border-red-400/60 bg-red-400/5 px-5 py-4"
                    data-testid="deconstruction-error"
                    role="alert"
                >
                    <AlertPulse>Those modifiers leave no defence to work back to</AlertPulse>
                    <p className="text-sm text-theme-text-secondary">
                        Defence pen must be below 100% and defence debuffs above −100%.
                    </p>
                </div>
            )}

            <section aria-labelledby="hit-chain-title" className="space-y-3">
                <SectionHeading id="hit-chain-title" dot="bg-blue-400">
                    Building the hit
                </SectionHeading>
                <WaterfallLadder
                    label="The hit built up step by step"
                    rows={buildRows(hit)}
                    showCarry
                />
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.6875rem] text-theme-text-secondary">
                    <span>Each row shows the hit after that step, on one scale</span>
                    {hit.state === 'ok' && <span>Hatched red is the part defence ate</span>}
                </div>
            </section>

            {hit.state === 'ok' && (
                <section aria-labelledby="hit-solve-title" className="space-y-3">
                    <SectionHeading id="hit-solve-title" dot="bg-red-400">
                        Back to their defence
                    </SectionHeading>
                    <SolveChain cards={hit.solve} />
                    <p className="text-xs text-theme-text-secondary">
                        This is an estimate from an approximation of the damage reduction. The worst
                        result seen so far was 1.5% off.
                    </p>
                </section>
            )}
        </>
    );
};

const formatCard = (card: SolveCard) =>
    card.key === 'reduction' ? `${card.value.toFixed(2)}%` : formatCount(card.value);

const SolveChain: React.FC<{ cards: SolveCard[] }> = ({ cards }) => (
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
