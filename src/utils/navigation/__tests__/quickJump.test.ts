import { describe, it, expect } from 'vitest';
import { NAVIGATION_LINKS } from '../../../constants/navigation';
import { pageDestinations, searchDestinations, shipDestinations } from '../quickJump';

const pages = pageDestinations(NAVIGATION_LINKS);
const ships = shipDestinations([
    { id: 'low', name: 'Meiying', level: 10 },
    { id: 'high', name: 'Meiying', level: 60 },
    { id: 'star', name: 'Amei', level: 1, starred: true },
]);
const search = (query: string, limit = 50) =>
    searchDestinations([...pages, ...ships], query, limit).map((d) => d.to);

describe('quick jump', () => {
    it('lists pages under their group and leaves out the groups themselves', () => {
        expect(pages.map((p) => p.to)).not.toContain('/manager');
        expect(pages.filter((p) => p.label === 'Ships').map((p) => [p.to, p.detail])).toEqual([
            ['/ships', 'Manager'],
            ['/ships/index', 'Database'],
        ]);
    });

    it('puts starred ships first, then the highest level', () => {
        expect(ships.slice(0, 3).map((s) => s.to)).toEqual([
            '/ships/star',
            '/ships/high',
            '/ships/low',
        ]);
    });

    it('ranks a name that starts with the query over one that only contains it', () => {
        expect(search('mei')).toEqual([
            '/ships/high',
            '/ships/low',
            '/autogear?shipId=high',
            '/autogear?shipId=low',
            '/ships/star',
            '/autogear?shipId=star',
        ]);
    });

    it('needs every word to match, in any order and any case', () => {
        expect(search('MEI autogear')[0]).toBe('/autogear?shipId=high');
        expect(search('database ships')).toEqual(['/ships/index']);
        expect(search('gear nowhere')).toEqual([]);
    });

    it('returns everything in order for an empty query, up to the limit', () => {
        expect(search(' ', 2)).toEqual(['/', '/basics']);
    });
});
