import { describe, expect, it } from 'vitest';
import { BOSS_ENTRANCE, ENRAGE_AT, hardpoint, NODE_COUNT } from '../boss';
import {
    ASSAULT_STEP,
    BLAST_SECONDS,
    BOSS_Z,
    CAMERA_BACK,
    CLEARED_SECONDS,
    WARNING_SECONDS,
} from '../constants';
import { difficultyAt, SECTORS, sectorAt, sectorLabel } from '../sectors';
import { createAssault, enterNextSector, sectorComplete, stepAssault } from '../sim';
import { addBeam } from '../spawn';
import type { AssaultEvent, AssaultState, BossMove } from '../types';
import {
    AWAY,
    bareFight,
    bossOf,
    bullet,
    fight,
    hold,
    kill,
    nodesOf,
    ofKind,
    orb,
    quiet,
    run,
    still,
    tick,
} from './helpers';

/** A hushed run whose boss has just been announced. */
function announced(sector = 0): AssaultState {
    const s = quiet();
    s.sector = sector;
    s.player.invulnerable = 1e9;
    s.wave = sectorAt(sector).waves;
    s.waveIn = 0;
    stepAssault(s, hold(s, { at: AWAY }), ASSAULT_STEP);
    expect(s.stage).toBe('warning');
    return s;
}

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
        const { waves } = sectorAt(0);
        expect(ofKind(events, 'wave').map((w) => w.wave)).toEqual(
            Array.from({ length: waves }, (_, i) => i + 1)
        );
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

describe('the boss arrives', () => {
    it('passes over the camera, comes about and holds close on the right, then takes station', () => {
        const s = announced();
        const { over, far, title, leave } = BOSS_ENTRANCE;
        const at = (seconds: number) => {
            while (s.stage === 'warning' && s.stageAge < seconds) tick(s, { at: AWAY });
            const { x, y, z } = bossOf(s);
            return { x, y, z, yaw: s.boss!.yaw };
        };
        const start = at(0.02);
        expect(start.z).toBeGreaterThan(CAMERA_BACK + 50);
        expect(start.yaw).toBeCloseTo(Math.PI);
        // Its keel clears the highest the camera flies.
        expect(at(over).y).toBeGreaterThan(9 + 22);
        expect(at(far).z).toBeCloseTo(-130, 0);
        for (const seconds of [title, (title + leave) / 2, leave]) {
            const held = at(seconds);
            expect(held.x).toBeGreaterThan(20);
            expect(held.z).toBeGreaterThan(-75);
            expect(Math.abs(held.yaw)).toBeLessThan(0.5);
        }
        const station = at(WARNING_SECONDS);
        expect(station.z).toBeCloseTo(BOSS_Z, 0);
        expect(station.x).toBeCloseTo(0, 0);
    });

    it('moves without a jump, from its entrance into the fight', () => {
        const s = announced();
        let worst = 0;
        let last = { ...bossOf(s) };
        for (let i = 0; i < 120 * 9; i++) {
            tick(s, { at: AWAY });
            const now = bossOf(s);
            worst = Math.max(worst, Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z));
            last = { ...now };
        }
        // The pass over the ship is by far the fastest of it.
        expect(worst).toBeLessThan(3.5);
    });

    it('fires nothing, and nothing fires, until the fight starts', () => {
        const s = announced(4);
        still(s, 'heavy', 0, 0, -60).fire = 'fan';
        s.enemies.at(-1)!.fireIn = 0;
        while (s.stage === 'warning') {
            s.hazardIn = 0;
            expect([s.enemyShots, s.beams].flat()).toEqual([]);
            stepAssault(s, hold(s, { at: AWAY }), ASSAULT_STEP);
        }
    });
});

