import { describe, it, expect } from 'vitest';
import {
    bountyAdd,
    BOUNTY_ENCOUNTERS,
    bossFootprint,
    bossFootprintOfId,
    bossShip,
    bossShipId,
    isBossShipId,
    npcShip,
    npcShipId,
    parseBossShipId,
    parseNpcShipId,
} from '../bountyBosses';
import { encounterBoard } from '../../utils/simulator/bossBoard';

describe('parseBossShipId', () => {
    it('reads a boss id back into bounty and level', () => {
        expect(parseBossShipId('boss:fenri:32')).toEqual({ id: 'fenri', level: 32 });
    });

    it('rejects unknown bosses, non-numeric levels and other id kinds', () => {
        expect(parseBossShipId('boss:nope:32')).toBeNull();
        expect(parseBossShipId('boss:fenri:x')).toBeNull();
        expect(parseBossShipId('template:abc:r0')).toBeNull();
        expect(parseBossShipId('owned-uuid')).toBeNull();
    });

    it('round-trips bossShipId', () => {
        expect(parseBossShipId(bossShipId('fenri', 32))).toEqual({ id: 'fenri', level: 32 });
    });
});

describe('bossShip', () => {
    it('is null for a level without stats', () => {
        expect(bossShip('fenri', 31)).toBeNull();
    });

    it('builds Fenri at level 32', () => {
        const ship = bossShip('fenri', 32)!;
        expect(ship.id).toBe('boss:fenri:32');
        expect(ship.baseStats.hp).toBe(321459);
        expect(ship.affinity).toBe('antimatter');
        expect(ship.type).toBe('ATTACKER');
        expect(ship.chargeSkillCharge).toBe(2);
        expect(ship.activePattern).toBe('Pattern-Line-Range-2');
        expect(ship.firstPassiveSkillText).toContain('<unit-skill>Pressing Onslaught</unit-skill>');
    });
});

describe('bossFootprint', () => {
    it('returns the boss footprint', () => {
        expect(bossFootprint(bossShip('fenri', 32)!)).toEqual(['M1', 'M2']);
    });

    it('is undefined for a non-boss ship', () => {
        expect(bossFootprint({ ...bossShip('fenri', 32)!, id: 'owned-uuid' })).toBeUndefined();
    });
});

describe('Mamma Maglienza', () => {
    it('builds at level 32 with the measured stats', () => {
        const ship = bossShip('maglienza', 32)!;
        expect(ship.id).toBe('boss:maglienza:32');
        expect(ship.name).toBe('Mamma Maglienza');
        expect(ship.affinity).toBe('electric');
        expect(ship.type).toBe('DEBUFFER');
        expect(ship.chargeSkillCharge).toBe(2);
        expect(ship.baseStats).toMatchObject({ hp: 225450, attack: 21958, speed: 121 });
        expect(bossFootprint(ship)).toEqual(['T1', 'M2', 'M3', 'B1']);
    });
});

describe('Abyssal Mamma Maglienza', () => {
    it('builds at level 33 from its own kit and stats on a two-cell footprint anchored at M2', () => {
        const ship = bossShip('maglienza', 33)!;
        expect(ship.id).toBe('boss:maglienza:33');
        expect(ship.name).toBe('Abyssal Mamma Maglienza');
        expect(ship.chargeSkillCharge).toBe(2);
        expect(ship.baseStats).toMatchObject({
            hp: 415633,
            attack: 24256,
            defence: 15949,
            security: 209,
            crit: 28,
            critDamage: 33,
            speed: 121,
        });
        expect(bossFootprint(ship)).toEqual(['M2', 'M3']);
        expect(bossFootprintOfId('boss:maglienza:33')).toEqual(['M2', 'M3']);
        expect(ship.firstPassiveSkillText).toContain('Repair Self Over Time II');
    });

    it('leaves the level 32 footprint, name and kit untouched', () => {
        const ship = bossShip('maglienza', 32)!;
        expect(bossFootprint(ship)).toEqual(['T1', 'M2', 'M3', 'B1']);
        expect(ship.name).toBe('Mamma Maglienza');
        expect(ship.activeSkillText).not.toContain('purges 1 buff');
        expect(ship.firstPassiveSkillText).toContain('Repair Self Over Time I<');
    });

    it('lists the level 33 encounter with three level 135 Capos on T2, M4, B2', () => {
        const encounter = BOUNTY_ENCOUNTERS.find(
            (e) => e.bountyId === 'maglienza' && e.level === 33
        )!;
        expect(encounter.adds).toEqual([
            { addId: 'capo', level: 135, position: 'T2' },
            { addId: 'capo', level: 135, position: 'M4' },
            { addId: 'capo', level: 135, position: 'B2' },
        ]);
    });
});

