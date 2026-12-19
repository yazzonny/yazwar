import * as THREE from 'three';

/**
 * Procedural foliage: leaf images painted on canvas (with transparency) and leaf "cards" — bent planes
 * that carry them. Cards with the same material are merged by the map renderer, so dense plants stay cheap.
 */

type LeafKind = 'frond' | 'fern' | 'broad' | 'ivy' | 'grass';

const texCache = new Map<LeafKind, THREE.Texture>();
const matCache = new Map<string, THREE.Material>();

function rnd(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function leafColor(r: () => number, light = 0): string {
  const h = 95 + r() * 30;
  const s = 45 + r() * 20;
  const l = 24 + r() * 14 + light;
  return `hsl(${h},${s}%,${l}%)`;
}

/** Painted leaf texture; the stem runs from the bottom centre to the top. */
function leafTexture(kind: LeafKind): THREE.Texture {
  const hit = texCache.get(kind);
  if (hit) return hit;
  const W = 256;
  const H = kind === 'broad' ? 256 : 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const r = rnd(kind.length * 977);
  g.lineCap = 'round';
  if (kind === 'frond' || kind === 'fern') {
    // central rib with many leaflets
    const n = kind === 'frond' ? 26 : 22;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const y = H - 10 - t * (H - 30);
      const len = (kind === 'frond' ? 118 : 100) * Math.sin(Math.PI * (0.15 + t * 0.85)) * (0.85 + r() * 0.2);
      for (const side of [-1, 1]) {
        g.fillStyle = leafColor(r, t * 6);
        g.beginPath();
        const x0 = W / 2;
        const tipX = x0 + side * len;
        const tipY = y - len * (kind === 'frond' ? 0.55 : 0.35);
        const wdt = kind === 'frond' ? 7 : 9;
        g.moveTo(x0, y);
        g.quadraticCurveTo((x0 + tipX) / 2, y - wdt * 2 - len * 0.1, tipX, tipY);
        g.quadraticCurveTo((x0 + tipX) / 2, y + wdt - len * 0.05, x0, y + 6);
        g.fill();
        g.strokeStyle = 'rgba(20,40,10,0.35)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x0, y + 2);
        g.lineTo(tipX, tipY);
        g.stroke();
      }
    }
    g.strokeStyle = '#5c6a2e';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(W / 2, H);
    g.lineTo(W / 2, 14);
    g.stroke();
  } else if (kind === 'broad') {
    // big heart-shaped leaf with veins (monstera/philodendron feel)
    const grd = g.createLinearGradient(0, H, 0, 0);
    grd.addColorStop(0, '#2f5a22');
    grd.addColorStop(1, '#4f8a35');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(W / 2, H - 6);
    g.bezierCurveTo(W * 0.05, H * 0.75, W * 0.02, H * 0.2, W / 2, 10);
    g.bezierCurveTo(W * 0.98, H * 0.2, W * 0.95, H * 0.75, W / 2, H - 6);
    g.fill();
    g.strokeStyle = 'rgba(190,220,140,0.55)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(W / 2, H - 6);
    g.lineTo(W / 2, 16);
    g.stroke();
    g.lineWidth = 1.5;
    for (let i = 1; i < 7; i++) {
      const y = H - 10 - i * (H / 7.5);
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(W / 2, y);
        g.quadraticCurveTo(W / 2 + side * 50, y - 14, W / 2 + side * (95 - i * 6), y - 34);
        g.stroke();
      }
    }
    // a few splits like a monstera
    g.globalCompositeOperation = 'destination-out';
    g.lineWidth = 6;
    for (let i = 2; i < 6; i++) {
      const y = H - 10 - i * (H / 7.5);
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(W / 2 + side * (100 - i * 6), y - 40);
        g.lineTo(W / 2 + side * 60, y - 22);
        g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over';
  } else if (kind === 'ivy') {
    // hanging vine: wavy stem with small leaves down its length
    g.strokeStyle = '#4a5a26';
    g.lineWidth = 4;
    g.beginPath();
    for (let y = 0; y <= H; y += 8) {
      const x = W / 2 + Math.sin(y * 0.03) * 18;
      if (y === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    for (let i = 0; i < 34; i++) {
      const y = 6 + r() * (H - 12);
      const x = W / 2 + Math.sin(y * 0.03) * 18 + (r() - 0.5) * 70;
      const s = 14 + r() * 16;
      g.fillStyle = leafColor(r, 4);
      g.beginPath();
      g.ellipse(x, y, s, s * 0.7, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    // grass tuft
    for (let i = 0; i < 40; i++) {
      const x = W * (0.15 + r() * 0.7);
      const h = H * (0.4 + r() * 0.55);
      g.strokeStyle = leafColor(r, 6);
      g.lineWidth = 3 + r() * 3;
      g.beginPath();
      g.moveTo(x, H);
      g.quadraticCurveTo(x + (r() - 0.5) * 40, H - h * 0.6, x + (r() - 0.5) * 80, H - h);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(kind, t);
  return t;
}

export function leafMaterial(kind: LeafKind, tint = 0xffffff): THREE.Material {
  const key = `${kind}|${tint}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      map: leafTexture(kind),
      color: tint,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.7,
      metalness: 0,
    });
    matCache.set(key, m);
  }
  return m;
}

const cardCache = new Map<string, THREE.BufferGeometry>();
/**
 * A leaf card: plane of width w and length l, base at the origin, growing along -Z, drooping by `bend`
 * (radians over its length). Several segments so the bend is smooth.
 */
function cardGeo(w: number, l: number, bend: number): THREE.BufferGeometry {
  const key = `${w}|${l}|${bend}`;
  let g = cardCache.get(key);
  if (g) return g;
  const segs = 5;
  g = new THREE.PlaneGeometry(w, l, 1, segs);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    // plane is in XY with y in [-l/2, l/2]; map to an arc in the YZ plane
    const t = (pos.getY(i) + l / 2) / l;
    // arc of constant curvature: starts heading -Z, curls downward by `bend` radians at the tip
    const z = Math.abs(bend) < 1e-4 ? -t * l : -(Math.sin(bend * t) / bend) * l;
    const y = Math.abs(bend) < 1e-4 ? 0 : -((1 - Math.cos(bend * t)) / bend) * l;
    pos.setXYZ(i, pos.getX(i), y, z);
  }
  g.computeVertexNormals();
  cardCache.set(key, g);
  return g;
}

/** Add one leaf card under `parent`: pointing at `yaw`, raised by `pitch`, drooping by `bend`. */
export function leafCard(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  l: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  bend: number,
  roll = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(cardGeo(w, l, bend), material);
  m.position.set(x, y, z);
  m.rotation.order = 'YXZ';
  m.rotation.set(pitch, yaw, roll);
  parent.add(m);
  return m;
}

/** Vertical hanging card (vines): top at (x, y, z), hangs down `l`. */
export function hangingCard(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  l: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
): THREE.Mesh {
  const g = cardCache.get(`hang|${w}|${l}`) ?? new THREE.PlaneGeometry(w, l).translate(0, -l / 2, 0);
  cardCache.set(`hang|${w}|${l}`, g);
  const m = new THREE.Mesh(g, material);
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  parent.add(m);
  return m;
}
