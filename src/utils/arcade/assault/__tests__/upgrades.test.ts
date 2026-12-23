import { describe, expect, it } from 'vitest';
import { createAssault } from '../sim';
import { draftUpgrades, installUpgrade, UPGRADES } from '../upgrades';

const fresh = (seed = 1) => createAssault({ seed, ability: 'lance', wingmen: 0 });
const snapshot = (s: ReturnType<typeof fresh>) =>
    JSON.stringify({ loadout: s.loadout, player: s.player });

describe('upgrades', () => {
    it.each(UPGRADES.map((u) => [u.id, u] as const))('%s changes the ship every time', (id, u) => {
        const s = fresh();
        s.player.hull = 10;
        for (let i = 0; i < u.max; i++) {
            const before = snapshot(s);
            expect(installUpgrade(s, id)).toBe(true);
            expect(snapshot(s)).not.toBe(before);
        }
        expect(s.upgrades).toEqual(Array(u.max).fill(id));
        expect(s.player.hull).toBeLessThanOrEqual(s.player.maxHull);
        const full = snapshot(s);
        expect(installUpgrade(s, id)).toBe(false);
        expect(snapshot(s)).toBe(full);
        expect(s.upgrades).toHaveLength(u.max);
    });

    it('rejects an unknown id', () => {
        const s = fresh();
        const before = snapshot(s);
        expect(installUpgrade(s, 'nope')).toBe(false);
        expect(snapshot(s)).toBe(before);
        expect(s.upgrades).toEqual([]);
    });

    it('drafts three different upgrades, and every one of them in time', () => {
        const seen = new Set<string>();
        const s = fresh();
        for (let i = 0; i < 200; i++) {
            const ids = draftUpgrades(s).map((u) => u.id);
            expect(new Set(ids).size).toBe(3);
            ids.forEach((id) => seen.add(id));
        }
        expect(seen.size).toBe(UPGRADES.length);
    });

    it('never drafts a maxed upgrade, and runs dry', () => {
        const s = fresh();
        for (const u of UPGRADES) {
            if (u.id === 'attack') continue;
            for (let i = 0; i < u.max; i++) installUpgrade(s, u.id);
        }
        expect(draftUpgrades(s).map((u) => u.id)).toEqual(['attack']);
        for (let i = 0; i < 4; i++) installUpgrade(s, 'attack');
        expect(draftUpgrades(s)).toEqual([]);
    });
});
