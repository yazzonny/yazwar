import * as THREE from 'three';
import type { Team } from '@yazwar/shared';
import {
  box,
  cyl,
  group,
  labelTexture,
  mat,
  navyCamoTexture,
  plaidTexture,
  shemaghTexture,
  texMat,
} from './kit';
import { MUZZLE, buildWeapon, type WeaponModelId } from './weapons';

/**
 * Low-poly team characters. Origin at the feet, facing -Z, about 1.8 m tall.
 *  - Aqrab (defenders): navy special-forces operator — helmet, goggles, balaclava, plate carrier.
 *  - Saqr (attackers): irregular fighter — plaid shirt, shemagh scarf, headset, olive chest rig.
 */

interface Palette {
  pants: THREE.Material;
  boots: number;
  gloves: number;
  belt: number;
}

interface Limb {
  pivot: THREE.Group;
  lower: THREE.Group;
}

export class CharacterModel {
  readonly root = new THREE.Group();
  readonly weaponMount: THREE.Group;
  private legL: Limb;
  private legR: Limb;
  private armL: Limb;
  private armR: Limb;
  private torso: THREE.Group;
  private phase = 0;
  private weapon: THREE.Group | null = null;
  private weaponId: WeaponModelId | null = null;
  private crouchT = 0;
  private deadT = 0;
  private dead = false;
  private kick = 0;
  /** Muzzle tip, follows the weapon. */
  readonly muzzle = new THREE.Object3D();

  constructor(readonly team: Team) {
    const pal: Palette =
      team === 'aqrab'
        ? { pants: texMat(navyCamoTexture()), boots: 0x15161a, gloves: 0x1a1b1f, belt: 0x17181c }
        : { pants: mat(0xa48c62), boots: 0x5a3c24, gloves: 0x4a3524, belt: 0x3b2c1c };

    this.legL = this.buildLeg(-1, pal);
    this.legR = this.buildLeg(1, pal);

    // Hips + belt
    box(this.root, 0.42, 0.16, 0.26, pal.pants, 0, 0.92, 0);
    box(this.root, 0.44, 0.06, 0.28, pal.belt, 0, 0.99, 0);

    this.torso = group(this.root, 0, 1.0, 0);
    if (team === 'aqrab') this.buildAqrabTorso();
    else this.buildSaqrTorso();

    const head = group(this.torso, 0, 0.52, 0);
    if (team === 'aqrab') this.buildAqrabHead(head);
    else this.buildSaqrHead(head);

    this.armL = this.buildArm(-1, pal);
    this.armR = this.buildArm(1, pal);
    this.weaponMount = group(this.torso, 0.06, 0.2, -0.3);
    this.setWeapon(team === 'aqrab' ? 'sahm' : 'raad');
    this.poseHoldRifle();

    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
  }

  setWeapon(id: WeaponModelId | null): void {
    if (id === this.weaponId && this.weapon) return;
    this.weaponId = id;
    if (this.weapon) this.weaponMount.remove(this.weapon);
    this.weapon = id ? buildWeapon(id) : null;
    if (this.weapon) {
      this.weaponMount.add(this.weapon);
      const m = id ? MUZZLE[id] : undefined;
      this.muzzle.position.set(m?.[0] ?? 0, m?.[1] ?? 0, m?.[2] ?? -0.3);
      this.weapon.add(this.muzzle);
    }
  }

  setCrouch(on: boolean): void {
    this.crouchTarget = on ? 1 : 0;
  }
  private crouchTarget = 0;

  setDead(on: boolean): void {
    if (on && !this.dead) this.deadT = 0;
    this.dead = on;
    if (!on) {
      this.root.rotation.x = 0;
      this.root.position.y = 0;
    }
  }

  /** Small recoil kick on the torso when this character fires. */
  fireKick(): void {
    this.kick = 1;
  }

