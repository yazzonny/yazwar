import * as THREE from 'three';
import type { MapProp } from '@yazwar/shared';
import { box, cyl, group, mat } from './kit';
import { hangingCard, leafCard, leafMaterial } from './foliage';

/**
 * Decorative low-poly props for maps. Collision for props is authored separately in the map data.
 * Every builder works in local space (origin at the prop's base) and faces -Z by default.
 */

type Builder = (g: THREE.Group, p: MapProp) => void;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

const glassCache = new Map<string, THREE.Material>();
function glass(color: number, opacity: number): THREE.Material {
  const k = `${color}|${opacity}`;
  let m = glassCache.get(k);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({
      color,
      transparent: true,
      opacity: Math.min(0.4, opacity),
      roughness: 0.05,
      metalness: 0,
      envMapIntensity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    glassCache.set(k, m);
  }
  return m;
}
function emissive(color: number, intensity = 1): THREE.Material {
  return mat(color, { emissive: new THREE.Color(color).multiplyScalar(intensity).getHex() });
}
function basicTex(tex: THREE.Texture, transparent = false, fog = true): THREE.Material {
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent,
    fog,
    side: THREE.DoubleSide,
    depthWrite: !transparent,
  });
}

function rng(seed: number): () => number {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

// ---------------------------------------------------------------- vegetation

const palm: Builder = (g, p) => {
  const r = rng(Math.round(p.pos[0] * 13 + p.pos[2] * 7));
  const bark = mat(0x7a6448, { rough: 0.95 });
  const ring = mat(0x5e4b34, { rough: 0.95 });
  const lean = (r() - 0.5) * 0.4;
  let pos = new THREE.Vector3(0, 0, 0);
  for (let i = 0; i < 7; i++) {
    const next = pos.clone().add(new THREE.Vector3(lean * 0.08 * i, 0.68, lean * 0.05));
    const rad = 0.17 - i * 0.012;
    const seg = cyl(g, rad, 0.7, bark, 0, 0, 0, 'y', 12, rad - 0.012);
    seg.position.copy(pos).add(next).multiplyScalar(0.5);
    seg.rotation.z = -lean * 0.3;
    const rg = cyl(g, rad + 0.02, 0.06, ring, 0, 0, 0, 'y', 12);
    rg.position.copy(next);
    pos = next;
  }
  const crown = group(g, pos.x, pos.y, pos.z);
  const frond = leafMaterial('frond');
  const n = 12;
  for (let i = 0; i < n; i++) {
    const yaw = (i / n) * Math.PI * 2 + r() * 0.4;
    const up = i % 3 === 0 ? 0.55 : 0.15;
    leafCard(crown, frond, 1.1, 2.6 + r() * 0.6, 0, 0.05, 0, yaw, up, 1.4 + r() * 0.5, (r() - 0.5) * 0.6);
  }
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), mat(0x5b4a2a));
    c.position.set(Math.cos(i * 1.7) * 0.15, -0.12, Math.sin(i * 1.7) * 0.15);
    crown.add(c);
  }
};

const fern: Builder = (g, p) => {
  const r = rng(Math.round(p.pos[0] * 31 + p.pos[2] * 17));
  const m = leafMaterial('fern');
  const n = 14;
  for (let i = 0; i < n; i++) {
    const yaw = (i / n) * Math.PI * 2 + r() * 0.5;
    leafCard(
      g,
      m,
      0.5,
      0.9 + r() * 0.4,
      0,
      0.05,
      0,
      yaw,
      0.75 + r() * 0.35,
      1.6 + r() * 0.6,
      (r() - 0.5) * 0.4,
    );
  }
  leafCard(g, leafMaterial('grass'), 0.6, 0.5, 0, 0, 0, r() * 3, 1.5, 0);
};

const bush: Builder = (g, p) => {
  const r = rng(Math.round(p.pos[0] * 3 + p.pos[2] * 11));
  // small dark core so leaf cards never show gaps
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), mat(0x1f3816, { rough: 0.9 }));
  core.position.y = 0.35;
  core.scale.set(1.1, 0.75, 1.1);
  g.add(core);
  const broad = leafMaterial('broad');
  const broad2 = leafMaterial('broad', 0xc8e0a0);
  for (let i = 0; i < 34; i++) {
    const yaw = r() * Math.PI * 2;
    const h = 0.1 + r() * 0.55;
    const out = 0.15 + r() * 0.2;
    leafCard(
      g,
      i % 3 ? broad : broad2,
      0.6,
      0.75 + r() * 0.3,
      Math.sin(yaw) * out,
      h,
      Math.cos(yaw) * out,
      yaw + Math.PI,
      0.35 + r() * 0.8,
      0.9,
      r() - 0.5,
    );
  }
};

