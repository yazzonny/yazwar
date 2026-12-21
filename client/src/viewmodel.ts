import * as THREE from 'three';
import type { Team } from '@yazwar/shared';
import { flashTexture } from './effects';
import { WEAPON_HOLDS, buildHand, poseQuaternion, type HandPose } from './models/hands';
import { mat, navyCamoTexture, plaidTexture, texMat } from './models/kit';
import { MUZZLE, buildWeapon, type WeaponModelId } from './models/weapons';

/**
 * First-person arms + weapon, rendered in their own scene after the world (so they never clip into walls).
 * Real hands wrap the pistol grip and the handguard; arms bend at the elbow; the support hand goes to the
 * magazine when reloading. Also: sway, breathing, walk bob, recoil kick, draw, knife slash, throw, shells.
 */

interface Placement {
  pos: [number, number, number];
  rot: [number, number, number];
  /** Ejection port in weapon space. */
  eject: [number, number, number] | null;
}

const RIFLE: Placement = { pos: [0.19, -0.225, -0.48], rot: [0.04, 0.15, -0.06], eject: [0.03, 0.06, -0.1] };
const PLACEMENT: Record<WeaponModelId, Placement> = {
  raad: RIFLE,
  sahm: { ...RIFLE, eject: [0.03, 0.06, -0.06] },
  dhub: RIFLE,
  nasr: { pos: [0.18, -0.235, -0.465], rot: [0.02, 0.115, -0.05], eject: [0.04, 0.08, 0.0] },
  heron: { pos: [0.18, -0.235, -0.465], rot: [0.02, 0.115, -0.05], eject: [0.04, 0.07, -0.04] },
  hurricane: { pos: [0.19, -0.25, -0.455], rot: [0.02, 0.115, -0.05], eject: [0.04, 0.07, -0.02] },
  boar: { pos: [0.18, -0.235, -0.455], rot: [0.02, 0.115, -0.05], eject: [0.03, 0.06, -0.06] },
  gnat: { pos: [0.17, -0.215, -0.435], rot: [0.02, 0.125, -0.05], eject: [0.03, 0.06, -0.06] },
  wasp: { pos: [0.17, -0.215, -0.435], rot: [0.02, 0.125, -0.05], eject: [0.03, 0.06, -0.06] },
  sparrow: { pos: [0.085, -0.125, -0.37], rot: [0.02, 0.08, -0.02], eject: [0.02, 0.06, -0.05] },
  hornet: { pos: [0.09, -0.13, -0.38], rot: [0.02, 0.08, -0.02], eject: [0.02, 0.06, -0.06] },
  mamba: { pos: [0.085, -0.125, -0.38], rot: [0.02, 0.08, -0.02], eject: null },
  khanjar: { pos: [0.17, -0.2, -0.36], rot: [0.35, 0.25, -0.35], eject: null },
  rumman: { pos: [0.16, -0.18, -0.36], rot: [0.2, 0.3, 0], eject: null },
  barq: { pos: [0.16, -0.18, -0.36], rot: [0.2, 0.3, 0], eject: null },
  dabab: { pos: [0.16, -0.18, -0.36], rot: [0.2, 0.3, 0], eject: null },
};

const PISTOLS = new Set<WeaponModelId>(['sparrow', 'hornet', 'mamba']);

interface Shell {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

/** An arm: forearm + elbow + upper arm, drawn between points every frame. */
class Arm {
  readonly group = new THREE.Group();
  private fore: THREE.Mesh;
  private elbow: THREE.Mesh;
  private upper: THREE.Mesh;

