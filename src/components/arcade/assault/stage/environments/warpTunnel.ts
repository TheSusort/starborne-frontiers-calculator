import * as THREE from 'three';
import { CAMERA_BACK } from '../../../../../utils/arcade/assault/constants';
import type { Frame, StageContext } from '../contracts';
import { bakeTile } from './bakeTile';

export interface WarpTunnel {
    group: THREE.Group;
    /**
     * `intensity` runs from 0 (nothing is drawn) to 1, where the wall is opaque and hides
     * everything outside a small box around the ship and the camera (see `NEAR_DEPTH_GLSL`),
     * however near the scenery comes. While it rises the wall knits itself together out of
     * filaments; while it falls the far mouth tears open and the hole rushes past the camera,
     * so the scenery beyond should be in place before it starts to fall.
     */
    update(frame: Frame, intensity: number): void;
    setColor(color: number): void;
    dispose(): void;
}

const RADIUS = 21;
const NEAR_Z = 40;
const FAR_Z = -760;
/** Share of the rays' contrast that is evened out, and the share when flashes are held down. */
const EVEN = 0.4;
const EVEN_STEADY = 0.8;
/** How far over the ship it follows the camera hangs. */
const CAMERA_LIFT = 2.3;
/** The far mouth as the tangent of its angle. */
const HOLE = RADIUS / (40 - FAR_Z);
/** `renderOrder`s: over the scenery's transparent parts, under the ships' trails and plumes. */
const WALL_ORDER = 2;
const STREAK_ORDER = 2.1;
const SEAL_ORDER = 2.2;

/**
 * The tunnel is drawn far away but tested against the depth of a box that just holds the ship
 * and the camera. So the ship stays in front while a deck right under it does not. The box's
 * floor lies between the ship's belly and the hangar's floor.
 */
const NEAR_DEPTH_GLSL = /* glsl */ `
uniform vec3 uShip;
varying vec3 vRay;
varying float vViewZ;
varying vec2 vProjection;
float nearDepth() {
    vec3 lo = min(uShip - vec3(8., 1.5, 3.6), cameraPosition - 1.);
    vec3 hi = max(uShip + vec3(8., 8., 8.), cameraPosition + 1.);
    vec3 ray = vRay + vec3(1e-5);
    vec3 exit = (mix(lo, hi, step(0., ray)) - cameraPosition) / ray;
    float z = vViewZ * min(1., min(exit.x, min(exit.y, exit.z)));
    return clamp((vProjection.x * z + vProjection.y) / -z * .5 + .5, 0., 1.);
}`;

const PLACE_GLSL = /* glsl */ `
varying vec3 vRay;
varying float vViewZ;
varying vec2 vProjection;
void place(vec3 w) {
    vec4 view = viewMatrix * vec4(w, 1.);
    vRay = w - cameraPosition;
    vViewZ = view.z;
    vProjection = vec2(projectionMatrix[2][2], projectionMatrix[3][2]);
    gl_Position = projectionMatrix * view;
}`;

const TILE_GLSL = /* glsl */ `
vec4 tile(vec2 uv) {
    vec2 a = uv * 6.2831853;
    vec2 across = vec2(cos(a.x), sin(a.x));
    vec2 along = vec2(cos(a.y), sin(a.y));
    float w = fbm3(vec3(across * 1.8 + along * .8, along.y * .7 + 3.)) - .45;
    float filament = fbm(vec3(across * 7. + w * 3. + along * .5, along.x * .4 + 7.));
    float plasma = ridged(vec3(across * 1.5 + w * 1.6 + along * .75, along.y * .7 + 11.));
    float cloud = fbm(vec3(across * 2.1 - w + along * 1.3, along.x * 1.1 + 19.));
    return vec4(smoothstep(.28, .76, filament), smoothstep(.30, .95, plasma),
        smoothstep(.26, .76, cloud), 1.);
}`;

const BEND_GLSL = /* glsl */ `
uniform float uTime, uBend;
/** How far the tunnel's axis strays at a depth; it is straight around the ship. */
vec2 bendAt(float z) {
    float d = max(-z - 20., 0.);
    return vec2(sin(d * .0068 - uTime * .9), cos(d * .0053 - uTime * .7)) * d * d * .00006 * uBend;
}`;

