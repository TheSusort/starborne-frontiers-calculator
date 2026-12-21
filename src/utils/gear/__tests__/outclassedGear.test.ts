import { describe, it, expect } from 'vitest';
import { GearPiece } from '../../../types/gear';
import { Stat } from '../../../types/stats';
import { findOutclassedGear } from '../outclassedGear';

const crit = (value: number): Stat => ({ name: 'crit', value, type: 'percentage' });
const speed = (value: number): Stat => ({ name: 'speed', value, type: 'flat' });
const attack = (value: number, type: 'flat' | 'percentage' = 'percentage'): Stat => ({
    name: 'attack',
    value,
    type,
});

const piece = (id: string, overrides: Partial<GearPiece> = {}): GearPiece => ({
    id,
    slot: 'sensor',
    level: 0,
    stars: 6,
    rarity: 'legendary',
    mainStat: attack(10),
    subStats: [crit(5), speed(5)],
    setBonus: 'ATTACK',
    ...overrides,
});

const better = piece('better', { subStats: [crit(6), speed(5)] });
const ids = (pieces: GearPiece[], minBetter = 1) =>
    findOutclassedGear(pieces, minBetter)
        .map((o) => o.piece.id)
        .sort();

describe('findOutclassedGear', () => {
    it('finds a piece that another one matches or beats on every stat, and names the better one', () => {
        const result = findOutclassedGear([piece('worse'), better], 1);
        expect(result).toHaveLength(1);
        expect(result[0].piece.id).toBe('worse');
        expect(result[0].betterPieces.map((p) => p.id)).toEqual(['better']);
    });

    it('keeps a piece that is ahead on any one stat', () => {
        expect(ids([piece('a', { subStats: [crit(1), speed(6)] }), better])).toEqual([]);
        expect(ids([piece('a', { mainStat: attack(11) }), better])).toEqual([]);
    });

    it.each<[string, Partial<GearPiece>]>([
        ['slot', { slot: 'thrusters' }],
        ['set', { setBonus: 'CRITICAL' }],
        ['main stat', { mainStat: { name: 'hp', value: 10, type: 'percentage' } }],
        ['main stat type', { mainStat: attack(10, 'flat') }],
        ['level', { level: 4 }],
        ['rarity', { rarity: 'epic' }],
        ['kinds of substats', { subStats: [crit(5)] }],
        ['substat type', { subStats: [crit(5), speed(5), attack(1, 'flat')] }],
    ])('never compares pieces with a different %s', (_, difference) => {
        expect(ids([piece('a', difference), better])).toEqual([]);
    });

    it('needs at least as many stars on the better piece', () => {
        expect(ids([piece('five', { stars: 5 }), better])).toEqual(['five']);
        expect(ids([piece('six'), { ...better, stars: 5 }])).toEqual([]);
    });

    it('at max level lets extra substats and a different rarity count', () => {
        const maxed = piece('maxed', {
            level: 16,
            rarity: 'legendary',
            subStats: [crit(6), speed(5), attack(3)],
        });
        const plain = piece('plain', { level: 16, rarity: 'epic' });
        expect(ids([maxed, plain])).toEqual(['plain']);
        expect(ids([{ ...maxed, subStats: [crit(6), attack(3)] }, plain])).toEqual([]);
    });

    it('lists only one of two identical pieces', () => {
        expect(ids([piece('a'), piece('b')])).toEqual(['b']);
        expect(ids([piece('b'), piece('a')])).toEqual(['b']);
    });

    it('leaves out implants and pieces without a main stat', () => {
        const implants = ['a', 'b'].map((id) => piece(id, { slot: 'implant_major' }));
        const noMain = ['c', 'd'].map((id) => piece(id, { mainStat: null }));
        expect(ids([...implants, ...noMain])).toEqual([]);
    });

    it('puts the best piece first', () => {
        const best = piece('zbest', { subStats: [crit(9), speed(9)] });
        const [first] = findOutclassedGear([better, best, piece('worse')], 2);
        expect(first.betterPieces.map((p) => p.id)).toEqual(['zbest', 'better']);
    });

    it('leaves the asked-for number of better pieces after everything listed is removed', () => {
        // Pseudo-random but fixed, with small ranges so ties and chains are common.
        let state = 7;
        const roll = (max: number) => {
            state = (state * 1103515245 + 12345) % 2147483648;
            return state % max;
        };
        const pieces = Array.from({ length: 300 }, (_, i) =>
            piece(`p${i}`, {
                level: roll(2) * 16,
                stars: 5 + roll(2),
                subStats: roll(3) ? [crit(roll(4)), speed(roll(4))] : [crit(roll(4))],
            })
        );
        for (const minBetter of [1, 2, 3, 5]) {
            const listed = findOutclassedGear(pieces, minBetter);
            const gone = new Set(listed.map((o) => o.piece.id));
            expect(gone.size).toBeGreaterThan(50);
            expect(gone.size).toBeLessThan(pieces.length);
            for (const { betterPieces } of listed) {
                expect(betterPieces.filter((p) => !gone.has(p.id)).length).toBeGreaterThanOrEqual(
                    minBetter
                );
            }
        }
    });
});
