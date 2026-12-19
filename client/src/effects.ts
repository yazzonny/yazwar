import * as THREE from 'three';

/** Pooled combat effects in the world scene: tracers, bullet holes, sparks/dust/blood particles, muzzle light. */

const MAX_TRACERS = 48;
const MAX_DECALS = 220;
const MAX_PARTICLES = 600;

interface Tracer {
  mesh: THREE.Mesh;
  life: number;
  max: number;
}

interface Particle {
  life: number;
  max: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
}

export class Effects {
  private tracers: Tracer[] = [];
  private nextTracer = 0;
  private decals: THREE.InstancedMesh;
  private nextDecal = 0;
  private points: THREE.Points;
  private pPos: Float32Array;
  private pCol: Float32Array;
  private parts: Particle[] = [];
  private nextPart = 0;
  private light: THREE.PointLight;
  private lightT = 0;
  private flashes: { sprite: THREE.Sprite; life: number }[] = [];
  private flashTex: THREE.Texture;
  /** Soft smoke/dust puffs (muzzle smoke, impact dust, explosion smoke). */
  private puffs: {
    sprite: THREE.Sprite;
    life: number;
    max: number;
    v: THREE.Vector3;
    grow: number;
    size: number;
    alpha: number;
  }[] = [];
  private puffTex = puffTexture();

