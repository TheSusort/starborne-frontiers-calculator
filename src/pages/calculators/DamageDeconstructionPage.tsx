import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalculatorLayout, PageLayout, SegmentedControl } from '../../components/ui';
import {
    AttackerDeconstructionResults,
    AttackerDeconstructionSidebar,
} from '../../components/calculator/hitDeconstruction/AttackerDeconstructionView';
import {
    DefenderDeconstructionResults,
    DefenderDeconstructionSidebar,
} from '../../components/calculator/hitDeconstruction/DefenderDeconstructionView';
import {
    EMPTY_ATTACKER_PICK,
    type AttackerPick,
} from '../../components/calculator/hitDeconstruction/attackerPick';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';
import { useShips } from '../../contexts/ShipsContext';
import { useInventory } from '../../contexts/InventoryProvider';
import { useEngineeringStats } from '../../hooks/useEngineeringStats';
import { calculateTotalStats } from '../../utils/ship/statsCalculator';
import {
    DamageDeconstructionForm,
    EMPTY_DECONSTRUCTION_FORM,
} from '../../utils/calculators/damageDeconstruction';
import {
    DefenderDeconstructionForm,
    EMPTY_DEFENDER_FORM,
} from '../../utils/calculators/defenderDeconstruction';

const MODE_OPTIONS = [
    { value: 'attacker', label: 'Attacker' },
    { value: 'defender', label: 'Defender' },
] as const;

const DESCRIPTIONS = {
    attacker: `
        Estimate the enemy defense based on the damage reduction.
        Enter all buffs and debuffs on both attacker and defender.
        Remember affinity disadvantage/advantage on the attacker.
    `,
    defender: `
        Estimate an attacker's attack and crit damage from a hit you took.
        Enter your defence and your buffs, then guess at their skill, pen and buffs.
        A crit and a non-crit from the same skill pin down both numbers.
    `,
};

const DamageDeconstructionPage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { getShipById } = useShips();
    const { getGearPiece } = useInventory();
    const { getEngineeringStatsForShipType } = useEngineeringStats();
    const shipInitialized = useRef(false);

    const mode = searchParams.get('mode') === 'defender' ? 'defender' : 'attacker';

    const getInitialForms = (): {
        attacker: DamageDeconstructionForm;
        defender: DefenderDeconstructionForm;
    } => {
        const forms = { attacker: EMPTY_DECONSTRUCTION_FORM, defender: EMPTY_DEFENDER_FORM };
        const shipId = searchParams.get('shipId');
        const ship = shipId ? getShipById(shipId) : undefined;
        if (!ship) return forms;
        const engineeringStats = ship.type ? getEngineeringStatsForShipType(ship.type) : undefined;
        const final = calculateTotalStats(
            ship.baseStats,
            ship.equipment || {},
            getGearPiece,
            ship.refits,
            ship.implants,
            engineeringStats,
            ship.id
        ).final;
        if (mode === 'defender') {
            return {
                ...forms,
                defender: { ...EMPTY_DEFENDER_FORM, defense: Math.round(final.defence) },
            };
        }
        return {
            ...forms,
            attacker: {
                actualDamage: 0,
                shipAttack: Math.round(final.attack),
                attackBuffs: [],
                skillAttackPercent: 0,
                isCrit: false,
                critDamagePercent: Math.round(final.critDamage),
                defensePenetration: Math.round(final.defensePenetration || 0),
                outgoingDamageBuffs: [],
                enemyDefenseBuffs: [],
                enemyIncomingDamageBuffs: [],
            },
        };
    };

    const [initialForms] = useState(getInitialForms);
    const [form, setForm] = useState<DamageDeconstructionForm>(initialForms.attacker);
    const [defenderForm, setDefenderForm] = useState<DefenderDeconstructionForm>(
        initialForms.defender
    );
    const [attackerPick, setAttackerPick] = useState<AttackerPick>(EMPTY_ATTACKER_PICK);

    // Clear shipId from URL after initialization
    useEffect(() => {
        if (shipInitialized.current) return;
        shipInitialized.current = true;
        if (searchParams.has('shipId')) {
            searchParams.delete('shipId');
            setSearchParams(searchParams, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    const set = <K extends keyof DamageDeconstructionForm>(
        key: K,
        value: DamageDeconstructionForm[K]
    ) => setForm((prev) => ({ ...prev, [key]: value }));

    const setDefender = <K extends keyof DefenderDeconstructionForm>(
        key: K,
        value: DefenderDeconstructionForm[K]
    ) => setDefenderForm((prev) => ({ ...prev, [key]: value }));

    const setMode = (next: string) => {
        const params = new URLSearchParams(searchParams);
        if (next === 'defender') params.set('mode', 'defender');
        else params.delete('mode');
        setSearchParams(params);
    };

    const modeSwitch = (
        <SegmentedControl label="Mode" value={mode} options={MODE_OPTIONS} onChange={setMode} />
    );

    return (
        <>
            <Seo {...SEO_CONFIG.damageDeconstruction} />
            <PageLayout title="Damage Deconstruction Calculator" description={DESCRIPTIONS[mode]}>
                <CalculatorLayout
                    aside={
                        <>
                            {modeSwitch}
                            {mode === 'defender' ? (
                                <DefenderDeconstructionSidebar
                                    form={defenderForm}
                                    onChange={setDefender}
                                    pick={attackerPick}
                                    onPickChange={setAttackerPick}
                                />
                            ) : (
                                <AttackerDeconstructionSidebar form={form} onChange={set} />
                            )}
                        </>
                    }
                    asideClassName="space-y-6"
                >
                    {mode === 'defender' ? (
                        <DefenderDeconstructionResults form={defenderForm} pick={attackerPick} />
                    ) : (
                        <AttackerDeconstructionResults form={form} />
                    )}
                </CalculatorLayout>
            </PageLayout>
        </>
    );
};

export default DamageDeconstructionPage;
