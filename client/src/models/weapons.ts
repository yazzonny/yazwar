import * as THREE from 'three';
import type { WeaponId } from '@yazwar/shared';
import { box, cyl, group, mat, mergeStatic } from './kit';
import { applyWeaponFinish } from './finish';

/**
 * Low-poly weapon models built from primitives.
 * Convention: origin at the pistol grip, barrel points toward -Z, top is +Y. Units are metres.
 */
export type WeaponModelId =
  | 'hornet'
  | 'mamba'
  | 'wasp'
  | 'boar'
  | 'dhub'
  | 'heron'
  | 'hurricane'
  | 'raad'
  | 'sahm'
  | 'nasr'
  | 'gnat'
  | 'sparrow'
  | 'khanjar'
  | 'rumman'
  | 'dabab'
  | 'barq';

/** Model used for each gameplay weapon (the decoy grenade looks like a flash). */
export function modelFor(id: WeaponId): WeaponModelId {
  return id === 'wahm' ? 'barq' : (id as WeaponModelId);
}

/** Muzzle tip in model space, for flashes and tracers. */
export const MUZZLE: Partial<Record<WeaponModelId, [number, number, number]>> = {
  raad: [0, 0.035, -0.83],
  sahm: [0, 0.045, -0.81],
  nasr: [0, 0.06, -1.1],
  gnat: [0, 0.04, -0.29],
  sparrow: [0, 0.045, -0.2],
  hornet: [0, 0.05, -0.21],
  mamba: [0, 0.065, -0.29],
  wasp: [0, 0.045, -0.46],
  boar: [0, 0.06, -0.93],
  dhub: [0, 0.04, -0.66],
  heron: [0, 0.05, -1.04],
  hurricane: [0, 0.05, -0.88],
};

export const WEAPON_MODEL_INFO: Record<WeaponModelId, { en: string; kind: string }> = {
  raad: { en: 'Raad', kind: 'Rifle' },
  sahm: { en: 'Sahm', kind: 'Rifle' },
  nasr: { en: 'Nasr', kind: 'Sniper' },
  gnat: { en: 'Gnat', kind: 'SMG' },
  sparrow: { en: 'Sparrow', kind: 'Pistol' },
  hornet: { en: 'Hornet', kind: 'Machine pistol' },
  mamba: { en: 'Mamba', kind: 'Heavy revolver' },
  wasp: { en: 'Wasp', kind: 'SMG' },
  boar: { en: 'Boar', kind: 'Pump shotgun' },
  dhub: { en: 'Dhub', kind: 'Rifle' },
  heron: { en: 'Heron', kind: 'Semi-auto sniper' },
  hurricane: { en: 'Hurricane', kind: 'LMG' },
  khanjar: { en: 'Khanjar', kind: 'Knife' },
  rumman: { en: 'Rumman', kind: 'Frag grenade' },
  dabab: { en: 'Dabab', kind: 'Smoke grenade' },
  barq: { en: 'Barq', kind: 'Flash grenade' },
};

const STEEL = 0x34363b;
const DARK = 0x1c1e22;
const WOOD = 0x8a4a22;
const WOOD_DARK = 0x6b3818;

/** Built once per weapon; every request gets a light copy sharing geometry and materials. */
const templates = new Map<WeaponModelId, THREE.Group>();

/**
 * A weapon model. Copies share the template's geometry and materials, so switching weapons (players and
 * bots do it all the time) costs no new GPU uploads and leaks nothing.
 */
export function buildWeapon(id: WeaponModelId): THREE.Group {
  let t = templates.get(id);
  if (!t) {
    t = buildWeaponModel(id);
    // the template lives for the whole session: its copies must never free the shared geometry
    t.traverse((o) => delete o.userData.ownsGeometry);
    templates.set(id, t);
  }
  return t.clone(true);
}

function buildWeaponModel(id: WeaponModelId): THREE.Group {
  const g = new THREE.Group();
  g.name = `weapon:${id}`;
  switch (id) {
    case 'raad':
      buildRaad(g);
      break;
    case 'sahm':
      buildSahm(g);
      break;
    case 'nasr':
      buildNasr(g);
      break;
    case 'gnat':
      buildGnat(g);
      break;
    case 'sparrow':
      buildSparrow(g);
      break;
    case 'hornet':
      buildHornet(g);
      break;
    case 'mamba':
      buildMamba(g);
      break;
    case 'wasp':
      buildWasp(g);
      break;
    case 'boar':
      buildBoar(g);
      break;
    case 'dhub':
      buildDhub(g);
      break;
    case 'heron':
      buildHeron(g);
      break;
    case 'hurricane':
      buildHurricane(g);
      break;
    case 'khanjar':
      buildKhanjar(g);
      break;
    case 'rumman':
      buildRumman(g);
      break;
    case 'dabab':
      buildDabab(g);
      break;
    case 'barq':
      buildBarq(g);
      break;
  }
  applyWeaponFinish(g);
  mergeStatic(g);
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  return g;
}

