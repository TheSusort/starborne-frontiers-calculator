import { describe, it, expect, vi } from 'vitest';
import { importPlayerData } from '../importPlayerData';
import { calculateMainStatValue } from '../gear/mainStatValueFetcher';
import { ExportedPlayData } from '../../types/exportedPlayData';
import {
    NIL_UUID,
    baseAttributes,
    makeUnit,
    makeGearItem,
    makeImplantItem,
    makeEngineeringStat,
    makeExportData,
} from './importPlayerData.fixtures';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('importPlayerData', () => {
    // -----------------------------------------------------------------------
    // Happy path
    // -----------------------------------------------------------------------
    describe('happy path', () => {
        it('returns success with empty data when export has no entries', async () => {
            const result = await importPlayerData(makeExportData());

            expect(result.success).toBe(true);
            expect(result.data).toBeDefined();
            expect(result.data!.ships).toHaveLength(0);
            expect(result.data!.inventory).toHaveLength(0);
            expect(result.data!.engineeringStats.stats).toHaveLength(0);
        });

        it('transforms a ship with correct base stats', async () => {
            const result = await importPlayerData(makeExportData({ Units: [makeUnit()] }));

            expect(result.success).toBe(true);
            const ship = result.data!.ships[0];
            expect(ship.id).toBe('unit-aaa-111');
            expect(ship.name).toBe('Vanguard');
            expect(ship.rarity).toBe('epic');
            expect(ship.faction).toBe('TERRAN_COMBINE');
            expect(ship.type).toBe('ATTACKER');
            expect(ship.affinity).toBe('thermal');
            expect(ship.level).toBe(60);
            expect(ship.baseStats.hp).toBe(50000);
            expect(ship.baseStats.attack).toBe(10000);
            expect(ship.baseStats.defence).toBe(8000);
            expect(ship.baseStats.speed).toBe(300);
            expect(ship.baseStats.hacking).toBe(5000);
            expect(ship.baseStats.security).toBe(3000);
            expect(ship.baseStats.crit).toBe(50); // 0.5 * 100
            expect(ship.baseStats.critDamage).toBe(150); // 1.5 * 100
        });

        it('transforms gear with main stat and sub stats', async () => {
            const result = await importPlayerData(makeExportData({ Equipment: [makeGearItem()] }));

            expect(result.success).toBe(true);
            const gear = result.data!.inventory[0];
            expect(gear.id).toBe('gear-aaa-111');
            expect(gear.slot).toBe('weapon');
            expect(gear.level).toBe(16);
            expect(gear.stars).toBe(6);
            expect(gear.rarity).toBe('epic');
            expect(gear.setBonus).toBe('ATTACK');
            expect(gear.mainStat).toBeDefined();
            expect(gear.mainStat!.name).toBe('attack');
            expect(gear.mainStat!.type).toBe('flat');
            expect(gear.subStats).toHaveLength(2);
        });

        it('transforms implants separately from gear', async () => {
            const result = await importPlayerData(
                makeExportData({
                    Equipment: [makeGearItem(), makeImplantItem()],
                })
            );

            expect(result.success).toBe(true);
            // Both gear and implants end up in inventory
            expect(result.data!.inventory).toHaveLength(2);

            const implant = result.data!.inventory.find((i) => i.id === 'implant-aaa-111');
            expect(implant).toBeDefined();
            expect(implant!.mainStat).toBeNull();
            expect(implant!.setBonus).toBe('ONSLAUGHT_ALPHA');
        });

        it('assigns gear to the correct ship via EquippedOnUnit', async () => {
            const unit = makeUnit({ Id: 'ship-1' });
            const gear = makeGearItem({
                Id: 'gear-1',
                Slot: 'Weapon',
                EquippedOnUnit: 'ship-1',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [unit], Equipment: [gear] })
            );

            expect(result.success).toBe(true);
            const ship = result.data!.ships[0];
            expect(ship.equipment.weapon).toBe('gear-1');
        });

        it('assigns implants to the correct ship', async () => {
            const unit = makeUnit({ Id: 'ship-1' });
            const implant = makeImplantItem({
                Id: 'implant-1',
                EquippedOnUnit: 'ship-1',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [unit], Equipment: [implant] })
            );

            expect(result.success).toBe(true);
            const ship = result.data!.ships[0];
            expect(ship.implants.implant_minor_alpha).toBe('implant-1');
        });

        it('transforms engineering stats grouped by ship type', async () => {
            const result = await importPlayerData(
                makeExportData({
                    Engineering: [
                        makeEngineeringStat({ Type: 'Attacker', Attribute: 'Power', Level: 50 }),
                        makeEngineeringStat({
                            Type: 'Attacker',
                            Attribute: 'HullPoints',
                            Level: 30,
                        }),
                        makeEngineeringStat({ Type: 'Defender', Attribute: 'Defense', Level: 20 }),
                    ],
                })
            );

            expect(result.success).toBe(true);
            const stats = result.data!.engineeringStats.stats;
            expect(stats).toHaveLength(2); // ATTACKER and DEFENDER groups

            const attacker = stats.find((s) => s.shipType === 'ATTACKER');
            expect(attacker).toBeDefined();
            expect(attacker!.stats).toHaveLength(2);

            const defender = stats.find((s) => s.shipType === 'DEFENDER');
            expect(defender).toBeDefined();
            expect(defender!.stats).toHaveLength(1);
        });

        it('skips engineering stats for an unknown ship type instead of folding them into another role', async () => {
            const result = await importPlayerData(
                makeExportData({
                    Engineering: [
                        makeEngineeringStat({ Type: 'Attacker', Attribute: 'Power', Level: 50 }),
                        makeEngineeringStat({ Type: 'Wizard', Attribute: 'Defense', Level: 20 }),
                    ],
                })
            );

            expect(result.success).toBe(true);
            const stats = result.data!.engineeringStats.stats;
            expect(stats).toHaveLength(1);
            expect(stats[0].shipType).toBe('ATTACKER');
            expect(stats[0].stats).toHaveLength(1);
        });

        it('sets valid calibration when CalibratedForUnitId matches an imported ship', async () => {
            const unit = makeUnit({ Id: 'ship-1' });
            const gear = makeGearItem({
                Id: 'gear-1',
                CalibratedForUnitId: 'ship-1',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [unit], Equipment: [gear] })
            );

            expect(result.success).toBe(true);
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece!.calibration).toBeDefined();
            expect(gearPiece!.calibration!.shipId).toBe('ship-1');
        });
    });

    // -----------------------------------------------------------------------
    // Guaranteed crit: Tormenter's first passive (refit 0) and Asphodel's refit-2 passive both
    // read "This Unit's attacks always critically hit".
    // -----------------------------------------------------------------------
    describe('guaranteed crit', () => {
        const totalCrit = async (name: string, refit: number): Promise<number> => {
            const result = await importPlayerData(
                makeExportData({ Units: [makeUnit({ Name: name, Refit: refit })] })
            );
            const ship = result.data!.ships[0];
            return (
                ship.baseStats.crit +
                ship.refits
                    .flatMap((r) => r.stats)
                    .filter((s) => s.name === 'crit')
                    .reduce((sum, s) => sum + s.value, 0)
            );
        };

        it.each([0, 1, 2])('an owned Tormenter at refit %i crits every hit', async (refit) => {
            expect(await totalCrit('Tormenter', refit)).toBe(100);
        });

        it('an owned Asphodel below refit 2 keeps its own crit', async () => {
            expect(await totalCrit('Asphodel', 1)).toBe(50);
            expect(await totalCrit('Asphodel', 2)).toBe(100);
        });
    });

    // -----------------------------------------------------------------------
    // Ship deduplication
    // -----------------------------------------------------------------------
    describe('ship deduplication', () => {
        it('merges identical ships into one with copies count', async () => {
            const unit1 = makeUnit({ Id: 'ship-1' });
            const unit2 = makeUnit({ Id: 'ship-2' }); // same stats, different ID

            const result = await importPlayerData(makeExportData({ Units: [unit1, unit2] }));

            expect(result.success).toBe(true);
            expect(result.data!.ships).toHaveLength(1);
            expect(result.data!.ships[0].copies).toBe(2);
            // First occurrence's ID is kept
            expect(result.data!.ships[0].id).toBe('ship-1');
        });

        it('does not merge ships with different stats', async () => {
            const unit1 = makeUnit({ Id: 'ship-1' });
            const unit2 = makeUnit({
                Id: 'ship-2',
                Attributes: {
                    ...makeUnit().Attributes,
                    BaseWithLevelAndRank: baseAttributes({ Power: 99999 }),
                },
            });

            const result = await importPlayerData(makeExportData({ Units: [unit1, unit2] }));

            expect(result.success).toBe(true);
            expect(result.data!.ships).toHaveLength(2);
        });

        it('does not merge ships with different levels', async () => {
            const unit1 = makeUnit({ Id: 'ship-1', Level: 60 });
            const unit2 = makeUnit({ Id: 'ship-2', Level: 50 });

            const result = await importPlayerData(makeExportData({ Units: [unit1, unit2] }));

            expect(result.success).toBe(true);
            expect(result.data!.ships).toHaveLength(2);
        });
    });

    // -----------------------------------------------------------------------
    // Calibration edge cases (the bug we just fixed)
    // -----------------------------------------------------------------------
    describe('calibration edge cases', () => {
        it('strips calibration referencing a ship not in the import (sold ship)', async () => {
            const gear = makeGearItem({
                Id: 'gear-1',
                CalibratedForUnitId: 'nonexistent-ship-id',
            });

            const result = await importPlayerData(
                makeExportData({
                    Units: [makeUnit({ Id: 'ship-1' })],
                    Equipment: [gear],
                })
            );

            expect(result.success).toBe(true);
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece!.calibration).toBeUndefined();
        });

        it('strips calibration referencing a deduplicated ship copy', async () => {
            // Two identical ships — ship-2 gets deduped away
            const unit1 = makeUnit({ Id: 'ship-1' });
            const unit2 = makeUnit({ Id: 'ship-2' });

            // Gear calibrated to the copy that will be deduped
            const gear = makeGearItem({
                Id: 'gear-1',
                CalibratedForUnitId: 'ship-2',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [unit1, unit2], Equipment: [gear] })
            );

            expect(result.success).toBe(true);
            // ship-2 was deduped — only ship-1 survives
            expect(result.data!.ships).toHaveLength(1);
            expect(result.data!.ships[0].id).toBe('ship-1');

            // Calibration should be stripped since ship-2 doesn't exist
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece!.calibration).toBeUndefined();
        });

        it('ignores nil UUID calibration', async () => {
            const gear = makeGearItem({
                Id: 'gear-1',
                CalibratedForUnitId: NIL_UUID,
            });

            const result = await importPlayerData(
                makeExportData({
                    Units: [makeUnit({ Id: 'ship-1' })],
                    Equipment: [gear],
                })
            );

            expect(result.success).toBe(true);
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece!.calibration).toBeUndefined();
        });

        it('ignores null CalibratedForUnitId', async () => {
            const gear = makeGearItem({
                Id: 'gear-1',
                CalibratedForUnitId: null,
            });

            const result = await importPlayerData(
                makeExportData({
                    Units: [makeUnit({ Id: 'ship-1' })],
                    Equipment: [gear],
                })
            );

            expect(result.success).toBe(true);
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece!.calibration).toBeUndefined();
        });

        it('preserves calibration on gear not equipped to any ship', async () => {
            const unit = makeUnit({ Id: 'ship-1' });
            const gear = makeGearItem({
                Id: 'gear-1',
                EquippedOnUnit: null,
                CalibratedForUnitId: 'ship-1',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [unit], Equipment: [gear] })
            );

            expect(result.success).toBe(true);
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece!.shipId).toBeUndefined();
            expect(gearPiece!.calibration).toBeDefined();
            expect(gearPiece!.calibration!.shipId).toBe('ship-1');
        });

        it('preserves calibration for surviving ship when other copies are deduped', async () => {
            // Two identical ships — ship-1 is kept
            const unit1 = makeUnit({ Id: 'ship-1' });
            const unit2 = makeUnit({ Id: 'ship-2' });

            // Gear calibrated to the surviving copy
            const gear = makeGearItem({
                Id: 'gear-1',
                CalibratedForUnitId: 'ship-1',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [unit1, unit2], Equipment: [gear] })
            );

            expect(result.success).toBe(true);
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece!.calibration).toBeDefined();
            expect(gearPiece!.calibration!.shipId).toBe('ship-1');
        });
    });

    // -----------------------------------------------------------------------
    // Equipment assignment edge cases
    // -----------------------------------------------------------------------
    describe('equipment assignment edge cases', () => {
        it('handles gear equipped on a ship not in Units array', async () => {
            const gear = makeGearItem({
                Id: 'gear-1',
                EquippedOnUnit: 'nonexistent-ship',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [makeUnit({ Id: 'ship-1' })], Equipment: [gear] })
            );

            expect(result.success).toBe(true);
            // Gear still exists in inventory
            const gearPiece = result.data!.inventory.find((i) => i.id === 'gear-1');
            expect(gearPiece).toBeDefined();
            // Ship doesn't get the gear assigned
            expect(result.data!.ships[0].equipment.weapon).toBeUndefined();
        });

        it('assigns multiple gear pieces to different slots on the same ship', async () => {
            const unit = makeUnit({ Id: 'ship-1' });
            const weapon = makeGearItem({
                Id: 'weapon-1',
                Slot: 'Weapon',
                EquippedOnUnit: 'ship-1',
            });
            const hull = makeGearItem({
                Id: 'hull-1',
                Slot: 'Hull',
                EquippedOnUnit: 'ship-1',
                Set: 'Defense',
            });

            const result = await importPlayerData(
                makeExportData({ Units: [unit], Equipment: [weapon, hull] })
            );

            expect(result.success).toBe(true);
            const ship = result.data!.ships[0];
            expect(ship.equipment.weapon).toBe('weapon-1');
            expect(ship.equipment.hull).toBe('hull-1');
        });

        it('maps "sensors" slot to "sensor"', async () => {
            const gear = makeGearItem({
                Id: 'sensor-1',
                Slot: 'Sensors',
                EquippedOnUnit: null,
            });

            const result = await importPlayerData(makeExportData({ Equipment: [gear] }));

            expect(result.success).toBe(true);
            const gearPiece = result.data!.inventory.find((i) => i.id === 'sensor-1');
            expect(gearPiece!.slot).toBe('sensor');
        });
    });

    // -----------------------------------------------------------------------
    // Ship-specific special cases
    // -----------------------------------------------------------------------
    describe('ship-specific rules', () => {
        it('sets hpRegen for Isha', async () => {
            const isha = makeUnit({ Id: 'isha-1', Name: 'Isha' });
            const result = await importPlayerData(makeExportData({ Units: [isha] }));

            expect(result.data!.ships[0].baseStats.hpRegen).toBe(5);
        });

        it('sets hpRegen for Heliodor', async () => {
            const heliodor = makeUnit({ Id: 'heli-1', Name: 'Heliodor' });
            const result = await importPlayerData(makeExportData({ Units: [heliodor] }));

            expect(result.data!.ships[0].baseStats.hpRegen).toBe(8);
        });

        it('sets damageReduction for Iridium with refit >= 2', async () => {
            const iridium = makeUnit({ Id: 'irid-1', Name: 'Iridium', Refit: 2 });
            const result = await importPlayerData(makeExportData({ Units: [iridium] }));

            expect(result.data!.ships[0].baseStats.damageReduction).toBe(35);
        });

        it('does not set damageReduction for Iridium with refit < 2', async () => {
            const iridium = makeUnit({ Id: 'irid-1', Name: 'Iridium', Refit: 1 });
            const result = await importPlayerData(makeExportData({ Units: [iridium] }));

            expect(result.data!.ships[0].baseStats.damageReduction).toBe(0);
        });
    });

    // -----------------------------------------------------------------------
    // Stat conversion
    // -----------------------------------------------------------------------
    describe('stat conversion', () => {
        it('converts CritChance to percentage (multiplied by 100)', async () => {
            const unit = makeUnit({
                Id: 'ship-1',
                Attributes: {
                    ...makeUnit().Attributes,
                    BaseWithLevelAndRank: baseAttributes({ CritChance: 0.35 }),
                },
            });

            const result = await importPlayerData(makeExportData({ Units: [unit] }));
            expect(result.data!.ships[0].baseStats.crit).toBe(35);
        });

        it('converts DefensePenetration to percentage (multiplied by 100)', async () => {
            const unit = makeUnit({
                Id: 'ship-1',
                Attributes: {
                    ...makeUnit().Attributes,
                    BaseWithLevelAndRank: baseAttributes({ DefensePenetration: 0.25 }),
                },
            });

            const result = await importPlayerData(makeExportData({ Units: [unit] }));
            expect(result.data!.ships[0].baseStats.defensePenetration).toBe(25);
        });

        it('converts percentage gear sub stats correctly', async () => {
            const gear = makeGearItem({
                Id: 'gear-1',
                SubStats: [
                    {
                        Level: 1,
                        Attribute: { Attribute: 'Power', Type: 'Percentage', Value: 0.12 },
                    },
                ],
            });

            const result = await importPlayerData(makeExportData({ Equipment: [gear] }));
            const gearPiece = result.data!.inventory[0];
            expect(gearPiece.subStats[0].value).toBe(12); // 0.12 * 100
            expect(gearPiece.subStats[0].type).toBe('percentage');
        });
    });

    // -----------------------------------------------------------------------
    // Refits
    // -----------------------------------------------------------------------
    describe('refits', () => {
        it('creates empty refits matching the Refit count', async () => {
            const unit = makeUnit({ Id: 'ship-1', Refit: 3 });
            const result = await importPlayerData(makeExportData({ Units: [unit] }));

            const ship = result.data!.ships[0];
            expect(ship.refits).toHaveLength(3);
            // Each empty refit gets a default attack stat
            ship.refits.forEach((refit) => {
                expect(refit.id).toBeDefined();
                expect(refit.stats.length).toBeGreaterThanOrEqual(1);
            });
        });

        it('distributes refit stats across refits', async () => {
            const unit = makeUnit({
                Id: 'ship-1',
                Refit: 2,
                Attributes: {
                    ...makeUnit().Attributes,
                    Refit: [
                        { Attribute: 'Power', Type: 'Flat', Value: 500 },
                        { Attribute: 'HullPoints', Type: 'Flat', Value: 1000 },
                    ],
                },
            });

            const result = await importPlayerData(makeExportData({ Units: [unit] }));
            const ship = result.data!.ships[0];
            expect(ship.refits).toHaveLength(2);
            // Stats distributed: first stat → refit[0], second stat → refit[1]
            expect(ship.refits[0].stats[0].name).toBe('attack');
            expect(ship.refits[0].stats[0].value).toBe(500);
            expect(ship.refits[1].stats[0].name).toBe('hp');
            expect(ship.refits[1].stats[0].value).toBe(1000);
        });
    });

    // -----------------------------------------------------------------------
    // Error handling
    // -----------------------------------------------------------------------
    describe('error handling', () => {
        it('returns success: false for malformed data', async () => {
            // Cast to bypass type checking — simulates corrupt export file
            const result = await importPlayerData({
                Units: null,
                Equipment: [],
                Engineering: [],
            } as unknown as ExportedPlayData);

            expect(result.success).toBe(false);
            expect(result.error).toBeDefined();
        });
    });
});

