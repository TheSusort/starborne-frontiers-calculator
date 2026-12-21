import { describe, it, expect } from 'vitest';
import {
    incomingReductionPartsForHit,
    incomingBlockForIntake,
    addIncomingAbilityDeduped,
    withLiveAllyScopedOwners,
} from '../incomingEffects';
import { composeIncomingFactor } from '../victimDamage';
import { Ability, IncomingCondition, IncomingHitContext } from '../../../types/abilities';

const ctx = (over: Partial<IncomingHitContext> = {}): IncomingHitContext => ({
    didCrit: false,
    attackerStealthed: false,
    victimStealthed: false,
    victimTurnBlocked: false,
    hitIndexThisRound: 1,
    attackerHasDot: false,
    victimHasBarrierRecharging: false,
    victimHasShield: false,
    attackerTauntedOrProvoked: false,
    selfHpPct: 100,
    ...over,
});

const reduction = (
    condition: IncomingCondition,
    pct: number,
    critFamily: boolean,
    scope: 'direct' | 'dot' = 'direct'
): Ability => ({
    id: `r-${condition}-${pct}`,
    type: 'incoming-reduction',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: { type: 'incoming-reduction', scope, condition, pct, critFamily },
});

const hpScalingReduction = (
    perUnit: number,
    cap: number,
    scope: 'direct' | 'dot' = 'direct'
): Ability => ({
    id: `r-hpscale-${scope}`,
    type: 'incoming-reduction',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: {
        type: 'incoming-reduction',
        scope,
        condition: 'always',
        pct: 0,
        critFamily: false,
        hpScaling: { perUnit, cap },
    },
});

const block = (
    condition: 'self-stealth' | 'nth-hit-2plus',
    procChance: number,
    blockPct: number,
    oncePerRound: boolean
): Ability => ({
    id: `b-${condition}`,
    type: 'incoming-block',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    config: { type: 'incoming-block', condition, procChance, blockPct, oncePerRound },
});

const red = (
    pct: number,
    opts: {
        condition?: IncomingCondition;
        critFamily?: boolean;
        equipment?: boolean;
        /** The equipment's `equipmentEffectId` (`implant-…`, `set-…`). Default: a set. */
        effectId?: string;
        scope?: 'direct' | 'dot' | 'detonation';
    } = {}
): Ability => ({
    id: `r-${pct}-${opts.condition ?? 'always'}-${opts.equipment ? (opts.effectId ?? 'eq') : 'kit'}`,
    type: 'incoming-reduction',
    target: 'self',
    trigger: 'on-cast',
    conditions: [],
    autoFilled: true,
    ...(opts.equipment
        ? { source: 'equipment' as const, equipmentEffectId: opts.effectId ?? 'set-TEST' }
        : {}),
    config: {
        type: 'incoming-reduction',
        scope: opts.scope ?? 'direct',
        condition: opts.condition ?? 'always',
        pct,
        critFamily: opts.critFamily ?? false,
    },
});

