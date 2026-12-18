import { MapBuilder, finish, spawnGrid, zone } from './builder.js';
import type { GameMap } from './types.js';

/**
 * Map 3 — Al-Nafaq (النفق) "The Subway".
 * An abandoned underground metro station: two flooded track pits with stranded trains, graffiti pillars
 * lit by neon, a footbridge and escalators.
 * Attackers (Saqr) come down from the south service tunnels; defenders (Aqrab) hold the north offices.
 *  - West: south platform -> west track crossing -> North Platform West (Site A)
 *  - Mid:  central platform -> crossing over track 2 -> north platform
 *  - East: escalators / footbridge high route -> Control Room side (Site B)
 */
export function buildSubway(): GameMap {
  const b = new MapBuilder();
  const H = 40;
  const CEIL = 7.5;
  const PIT = -1.3;

  // Track pits run along X. z ranges:
  const P1: [number, number] = [14, 22]; // track 1 (south)
  const P2: [number, number] = [-12, -4]; // track 2 (north)

  // ---------------- Floors ----------------
  b.floor(-H, P1[1], H, H, 0, 'platform', 2); // south platform + service area
  b.floor(-H, P2[1], H, P1[0], 0, 'platform', 2); // central platform
  b.floor(-H, -H, H, P2[0], 0, 'platform', 2); // north platform + offices
  for (const p of [P1, P2]) {
    b.floor(-H, p[0], H, p[1], PIT, 'trackbed', 0.7);
    // rails + sleepers (visual)
    for (const off of [2.2, 5.8]) {
      const zc = p[0] + off;
      b.box(-H, PIT, zc - 0.85, H, PIT + 0.14, zc - 0.75, 'rail', false);
      b.box(-H, PIT, zc + 0.75, H, PIT + 0.14, zc + 0.85, 'rail', false);
      for (let x = -H + 0.5; x < H; x += 1.6)
        b.box(x - 0.15, PIT, zc - 1.2, x + 0.15, PIT + 0.06, zc + 1.2, 'sleeper', false);
    }
    // standing water
    b.box(-H, PIT + 0.02, p[0] + 3.4, H, PIT + 0.05, p[0] + 4.6, 'water', false);
    // yellow safety lines on both platform edges
    b.box(-H, 0, p[0] - 0.6, H, 0.015, p[0] - 0.3, 'edge', false);
    b.box(-H, 0, p[1] + 0.3, H, 0.015, p[1] + 0.6, 'edge', false);
    // tunnel mouths at both ends
    b.prop('tunnel_arch', -H, PIT, (p[0] + p[1]) / 2, Math.PI / 2, 1);
    b.prop('tunnel_arch', H, PIT, (p[0] + p[1]) / 2, -Math.PI / 2, 1);
  }

  // ---------------- Shell ----------------
  b.wallX(-H, H, -H, 0, CEIL, 'walltile', 0.8);
  b.wallX(-H, H, H, 0, CEIL, 'concrete', 0.8);
  b.wallZ(-H, H, -H, PIT, CEIL, 'walltile', 0.8);
  b.wallZ(-H, H, H, PIT, CEIL, 'walltile', 0.8);
  b.box(-H, CEIL, -H, H, CEIL + 0.6, H, 'ceiling');
  // ceiling beams + fluorescent tubes (visual)
  for (let x = -36; x <= 36; x += 12) b.box(x - 0.4, CEIL - 0.7, -H, x + 0.4, CEIL, H, 'beam', false);
  for (const z of [-20, -8 + 0, 5, 18, 32]) {
    for (let x = -32; x <= 32; x += 16)
      b.box(x - 2, CEIL - 0.85, z - 0.12, x + 2, CEIL - 0.75, z + 0.12, 'lamp', false);
  }

  // ---------------- Trains ----------------
  b.prop('train', 0, PIT, (P1[0] + P1[1]) / 2, 0, 1, { size: [28, 3.7, 3.2] });
  b.box(-14, PIT, P1[0] + 2.2, 14, PIT + 3.7, P1[1] - 2.2, 'invisible');
  b.prop('train', 20, PIT, (P2[0] + P2[1]) / 2, 0, 1, { size: [28, 3.7, 3.2], variant: 1 });
  b.box(6, PIT, P2[0] + 2.2, 34, PIT + 3.7, P2[1] - 2.2, 'invisible');

  // ---------------- Track crossings (maintenance steps on both banks) ----------------
  const crossing = (p: [number, number], x0: number, x1: number) => {
    b.stairs(x0, p[0], x1, p[0] + 2, PIT, 0, '-z', 'steps');
    b.stairs(x0, p[1] - 2, x1, p[1], PIT, 0, '+z', 'steps');
  };
  crossing(P1, -34, -30);
  crossing(P1, 18, 22);
  crossing(P2, -28, -24);
  crossing(P2, -6, -2);
  crossing(P2, 36, 39);

  // ---------------- South: service area + spawn (attackers) ----------------
  b.wallX(-H, H, 28, 0, CEIL, 'concrete', 0.8, [
    [-36, -30],
    [-3, 3],
    [26, 30],
  ]);
  for (const [a, c] of [
    [-36, -30],
    [-3, 3],
  ])
    b.box(a, 3.2, 27.6, c, CEIL, 28.4, 'concrete');
  b.wallZ(28, H, -16, 0, CEIL, 'concrete', 0.6, [[31, 35]]);
  b.wallZ(28, H, 16, 0, CEIL, 'concrete', 0.6, [[31, 35]]);
  b.box(-16.3, 3.2, 31, -15.7, CEIL, 35, 'concrete').box(15.7, 3.2, 31, 16.3, CEIL, 35, 'concrete');
  b.crate(-10, 31, 1.2, 'ammo', 0, 2).crate(9, 37, 1.2, 'ammo').block(-28, 0, 34, 3, 1, 1.2, 'barrier');
  b.prop('lockers', -38.5, 0, 34, Math.PI / 2, 1).block(-38.6, 0, 34, 0.8, 2, 3, 'invisible');
  // turnstiles + fare machines on the south platform
  for (let i = 0; i < 4; i++) {
    b.block(-8 + i * 1.6, 0, 25, 0.3, 1, 1.4, 'machine');
    b.prop('turnstile', -7.2 + i * 1.6, 0, 25, 0, 1);
  }
  b.block(8, 0, 26.6, 2.4, 1.8, 0.8, 'machine').prop('ticket_machine', 8, 0, 26.6, Math.PI, 1);
  b.block(-22, 0, 24.5, 3, 1, 0.6, 'barrier').block(-38, 0, 25.6, 1.2, 1.2, 1.2, 'ammo');
  b.callout('service', 'أنفاق الخدمة', 'Service Tunnels', -H, 28, H, H);
  b.callout('south_platform', 'الرصيف الجنوبي', 'South Platform', -H, P1[1], H, 28);
  b.callout('track1', 'السكة ١', 'Track 1', -H, P1[0], H, P1[1], -3, 1);

  // ---------------- Footbridge (east high route) ----------------
  const FB0 = 26;
  const FB1 = 30;
  const FT = 4.5;
  b.stairs(FB0, 28, FB1, 38, 0, FT, '-z', 'steps');
  b.box(FB0, FT - 0.35, -14, FB1, FT, 28, 'grate');
  b.stairs(FB0, -24, FB1, -14, 0, FT, '+z', 'steps');
  b.rail(FB0, -14, FB0, -2, FT, 'railing')
    .rail(FB0, 2, FB0, 28, FT, 'railing')
    .rail(FB1, -14, FB1, 28, FT, 'railing');
  b.rail(FB1, 28, FB1, 38, 0, 'railing').rail(FB0, -24, FB0, -14, 0, 'railing');
  for (const z of [-14, 3, 12, 24]) {
    b.box(FB0, 0, z - 0.25, FB0 + 0.5, FT - 0.35, z + 0.25, 'pillar');
    b.box(FB1 - 0.5, 0, z - 0.25, FB1, FT - 0.35, z + 0.25, 'pillar');
  }
  b.callout('footbridge', 'الجسر', 'Footbridge', FB0, -14, FB1, 28, FT - 0.6, CEIL);

  // ---------------- Escalators: central platform up to the footbridge ----------------
  b.box(10, FT - 0.35, -2, FB0, FT, 2, 'grate');
  b.rail(10, -2, FB0, -2, FT, 'railing')
    .rail(14, 2, FB0, 2, FT, 'railing')
    .rail(10, -2, 10, 2, FT, 'railing');
  b.stairs(10, 2, 14, 13, 0, FT, '-z', 'steps');
  b.prop('escalator', 12, 0, 7.5, 0, 1, { size: [4, FT, 11] });
  b.rail(10, 2, 10, 13, 0, 'railing').rail(14, 2, 14, 13, 0, 'railing');
  b.box(16, 0, -1.75, 16.5, FT - 0.35, -1.25, 'pillar').box(22, 0, 1.25, 22.5, FT - 0.35, 1.75, 'pillar');
  b.callout('escalators', 'السلالم المتحركة', 'Escalators', 10, -2, FB0, 13, -1, CEIL);

  // ---------------- Central platform ----------------
  const pillarXs = [-30, -18, -6, 2, 34];
  pillarXs.forEach((x, i) => {
    b.block(x, 0, 5, 1.3, CEIL, 1.3, 'pillar');
    b.prop('neon_pillar', x, 0, 5, 0, 1, { variant: i });
  });
  b.block(-24, 0, 0, 2.4, 1, 0.6, 'barrier').block(-12, 0, 10, 0.6, 1, 2.4, 'barrier');
  b.crate(-36, 8, 1.2, 'ammo', 0, 2).crate(-34.8, 8, 1.2, 'ammo');
  b.crate(-10, 0, 1.2, 'ammo').crate(-8.8, -0.3, 1.2, 'ammo');
  b.block(6, 0, 10, 2.8, 1, 1.2, 'sandbag').block(-2, 0, 0.5, 3, 0.9, 1, 'sandbag');
  b.block(24, 0, 9, 1.6, 1.8, 0.8, 'machine').prop('ticket_machine', 24, 0, 9, 0, 1);
  b.block(38, 0, 4, 1.2, 1.2, 1.2, 'ammo');
  b.prop('bench', -20, 0, 11.6, 0, 1).block(-20, 0, 11.6, 2.4, 0.5, 0.6, 'invisible');
  b.prop('cart', 18, 0, 6, 0.6, 1).block(18, 0, 6, 1.4, 1.1, 1, 'invisible');
  b.callout('central', 'الرصيف الأوسط', 'Central Platform', -H, P2[1], H, P1[0]);
  b.callout('track2', 'السكة ٢', 'Track 2', -H, P2[0], H, P2[1], -3, 1);

  // ---------------- North platform (sites) ----------------
  b.wallX(-H, H, -28, 0, CEIL, 'walltile', 0.6, [
    [-30, -26],
    [-6, 6],
    [18, 22],
  ]);
  for (const [a, c] of [
    [-30, -26],
    [-6, 6],
    [18, 22],
  ])
    b.box(a, 3.4, -28.3, c, CEIL, -27.7, 'walltile');
  // Site A (west)
  b.block(-34, 0, -20, 3, 1, 0.6, 'barrier').block(-24, 0, -16, 0.6, 1, 3, 'barrier');
  b.crate(-36, -25, 1.3, 'ammo', 0, 2).crate(-34.7, -25, 1.3, 'ammo');
  b.block(-29, 0, -14.8, 2.4, 0.9, 1, 'sandbag');
  b.block(-20, 0, -24, 2.4, 1.8, 0.8, 'machine').prop('ticket_machine', -20, 0, -24, 0, 1);
  b.block(-38.6, 0, -18, 0.8, 1.8, 2.4, 'machine');
  // mid north
  b.block(0, 0, -20, 3, 1, 0.6, 'barrier').crate(8, -24, 1.2, 'ammo');
  // Site B (east)
  b.crate(16, -20, 1.3, 'ammo', 0, 2).crate(17.3, -20.4, 1.3, 'ammo');
  b.block(34, 0, -16, 0.6, 1, 3, 'barrier').block(36, 0, -24, 3, 0.9, 1, 'sandbag');
  b.prop('cart', 22, 0, -16, 2, 1).block(22, 0, -16, 1.4, 1.1, 1, 'invisible');
  b.callout('north_platform', 'الرصيف الشمالي', 'North Platform', -12, -28, 12, P2[0]);
  b.callout('a_platform', 'رصيف A', 'A Platform', -H, -28, -12, P2[0]);
  b.callout('b_platform', 'رصيف B', 'B Platform', 12, -28, H, P2[0]);

  // ---------------- North rooms (defenders) ----------------
  b.wallZ(-H, -28, -20, 0, CEIL, 'concrete', 0.5, [[-36, -32]]);
  b.wallZ(-H, -28, 14, 0, CEIL, 'concrete', 0.5, [[-36, -32]]);
  b.box(-20.25, 3.2, -36, -19.75, CEIL, -32, 'concrete').box(13.75, 3.2, -36, 14.25, CEIL, -32, 'concrete');
  // west office
  b.block(-34, 0, -35, 2.4, 0.8, 1.2, 'desk').block(-26, 0, -37, 1.2, 2, 2.4, 'machine');
  // control room
  b.block(26, 0, -38.6, 10, 1, 1, 'machine').prop('screens', 26, 1, -38.6, 0, 1);
  b.block(34, 0, -33, 2.4, 0.8, 1.2, 'desk').crate(18, -36, 1.2, 'ammo');
  b.callout('office', 'المكتب', 'Office', -H, -H, -20, -28);
  b.callout('control', 'غرفة التحكم', 'Control Room', 14, -H, H, -28);
  b.callout('north_hall', 'القاعة الشمالية', 'North Hall', -20, -H, 14, -28);

  // ---------------- Graffiti + lights ----------------
  const graffiti: [number, number, number, number][] = [
    [-H + 0.45, 2.5, 4, Math.PI / 2],
    [-H + 0.45, 2.5, -18, Math.PI / 2],
    [H - 0.45, 2.5, 6, -Math.PI / 2],
    [-14, 2.6, 27.55, Math.PI],
    [10, 2.6, 27.55, Math.PI],
    [-34, 2.6, -27.65, 0],
    [-12, 2.6, -27.65, 0],
    [30, 2.6, -27.65, 0],
    [0, 2.8, -H + 0.45, 0],
  ];
  graffiti.forEach(([x, y, z, r], i) => b.prop('graffiti', x, y, z, r, 1, { variant: i }));

  b.light(-18, 5.5, 5, 0xff3fd2, 6, 16).light(2, 5.5, 5, 0x3fe6ff, 6, 16);
  b.light(-28, 5.5, -20, 0xdfefff, 6, 20).light(26, 5.5, -20, 0xdfefff, 6, 20);
  b.light(0, 5.5, 32, 0xffe2b0, 5, 18).light(-30, 5.5, 25, 0xdfefff, 4, 16);
  b.light(26, 6.5, 8, 0xdfefff, 4, 16).light(0, 5, -34, 0xffd9a0, 4, 14);

  return finish(b, {
    id: 'subway',
    nameAr: 'النفق',
    nameEn: 'The Subway',
    descAr: 'محطة مترو مهجورة تحت الأرض، قطارات عالقة وجدران مغطاة بالغرافيتي والنيون.',
    half: H,
    viewCut: 7.2,
    theme: {
      sky: 'underground',
      background: 0x07080b,
      fog: 0x141821,
      fogNear: 18,
      fogFar: 85,
      hemiSky: 0xb8c8dc,
      hemiGround: 0x3a3835,
      hemiIntensity: 1.05,
      sunColor: 0xcfe0ff,
      sunIntensity: 0.35,
      sunDir: [0.2, 1, 0.1],
      ambient: 'subway',
    },
    materials: {
      platform: { color: 0x8f8b81, texture: 'tiles', tile: 1.2 },
      trackbed: { color: 0x3b3834, texture: 'concrete', tile: 2 },
      rail: { color: 0x9aa0a8, shiny: true },
      sleeper: { color: 0x4a3a2a },
      water: { color: 0x2f5a66, opacity: 0.6, shiny: true },
      edge: { color: 0xd8b322 },
      walltile: { color: 0x93a09c, texture: 'tiles', tile: 0.8 },
      concrete: { color: 0x6c6a64, texture: 'concrete', tile: 3 },
      ceiling: { color: 0x34363a, texture: 'concrete', tile: 4 },
      beam: { color: 0x2b2d31, texture: 'metal', tile: 1 },
      lamp: { color: 0xeaf6ff, emissive: 0xdff0ff },
      pillar: { color: 0x55585c, texture: 'concrete', tile: 2 },
      steps: { color: 0x6f6d68, texture: 'grate', tile: 0.6 },
      grate: { color: 0x585c62, texture: 'grate', tile: 0.7 },
      railing: { color: 0x7d8388, texture: 'metal', tile: 1 },
      barrier: { color: 0xd8d6cf, texture: 'stripes', tile: 1.4 },
      ammo: { color: 0x56633a, texture: 'planks', tile: 1 },
      sandbag: { color: 0x9a8a66, texture: 'concrete', tile: 0.8 },
      machine: { color: 0x3c5568, texture: 'panel', tile: 1 },
      desk: { color: 0x7a6a56, texture: 'planks', tile: 1 },
      invisible: { color: 0, opacity: 0 },
    },
    spawns: {
      saqr: spawnGrid(0, 0, 32, 0),
      aqrab: spawnGrid(-3, 0, -32, Math.PI),
    },
    sites: {
      A: zone('A', 'الموقع A — رصيف A', 'Site A — A Platform', -38, -27, -18, -13, -1, 4),
      B: zone('B', 'الموقع B — رصيف B', 'Site B — B Platform', 14, -27, 38, -13, -1, 4),
    },
    buyZones: {
      saqr: zone('buy_saqr', 'منطقة الشراء', 'Buy zone', -16, 28, 16, H),
      aqrab: zone('buy_aqrab', 'منطقة الشراء', 'Buy zone', -20, -H, 14, -28),
    },
  });
}
