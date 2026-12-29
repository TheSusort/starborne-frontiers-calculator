import * as THREE from 'three';
import type { QualityTier } from '../contracts';

const SIZES = {
    low: { noise: 32, cell: 128, grid: 6, steps: 24 },
    medium: { noise: 64, cell: 192, grid: 7, steps: 36 },
    high: { noise: 64, cell: 256, grid: 8, steps: 48 },
} as const;

export interface FxTextures {
    /** Tiling 3D noise. r: soft fbm, g: billows (bright lobes, dark creases), b: a second soft
     *  fbm, a: fine grain. */
    noise: THREE.Texture;
    /** An explosion seen as `grid` x `grid` frames, premultiplied by its coverage. r: heat,
     *  g: coverage, b: how much light reaches the smoke. */
    blast: THREE.Texture;
    grid: number;
    dispose(): void;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

const NOISE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform float uZ;
vec3 h33(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
}
float grad(vec3 i, vec3 f, float n) { return dot(h33(mod(i, n) + 11.) * 2. - 1., f); }
float perlin(vec3 p, float n) {
    p *= n; vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
    #define G(x, y, z) grad(i + vec3(x, y, z), f - vec3(x, y, z), n)
    return mix(mix(mix(G(0,0,0), G(1,0,0), u.x), mix(G(0,1,0), G(1,1,0), u.x), u.y),
               mix(mix(G(0,0,1), G(1,0,1), u.x), mix(G(0,1,1), G(1,1,1), u.x), u.y), u.z);
}
float worley(vec3 p, float n) {
    p *= n; vec3 i = floor(p), f = fract(p); float d = 9.;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
        vec3 o = vec3(x, y, z); vec3 c = o + h33(mod(i + o, n) + 5.) - f; d = min(d, dot(c, c));
    }
    return 1. - sqrt(d);
}
float soft(vec3 p, float n) {
    return perlin(p, n) + perlin(p, n * 2.) * .5 + perlin(p, n * 4.) * .25 + perlin(p, n * 8.) * .12;
}
void main() {
    vec3 p = vec3(vUv, uZ);
    float billow = worley(p, 4.) * .6 + worley(p, 8.) * .28 + worley(p, 16.) * .12;
    gl_FragColor = vec4(soft(p, 4.) * .62 + .5, clamp(billow * 1.35 - .2, 0., 1.),
        soft(p + .37, 4.) * .62 + .5, perlin(p, 16.) * .7 + .5);
}`;

const BLAST_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler3D uNoise;
uniform float uGrid;
uniform int uSteps;
/** x: how deep inside the cloud, below 0 outside it; y: 0 in a crease, 1 on a lobe. */
vec2 cloud(vec3 p, float t, float R) {
    vec3 q = p * (.42 / R) + vec3(.13, .41, .27 - t * .1);
    vec3 bend = texture(uNoise, q * .6 + .2).rba - .5;
    q += bend * .16;
    float lobes = texture(uNoise, q).g;
    float fine = texture(uNoise, q * 2.6 + vec3(0., t * .22, 0.)).g;
    float grain = texture(uNoise, q * 5.3).g;
    float low = texture(uNoise, p * (.3 / R) + .6).r;
    float d = 1. - length(p) / (R * (.86 + (low - .5) * 1.0));
    d += (lobes - .5) * .82 + (fine - .5) * .36 + (grain - .5) * .16;
    // The cloud thins out from its creases as it dies.
    d -= smoothstep(.5, 1.05, t) * (1.05 - low * .6);
    return vec2(d, clamp(lobes * .62 + fine * .34 + grain * .14, 0., 1.));
}
void main() {
    vec2 at = vUv * uGrid;
    vec2 cell = floor(at);
    float t = (cell.x + cell.y * uGrid) / (uGrid * uGrid - 1.);
    vec2 uv = (at - cell) * 2. - 1.;
    float R = mix(.24, .72, 1. - exp(-5. * t)) + t * .08;
    float dz = 2. / float(uSteps);
    float clear = 1., heat = 0., light = 0.;
    float border = smoothstep(1., .8, length(uv));
    // Offsetting each pixel's first step hides the steps.
    float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    for (int i = 0; i < uSteps; i++) {
        vec3 p = vec3(uv, 1. - (float(i) + jitter) * dz);
        if (dot(p, p) > 1.) continue;
        vec2 c = cloud(p, t, R);
        float density = smoothstep(0., .22 + t * .5, c.x) * border;
        if (density < .002) continue;
        float a = 1. - exp(-density * dz * mix(17., 8., t));
        float shade = cloud(p + vec3(-.4, .55, .7) * .15, t, R).x;
        float lit = clamp(.42 + (c.x - shade) * 1.7, 0., 1.) * mix(.35, 1., smoothstep(.3, .75, c.y));
        // Soot cools on the lobes first; the creases and the inside stay hot.
        float cooled = (c.y - .42) * 2.1 + t * 2.1 - c.x * .6;
        float hot = 1. - smoothstep(.1, 1.45, cooled);
        heat += clear * a * hot;
        light += clear * a * lit;
        clear *= 1. - a;
        if (clear < .01) break;
    }
    gl_FragColor = vec4(heat, 1. - clear, light, 1.);
}`;

/** Renders the noise volume and the explosion's frames once; the effects then only sample them. */
export function bakeFxTextures(renderer: THREE.WebGLRenderer, quality: QualityTier): FxTextures {
    const spec = SIZES[quality];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
    );
    const flat = { depthTest: false, depthWrite: false, toneMapped: false } as const;
    const noiseMaterial = new THREE.ShaderMaterial({
        ...flat,
        uniforms: { uZ: { value: 0 } },
        vertexShader: VERTEX,
        fragmentShader: NOISE_FRAGMENT,
    });
    const noise = new THREE.WebGL3DRenderTarget(spec.noise, spec.noise, spec.noise, {
        depthBuffer: false,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
    });
    noise.texture.wrapR = THREE.RepeatWrapping;
    const blastMaterial = new THREE.ShaderMaterial({
        ...flat,
        uniforms: {
            uNoise: { value: noise.texture },
            uGrid: { value: spec.grid },
            uSteps: { value: spec.steps },
        },
        vertexShader: VERTEX,
        fragmentShader: BLAST_FRAGMENT,
    });
    const blast = new THREE.WebGLRenderTarget(spec.cell * spec.grid, spec.cell * spec.grid, {
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
    });

    const mesh = new THREE.Mesh(geometry, noiseMaterial);
    mesh.frustumCulled = false;
    const camera = new THREE.Camera();
    const before = renderer.getRenderTarget();
    for (let z = 0; z < spec.noise; z++) {
        noiseMaterial.uniforms.uZ.value = (z + 0.5) / spec.noise;
        renderer.setRenderTarget(noise, z);
        renderer.render(mesh, camera);
    }
    mesh.material = blastMaterial;
    renderer.setRenderTarget(blast);
    renderer.render(mesh, camera);
    renderer.setRenderTarget(before);

    geometry.dispose();
    noiseMaterial.dispose();
    blastMaterial.dispose();
    return {
        noise: noise.texture,
        blast: blast.texture,
        grid: spec.grid,
        dispose() {
            noise.dispose();
            blast.dispose();
        },
    };
}