/** Raad: classic wood-furniture assault rifle with a curved magazine. */
function buildRaad(g: THREE.Group): void {
  box(g, 0.06, 0.085, 0.34, STEEL, 0, 0.035, -0.07); // receiver
  box(g, 0.05, 0.025, 0.3, mat(0x3e4046, { shiny: true }), 0, 0.09, -0.06); // dust cover
  box(g, 0.05, 0.075, 0.3, WOOD, 0, 0.0, 0.24, -0.14); // stock
  box(g, 0.054, 0.11, 0.03, WOOD_DARK, 0, -0.02, 0.39, -0.14); // butt plate
  box(g, 0.04, 0.11, 0.05, WOOD, 0, -0.065, 0.03, -0.35); // pistol grip
  box(g, 0.012, 0.04, 0.07, DARK, 0, -0.02, -0.04); // trigger guard
  box(g, 0.066, 0.06, 0.2, WOOD, 0, 0.02, -0.34); // lower handguard
  box(g, 0.046, 0.035, 0.19, WOOD_DARK, 0, 0.075, -0.33); // upper handguard / gas tube cover
  cyl(g, 0.012, 0.34, STEEL, 0, 0.035, -0.6); // barrel
  cyl(g, 0.007, 0.14, STEEL, 0, 0.065, -0.5); // gas tube
  box(g, 0.015, 0.06, 0.02, STEEL, 0, 0.075, -0.65); // front sight
  cyl(g, 0.017, 0.05, DARK, 0, 0.035, -0.79); // muzzle
  box(g, 0.02, 0.03, 0.04, STEEL, 0, 0.1, -0.2); // rear sight
  // Curved magazine: stepped segments tilting forward.
  const magMat = mat(0x2b2c30);
  box(g, 0.04, 0.08, 0.075, magMat, 0, -0.04, -0.14);
  box(g, 0.04, 0.08, 0.075, magMat, 0, -0.11, -0.165, -0.3);
  box(g, 0.04, 0.08, 0.075, magMat, 0, -0.17, -0.21, -0.6);
  // --- detail ---
  for (let i = 0; i < 5; i++) box(g, 0.052, 0.006, 0.012, DARK, 0, 0.104, -0.17 + i * 0.05); // dust cover ribs
  for (const z of [-0.02, 0.06]) for (const y of [0.0, 0.05]) cyl(g, 0.004, 0.064, STEEL, 0, y, z, 'x', 6); // rivets
  box(g, 0.006, 0.014, 0.09, STEEL, 0.033, 0.045, -0.02); // fire selector lever
  box(g, 0.008, 0.02, 0.03, STEEL, 0.034, 0.05, 0.03); // charging handle
  box(g, 0.026, 0.012, 0.08, STEEL, 0, 0.11, -0.2); // rear sight leaf
  cyl(g, 0.02, 0.02, STEEL, 0, 0.055, -0.66); // front sight block
  box(g, 0.004, 0.03, 0.012, STEEL, 0.012, 0.09, -0.66); // sight hood ears
  box(g, 0.004, 0.03, 0.012, STEEL, -0.012, 0.09, -0.66);
  box(g, 0.03, 0.03, 0.04, STEEL, 0, 0.055, -0.46); // gas block
  box(g, 0.03, 0.026, 0.02, DARK, 0, 0.045, -0.82, 0.4); // slanted muzzle brake
  box(g, 0.006, 0.02, 0.02, STEEL, 0.03, -0.0, 0.33); // rear sling swivel
  for (let i = 0; i < 3; i++)
    box(g, 0.042, 0.006, 0.03, mat(0x232427), 0, -0.04 - i * 0.065, -0.14 - i * 0.03, -0.3 * i); // magazine ribs
}

