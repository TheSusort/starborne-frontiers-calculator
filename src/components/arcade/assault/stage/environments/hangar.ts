import * as THREE from 'three';
import { CAMERA_BACK } from '../../../../../utils/arcade/assault/constants';
import type { Environment, EnvironmentFactory, Frame, StageContext } from '../contracts';
import { NOISE_GLSL } from '../glsl';
import { bakeSky } from '../skyBake';
import { bakeTile } from './bakeTile';

export interface HangarCamera {
    position: readonly [number, number, number];
    target: readonly [number, number, number];
    fov: number;
}

/** A 16:9 screen: the ship at the origin stands in the middle of the right two thirds. */
export const HANGAR_CAMERA: HangarCamera = {
    position: [-2.8, 0.8, 9.6],
    target: [-1.987, 0.12, 0],
    fov: 38,
};

/** Portrait: the ship stands in the upper half. */
export const HANGAR_CAMERA_PORTRAIT: HangarCamera = {
    position: [-1.2, 2.1, 15.5],
    target: [0, -2.7, 0],
    fov: 48,
};

/** Where the ship stands across a landscape screen, -1..1, by the screen's shape: the panel on
 *  the left takes a third of a desktop screen and near half of a phone lying down. */
const SHIP_ACROSS = { desktop: 0.33, phone: 0.47 } as const;

/** The pose for a screen of this shape, with the ship in the middle of what the panel leaves. */
export function hangarCamera(aspect: number): HangarCamera {
    if (aspect < 1) return HANGAR_CAMERA_PORTRAIT;
    const { position, target, fov } = HANGAR_CAMERA;
    const { desktop, phone } = SHIP_ACROSS;
    const across = THREE.MathUtils.mapLinear(
        THREE.MathUtils.smoothstep(aspect, 1.8, 2.1),
        0,
        1,
        desktop,
        phone
    );
    // The view turns left of the ship by the angle that puts it that far to the right.
    const [x, , z] = position;
    const turn = Math.atan2(-x, z) - Math.atan(across * Math.tan((fov * Math.PI) / 360) * aspect);
    return { position, target: [x + Math.tan(turn) * z, target[1], 0], fov };
}

/** The floor's surface. What hangs above it shows in it by being drawn again mirrored below. */
const FLOOR_Y = -1.6;
/** The hall's middle, which is right of the pad so that the bay opens behind the ship. */
const HALL_X = 6;
const HALL_HALF = 29;
const CEILING_Y = 15;
const RIB_STEP = 12;
const DOOR_Z = -64;
const DOOR_HALF = 24;
const DOOR_TOP = 11.5;
const PAD_RADIUS = 4;

const n1 = (v: number) => v.toFixed(3);

/** Share of the launch at which the ship goes through the force field in the bay door. */
export const HANGAR_LAUNCH_CROSSING = 0.72;
/** How far out the ship is when the launch is over, and how far behind it the camera ends. */
const LAUNCH_POWER = 2.5;
const LAUNCH_REACH = -DOOR_Z / HANGAR_LAUNCH_CROSSING ** LAUNCH_POWER;
const LAUNCH_GAP = CAMERA_BACK;

export interface HangarLaunchPose {
    ship: THREE.Vector3;
    /** 0..1 of the way from how the ship stood on its pad to facing the door, down -z. */
    turn: number;
    /** Radians, nose up and right wing down. */
    pitch: number;
    roll: number;
    camera: { position: THREE.Vector3; target: THREE.Vector3; fov: number };
}

const pose: HangarLaunchPose = {
    ship: new THREE.Vector3(),
    turn: 0,
    pitch: 0,
    roll: 0,
    camera: { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 0 },
};

/** The ship's way from its pad through the door and out. */
function flyOut(t: number, out: THREE.Vector3): THREE.Vector3 {
    const { smoothstep } = THREE.MathUtils;
    return out.set(
        2.6 * smoothstep(t, 0.15, 0.8),
        0.9 * smoothstep(t, 0, 0.3) + 2.2 * smoothstep(t, 0.3, 0.9),
        -LAUNCH_REACH * Math.max(0, t) ** LAUNCH_POWER
    );
}

/**
 * The flight out of the hangar: where the ship and the camera are at `t`, 0..1, of a launch. It
 * starts from the ship at the origin and `hangarCamera(aspect)`, goes through the field at
 * `HANGAR_LAUNCH_CROSSING`, and ends in open space with the camera right behind the ship, where
 * a jump can take over; about a second and a half suits it. The same object is reused.
 */
export function hangarLaunchPose(t: number, aspect: number): HangarLaunchPose {
    const { smootherstep, smoothstep, lerp } = THREE.MathUtils;
    const from = hangarCamera(aspect);
    const { ship, camera } = pose;
    flyOut(t, ship);
    pose.turn = smootherstep(t, 0, 0.34);
    pose.pitch = 0.16 * Math.sin(Math.min(1, t / 0.6) * Math.PI);
    pose.roll = -0.34 * Math.sin(smoothstep(t, 0.12, 0.8) * Math.PI);
    // Left behind by the thrust, then catching up outside.
    const gap = lerp(
        lerp(from.position[2], 18, smoothstep(t, 0, 0.55)),
        LAUNCH_GAP,
        smoothstep(t, 0.6, 1)
    );
    const follow = smootherstep(t, 0, 0.5);
    camera.position.set(
        lerp(from.position[0], ship.x * 0.85, follow),
        lerp(from.position[1], ship.y + 2.3, follow),
        ship.z + gap
    );
    camera.target.set(
        lerp(from.target[0], ship.x, follow),
        lerp(from.target[1], ship.y + 0.4, follow),
        lerp(from.target[2], ship.z - 30, follow)
    );
    camera.fov = lerp(from.fov, aspect < 1 ? 80 : 70, smoothstep(t, 0.05, 0.85));
    return pose;
}

const launches = new WeakMap<Environment, (t: number) => void>();

/**
 * Runs the hangar's side of a launch: lamps chase towards the door, thrust lights the hall, and
 * the field bursts open where the ship on `hangarLaunchPose` goes through it. `t` as there; 0
 * puts the hall back at rest. Call it before `update`. Other environments ignore it.
 */
export function hangarLaunch(env: Environment, t: number): void {
    launches.get(env)?.(t);
}

