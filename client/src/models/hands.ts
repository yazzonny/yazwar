import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { WeaponModelId } from './weapons';

/**
 * Hands that actually wrap around what they hold, and where each weapon is held.
 *
 * A hand is built around an imaginary cylinder of radius `r` along its local +Y axis (the thing being
 * gripped). The palm sits on the +X side; the four fingers curl from +X around the -Z side toward -X;
 * the thumb wraps the other way (+Z). Place it with a basis: palm side, finger-stack axis.
 */

export type V3 = [number, number, number];

export interface HandPose {
  /** Centre of the gripped part, in weapon space. */
  pos: V3;
  /** Direction the fingers stack along (unit). */
  axis: V3;
  /** Direction from the gripped part toward the palm (unit, perpendicular to axis). */
  palm: V3;
  /** Radius of the gripped part. */
  r: number;
}

export interface WeaponHold {
  right: HandPose;
  left: HandPose | null;
  /** Where the left hand goes during a reload (magazine well). */
  mag?: V3;
}

const grip = (pos: V3, tilt: number, r = 0.02): HandPose => ({
  pos,
  axis: [0, Math.cos(tilt), Math.sin(tilt)],
  palm: [1, 0, 0],
  r,
});
/** Support hand under a horizontal handguard: palm below, fingers up the right side, thumb on the left. */
const under = (pos: V3, r: number): HandPose => ({ pos, axis: [0, 0, 1], palm: [0, -1, 0], r });
/** Left hand on a vertical foregrip / cupping a pistol grip from the left. */
const vert = (pos: V3, tilt: number, r: number): HandPose => ({
  pos,
  axis: [0, -Math.cos(tilt), -Math.sin(tilt)],
  palm: [-1, 0, 0],
  r,
});

export const WEAPON_HOLDS: Record<WeaponModelId, WeaponHold> = {
  raad: {
    right: grip([0, -0.065, 0.03], -0.35),
    left: under([0, 0.015, -0.36], 0.034),
    mag: [0, -0.13, -0.17],
  },
  sahm: { right: grip([0, -0.07, 0.04], -0.3), left: under([0, 0.04, -0.36], 0.034), mag: [0, -0.12, -0.1] },
  nasr: {
    right: grip([0, -0.07, 0.07], -0.25),
    left: under([0, -0.005, -0.42], 0.038),
    mag: [0, -0.08, -0.08],
  },
  gnat: {
    right: grip([0, -0.07, 0.03], -0.2),
    left: vert([0, -0.055, -0.17], 0, 0.018),
    mag: [0, -0.17, 0.05],
  },
  sparrow: {
    right: grip([0, -0.045, 0], -0.25, 0.016),
    left: vert([-0.004, -0.06, -0.005], -0.25, 0.032),
    mag: [0, -0.1, 0.01],
  },
  hornet: {
    right: grip([0, -0.045, 0], -0.2, 0.016),
    left: vert([0, -0.005, -0.15], 0, 0.012),
    mag: [0, -0.2, 0.03],
  },
  mamba: { right: grip([0, -0.035, 0.03], -0.35, 0.017), left: vert([-0.004, -0.05, 0.025], -0.35, 0.033) },
  wasp: { right: grip([0, -0.06, 0], -0.25), left: under([0, 0.04, -0.33], 0.028), mag: [0, -0.18, -0.13] },
  boar: { right: grip([0, -0.05, 0.05], -0.3), left: under([0, 0.028, -0.42], 0.03), mag: [0, -0.02, -0.12] },
  dhub: { right: grip([0, -0.06, 0.03], -0.3), left: under([0, 0.02, -0.3], 0.032), mag: [0, -0.15, -0.13] },
  heron: {
    right: grip([0, -0.07, 0.1], -0.3),
    left: under([0, 0.025, -0.42], 0.036),
    mag: [0, -0.12, -0.08],
  },
  hurricane: {
    right: grip([0, -0.07, 0.12], -0.3),
    left: under([0, 0.0, -0.3], 0.05),
    mag: [-0.08, -0.04, -0.06],
  },
  khanjar: { right: { pos: [0, 0, 0.0], axis: [0, 0, -1], palm: [1, 0, 0], r: 0.015 }, left: null },
  rumman: { right: grip([0, 0, 0], 0, 0.045), left: null },
  barq: { right: grip([0, 0, 0], 0, 0.03), left: null },
  dabab: { right: grip([0, 0, 0], 0, 0.032), left: null },
};

