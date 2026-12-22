import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useShips } from '../../contexts/ShipsContext';
import { calculateTotalStats } from '../../utils/ship/statsCalculator';
import { useInventory } from '../../contexts/InventoryProvider';
import { Button, PageLayout } from '../../components/ui';
import { useEngineeringStats } from '../../hooks/useEngineeringStats';
import { runSimulation, SimulationSummary } from '../../utils/simulation/simulationCalculator';
import {
    SHIP_TYPES,
    SHIP_TYPE_NAMES,
    ShipTypeName,
    GearSlotName,
    ImplantSlotName,
} from '../../constants';
import { SimulationResults } from '../../components/simulation/SimulationResults';
import { SimulationSettings } from '../../components/simulation/SimulationSettings';
import { GearTesting } from '../../components/simulation/GearTesting';
import { Modal } from '../../components/ui/layout/Modal';
import { GearInventory } from '../../components/gear/GearInventory';
import { useNotification } from '../../hooks/useNotification';
import { GearPiece } from '../../types/gear';
import { Ship } from '../../types/ship';
import { ImplantTesting } from '../../components/simulation/ImplantTesting';
import { useGearLookup, useGearSets } from '../../hooks/useGear';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';
import { ENEMY_COUNT, ENEMY_ATTACK } from '../../constants/simulation';
import { getEquipmentSlotLabel } from '../../constants/gearTypes';
import { StatList } from '../../components/stats/StatList';

type Slots = Partial<Record<string, string>>;

/** Whether two loadouts hold the same pieces; an empty slot equals a missing one. */
const sameSlots = (a: Slots = {}, b: Slots = {}): boolean =>
    Object.keys({ ...a, ...b }).every((slot) => (a[slot] || '') === (b[slot] || ''));

interface SimulationState {
    current: SimulationSummary;
    temporary: SimulationSummary | null;
}

