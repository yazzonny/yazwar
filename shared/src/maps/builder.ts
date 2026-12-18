import type { GameMap, MapBox, MapLight, MapProp, MapSpawn, MapZone, Vec3 } from './types.js';

/** Helper for authoring maps in code with concise calls. All coordinates in metres, Y up. */
export class MapBuilder {
  readonly boxes: MapBox[] = [];
  readonly props: MapProp[] = [];
  readonly lights: MapLight[] = [];
  readonly callouts: MapZone[] = [];

  /** Box from two opposite corners. */
  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    mat: string,
    collide = true,
  ): this {
    this.boxes.push({
      min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
      max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
      mat,
      collide,
    });
    return this;
  }

  /** Box from centre (x, z), base y, and size. */
  block(x: number, y: number, z: number, w: number, h: number, d: number, mat: string, collide = true): this {
    return this.box(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, mat, collide);
  }

  /** Flat floor slab whose top surface is at `top`. */
  floor(x0: number, z0: number, x1: number, z1: number, top: number, mat: string, thick = 0.4): this {
    return this.box(x0, top - thick, z0, x1, top, z1, mat);
  }

  /** Wall along X (from x0 to x1 at z), thickness t, with optional gaps [from, to] along X. */
  wallX(
    x0: number,
    x1: number,
    z: number,
    y0: number,
    y1: number,
    mat: string,
    t = 0.4,
    gaps: [number, number][] = [],
  ): this {
    for (const [a, b] of splitByGaps(x0, x1, gaps)) this.box(a, y0, z - t / 2, b, y1, z + t / 2, mat);
    return this;
  }

  /** Wall along Z (from z0 to z1 at x). */
  wallZ(
    z0: number,
    z1: number,
    x: number,
    y0: number,
    y1: number,
    mat: string,
    t = 0.4,
    gaps: [number, number][] = [],
  ): this {
    for (const [a, b] of splitByGaps(z0, z1, gaps)) this.box(x - t / 2, y0, a, x + t / 2, y1, b, mat);
    return this;
  }

  /**
   * Straight staircase rising from y0 to y1 inside the rectangle, climbing toward `dir`.
   * Steps are solid blocks down to y0 so there is nothing to fall through.
   */
  stairs(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y0: number,
    y1: number,
    dir: '+x' | '-x' | '+z' | '-z',
    mat: string,
  ): this {
    const rise = y1 - y0;
    const n = Math.max(1, Math.ceil(rise / 0.3));
    const along = dir === '+x' || dir === '-x' ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
    const run = along / n;
    const lx = Math.min(x0, x1);
    const hx = Math.max(x0, x1);
    const lz = Math.min(z0, z1);
    const hz = Math.max(z0, z1);
    for (let i = 0; i < n; i++) {
      const top = y0 + (rise * (i + 1)) / n;
      const a = i * run;
      const b = along; // each step extends to the top so the underside is solid
      if (dir === '+x') this.box(lx + a, y0, lz, lx + b, top, hz, mat);
      if (dir === '-x') this.box(hx - b, y0, lz, hx - a, top, hz, mat);
      if (dir === '+z') this.box(lx, y0, lz + a, hx, top, lz + b, mat);
      if (dir === '-z') this.box(lx, y0, hz - b, hx, top, hz - a, mat);
    }
    return this;
  }

  /** Railing / balustrade: a thin solid strip (1.05 m tall) along a line at height y. */
  rail(x0: number, z0: number, x1: number, z1: number, y: number, mat: string, h = 1.05): this {
    const t = 0.08;
    if (Math.abs(x1 - x0) >= Math.abs(z1 - z0)) this.box(x0, y, z0 - t / 2, x1, y + h, z0 + t / 2, mat);
    else this.box(x0 - t / 2, y, z0, x0 + t / 2, y + h, z1, mat);
    return this;
  }

  /** Stack of crates. */
  crate(x: number, z: number, size: number, mat: string, y = 0, stack = 1): this {
    for (let i = 0; i < stack; i++) this.block(x, y + i * size, z, size, size, size, mat);
    return this;
  }

  prop(
    kind: string,
    x: number,
    y: number,
    z: number,
    rot = 0,
    scale = 1,
    extra: { size?: Vec3; variant?: number } = {},
  ): this {
    this.props.push({ kind, pos: [x, y, z], rot, scale, ...extra });
    return this;
  }

  light(x: number, y: number, z: number, color: number, intensity: number, distance: number): this {
    this.lights.push({ pos: [x, y, z], color, intensity, distance });
    return this;
  }

  callout(
    id: string,
    ar: string,
    en: string,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y0 = -5,
    y1 = 20,
  ): this {
    this.callouts.push(zone(id, ar, en, x0, z0, x1, z1, y0, y1));
    return this;
  }
}

export function zone(
  id: string,
  ar: string,
  en: string,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y0 = -5,
  y1 = 20,
): MapZone {
  return {
    id,
    ar,
    en,
    min: [Math.min(x0, x1), y0, Math.min(z0, z1)],
    max: [Math.max(x0, x1), y1, Math.max(z0, z1)],
  };
}

/** Six spawn points in a 3x2 grid around (x, z), all facing `yaw`. */
export function spawnGrid(x: number, y: number, z: number, yaw: number, spacing = 2.2): MapSpawn[] {
  const out: MapSpawn[] = [];
  for (let r = 0; r < 2; r++)
    for (let c = -1; c <= 1; c++)
      out.push({ pos: [x + c * spacing, y, z + r * spacing * (yaw === 0 ? 1 : -1)] as Vec3, yaw });
  return out;
}

function splitByGaps(a: number, b: number, gaps: [number, number][]): [number, number][] {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const sorted = [...gaps].sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  let cur = lo;
  for (const [g0, g1] of sorted) {
    if (g0 > cur) out.push([cur, Math.min(g0, hi)]);
    cur = Math.max(cur, g1);
  }
  if (cur < hi) out.push([cur, hi]);
  return out;
}

export function finish(
  b: MapBuilder,
  meta: Omit<GameMap, 'boxes' | 'props' | 'lights' | 'callouts'>,
): GameMap {
  return { ...meta, boxes: b.boxes, props: b.props, lights: b.lights, callouts: b.callouts };
}
