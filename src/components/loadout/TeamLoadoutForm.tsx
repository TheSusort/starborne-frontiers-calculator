import React, { useState } from 'react';
import { Ship } from '../../types/ship';
import { Button, Checkbox, Input } from '../ui';
import { ShipSelector } from '../ship/ShipSelector';
import { TeamLoadout } from '../../types/loadout';
import { hasDuplicateGear } from '../../utils/loadoutGear';

interface TeamLoadoutFormProps {
    onSubmit: (loadout: Omit<TeamLoadout, 'id' | 'createdAt'>) => void;
    existingNames: string[];
    initialValues?: {
        name: string;
        ships: (Ship | null)[];
        shipLoadouts: TeamLoadout['shipLoadouts'];
    };
    onCancel?: () => void;
}

export const TeamLoadoutForm: React.FC<TeamLoadoutFormProps> = ({
    onSubmit,
    existingNames,
    initialValues,
    onCancel,
}) => {
    const [name, setName] = useState(initialValues?.name || '');
    const [selectedShips, setSelectedShips] = useState<(Ship | null)[]>(
        initialValues?.ships || [null, null, null, null, null]
    );
    const [useCurrentGear, setUseCurrentGear] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [gearError, setGearError] = useState<string | null>(null);

    const isEditing = !!initialValues;

    const handleShipSelect = (ship: Ship, position: number) => {
        const newSelectedShips = [...selectedShips];
        newSelectedShips[position] = ship;
        setSelectedShips(newSelectedShips);
        setGearError(null);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        e.stopPropagation();

        if (selectedShips.some((ship) => !ship)) return;

        const trimmedName = name.trim();
        const nameChanged = initialValues ? trimmedName !== initialValues.name : true;

        if (nameChanged && existingNames.includes(trimmedName)) {
            setError('A team loadout with this name already exists');
            return;
        }

        // Ships already in the team keep their saved gear; a new ship starts from what it wears.
        const savedGear = (shipId: string) =>
            useCurrentGear
                ? undefined
                : initialValues?.shipLoadouts.find((saved) => saved.shipId === shipId)?.equipment;
        const shipLoadouts = selectedShips.map((ship, index) => ({
            position: index + 1,
            shipId: ship!.id,
            equipment: savedGear(ship!.id) ?? ship!.equipment,
        }));

        if (hasDuplicateGear(shipLoadouts)) {
            setGearError(
                isEditing && !useCurrentGear
                    ? 'Two of these ships would use the same piece of gear. Choose another ship, or replace the saved gear with what the ships wear now.'
                    : 'Two of these ships would use the same piece of gear. Choose another ship.'
            );
            return;
        }

        onSubmit({
            name: trimmedName,
            shipLoadouts,
        });

        // Clear form
        setName('');
        setSelectedShips([null, null, null, null, null]);
        setError(null);
    };

    return (
        <form onSubmit={handleSubmit} className="card space-y-4">
            <div>
                <Input
                    label="Team Loadout Name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    error={error || undefined}
                />
            </div>

            {selectedShips.map((ship, index) => (
                <div key={index}>
                    <ShipSelector
                        selected={ship}
                        onSelect={(ship) => handleShipSelect(ship, index)}
                    />
                </div>
            ))}

            {isEditing && (
                <Checkbox
                    id="team-loadout-use-current-gear"
                    label="Replace the saved gear with what the ships wear now"
                    checked={useCurrentGear}
                    onChange={(checked) => {
                        setUseCurrentGear(checked);
                        setGearError(null);
                    }}
                />
            )}

            {gearError && (
                <p role="alert" className="text-sm text-red-500">
                    {gearError}
                </p>
            )}

            <div className="flex justify-end gap-2">
                {onCancel && (
                    <Button
                        aria-label="Cancel"
                        type="button"
                        variant="secondary"
                        onClick={onCancel}
                    >
                        Cancel
                    </Button>
                )}
                <Button
                    aria-label={isEditing ? 'Save team loadout' : 'Create team loadout'}
                    type="submit"
                    disabled={selectedShips.some((ship) => !ship) || !name}
                >
                    {isEditing ? 'Save Team Loadout' : 'Create Team Loadout'}
                </Button>
            </div>
        </form>
    );
};
