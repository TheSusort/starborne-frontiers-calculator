import { existsSync, readFileSync } from 'fs';
import { describe, it, expect } from 'vitest';
import {
    parseTarget,
    parsePattern,
    parseSkillTargeting,
    parseShipTargeting,
    parseTargetingCsv,
} from '../targetingParser';

describe('parseTarget', () => {
    it('maps enemy-side selections', () => {
        expect(parseTarget('front')).toEqual({ raw: 'front', side: 'enemy', selection: 'front' });
        expect(parseTarget('back')).toEqual({ raw: 'back', side: 'enemy', selection: 'back' });
        expect(parseTarget('skip')).toEqual({ raw: 'skip', side: 'enemy', selection: 'skip' });
        expect(parseTarget('all')).toEqual({ raw: 'all', side: 'enemy', selection: 'all' });
    });

    it('maps ally-side selections', () => {
        expect(parseTarget('allies')).toEqual({ raw: 'allies', side: 'ally', selection: 'team' });
        expect(parseTarget('all-allies')).toEqual({
            raw: 'all-allies',
            side: 'ally',
            selection: 'all',
        });
        expect(parseTarget('other-allies')).toEqual({
            raw: 'other-allies',
            side: 'ally',
            selection: 'others',
        });
        expect(parseTarget('self')).toEqual({ raw: 'self', side: 'ally', selection: 'self' });
    });

    it('is case/whitespace tolerant', () => {
        expect(parseTarget('  Front ')).toMatchObject({ side: 'enemy', selection: 'front' });
    });

    it('throws on unknown target', () => {
        expect(() => parseTarget('sideways')).toThrow(/unknown target/i);
    });
});

describe('parsePattern', () => {
    it('parses Pattern-Base as base / range 0', () => {
        expect(parsePattern('Pattern-Base')).toEqual({
            raw: 'Pattern-Base',
            shape: 'base',
            range: 0,
            modifiers: {},
        });
    });

    it('parses a numeric range', () => {
        expect(parsePattern('Pattern-Cone-Range-1')).toMatchObject({
            shape: 'cone',
            range: 1,
            modifiers: {},
        });
        expect(parsePattern('Pattern-Line-Range-2')).toMatchObject({
            shape: 'line',
            range: 2,
            modifiers: {},
        });
        expect(parsePattern('Pattern-Range-3')).toMatchObject({
            shape: 'range',
            range: 3,
            modifiers: {},
        });
        expect(parsePattern('Pattern-Support-Double-Pickaxe-Range-0')).toMatchObject({
            shape: 'pickaxe',
            range: 0,
        });
    });

    it('detects the support modifier (before or after the shape token)', () => {
        expect(parsePattern('Pattern-Circle-Support-Range-1').modifiers.support).toBe(true);
        expect(parsePattern('Pattern-Base-Support')).toMatchObject({
            shape: 'base',
            range: 0,
            modifiers: { support: true },
        });
        expect(parsePattern('Pattern-Support-All')).toMatchObject({
            shape: 'all',
            range: 'all',
            modifiers: { support: true },
        });
        expect(parsePattern('Pattern-All')).toMatchObject({
            shape: 'all',
            range: 'all',
            modifiers: {},
        });
    });

    it('detects whole-lane range', () => {
        expect(parsePattern('Pattern-Line-Support-whole-lane')).toMatchObject({
            shape: 'line',
            range: 'lane',
            modifiers: { support: true },
        });
    });

    it('detects prolonged + anchor modifiers', () => {
        expect(parsePattern('Pattern-Prolonged_Cone-Support-Range-2')).toMatchObject({
            shape: 'cone',
            range: 2,
            modifiers: { prolonged: true, support: true },
        });
        expect(
            parsePattern('Pattern-Prolonged_Cone-Support-Center-Range-2').modifiers
        ).toMatchObject({
            prolonged: true,
            support: true,
            anchorMod: 'center',
        });
        expect(parsePattern('Pattern-Cone-Back-Range-1').modifiers).toMatchObject({
            anchorMod: 'back',
        });
        expect(parsePattern('Pattern-Support-Forward-Circle-Range-1')).toMatchObject({
            shape: 'circle',
            modifiers: { support: true, anchorMod: 'forward' },
        });
    });

    it('does NOT treat backline as an anchor "back"', () => {
        const p = parsePattern('Pattern-Backline-Range-1');
        expect(p.shape).toBe('backline');
        expect(p.modifiers.anchorMod).toBeUndefined();
    });

    it('detects reverse / notSelf / fromCentre', () => {
        expect(parsePattern('Pattern-Reverse-Curve-Range-1')).toMatchObject({
            shape: 'curve',
            modifiers: { reverse: true },
        });
        expect(parsePattern('Pattern-Reverse-Cone-Range-1')).toMatchObject({
            shape: 'cone',
            modifiers: { reverse: true },
        });
        expect(parsePattern('Pattern-Line-Support-Not-Self-Range-2').modifiers).toMatchObject({
            support: true,
            notSelf: true,
        });
        expect(parsePattern('Pattern-Wings-Support-Not-Self-Range-2')).toMatchObject({
            shape: 'wings',
            modifiers: { support: true, notSelf: true },
        });
        expect(parsePattern('Pattern-Line-from-centre-Range-1').modifiers).toMatchObject({
            fromCentre: true,
        });
    });

    it('normalizes the "Patern" typo', () => {
        expect(parsePattern('Patern-Support-All')).toMatchObject({
            shape: 'all',
            range: 'all',
            modifiers: { support: true },
        });
    });

    it('throws on an unrecognizable shape', () => {
        expect(() => parsePattern('Pattern-Nonsense-Range-1')).toThrow(/unknown pattern shape/i);
    });

    it.each(['Pattern-All-Targetable', 'Pattern-Targetable-All', 'Pattern-All_Targetable'])(
        'parses %s as a whole-board targetable pattern',
        (raw) => {
            expect(parsePattern(raw)).toMatchObject({
                shape: 'all',
                range: 'all',
                modifiers: { targetable: true },
            });
        }
    );

    it('leaves Pattern-All untargetable', () => {
        expect(parsePattern('Pattern-All').modifiers.targetable).toBeUndefined();
    });

    it.each(['Pattern-All-Nonsense', 'Pattern-Frobbed-All', 'Pattern-Cone-Frobbed-Range-1'])(
        'throws on the unknown token in %s instead of falling through to its shape',
        (raw) => {
            expect(() => parsePattern(raw)).toThrow(/unknown pattern token/i);
        }
    );

    it('throws on a targetable token outside a whole-board pattern', () => {
        expect(() => parsePattern('Pattern-Cone-Targetable-Range-1')).toThrow(/targetable/i);
    });

    it('captures the double modifier (Double-Pickaxe)', () => {
        expect(parsePattern('Pattern-Support-Double-Pickaxe-Range-0')).toMatchObject({
            shape: 'pickaxe',
            range: 0,
            modifiers: { support: true, double: true },
        });
    });
});

