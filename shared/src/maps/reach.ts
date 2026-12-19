import type { CollisionWorld } from '../collision.js';
import { PLAYER_HEIGHT, PLAYER_RADIUS } from '../constants.js';
import { STEP_HEIGHT } from '../movement.js';
import type { GameMap, MapZone } from './types.js';

/**
 * Reachability analysis on a 0.5 m grid using the real collision rules:
 * walk, step up (<= STEP_HEIGHT), jump up ledges (<= 1.0 m) and fall down.
 */

export const GRID = 0.5;
const R = PLAYER_RADIUS;
const H = PLAYER_HEIGHT;
const JUMP_LEDGE = 1.0;
const SKIN = 0.001;

export interface ReachNode {
  x: number;
  y: number;
  z: number;
}

export interface ReachReport {
  reached: number;
  spawnsOk: { saqr: boolean[]; aqrab: boolean[] };
  siteNodes: { A: number; B: number };
  /** Nodes you can get into but never get back to the spawns from. */
  trapped: ReachNode[];
  badSpawns: string[];
}

export function free(w: CollisionWorld, x: number, y: number, z: number): boolean {
  return !w.overlaps(x - R, y + SKIN, z - R, x + R, y + H, z + R);
}

/** Drop straight down to the floor below; null if there is none. */
export function settle(w: CollisionWorld, x: number, y: number, z: number): number | null {
  const top = w.maxTop(x - R, -60, z - R, x + R, y + 0.0005, z + R);
  return top === -Infinity ? null : top;
}

export function walk(
  w: CollisionWorld,
  half: number,
  n: ReachNode,
  dx: number,
  dz: number,
): ReachNode | null {
  const nx = n.x + dx;
  const nz = n.z + dz;
  if (Math.abs(nx) > half - R || Math.abs(nz) > half - R) return null;
  let y: number | null = null;
  if (free(w, nx, n.y, nz)) y = n.y;
  else {
    const top = w.maxTop(nx - R, n.y, nz - R, nx + R, n.y + JUMP_LEDGE + SKIN, nz + R);
    const canReach =
      top - n.y <= STEP_HEIGHT || (top - n.y <= JUMP_LEDGE && free(w, n.x, n.y + JUMP_LEDGE, n.z));
    if (canReach && free(w, nx, top, nz)) y = top;
  }
  if (y === null) return null;
  const landed = settle(w, nx, y, nz);
  if (landed === null) return null;
  return { x: nx, y: landed, z: nz };
}

export const nodeKey = (n: ReachNode) =>
  `${Math.round(n.x / GRID)},${Math.round(n.z / GRID)},${Math.round(n.y * 20)}`;

function inZone(n: ReachNode, zn: MapZone): boolean {
  return (
    n.x >= zn.min[0] &&
    n.x <= zn.max[0] &&
    n.z >= zn.min[2] &&
    n.z <= zn.max[2] &&
    n.y >= zn.min[1] &&
    n.y <= zn.max[1]
  );
}

export function analyzeReachability(map: GameMap, w: CollisionWorld): ReachReport {
  const badSpawns: string[] = [];
  const spawnNodes: { team: 'saqr' | 'aqrab'; node: ReachNode | null }[] = [];
  for (const team of ['saqr', 'aqrab'] as const) {
    map.spawns[team].forEach((s, i) => {
      const x = Math.round(s.pos[0] / GRID) * GRID;
      const z = Math.round(s.pos[2] / GRID) * GRID;
      const y = settle(w, x, s.pos[1] + 0.5, z);
      if (y === null || !free(w, x, y, z)) {
        badSpawns.push(`${team}#${i}`);
        spawnNodes.push({ team, node: null });
      } else spawnNodes.push({ team, node: { x, y, z } });
    });
  }

  // Forward BFS from every spawn, remembering reverse edges.
  const nodes = new Map<string, ReachNode>();
  const reverse = new Map<string, string[]>();
  const queue: ReachNode[] = [];
  for (const s of spawnNodes) {
    if (!s.node) continue;
    const k = nodeKey(s.node);
    if (!nodes.has(k)) {
      nodes.set(k, s.node);
      queue.push(s.node);
    }
  }
  const dirs = [
    [GRID, 0],
    [-GRID, 0],
    [0, GRID],
    [0, -GRID],
  ];
  while (queue.length) {
    const n = queue.pop() as ReachNode;
    const nk = nodeKey(n);
    for (const [dx, dz] of dirs) {
      const m = walk(w, map.half, n, dx, dz);
      if (!m) continue;
      const mk = nodeKey(m);
      let rev = reverse.get(mk);
      if (!rev) reverse.set(mk, (rev = []));
      rev.push(nk);
      if (!nodes.has(mk)) {
        nodes.set(mk, m);
        queue.push(m);
      }
    }
  }

  // Which spawns are mutually reachable: run forward BFS from saqr spawn 0 only.
  const fromSaqr = new Set<string>();
  const first = spawnNodes.find((s) => s.team === 'saqr' && s.node)?.node;
  if (first) {
    const q = [first];
    fromSaqr.add(nodeKey(first));
    while (q.length) {
      const n = q.pop() as ReachNode;
      for (const [dx, dz] of dirs) {
        const m = walk(w, map.half, n, dx, dz);
        if (!m) continue;
        const mk = nodeKey(m);
        if (!fromSaqr.has(mk)) {
          fromSaqr.add(mk);
          q.push(m);
        }
      }
    }
  }
  const spawnsOk = { saqr: [] as boolean[], aqrab: [] as boolean[] };
  for (const s of spawnNodes) spawnsOk[s.team].push(!!s.node && fromSaqr.has(nodeKey(s.node)));

  // Reverse BFS from all spawns: anything not reached is a trap.
  const back = new Set<string>();
  const rq: string[] = [];
  for (const s of spawnNodes) {
    if (!s.node) continue;
    const k = nodeKey(s.node);
    if (!back.has(k)) {
      back.add(k);
      rq.push(k);
    }
  }
  while (rq.length) {
    const k = rq.pop() as string;
    for (const p of reverse.get(k) ?? []) {
      if (!back.has(p)) {
        back.add(p);
        rq.push(p);
      }
    }
  }
  const trapped: ReachNode[] = [];
  for (const [k, n] of nodes) if (!back.has(k)) trapped.push(n);

  let A = 0;
  let B = 0;
  for (const k of fromSaqr) {
    const n = nodes.get(k);
    if (!n) continue;
    if (inZone(n, map.sites.A)) A++;
    if (inZone(n, map.sites.B)) B++;
  }
  return { reached: fromSaqr.size, spawnsOk, siteNodes: { A, B }, trapped, badSpawns };
}
