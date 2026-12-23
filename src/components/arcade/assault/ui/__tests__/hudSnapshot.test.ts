import { describe, expect, it } from 'vitest';
import { spawnBoss } from '../../../../../utils/arcade/assault/boss';
import { COMBO_SECONDS } from '../../../../../utils/arcade/assault/constants';
import { SECTORS } from '../../../../../utils/arcade/assault/sectors';
import { createAssault } from '../../../../../utils/arcade/assault/sim';
import { hudSnapshot } from '../hudSnapshot';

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
            painted: 0,
            stage: 'waves',
            waves: SECTORS[0].waves,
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

    it('shows the boss only during its fight, with the nodes that still stand', () => {
        const s = state();
        s.stage = 'warning';
        spawnBoss(s);
        expect(hudSnapshot(s).boss).toBeNull();
        s.stage = 'boss';
        const node = s.enemies.find((e) => e.kind === 'node');
        if (node) node.hp = 0;
        expect(hudSnapshot(s).boss).toEqual({
            name: SECTORS[0].cast.boss.name,
            title: SECTORS[0].bossTitle,
            hp: 1,
            nodes: 3,
            enraged: false,
        });
        s.stage = 'cleared';
        expect(hudSnapshot(s).boss).toBeNull();
    });
});