  /** Advance walk cycle. `speed` in m/s, `crouch` 0..1. */
  animate(speed: number, dt: number): void {
    this.crouchT += (this.crouchTarget - this.crouchT) * Math.min(1, dt * 12);
    const c = this.crouchT;
    const amount = Math.min(speed / 5.4, 1);
    this.phase += dt * (4 + speed * 1.6);
    const swing = Math.sin(this.phase) * 0.6 * amount * (1 - c * 0.6);
    // knees bend backwards; crouching folds thigh forward and shin back
    this.legL.pivot.rotation.x = swing + c * 1.1;
    this.legR.pivot.rotation.x = -swing + c * 1.1;
    this.legL.lower.rotation.x = -Math.max(0, -Math.sin(this.phase)) * 0.7 * amount - c * 2.0;
    this.legR.lower.rotation.x = -Math.max(0, Math.sin(this.phase)) * 0.7 * amount - c * 2.0;
    this.kick = Math.max(0, this.kick - dt * 8);
    this.torso.position.y = 1.0 + Math.abs(Math.cos(this.phase)) * 0.03 * amount;
    this.torso.rotation.x = this.kick * 0.06 + c * 0.15;
    if (this.dead) {
      this.deadT = Math.min(1, this.deadT + dt * 2.5);
      const e = 1 - (1 - this.deadT) * (1 - this.deadT);
      this.root.rotation.x = -e * (Math.PI / 2 - 0.08);
      this.root.position.y = -c * 0.43 + e * 0.12;
    } else this.root.position.y = -c * 0.43;
  }

  /** Two-handed low-ready hold, rifle angled across the chest like the reference art. */
  private poseHoldRifle(): void {
    const m = this.weaponMount;
    m.position.set(0.1, 0.12, -0.22);
    m.rotation.order = 'YXZ';
    m.rotation.set(-0.3, 0.75, 0);
    m.updateMatrix();
    // Hand targets in weapon space -> torso space.
    const grip = new THREE.Vector3(0, -0.04, 0.03).applyMatrix4(m.matrix);
    const fore = new THREE.Vector3(0, 0.0, -0.33).applyMatrix4(m.matrix);
    solveArm(this.armR, new THREE.Vector3(0.28, 0.42, 0), grip, new THREE.Vector3(1, -0.4, 0.4));
    solveArm(this.armL, new THREE.Vector3(-0.28, 0.42, 0), fore, new THREE.Vector3(-1, -0.6, 0.2));
  }

  private buildLeg(side: number, pal: Palette): Limb {
    const pivot = group(this.root, side * 0.11, 0.88, 0);
    box(pivot, 0.19, 0.44, 0.22, pal.pants, 0, -0.22, 0);
    const lower = group(pivot, 0, -0.44, 0);
    box(lower, 0.17, 0.36, 0.19, pal.pants, 0, -0.18, 0);
    box(lower, 0.2, 0.12, 0.3, pal.boots, 0, -0.38, -0.04);
    if (this.team === 'aqrab') {
      box(lower, 0.19, 0.15, 0.06, 0x121316, 0, -0.03, -0.1); // knee pad
      if (side > 0) {
        box(pivot, 0.08, 0.2, 0.15, 0x16171b, 0.13, -0.22, 0); // thigh holster
        box(pivot, 0.05, 0.12, 0.04, 0x16171b, 0.13, -0.08, 0.04); // pistol grip in holster
      }
    } else {
      box(pivot, 0.05, 0.16, 0.15, mat(0x957d55), side * 0.11, -0.25, 0); // cargo pocket
      box(lower, 0.18, 0.05, 0.2, mat(0x957d55), 0, -0.3, 0); // trouser cuff
      if (side < 0) box(pivot, 0.06, 0.18, 0.12, 0x4f5034, -0.13, -0.18, 0); // leg pouch
    }
    return { pivot, lower };
  }