describe('incomingReductionPartsForHit (#672 buckets)', () => {
    it('a detonation-scoped reduction reduces neither a direct hit nor a DoT tick', () => {
        const kit = [red(50, { scope: 'detonation' })];
        expect(incomingReductionPartsForHit(kit, ctx())).toEqual({
            passivePct: 0,
            separatePcts: [],
        });
        expect(incomingReductionPartsForHit(kit, ctx({ dotType: 'inferno' }))).toEqual({
            passivePct: 0,
            separatePcts: [],
        });
    });
    it('a detonation reads only detonation-scoped reductions', () => {
        const kit = [
            red(50, { scope: 'detonation' }),
            red(30, { scope: 'dot' }),
            red(20, { scope: 'direct' }),
        ];
        expect(incomingReductionPartsForHit(kit, ctx({ detonation: true }))).toEqual({
            passivePct: 50,
            separatePcts: [],
        });
        expect(
            incomingReductionPartsForHit(kit, ctx({ detonation: true, dotType: 'inferno' }))
        ).toEqual({ passivePct: 50, separatePcts: [] });
    });
    it('ship passives sum into passivePct', () => {
        const p = incomingReductionPartsForHit(
            [red(25, { condition: 'self-stealth' }), red(10, { condition: 'self-stealth' })],
            ctx({ victimStealthed: true })
        );
        expect(p).toEqual({ passivePct: 35, separatePcts: [] });
    });
    it('an implant reduction lands in its own implant bucket, apart from ship passives', () => {
        const p = incomingReductionPartsForHit(
            [
                red(20, {
                    condition: 'self-stealth',
                    equipment: true,
                    effectId: 'implant-VOIDSHADE-g1',
                }),
                red(25, { condition: 'self-stealth' }),
            ],
            ctx({ victimStealthed: true })
        );
        expect(p).toEqual({ passivePct: 25, separatePcts: [], implantPct: 20 });
    });
    it('two implant reductions add with each other', () => {
        const parts = incomingReductionPartsForHit(
            [
                red(15, { equipment: true, effectId: 'implant-A-g1' }),
                red(20, { equipment: true, effectId: 'implant-B-g2' }),
            ],
            ctx()
        );
        expect(parts).toEqual({ passivePct: 0, separatePcts: [], implantPct: 35 });
        expect(composeIncomingFactor(0, parts)).toBeCloseTo(0.65, 12);
    });
    it('two gear-set reductions add with each other', () => {
        const parts = incomingReductionPartsForHit(
            [
                red(15, { equipment: true, effectId: 'set-A' }),
                red(20, { equipment: true, effectId: 'set-B' }),
            ],
            ctx()
        );
        expect(parts).toEqual({ passivePct: 0, separatePcts: [35] });
    });
    it('an implant and a gear set are different categories: they multiply', () => {
        const parts = incomingReductionPartsForHit(
            [
                red(15, { equipment: true, effectId: 'set-A' }),
                red(20, { equipment: true, effectId: 'implant-B-g2' }),
            ],
            ctx()
        );
        expect(parts).toEqual({ passivePct: 0, separatePcts: [15], implantPct: 20 });
        expect(composeIncomingFactor(0, parts)).toBeCloseTo(0.85 * 0.8, 12);
    });
    it('Iridium (kit, crit) and Hardened (gear, crit) do not stack: only the larger applies (#673)', () => {
        const abilities = [
            red(35, { condition: 'incoming-crit', critFamily: true }),
            red(15, { condition: 'incoming-crit', critFamily: true, equipment: true }),
        ];
        expect(incomingReductionPartsForHit(abilities, ctx({ didCrit: true }))).toEqual({
            passivePct: 0,
            separatePcts: [35],
        });
        expect(incomingReductionPartsForHit(abilities, ctx({ didCrit: false }))).toEqual({
            passivePct: 0,
            separatePcts: [],
        });
    });
    it('the larger crit-family entry wins whichever source it comes from (#673)', () => {
        const abilities = [
            red(20, { condition: 'incoming-crit', critFamily: true }),
            red(35, { condition: 'incoming-crit', critFamily: true, equipment: true }),
        ];
        expect(incomingReductionPartsForHit(abilities, ctx({ didCrit: true }))).toEqual({
            passivePct: 0,
            separatePcts: [35],
        });
    });
    it('two equipment crit-family entries: only the larger applies (#673)', () => {
        const abilities = [
            red(10, { condition: 'incoming-crit', critFamily: true, equipment: true }),
            red(15, { condition: 'incoming-crit', critFamily: true, equipment: true }),
        ];
        expect(incomingReductionPartsForHit(abilities, ctx({ didCrit: true }))).toEqual({
            passivePct: 0,
            separatePcts: [15],
        });
    });
    it('a crit-family winner leaves a non-crit-family passive in its own bucket (#673)', () => {
        const abilities = [
            red(35, { condition: 'incoming-crit', critFamily: true }),
            red(15, { condition: 'incoming-crit', critFamily: true, equipment: true }),
            red(25, { condition: 'always' }),
        ];
        expect(incomingReductionPartsForHit(abilities, ctx({ didCrit: true }))).toEqual({
            passivePct: 25,
            separatePcts: [35],
        });
    });
    it('an inapplicable larger crit-family entry does not shadow an applicable smaller one (#673)', () => {
        const abilities = [
            red(35, { condition: 'incoming-crit-by-stealthed', critFamily: true }),
            red(15, { condition: 'incoming-crit', critFamily: true, equipment: true }),
        ];
        expect(
            incomingReductionPartsForHit(
                abilities,
                ctx({ didCrit: true, attackerStealthed: false })
            )
        ).toEqual({ passivePct: 0, separatePcts: [15] });
    });
    it('crit-family entries contribute nothing on a non-crit hit (#673)', () => {
        const abilities = [
            red(35, { condition: 'incoming-crit', critFamily: true }),
            red(15, { condition: 'incoming-crit', critFamily: true, equipment: true }),
            red(25, { condition: 'always' }),
        ];
        expect(incomingReductionPartsForHit(abilities, ctx({ didCrit: false }))).toEqual({
            passivePct: 25,
            separatePcts: [],
        });
    });
    it('dot scope only applies to dot hits', () => {
        const abilities = [red(20, { scope: 'dot' }), red(30)];
        expect(incomingReductionPartsForHit(abilities, ctx({ dotType: 'inferno' }))).toEqual({
            passivePct: 20,
            separatePcts: [],
        });
        expect(incomingReductionPartsForHit(abilities, ctx())).toEqual({
            passivePct: 30,
            separatePcts: [],
        });
    });
    it('hpScaling (Tormenter) lands in passivePct', () => {
        const p = incomingReductionPartsForHit(
            [hpScalingReduction(0.3, 30)],
            ctx({ selfHpPct: 50 })
        );
        expect(p.passivePct).toBeCloseTo(15, 6);
        expect(p.separatePcts).toEqual([]);
    });
});