describe('Abyssal Capo', () => {
    it('resolves npc:capo:135 and npc:capo:124 to their own entries', () => {
        expect(parseNpcShipId('npc:capo:135')).toEqual({ id: 'capo', level: 135 });
        const abyssal = npcShip('capo', 135)!;
        expect(abyssal.id).toBe('npc:capo:135');
        expect(abyssal.name).toBe('Abyssal Capo');
        expect(abyssal.baseStats).toMatchObject({
            hp: 105793,
            attack: 8508,
            defence: 14896,
            hacking: 213,
            security: 147,
            crit: 10,
            critDamage: 4,
            speed: 87,
        });
        expect(abyssal.activeSkillText).toContain('110%');
        const old = npcShip('capo', 124)!;
        expect(old.name).toBe('Capo');
        expect(old.baseStats.hp).toBe(60170);
        expect(old.firstPassiveSkillText).toContain('Stasis');
    });
});

describe('General Colosso', () => {
    it('builds at level 32 with the stat-screen stats', () => {
        const ship = bossShip('colosso', 32)!;
        expect(ship.id).toBe('boss:colosso:32');
        expect(ship.name).toBe('General Colosso');
        expect(ship.affinity).toBe('thermal');
        expect(ship.type).toBe('DEFENDER');
        expect(ship.chargeSkillCharge).toBe(2);
        expect(ship.baseStats).toMatchObject({
            hp: 251155,
            defence: 25137,
            critDamage: 13,
            speed: 93,
        });
        expect(bossFootprint(ship)).toEqual(['T3', 'M3', 'M4', 'B3']);
    });

    it('has three Major Grands at T1, M2, B1 and the anchor is the first footprint cell', () => {
        const encounter = BOUNTY_ENCOUNTERS.find(
            (e) => e.bountyId === 'colosso' && e.level === 32
        )!;
        expect(encounter.adds).toEqual([
            { addId: 'major-grand', level: 124, position: 'T1' },
            { addId: 'major-grand', level: 124, position: 'M2' },
            { addId: 'major-grand', level: 124, position: 'B1' },
        ]);
        expect(bossFootprint(bossShip('colosso', 32)!)![0]).toBe('T3');
    });
});

describe('Abyssal General Colosso', () => {
    it('builds at level 33 with the stat screen, his own kit and the Lv32 footprint', () => {
        const ship = bossShip('colosso', 33)!;
        expect(ship.id).toBe('boss:colosso:33');
        expect(ship.name).toBe('Abyssal General Colosso');
        expect(ship.chargeSkillCharge).toBe(2);
        expect(ship.activeTarget).toBe('marked-or-front');
        expect(ship.activePattern).toBe('Pattern-Horseshoe-Range-1');
        expect(ship.baseStats).toMatchObject({
            hp: 529831,
            attack: 10016,
            defence: 34075,
            hacking: 255,
            security: 230,
            crit: 21,
            critDamage: 13,
            speed: 94,
            shieldPenetration: 0,
            defensePenetration: 50,
        });
        expect(bossFootprint(ship)).toEqual(['T3', 'M3', 'M4', 'B3']);
        expect(bossShip('colosso', 32)!.name).toBe('General Colosso');
    });

    it('lists the level 33 encounter with four level 135 Major Grands on T1, M1, M2, B1', () => {
        const encounter = BOUNTY_ENCOUNTERS.find(
            (e) => e.bountyId === 'colosso' && e.level === 33
        )!;
        expect(encounter.adds).toEqual([
            { addId: 'major-grand', level: 135, position: 'T1' },
            { addId: 'major-grand', level: 135, position: 'M1' },
            { addId: 'major-grand', level: 135, position: 'M2' },
            { addId: 'major-grand', level: 135, position: 'B1' },
        ]);
    });

    it('builds the encounter board: the boss on its anchor and four Abyssal Major Grands', () => {
        const board = encounterBoard('colosso', 33)!;
        expect(board.T3?.ship.id).toBe('boss:colosso:33');
        for (const cell of ['T1', 'M1', 'M2', 'B1'] as const)
            expect(board[cell]?.ship.id).toBe('npc:major-grand:135');
        expect(Object.keys(board).sort()).toEqual(['B1', 'M1', 'M2', 'T1', 'T3']);
    });

    it('resolves npc:major-grand:135 and :124 to their own entries', () => {
        expect(parseNpcShipId('npc:major-grand:135')).toEqual({ id: 'major-grand', level: 135 });
        const abyssal = npcShip('major-grand', 135)!;
        expect(abyssal.name).toBe('Abyssal Major Grand');
        expect(abyssal.type).toBe('DEBUFFER');
        expect(abyssal.affinity).toBe('thermal');
        expect(abyssal.chargeSkillText).toBe('');
        expect(abyssal.baseStats).toMatchObject({
            hp: 72219,
            attack: 14607,
            defence: 11149,
            hacking: 266,
            security: 88,
            crit: 0,
            critDamage: 0,
            speed: 111,
        });
        expect(npcShip('major-grand', 124)!.name).toBe('Major Grand');
        expect(npcShip('major-grand', 124)!.baseStats.hp).toBe(42052);
    });
});