/** Sahm: black modular carbine with rails and a suppressor. */
function buildSahm(g: THREE.Group): void {
  const black = mat(0x1f2124);
  box(g, 0.055, 0.07, 0.28, black, 0, 0.045, -0.06); // upper
  box(g, 0.05, 0.06, 0.18, mat(0x26282c), 0, -0.005, -0.04); // lower
  box(g, 0.03, 0.016, 0.52, DARK, 0, 0.088, -0.22); // top rail
  box(g, 0.064, 0.066, 0.3, black, 0, 0.045, -0.35); // handguard
  for (let i = 0; i < 6; i++) box(g, 0.068, 0.008, 0.018, DARK, 0, 0.045, -0.23 - i * 0.045); // rail slots
  cyl(g, 0.011, 0.1, STEEL, 0, 0.045, -0.55); // barrel
  cyl(g, 0.023, 0.2, mat(0x141518), 0, 0.045, -0.7, 'z', 10); // suppressor
  cyl(g, 0.016, 0.16, DARK, 0, 0.04, 0.15); // buffer tube
  box(g, 0.05, 0.09, 0.13, black, 0, 0.01, 0.27); // stock
  box(g, 0.035, 0.1, 0.045, black, 0, -0.07, 0.04, -0.3); // grip
  box(g, 0.035, 0.16, 0.07, mat(0x2a2b2e), 0, -0.1, -0.1, -0.15); // magazine
  box(g, 0.022, 0.04, 0.03, DARK, 0, 0.11, 0.06); // rear sight
  box(g, 0.022, 0.045, 0.02, DARK, 0, 0.11, -0.47); // front sight
  box(g, 0.04, 0.02, 0.06, DARK, 0, 0.015, -0.05); // trigger guard area
  // --- detail ---
  // red-dot sight on the top rail
  box(g, 0.036, 0.012, 0.08, DARK, 0, 0.101, -0.02); // mount
  cyl(g, 0.02, 0.07, mat(0x1a1b1e, { rough: 0.4 }), 0, 0.125, -0.02, 'z', 16); // tube
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.016, 16),
    mat(0x3a5866, { shiny: true, emissive: 0x05121a, rough: 0.05 }),
  );
  lens.position.set(0, 0.125, -0.0555);
  lens.rotation.y = Math.PI;
  g.add(lens);
  cyl(g, 0.006, 0.02, DARK, 0.024, 0.125, -0.02, 'x', 8); // brightness knob
  for (let i = 0; i < 4; i++) box(g, 0.004, 0.02, 0.04, DARK, 0.034, 0.045, -0.26 - i * 0.06); // M-LOK style slots
  for (let i = 0; i < 4; i++) box(g, 0.004, 0.02, 0.04, DARK, -0.034, 0.045, -0.26 - i * 0.06);
  box(g, 0.05, 0.012, 0.02, DARK, 0, 0.088, 0.075); // charging handle
  cyl(g, 0.008, 0.025, DARK, 0.03, 0.06, 0.02, 'x', 8); // forward assist
  box(g, 0.004, 0.025, 0.05, mat(0x2c2e31), 0.03, 0.045, -0.04); // ejection port cover
  for (let i = 0; i < 4; i++)
    box(g, 0.038, 0.006, 0.072, mat(0x232427), 0, -0.05 - i * 0.03, -0.1 + i * 0.004, -0.15); // magazine ribs
  box(g, 0.054, 0.025, 0.11, mat(0x1b1c1f), 0, -0.04, 0.27); // stock cheek / adjustment lever
}

/** Nasr: olive bolt-action sniper with a large scope. */
function buildNasr(g: THREE.Group): void {
  const olive = mat(0x4f5b3a);
  box(g, 0.07, 0.09, 0.62, olive, 0, 0.0, -0.12); // fore stock
  box(g, 0.065, 0.17, 0.24, olive, 0, -0.03, 0.27); // butt
  box(g, 0.05, 0.05, 0.12, olive, 0, 0.075, 0.25); // cheek riser
  box(g, 0.07, 0.03, 0.06, mat(0x2b2f25), 0, -0.11, 0.37); // butt pad
  box(g, 0.04, 0.1, 0.05, olive, 0, -0.07, 0.07, -0.25); // grip
  box(g, 0.06, 0.07, 0.22, STEEL, 0, 0.07, -0.02); // action
  cyl(g, 0.014, 0.62, STEEL, 0, 0.06, -0.73); // barrel
  box(g, 0.04, 0.04, 0.06, DARK, 0, 0.06, -1.06); // muzzle brake
  // Scope
  const scope = mat(0x202225);
  cyl(g, 0.022, 0.34, scope, 0, 0.17, -0.06, 'z', 10);
  cyl(g, 0.034, 0.09, scope, 0, 0.17, -0.27, 'z', 10, 0.024); // objective bell
  cyl(g, 0.028, 0.07, scope, 0, 0.17, 0.13, 'z', 10); // eyepiece
  cyl(g, 0.012, 0.05, scope, 0, 0.2, -0.06, 'y'); // turret
  cyl(g, 0.012, 0.05, scope, 0.03, 0.17, -0.06, 'x'); // turret
  box(g, 0.02, 0.06, 0.02, DARK, 0, 0.12, -0.15); // mount
  box(g, 0.02, 0.06, 0.02, DARK, 0, 0.12, 0.03); // mount
  // Lens glint
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 10), mat(0x5fa8d8, { emissive: 0x16384e }));
  lens.position.set(0, 0.17, -0.316);
  lens.rotation.y = Math.PI;
  g.add(lens);
  cyl(g, 0.007, 0.06, STEEL, 0.05, 0.08, 0.05, 'x'); // bolt handle
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), mat(STEEL));
  knob.position.set(0.085, 0.08, 0.05);
  g.add(knob);
  box(g, 0.05, 0.08, 0.06, DARK, 0, -0.07, -0.08); // magazine
  box(g, 0.012, 0.012, 0.22, DARK, 0.02, -0.05, -0.5); // folded bipod legs
  box(g, 0.012, 0.012, 0.22, DARK, -0.02, -0.05, -0.5);
  // --- detail ---
  for (let i = 0; i < 6; i++) box(g, 0.072, 0.004, 0.022, mat(0x3d4630), 0, -0.047, -0.2 - i * 0.04); // fore-end stippling
  for (let i = 0; i < 4; i++) cyl(g, 0.016, 0.006, DARK, 0, 0.06, -0.48 - i * 0.12); // barrel flutes
  for (let i = 0; i < 3; i++) box(g, 0.042, 0.01, 0.008, mat(0x111111), 0, 0.06 + (i - 1) * 0.012, -1.06); // brake ports
  cyl(g, 0.036, 0.012, mat(0x2d3a26), 0, 0.17, -0.25, 'z', 12); // scope flip cap ring
  cyl(g, 0.016, 0.014, mat(0x8a8d92, { shiny: true }), 0, 0.226, -0.06, 'y', 12); // turret top
  box(g, 0.03, 0.008, 0.04, DARK, 0, -0.035, 0.0); // trigger guard
  box(g, 0.006, 0.022, 0.006, mat(0x8a8d92, { shiny: true }), 0, -0.03, 0.01); // trigger
  box(g, 0.004, 0.02, 0.04, STEEL, 0.034, -0.02, 0.33); // sling stud
}