/** The ship-kit passive bucket for one hit — every fixture below is kit-sourced (no `source`). */
const passiveFor = (abilities: Ability[], c: IncomingHitContext): number =>
    incomingReductionPartsForHit(abilities, c).passivePct;

describe('incomingReductionPartsForHit — condition gates', () => {
    it('kit reductions under different conditions add when both conditions hold', () => {
        const a = [
            reduction('self-stealth', 20, false),
            reduction('self-stasis-or-disable', 35, false),
        ];
        expect(passiveFor(a, ctx({ victimStealthed: true, victimTurnBlocked: true }))).toBe(55);
    });
    it('self-stealth reduction inert when not stealthed', () => {
        expect(passiveFor([reduction('self-stealth', 20, false)], ctx())).toBe(0);
    });
    it('crit-family inert on a non-crit hit', () => {
        expect(passiveFor([reduction('incoming-crit', 35, true)], ctx({ didCrit: false }))).toBe(0);
    });
    it('Hyperion gates on crit AND attacker-stealthed', () => {
        // A crit-family winner lands in `separatePcts`, not the passive bucket (#673).
        const a = [reduction('incoming-crit-by-stealthed', 35, true)];
        const sepFor = (c: IncomingHitContext) => incomingReductionPartsForHit(a, c).separatePcts;
        expect(sepFor(ctx({ didCrit: true, attackerStealthed: true }))).toEqual([35]);
        expect(sepFor(ctx({ didCrit: true, attackerStealthed: false }))).toEqual([]);
        expect(sepFor(ctx({ didCrit: false, attackerStealthed: true }))).toEqual([]);
    });
    it('dot-scope reductions apply only on the dot path', () => {
        const a = [reduction('dot-inferno-corrosion', 30, false, 'dot')];
        expect(passiveFor(a, ctx({ dotType: 'inferno' }))).toBe(30);
        expect(passiveFor(a, ctx())).toBe(0);
    });
    it('direct-scope reductions never fire on a dot tick', () => {
        const a = [reduction('self-stealth', 20, false)];
        expect(passiveFor(a, ctx({ victimStealthed: true, dotType: 'corrosion' }))).toBe(0);
    });

    // attacker-has-dot, self-barrier-recharging, and always+hpScaling.
    it('Anemone (attacker-has-dot): fires only when the ATTACKER carries a live DoT', () => {
        const a = [reduction('attacker-has-dot', 25, false)];
        expect(passiveFor(a, ctx({ attackerHasDot: true }))).toBe(25);
        expect(passiveFor(a, ctx({ attackerHasDot: false }))).toBe(0);
    });
    it('Panon (self-barrier-recharging): fires only when the VICTIM carries the named self-status', () => {
        const a = [reduction('self-barrier-recharging', 20, false)];
        expect(passiveFor(a, ctx({ victimHasBarrierRecharging: true }))).toBe(20);
        expect(passiveFor(a, ctx({ victimHasBarrierRecharging: false }))).toBe(0);
    });
    it('Tormenter (always + hpScaling): reduction scales linearly with missing HP, capped', () => {
        const a = [hpScalingReduction(0.3, 30)];
        // Full HP (0% missing) → 0 reduction.
        expect(passiveFor(a, ctx({ selfHpPct: 100 }))).toBe(0);
        // Half HP (50% missing) → 0.3 * 50 = 15.
        expect(passiveFor(a, ctx({ selfHpPct: 50 }))).toBeCloseTo(15, 6);
        // Zero HP (100% missing) → 0.3 * 100 = 30, exactly at the cap.
        expect(passiveFor(a, ctx({ selfHpPct: 0 }))).toBeCloseTo(30, 6);
        // A hypothetical steeper perUnit is still capped at 30 (cap wins over the raw formula).
        expect(passiveFor([hpScalingReduction(1, 30)], ctx({ selfHpPct: 0 }))).toBe(30);
    });
    it('hpScaling on a "direct" scope entry is inert during a DoT tick (scope mismatch)', () => {
        const a = [hpScalingReduction(0.3, 30, 'direct')];
        expect(passiveFor(a, ctx({ selfHpPct: 0, dotType: 'inferno' }))).toBe(0);
    });
    // Orel's transform gate — a bare incoming-reduction with this condition is a
    // synthetic fixture (the real ability is 'transform-incoming-to-dot'), but conditionMet's
    // arm is shared plumbing worth pinning directly.
    it('Orel (attacker-taunted-or-provoke): fires only when the ATTACKER carries Taunt/Provoke', () => {
        const a = [reduction('attacker-taunted-or-provoke', 25, false)];
        expect(passiveFor(a, ctx({ attackerTauntedOrProvoked: true }))).toBe(25);
        expect(passiveFor(a, ctx({ attackerTauntedOrProvoked: false }))).toBe(0);
    });
    // Meatshield's transform gate — a bare incoming-reduction with this condition
    // is synthetic (the real ability is 'transform-incoming-to-dot'), but conditionMet's arm is
    // shared plumbing worth pinning directly.
    it('Meatshield (self-protection-redirect): fires only when the hit is a Protection redirect', () => {
        const a = [reduction('self-protection-redirect', 25, false)];
        expect(passiveFor(a, ctx({ viaProtectionRedirect: true }))).toBe(25);
        expect(passiveFor(a, ctx({ viaProtectionRedirect: false }))).toBe(0);
        expect(passiveFor(a, ctx())).toBe(0); // omitted → false
    });
});

