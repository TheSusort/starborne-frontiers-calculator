import * as THREE from 'three';
import type { QualityTier } from './../contracts';
import { NEON_LIGHT_GLSL } from './neonSky';

export const GROUND_Y = -14;
/** Side of a grid square in world units, and how many rows pass before the land repeats. */
const CELL = 8;
const PERIOD = 256;
/** World length after which the terrain and its row numbers are back where they began. */
const LOOP = CELL * PERIOD;
/** The row of posts along the runway: their distance from the middle, spacing and height. */
export const POST_X = 38;
export const POST_SPACING = 64;
export const POST_HEIGHT = 26;

const PULSES = 4;
const PULSE_SPEED = 330;
const PULSE_REACH = 620;

const EXTENT = {
    low: { columns: 30, rows: 62 },
    medium: { columns: 44, rows: 92 },
    high: { columns: 54, rows: 122 },
} as const;

/** Integer grid coordinates; the shader places and raises them. */
function gridGeometry(columns: number, rows: number): THREE.BufferGeometry {
    const width = columns * 2 + 1;
    const position = new Float32Array(width * (rows + 1) * 3);
    const index: number[] = [];
    let o = 0;
    for (let j = 0; j <= rows; j++) {
        for (let i = 0; i < width; i++) {
            position[o++] = i - columns;
            position[o++] = j;
            position[o++] = j === rows ? 1 : 0;
        }
    }
    // Nearest rows first, so the hills in front hide the ones behind before they are shaded.
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < width - 1; i++) {
            const a = j * width + i;
            const [b, c, d] = [a + 1, a + width, a + width + 1];
            if (i % 2 === 0) index.push(a, b, c, b, d, c);
            else index.push(a, b, d, a, d, c);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setIndex(index);
    return geometry;
}

export interface NeonTerrain {
    mesh: THREE.Mesh;
    update(
        distance: number,
        time: number,
        dt: number,
        speed: number,
        beat: number,
        reducedMotion: boolean
    ): void;
    dispose(): void;
}

