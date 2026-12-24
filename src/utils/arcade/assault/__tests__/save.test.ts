import { describe, expect, it } from 'vitest';
import { createAutopilot } from '../autopilot';
import { ASSAULT_STEP, CLEARED_SECONDS } from '../constants';
import { restoreRun, saveRun } from '../save';
import { createAssault, enterNextSector, sectorComplete, stepAssault } from '../sim';
import type { AssaultState } from '../types';
import { draftUpgrades, installUpgrade } from '../upgrades';

/** A run at its draft after `sectors` sectors, with some of everything on its books. */
function atDraft(sectors = 3): AssaultState {
    const s = createAssault({ seed: 11, ability: 'stasis', wingmen: 1 });
    for (const id of ['shield', 'omnicore'].slice(0, sectors - 1)) installUpgrade(s, id);
    s.sector = sectors - 1;
    s.stage = 'cleared';
    s.stageAge = CLEARED_SECONDS;
    s.contract = 'elite';
    s.formation = 'helix';
    Object.assign(s, { rngState: 987654321, time: 200.25, distance: 14017.5, nextId: 812 });
    Object.assign(s, { score: 123456, kills: 210, grazes: 14, combo: 47, multiplier: 3 });
    Object.assign(s, { bestMultiplier: 6, bossesDown: sectors });
    Object.assign(s.player, { hull: 61.5, shield: 12.25, charge: 0.4 });
    Object.assign(s.stats, { salvos: 31, bestSalvo: 5, readySeconds: 12.5, lastHit: 'beam' });
    return s;
}

/** Takes the draft's first card and flies on for `seconds`. */
function flyOn(s: AssaultState, seconds: number): AssaultState {
    installUpgrade(s, draftUpgrades(s)[0].id);
    enterNextSector(s);
    const pilot = createAutopilot();
    for (let i = 0; i < seconds * 120; i++) {
        stepAssault(s, pilot.input(s), ASSAULT_STEP);
        s.events.length = 0;
    }
    return s;
}

describe('a saved run', () => {
    it('comes back at its draft, with the same cards, and flies on exactly the same', () => {
        const saved = saveRun(atDraft());
        const restored = restoreRun(saved)!;
        expect(sectorComplete(restored)).toBe(true);
        expect(restored).toMatchObject({ sector: 2, score: 123456, combo: 47, multiplier: 3 });
        expect(restored.loadout).toEqual(atDraft().loadout);
        expect(restored.player).toMatchObject({ hull: 61.5, shield: 12.25, charge: 0.4 });
        const original = atDraft();
        expect(draftUpgrades(restored).map((u) => u.id)).toEqual(
            draftUpgrades(original).map((u) => u.id)
        );
        expect(saveRun(restored)).toBe(saved);
        expect(flyOn(restored, 20)).toEqual(flyOn(original, 20));
    });

    it('starts its sector over when it was saved in the middle of one', () => {
        const s = atDraft();
        installUpgrade(s, 'attack');
        enterNextSector(s);
        const { fork } = structuredClone(s);
        const pilot = createAutopilot();
        for (let i = 0; i < 120 * 10; i++) stepAssault(s, pilot.input(s), ASSAULT_STEP);
        const restored = restoreRun(saveRun(s))!;
        // The same fork, and the same drafts after it: a reload never deals again.
        expect(restored.fork).toEqual(fork);
        expect(draftUpgrades(restored)).toEqual(draftUpgrades(s));
        expect(restored).toMatchObject({ sector: 3, stage: 'waves', wave: 0, stageAge: 0 });
        expect([restored.enemies, restored.shots].flat()).toEqual([]);
        expect(restored.player.hull).toBe(s.player.hull);
    });

    it('does not bring back a spent last stand', () => {
        const s = atDraft();
        s.upgrades = [];
        installUpgrade(s, 'ward');
        expect(restoreRun(saveRun(s))!.loadout.lastStands).toBe(1);
        s.loadout.lastStands = 0;
        expect(restoreRun(saveRun(s))!.loadout.lastStands).toBe(0);
    });
});

describe('anything else is refused', () => {
    it.each([
        ['nothing', null],
        ['undefined', undefined],
        ['an object', { version: 1 }],
        ['no text', ''],
        ['no JSON', '{oops'],
        ['another JSON', '[1,2,3]'],
        ['a null', 'null'],
    ])('%s', (_name, text) => {
        expect(restoreRun(text)).toBeNull();
    });

    const patched = (change: (saved: Record<string, unknown>) => void) => {
        const saved = JSON.parse(saveRun(atDraft())) as Record<string, unknown>;
        change(saved);
        return restoreRun(JSON.stringify(saved));
    };

    it('accepts the untouched save the cases below break', () => {
        expect(patched(() => undefined)).not.toBeNull();
    });

    it.each<[string, (saved: Record<string, unknown>) => void]>([
        ['another version', (r) => (r.version = 2)],
        ['a missing field', (r) => delete r.score],
        ['a field it does not know', (r) => (r.extra = 1)],
        ['an unknown ability', (r) => (r.ability = 'nuke')],
        ['a sector between two', (r) => (r.sector = 1.5)],
        ['a negative score', (r) => (r.score = -1)],
        ['a score that is no number', (r) => (r.score = null)],
        ['an unknown upgrade', (r) => (r.upgrades = ['godmode'])],
        ['too many of one', (r) => (r.upgrades = ['ward', 'ward', 'ward'])],
        ['more upgrades than drafts', (r) => (r.upgrades = ['attack', 'attack', 'attack'])],
        ['no hull left', (r) => (r.hull = 0)],
        ['more hull than it has', (r) => (r.hull = 5000)],
        ['more shield than it has', (r) => (r.shield = 5000)],
        ['more last stands than it bought', (r) => (r.lastStands = 1)],
        ['a combo past the cap', (r) => (r.combo = 1e6)],
        ['a best multiplier below the present one', (r) => (r.bestMultiplier = 1)],
        ['four wingmen', (r) => (r.wingmen = 4)],
        ['stats that are not', (r) => (r.stats = {})],
    ])('%s', (_name, change) => {
        expect(patched(change)).toBeNull();
    });
});