describe('importPlayerData field mappings', () => {
    const importOne = async (overrides: Partial<ExportedPlayData>) => {
        const result = await importPlayerData(makeExportData(overrides));
        expect(result.success).toBe(true);
        return result.data!;
    };

    describe('ship base stats', () => {
        it('ignores ShieldPoints: the imported shield stat stays 0', async () => {
            const unit = makeUnit({
                Attributes: {
                    ...makeUnit().Attributes,
                    BaseWithLevelAndRank: baseAttributes({ ShieldPoints: 5000 }),
                },
            });
            const { ships } = await importOne({ Units: [unit] });
            expect(ships[0].baseStats.shield).toBe(0);
        });

        it('converts ShieldPenetration and CritBoost fractions to integer percentages', async () => {
            const unit = makeUnit({
                Attributes: {
                    ...makeUnit().Attributes,
                    BaseWithLevelAndRank: baseAttributes({
                        ShieldPenetration: 0.15,
                        CritBoost: 0.85,
                    }),
                },
            });
            const { ships } = await importOne({ Units: [unit] });
            expect(ships[0].baseStats.shieldPenetration).toBe(15);
            expect(ships[0].baseStats.critDamage).toBe(85);
        });

        it('reads base stats from BaseWithLevelAndRank, not Total or WithRefitAndEngineering', async () => {
            const unit = makeUnit({
                Attributes: {
                    ...makeUnit().Attributes,
                    BaseWithLevelAndRank: baseAttributes({ Power: 111 }),
                    WithRefitAndEngineering: baseAttributes({ Power: 222 }),
                    Total: baseAttributes({ Power: 333 }),
                },
            });
            const { ships } = await importOne({ Units: [unit] });
            expect(ships[0].baseStats.attack).toBe(111);
        });
    });

    describe('ship enums', () => {
        it.each([
            ['Attacker', 'ATTACKER'],
            ['defender', 'DEFENDER'],
            ['Supporter', 'SUPPORTER'],
            ['Debuffer', 'DEBUFFER'],
            ['Wizard', 'ATTACKER'],
        ])('ShipType %s maps to %s', async (shipType, expected) => {
            const { ships } = await importOne({ Units: [makeUnit({ ShipType: shipType })] });
            expect(ships[0].type).toBe(expected);
        });

        it.each([
            ['Blue', 'electric'],
            ['Green', 'chemical'],
            ['Red', 'thermal'],
            ['Purple', 'antimatter'],
        ])('Affinity %s maps to %s', async (affinity, expected) => {
            const { ships } = await importOne({ Units: [makeUnit({ Affinity: affinity })] });
            expect(ships[0].affinity).toBe(expected);
        });

        it.each([
            ['Atlas', 'ATLAS_SYNDICATE'],
            ['Legion', 'FRONTIER_LEGION'],
            ['Tianchao', 'TIANCHAO'],
            ['Tianchen', 'TIANCHAO'],
            ['XAOC', 'XAOC'],
            ['Unheard Of', 'TERRAN_COMBINE'],
        ])('Faction %s maps to %s', async (faction, expected) => {
            const { ships } = await importOne({ Units: [makeUnit({ Faction: faction })] });
            expect(ships[0].faction).toBe(expected);
        });

        it.each([
            ['Legendary', 'legendary'],
            ['rare', 'rare'],
            ['Mythic', 'common'],
        ])('Rarity %s maps to %s', async (rarity, expected) => {
            const { ships } = await importOne({ Units: [makeUnit({ Rarity: rarity })] });
            expect(ships[0].rarity).toBe(expected);
        });
    });

    describe('deduplication key', () => {
        it('does not merge ships that differ only in rank', async () => {
            const { ships } = await importOne({
                Units: [makeUnit({ Id: 'ship-1', Rank: 5 }), makeUnit({ Id: 'ship-2', Rank: 6 })],
            });
            expect(ships).toHaveLength(2);
            expect(ships.every((s) => s.copies === 1)).toBe(true);
        });

        it('does not merge ships that differ only in refit count', async () => {
            const { ships } = await importOne({
                Units: [makeUnit({ Id: 'ship-1', Refit: 1 }), makeUnit({ Id: 'ship-2', Refit: 2 })],
            });
            expect(ships).toHaveLength(2);
        });

        it('counts every identical copy, not just pairs', async () => {
            const { ships } = await importOne({
                Units: [
                    makeUnit({ Id: 'ship-1' }),
                    makeUnit({ Id: 'ship-2' }),
                    makeUnit({ Id: 'ship-3' }),
                ],
            });
            expect(ships).toHaveLength(1);
            expect(ships[0].copies).toBe(3);
        });
    });

    describe('refit stats', () => {
        const withRefits = (
            refit: number,
            stats: ExportedPlayData['Units'][0]['Attributes']['Refit']
        ) =>
            makeUnit({
                Refit: refit,
                Attributes: { ...makeUnit().Attributes, Refit: stats },
            });

        it('folds refit stats into base stats when the ship has no refit slots', async () => {
            const { ships } = await importOne({
                Units: [withRefits(0, [{ Attribute: 'Power', Type: 'Flat', Value: 500 }])],
            });
            expect(ships[0].refits).toHaveLength(0);
            expect(ships[0].baseStats.attack).toBe(10500);
        });

        it('cycles refit stats across refits when there are more stats than refits', async () => {
            const { ships } = await importOne({
                Units: [
                    withRefits(2, [
                        { Attribute: 'Power', Type: 'Flat', Value: 100 },
                        { Attribute: 'HullPoints', Type: 'Flat', Value: 200 },
                        { Attribute: 'Defense', Type: 'Flat', Value: 300 },
                    ]),
                ],
            });
            const names = ships[0].refits.map((r) => r.stats.map((s) => s.name));
            expect(names).toEqual([['attack', 'defence'], ['hp']]);
        });

        it('drops a refit stat whose attribute this app does not model', async () => {
            const { ships } = await importOne({
                Units: [
                    withRefits(1, [
                        { Attribute: 'CritResistance', Type: 'Flat', Value: 0.1 },
                        { Attribute: 'Power', Type: 'Flat', Value: 100 },
                    ]),
                ],
            });
            const stats = ships[0].refits.flatMap((r) => r.stats);
            expect(stats).toEqual([{ name: 'attack', value: 100, type: 'flat' }]);
        });

        it('converts a percentage-typed refit stat to an integer percentage', async () => {
            const { ships } = await importOne({
                Units: [
                    withRefits(1, [{ Attribute: 'HullPoints', Type: 'Percentage', Value: 0.08 }]),
                ],
            });
            expect(ships[0].refits[0].stats).toEqual([
                { name: 'hp', value: 8, type: 'percentage' },
            ]);
        });

        it('stores a Flat-typed crit refit stat as a percentage (x100)', async () => {
            const { ships } = await importOne({
                Units: [withRefits(1, [{ Attribute: 'CritChance', Type: 'Flat', Value: 0.05 }])],
            });
            expect(ships[0].refits[0].stats).toEqual([
                { name: 'crit', value: 5, type: 'percentage' },
            ]);
        });
    });

    describe('engineering stats', () => {
        const engineeringFor = async (stat: Partial<ExportedPlayData['Engineering'][0]>) => {
            const { engineeringStats } = await importOne({
                Engineering: [makeEngineeringStat(stat)],
            });
            return engineeringStats.stats[0].stats[0];
        };

        it('stores a flat engineering level as its raw value', async () => {
            expect(
                await engineeringFor({ Attribute: 'Manipulation', ModifierType: 'Flat', Level: 24 })
            ).toEqual({ name: 'hacking', value: 24, type: 'flat' });
        });

        it('stores a percentage engineering level as an integer percentage', async () => {
            expect(
                await engineeringFor({
                    Attribute: 'HullPoints',
                    ModifierType: 'Percentage',
                    Level: 0.12,
                })
            ).toEqual({ name: 'hp', value: 12, type: 'percentage' });
        });

        it('stores Flat-typed CritBoost engineering as a percentage (x100)', async () => {
            expect(
                await engineeringFor({ Attribute: 'CritBoost', ModifierType: 'Flat', Level: 0.1 })
            ).toEqual({ name: 'critDamage', value: 10, type: 'percentage' });
        });

        // The schema types `Attribute` as `z.string()`, so the export can carry names outside
        // the app's vocabulary; those must not become a Stat with `name: null`.
        it('drops an engineering stat whose attribute this app does not model', async () => {
            const { engineeringStats } = await importOne({
                Engineering: [
                    makeEngineeringStat({ Attribute: 'Power', Level: 10 }),
                    makeEngineeringStat({ Attribute: 'CritResistance', Level: 10 }),
                ],
            });
            const names = engineeringStats.stats[0].stats.map((s) => s.name);
            expect(names).toEqual(['attack']);
        });
    });

    describe('gear', () => {
        it('replaces a calibrated piece main stat with its uncalibrated base value', async () => {
            const gear = makeGearItem({
                Id: 'gear-1',
                Level: 16,
                Rank: 6,
                CalibratedForUnitId: 'ship-1',
                MainStats: [
                    { Level: 16, Attribute: { Attribute: 'Power', Type: 'Flat', Value: 99999 } },
                ],
            });
            const { inventory } = await importOne({
                Units: [makeUnit({ Id: 'ship-1' })],
                Equipment: [gear],
            });
            const expected = calculateMainStatValue('attack', 'flat', 6, 16);
            expect(expected).toBeGreaterThan(0);
            expect(inventory[0].mainStat).toEqual({
                name: 'attack',
                value: expected,
                type: 'flat',
            });
        });

        it('keeps the exported main stat value on an uncalibrated piece', async () => {
            const gear = makeGearItem({
                CalibratedForUnitId: NIL_UUID,
                MainStats: [
                    { Level: 16, Attribute: { Attribute: 'Power', Type: 'Flat', Value: 1234 } },
                ],
            });
            const { inventory } = await importOne({ Equipment: [gear] });
            expect(inventory[0].mainStat!.value).toBe(1234);
        });

        it('skips an item in a slot that is neither gear nor implant', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            try {
                const { inventory, unreadGearIds } = await importOne({
                    Equipment: [
                        makeGearItem({ Id: 'mystery-1', Slot: 'Thruster' }),
                        makeGearItem(),
                    ],
                });
                expect(inventory.map((g) => g.id)).toEqual(['gear-aaa-111']);
                expect(unreadGearIds).toEqual(['mystery-1']);
                expect(warn).toHaveBeenCalledWith(expect.stringContaining('Thruster'));
            } finally {
                warn.mockRestore();
            }
        });

        it.each([
            ['HullPoints', 'FORTITUDE'],
            ['Defense_DebuffResistance', 'PROTECTION'],
            ['Attack_Speed', 'AMBUSH'],
            ['Crafted_All_Stats', 'OMNICORE'],
            ['Inc_Crit_Down', 'HARDENED'],
            ['DoT_Extender', 'VIRAL'],
            ['Some_Future_Set', null],
        ])('gear Set %s maps to %s', async (set, expected) => {
            const { inventory } = await importOne({ Equipment: [makeGearItem({ Set: set })] });
            expect(inventory[0].setBonus).toBe(expected);
        });

        it.each([
            ['Implant_Ultimate_Startof_Combat_Security_To_Hacking', 'CODE_GUARD'],
            ['Implant_Ultimate_Startof_Combat_Hacking_To_Security', 'CIPHER_LINK'],
            ['Implant_Major_Startof_Round_Stealth_Crit_Dmg_Up', 'AMBUSH'],
            ['Implant_Minor_Sigma_Power_Perc', 'ONSLAUGHT'],
            ['Implant_Minor_Gamma_Future', null],
        ])('implant Set %s maps to %s', async (set, expected) => {
            const { inventory } = await importOne({ Equipment: [makeImplantItem({ Set: set })] });
            expect(inventory[0].setBonus).toBe(expected);
        });

        it('stores an implant main stat and sub stats together as sub stats', async () => {
            const implant = makeImplantItem({
                MainStats: [
                    { Level: 1, Attribute: { Attribute: 'Power', Type: 'Percentage', Value: 0.1 } },
                ],
                SubStats: [
                    { Level: 1, Attribute: { Attribute: 'Initiative', Type: 'Flat', Value: 4 } },
                ],
            });
            const { inventory } = await importOne({ Equipment: [implant] });
            expect(inventory[0].mainStat).toBeNull();
            expect(inventory[0].subStats).toEqual([
                { name: 'attack', value: 10, type: 'percentage' },
                { name: 'speed', value: 4, type: 'flat' },
            ]);
        });

        it('drops a gear sub stat whose attribute this app does not model', async () => {
            const gear = makeGearItem({
                SubStats: [
                    { Level: 1, Attribute: { Attribute: 'Power', Type: 'Flat', Value: 50 } },
                    {
                        Level: 1,
                        Attribute: { Attribute: 'CritResistance', Type: 'Flat', Value: 1 },
                    },
                ],
            });
            const { inventory } = await importOne({ Equipment: [gear] });
            expect(inventory[0].subStats.map((s) => s.name)).toEqual(['attack']);
        });
    });
});

