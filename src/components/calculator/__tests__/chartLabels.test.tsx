// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SecurityEHPChart } from '../SecurityEHPChart';
import { DPSChart } from '../DPSChart';
import { DefensePenetrationChart } from '../DefensePenetrationChart';
import type { DefenseShipConfig } from '../../../types/calculator';

// jsdom has no layout, so recharts draws nothing: these stand-ins expose what each chart is handed.
const scatter = vi.hoisted(() => ({ data: [] as { isBest?: boolean }[][] }));
vi.mock('recharts', async () => {
    const actual = await vi.importActual<typeof import('recharts')>('recharts');
    const passthrough = ({ children }: { children?: React.ReactNode }) => <svg>{children}</svg>;
    const identity = { scale: (v: number) => v };
    return {
        ...actual,
        ScatterChart: passthrough,
        ComposedChart: passthrough,
        XAxis: () => null,
        YAxis: () => null,
        Tooltip: () => null,
        CartesianGrid: () => null,
        Line: () => null,
        LabelList: () => null,
        Scatter: ({ data }: { data: { isBest?: boolean }[] }) => {
            scatter.data.push(data);
            return null;
        },
        Customized: ({ component }: { component: (p: unknown) => React.ReactNode }) => (
            <>{component({ xAxisMap: { x: identity }, yAxisMap: { y: identity } })}</>
        ),
    };
});
vi.mock('../../ui/charts', async () => {
    const actual = await vi.importActual<typeof import('../../ui/charts')>('../../ui/charts');
    return {
        ...actual,
        BaseChart: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    };
});

vi.mock('../../../hooks/useThemeColors', () => ({ useThemeColors: () => ({}) }));

const tank = (id: string, defense: number) =>
    ({ id, name: 'Aegis', hp: 20000, defense, security: 100 }) as unknown as DefenseShipConfig;

beforeEach(() => {
    scatter.data.length = 0;
});

describe('SecurityEHPChart', () => {
    it('stars one best config when two configs share a ship name', () => {
        render(
            <SecurityEHPChart configs={[tank('a', 5000), tank('b', 9000)]} buffTotals={new Map()} />
        );
        const ships = scatter.data.find((points) => points.some((p) => 'isBest' in p))!;
        expect(ships.map((p) => p.isBest)).toEqual([false, true]);
    });
});

describe('DPSChart', () => {
    it('colours the map against the best DPS, as its legend says', () => {
        const { container } = render(
            <DPSChart
                ships={[{ id: 'a', name: 'Nova', attack: 9000, critRate: 100, critDamage: 100 }]}
            />
        );
        // Identity scales: the cell at 100% crit damage and 9000 attack, i.e. exactly max DPS.
        const cell = container.querySelector('rect[x="100"][y="8250"]');
        expect(cell?.getAttribute('fill')).toBe('#FFD700');
    });
});

describe('DefensePenetrationChart', () => {
    it('labels 2,500 defense as 2.5k and keeps round values short', () => {
        render(<DefensePenetrationChart />);
        expect(screen.getByText('2.5k Defense')).toBeInTheDocument();
        expect(screen.getByText('5k Defense')).toBeInTheDocument();
    });
});
