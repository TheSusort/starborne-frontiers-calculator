// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { GearInventory } from '../GearInventory';
import type { GearPiece } from '../../../types/gear';

vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ gearToShipMap: new Map(), getShipFromGearId: () => undefined }),
}));
vi.mock('../GearPieceDisplay', () => ({
    GearPieceDisplay: ({ gear }: { gear: GearPiece }) => <p data-testid="piece">{gear.id}</p>,
}));

const piece = (id: string, stars: number, level: number, rarity = 'legendary'): GearPiece => ({
    id,
    slot: 'weapon',
    level,
    stars,
    rarity: rarity as GearPiece['rarity'],
    mainStat: { name: 'attack', value: 100, type: 'flat' },
    subStats: [],
    setBonus: 'ATTACK',
});

describe('GearInventory default sort', () => {
    it('lists the best rarity, then stars, then level first', () => {
        render(
            <GearInventory
                inventory={[
                    piece('4star', 4, 16),
                    piece('6star-low', 6, 0),
                    piece('epic', 6, 16, 'epic'),
                    piece('6star-high', 6, 16),
                ]}
                onRemove={vi.fn()}
                onEdit={vi.fn()}
            />
        );
        expect(screen.getAllByTestId('piece').map((el) => el.textContent)).toEqual([
            '6star-high',
            '6star-low',
            '4star',
            'epic',
        ]);
    });
});