/** Only hulls see this sky, as the light they reflect: the hall closes in front of it. */
const SKY_GLSL = /* glsl */ `
uniform vec3 uAccent;
float bar(float x, float half_, float soft) { return 1. - smoothstep(half_, half_ + soft, abs(x)); }
vec3 sky(vec3 d) {
    vec3 col = vec3(.010, .013, .020) * (1. + d.y);
    // The bay's cold daylight ahead, the ring lamp above, and the long strips down the walls.
    vec2 bay = d.xy / max(-d.z, .001);
    col += vec3(.32, .58, 1.0) * 1.5 * step(d.z, 0.) * bar(bay.x - .10, .36, .08) * bar(bay.y - .06, .13, .05);
    float up = acos(clamp(d.y, -1., 1.));
    col += vec3(1.0, .96, .90) * 9. * bar(up - .36, .055, .03);
    col += vec3(.9, .95, 1.) * 1.1 * (1. - smoothstep(.0, .3, up));
    float az = atan(d.x, -d.z);
    float strips = bar(fract(az / .5236) - .5, .035, .03) * step(.55, abs(az));
    col += vec3(.62, .82, 1.0) * 5. * strips * bar(d.y - .30, .22, .06);
    col += vec3(1.0, .52, .18) * 4. * bar(az - 2.25, .20, .1) * bar(d.y - .05, .07, .05);
    col += uAccent * 2.2 * bar(az + 2.0, .30, .2) * bar(d.y + .02, .10, .08);
    // The lit pad below.
    float down = acos(clamp(-d.y, -1., 1.));
    col += mix(vec3(.5, .55, .62), uAccent, .5) * .30 * (1. - smoothstep(.2, 1.15, down));
    col += uAccent * 1.6 * bar(down - 1.18, .012, .02);
    return col;
}`;

const SMUDGE_GLSL = /* glsl */ `
vec4 tile(vec2 uv) {
    vec2 a = uv * 6.2831853;
    vec4 t = vec4(cos(a.x), sin(a.x), cos(a.y), sin(a.y));
    float broad = fbm(vec3(t.xy * 1.3 + t.zw * .9, t.z * .8 + 2.));
    float wisp = fbm(vec3(t.xy * 1.9 - t.wz * 1.7, t.w * 1.6 + 9.));
    float fine = fbm(vec3(t.xy * 7.1 + t.zw * 6.3, t.z * 6. + t.y * 5.));
    float scratch = fbm3(vec3(t.xy * 24., t.z * 1.2 + 5.));
    return vec4(smoothstep(.25, .75, broad), smoothstep(.25, .78, wisp), smoothstep(.25, .75, fine),
        smoothstep(.5, .8, scratch));
}`;

/** A launch under way: `uRun` 0..1 how much of the hall is caught up in it, `uChase` the turns
 *  its running lights have made, and `uThrust` the engines' place (xyz) and power. */
const LAUNCH_GLSL = /* glsl */ `
uniform float uRun, uChase;
uniform vec4 uThrust;
/** Bands of light running down the hall to the door. */
float chaseAt(float z) { return pow(.5 + .5 * cos((z / 30. + uChase) * 6.2831853), 5.); }`;

/** Folds the mirrored half of the set back above the floor, so both halves are lit alike. */
const UNFOLD_GLSL = /* glsl */ `
vec3 unfold(vec3 p) { return vec3(p.x, p.y < ${n1(FLOOR_Y)} ? ${n1(2 * FLOOR_Y)} - p.y : p.y, p.z); }`;

const HULL_VERTEX = /* glsl */ `
attribute vec4 aGlow;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vGlow;
void main() {
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
    vWorld = w.xyz;
    vNormal = normalize(mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz),
        dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));
    vGlow = aGlow;
    gl_Position = projectionMatrix * viewMatrix * w;
}`;

const HULL_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
${UNFOLD_GLSL}
${LAUNCH_GLSL}
uniform vec3 uDoor, uStrip, uAccent;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vGlow;
const vec3 DOOR_MIN = vec3(${n1(HALL_X - DOOR_HALF)}, ${n1(FLOOR_Y)}, ${n1(DOOR_Z)});
const vec3 DOOR_MAX = vec3(${n1(HALL_X + DOOR_HALF)}, ${n1(DOOR_TOP)}, ${n1(DOOR_Z)});

float groove(vec2 uv, vec2 cell, float width) {
    vec2 g = abs(fract(uv / cell) - .5) * cell;
    vec2 aa = fwidth(uv) * .8 + .001;
    vec2 l = smoothstep(cell * .5 - width - aa, cell * .5 - width + aa, g);
    // Fades out before it is finer than the screen can show.
    l *= 1. - smoothstep(.12, .45, aa / cell);
    return max(l.x, l.y);
}