describe('parseSkillTargeting', () => {
    it('combines target + pattern', () => {
        expect(parseSkillTargeting('front', 'Pattern-Cone-Range-1')).toEqual({
            target: { raw: 'front', side: 'enemy', selection: 'front' },
            pattern: { raw: 'Pattern-Cone-Range-1', shape: 'cone', range: 1, modifiers: {} },
        });
    });
});

describe('parseShipTargeting — charged inheritance', () => {
    const base = {
        activeTarget: 'front',
        activePattern: 'Pattern-Line-Range-1',
        chargedTarget: undefined,
        chargedPattern: undefined,
        chargeSkillCharge: undefined,
    };

    it('parses active when present', () => {
        const r = parseShipTargeting({ ...base });
        expect(r.active).toMatchObject({
            target: { selection: 'front' },
            pattern: { shape: 'line' },
        });
    });

    it('inherits active when charged is empty AND the ship has a charged skill', () => {
        const r = parseShipTargeting({ ...base, chargeSkillCharge: 4 });
        expect(r.charged).toEqual(r.active);
    });

    it('uses the explicit charged override when present', () => {
        const r = parseShipTargeting({
            ...base,
            chargeSkillCharge: 4,
            chargedTarget: 'front',
            chargedPattern: 'Pattern-Cone-Range-1',
        });
        expect(r.charged?.pattern.shape).toBe('cone');
        expect(r.charged).not.toEqual(r.active);
    });

    it('merges a one-sided charged TARGET override with the active pattern', () => {
        const r = parseShipTargeting({
            ...base,
            chargeSkillCharge: 4,
            chargedTarget: 'back', // differs from active target only
        });
        expect(r.charged?.target.selection).toBe('back');
        expect(r.charged?.pattern.shape).toBe('line'); // inherited from active
    });

    it('merges a one-sided charged PATTERN override with the active target', () => {
        const r = parseShipTargeting({
            ...base,
            chargeSkillCharge: 4,
            chargedPattern: 'Pattern-Cone-Range-1', // differs from active pattern only
        });
        expect(r.charged?.target.selection).toBe('front'); // inherited from active
        expect(r.charged?.pattern.shape).toBe('cone');
    });

    it('leaves charged undefined when there is no charged skill', () => {
        const r = parseShipTargeting({ ...base, chargeSkillCharge: undefined });
        expect(r.charged).toBeUndefined();
    });

    it('returns empty object when there is no active targeting', () => {
        const r = parseShipTargeting({
            activeTarget: undefined,
            activePattern: undefined,
            chargedTarget: undefined,
            chargedPattern: undefined,
            chargeSkillCharge: 4,
        });
        expect(r.active).toBeUndefined();
        expect(r.charged).toBeUndefined();
    });
});

