import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FOLDER = join(__dirname, '..');
/** Its passes draw to plain textures, where nothing is multisampled. */
const BAKES = 'bake.ts';

const lines = readdirSync(FOLDER)
    .filter((file) => file.endsWith('.ts') && file !== BAKES)
    .flatMap((file) =>
        readFileSync(join(FOLDER, file), 'utf8')
            .split('\n')
            .map((text, i) => ({ text: text.trim(), at: `${file}:${i + 1}` }))
    );

describe('the shaders of the effects', () => {
    // Multisampling extrapolates a plain varying outside a sliver of a triangle. One pixel of the
    // huge negative colour that comes of it, spread by the bloom, blacks out the whole picture.
    it('declare every varying flat or centroid', () => {
        const declared = lines.filter(({ text }) => /\bvarying (float|vec[234]|int) /.test(text));
        expect(declared.length).toBeGreaterThan(20);
        const plain = declared.filter(
            ({ text }) =>
                (text.match(/\bvarying /g) ?? []).length !==
                (text.match(/\b(flat|centroid) varying /g) ?? []).length
        );
        expect(plain).toEqual([]);
    });
});
