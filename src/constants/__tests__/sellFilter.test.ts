import { describe, expect, it } from 'vitest';
import { GEAR_SETS } from '../gearSets';
import { RARITIES } from '../rarities';
import { SUBSTAT_RANGES } from '../statValues';
import { SELL_FILTER_RARITIES, SELL_FILTER_SETS, SELL_FILTER_STATS } from '../sellFilter';

describe('sell filter choices', () => {
    it('list every gear set and rarity once', () => {
        expect([...SELL_FILTER_SETS].sort()).toEqual(Object.keys(GEAR_SETS).sort());
        expect([...SELL_FILTER_RARITIES].sort()).toEqual(Object.keys(RARITIES).sort());
    });

    it('list every substat gear can roll', () => {
        const rolled = Object.entries(SUBSTAT_RANGES).flatMap(([name, types]) =>
            Object.keys(types).map((type) => `${name}:${type}`)
        );
        expect(SELL_FILTER_STATS.map((stat) => stat.value).sort()).toEqual(rolled.sort());
    });
});