/** Gnat: compact SMG with a front grip and folding stock. */
function buildGnat(g: THREE.Group): void {
  const black = mat(0x1e2023);
  box(g, 0.05, 0.085, 0.27, black, 0, 0.035, -0.07); // body
  box(g, 0.026, 0.014, 0.2, DARK, 0, 0.085, -0.07); // top rail
  cyl(g, 0.011, 0.08, STEEL, 0, 0.04, -0.24); // barrel
  box(g, 0.035, 0.1, 0.035, black, 0, -0.055, -0.17); // front vertical grip
  box(g, 0.036, 0.12, 0.048, black, 0, -0.07, 0.03, -0.2); // grip (mag well)
  box(g, 0.03, 0.13, 0.04, mat(0x2a2b2e), 0, -0.18, 0.055, 0.2); // long magazine
  box(g, 0.012, 0.035, 0.22, DARK, 0.032, 0.03, 0.14); // folded stock arm
  box(g, 0.02, 0.07, 0.02, DARK, 0.032, 0.0, 0.25); // stock pad
  // --- detail ---
  box(g, 0.006, 0.02, 0.05, mat(0x15161a), 0.026, 0.05, -0.03); // ejection port
  box(g, 0.008, 0.012, 0.03, STEEL, -0.027, 0.06, -0.08); // charging handle
  box(g, 0.012, 0.022, 0.012, DARK, 0, 0.1, 0.03); // rear sight
  box(g, 0.006, 0.02, 0.008, DARK, 0, 0.1, -0.15); // front sight
  box(g, 0.034, 0.008, 0.038, DARK, 0, -0.11, -0.17); // grip cap
  box(g, 0.032, 0.014, 0.044, DARK, 0, -0.245, 0.08, 0.2); // mag baseplate
}

/** Sparrow: dark polymer service pistol. */
function buildSparrow(g: THREE.Group): void {
  const slide = mat(0x2a2c30, { shiny: true });
  const frame = mat(0x1d1f22);
  box(g, 0.032, 0.035, 0.19, slide, 0, 0.045, -0.07); // slide
  for (let i = 0; i < 5; i++) box(g, 0.034, 0.025, 0.004, DARK, 0, 0.045, 0.0 + i * 0.008); // serrations
  box(g, 0.03, 0.025, 0.15, frame, 0, 0.015, -0.06); // frame
  cyl(g, 0.007, 0.02, STEEL, 0, 0.045, -0.17); // barrel tip
  box(g, 0.03, 0.11, 0.045, frame, 0, -0.045, 0.0, -0.25); // grip
  box(g, 0.026, 0.02, 0.05, DARK, 0, -0.105, 0.015, 0.25); // mag base
  box(g, 0.008, 0.035, 0.04, DARK, 0, -0.005, -0.04); // trigger guard
  box(g, 0.008, 0.012, 0.012, DARK, 0, 0.068, -0.15); // front sight
  box(g, 0.022, 0.012, 0.012, DARK, 0, 0.068, 0.01); // rear sight
  // --- detail ---
  box(g, 0.004, 0.016, 0.04, mat(0x15161a), 0.017, 0.052, -0.06); // ejection port
  box(g, 0.012, 0.022, 0.012, DARK, 0, 0.06, 0.03); // hammer
  box(g, 0.024, 0.01, 0.06, DARK, 0, -0.002, -0.1); // accessory rail
  box(g, 0.032, 0.012, 0.05, DARK, 0, -0.112, 0.03, -0.25); // magazine baseplate
  box(g, 0.006, 0.012, 0.02, DARK, 0.017, 0.02, -0.01); // slide release
}

