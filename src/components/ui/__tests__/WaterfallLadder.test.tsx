// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { WaterfallLadder, type WaterfallRow } from '../charts/WaterfallLadder';

afterEach(cleanup);

const row = (over: Partial<WaterfallRow>): WaterfallRow => ({
    key: 'r',
    label: 'Row',
    from: 0,
    to: 10,
    valueLabel: '10',
    tone: 'neutral',
    ...over,
});

describe('WaterfallLadder skipped rows', () => {
    it('draws a skipped row as a thin line without a bar track', () => {
        const { container } = render(
            <WaterfallLadder
                label="ladder"
                rows={[
                    row({ key: 'a', label: 'Start' }),
                    row({ key: 'b', label: 'Crit', tone: 'skipped', from: 10, to: 10 }),
                ]}
            />
        );
        const skipped = screen.getByText('Crit').closest('li') as HTMLElement;
        expect(within(skipped).getByText('skipped')).toBeTruthy();
        expect(skipped.querySelector('.h-3')).toBeNull();
        expect(container.querySelectorAll('li .h-3')).toHaveLength(1);
    });

    it('does not let a skipped row set the scale', () => {
        const { container } = render(
            <WaterfallLadder
                label="ladder"
                rows={[
                    row({ key: 'a', to: 10 }),
                    row({ key: 'b', tone: 'skipped', from: 500, to: 500 }),
                ]}
            />
        );
        const bar = container.querySelector('li .h-3 > div') as HTMLElement;
        expect(bar.style.width).toBe('100%');
    });
});

describe('WaterfallLadder split rows', () => {
    it('draws the lost part after the kept part, hatched', () => {
        const { container } = render(
            <WaterfallLadder
                label="ladder"
                scaleMax={100}
                rows={[row({ key: 'a', tone: 'total', from: 0, to: 40, lossTo: 100 })]}
            />
        );
        const [kept, lost] = Array.from(container.querySelectorAll<HTMLElement>('li .h-3 > div'));
        expect(kept.style.width).toBe('40%');
        expect(lost.style.left).toBe('40%');
        expect(lost.style.width).toBe('60%');
        expect(lost.className).toContain('repeating-linear-gradient');
    });
});