describe('incomingBlockForIntake', () => {
    const yes = () => true;
    const no = () => false;
    it('Shadowguard full block (self-stealth) → 1.0 when it procs', () => {
        expect(
            incomingBlockForIntake(
                [block('self-stealth', 0.16, 1, true)],
                ctx({ victimStealthed: true }),
                yes
            )
        ).toBe(1);
    });
    it('Shadowguard inert when not stealthed', () => {
        expect(
            incomingBlockForIntake(
                [block('self-stealth', 0.16, 1, true)],
                ctx({ victimStealthed: false }),
                yes
            )
        ).toBe(0);
    });
    it('Ironclad partial block only on the 2nd+ intake', () => {
        const a = [block('nth-hit-2plus', 0.2, 0.5, false)];
        expect(incomingBlockForIntake(a, ctx({ hitIndexThisRound: 1 }), yes)).toBe(0);
        expect(incomingBlockForIntake(a, ctx({ hitIndexThisRound: 2 }), yes)).toBe(0.5);
    });
    it('no block when the roll fails', () => {
        expect(
            incomingBlockForIntake(
                [block('nth-hit-2plus', 0.2, 0.5, false)],
                ctx({ hitIndexThisRound: 2 }),
                no
            )
        ).toBe(0);
    });
    it('full block supersedes partial when both proc', () => {
        const a = [block('self-stealth', 0.16, 1, true), block('nth-hit-2plus', 0.2, 0.5, false)];
        expect(
            incomingBlockForIntake(a, ctx({ victimStealthed: true, hitIndexThisRound: 2 }), yes)
        ).toBe(1);
    });
    it('returns 0 with no block abilities', () => {
        expect(incomingBlockForIntake([], ctx({ hitIndexThisRound: 2 }), yes)).toBe(0);
    });
});