/** Hornet: compact machine pistol with a long magazine and a folding brace. */
function buildHornet(g: THREE.Group): void {
  const poly = mat(0x2a2b2e);
  const tan = mat(0x9b8358);
  box(g, 0.034, 0.045, 0.2, poly, 0, 0.05, -0.08); // slide/upper
  box(g, 0.032, 0.03, 0.17, tan, 0, 0.018, -0.06); // frame
  cyl(g, 0.008, 0.04, STEEL, 0, 0.05, -0.2);
  box(g, 0.03, 0.11, 0.045, poly, 0, -0.045, 0.0, -0.2); // grip
  box(g, 0.026, 0.12, 0.034, mat(0x1d1e20), 0, -0.15, 0.02, -0.2); // long magazine below the grip
  box(g, 0.02, 0.05, 0.03, tan, 0, -0.005, -0.15); // front hand stop
  box(g, 0.012, 0.03, 0.14, DARK, 0.022, 0.02, 0.09); // folded brace
  // --- detail ---
  for (let i = 0; i < 4; i++) box(g, 0.036, 0.03, 0.004, DARK, 0, 0.05, -0.01 + i * 0.008); // slide serrations
  box(g, 0.008, 0.012, 0.012, DARK, 0, 0.078, -0.16); // front sight
  box(g, 0.02, 0.012, 0.012, DARK, 0, 0.078, 0.005); // rear sight
  box(g, 0.004, 0.018, 0.035, mat(0x15161a), 0.018, 0.055, -0.07); // ejection port
  box(g, 0.008, 0.035, 0.04, DARK, 0, -0.01, -0.03); // trigger guard
  box(g, 0.03, 0.014, 0.04, DARK, 0, -0.215, 0.04, -0.2); // mag baseplate
}

/** Mamba: heavy revolver with a big cylinder and a ribbed barrel. */
function buildMamba(g: THREE.Group): void {
  const chrome = mat(0xb8bcc2, { shiny: true });
  const dark = mat(0x2c2d30, { shiny: true });
  box(g, 0.03, 0.06, 0.12, chrome, 0, 0.04, -0.04); // frame
  cyl(g, 0.032, 0.06, dark, 0, 0.045, -0.06, 'z', 10); // cylinder
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cyl(g, 0.006, 0.062, DARK, Math.sin(a) * 0.022, 0.045 + Math.cos(a) * 0.022, -0.06);
  }
  cyl(g, 0.012, 0.18, chrome, 0, 0.065, -0.19); // barrel
  box(g, 0.012, 0.02, 0.18, chrome, 0, 0.082, -0.19); // top rib
  box(g, 0.01, 0.015, 0.012, DARK, 0, 0.098, -0.27); // front sight
  box(g, 0.034, 0.1, 0.05, WOOD_DARK, 0, -0.035, 0.03, -0.35); // wooden grip
  box(g, 0.012, 0.03, 0.03, DARK, 0, 0.09, 0.02); // hammer
  box(g, 0.008, 0.03, 0.035, DARK, 0, 0.0, -0.02); // trigger guard
  // --- detail ---
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    box(g, 0.006, 0.004, 0.04, DARK, Math.sin(a) * 0.032, 0.045 + Math.cos(a) * 0.032, -0.06, 0, 0, -a); // cylinder flutes
  }
  cyl(g, 0.008, 0.02, chrome, 0, 0.045, -0.095); // ejector rod head
  cyl(g, 0.005, 0.11, chrome, 0, 0.042, -0.15); // ejector rod
  box(g, 0.036, 0.008, 0.05, chrome, 0, -0.084, 0.05, -0.35); // grip butt cap
  for (let i = 0; i < 4; i++)
    box(g, 0.036, 0.004, 0.006, mat(0x2a1a10), 0, -0.01 - i * 0.02, 0.05 + i * 0.007, -0.35); // grip checkering
  box(g, 0.004, 0.02, 0.012, DARK, 0.016, 0.07, 0.0); // cylinder release
}

/** Wasp: boxy controllable SMG with a vented shroud and a green accent stripe. */
function buildWasp(g: THREE.Group): void {
  const body = mat(0x2b2d2f);
  box(g, 0.055, 0.08, 0.3, body, 0, 0.04, -0.12); // receiver
  box(g, 0.058, 0.012, 0.3, mat(0x4d7a3a), 0, 0.075, -0.12); // accent stripe
  box(g, 0.05, 0.05, 0.16, body, 0, 0.045, -0.33); // shroud
  for (let i = 0; i < 4; i++) box(g, 0.052, 0.012, 0.02, DARK, 0, 0.045, -0.27 - i * 0.035); // vents
  cyl(g, 0.01, 0.05, STEEL, 0, 0.045, -0.43);
  box(g, 0.026, 0.014, 0.24, DARK, 0, 0.092, -0.1); // top rail
  box(g, 0.034, 0.1, 0.045, body, 0, -0.06, 0.0, -0.25); // grip
  box(g, 0.03, 0.18, 0.04, mat(0x1e1f21), 0, -0.1, -0.13, 0.1); // long straight magazine
  box(g, 0.045, 0.07, 0.18, body, 0, 0.03, 0.12); // stock
  box(g, 0.05, 0.1, 0.03, mat(0x1d1e20), 0, 0.02, 0.22); // butt pad
  // --- detail ---
  box(g, 0.006, 0.02, 0.05, mat(0x15161a), 0.029, 0.05, -0.05); // ejection port
  box(g, 0.01, 0.014, 0.035, STEEL, -0.03, 0.06, -0.18); // side charging handle
  box(g, 0.022, 0.03, 0.015, DARK, 0, 0.11, 0.0); // rear diopter
  box(g, 0.022, 0.028, 0.012, DARK, 0, 0.11, -0.2); // front sight ring
  box(g, 0.008, 0.035, 0.05, DARK, 0, -0.015, -0.03); // trigger guard
  box(g, 0.006, 0.014, 0.012, DARK, 0.03, 0.03, 0.03); // selector
}

