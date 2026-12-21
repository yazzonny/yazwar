import * as THREE from 'three';
import { CORE_TIME, GRENADES, type GrenadeId, type SnapshotMsg } from '@yazwar/shared';
import type { Sound } from './audio';
import type { Effects } from './effects';
import { buildWeapon, modelFor } from './models/weapons';
import { box, mat } from './models/kit';

/** World objects driven by the game state: the Core, grenades in flight, smoke clouds, explosions, flashes. */
export class WorldFx {
  private core: THREE.Group;
  private coreLight: THREE.PointLight;
  private coreLed: THREE.Mesh;
  private beepAt = 0;
  private planted = false;
  private plantTimer = 0;
  private nades = new Map<number, { mesh: THREE.Object3D; target: THREE.Vector3 }>();
  private items = new Map<number, { mesh: THREE.Object3D; w: string }>();
  /** Ground weapons (for the pick-up hint). */
  readonly groundItems: { id: number; w: string; x: number; y: number; z: number }[] = [];
  private smokes = new Map<number, { group: THREE.Group; born: number; left: number }>();
  private smokeTex: THREE.Texture;
  private flash = document.createElement('div');
  private flashUntil = 0;
  private flashDur = 1;
  /** Camera shake amount (decays). */
  shake = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly sound: Sound,
    private readonly effects: Effects,
  ) {
    this.core = buildCore();
    this.core.visible = false;
    scene.add(this.core);
    this.coreLed = this.core.getObjectByName('led') as THREE.Mesh;
    this.coreLight = new THREE.PointLight(0xff3030, 0, 4, 2);
    this.coreLight.position.set(0, 0.35, 0);
    this.core.add(this.coreLight);
    this.smokeTex = smokeTexture();
    this.flash.id = 'flashbang';
    document.getElementById('hud')?.appendChild(this.flash);
  }

  /** Core position/status from the game info (null = hide). */
  setCore(pos: [number, number, number] | undefined, status: string, timer: number | undefined): void {
    const show = !!pos && (status === 'dropped' || status === 'planted' || status === 'defused');
    this.core.visible = show;
    if (show && pos) this.core.position.set(pos[0], pos[1], pos[2]);
    this.planted = status === 'planted';
    if (timer !== undefined) this.plantTimer = timer;
    if (!this.planted) {
      this.coreLight.intensity = 0;
      (this.coreLed.material as THREE.MeshStandardMaterial).emissiveIntensity =
        status === 'defused' ? 0 : 0.3;
    }
  }

  /** Grenades and smokes from a snapshot. */
  ingest(msg: SnapshotMsg): void {
    // weapons on the ground, lying on their side
    const seenI = new Set<number>();
    this.groundItems.length = 0;
    for (const it of msg.items ?? []) {
      seenI.add(it.id);
      this.groundItems.push(it);
      let e = this.items.get(it.id);
      if (!e || e.w !== it.w) {
        if (e) this.scene.remove(e.mesh);
        const mesh = buildWeapon(modelFor(it.w));
        mesh.rotation.set(0, (it.id * 2.399) % (Math.PI * 2), Math.PI / 2);
        this.scene.add(mesh);
        e = { mesh, w: it.w };
        this.items.set(it.id, e);
      }
      e.mesh.position.set(it.x, it.y + 0.04, it.z);
    }
    for (const [id, e] of this.items) {
      if (!seenI.has(id)) {
        this.scene.remove(e.mesh);
        this.items.delete(id);
      }
    }
    const seen = new Set<number>();
    for (const n of msg.nades ?? []) {
      seen.add(n.id);
      let e = this.nades.get(n.id);
      if (!e) {
        const mesh = grenadeMesh(n.g);
        mesh.position.set(n.x, n.y, n.z);
        this.scene.add(mesh);
        e = { mesh, target: new THREE.Vector3(n.x, n.y, n.z) };
        this.nades.set(n.id, e);
      }
      e.target.set(n.x, n.y, n.z);
    }
    for (const [id, e] of this.nades) {
      if (!seen.has(id)) {
        this.scene.remove(e.mesh);
        this.nades.delete(id);
      }
    }
    const seenS = new Set<number>();
    for (const s of msg.smokes ?? []) {
      seenS.add(s.id);
      let e = this.smokes.get(s.id);
      if (!e) {
        e = { group: this.smokeCloud(s.x, s.y, s.z), born: performance.now(), left: s.left };
        this.smokes.set(s.id, e);
      }
      e.left = s.left;
    }
    for (const [id, e] of this.smokes) {
      if (!seenS.has(id)) {
        this.removeSmoke(e.group);
        this.smokes.delete(id);
      }
    }
  }

  /** Smoke sprites each own a material: free them with the cloud. */
  private removeSmoke(g: THREE.Group): void {
    this.scene.remove(g);
    for (const c of g.children) ((c as THREE.Sprite).material as THREE.Material).dispose();
  }

  /**
   * Shader warm-up: show one of everything that otherwise appears mid-match for the first time (Core,
   * smoke cloud, grenades) far out of sight. Returns the clean-up to call after compiling.
   */
  prepareWarmUp(): () => void {
    const far = new THREE.Vector3(0, -500, 0);
    const wasVisible = this.core.visible;
    const corePos = this.core.position.clone();
    this.core.visible = true;
    this.core.position.copy(far);
    const smoke = this.smokeCloud(far.x, far.y, far.z);
    for (const c of smoke.children) ((c as THREE.Sprite).material as THREE.SpriteMaterial).opacity = 0.5;
    const nades = (['rumman', 'barq', 'dabab'] as const).map((g) => {
      const m = grenadeMesh(g);
      m.position.copy(far);
      this.scene.add(m);
      return m;
    });
    return () => {
      this.core.visible = wasVisible;
      this.core.position.copy(corePos);
      this.removeSmoke(smoke);
      for (const m of nades) this.scene.remove(m);
    };
  }

  private smokeCloud(x: number, y: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const r = GRENADES.dabab.radius;
    let seed = Math.round(x * 17 + z * 31) | 1;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26; i++) {
      const m = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: new THREE.Color().setHSL(0, 0, 0.62 + rnd() * 0.15),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        rotation: rnd() * Math.PI * 2,
      });
      const s = new THREE.Sprite(m);
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * r * 0.75;
      s.position.set(Math.cos(a) * d, 0.6 + rnd() * 2.6, Math.sin(a) * d);
      const size = 3 + rnd() * 2.5;
      s.scale.set(size, size, size);
      s.userData.size = size;
      g.add(s);
    }
    this.scene.add(g);
    return g;
  }

  /** A grenade went off. `near` is the distance to the listener. */
  detonate(g: GrenadeId, pos: THREE.Vector3, camPos: THREE.Vector3, muffled: boolean): void {
    const d = pos.distanceTo(camPos);
    if (g === 'rumman') {
      this.sound.explosion(pos, muffled, false);
      this.effects.explosion(pos, 1);
      this.shake = Math.max(this.shake, Math.max(0, 1 - d / 18));
    } else if (g === 'barq') {
      this.sound.flashbang(pos, muffled);
      this.effects.muzzleFlash(pos, new THREE.Vector3(0, 1, 0), true);
    } else if (g === 'dabab') {
      this.sound.smokePop(pos);
    }
  }

  /** The Core exploded. */
  coreBlast(pos: THREE.Vector3, camPos: THREE.Vector3): void {
    this.sound.explosion(pos, false, true);
    this.effects.explosion(pos, 3);
    const d = pos.distanceTo(camPos);
    this.shake = Math.max(this.shake, Math.max(0.2, 1.5 - d / 30));
    this.core.visible = false;
  }

  /** You were flashed. */
  blind(dur: number): void {
    this.flashDur = Math.max(0.3, dur);
    this.flashUntil = performance.now() + dur * 1000;
    if (dur > 0.8) this.sound.tinnitus(Math.min(dur, 3));
  }

  update(dt: number): void {
    const now = performance.now();
    for (const e of this.nades.values()) {
      e.mesh.position.lerp(e.target, Math.min(1, dt * 14));
      e.mesh.rotation.x += dt * 9;
      e.mesh.rotation.z += dt * 5;
    }
    for (const e of this.smokes.values()) {
      const age = (now - e.born) / 1000;
      const fadeIn = Math.min(1, age / 1.2);
      const fadeOut = Math.min(1, e.left / 2.5);
      const a = Math.min(fadeIn, fadeOut) * 0.92;
      for (const c of e.group.children as THREE.Sprite[]) {
        c.material.opacity = a;
        c.material.rotation += dt * 0.05;
        const grow = 0.6 + Math.min(1, age / 2) * 0.4;
        const s = (c.userData.size as number) * grow;
        c.scale.set(s, s, s);
      }
    }
    // the Core beeps faster as the timer runs out
    if (this.planted && this.core.visible) {
      this.plantTimer = Math.max(0, this.plantTimer - dt);
      const interval = Math.max(0.1, 1.0 * (this.plantTimer / CORE_TIME) + 0.08);
      if (now >= this.beepAt) {
        this.beepAt = now + interval * 1000;
        this.sound.beep(this.core.position, this.plantTimer < 6);
        this.coreLight.intensity = 3;
        (this.coreLed.material as THREE.MeshStandardMaterial).emissiveIntensity = 4;
      } else {
        this.coreLight.intensity = Math.max(0, this.coreLight.intensity - dt * 18);
        const m = this.coreLed.material as THREE.MeshStandardMaterial;
        m.emissiveIntensity = Math.max(0.3, m.emissiveIntensity - dt * 20);
      }
    }
    const fl = Math.max(0, (this.flashUntil - now) / 1000);
    this.flash.style.opacity = fl > 0 ? String(Math.min(1, fl / Math.min(this.flashDur, 1.2))) : '0';
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  reset(): void {
    for (const e of this.items.values()) this.scene.remove(e.mesh);
    this.items.clear();
    for (const e of this.nades.values()) this.scene.remove(e.mesh);
    for (const e of this.smokes.values()) this.removeSmoke(e.group);
    this.nades.clear();
    this.smokes.clear();
    this.core.visible = false;
  }
}