void main() {
    vec3 p = unfold(vWorld);
    vec3 eye = cameraPosition;
    if (vWorld.y < ${n1(FLOOR_Y)}) eye.y = ${n1(2 * FLOOR_Y)} - eye.y;
    vec3 v = eye - p;
    float dist = length(v);
    v /= dist;
    vec3 n = normalize(vNormal);
    vec3 col;
    if (vGlow.a > .5) {
        col = vGlow.rgb * (.35 + .65 * max(dot(n, v), 0.));
        // Its lamps sink and flare up one after the other on the way to the door. Those the camera
        // flies past are held down, or they would strobe across the whole view.
        col *= mix(1., (.25 + 2.4 * chaseAt(p.z)) * smoothstep(3., 30., dist), min(uRun * 1.6, 1.));
    } else {
        vec3 an = abs(n);
        vec2 uv = an.x > .6 ? p.zy : an.y > .6 ? p.xz : p.xy;
        vec2 plate = floor(uv / vec2(3.1, 1.9));
        float seed = hash21(plate + an.xy * 17.);
        float line = groove(uv, vec2(3.1, 1.9), .025);
        float small = groove(uv + seed * 3., vec2(.78, .95), .010) * step(.62, seed);
        float metal = mix(.5, 1.15, seed) * mix(.75, 1.1, vnoise(p * vec3(.9, .35, .9)));
        vec3 base = vec3(.105, .118, .140) * metal * (1. - .75 * line) * (1. - .45 * small);
        // The bay as a wide lamp: from its nearest point, and mirrored in the plating.
        vec3 toDoor = clamp(p, DOOR_MIN, DOOR_MAX) - p;
        float dd = length(toDoor) + .01;
        vec3 light = uDoor * (max(dot(n, toDoor / dd), 0.) + .12) * 26. / (dd + 8.);
        vec3 r = reflect(-v, n);
        float t = r.z < -.01 ? (${n1(DOOR_Z)} - p.z) / r.z : 0.;
        vec2 q = p.xy + r.xy * t;
        float blur = 1.2 + t * mix(.10, .30, seed);
        vec2 inside = smoothstep(DOOR_MIN.xy - blur, DOOR_MIN.xy + blur, q)
            * (1. - smoothstep(DOOR_MAX.xy - blur, DOOR_MAX.xy + blur, q));
        float fresnel = .06 + .94 * pow(clamp(1. - dot(n, v), 0., 1.), 5.);
        vec3 shine = uDoor * inside.x * inside.y * step(.001, t) * fresnel * (1. - line) * .9;
        // Strips run up every rib on both walls.
        float dz = (fract((p.z + 4.) / ${n1(RIB_STEP)} + .5) - .5) * ${n1(RIB_STEP)};
        float side = sign(p.x - ${n1(HALL_X)});
        vec3 toStrip = vec3(${n1(HALL_X)} + side * ${n1(HALL_HALF - 3.4)} - p.x, 0., -dz);
        float ds = length(toStrip) + .01;
        light += uStrip * (max(dot(n, toStrip / ds), 0.) * .8 + .2) * 4.5 / (.8 + ds * ds * .30)
            * mix(1., .30 + .7 * chaseAt(p.z - dz) * smoothstep(8., 36., dist), min(uRun * 1.6, 1.));
        if (uThrust.w > 0.) {
            vec3 toShip = uThrust.xyz - p;
            float dt = dot(toShip, toShip) + .01;
            light += mix(uAccent, vec3(1.), .5) * (max(dot(n, toShip / sqrt(dt)), 0.) + .1) * uThrust.w * 90. / (14. + dt);
        }
        // Spill from the lamp over the pad.
        vec3 toPad = vec3(0., 4., 0.) - p;
        float dp = dot(toPad, toPad);
        light += vec3(1.0, .90, .78) * max(dot(n, toPad / sqrt(dp)), 0.) * 150. / (110. + dp);
        col = base * (light + vec3(.05, .065, .10)) + shine;
        // Lit ports far up the walls give the hall its size.
        vec2 port = floor(uv / vec2(.52, .74));
        vec2 in_ = abs(fract(uv / vec2(.52, .74)) - .5);
        float on = step(.955, hash21(port + 3.)) * step(hash21(floor(port / vec2(9., 3.))), .55) * step(.6, an.x);
        float lamp = (1. - smoothstep(.16, .24, in_.x)) * (1. - smoothstep(.08, .16, in_.y));
        col += mix(vec3(1.0, .62, .28), vec3(.6, .85, 1.), step(.8, hash21(port + 9.))) * on * lamp * 1.3;
    }
    float haze = 1. - exp(-max(dist - 14., 0.) * .017);
    float nearDoor = smoothstep(-8., ${n1(DOOR_Z)}, p.z);
    vec3 air = mix(vec3(.0035, .0050, .0090), uDoor * .040, nearDoor * nearDoor);
    col = mix(col, air + col * .12, haze);
    gl_FragColor = vec4(max(col, 0.), 1.);
}`;

/** For flat things in the hall. */
const PLANE_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec2 vUv;
void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Space covers the whole screen behind everything; the hall's walls leave it the bay door. */
const SPACE_VERTEX = /* glsl */ `
varying vec3 vRay;
void main() {
    vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1., 1.);
    vRay = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
    gl_Position = vec4(position.xy, .9999995, 1.);
}`;

const SPACE_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uAccent;
uniform float uTime;
varying vec3 vRay;
const vec3 SUN = vec3(-.80, .44, -.16);

float detail(vec3 p) {
#ifdef RICH
    return fbm(p);
#else
    return fbm3(p);
#endif
}

void main() {
    vec3 d = normalize(vRay);
    // Seen from inside, what lies below the door's sill is the floor's mirror image of it.
    float ahead = cameraPosition.z - ${n1(DOOR_Z)};
    if (ahead > 0. && cameraPosition.y * -d.z + d.y * ahead < ${n1(FLOOR_Y)} * -d.z) d.y = -d.y;
    vec3 sun = normalize(SUN);
    // Space, as deep as the eye can see: it does not move with the hall.
    float gas = detail(d * 4.2 + 3.);
    float wisps = detail(d * 9. + gas * 2.);
    vec3 col = vec3(.004, .007, .016);
    col += mix(vec3(.05, .11, .24), uAccent * .22, .35) * smoothstep(.42, .85, gas) * (.2 + wisps) * .65;
    col += starField(d, 160., .12) * 1.6 + starField(d, 80., .04) * 2.6;
    // The world outside, lit from the upper left.
    vec3 c = normalize(vec3(.315, .035, -1.));
    float R = .215;
    float along = dot(d, c);
    float off = sqrt(max(1. - along * along, 0.));
    float limb = off / R;
    float edge = fwidth(limb) + .002;
    float disc = 1. - smoothstep(1. - edge, 1. + edge, limb);
    vec3 across = (d - c * along) / R;
    vec3 n = normalize(across - c * sqrt(max(1. - min(limb * limb, 1.), 0.)));
    float day = dot(n, sun);
    vec3 s = vec3(n.x * cos(.4) - n.z * sin(.4), n.y, n.x * sin(.4) + n.z * cos(.4));
    s.xz = mat2(cos(uTime * .004), -sin(uTime * .004), sin(uTime * .004), cos(uTime * .004)) * s.xz;
    float land = detail(s * 2.6 + 1.7);
    float cloud = detail(vec3(s.x, s.y * 2.2, s.z) * 3.4 + land * 1.6 + 8.);
    vec3 ground = mix(vec3(.010, .045, .11), vec3(.13, .12, .10), smoothstep(.47, .60, land));
    ground = mix(ground, vec3(.62, .68, .74), smoothstep(.46, .74, cloud) * .9);
    float lit = smoothstep(-.12, .75, day);
    vec3 world = ground * lit * 1.5 * vec3(1.0, .95, .88) + vec3(.004, .009, .020);
    // Cities along the coasts of its night side.
    float town = smoothstep(.44, .54, land) * smoothstep(.42, .62, detail(s * 8. + 4.));
    float glint = town * (1. - smoothstep(-.12, .16, day)) * pow(vnoise(s * 230.) * vnoise(s * 61. + 9.) * 1.9, 2.5);
    world += vec3(1.0, .64, .34) * glint * .55 * (1. - smoothstep(.80, 1., limb)) * (1. - cloud * .7);
    float air = pow(clamp(1. + dot(n, d), 0., 1.), 3.);
    world += vec3(.20, .46, 1.0) * air * (smoothstep(-.35, .6, day) * 1.5 + .035);
    col = mix(col, world, disc);
    float halo = exp(-max(limb - 1., 0.) * 17.) * (1. - disc) * smoothstep(-.35, .7, dot(normalize(across + 1e-4), sun));
    col += vec3(.25, .55, 1.1) * halo * .8;
    gl_FragColor = vec4(max(col, 0.), 1.);
}`;

