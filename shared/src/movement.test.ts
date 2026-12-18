import { describe, expect, it } from 'vitest';
import { createMoveState, stepMovement } from './movement.js';
import { Btn } from './protocol.js';
import { INPUT_DT, RUN_SPEED, WALK_SPEED } from './constants.js';

const run = (buttons: number, steps: number, yaw = 0) => {
  const s = createMoveState();
  for (let i = 0; i < steps; i++) stepMovement(s, { seq: i, buttons, yaw, pitch: 0, slot: 0 }, INPUT_DT);
  return s;
};

describe('movement', () => {
  it('reaches but never exceeds run speed', () => {
    const s = run(Btn.Forward, 120);
    const speed = Math.hypot(s.vx, s.vz);
    expect(speed).toBeGreaterThan(RUN_SPEED * 0.95);
    expect(speed).toBeLessThanOrEqual(RUN_SPEED + 1e-6);
    expect(s.z).toBeLessThan(0); // forward = -Z
  });

  it('walk is slower than run', () => {
    const s = run(Btn.Forward | Btn.Walk, 120);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThanOrEqual(WALK_SPEED + 1e-6);
  });

  it('diagonal is not faster', () => {
    const s = run(Btn.Forward | Btn.Right, 120);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThanOrEqual(RUN_SPEED + 1e-6);
  });

  it('jump apex is about 1.1 m', () => {
    const s = createMoveState();
    let maxY = 0;
    for (let i = 0; i < 120; i++) {
      stepMovement(s, { seq: i, buttons: i === 0 ? Btn.Jump : 0, yaw: 0, pitch: 0, slot: 0 }, INPUT_DT);
      maxY = Math.max(maxY, s.y);
    }
    expect(maxY).toBeGreaterThan(1.0);
    expect(maxY).toBeLessThan(1.2);
    expect(s.onGround).toBe(true);
  });

  it('bunny hopping does not gain speed', () => {
    const s = createMoveState();
    let maxSpeed = 0;
    for (let i = 0; i < 600; i++) {
      stepMovement(
        s,
        { seq: i, buttons: Btn.Forward | Btn.Jump | Btn.Right, yaw: i * 0.01, pitch: 0, slot: 0 },
        INPUT_DT,
      );
      maxSpeed = Math.max(maxSpeed, Math.hypot(s.vx, s.vz));
    }
    expect(maxSpeed).toBeLessThanOrEqual(RUN_SPEED + 1e-6);
  });

  it('is deterministic', () => {
    const a = run(Btn.Forward | Btn.Left, 77, 0.7);
    const b = run(Btn.Forward | Btn.Left, 77, 0.7);
    expect(a).toEqual(b);
  });
});