/** The Core: an olive charge case with a keypad, display and a red LED. */
export function buildCore(): THREE.Group {
  const g = new THREE.Group();
  box(g, 0.42, 0.16, 0.3, mat(0x4a4f36, { rough: 0.7 }), 0, 0.08, 0);
  box(g, 0.36, 0.05, 0.24, mat(0x2a2c2e, { rough: 0.5 }), 0, 0.18, 0);
  box(g, 0.14, 0.02, 0.07, mat(0x1d3a24, { emissive: 0x0c3a18 }), -0.07, 0.215, -0.05);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      box(g, 0.025, 0.012, 0.025, mat(0x888888), 0.06 + i * 0.035, 0.21, -0.07 + j * 0.035);
  for (const x of [-0.12, 0.12]) box(g, 0.04, 0.12, 0.32, mat(0x8a3a24, { rough: 0.6 }), x, 0.1, 0);
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 0.3 }),
  );
  led.name = 'led';
  led.position.set(0.13, 0.22, 0.09);
  g.add(led);
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  return g;
}

function grenadeMesh(g: GrenadeId): THREE.Object3D {
  const id = g === 'wahm' ? 'barq' : g;
  const m = buildWeapon(id);
  if (g === 'wahm') m.scale.setScalar(0.9);
  return m;
}

function smokeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  for (let i = 0; i < 9; i++) {
    const x = 40 + Math.random() * 48;
    const y = 40 + Math.random() * 48;
    const grd = g.createRadialGradient(x, y, 4, x, y, 50);
    grd.addColorStop(0, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
