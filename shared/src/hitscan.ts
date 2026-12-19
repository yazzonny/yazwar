import type { AABB } from './collision.js';
import { EYE_HEIGHT, PLAYER_CROUCH_HEIGHT, PLAYER_HEIGHT } from './constants.js';
import { MAX_PENETRATIONS, PENETRATION_DAMAGE_KEEP } from './weapons.js';

/** Server-side bullet tracing: world boxes with wall penetration, then player hitboxes. */

export type HitPart = 'head' | 'chest' | 'arms' | 'stomach' | 'legs';
export type P3 = [number, number, number];

export interface HitTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  crouch: boolean;
  /** Facing (radians, 0 = looking down -Z). Hitboxes turn with the body. */
  yaw?: number;
}

export interface TraceHit {
  id: number;
  part: HitPart;
  dist: number;
  point: P3;
  /** Damage factor left after walls (1 = clean). */
  factor: number;
}

export interface Impact {
  point: P3;
  normal: P3;
}

export interface TraceResult {
  hit: TraceHit | null;
  impacts: Impact[];
  end: P3;
}

/** How far the body drops when crouching (matches the collision height and the 3D model). */
export const CROUCH_DROP = PLAYER_HEIGHT - PLAYER_CROUCH_HEIGHT;

export function eyeHeight(crouch: boolean): number {
  return crouch ? EYE_HEIGHT - CROUCH_DROP : EYE_HEIGHT;
}

/**
 * Hitboxes in the player's own frame (facing -Z, feet at 0), shaped like the character model in its
 * firing stance: [part, minX, maxX, minY, maxY, minZ, maxZ].
 */
const STAND: [HitPart, number, number, number, number, number, number][] = [
  ['head', -0.115, 0.115, 1.53, 1.84, -0.13, 0.12],
  ['chest', -0.23, 0.23, 1.13, 1.53, -0.15, 0.15],
  ['arms', -0.27, 0.2, 1.22, 1.44, -0.56, -0.15],
  ['stomach', -0.2, 0.2, 0.87, 1.13, -0.13, 0.13],
  ['legs', -0.22, 0.22, 0.0, 0.87, -0.15, 0.15],
];
/** Crouched: upper body drops by CROUCH_DROP, thighs come forward. */
const CROUCH: [HitPart, number, number, number, number, number, number][] = [
  ...STAND.filter((p) => p[0] !== 'legs').map(
    ([part, x0, x1, y0, y1, z0, z1]) =>
      [part, x0, x1, y0 - CROUCH_DROP, y1 - CROUCH_DROP, z0, z1] as [
        HitPart,
        number,
        number,
        number,
        number,
        number,
        number,
      ],
  ),
  ['legs', -0.22, 0.22, 0.0, 0.3, -0.42, 0.18],
];

/** Hitboxes in the target's local frame (use with `toLocal`). */
export function localHitboxes(crouch: boolean): { part: HitPart; box: AABB }[] {
  return (crouch ? CROUCH : STAND).map(([part, minX, maxX, minY, maxY, minZ, maxZ]) => ({
    part,
    box: { minX, maxX, minY, maxY, minZ, maxZ },
  }));
}

/** World-space boxes (for debugging/drawing; only exact when yaw is 0). */
export function hitboxes(t: HitTarget): { part: HitPart; box: AABB }[] {
  return localHitboxes(t.crouch).map(({ part, box }) => ({
    part,
    box: {
      minX: t.x + box.minX,
      maxX: t.x + box.maxX,
      minY: t.y + box.minY,
      maxY: t.y + box.maxY,
      minZ: t.z + box.minZ,
      maxZ: t.z + box.maxZ,
    },
  }));
}

/** Ray origin/direction expressed in a target's local frame (undo position and yaw). */
function toLocal(t: HitTarget, o: P3, d: P3): [P3, P3] {
  const yaw = t.yaw ?? 0;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const ox = o[0] - t.x;
  const oy = o[1] - t.y;
  const oz = o[2] - t.z;
  // inverse rotation about Y by yaw
  return [
    [ox * c - oz * s, oy, ox * s + oz * c],
    [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c],
  ];
}

/** Slab test. Returns [tEnter, tExit, axis of entry (0..2), sign] or null. */
export function rayBox(o: P3, d: P3, b: AABB, maxT: number): [number, number, number, number] | null {
  let t0 = 0;
  let t1 = maxT;
  let axis = -1;
  let sign = 0;
  const mins = [b.minX, b.minY, b.minZ];
  const maxs = [b.maxX, b.maxY, b.maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < mins[i] || o[i] > maxs[i]) return null;
      continue;
    }
    const inv = 1 / d[i];
    let a = (mins[i] - o[i]) * inv;
    let c = (maxs[i] - o[i]) * inv;
    let s = -1;
    if (a > c) {
      [a, c] = [c, a];
      s = 1;
    }
    if (a > t0) {
      t0 = a;
      axis = i;
      sign = s;
    }
    if (c < t1) t1 = c;
    if (t0 > t1) return null;
  }
  return [t0, t1, axis, sign];
}

const at = (o: P3, d: P3, t: number): P3 => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];

/**
 * Trace one bullet. Walls thinner than `penetration` metres are passed (max MAX_PENETRATIONS),
 * each costing damage. The first player hitbox reached is the hit. `skip` ids are ignored (shooter, teammates).
 */
export function traceBullet(
  o: P3,
  d: P3,
  range: number,
  boxes: readonly AABB[],
  targets: readonly HitTarget[],
  penetration: number,
  skip: (id: number) => boolean,
): TraceResult {
  // obstacles along the ray, merged when touching
  const segs: { t0: number; t1: number; n: P3 }[] = [];
  for (const b of boxes) {
    const r = rayBox(o, d, b, range);
    if (!r) continue;
    const n: P3 = [0, 0, 0];
    if (r[2] >= 0) n[r[2]] = r[3];
    segs.push({ t0: r[0], t1: r[1], n });
  }
  segs.sort((a, b) => a.t0 - b.t0);
  const merged: typeof segs = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && s.t0 <= last.t1 + 0.02) last.t1 = Math.max(last.t1, s.t1);
    else merged.push({ ...s });
  }

  // nearest hitbox per target
  let best: { id: number; part: HitPart; t: number } | null = null;
  for (const tg of targets) {
    if (skip(tg.id)) continue;
    const [lo, ld] = toLocal(tg, o, d);
    for (const { part, box } of localHitboxes(tg.crouch)) {
      const r = rayBox(lo, ld, box, range);
      if (r && (!best || r[0] < best.t)) best = { id: tg.id, part, t: r[0] };
    }
  }

  const impacts: Impact[] = [];
  let factor = 1;
  let pens = 0;
  for (const s of merged) {
    if (best && best.t < s.t0) break;
    impacts.push({ point: at(o, d, s.t0), normal: s.n });
    const thick = s.t1 - s.t0;
    if (penetration > 0 && thick <= penetration && pens < MAX_PENETRATIONS && s.t1 < range) {
      pens++;
      factor *= PENETRATION_DAMAGE_KEEP;
      impacts.push({ point: at(o, d, s.t1), normal: [-d[0], -d[1], -d[2]] });
      continue;
    }
    return { hit: null, impacts, end: at(o, d, s.t0) };
  }
  if (best)
    return {
      hit: { id: best.id, part: best.part, dist: best.t, point: at(o, d, best.t), factor },
      impacts,
      end: at(o, d, best.t),
    };
  return { hit: null, impacts, end: at(o, d, range) };
}
