import { HANGAR_LAUNCH_CROSSING } from './environments/hangar';

export interface WarpOptions {
    /** From the first push of the engines to the ship's arrival. */
    seconds: number;
    /** Runs while the tunnel hides everything. */
    onSwap: () => void;
    /** Runs once the ship is out of it. */
    onDone: () => void;
}

/** A jump's parts as shares of its time: the build-up, the engulfed middle, the way out. */
const JUMP = { build: 0.4, hold: 0.22 } as const;
/** From the hangar the ship flies out through the bay door first, so the build-up is longer. */
const LAUNCH = { build: 0.52, hold: 0.16 } as const;
/** How far a launch has come when the tunnel closes round the ship; it is over at 1. */
const LAUNCH_AT_CLOSE = 1.16;
/** The scenery is swapped this far into the middle, as a share of it. */
const SWAP_AT = 0.2;
/** A frame that hitched on the swap must not skip the rest of the jump. */
const LONGEST_FRAME = 1 / 30;

/** A hyperspace jump under way. */
export class Warp {
    private age = 0;
    private swapped = false;
    private done = false;
    private readonly build: number;
    private readonly inside: number;

    constructor(
        private readonly options: WarpOptions,
        readonly fromHangar: boolean
    ) {
        const { build, hold } = fromHangar ? LAUNCH : JUMP;
        this.build = options.seconds * build;
        this.inside = options.seconds * (build + hold);
    }

    /** 0..1 of the build-up, then 1. */
    get building(): number {
        return Math.min(1, this.age / this.build);
    }

    /** How far the launch out of the hangar has come; see `hangarLaunchPose`. */
    get launch(): number {
        return this.fromHangar ? this.building * LAUNCH_AT_CLOSE : 0;
    }

    get swappedOver(): boolean {
        return this.swapped;
    }

    /** 0..1 how deep in the tunnel the ship is. */
    get depth(): number {
        const { age, build, inside } = this;
        if (age < build) {
            if (!this.fromHangar) return (age / build) ** 2.2;
            const past = this.launch - HANGAR_LAUNCH_CROSSING;
            return Math.max(0, past / (LAUNCH_AT_CLOSE - HANGAR_LAUNCH_CROSSING)) ** 2.2;
        }
        if (age < inside) return 1;
        return Math.max(0, 1 - (age - inside) / (this.options.seconds - inside)) ** 1.6;
    }

    /** Moves the jump on. Tells when the way out opens and when it is over. */
    step(realDt: number): { opening: boolean; over: boolean } {
        const before = this.age;
        this.age += Math.min(realDt, LONGEST_FRAME);
        const { seconds, onSwap, onDone } = this.options;
        if (!this.swapped && this.age >= this.build + (this.inside - this.build) * SWAP_AT) {
            this.swapped = true;
            onSwap();
        }
        if (this.age >= seconds && !this.done) {
            this.done = true;
            onDone();
        }
        return {
            opening: before < this.inside && this.age >= this.inside,
            over: this.done,
        };
    }
}