/** Boar: pump shotgun — long barrel, tube magazine, ribbed pump, wooden stock. */
function buildBoar(g: THREE.Group): void {
  box(g, 0.05, 0.07, 0.24, mat(0x2a2c2f), 0, 0.03, -0.06); // receiver
  cyl(g, 0.014, 0.72, STEEL, 0, 0.06, -0.56); // barrel
  cyl(g, 0.012, 0.6, mat(0x2f3134), 0, 0.03, -0.5); // tube magazine
  box(g, 0.06, 0.05, 0.18, WOOD, 0, 0.03, -0.42); // pump
  for (let i = 0; i < 5; i++) box(g, 0.062, 0.006, 0.012, WOOD_DARK, 0, 0.03, -0.35 - i * 0.03); // pump ribs
  box(g, 0.012, 0.012, 0.012, mat(0xd0b060, { shiny: true }), 0, 0.075, -0.9); // bead sight
  box(g, 0.045, 0.09, 0.3, WOOD, 0, -0.0, 0.22, -0.18); // stock
  box(g, 0.05, 0.12, 0.03, mat(0x1d1e20), 0, -0.04, 0.37, -0.18); // recoil pad
  box(g, 0.036, 0.09, 0.045, WOOD_DARK, 0, -0.05, 0.05, -0.3); // grip
  box(g, 0.01, 0.04, 0.06, DARK, 0, -0.01, -0.02); // trigger guard
  // --- detail ---
  cyl(g, 0.016, 0.03, STEEL, 0, 0.045, -0.82, 'z', 12); // magazine tube cap
  box(g, 0.012, 0.03, 0.02, STEEL, 0, 0.045, -0.8); // barrel clamp
  box(g, 0.004, 0.04, 0.1, mat(0x15161a), 0.026, 0.04, -0.06); // ejection port
  box(g, 0.006, 0.012, 0.03, DARK, 0, 0.068, -0.08); // receiver groove
  box(g, 0.008, 0.008, 0.02, STEEL, 0, 0.065, -0.02); // safety button
  for (let i = 0; i < 3; i++)
    box(g, 0.046, 0.004, 0.01, WOOD_DARK, 0, -0.035 - i * 0.02, 0.04 + i * 0.006, -0.3); // grip checkering
  cyl(g, 0.01, 0.02, STEEL, 0, -0.02, 0.33, 'x', 8); // sling swivel
}

/** Dhub: cheap rifle — stamped receiver, skeleton stock, wooden handguard, short barrel. */
function buildDhub(g: THREE.Group): void {
  const metal = mat(0x3d3f42);
  box(g, 0.055, 0.075, 0.3, metal, 0, 0.035, -0.06); // receiver
  box(g, 0.06, 0.055, 0.18, WOOD, 0, 0.025, -0.3); // handguard
  cyl(g, 0.011, 0.26, STEEL, 0, 0.04, -0.52); // barrel
  box(g, 0.012, 0.05, 0.015, DARK, 0, 0.075, -0.58); // front post
  box(g, 0.035, 0.1, 0.045, mat(0x2a2b2e), 0, -0.06, 0.03, -0.3); // grip
  box(g, 0.035, 0.15, 0.065, mat(0x2a2b2e), 0, -0.1, -0.12, -0.25); // magazine
  // skeleton stock: two rods and a butt plate
  box(g, 0.012, 0.012, 0.25, DARK, 0.016, 0.05, 0.2);
  box(g, 0.012, 0.012, 0.25, DARK, 0.016, -0.0, 0.2, 0.1);
  box(g, 0.03, 0.09, 0.02, DARK, 0, 0.02, 0.33);
  // --- detail ---
  for (let i = 0; i < 3; i++) box(g, 0.058, 0.006, 0.18, WOOD_DARK, 0, -0.002 + i * 0.012, -0.3, 0, 0, 0); // handguard grain bands
  box(g, 0.004, 0.02, 0.06, mat(0x15161a), 0.028, 0.045, -0.03); // ejection port
  box(g, 0.01, 0.014, 0.03, STEEL, 0.032, 0.05, 0.03); // charging handle
  box(g, 0.004, 0.03, 0.03, STEEL, 0.028, 0.015, 0.02); // selector
  box(g, 0.024, 0.02, 0.04, DARK, 0, 0.08, -0.12); // rear sight block
  for (let i = 0; i < 3; i++)
    box(g, 0.038, 0.006, 0.065, mat(0x1d1e20), 0, -0.06 - i * 0.04, -0.11 - i * 0.012, -0.25); // mag ribs
  box(g, 0.018, 0.018, 0.04, DARK, 0, 0.04, -0.66); // flash hider
}