const WALL_VERTEX = /* glsl */ `
${BEND_GLSL}
${PLACE_GLSL}
varying vec2 vUv;
varying float vZ;
void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.);
    vZ = position.z;
    w.xy += bendAt(position.z);
    place(w.xyz);
}`;

/** How wide a spot on the wall stands off the axis as seen from the camera (the tangent of its
 *  angle), which is also how `uHole`, the opening the ship leaves through, is measured. */
const OPEN_GLSL = /* glsl */ `
/** The camera's depth within the tunnel, as \`vZ\` is the wall's. */
uniform float uEye;
uniform float uHole;
varying float vZ;
float openAt() { return ${RADIUS.toFixed(1)} / max(uEye - vZ, 1.); }`;

/** Leaves the wall's depth behind, so that nothing drawn later shows beyond it. */
const SEAL_FRAGMENT = /* glsl */ `
${NEAR_DEPTH_GLSL}
${OPEN_GLSL}
void main() {
    if (openAt() < uHole * 1.4) discard;
    gl_FragDepth = nearDepth();
    gl_FragColor = vec4(0.);
}`;

const WALL_FRAGMENT = /* glsl */ `
${NEAR_DEPTH_GLSL}
uniform sampler2D uTile;
uniform vec3 uDeep, uColor, uSecond;
uniform float uFlow, uTime, uAmount, uTwist, uBeat, uEven;
${OPEN_GLSL}
varying vec2 vUv;

/** A shell inside the wall, seen along the same ray: nearer, so it slides by faster. */
vec4 shell(float share, float repeat, float turn, float len, float rate) {
    float z = uEye + (vZ - uEye) * share;
    float swirl = vUv.x * repeat + (z * .0011 * turn + uTime * .021 * turn) * uTwist;
    return texture2D(uTile, vec2(swirl, (z - uFlow * rate) / len));
}

void main() {
    float open = openAt();
    vec4 a = shell(1., 2., 2.2, 620., 1.);
    vec4 b = shell(.74, 1., 3.4, 430., 1.);
    // Rays race past far quicker than the eye may be flashed at: 'uEven' takes that much of each
    // one's light and spreads it over the wall between them.
    float plasma = a.g * (.35 + .65 * b.b);
    plasma = mix(plasma * plasma, .15, uEven);
    float veins = a.r * b.r;
    veins = mix(veins * veins, .10, uEven);
    vec3 col = uDeep * (.18 + 1.1 * a.b * a.b);
    col += mix(uDeep, mix(uColor, uSecond, a.b), .6) * plasma * .9;
    col += mix(uColor, uSecond, b.b) * veins * 2.4;
    #ifdef RICH
    vec4 c = shell(.52, 3., 1.6, 540., 1.);
    float bright = c.r * b.g;
    col += mix(uColor, vec3(1.), .30) * mix(bright * bright * bright, .04, uEven) * 1.6;
    #else
    float bright = a.r * b.g;
    col += mix(uColor, vec3(1.), .30) * mix(bright * bright * bright, .04, uEven) * .8;
    #endif
    // Shock rings run ahead of the ship at a pace the eye can follow.
    float wave = (fract((vZ - uFlow * .55) / 260.) - .5) * 15.;
    col *= 1. + (1.5 * exp(-wave * wave) + .35 * uBeat) * uTwist * (1. - uEven);
    // Brightest where it all runs together, and dim by the camera so the ship stands out.
    float mouth = exp(-max(open - .04, 0.) * 18.);
    col *= mix(.22, 1.35, exp(-open * 1.6));
    col += uColor * exp(-open * 4.5) * .30;
    col = mix(col, mix(uColor, vec3(1.1), .35 + .65 * mouth) * 2.0, pow(mouth, 1.4));
    float knit = 1. - (.55 * a.r + .45 * b.b);
    float near = smoothstep(.0, 1.6, open);
    float alpha = smoothstep(0., 1., uAmount * 2.6 - knit * .9 - near * .7);
    if (uHole > 0.) {
        // The way out: a ragged hole with a burning lip, drawn out into rays as it flies by.
        float lip = open * (.62 + .55 * a.r + .35 * b.b) / uHole;
        alpha = smoothstep(.72, 1.12, lip);
        float hot = (lip - .98) * 3.8;
        float wide = clamp(uHole * 1.4, 0., 1.);
        col = mix(col, min(col, uColor * 1.2), wide);
        col += mix(uColor, vec3(1.), mix(.6, .12, wide)) * exp(-hot * hot) * 3. * (1. - uEven) / (1. + uHole);
        // Behind the lip the wall is already torn to threads.
        alpha *= 1. - smoothstep(.5, 3., uHole) * (1. - a.r);
    }
    gl_FragDepth = nearDepth();
    gl_FragColor = vec4(max(col, 0.), clamp(alpha, 0., 1.));
}`;

