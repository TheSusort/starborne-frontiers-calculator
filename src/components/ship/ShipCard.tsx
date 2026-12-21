import React, { useState, useRef } from 'react';
import { Ship } from '../../types/ship';
import { GearPiece } from '../../types/gear';
import {
    getGearSet,
    GEAR_SLOTS,
    GearSlotName,
    IMPLANT_SLOTS,
    ImplantSlotName,
} from '../../constants';
import {
    type EquipmentSlotName,
    getEquipmentSlotLabel,
    isGearSlotName,
    isImplantSlotName,
} from '../../constants/gearTypes';
import { GearSlot } from '../gear/GearSlot';
import { GearPieceDisplay } from '../gear/GearPieceDisplay';
import { Modal } from '../ui/layout/Modal';
import { GearInventory } from '../gear/GearInventory';
import { useGearLookup, useGearSets } from '../../hooks/useGear';
import { Button, Tooltip } from '../ui';
import { useNotification } from '../../hooks/useNotification';
import { ConfirmModal } from '../ui/layout/ConfirmModal';
import { StatDisplay } from '../stats/StatDisplay';
import { ShipDisplayImage } from './ShipDisplayImage';
import { ShipDisplay } from './ShipDisplay';

interface Props {
    ship: Ship;
    allShips: Ship[];
    hoveredGear: GearPiece | null;
    availableGear: GearPiece[];
    getGearPiece: (id: string) => GearPiece | undefined;
    onHoverGear: (gear: GearPiece | null) => void;
    onEquipGear: (shipId: string, slot: GearSlotName, gearId: string) => void;
    onRemoveGear: (shipId: string, slot: GearSlotName, showNotification?: boolean) => void;
    onEdit?: (ship: Ship) => void;
    onRemove?: (id: string) => void;
    onToggleStarred?: (shipId: string) => Promise<void>;
    onLockEquipment?: (ship: Ship) => Promise<void>;
    onUnequipAll: (shipId: string) => void;
    onEquipImplant?: (shipId: string, slot: ImplantSlotName, gearId: string) => void;
    onRemoveImplant?: (shipId: string, slot: ImplantSlotName) => void;
    variant?: 'full' | 'compact' | 'extended';
    viewMode?: 'list' | 'image';
    onAddToComparison?: (shipId: string) => void;
    isInComparison?: boolean;
    onSaveAsLoadout?: (ship: Ship) => void;
}

