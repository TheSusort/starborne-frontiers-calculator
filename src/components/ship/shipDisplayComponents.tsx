import React, { memo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AffinityName, Ship } from '../../types/ship';
import {
    SHIP_TYPES,
    getFaction,
    RARITIES,
    IMPLANT_SLOT_ORDER,
    ImplantSlotName,
} from '../../constants';
import {
    Button,
    CloseIcon,
    EditIcon,
    LockIcon,
    UnlockedLockIcon,
    InfoIcon,
    Tooltip,
    CalibrationIcon,
    CopyIcon,
    ClockIcon,
    SearchIcon,
    ShieldIcon,
    HealingIcon,
} from '../ui';
import { MenuIcon } from '../ui/icons/MenuIcon';
import { Dropdown } from '../ui/Dropdown';
import { GearIcon } from '../ui/icons/GearIcon';
import { ChartIcon } from '../ui/icons/ChartIcon';
import { TargetIcon } from '../ui/icons/TargetIcon';
import { CompareIcon } from '../ui/icons/CompareIcon';
import { CheckIcon } from '../ui/icons/CheckIcon';
import { GearPieceDisplay } from '../gear/GearPieceDisplay';
import { GearPiece } from '../../types/gear';
import { TrophyIcon } from '../ui/icons/TrophyIcon';
import { Image } from '../ui/Image';
import { getImplantData } from '../../constants/implants';
import { ImageIcon } from '../ui/icons/ImageIcon';
import { StatBreakdown as StatsBreakdownType } from '../../utils/ship/statsCalculator';
import { StatList } from '../stats/StatList';
import { StatBreakdown } from '../stats/StatBreakdown';

export type PanelVariant = 'default' | 'compact';

export interface ShipDisplayProps {
    ship: Ship;
    variant?: 'full' | 'compact' | 'extended';
    panelVariant?: PanelVariant;
    onEdit?: (ship: Ship) => void;
    onRemove?: (id: string) => void;
    selected?: boolean;
    onClick?: () => void;
    children?: React.ReactNode;
    onToggleStarred?: (shipId: string) => Promise<void>;
    onLockEquipment?: (ship: Ship) => Promise<void>;
    onQuickAdd?: (ship: Ship) => Promise<void>;
    isAdded?: boolean;
    contentClassName?: string;
    onAddToComparison?: (shipId: string) => void;
    isInComparison?: boolean;
    onBioClick?: (shipName: string) => void;
    onSaveAsLoadout?: (ship: Ship) => void;
}

export const ShipIcon = memo(
    ({ iconUrl, name, className }: { iconUrl: string; name: string; className?: string }) => (
        <img src={iconUrl} alt={name} className={`w-4 ${className}`} />
    )
);
ShipIcon.displayName = 'ShipIcon';

export const AFFINITY_HEADER_COLORS: Record<AffinityName, string> = {
    chemical: '#0d3b22',
    electric: '#0a1a4a',
    thermal: '#6b3a0d',
    antimatter: '#2c1a59',
};

export const getAffinityClass = (affinity: AffinityName): string => {
    switch (affinity) {
        case 'chemical':
            return 'filter-chemical';
        case 'electric':
            return 'filter-electric';
        case 'thermal':
            return 'filter-thermal';
        case 'antimatter':
            return 'filter-antimatter';
        default:
            return '';
    }
};

export const ShipHeader = memo(
    ({
        ship,
        variant = 'full',
        minWidth = false,
    }: {
        ship: Ship;
        variant?: 'full' | 'compact' | 'extended';
        minWidth?: boolean;
    }) => {
        const faction = getFaction(ship.faction);
        return (
            <div>
                <div
                    className={`flex items-center gap-1 min-h-[28px] ${minWidth ? 'min-w-[100px]' : ''}`}
                >
                    {ship.type && SHIP_TYPES[ship.type] && (
                        <ShipIcon
                            iconUrl={SHIP_TYPES[ship.type].iconUrl}
                            name={SHIP_TYPES[ship.type].name}
                            className={`${ship.affinity ? getAffinityClass(ship.affinity) : ''}`}
                        />
                    )}
                    {faction && <ShipIcon iconUrl={faction.iconUrl} name={faction.name} />}
                    <span
                        className={`${variant === 'compact' ? 'text-sm' : 'lg:text-sm'} font-secondary ${RARITIES[ship.rarity || 'common'].textColor}`}
                    >
                        {ship.name}
                    </span>
                </div>
                {((ship.refits?.length ?? 0) > 0 || (ship.rank ?? 0) > 0) && (
                    <div className="flex items-center gap-1">
                        {Array.from({ length: 6 }, (_, index) => (
                            <span
                                key={index}
                                className={`text-xs tracking-tightest ${index < ship.refits?.length ? 'text-yellow-400' : ship.rank && index < ship.rank ? 'text-theme-text' : 'text-theme-text-secondary'}`}
                            >
                                ★
                            </span>
                        ))}
                    </div>
                )}
            </div>
        );
    }
);
ShipHeader.displayName = 'ShipHeader';

