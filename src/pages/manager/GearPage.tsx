import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageLayout, CollapsibleForm, ConfirmModal } from '../../components/ui';
import { GearPieceForm } from '../../components/gear/GearPieceForm';
import { GearInventory } from '../../components/gear/GearInventory';
import { GearUpgradeAnalysis } from '../../components/gear/GearUpgradeAnalysis';
import { GearCalibrationAnalysis } from '../../components/gear/GearCalibrationAnalysis';
import { CalibrationModal } from '../../components/gear/CalibrationModal';
import { SellFiltersTab } from '../../components/gear/SellFiltersTab';
import { GearWishlistTab } from '../../components/gear/GearWishlistTab';
import { GearPiece } from '../../types/gear';
import { useInventory } from '../../contexts/InventoryProvider';
import { useNotification } from '../../hooks/useNotification';
import { SHIP_TYPE_NAMES, ALL_STAT_NAMES } from '../../constants';
import { ShipTypeName, isShipTypeName } from '../../constants/shipTypes';
import { isGearSlotName, isImplantSlotName } from '../../constants/gearTypes';
import { StatName } from '../../types/stats';
import { GearSetName, getGearSet } from '../../constants/gearSets';
import { WishlistEntry } from '../../types/wishlist';
import { useShips } from '../../contexts/ShipsContext';
import { wishlistEntryToAnalysisLink } from '../../utils/wishlist/analysisEntryMapping';
import { Tabs } from '../../components/ui/layout/Tabs';
import { Loader } from '../../components/ui/Loader';
import Seo from '../../components/seo/Seo';
import { SEO_CONFIG } from '../../constants/seo';
import { useTutorial } from '../../contexts/TutorialContext';
import { GEAR_TABS_TUTORIAL } from '../../constants/tutorialSteps';