export const ShipCard: React.FC<Props> = ({
    ship,
    allShips,
    hoveredGear,
    availableGear,
    getGearPiece,
    onEdit,
    onRemove,
    onToggleStarred,
    onLockEquipment,
    onEquipGear,
    onRemoveGear,
    onHoverGear,
    onUnequipAll,
    onEquipImplant,
    onRemoveImplant,
    variant = 'full',
    viewMode = 'list',
    onAddToComparison,
    isInComparison,
    onSaveAsLoadout,
}) => {
    const [selectedSlot, setSelectedSlot] = useState<EquipmentSlotName | null>(null);
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const [pendingGear, setPendingGear] = useState<GearPiece | null>(null);
    const [expanded, setExpanded] = useState(false);
    const { addNotification } = useNotification();
    const gearLookup = useGearLookup(ship.equipment, getGearPiece);
    const activeSets = useGearSets(ship.equipment, gearLookup);
    const [showGearSets, setShowGearSets] = useState(false);
    const gearSetsTooltipRef = useRef<HTMLDivElement>(null);
    const handleUnequipAll = () => {
        onUnequipAll(ship.id);
        addNotification('success', `Unequipped all gear on ${ship.name}`);
    };

    // Ownership is read off the fleet: a piece's own `shipId` is absent on gear loaded from the
    // cloud and stale after a swap made in the planner.
    const wearerOf = (gearId: string): Ship | undefined =>
        allShips.find(
            (s) =>
                Object.values(s.equipment ?? {}).includes(gearId) ||
                Object.values(s.implants ?? {}).includes(gearId)
        );

    const handleEquipAttempt = (gear: GearPiece) => {
        // First check if the gear is on a locked ship
        const lockedShip = allShips.find(
            (s) =>
                s.equipmentLocked &&
                s.id !== ship.id &&
                Object.values(s.equipment ?? {}).includes(gear.id)
        );

        if (lockedShip) {
            addNotification(
                'error',
                `This gear is locked to ${lockedShip.name}. Please unlock the ship's equipment first.`
            );
            return;
        }

        // Then proceed with normal equip logic
        const wearer = wearerOf(gear.id);
        if (wearer && wearer.id !== ship.id) {
            setPendingGear(gear);
            setShowConfirmModal(true);
        } else if (selectedSlot) {
            // Check if this is an implant slot
            if (isImplantSlotName(selectedSlot)) {
                if (onEquipImplant) {
                    onEquipImplant(ship.id, selectedSlot, gear.id);
                    setSelectedSlot(null);
                    addNotification(
                        'success',
                        `Equipped ${IMPLANT_SLOTS[selectedSlot].label} on ${ship.name}`
                    );
                }
            } else {
                onEquipGear(ship.id, selectedSlot, gear.id);
                setSelectedSlot(null);
                addNotification(
                    'success',
                    `Equipped ${getEquipmentSlotLabel(gear.slot)} on ${ship.name}`
                );
            }
        }
    };

    const handleConfirmEquip = () => {
        if (pendingGear && selectedSlot) {
            // Check if this is an implant slot
            if (isImplantSlotName(selectedSlot)) {
                if (onEquipImplant) {
                    onEquipImplant(ship.id, selectedSlot, pendingGear.id);
                    setSelectedSlot(null);
                    addNotification(
                        'success',
                        `Equipped ${IMPLANT_SLOTS[selectedSlot].label} on ${ship.name}`
                    );
                    setPendingGear(null);
                }
            } else {
                onEquipGear(ship.id, selectedSlot, pendingGear.id);
                setSelectedSlot(null);
                addNotification(
                    'success',
                    `Equipped ${getEquipmentSlotLabel(pendingGear.slot)} on ${ship.name}`
                );
                setPendingGear(null);
            }
        }
    };

    const ShipDisplayComponent = viewMode === 'image' ? ShipDisplayImage : ShipDisplay;

    return (
        <>
            <ShipDisplayComponent
                ship={ship}
                onEdit={onEdit}
                onRemove={onRemove}
                onToggleStarred={onToggleStarred}
                onLockEquipment={onLockEquipment}
                variant={variant}
                onAddToComparison={onAddToComparison}
                isInComparison={isInComparison}
                onSaveAsLoadout={onSaveAsLoadout}
            >
                <div className="p-4 bg-dark">
                    {!expanded ? (
                        <div className="flex justify-between items-center gap-2">
                            <div className="grid grid-cols-3 gap-2 w-fit mx-auto">
                                {/* GEAR_SLOTS' own keys are exactly GearSlotName — Object.keys just can't say so. */}
                                {(Object.keys(GEAR_SLOTS) as GearSlotName[]).map((key) => (
                                    <GearSlot
                                        key={key}
                                        slotKey={key}
                                        gear={gearLookup[ship.equipment?.[key] || '']}
                                        hoveredGear={hoveredGear}
                                        onSelect={setSelectedSlot}
                                        onRemove={(slot) => {
                                            if (isGearSlotName(slot)) onRemoveGear(ship.id, slot);
                                        }}
                                        onHover={onHoverGear}
                                    />
                                ))}
                            </div>
                            {variant === 'extended' && onRemoveImplant && onEquipImplant && (
                                <div className="flex flex-col flex-wrap gap-2 w-fit mx-auto justify-center items-center max-h-[200px]">
                                    {(Object.keys(IMPLANT_SLOTS) as ImplantSlotName[]).map(
                                        (implant) => (
                                            <GearSlot
                                                key={implant}
                                                slotKey={implant}
                                                gear={getGearPiece(ship.implants?.[implant] || '')}
                                                hoveredGear={hoveredGear}
                                                onSelect={setSelectedSlot}
                                                onRemove={(slot) => {
                                                    if (isImplantSlotName(slot))
                                                        onRemoveImplant(ship.id, slot);
                                                }}
                                                onHover={onHoverGear}
                                            />
                                        )
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {/* Expanded Gear View */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                                {(Object.keys(GEAR_SLOTS) as GearSlotName[]).map((key) => {
                                    const gear = gearLookup[ship.equipment?.[key] || ''];
                                    if (!gear) return null;
                                    return (
                                        <div key={key} className="flex justify-center">
                                            <GearPieceDisplay gear={gear} mode="compact" small />
                                        </div>
                                    );
                                })}
                            </div>
                            {/* Expanded Implants View */}
                            {variant === 'extended' && onRemoveImplant && onEquipImplant && (
                                <div className="border-t border-dark-lighter pt-4">
                                    <h4 className="text-sm font-semibold mb-3 text-theme-text">
                                        Implants
                                    </h4>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                                        {(Object.keys(IMPLANT_SLOTS) as ImplantSlotName[]).map(
                                            (implant) => {
                                                const gear = getGearPiece(
                                                    ship.implants?.[implant] || ''
                                                );
                                                if (!gear) return null;
                                                return (
                                                    <div
                                                        key={implant}
                                                        className="flex justify-center"
                                                    >
                                                        <GearPieceDisplay
                                                            gear={gear}
                                                            mode="compact"
                                                            small
                                                        />
                                                    </div>
                                                );
                                            }
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="flex items-center gap-2 pt-3 min-h-[36px]">
                        {activeSets.length > 0 && (
                            <div className="relative">
                                <div
                                    ref={gearSetsTooltipRef}
                                    className="flex items-center gap-2"
                                    onMouseEnter={() => setShowGearSets(true)}
                                    onMouseLeave={() => setShowGearSets(false)}
                                >
                                    <span className="text-xs text-theme-text-secondary">
                                        Gear Sets:
                                    </span>
                                    {activeSets.map((setName, index) => (
                                        <img
                                            key={`${setName}-${index}`}
                                            src={getGearSet(setName)?.iconUrl}
                                            alt={setName}
                                            className="w-5"
                                        />
                                    ))}
                                </div>
                                <Tooltip
                                    isVisible={showGearSets}
                                    className="flex flex-col gap-2 bg-dark border border-dark-lighter p-2 w-48"
                                    targetElement={gearSetsTooltipRef.current}
                                >
                                    {activeSets.map((setName, index) => {
                                        const set = getGearSet(setName);
                                        return (
                                            <div key={`${setName}-${index}`}>
                                                <span className="text-sm flex items-center gap-2">
                                                    <img
                                                        key={`${setName}-${index}`}
                                                        src={set?.iconUrl}
                                                        alt={setName}
                                                        className="w-5"
                                                    />
                                                    {set?.name}
                                                </span>
                                                <ul
                                                    className={`text-xs ${
                                                        index === activeSets.length - 1
                                                            ? ''
                                                            : 'border-b border-dark-border pb-2'
                                                    }`}
                                                >
                                                    {set?.description && (
                                                        <li className="bg-dark-lighter p-2">
                                                            {set.description as string}
                                                        </li>
                                                    )}
                                                    {set?.stats.map((stat) => (
                                                        <li key={stat.name} className="mb-1">
                                                            <StatDisplay
                                                                key={index}
                                                                stats={[stat]}
                                                                className="p-0 bg-dark-lighter"
                                                                compact
                                                            />
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        );
                                    })}
                                </Tooltip>
                            </div>
                        )}
                        {Object.values(ship.equipment || {}).length > 0 && (
                            <>
                                {variant === 'extended' && (
                                    <Button
                                        aria-label={
                                            expanded ? 'Collapse gear view' : 'Expand gear view'
                                        }
                                        className="ml-auto"
                                        variant="secondary"
                                        size="xs"
                                        onClick={() => setExpanded(!expanded)}
                                    >
                                        {expanded ? 'Collapse' : 'Expand'}
                                    </Button>
                                )}
                                <Button
                                    aria-label="Unequip all gear"
                                    className={variant !== 'extended' ? 'ml-auto' : ''}
                                    variant="secondary"
                                    size="xs"
                                    onClick={handleUnequipAll}
                                >
                                    Unequip All
                                </Button>
                            </>
                        )}
                    </div>
                </div>
            </ShipDisplayComponent>

            <Modal
                isOpen={selectedSlot !== null}
                onClose={() => setSelectedSlot(null)}
                title={`Select ${getEquipmentSlotLabel(selectedSlot ?? '')} for ${ship.name}`}
            >
                <GearInventory
                    inventory={availableGear.filter(
                        (gear) => selectedSlot && gear.slot === selectedSlot
                    )}
                    mode="select"
                    onEquip={handleEquipAttempt}
                    onRemove={() => {}}
                    onEdit={() => {}}
                />
            </Modal>

            <ConfirmModal
                isOpen={showConfirmModal}
                onClose={() => {
                    setShowConfirmModal(false);
                    setPendingGear(null);
                }}
                onConfirm={handleConfirmEquip}
                title="Move Gear"
                message={`This ${getEquipmentSlotLabel(pendingGear?.slot ?? '')} is currently equipped on ${(pendingGear && wearerOf(pendingGear.id)?.name) || 'another ship'}. Would you like to move it to ${ship.name} instead?`}
                confirmLabel="Move"
                cancelLabel="Cancel"
            />
        </>
    );
};