/** The field across the bay door: cells that stir where a slow wave crosses them, and that burst
 *  alight around the place a ship goes through (`uSplash`: that place, the ring's radius and its
 *  strength). */
const FIELD_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
${UNFOLD_GLSL}
${LAUNCH_GLSL}
uniform vec3 uDoor, uAccent;
uniform vec4 uSplash;
uniform float uTime;
varying vec3 vWorld;
varying vec2 vUv;

float hexGrid(vec2 p) {
    p.x *= 1.1547; p.y += mod(floor(p.x), 2.) * .5;
    p = abs(fract(p) - .5);
    return abs(max(p.x * 1.5 + p.y, p.y * 2.) - 1.);
}

void main() {
    vec3 p = unfold(vWorld);
    vec2 q = p.xy * .95;
    float cell = hexGrid(q);
    float hair = 1. - smoothstep(.0, .09 + fwidth(cell), cell);
    float wave = vnoise(vec3(p.xy * .13, uTime * .35)) * vnoise(vec3(p.xy * .31 + 7., uTime * .22));
    float ripple = pow(.5 + .5 * sin(p.y * 1.3 - uTime * .9 + wave * 9.), 8.);
    vec2 rim = min(vUv, 1. - vUv) * vec2(${n1(DOOR_HALF * 2)}, ${n1(DOOR_TOP - FLOOR_Y)});
    float border = exp(-min(rim.x, rim.y) * .9);
    vec3 field = mix(uDoor, uAccent, .4);
    vec3 col = field * (hair * (smoothstep(.16, .42, wave) * .045 + border * .30) + ripple * .010 + border * .22 + .006);
    if (uRun > 0.) {
        float r = length(p.xy - uSplash.xy);
        // It tenses in front of the ship, then a ring of burning cells runs out to its edges.
        if (uSplash.w <= 0.) {
            float close = max(uThrust.z - ${n1(DOOR_Z)}, 0.);
            col += field * (hair * 1.6 + .08) * uRun * exp(-r * .16) / (1. + close * .08);
        } else {
            float width = 1.1 + uSplash.z * .16;
            float ring = (r - uSplash.z) / width;
            ring = exp(-ring * ring);
            float wake = (1. - smoothstep(uSplash.z * .2, uSplash.z + .5, r)) * (.35 + .65 * vnoise(vec3(p.xy * 1.6, uTime * 6.)));
            vec3 hot = mix(field, vec3(1.), .45);
            // The camera goes through too: what would fill its view thins out as it gets there.
            float clear = smoothstep(0., 18., abs(cameraPosition.z - ${n1(DOOR_Z)}));
            col += (hot * ring * (.16 * clear + hair * 2.2) + field * wake * (.05 * clear + hair * mix(.5, 1.1, clear))) * uSplash.w;
            col += hot * exp(-r * r * .16) * uSplash.w * uSplash.w * 1.2 * clear;
        }
    }
    gl_FragColor = vec4(max(col, 0.), 0.);
}`;

const FLOOR_FRAGMENT = /* glsl */ `
${LAUNCH_GLSL}
/** A ring of blown dust round the pad: its radius and its strength. */
uniform vec2 uBlast;
uniform sampler2D uSmudge;
uniform vec3 uDoor, uAccent, uStrip;
uniform float uTime, uBeat;
varying vec3 vWorld;
varying vec2 vUv;

float line(float x, float at, float half_) {
    float aa = fwidth(x) + 1e-4;
    return 1. - smoothstep(half_ - aa * .5, half_ + aa, abs(x - at));
}

