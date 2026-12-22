// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ShipConfigCard } from '../ShipConfigCard';
import type { DPSShipConfig } from '../../../types/calculator';

vi.mock('../../../contexts/ShipsContext', () => ({
    useShips: () => ({ getShipById: () => undefined }),
}));
// Sidebar imports /favicon.ico?url, which Vitest cannot resolve.
vi.mock('../../ui/layout/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('../../ship/ShipSelector', () => ({ ShipSelector: () => null }));
vi.mock('../../skills/SkillSlotList', () => ({ SkillSlotList: () => null }));

const renderCard = (overrides: Partial<DPSShipConfig>, enemySecurity = 100) => {
    const config = {
        id: 'c1',
        name: 'Config',
        attack: 1000,
        defensePenetration: 0,
        crit: 0,
        critDamage: 0,
        speed: 100,
        hacking: 200,
        defence: 0,
        hp: 0,
        chargeCount: 0,
        startCharged: false,
        affinity: 'antimatter',
        shipSkills: { slots: [] },
        ...overrides,
    } as unknown as DPSShipConfig;
    render(
        <ShipConfigCard
            config={config}
            isBest={false}
            isComparing={false}
            simResult={undefined}
            bestTotalDamage={undefined}
            bestVsSecondLabel={null}
            rounds={10}
            onRemove={vi.fn()}
            onUpdate={vi.fn()}
            onSelectShip={vi.fn()}
            onStartChargedChange={vi.fn()}
            onShipSkillsChange={vi.fn()}
            onAllyChargeChange={vi.fn()}
            enemyAffinity="thermal"
            enemySecurity={enemySecurity}
            teamActors={[]}
            enemySpeed={100}
            critCap={100}
            critPenalty={0}
        />
    );
    return screen.getByText(/^Landing:/).textContent;
};

describe('ShipConfigCard debuff landing chance', () => {
    it('is plain hacking minus security in a neutral matchup', () => {
        expect(renderCard({ affinity: 'antimatter' }, 150)).toBe('Landing: 50% vs enemy');
    });

    it('scales hacking down at an affinity disadvantage', () => {
        // chemical into thermal: 200 * 0.75 - 100
        expect(renderCard({ affinity: 'chemical' })).toBe('Landing: 50% vs enemy');
    });

    it('scales hacking up at an affinity advantage', () => {
        // electric into thermal: 150 * 1.25 - 100 = 87.5, shown rounded down
        expect(renderCard({ affinity: 'electric', hacking: 150 })).toBe('Landing: 87% vs enemy');
    });

    it('is certain for a ship whose debuffs always land', () => {
        expect(
            renderCard({ hacking: 0, shipSkills: { slots: [], alwaysLandsDebuffs: true } })
        ).toBe('Landing: 100% vs enemy');
    });
});