const bedPlants: Builder = (g, p) => {
  const r = rng(Math.round(p.pos[0] * 5 + p.pos[2] * 19));
  for (let i = 0; i < 7; i++) {
    const sub = group(g, (r() - 0.5) * 1.3, 0, -1.8 + i * 0.6);
    sub.scale.setScalar(0.6 + r() * 0.35);
    if (i % 2) bush(sub, { ...p, pos: [p.pos[0] + i, 0, p.pos[2] - i] });
    else fern(sub, { ...p, pos: [p.pos[0] + i, 0, p.pos[2] + i] });
  }
};

const vineWall: Builder = (g, p) => {
  const r = rng(Math.round(p.pos[0] * 7 + p.pos[2] * 3));
  const ivy = leafMaterial('ivy');
  for (let i = 0; i < 12; i++) {
    const len = 1.2 + r() * 3.2;
    hangingCard(
      g,
      ivy,
      0.6 + r() * 0.3,
      len,
      (i - 5.5) * 0.5 + (r() - 0.5) * 0.3,
      0,
      0.03 + r() * 0.04,
      (r() - 0.5) * 0.3,
    );
  }
};

// ---------------------------------------------------------------- greenhouse structures
/** Half-cylinder glass vault with iron ribs. size = [width(x), height, length(z)] */
function vault(g: THREE.Group, w: number, h: number, l: number, ribEvery: number, withGlass: boolean): void {
  const ribMat = mat(0x3f4636);
  const segs = 14;
  const rx = w / 2;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI - (i / segs) * Math.PI;
    pts.push(new THREE.Vector3(Math.cos(a) * rx, Math.sin(a) * h, 0));
  }
  for (let z = -l / 2; z <= l / 2 + 0.01; z += ribEvery) {
    for (let i = 0; i < segs; i++) {
      const a = pts[i].clone().setZ(z);
      const b = pts[i + 1].clone().setZ(z);
      const m = box(g, 0.25, 0.25, a.distanceTo(b) + 0.05, ribMat);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(Z_AXIS, b.clone().sub(a).normalize());
    }
  }
  // purlins along the length
  for (let i = 1; i < segs; i += 2) box(g, 0.12, 0.12, l, ribMat, pts[i].x, pts[i].y, 0);
  if (withGlass) {
    const geo = new THREE.CylinderGeometry(rx, rx, l, 28, 1, true, -Math.PI / 2, Math.PI);
    // Cylinder axis is Y and the half-shell faces +Z; rotate so the axis runs along Z and the shell faces up.
    const shell = new THREE.Mesh(geo, glass(0xd4f0e6, 0.14));
    shell.rotation.x = -Math.PI / 2;
    shell.scale.set(1, 1, h / rx);
    g.add(shell);
  }
}

const glassDome: Builder = (g, p) => {
  const [w, h, l] = p.size ?? [80, 22, 80];
  const top = group(g, 0, 9, 0);
  vault(top, w, h - 9, l, 8, true);
  // hanging vines from the ribs
  const r = rng(42);
  for (let i = 0; i < 40; i++) {
    const x = (r() - 0.5) * w * 0.8;
    const z = Math.round(((r() - 0.5) * l) / 8) * 8;
    const yTop = 9 + Math.sqrt(Math.max(0, 1 - (x / (w / 2)) ** 2)) * (h - 9);
    const len = 2 + r() * 5;
    hangingCard(g, leafMaterial('ivy'), 0.5, len, x, yTop, z, r() * Math.PI);
  }
};

const ghRoof: Builder = (g, p) => {
  const [w, h, l] = p.size ?? [20, 5, 30];
  vault(g, w, h, l, 4, true);
};

const fallenFrame: Builder = (g) => {
  const f = group(g, 0, 1.3, 0);
  f.rotation.set(0.32, 0, 0.12);
  const iron = mat(0x3f4636);
  box(f, 13, 0.25, 0.25, iron, 0, 0, -3);
  box(f, 13, 0.25, 0.25, iron, 0, 0, 3);
  for (let x = -6.5; x <= 6.5; x += 1.6) box(f, 0.18, 0.18, 6, iron, x, 0, 0);
  for (let i = 0; i < 6; i++) {
    if (i === 2 || i === 4) continue; // broken panes
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 5.8), glass(0xd4f0e6, 0.25));
    pane.rotation.x = -Math.PI / 2;
    pane.position.set(-5.7 + i * 1.6 * 1.35, 0.05, 0);
    f.add(pane);
  }
  fern(group(g, -3, 0, 2), { kind: 'fern', pos: [1, 0, 2], rot: 0, scale: 1 });
};

