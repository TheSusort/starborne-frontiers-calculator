// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LoadoutCard } from '../LoadoutCard';
import type { Ship } from '../../../types/ship';

const { equip } = vi.hoisted(() => ({ equip: vi.fn() }));
vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ equipMultipleGear: equip, getShipFromGearId: () => undefined }),
}));
vi.mock('../../../hooks/useNotification', () => ({
    useNotification: () => ({ addNotification: vi.fn() }),
}));
vi.mock('../../../hooks/useEngineeringStats', () => ({
    useEngineeringStats: () => ({ getEngineeringStatsForShipType: () => undefined }),
}));
vi.mock('../../ship/ShipDisplay', () => ({
    ShipDisplay: (props: { children: React.ReactNode }) => <div>{props.children}</div>,
}));
vi.mock('../../stats/StatList', () => ({ StatList: () => null }));
vi.mock('../../gear/GearSlot', () => ({
    GearSlot: (props: { slotKey: string; onSelect: (slot: string) => void }) => (
        <button onClick={() => props.onSelect(props.slotKey)}>{props.slotKey}</button>
    ),
}));
vi.mock('../../gear/GearInventory', () => ({
    GearInventory: (props: { onEquip: (gear: { id: string }) => void }) => (
        <button onClick={() => props.onEquip({ id: 'picked' })}>pick</button>
    ),
}));

describe('LoadoutCard gear picker', () => {
    it('puts the chosen piece in that slot of the loadout and equips nothing', () => {
        const onUpdate = vi.fn();
        render(
            <LoadoutCard
                ship={{ id: 's1', name: 'Aegis', baseStats: {}, refits: [] } as unknown as Ship}
                equipment={{ weapon: 'w1', hull: 'h1' }}
                availableGear={[]}
                getGearPiece={() => undefined}
                onEquip={vi.fn()}
                onUpdate={onUpdate}
            />
        );
        fireEvent.click(screen.getByText('weapon'));
        fireEvent.click(screen.getByText('pick'));

        expect(onUpdate).toHaveBeenCalledWith({ weapon: 'picked', hull: 'h1' });
        expect(equip).not.toHaveBeenCalled();
    });
});
