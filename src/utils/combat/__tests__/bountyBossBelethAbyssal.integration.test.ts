/**
 * Abyssal Beleth (Lv135): the repair is a share of HER max HP (not the recipient's), and the
 * charged's "adds 2 charges to all allies" reaches every ally including herself. Every board runs
 * with Beleth on the player side and on the enemy side.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { runCombat } from '../engine';
import { createEventBus, type CombatEvent } from '../events';
import { setupKeyedRng } from '../../calculators/rateAccumulator';
import { buildShipAbilities } from '../../abilities/buildShipAbilities';
import { npcShip } from '../../../constants/bountyBosses';
import { csvAvailable } from '../../../../scripts/lib/shipSkillCsv';
import { shipDataAvailable } from '../../../../scripts/lib/shipDataSnapshot';
import { boardInput, NO_KIT, type BoardUnit, type Placement } from '../__testutils__/realKitBoard';
import { parsePattern, parseTarget } from '../../targetingParser';

beforeAll(() => {
    if (!csvAvailable() || !shipDataAvailable())
        throw new Error('docs/ship-skills.csv and docs/ship-data.json are required');
});
beforeEach(() => setupKeyedRng(519));

const BELETH_HP = 66_664;

/** `charged` has her open with her charged skill; otherwise she opens with her active. */
const beleth = (charged: boolean): BoardUnit => ({
    id: 'beleth',
    kit: buildShipAbilities(npcShip('beleth', 135)!),
    position: 'M3',
    speed: 300,
    hp: BELETH_HP,
    chargeCount: 5,
    startCharged: charged,
    pattern: parsePattern('Pattern-Support-All'),
    target: parseTarget('all-allies'),
});

const ally = (id: string, position: BoardUnit['position']): BoardUnit => ({
    id,
    kit: NO_KIT,
    position,
    speed: 2,
    hp: 1e9,
    chargeCount: 99,
});

const bystander = (): BoardUnit => ({
    id: 'victim',
    kit: NO_KIT,
    position: 'B3',
    speed: 1,
    hp: 1e12,
});

describe.each<Placement>(['player', 'enemy'])('Abyssal Beleth, on the %s side', (placement) => {
    const cast = (charged: boolean) => {
        const carrier = beleth(charged);
        const friend = ally('friend', 'T4');
        const { input, id } = boardInput(placement, carrier, [friend], [bystander()], 1);
        const bus = createEventBus();
        const events: CombatEvent[] = [];
        for (const type of ['heal-performed', 'charge-changed'])
            bus.on(type as CombatEvent['type'], (e: CombatEvent) => events.push(e));
        runCombat({ ...input, bus });
        return { events, bethId: id(carrier), friendId: id(friend) };
    };
    type Heal = Extract<CombatEvent, { type: 'heal-performed' }>;

    it.each([
        ['active', false, 0.2],
        ['charged', true, 0.3],
    ])("the %s repairs each ally for its share of Beleth's max HP", (_s, charges, share) => {
        const { events, bethId, friendId } = cast(charges);
        const heal = events.find(
            (e): e is Heal => e.type === 'heal-performed' && e.casterId === bethId
        )!;
        expect(heal.targets.sort()).toEqual([bethId, friendId].sort());
        for (const t of heal.perTarget!) expect(t.amount).toBeCloseTo(share * BELETH_HP, 1);
    });

    it('the charged adds 2 charges to every ally, Beleth included', () => {
        const { events, bethId, friendId } = cast(true);
        const gained = (actorId: string) =>
            events
                .filter(
                    (e): e is Extract<CombatEvent, { type: 'charge-changed' }> =>
                        e.type === 'charge-changed' && e.actorId === actorId && e.reason === 'manip'
                )
                .reduce((sum, e) => sum + (e.newCharge - e.oldCharge), 0);
        expect(gained(friendId)).toBe(2);
        expect(gained(bethId)).toBe(2);
    });
});
