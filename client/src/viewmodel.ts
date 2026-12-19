import * as THREE from 'three';
import type { Team } from '@yazwar/shared';
import { flashTexture } from './effects';
import { mat, navyCamoTexture, plaidTexture, texMat } from './models/kit';
import { MUZZLE, buildWeapon, type WeaponModelId } from './models/weapons';

/**
 * First-person arms + weapon, rendered in their own scene after the world (so they never clip into walls).
 * Animations: sway, walk bob, recoil kick, reload dip, draw, knife slash, shell ejection, muzzle flash.
 */

interface Hold {
  pos: [number, number, number];
  rot: [number, number, number];
  grip: [number, number, number];
  /** Left hand target in weapon space; null = one-handed. */
  fore: [number, number, number] | null;
  /** Ejection port in weapon space. */
  eject: [number, number, number] | null;
}

const HOLDS: Record<string, Hold> = {
  raad: {
    pos: [0.17, -0.2, -0.44],
    rot: [0, 0.04, 0],
    grip: [0, -0.06, 0.05],
    fore: [0, -0.01, -0.34],
    eject: [0.03, 0.06, -0.1],
  },
  sahm: {
    pos: [0.17, -0.2, -0.44],
    rot: [0, 0.04, 0],
    grip: [0, -0.07, 0.05],
    fore: [0, 0.0, -0.36],
    eject: [0.03, 0.06, -0.06],
  },
  nasr: {
    pos: [0.17, -0.2, -0.46],
    rot: [0, 0.03, 0],
    grip: [0, -0.08, 0.08],
    fore: [0, -0.03, -0.38],
    eject: [0.04, 0.08, 0.0],
  },
  gnat: {
    pos: [0.16, -0.18, -0.4],
    rot: [0, 0.05, 0],
    grip: [0, -0.08, 0.05],
    fore: [0, -0.09, -0.17],
    eject: [0.03, 0.06, -0.06],
  },
  hornet: {
    pos: [0.13, -0.15, -0.38],
    rot: [0, 0.06, 0],
    grip: [0, -0.06, 0.02],
    fore: [0, -0.02, -0.15],
    eject: [0.02, 0.06, -0.06],
  },
  mamba: {
    pos: [0.13, -0.15, -0.38],
    rot: [0, 0.06, 0],
    grip: [0, -0.06, 0.03],
    fore: [-0.02, -0.07, 0.03],
    eject: null,
  },
  wasp: {
    pos: [0.16, -0.18, -0.4],
    rot: [0, 0.05, 0],
    grip: [0, -0.08, 0.02],
    fore: [0, -0.02, -0.33],
    eject: [0.03, 0.06, -0.06],
  },
  boar: {
    pos: [0.17, -0.2, -0.44],
    rot: [0, 0.04, 0],
    grip: [0, -0.07, 0.06],
    fore: [0, 0.0, -0.42],
    eject: [0.03, 0.06, -0.06],
  },
  dhub: {
    pos: [0.17, -0.2, -0.44],
    rot: [0, 0.04, 0],
    grip: [0, -0.08, 0.05],
    fore: [0, -0.01, -0.3],
    eject: [0.03, 0.06, -0.06],
  },
  heron: {
    pos: [0.17, -0.2, -0.46],
    rot: [0, 0.03, 0],
    grip: [0, -0.08, 0.1],
    fore: [0, -0.01, -0.42],
    eject: [0.04, 0.07, -0.04],
  },
  hurricane: {
    pos: [0.18, -0.22, -0.46],
    rot: [0, 0.04, 0],
    grip: [0, -0.08, 0.12],
    fore: [0, -0.02, -0.3],
    eject: [0.04, 0.07, -0.02],
  },
  sparrow: {
    pos: [0.13, -0.15, -0.38],
    rot: [0, 0.06, 0],
    grip: [0, -0.06, 0.02],
    fore: [-0.02, -0.07, 0.02],
    eject: [0.02, 0.06, -0.05],
  },
  rumman: { pos: [0.16, -0.17, -0.36], rot: [0.2, 0.3, 0], grip: [0, -0.02, 0.02], fore: null, eject: null },
  barq: { pos: [0.16, -0.17, -0.36], rot: [0.2, 0.3, 0], grip: [0, -0.02, 0.02], fore: null, eject: null },
  dabab: { pos: [0.16, -0.17, -0.36], rot: [0.2, 0.3, 0], grip: [0, -0.02, 0.02], fore: null, eject: null },
  khanjar: { pos: [0.18, -0.19, -0.38], rot: [0.25, 0.2, -0.3], grip: [0, 0, 0], fore: null, eject: null },
};