describe('importPlayerData merged copies', () => {
    const copies = [makeUnit({ Id: 'copy-1' }), makeUnit({ Id: 'copy-2' })];

    it("gives the kept ship a later copy's gear and implants", async () => {
        const result = await importPlayerData(
            makeExportData({
                Units: copies,
                Equipment: [
                    makeGearItem({ Id: 'g', EquippedOnUnit: 'copy-2' }),
                    makeImplantItem({ Id: 'i', EquippedOnUnit: 'copy-2' }),
                ],
            })
        );

        const [ship] = result.data!.ships;
        expect(ship.id).toBe('copy-1');
        expect(ship.equipment).toEqual({ weapon: 'g' });
        expect(Object.values(ship.implants)).toEqual(['i']);
        expect(result.data!.inventory.map((piece) => piece.shipId)).toEqual(['copy-1', 'copy-1']);
    });

    it("prefers the kept copy's own gear", async () => {
        const result = await importPlayerData(
            makeExportData({
                Units: copies,
                Equipment: [
                    makeGearItem({ Id: 'spare', EquippedOnUnit: 'copy-2' }),
                    makeGearItem({ Id: 'own', EquippedOnUnit: 'copy-1' }),
                ],
            })
        );

        expect(result.data!.ships[0].equipment).toEqual({ weapon: 'own' });
    });
});