  private buildArm(side: number, pal: Palette): Limb {
    const pivot = group(this.torso, side * 0.28, 0.42, 0);
    const lower = group(pivot, 0, -0.3, 0);
    if (this.team === 'aqrab') {
      const sleeve = texMat(navyCamoTexture());
      box(pivot, 0.14, 0.32, 0.14, sleeve, 0, -0.15, 0);
      box(pivot, 0.15, 0.1, 0.15, 0x1e2330, 0, -0.04, 0); // shoulder pad
      box(lower, 0.125, 0.28, 0.125, sleeve, 0, -0.14, 0);
      box(lower, 0.13, 0.08, 0.13, 0x15171c, 0, -0.02, 0); // elbow pad
    } else {
      box(pivot, 0.14, 0.32, 0.14, texMat(plaidTexture()), 0, -0.15, 0);
      box(lower, 0.145, 0.07, 0.145, texMat(plaidTexture()), 0, -0.02, 0); // rolled cuff
      box(lower, 0.11, 0.24, 0.11, 0xb88a66, 0, -0.16, 0); // bare forearm
    }
    box(lower, 0.11, 0.1, 0.12, pal.gloves, 0, -0.32, 0);
    return { pivot, lower };
  }

  private buildAqrabTorso(): void {
    const t = this.torso;
    box(t, 0.44, 0.5, 0.25, texMat(navyCamoTexture()), 0, 0.24, 0); // jacket
    box(t, 0.48, 0.4, 0.31, 0x1d2230, 0, 0.26, 0); // plate carrier
    box(t, 0.5, 0.06, 0.33, 0x171b26, 0, 0.44, 0); // shoulder straps
    for (let i = -1; i <= 1; i++) box(t, 0.12, 0.13, 0.06, 0x232837, i * 0.14, 0.12, -0.18); // mag pouches
    box(t, 0.08, 0.1, 0.05, 0x232837, 0.17, 0.32, -0.17); // radio pouch
    cyl(t, 0.006, 0.28, 0x111111, -0.17, 0.62, 0.1, 'y'); // radio antenna
    const patch = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.08),
      new THREE.MeshBasicMaterial({ map: labelTexture('AQRAB', '#1b1f2a', '#e9eef5') }),
    );
    patch.position.set(0, 0.3, -0.158);
    patch.rotation.y = Math.PI;
    t.add(patch);
    box(t, 0.13, 0.08, 0.13, 0x141518, 0, 0.5, 0); // neck (balaclava)
  }

  private buildSaqrTorso(): void {
    const t = this.torso;
    box(t, 0.44, 0.5, 0.25, texMat(plaidTexture()), 0, 0.24, 0); // shirt
    box(t, 0.46, 0.3, 0.29, 0x5b5d39, 0, 0.2, 0); // chest rig
    box(t, 0.08, 0.22, 0.3, 0x4f5131, -0.15, 0.4, 0); // rig straps
    box(t, 0.08, 0.22, 0.3, 0x4f5131, 0.15, 0.4, 0);
    for (let i = -1; i <= 1; i++) {
      box(t, 0.11, 0.15, 0.06, 0x666842, i * 0.13, 0.17, -0.17); // mag pouches
      box(t, 0.035, 0.05, 0.03, 0x2b2c30, i * 0.13 - 0.02, 0.27, -0.18); // mag tops
      box(t, 0.035, 0.05, 0.03, 0x2b2c30, i * 0.13 + 0.025, 0.27, -0.18);
    }
    // Grenade clipped on the rig
    const nade = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 0), mat(0x4e5a2c));
    nade.position.set(0.2, 0.32, -0.15);
    t.add(nade);
  }

  private buildAqrabHead(h: THREE.Group): void {
    box(h, 0.24, 0.27, 0.25, 0x18191c, 0, 0.13, 0); // head in balaclava
    box(h, 0.2, 0.04, 0.02, 0xb98a6a, 0, 0.2, -0.126); // skin strip around eyes
    box(h, 0.25, 0.075, 0.05, mat(0x2a3540, { shiny: true, emissive: 0x0a1218 }), 0, 0.2, -0.13); // goggles
    box(h, 0.26, 0.02, 0.24, 0x111111, 0, 0.2, 0.01); // goggle strap
    box(h, 0.3, 0.13, 0.31, 0x22252b, 0, 0.32, 0.005); // helmet shell
    box(h, 0.26, 0.05, 0.28, 0x22252b, 0, 0.4, 0.005); // helmet top
    box(h, 0.31, 0.03, 0.06, 0x1b1d22, 0, 0.26, -0.15); // brim
    box(h, 0.04, 0.03, 0.12, 0x2d3038, 0.15, 0.3, 0); // side rail
    box(h, 0.04, 0.03, 0.12, 0x2d3038, -0.15, 0.3, 0);
    cyl(h, 0.055, 0.04, 0x2a2d33, 0.145, 0.14, 0, 'x', 10); // ear cups
    cyl(h, 0.055, 0.04, 0x2a2d33, -0.145, 0.14, 0, 'x', 10);
    box(h, 0.02, 0.02, 0.09, 0x111111, 0.12, 0.08, -0.07); // boom mic
  }

  private buildSaqrHead(h: THREE.Group): void {
    const skin = 0xc29672;
    box(h, 0.22, 0.26, 0.24, skin, 0, 0.14, 0); // head
    box(h, 0.23, 0.07, 0.25, 0x3a2716, 0, 0.29, 0.01); // hair
    box(h, 0.23, 0.08, 0.06, 0x3a2716, 0, 0.24, 0.11); // back hair
    box(h, 0.045, 0.02, 0.01, 0x2b1d12, -0.055, 0.2, -0.121); // brows
    box(h, 0.045, 0.02, 0.01, 0x2b1d12, 0.055, 0.2, -0.121);
    box(h, 0.03, 0.025, 0.01, 0x141414, -0.055, 0.17, -0.121); // eyes
    box(h, 0.03, 0.025, 0.01, 0x141414, 0.055, 0.17, -0.121);
    const scarf = texMat(shemaghTexture());
    box(h, 0.25, 0.13, 0.27, scarf, 0, 0.065, -0.005); // shemagh over nose and mouth
    box(h, 0.3, 0.1, 0.3, scarf, 0, -0.03, 0.01); // wrapped around the neck
    box(h, 0.2, 0.12, 0.04, scarf, 0, -0.08, -0.15, 0.3); // hanging front fold
    box(h, 0.24, 0.025, 0.05, 0x222222, 0, 0.32, 0); // headset band
    cyl(h, 0.05, 0.05, 0x2e2e2e, 0.13, 0.15, 0, 'x', 10); // ear cups
    cyl(h, 0.05, 0.05, 0x2e2e2e, -0.13, 0.15, 0, 'x', 10);
    box(h, 0.015, 0.015, 0.1, 0x111111, -0.11, 0.08, -0.07); // mic
  }
}

