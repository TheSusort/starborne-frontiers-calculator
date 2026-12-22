// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { FileUpload } from '../FileUpload';

describe('FileUpload', () => {
    it('resets the input, so choosing the same file again is a new choice', () => {
        const onFileSelect = vi.fn();
        const { container } = render(<FileUpload label="File 1" onFileSelect={onFileSelect} />);
        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        const file = new File(['{}'], 'ships.json');
        // jsdom never fills a file input's value, so watch the write itself.
        const setValue = vi.fn();
        Object.defineProperty(input, 'value', { set: setValue, get: () => 'ships.json' });

        fireEvent.change(input, { target: { files: [file] } });

        expect(onFileSelect).toHaveBeenCalledWith(file);
        expect(setValue).toHaveBeenCalledWith('');
    });
});
