import { describe, expect, it } from 'vitest';
import { spawnBoss } from '../../../../../utils/arcade/assault/boss';
import { COMBO_SECONDS } from '../../../../../utils/arcade/assault/constants';
import { SECTORS } from '../../../../../utils/arcade/assault/sectors';
import { createAssault } from '../../../../../utils/arcade/assault/sim';
import { bossParts, hudSnapshot } from '../hudSnapshot';

const state = () => createAssault({ seed: 7, ability: 'lance', wingmen: 0 });

describe('hudSnapshot', () => {
    it('shows a fresh run', () => {
        expect(hudSnapshot(state())).toMatchObject({
            score: 0,
            multiplier: 1,
            combo: 0,
            comboLeft: 0,
            hull: 100,
            shield: 40,
            charge: 0.35,
            abilityLeft: 0,
            rollReady: 1,
            counters: 0,
            painted: 0,
            stage: 'waves',
            waves: SECTORS[0].waves,
            contract: null,
            blackout: false,
            boss: null,
        });
    });

    it('is equal for states that look the same', () => {
        const a = state();
        const b = state();
        a.combo = b.combo = 3;
        a.comboTime = COMBO_SECONDS * 0.501;
        b.comboTime = COMBO_SECONDS * 0.502;
        a.player.charge = 0.4501;
        b.player.charge = 0.4502;
        expect(hudSnapshot(a)).toEqual(hudSnapshot(b));
    });

    it('never rounds a gauge up to full, nor a living hull down to 0', () => {
        const s = state();
        s.player.charge = 0.9999;
        s.player.rollCooldown = 0.001;
        s.player.hull = 0.2;
        const hud = hudSnapshot(s);
        expect(hud.charge).toBeLessThan(1);
        expect(hud.rollReady).toBeLessThan(1);
        expect(hud.hull).toBe(1);
    });

    it('shows the contract flown', () => {
        const s = state();
        s.contract = 'storm';
        expect(hudSnapshot(s).contract).toBe('storm');
    });

    it('shows the boss only during its fight, with the weapons that still stand', () => {
        const s = state();
        s.stage = 'warning';
        spawnBoss(s);
        expect(hudSnapshot(s).boss).toBeNull();
        s.stage = 'boss';
        const { hardpoints, cast } = SECTORS[0];
        const patterns = hardpoints.map((h) => h.pattern);
        const nodes = s.enemies.filter((e) => e.kind === 'node');
        nodes.forEach((node, i) => {
            node.pattern = patterns[i];
        });
        nodes[1].hp = 0;
        s.enemies = s.enemies.filter((e) => e !== nodes[2]);
        const { boss } = hudSnapshot(s);
        expect(boss).toMatchObject({
            name: cast.boss.name,
            hp: 1,
            enraged: false,
        });
        expect(bossParts(boss?.parts ?? '')).toEqual([
            { pattern: patterns[0], standing: true },
            { pattern: patterns[1], standing: false },
            { pattern: patterns[2], standing: false },
            { pattern: patterns[3], standing: true },
        ]);
        s.stage = 'cleared';
        expect(hudSnapshot(s).boss).toBeNull();
    });

    it('goes dark with an enraged boss', () => {
        const s = state();
        spawnBoss(s);
        s.stage = 'boss';
        expect(hudSnapshot(s).blackout).toBe(false);
        if (s.boss) s.boss.enraged = true;
        expect(hudSnapshot(s).blackout).toBe(true);
    });
});