void main() {
    vec2 p = vWorld.xz;
    float r = length(p);
    float a = atan(p.y, p.x);
    vec3 v = normalize(cameraPosition - vWorld);
    float dist = length(cameraPosition - vWorld);
    vec4 s1 = texture2D(uSmudge, p / 13.);
    vec4 s2 = texture2D(uSmudge, p.yx / 3.7 + .3);
    float pad = 1. - smoothstep(${n1(PAD_RADIUS)} - .02, ${n1(PAD_RADIUS)} + .02, r);
    // How much of what is mirrored below comes through: more at a grazing eye, less on wear.
    float fresnel = .20 + .80 * pow(clamp(1. - v.y, 0., 1.), 3.);
    float polish = mix(mix(.50, .95, s1.r) * mix(.8, 1., s2.b), mix(.80, 1., s1.g), pad);
    float mirror = clamp(fresnel * polish * mix(.62, 1.05, pad), 0., .80);

    vec3 col = vec3(.0065, .0080, .0110) * mix(.6, 1.3, s1.g);
    float joints = 0.;
    // Deck plates outside the pad.
    vec2 cell = vec2(4., 4.);
    vec2 g = abs(fract(p / cell + .5) - .5) * cell;
    vec2 ga = fwidth(p);
    vec2 seam = (1. - smoothstep(vec2(.02), vec2(.02) + ga * 1.2, g)) * (1. - smoothstep(.3, 1.2, ga));
    joints = max(seam.x, seam.y) * (1. - pad);
    // The pad's grooves and segments.
    float spokes = abs(fract(a / 6.2831853 * 12.) - .5) * 6.2831853 / 12. * r;
    float segment = (1. - smoothstep(.0, .02 + fwidth(spokes), abs(spokes - .2618 * r))) * smoothstep(2.24, 2.32, r);
    joints = max(joints, pad * max(max(line(r, 2.25, .016), line(r, 3.05, .013)), segment * .8));
    mirror *= 1. - .85 * joints;
    col *= 1. - .7 * joints;

    // Light that lands: the lamp's pool, and the bay's glow running in along the deck.
    float pool = exp(-pow(r / 3.4, 4.)) * .75 + exp(-r * r * .02) * .25;
    float shade = 1. - .72 * exp(-r * r * .34);
    vec3 worn = mix(vec3(.050, .055, .062), vec3(.075, .078, .082), s2.r) * mix(.8, 1.15, s1.b);
    col += worn * vec3(1.0, .80, .60) * pool * shade * 2.1;
    float toBay = clamp(1. - (vWorld.z - ${n1(DOOR_Z)}) / 72., 0., 1.);
    col += uDoor * worn * pow(toBay, 2.) * .9;

    // Painted light: the pad's rim, its marks, and the run-out to the bay.
    float beat = 1. + .5 * uBeat;
    float turn = a / 6.2831853;
    vec3 glow = uAccent * line(r, ${n1(PAD_RADIUS)}, .022) * 2.2 * beat;
    glow += uAccent * exp(-abs(r - ${n1(PAD_RADIUS)}) * 5.) * .085 * beat;
    float ticks = step(3.56, r) * step(r, mix(3.66, 3.76, step(.5, fract(turn * 12.))));
    ticks *= 1. - smoothstep(.0, .010 + fwidth(turn * 120.), abs(fract(turn * 120.) - .5) - .10);
    glow += uAccent * ticks * .38;
    float arc = line(r, 3.05, .018) * smoothstep(.60, .62, fract(turn * 3. - uTime * .02));
    glow += mix(uAccent, vec3(1.), .4) * arc * 1.1;
    vec2 bead = vec2(fract(turn * 48.) - .5, (r - 4.45));
    bead.x *= 6.2831853 * r / 48.;
    float chase = pow(.5 + .5 * cos((turn * 4. - uTime * .22) * 6.2831853), 10.);
    glow += mix(vec3(1.), uAccent, .4) * (1. - smoothstep(.035, .035 + fwidth(r), length(bead))) * (.25 + 2.4 * chase);
    float run = (1. - smoothstep(.05, .05 + ga.x, abs(abs(p.x) - 2.3))) * step(p.y, -6.4) * step(${n1(DOOR_Z + 1)}, p.y);
    float dash = step(fract(p.y / 2.6), .55);
    float flow = pow(.5 + .5 * cos((p.y / 38. + uTime * .16) * 6.2831853), 6.);
    glow += uAccent * run * dash * mix(.30 + 2.2 * flow, .5 + 5. * chaseAt(p.y), uRun);
    if (uRun > 0.) {
        // The engines burn their way along the deck, and the first thrust sweeps the pad.
        vec3 toShip = uThrust.xyz - vWorld;
        glow += mix(uAccent, vec3(1.), .5) * (worn * 9. + .05) * uThrust.w * 5. / (3. + dot(toShip, toShip));
        float front = (r - uBlast.x) / (.7 + uBlast.x * .12);
        float dust = texture2D(uSmudge, vec2(turn * 3., r * .02 - uTime * .05)).g;
        glow += mix(uAccent, vec3(1.), .35) * exp(-front * front) * (.15 + dust) * uBlast.y;
    }

    float far = 1. - exp(-max(dist - 14., 0.) * .010);
    col = mix(col, uDoor * .012, far * .6);
    gl_FragColor = vec4(max(col * (1. - mirror) + glow, 0.), clamp(1. - mirror, 0., 1.));
}`;

const CONE_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.);
    vWorld = w.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
}`;

const CONE_FRAGMENT = /* glsl */ `
uniform sampler2D uSmudge;
uniform float uTime, uRun;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
    vec3 v = normalize(cameraPosition - vWorld);
    float body = pow(abs(dot(normalize(vNormal), v)), 2.2);
    // Multisampling extrapolates a little past the rim, where a power would have no value.
    float fall = pow(max(vUv.y, 0.), 1.3) * .85 + .15;
    float ends = smoothstep(0., .10, vUv.y);
    float motes = texture2D(uSmudge, vec2(vUv.x * 2. + uTime * .006, vUv.y * .35 + uTime * .010)).g;
    float rays = texture2D(uSmudge, vec2(vUv.x * 3. - uTime * .004, .37)).r;
    float a = body * fall * ends * mix(.45, 1.2, motes) * mix(.65, 1.2, rays);
    gl_FragColor = vec4(max(vec3(1.0, .82, .62) * a * .115 * (1. - uRun), 0.), 0.);
}`;

const HOLO_FRAGMENT = /* glsl */ `
uniform vec3 uAccent;
uniform float uTime, uBeat, uRun;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;

float trace(float y, float at, float half_) {
    float d = y - at;
    float aa = length(vec2(dFdx(d), dFdy(d))) + 1e-4;
    return 1. - smoothstep(half_, half_ + aa * 1.3, abs(d));
}

float wave(float x, float k) {
    float t = uTime * .35;
    return sin(x * 31. * k + t) * .5 + sin(x * 57. * k - t * 1.7) * .3 + sin(x * 113. + t * 2.3) * .2;
}

void main() {
    float turn = vUv.x + uTime * .006;
    float y = vUv.y;
    float sector = fract(turn * 5.);
    float panel = smoothstep(.02, .03, sector) * (1. - smoothstep(.80, .81, sector));
    float kind = floor(mod(floor(turn * 5.), 3.));
    float frame_ = max(trace(y, .04, .006), trace(y, .96, .004) * .5);
    float grid = trace(fract(y * 4.), .5, .012) * .16;
    float ticks = (1. - smoothstep(.06, .12, abs(fract(turn * 240.) - .5))) * step(y, .04 + .06 * step(.8, fract(turn * 24.)) + .05);
    float plot = trace(y, .50 + .28 * wave(turn, 1.), .010);
    float under = step(y, .50 + .28 * wave(turn, 1.)) * step(.05, y) * (.05 + .10 * y);
    float bars = step(y, .12 + .7 * pow(.5 + .5 * wave(floor(turn * 240.) / 240., 2.), 1.6)) * step(.22, fract(turn * 240.)) * step(.05, y) * .24;
    float second = trace(y, .45 + .20 * wave(turn + 3., .6), .007) * .6;
    float graph = kind < .5 ? plot + under : kind < 1.5 ? bars : plot * .8 + second;
    float scan = .82 + .18 * sin(vWorld.y * 210. - uTime * 5.);
    float a = panel * (frame_ * .8 + grid + ticks * .5 + graph) * scan;
    // The far side of the ring reads fainter, and it thins where it is seen edge on.
    float facing = dot(normalize(vNormal), normalize(cameraPosition - vWorld));
    a *= mix(.26, .36, step(0., facing)) * smoothstep(.0, .35, abs(facing));
    vec3 col = mix(uAccent, vec3(1.), .16 + .3 * plot * step(kind, .5));
    gl_FragColor = vec4(max(col * a * (1.05 + .4 * uBeat) * (1. - uRun), 0.), 0.);
}`;