const UPPER = 0.3;
const LOWER = 0.32;
const DOWN = new THREE.Vector3(0, -1, 0);
const _dir = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * Two-bone IK: rotate the shoulder pivot and elbow so the hand reaches `target`.
 * `pole` is the direction the elbow should bend toward (in torso space).
 */
function solveArm(limb: Limb, shoulder: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3): void {
  _dir.subVectors(target, shoulder);
  const d = Math.min(Math.max(_dir.length(), 0.05), UPPER + LOWER - 1e-4);
  _dir.normalize();
  const shoulderAngle = Math.acos(
    THREE.MathUtils.clamp((UPPER * UPPER + d * d - LOWER * LOWER) / (2 * UPPER * d), -1, 1),
  );
  const elbowInterior = Math.acos(
    THREE.MathUtils.clamp((UPPER * UPPER + LOWER * LOWER - d * d) / (2 * UPPER * LOWER), -1, 1),
  );
  // Axis perpendicular to the reach direction and the pole: rotating the arm about it swings the elbow toward the pole.
  _axis.crossVectors(pole, _dir).normalize();
  const base = new THREE.Quaternion().setFromUnitVectors(DOWN, _dir);
  _q.setFromAxisAngle(_axis, -shoulderAngle);
  limb.pivot.quaternion.copy(_q.multiply(base));
  // Elbow bends back the other way, about the same axis expressed in the upper arm's local frame.
  const localAxis = _axis.clone().applyQuaternion(limb.pivot.quaternion.clone().invert());
  limb.lower.quaternion.setFromAxisAngle(localAxis, Math.PI - elbowInterior);
}