interface ShipActionsDropdownProps {
    ship: Ship;
    onEdit?: (ship: Ship) => void;
    onRemove?: (id: string) => void;
    onAddToComparison?: (shipId: string) => void;
    isInComparison?: boolean;
    onCopyAsImage?: () => void;
    onSaveAsLoadout?: (ship: Ship) => void;
    showCalibrateGear?: boolean;
}

export const ShipActionsDropdown: React.FC<ShipActionsDropdownProps> = ({
    ship,
    onEdit,
    onRemove,
    onAddToComparison,
    isInComparison,
    onCopyAsImage,
    onSaveAsLoadout,
    showCalibrateGear = false,
}) => {
    const navigate = useNavigate();

    return (
        <Dropdown
            trigger={
                <Button
                    variant="secondary"
                    size="sm"
                    aria-label="Ship actions"
                    title="Ship actions"
                >
                    <MenuIcon />
                </Button>
            }
        >
            <Dropdown.Item
                onClick={(e) => {
                    e.stopPropagation();
                    void navigate(`/ships/${ship.id}`);
                }}
            >
                <div className="flex items-center gap-2">
                    <InfoIcon />
                    <span>Ship info</span>
                </div>
            </Dropdown.Item>

            <Dropdown.Item
                onClick={(e) => {
                    e.stopPropagation();
                    void navigate(`/autogear?shipId=${ship.id}`);
                }}
            >
                <div className="flex items-center gap-2">
                    <GearIcon />
                    <span>Optimize gear</span>
                </div>
            </Dropdown.Item>

            <Dropdown.Item
                onClick={(e) => {
                    e.stopPropagation();
                    void navigate(`/simulation?shipId=${ship.id}`);
                }}
            >
                <div className="flex items-center gap-2">
                    <ChartIcon />
                    <span>Simulate ship</span>
                </div>
            </Dropdown.Item>

            <Dropdown.Submenu
                label={
                    <div className="flex items-center gap-2">
                        <TargetIcon />
                        <span>Calculators</span>
                    </div>
                }
            >
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        void navigate(`/damage?shipId=${ship.id}`);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <TargetIcon />
                        <span>DPS Calculator</span>
                    </div>
                </Dropdown.Item>
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        void navigate(`/defense?shipId=${ship.id}`);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <ShieldIcon />
                        <span>Defense Calculator</span>
                    </div>
                </Dropdown.Item>
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        void navigate(`/healing?shipId=${ship.id}`);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <HealingIcon />
                        <span>Healing Calculator</span>
                    </div>
                </Dropdown.Item>
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        void navigate(`/damage-deconstruction?shipId=${ship.id}`);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <SearchIcon />
                        <span>Hit Deconstruction</span>
                    </div>
                </Dropdown.Item>
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        void navigate(`/speed?shipId=${ship.id}`);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <ClockIcon />
                        <span>Speed Calculator</span>
                    </div>
                </Dropdown.Item>
            </Dropdown.Submenu>

            {showCalibrateGear && (
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        void navigate(`/gear?tab=calibration&subTab=ship&shipId=${ship.id}`);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <CalibrationIcon />
                        <span>Calibrate gear</span>
                    </div>
                </Dropdown.Item>
            )}

            {onCopyAsImage && (
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        onCopyAsImage();
                    }}
                >
                    <div className="flex items-center gap-2">
                        <ImageIcon />
                        <span>Copy as image</span>
                    </div>
                </Dropdown.Item>
            )}

            {onSaveAsLoadout && Object.keys(ship.equipment || {}).length > 0 && (
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        onSaveAsLoadout(ship);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <CopyIcon />
                        <span>Save as loadout</span>
                    </div>
                </Dropdown.Item>
            )}

            {onAddToComparison && !isInComparison && (
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        onAddToComparison(ship.id);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <CompareIcon />
                        <span>Add to comparison</span>
                    </div>
                </Dropdown.Item>
            )}

            {onEdit && (
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        onEdit(ship);
                    }}
                >
                    <div className="flex items-center gap-2">
                        <EditIcon />
                        <span>Edit ship</span>
                    </div>
                </Dropdown.Item>
            )}
            {onRemove && (
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        onRemove(ship.id);
                    }}
                    className="text-red-500"
                >
                    <div className="flex items-center gap-2">
                        <CloseIcon />
                        <span>Remove ship</span>
                    </div>
                </Dropdown.Item>
            )}
        </Dropdown>
    );
};

