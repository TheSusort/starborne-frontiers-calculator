// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { loadShipModel, modelUrls, noseUpCorrection } from '../shipModelLoader';

vi.mock('three/examples/jsm/loaders/FBXLoader.js', () => ({
    FBXLoader: class {
        parse = vi.fn();
    },
}));

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('shipModelLoader', () => {
    it('builds the official render URLs', () => {
        expect(modelUrls('Atlas_4')).toEqual({
            fbx: 'https://starborne.com/ship-renders/Atlas_4/Atlas_4_LOD0.fbx',
            albedo: 'https://starborne.com/ship-renders/Atlas_4/Atlas_4_A.webp',
            emissive: 'https://starborne.com/ship-renders/Atlas_4/Atlas_4_E.webp',
            normal: 'https://starborne.com/ship-renders/Atlas_4/Atlas_4_N.webp',
            orm: 'https://starborne.com/ship-renders/Atlas_4/Atlas_4_ORM.webp',
        });
    });

    it('escapes the key in the URLs', () => {
        expect(modelUrls('a/../b').fbx).toBe(
            'https://starborne.com/ship-renders/a%2F..%2Fb/a%2F..%2Fb_LOD0.fbx'
        );
    });

    it('rejects when the download outlasts the timeout', async () => {
        vi.stubGlobal('fetch', () => new Promise(() => {}));
        vi.useFakeTimers();
        const p = loadShipModel('Slow_1');
        const assertion = expect(p).rejects.toThrow(/timed out/);
        await vi.advanceTimersByTimeAsync(10_000);
        await assertion;
    });

    it('asks again for a picture that stalled the last time', async () => {
        // A browser that decodes pictures off the main thread.
        vi.stubGlobal('ImageData', class {});
        vi.stubGlobal('createImageBitmap', async () => ({ close: () => undefined }));
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            drawImage: () => undefined,
            getImageData: () => ({ data: [0] }),
        } as unknown as CanvasRenderingContext2D);
        const asked: string[] = [];
        vi.stubGlobal('fetch', (request: Request) => {
            asked.push(request.url);
            return new Promise((_, reject) => {
                request.signal.addEventListener('abort', () => reject(new Error('aborted')));
            });
        });
        vi.useFakeTimers();
        vi.resetModules();
        const { loadShipModel: load } = await import('../shipModelLoader');
        for (let attempt = 1; attempt <= 2; attempt++) {
            const assertion = expect(load('Stalled_1')).rejects.toThrow(/timed out/);
            await vi.advanceTimersByTimeAsync(10_000);
            await assertion;
            expect(asked.filter((url) => url.endsWith('_A.webp'))).toHaveLength(attempt);
        }
    });
});

describe('noseUpCorrection', () => {
    it('leaves a nose-forward model alone', () => {
        expect(noseUpCorrection({ x: 0.5, y: 0.2, z: 1.7 }, { x: 0, y: 0.02, z: -0.8 })).toBe(0);
    });

    it('leaves a tall model whose engines face backwards alone', () => {
        expect(noseUpCorrection({ x: 0.4, y: 0.7, z: 0.6 }, { x: 0, y: 0, z: -0.3 })).toBe(0);
    });

    it('leaves a model with belly engines alone when it is longest front to back', () => {
        expect(noseUpCorrection({ x: 0.6, y: 0.3, z: 0.7 }, { x: 0, y: -0.04, z: -0.02 })).toBe(0);
    });

    it('turns a nose-up model, engines at the bottom, nose-forward', () => {
        expect(noseUpCorrection({ x: 0.6, y: 0.74, z: 0.3 }, { x: 0, y: -0.34, z: 0.04 })).toBe(
            Math.PI / 2
        );
    });

    it('turns a nose-down model nose-forward', () => {
        expect(noseUpCorrection({ x: 0.6, y: 0.74, z: 0.3 }, { x: 0, y: 0.34, z: 0.04 })).toBe(
            -Math.PI / 2
        );
    });

    it('leaves a model without engine markers alone', () => {
        expect(noseUpCorrection({ x: 0.6, y: 0.74, z: 0.3 }, null)).toBe(0);
    });
});