  constructor(sleeve: THREE.Material) {
    const foreGeo = new THREE.CylinderGeometry(0.044, 0.034, 1, 16).translate(0, 0.5, 0);
    const upperGeo = new THREE.CylinderGeometry(0.056, 0.047, 1, 16).translate(0, 0.5, 0);
    this.fore = new THREE.Mesh(foreGeo, sleeve);
    this.upper = new THREE.Mesh(upperGeo, sleeve);
    this.elbow = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 10), sleeve);
    this.group.add(this.fore, this.upper, this.elbow);
  }

  /** wrist -> elbow -> shoulder. */
  place(wrist: THREE.Vector3, elbow: THREE.Vector3, shoulder: THREE.Vector3): void {
    segment(this.fore, wrist, elbow);
    segment(this.upper, elbow, shoulder);
    this.elbow.position.copy(elbow);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
function segment(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  _d.subVectors(b, a);
  const len = _d.length();
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UP, _d.normalize());
  m.scale.set(1, len, 1);
}

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(68, 1, 0.01, 10);
  private root = new THREE.Group();
  private holder = new THREE.Group();
  private weapon: THREE.Group | null = null;
  private modelId: WeaponModelId | null = null;
  private armR: Arm;
  private armL: Arm;
  private handR: { group: THREE.Group; wrist: THREE.Vector3 } | null = null;
  /** Weapons already built with their hands, reused on every switch. */
  private built = new Map<
    WeaponModelId,
    {
      w: THREE.Group;
      handR: { group: THREE.Group; wrist: THREE.Vector3 };
      handL: { group: THREE.Group; wrist: THREE.Vector3 } | null;
      leftRest: THREE.Vector3;
      leftRestQ: THREE.Quaternion;
    }
  >();
  private handL: { group: THREE.Group; wrist: THREE.Vector3 } | null = null;
  private gloveMat: THREE.Material;
  private tipMat: THREE.Material;
  private flash: THREE.Sprite;
  private flashT = 0;
  private muzzle = new THREE.Object3D();
  private ejectPt = new THREE.Object3D();
  private shells: Shell[] = [];
  private shellGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.024, 8).rotateX(Math.PI / 2);
  private shellMat = mat(0xc8a040, { shiny: true });
  private leftRest = new THREE.Vector3();
  private leftRestQ = new THREE.Quaternion();
  private leftMag = new THREE.Vector3();
  private leftMagQ = new THREE.Quaternion();
  private hasLeftMag = false;

  // animation state
  private kick = 0;
  private kickSide = 0;
  private swayX = 0;
  private swayY = 0;
  private bobPhase = 0;
  private bobAmt = 0;
  private breathe = 0;
  private slash = 1;
  private slashDir = 1;
  private throwT = 1;
  /** 0..1 progress of reload (or -1 when not reloading). */
  reload = -1;
  /** 0..1 draw progress. */
  deploy = 1;
  visible = true;

  constructor(team: Team) {
    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x3a3228, 1.3));
    const sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
    sun.position.set(0.5, 1, 0.4);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x9fc0ff, 0.8);
    rim.position.set(-0.6, 0.3, -1);
    this.scene.add(rim);
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.add(this.holder);

    // sleeves use the same cloth as the team character (tiled finer up close)
    const cloth = (team === 'aqrab' ? navyCamoTexture() : plaidTexture()).clone();
    cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping;
    cloth.repeat.set(1.2, 2.5);
    cloth.needsUpdate = true;
    const sleeve = texMat(cloth, team === 'aqrab' ? 0x8a93a6 : 0xffffff);
    this.gloveMat = new THREE.MeshStandardMaterial({
      color: team === 'aqrab' ? 0x24272c : 0x3f2f27,
      roughness: 0.85,
    });
    // Saqr wears fingerless gloves: bare fingertips
    this.tipMat =
      team === 'aqrab' ? this.gloveMat : new THREE.MeshStandardMaterial({ color: 0x9f7661, roughness: 0.6 });
    this.armR = new Arm(sleeve);
    this.armL = new Arm(sleeve);
    this.root.add(this.armR.group, this.armL.group);

    this.flash = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: flashTexture(),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.flash.visible = false;
  }

  setWeapon(id: WeaponModelId): void {
    if (id === this.modelId) return;
    this.modelId = id;
    if (this.weapon) this.holder.remove(this.weapon);
    // each weapon is built once with its hands and reused (rebuilding leaked hand geometry every switch)
    const cached = this.built.get(id);
    const w = cached?.w ?? buildWeapon(id);
    if (!cached)
      w.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = false;
      });
    this.weapon = w;
    this.holder.add(w);
    const m = MUZZLE[id] ?? [0, 0, -0.3];
    this.muzzle.position.set(m[0], m[1], m[2]);
    w.add(this.muzzle);
    this.muzzle.add(this.flash);
    const p = PLACEMENT[id] ?? RIFLE;
    if (p.eject) this.ejectPt.position.set(...p.eject);
    w.add(this.ejectPt);

    // hands wrapped around this weapon's grip and handguard
    const hold = WEAPON_HOLDS[id];
    this.handR = cached?.handR ?? this.makeHand(hold.right, w);
    if (hold.left) {
      this.handL = cached?.handL ?? this.makeHand(hold.left, w);
      if (cached) {
        // back to the hand's resting grip (it may have been left mid-reload)
        this.handL.group.position.copy(cached.leftRest);
        this.handL.group.quaternion.copy(cached.leftRestQ);
      }
      this.leftRest.copy(this.handL.group.position);
      this.leftRestQ.copy(this.handL.group.quaternion);
      this.hasLeftMag = !!hold.mag;
      if (hold.mag) {
        const magPose: HandPose = { pos: hold.mag, axis: [0, -1, 0.2], palm: [-1, 0, 0], r: 0.025 };
        this.leftMag.set(...hold.mag).add(new THREE.Vector3(-0.03, -0.02, 0));
        poseQuaternion(magPose, this.leftMagQ);
      }
    } else this.handL = null;
    if (!cached)
      this.built.set(id, {
        w,
        handR: this.handR,
        handL: this.handL,
        leftRest: this.leftRest.clone(),
        leftRestQ: this.leftRestQ.clone(),
      });
    this.armL.group.visible = !!this.handL;
    this.deploy = 0;
    this.slash = 1;
  }

  private makeHand(pose: HandPose, parent: THREE.Object3D): { group: THREE.Group; wrist: THREE.Vector3 } {
    const h = buildHand(this.gloveMat, pose.r, this.tipMat);
    h.group.position.set(...pose.pos);
    poseQuaternion(pose, h.group.quaternion);
    parent.add(h.group);
    return h;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Reflections: use the world's environment map so metal looks like metal. */
  setEnvironment(env: THREE.Texture | null, intensity: number): void {
    this.scene.environment = env;
    this.scene.environmentIntensity = intensity;
  }

  /** Called for each local shot (or throw). */
  fire(): void {
    if (this.modelId === 'rumman' || this.modelId === 'barq' || this.modelId === 'dabab') {
      this.throwT = 0;
      return;
    }
    if (this.modelId === 'khanjar') {
      this.slash = 0;
      this.slashDir = -this.slashDir;
      return;
    }
    this.kick = Math.min(1.6, this.kick + 1);
    this.kickSide = (Math.random() - 0.5) * 0.6;
    this.flashT = 0.045;
    this.flash.visible = true;
    const s =
      this.modelId === 'nasr' || this.modelId === 'heron'
        ? 0.32
        : this.modelId && PISTOLS.has(this.modelId)
          ? 0.16
          : 0.22;
    this.flash.scale.set(s, s, s);
    this.flash.material.rotation = Math.random() * Math.PI;
    this.ejectShell();
  }

  private ejectShell(): void {
    const p = this.modelId ? PLACEMENT[this.modelId] : null;
    if (!p?.eject) return;
    let sh = this.shells.find((x) => x.life <= 0);
    if (!sh) {
      if (this.shells.length > 12) return;
      sh = {
        mesh: new THREE.Mesh(this.shellGeo, this.shellMat),
        v: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        life: 0,
      };
      this.root.add(sh.mesh);
      this.shells.push(sh);
    }
    this.ejectPt.updateWorldMatrix(true, false);
    const pos = this.ejectPt.getWorldPosition(tmp);
    this.root.worldToLocal(pos);
    sh.mesh.position.copy(pos);
    sh.v.set(0.9 + Math.random() * 0.4, 0.9 + Math.random() * 0.4, 0.2);
    sh.spin.set(Math.random() * 20, Math.random() * 20, 0);
    sh.life = 0.6;
    sh.mesh.visible = true;
  }

  /** World-space position of the muzzle (approximate, in the main camera's frame). */
  muzzleWorld(mainCam: THREE.Camera, out: THREE.Vector3): THREE.Vector3 {
    this.muzzle.updateWorldMatrix(true, false);
    this.muzzle.getWorldPosition(out);
    this.camera.worldToLocal(out);
    return mainCam.localToWorld(out);
  }

  update(dt: number, mouseDX: number, mouseDY: number, speed: number, onGround: boolean): void {
    this.root.visible = this.visible;
    if (!this.modelId || !this.weapon) return;
    const p = PLACEMENT[this.modelId] ?? RIFLE;
    // sway follows mouse movement with lag (the gun has weight)
    this.swayX += (-mouseDX * 0.0008 - this.swayX) * Math.min(1, dt * 7);
    this.swayY += (-mouseDY * 0.0008 - this.swayY) * Math.min(1, dt * 7);
    this.swayX = clamp(this.swayX, -0.045, 0.045);
    this.swayY = clamp(this.swayY, -0.045, 0.045);
    const moving = onGround ? Math.min(speed / 5.4, 1) : 0;
    this.bobAmt += (moving - this.bobAmt) * Math.min(1, dt * 6);
    this.bobPhase += dt * (6 + speed * 1.2);
    this.breathe += dt * 1.6;
    this.kick = Math.max(0, this.kick - dt * 9);
    this.deploy = Math.min(1, this.deploy + dt * 2.4);
    this.slash = Math.min(1, this.slash + dt * 3.5);
    this.throwT = Math.min(1, this.throwT + dt * 2.5);

    const idle = 1 - this.bobAmt;
    const bx = Math.sin(this.bobPhase) * 0.011 * this.bobAmt + Math.sin(this.breathe * 0.5) * 0.0015 * idle;
    const by =
      -Math.abs(Math.cos(this.bobPhase)) * 0.01 * this.bobAmt + Math.sin(this.breathe) * 0.002 * idle;
    const d = 1 - this.deploy;
    const r = this.reload >= 0 ? Math.sin(Math.PI * Math.min(1, this.reload)) : 0;
    const k = this.kick;

    const hp = this.holder.position;
    hp.set(
      p.pos[0] + bx + this.swayX,
      p.pos[1] + by + this.swayY - d * d * 0.3 - r * 0.05,
      p.pos[2] + k * 0.03,
    );
    const hr = this.holder.rotation;
    hr.order = 'YXZ';
    hr.set(
      p.rot[0] + k * 0.06 - r * 0.25 + d * 0.6,
      p.rot[1] + this.swayX * 2 + k * this.kickSide * 0.04 + r * 0.25,
      p.rot[2] + r * 0.35 - this.swayX * 1.5 - this.bobAmt * Math.sin(this.bobPhase) * 0.02,
    );

    if (this.modelId === 'khanjar' && this.slash < 1) {
      const s = Math.sin(Math.PI * this.slash);
      hr.y += s * 0.9 * this.slashDir;
      hr.x -= s * 0.5;
      hp.x -= s * 0.08 * this.slashDir;
      hp.z -= s * 0.12;
    }
    if (this.throwT < 1) {
      const kk = this.throwT;
      const s = Math.sin(Math.PI * Math.min(1, kk * 1.6));
      hp.z -= s * 0.3;
      hp.y += s * 0.12;
      hr.x -= s * 0.9;
      if (kk > 0.6) hp.y -= (1 - kk) * 0.4;
    }

    // reload: the support hand leaves the handguard, goes to the magazine and comes back
    if (this.handL) {
      const w = this.reload >= 0 && this.hasLeftMag ? smoothBump(this.reload, 0.12, 0.85) : 0;
      this.handL.group.position.copy(this.leftRest).lerp(this.leftMag, w);
      if (w > 0 && this.reload > 0.35 && this.reload < 0.6)
        this.handL.group.position.y -= Math.sin(((this.reload - 0.35) / 0.25) * Math.PI) * 0.12;
      this.handL.group.quaternion.copy(this.leftRestQ).slerp(this.leftMagQ, w);
    }

    // arms: wrist (from the hand) -> elbow -> shoulder, elbows down and out like a real hold
    this.root.updateMatrixWorld(true);
    const pistol = PISTOLS.has(this.modelId);
    if (this.handR) {
      const wr = this.wristInRoot(this.handR, tmp);
      const el = tmp2.copy(wr).add(pistol ? ELBOW_R_PISTOL : ELBOW_R);
      const sh = tmp3.copy(el).add(SHOULDER_R);
      this.armR.place(wr, el, sh);
    }
    if (this.handL) {
      const wl = this.wristInRoot(this.handL, tmp);
      const el = tmp2.copy(wl).add(pistol ? ELBOW_L_PISTOL : ELBOW_L);
      const sh = tmp3.copy(el).add(SHOULDER_L);
      this.armL.place(wl, el, sh);
    }

    // muzzle flash
    this.flashT -= dt;
    if (this.flashT <= 0) this.flash.visible = false;

    // shells
    for (const s of this.shells) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.v.y -= 6 * dt;
      s.mesh.position.addScaledVector(s.v, dt);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      if (s.life <= 0) s.mesh.visible = false;
    }
  }

  private wristInRoot(h: { group: THREE.Group; wrist: THREE.Vector3 }, out: THREE.Vector3): THREE.Vector3 {
    out.copy(h.wrist);
    h.group.localToWorld(out);
    return this.root.worldToLocal(out);
  }
}

// elbow and shoulder offsets in view space (metres): elbows drop down and out, shoulders sit off-screen
const ELBOW_R = new THREE.Vector3(0.08, -0.19, 0.2);
const ELBOW_R_PISTOL = new THREE.Vector3(0.06, -0.16, 0.24);
const ELBOW_L = new THREE.Vector3(-0.12, -0.2, 0.17);
const ELBOW_L_PISTOL = new THREE.Vector3(-0.15, -0.16, 0.22);
const SHOULDER_R = new THREE.Vector3(0.05, -0.08, 0.32);
const SHOULDER_L = new THREE.Vector3(-0.1, -0.08, 0.32);

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tmp3 = new THREE.Vector3();

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

/** 0 -> 1 between a and a+0.2, 1 until b-0.2, back to 0 at b. */
function smoothBump(t: number, a: number, b: number): number {
  const up = clamp((t - a) / 0.2, 0, 1);
  const down = clamp((b - t) / 0.2, 0, 1);
  const x = Math.min(up, down);
  return x * x * (3 - 2 * x);
}