export const GearPage: React.FC = () => {
    const [searchParams] = useSearchParams();
    const { inventory, loading, addGear, updateGearPiece, deleteGearPiece } = useInventory();
    const [editingPiece, setEditingPiece] = useState<GearPiece | undefined>();
    const [isFormVisible, setIsFormVisible] = useState(false);
    const { addNotification } = useNotification();
    const { startGroup, hasCompletedGroup } = useTutorial();
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
    const [pendingDeletePieceEquipped, setPendingDeletePieceEquipped] = useState(false);
    const [activeTab, setActiveTab] = useState('inventory');
    const [calibrationModalOpen, setCalibrationModalOpen] = useState(false);
    const [calibratingGear, setCalibratingGear] = useState<GearPiece | null>(null);
    const [calibrationInitialShipId, setCalibrationInitialShipId] = useState<string | null>(null);
    const [initialShipId, setInitialShipId] = useState<string | null>(null);
    const [initialSubTab, setInitialSubTab] = useState<'candidates' | 'ship' | null>(null);
    const [initialRole, setInitialRole] = useState<ShipTypeName | null>(null);
    const [initialStats, setInitialStats] = useState<StatName[] | undefined>(undefined);
    const [initialStatMode, setInitialStatMode] = useState<'AND' | 'OR' | undefined>(undefined);
    const [initialSets, setInitialSets] = useState<GearSetName[] | undefined>(undefined);
    const [wishlistDraft, setWishlistDraft] = useState<Omit<WishlistEntry, 'id'> | null>(null);
    const { ships, getShipFromGearId, equipGear, removeGear, equipImplant, removeImplant } =
        useShips();
    const tabs = [
        { id: 'inventory', label: 'Inventory', dataTutorial: 'gear-tab-inventory' },
        { id: 'analysis', label: 'Upgrade Analysis', dataTutorial: 'gear-tab-analysis' },
        { id: 'calibration', label: 'Calibration', dataTutorial: 'gear-tab-calibration' },
        { id: 'simulation', label: 'Simulate Upgrades', dataTutorial: 'gear-tab-simulation' },
        { id: 'wishlist', label: 'Wishlist' },
        { id: 'sell-filters', label: 'Sell filters' },
    ];

    // Handle URL params for deep linking (e.g., from ShipCard "Calibrate gear" shortcut)
    useEffect(() => {
        const tab = searchParams.get('tab');
        const subTab = searchParams.get('subTab');
        const shipId = searchParams.get('shipId');
        const role = searchParams.get('role');
        const stats = searchParams.get('stats');
        const sets = searchParams.get('sets');

        if (tab && tabs.some((t) => t.id === tab)) {
            setActiveTab(tab);
        }

        if (subTab === 'candidates' || subTab === 'ship') {
            setInitialSubTab(subTab);
        }

        if (shipId) {
            setInitialShipId(shipId);
        }

        if (role && isShipTypeName(role)) {
            setInitialRole(role);
        }

        if (stats) {
            const validStats = stats
                .split(',')
                .filter((s): s is StatName => ALL_STAT_NAMES.includes(s as StatName));
            if (validStats.length > 0) {
                setInitialStats(validStats);
            }
        }

        if (sets) {
            const validSets = sets
                .split(',')
                .filter((s): s is GearSetName => getGearSet(s) !== undefined);
            if (validSets.length > 0) {
                setInitialSets(validSets);
            }
        }

        // Clear URL params after reading
        if (tab || subTab || shipId || role || stats || sets) {
            window.history.replaceState({}, '', window.location.pathname);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Auto-start tutorial on first visit (only when gear exists)
    useEffect(() => {
        if (!loading && inventory.length > 0 && !hasCompletedGroup(GEAR_TABS_TUTORIAL.id)) {
            const timer = setTimeout(() => startGroup(GEAR_TABS_TUTORIAL.id), 500);
            return () => clearTimeout(timer);
        }
    }, [loading, inventory.length, startGroup, hasCompletedGroup]);

    // Same destination as the `tab=analysis&shipId=&role=&stats=&sets=` deep link, without a reload.
    const handleOpenInAnalysis = (entry: WishlistEntry) => {
        const { target } = entry;
        const shipType =
            target?.kind === 'ship' ? ships.find((s) => s.id === target.shipId)?.type : undefined;
        const link = wishlistEntryToAnalysisLink(entry, shipType);
        if (!link) return;
        setInitialShipId(link.shipId ?? null);
        setInitialRole(link.role ?? null);
        setInitialStats(link.stats);
        setInitialStatMode(link.statFilterMode);
        setInitialSets(link.sets);
        setActiveTab('analysis');
    };

    const handleSaveAsWishlist = (draft: Omit<WishlistEntry, 'id'>) => {
        setWishlistDraft(draft);
        setActiveTab('wishlist');
    };

    const handleRemovePiece = async (id: string) => {
        setPendingDeletePieceEquipped(!!getShipFromGearId(id));
        setPendingDeleteId(id);
        setShowDeleteConfirm(true);
    };

    const handleDeleteGearPiece = async (id: string) => {
        const undo: (() => Promise<void>)[] = [];
        try {
            // The slot is emptied first, so the ship does not keep pointing at a deleted piece.
            const wearer = getShipFromGearId(id);
            if (wearer) {
                for (const [slot, gearId] of Object.entries({
                    ...wearer.equipment,
                    ...wearer.implants,
                })) {
                    if (gearId !== id) continue;
                    if (isGearSlotName(slot)) {
                        await removeGear(wearer.id, slot);
                        undo.push(() => equipGear(wearer.id, slot, id));
                    } else if (isImplantSlotName(slot)) {
                        await removeImplant(wearer.id, slot);
                        undo.push(() => equipImplant(wearer.id, slot, id));
                    }
                }
            }
            await deleteGearPiece(id);
            addNotification('success', 'Gear piece removed successfully');
            setPendingDeleteId(null);
            setShowDeleteConfirm(false);
        } catch {
            // The piece still exists, so its ship gets it back. The writers report failures.
            for (const reequip of undo) await reequip().catch(() => undefined);
            addNotification('error', 'Failed to remove gear piece');
        }
    };

    const handleEditPiece = (piece: GearPiece) => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setEditingPiece(piece);
        setIsFormVisible(true);
    };

    const handleSavePiece = async (piece: GearPiece) => {
        try {
            if (editingPiece) {
                // Update existing piece
                await updateGearPiece(piece.id, piece);
            } else {
                // Add new piece
                await addGear(piece);
            }
            setEditingPiece(undefined);
            setIsFormVisible(false);
            addNotification('success', 'Gear piece saved successfully');
        } catch {
            addNotification('error', 'Failed to save gear piece');
        }
    };

    const handleOpenCalibration = (piece: GearPiece, shipId?: string) => {
        setCalibratingGear(piece);
        setCalibrationInitialShipId(shipId || null);
        setCalibrationModalOpen(true);
    };

    const handleCloseCalibration = () => {
        setCalibrationModalOpen(false);
        setCalibratingGear(null);
        setCalibrationInitialShipId(null);
    };

    const handleConfirmCalibration = async (gearId: string, shipId: string) => {
        try {
            await updateGearPiece(gearId, {
                calibration: { shipId },
            });
            addNotification('success', 'Gear calibrated successfully');
        } catch {
            addNotification('error', 'Failed to calibrate gear');
        }
    };

    const handleRemoveCalibration = async (gearId: string) => {
        try {
            await updateGearPiece(gearId, {
                calibration: undefined,
            });
            addNotification('success', 'Calibration removed successfully');
        } catch {
            addNotification('error', 'Failed to remove calibration');
        }
    };

    if (loading && inventory.length === 0) {
        return <Loader />;
    }

    return (
        <>
            <Seo {...SEO_CONFIG.gear} />
            <PageLayout
                title="Gear Management"
                description="Manage your gear and its stats."
                action={{
                    label: isFormVisible ? 'Hide Form' : 'Create',
                    onClick: () => {
                        if (editingPiece) {
                            setEditingPiece(undefined);
                        }
                        setIsFormVisible(!isFormVisible);
                    },
                    variant: isFormVisible ? 'secondary' : 'primary',
                }}
                helpLink="/documentation#inventory-management"
                tutorialGroupId={inventory.length > 0 ? GEAR_TABS_TUTORIAL.id : undefined}
            >
                <CollapsibleForm isVisible={isFormVisible || !!editingPiece}>
                    <GearPieceForm
                        onSubmit={(piece) => void handleSavePiece(piece)}
                        editingPiece={editingPiece}
                    />
                </CollapsibleForm>

                <Tabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />
                {activeTab === 'inventory' && (
                    <GearInventory
                        inventory={inventory}
                        onRemove={(id) => void handleRemovePiece(id)}
                        onEdit={handleEditPiece}
                        onCalibrate={handleOpenCalibration}
                        maxItems={inventory.length}
                    />
                )}
                {activeTab === 'analysis' && (
                    <GearUpgradeAnalysis
                        inventory={inventory}
                        shipRoles={SHIP_TYPE_NAMES}
                        mode="analysis"
                        onEdit={handleEditPiece}
                        initialShipId={initialShipId ?? undefined}
                        initialRole={initialRole ?? undefined}
                        initialStats={initialStats}
                        initialStatFilterMode={initialStatMode}
                        initialGearSets={initialSets}
                        onSaveAsWishlist={handleSaveAsWishlist}
                    />
                )}
                {activeTab === 'calibration' && (
                    <GearCalibrationAnalysis
                        inventory={inventory}
                        shipRoles={SHIP_TYPE_NAMES}
                        onEdit={handleEditPiece}
                        onCalibrate={handleOpenCalibration}
                        initialShipId={initialShipId}
                        initialSubTab={initialSubTab}
                    />
                )}
                {activeTab === 'simulation' && (
                    <GearUpgradeAnalysis
                        inventory={inventory}
                        shipRoles={SHIP_TYPE_NAMES}
                        mode="simulation"
                        onEdit={handleEditPiece}
                    />
                )}
                {activeTab === 'wishlist' && (
                    <GearWishlistTab
                        inventory={inventory}
                        draft={wishlistDraft}
                        onDraftHandled={() => setWishlistDraft(null)}
                        onOpenInAnalysis={handleOpenInAnalysis}
                    />
                )}
                {activeTab === 'sell-filters' && <SellFiltersTab inventory={inventory} />}

                <ConfirmModal
                    isOpen={showDeleteConfirm}
                    onClose={() => {
                        setShowDeleteConfirm(false);
                        setPendingDeleteId(null);
                    }}
                    onConfirm={() => {
                        if (pendingDeleteId) void handleDeleteGearPiece(pendingDeleteId);
                    }}
                    title="Delete Gear Piece"
                    message={
                        pendingDeletePieceEquipped
                            ? 'This gear piece is currently equipped. Are you sure you want to delete it?'
                            : 'Are you sure you want to delete this gear piece?'
                    }
                    confirmLabel="Delete"
                    cancelLabel="Cancel"
                />

                <CalibrationModal
                    isOpen={calibrationModalOpen}
                    onClose={handleCloseCalibration}
                    gear={calibratingGear}
                    onConfirm={(gearId, shipId) => void handleConfirmCalibration(gearId, shipId)}
                    onRemoveCalibration={(gearId) => void handleRemoveCalibration(gearId)}
                    initialShipId={calibrationInitialShipId}
                />
            </PageLayout>
        </>
    );
};

export default GearPage;
