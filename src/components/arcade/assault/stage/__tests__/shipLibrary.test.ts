// @vitest-environment jsdom
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isArcadeOpen, isModelPinned } from '../../../ships/modelPins';
import { LOAD_ORDER, ShipLibrary } from '../ships/shipAssets';

interface Pending {
    key: string;
    arrive: () => void;
    fail: () => void;
}
const pending: Pending[] = [];
const trim = vi.fn();

vi.mock('../../../ships/arcadeFlags', () => ({
    shipModelsEnabled: () => true,
    loadShipModelLoader: async () => ({
        trimShipModelsToClosedSize: trim,
        loadShipModel: (key: string) =>
            new Promise((resolve, reject) => {
                pending.push({
                    key,
                    arrive: () => {
                        const group = new THREE.Group();
                        group.add(
                            new THREE.Mesh(
                                new THREE.BoxGeometry(2, 0.5, 3),
                                new THREE.MeshStandardMaterial()
                            )
                        );
                        resolve(group);
                    },
                    fail: () => reject(new Error('offline')),
                });
            }),
    }),
}));

const settle = () => vi.advanceTimersByTimeAsync(50);
const keys = () => pending.map((p) => p.key);
const find = (key: string) => pending.filter((p) => p.key === key).at(-1) as Pending;

describe('ShipLibrary', () => {
    let library: ShipLibrary;
    beforeEach(() => {
        vi.useFakeTimers();
        pending.length = 0;
        library = new ShipLibrary();
    });
    afterEach(() => {
        library.dispose();
        vi.useRealTimers();
    });

    it('loads the most wanted first, two at a time, and the pilot at once', async () => {
        void library.request('Wing_1', 'dart', LOAD_ORDER.wing);
        void library.request('Boss_1', 'dreadnought', LOAD_ORDER.boss);
        void library.request('Fighter_1', 'dart', LOAD_ORDER.fighter);
        await settle();
        expect(keys()).toEqual(['Wing_1', 'Boss_1']);
        void library.request('Pilot_1', 'dart', LOAD_ORDER.pilot);
        await settle();
        expect(keys().at(-1)).toBe('Pilot_1');
        find('Wing_1').arrive();
        find('Boss_1').arrive();
        await settle();
        expect(keys().at(-1)).toBe('Fighter_1');
    });

    it('closes the arcade when it is disposed of, so models under way are dropped', async () => {
        void library.request('Boss_1', 'dreadnought', LOAD_ORDER.boss);
        await settle();
        expect(isArcadeOpen()).toBe(true);
        library.dispose();
        expect(isArcadeOpen()).toBe(false);
        expect(isModelPinned('Boss_1')).toBe(false);
    });

    it('holds the others back while the pilot has the line to itself', async () => {
        library.favourPilot(5);
        void library.request('Boss_1', 'dreadnought', LOAD_ORDER.boss);
        void library.request('Pilot_1', 'dart', LOAD_ORDER.pilot);
        await settle();
        expect(keys()).toEqual(['Pilot_1']);
        find('Pilot_1').arrive();
        await settle();
        expect(keys()).toEqual(['Pilot_1', 'Boss_1']);
    });

    it('gives an official hull, and has it ready the next time', async () => {
        const asked = library.request('A_1', 'dart', LOAD_ORDER.pilot);
        await settle();
        find('A_1').arrive();
        await settle();
        const hull = await asked;
        expect(hull?.official).toBe(true);
        expect(hull?.geometry.getAttribute('aChunk').count).toBe(36);
        expect(library.ready('A_1')).toBe(hull);
    });

    it('tries a failed download again, then gives up, and starts over when asked', async () => {
        const answer = vi.fn();
        void library.request('A_1', 'dart', LOAD_ORDER.pilot).then(answer);
        for (let i = 0; i < 4; i++) {
            await settle();
            expect(pending).toHaveLength(i + 1);
            expect(answer).not.toHaveBeenCalled();
            find('A_1').fail();
            await vi.advanceTimersByTimeAsync(20_000);
        }
        expect(answer).toHaveBeenCalledWith(null);
        void library.request('A_1', 'dart', LOAD_ORDER.pilot);
        await settle();
        expect(pending).toHaveLength(5);
    });

    it('drops what is no longer wanted, also on its way', async () => {
        const kept = library.request('A_1', 'dart', LOAD_ORDER.pilot);
        const dropped = library.request('B_1', 'dart', LOAD_ORDER.fighter);
        await settle();
        library.retain(['A_1', null]);
        expect(await dropped).toBeNull();
        expect(trim).toHaveBeenCalled();
        find('B_1').arrive();
        find('A_1').arrive();
        await settle();
        expect((await kept)?.official).toBe(true);
        expect(library.ready('B_1')).toBeNull();
    });

    it('gives nothing for a ship without a key', async () => {
        expect(await library.request(null, 'dart', LOAD_ORDER.pilot)).toBeNull();
        expect((await library.get(null, 'hauler', 0xff0000)).official).toBe(false);
    });
});