describe('the boss’s nodes', () => {
    it('sit on its hull however it turns, and move with it', () => {
        const s = fight(3, { loud: true });
        const local = SECTORS[3].hardpoints.map(({ at }) => Math.hypot(at.x, at.y, at.z));
        for (let i = 0; i < 120 * 8; i++) {
            tick(s, { at: AWAY });
            const boss = bossOf(s);
            for (const node of nodesOf(s)) {
                expect(hardpoint(s, boss, node.mount)).toMatchObject({ x: node.x, y: node.y });
                const away = Math.hypot(node.x - boss.x, node.y - boss.y, node.z - boss.z);
                expect(away).toBeCloseTo(local[node.mount]);
            }
        }
        expect(Math.abs(s.boss!.yaw)).toBeGreaterThan(0.02);
    });

    it('own four different patterns in every sector, none of them the core’s', () => {
        for (const sector of SECTORS) {
            const owned = sector.hardpoints.map((h) => h.pattern);
            expect(new Set(owned).size, sector.name).toBe(NODE_COUNT);
            expect(sector.core.filter((move) => owned.some((o) => o === move))).toEqual([]);
        }
        expect(new Set(SECTORS.map((sector) => sector.core[0])).size).toBe(SECTORS.length);
        expect(nodesOf(fight(1)).map((n) => n.pattern)).toEqual(
            SECTORS[1].hardpoints.map((h) => h.pattern)
        );
    });

    const hardpoints = SECTORS.flatMap((sector, i) =>
        sector.hardpoints.map((_, mount) => [sector.cast.boss.name, i, mount] as const)
    );
    it.each(hardpoints)('%s (sector index %i): the guns reach node %i', (_boss, sector, mount) => {
        for (const dt of [1 / 240, 1 / 60]) {
            const s = fight(sector);
            const node = nodesOf(s)[mount];
            s.player.fireIn = 0;
            const events: AssaultEvent[] = [];
            for (let t = 0; t < 1.5; t += dt) events.push(...tick(s, { at: node }, dt));
            const landed = (node.maxHp - node.hp) / 10;
            expect(ofKind(events, 'shot').length).toBeGreaterThan(10);
            // What is still on its way when the time is up has not landed.
            expect(landed).toBeGreaterThan(ofKind(events, 'shot').length * 0.55);
        }
    });

    it('take their pattern, shots and beams with them', () => {
        const s = fight(0, { loud: true });
        const [node, other] = nodesOf(s);
        Object.assign(s.boss!.voices[0], { move: node.pattern, source: node.id, age: 1, rest: 0 });
        orb(s, { x: 20, z: -40, from: node.id });
        orb(s, { x: 20, z: -40, from: other.id });
        const from = { x: 0, y: 0, z: -80 };
        const line = { from, x: 20, y: 0, vx: 0, vy: 0, warn: 1, burn: 1, r: 1, damage: 1 };
        addBeam(s, { ...line, fromBoss: true, owner: node.id });
        addBeam(s, { ...line, fromBoss: true, owner: other.id });
        const events = kill(s, node);
        expect(ofKind(events, 'boss-part')).toEqual([
            { kind: 'boss-part', pattern: node.pattern, left: 3 },
        ]);
        expect(ofKind(events, 'beam-over')).toHaveLength(1);
        expect(s.beams.map((b) => b.owner)).toEqual([other.id]);
        expect(s.enemyShots.filter((b) => b.from === node.id)).toEqual([]);
        tick(s, { at: AWAY });
        expect(s.boss!.voices[0].move).toBeNull();
        const played = new Set<BossMove | null>();
        for (let i = 0; i < 120 * 30; i++) {
            tick(s, { at: AWAY });
            played.add(s.boss!.voices[0].move);
        }
        expect(played.size).toBeGreaterThan(3);
        expect(played).not.toContain(node.pattern);
    });
});

describe('boss', () => {
    it('is invulnerable until its nodes are gone', () => {
        const s = fight();
        const boss = bossOf(s);
        for (const node of nodesOf(s)) {
            bullet(s, boss, 100);
            const events = tick(s);
            expect(ofKind(events, 'deflect').length).toBeGreaterThan(0);
            expect(boss.hp).toBe(boss.maxHp);
            expect(s.boss!.exposed).toBe(false);
            kill(s, node);
        }
        expect(ofKind(tick(s), 'boss-exposed')).toHaveLength(1);
        expect(s.boss!.exposed).toBe(true);
        bullet(s, boss, 100);
        tick(s);
        expect(boss.maxHp - boss.hp).toBe(100);
    });

    it('enrages once, below its threshold, and closes in', () => {
        const s = bareFight();
        const boss = bossOf(s);
        boss.hp = boss.maxHp * ENRAGE_AT + 1;
        expect(ofKind(tick(s), 'boss-enraged')).toEqual([]);
        boss.hp = boss.maxHp * ENRAGE_AT - 1;
        expect(ofKind(run(s, 4), 'boss-enraged')).toHaveLength(1);
        expect(s.boss!.enraged).toBe(true);
        expect(boss.z).toBeGreaterThan(BOSS_Z + 5);
    });

    /** How much a move puts in the air, played on its own by a node or by the bare core. */
    const played = (sector: number, move: BossMove, core: boolean) => {
        const s = core ? bareFight(sector) : fight(sector);
        const source = core ? bossOf(s) : nodesOf(s).find((node) => node.pattern === move)!;
        Object.assign(s.boss!.voices[0], { move, source: source.id, age: 0, emitted: 0 });
        const before = s.nextId;
        const from = new Set<number>();
        run(s, 0.05, { at: AWAY });
        for (let i = 0; i < 120 * 3; i++) {
            tick(s, { at: AWAY });
            for (const shot of s.enemyShots) from.add(shot.from);
            for (const beam of s.beams) from.add(beam.owner);
        }
        return { made: s.nextId - before, from: [...from], source };
    };

    const moves = SECTORS.flatMap((sector, i) => [
        ...sector.hardpoints.map((h) => [sector.name, h.pattern as BossMove, i, false] as const),
        ...sector.core.map((move) => [sector.name, move, i, true] as const),
    ]);
    it.each(moves)('%s: %s fires from its own source', (_sector, move, sector, core) => {
        const { made, from, source } = played(sector, move, core);
        expect(made).toBeGreaterThanOrEqual(4);
        if (move !== 'summon') expect(from).toEqual([source.id]);
    });

    it('winds up before every move, with nothing in the air', () => {
        const s = fight(0, { loud: true });
        let waited = 0;
        while (s.boss!.voices[0].move === null) tick(s, { at: AWAY });
        while (s.boss!.voices[0].age < 0) {
            expect([s.enemyShots, s.beams].flat()).toEqual([]);
            tick(s, { at: AWAY });
            waited++;
        }
        expect(waited * ASSAULT_STEP).toBeGreaterThan(0.4);
    });

    it('plays a light pattern over its others from the second loop, never over a signature', () => {
        expect(fight(4).boss!.voices).toHaveLength(1);
        const s = bareFight(SECTORS.length + 2, { loud: true });
        const pairs = new Set<string>();
        for (let i = 0; i < 120 * 60; i++) {
            tick(s, { at: AWAY });
            const [first, second] = s.boss!.voices;
            if (second.age <= 0 || !second.move) continue;
            expect(['volley', 'summon']).toContain(second.move);
            if (second.age < 0.02) pairs.add(String(first.move));
        }
        expect(pairs.size).toBeGreaterThan(0);
        expect(pairs).not.toContain(sectorAt(2).core[0]);
    });
});