  constructor(private readonly scene: THREE.Scene) {
    const tracerGeo = new THREE.BoxGeometry(0.012, 0.012, 1);
    tracerGeo.translate(0, 0, -0.5);
    for (let i = 0; i < MAX_TRACERS; i++) {
      const m = new THREE.Mesh(
        tracerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffe2a0,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.tracers.push({ mesh: m, life: 0, max: 1 });
    }

    const decalGeo = new THREE.PlaneGeometry(0.09, 0.09);
    const decalMat = new THREE.MeshBasicMaterial({
      map: holeTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.decals = new THREE.InstancedMesh(decalGeo, decalMat, MAX_DECALS);
    this.decals.count = 0;
    this.decals.frustumCulled = false;
    scene.add(this.decals);

    const geo = new THREE.BufferGeometry();
    this.pPos = new Float32Array(MAX_PARTICLES * 3).fill(-9999);
    this.pCol = new Float32Array(MAX_PARTICLES * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 0.05, vertexColors: true, sizeAttenuation: true }),
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < MAX_PARTICLES; i++)
      this.parts.push({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, gravity: 0 });

    this.light = new THREE.PointLight(0xffc070, 0, 9, 2);
    scene.add(this.light);
    this.flashTex = flashTexture();
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, chance = 1): void {
    if (Math.random() > chance) return;
    const len = from.distanceTo(to);
    if (len < 1.5) return;
    const t = this.tracers[this.nextTracer];
    this.nextTracer = (this.nextTracer + 1) % MAX_TRACERS;
    t.mesh.position.copy(from);
    t.mesh.lookAt(to);
    t.mesh.scale.set(1, 1, len);
    t.mesh.visible = true;
    t.max = t.life = 0.07 + Math.min(0.08, len / 600);
  }

  decal(point: THREE.Vector3, normal: THREE.Vector3): void {
    const i = this.nextDecal;
    this.nextDecal = (this.nextDecal + 1) % MAX_DECALS;
    tmpObj.position.copy(point).addScaledVector(normal, 0.004);
    tmpObj.lookAt(tmpV.copy(point).add(normal));
    tmpObj.rotateZ(Math.random() * Math.PI * 2);
    const s = 0.7 + Math.random() * 0.6;
    tmpObj.scale.set(s, s, s);
    tmpObj.updateMatrix();
    this.decals.setMatrixAt(i, tmpObj.matrix);
    this.decals.count = Math.max(this.decals.count, i + 1);
    this.decals.instanceMatrix.needsUpdate = true;
  }

  /** Sparks + dust where a bullet hits a surface. */
  /** A soft puff that drifts, grows and fades. */
  puff(
    at: THREE.Vector3,
    vel: THREE.Vector3,
    size: number,
    life: number,
    color: number,
    alpha: number,
    grow = 1.5,
  ): void {
    let p = this.puffs.find((x) => x.life <= 0);
    if (!p) {
      if (this.puffs.length >= 80) return;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.puffTex, transparent: true, depthWrite: false }),
      );
      this.scene.add(sprite);
      p = { sprite, life: 0, max: 1, v: new THREE.Vector3(), grow: 1, size: 1, alpha: 1 };
      this.puffs.push(p);
    }
    p.sprite.position.copy(at);
    p.sprite.material.color.setHex(color);
    p.sprite.material.rotation = Math.random() * Math.PI * 2;
    p.sprite.visible = true;
    p.v.copy(vel);
    p.life = p.max = life;
    p.size = size;
    p.grow = grow;
    p.alpha = alpha;
  }

  /** Muzzle smoke after a shot (drifts forward and up). */
  muzzleSmoke(at: THREE.Vector3, dir: THREE.Vector3, heavy = false): void {
    const v = dir.clone().multiplyScalar(0.6 + Math.random() * 0.4);
    v.y += 0.25;
    this.puff(
      at,
      v,
      heavy ? 0.22 : 0.13,
      heavy ? 1.1 : 0.7,
      0xc9c6c0,
      heavy ? 0.28 : 0.18,
      heavy ? 3.5 : 2.6,
    );
  }

  impact(point: THREE.Vector3, normal: THREE.Vector3, metal: boolean): void {
    // dust cloud kicked off the surface
    if (!metal || Math.random() < 0.4) {
      const v = normal.clone().multiplyScalar(0.5 + Math.random() * 0.4);
      v.y += 0.15;
      this.puff(
        point.clone().addScaledVector(normal, 0.05),
        v,
        0.14,
        0.6 + Math.random() * 0.3,
        metal ? 0x8c8c8c : 0xa89c88,
        0.35,
        3,
      );
    }
    for (let i = 0; i < 6; i++) {
      const spark = metal && i < 3;
      this.particle(
        point,
        normal.x * 2 + (Math.random() - 0.5) * 3,
        normal.y * 2 + Math.random() * 2.5,
        normal.z * 2 + (Math.random() - 0.5) * 3,
        spark ? [1, 0.8, 0.4] : [0.55, 0.5, 0.45],
        spark ? 0.25 : 0.5,
        spark ? 12 : 4,
      );
    }
  }

  /** Fireball sparks + dark debris + a strong light pulse. `size` 1 = grenade, 3 = the Core. */
  explosion(pos: THREE.Vector3, size: number): void {
    for (let i = 0; i < 8 * size; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 2.5,
        0.6 + Math.random() * 1.5,
        (Math.random() - 0.5) * 2.5,
      );
      this.puff(pos.clone().setY(pos.y + 0.3), v, 0.8 * size, 2.5 + Math.random() * 1.5, 0x3c3934, 0.55, 2.2);
    }
    const n = Math.round(40 * size);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const sp = (3 + Math.random() * 6) * Math.sqrt(size);
      const hot = i % 3 !== 0;
      this.particle(
        pos,
        Math.cos(a) * sp * (1 - up * 0.5),
        up * sp + 1,
        Math.sin(a) * sp * (1 - up * 0.5),
        hot ? [1, 0.55 + Math.random() * 0.35, 0.15] : [0.18, 0.16, 0.14],
        hot ? 0.35 : 0.9,
        hot ? 4 : 10,
      );
    }
    this.light.position.copy(pos).setY(pos.y + 0.5);
    this.light.distance = 12 * size;
    this.lightT = 0.12 * size;
  }

  blood(point: THREE.Vector3, dir: THREE.Vector3, head: boolean): void {
    const n = head ? 14 : 8;
    for (let i = 0; i < n; i++) {
      this.particle(
        point,
        dir.x * 1.5 + (Math.random() - 0.5) * 2,
        dir.y * 1.5 + Math.random() * 1.5,
        dir.z * 1.5 + (Math.random() - 0.5) * 2,
        [0.55 + Math.random() * 0.2, 0.02, 0.02],
        0.45,
        9,
      );
    }
  }

  /** World muzzle flash (remote players) with a short light pulse. */
  muzzleFlash(at: THREE.Vector3, dir: THREE.Vector3, light = true): void {
    let f = this.flashes.find((x) => x.life <= 0);
    if (!f) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.flashTex,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      this.scene.add(sprite);
      f = { sprite, life: 0 };
      this.flashes.push(f);
    }
    f.sprite.position.copy(at).addScaledVector(dir, 0.05);
    const s = 0.35 + Math.random() * 0.2;
    f.sprite.scale.set(s, s, s);
    f.sprite.material.rotation = Math.random() * Math.PI;
    f.sprite.visible = true;
    f.life = 0.05;
    if (light) {
      this.light.position.copy(at);
      this.lightT = 0.06;
    }
  }

  /** Light flash for the local player's own shots (the sprite lives in the viewmodel). */
  localLight(at: THREE.Vector3): void {
    this.light.position.copy(at);
    this.lightT = 0.06;
  }

  private particle(
    p: THREE.Vector3,
    vx: number,
    vy: number,
    vz: number,
    col: number[],
    life: number,
    gravity: number,
  ): void {
    const i = this.nextPart;
    this.nextPart = (this.nextPart + 1) % MAX_PARTICLES;
    const q = this.parts[i];
    q.life = q.max = life * (0.7 + Math.random() * 0.6);
    q.vx = vx;
    q.vy = vy;
    q.vz = vz;
    q.gravity = gravity;
    this.pPos[i * 3] = p.x;
    this.pPos[i * 3 + 1] = p.y;
    this.pPos[i * 3 + 2] = p.z;
    this.pCol[i * 3] = col[0];
    this.pCol[i * 3 + 1] = col[1];
    this.pCol[i * 3 + 2] = col[2];
  }

  update(dt: number): void {
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      const k = 1 - p.life / p.max;
      p.sprite.position.addScaledVector(p.v, dt);
      p.v.multiplyScalar(1 - dt * 1.5);
      const s = p.size * (1 + k * p.grow);
      p.sprite.scale.set(s, s, s);
      p.sprite.material.opacity = p.alpha * Math.min(1, k * 6) * (1 - k);
    }
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      const m = t.mesh.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0, t.life / t.max) * 0.9;
      if (t.life <= 0) t.mesh.visible = false;
    }
    let any = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const q = this.parts[i];
      if (q.life <= 0) continue;
      any = true;
      q.life -= dt;
      q.vy -= q.gravity * dt;
      const k = i * 3;
      if (q.life <= 0) {
        this.pPos[k + 1] = -9999;
        continue;
      }
      this.pPos[k] += q.vx * dt;
      this.pPos[k + 1] += q.vy * dt;
      this.pPos[k + 2] += q.vz * dt;
      q.vx *= 1 - dt * 2;
      q.vz *= 1 - dt * 2;
    }
    if (any) (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.sprite.visible = false;
    }
    this.lightT -= dt;
    this.light.intensity = this.lightT > 0 ? 14 : 0;
  }
}

const tmpObj = new THREE.Object3D();
const tmpV = new THREE.Vector3();

function holeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grd.addColorStop(0, 'rgba(10,8,6,1)');
  grd.addColorStop(0.3, 'rgba(25,22,18,0.95)');
  grd.addColorStop(0.55, 'rgba(60,55,50,0.5)');
  grd.addColorStop(1, 'rgba(60,55,50,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function flashTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.translate(64, 64);
  const grd = g.createRadialGradient(0, 0, 2, 0, 0, 60);
  grd.addColorStop(0, 'rgba(255,255,230,1)');
  grd.addColorStop(0.25, 'rgba(255,200,90,0.9)');
  grd.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grd;
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3);
    g.beginPath();
    g.moveTo(-8, 0);
    g.lineTo(0, -62);
    g.lineTo(8, 0);
    g.fill();
  }
  g.beginPath();
  g.arc(0, 0, 26, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function puffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  for (let i = 0; i < 6; i++) {
    const x = 22 + Math.random() * 20;
    const y = 22 + Math.random() * 20;
    const grd = g.createRadialGradient(x, y, 2, x, y, 26);
    grd.addColorStop(0, 'rgba(255,255,255,0.5)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