const STAR_VERTEX = /* glsl */ `
${BEND_GLSL}
${PLACE_GLSL}
uniform float uFlow, uStretch;
attribute vec4 aSeed;
varying vec2 vAt;
varying float vGlow;
varying float vTint;
void main() {
    const float RANGE = 520.;
    float z = mod(aSeed.x * RANGE + uFlow * (.8 + .5 * aSeed.w), RANGE) - RANGE + 30.;
    float a = aSeed.y * 6.2831853 + aSeed.w;
    float r = mix(4.5, ${(RADIUS - 2).toFixed(1)}, sqrt(aSeed.z));
    float at = z - position.y * uStretch * (.35 + aSeed.w);
    vec3 w = (modelMatrix * vec4(cos(a) * r, sin(a) * r, at, 1.)).xyz;
    w.xy += bendAt(at);
    float d = max(cameraPosition.z - w.z, .5);
    vec3 side = normalize(cross(vec3(0., 0., 1.), cameraPosition - w));
    w += side * position.x * (.012 + d * .0011) * (.5 + aSeed.w);
    vAt = vec2(position.x, position.y);
    vTint = fract(aSeed.w * 7.3);
    vGlow = smoothstep(-RANGE + 30., -RANGE + 220., z) * smoothstep(1., 14., d);
    place(w);
}`;

const STAR_FRAGMENT = /* glsl */ `
${NEAR_DEPTH_GLSL}
uniform vec3 uColor, uSecond;
uniform float uGlow;
varying vec2 vAt;
varying float vGlow;
varying float vTint;
void main() {
    // The head leads, towards the camera, and the tail thins out behind it.
    // Multisampling extrapolates past the quad's edge on slivers, hence the clamps.
    float a = max(1. - vAt.x * vAt.x, 0.) * (1. - smoothstep(-.9, 1., vAt.y))
        * smoothstep(-1., -.94, vAt.y);
    vec3 col = mix(mix(uColor, uSecond, vTint), vec3(1.), .20 + .35 * a);
    gl_FragDepth = nearDepth();
    gl_FragColor = vec4(max(col * a * vGlow * uGlow, 0.), 1.);
}`;

