import * as THREE from 'three';

interface HdrFormat {
    type: THREE.TextureDataType;
    format: THREE.PixelFormat;
}

/**
 * The format every HDR picture of the stage is kept in: 11-11-10 bit floats take half the memory
 * and bandwidth of half floats and never hold a negative colour. Devices that cannot draw to
 * those get half floats, and the few that cannot draw to either get plain bytes, whose highlights
 * clip at white.
 */
export function hdrFormat(renderer: THREE.WebGLRenderer): HdrFormat {
    const { extensions } = renderer;
    if (extensions.has('EXT_color_buffer_float')) {
        return { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat };
    }
    if (extensions.has('EXT_color_buffer_half_float')) {
        return { type: THREE.HalfFloatType, format: THREE.RGBAFormat };
    }
    return { type: THREE.UnsignedByteType, format: THREE.RGBAFormat };
}

/** Samples per pixel of the scene's target at each quality; phones never take any. */
export const sceneSamples = (quality: 'low' | 'medium' | 'high', phone: boolean): number =>
    quality === 'low' || phone ? 0 : 4;

/**
 * A target of the kind the scene is drawn to. Programs and pipelines belong to one kind of
 * target, so whatever is compiled ahead of time is compiled against one of these.
 */
export function sceneTarget(
    renderer: THREE.WebGLRenderer,
    samples: number,
    width = 1,
    height = 1
): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(width, height, {
        ...hdrFormat(renderer),
        samples,
        resolveDepthBuffer: false,
    });
}