/** Flat rings: x is the radius from 0 at the hole to 1 at the rim, y the turn. */
const RING_FRAGMENT = /* glsl */ `
uniform vec3 uAccent;
uniform float uTime, uRun;
uniform vec4 uRing;
varying vec3 vWorld;
varying vec2 vUv;
void main() {
    vec2 q = vUv * 2. - 1.;
    float r = length(q);
    float turn = atan(q.y, q.x) / 6.2831853 + uTime * uRing.x;
    float aa = fwidth(r) + 1e-4;
    float rim = 1. - smoothstep(.004, .004 + aa, abs(r - .975));
    float gap = smoothstep(.0, .01, fract(turn * uRing.y) - uRing.z);
    float band = smoothstep(.90 - aa, .90, r) * (1. - smoothstep(.93, .93 + aa, r));
    float teeth = step(.5, fract(turn * 90.)) * step(.72, fract(turn * uRing.y * .5 + .2));
    float a = rim * gap + band * teeth * .30;
    gl_FragColor = vec4(max(mix(uAccent, vec3(1.), .25) * a * uRing.w * (1. - uRun), 0.), 0.);
}`;

const DUST_VERTEX = /* glsl */ `
uniform float uTime;
attribute vec4 aSeed;
varying vec2 vAt;
varying float vGlow;
void main() {
    vec3 box = vec3(20., 8.5, 24.);
    vec3 drift = vec3(.10, .045, .07) * uTime * (.4 + aSeed.w);
    vec3 c = fract(aSeed.xyz + drift / box) * box - vec3(10., ${n1(-FLOOR_Y - 0.1)}, 13.);
    c.x += sin(uTime * .3 + aSeed.w * 40.) * .25;
    vec4 view = viewMatrix * vec4(c, 1.);
    float d = -view.z;
    view.xy += position.xy * (.006 + .012 * aSeed.w * aSeed.w) * (1. + .10 * max(d - 8., 0.));
    vAt = position.xy;
    float reach = mix(3.8, 1., clamp((c.y - ${n1(FLOOR_Y)}) / 11., 0., 1.));
    float inCone = 1. - smoothstep(reach * .6, reach * 1.05, length(c.xz));
    float twinkle = .6 + .4 * sin(uTime * (.6 + aSeed.w) + aSeed.x * 60.);
    vGlow = (.10 + .75 * inCone) * twinkle * smoothstep(1.5, 5., d);
    gl_Position = projectionMatrix * view;
}`;

const DUST_FRAGMENT = /* glsl */ `
uniform vec3 uAccent;
varying vec2 vAt;
varying float vGlow;
void main() {
    float a = max(1. - dot(vAt, vAt), 0.);
    gl_FragColor = vec4(max(mix(vec3(1., .96, .9), uAccent, .25) * a * a * vGlow, 0.), 0.);
}`;

type Triple = readonly [number, number, number];

/** Collects the hall's boxes into one instanced mesh; those with a glow are lamps. */
class BoxList {
    private readonly matrices: THREE.Matrix4[] = [];
    private readonly glows: number[] = [];

    add(at: Triple, size: Triple, glow?: THREE.Color, roll = 0): void {
        this.matrices.push(
            new THREE.Matrix4().compose(
                new THREE.Vector3(...at),
                new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll),
                new THREE.Vector3(...size)
            )
        );
        this.glows.push(...(glow ? [glow.r, glow.g, glow.b, 1] : [0, 0, 0, 0]));
    }

    build(material: THREE.Material): THREE.InstancedMesh {
        const geometry = new THREE.BoxGeometry(1, 1, 1);
        geometry.setAttribute(
            'aGlow',
            new THREE.InstancedBufferAttribute(new Float32Array(this.glows), 4)
        );
        const mesh = new THREE.InstancedMesh(geometry, material, this.matrices.length);
        this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.frustumCulled = false;
        return mesh;
    }
}