interface LockEquipmentButtonProps {
    ship: Ship;
    onLockEquipment: (ship: Ship) => Promise<void>;
}

export const LockEquipmentButton: React.FC<LockEquipmentButtonProps> = ({
    ship,
    onLockEquipment,
}) => (
    <Button
        variant="secondary"
        size="sm"
        title={ship.equipmentLocked ? 'Unlock equipment' : 'Lock equipment'}
        onClick={(e) => {
            e.stopPropagation();
            void (async () => {
                try {
                    await onLockEquipment(ship);
                } catch (error) {
                    console.error('Failed to update lock state:', error);
                }
            })();
        }}
    >
        {ship.equipmentLocked ? <LockIcon /> : <UnlockedLockIcon />}
    </Button>
);

interface QuickAddButtonsProps {
    ship: Ship;
    onQuickAdd: (ship: Ship) => Promise<void>;
    isAdded?: boolean;
    onAddToComparison?: (shipId: string) => void;
    isInComparison?: boolean;
    showLeaderboard?: boolean;
    onBioClick?: (shipName: string) => void;
}

export const QuickAddButtons: React.FC<QuickAddButtonsProps> = ({
    ship,
    onQuickAdd,
    isAdded,
    onAddToComparison,
    isInComparison,
    showLeaderboard = false,
    onBioClick,
}) => {
    const navigate = useNavigate();

    const handleLeaderboardClick = (shipName: string) => {
        void navigate(`/ships/leaderboard/${encodeURIComponent(shipName)}`);
    };

    if (onBioClick || showLeaderboard) {
        return (
            <Dropdown
                trigger={
                    <Button
                        variant="secondary"
                        size="sm"
                        aria-label="Ship actions"
                        title="Ship actions"
                    >
                        <MenuIcon />
                    </Button>
                }
            >
                {onAddToComparison && !isInComparison && (
                    <Dropdown.Item
                        onClick={(e) => {
                            e.stopPropagation();
                            onAddToComparison(ship.id);
                        }}
                    >
                        <div className="flex items-center gap-2">
                            <CompareIcon />
                            <span>Add to comparison</span>
                        </div>
                    </Dropdown.Item>
                )}
                {showLeaderboard && (
                    <Dropdown.Item
                        onClick={(e) => {
                            e.stopPropagation();
                            handleLeaderboardClick(ship.name);
                        }}
                    >
                        <div className="flex items-center gap-2">
                            <TrophyIcon />
                            <span>Leaderboard</span>
                        </div>
                    </Dropdown.Item>
                )}
                <Dropdown.Item
                    onClick={(e) => {
                        e.stopPropagation();
                        if (!isAdded) void onQuickAdd(ship);
                    }}
                    className={isAdded ? 'text-theme-text-secondary' : ''}
                >
                    <div className="flex items-center gap-2">
                        {isAdded ? (
                            <CheckIcon />
                        ) : (
                            <div className="w-4 h-4 flex items-center justify-center">+</div>
                        )}
                        <span>{isAdded ? 'Already in fleet' : 'Add to fleet'}</span>
                    </div>
                </Dropdown.Item>
                {onBioClick && ship.bio && (
                    <Dropdown.Item
                        onClick={(e) => {
                            e.stopPropagation();
                            onBioClick(ship.name);
                        }}
                    >
                        <div className="flex items-center gap-2">
                            <InfoIcon />
                            <span>Read bio</span>
                        </div>
                    </Dropdown.Item>
                )}
            </Dropdown>
        );
    }

    return (
        <>
            {onAddToComparison && !isInComparison && (
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={(e) => {
                        e.stopPropagation();
                        onAddToComparison(ship.id);
                    }}
                    title="Add to comparison"
                >
                    <CompareIcon />
                </Button>
            )}
            <Button
                onClick={() => {
                    if (!isAdded) void onQuickAdd(ship);
                }}
                disabled={isAdded}
                variant="secondary"
                size="sm"
                title={isAdded ? 'Already in fleet' : 'Add to fleet'}
            >
                {isAdded ? <CheckIcon /> : <div className="w-4 h-4">+</div>}
            </Button>
        </>
    );
};

