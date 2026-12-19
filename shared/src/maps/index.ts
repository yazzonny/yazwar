import { CollisionWorld, type AABB } from '../collision.js';
import { buildGreenhouse } from './greenhouse.js';
import { buildStation } from './station.js';
import { buildSubway } from './subway.js';
import type { GameMap } from './types.js';

export * from './types.js';
export { MapBuilder } from './builder.js';
export * from './nav.js';

export const MAP_IDS = ['greenhouse', 'station', 'subway'] as const;
export type MapId = (typeof MAP_IDS)[number];
export const DEFAULT_MAP: MapId = 'greenhouse';

const builders: Record<MapId, () => GameMap> = {
  greenhouse: buildGreenhouse,
  station: buildStation,
  subway: buildSubway,
};
const cache = new Map<string, GameMap>();

export function isMapId(id: string): id is MapId {
  return (MAP_IDS as readonly string[]).includes(id);
}

/** Get a map by id (built once, then cached). Unknown ids fall back to the default map. */
export function getMap(id: string): GameMap {
  const key = isMapId(id) ? id : DEFAULT_MAP;
  let m = cache.get(key);
  if (!m) {
    m = builders[key]();
    cache.set(key, m);
  }
  return m;
}

/** Solid boxes of a map as a collision world (shared by server simulation and client prediction). */
export function buildCollisionWorld(map: GameMap): CollisionWorld {
  const boxes: AABB[] = map.boxes
    .filter((b) => b.collide)
    .map((b) => ({
      minX: b.min[0],
      minY: b.min[1],
      minZ: b.min[2],
      maxX: b.max[0],
      maxY: b.max[1],
      maxZ: b.max[2],
    }));
  return new CollisionWorld(boxes);
}
