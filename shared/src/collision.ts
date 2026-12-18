/** Axis-aligned box collision world with a uniform-grid broadphase. Deterministic and allocation-free in queries. */

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

const CELL = 4;

export class CollisionWorld {
  private readonly grid = new Map<number, number[]>();
  private readonly stamp: Uint32Array;
  private stampId = 0;
  private readonly scratch: number[] = [];

  constructor(readonly boxes: AABB[]) {
    this.stamp = new Uint32Array(boxes.length);
    boxes.forEach((b, i) => {
      for (let cx = Math.floor(b.minX / CELL); cx <= Math.floor(b.maxX / CELL); cx++) {
        for (let cz = Math.floor(b.minZ / CELL); cz <= Math.floor(b.maxZ / CELL); cz++) {
          const k = key(cx, cz);
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(i);
        }
      }
    });
  }

  /** Indices of boxes whose grid cells touch the XZ rectangle. Returned array is reused. */
  candidates(minX: number, minZ: number, maxX: number, maxZ: number): number[] {
    const out = this.scratch;
    out.length = 0;
    this.stampId = (this.stampId + 1) >>> 0;
    if (this.stampId === 0) {
      this.stamp.fill(0);
      this.stampId = 1;
    }
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++) {
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const list = this.grid.get(key(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] !== this.stampId) {
            this.stamp[i] = this.stampId;
            out.push(i);
          }
        }
      }
    }
    return out;
  }

  /** True if the given box overlaps any solid box (touching faces do not count). */
  overlaps(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): boolean {
    for (const i of this.candidates(minX, minZ, maxX, maxZ)) {
      const b = this.boxes[i];
      if (b.maxX > minX && b.minX < maxX && b.maxY > minY && b.minY < maxY && b.maxZ > minZ && b.minZ < maxZ)
        return true;
    }
    return false;
  }

  /** Highest top among boxes overlapping the region, or -Infinity. */
  maxTop(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): number {
    let top = -Infinity;
    for (const i of this.candidates(minX, minZ, maxX, maxZ)) {
      const b = this.boxes[i];
      if (b.maxX > minX && b.minX < maxX && b.maxY > minY && b.minY < maxY && b.maxZ > minZ && b.minZ < maxZ)
        if (b.maxY > top) top = b.maxY;
    }
    return top;
  }

  /** Lowest bottom among boxes overlapping the region, or +Infinity. */
  minBottom(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): number {
    let bottom = Infinity;
    for (const i of this.candidates(minX, minZ, maxX, maxZ)) {
      const b = this.boxes[i];
      if (b.maxX > minX && b.minX < maxX && b.maxY > minY && b.minY < maxY && b.maxZ > minZ && b.minZ < maxZ)
        if (b.minY < bottom) bottom = b.minY;
    }
    return bottom;
  }
}

function key(cx: number, cz: number): number {
  return (cx + 512) * 1024 + (cz + 512);
}