describe('parseTargetingCsv', () => {
    it('parses well-formed rows (incl. empty trailing charged columns)', () => {
        const rows = parseTargetingCsv('name,at,ap,ct,cp\nAEGIS,allies,Pattern-Base,,');
        expect(rows).toEqual([
            {
                name: 'AEGIS',
                activeTarget: 'allies',
                activePattern: 'Pattern-Base',
                chargedTarget: '',
                chargedPattern: '',
            },
        ]);
    });

    it('throws on a row with the wrong number of columns', () => {
        expect(() => parseTargetingCsv('name,at,ap,ct,cp\nAEGIS,allies,Pattern-Base')).toThrow(
            /Malformed ship-targeting\.csv row 2: expected 5 columns, got 3/
        );
    });
});

// docs/ is gitignored (dev-machine-local reference data). Skip cleanly if absent.
const CSV_PATH = 'docs/ship-targeting.csv';
const csvAvailable = existsSync(CSV_PATH);

describe.skipIf(!csvAvailable)('ship-targeting.csv corpus coverage', () => {
    const rows = parseTargetingCsv(readFileSync(CSV_PATH, 'utf8'));

    it('has rows to test', () => {
        expect(rows.length).toBeGreaterThan(100);
    });

    it('every active target+pattern tokenizes with no unknown / no throw', () => {
        for (const row of rows) {
            expect(
                () => parseSkillTargeting(row.activeTarget, row.activePattern),
                `active for ${row.name}: "${row.activeTarget}" / "${row.activePattern}"`
            ).not.toThrow();
        }
    });

    it('every explicit charged target+pattern tokenizes with no unknown / no throw', () => {
        for (const row of rows) {
            if (row.chargedTarget && row.chargedPattern) {
                expect(
                    () => parseSkillTargeting(row.chargedTarget, row.chargedPattern),
                    `charged for ${row.name}: "${row.chargedTarget}" / "${row.chargedPattern}"`
                ).not.toThrow();
            }
        }
    });
});

describe('row-choice targeting tokens', () => {
    it('parses the row selections as enemy-side', () => {
        expect(parseTarget('row-most')).toEqual({
            raw: 'row-most',
            side: 'enemy',
            selection: 'row-most',
        });
        expect(parseTarget('row-least')).toEqual({
            raw: 'row-least',
            side: 'enemy',
            selection: 'row-least',
        });
    });
    it('parses marked-or-front as the enemy-side marked selection', () => {
        expect(parseTarget('marked-or-front')).toEqual({
            raw: 'marked-or-front',
            side: 'enemy',
            selection: 'marked',
        });
    });
    it('parses front-skip-defenders as its own enemy-side selection', () => {
        expect(parseTarget('front-skip-defenders')).toEqual({
            raw: 'front-skip-defenders',
            side: 'enemy',
            selection: 'front-skip-defenders',
        });
    });
    it('parses front-unmarked as its own enemy-side selection', () => {
        expect(parseTarget('front-unmarked')).toEqual({
            raw: 'front-unmarked',
            side: 'enemy',
            selection: 'front-unmarked',
        });
    });
    it('parses Pattern-Horseshoe-Range-1 as the range-1 horseshoe shape', () => {
        expect(parsePattern('Pattern-Horseshoe-Range-1')).toMatchObject({
            shape: 'horseshoe',
            range: 1,
            modifiers: {},
        });
    });
    it('parses Pattern-Row as the whole-row shape with no modifiers', () => {
        expect(parsePattern('Pattern-Row')).toEqual({
            raw: 'Pattern-Row',
            shape: 'row',
            range: 0,
            modifiers: {},
        });
    });
});