describe('Eelun Naphula', () => {
    it('builds at level 32 on a four-cell footprint anchored at T1', () => {
        const ship = bossShip('eelun', 32)!;
        expect(ship.id).toBe('boss:eelun:32');
        expect(ship.affinity).toBe('chemical');
        expect(ship.type).toBe('SUPPORTER');
        expect(ship.chargeSkillCharge).toBe(3);
        expect(ship.activeTarget).toBe('all');
        expect(ship.chargedPattern).toBe('Pattern-All');
        expect(ship.baseStats).toMatchObject({ hp: 219155, speed: 130 });
        expect(bossFootprint(ship)).toEqual(['T1', 'M1', 'M2', 'B1']);
    });

    it('places Sitri T3, Beleth M3, Corson M4, Sitri B3', () => {
        const encounter = BOUNTY_ENCOUNTERS.find((e) => e.bountyId === 'eelun' && e.level === 32)!;
        expect(encounter.adds).toEqual([
            { addId: 'sitri', level: 124, position: 'T3' },
            { addId: 'beleth', level: 124, position: 'M3' },
            { addId: 'corson', level: 124, position: 'M4' },
            { addId: 'sitri', level: 124, position: 'B3' },
        ]);
    });

    it.each([
        ['sitri', 'ATTACKER', 31920, 109, 3],
        ['beleth', 'SUPPORTER', 63032, 119, 2],
        ['corson', 'DEFENDER', 73940, 83, 2],
    ])('resolves npc:%s:124', (id, type, hp, speed, charges) => {
        expect(parseNpcShipId(`npc:${id}:124`)).toEqual({ id, level: 124 });
        const ship = npcShip(id, 124)!;
        expect(ship.affinity).toBe('chemical');
        expect(ship.type).toBe(type);
        expect(ship.baseStats).toMatchObject({ hp, speed });
        expect(ship.chargeSkillCharge).toBe(charges);
        expect(ship.firstPassiveSkillText).toBe('');
    });

    it.each(['sitri', 'corson'])(
        '%s targets front, skipping defenders, with a range-1 cone',
        (id) => {
            expect(npcShip(id, 124)).toMatchObject({
                activeTarget: 'front-skip-defenders',
                activePattern: 'Pattern-Cone-Range-1',
                chargedTarget: 'front-skip-defenders',
                chargedPattern: 'Pattern-Cone-Range-1',
            });
        }
    );

    it('reads Sitri attack and Corson defence off the stat screen', () => {
        expect(npcShip('sitri', 124)!.baseStats.attack).toBe(16669);
        expect(npcShip('corson', 124)!.baseStats.defence).toBe(15263);
    });
});

describe('Major Grand', () => {
    it('resolves as npc:major-grand:124 with no charged skill', () => {
        expect(parseNpcShipId('npc:major-grand:124')).toEqual({ id: 'major-grand', level: 124 });
        const ship = npcShip('major-grand', 124)!;
        expect(ship.id).toBe('npc:major-grand:124');
        expect(ship.affinity).toBe('thermal');
        expect(ship.type).toBe('DEBUFFER');
        expect(ship.baseStats).toMatchObject({
            hp: 42052,
            attack: 10472,
            defence: 9086,
            speed: 106,
        });
        expect(ship.chargeSkillText).toBe('');
        expect(ship.chargeSkillCharge).toBe(0);
    });
});

describe('Abyssal Major Grand', () => {
    it('targets front over the unmarked enemies; the level 124 Major Grand stays on plain front', () => {
        expect(npcShip('major-grand', 135)).toMatchObject({
            activeTarget: 'front-unmarked',
            chargedTarget: 'front-unmarked',
        });
        expect(npcShip('major-grand', 124)).toMatchObject({
            activeTarget: 'front',
            chargedTarget: 'front',
        });
    });
});

