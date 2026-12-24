import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
    createAssault,
    enterNextSector,
    stepAssault,
} from '../../../../../utils/arcade/assault/sim';
import type { AssaultState } from '../../../../../utils/arcade/assault/types';
import { CameraRig, flyPast, jitter, type RunView } from '../cameraRig';

const run = () => createAssault({ seed: 1, ability: 'lance', wingmen: 2 });
const view = (state: AssaultState, over: Partial<RunView> = {}): RunView => ({
    state,
    realDt: 1 / 60,
    depth: 0,
    building: 0,
    calm: false,
    offset: { x: 0, y: 0, z: 0 },
    size: 2.4,
    showcase: 0,
    sinceBlast: -1,
    ...over,
});

/** How far the camera turned and moved between two frames, in radians and units. */
function stepsOf(rig: CameraRig, frames: number, at: (i: number) => RunView) {
    const from = new THREE.Vector3();
    const turned = new THREE.Quaternion();
    let turn = 0;
    let move = 0;
    let lost = 0;
    for (let i = 0; i < frames; i++) {
        const v = at(i);
        from.copy(rig.camera.position);
        turned.copy(rig.camera.quaternion);
        rig.inRun(v);
        if (i > 0) {
            turn = Math.max(turn, turned.angleTo(rig.camera.quaternion));
            move = Math.max(move, from.distanceTo(rig.camera.position));
        }
        const { x, y } = v.state.player;
        const seen = rig.project({ x, y, z: 0 });
        if (!seen || Math.abs(seen.x) > 0.95 || Math.abs(seen.y) > 0.95) lost++;
    }
    return { turn, move, lost };
}

describe.each([16 / 9, 9 / 19.5])('the camera at %d', (aspect) => {
    const settled = (state: AssaultState) => {
        const rig = new CameraRig();
        rig.setAspect(aspect);
        for (let i = 0; i < 120; i++) rig.inRun(view(state));
        return rig;
    };

    it('never loses the ship as it flies past after the blast, nor jumps', () => {
        const state = run();
        state.stage = 'cleared';
        state.player.x = 9;
        state.player.y = 4;
        const { turn, lost, move } = stepsOf(settled(state), 220, (i) =>
            view(state, { sinceBlast: i / 60 })
        );
        expect(lost).toBe(0);
        expect(turn).toBeLessThan(0.16);
        expect(move).toBeLessThan(1.1);
    });

    it('goes from the fly-past to the showcase and back into a jump without a cut', () => {
        const state = run();
        state.stage = 'cleared';
        const rig = settled(state);
        for (let i = 0; i < 220; i++) rig.inRun(view(state, { sinceBlast: i / 60 }));
        const into = stepsOf(rig, 67, (i) => view(state, { sinceBlast: 3.7, showcase: i / 66 }));
        expect(into.lost).toBe(0);
        expect(into.turn).toBeLessThan(0.1);
        const seen = rig.project({ x: 0, y: -1, z: 0 });
        // The panel has the left half, or the lower one.
        if (aspect > 1) expect(seen?.x).toBeGreaterThan(0.3);
        else expect(seen?.y).toBeGreaterThan(0.3);
        const out = stepsOf(rig, 80, (i) =>
            view(state, { sinceBlast: 3.7, showcase: 1 - i / 80, building: i / 79 })
        );
        expect(out.lost).toBe(0);
        expect(out.turn).toBeLessThan(0.12);
    });

    it('shows the ship and the boss together while its name is up', () => {
        const state = run();
        while (state.sector < 2) enterNextSector(state);
        state.fork = null;
        state.wave = 99;
        state.waveIn = 0;
        const rig = settled(state);
        const input = { nx: 0, ny: 0, eye: { x: 0, y: 2, z: 11 }, aim: { x: 0, y: 0, z: -70 } };
        for (let i = 0; i < 60 * 8 && state.stage !== 'boss'; i++) {
            stepAssault(state, { ...input, paint: false, roll: 0, ability: false }, 1 / 60);
            rig.inRun(view(state));
            const boss = state.enemies.find((e) => e.kind === 'boss');
            if (state.stage !== 'warning' || !boss) continue;
            const { x, y } = state.player;
            expect(rig.project({ x, y, z: 0 })).not.toBeNull();
            if (state.stageAge < 3.2 || state.stageAge > 4.2) continue;
            const at = rig.project(boss);
            expect(at).not.toBeNull();
            if (aspect > 1) expect(at?.x).toBeGreaterThan(0.25);
        }
        expect(state.stage).toBe('boss');
    });

    it('aims past its own shake', () => {
        const state = run();
        const rig = settled(state);
        const still = rig.aim(0.4, 0.2);
        rig.shake(1);
        rig.inRun(view(state));
        const aim = rig.aim(0.4, 0.2);
        expect(aim.aim.x).toBeCloseTo(still.aim.x, 1);
        expect(aim.aim.y).toBeCloseTo(still.aim.y, 1);
    });
});

it('a calm camera neither shakes nor flies past', () => {
    const state = run();
    state.stage = 'cleared';
    const rig = new CameraRig();
    for (let i = 0; i < 120; i++) rig.inRun(view(state, { calm: true }));
    rig.shake(1);
    const { turn, move } = stepsOf(rig, 200, (i) =>
        view(state, { calm: true, sinceBlast: i / 60 })
    );
    expect(turn).toBeLessThan(0.001);
    expect(move).toBeLessThan(0.001);
});

it('jitter is smooth and stays within its bounds', () => {
    let last = jitter(0, 3);
    for (let t = 0; t < 40; t += 0.05) {
        const n = jitter(t, 3);
        expect(Math.abs(n)).toBeLessThanOrEqual(1);
        expect(Math.abs(n - last)).toBeLessThan(0.2);
        last = n;
    }
});

it('the fly-past sweeps one way round the ship', () => {
    let last = -Infinity;
    for (let t = 0; t < 5; t += 0.02) {
        const { around, away, fov } = flyPast(t);
        expect(around).toBeGreaterThanOrEqual(last - 1e-9);
        expect(away).toBeGreaterThan(3);
        expect(fov).toBeGreaterThan(30);
        last = around;
    }
});
