import { CROUCH_SPEED, PLAYER_RADIUS, RUN_SPEED, WALK_SPEED } from './constants.js';
import { Btn, type InputCmd } from './protocol.js';

/** Mutable kinematic state of a player. Deterministic so client prediction matches the server. */
export interface MoveState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  onGround: boolean;
}

export const GRAVITY = 20;
/** Jump velocity giving roughly 1.1 m apex: v = sqrt(2 g h). */
export const JUMP_VELOCITY = Math.sqrt(2 * GRAVITY * 1.1);
const GROUND_ACCEL = 60;
const AIR_ACCEL = 8;
const FRICTION = 10;

/** Temporary flat arena bounds until real map collision arrives in phase 2. */
export const ARENA_HALF = 40;

export function createMoveState(x = 0, z = 0): MoveState {
  return { x, y: 0, z, vx: 0, vy: 0, vz: 0, onGround: true };
}

/**
 * Advance one fixed step. Forward is -Z when yaw = 0 (Three.js convention).
 * Pure function of (state, cmd, dt) so client and server agree.
 */
export function stepMovement(s: MoveState, cmd: InputCmd, dt: number): void {
  const b = cmd.buttons;
  let fx = 0;
  let fz = 0;
  if (b & Btn.Forward) fz -= 1;
  if (b & Btn.Back) fz += 1;
  if (b & Btn.Left) fx -= 1;
  if (b & Btn.Right) fx += 1;

  const sin = Math.sin(cmd.yaw);
  const cos = Math.cos(cmd.yaw);
  // rotate local (fx, fz) by yaw around Y
  let wx = fx * cos + fz * sin;
  let wz = -fx * sin + fz * cos;
  const len = Math.hypot(wx, wz);
  if (len > 0) {
    wx /= len;
    wz /= len;
  }

  const maxSpeed = b & Btn.Crouch ? CROUCH_SPEED : b & Btn.Walk ? WALK_SPEED : RUN_SPEED;

  if (s.onGround) {
    // friction
    const speed = Math.hypot(s.vx, s.vz);
    if (speed > 0) {
      const drop = speed * FRICTION * dt;
      const k = Math.max(speed - drop, 0) / speed;
      s.vx *= k;
      s.vz *= k;
    }
    accelerate(s, wx, wz, maxSpeed, GROUND_ACCEL, dt);
    if (b & Btn.Jump) {
      s.vy = JUMP_VELOCITY;
      s.onGround = false;
    }
  } else {
    accelerate(s, wx, wz, maxSpeed, AIR_ACCEL, dt);
  }

  // Hard cap horizontal speed: no bunny-hopping gains.
  const h = Math.hypot(s.vx, s.vz);
  if (h > maxSpeed && s.onGround) {
    s.vx *= maxSpeed / h;
    s.vz *= maxSpeed / h;
  } else if (h > RUN_SPEED) {
    s.vx *= RUN_SPEED / h;
    s.vz *= RUN_SPEED / h;
  }

  if (!s.onGround) s.vy -= GRAVITY * dt;

  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;

  if (s.y <= 0) {
    s.y = 0;
    s.vy = 0;
    if (!s.onGround) {
      // landing: bleed speed so chained jumps never gain momentum
      s.vx *= 0.8;
      s.vz *= 0.8;
    }
    s.onGround = true;
  }

  const lim = ARENA_HALF - PLAYER_RADIUS;
  if (s.x > lim || s.x < -lim) {
    s.x = Math.max(-lim, Math.min(lim, s.x));
    s.vx = 0;
  }
  if (s.z > lim || s.z < -lim) {
    s.z = Math.max(-lim, Math.min(lim, s.z));
    s.vz = 0;
  }
}

function accelerate(
  s: MoveState,
  wx: number,
  wz: number,
  wishSpeed: number,
  accel: number,
  dt: number,
): void {
  if (wx === 0 && wz === 0) return;
  const current = s.vx * wx + s.vz * wz;
  const add = wishSpeed - current;
  if (add <= 0) return;
  const a = Math.min(accel * wishSpeed * dt, add);
  s.vx += a * wx;
  s.vz += a * wz;
}