const ironGate: Builder = (g) => {
  const iron = mat(0x2d2a26);
  const leaf = group(g, -3, 0, 0);
  leaf.rotation.y = 0.9;
  for (let i = 0; i < 12; i++) box(leaf, 0.06, 2.6, 0.06, iron, 0.12 + i * 0.25, 1.3, 0);
  box(leaf, 3, 0.1, 0.08, iron, 1.5, 0.3, 0);
  box(leaf, 3, 0.1, 0.08, iron, 1.5, 2.4, 0);
};

const buggy: Builder = (g) => {
  const body = mat(0x5f5c3c);
  box(g, 1.8, 0.4, 3, body, 0, 0.6, 0);
  box(g, 1.6, 0.35, 0.9, body, 0, 0.95, -1.0);
  box(g, 0.6, 0.5, 0.5, mat(0x2b2b2b), -0.4, 1.05, 0.3);
  box(g, 0.6, 0.5, 0.5, mat(0x2b2b2b), 0.4, 1.05, 0.3);
  const cage = mat(0x2a2a28);
  for (const x of [-0.85, 0.85]) {
    box(g, 0.07, 1.2, 0.07, cage, x, 1.4, -0.3);
    box(g, 0.07, 1.2, 0.07, cage, x, 1.4, 0.9);
  }
  box(g, 1.75, 0.07, 1.3, cage, 0, 2.0, 0.3);
  const tire = mat(0x1d1d1d);
  for (const [x, z] of [
    [-0.95, -1.1],
    [0.95, -1.1],
    [-0.95, 1.1],
    [0.95, 1.1],
  ])
    cyl(g, 0.42, 0.32, tire, x, 0.42, z, 'x', 10);
  box(g, 1.4, 0.15, 0.3, mat(0x7a5a2a), 0, 0.9, -1.55);
};

const labProps: Builder = (g) => {
  box(g, 0.6, 0.4, 0.05, mat(0x1a1d22), -0.6, 0.25, -0.2);
  box(g, 0.55, 0.32, 0.01, emissive(0x3a6a80, 0.6), -0.6, 0.25, -0.17);
  box(g, 0.5, 0.03, 0.18, mat(0x2a2a2a), -0.6, 0.02, 0.15);
  for (let i = 0; i < 4; i++) cyl(g, 0.04, 0.16, glass(0x9fe0c0, 0.5), 0.3 + i * 0.12, 0.08, 0, 'y', 6);
};

const lamp: Builder = (g) => {
  cyl(g, 0.07, 3.2, mat(0x2d2a26), 0, 1.6, 0, 'y', 6);
  box(g, 0.35, 0.45, 0.35, emissive(0xffd48a, 0.8), 0, 3.3, 0);
  box(g, 0.45, 0.08, 0.45, mat(0x2d2a26), 0, 3.56, 0);
};

const tanks: Builder = (g) => {
  for (const [x, z] of [
    [-0.4, -0.4],
    [0.4, -0.4],
    [-0.4, 0.4],
    [0.4, 0.4],
  ])
    cyl(g, 0.36, 1.1, mat(0x3e7f96, { shiny: true }), x, 0.55, z, 'y', 10);
};

const fountain: Builder = (g) => {
  const stone = mat(0xb0a998);
  cyl(g, 2.5, 0.6, stone, 0, 0.3, 0, 'y', 16);
  const water = new THREE.Mesh(new THREE.CircleGeometry(2.25, 16), glass(0x5aa6b8, 0.75));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.55;
  g.add(water);
  cyl(g, 0.4, 1.6, stone, 0, 1.4, 0, 'y', 8);
  cyl(g, 1.1, 0.3, stone, 0, 2.2, 0, 'y', 12, 0.7);
  cyl(g, 0.15, 0.6, stone, 0, 2.6, 0, 'y', 6);
  cyl(g, 0.5, 0.2, stone, 0, 2.95, 0, 'y', 10, 0.35);
  fern(group(g, 1.8, 0.6, 0), { kind: 'fern', pos: [4, 0, 1], rot: 0, scale: 1 });
};

const arch: Builder = (g) => {
  const t = new THREE.Mesh(new THREE.TorusGeometry(3, 0.35, 5, 14, Math.PI), mat(0xcfc7b2));
  t.position.y = 3.6;
  g.add(t);
};

// ---------------------------------------------------------------- space station
let earthTex: THREE.CanvasTexture | null = null;
function earthTexture(): THREE.CanvasTexture {
  if (earthTex) return earthTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g2 = c.getContext('2d') as CanvasRenderingContext2D;
  const grad = g2.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#1d4f8f');
  grad.addColorStop(0.5, '#2a6fb5');
  grad.addColorStop(1, '#1a4683');
  g2.fillStyle = grad;
  g2.fillRect(0, 0, 512, 256);
  const r = rng(7);
  for (let i = 0; i < 26; i++) {
    g2.fillStyle = i % 3 ? '#5c8a45' : '#a08a5a';
    g2.beginPath();
    const x = r() * 512;
    const y = 40 + r() * 176;
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      const rad = 10 + r() * 34;
      g2.lineTo(x + Math.cos(a) * rad * 1.4, y + Math.sin(a) * rad);
    }
    g2.fill();
  }
  g2.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 70; i++) {
    g2.beginPath();
    g2.ellipse(r() * 512, r() * 256, 14 + r() * 40, 3 + r() * 7, r() * 0.6, 0, Math.PI * 2);
    g2.fill();
  }
  earthTex = new THREE.CanvasTexture(c);
  earthTex.colorSpace = THREE.SRGBColorSpace;
  return earthTex;
}

