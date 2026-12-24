import * as THREE from 'three';
import type { QualityTier } from '../contracts';
import { fxMesh, PREMULTIPLIED, type FxUniforms } from './instancing';

const RIPPLES = 8;

/**
 * A unit sphere cut into near-regular hexagons: every triangle of a subdivided icosahedron
 * carries its corners' weights and ids, and a cell is what lies nearest one corner.
 */
export function hexSphere(detail: number): THREE.BufferGeometry {
    const geometry = new THREE.IcosahedronGeometry(1, detail);
    const position = geometry.getAttribute('position');
    const count = position.count;
    const weights = new Float32Array(count * 3);
    const cells = new Float32Array(count * 3);
    const id = (i: number) => {
        const n = Math.sin(
            Math.round(position.getX(i) * 500) * 12.9898 +
                Math.round(position.getY(i) * 500) * 78.233 +
                Math.round(position.getZ(i) * 500) * 37.719
        );
        return Math.abs(n * 43758.5453) % 1;
    };
    for (let i = 0; i < count; i += 3) {
        const ids = [id(i), id(i + 1), id(i + 2)];
        for (let k = 0; k < 3; k++) {
            weights[(i + k) * 3 + k] = 1;
            cells.set(ids, (i + k) * 3);
        }
    }
    geometry.setAttribute('aWeight', new THREE.BufferAttribute(weights, 3));
    geometry.setAttribute('aCells', new THREE.BufferAttribute(cells, 3));
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('normal');
    return geometry;
}

const HEX_VERTEX = /* glsl */ `
attribute vec3 aWeight;
attribute vec3 aCells;
centroid varying vec3 vDir;
centroid varying vec3 vNormalW;
centroid varying vec3 vWorld;
centroid varying vec3 vWeight;
flat varying vec3 vCells;
void main() {
    vDir = position;
    vWeight = aWeight; vCells = aCells;
    vec4 world = modelMatrix * vec4(position, 1.);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * (position / vec3(dot(modelMatrix[0], modelMatrix[0]), dot(modelMatrix[1], modelMatrix[1]), dot(modelMatrix[2], modelMatrix[2]))));
    gl_Position = projectionMatrix * viewMatrix * world;
}`;

