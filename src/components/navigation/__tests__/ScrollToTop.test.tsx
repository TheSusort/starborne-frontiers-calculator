// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom';
import { ScrollToTop } from '../ScrollToTop';

const scrollTo = vi.fn();
let navigate: NavigateFunction;

const Probe = () => {
    navigate = useNavigate();
    return null;
};

const go = (to: string | number) =>
    act(async () => {
        await (typeof to === 'number' ? navigate(to) : navigate(to));
    });

describe('ScrollToTop', () => {
    beforeEach(() => {
        window.scrollTo = scrollTo;
        scrollTo.mockClear();
        render(
            <MemoryRouter initialEntries={['/ships']}>
                <ScrollToTop />
                <Probe />
            </MemoryRouter>
        );
    });

    it('starts a newly opened page at its top', async () => {
        await go('/gear');
        expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    });

    it('leaves the position alone on first load, on back, on a hash link and on a filter change', async () => {
        expect(scrollTo).not.toHaveBeenCalled();
        await go('/ships?rarity=epic');
        expect(scrollTo).not.toHaveBeenCalled();
        await go('/documentation#autogear');
        expect(scrollTo).not.toHaveBeenCalled();
        await go(-1);
        expect(scrollTo).not.toHaveBeenCalled();
    });
});