const earth: Builder = (g) => {
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(170, 48, 32),
    new THREE.MeshLambertMaterial({ map: earthTexture(), fog: false, emissive: 0x0b1a33 }),
  );
  planet.position.set(40, -95, -330);
  planet.rotation.set(0.3, 1.2, 0.2);
  g.add(planet);
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(178, 48, 32),
    new THREE.MeshBasicMaterial({
      color: 0x6fb6ff,
      transparent: true,
      opacity: 0.18,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  atmo.position.copy(planet.position);
  g.add(atmo);
};

let solarTex: THREE.CanvasTexture | null = null;
const solarArray: Builder = (g) => {
  if (!solarTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g2 = c.getContext('2d') as CanvasRenderingContext2D;
    g2.fillStyle = '#1b2f5a';
    g2.fillRect(0, 0, 64, 64);
    g2.strokeStyle = '#8aa6d8';
    for (let i = 0; i <= 64; i += 8) {
      g2.beginPath();
      g2.moveTo(i, 0);
      g2.lineTo(i, 64);
      g2.moveTo(0, i);
      g2.lineTo(64, i);
      g2.stroke();
    }
    solarTex = new THREE.CanvasTexture(c);
    solarTex.colorSpace = THREE.SRGBColorSpace;
    solarTex.wrapS = solarTex.wrapT = THREE.RepeatWrapping;
    solarTex.repeat.set(6, 2);
  }
  const truss = new THREE.MeshLambertMaterial({ color: 0x9aa0a8, fog: false });
  box(g, 60, 1, 1, truss, 0, 0, 0);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(12, 8),
        new THREE.MeshLambertMaterial({ map: solarTex, side: THREE.DoubleSide, fog: false }),
      );
      panel.position.set(-21 + i * 14, 0, side * 5);
      panel.rotation.x = -Math.PI / 2 + 0.3;
      g.add(panel);
    }
  }
};

const shuttle: Builder = (g) => {
  const white = mat(0xb8bcc3);
  const dark = mat(0x2a2f38);
  const trimO = mat(0xd9822b);
  const seam = mat(0x6d727a);
  box(g, 3.2, 2.0, 8, white, 0, 1.3, 0.5);
  // hull panel seams so the big white body reads as plated metal, not a flat block
  for (const z of [-2.2, -0.4, 1.4, 3.2]) box(g, 3.24, 2.04, 0.04, seam, 0, 1.3, z);
  box(g, 3.24, 0.04, 8.02, seam, 0, 1.75, 0.5);
  const nose = cyl(g, 1.6, 2.6, white, 0, 1.3, -4.8, 'z', 4, 0.25);
  nose.rotation.z = Math.PI / 4;
  box(g, 2.4, 0.6, 1.6, mat(0x1b2330, { shiny: true }), 0, 2.2, -3.2, -0.35);
  box(g, 3.24, 0.18, 8, trimO, 0, 0.9, 0.5);
  // wings
  for (const s of [-1, 1]) {
    const wing = box(g, 4.2, 0.22, 4.2, white, s * 3.2, 0.95, 1.4, 0, s * 0.5);
    wing.scale.set(1, 1, 0.8);
    box(g, 0.2, 0.25, 3.2, dark, s * 5.1, 0.95, 2.0);
  }
  box(g, 0.25, 2.2, 2.4, white, 0, 3.2, 3.2, -0.35);
  for (const x of [-0.8, 0.8]) {
    cyl(g, 0.55, 0.8, dark, x, 1.3, 4.8, 'z', 10);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 10), emissive(0x6fd2ff, 1.2));
    glow.position.set(x, 1.3, 5.21);
    g.add(glow);
  }
  for (const [x, z] of [
    [0, -3],
    [-1.2, 2.5],
    [1.2, 2.5],
  ])
    cyl(g, 0.12, 0.6, dark, x, 0.3, z, 'y', 6);
};

