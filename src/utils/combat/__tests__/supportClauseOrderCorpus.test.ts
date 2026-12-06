/**
 * Census of the firing-slot buffs that land after their slot's repairs and shields
 * (`landsAfterSupportClauses`), and a tripwire on the shape it leaves inline: a buff written
 * between a repair or shield and a later damage or support clause that reads it
 * (`isBetweenSupportAndReader`). The turn has no per-clause stat fold, so such a buff would boost
 * the earlier repair too; a shipped kit with that shape fails here and needs one.
 *
 * CORPUS ACCESS: both reference files are gitignored; this census fails if either is missing.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { buildTraceShip } from '../../../../scripts/lib/traceShipFactory';
import { csvAvailable, loadShipSkillRecords } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import { isBetweenSupportAndReader, landsAfterSupportClauses } from '../castClauseOrder';
import type { Ability } from '../../../types/abilities';
import type { Ship } from '../../../types/ship';

const firingBuffs = (pick: (all: readonly Ability[], a: Ability) => boolean): string[] =>
    loadShipSkillRecords()
        .flatMap((rec) =>
            ([0, 2, 4] as const).flatMap((refitLevel) =>
                buildShipAbilities(buildTraceShip(rec.name, { refitLevel }) as Ship)
                    .slots.filter((s) => s.slot === 'active' || s.slot === 'charged')
                    .flatMap((s) =>
                        s.abilities
                            .filter((a) => pick(s.abilities, a))
                            .map(
                                (a) =>
                                    `${rec.name} ${s.slot} ${a.config.type === 'buff' ? a.config.buffName : ''}`
                            )
                    )
            )
        )
        .filter((row, i, rows) => rows.indexOf(row) === i)
        .sort();

describe('firing-slot buffs written after a repair or shield (census)', () => {
    beforeAll(() => {
        if (!csvAvailable() || !shipDataAvailable()) {
            throw new Error(
                'This census requires docs/ship-skills.csv and docs/ship-data.json ' +
                    '(gitignored reference data) — copy them in before running'
            );
        }
    });

    it('the buffs that land after their slot’s repairs and shields are unchanged', () => {
        expect(firingBuffs(landsAfterSupportClauses)).toEqual([
            'AEGIS active Atlas Coordination III',
            'Chimei active Attack Up III',
            'Faust charged Defense Up II',
            'Faust charged Everliving Regeneration II',
            'Makoli charged Defense Up II',
            'Makoli charged Terran Guard II',
            'Nyxen active Atlas Readiness II',
            'Salvation active Binderburg Resilience II',
        ]);
    });

    it('no shipped buff sits between a repair or shield and a later clause that reads it', () => {
        expect(firingBuffs(isBetweenSupportAndReader)).toEqual([]);
    });
});
