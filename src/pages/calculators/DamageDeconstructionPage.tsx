import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalculatorLayout, PageLayout } from '../../components/ui';
import {
    AttackerDeconstructionResults,
    AttackerDeconstructionSidebar,
} from '../../components/calculator/hitDeconstruction/AttackerDeconstructionView';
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

const DamageDeconstructionPage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { getShipById } = useShips();
    const { getGearPiece } = useInventory();
    const { getEngineeringStatsForShipType } = useEngineeringStats();
    const shipInitialized = useRef(false);

    const getInitialForm = (): DamageDeconstructionForm => {
        const shipId = searchParams.get('shipId');
        if (shipId) {
            const ship = getShipById(shipId);
            if (ship) {
                const engineeringStats = ship.type
                    ? getEngineeringStatsForShipType(ship.type)
                    : undefined;
                const statsBreakdown = calculateTotalStats(
                    ship.baseStats,
                    ship.equipment || {},
                    getGearPiece,
                    ship.refits,
                    ship.implants,
                    engineeringStats,
                    ship.id
                );
                const final = statsBreakdown.final;
                return {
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
                };
            }
        }
        return EMPTY_DECONSTRUCTION_FORM;
    };

    const [initialForm] = useState(getInitialForm);
    const [form, setForm] = useState<DamageDeconstructionForm>(initialForm);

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

    return (
        <>
            <Seo {...SEO_CONFIG.damageDeconstruction} />
            <PageLayout
                title="Damage Deconstruction Calculator"
                description="
                Estimate the enemy defense based on the damage reduction.
                Enter all buffs and debuffs on both attacker and defender.
                Remember affinity disadvantage/advantage on the attacker.
            "
            >
                <CalculatorLayout
                    aside={<AttackerDeconstructionSidebar form={form} onChange={set} />}
                    asideClassName="space-y-6"
                >
                    <AttackerDeconstructionResults form={form} />
                </CalculatorLayout>
            </PageLayout>
        </>
    );
};

export default DamageDeconstructionPage;
