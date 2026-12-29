import * as THREE from 'three';

/** The hexagons of a subdivided icosahedron, each a plate of its own: `position` is a corner or
 *  the plate's middle, `aMiddle` its middle, `aPlate` a seed and how near its rim a corner is. */
function plateGeometry(detail: number): THREE.BufferGeometry {
    const source = new THREE.IcosahedronGeometry(1, detail);
    const at = source.getAttribute('position');
    const plates = new Map<string, { middle: THREE.Vector3; corners: THREE.Vector3[] }>();
    for (let i = 0; i < at.count; i += 3) {
        const points = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(at, i + k));
        const centre = points[0].clone().add(points[1]).add(points[2]).normalize();
        for (const p of points) {
            const key = [p.x, p.y, p.z].map((n) => Math.round(n * 1000)).join();
            const plate = plates.get(key) ?? { middle: p, corners: [] };
            plate.corners.push(centre);
            plates.set(key, plate);
        }
    }
    source.dispose();
    const position: number[] = [];
    const middles: number[] = [];
    const looks: number[] = [];
    const east = new THREE.Vector3();
    const north = new THREE.Vector3();
    let n = 0;
    for (const { middle, corners } of plates.values()) {
        const seed = (n++ * 0.618) % 1;
        east.set(0, 1, 0.01).cross(middle).normalize();
        north.crossVectors(middle, east);
        const ring = corners
            .map((c) => ({ c, a: Math.atan2(c.dot(north), c.dot(east)) }))
            .sort((a, b) => a.a - b.a)
            .map(({ c }) => c.clone().lerp(middle, 0.07));
        ring.forEach((c, i) => {
            const next = ring[(i + 1) % ring.length];
            for (const [p, rim] of [
                [middle, 0],
                [c, 1],
                [next, 1],
            ] as const) {
                position.push(p.x, p.y, p.z);
                middles.push(middle.x, middle.y, middle.z);
                looks.push(seed, rim);
            }
        });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('aMiddle', new THREE.Float32BufferAttribute(middles, 3));
    geometry.setAttribute('aPlate', new THREE.Float32BufferAttribute(looks, 2));
    return geometry;
}

const VERTEX = /* glsl */ `
attribute vec3 aMiddle;
attribute vec2 aPlate;
uniform float uApart;   // 0 whole, 1 scattered and gone
uniform float uKnit;    // 1 while the plates come together instead
uniform vec3 uFrom;     // the side it starts on
uniform float uReach;   // how far plates fly, in radii
uniform float uWind;    // how far the airstream carries them, in world units
centroid varying float vRim;
centroid varying vec3 vPlace;
flat varying vec2 vState;   // light, white-hot
vec3 turnAbout(vec3 v, vec3 axis, float a) {
    float c = cos(a), s = sin(a);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1. - c);
}
void main() {
    float seed = aPlate.x;
    float far = acos(clamp(dot(normalize(aMiddle), uFrom), -1., 1.)) / 3.1416;
    float wait = (far * .75 + fract(seed * 7.3) * .25) * .42;
    float since = (uApart - wait) / (1. - .42);
    float own = clamp(since, 0., 1.);
    float fly = uKnit > .5 ? own * own : 1. - (1. - own) * (1. - own);
    vec3 axis = normalize(vec3(fract(seed * 13.7), fract(seed * 31.1), fract(seed * 57.3)) - .5 + 1e-3);
    float size = 1. - smoothstep(.55, 1., own) * .85;
    vec3 p = aMiddle + turnAbout(position - aMiddle, axis, fly * (4. + 7. * fract(seed * 3.9))) * size;
    p += normalize(aMiddle + axis * .35) * fly * uReach * (.35 + fract(seed * 23.1));
    vec4 world = modelMatrix * vec4(p, 1.);
    world.z += fly * fly * uWind * (.4 + fract(seed * 11.9));
    vRim = aPlate.y;
    vPlace = world.xyz;
    float spark = own > 0. ? exp(-own * 9.) : 0.;
    // Knitting, a plate flares as it locks into place, then settles.
    vState = uKnit > .5
        ? vec2((1. - own) * (since < 0. ? .35 + .65 * exp(since * 9.) : 1.), exp(-abs(since) * 16.) * .8)
        : vec2((1. - own) * (1. - own), spark);
    vec4 view = viewMatrix * world;
    vState.x *= smoothstep(1., 6., -view.z);
    gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uPower;
centroid varying float vRim;
centroid varying vec3 vPlace;
flat varying vec2 vState;
void main() {
    vec3 n = cross(dFdx(vPlace), dFdy(vPlace));
    n /= max(length(n), 1e-9);
    vec3 v = normalize(cameraPosition - vPlace);
    float rim = clamp(vRim, 0., 1.);
    float edge = smoothstep(.78, .97, rim);
    // Glass: it flashes when a plate's face catches the light.
    float glance = pow(clamp(abs(dot(reflect(-v, n), normalize(vec3(.3, .8, .5)))), 0., 1.), 12.);
    float light = .1 + .22 * rim * rim + .85 * edge + 1.5 * glance;
    vec3 col = uColor * light * vState.x + mix(uColor, vec3(1.), .6) * vState.y * (.5 + edge) * vState.x * 1.6;
    gl_FragColor = vec4(max(col, 0.) * uPower, .1 * vState.x * uPower);
}`;

/** An energy shell in separate hexagons, that bursts apart or knits together. */
export class PlateShell {
    readonly mesh: THREE.Mesh;
    readonly color = new THREE.Color();
    private readonly material: THREE.ShaderMaterial;
    private readonly from = new THREE.Vector3(0, 0, 1);
    private age = 1;
    private seconds = 1;
    private knit = false;
    private power = 1;

    constructor(detail: number, order: number, reach: number, wind: number) {
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uApart: { value: 0 },
                uKnit: { value: 0 },
                uFrom: { value: this.from },
                uReach: { value: reach },
                uWind: { value: wind },
                uColor: { value: this.color },
                uPower: { value: 1 },
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
        });
        this.mesh = new THREE.Mesh(plateGeometry(detail), this.material);
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        this.mesh.renderOrder = order;
        this.mesh.visible = false;
    }

    /** Starts it: bursting from the side `from` points to, or knitting towards that side. */
    play(seconds: number, knit: boolean, power: number, x: number, y: number, z: number): void {
        this.age = 0;
        this.seconds = seconds;
        this.knit = knit;
        this.power = power;
        this.from.set(x, y, z);
        if (this.from.lengthSq() < 1e-6) this.from.z = 1;
        this.from.normalize();
    }

    get playing(): boolean {
        return this.age < this.seconds;
    }

    update(dt: number, matrix: THREE.Matrix4): void {
        this.age += dt;
        this.mesh.visible = this.playing;
        if (!this.mesh.visible) return;
        const t = this.age / this.seconds;
        const { uniforms } = this.material;
        uniforms.uApart.value = this.knit ? 1 - t : t;
        uniforms.uKnit.value = this.knit ? 1 : 0;
        uniforms.uPower.value = this.power;
        this.mesh.matrix.copy(matrix);
        this.mesh.matrixWorldNeedsUpdate = true;
    }

    clear(): void {
        this.age = this.seconds;
        this.mesh.visible = false;
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.material.dispose();
    }
}
