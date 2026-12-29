import { describe, expect, it } from 'vitest';
import { createAssault } from '../sim';
import {
    draftUpgrades,
    installUpgrade,
    OVERHAUL,
    upgradeById,
    UPGRADES,
    type Upgrade,
} from '../upgrades';

const fresh = (seed = 1) => createAssault({ seed, ability: 'lance', wingmen: 0 });
const snapshot = (s: ReturnType<typeof fresh>) =>
    JSON.stringify({ loadout: s.loadout, player: s.player });
const ids = (list: readonly Upgrade[]) => list.map((u) => u.id);
/** A run that owns every upgrade there is but the given ones. */
const owningAllBut = (...missing: string[]) => {
    const s = fresh();
    for (const u of UPGRADES) {
        if (missing.includes(u.id)) continue;
        for (let i = 0; i < u.max; i++) installUpgrade(s, u.id);
    }
    return s;
};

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
});

describe('pairs', () => {
    it.each([
        ['hacking', 'burner', 'chain'],
        ['critical', 'abyssal', 'critPierce'],
        ['reflect', 'boost', 'reflectCharge'],
    ] as const)('%s and %s add up to more, and say so on both cards', (a, b, field) => {
        const value = (...picks: string[]) => {
            const s = fresh();
            for (const id of picks) installUpgrade(s, id);
            return s.loadout[field];
        };
        expect(value(a, b)).toBeGreaterThan(Math.max(value(a), value(b)));
        expect(value(b, a)).toBe(value(a, b));
        expect(upgradeById(a)!.description).toContain(upgradeById(b)!.name);
        expect(upgradeById(b)!.description).toContain(upgradeById(a)!.name);
    });
});

describe('the draft', () => {
    it('offers three different upgrades, and every one of them in time', () => {
        const seen = new Set<string>();
        for (let seed = 1; seed <= 300; seed++) {
            const s = fresh(seed);
            s.player.hull = 10;
            const offer = ids(draftUpgrades(s));
            expect(new Set(offer).size).toBe(3);
            offer.forEach((id) => seen.add(id));
        }
        expect(seen).toEqual(new Set(ids(UPGRADES)));
    });

    it('stands until a card is taken, and then changes', () => {
        const s = fresh();
        const first = ids(draftUpgrades(s));
        expect(ids(draftUpgrades(s))).toEqual(first);
        const offers = new Set([first.join()]);
        for (let i = 0; i < 6; i++) {
            installUpgrade(s, draftUpgrades(s)[0].id);
            offers.add(ids(draftUpgrades(s)).join());
        }
        expect(offers.size).toBeGreaterThan(5);
    });

    it('does not depend on how the sector was fought', () => {
        const [a, b] = [fresh(4), fresh(4)];
        b.rngState = 12345;
        b.score = 1e6;
        expect(ids(draftUpgrades(b))).toEqual(ids(draftUpgrades(a)));
    });

    it('offers Repair only to a ship that needs it', () => {
        const offered = (share: number) => {
            let count = 0;
            for (let seed = 1; seed <= 200; seed++) {
                const s = fresh(seed);
                s.player.hull = s.player.maxHull * share;
                if (ids(draftUpgrades(s)).includes('repair')) count++;
            }
            return count;
        };
        expect(offered(0.6)).toBe(0);
        expect(offered(0.59)).toBeGreaterThan(10);
    });

    it('holds a rare one after a contract, as long as there is one', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const s = fresh(seed);
            s.contract = 'elite';
            expect(draftUpgrades(s).some((u) => u.rare)).toBe(true);
        }
        const none = owningAllBut('attack', 'speed', 'leech');
        none.contract = 'elite';
        expect(ids(draftUpgrades(none)).sort()).toEqual(['attack', 'leech', 'speed']);
    });

    it('never offers a maxed upgrade, and always offers something', () => {
        const s = owningAllBut('attack');
        expect(ids(draftUpgrades(s))).toEqual(['attack', OVERHAUL.id]);
        for (let i = 0; i < 4; i++) installUpgrade(s, 'attack');
        for (let i = 0; i < 5; i++) {
            expect(ids(draftUpgrades(s))).toEqual([OVERHAUL.id]);
            s.player.hull = 10;
            const { score } = s;
            expect(installUpgrade(s, OVERHAUL.id)).toBe(true);
            expect(s.player.hull).toBeGreaterThan(10);
            expect(s.score).toBeGreaterThan(score);
        }
    });
});
