import * as THREE from 'three';
import { CROUCH_DROP, type Team } from '@yazwar/shared';
import {
  box,
  cyl,
  dome,
  facePatch,
  group,
  khakiTexture,
  mergeStatic,
  sphere,
  taper,
  tube,
  labelTexture,
  mat,
  navyCamoTexture,
  plaidTexture,
  shemaghTexture,
  texMat,
} from './kit';
import { WEAPON_HOLDS } from './hands';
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
  private head!: THREE.Group;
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
        ? { pants: texMat(navyCamoTexture(), 0x8a93a6), boots: 0x15161a, gloves: 0x1a1b1f, belt: 0x17181c }
        : { pants: texMat(khakiTexture(), 0xd8cdb8), boots: 0x5a4632, gloves: 0x3f2f27, belt: 0x3b2c1c };

    this.legL = this.buildLeg(-1, pal);
    this.legR = this.buildLeg(1, pal);

    // Hips + belt
    // rounded pelvis (no square block between the legs) + belt with buckle and pouches
    taper(this.root, 0.195, 0.2, 0.17, pal.pants, 0, 0.92, 0, 0.68);
    sphere(this.root, 0.1, pal.pants, 0, 0.85, 0, 1.75, 0.65, 1.2);
    tube(this.root, 0.205, 0.205, 0.055, pal.belt, 0, 0.99, 0, 0.7);
    box(this.root, 0.06, 0.045, 0.02, mat(0x8a8d92, { shiny: true }), 0, 0.99, -0.142); // buckle
    if (this.team === 'aqrab') {
      box(this.root, 0.09, 0.1, 0.06, 0x1a1e28, -0.17, 0.93, -0.06, 0, 0.5); // dump pouch
      box(this.root, 0.05, 0.12, 0.04, 0x222631, 0.19, 0.95, 0.06); // tourniquet pouch
    } else {
      cyl(this.root, 0.045, 0.13, mat(0x59603f, { rough: 0.55 }), 0.17, 0.92, 0.09, 'y', 12); // canteen
      cyl(this.root, 0.02, 0.025, 0x2b2c30, 0.17, 1.0, 0.09, 'y', 8); // canteen cap
      box(this.root, 0.16, 0.13, 0.06, 0x6d5a3c, -0.2, 0.9, 0.05, 0, 1.2); // shoulder bag on the hip
    }

    this.torso = group(this.root, 0, 1.0, 0);
    if (team === 'aqrab') this.buildAqrabTorso();
    else this.buildSaqrTorso();

    const head = group(this.torso, 0, 0.52, 0);
    this.head = head;
    if (team === 'aqrab') this.buildAqrabHead(head);
    else this.buildSaqrHead(head);

    this.armL = this.buildArm(-1, pal);
    this.armR = this.buildArm(1, pal);
    this.weaponMount = group(this.torso, 0.06, 0.2, -0.3);
    this.setWeapon(team === 'aqrab' ? 'sahm' : 'raad');
    this.setAim(0);

    // merge the body (the weapon is swapped later, so merge it on its own)
    if (this.weapon) this.weaponMount.remove(this.weapon);
    mergeStatic(this.root);
    if (this.weapon) this.weaponMount.add(this.weapon);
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
    this.legL.pivot.rotation.x = swing + c * 1.35;
    this.legR.pivot.rotation.x = -swing + c * 1.35;
    this.legL.lower.rotation.x = -Math.max(0, -Math.sin(this.phase)) * 0.7 * amount - c * 2.48;
    this.legR.lower.rotation.x = -Math.max(0, Math.sin(this.phase)) * 0.7 * amount - c * 2.48;
    this.kick = Math.max(0, this.kick - dt * 8);
    this.torso.position.y = 1.0 + Math.abs(Math.cos(this.phase)) * 0.03 * amount;
    this.torso.rotation.x = this.kick * 0.06 + c * 0.15;
    if (this.dead) {
      this.deadT = Math.min(1, this.deadT + dt * 2.5);
      const e = 1 - (1 - this.deadT) * (1 - this.deadT);
      this.root.rotation.x = -e * (Math.PI / 2 - 0.08);
      this.root.position.y = -c * CROUCH_DROP + e * 0.12;
    } else this.root.position.y = -c * CROUCH_DROP; // same drop as the crouched hitboxes
  }

  /** Two-handed low-ready hold, rifle angled across the chest like the reference art. */
  /**
   * Firing stance: torso bladed (left shoulder forward), stock in the shoulder, barrel along the aim,
   * right hand on the grip and left hand under the handguard (same grip data as the first-person hands).
   */
  setAim(pitch: number): void {
    const p = Math.max(-0.75, Math.min(0.75, pitch));
    if (Math.abs(p - this.aimPitch) < 0.01 && this.posedFor === this.weaponId) return;
    this.aimPitch = p;
    this.posedFor = this.weaponId;
    const id = this.weaponId ?? 'raad';
    const hold = WEAPON_HOLDS[id];
    const pistol = id === 'sparrow' || id === 'hornet' || id === 'mamba';
    const oneHand = !hold.left;
    const twist = oneHand ? 0.15 : pistol ? 0.2 : 0.45;
    this.torso.rotation.y = -twist;
    this.head.rotation.set(-p * 0.6, twist, 0);
    // mount position chosen in the body frame, then expressed in the (twisted) torso frame
    const body = oneHand
      ? new THREE.Vector3(0.2, 0.18, -0.24)
      : pistol
        ? new THREE.Vector3(0.03, 0.36 + p * 0.12, -0.44)
        : new THREE.Vector3(0.07, 0.37 + p * 0.06, -0.26);
    const m = this.weaponMount;
    m.position.copy(body).applyAxisAngle(UP_AXIS, twist);
    m.rotation.order = 'YXZ';
    m.rotation.set(oneHand ? -0.5 : p, twist + (oneHand ? 0.3 : 0.03), 0);
    m.updateMatrix();
    const grip = new THREE.Vector3(...hold.right.pos)
      .add(new THREE.Vector3(0.03, -0.02, 0.03))
      .applyMatrix4(m.matrix);
    solveArm(this.armR, new THREE.Vector3(0.28, 0.42, 0), grip, new THREE.Vector3(1, -0.5, 0.5));
    if (hold.left) {
      const support = new THREE.Vector3(...hold.left.pos)
        .add(new THREE.Vector3(-0.01, -0.04, 0))
        .applyMatrix4(m.matrix);
      solveArm(this.armL, new THREE.Vector3(-0.28, 0.42, 0), support, new THREE.Vector3(-1, -0.8, 0.2));
    } else {
      // free arm relaxed at the side
      solveArm(
        this.armL,
        new THREE.Vector3(-0.28, 0.42, 0),
        new THREE.Vector3(-0.3, -0.05, -0.08),
        new THREE.Vector3(-0.3, 0, 1),
      );
    }
  }
  private aimPitch = 99;
  private posedFor: WeaponModelId | null | undefined = undefined;

  private buildLeg(side: number, pal: Palette): Limb {
    const pivot = group(this.root, side * 0.1, 0.88, 0);
    taper(pivot, 0.09, 0.068, 0.36, pal.pants, 0, -0.21, 0, 1.08); // thigh
    const lower = group(pivot, 0, -0.44, 0);
    taper(lower, 0.066, 0.05, 0.3, pal.pants, 0, -0.17, 0.005, 1.05); // shin
    // boot: rounded shell + sole + toe cap
    box(lower, 0.12, 0.13, 0.17, pal.boots, 0, -0.36, -0.005);
    box(lower, 0.11, 0.08, 0.2, pal.boots, 0, -0.395, -0.06);
    box(lower, 0.125, 0.025, 0.28, 0x111111, 0, -0.43, -0.045);
    tube(lower, 0.066, 0.064, 0.06, pal.boots, 0, -0.285, 0, 1.05); // ankle collar
    for (let i = 0; i < 3; i++)
      box(lower, 0.07, 0.008, 0.012, 0x2a2b2e, 0, -0.33 - i * 0.025, -0.092 - i * 0.008); // laces
    if (this.team === 'aqrab') {
      box(lower, 0.12, 0.13, 0.05, 0x121316, 0, -0.02, -0.07); // knee pad
      if (side > 0) {
        box(pivot, 0.07, 0.19, 0.14, 0x16171b, 0.1, -0.2, 0); // thigh holster
        box(pivot, 0.045, 0.11, 0.035, 0x16171b, 0.1, -0.07, 0.035); // pistol grip in holster
      }
    } else {
      box(pivot, 0.04, 0.15, 0.13, mat(0x957d55), side * 0.09, -0.24, 0); // cargo pocket
      tube(lower, 0.07, 0.072, 0.05, mat(0x957d55), 0, -0.31, 0, 1.05); // trouser cuff over boot
      if (side < 0) box(pivot, 0.05, 0.17, 0.11, 0x4f5034, -0.1, -0.17, 0); // leg pouch
    }
    return { pivot, lower };
  }

  private buildArm(side: number, pal: Palette): Limb {
    const pivot = group(this.torso, side * 0.28, 0.42, 0);
    const lower = group(pivot, 0, -0.3, 0);
    if (this.team === 'aqrab') {
      const sleeve = texMat(navyCamoTexture(), 0x8a93a6);
      sphere(pivot, 0.075, sleeve, 0, -0.01, 0, 1.05, 0.9, 1); // shoulder
      taper(pivot, 0.062, 0.05, 0.24, sleeve, 0, -0.15, 0); // upper arm
      sphere(pivot, 0.08, 0x1e2330, 0, -0.03, 0, 1.0, 0.7, 1.05); // shoulder pad
      taper(lower, 0.05, 0.042, 0.22, sleeve, 0, -0.13, 0); // forearm
      sphere(lower, 0.058, 0x15171c, 0, -0.01, 0, 1, 0.8, 1); // elbow pad
    } else {
      const shirt = texMat(plaidTexture());
      sphere(pivot, 0.072, shirt, 0, -0.01, 0, 1.05, 0.9, 1);
      taper(pivot, 0.06, 0.052, 0.24, shirt, 0, -0.15, 0);
      tube(lower, 0.058, 0.055, 0.07, shirt, 0, -0.03, 0); // rolled cuff
      taper(lower, 0.046, 0.036, 0.2, 0xb88a66, 0, -0.15, 0); // bare forearm
    }
    // gloved hand with thumb
    box(lower, 0.075, 0.1, 0.05, pal.gloves, 0, -0.32, -0.005);
    box(lower, 0.03, 0.06, 0.03, pal.gloves, side * -0.035, -0.3, -0.035);
    return { pivot, lower };
  }

  private buildAqrabTorso(): void {
    const t = this.torso;
    const camo = texMat(navyCamoTexture(), 0x8a93a6);
    taper(t, 0.2, 0.165, 0.38, camo, 0, 0.24, 0, 0.62); // jacket body
    sphere(t, 0.2, camo, 0, 0.43, 0, 1.25, 0.45, 0.65); // shoulders
    // plate carrier: front + back plates, cummerbund
    box(t, 0.36, 0.36, 0.07, 0x1d2230, 0, 0.27, -0.12);
    box(t, 0.36, 0.38, 0.07, 0x1d2230, 0, 0.28, 0.12);
    tube(t, 0.205, 0.185, 0.14, 0x1a1f2b, 0, 0.14, 0, 0.66);
    box(t, 0.07, 0.05, 0.27, 0x171b26, -0.15, 0.45, 0); // shoulder straps
    box(t, 0.07, 0.05, 0.27, 0x171b26, 0.15, 0.45, 0);
    for (let i = -1; i <= 1; i++) box(t, 0.1, 0.12, 0.05, 0x232837, i * 0.115, 0.15, -0.165); // mag pouches
    box(t, 0.07, 0.1, 0.045, 0x232837, 0.15, 0.33, -0.16); // radio pouch
    cyl(t, 0.006, 0.28, 0x111111, -0.15, 0.62, 0.12, 'y'); // radio antenna
    // assault pack on the back with straps and a hydration tube
    box(t, 0.28, 0.3, 0.1, 0x1b202b, 0, 0.27, 0.2);
    box(t, 0.24, 0.12, 0.05, 0x20263a, 0, 0.19, 0.26); // front pocket
    for (const y of [0.33, 0.39]) box(t, 0.29, 0.015, 0.105, 0x12151c, 0, y, 0.2); // MOLLE webbing
    for (const x of [-0.08, 0.08]) box(t, 0.04, 0.05, 0.02, 0x3a3f4a, x, 0.11, 0.258); // buckles
    cyl(t, 0.008, 0.3, 0x141518, 0.13, 0.38, -0.02, 'y', 6).rotation.x = 0.6; // drinking tube
    // side plates under the arms
    box(t, 0.04, 0.14, 0.16, 0x1d2230, -0.2, 0.2, 0);
    box(t, 0.04, 0.14, 0.16, 0x1d2230, 0.2, 0.2, 0);
    const patch = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.07),
      new THREE.MeshStandardMaterial({ map: labelTexture('AQRAB', '#1b1f2a', '#e9eef5'), roughness: 0.9 }),
    );
    patch.position.set(0, 0.31, -0.157);
    patch.rotation.y = Math.PI;
    t.add(patch);
    taper(t, 0.058, 0.064, 0.07, 0x141518, 0, 0.52, 0); // neck (balaclava)
  }

  private buildSaqrTorso(): void {
    const t = this.torso;
    const shirt = texMat(plaidTexture());
    taper(t, 0.195, 0.165, 0.38, shirt, 0, 0.24, 0, 0.6); // shirt body
    sphere(t, 0.195, shirt, 0, 0.43, 0, 1.25, 0.45, 0.62); // shoulders
    // chest rig: front panel, side straps, belt
    box(t, 0.34, 0.26, 0.06, 0x5a5638, 0, 0.2, -0.12);
    box(t, 0.06, 0.24, 0.3, 0x4c4930, -0.14, 0.4, 0);
    box(t, 0.06, 0.24, 0.3, 0x4c4930, 0.14, 0.4, 0);
    tube(t, 0.18, 0.175, 0.06, 0x4c4930, 0, 0.12, 0, 0.64);
    // bullet loops across the chest (like the reference)
    for (let i = 0; i < 9; i++)
      cyl(t, 0.007, 0.04, mat(0xb08a3a, { shiny: true }), -0.1 + i * 0.025, 0.315, -0.155, 'y', 6);
    for (let i = -1; i <= 1; i++) {
      box(t, 0.095, 0.14, 0.055, 0x625d3e, i * 0.11, 0.18, -0.16); // mag pouches
      box(t, 0.032, 0.05, 0.026, 0x2b2c30, i * 0.11 - 0.02, 0.27, -0.165); // mag tops
      box(t, 0.032, 0.05, 0.026, 0x2b2c30, i * 0.11 + 0.022, 0.27, -0.165);
    }
    // Grenade clipped on the rig
    const nade = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 2), mat(0x4e5a2c, { rough: 0.6 }));
    nade.position.set(0.19, 0.32, -0.13);
    t.add(nade);
    // strap of the shoulder bag across the chest + small back pack
    box(t, 0.04, 0.42, 0.02, 0x5c4b32, 0.0, 0.3, -0.17, 0, 0, 0.62);
    box(t, 0.04, 0.42, 0.02, 0x5c4b32, 0.0, 0.3, 0.145, 0, 0, -0.62);
    box(t, 0.24, 0.24, 0.09, 0x6a6141, 0, 0.27, 0.19); // small backpack
    box(t, 0.22, 0.06, 0.1, 0x5a5236, 0, 0.4, 0.19); // its flap
    taper(t, 0.052, 0.058, 0.07, 0xb88a66, 0, 0.52, 0); // neck
  }

  private buildAqrabHead(h: THREE.Group): void {
    // balaclava head, real eyes from the reference art between mask and helmet rim
    sphere(h, 0.115, 0x25292f, 0, 0.13, 0, 0.95, 1.12, 1.02);
    facePatch(h, 'face_aqrab.png', 0.106, 0.075, 1.75, 0.172, 1.12);
    // ballistic helmet: dome + rim + side rails + shroud
    const shell = mat(0x2b2f35, { rough: 0.55 });
    dome(h, 0.15, shell, 0, 0.2, 0.012, 1, 0.95, 1.06, 0.52);
    tube(h, 0.152, 0.15, 0.03, 0x22252b, 0, 0.205, 0.012, 1.06);
    box(h, 0.03, 0.03, 0.14, 0x373b42, 0.145, 0.24, 0.01); // side rails
    box(h, 0.03, 0.03, 0.14, 0x373b42, -0.145, 0.24, 0.01);
    box(h, 0.06, 0.04, 0.025, 0x373b42, 0, 0.33, -0.12); // NVG shroud
    // ballistic goggles pushed up on the helmet front (like the reference)
    box(h, 0.24, 0.065, 0.05, mat(0x1c1f24, { rough: 0.5 }), 0, 0.262, -0.135);
    box(
      h,
      0.2,
      0.045,
      0.012,
      mat(0x6f8a99, { shiny: true, rough: 0.08, emissive: 0x0a1418 }),
      0,
      0.262,
      -0.163,
    ); // lens
    tube(h, 0.158, 0.156, 0.022, 0x15171a, 0, 0.262, 0.012, 1.06); // strap around the helmet
    // big ear protectors + boom mic
    cyl(h, 0.062, 0.055, 0x2f333a, 0.135, 0.13, 0, 'x', 16);
    cyl(h, 0.062, 0.055, 0x2f333a, -0.135, 0.13, 0, 'x', 16);
    cyl(h, 0.04, 0.012, 0x1b1d21, 0.167, 0.13, 0, 'x', 16);
    cyl(h, 0.04, 0.012, 0x1b1d21, -0.167, 0.13, 0, 'x', 16);
    box(h, 0.012, 0.012, 0.09, 0x111111, 0.11, 0.07, -0.07);
  }

  private buildSaqrHead(h: THREE.Group): void {
    const skin = mat(0x9f7661, { rough: 0.55 });
    sphere(h, 0.112, skin, 0, 0.14, 0, 0.93, 1.13, 1.03); // skull
    sphere(h, 0.07, skin, 0, 0.075, -0.035, 1.05, 0.8, 1.0); // jaw
    dome(h, 0.118, mat(0x3a2a1c, { rough: 0.95 }), 0, 0.175, 0.012, 0.97, 1.0, 1.04, 0.4); // hair (back/top)
    sphere(h, 0.022, skin, -0.105, 0.14, 0.0, 0.5, 1, 0.8); // ears
    sphere(h, 0.022, skin, 0.105, 0.14, 0.0, 0.5, 1, 0.8);
    // the real face from the reference art: hair line, brows, eyes, nose
    facePatch(h, 'face_saqr.png', 0.107, 0.15, 1.6, 0.18, 1.1);
    const scarf = texMat(shemaghTexture());
    tube(h, 0.113, 0.12, 0.085, scarf, 0, 0.065, -0.004, 1.06); // shemagh over nose and mouth
    tube(h, 0.13, 0.15, 0.1, scarf, 0, -0.02, 0.005, 1.0); // wrapped around the neck
    box(h, 0.17, 0.12, 0.03, scarf, 0, -0.08, -0.13, 0.3); // hanging front fold
    tube(h, 0.122, 0.122, 0.022, 0x3b3a33, 0, 0.27, 0.0, 0.3); // headset band
    cyl(h, 0.052, 0.05, 0x5a5444, 0.12, 0.14, 0, 'x', 16); // olive ear cups (like the reference)
    cyl(h, 0.052, 0.05, 0x5a5444, -0.12, 0.14, 0, 'x', 16);
    box(h, 0.012, 0.012, 0.09, 0x111111, -0.1, 0.08, -0.07); // mic
  }
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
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