/** The jump between sectors, drawn around the ship at the origin over whatever scenery is up. */
export function createWarpTunnel(ctx: StageContext): WarpTunnel {
    const { quality } = ctx;
    const low = quality === 'low';
    const group = new THREE.Group();
    group.visible = false;
    const tile = bakeTile(ctx, low ? 256 : 512, low ? 512 : 1024, TILE_GLSL);

    const uniforms = {
        uShip: { value: new THREE.Vector3() },
        uTile: { value: tile.texture },
        uDeep: { value: new THREE.Color() },
        uColor: { value: new THREE.Color() },
        uSecond: { value: new THREE.Color() },
        uTime: { value: 0 },
        uFlow: { value: 0 },
        uAmount: { value: 0 },
        uStretch: { value: 1 },
        uGlow: { value: 0 },
        uBeat: { value: 0 },
        uBend: { value: 1 },
        uTwist: { value: 1 },
        uEven: { value: EVEN },
        uHole: { value: 0 },
        uEye: { value: CAMERA_BACK },
    };

    const length = NEAR_Z - FAR_Z;
    const tube = new THREE.CylinderGeometry(RADIUS, RADIUS, length, low ? 32 : 56, 48, true);
    tube.rotateX(Math.PI / 2);
    tube.translate(0, 0, (NEAR_Z + FAR_Z) / 2);
    // The last ring of the wall draws together to a point, which closes the far end.
    const at = tube.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) if (at.getZ(i) < FAR_Z + 1) at.setXY(i, 0, 0);
    const wallMaterial = new THREE.ShaderMaterial({
        uniforms,
        defines: low ? {} : { RICH: 1 },
        vertexShader: WALL_VERTEX,
        fragmentShader: WALL_FRAGMENT,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
    });
    const wall = new THREE.Mesh(tube, wallMaterial);

    const count = { low: 160, medium: 420, high: 800 }[quality];
    const stars = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(2, 2, 1, low ? 4 : 8);
    stars.index = quad.index;
    stars.setAttribute('position', quad.getAttribute('position'));
    stars.instanceCount = count;
    const seeds = Float32Array.from({ length: count * 4 }, (_, i) => {
        const v = Math.sin((i + 1) * 78.233) * 43758.5453;
        return v - Math.floor(v);
    });
    stars.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    const starMaterial = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: STAR_VERTEX,
        fragmentShader: STAR_FRAGMENT,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
    });
    const streaks = new THREE.Mesh(stars, starMaterial);

    const seal = new THREE.Mesh(
        tube,
        new THREE.ShaderMaterial({
            uniforms,
            vertexShader: WALL_VERTEX,
            fragmentShader: SEAL_FRAGMENT,
            side: THREE.BackSide,
            transparent: true,
            colorWrite: false,
            toneMapped: false,
        })
    );

    const orders = [
        [wall, WALL_ORDER],
        [streaks, STREAK_ORDER],
        [seal, SEAL_ORDER],
    ] as const;
    for (const [mesh, order] of orders) {
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        group.add(mesh);
    }

    const hsl = { h: 0, s: 0, l: 0 };
    const setColor = (color: number) => {
        const c = uniforms.uColor.value.set(color);
        c.getHSL(hsl);
        const s = Math.min(1, hsl.s * 1.1);
        c.setHSL(hsl.h, s, 0.56);
        uniforms.uSecond.value.setHSL((hsl.h + 0.13) % 1, s, 0.6);
        uniforms.uDeep.value.setHSL((hsl.h + 0.96) % 1, s, 0.13);
    };
    setColor(ctx.accent);

    let last = 0;
    let leaving = false;
    return {
        group,
        setColor,
        update(frame, intensity) {
            const k = THREE.MathUtils.clamp(intensity, 0, 1);
            if (k !== last) leaving = k < last;
            last = k;
            group.visible = k > 0.002;
            if (!group.visible) return;
            const calm = ctx.reducedMotion || frame.reducedMotion;
            const { position } = frame.camera;
            const pace = calm ? 0.3 : 1;
            // A camera ahead of its place behind the arena follows a ship on its way out of the
            // hangar. The tunnel comes along, so nothing jumps when both are put back.
            const along = Math.min(0, position.z - CAMERA_BACK);
            group.position.set(position.x * 0.7, position.y * 0.7, along);
            uniforms.uEye.value = position.z - along;
            uniforms.uShip.value.set(
                along < 0 ? position.x : frame.playerX,
                along < 0 ? position.y - CAMERA_LIFT : frame.playerY,
                along
            );
            uniforms.uTime.value = frame.time * pace;
            uniforms.uFlow.value += frame.dt * (120 + 520 * k) * pace;
            uniforms.uBend.value = calm ? 0.35 : 1;
            uniforms.uTwist.value = calm ? 0 : 1;
            uniforms.uEven.value = calm || ctx.reduceFlashes ? EVEN_STEADY : EVEN;
            uniforms.uAmount.value = leaving ? 1 : THREE.MathUtils.smoothstep(k, 0.3, 0.97);
            // From the size of the far end until it has gone by on all sides.
            uniforms.uHole.value = leaving ? HOLE * Math.exp((1 - k) * 5.6) : 0;
            seal.visible = uniforms.uAmount.value === 1;
            uniforms.uStretch.value = 1 + 70 * k * k;
            uniforms.uGlow.value =
                THREE.MathUtils.smoothstep(k, 0, 0.35) *
                (1.3 - 0.85 * k) *
                (1 - uniforms.uEven.value * 0.7);
            uniforms.uBeat.value = calm ? 0 : frame.beat;
        },
        dispose() {
            for (const mesh of [wall, streaks, seal]) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
            quad.dispose();
            tile.dispose();
        },
    };
}