function furnishHall(boxes: BoxList, accent: THREE.Color, strip: THREE.Color): void {
    const L = HALL_X - HALL_HALF;
    const R = HALL_X + HALL_HALF;
    const height = CEILING_Y - FLOOR_Y;
    const mid = (CEILING_Y + FLOOR_Y) / 2;
    const cold = strip.clone().multiplyScalar(3.2);
    const warm = new THREE.Color(1.0, 0.66, 0.36).multiplyScalar(3.4);
    const amber = new THREE.Color(0xff8a2e).multiplyScalar(2.4);
    const mark = accent.clone().multiplyScalar(2.2);
    // The shell: walls, ceiling, and the front wall around the bay.
    const depth = 20 - DOOR_Z;
    boxes.add([L - 1, mid, 20 - depth / 2], [2, height, depth]);
    boxes.add([R + 1, mid, 20 - depth / 2], [2, height, depth]);
    boxes.add([HALL_X, CEILING_Y + 1, 20 - depth / 2], [HALL_HALF * 2, 2, depth]);
    const jamb = HALL_HALF - DOOR_HALF;
    for (const s of [-1, 1]) {
        boxes.add([HALL_X + s * (DOOR_HALF + jamb / 2), mid, DOOR_Z - 0.4], [jamb, height, 1.6]);
        boxes.add(
            [HALL_X + s * (DOOR_HALF + 0.12), (DOOR_TOP + FLOOR_Y) / 2, DOOR_Z + 0.5],
            [0.16, DOOR_TOP - FLOOR_Y, 0.2],
            cold
        );
    }
    boxes.add(
        [HALL_X, (CEILING_Y + DOOR_TOP) / 2, DOOR_Z - 0.4],
        [DOOR_HALF * 2, CEILING_Y - DOOR_TOP, 1.6]
    );
    boxes.add([HALL_X, DOOR_TOP + 0.12, DOOR_Z + 0.5], [DOOR_HALF * 2, 0.16, 0.2], cold);
    for (let i = -5; i <= 5; i++) {
        boxes.add([HALL_X + i * 4.2, DOOR_TOP + 1.5, DOOR_Z + 0.5], [1.5, 0.22, 0.2], amber);
    }
    // Ribs, each a frame with braces in its corners and a strip up its inner edge.
    for (let z = 8; z > DOOR_Z + 4; z -= RIB_STEP) {
        for (const s of [-1, 1]) {
            const x = HALL_X + s * (HALL_HALF - 1.6);
            boxes.add([x, mid, z], [3.2, height, 2.2]);
            boxes.add([x - s * 1.5, mid - 1, z], [1.6, height - 4, 1.2]);
            boxes.add([x - s * 2.36, mid - 1.4, z], [0.1, height - 7, 0.22], cold);
            boxes.add([x - s * 3.4, CEILING_Y - 2.6, z], [7.4, 1.5, 1.5], undefined, -s * 0.72);
            boxes.add([x - s * 0.4, FLOOR_Y + 0.7, z], [5.0, 1.4, 3.4]);
            boxes.add([x - s * 2.94, FLOOR_Y + 0.9, z], [0.08, 0.16, 2.2], mark);
        }
        boxes.add([HALL_X, CEILING_Y - 0.9, z], [HALL_HALF * 2, 1.8, 2.0]);
        boxes.add([HALL_X, CEILING_Y - 2.0, z], [HALL_HALF * 1.2, 0.5, 0.9]);
        boxes.add([HALL_X - 9, CEILING_Y - 2.3, z], [7, 0.1, 0.3], warm);
        boxes.add([HALL_X + 9, CEILING_Y - 2.3, z], [7, 0.1, 0.3], warm);
    }
    // Walkways along both walls, with their rail and lamps.
    for (const s of [-1, 1]) {
        const x = HALL_X + s * (HALL_HALF - 3.6);
        const length = 8 - DOOR_Z;
        const z = 8 - length / 2;
        boxes.add([x, 5.2, z], [4.4, 0.35, length]);
        boxes.add([x - s * 2.2, 6.3, z], [0.09, 0.09, length]);
        boxes.add([x - s * 2.2, 5.75, z], [0.05, 0.05, length]);
        boxes.add([x - s * 2.24, 5.2, z], [0.06, 0.09, length], mark);
        for (let k = 0; k < 24; k++) {
            boxes.add([x - s * 2.2, 5.85, 8 - (k + 0.5) * (length / 24)], [0.09, 1.1, 0.09]);
        }
        boxes.add([x + s * 1.2, 10.2, z], [0.7, 0.7, length]);
        boxes.add([x + s * 1.0, 11.4, z], [0.35, 0.35, length]);
    }
    // Freight and tenders between the ribs, dark against the bay.
    const stacks: readonly (readonly [number, number, number, number, number])[] = [
        [-15.5, -14, 5, 2.6, 5.5],
        [-15, -14.4, 3.6, 4.8, 3.6],
        [-12.6, -26, 4.2, 3.0, 4.6],
        [-16, -37, 6, 4.4, 5],
        [-13, -50, 4, 2.4, 6],
        [26.4, -12, 5, 3.4, 5],
        [25, -21, 4.5, 2.2, 4.4],
        [27.6, -21.5, 4, 5.2, 4],
        [24.5, -34, 5, 3.2, 5.4],
        [27, -47, 6, 5.4, 5],
    ];
    stacks.forEach(([x, z, w, h, d], i) => {
        boxes.add([x, FLOOR_Y + h / 2, z], [w, h, d]);
        boxes.add([x, FLOOR_Y + h + 0.12, z], [w * 0.86, 0.24, d * 0.86]);
        const lamp = i % 3 === 0 ? amber : mark;
        boxes.add(
            [x + w * 0.32, FLOOR_Y + h * 0.72, z + d / 2 + 0.02],
            [w * 0.2, 0.09, 0.06],
            lamp
        );
    });
    // Gantry arms that hold the pad's umbilicals, folded back.
    for (const s of [-1, 1]) {
        const x = s * 8.6;
        boxes.add([x, FLOOR_Y + 2.9, -8.5], [0.9, 5.8, 0.9]);
        boxes.add([x, FLOOR_Y + 0.35, -8.5], [2.2, 0.7, 2.2]);
        boxes.add([x - s * 1.7, FLOOR_Y + 5.5, -8.5], [4.0, 0.55, 0.6], undefined, -s * 0.22);
        boxes.add([x - s * 0.47, FLOOR_Y + 2.7, -8.04], [0.05, 3.6, 0.06], mark);
        boxes.add([x - s * 2.6, FLOOR_Y + 5.42, -8.17], [1.1, 0.07, 0.06], amber, -s * 0.22);
    }
}