const HEX_FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
uniform float uTime;
uniform float uCalm;
uniform vec3 uColor;
uniform float uOpen;      // 0 shut, 1 fully deployed
uniform float uPower;
uniform vec4 uRipples[${RIPPLES}];  // direction, age (negative when unused)
centroid varying vec3 vDir;
centroid varying vec3 vNormalW;
centroid varying vec3 vWorld;
centroid varying vec3 vWeight;
flat varying vec3 vCells;
void main() {
    float top = max(vWeight.x, max(vWeight.y, vWeight.z));
    float low = min(vWeight.x, min(vWeight.y, vWeight.z));
    float border = 2. * top + low - 1.;
    float id = top == vWeight.x ? vCells.x : top == vWeight.y ? vCells.y : vCells.z;
    float aa = fwidth(border);
    // Cells far away or seen edge-on blend into an even sheen.
    float fine = smoothstep(.55, .18, aa);
    float line = smoothstep(.055 + aa, .02, border) * fine;
    float inner = smoothstep(.34, .05, border) * fine;
    vec3 dir = normalize(vDir);
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(cameraPosition - vWorld);
    float face = dot(n, v);
    float back = step(face, 0.);
    float rim = pow(max(0., 1. - abs(face)), 3.);
    // It assembles cell by cell, from the bow to the stern.
    float order = (dir.z * .5 + .5) * .75 + id * .25;
    float shown = smoothstep(order - .02, order + .1, uOpen * 1.12);
    float spark = smoothstep(.14, .0, abs(order + .02 - uOpen * 1.12)) * step(uOpen, .995);
    float pulse = mix(pow(.5 + .5 * sin(uTime * 2.4 + id * 40.), 6.), .25, uCalm);
    float flow = texture(uNoise, dir * .45 + vec3(0., uTime * .05, uTime * .12)).r;
    float energy = .035 + rim * .95 + line * (.2 + rim * .8 + pulse * .18) + inner * .07;
    energy += smoothstep(.5, .75, flow) * (.1 + rim * .35);
    float white = rim * rim * .35;
    for (int i = 0; i < ${RIPPLES}; i++) {
        vec4 r = uRipples[i];
        if (r.w < 0.) continue;
        float a = acos(clamp(dot(dir, r.xyz), -1., 1.));
        float die = exp(-r.w * 3.4);
        float off = (a - r.w * 3.4) * 6.5;
        float wave = exp(-off * off) * die;
        float hit = smoothstep(.42, .05, a) * exp(-r.w * 7.);
        energy += wave * (.2 + line * 2.2 + inner * .8) + hit * (.8 + line * 2.);
        white += (wave * line * .6 + hit * .6) * 1.1;
    }
    energy = energy * shown + spark * (1.2 + line * 2.);
    // Glass where it faces the eye, so the ship inside reads clearly; bright at its outline.
    float see = mix(.4 + .6 * smoothstep(.75, .25, abs(face)), .35, back);
    energy *= see;
    vec3 col = uColor * energy * 1.3 + vec3(1.) * white * shown * see;
    float near = smoothstep(1., 4., distance(cameraPosition, vWorld));
    gl_FragColor = vec4(max(col, 0.) * uPower * near, clamp(energy * .16, 0., .3) * uPower * near);
}`;

/** The hexagon-tiled energy shell: the Bastion's dome, and the shield that hugs the hull. */
export class HexShell {
    readonly mesh: THREE.Mesh;
    readonly color = new THREE.Color(0x66ccff);
    open = 1;
    power = 0;
    private readonly material: THREE.ShaderMaterial;
    private readonly ripples = Array.from(
        { length: RIPPLES },
        () => new THREE.Vector4(0, 0, 1, -1)
    );
    private next = 0;

    constructor(geometry: THREE.BufferGeometry, uniforms: FxUniforms) {
        this.material = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms: {
                ...uniforms,
                uColor: { value: this.color },
                uOpen: { value: 1 },
                uPower: { value: 0 },
                uRipples: { value: this.ripples },
            },
            vertexShader: HEX_VERTEX,
            fragmentShader: HEX_FRAGMENT,
        });
        this.mesh = fxMesh(geometry, this.material, 14);
        this.mesh.visible = false;
    }

    ripple(x: number, y: number, z: number): void {
        const l = Math.hypot(x, y, z) || 1;
        this.ripples[this.next].set(x / l, y / l, z / l, 0);
        this.next = (this.next + 1) % RIPPLES;
    }

    update(dt: number, x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
        for (const r of this.ripples) if (r.w >= 0) r.w = r.w > 1.6 ? -1 : r.w + dt;
        this.mesh.visible = this.power > 0.004;
        if (!this.mesh.visible) return;
        this.material.uniforms.uOpen.value = this.open;
        this.material.uniforms.uPower.value = this.power;
        this.mesh.matrix.makeScale(sx, sy, sz).setPosition(x, y, z);
        this.mesh.matrixWorldNeedsUpdate = true;
    }

    clear(): void {
        this.power = 0;
        for (const r of this.ripples) r.w = -1;
    }

    dispose(): void {
        this.material.dispose();
    }
}

const FIELD_VERTEX = /* glsl */ `
centroid varying vec3 vDir;
centroid varying vec3 vWorld;
void main() {
    vDir = position;
    vec4 world = modelMatrix * vec4(position, 1.);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FIELD_FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
uniform float uTime;
uniform float uFront;   // 1 while the wave is passing, 0 once the field stands
uniform float uPower;
centroid varying vec3 vDir;
centroid varying vec3 vWorld;
float dial(float polar, float at, float width, float aa) {
    return smoothstep(width + aa, width, abs(polar - at));
}
void main() {
    vec3 d = normalize(vDir);
    vec3 v = normalize(cameraPosition - vWorld);
    float rim = pow(max(0., 1. - abs(dot(d, v))), 2.5);
    // A clockwork of rings about the line of flight, each turning at its own slow pace.
    float polar = acos(clamp(-d.z, -1., 1.));
    float a = atan(d.y, d.x);
    float aa = fwidth(polar);
    float turns = a / 6.2832;
    float marks = 0.;
    float t = uTime * .35;
    marks += dial(polar, .3, .0015, aa);
    marks += dial(polar, .34, .012, aa) * step(.8, fract(turns * 60. + t * .5));
    marks += dial(polar, .52, .002, aa) * step(.3, fract(turns * 3. - t * .22));
    marks += dial(polar, .57, .02, aa) * step(.88, fract(turns * 48. - t * .4));
    marks += dial(polar, .8, .003, aa) * step(.18, fract(turns * 5. + t * .16));
    marks += dial(polar, .86, .03, aa) * step(.92, fract(turns * 72. + t * .3));
    marks += dial(polar, 1.15, .004, aa) * step(.4, fract(turns * 2. - t * .1));
    float veil = texture(uNoise, d * .7 + vec3(uTime * .012, 0., 0.)).r;
    veil = smoothstep(.5, .85, veil);
    vec3 ice = vec3(.32, .72, 1.);
    float standing = veil * .06 + marks * .17;
    float front = rim * 1.3 + veil * .3 + marks * 1.4 + .03;
    vec3 col = ice * mix(standing, front, uFront) + vec3(.8, .95, 1.) * rim * rim * uFront;
    gl_FragColor = vec4(max(col, 0.) * uPower, .08 * uFront * uPower);
}`;

const MOTE_VERTEX = /* glsl */ `
attribute vec4 iSeed;
uniform float uTime;
uniform float uPx;
uniform float uReach;
uniform vec3 uCentre;
centroid varying vec2 vUv;
flat varying float vLit;
void main() {
    vec3 at = (iSeed.xyz - vec3(.5, .5, 0.)) * vec3(74., 44., -100.) + vec3(0., 2., 4.);
    at += sin(uTime * .3 + iSeed.w * vec3(40., 70., 90.)) * .22;
    float gap = uReach - distance(at, uCentre);
    vec4 view = viewMatrix * vec4(at, 1.);
    float eye = -view.z;
    if (gap < 0. || eye < 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    float size = max(.07 + .2 * pow(iSeed.w, 5.), eye * uPx * 1.3);
    // Struck into place as the wave passes, then it hangs there.
    float struck = exp(-gap * .09);
    vec2 corner = vec2(position.x, (position.y + 1.) / 1.5 - 1.);
    view.xy += corner * size * vec2(.62, 1.) * (1. + struck * 1.5);
    vUv = corner;
    vLit = (.22 + .7 * pow(.5 + .5 * sin(uTime * 1.4 + iSeed.w * 90.), 8.) + struck * 2.)
        * smoothstep(1.5, 5., eye);
    gl_Position = projectionMatrix * view;
}`;

const MOTE_FRAGMENT = /* glsl */ `
uniform float uPower;
centroid varying vec2 vUv;
flat varying float vLit;
void main() {
    float d = abs(vUv.x) + abs(vUv.y);
    if (d > 1.) discard;
    float facet = vUv.x * .6 + vUv.y > 0. ? 1. : .45;
    float k = smoothstep(1., .82, d) * facet + pow(1. - d, 3.) * 1.5;
    gl_FragColor = vec4(max(vec3(.5, .84, 1.) * k * vLit * uPower, 0.), 0.);
}`;

/** The Stasis field: a wave of stopped time that sweeps outward, then stands round the fight
 *  as a faint clockwork with shards of light hanging in it. */
export class StasisField {
    readonly group = new THREE.Group();
    private readonly shell: THREE.Mesh;
    private readonly motes: THREE.Mesh;
    private readonly shellMaterial: THREE.ShaderMaterial;
    private readonly moteMaterial: THREE.ShaderMaterial;
    private readonly centre = new THREE.Vector3();
    /** Seconds since it opened, and how much of it is left. */
    private age = 0;
    private power = 0;

    constructor(quality: QualityTier, uniforms: FxUniforms, strip: THREE.InstancedBufferGeometry) {
        const count = { low: 120, medium: 260, high: 460 }[quality];
        const seeds = new Float32Array(count * 4);
        for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
        strip.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seeds, 4));
        strip.instanceCount = count;
        this.shellMaterial = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms: { ...uniforms, uFront: { value: 0 }, uPower: { value: 0 } },
            vertexShader: FIELD_VERTEX,
            fragmentShader: FIELD_FRAGMENT,
        });
        this.moteMaterial = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms: {
                ...uniforms,
                uPower: this.shellMaterial.uniforms.uPower,
                uReach: { value: 0 },
                uCentre: { value: this.centre },
            },
            vertexShader: MOTE_VERTEX,
            fragmentShader: MOTE_FRAGMENT,
        });
        this.shell = fxMesh(new THREE.SphereGeometry(1, 48, 32), this.shellMaterial, 9);
        this.motes = fxMesh(strip, this.moteMaterial, 14);
        this.group.add(this.shell, this.motes);
        this.group.visible = false;
    }

    update(active: boolean, dt: number, x: number, y: number): void {
        if (active && this.power <= 0) {
            this.age = 0;
            this.centre.set(x, y, 0);
        }
        this.age += dt;
        this.power = active ? Math.min(1, this.power + dt * 8) : Math.max(0, this.power - dt * 2.2);
        this.group.visible = this.power > 0;
        if (!this.group.visible) return;
        const t = Math.min(1, this.age / 0.9);
        const radius = 2 + 128 * t * t * (1.6 - 0.6 * t);
        this.shellMaterial.uniforms.uFront.value = 1 - Math.min(1, Math.max(0, t - 0.45) / 0.55);
        this.shellMaterial.uniforms.uPower.value = this.power;
        this.moteMaterial.uniforms.uReach.value = radius;
        this.shell.matrix.makeScale(radius, radius, radius).setPosition(this.centre);
        this.shell.matrixWorldNeedsUpdate = true;
    }

    clear(): void {
        this.power = 0;
        this.group.visible = false;
    }

    dispose(): void {
        this.shell.geometry.dispose();
        this.motes.geometry.dispose();
        this.shellMaterial.dispose();
        this.moteMaterial.dispose();
    }
}

const SWIRL_STEPS = 56;
const SWIRL_VERTEX = /* glsl */ `
uniform vec4 uRoll;     // progress 0..1, direction, radius, 1 in its sharpest instant
centroid varying vec2 vUv;
centroid varying float vDepth;
void main() {
    // position: along 0..1, across -1..1, which ribbon
    float along = position.x;
    float which = position.z;
    float a = which * 2.0944 + uRoll.y * (uRoll.x * 9.5 - along * 3.4);
    float r = uRoll.z * (.82 + .1 * sin(which * 4. + along * 5.)) * smoothstep(-.1, .25, uRoll.x + .1);
    float width = 1.35 * sin(min(1., along * 1.06) * 3.1416) + .04;
    vec3 at = vec3(cos(a) * r, -sin(a) * r * .86, mix(-2.4, 2.8, along) + position.y * width);
    vUv = vec2(along, position.y);
    vec4 view = modelViewMatrix * vec4(at, 1.);
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
}`;
const SWIRL_FRAGMENT = /* glsl */ `
uniform sampler3D uNoise;
uniform vec3 uColor;
uniform vec4 uRoll;
centroid varying vec2 vUv;
centroid varying float vDepth;
void main() {
    float n = texture(uNoise, vec3(vUv.x * .9 - uRoll.x * 1.5, vUv.y * .16, .3)).g;
    float y = min(1., abs(vUv.y));
    float body = pow(1. - y, 1.4) * (.35 + n * 1.2);
    float line = smoothstep(.16, 0., abs(vUv.y + .15 - (n - .5) * .5));
    float along = smoothstep(0., .1, vUv.x) * pow(max(0., 1. - vUv.x), 1.3);
    float life = smoothstep(0., .08, uRoll.x) * smoothstep(1., .72, uRoll.x) * smoothstep(3., 6., vDepth);
    vec3 col = uColor * body * 1.1 + mix(uColor, vec3(1.), .5 + .3 * uRoll.w) * line * (1.4 + .9 * uRoll.w);
    gl_FragColor = vec4(max(col, 0.) * along * life, body * .12 * along * life);
}`;

/** The barrel roll's swirl: ribbons of deflecting energy wound round the ship. */
export class RollSwirl {
    readonly mesh: THREE.Mesh;
    readonly color = new THREE.Color(0x66ccff);
    private readonly geometry = new THREE.BufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    private readonly roll = new THREE.Vector4(0, 1, 3, 0);

    constructor(uniforms: FxUniforms) {
        const position: number[] = [];
        const index: number[] = [];
        for (let ribbon = 0; ribbon < 3; ribbon++) {
            for (let i = 0; i <= SWIRL_STEPS; i++) {
                const u = i / SWIRL_STEPS;
                position.push(u, -1, ribbon, u, 1, ribbon);
                if (i === SWIRL_STEPS) continue;
                const k = (ribbon * (SWIRL_STEPS + 1) + i) * 2;
                index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
            }
        }
        this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        this.geometry.setIndex(index);
        this.material = new THREE.ShaderMaterial({
            ...PREMULTIPLIED,
            uniforms: { ...uniforms, uColor: { value: this.color }, uRoll: { value: this.roll } },
            vertexShader: SWIRL_VERTEX,
            fragmentShader: SWIRL_FRAGMENT,
        });
        this.mesh = fxMesh(this.geometry, this.material, 14);
        this.mesh.visible = false;
    }

    /** `progress` 0..1 is how much of the roll's protection has passed; outside that there is
     *  none, and no swirl. `sharp` 1 marks the instant in which a deflected shot counters. */
    update(
        progress: number,
        dir: number,
        radius: number,
        x: number,
        y: number,
        sharp: number
    ): void {
        this.mesh.visible = progress >= 0 && progress < 1;
        if (!this.mesh.visible) return;
        this.roll.set(progress, dir, radius, sharp);
        this.mesh.matrix.makeTranslation(x, y, 0);
        this.mesh.matrixWorldNeedsUpdate = true;
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}