/** Heron: semi-auto sniper — tan, box magazine, large scope, bipod. */
function buildHeron(g: THREE.Group): void {
  const tan = mat(0x9b8a62);
  box(g, 0.06, 0.08, 0.36, tan, 0, 0.03, -0.08); // receiver
  box(g, 0.065, 0.07, 0.3, tan, 0, 0.03, -0.42); // handguard
  cyl(g, 0.014, 0.42, STEEL, 0, 0.05, -0.78); // barrel
  box(g, 0.035, 0.035, 0.07, DARK, 0, 0.05, -1.0); // muzzle brake
  const scope = mat(0x1f2022);
  cyl(g, 0.024, 0.36, scope, 0, 0.15, -0.08, 'z', 12);
  cyl(g, 0.036, 0.09, scope, 0, 0.15, -0.3, 'z', 12, 0.026);
  cyl(g, 0.03, 0.06, scope, 0, 0.15, 0.13, 'z', 12);
  box(g, 0.022, 0.06, 0.022, DARK, 0, 0.1, -0.18);
  box(g, 0.022, 0.06, 0.022, DARK, 0, 0.1, 0.02);
  box(g, 0.05, 0.12, 0.08, mat(0x2a2b2e), 0, -0.07, -0.08); // box magazine
  box(g, 0.04, 0.11, 0.05, tan, 0, -0.07, 0.1, -0.3); // grip
  box(g, 0.055, 0.15, 0.28, tan, 0, -0.01, 0.3); // stock
  box(g, 0.012, 0.012, 0.24, DARK, 0.03, -0.04, -0.55); // folded bipod
  box(g, 0.012, 0.012, 0.24, DARK, -0.03, -0.04, -0.55);
  // --- detail ---
  for (let i = 0; i < 5; i++) box(g, 0.004, 0.022, 0.04, mat(0x6e6246), 0.034, 0.03, -0.32 - i * 0.05); // handguard slots
  for (let i = 0; i < 5; i++) box(g, 0.004, 0.022, 0.04, mat(0x6e6246), -0.034, 0.03, -0.32 - i * 0.05);
  box(g, 0.03, 0.012, 0.6, DARK, 0, 0.075, -0.25); // top rail
  cyl(g, 0.014, 0.04, scope, 0, 0.19, -0.08, 'y', 12); // elevation turret
  cyl(g, 0.014, 0.04, scope, 0.04, 0.15, -0.08, 'x', 12); // windage turret
  box(g, 0.006, 0.02, 0.05, mat(0x15161a), 0.031, 0.04, -0.05); // ejection port
  box(g, 0.012, 0.016, 0.03, STEEL, -0.034, 0.05, 0.05); // charging handle
  box(g, 0.056, 0.05, 0.08, mat(0x2a2b2e), 0, 0.075, 0.33); // adjustable cheek piece
  box(g, 0.06, 0.16, 0.03, mat(0x1d1e20), 0, -0.01, 0.455); // recoil pad
}

/** Hurricane: light machine gun — ammo box, carry handle, heavy finned barrel, bipod. */
function buildHurricane(g: THREE.Group): void {
  const body = mat(0x35373a);
  box(g, 0.07, 0.1, 0.42, body, 0, 0.04, -0.08); // receiver
  box(g, 0.075, 0.04, 0.22, mat(0x2a2b2e), 0, 0.105, -0.05); // feed cover
  cyl(g, 0.02, 0.55, STEEL, 0, 0.05, -0.6); // heavy barrel
  for (let i = 0; i < 6; i++) cyl(g, 0.028, 0.012, DARK, 0, 0.05, -0.36 - i * 0.04); // cooling fins
  box(g, 0.012, 0.05, 0.12, DARK, 0, 0.16, -0.2); // carry handle post
  box(g, 0.03, 0.015, 0.14, DARK, 0, 0.19, -0.2); // carry handle
  box(g, 0.09, 0.12, 0.13, mat(0x4f5534), -0.075, -0.04, -0.06); // ammo box (side)
  box(g, 0.04, 0.11, 0.05, body, 0, -0.07, 0.12, -0.3); // grip
  box(g, 0.06, 0.12, 0.26, body, 0, 0.02, 0.32); // stock
  box(g, 0.015, 0.2, 0.015, DARK, 0.03, -0.07, -0.72, 0.3); // bipod legs
  box(g, 0.015, 0.2, 0.015, DARK, -0.03, -0.07, -0.72, 0.3);
  // --- detail ---
  box(g, 0.05, 0.05, 0.2, mat(0x2a2b2e), 0, -0.0, -0.36); // handguard under the barrel
  for (let i = 0; i < 4; i++) box(g, 0.052, 0.008, 0.02, DARK, 0, -0.02, -0.29 - i * 0.045); // handguard vents
  // ammo belt from the box into the feed tray
  for (let i = 0; i < 6; i++) {
    const r = cyl(
      g,
      0.006,
      0.05,
      mat(0xb08a3a, { shiny: true }),
      -0.04 + i * 0.008,
      0.06 + i * 0.006,
      -0.07,
      'z',
      6,
    );
    r.rotation.y = 0.3;
  }
  box(g, 0.004, 0.08, 0.1, mat(0x3c4128), -0.121, -0.04, -0.06); // ammo box lid seam
  box(g, 0.015, 0.03, 0.04, DARK, -0.075, 0.03, -0.06); // ammo box latch
  box(g, 0.018, 0.02, 0.03, DARK, 0, 0.1, -0.86); // front sight
  box(g, 0.035, 0.03, 0.05, DARK, 0, 0.05, -0.9); // flash hider
  box(g, 0.012, 0.014, 0.04, STEEL, 0.038, 0.05, -0.02); // charging handle
}