/** Rotation that maps hand-local axes onto the pose (local X = palm side, Y = finger axis). */
export function poseQuaternion(p: HandPose, out = new THREE.Quaternion()): THREE.Quaternion {
  const x = new THREE.Vector3(...p.palm).normalize();
  const y = new THREE.Vector3(...p.axis).normalize();
  // make y exactly perpendicular to x
  y.addScaledVector(x, -y.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

const Z = new THREE.Vector3(0, 0, 1);
const segGeo = new Map<string, THREE.BufferGeometry>();
function seg(len: number, thick: number): THREE.BufferGeometry {
  const k = `${len.toFixed(3)}|${thick}`;
  let g = segGeo.get(k);
  if (!g) {
    g = new THREE.CapsuleGeometry(thick / 2, Math.max(0.001, len - thick), 3, 8);
    g.rotateX(Math.PI / 2); // capsule along Z
    segGeo.set(k, g);
  }
  return g;
}

/**
 * A gloved hand wrapped around a cylinder of radius r. Returns the hand group (local frame as described
 * above) and the wrist point in that frame.
 */
export function buildHand(
  material: THREE.Material,
  r: number,
  fingerMat: THREE.Material = material,
): { group: THREE.Group; wrist: THREE.Vector3 } {
  const g = new THREE.Group();
  const R = r + 0.009;
  // palm and back of the hand
  const palm = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.078, 0.068, 2, 0.008), material);
  palm.position.set(R + 0.013, -0.006, 0.016);
  palm.rotation.y = -0.15;
  g.add(palm);
  const knuckles = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.06, 3, 8), material);
  knuckles.position.set(R + 0.004, -0.006, -0.02);
  g.add(knuckles);
  // four fingers, three joints each, curling around the -Z side
  const fingers: [number, number][] = [
    [0.03, 1.0],
    [0.009, 1.05],
    [-0.013, 1.0],
    [-0.034, 0.85],
  ];
  for (const [y, k] of fingers) {
    let theta = 0.15;
    const steps = [0.75, 0.7, 0.6].map((d) => d * k * (0.022 / Math.max(r, 0.012)) ** 0.25);
    for (let i = 0; i < 3; i++) {
      const t0 = theta;
      const t1 = Math.min(theta + steps[i], 3.0);
      const a = new THREE.Vector3(R * Math.cos(t0), y, -R * Math.sin(t0));
      const b = new THREE.Vector3(R * Math.cos(t1), y, -R * Math.sin(t1));
      const len = a.distanceTo(b) + 0.006;
      const m = new THREE.Mesh(seg(len, i === 2 ? 0.0145 : 0.0165), i === 2 ? fingerMat : material);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(Z, b.clone().sub(a).normalize());
      g.add(m);
      theta = t1;
    }
  }
  // thumb wraps the other way, over the top
  let th = -0.25;
  const ty = 0.035;
  for (let i = 0; i < 2; i++) {
    const t1 = th - 0.75;
    const a = new THREE.Vector3((R + 0.006) * Math.cos(th), ty + 0.004 * i, -(R + 0.006) * Math.sin(th));
    const b = new THREE.Vector3((R + 0.006) * Math.cos(t1), ty + 0.006, -(R + 0.006) * Math.sin(t1));
    const m = new THREE.Mesh(seg(a.distanceTo(b) + 0.008, 0.018), i === 1 ? fingerMat : material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(Z, b.clone().sub(a).normalize());
    g.add(m);
    th = t1;
  }
  // cuff of the glove
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.04, 12), material);
  cuff.position.set(R + 0.024, -0.03, 0.06);
  cuff.rotation.x = Math.PI / 2 - 0.5;
  g.add(cuff);
  return { group: g, wrist: new THREE.Vector3(R + 0.024, -0.032, 0.075) };
}