describe('npc ids', () => {
    it('round-trips npcShipId', () => {
        expect(npcShipId('capo', 124)).toBe('npc:capo:124');
        expect(parseNpcShipId(npcShipId('capo', 124))).toEqual({ id: 'capo', level: 124 });
    });

    it('rejects unknown adds, bad levels and other id kinds', () => {
        expect(parseNpcShipId('npc:nope:124')).toBeNull();
        expect(parseNpcShipId('npc:capo:x')).toBeNull();
        expect(parseNpcShipId('npc:capo:124:1')).toBeNull();
        expect(parseNpcShipId('boss:fenri:32')).toBeNull();
        expect(parseBossShipId('npc:capo:124')).toBeNull();
    });

    it('isBossShipId is true only for boss ids', () => {
        expect(isBossShipId('boss:fenri:32')).toBe(true);
        expect(isBossShipId('boss:nope:32')).toBe(false);
        expect(isBossShipId('npc:capo:124')).toBe(false);
        expect(isBossShipId('owned-uuid')).toBe(false);
    });
});

describe('npcShip', () => {
    it('is null for a level the add does not exist at', () => {
        expect(npcShip('capo', 60)).toBeNull();
    });

    it('builds a Capo', () => {
        const ship = npcShip('capo', 124)!;
        expect(ship.id).toBe('npc:capo:124');
        expect(ship.affinity).toBe('electric');
        expect(ship.type).toBe('DEFENDER');
        expect(ship.chargeSkillCharge).toBe(2);
        expect(ship.baseStats).toMatchObject({ hp: 60170, defence: 10943, speed: 83 });
        expect(ship.activeSkillText).toContain('of its Defense');
    });
});

describe('Abyssal Fenri Khaliriz', () => {
    it('builds at level 33 from its own kit and stats', () => {
        const ship = bossShip('fenri', 33)!;
        expect(ship.id).toBe('boss:fenri:33');
        expect(ship.name).toBe('Abyssal Fenri Khaliriz');
        expect(ship.affinity).toBe('antimatter');
        expect(ship.chargeSkillCharge).toBe(2);
        expect(ship.baseStats).toMatchObject({ hp: 499108, speed: 130 });
        expect(bossFootprint(ship)).toEqual(['M1', 'M2']);
    });

    it('leaves the level 32 kit and name untouched', () => {
        const ship = bossShip('fenri', 32)!;
        expect(ship.name).toBe('Fenri Khaliriz');
        expect(ship.activeSkillText).toContain('350% damage');
    });

    it('places a torpedo at T2 and T4, and the torpedo resolves', () => {
        const encounter = BOUNTY_ENCOUNTERS.find((e) => e.bountyId === 'fenri' && e.level === 33)!;
        expect(encounter.adds).toEqual([
            { addId: 'torpedo', level: 135, position: 'T2' },
            { addId: 'torpedo', level: 135, position: 'T4' },
        ]);
        expect(parseNpcShipId('npc:torpedo:135')).toEqual({ id: 'torpedo', level: 135 });
        expect(npcShip('torpedo', 135)).not.toBeNull();
    });
});

describe('BOUNTY_ENCOUNTERS', () => {
    it('lists Fenri without adds and Mamma with three Capos', () => {
        const fenri = BOUNTY_ENCOUNTERS.find((e) => e.bountyId === 'fenri' && e.level === 32)!;
        expect(fenri.adds).toEqual([]);
        const mamma = BOUNTY_ENCOUNTERS.find((e) => e.bountyId === 'maglienza' && e.level === 32)!;
        expect(mamma.adds).toEqual([
            { addId: 'capo', level: 124, position: 'T2' },
            { addId: 'capo', level: 124, position: 'M4' },
            { addId: 'capo', level: 124, position: 'B2' },
        ]);
    });

    it('never puts two units on one cell, and every unit resolves', () => {
        for (const encounter of BOUNTY_ENCOUNTERS) {
            const boss = bossShip(encounter.bountyId, encounter.level)!;
            expect(boss).not.toBeNull();
            const footprint = bossFootprint(boss)!;
            const cells = [...footprint, ...encounter.adds.map((a) => a.position)];
            expect(new Set(cells).size).toBe(cells.length);
            for (const add of encounter.adds) {
                expect(bountyAdd(add.addId, add.level)).toBeDefined();
                expect(npcShip(add.addId, add.level)).not.toBeNull();
            }
        }
    });
});

