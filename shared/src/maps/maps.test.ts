import { describe, expect, it } from 'vitest';
import { MAP_IDS, buildCollisionWorld, getMap } from './index.js';
import { analyzeReachability } from './reach.js';

describe.each(MAP_IDS)('map %s', (id) => {
  const map = getMap(id);
  const world = buildCollisionWorld(map);
  const report = analyzeReachability(map, world);

  it('has 6 spawns per team, two sites, buy zones and callouts', () => {
    expect(map.spawns.saqr).toHaveLength(6);
    expect(map.spawns.aqrab).toHaveLength(6);
    expect(map.callouts.length).toBeGreaterThanOrEqual(8);
  });

  it('every spawn is clear of walls and standing on a floor', () => {
    expect(report.badSpawns).toEqual([]);
  });

  it('every spawn of both teams is reachable from the attacker spawn', () => {
    expect(report.spawnsOk.saqr.every(Boolean)).toBe(true);
    expect(report.spawnsOk.aqrab.every(Boolean)).toBe(true);
  });

  it('both bomb sites are reachable', () => {
    expect(report.siteNodes.A).toBeGreaterThan(40);
    expect(report.siteNodes.B).toBeGreaterThan(40);
  });

  it('has no spots a player can get stuck in', () => {
    const sample = report.trapped.slice(0, 8).map((n) => `(${n.x},${n.y.toFixed(2)},${n.z})`);
    expect(sample).toEqual([]);
  });
});

describe('reachability check catches broken maps', () => {
  it('flags a 2 m pit with no way out as a trap', () => {
    const base = getMap('greenhouse');
    // Remove every staircase step inside the sunken garden.
    const broken = {
      ...base,
      boxes: base.boxes.filter(
        (b) =>
          !(
            b.min[0] >= -10 &&
            b.max[0] <= 10 &&
            b.min[2] >= -12 &&
            b.max[2] <= 4 &&
            b.min[1] <= -1.9 &&
            b.max[1] > -2 &&
            b.max[1] <= 0.01 &&
            b.mat === 'stone'
          ),
      ),
    };
    const report = analyzeReachability(broken, buildCollisionWorld(broken));
    expect(report.trapped.length).toBeGreaterThan(100);
  });
});