interface Shell {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
  private root = new THREE.Group();
  private holder = new THREE.Group();
  private weapon: THREE.Group | null = null;
  private modelId: WeaponModelId | null = null;
  private armR: THREE.Group;
  private armL: THREE.Group;
  private flash: THREE.Sprite;
  private flashT = 0;
  private muzzle = new THREE.Object3D();
  private ejectPt = new THREE.Object3D();
  private shells: Shell[] = [];
  private shellGeo = new THREE.BoxGeometry(0.008, 0.008, 0.024);
  private shellMat = mat(0xc8a040, { shiny: true });

  // animation state
  private kick = 0;
  private kickSide = 0;
  private swayX = 0;
  private swayY = 0;
  private bobPhase = 0;
  private bobAmt = 0;
  private slash = 1;
  private slashDir = 1;
  private throwT = 1;
  /** 0..1 progress of reload (or -1 when not reloading). */
  reload = -1;
  /** 0..1 draw progress. */
  deploy = 1;
  visible = true;

  constructor(team: Team) {
    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x3a3228, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.4, 1, 0.3);
    this.scene.add(sun);
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.add(this.holder);

    // arm boxes are long: repeat the cloth pattern along them instead of stretching it
    const cloth = (team === 'aqrab' ? navyCamoTexture() : plaidTexture()).clone();
    cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping;
    cloth.repeat.set(0.35, 1.6);
    cloth.needsUpdate = true;
    const sleeve = texMat(cloth);
    const glove = mat(team === 'aqrab' ? 0x1a1b1f : 0x4a3524);
    const skin = mat(0xb07a52);
    this.armR = makeArm(sleeve, glove, team === 'saqr' ? skin : glove);
    this.armL = makeArm(sleeve, glove, team === 'saqr' ? skin : glove);
    this.root.add(this.armR, this.armL);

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
    const w = buildWeapon(id);
    w.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = false;
    });
    this.weapon = w;
    this.holder.add(w);
    const m = MUZZLE[id] ?? [0, 0, -0.3];
    this.muzzle.position.set(m[0], m[1], m[2]);
    w.add(this.muzzle);
    this.muzzle.add(this.flash);
    const h = HOLDS[id] ?? HOLDS.raad;
    if (h.eject) this.ejectPt.position.set(...h.eject);
    w.add(this.ejectPt);
    this.deploy = 0;
    this.slash = 1;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Called for each local shot. */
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
    const s = this.modelId === 'nasr' ? 0.32 : this.modelId === 'sparrow' ? 0.16 : 0.22;
    this.flash.scale.set(s, s, s);
    this.flash.material.rotation = Math.random() * Math.PI;
    this.ejectShell();
  }

  private ejectShell(): void {
    const h = this.modelId ? HOLDS[this.modelId] : null;
    if (!h?.eject) return;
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
    const p = this.ejectPt.getWorldPosition(tmp);
    this.root.worldToLocal(p);
    sh.mesh.position.copy(p);
    sh.v.set(0.9 + Math.random() * 0.4, 0.9 + Math.random() * 0.4, 0.2);
    sh.spin.set(Math.random() * 20, Math.random() * 20, 0);
    sh.life = 0.6;
    sh.mesh.visible = true;
  }

  /** World-space position of the muzzle (approximate, in the main camera's frame). */
  muzzleWorld(mainCam: THREE.Camera, out: THREE.Vector3): THREE.Vector3 {
    // viewmodel camera mirrors the main camera, so map local offsets onto it
    this.muzzle.updateWorldMatrix(true, false);
    this.muzzle.getWorldPosition(out);
    this.camera.worldToLocal(out);
    return mainCam.localToWorld(out);
  }

  update(dt: number, mouseDX: number, mouseDY: number, speed: number, onGround: boolean): void {
    this.root.visible = this.visible;
    if (!this.modelId) return;
    const h = HOLDS[this.modelId] ?? HOLDS.raad;
    // sway follows mouse movement with lag
    this.swayX += (-mouseDX * 0.0009 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (-mouseDY * 0.0009 - this.swayY) * Math.min(1, dt * 8);
    this.swayX = clamp(this.swayX, -0.05, 0.05);
    this.swayY = clamp(this.swayY, -0.05, 0.05);
    const moving = onGround ? Math.min(speed / 5.4, 1) : 0;
    this.bobAmt += (moving - this.bobAmt) * Math.min(1, dt * 6);
    this.bobPhase += dt * (6 + speed * 1.2);
    this.kick = Math.max(0, this.kick - dt * 9);
    this.deploy = Math.min(1, this.deploy + dt * 2.4);
    this.slash = Math.min(1, this.slash + dt * 3.5);

    const bx = Math.sin(this.bobPhase) * 0.012 * this.bobAmt;
    const by = -Math.abs(Math.cos(this.bobPhase)) * 0.01 * this.bobAmt;
    const d = 1 - this.deploy;
    const r = this.reload >= 0 ? Math.sin(Math.PI * Math.min(1, this.reload)) : 0;
    const k = this.kick;

    const hp = this.holder.position;
    hp.set(
      h.pos[0] + bx + this.swayX,
      h.pos[1] + by + this.swayY - d * d * 0.3 - r * 0.08,
      h.pos[2] + k * 0.035,
    );
    const hr = this.holder.rotation;
    hr.order = 'YXZ';
    hr.set(
      h.rot[0] + k * 0.07 - r * 0.55 + d * 0.6,
      h.rot[1] + this.swayX * 2 + k * this.kickSide * 0.05,
      h.rot[2] + r * 0.5 - this.swayX * 1.5,
    );

    this.throwT = Math.min(1, this.throwT + dt * 2.5);
    if (this.throwT < 1) {
      // wind up and throw forward, then the next grenade comes up from below
      const k = this.throwT;
      const s = Math.sin(Math.PI * Math.min(1, k * 1.6));
      hp.z -= s * 0.3;
      hp.y += s * 0.12;
      hr.x -= s * 0.9;
      if (k > 0.6) hp.y -= (1 - k) * 0.4;
    }
    if (this.modelId === 'khanjar' && this.slash < 1) {
      const s = Math.sin(Math.PI * this.slash);
      hr.y += s * 0.9 * this.slashDir;
      hr.x -= s * 0.5;
      hp.x -= s * 0.08 * this.slashDir;
      hp.z -= s * 0.12;
    }

    // arms reach from fixed shoulders to the hand targets
    this.holder.updateMatrix();
    const grip = tmp.set(...h.grip).applyMatrix4(this.holder.matrix);
    placeArm(this.armR, tmp2.set(0.3, -0.5, 0.02), grip);
    if (h.fore) {
      const fore = tmp3.set(...h.fore).applyMatrix4(this.holder.matrix);
      this.armL.visible = true;
      placeArm(this.armL, tmp2.set(-0.12, -0.55, -0.12), fore);
    } else this.armL.visible = false;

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
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tmp3 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 0, 1);

function makeArm(sleeve: THREE.Material, glove: THREE.Material, wrist: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // box along +Z from 0 to 1, scaled to the shoulder->hand length
  const fore = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.068, 1).translate(0, 0, 0.5), sleeve);
  g.add(fore);
  const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.04), wrist);
  cuff.name = 'cuff';
  g.add(cuff);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.09), glove);
  hand.name = 'hand';
  g.add(hand);
  g.userData.fore = fore;
  return g;
}

function placeArm(arm: THREE.Group, from: THREE.Vector3, to: THREE.Vector3): void {
  const dir = tmp3.copy(to).sub(from);
  const len = dir.length();
  arm.position.copy(from);
  arm.quaternion.setFromUnitVectors(UP, dir.normalize());
  const fore = arm.userData.fore as THREE.Mesh;
  fore.scale.set(1, 1, Math.max(0.01, len - 0.07));
  const cuff = arm.getObjectByName('cuff') as THREE.Mesh;
  cuff.position.set(0, 0, len - 0.07);
  const hand = arm.getObjectByName('hand') as THREE.Mesh;
  hand.position.set(0, 0, len - 0.01);
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}
