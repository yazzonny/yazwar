import { MapBuilder, finish, spawnGrid, zone } from './builder.js';
import type { GameMap } from './types.js';

/**
 * Map 1 — Al-Dafi'a (الدفيئة) "The Greenhouse".
 * A ruined botanical research complex under a broken glass dome, overgrown with jungle.
 * Attackers (Saqr) enter from the south brick ruins; defenders (Aqrab) hold the north fountain court.
 *  - West:  overgrown lane -> Research Lab (Site A, two floors, glass walls, server racks)
 *  - Mid:   Sunken Garden with a fallen glass frame, crossed by a rusty catwalk bridge
 *  - East:  ruin lane -> Planting Hall (Site B, long glasshouse with raised beds)
 */
export function buildGreenhouse(): GameMap {
  const b = new MapBuilder();
  const H = 40;

  // ---------------- Ground (thick slabs so the sunken garden has solid sides) ----------------
  b.floor(-H, -H, H, -12, 0, 'tiles', 3);
  b.floor(-H, 4, H, H, 0, 'tiles', 3);
  b.floor(-H, -12, -10, 4, 0, 'tiles', 3);
  b.floor(10, -12, H, 4, 0, 'tiles', 3);
  b.floor(-10, -12, 10, 4, -2, 'soil', 1);
  // grass patches (visual tint over tiles, very thin)
  for (const [x0, z0, x1, z1] of [
    [-38, 26, -24, 38],
    [22, 28, 38, 38],
    [-16, 8, -8, 20],
    [8, -24, 16, -14],
    [-38, -38, -26, -28],
  ])
    b.box(x0, 0, z0, x1, 0.02, z1, 'grass', false);

  // ---------------- Outer walls ----------------
  b.wallX(-H, H, -H, 0, 9, 'plaster', 0.8);
  b.wallZ(-H, H, -H, 0, 9, 'plaster', 0.8);
  b.wallZ(-H, H, H, 0, 9, 'plaster', 0.8);
  b.wallX(-H, H, H, 0, 5, 'brick', 0.8);
  // The great broken glass dome above everything (visual only)
  b.prop('glass_dome', 0, 0, 0, 0, 1, { size: [80, 22, 80] });

  // ---------------- South: attacker ruins and gates ----------------
  b.wallX(-H, H, 24, 0, 2.8, 'brick', 0.6, [
    [-27, -21],
    [-3, 3],
    [19, 25],
  ]);
  for (const x of [-27.4, -20.6, -3.4, 3.4, 18.6, 25.4]) b.block(x, 0, 24, 0.9, 3.4, 0.9, 'brick');
  // broken taller wall chunks
  b.block(-12, 2.8, 24, 4, 0.9, 0.6, 'brick');
  b.block(10, 2.8, 24, 3, 1.4, 0.6, 'brick');
  b.prop('iron_gate', -24, 0, 24, 0.9);
  b.prop('iron_gate', 0, 0, 24, -0.7);
  // spawn-yard cover
  b.crate(-14, 31, 1.2, 'wood', 0, 2).crate(-12.6, 31, 1.2, 'wood');
  b.crate(14, 33, 1.2, 'wood', 0, 2);
  b.block(-6, 0, 36, 5, 0.9, 1.6, 'planter').prop('fern', -6, 0.9, 36, 0, 1.2);
  b.block(7, 0, 36, 5, 0.9, 1.6, 'planter').prop('fern', 7, 0.9, 36, 1, 1.2);
  b.prop('palm', -32, 0, 34, 0.3, 1.2).prop('palm', 33, 0, 31, 1.4, 1.1).prop('palm', -20, 0, 38, 2, 0.9);

  // ---------------- West lane ----------------
  b.wallZ(6, 24, -18, 0, 3.2, 'brick', 0.6, [[12, 16]]);
  b.block(-30, 0, 16, 1.4, 2, 0.8, 'locker').block(-28.5, 0, 16, 1.4, 2, 0.8, 'locker');
  b.crate(-36, 12, 1.4, 'wood', 0, 2).crate(-34.6, 12, 1.4, 'wood');
  b.crate(-24, 9, 1.2, 'wood');
  b.prop('palm', -38, 0, 20, 0, 1.1).prop('bush', -22, 0, 20, 0, 1.3).prop('fern', -36, 0, 8, 0, 1.4);
  b.callout('west_lane', 'الممر الغربي', 'West Lane', -H, 6, -18, 24);

  // ---------------- Research Lab (Site A) ----------------
  const LW = -H;
  const LE = -18;
  const LN = -24;
  const LS = 6;
  b.floor(LW, LN, LE, LS, 0.05, 'labfloor', 0.05);
  // south face: door + glass above
  b.wallX(LW, LE, LS, 0, 4, 'plaster', 0.4, [[-33, -28]]);
  b.box(-33, 3.2, LS - 0.2, -28, 4, LS + 0.2, 'plaster');
  b.box(LW, 4, LS - 0.1, -30, 7.6, LS + 0.1, 'glass');
  b.box(-30, 4, LS - 0.2, LE, 8, LS + 0.2, 'plaster');
  // east face: door to mid, big window, upper glass
  b.wallZ(LN, LS, LE, 0, 0.9, 'plaster', 0.4, [[-12, -8]]);
  b.wallZ(LN, -5, LE, 0.9, 4, 'plaster', 0.4, [[-12, -8]]);
  b.box(LE - 0.2, 3.2, -12, LE + 0.2, 4, -8, 'plaster');
  b.box(LE - 0.1, 0.9, -5, LE + 0.1, 3.4, 4, 'glass');
  b.box(LE - 0.2, 3.4, -5, LE + 0.2, 4, LS, 'plaster');
  b.box(LE - 0.2, 0.9, 4, LE + 0.2, 3.4, LS, 'plaster');
  b.box(LE - 0.1, 4, LN, LE + 0.1, 8, LS, 'glass');
  for (const z of [-20, -12, -4, 4]) b.box(LE - 0.25, 4, z - 0.25, LE + 0.25, 8, z + 0.25, 'frame');
  // north face: defender door
  b.wallX(LW, LE, LN, 0, 8, 'plaster', 0.4, [[-26, -21]]);
  b.box(-26, 3.2, LN - 0.2, -21, 8, LN + 0.2, 'plaster');
  // roof (glass skylight over the east part)
  b.box(LW, 8, LN, -30, 8.4, LS, 'plaster');
  b.box(-30, 8, LN, LE, 8.2, LS, 'glass');
  // mezzanine (upper office floor) + stairs
  b.floor(LW, LN, -30, LS, 4, 'labfloor', 0.3);
  b.rail(-30, -10, -30, LS, 4, 'glassrail');
  b.stairs(-30, -22, -27.5, -10, 0, 4, '-z', 'metal');
  b.rail(-27.4, -22, -27.4, -10, 0, 'railing');
  // ground-floor cover: server racks, lab benches with glass cases, crates
  for (let i = 0; i < 4; i++) b.block(-38.6, 0, -16 + i * 1.3, 0.9, 2.2, 1.2, 'rack');
  b.block(-35, 0, -4, 3.2, 0.95, 1.2, 'desk').block(-35, 0.95, -4, 3, 0.6, 1, 'glass');
  b.block(-25, 0, -16, 1.2, 0.95, 3.4, 'desk').block(-25, 0.95, -16, 1, 0.6, 3.2, 'glass');
  b.block(-24, 0, -1, 3, 0.95, 1.2, 'desk');
  b.crate(-31, -18, 1.2, 'wood', 0, 2).crate(-29.8, -17.5, 1.2, 'wood');
  b.crate(-21, 2, 1.3, 'wood');
  // upstairs offices: desks and a big glass partition
  b.block(-37, 4, -16, 2.4, 0.8, 1.1, 'desk').block(-34, 4, -2, 2.4, 0.8, 1.1, 'desk');
  b.block(-36, 4, -8, 1.2, 2, 0.6, 'rack');
  b.prop('lab_props', -35, 0.95, -4, 0, 1)
    .prop('lab_props', -24, 0.95, -1, 0, 1)
    .prop('lab_props', -37, 4.8, -16, 0, 1);
  b.light(-29, 3.4, -9, 0xd9f2ff, 6, 14).light(-35, 7.2, -9, 0xd9f2ff, 4, 12);
  b.prop('vine_wall', LE + 0.25, 4, -16, 0, 1).prop('vine_wall', -26, 4, LS + 0.25, Math.PI / 2, 1);
  b.callout('lab', 'المختبر', 'Lab', LW, LN, LE, LS, -1, 3.9);
  b.callout('offices', 'المكاتب', 'Offices', LW, LN, -30, LS, 3.9, 9);

  // ---------------- Mid: Sunken Garden + Catwalk Bridge ----------------
  b.stairs(-7, 0, -3, 4, -2, 0, '+z', 'stone');
  b.stairs(-2, -12, 2, -8, -2, 0, '-z', 'stone');
  b.stairs(7.2, -4, 10, 0, -2, 0, '+x', 'stone');
  // sandbag rim
  b.block(-7, 0, -12.6, 6, 0.85, 1, 'sandbag').block(6, 0, -12.6, 6, 0.85, 1, 'sandbag');
  b.block(3, 0, 4.6, 5, 0.85, 1, 'sandbag').block(-13, 0, -6, 1, 0.85, 5, 'sandbag');
  // garden beds and the fallen greenhouse frame (visual) with low debris cover
  b.block(-6, -2, -6, 4, 1, 2, 'planter').prop('fern', -6, -1, -6, 0, 1.5);
  b.block(6, -2, -8, 2, 1, 3.5, 'planter').prop('bush', 6, -1, -8, 0, 1.3);
  b.block(1, -2, -1, 2.5, 1.2, 1.2, 'stone');
  b.prop('fallen_frame', -1, -2, -4, 0.55, 1);
  b.prop('palm', -8, -2, 1, 0, 1).prop('palm', 8, -2, -10.5, 1, 0.9).prop('fern', -3, -2, -10, 0, 1.3);
  b.callout('garden', 'الحديقة الغارقة', 'Sunken Garden', -10, -12, 10, 4, -3, 0.5);
  // catwalk bridge over the garden: north-south at y = 3.6
  const CW0 = 4;
  const CW1 = 7;
  const CY = 3.6;
  b.stairs(CW0, 12, CW1, 22, 0, CY, '-z', 'grate');
  b.box(CW0, CY - 0.3, -14, CW1, CY, 12, 'grate');
  b.stairs(CW0, -24, CW1, -14, 0, CY, '+z', 'grate');
  b.rail(CW0, -14, CW0, 12, CY, 'railing').rail(CW1, -14, CW1, 12, CY, 'railing');
  b.rail(CW0, 12, CW0, 22, 0, 'railing').rail(CW1, -24, CW1, -14, 0, 'railing');
  for (const z of [-10, -2, 6]) {
    const base = z > 4 || z < -12 ? 0 : -2;
    b.box(CW0, base, z - 0.2, CW0 + 0.4, CY - 0.3, z + 0.2, 'frame');
    b.box(CW1 - 0.4, base, z - 0.2, CW1, CY - 0.3, z + 0.2, 'frame');
  }
  b.callout('bridge', 'الجسر', 'Bridge', CW0, -14, CW1, 12, CY - 0.5, 9);

  // ---------------- South courtyard (mid approach) ----------------
  b.block(-8, 0, 12, 6, 0.9, 2, 'planter')
    .prop('fern', -9, 0.9, 12, 0, 1.3)
    .prop('bush', -6.5, 0.9, 12, 0, 1);
  b.block(13, 0, 8, 2, 0.9, 6, 'planter').prop('palm', 13, 0.9, 8, 0, 0.8);
  b.prop('buggy', 0, 0, 17, 0.4, 1);
  b.block(0, 0, 17, 2.2, 1.5, 3.4, 'invisible');
  b.crate(-14, 7, 1.2, 'wood').crate(10, 20, 1.2, 'wood', 0, 2);
  b.prop('lamp', -10, 0, 22, 0, 1).prop('lamp', 15, 0, 5, 0, 1);
  b.callout('courtyard', 'الساحة', 'Courtyard', -18, 4, 18, 24);

  // ---------------- East lane ----------------
  b.wallZ(12, 24, 18, 0, 3.2, 'brick', 0.6, [[16, 20]]);
  b.block(30, 0, 18, 6, 2.6, 0.6, 'brick').block(36, 0, 15, 0.6, 1.6, 4, 'brick');
  b.crate(22, 15, 1.2, 'wood', 0, 2).crate(38, 21, 1.3, 'wood');
  b.prop('palm', 38, 0, 14, 0.5, 1).prop('fern', 21, 0, 21, 0, 1.4);
  b.callout('east_lane', 'الأطلال', 'Ruins', 18, 12, H, 24);

  // ---------------- Planting Hall (Site B) ----------------
  const HW = 18;
  const HN = -26;
  const HS = 12;
  b.wallZ(HN, HS, HW, 0, 1, 'brick', 0.5, [
    [-24, -20],
    [-2, 2],
  ]);
  b.box(HW - 0.1, 1, HN, HW + 0.1, 5, -24, 'glass');
  b.box(HW - 0.1, 1, -20, HW + 0.1, 5, -2, 'glass');
  b.box(HW - 0.1, 1, 2, HW + 0.1, 5, HS, 'glass');
  b.box(HW - 0.2, 3.2, -24, HW + 0.2, 5, -20, 'frame');
  b.box(HW - 0.2, 3.2, -2, HW + 0.2, 5, 2, 'frame');
  for (let z = HN; z <= HS; z += 4) b.box(HW - 0.2, 0, z - 0.15, HW + 0.2, 5.2, z + 0.15, 'frame');
  b.wallX(HW, H, HS, 0, 1, 'brick', 0.5, [[27, 33]]);
  b.box(HW, 1, HS - 0.1, 27, 5, HS + 0.1, 'glass');
  b.box(33, 1, HS - 0.1, H, 5, HS + 0.1, 'glass');
  b.box(27, 3.2, HS - 0.2, 33, 5, HS + 0.2, 'frame');
  b.wallX(HW, H, HN, 0, 5, 'plaster', 0.5, [[30, 34]]);
  b.box(30, 3.2, HN - 0.25, 34, 5, HN + 0.25, 'plaster');
  b.prop('gh_roof', 29, 5, -7, 0, 1, { size: [22, 5, 38] });
  // raised planting beds in rows (main cover)
  for (const x of [23, 29, 35]) {
    for (const z of [-20, -13, -6, 1, 7]) {
      if ((x === 29 && z === -6) || (x === 35 && z === 7)) continue;
      b.block(x, 0, z, 2.2, 0.95, 4, 'bed').box(x - 1, 0.95, z - 1.9, x + 1, 1.0, z + 1.9, 'soilbed', false);
      b.prop('bed_plants', x, 1.0, z, 0, 1);
    }
  }
  b.block(29, 0, -6, 1.6, 1.4, 1.6, 'tank').prop('tanks', 29, 0, -6, 0, 1);
  b.crate(37.5, 9, 1.2, 'wood', 0, 2);
  b.prop('palm', 38, 0, -24, 0, 1.2).prop('palm', 20, 0, 10, 0, 0.9);
  b.callout('hall', 'قاعة الزراعة', 'Planting Hall', HW, HN, H, HS);

  // ---------------- North: fountain court (defenders) ----------------
  b.block(10, 0, -30, 5, 0.6, 5, 'stone').block(10, 0.6, -30, 1.2, 1.6, 1.2, 'stone');
  b.prop('fountain', 10, 0, -30, 0, 1);
  b.wallX(2, 16, -36, 0, 4.5, 'plaster', 0.6, [[7, 13]]);
  b.prop('arch', 10, 0, -36, 0, 1);
  b.box(7, 3.6, -36.3, 13, 4.5, -35.7, 'plaster');
  b.crate(-8, -20, 1.2, 'wood', 0, 2).crate(-6.8, -20, 1.2, 'wood').crate(12, -18, 1.3, 'wood');
  b.prop('buggy', 14, 0, -20, 2.2, 1);
  b.block(14, 0, -20, 3.4, 1.5, 2.2, 'invisible');
  b.block(-14, 0, -30, 0.8, 1.2, 6, 'sandbag');
  b.prop('palm', -2, 0, -38, 0, 1.1).prop('palm', 22, 0, -36, 0, 1).prop('fern', -16, 0, -38, 0, 1.5);
  b.callout('fountain', 'النافورة', 'Fountain', -18, -H, 18, -24);
  b.callout('north_yard', 'الساحة الشمالية', 'North Yard', -18, -24, 18, -12);
  b.callout('spawn_s', 'بوابات الجنوب', 'South Gates', -H, 24, H, H);

  // Extra jungle growth along walls and ruins (visual only; plants never block movement).
  const greenery: [string, number, number, number, number][] = [
    ['fern', -38.6, 0, -34, 1.6],
    ['bush', -38.4, 0, -6, 1],
    ['fern', -38.5, 0, 2, 1.3],
    ['bush', -26, 0, 22.8, 1.2],
    ['fern', -16, 0, 22.6, 1.4],
    ['bush', -8, 0, 22.8, 1],
    ['fern', 6, 0, 22.7, 1.5],
    ['bush', 16, 0, 22.8, 1.1],
    ['fern', 27, 0, 22.7, 1.2],
    ['bush', 38.4, 0, 23, 1.3],
    ['fern', 38.5, 0, 30, 1.6],
    ['bush', -38.5, 0, 30, 1.2],
    ['fern', -17, 0, 9, 1.2],
    ['bush', 17, 0, 14, 1],
    ['fern', 19, 0, -28, 1.5],
    ['bush', 38.5, 0, -32, 1.4],
    ['fern', 30, 0, -38.5, 1.5],
    ['bush', 2, 0, -38.6, 1.2],
    ['fern', -10, 0, -38.5, 1.4],
    ['bush', -19, 0, -26, 1],
    ['fern', -9.5, -2, -11.5, 1.2],
    ['bush', 9.5, -2, 3.5, 1],
    ['fern', -9.5, -2, 3, 1.1],
    ['bush', 0, 0, -14.2, 0.9],
    ['fern', 12, 0, 4.6, 1.1],
    ['fern', -12, 0, -13, 1.2],
    ['bush', 15, 0, 22.5, 0.8],
    ['fern', -30, 0, 7, 1],
  ];
  for (const [k, x, y, z, sc] of greenery) b.prop(k, x, y, z, x * 0.7 + z, sc);
  for (const [x, z, r] of [
    [-H + 0.45, -10, Math.PI / 2],
    [-H + 0.45, 14, Math.PI / 2],
    [H - 0.45, -34, -Math.PI / 2],
    [H - 0.45, 20, -Math.PI / 2],
    [-20, -H + 0.45, 0],
    [24, -H + 0.45, 0],
  ] as [number, number, number][])
    b.prop('vine_wall', x, 8.5, z, r, 1.3);

  // sunlight shafts / lamps
  b.light(0, 6, -2, 0xfff0c8, 8, 26);
  b.light(29, 4.5, -7, 0xeaffd8, 6, 24);

  return finish(b, {
    id: 'greenhouse',
    nameAr: 'الدفيئة',
    nameEn: 'The Greenhouse',
    descAr: 'مجمّع أبحاث زراعي مهجور تحت قبة زجاجية مكسورة، غطّته الغابة.',
    half: H,
    viewCut: 8.3,
    theme: {
      sky: 'day',
      background: 0xbcd6c2,
      fog: 0xc6d8c0,
      fogNear: 30,
      fogFar: 140,
      hemiSky: 0xf4f7e6,
      hemiGround: 0x5a6a3c,
      hemiIntensity: 1.25,
      sunColor: 0xfff0cc,
      sunIntensity: 2.2,
      sunDir: [0.5, 1, 0.35],
      ambient: 'greenhouse',
    },
    materials: {
      tiles: { color: 0xa9a393, texture: 'bigtiles', tile: 2.4 },
      grass: { color: 0x627c3e, texture: 'soil', tile: 3 },
      soil: { color: 0x5a6b34, texture: 'soil', tile: 3 },
      brick: { color: 0x9c5c3f, texture: 'brick', tile: 1.6 },
      plaster: { color: 0xcfc7b2, texture: 'concrete', tile: 4 },
      labfloor: { color: 0xc3c7c4, texture: 'tiles', tile: 1 },
      glass: { color: 0xcdeee6, opacity: 0.22, shiny: true },
      glassrail: { color: 0xcdeee6, opacity: 0.3, shiny: true },
      frame: { color: 0x3f4636, texture: 'metal', tile: 1 },
      grate: { color: 0x7a5232, texture: 'grate', tile: 0.8 },
      railing: { color: 0x6b4a2e, texture: 'metal', tile: 1 },
      metal: { color: 0x7d7f7a, texture: 'grate', tile: 0.8 },
      wood: { color: 0x8c6a40, texture: 'planks', tile: 1.2 },
      planter: { color: 0x9a9585, texture: 'concrete', tile: 2 },
      bed: { color: 0x7a5636, texture: 'planks', tile: 1 },
      soilbed: { color: 0x4a3524, texture: 'soil', tile: 1 },
      sandbag: { color: 0xa8946a, texture: 'concrete', tile: 0.8 },
      stone: { color: 0xa39d8c, texture: 'concrete', tile: 2 },
      rack: { color: 0x2a2e35, texture: 'panel', tile: 1 },
      locker: { color: 0x6f7a80, texture: 'panel', tile: 1 },
      desk: { color: 0xd9dad2, texture: 'concrete', tile: 2 },
      tank: { color: 0x3e7f96 },
      invisible: { color: 0, opacity: 0 },
    },
    spawns: {
      saqr: spawnGrid(0, 0, 30, 0),
      aqrab: spawnGrid(-4, 0, -30, Math.PI),
    },
    sites: {
      A: zone('A', 'الموقع A — المختبر', 'Site A — Lab', -38, -22, -20, 4, -1, 6),
      B: zone('B', 'الموقع B — القاعة', 'Site B — Hall', 20, -24, 38, 10, -1, 6),
    },
    buyZones: {
      saqr: zone('buy_saqr', 'منطقة الشراء', 'Buy zone', -16, 25, 16, H),
      aqrab: zone('buy_aqrab', 'منطقة الشراء', 'Buy zone', -18, -H, 18, -26),
    },
  });
}