// ---------------------------------------------------------------------------
// #363 item 5 — addIncomingAbilityDeduped, the id-keyed dedupe for the ally-scoped fan-out pass.
// A DIRECT unit test rather than an engine scenario: the double-add this guards against needs an
// actor present in BOTH runtime maps with two DISTINCT Ability objects for the same underlying
// ability, which is not reachable through any real fixture today (the per-actor OWN-abilities
// pass already guards the one known path that could put an actor in both maps). The guard itself
// is still worth pinning directly, since object-identity dedupe (`list.includes(a)`) would have
// looked identical on every test that only ever pushes ONE object per id.
// ---------------------------------------------------------------------------
describe('addIncomingAbilityDeduped (#363 item 5)', () => {
    // Two DISTINCT objects sharing the same id — exactly the shape two different runtimes for one
    // actor id would hand back for "the same" underlying ability.
    const auraCopy = (): Ability => ({
        id: 'fuying-aura',
        type: 'incoming-reduction',
        target: 'all-allies',
        trigger: 'on-cast',
        conditions: [],
        config: {
            type: 'incoming-reduction',
            scope: 'direct',
            condition: 'self-stealth',
            pct: 30,
            critFamily: false,
        },
    });

    it('does not add a second entry sharing the first entry’s id', () => {
        const list: Ability[] = [];
        const first = auraCopy();
        const second = auraCopy();
        addIncomingAbilityDeduped(list, first);
        addIncomingAbilityDeduped(list, second);
        expect(list).toHaveLength(1);
        expect(list[0]).toBe(first); // the FIRST object wins; the duplicate is dropped, not merged
    });

    it(
        'PROVE THE INSTRUMENT: without id-keyed dedupe, two distinct objects for the same id would ' +
            'both land and DOUBLE the reduction (30% -> 60%)',
        () => {
            const first = auraCopy();
            const second = auraCopy();
            // The OLD object-identity dedupe this replaces (`list.includes(a)`) — proves a naive
            // rewrite back to identity-based dedupe would silently reopen the gap.
            const identityDedupedList: Ability[] = [];
            for (const a of [first, second])
                if (!identityDedupedList.includes(a)) identityDedupedList.push(a);
            expect(identityDedupedList).toHaveLength(2); // both land — the bug this item closes

            const ctxStealthed = ctx({ victimStealthed: true });
            expect(passiveFor(identityDedupedList, ctxStealthed)).toBe(60);

            // The id-keyed dedupe this item introduces closes it.
            const dedupedList: Ability[] = [];
            addIncomingAbilityDeduped(dedupedList, first);
            addIncomingAbilityDeduped(dedupedList, second);
            expect(passiveFor(dedupedList, ctxStealthed)).toBe(30);
        }
    );

    it('adds abilities with different ids independently', () => {
        const list: Ability[] = [];
        addIncomingAbilityDeduped(list, auraCopy());
        addIncomingAbilityDeduped(list, { ...auraCopy(), id: 'some-other-ability' });
        expect(list).toHaveLength(2);
    });

    it('returns the same list instance it mutates', () => {
        const list: Ability[] = [];
        const returned = addIncomingAbilityDeduped(list, auraCopy());
        expect(returned).toBe(list);
    });
});

describe('withLiveAllyScopedOwners (#363 review Fix 1)', () => {
    const aura: Ability = {
        id: 'fuying-aura',
        type: 'incoming-reduction',
        target: 'all-allies',
        trigger: 'on-cast',
        conditions: [],
        config: {
            type: 'incoming-reduction',
            scope: 'direct',
            condition: 'self-stealth',
            pct: 30,
            critFamily: false,
        },
    };
    const selfScoped: Ability = { ...aura, id: 'iridium-self', target: 'self' };
    const alwaysAlive = () => true;
    const neverAlive = () => false;

    it('returns the SAME ARRAY REFERENCE when the recipient has no ally-scoped entries', () => {
        // The self-scoped family's byte-identical path: no owner map at all, and an empty one.
        const list = [selfScoped];
        expect(withLiveAllyScopedOwners(list, undefined, neverAlive)).toBe(list);
        expect(withLiveAllyScopedOwners(list, new Map(), neverAlive)).toBe(list);
    });

    it('keeps an ally-scoped entry while its owner lives and drops it once the owner is dead', () => {
        const owners = new Map([['fuying-aura', 'fuying']]);
        expect(withLiveAllyScopedOwners([aura], owners, alwaysAlive)).toEqual([aura]);
        expect(withLiveAllyScopedOwners([aura], owners, neverAlive)).toEqual([]);
    });

    it('leaves a SELF-scoped entry alone even when the ally-scoped owner beside it is dead', () => {
        // The lookup MISS is what preserves it — the filter never consults liveness for an id the
        // fan-out pass did not record, so Iridium/Anemone/Wusheng/Panon/Tormenter/Voron cannot be
        // collaterally silenced by a dead teammate's aura sharing their list.
        const owners = new Map([['fuying-aura', 'fuying']]);
        expect(withLiveAllyScopedOwners([selfScoped, aura], owners, neverAlive)).toEqual([
            selfScoped,
        ]);
    });

    it('asks liveness about the OWNER id, not the ability id', () => {
        const asked: string[] = [];
        withLiveAllyScopedOwners([aura], new Map([['fuying-aura', 'fuying']]), (id) => {
            asked.push(id);
            return true;
        });
        expect(asked).toEqual(['fuying']);
    });
});
