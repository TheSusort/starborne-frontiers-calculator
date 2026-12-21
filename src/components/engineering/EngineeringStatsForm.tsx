import React, { useState, useEffect } from 'react';
import { EngineeringStat, Stat, StatName } from '../../types/stats';
import { ShipTypeName, SHIP_TYPES, STATS, isShipTypeName } from '../../constants';
import {
    BaseRoleName,
    ENGINEERING_STATS_BY_ROLE,
    getBaseRole,
    isEngineeringFlatStat,
} from '../../constants/engineeringStats';
import { Button, Select, Input } from '../ui';
import { useEngineeringStats } from '../../hooks/useEngineeringStats';

const BASE_ROLES: BaseRoleName[] = ['ATTACKER', 'DEFENDER', 'SUPPORTER', 'DEBUFFER'];

const valuesOf = (entry?: EngineeringStat | null): Partial<Record<StatName, number>> =>
    Object.fromEntries((entry?.stats ?? []).map((stat) => [stat.name, stat.value]));

interface EngineeringStatsFormProps {
    initialStats?: EngineeringStat | null;
    onSubmit: (stats: EngineeringStat) => void;
}

export const EngineeringStatsForm: React.FC<EngineeringStatsFormProps> = ({
    initialStats,
    onSubmit,
}) => {
    const [chosenRole, setChosenRole] = useState<ShipTypeName | null>(
        initialStats?.shipType ?? null
    );
    const [values, setValues] = useState(() => valuesOf(initialStats));

    const { engineeringStats } = useEngineeringStats();

    // The base roles without stats, plus the role being edited, which can be a sub-role.
    const editedRole = initialStats?.shipType;
    const freeRoles: ShipTypeName[] = BASE_ROLES.filter(
        (role) =>
            role === editedRole || !engineeringStats.stats?.some((stat) => stat.shipType === role)
    );
    const availableRoles =
        editedRole && !freeRoles.includes(editedRole) ? [editedRole, ...freeRoles] : freeRoles;
    const shipTypeOptions = availableRoles.map((role) => ({
        value: role,
        label: SHIP_TYPES[role].name,
    }));

    // A choice that has since been saved (or none yet) falls to the first free role, so creating
    // never lands on a role that already has stats.
    const shipType = availableRoles.find((role) => role === chosenRole) ?? availableRoles[0];

    const stats = shipType
        ? ENGINEERING_STATS_BY_ROLE[getBaseRole(shipType)].map(
              (statName) =>
                  ({
                      name: statName,
                      value: values[statName] ?? 0,
                      type: isEngineeringFlatStat(statName) ? 'flat' : 'percentage',
                  }) as Stat
          )
        : [];

    useEffect(() => {
        setChosenRole(initialStats?.shipType ?? null);
        setValues(valuesOf(initialStats));
    }, [initialStats]);

    const handleRoleChange = (value: string) => {
        // Choosing the current role again keeps what has been typed.
        if (!isShipTypeName(value) || value === shipType) return;
        setChosenRole(value);
        setValues(valuesOf(initialStats));
    };

    const handleValueChange = (statName: StatName, value: number) => {
        setValues((prev) => ({ ...prev, [statName]: value }));
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!shipType) return;
        // Only include stats with non-zero values
        const nonZeroStats = stats.filter((s) => s.value !== 0);
        onSubmit({ shipType, stats: nonZeroStats });
        if (!initialStats) {
            setChosenRole(null);
            setValues({});
        }
    };

    return (
        <form onSubmit={handleSubmit} className="card max-w-md">
            <div className="mb-4">
                {shipType ? (
                    <Select
                        label="Ship Type"
                        value={shipType}
                        onChange={handleRoleChange}
                        options={shipTypeOptions}
                    />
                ) : (
                    <p className="text-theme-text-secondary">
                        Every role has engineering stats. Edit one from the list below.
                    </p>
                )}
            </div>

            <div className="space-y-3">
                {stats.map((stat) => (
                    <div key={stat.name} className="flex items-end gap-4">
                        <div className="flex-1">
                            <Input
                                type="number"
                                label={`${STATS[stat.name].label} (${stat.type === 'flat' ? 'Flat' : '%'})`}
                                value={stat.value}
                                onChange={(e) =>
                                    handleValueChange(stat.name, Number(e.target.value))
                                }
                                min={0}
                            />
                        </div>
                    </div>
                ))}
            </div>

            <Button
                aria-label="Save engineering stats"
                type="submit"
                className="mt-6"
                variant="primary"
                disabled={!shipType}
            >
                Save Engineering Stats
            </Button>
        </form>
    );
};
