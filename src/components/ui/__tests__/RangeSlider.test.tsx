// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RangeSlider } from '../RangeSlider';

describe('RangeSlider', () => {
    it('is a named range input with its bounds and value', () => {
        render(
            <RangeSlider
                label="Crit damage"
                min={0}
                max={400}
                step={5}
                value={150}
                onChange={vi.fn()}
            />
        );
        const slider = screen.getByRole('slider', { name: 'Crit damage' });
        expect(slider).toHaveAttribute('min', '0');
        expect(slider).toHaveAttribute('max', '400');
        expect(slider).toHaveAttribute('step', '5');
        expect(slider).toHaveValue('150');
    });

    it('reports the new value as a number', () => {
        const onChange = vi.fn();
        render(
            <RangeSlider label="Crit damage" min={0} max={400} value={150} onChange={onChange} />
        );
        fireEvent.change(screen.getByRole('slider'), { target: { value: '220' } });
        expect(onChange).toHaveBeenCalledWith(220);
    });
});
