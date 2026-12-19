import * as THREE from 'three';
import type { WeaponId } from '@yazwar/shared';
import { box, cyl, group, mat, mergeStatic } from './kit';

/**
 * Low-poly weapon models built from primitives.
 * Convention: origin at the pistol grip, barrel points toward -Z, top is +Y. Units are metres.
 * Other weapons from the design doc are added in phase 5.
 */
export type WeaponModelId =
  'raad' | 'sahm' | 'nasr' | 'gnat' | 'sparrow' | 'khanjar' | 'rumman' | 'dabab' | 'barq';

/** Model used for each gameplay weapon (some share a model until phase 5 adds their own). */
export function modelFor(id: WeaponId): WeaponModelId {
  switch (id) {
    case 'khanjar':
      return 'khanjar';
    case 'sparrow':
    case 'hornet':
    case 'mamba':
      return 'sparrow';
    case 'gnat':
    case 'wasp':
      return 'gnat';
    case 'sahm':
      return 'sahm';
    case 'nasr':
    case 'heron':
      return 'nasr';
    case 'rumman':
      return 'rumman';
    case 'barq':
    case 'wahm':
      return 'barq';
    case 'dabab':
      return 'dabab';
    default:
      return 'raad';
  }
}

/** Muzzle tip in model space, for flashes and tracers. */
export const MUZZLE: Partial<Record<WeaponModelId, [number, number, number]>> = {
  raad: [0, 0.035, -0.83],
  sahm: [0, 0.045, -0.81],
  nasr: [0, 0.06, -1.1],
  gnat: [0, 0.04, -0.29],
  sparrow: [0, 0.045, -0.2],
};

export const WEAPON_MODEL_INFO: Record<WeaponModelId, { en: string; ar: string; kind: string }> = {
  raad: { en: 'Raad', ar: 'رعد', kind: 'Rifle' },
  sahm: { en: 'Sahm', ar: 'سهم', kind: 'Rifle' },
  nasr: { en: 'Nasr', ar: 'نسر', kind: 'Sniper' },
  gnat: { en: 'Gnat', ar: 'نات', kind: 'SMG' },
  sparrow: { en: 'Sparrow', ar: 'عصفور', kind: 'Pistol' },
  khanjar: { en: 'Khanjar', ar: 'خنجر', kind: 'Knife' },
  rumman: { en: 'Rumman', ar: 'رمّان', kind: 'Frag grenade' },
  dabab: { en: 'Dabab', ar: 'ضباب', kind: 'Smoke grenade' },
  barq: { en: 'Barq', ar: 'برق', kind: 'Flash grenade' },
};

const STEEL = 0x34363b;
const DARK = 0x1c1e22;
const WOOD = 0x8a4a22;
const WOOD_DARK = 0x6b3818;

export function buildWeapon(id: WeaponModelId): THREE.Group {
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
  box(g, 0.04, 0.11, 0.05, WOOD, 0, -0.065, 0.03, 0.35); // pistol grip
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
  box(g, 0.035, 0.1, 0.045, black, 0, -0.07, 0.04, 0.3); // grip
  box(g, 0.035, 0.16, 0.07, mat(0x2a2b2e), 0, -0.1, -0.1, -0.15); // magazine
  box(g, 0.022, 0.04, 0.03, DARK, 0, 0.11, 0.06); // rear sight
  box(g, 0.022, 0.045, 0.02, DARK, 0, 0.11, -0.47); // front sight
  box(g, 0.04, 0.02, 0.06, DARK, 0, 0.015, -0.05); // trigger guard area
}

/** Nasr: olive bolt-action sniper with a large scope. */
function buildNasr(g: THREE.Group): void {
  const olive = mat(0x4f5b3a);
  box(g, 0.07, 0.09, 0.62, olive, 0, 0.0, -0.12); // fore stock
  box(g, 0.065, 0.17, 0.24, olive, 0, -0.03, 0.27); // butt
  box(g, 0.05, 0.05, 0.12, olive, 0, 0.075, 0.25); // cheek riser
  box(g, 0.07, 0.03, 0.06, mat(0x2b2f25), 0, -0.11, 0.37); // butt pad
  box(g, 0.04, 0.1, 0.05, olive, 0, -0.07, 0.07, 0.25); // grip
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
}

/** Gnat: compact SMG with a front grip and folding stock. */
function buildGnat(g: THREE.Group): void {
  const black = mat(0x1e2023);
  box(g, 0.05, 0.085, 0.27, black, 0, 0.035, -0.07); // body
  box(g, 0.026, 0.014, 0.2, DARK, 0, 0.085, -0.07); // top rail
  cyl(g, 0.011, 0.08, STEEL, 0, 0.04, -0.24); // barrel
  box(g, 0.035, 0.1, 0.035, black, 0, -0.055, -0.17); // front vertical grip
  box(g, 0.036, 0.12, 0.048, black, 0, -0.07, 0.03, 0.2); // grip (mag well)
  box(g, 0.03, 0.13, 0.04, mat(0x2a2b2e), 0, -0.18, 0.055, 0.2); // long magazine
  box(g, 0.012, 0.035, 0.22, DARK, 0.032, 0.03, 0.14); // folded stock arm
  box(g, 0.02, 0.07, 0.02, DARK, 0.032, 0.0, 0.25); // stock pad
}

/** Sparrow: dark polymer service pistol. */
function buildSparrow(g: THREE.Group): void {
  const slide = mat(0x2a2c30, { shiny: true });
  const frame = mat(0x1d1f22);
  box(g, 0.032, 0.035, 0.19, slide, 0, 0.045, -0.07); // slide
  for (let i = 0; i < 5; i++) box(g, 0.034, 0.025, 0.004, DARK, 0, 0.045, 0.0 + i * 0.008); // serrations
  box(g, 0.03, 0.025, 0.15, frame, 0, 0.015, -0.06); // frame
  cyl(g, 0.007, 0.02, STEEL, 0, 0.045, -0.17); // barrel tip
  box(g, 0.03, 0.11, 0.045, frame, 0, -0.045, 0.0, 0.25); // grip
  box(g, 0.026, 0.02, 0.05, DARK, 0, -0.105, 0.015, 0.25); // mag base
  box(g, 0.008, 0.035, 0.04, DARK, 0, -0.005, -0.04); // trigger guard
  box(g, 0.008, 0.012, 0.012, DARK, 0, 0.068, -0.15); // front sight
  box(g, 0.022, 0.012, 0.012, DARK, 0, 0.068, 0.01); // rear sight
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
