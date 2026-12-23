import { describe, expect, it } from 'vitest';
import { ENRAGE_AT, NODE_COUNT, spawnBoss } from '../boss';
import { ASSAULT_STEP, CLEARED_SECONDS, WARNING_SECONDS } from '../constants';
import { difficultyAt, SECTORS, sectorAt, sectorLabel } from '../sectors';
import { createAssault, enterNextSector, sectorComplete, stepAssault } from '../sim';
import type { AssaultEvent, AssaultState } from '../types';
import { AWAY, bullet, hold, kill, ofKind, orb, quiet, run, still, tick } from './helpers';

/** A fight with the boss on its station and nothing else on the field. */
function fight(sector = 0): AssaultState {
    const s = quiet();
    s.sector = sector;
    spawnBoss(s);
    s.stage = 'boss';
    s.player.invulnerable = 1e9;
    const boss = s.enemies.find((e) => e.kind === 'boss')!;
    Object.assign(boss, { x: 0, y: 1.5, z: -78 });
    return s;
}
const bossOf = (s: AssaultState) => s.enemies.find((e) => e.kind === 'boss')!;
const nodesOf = (s: AssaultState) => s.enemies.filter((e) => e.kind === 'node');

describe('stage flow', () => {
    it('runs waves, warning, boss, cleared and on to the next sector', () => {
        const s = createAssault({ seed: 3, ability: 'lance', wingmen: 0 });
        s.player.invulnerable = 1e9;
        s.player.fireIn = 1e9;
        const events: AssaultEvent[] = [];
        const until = (stage: string) => {
            for (let i = 0; i < 120 * 60 && s.stage !== stage; i++) {
                s.hazardIn = s.ringIn = 1e9;
                // Clear the field so the next wave comes at once.
                if (s.stage === 'waves') s.enemies = [];
                stepAssault(s, hold(s, { at: AWAY }), ASSAULT_STEP);
                events.push(...s.events.splice(0));
            }
            expect(s.stage).toBe(stage);
        };
        until('warning');
        expect(ofKind(events, 'wave').map((w) => w.wave)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(ofKind(events, 'boss-warning')).toHaveLength(1);
        expect(nodesOf(s)).toHaveLength(NODE_COUNT);
        let warned = 0;
        while (s.stage === 'warning' && warned < 120 * 10) {
            tick(s, { at: AWAY });
            warned++;
        }
        expect(warned * ASSAULT_STEP).toBeCloseTo(WARNING_SECONDS, 1);
        expect(s.stage).toBe('boss');
        for (const node of nodesOf(s)) kill(s, node);
        tick(s);
        expect(s.boss!.exposed).toBe(true);
        kill(s, bossOf(s));
        expect(s.stage).toBe('cleared');
        expect(sectorComplete(s)).toBe(false);
        for (let i = 0; i < 120 * 20 && !sectorComplete(s); i++) tick(s);
        expect(s.stageAge).toBeGreaterThanOrEqual(CLEARED_SECONDS);

        const { score, upgrades } = s;
        s.player.hull = 40;
        enterNextSector(s);
        expect(s).toMatchObject({ sector: 1, stage: 'waves', wave: 0, boss: null, score });
        expect(s.upgrades).toBe(upgrades);
        expect(s.player.hull).toBe(40);
        expect([s.enemies, s.pickups, s.enemyShots, s.missiles].flat()).toEqual([]);
    });

    it('does not fire or take damage once cleared', () => {
        const s = quiet({ guns: true });
        s.stage = 'cleared';
        s.player.fireIn = 0;
        orb(s);
        const events = run(s, 0.3);
        expect(ofKind(events, 'shot')).toEqual([]);
        expect(ofKind(events, 'player-hit')).toEqual([]);
    });
});

describe('boss', () => {
    it('is invulnerable until its nodes are gone', () => {
        const s = fight();
        s.boss!.rest = 1e9;
        const boss = bossOf(s);
        const nodes = nodesOf(s);
        for (const node of nodes) {
            bullet(s, boss, 100);
            const events = tick(s);
            expect(ofKind(events, 'deflect').length).toBeGreaterThan(0);
            expect(boss.hp).toBe(boss.maxHp);
            expect(s.boss!.exposed).toBe(false);
            kill(s, node);
        }
        tick(s);
        expect(s.boss!.exposed).toBe(true);
        bullet(s, boss, 100);
        tick(s);
        expect(boss.maxHp - boss.hp).toBe(100);
    });

    it('enrages once, below its threshold', () => {
        const s = fight();
        s.boss!.rest = 1e9;
        s.enemies = [bossOf(s)];
        const boss = bossOf(s);
        tick(s);
        boss.hp = boss.maxHp * ENRAGE_AT + 1;
        expect(ofKind(tick(s), 'boss-enraged')).toEqual([]);
        boss.hp = boss.maxHp * ENRAGE_AT - 1;
        expect(ofKind(run(s, 0.1), 'boss-enraged')).toHaveLength(1);
        expect(s.boss!.enraged).toBe(true);
    });

    const patterns = SECTORS.flatMap((sector, i) =>
        sector.bossPatterns.map((pattern, j) => [sector.name, pattern, i, j] as const)
    );
    it.each(patterns)('%s: %s emits something', (_sector, pattern, sector, index) => {
        const s = fight(sector);
        s.boss!.pattern = index;
        s.boss!.rest = 0;
        let made = 0;
        for (let i = 0; i < 120 * 2; i++) {
            tick(s, { at: AWAY });
            const found =
                pattern === 'summon'
                    ? s.enemies.filter((e) => e.kind === 'seeker').length
                    : pattern === 'sweep' || pattern === 'crossfire'
                      ? s.beams.length
                      : s.enemyShots.length;
            made = Math.max(made, found);
        }
        expect(made).toBeGreaterThanOrEqual(pattern === 'sweep' ? 1 : 4);
    });

    it('cycles through its patterns with a rest between', () => {
        const s = fight();
        const seen = new Set<number>();
        for (let i = 0; i < 120 * 25; i++) {
            tick(s, { at: AWAY });
            seen.add(s.boss!.pattern);
        }
        expect(seen.size).toBeGreaterThan(sectorAt(0).bossPatterns.length);
    });

    it('takes its fire, beams and escort with it when it dies', () => {
        const s = fight();
        s.boss!.exposed = true;
        s.enemies = [bossOf(s)];
        const escort = still(s, 'seeker', 20, 0, -90);
        for (let i = 0; i < 10; i++) orb(s, { x: 10 + i, z: -40 });
        s.beams.push({
            id: 1,
            from: { x: 0, y: 0, z: -78 },
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            warn: 1,
            burn: 1,
            age: 0,
            r: 1,
            damage: 1,
            fromBoss: true,
        });
        const boss = bossOf(s);
        boss.hp = 1;
        s.boss!.rest = 1e9;
        const events = kill(s, boss);
        expect(ofKind(events, 'boss-dead')).toHaveLength(1);
        expect(ofKind(events, 'kill').map((k) => k.id)).toContain(escort.id);
        expect(s).toMatchObject({ stage: 'cleared', bossesDown: 1 });
        expect([s.enemies, s.enemyShots, s.beams].flat()).toEqual([]);
    });
});

describe('looping', () => {
    it('cycles the sectors and keeps getting harder', () => {
        expect(sectorAt(SECTORS.length)).toBe(SECTORS[0]);
        expect(sectorLabel(0)).toBe('Sector 1');
        expect(sectorLabel(SECTORS.length + 2)).toBe('Sector 8 · Loop 2');
        for (const key of ['hp', 'bossHp', 'shotSpeed', 'fireRate', 'damage'] as const) {
            expect(difficultyAt(SECTORS.length)[key]).toBeGreaterThan(difficultyAt(0)[key]);
        }
        expect(fight(SECTORS.length).enemies[0].hp).toBeGreaterThan(fight(0).enemies[0].hp);
    });

    it('enterNextSector walks past the last sector', () => {
        const s = quiet();
        for (let i = 0; i <= SECTORS.length; i++) enterNextSector(s);
        expect(s.sector).toBe(SECTORS.length + 1);
        expect(sectorAt(s.sector).theme).toBe(SECTORS[1].theme);
    });
});