describe('Abyssal Eelun Naphula', () => {
    it('builds at level 33 from its own kit and stats', () => {
        const ship = bossShip('eelun', 33)!;
        expect(ship.id).toBe('boss:eelun:33');
        expect(ship.name).toBe('Abyssal Eelun Naphula');
        expect(ship.chargeSkillCharge).toBe(3);
        expect(ship.baseStats).toMatchObject({
            hp: 428966,
            attack: 9535,
            defence: 18530,
            hacking: 301,
            security: 244,
            crit: 7,
            critDamage: 13,
            speed: 140,
        });
        expect(ship.activeSkillText).toContain('11%');
        expect(ship.chargeSkillText).toContain('revives Beleth');
        expect(ship.firstPassiveSkillText).toContain('<br />');
        expect(ship.firstPassiveSkillText).not.toContain('start of each round');
        expect(bossFootprint(ship)).toEqual(['T1', 'M1', 'M2', 'B1']);
    });

    it('leaves the level 32 name, kit and stats untouched', () => {
        const ship = bossShip('eelun', 32)!;
        expect(ship.name).toBe('Eelun Naphula');
        expect(ship.baseStats.hp).toBe(219155);
        expect(ship.activeSkillText).toContain('10.5%');
        expect(ship.firstPassiveSkillText).toContain('start of each round');
    });

    it('places Sitri T4, Beleth M3, Corson M4, Sitri B4 at level 135', () => {
        const encounter = BOUNTY_ENCOUNTERS.find((e) => e.bountyId === 'eelun' && e.level === 33)!;
        expect(encounter.adds).toEqual([
            { addId: 'sitri', level: 135, position: 'T4' },
            { addId: 'beleth', level: 135, position: 'M3' },
            { addId: 'corson', level: 135, position: 'M4' },
            { addId: 'sitri', level: 135, position: 'B4' },
        ]);
    });

    it.each([
        ['sitri', 'Abyssal Sitri', 'ATTACKER', 46857, 130, 3],
        ['beleth', 'Abyssal Beleth', 'SUPPORTER', 66664, 135, 2],
        ['corson', 'Abyssal Corson', 'DEFENDER', 151386, 116, 2],
    ])('resolves npc:%s:135 beside the level 124 entry', (id, name, type, hp, speed, charges) => {
        expect(parseNpcShipId(`npc:${id}:135`)).toEqual({ id, level: 135 });
        const ship = npcShip(id, 135)!;
        expect(ship.id).toBe(`npc:${id}:135`);
        expect(ship.name).toBe(name);
        expect(ship.affinity).toBe('chemical');
        expect(ship.type).toBe(type);
        expect(ship.baseStats).toMatchObject({ hp, speed });
        expect(ship.chargeSkillCharge).toBe(charges);
        expect(npcShip(id, 124)!.name).not.toBe(name);
    });

    it('reads the escort stat screens', () => {
        expect(npcShip('sitri', 135)!.baseStats).toMatchObject({
            attack: 17112,
            defence: 8492,
            hacking: 250,
            security: 88,
            crit: 17,
            critDamage: 55,
        });
        expect(npcShip('corson', 135)!.baseStats).toMatchObject({
            attack: 9230,
            defence: 15734,
            hacking: 250,
            security: 184,
            crit: 1,
            critDamage: 22,
        });
        expect(npcShip('beleth', 135)!.baseStats).toMatchObject({
            attack: 5939,
            defence: 13021,
            hacking: 241,
            security: 169,
            crit: 9,
            critDamage: 22,
        });
    });

    it.each(['sitri', 'corson'])('%s at 135 skips defenders with a range-1 cone', (id) => {
        expect(npcShip(id, 135)).toMatchObject({
            activeTarget: 'front-skip-defenders',
            activePattern: 'Pattern-Cone-Range-1',
            chargedTarget: 'front-skip-defenders',
            chargedPattern: 'Pattern-Cone-Range-1',
        });
    });

    it('beleth at 135 targets all allies', () => {
        expect(npcShip('beleth', 135)).toMatchObject({
            activeTarget: 'all-allies',
            activePattern: 'Pattern-Support-All',
            chargedTarget: 'all-allies',
            chargedPattern: 'Pattern-Support-All',
        });
    });

    it('carries the Corson passive and the Beleth repair texts', () => {
        expect(npcShip('corson', 135)!.firstPassiveSkillText).toContain('<br />');
        expect(npcShip('corson', 135)!.firstPassiveSkillText).toContain('40% less damage');
        expect(npcShip('beleth', 135)!.activeSkillText).toContain('repairs 20%');
        expect(npcShip('beleth', 135)!.chargeSkillText).toContain('repairs 30%');
    });
});
