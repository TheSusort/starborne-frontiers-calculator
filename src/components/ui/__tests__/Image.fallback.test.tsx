// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Image } from '../Image';

// Image reads the cloud name on import, and building a URL throws without one.
vi.hoisted(() => vi.stubEnv('VITE_CLOUDINARY_CLOUD_NAME', 'test'));

describe('Image fallback', () => {
    it('keeps the default placeholder when no fallback is given', () => {
        render(<Image src="" />);
        expect(screen.getByText('No image available')).toBeTruthy();
    });

    it('renders a null fallback as nothing', () => {
        const { container } = render(<Image src="" fallback={null} />);
        expect(container.innerHTML).toBe('');
    });

    it('renders a custom fallback node', () => {
        render(<Image src="" fallback={<b>custom</b>} />);
        expect(screen.getByText('custom')).toBeTruthy();
        expect(screen.queryByText('No image available')).toBeNull();
    });

    it('tries a new src after the previous one failed', () => {
        const { rerender } = render(<Image src="missing" alt="art" />);
        fireEvent.error(screen.getByAltText('art'));
        expect(screen.getByText('No image available')).toBeTruthy();
        rerender(<Image src="present" alt="art" />);
        expect(screen.getByAltText('art')).toBeTruthy();
    });

    it('shows the loading state again for a new src', () => {
        const { rerender } = render(<Image src="first" alt="art" />);
        fireEvent.load(screen.getByAltText('art'));
        expect(screen.getByAltText('art').className).toContain('opacity-100');
        rerender(<Image src="second" alt="art" />);
        expect(screen.getByAltText('art').className).toContain('opacity-0');
        fireEvent.load(screen.getByAltText('art'));
        expect(screen.getByAltText('art').className).toContain('opacity-100');
    });
});
