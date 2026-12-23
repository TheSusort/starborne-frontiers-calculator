/** Shader functions the stage's materials share; prepend to a shader that uses them. */
export const NOISE_GLSL = /* glsl */ `
float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash31(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3) { p3 = fract(p3 * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
float vnoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * f * (f * (f * 6. - 15.) + 10.);
    return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
const mat3 FBM_ROT = mat3(0., .8, .6, -.8, .36, -.48, -.6, -.48, .64);
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = FBM_ROT * p * 2.03; a *= .5; } return s; }
float fbm3(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = FBM_ROT * p * 2.03; a *= .5; } return s; }
float ridged(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { float n = 1. - abs(vnoise(p) * 2. - 1.); s += a * n * n; p = FBM_ROT * p * 2.07; a *= .5; } return s; }
/** Crisp stars for a sky direction; density 0..1. */
vec3 starField(vec3 dir, float scale, float density) {
    vec3 p = dir * scale; vec3 id = floor(p); vec3 col = vec3(0.);
    vec3 h = hash33(id);
    if (h.x < density) {
        vec3 c = id + .5 + (hash33(id + 7.) - .5) * .7;
        float d = length(p - c);
        float m = smoothstep(.16, .0, d); m *= m;
        float mag = pow(h.y, 6.) * 9. + .25;
        col = mix(vec3(.65, .78, 1.), vec3(1., .82, .62), h.z) * m * mag;
    }
    return col;
}
`;
