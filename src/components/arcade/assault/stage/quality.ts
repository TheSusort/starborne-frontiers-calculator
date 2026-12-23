import type { QualityTier } from './contracts';
import { FULL_STEP, SCALES } from './governor';

const TIERS: readonly QualityTier[] = ['low', 'medium', 'high'];
const KEY = 'arcade_assault_quality';

/** What a device was found to manage: the scenery's detail and the governor's step. */
export interface Measure {
    tier: QualityTier;
    step: number;
}

/** A stored measure, or null when it is missing or makes no sense. */
export function parseMeasure(text: string | null): Measure | null {
    if (!text) return null;
    try {
        const { tier, step } = JSON.parse(text) as Partial<Record<keyof Measure, unknown>>;
        if (!TIERS.includes(tier as QualityTier)) return null;
        if (!Number.isInteger(step) || (step as number) < 0 || (step as number) >= SCALES.length) {
            return null;
        }
        return { tier: tier as QualityTier, step: step as number };
    } catch {
        return null;
    }
}

export function readMeasure(): Measure | null {
    try {
        return parseMeasure(localStorage.getItem(KEY));
    } catch {
        return null;
    }
}

export function writeMeasure(measure: Measure): void {
    try {
        localStorage.setItem(KEY, JSON.stringify(measure));
    } catch {
        // Without storage every visit starts from the guess.
    }
}

/** The tier one step richer or plainer. Never richer than `most`: a calm picture shows that a
 *  device keeps up, not what it has to spare. */
export function tierBy(tier: QualityTier, by: -1 | 0 | 1, most: QualityTier): QualityTier {
    const i = TIERS.indexOf(tier);
    if (by > 0) return TIERS[Math.max(i, Math.min(i + 1, TIERS.indexOf(most)))];
    return TIERS[Math.max(0, i + by)];
}

export interface Device {
    /** The graphics driver's name for the card, as far as the browser tells it. */
    gpu: string;
    cores: number;
    /** Steered by touch. */
    phone: boolean;
}

/** The tier a device starts at, until its own frames have told. */
export function guessTier({ gpu, cores, phone }: Device): QualityTier {
    if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'low';
    if (phone) {
        const strong =
            /apple|adreno \(tm\) [6-9]\d\d|xclipse|immortalis|mali-g(7[1-9]|[6-9]1\d)/i.test(gpu);
        return strong || (!gpu && cores >= 6) ? 'medium' : 'low';
    }
    const strong =
        /apple m\d|apple gpu|nvidia|geforce|rtx|quadro|radeon (rx|pro)|arc\(tm\) [ab]/i.test(gpu);
    return strong && cores >= 8 ? 'high' : 'medium';
}

export function readDevice(gl: WebGLRenderingContext | WebGL2RenderingContext): Device {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    return {
        gpu: typeof gpu === 'string' ? gpu : '',
        cores: navigator.hardwareConcurrency || 4,
        phone: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    };
}

/** A device's first measure: what it managed last time, or a guess. */
export const firstMeasure = (device: Device): Measure =>
    readMeasure() ?? { tier: guessTier(device), step: FULL_STEP };