describe('the boss falls', () => {
    /** One step before the finishing blow. */
    const beaten = () => {
        const s = bareFight();
        s.player.invulnerable = 0;
        bossOf(s).hp = 1;
        return s;
    };

    it('takes its fire, beams and escort with it', () => {
        const s = beaten();
        const escort = still(s, 'seeker', 20, 0, -90);
        for (let i = 0; i < 10; i++) orb(s, { x: 10 + i, z: -40 });
        const boss = bossOf(s);
        const line = { x: 20, y: 0, vx: 0, vy: 0, warn: 1, burn: 1, r: 1, damage: 1 };
        addBeam(s, { ...line, from: { ...boss }, fromBoss: true, owner: boss.id });
        const events = kill(s, boss);
        expect(ofKind(events, 'boss-dead')).toHaveLength(1);
        expect(ofKind(events, 'kill').map((k) => k.id)).toContain(escort.id);
        expect(s).toMatchObject({ stage: 'cleared', bossesDown: 1 });
        expect([s.enemies, s.enemyShots, s.beams].flat()).toEqual([]);
    });

    it('freezes, burns, blows apart where it died, and lets time back in gently', () => {
        const s = beaten();
        const boss = bossOf(s);
        kill(s, boss);
        const { blastAt } = s;
        expect(blastAt).toEqual({ x: boss.x, y: boss.y, z: boss.z });
        const frozen = s.time;
        run(s, 0.1);
        expect(s.time - frozen).toBeLessThan(0.01);
        expect(ofKind(run(s, BLAST_SECONDS - 0.15), 'boss-blast')).toEqual([]);
        expect(ofKind(run(s, 0.1), 'boss-blast')).toEqual([{ kind: 'boss-blast', ...blastAt }]);
        expect(s.blastIn).toBeNull();
        const pace = () => {
            const { time } = s;
            tick(s);
            return (s.time - time) / ASSAULT_STEP;
        };
        expect(pace()).toBeCloseTo(0.25);
        run(s, 0.65);
        const paces = Array.from({ length: 30 }, pace);
        expect(paces.every((v, i) => i === 0 || v >= paces[i - 1])).toBe(true);
        expect(paces.at(-1)).toBeGreaterThan(0.8);
    });

    it('blows apart when the game says, whatever slows its time', () => {
        const s = beaten();
        kill(s, bossOf(s));
        s.blastIn = 1.4;
        const early = run(s, 1.3);
        expect(ofKind(early, 'boss-blast')).toEqual([]);
        expect(ofKind(run(s, 0.15), 'boss-blast')).toHaveLength(1);
        expect(sectorComplete(s)).toBe(false);
    });
});

describe('looping', () => {
    it('cycles the sectors and keeps getting harder, without end', () => {
        expect(sectorAt(SECTORS.length)).toBe(SECTORS[0]);
        expect(sectorLabel(0)).toBe('Sector 1');
        expect(sectorLabel(SECTORS.length + 2)).toBe('Sector 8 · Loop 2');
        for (const key of ['hp', 'bossHp', 'damage'] as const) {
            for (let k = 0; k < 40; k++) {
                expect(difficultyAt(k + 1)[key]).toBeGreaterThan(difficultyAt(k)[key]);
            }
        }
        for (const key of ['shotSpeed', 'fireRate', 'extra'] as const) {
            expect(difficultyAt(SECTORS.length)[key]).toBeGreaterThan(difficultyAt(0)[key]);
        }
        expect(bossOf(fight(SECTORS.length)).hp).toBeGreaterThan(bossOf(fight(0)).hp);
    });

    it('enterNextSector walks past the last sector', () => {
        const s = quiet();
        for (let i = 0; i <= SECTORS.length; i++) enterNextSector(s);
        expect(s.sector).toBe(SECTORS.length + 1);
        expect(sectorAt(s.sector).theme).toBe(SECTORS[1].theme);
    });
});
