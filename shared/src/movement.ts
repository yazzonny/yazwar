import {
  CROUCH_SPEED,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  RUN_SPEED,
  WALK_SPEED,
} from './constants.js';
import type { CollisionWorld } from './collision.js';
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
  /** Crouched: shorter collision box and slower. */
  crouch: boolean;
}

/** Current collision height of a player. */
export function bodyHeight(s: MoveState): number {
  return s.crouch ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
}

export const GRAVITY = 20;
/** Jump velocity giving roughly 1.1 m apex: v = sqrt(2 g h). */
export const JUMP_VELOCITY = Math.sqrt(2 * GRAVITY * 1.1);
const GROUND_ACCEL = 60;
const AIR_ACCEL = 8;
const FRICTION = 10;

/** Fallback flat arena bounds used when no collision world is given (unit tests). */
export const ARENA_HALF = 40;
/** Highest ledge the player walks up without jumping (stairs, kerbs). */
export const STEP_HEIGHT = 0.45;
const SKIN = 0.001;

export function createMoveState(x = 0, z = 0, y = 0): MoveState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, onGround: true, crouch: false };
}

/**
 * Advance one fixed step. Forward is -Z when yaw = 0 (Three.js convention).
 * Pure function of (state, cmd, dt) so client and server agree.
 */
export function stepMovement(
  s: MoveState,
  cmd: InputCmd,
  dt: number,
  world?: CollisionWorld,
  speedMul = 1,
): void {
  const b = cmd.buttons;
  if (b & Btn.Crouch) s.crouch = true;
  else if (s.crouch) {
    // stand up only if there is head room
    const blocked = world?.overlaps(s.x - R, s.y + 0.01, s.z - R, s.x + R, s.y + H, s.z + R) ?? false;
    if (!blocked) s.crouch = false;
  }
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

  const maxSpeed = (s.crouch ? CROUCH_SPEED : b & Btn.Walk ? WALK_SPEED : RUN_SPEED) * speedMul;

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
  } else if (h > RUN_SPEED * speedMul) {
    s.vx *= (RUN_SPEED * speedMul) / h;
    s.vz *= (RUN_SPEED * speedMul) / h;
  }

  if (!s.onGround) s.vy -= GRAVITY * dt;

  if (world) {
    integrateWithWorld(s, dt, world);
    return;
  }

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

const R = PLAYER_RADIUS;
const H = PLAYER_HEIGHT;

/** Move axis by axis against the box world, with step-up for stairs and snap-down when walking off steps. */
function integrateWithWorld(s: MoveState, dt: number, w: CollisionWorld): void {
  const wasGround = s.onGround;
  const H = bodyHeight(s);

  // ---- horizontal X ----
  moveHorizontal(s, w, s.vx * dt, 0, wasGround, H);
  // ---- horizontal Z ----
  moveHorizontal(s, w, 0, s.vz * dt, wasGround, H);

  // ---- vertical ----
  const dy = s.vy * dt;
  if (dy > 0) {
    const ny = s.y + dy;
    const bottom = w.minBottom(s.x - R, s.y + H, s.z - R, s.x + R, ny + H, s.z + R);
    if (bottom !== Infinity) {
      s.y = bottom - H - SKIN;
      s.vy = 0;
    } else s.y = ny;
    s.onGround = false;
    return;
  }

  const probe = wasGround ? Math.max(-dy, STEP_HEIGHT) : -dy;
  const top = w.maxTop(s.x - R, s.y - probe - SKIN, s.z - R, s.x + R, s.y + 0.0005, s.z + R);
  if (top !== -Infinity && (wasGround || s.vy <= 0)) {
    s.y = top;
    if (!wasGround) {
      s.vx *= 0.8;
      s.vz *= 0.8;
    }
    s.vy = 0;
    s.onGround = true;
  } else {
    s.y += dy;
    s.onGround = false;
  }

  // Safety net: fell out of the world.
  if (s.y < -30) {
    s.x = 0;
    s.z = 0;
    s.y = 5;
    s.vx = s.vy = s.vz = 0;
  }
}

function moveHorizontal(
  s: MoveState,
  w: CollisionWorld,
  dx: number,
  dz: number,
  canStep: boolean,
  H: number,
): void {
  if (dx === 0 && dz === 0) return;
  const nx = s.x + dx;
  const nz = s.z + dz;
  if (!w.overlaps(nx - R, s.y, nz - R, nx + R, s.y + H, nz + R)) {
    s.x = nx;
    s.z = nz;
    return;
  }
  if (canStep) {
    const top = w.maxTop(nx - R, s.y, nz - R, nx + R, s.y + STEP_HEIGHT + SKIN, nz + R);
    if (top - s.y <= STEP_HEIGHT && !w.overlaps(nx - R, top + SKIN, nz - R, nx + R, top + SKIN + H, nz + R)) {
      s.x = nx;
      s.z = nz;
      s.y = top;
      return;
    }
  }
  // Blocked: slide to contact by halving the step a few times.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    const tx = s.x + dx * mid;
    const tz = s.z + dz * mid;
    if (w.overlaps(tx - R, s.y, tz - R, tx + R, s.y + H, tz + R)) hi = mid;
    else lo = mid;
  }
  s.x += dx * lo;
  s.z += dz * lo;
  if (dx !== 0) s.vx = 0;
  if (dz !== 0) s.vz = 0;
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