interface ImplantsDisplayProps {
    ship: Ship;
    getGearPiece: (id: string) => GearPiece | undefined;
}

export const ImplantsDisplay: React.FC<ImplantsDisplayProps> = ({ ship, getGearPiece }) => {
    const [hoveredImplantSlot, setHoveredImplantSlot] = useState<ImplantSlotName | null>(null);
    const implantTooltipRefs = React.useRef<Record<string, HTMLDivElement | null>>({});

    if (!ship.implants || Object.keys(ship.implants).length === 0) {
        return null;
    }

    return (
        <div className="relative">
            <div className="flex items-center gap-2 text-theme-text border-b py-1 border-dark-lighter">
                <span>Implants:</span>
                <div className="flex items-center gap-1 ms-auto">
                    {IMPLANT_SLOT_ORDER.map((slot) => {
                        const implantId = ship.implants?.[slot];
                        if (!implantId) return null;
                        const gear = getGearPiece(implantId);
                        if (!gear?.setBonus) return null;
                        const implant = getImplantData(gear.setBonus);
                        if (!implant?.imageKey) return null;
                        const rarity = gear.rarity || 'common';
                        return (
                            <div
                                key={slot}
                                ref={(el) => {
                                    implantTooltipRefs.current[slot] = el;
                                }}
                                className={`border ${RARITIES[rarity].borderColor} cursor-help`}
                                onMouseEnter={() => setHoveredImplantSlot(slot)}
                                onMouseLeave={() => setHoveredImplantSlot(null)}
                            >
                                <Image
                                    src={implant.imageKey}
                                    alt={implant.name}
                                    className="w-5 h-5"
                                />
                            </div>
                        );
                    })}
                </div>
            </div>
            {hoveredImplantSlot && ship.implants?.[hoveredImplantSlot] && (
                <Tooltip
                    isVisible={true}
                    className="flex flex-col gap-2 bg-dark border border-dark-lighter p-2 w-[256px]"
                    targetElement={implantTooltipRefs.current[hoveredImplantSlot]}
                >
                    <GearPieceDisplay
                        gear={getGearPiece(ship.implants[hoveredImplantSlot]) as GearPiece}
                        mode="subcompact"
                        small
                    />
                </Tooltip>
            )}
        </div>
    );
};

interface ShipStatsDisplayProps {
    variant: 'full' | 'compact' | 'extended';
    statsBreakdown: StatsBreakdownType;
}

export const ShipStatsDisplay: React.FC<ShipStatsDisplayProps> = ({ variant, statsBreakdown }) => (
    <div className="flex items-center justify-between">
        <div className="flex-grow">
            {variant === 'full' && <StatList stats={statsBreakdown.final} />}
            {variant === 'extended' && <StatBreakdown breakdown={statsBreakdown} />}
        </div>
    </div>
);

interface ShipCopiesBadgeProps {
    copies?: number;
}

export const ShipCopiesBadge: React.FC<ShipCopiesBadgeProps> = ({ copies }) => {
    if (!copies || copies <= 1) {
        return null;
    }

    return (
        <div className="flex items-center gap-1 justify-end px-4 pb-2">
            <span className="text-theme-text text-sm">x{copies}</span>
            <CopyIcon />
        </div>
    );
};
