// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { guessTier, parseMeasure, readMeasure, tierBy, writeMeasure } from '../quality';

describe('the stored measure', () => {
    beforeEach(() => localStorage.clear());

    it('comes back as it was stored', () => {
        writeMeasure({ tier: 'medium', step: 4 });
        expect(readMeasure()).toEqual({ tier: 'medium', step: 4 });
    });

    it.each([
        ['nothing', null],
        ['no JSON', '{'],
        ['null', 'null'],
        ['an unknown tier', '{"tier":"ultra","step":1}'],
        ['a step off the scale', '{"tier":"low","step":99}'],
        ['half a step', '{"tier":"low","step":1.5}'],
        ['no step', '{"tier":"low"}'],
    ])('is ignored when it holds %s', (_, text) => {
        expect(parseMeasure(text)).toBeNull();
    });
});

describe('guessTier', () => {
    const desk = { cores: 10, phone: false };
    it.each([
        ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'high'],
        ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'high'],
        ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'medium'],
        ['ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'medium'],
        ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', 'low'],
        ['', 'medium'],
    ])('starts a computer with "%s" at %s', (gpu, tier) => {
        expect(guessTier({ gpu, ...desk })).toBe(tier);
    });

    it.each([
        ['Apple GPU', 'medium'],
        ['Adreno (TM) 740', 'medium'],
        ['Mali-G78', 'medium'],
        ['Adreno (TM) 506', 'low'],
        ['Mali-G52', 'low'],
    ])('starts a phone with "%s" at %s', (gpu, tier) => {
        expect(guessTier({ gpu, cores: 8, phone: true })).toBe(tier);
    });
});

it.each([
    ['low', -1, 'high', 'low'],
    ['high', -1, 'high', 'medium'],
    ['low', 1, 'high', 'medium'],
    ['high', 1, 'high', 'high'],
    ['medium', 1, 'medium', 'medium'],
    ['high', 1, 'medium', 'high'],
    ['low', 0, 'high', 'low'],
] as const)('tierBy takes %s by %i, up to %s, to %s', (tier, by, most, next) => {
    expect(tierBy(tier, by, most)).toBe(next);
});