const robotArm: Builder = (g) => {
  const yellow = mat(0xe0a020);
  const dark = mat(0x2a2d33);
  cyl(g, 0.6, 0.5, dark, 0, 0.25, 0, 'y', 10);
  cyl(g, 0.45, 0.5, yellow, 0, 0.75, 0, 'y', 10);
  const s1 = group(g, 0, 1, 0);
  s1.rotation.x = -0.5;
  box(s1, 0.45, 2.6, 0.45, yellow, 0, 1.3, 0);
  const s2 = group(s1, 0, 2.6, 0);
  s2.rotation.x = 1.7;
  cyl(s2, 0.3, 0.5, dark, 0, 0, 0, 'x', 8);
  box(s2, 0.38, 2.2, 0.38, yellow, 0, 1.1, 0);
  const head = group(s2, 0, 2.2, 0);
  head.rotation.x = 0.6;
  box(head, 0.5, 0.3, 0.5, dark, 0, 0.15, 0);
  box(head, 0.08, 0.5, 0.15, dark, -0.15, 0.5, 0);
  box(head, 0.08, 0.5, 0.15, dark, 0.15, 0.5, 0);
};

const gantry: Builder = (g, p) => {
  const [l, h, d] = p.size ?? [20, 0.8, 1];
  box(g, l, h, d, mat(0x5d646d), 0, 0, 0);
  for (let x = -l / 2 + 1; x < l / 2; x += 2) box(g, 0.8, h + 0.02, d + 0.02, mat(0xe0b020), x, 0, 0);
  box(g, 1.2, 0.6, 1.4, mat(0x2a2d33), l * 0.15, -0.6, 0);
  cyl(g, 0.03, 3, mat(0x222222), l * 0.15, -2.4, 0, 'y', 4);
};

const screens: Builder = (g) => {
  for (const x of [-0.5, 0.5]) {
    box(g, 0.85, 0.55, 0.06, mat(0x1b1f26), x, 0.35, 0, -0.2);
    box(g, 0.76, 0.46, 0.01, emissive(0x3fc8e8, 0.9), x, 0.35, -0.035, -0.2);
  }
};

const cryoPod: Builder = (g) => {
  cyl(g, 0.8, 0.25, mat(0x5d646d), 0, 0.12, 0, 'y', 12);
  cyl(g, 0.7, 2.0, mat(0xdfe3e8), 0, 1.2, 0.08, 'y', 12);
  const win = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 1.5, 12, 1, true, -Math.PI / 2 - 0.9, 1.8),
    glass(0x8fe8ff, 0.45),
  );
  win.position.set(0, 1.2, 0.05);
  win.rotation.y = Math.PI;
  g.add(win);
  cyl(g, 0.5, 1.4, emissive(0x3f9fd8, 0.6), 0, 1.2, 0.1, 'y', 10);
  cyl(g, 0.72, 0.2, mat(0xd9822b), 0, 2.25, 0.08, 'y', 12);
};

const forklift: Builder = (g) => {
  const yellow = mat(0xe0b020);
  const dark = mat(0x26282c);
  box(g, 1.3, 0.9, 1.9, yellow, 0, 0.75, 0.2);
  box(g, 1.25, 0.5, 0.6, dark, 0, 1.1, 0.9);
  for (const x of [-0.6, 0.6]) {
    box(g, 0.06, 1.2, 0.06, dark, x, 1.8, -0.3);
    box(g, 0.06, 1.2, 0.06, dark, x, 1.8, 0.8);
  }
  box(g, 1.3, 0.06, 1.2, dark, 0, 2.4, 0.25);
  box(g, 0.12, 2.6, 0.12, dark, -0.4, 1.3, -0.85);
  box(g, 0.12, 2.6, 0.12, dark, 0.4, 1.3, -0.85);
  box(g, 0.12, 0.06, 1.1, mat(0x4a4d52), -0.3, 0.25, -1.4);
  box(g, 0.12, 0.06, 1.1, mat(0x4a4d52), 0.3, 0.25, -1.4);
  for (const [x, z] of [
    [-0.62, -0.4],
    [0.62, -0.4],
    [-0.62, 0.8],
    [0.62, 0.8],
  ])
    cyl(g, 0.3, 0.25, dark, x, 0.3, z, 'x', 10);
};

const fuelTank: Builder = (g) => {
  cyl(g, 0.7, 2, mat(0xe6e8ec), 0, 1, 0, 'y', 12);
  cyl(g, 0.72, 0.3, mat(0xd9822b), 0, 1.2, 0, 'y', 12);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.7, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    mat(0xe6e8ec),
  );
  dome.position.y = 2;
  g.add(dome);
};

const airlock: Builder = (g) => {
  box(g, 8, 6, 0.3, mat(0x3a414c), 0, 3, 0);
  box(g, 6, 4.6, 0.4, mat(0x8a929c), 0, 2.3, 0);
  box(g, 6, 0.4, 0.45, mat(0xe0b020), 0, 4.8, 0);
  box(g, 2.4, 1.2, 0.46, mat(0x1b2330, { shiny: true }), 0, 3.2, 0);
  box(g, 0.06, 4.6, 0.46, mat(0x2a2d33), 0, 2.3, 0);
};