export const SimulationPage: React.FC = () => {
    const { getShipById, equipMultipleGear, removeGear, equipImplant, removeImplant } = useShips();
    const [selectedShipId, setSelectedShipId] = useState<string>('');
    const [selectedRole, setSelectedRole] = useState<ShipTypeName>('ATTACKER');
    const { getGearPiece, inventory } = useInventory();
    const { getEngineeringStatsForShipType } = useEngineeringStats();
    const [simulation, setSimulation] = useState<SimulationState | null>(null);
    const [searchParams] = useSearchParams();
    const [temporaryGear, setTemporaryGear] = useState<Partial<Record<GearSlotName, string>>>({});
    const [selectedSlot, setSelectedSlot] = useState<GearSlotName | null>(null);
    const [selectedImplantSlot, setSelectedImplantSlot] = useState<ImplantSlotName | null>(null);
    const [hoveredGear, setHoveredGear] = useState<GearPiece | null>(null);
    const { addNotification } = useNotification();
    const [temporaryImplants, setTemporaryImplants] = useState<
        Partial<Record<ImplantSlotName, string>>
    >({});

    const draftBase = useRef<Pick<Ship, 'id' | 'equipment' | 'implants'> | null>(null);

    // A `shipId` in the URL picks the ship once; after that the selector owns the choice.
    const appliedShipParam = useRef<string | null>(null);

    useEffect(() => {
        const shipId = searchParams.get('shipId');
        if (!shipId) {
            appliedShipParam.current = null;
        } else if (appliedShipParam.current !== shipId) {
            const ship = getShipById(shipId);
            if (ship) {
                appliedShipParam.current = shipId;
                setSelectedShipId(shipId);
                setSelectedRole(ship.type);
            }
        }
    }, [searchParams, getShipById]);

    // Normalize role from display name to key if needed
    const normalizeRoleForSimulation = (role: ShipTypeName): ShipTypeName => {
        // If it's already a key (uppercase), return it
        if (role in SHIP_TYPES) {
            return role;
        }
        // Otherwise, find the key by matching the display name
        const foundKey = SHIP_TYPE_NAMES.find((key) => SHIP_TYPES[key].name === role);
        return foundKey || 'ATTACKER';
    };

    const handleRunSimulation = () => {
        if (!selectedShip) return;

        const currentStats = calculateTotalStats(
            selectedShip.baseStats,
            selectedShip.equipment,
            getGearPiece,
            selectedShip.refits,
            selectedShip.implants,
            getEngineeringStatsForShipType(selectedShip.type),
            selectedShip.id
        );

        const temporaryStats = calculateTotalStats(
            selectedShip.baseStats,
            temporaryGear,
            getGearPiece,
            selectedShip.refits,
            temporaryImplants,
            getEngineeringStatsForShipType(selectedShip.type),
            selectedShip.id
        );

        const normalizedRole = normalizeRoleForSimulation(selectedRole);

        setSimulation({
            current: runSimulation(currentStats.final, normalizedRole, activeCurrentSets),
            temporary: hasChanges()
                ? runSimulation(temporaryStats.final, normalizedRole, activeTemporarySets)
                : null,
        });
    };

    const hasGearChanges = () => {
        if (!selectedShip) return false;
        return !sameSlots(temporaryGear, selectedShip.equipment);
    };

    const hasImplantChanges = () => {
        if (!selectedShip) return false;
        return !sameSlots(temporaryImplants, selectedShip.implants);
    };

    const hasChanges = () => hasGearChanges() || hasImplantChanges();

    // Both save handlers work out their whole change before the first write, since each write
    // updates the ship. The writers report their own failures, and the draft stays for a retry.
    const handleSaveGearChanges = async () => {
        if (!selectedShip) return;
        const { id, equipment } = selectedShip;
        const slots = Object.keys({ ...equipment, ...temporaryGear }) as GearSlotName[];
        const emptied = slots.filter((slot) => equipment[slot] && !temporaryGear[slot]);
        const assignments = slots.flatMap((slot) => {
            const gearId = temporaryGear[slot];
            return gearId && gearId !== equipment[slot] ? [{ slot, gearId }] : [];
        });

        try {
            for (const slot of emptied) await removeGear(id, slot);
            if (assignments.length > 0) await equipMultipleGear(id, assignments);
            if (draftBase.current?.id === id) draftBase.current.equipment = temporaryGear;
            addNotification('success', 'Gear changes saved successfully');
        } catch (error) {
            console.error('Error saving gear changes:', error);
        }
    };

    const handleResetGearChanges = () => {
        if (selectedShip) {
            if (draftBase.current) draftBase.current.equipment = selectedShip.equipment;
            setTemporaryGear(selectedShip.equipment);
            setSimulation(null);
        }
    };

    const handleSaveImplantChanges = async () => {
        if (!selectedShip) return;
        const { id, implants } = selectedShip;
        const slots = Object.keys({ ...implants, ...temporaryImplants }) as ImplantSlotName[];
        const emptied = slots.filter((slot) => implants[slot] && !temporaryImplants[slot]);
        const assignments = slots.flatMap((slot) => {
            const gearId = temporaryImplants[slot];
            return gearId && gearId !== implants[slot] ? [{ slot, gearId }] : [];
        });

        try {
            for (const slot of emptied) await removeImplant(id, slot);
            for (const { slot, gearId } of assignments) await equipImplant(id, slot, gearId);
            if (draftBase.current?.id === id) draftBase.current.implants = temporaryImplants;
            addNotification('success', 'Implant changes saved successfully');
        } catch (error) {
            console.error('Error saving implant changes:', error);
        }
    };

    const handleResetImplantChanges = () => {
        if (selectedShip) {
            if (draftBase.current) draftBase.current.implants = selectedShip.implants;
            setTemporaryImplants(selectedShip.implants);
            setSimulation(null);
        }
    };

    const handleRoleChange = (role: ShipTypeName) => {
        setSelectedRole(role);
        setSimulation(null);
    };

    const selectedShip = getShipById(selectedShipId);
    const currentGearLookup = useGearLookup(selectedShip?.equipment || {}, getGearPiece);
    const temporaryGearLookup = useGearLookup(temporaryGear, getGearPiece);
    const activeCurrentSets = useGearSets(selectedShip?.equipment || {}, currentGearLookup);
    const activeTemporarySets = useGearSets(temporaryGear, temporaryGearLookup);

    // A newly picked ship starts a fresh draft. When the same ship changes, an untouched draft
    // follows it and an edited one stays. Edited means it differs from `draftBase`, the slots it was
    // last in step with. A save under way changes the ship but not that base, so a refused save
    // leaves the draft edited; the save handlers move the base once the writes are through.
    useEffect(() => {
        if (!selectedShip) return;
        const { id, type, equipment, implants } = selectedShip;
        const base = draftBase.current;
        if (base?.id !== id) {
            draftBase.current = { id, equipment, implants };
            setTemporaryGear(equipment);
            setTemporaryImplants(implants);
            setSelectedRole(type);
            return;
        }
        if (sameSlots(temporaryGear, base.equipment)) {
            base.equipment = equipment;
            setTemporaryGear(equipment);
        }
        if (sameSlots(temporaryImplants, base.implants)) {
            base.implants = implants;
            setTemporaryImplants(implants);
        }
    }, [selectedShip, temporaryGear, temporaryImplants]);

    return (
        <>
            <Seo {...SEO_CONFIG.simulation} />
            <PageLayout
                title="Simulation"
                description="Simulate simplified attacks, hacks, heals, and defence with your ships and gear. Use the settings to change the simulation parameters. Change the gear to see how they affect the simulation. Choose the ship role to choose scenario. "
                helpLink="/documentation#simulation"
            >
                <SimulationInfo />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-4">
                        <SimulationSettings
                            selectedShip={selectedShip || null}
                            selectedRole={selectedRole}
                            onShipSelect={(ship) => setSelectedShipId(ship.id)}
                            onRoleSelect={handleRoleChange}
                            onRunSimulation={handleRunSimulation}
                        />

                        <Button
                            aria-label="Run Simulation"
                            data-track="simulation.run"
                            variant="primary"
                            onClick={handleRunSimulation}
                            disabled={!selectedShip}
                            fullWidth
                        >
                            Run Simulation
                        </Button>

                        {simulation && (
                            <SimulationResults
                                currentSimulation={simulation.current}
                                suggestedSimulation={simulation.temporary || undefined}
                                role={selectedRole}
                                alwaysColumn
                            />
                        )}

                        {selectedShip && (
                            <div className="card space-y-4">
                                <h3 className="text-lg font-semibold">Ship Stats</h3>
                                <StatList
                                    stats={
                                        calculateTotalStats(
                                            selectedShip.baseStats,
                                            selectedShip.equipment,
                                            getGearPiece,
                                            selectedShip.refits,
                                            selectedShip.implants,
                                            getEngineeringStatsForShipType(selectedShip.type),
                                            selectedShip.id
                                        ).final
                                    }
                                />
                            </div>
                        )}
                    </div>
                    {selectedShip && (
                        <div className="space-y-4">
                            <h3 className="text-xl font-bold">Quick Swap</h3>
                            <div className="card space-y-4">
                                <GearTesting
                                    temporaryGear={temporaryGear}
                                    getGearPiece={getGearPiece}
                                    hoveredGear={hoveredGear}
                                    onGearHover={setHoveredGear}
                                    onSelectSlot={setSelectedSlot}
                                    onRemoveGear={(slot) => {
                                        setTemporaryGear((prev) => {
                                            const next = { ...prev };
                                            delete next[slot];
                                            return next;
                                        });
                                    }}
                                    onSaveChanges={() => void handleSaveGearChanges()}
                                    onResetChanges={handleResetGearChanges}
                                    hasChanges={hasGearChanges()}
                                />
                                <hr className="border-dark-border" />

                                <ImplantTesting
                                    temporaryImplants={temporaryImplants}
                                    getGearPiece={getGearPiece}
                                    hoveredGear={hoveredGear}
                                    onGearHover={setHoveredGear}
                                    onSelectSlot={setSelectedImplantSlot}
                                    onRemoveImplant={(slot) => {
                                        setTemporaryImplants((prev) => {
                                            const next = { ...prev };
                                            delete next[slot];
                                            return next;
                                        });
                                    }}
                                    onSaveChanges={() => void handleSaveImplantChanges()}
                                    onResetChanges={handleResetImplantChanges}
                                    hasChanges={hasImplantChanges()}
                                />
                            </div>
                        </div>
                    )}
                </div>

                <Modal
                    isOpen={selectedSlot !== null}
                    onClose={() => setSelectedSlot(null)}
                    title={`Select ${getEquipmentSlotLabel(selectedSlot ?? '')} for ${selectedShip?.name}`}
                >
                    <GearInventory
                        inventory={inventory.filter(
                            (gear) => selectedSlot && gear.slot === selectedSlot
                        )}
                        mode="select"
                        onEquip={(gear) => {
                            if (selectedSlot) {
                                setTemporaryGear((prev) => ({
                                    ...prev,
                                    [selectedSlot]: gear.id,
                                }));
                                setSelectedSlot(null);
                            }
                        }}
                        onRemove={() => {}}
                        onEdit={() => {}}
                    />
                </Modal>

                <Modal
                    isOpen={selectedImplantSlot !== null}
                    onClose={() => setSelectedImplantSlot(null)}
                    title={`Select ${getEquipmentSlotLabel(selectedImplantSlot ?? '')} for ${selectedShip?.name}`}
                >
                    <GearInventory
                        inventory={inventory.filter(
                            (gear) =>
                                selectedImplantSlot &&
                                gear.slot.startsWith('implant_') &&
                                gear.slot === selectedImplantSlot
                        )}
                        mode="select"
                        onEquip={(gear) => {
                            if (selectedImplantSlot) {
                                setTemporaryImplants((prev) => ({
                                    ...prev,
                                    [selectedImplantSlot]: gear.id,
                                }));
                                setSelectedImplantSlot(null);
                            }
                        }}
                        onRemove={() => {}}
                        onEdit={() => {}}
                    />
                </Modal>
            </PageLayout>
        </>
    );
};

export default SimulationPage;

const SimulationInfo: React.FC = () => (
    <ul className="list-disc list-inside text-sm text-theme-text-secondary">
        <li>It will only use 100% damage hits, no ship specific attacks are used.</li>
        <li>
            For defenders, it will take hits from {ENEMY_COUNT} enemies with {ENEMY_ATTACK} attack.
        </li>
        <li>For debuffers, it will also try to hack an enemy with 170 security.</li>
        <li>For supporters, it will heal an ally with using 15% of their max HP.</li>
    </ul>
);
