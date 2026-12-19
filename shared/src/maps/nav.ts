import type { CollisionWorld } from '../collision.js';
import { STEP_HEIGHT } from '../movement.js';
import { GRID, nodeKey, settle, walk, free, type ReachNode } from './reach.js';
import type { GameMap } from './types.js';

/**
 * Navigation graph for bots: the same 0.5 m walk/step/jump/fall grid the reachability check uses,
 * flattened into arrays, plus A* pathfinding and a nearest-node lookup.
 */
export interface NavGraph {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Neighbours of node i: edges[offset[i] .. offset[i+1]). Negative = needs a jump. */
  offset: Int32Array;
  edges: Int32Array;
  count: number;
  /** Spatial hash: cell -> node indices. */
  cells: Map<number, number[]>;
}

const CELL = 2;
const cellKey = (cx: number, cz: number) => (cx + 500) * 1000 + (cz + 500);

export function buildNavGraph(map: GameMap, w: CollisionWorld): NavGraph {
  const nodes: ReachNode[] = [];
  const index = new Map<string, number>();
  const adj: number[][] = [];
  const add = (n: ReachNode) => {
    const k = nodeKey(n);
    let i = index.get(k);
    if (i === undefined) {
      i = nodes.length;
      index.set(k, i);
      nodes.push(n);
      adj.push([]);
      queue.push(i);
    }
    return i;
  };
  const queue: number[] = [];
  for (const team of ['saqr', 'aqrab'] as const) {
    for (const s of map.spawns[team]) {
      const x = Math.round(s.pos[0] / GRID) * GRID;
      const z = Math.round(s.pos[2] / GRID) * GRID;
      const y = settle(w, x, s.pos[1] + 0.5, z);
      if (y !== null && free(w, x, y, z)) add({ x, y, z });
    }
  }
  const dirs = [
    [GRID, 0],
    [-GRID, 0],
    [0, GRID],
    [0, -GRID],
  ];
  while (queue.length) {
    const i = queue.pop() as number;
    const n = nodes[i];
    for (const [dx, dz] of dirs) {
      const m = walk(w, map.half, n, dx, dz);
      if (!m) continue;
      const j = add(m);
      const jump = m.y - n.y > STEP_HEIGHT + 0.01;
      adj[i].push(jump ? -(j + 1) : j + 1);
    }
  }
  const count = nodes.length;
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const z = new Float32Array(count);
  const offset = new Int32Array(count + 1);
  let total = 0;
  for (let i = 0; i < count; i++) {
    x[i] = nodes[i].x;
    y[i] = nodes[i].y;
    z[i] = nodes[i].z;
    offset[i] = total;
    total += adj[i].length;
  }
  offset[count] = total;
  const edges = new Int32Array(total);
  let k = 0;
  for (let i = 0; i < count; i++) for (const e of adj[i]) edges[k++] = e;
  const cells = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const ck = cellKey(Math.floor(x[i] / CELL), Math.floor(z[i] / CELL));
    let list = cells.get(ck);
    if (!list) cells.set(ck, (list = []));
    list.push(i);
  }
  return { x, y, z, offset, edges, count, cells };
}

/** Closest node to a point (prefers nodes at a similar height). -1 if none nearby. */
export function nearestNode(g: NavGraph, px: number, py: number, pz: number, radius = 4): number {
  let best = -1;
  let bd = Infinity;
  const r = Math.ceil(radius / CELL);
  const cx = Math.floor(px / CELL);
  const cz = Math.floor(pz / CELL);
  for (let i = -r; i <= r; i++)
    for (let j = -r; j <= r; j++) {
      const list = g.cells.get(cellKey(cx + i, cz + j));
      if (!list) continue;
      for (const n of list) {
        const dy = g.y[n] - py;
        const d = (g.x[n] - px) ** 2 + (g.z[n] - pz) ** 2 + dy * dy * 4;
        if (d < bd) {
          bd = d;
          best = n;
        }
      }
    }
  return best;
}

/** A* from node a to node b. Returns node indices (a..b) or null. */
export function findPath(g: NavGraph, a: number, b: number, maxExpand = 60000): number[] | null {
  if (a < 0 || b < 0) return null;
  if (a === b) return [a];
  const gScore = new Float32Array(g.count).fill(Infinity);
  const came = new Int32Array(g.count).fill(-1);
  const closed = new Uint8Array(g.count);
  const heap: number[] = [];
  const f: number[] = [];
  const h = (i: number) => Math.hypot(g.x[i] - g.x[b], g.z[i] - g.z[b]) + Math.abs(g.y[i] - g.y[b]);
  const push = (i: number, fi: number) => {
    heap.push(i);
    f.push(fi);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (f[p] <= f[c]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      [f[p], f[c]] = [f[c], f[p]];
      c = p;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const lastI = heap.pop() as number;
    const lastF = f.pop() as number;
    if (heap.length) {
      heap[0] = lastI;
      f[0] = lastF;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1;
        const r = l + 1;
        let m = c;
        if (l < heap.length && f[l] < f[m]) m = l;
        if (r < heap.length && f[r] < f[m]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        [f[m], f[c]] = [f[c], f[m]];
        c = m;
      }
    }
    return top;
  };
  gScore[a] = 0;
  push(a, h(a));
  let expanded = 0;
  while (heap.length) {
    const cur = pop();
    if (cur === b) {
      const path = [b];
      let c = b;
      while (came[c] !== -1) {
        c = came[c];
        path.push(c);
      }
      return path.reverse();
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (++expanded > maxExpand) return null;
    for (let k = g.offset[cur]; k < g.offset[cur + 1]; k++) {
      const e = g.edges[k];
      const n = Math.abs(e) - 1;
      if (closed[n]) continue;
      const cost = GRID * (e < 0 ? 2.5 : 1) + Math.abs(g.y[n] - g.y[cur]) * 0.5;
      const ng = gScore[cur] + cost;
      if (ng < gScore[n]) {
        gScore[n] = ng;
        came[n] = cur;
        push(n, ng + h(n));
      }
    }
  }
  return null;
}

/** Is the edge from node a to node b a jump? */
export function isJumpEdge(g: NavGraph, a: number, b: number): boolean {
  for (let k = g.offset[a]; k < g.offset[a + 1]; k++) if (g.edges[k] === -(b + 1)) return true;
  return false;
}