// ---------------------------------------------------------------- subway
const tunnelArch: Builder = (g) => {
  const black = new THREE.Mesh(
    new THREE.PlaneGeometry(7.6, 5.6),
    new THREE.MeshBasicMaterial({ color: 0x020203 }),
  );
  black.position.set(0, 2.8, -0.45);
  black.rotation.y = Math.PI;
  g.add(black);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.9, 0.35, 5, 16, Math.PI), mat(0x55585c));
  ring.position.set(0, 2.6, -0.5);
  g.add(ring);
};

const GRAFFITI_WORDS = ['YAZ', 'NAFAQ', 'SAQR', 'ZOOM', 'RAAD', 'BOOM', 'ECHO', 'NEON', 'WAR'];
const GRAFFITI_COLORS = [
  ['#ff3fd2', '#3fe6ff'],
  ['#ffe04a', '#ff5a3f'],
  ['#7dff6a', '#2b9bff'],
  ['#c77dff', '#ffd23f'],
];
const graffitiCache = new Map<number, THREE.CanvasTexture>();
function graffitiTexture(variant: number): THREE.CanvasTexture {
  let t = graffitiCache.get(variant);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g2 = c.getContext('2d') as CanvasRenderingContext2D;
  const [a, b] = GRAFFITI_COLORS[variant % GRAFFITI_COLORS.length];
  const word = GRAFFITI_WORDS[variant % GRAFFITI_WORDS.length];
  const r = rng(variant + 3);
  g2.translate(256, 140);
  g2.rotate((r() - 0.5) * 0.25);
  g2.font = 'bold italic 120px Impact, "Arial Black", sans-serif';
  g2.textAlign = 'center';
  g2.textBaseline = 'middle';
  g2.lineJoin = 'round';
  g2.lineWidth = 22;
  g2.strokeStyle = '#111';
  g2.strokeText(word, 0, 0);
  g2.lineWidth = 10;
  g2.strokeStyle = b;
  g2.strokeText(word, 0, 0);
  const grad = g2.createLinearGradient(0, -60, 0, 60);
  grad.addColorStop(0, a);
  grad.addColorStop(1, b);
  g2.fillStyle = grad;
  g2.fillText(word, 0, 0);
  // drips
  g2.fillStyle = a;
  for (let i = 0; i < 8; i++) g2.fillRect(-200 + r() * 400, 40, 4, 20 + r() * 50);
  // stars / sparkles
  g2.fillStyle = '#fff';
  for (let i = 0; i < 5; i++) g2.fillRect(-230 + r() * 460, -110 + r() * 40, 6, 6);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  graffitiCache.set(variant, t);
  return t;
}

const graffiti: Builder = (g, p) => {
  // Plane faces +Z (into the room for the rotations used in map data).
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), basicTex(graffitiTexture(p.variant ?? 0), true)));
};

const neonPillar: Builder = (g, p) => {
  const v = p.variant ?? 0;
  const tex = graffitiTexture(v + 4);
  for (let i = 0; i < 4; i++) {
    const side = group(g);
    side.rotation.y = (i * Math.PI) / 2;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.65), basicTex(tex, true));
    m.position.set(0, 1.8 + (i % 2) * 0.6, 0.66);
    side.add(m);
  }
  const colors = [0xff3fd2, 0x3fe6ff, 0xc77dff, 0x7dff6a];
  const neon = emissive(colors[v % colors.length], 1.4);
  for (const [x, z] of [
    [-0.66, -0.66],
    [0.66, 0.66],
  ])
    box(g, 0.07, 3.2, 0.07, neon, x, 3.6, z);
};

/** Brushed stainless panels with seams, rivets and road grime along the bottom (one 3 m repeat). */
let trainSkinTex: THREE.CanvasTexture | null = null;
function trainSkin(): THREE.CanvasTexture {
  if (trainSkinTex) return trainSkinTex;
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#c9ced3';
  g.fillRect(0, 0, W, H);
  // brushed streaks
  let seed = 5;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {
    const y = r() * H;
    g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '60,66,72'},${0.04 + r() * 0.06})`;
    g.fillRect(r() * W, y, 40 + r() * 200, 1);
  }
  // corrugated ribs on the lower half
  for (let y = H * 0.62; y < H * 0.95; y += 9) {
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(0, y, W, 2);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, y + 3, W, 2);
  }
  // panel seams + rivets
  g.fillStyle = 'rgba(30,34,38,0.55)';
  g.fillRect(0, 0, 2, H);
  g.fillRect(W / 2, 0, 2, H);
  g.fillStyle = 'rgba(40,44,48,0.5)';
  for (let y = 10; y < H; y += 22) {
    g.fillRect(6, y, 3, 3);
    g.fillRect(W / 2 + 6, y, 3, 3);
  }
  // grime: darker toward the bottom, with streaks running down
  const grd = g.createLinearGradient(0, H * 0.55, 0, H);
  grd.addColorStop(0, 'rgba(60,50,40,0)');
  grd.addColorStop(1, 'rgba(60,50,40,0.55)');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(70,60,50,${0.05 + r() * 0.08})`;
    g.fillRect(r() * W, H * (0.3 + r() * 0.3), 2 + r() * 3, H);
  }
  trainSkinTex = new THREE.CanvasTexture(c);
  trainSkinTex.colorSpace = THREE.SRGBColorSpace;
  trainSkinTex.wrapS = trainSkinTex.wrapT = THREE.RepeatWrapping;
  trainSkinTex.anisotropy = 8;
  return trainSkinTex;
}

