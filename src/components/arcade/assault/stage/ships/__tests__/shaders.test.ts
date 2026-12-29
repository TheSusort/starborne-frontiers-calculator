import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FOLDER = join(__dirname, '..');

/** What each `varying` statement of the folder declares it with, and where. */
const declared = readdirSync(FOLDER)
    .filter((file) => file.endsWith('.ts'))
    .flatMap((file) =>
        [
            ...readFileSync(join(FOLDER, file), 'utf8').matchAll(/(\w+\s+)?\bvarying\s+\w+\s+\w+/g),
        ].map(([text, before]) => ({ file, text, how: before?.trim() ?? '' }))
    );

describe('the shaders of the ships', () => {
    // Multisampling extrapolates a plain varying outside a sliver of a triangle, and a hull that
    // breaks up is all slivers: the colour that comes of it can be anything at all.
    it('declare every varying flat or centroid', () => {
        expect(declared.length).toBeGreaterThan(8);
        expect(declared.filter(({ how }) => how !== 'flat' && how !== 'centroid')).toEqual([]);
    });
});
