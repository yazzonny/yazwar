import { MapBuilder, finish, spawnGrid, zone } from './builder.js';
import type { GameMap } from './types.js';

/**
 * Map 2 — Al-Madar (المدار) "Orbit Station".
 * A cargo hangar on a space station with huge windows onto Earth.
 * Attackers (Saqr) come from the south airlock; defenders (Aqrab) hold the north observation deck.
 *  - Mid:  the enclosed Hangar Bay (shuttle, cargo, robot arms) with four doors
 *  - West: SW modules -> Cryo Bay (Site A), overlooked by the west gallery
 *  - East: SE modules -> Cargo Bay (Site B), overlooked by the east gallery
 */
export function buildStation(): GameMap {
  const b = new MapBuilder();
  const H = 40;
  const TOP = 4.5;

  b.floor(-H, -H, H, H, 0, 'deck', 0.6);
  // floor accent panels
  b.box(-14, 0, -14, 14, 0.02, 12, 'deckdark', false);
  b.box(-1.6, 0.02, -13, 1.6, 0.03, 11, 'stripes', false);

  // ---------------- Hull with big windows ----------------
  b.wallX(-H, H, -H, 0, 5, 'hull', 0.8);
  b.box(-H, 5, -H - 0.2, H, 15, -H + 0.2, 'window');
  for (let x = -H; x <= H; x += 8) b.box(x - 0.4, 5, -H - 0.45, x + 0.4, 15, -H + 0.45, 'frame');
  b.box(-H, 15, -H - 0.5, H, 15.8, -H + 0.5, 'frame');
  for (const x of [-H, H]) {
    b.wallZ(-H, H, x, 0, 6, 'hull', 0.8);
    b.box(x - 0.2, 6, -H, x + 0.2, 13, H, 'window');
    for (let z = -H; z <= H; z += 8) b.box(x - 0.45, 6, z - 0.4, x + 0.45, 13, z + 0.4, 'frame');
    b.box(x - 0.5, 13, -H, x + 0.5, 15.8, H, 'hull');
  }
  b.wallX(-H, H, H, 0, 15.8, 'hull', 0.8);
  // roof ribs (visual) — the arched glass ceiling lets the stars in
  for (let z = -36; z <= 36; z += 12) b.box(-H, 15.8, z - 0.5, H, 16.6, z + 0.5, 'frame', false);
  b.prop('earth', 0, 0, 0, 0, 1);
  b.prop('solar_array', -70, 22, -90, 0.4, 1)
    .prop('solar_array', 80, 10, -60, -0.6, 1)
    .prop('solar_array', -90, 6, 40, 1.2, 1);

  // light strips along the hull
  for (const x of [-H + 0.5, H - 0.5]) b.box(x - 0.1, 2.6, -H, x + 0.1, 2.75, H, 'lightstrip', false);
  b.box(-H, 4.6, -H + 0.5, H, 4.75, -H + 0.7, 'lightstrip', false);

  // ---------------- Hangar Bay (mid) ----------------
  const hx = 14;
  const hn = -14;
  const hs = 12;
  const lowWall = (horiz: boolean, a: number, c: number, at: number, gaps: [number, number][]) => {
    if (horiz) {
      b.wallX(a, c, at, 0, 1.2, 'panelwhite', 0.5, gaps);
      b.wallX(a, c, at, 1.2, 2.6, 'glassrail', 0.15, gaps);
      b.wallX(a, c, at, 2.6, 2.8, 'trim', 0.5, gaps);
    } else {
      b.wallZ(a, c, at, 0, 1.2, 'panelwhite', 0.5, gaps);
      b.wallZ(a, c, at, 1.2, 2.6, 'glassrail', 0.15, gaps);
      b.wallZ(a, c, at, 2.6, 2.8, 'trim', 0.5, gaps);
    }
  };
  lowWall(true, -hx, hx, hn, [[-3, 3]]);
  lowWall(true, -hx, hx, hs, [[-3, 3]]);
  lowWall(false, hn, hs, -hx, [[-4, 2]]);
  lowWall(false, hn, hs, hx, [[-4, 2]]);
  for (const [x, z] of [
    [-hx, hn],
    [hx, hn],
    [-hx, hs],
    [hx, hs],
    [-3.3, hn],
    [3.3, hn],
    [-3.3, hs],
    [3.3, hs],
    [-hx, -4.3],
    [-hx, 2.3],
    [hx, -4.3],
    [hx, 2.3],
  ])
    b.block(x, 0, z, 1, 3.4, 1, 'panelwhite').block(x, 3.4, z, 1.1, 0.25, 1.1, 'trim', false);
  // shuttle (collision hull) + cargo + robot arms + gantry
  b.prop('shuttle', 0, 0, -1, 0, 1);
  b.block(0, 0, -1.5, 4.6, 2.4, 9, 'invisible').block(0, 0, -1, 9, 0.9, 2.4, 'invisible');
  b.block(-8, 0, -8, 2.4, 2.4, 2.4, 'cont_teal').block(-8, 2.4, -8, 2.4, 2.4, 2.4, 'cont_red');
  b.block(-10.6, 0, -8, 2.4, 2.4, 2.4, 'cont_green');
  b.block(-8, 0, 7, 2.4, 2.4, 2.4, 'cont_green');
  b.block(9, 0, 7.5, 2.4, 2.4, 2.4, 'cont_steel');
  b.block(8, 0, -9, 2.4, 2.4, 2.4, 'cont_blue').block(10.6, 0, -9, 2.4, 1.2, 2.4, 'crate');
  b.crate(-10, 3, 1.2, 'crate').crate(5, 8.5, 1.1, 'crate');
  b.prop('robot_arm', -5.5, 0, -9, 0.6, 1).prop('robot_arm', 6, 0, 5, -2.4, 1);
  b.block(-5.5, 0, -9, 1.2, 1, 1.2, 'invisible').block(6, 0, 5, 1.2, 1, 1.2, 'invisible');
  b.prop('gantry', 0, 7, -1, 0, 1, { size: [28, 0.8, 1.2] });
  b.prop('gantry', 0, 7.2, -6, 0.5, 1, { size: [24, 0.8, 1] });
  b.light(0, 8, -1, 0xdff4ff, 8, 26);
  b.callout('hangar', 'حظيرة المكوك', 'Hangar', -hx, hn, hx, hs);

  // ---------------- West & east galleries (upper walkways) ----------------
  for (const side of [-1, 1]) {
    const inner = side * 33;
    const outer = side * H;
    b.floor(Math.min(inner, outer), -33, Math.max(inner, outer), 14, TOP, 'deckdark', 0.4);
    b.rail(inner, -28, inner, 14, TOP, 'glassrail');
    b.box(inner - 0.2, TOP, -28, inner + 0.2, TOP + 0.12, 14, 'trim', false);
    b.box(
      Math.min(inner, outer),
      TOP - 0.55,
      14,
      Math.max(inner, outer),
      TOP - 0.4,
      14.1,
      'lightstrip',
      false,
    );
    // stairs down from the north end of the gallery toward the south
    const sx0 = side < 0 ? -33 : 29;
    const sx1 = side < 0 ? -29 : 33;
    b.stairs(sx0, -30, sx1, -18, 0, TOP, '-z', 'steelstep');
    b.rail(side < 0 ? -29 : 29, -30, side < 0 ? -29 : 29, -18, 0, 'glassrail');
    for (const z of [-14, -2, 10]) b.block(inner, 0, z, 0.6, TOP - 0.4, 0.6, 'steel');
    // consoles up top
    b.block(side * 38.5, TOP, -10, 1.2, 1.1, 2.4, 'console').prop(
      'screens',
      side * 38.5,
      TOP + 1.1,
      -10,
      side < 0 ? Math.PI / 2 : -Math.PI / 2,
      1,
    );
  }
  b.callout('west_gallery', 'الشرفة الغربية', 'West Gallery', -H, -30, -33, 14, TOP - 0.5, 12);
  b.callout('east_gallery', 'الشرفة الشرقية', 'East Gallery', 33, -30, H, 14, TOP - 0.5, 12);

  // ---------------- Site A: Cryo Bay (west) ----------------
  for (let i = 0; i < 4; i++) {
    b.block(-37, 0, -24 + i * 3.2, 2, 2.4, 2.2, 'invisible');
    b.prop('cryo_pod', -37, 0, -24 + i * 3.2, Math.PI / 2, 1);
  }
  b.block(-24, 0, -18, 2.4, 2.4, 6, 'cont_red').block(-24, 2.4, -17, 2.4, 2.4, 2.4, 'cont_teal');
  b.block(-28, 0, -4, 3, 1.2, 1.4, 'crate').block(-20, 0, 2, 1.4, 1.4, 1.4, 'crate');
  b.prop('forklift', -18, 0, -10, 0.8, 1);
  b.block(-18, 0, -10, 1.8, 2, 2.4, 'invisible');
  b.block(-30, 0, -14, 1.4, 1.2, 1, 'console').prop('screens', -30, 1.2, -14, Math.PI, 1);
  b.prop('fuel_tank', -26, 0, 6, 0, 1).prop('fuel_tank', -24.6, 0, 6.4, 0, 1);
  b.block(-25.3, 0, 6.2, 3, 2.4, 1.6, 'invisible');
  b.light(-26, 4, -10, 0xbfe6ff, 6, 18);
  b.callout('cryo', 'غرفة التبريد', 'Cryo Bay', -33, -30, -14, 8, -1, TOP - 0.5);

  // ---------------- Site B: Cargo Bay (east) ----------------
  b.block(24, 0, -20, 2.4, 2.4, 6, 'cont_blue').block(24, 2.4, -21, 2.4, 2.4, 2.4, 'cont_steel');
  b.block(30, 0, -8, 6, 2.4, 2.4, 'cont_green').block(29, 2.4, -8, 2.4, 2.4, 2.4, 'cont_red');
  b.block(20, 0, 0, 2.4, 2.4, 2.4, 'cont_teal');
  b.crate(26, 4, 1.2, 'crate', 0, 2).crate(27.2, 4, 1.2, 'crate');
  b.prop('forklift', 33, 0, 4, -1.2, 1);
  b.block(33, 0, 4, 2.4, 2, 1.8, 'invisible');
  b.prop('fuel_tank', 36, 0, -24, 0, 1).prop('fuel_tank', 36, 0, -22.4, 0, 1);
  b.block(36, 0, -23.2, 1.6, 2.4, 3.2, 'invisible');
  b.light(27, 4, -10, 0xbfe6ff, 6, 18);
  b.callout('cargo', 'مخزن الشحن', 'Cargo Bay', 14, -30, 33, 8, -1, TOP - 0.5);

  // ---------------- North: observation deck (defenders) ----------------
  b.block(-12, 0, -26, 3, 1.1, 1.2, 'console').prop('screens', -12, 1.1, -26, 0, 1);
  b.block(12, 0, -26, 3, 1.1, 1.2, 'console').prop('screens', 12, 1.1, -26, 0, 1);
  b.block(0, 0, -20, 4, 1.2, 1.2, 'crate');
  b.block(-20, 0, -34, 1.4, 2.2, 1.4, 'cont_steel').block(20, 0, -34, 1.4, 2.2, 1.4, 'cont_steel');
  b.callout('observation', 'منصة المراقبة', 'Observation Deck', -29, -H, 29, -14);

  // ---------------- South: modules + airlock (attackers) ----------------
  const module = (x0: number, x1: number, doorN: [number, number], doorS: [number, number]) => {
    b.wallX(x0, x1, 16, 0, 4, 'panelwhite', 0.4, [doorN]);
    b.wallX(x0, x1, 28, 0, 4, 'panelwhite', 0.4, [doorS]);
    b.wallZ(16, 28, x0, 0, 4, 'panelwhite', 0.4, [[20, 24]]);
    b.wallZ(16, 28, x1, 0, 4, 'panelwhite', 0.4, [[20, 24]]);
    b.box(x0, 4, 16, x1, 4.4, 28, 'hull');
    b.box(doorN[0], 3, 15.7, doorN[1], 4, 16.3, 'trim');
    b.box(doorS[0], 3, 27.7, doorS[1], 4, 28.3, 'trim');
    for (const x of [x0, x1]) b.box(x - 0.3, 3, 20, x + 0.3, 4, 24, 'trim');
    b.box(x0 + 0.3, 3.7, 21.8, x1 - 0.3, 3.85, 22.2, 'lightstrip', false);
  };
  module(-32, -12, [-24, -20], [-18, -14]);
  module(12, 32, [20, 24], [14, 18]);
  b.crate(-27, 25, 1.2, 'crate', 0, 2)
    .crate(-16, 19, 1.2, 'crate')
    .block(-22, 0, 22, 1.2, 1.8, 3, 'cont_steel');
  b.crate(27, 25, 1.2, 'crate', 0, 2).crate(16, 19, 1.2, 'crate').block(22, 0, 22, 1.2, 1.8, 3, 'cont_steel');
  b.prop('airlock', 0, 0, H - 0.4, 0, 1);
  b.block(-8, 0, 30, 2.4, 1.2, 1.2, 'crate').block(8, 0, 30, 2.4, 1.2, 1.2, 'crate');
  b.block(0, 0, 20, 3, 1.2, 1.2, 'crate');
  b.callout('sw_module', 'الوحدة الغربية', 'West Module', -32, 16, -12, 28);
  b.callout('se_module', 'الوحدة الشرقية', 'East Module', 12, 16, 32, 28);
  b.callout('corridor', 'الممر', 'Corridor', -12, 12, 12, 28);
  b.callout('airlock', 'غرفة الضغط', 'Airlock', -H, 28, H, H);
  b.callout('west_lane', 'الممر الغربي', 'West Walk', -H, 8, -32, 28, -1, TOP - 0.5);
  b.callout('east_lane', 'الممر الشرقي', 'East Walk', 32, 8, H, 28, -1, TOP - 0.5);

  b.light(-24, 3.5, 22, 0xffffff, 4, 12).light(24, 3.5, 22, 0xffffff, 4, 12).light(0, 6, 30, 0xffd9a0, 5, 18);

  return finish(b, {
    id: 'station',
    nameAr: 'المدار',
    nameEn: 'Orbit Station',
    descAr: 'حظيرة شحن في محطة فضائية، نوافذها العملاقة تطل على الأرض.',
    half: H,
    viewCut: 13,
    theme: {
      sky: 'space',
      background: 0x02040a,
      fog: 0x0b1220,
      fogNear: 60,
      fogFar: 400,
      hemiSky: 0xdfe8f5,
      hemiGround: 0x4a5462,
      hemiIntensity: 1.1,
      sunColor: 0xffffff,
      sunIntensity: 2.0,
      sunDir: [-0.4, 0.8, -0.6],
      ambient: 'station',
    },
    materials: {
      deck: { color: 0x9aa1aa, texture: 'metal', tile: 2 },
      deckdark: { color: 0x666e78, texture: 'metal', tile: 2 },
      stripes: { color: 0xe0b020, texture: 'stripes', tile: 1.2 },
      hull: { color: 0xc9ced6, texture: 'panel', tile: 3 },
      panelwhite: { color: 0xe3e6ea, texture: 'panel', tile: 2 },
      trim: { color: 0xd9822b },
      frame: { color: 0x3a414c, texture: 'metal', tile: 1 },
      window: { color: 0x9fcfff, opacity: 0.12, shiny: true },
      glassrail: { color: 0x9fd8ff, opacity: 0.28, shiny: true },
      steel: { color: 0x7a828c, texture: 'metal', tile: 1 },
      steelstep: { color: 0x5d646d, texture: 'grate', tile: 0.6 },
      lightstrip: { color: 0xbff4ff, emissive: 0x9fe8ff },
      console: { color: 0x3a4350, texture: 'panel', tile: 1 },
      crate: { color: 0xb7a27a, texture: 'panel', tile: 1.2 },
      cont_red: { color: 0x9b4436, texture: 'panel', tile: 1.2 },
      cont_teal: { color: 0x3f7b80, texture: 'panel', tile: 1.2 },
      cont_green: { color: 0x56704f, texture: 'panel', tile: 1.2 },
      cont_blue: { color: 0x3c5a7a, texture: 'panel', tile: 1.2 },
      cont_steel: { color: 0x8a929c, texture: 'panel', tile: 1.2 },
      invisible: { color: 0, opacity: 0 },
    },
    spawns: {
      saqr: spawnGrid(0, 0, 33, 0),
      aqrab: spawnGrid(0, 0, -30, Math.PI),
    },
    sites: {
      A: zone('A', 'الموقع A — التبريد', 'Site A — Cryo', -33, -28, -16, 6, -1, 4),
      B: zone('B', 'الموقع B — الشحن', 'Site B — Cargo', 16, -28, 33, 6, -1, 4),
    },
    buyZones: {
      saqr: zone('buy_saqr', 'منطقة الشراء', 'Buy zone', -12, 28, 12, H),
      aqrab: zone('buy_aqrab', 'منطقة الشراء', 'Buy zone', -16, -H, 16, -24),
    },
  });
}
