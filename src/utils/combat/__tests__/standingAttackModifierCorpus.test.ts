/**
 * Census of the shipped kits whose passive carries a self `attack` modifier
 * (`standingAttackModifiersOf`), with each modifier's gate subjects. Every read of the ship's
 * attack outside its turn (a counter, a reactive proc, an attack-sized reactive repair or shield)
 * folds these at a ctx with no cast and no victim (`effectiveOutgoingStatsOf`), so only an
 * unconditional or shield-gated modifier reads true there. A new row means a kit whose
 * standing attack the out-of-turn read may get wrong: check its gate before updating the list.
 *
 * CORPUS ACCESS: both reference files are gitignored; this census fails if either is missing.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { gateConditions } from '../../abilities/applyAbilities';
import { buildTraceShip } from '../../../../scripts/lib/traceShipFactory';
import { csvAvailable, loadShipSkillRecords } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import { standingAttackModifiersOf } from '../effectiveStats';
import type { Ship } from '../../../types/ship';

describe('standing passive attack modifiers in shipped kits (census)', () => {
    beforeAll(() => {
        if (!csvAvailable() || !shipDataAvailable()) {
            throw new Error(
                'This census requires docs/ship-skills.csv and docs/ship-data.json ' +
                    '(gitignored reference data) — copy them in before running'
            );
        }
    });

    it('the kits that carry one, and their gate subjects, are unchanged', () => {
        const rows = loadShipSkillRecords()
            .flatMap((rec) =>
                ([0, 2, 4] as const).flatMap((refitLevel) =>
                    standingAttackModifiersOf(
                        buildShipAbilities(buildTraceShip(rec.name, { refitLevel }) as Ship)
                    ).map(
                        (a) =>
                            `${rec.name} [${gateConditions(a)
                                .map((c) => c.subject)
                                .join(', ')}]`
                    )
                )
            )
            .filter((row, i, all) => all.indexOf(row) === i)
            .sort();
        expect(rows).toEqual([]);
    });
});
