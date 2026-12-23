import * as THREE from 'three';

/**
 * Draws a baked sky behind everything. It does what `Scene.background` does and one thing more:
 * behind the ship, where some skies hold bare lamps for the hulls to gleam with, it holds the
 * light down, so that a camera that swings round finds a night sky there and not a floodlight.
 */
export class Backdrop {
    readonly mesh: THREE.Mesh;
    private readonly uniforms = {
        uSky: { value: null as THREE.CubeTexture | null },
        uLight: { value: 1 },
    };

    constructor() {
        const material = new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            side: THREE.BackSide,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
            vertexShader: /* glsl */ `
                varying vec3 vDir;
                void main() {
                    vDir = position;
                    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
                    gl_Position.z = gl_Position.w;
                }`,
            fragmentShader: /* glsl */ `
                uniform samplerCube uSky;
                uniform float uLight;
                varying vec3 vDir;
                const float MOST = .26;
                void main() {
                    vec3 col = textureCube(uSky, vDir).rgb;
                    float peak = max(col.r, max(col.g, col.b));
                    // Clouds stay as they are; the brighter a lamp, the darker it ends, so it
                    // stands there as a moon with light round its rim.
                    float held = min(1., pow(MOST / max(peak, 1e-4), 1.5));
                    // The ship flies towards -z; behind it means further round than any view ahead.
                    col *= mix(1., held, smoothstep(-.32, -.08, normalize(vDir).z));
                    gl_FragColor = vec4(col * uLight, 1.);
                }`,
        });
        this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = -1000;
        this.mesh.visible = false;
    }

    show(sky: THREE.CubeTexture): void {
        this.uniforms.uSky.value = sky;
        this.mesh.visible = true;
    }

    /** Multiplies the sky's light. */
    set light(light: number) {
        this.uniforms.uLight.value = light;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        (this.mesh.material as THREE.Material).dispose();
    }
}