export const hangar: EnvironmentFactory = (ctx: StageContext): Environment => {
    const { quality } = ctx;
    const low = quality === 'low';
    const group = new THREE.Group();
    const accent = new THREE.Color(ctx.accent);
    const strip = new THREE.Color(0.55, 0.78, 1.0);
    const sky = bakeSky(ctx, SKY_GLSL, { uAccent: { value: accent } });
    const smudge = bakeTile(ctx, low ? 256 : 512, low ? 256 : 512, SMUDGE_GLSL);

    const shared = {
        uAccent: { value: accent },
        uDoor: { value: new THREE.Color(0.36, 0.64, 1.0) },
        uStrip: { value: strip },
        uTime: { value: 0 },
        uBeat: { value: 0 },
        uSmudge: { value: smudge.texture },
        uRun: { value: 0 },
        uChase: { value: 0 },
        uThrust: { value: new THREE.Vector4() },
        uSplash: { value: new THREE.Vector4() },
        uBlast: { value: new THREE.Vector2() },
    };
    const defines: Record<string, number> = low ? {} : { RICH: 1 };
    const glowing = {
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
    } as const;

    // The set is drawn upright and once more mirrored in the floor.
    const set = new THREE.Group();
    const boxes = new BoxList();
    furnishHall(boxes, accent, strip);
    const hull = boxes.build(
        new THREE.ShaderMaterial({
            uniforms: shared,
            vertexShader: HULL_VERTEX,
            fragmentShader: HULL_FRAGMENT,
            toneMapped: false,
        })
    );
    set.add(hull);
    const field = new THREE.Mesh(
        new THREE.PlaneGeometry(DOOR_HALF * 2, DOOR_TOP - FLOOR_Y),
        new THREE.ShaderMaterial({
            ...glowing,
            uniforms: shared,
            vertexShader: PLANE_VERTEX,
            fragmentShader: FIELD_FRAGMENT,
        })
    );
    field.position.set(HALL_X, (DOOR_TOP + FLOOR_Y) / 2, DOOR_Z);
    set.add(field);

    const holo = new THREE.Mesh(
        new THREE.CylinderGeometry(4.9, 4.9, 0.7, low ? 64 : 128, 1, true),
        new THREE.ShaderMaterial({
            ...glowing,
            uniforms: shared,
            vertexShader: CONE_VERTEX,
            fragmentShader: HOLO_FRAGMENT,
        })
    );
    holo.position.y = FLOOR_Y + 0.45;
    set.add(holo);

    const ringPlane = new THREE.PlaneGeometry(2, 2);
    ringPlane.rotateX(-Math.PI / 2);
    const ring = (radius: number, y: number, spec: [number, number, number, number]) => {
        const mesh = new THREE.Mesh(
            ringPlane,
            new THREE.ShaderMaterial({
                ...glowing,
                uniforms: { ...shared, uRing: { value: new THREE.Vector4(...spec) } },
                vertexShader: PLANE_VERTEX,
                fragmentShader: RING_FRAGMENT,
            })
        );
        mesh.scale.setScalar(radius);
        mesh.position.y = y;
        set.add(mesh);
        return mesh;
    };
    ring(3.5, FLOOR_Y + 0.26, [0.012, 3, 0.18, 0.6]);
    const scan = ring(3.0, 0, [-0.02, 4, 0.3, 0.28]);

    const mirrored = set.clone();
    mirrored.scale.y = -1;
    mirrored.position.y = 2 * FLOOR_Y;
    group.add(set, mirrored);
    const scanBelow = mirrored.children[set.children.indexOf(scan)];
    // Order: what is mirrored, then the floor over it, then what glows above the floor.
    for (const child of mirrored.children) child.renderOrder = -20;
    for (const child of set.children) child.renderOrder = 1;

    // Behind the hall, its reflection and any ship: only what they leave open is shaded.
    const spaceGeometry = new THREE.BufferGeometry();
    spaceGeometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
    );
    const space = new THREE.Mesh(
        spaceGeometry,
        new THREE.ShaderMaterial({
            uniforms: shared,
            defines,
            vertexShader: SPACE_VERTEX,
            fragmentShader: SPACE_FRAGMENT,
            depthWrite: false,
            toneMapped: false,
        })
    );
    space.frustumCulled = false;
    space.renderOrder = 2;
    group.add(space);

    const floorPlane = new THREE.PlaneGeometry(HALL_HALF * 2 + 4, 20 - DOOR_Z);
    floorPlane.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(
        floorPlane,
        new THREE.ShaderMaterial({
            ...glowing,
            depthWrite: true,
            side: THREE.FrontSide,
            uniforms: shared,
            vertexShader: PLANE_VERTEX,
            fragmentShader: FLOOR_FRAGMENT,
        })
    );
    floor.position.set(HALL_X, FLOOR_Y, (20 + DOOR_Z) / 2);
    floor.renderOrder = -10;
    group.add(floor);

    const coneHeight = 11;
    const cone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 3.8, coneHeight, low ? 40 : 72, 1, true),
        new THREE.ShaderMaterial({
            ...glowing,
            uniforms: shared,
            vertexShader: CONE_VERTEX,
            fragmentShader: CONE_FRAGMENT,
        })
    );
    cone.position.y = FLOOR_Y + coneHeight / 2;
    cone.renderOrder = 1.1;
    group.add(cone);

    const dustCount = { low: 90, medium: 200, high: 340 }[quality];
    const quad = new THREE.PlaneGeometry(2, 2);
    const dustGeometry = new THREE.InstancedBufferGeometry();
    dustGeometry.index = quad.index;
    dustGeometry.setAttribute('position', quad.getAttribute('position'));
    dustGeometry.instanceCount = dustCount;
    dustGeometry.setAttribute(
        'aSeed',
        new THREE.InstancedBufferAttribute(
            Float32Array.from({ length: dustCount * 4 }, (_, i) => {
                const v = Math.sin((i + 1) * 12.9898) * 43758.5453;
                return v - Math.floor(v);
            }),
            4
        )
    );
    const dust = new THREE.Mesh(
        dustGeometry,
        new THREE.ShaderMaterial({
            ...glowing,
            uniforms: shared,
            vertexShader: DUST_VERTEX,
            fragmentShader: DUST_FRAGMENT,
        })
    );
    dust.frustumCulled = false;
    dust.renderOrder = 1.2;
    group.add(dust);

    const flown = new THREE.Vector3();
    // The small bloom buffer of the low tier spreads far wider.
    const burst = low ? 0.5 : 1;
    const launch = (t: number) => {
        const { smoothstep } = THREE.MathUtils;
        const gentle = ctx.reducedMotion || ctx.reduceFlashes;
        const run = smoothstep(t, 0, 0.18);
        shared.uRun.value = run * (gentle ? 0.4 : 1);
        shared.uChase.value = (gentle ? 0.8 : 2.6) * Math.max(0, t) ** 1.5;
        if (t <= 0) {
            shared.uThrust.value.set(0, 0, 0, 0);
            shared.uSplash.value.set(0, 0, 0, 0);
            shared.uBlast.value.set(0, 0);
            return;
        }
        const since = Math.max(0, (t - HANGAR_LAUNCH_CROSSING) / (1 - HANGAR_LAUNCH_CROSSING));
        flyOut(HANGAR_LAUNCH_CROSSING, flown);
        shared.uSplash.value.set(
            flown.x,
            flown.y,
            1 + 40 * since ** 0.8,
            since > 0 ? Math.exp(-since * 1.6) * burst * (gentle ? 0.4 : 1) : 0
        );
        flyOut(t, flown);
        shared.uThrust.value.set(flown.x, flown.y, flown.z + 4, smoothstep(t, 0.06, 0.3));
        const blown = Math.min(1, t / 0.5);
        shared.uBlast.value.set(3 + 24 * blown ** 0.7, (1 - blown) ** 2 * run * 1.6);
    };

    const env: Environment = {
        group,
        sky: sky.texture,
        look: {
            sunDirection: [-0.46, 0.8, 0.39],
            sunColor: 0xffe2c4,
            sunIntensity: 4.6,
            rimColor: 0x6fb4ff,
            rimIntensity: 3,
            skyLight: 1.4,
            fogColor: 0x04070c,
            fogDensity: 0.004,
            grade: {
                exposure: 1.1,
                bloom: 0.42,
                contrast: 1.04,
                saturation: 1.02,
                shadows: [0.94, 0.98, 1.08],
                highlights: [1.02, 1, 0.98],
            },
        },
        update(frame: Frame) {
            const calm = ctx.reducedMotion || frame.reducedMotion;
            const time = frame.time * (calm ? 0.4 : 1);
            shared.uTime.value = time;
            shared.uBeat.value = calm ? 0 : frame.beat;
            scan.position.y = -0.35 + 0.85 * Math.sin(time * 0.45);
            scanBelow.position.y = scan.position.y;
        },
        dispose() {
            group.traverse((o) => {
                if (!(o instanceof THREE.Mesh)) return;
                (o.geometry as THREE.BufferGeometry).dispose();
                (o.material as THREE.Material).dispose();
            });
            hull.dispose();
            (mirrored.children[0] as THREE.InstancedMesh).dispose();
            quad.dispose();
            smudge.dispose();
            sky.dispose();
        },
    };
    launches.set(env, launch);
    return env;
};
