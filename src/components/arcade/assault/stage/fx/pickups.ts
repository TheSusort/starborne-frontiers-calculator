import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AssaultPickup, PickupKind } from '../../../../../utils/arcade/assault/types';
import type { FxUniforms } from './instancing';
import { SPRITE, type Sprites } from './sprites';

const CAPACITY: Record<PickupKind, number> = { shard: 160, repair: 12, charge: 12 };
export const PICKUP_COLORS: Record<PickupKind, THREE.Color> = {
    shard: new THREE.Color(0x9fe8ff),
    repair: new THREE.Color(0x35ff7a),
    charge: new THREE.Color(0x6a5cff),
};

const VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
    vLocal = position;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uKind;    // 0 crystal, 1 solid with a lit core
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    vec3 v = normalize(cameraPosition - vWorld);
    vec3 r = reflect(-v, n);
    // Facets mirror a simple studio: a bright strip overhead, colour below.
    float strip = smoothstep(.72, .9, r.y) * .6 + .5 * smoothstep(.85, .97, r.x);
    float rim = pow(max(0., 1. - abs(dot(n, v))), 2.);
    float inside = .35 + .65 * pow(abs(dot(r, normalize(vec3(.4, .3, .86)))), 3.);
    vec3 col = uColor * (inside * mix(1.1, .8, uKind) + rim * 1.6) + vec3(1.) * strip * 2.2;
    gl_FragColor = vec4(col, 1.);
}`;

function shapeOf(kind: PickupKind): THREE.BufferGeometry {
    if (kind === 'shard') return new THREE.OctahedronGeometry(1).scale(0.3, 0.62, 0.3);
    if (kind === 'charge') {
        const parts = [
            new THREE.CylinderGeometry(0.34, 0.34, 0.75, 6),
            new THREE.CylinderGeometry(0.12, 0.42, 0.22, 6).translate(0, 0.56, 0),
            new THREE.CylinderGeometry(0.42, 0.12, 0.22, 6).translate(0, -0.56, 0),
        ];
        const merged = mergeGeometries(parts);
        for (const part of parts) part.dispose();
        return merged;
    }
    const parts = [new THREE.BoxGeometry(1.3, 0.42, 0.34), new THREE.BoxGeometry(0.42, 1.3, 0.34)];
    const merged = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    return merged;
}

/** Shards, repairs and charge cells: spinning solids that glint. */
export class Pickups {
    readonly group = new THREE.Group();
    private readonly meshes: Record<PickupKind, THREE.InstancedMesh>;
    private readonly all: readonly THREE.InstancedMesh[];
    private readonly turn = new THREE.Quaternion();
    private readonly euler = new THREE.Euler();
    private readonly at = new THREE.Vector3();
    private readonly scale = new THREE.Vector3();
    private readonly matrix = new THREE.Matrix4();

    constructor(uniforms: FxUniforms) {
        const make = (kind: PickupKind) => {
            const material = new THREE.ShaderMaterial({
                uniforms: {
                    ...uniforms,
                    uColor: { value: PICKUP_COLORS[kind] },
                    uKind: { value: kind === 'shard' ? 0 : 1 },
                },
                vertexShader: VERTEX,
                fragmentShader: FRAGMENT,
                toneMapped: false,
            });
            const mesh = new THREE.InstancedMesh(shapeOf(kind), material, CAPACITY[kind]);
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = false;
            mesh.count = 0;
            this.group.add(mesh);
            return mesh;
        };
        this.meshes = { shard: make('shard'), repair: make('repair'), charge: make('charge') };
        this.all = Object.values(this.meshes);
    }

    update(pickups: readonly AssaultPickup[], time: number, sprites: Sprites): void {
        const { shard, repair, charge } = this.meshes;
        shard.count = repair.count = charge.count = 0;
        for (const p of pickups) {
            const mesh = this.meshes[p.kind];
            const color = PICKUP_COLORS[p.kind];
            const swing = Math.sin(time * 2.4 + p.id) * 0.75;
            const spin = p.kind === 'repair' ? swing : time * 3.2 + p.id * 1.7;
            // One drifting past the ship shrinks away before it can fill the camera.
            const grow = Math.min(1, p.age * 6, Math.max(0, (8 - p.z) / 6));
            const size = grow * (p.kind === 'shard' ? 0.85 : 1);
            const glint = Math.max(0, Math.sin(time * 5 + p.id * 2.3)) ** 6;
            sprites.add(
                SPRITE.glow,
                p.x,
                p.y,
                p.z,
                (p.kind === 'shard' ? 1 : 1.9) * grow,
                color,
                0.34,
                0.2
            );
            sprites.add(
                SPRITE.glint,
                p.x,
                p.y,
                p.z,
                (p.kind === 'shard' ? 0.8 : 1.6) * (0.35 + glint) * grow,
                color,
                0.3 + glint * 1.6
            );
            if (mesh.count >= CAPACITY[p.kind]) continue;
            this.euler.set(p.kind === 'shard' ? spin * 0.7 : 0.35, spin, p.id);
            if (p.kind !== 'shard') this.euler.z = 0.2;
            this.turn.setFromEuler(this.euler);
            this.matrix.compose(
                this.at.set(p.x, p.y, p.z),
                this.turn,
                this.scale.set(size, size, size)
            );
            mesh.setMatrixAt(mesh.count++, this.matrix);
        }
        for (const mesh of this.all) {
            mesh.visible = mesh.count > 0;
            if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
        }
    }

    clear(): void {
        for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    }

    dispose(): void {
        for (const mesh of Object.values(this.meshes)) {
            mesh.geometry.dispose();
            (mesh.material as THREE.Material).dispose();
            mesh.dispose();
        }
    }
}
