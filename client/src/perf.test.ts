import { describe, expect, it } from 'vitest';
import { MIN_SCALE, PerfScaler } from './perf';

/** Feed `seconds` of frames at a steady `fps`. */
function run(p: PerfScaler, fps: number, seconds: number, enabled = true): void {
  for (let i = 0; i < Math.round(fps * seconds); i++) p.tick(1 / fps, enabled);
}

describe('PerfScaler', () => {
  it('keeps full resolution when the game is smooth', () => {
    const p = new PerfScaler(() => {});
    run(p, 60, 20);
    expect(p.scale).toBe(1);
    expect(p.fps).toBeCloseTo(60, 0);
  });

  it('lowers resolution step by step when slow, never below the minimum', () => {
    const applied: number[] = [];
    const p = new PerfScaler((s) => applied.push(s));
    run(p, 30, 40);
    expect(applied[0]).toBe(0.9);
    expect(p.scale).toBeCloseTo(MIN_SCALE, 5);
  });

  it('raises resolution again once smooth, but not back to a level that was too slow', () => {
    const p = new PerfScaler(() => {});
    run(p, 30, 6); // drops to 0.9 after settling, then 0.8
    const low = p.scale;
    expect(low).toBeLessThan(1);
    run(p, 60, 12);
    expect(p.scale).toBeLessThanOrEqual(low); // failed level is blocked for 30 s
    run(p, 60, 60);
    expect(p.scale).toBe(1);
  });

  it('restores full resolution when turned off and ignores hidden-tab gaps', () => {
    const p = new PerfScaler(() => {});
    run(p, 20, 15);
    expect(p.scale).toBeLessThan(1);
    run(p, 20, 2, false);
    expect(p.scale).toBe(1);
    expect(p.tick(5, true)).toBe(false);
  });
});

describe('PerfScaler effect fallback', () => {
  it('switches off effects one by one when still slow at the smallest scale, and never more than 3', () => {
    const levels: number[] = [];
    const p = new PerfScaler(
      () => {},
      (l) => levels.push(l),
    );
    run(p, 20, 120);
    expect(p.scale).toBeCloseTo(MIN_SCALE, 5);
    expect(levels).toEqual([1, 2, 3]);
  });

  it('does not touch effects when the game is smooth', () => {
    const levels: number[] = [];
    const p = new PerfScaler(
      () => {},
      (l) => levels.push(l),
    );
    run(p, 60, 60);
    expect(levels).toEqual([]);
  });
});
