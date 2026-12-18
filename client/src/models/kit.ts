import * as THREE from 'three';

/** Small helpers for building low-poly models from primitives. Materials and geometries are cached. */

const matCache = new Map<string, THREE.Material>();
const boxCache = new Map<string, THREE.BoxGeometry>();

export function mat(color: number, opts: { emissive?: number; shiny?: boolean } = {}): THREE.Material {
  const key = `${color}|${opts.emissive ?? 0}|${opts.shiny ? 1 : 0}`;
  let m = matCache.get(key);
  if (!m) {
    m = opts.shiny
      ? new THREE.MeshPhongMaterial({ color, flatShading: true, shininess: 60, emissive: opts.emissive ?? 0 })
      : new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: opts.emissive ?? 0 });
    matCache.set(key, m);
  }
  return m;
}

export function texMat(tex: THREE.Texture): THREE.Material {
  return new THREE.MeshLambertMaterial({ map: tex, flatShading: true });
}

function boxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w}|${h}|${d}`;
  let g = boxCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    boxCache.set(key, g);
  }
  return g;
}

/** Add a box to `parent` centred at (x, y, z). */
export function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material | number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(boxGeo(w, h, d), typeof material === 'number' ? mat(material) : material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

/** Cylinder whose axis runs along Z (barrels, scopes) unless `axis` says otherwise. */
export function cyl(
  parent: THREE.Object3D,
  r: number,
  len: number,
  material: THREE.Material | number,
  x = 0,
  y = 0,
  z = 0,
  axis: 'x' | 'y' | 'z' = 'z',
  segments = 8,
  r2 = r,
): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(r2, r, len, segments),
    typeof material === 'number' ? mat(material) : material,
  );
  m.position.set(x, y, z);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  parent.add(m);
  return m;
}

export function group(parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// ---------------- Procedural canvas textures ----------------
function canvasTex(
  size: number,
  draw: (g: CanvasRenderingContext2D, s: number) => void,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d') as CanvasRenderingContext2D, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

let plaid: THREE.CanvasTexture | null = null;
/** Red flannel check for the Saqr shirt. */
export function plaidTexture(): THREE.CanvasTexture {
  plaid ??= canvasTex(64, (g, s) => {
    g.fillStyle = '#8e2a22';
    g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(25,12,12,0.55)';
    g.fillRect(0, 20, s, 14);
    g.fillRect(20, 0, 14, s);
    g.fillStyle = 'rgba(15,8,8,0.5)';
    g.fillRect(0, 50, s, 4);
    g.fillRect(50, 0, 4, s);
    g.fillStyle = 'rgba(210,150,120,0.25)';
    g.fillRect(0, 4, s, 2);
    g.fillRect(4, 0, 2, s);
  });
  return plaid;
}

let shemagh: THREE.CanvasTexture | null = null;
/** Beige/brown woven check for the Saqr scarf. */
export function shemaghTexture(): THREE.CanvasTexture {
  shemagh ??= canvasTex(64, (g, s) => {
    g.fillStyle = '#cbb58c';
    g.fillRect(0, 0, s, s);
    g.fillStyle = '#5e4a30';
    for (let i = 0; i < s; i += 8) {
      for (let j = 0; j < s; j += 8) if ((i + j) % 16 === 0) g.fillRect(i + 2, j + 2, 4, 4);
    }
    g.fillStyle = 'rgba(94,74,48,0.35)';
    for (let i = 0; i < s; i += 8) {
      g.fillRect(i, 0, 1, s);
      g.fillRect(0, i, s, 1);
    }
  });
  return shemagh;
}

let camo: THREE.CanvasTexture | null = null;
/** Dark navy digital camo for the Aqrab uniform. */
export function navyCamoTexture(): THREE.CanvasTexture {
  camo ??= canvasTex(64, (g, s) => {
    g.fillStyle = '#2a3142';
    g.fillRect(0, 0, s, s);
    const cols = ['#1d2230', '#36405a', '#232a3a'];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) {
      g.fillStyle = cols[i % 3];
      g.fillRect(Math.floor(rnd() * 16) * 4, Math.floor(rnd() * 16) * 4, 4 + Math.floor(rnd() * 3) * 4, 4);
    }
  });
  return camo;
}

/** A flat label patch (e.g. chest patch). */
export function labelTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 48;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 48);
  g.fillStyle = fg;
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