const train: Builder = (g, p) => {
  const [l, h, w] = p.size ?? [28, 3.7, 3.2];
  const v = p.variant ?? 0;
  const carL = l / 2 - 0.4;
  const skin = trainSkin().clone();
  skin.repeat.set(carL / 3, 1);
  skin.needsUpdate = true;
  const body = new THREE.MeshStandardMaterial({
    map: skin,
    color: v ? 0xa8aeb4 : 0xffffff,
    metalness: 0.65,
    roughness: 0.38,
  });
  const glassDark = new THREE.MeshStandardMaterial({
    color: 0x0d1418,
    metalness: 0.2,
    roughness: 0.06,
    envMapIntensity: 1.4,
  });
  const rubber = mat(0x1a1c1f, { rough: 0.9 });
  const frame = mat(0x8a9198, { shiny: true });
  for (const sx of [-1, 1]) {
    const car = group(g, (sx * l) / 4, 0.45, 0);
    box(car, carL, h - 0.6, w, body, 0, (h - 0.6) / 2 + 0.25, 0);
    // rounded roof
    const roof = cyl(car, w / 2, carL - 0.1, body, 0, h - 0.35, 0, 'x', 24);
    roof.scale.set(0.3, 1, 1); // flatten the arc (local x is vertical after the 'x' axis rotation)
    for (let i = 0; i < 3; i++)
      box(car, 1.6, 0.4, 1.3, mat(0x5d636a, { rough: 0.6 }), -carL / 3 + (i * carL) / 3, h + 0.05, 0);
    // windows, doors and stripes on both sides
    for (const s of [-1, 1]) {
      const zf = (s * w) / 2;
      for (let k = -2; k <= 2; k++) {
        if (k === -1 || k === 1) continue; // door positions
        const wx = (k * carL) / 6;
        box(car, carL / 6 - 0.3, 0.85, 0.03, glassDark, wx, 2.05, zf + s * 0.01);
        box(car, carL / 6 - 0.2, 0.06, 0.05, rubber, wx, 2.5, zf + s * 0.012);
        box(car, carL / 6 - 0.2, 0.06, 0.05, rubber, wx, 1.6, zf + s * 0.012);
      }
      for (const d of [-1, 1]) {
        const dx = (d * carL) / 6;
        box(car, 1.4, 2.4, 0.04, frame, dx, 1.45, zf + s * 0.012); // door leaves
        box(car, 0.04, 2.4, 0.05, rubber, dx, 1.45, zf + s * 0.02); // centre seal
        box(car, 0.5, 0.8, 0.02, glassDark, dx - 0.35, 2.0, zf + s * 0.035);
        box(car, 0.5, 0.8, 0.02, glassDark, dx + 0.35, 2.0, zf + s * 0.035);
      }
      box(car, carL, 0.1, 0.05, mat(0x2f5fa8, { rough: 0.4 }), 0, 1.05, zf + s * 0.02);
      box(car, carL, 0.04, 0.05, mat(0xd8312a, { rough: 0.4 }), 0, 0.92, zf + s * 0.02);
      if (v === 1 && s === 1) {
        const tag = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.6), basicTex(graffitiTexture(sx + 7), true));
        tag.position.set(-2, 1.0, w / 2 + 0.05);
        car.add(tag);
      }
    }
    // bogies with wheels
    for (const bx of [-carL / 3, carL / 3]) {
      box(car, 2.4, 0.45, w - 0.7, mat(0x1d1f22, { rough: 0.7 }), bx, -0.05, 0);
      for (const wx of [-0.75, 0.75])
        for (const wz of [-1, 1])
          cyl(car, 0.38, 0.12, mat(0x2a2c2f, { shiny: true }), bx + wx, -0.15, wz * (w / 2 - 0.45), 'z', 18);
    }
    // cab end: windscreen, headlights, coupler
    const fx = (sx * carL) / 2 + sx * 0.02;
    box(car, 0.05, 1.1, w - 0.6, glassDark, fx, 2.0, 0);
    box(car, 0.08, 0.1, w - 0.5, rubber, fx, 2.6, 0);
    for (const s of [-1, 1]) box(car, 0.06, 0.18, 0.35, emissive(0xfff3c4, 1.4), fx, 0.9, s * (w / 2 - 0.4));
    box(car, 0.5, 0.25, 0.35, mat(0x2a2c2f, { shiny: true }), fx + sx * 0.25, 0.3, 0);
  }
};

