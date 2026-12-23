/**
 * Keeps the game moving. Realism comes first: everything is drawn at its best, and only when the machine cannot reach
 * 30 images per second does the picture lose pixels, a little at a time, until it does.
 */

/** Seconds per image that are too many, and few enough to try again with more pixels. */
const TOO_SLOW = 1 / 28;
const EASY = 1 / 45;
/** Seconds that a measure lasts, and share of its images, the longest ones, that are only a hitch. */
const SPAN = 1.5;
const HITCHES = 0.12;
const STEPS = [1, 0.85, 0.72, 0.6, 0.5] as const;

export class Pace {
  private step = 0;
  private images: number[] = [];
  private seconds = 0;
  /** Measures in a row in which there was time to spare, and how many it takes to trust them. */
  private easy = 0;
  private patience = 4;

  /** Share of the pixels per side that are drawn. */
  get share(): number {
    return STEPS[this.step];
  }

  /** The game was loading or hidden: what was being measured is worth nothing. */
  forget(): void {
    this.images.length = this.seconds = this.easy = 0;
  }

  /** Takes note of how long an image took. True if the share has changed. */
  note(seconds: number): boolean {
    this.images.push(seconds);
    this.seconds += seconds;
    if (this.seconds < SPAN) return false;
    // A new neighbourhood or a material used for the first time stop the game for an instant: that isn't its pace.
    const usual = this.images.sort((a, b) => a - b).slice(0, Math.ceil(this.images.length * (1 - HITCHES)));
    const mean = usual.reduce((sum, one) => sum + one, 0) / usual.length;
    this.images.length = this.seconds = 0;
    if (mean > TOO_SLOW) {
      this.easy = 0;
      if (this.step === STEPS.length - 1) return false;
      this.step += 1;
      // If more pixels were too many, it takes longer to try them again.
      this.patience = Math.min(this.patience * 2, 64);
      return true;
    }
    this.easy = mean < EASY ? this.easy + 1 : 0;
    if (this.easy < this.patience || this.step === 0) return false;
    this.easy = 0;
    this.step -= 1;
    return true;
  }
}
