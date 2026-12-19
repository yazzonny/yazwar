import { describe, expect, it } from 'vitest';
import { CollisionWorld, type AABB } from './collision.js';
import { INPUT_DT } from './constants.js';
import { createMoveState, stepMovement } from './movement.js';
import { Btn } from './protocol.js';

const box = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): AABB => ({
  minX,
  minY,
  minZ,
  maxX,
  maxY,
  maxZ,
});
const floor = box(-50, -1, -50, 50, 0, 50);

function walk(world: CollisionWorld, buttons: number, steps: number, x = 0, z = 0, y = 0) {
  const s = createMoveState(x, z, y);
  for (let i = 0; i < steps; i++)
    stepMovement(s, { seq: i, buttons, yaw: 0, pitch: 0, slot: 0 }, INPUT_DT, world);
  return s;
}

describe('collision movement', () => {
  it('stands on the floor', () => {
    const s = walk(new CollisionWorld([floor]), 0, 60, 0, 0, 2);
    expect(s.y).toBeCloseTo(0, 5);
    expect(s.onGround).toBe(true);
  });

  it('a wall stops the player', () => {
    const wall = box(-5, 0, -5.2, 5, 3, -5);
    const s = walk(new CollisionWorld([floor, wall]), Btn.Forward, 180);
    expect(s.z).toBeGreaterThanOrEqual(-5 + 0.39);
    expect(s.z).toBeLessThan(-4.5);
  });

  it('walks up a staircase but not up a 1 m ledge', () => {
    const steps: AABB[] = [];
    for (let i = 0; i < 10; i++) steps.push(box(-2, 0, -7, 2, (i + 1) * 0.3, -3 - i * 0.4));
    const up = walk(new CollisionWorld([floor, ...steps]), Btn.Forward, 72);
    expect(up.y).toBeCloseTo(3, 1);

    const ledge = box(-2, 0, -8, 2, 1, -3);
    const blocked = walk(new CollisionWorld([floor, ledge]), Btn.Forward, 180);
    expect(blocked.y).toBeCloseTo(0, 5);
    expect(blocked.z).toBeGreaterThan(-3);
  });

  it('can jump onto a 0.9 m crate', () => {
    const crate = box(-1, 0, -3, 1, 0.9, -1);
    const world = new CollisionWorld([floor, crate]);
    const s = createMoveState(0, 0.5);
    for (let i = 0; i < 90; i++) {
      const buttons = Btn.Forward | (i === 5 ? Btn.Jump : 0);
      stepMovement(s, { seq: i, buttons, yaw: 0, pitch: 0, slot: 0 }, INPUT_DT, world);
      if (s.z < -2) break;
    }
    expect(s.y).toBeCloseTo(0.9, 3);
  });

  it('hits its head on a low ceiling', () => {
    const ceiling = box(-5, 2.2, -5, 5, 3, 5);
    const s = createMoveState(0, 0);
    let maxY = 0;
    for (let i = 0; i < 60; i++) {
      stepMovement(
        s,
        { seq: i, buttons: i === 0 ? Btn.Jump : 0, yaw: 0, pitch: 0, slot: 0 },
        INPUT_DT,
        new CollisionWorld([floor, ceiling]),
      );
      maxY = Math.max(maxY, s.y);
    }
    expect(maxY + 1.8).toBeLessThanOrEqual(2.2 + 1e-6);
  });
});