const lockers: Builder = (g) => {
  for (let i = 0; i < 4; i++) {
    box(g, 0.72, 2, 0.7, mat(0x5f6f78), -1.1 + i * 0.74, 1, 0);
    box(g, 0.05, 0.25, 0.02, mat(0x222222), -0.85 + i * 0.74, 1.2, -0.36);
  }
};

const turnstile: Builder = (g) => {
  cyl(g, 0.12, 0.9, mat(0x8a9098, { shiny: true }), 0, 0.45, 0, 'y', 8);
  for (let i = 0; i < 3; i++) {
    const a = group(g, 0, 0.9, 0);
    a.rotation.y = (i * Math.PI * 2) / 3;
    box(a, 0.05, 0.05, 0.6, mat(0xa8adb3), 0, 0, -0.3, -0.5);
  }
};

const ticketMachine: Builder = (g) => {
  box(g, 0.5, 0.35, 0.02, emissive(0x3fe6ff, 0.9), -0.3, 1.25, -0.42);
  box(g, 0.2, 0.06, 0.02, emissive(0xffe04a, 0.8), 0.4, 1.0, -0.42);
  box(g, 0.4, 0.06, 0.04, mat(0x111111), 0.1, 0.55, -0.42);
};

const escalator: Builder = (g, p) => {
  const [w, h, l] = p.size ?? [4, 4.5, 11];
  const slope = Math.atan2(h, l);
  const len = Math.hypot(h, l);
  for (const s of [-1, 1]) {
    const side = group(g, (s * w) / 2, h / 2 + 0.5, 0);
    side.rotation.x = slope; // rises toward -Z
    box(side, 0.12, 1.0, len, mat(0x8a9098, { shiny: true }), 0, 0, 0);
    box(side, 0.14, 0.08, len, mat(0x111111), 0, 0.55, 0);
  }
  box(g, 0.6, 0.12, len, mat(0x2b2d31), 0, h / 2 + 0.05, 0).rotation.x = slope;
};

const bench: Builder = (g) => {
  box(g, 2.4, 0.08, 0.5, mat(0x7a5a3a), 0, 0.45, 0);
  box(g, 2.4, 0.4, 0.06, mat(0x7a5a3a), 0, 0.75, 0.24);
  for (const x of [-1, 1]) box(g, 0.08, 0.45, 0.45, mat(0x2b2d31), x, 0.22, 0);
};

const cart: Builder = (g) => {
  box(g, 1.4, 0.08, 0.9, mat(0x8a5a2a), 0, 0.5, 0);
  box(g, 1.4, 0.5, 0.05, mat(0x6a6d72), 0, 0.75, 0.43);
  box(g, 1.4, 0.5, 0.05, mat(0x6a6d72), 0, 0.75, -0.43);
  cyl(g, 0.15, 0.06, mat(0x1d1d1d), -0.5, 0.15, 0.4, 'z', 8);
  cyl(g, 0.15, 0.06, mat(0x1d1d1d), 0.5, 0.15, -0.4, 'z', 8);
  box(g, 0.5, 0.4, 0.4, mat(0x56633a), 0.2, 0.74, 0);
};

const BUILDERS: Record<string, Builder> = {
  palm,
  fern,
  bush,
  bed_plants: bedPlants,
  vine_wall: vineWall,
  glass_dome: glassDome,
  gh_roof: ghRoof,
  fallen_frame: fallenFrame,
  iron_gate: ironGate,
  buggy,
  lab_props: labProps,
  lamp,
  tanks,
  fountain,
  arch,
  earth,
  solar_array: solarArray,
  shuttle,
  robot_arm: robotArm,
  gantry,
  screens,
  cryo_pod: cryoPod,
  forklift,
  fuel_tank: fuelTank,
  airlock,
  tunnel_arch: tunnelArch,
  graffiti,
  neon_pillar: neonPillar,
  train,
  lockers,
  turnstile,
  ticket_machine: ticketMachine,
  escalator,
  bench,
  cart,
};

export function buildProp(p: MapProp): THREE.Object3D | null {
  const b = BUILDERS[p.kind];
  if (!b) {
    console.warn(`Unknown prop kind: ${p.kind}`);
    return null;
  }
  const g = new THREE.Group();
  b(g, p);
  g.position.set(p.pos[0], p.pos[1], p.pos[2]);
  g.rotation.y = p.rot;
  g.scale.setScalar(p.scale);
  return g;
}