/** Khanjar: curved dagger with a dark grip and brass guard. */
function buildKhanjar(g: THREE.Group): void {
  const blade = mat(0xc9ced4, { shiny: true });
  box(g, 0.025, 0.035, 0.11, mat(0x3a2418), 0, 0, 0.0); // grip
  box(g, 0.03, 0.04, 0.012, mat(0xb08a3a, { shiny: true }), 0, 0, -0.06); // guard
  box(g, 0.006, 0.032, 0.1, blade, 0, 0.002, -0.115); // blade base
  box(g, 0.005, 0.026, 0.08, blade, 0, 0.012, -0.2, 0.25); // blade curve
  box(g, 0.004, 0.016, 0.05, blade, 0, 0.03, -0.255, 0.55); // tip
  box(g, 0.028, 0.03, 0.02, mat(0xb08a3a, { shiny: true }), 0, 0, 0.06); // pommel
}

/** Rumman: olive frag grenade (rounded body, spoon, pin ring). */
function buildRumman(g: THREE.Group): void {
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 1), mat(0x4e5a2c));
  body.scale.set(1, 1.15, 1);
  g.add(body);
  cyl(g, 0.016, 0.03, STEEL, 0, 0.06, 0, 'y'); // fuse neck
  box(g, 0.018, 0.09, 0.008, mat(0x7c7f74), 0.012, 0.03, 0.045, 0, 0, -0.1); // spoon
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.003, 4, 12), mat(0x9a9a9a));
  ring.position.set(-0.03, 0.075, 0);
  ring.rotation.y = Math.PI / 2;
  g.add(ring);
}

/** Dabab: silver smoke canister. */
function buildDabab(g: THREE.Group): void {
  cyl(g, 0.03, 0.12, mat(0xb8bcc2, { shiny: true }), 0, 0, 0, 'y', 12);
  cyl(g, 0.031, 0.025, mat(0x6f8394), 0, 0.01, 0, 'y', 12); // label band
  cyl(g, 0.028, 0.012, mat(0x8a8d92), 0, 0.066, 0, 'y', 12); // cap
  cyl(g, 0.012, 0.02, STEEL, 0, 0.08, 0, 'y');
  box(g, 0.016, 0.1, 0.008, mat(0x8a8d92), 0.012, 0.03, 0.034, 0, 0, -0.08); // spoon
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.003, 4, 12), mat(0x9a9a9a));
  ring.position.set(-0.026, 0.09, 0);
  ring.rotation.y = Math.PI / 2;
  g.add(ring);
}

/** Barq: perforated blue-grey flash grenade. */
function buildBarq(g: THREE.Group): void {
  cyl(g, 0.028, 0.12, mat(0x5b6f80), 0, 0, 0, 'y', 10);
  const hole = mat(0x1a1f24);
  const holes = group(g);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + row * 0.6;
      box(
        holes,
        0.012,
        0.016,
        0.004,
        hole,
        Math.sin(a) * 0.028,
        -0.03 + row * 0.03,
        Math.cos(a) * 0.028,
        0,
        a,
      );
    }
  }
  cyl(g, 0.026, 0.012, mat(0x3f4a55), 0, 0.066, 0, 'y', 10);
  cyl(g, 0.012, 0.02, STEEL, 0, 0.08, 0, 'y');
  box(g, 0.016, 0.1, 0.008, mat(0x8a8d92), 0.012, 0.03, 0.032, 0, 0, -0.08);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.003, 4, 12), mat(0x9a9a9a));
  ring.position.set(-0.026, 0.09, 0);
  ring.rotation.y = Math.PI / 2;
  g.add(ring);
}
