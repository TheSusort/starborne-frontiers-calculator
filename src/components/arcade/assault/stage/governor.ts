/** Share of the picture's own resolution drawn at each step, along each side. Never more than all
 *  of it: a sharper one doubles the graphics card's power draw for next to no visible gain. */
export const SCALES = [1, 0.87, 0.76, 0.66, 0.58, 0.5] as const;
/** The step that draws the picture at its own resolution. */
export const FULL_STEP = 0;

/** Frames judged together. */
const WINDOW = 40;
/** A frame this long is a hitch or a pause, not the picture's price, unless this many come in a
 *  row. */
const HITCH = 0.1;
const HITCHES = 6;
/** Share by which frames may run over the display's interval before they count as late. */
const SLACK = 1.12;
/** A change of resolution that moves the frame time by less than this share did nothing. */
const FELT = 0.04;
const TARGET = 1 / 60;
/** Displays faster than 60 Hz are only kept up with down to this step; below it 60 will do. */
const FAST_STEP = 2;
/** Calm seconds before a sharper picture is tried, and the most that wait grows to. */
const TRY_AFTER = 6;
const TRY_AFTER_MOST = 90;
/** Seconds the resolution is left alone after it proved not to be what holds frames up. */
const LOCKED = 60;
/** Calm seconds at full resolution, and late ones at the coarsest, after which the scenery's
 *  own detail should change. */
const RICHER_AFTER = 20;
const PLAINER_AFTER = 5;

/**
 * Finds the resolution a device can draw in time. It judges the mean of a window of frames, cuts
 * the resolution when they come late, tries a sharper picture after a calm while, and takes back
 * whatever change did not pay: a display that runs at 30, 90 or 144 Hz is not a slow device.
 */
export class Governor {
    private readonly frames: number[] = [];
    private time = 0;
    /** Seconds between two frames when nothing is late. */
    private interval = TARGET;
    private calm = 0;
    private wait = TRY_AFTER;
    private lockedUntil = 0;
    private trial: { sharper: boolean; from: number; mean: number } | null = null;
    /** The window after a sharper picture is tried: frames already queued hide its price. */
    private settling = false;
    /** Cuts in a row that did nothing, and the step they started from. */
    private futile = 0;
    private origin: number;
    private late = 0;
    private rich = 0;
    private hitches = 0;

    /** `step` indexes `SCALES`; it never goes coarser than `coarsest`. */
    constructor(
        public step: number = FULL_STEP,
        private readonly coarsest: number = SCALES.length - 1
    ) {
        this.origin = step;
    }

    get scale(): number {
        return SCALES[this.step];
    }

    /** Whether the scenery should be built richer (1) or plainer (-1), as resolution alone has
     *  not found the device's measure. Asking counts as doing it. */
    heed(): -1 | 0 | 1 {
        const wish = this.late > PLAINER_AFTER ? -1 : this.rich > RICHER_AFTER ? 1 : 0;
        this.late = 0;
        this.rich = 0;
        return wish;
    }

    /** Forgets the window, after frames that say nothing about the picture. */
    skip(): void {
        this.frames.length = 0;
    }

    /** Takes in one frame's seconds. True when `step` has changed. */
    frame(seconds: number): boolean {
        this.time += seconds;
        if (seconds <= 0) return false;
        this.hitches = seconds >= HITCH ? this.hitches + 1 : 0;
        if (this.hitches > 0 && this.hitches < HITCHES) return false;
        this.frames.push(seconds);
        if (this.frames.length < WINDOW) return false;
        const sorted = this.frames.sort((a, b) => a - b).slice(2, -2);
        const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
        this.frames.length = 0;
        if (this.settling) {
            this.settling = false;
            return false;
        }
        const was = this.step;
        this.judge(mean);
        return this.step !== was;
    }

    private judge(mean: number): void {
        if (this.trial) {
            const { sharper, from, mean: before } = this.trial;
            this.trial = null;
            if (sharper && mean > before * (1 + FELT) && mean > this.allowed(from)) {
                this.step = from;
                this.wait = Math.min(TRY_AFTER_MOST, this.wait * 2);
                this.calm = 0;
                return;
            }
            if (!sharper) {
                if (mean < before * (1 - FELT)) this.futile = 0;
                else if (++this.futile >= 2) {
                    // Something else sets the pace: the display, a cap, the processor.
                    this.step = this.origin;
                    this.futile = 0;
                    this.interval = mean;
                    this.lockedUntil = this.time + LOCKED;
                    return;
                }
            }
        }
        if (mean < this.interval * (1 - FELT)) this.interval = mean;
        const seconds = WINDOW * mean;
        if (mean > this.allowed(this.step)) {
            this.calm = 0;
            this.rich = 0;
            if (this.step === this.coarsest) this.late += seconds;
            if (this.time < this.lockedUntil || this.step >= this.coarsest) return;
            if (this.futile === 0) this.origin = this.step;
            this.trial = { sharper: false, from: this.step, mean };
            const cut = mean > this.allowed(this.step) * 1.5 ? 2 : 1;
            this.step = Math.min(this.coarsest, this.step + cut);
            return;
        }
        this.late = 0;
        this.futile = 0;
        this.calm += seconds;
        if (this.step === FULL_STEP) this.rich += seconds;
        if (this.calm <= this.wait || this.step === FULL_STEP) return;
        this.trial = { sharper: true, from: this.step, mean };
        this.settling = true;
        this.step--;
        this.calm = 0;
    }

    /** The longest mean frame that is in time at a step. */
    private allowed(step: number): number {
        const interval = step < FAST_STEP ? this.interval : Math.max(this.interval, TARGET);
        return interval * SLACK;
    }
}