/** The glowing grid: a mirror-dark runway between ranges of faceted wireframe mountains. */
export function createNeonTerrain(quality: QualityTier, sky: THREE.CubeTexture): NeonTerrain {
    const { columns, rows } = EXTENT[quality];
    const pulses = Array.from({ length: PULSES }, () => new THREE.Vector2(PULSE_REACH, 0));
    const uniforms = {
        uRow: { value: 0 },
        uShift: { value: 0 },
        uPost: { value: 0 },
        uTime: { value: 0 },
        uTravel: { value: 0 },
        uSky: { value: sky },
        uPulses: { value: pulses },
    };
    const material = new THREE.ShaderMaterial({
        uniforms,
        toneMapped: false,
        defines: { ROWS: `${rows}.`, LOW: quality === 'low' ? 1 : 0 },
        vertexShader: /* glsl */ `
            uniform float uRow, uShift;
            varying vec3 vWorld;
            varying vec2 vGrid;
            varying float vHill;
            float cellHash(vec2 p) {
                vec3 q = fract(vec3(p.xyx) * .1031);
                q += dot(q, q.yzx + 33.33);
                return fract((q.x + q.y) * q.z);
            }
            /** Smooth noise on every 'size'-th row and column; repeats with the land. */
            float lattice(vec2 cell, float size) {
                vec2 p = cell / size;
                vec2 i = floor(p), f = p - i;
                f = f * f * (3. - 2. * f);
                float wrap = ${PERIOD}. / size;
                vec2 a = vec2(i.x, mod(i.y, wrap)), b = vec2(i.x, mod(i.y + 1., wrap));
                return mix(mix(cellHash(a + size), cellHash(a + vec2(1., 0.) + size), f.x),
                           mix(cellHash(b + size), cellHash(b + vec2(1., 0.) + size), f.x), f.y);
            }
            void main() {
                vec2 cell = vec2(position.x, mod(position.y + uRow, ${PERIOD}.));
                float x = (position.x + .5) * ${CELL}.;
                float z = 24. - (position.y - uShift) * ${CELL}.;
                float ax = abs(x) + (lattice(cell + 40., 8.) - .5) * 34.;
                float rise = smoothstep(50., 230., ax);
                float peaks = lattice(cell, 16.) * .55 + lattice(cell, 8.) * .45;
                peaks = pow(peaks, 1.7) * 1.9;
                float crag = lattice(cell, 4.) * 26. + (cellHash(cell + 3.) - .35) * 30.;
                float hill = rise * (peaks * 84. + crag * (.35 + rise * .65));
                hill += smoothstep(44., 60., abs(x)) * cellHash(cell + 9.) * 5.;
                hill *= step(${POST_X + 3}., abs(x)) * (1. - position.z);
                vHill = max(hill, 0.);
                vGrid = position.xy;
                // The last row runs out to the horizon, so the land has no visible end.
                z = mix(z, -9000., position.z);
                x *= mix(1., 20., position.z);
                vWorld = vec3(x, ${GROUND_Y}. + vHill, z);
                gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
                gl_Position.z = min(gl_Position.z, gl_Position.w * .99995);
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime, uTravel, uPost;
            uniform samplerCube uSky;
            uniform vec2 uPulses[${PULSES}];
            varying vec3 vWorld;
            varying vec2 vGrid;
            varying float vHill;
            ${NEON_LIGHT_GLSL}
            float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
            /** Coverage of lines at whole numbers of 'v', antialiased and constant in energy. */
            float gridLine(float v, float dv, float width) {
                float drawn = clamp(dv, width, .5);
                float aa = dv * 1.4 + 1e-5;
                float d = abs(fract(v - .5) - .5) * 2.;
                float l = smoothstep(drawn + aa, drawn - aa, d) * clamp(width / drawn, 0., 1.);
                return mix(l, width, clamp(dv * 2. - 1., 0., 1.));
            }
            float glowLine(float v, float dv) {
                float d = abs(fract(v - .5) - .5);
                return exp(-d * 15.) * clamp(1. - dv * 2.2, 0., 1.);
            }
            void main() {
                vec3 toEye = cameraPosition - vWorld;
                float dist = length(toEye);
                vec3 view = -toEye / dist;
                vec3 n = cross(dFdx(vWorld), dFdy(vWorld));
                n /= max(length(n), 1e-9);
                if (dot(n, view) > 0.) n = -n;
                vec2 d = max(length(vec2(dFdx(vGrid.x), dFdy(vGrid.x))) * vec2(1., 0.) +
                             length(vec2(dFdx(vGrid.y), dFdy(vGrid.y))) * vec2(0., 1.), 1e-5);
                float hill = clamp(vHill / 9., 0., 1.);
                float high = clamp(vHill / 95., 0., 1.);
                float nearFade = 1. / (1. + dist * .0035);

                // Dark facets, lit from behind by the sun and from above by the dusk.
                vec3 sunDir = vec3(0., .16, -.987);
                float back = max(dot(n, sunDir), 0.);
                float side = max(dot(n, normalize(vec3(-sign(vWorld.x) * .8, .35, -.45))), 0.);
                vec3 col = vec3(.0040, .0032, .0150) + vec3(.010, .007, .040) * max(n.y, 0.);
                col += (vec3(1.0, .13, .24) * back * back * .9 + vec3(.30, .035, .42) * side * side * .22) * hill;

                #if LOW == 0
                vec3 bounce = reflect(view, n);
                float sheen = .06 + .94 * pow(1. - max(dot(-view, n), 0.), 4.);
                col += textureLod(uSky, vec3(-bounce.x, abs(bounce.y), bounce.z), 4.).rgb * sheen * hill * .75;
                #endif

                // The runway is polished glass: it mirrors the sky, the sun and the lit posts.
                float flat0 = 1. - hill;
                if (flat0 > 0.) {
                    vec3 r = vec3(view.x, -view.y, view.z);
                    // Ripples stand still under the ship: at flight speed ones fixed to the ground would strobe.
                    float ripple = sin(vWorld.x * .9 + sin(vWorld.z * .26) * 2. + uTime * .7) * sin(vWorld.z * .66 + vWorld.x * .3 + uTime * 1.3);
                    r = normalize(r + vec3(ripple * .014, 0., 0.));
                    float fresnel = .10 + .90 * pow(1. - max(-view.y, 0.), 5.);
                    vec3 mirror = textureLod(uSky, vec3(-r.x, r.y, r.z), 2.5).rgb * .85;
                    // Rough glass drags the sun's image out into a path of broken light.
                    float comb = .5 + .5 * sin(vWorld.z * 1.7 + sin(vWorld.x * .35 + uTime * .6) * 2.2);
                    vec3 toSun = normalize(vec3(r.x * (1. + .35 * comb), r.y * .86, r.z));
                    vec4 s = stripedSun(toSun, .34, uTime * .035);
                    vec3 path = min(s.rgb, 1.05) * s.a * (.45 + .55 * comb) * smoothstep(-.02, .20, r.y) * (1. - .7 * smoothstep(.16, .46, r.y));
                    #if LOW == 0
                    float across = abs(r.x) < 1e-3 ? 1e-3 : r.x;
                    float t = max((sign(across) * ${POST_X}. - vWorld.x) / across, 0.);
                    vec2 hit = vec2(t * r.y, vWorld.z + t * r.z);
                    float gap = abs(fract((hit.y - uPost) / ${POST_SPACING}. + .5) - .5) * ${POST_SPACING}.;
                    float blur = .5 + t * .018;
                    float lit = exp(-gap * gap / (blur * blur)) / blur * smoothstep(${POST_HEIGHT}. + blur * 2., ${POST_HEIGHT}. - blur * 2., hit.x);
                    mirror += mix(vec3(.05, .75, 1.2), vec3(1.2, .10, .60), hit.x / ${POST_HEIGHT}.) * lit * exp(-t * .006) * 1.3 *
                        smoothstep(${POST_X}., ${POST_X - 1}., abs(vWorld.x));
                    #endif
                    col += (mirror * fresnel * .9 + path * (.42 + .3 * fresnel)) * flat0;
                }

                // The grid itself.
                float lx = gridLine(vGrid.x, d.x, .026);
                float ly = gridLine(vGrid.y, d.y, .026);
                float parity = mod(floor(vGrid.x), 2.);
                float diag = abs(fract(vGrid.x) - (parity < .5 ? 1. - fract(vGrid.y) : fract(vGrid.y)));
                float dd = d.x + d.y;
                float ld = smoothstep(dd * 1.3 + .014, 0., diag) * clamp(.10 / dd, 0., 1.) * hill;
                float lines = max(lx, ly) + ld * .22;
                float glow = (glowLine(vGrid.x, d.x) + glowLine(vGrid.y, d.y)) * .085;
                vec3 runway = vec3(.10, .20, 1.15);
                vec3 slope = mix(vec3(.06, .50, 1.25), vec3(1.10, .07, .85), smoothstep(.12, .8, high));
                vec3 lineCol = mix(runway, slope, hill);

                // Beats roll down the grid as walls of light; sparks race along its lanes.
                float pulse = 0.;
                for (int i = 0; i < ${PULSES}; i++) {
                    float a = (-vWorld.z - uPulses[i].x) / 13.;
                    pulse += uPulses[i].y * exp(-a * a);
                }
                float lane = floor(vGrid.x + .5);
                float run = fract(vWorld.z / 260. + uTravel * (.6 + .6 * hash11(lane + 71.)) + hash11(lane + 13.));
                float spark = pow(run, 26.) * step(.45, hash11(lane + 5.)) * step(1.5, abs(lane));
                float energy = 1.05 + pulse * 2.6;
                col += lineCol * (lines * energy + glow * (1. + pulse * 3.)) * (.12 + .88 * nearFade);
                col += mix(vec3(.25, .85, 1.5), vec3(1.5, .35, .9), hill) * spark * (lx * 2.2 + glowLine(vGrid.x, d.x) * .25) * nearFade;
                // The crest of a pulse runs white hot along the lines and washes over the glass.
                vec3 hot = mix(vec3(.55, 1.05, 1.6), vec3(1.5, .55, 1.4), high);
                col += hot * pulse * (lines * 1.5 + glow * 1.3 + .010) * nearFade;

                // Two rails frame the runway and point at the sun.
                float railD = abs(abs(vWorld.x) - ${POST_X - 4}.);
                float railPx = max(fwidth(vWorld.x), 1e-4);
                float rail = smoothstep(.22 + railPx, .22 - railPx * .5, railD) * clamp(.5 / railPx, 0., 1.);
                col += vec3(1.7, .16, .75) * flat0 * (rail * (1. + pulse * 1.2) + exp(-railD * .75) * .10) * nearFade;

                // Haze pools in the valley, so ranges stack up as paler and paler cut-outs.
                float depth = dist * .0021 * mix(1., .55, high);
                float air = 1. - exp(-depth * depth);
                // It stays dark until it meets the horizon, so shots stand out against the valley.
                vec3 haze = hazeColor(view) * mix(.42, 1., air * air * air * air * air * air);
                gl_FragColor = vec4(mix(col, haze, clamp(air, 0., 1.)), 1.);
            }`,
    });
    const mesh = new THREE.Mesh(gridGeometry(columns, rows), material);
    mesh.frustumCulled = false;

    let next = 0;
    let lastBeat = 0;
    let quiet = 0;
    return {
        mesh,
        update(distance, time, dt, speed, beat, reducedMotion) {
            const along = distance % LOOP;
            const row = Math.floor(along / CELL);
            uniforms.uRow.value = row;
            uniforms.uShift.value = along / CELL - row;
            uniforms.uPost.value = (distance + POST_SPACING / 2) % POST_SPACING;
            uniforms.uTime.value = time;
            uniforms.uTravel.value = (time * 0.32) % 1000;
            quiet += dt;
            // Without music the grid keeps a slow pulse of its own.
            const struck = beat > 0.35 && beat > lastBeat + 0.2;
            if (struck || quiet > 1.9) {
                const strength = struck ? 0.08 + 0.4 * beat * beat : 0.35;
                pulses[next].set(-4, strength * (reducedMotion ? 0.35 : 1));
                next = (next + 1) % PULSES;
                quiet = 0;
            }
            lastBeat = beat;
            for (const pulse of pulses) {
                if (pulse.y <= 0) continue;
                pulse.x += dt * Math.max(60, PULSE_SPEED - speed);
                pulse.y *= Math.exp(-dt * 1.7);
                if (pulse.x > PULSE_REACH) pulse.y = 0;
            }
        },
        dispose() {
            mesh.geometry.dispose();
            material.dispose();
        },
    };
}
