/**
 * Frame-rate watcher with automatic render scale.
 *
 * Every second it measures the average FPS. When the game runs below ~50 FPS it lowers the render
 * resolution a step (down to 55 %), and when it has stayed smooth for a while it raises it again.
 * A level that was too slow is not retried for 30 s, so the scale does not bounce up and down.
 */
export const MIN_SCALE = 0.55;
const STEP = 0.1;
const LOW_FPS = 50;
const GOOD_FPS = 57;

export class PerfScaler {
  /** Fraction of the device pixel ratio actually rendered (1 = full resolution). */
  scale = 1;
  /** Last measured frames per second. */
  fps = 60;
  private frames = 0;
  private time = 0;
  private goodSeconds = 0;
  private settle = 3; // ignore the first seconds (map load, shader compile)
  private failedAt = Infinity;
  private failedTime = 0;

  /** How many heavy effects were switched off (0 = none). Only goes up, so the picture never flickers. */
  degraded = 0;
  private slowAtMin = 0;

  /**
   * `apply` sets the render scale; `degrade(level)` switches off the next heavy effect when the game is
   * still slow at the smallest scale (1 = ambient occlusion, 2 = shadows, 3 = glow).
   */
  constructor(
    private readonly apply: (scale: number) => void,
    private readonly degrade: (level: number) => void = () => {},
    private readonly maxDegrade = 3,
  ) {}

  /** Call once per rendered frame with the real (unclamped) frame time. Returns true when fps updated. */
  tick(rawDt: number, enabled: boolean): boolean {
    if (rawDt > 1) return false; // tab was hidden: not a real frame time
    this.frames++;
    this.time += rawDt;
    if (this.time < 1) return false;
    this.fps = this.frames / this.time;
    this.frames = 0;
    this.time = 0;
    if (this.failedTime > 0) this.failedTime--;
    else this.failedAt = Infinity;

    if (!enabled) {
      if (this.scale !== 1) this.set(1);
      return true;
    }
    if (this.settle > 0) {
      this.settle--;
      return true;
    }
    if (this.fps < LOW_FPS && this.scale <= MIN_SCALE + 1e-3) {
      // smallest resolution and still slow for 3 s: switch off the next effect
      if (++this.slowAtMin >= 3 && this.degraded < this.maxDegrade) {
        this.degraded++;
        this.degrade(this.degraded);
        this.slowAtMin = 0;
        this.settle = 2;
      }
      return true;
    }
    this.slowAtMin = 0;
    if (this.fps < LOW_FPS && this.scale > MIN_SCALE + 1e-3) {
      this.failedAt = this.scale;
      this.failedTime = 30;
      this.set(Math.max(MIN_SCALE, this.scale - STEP));
      this.goodSeconds = 0;
      this.settle = 1; // let the new size take effect before judging it
    } else if (this.fps >= GOOD_FPS && this.scale < 1) {
      this.goodSeconds++;
      const next = Math.min(1, this.scale + STEP);
      if (this.goodSeconds >= 5 && next < this.failedAt - 1e-3) {
        this.set(next);
        this.goodSeconds = 0;
        this.settle = 1;
      }
    } else {
      this.goodSeconds = 0;
    }
    return true;
  }

  private set(scale: number): void {
    this.scale = Math.round(scale * 100) / 100;
    this.apply(this.scale);
  }
}
