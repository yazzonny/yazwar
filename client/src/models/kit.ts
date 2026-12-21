import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Small helpers for building low-poly models from primitives. Materials and geometries are cached. */

const matCache = new Map<string, THREE.Material>();
const boxCache = new Map<string, THREE.BufferGeometry>();

/**
 * Physically based material. Dark, near-neutral colours with `shiny` read as gun metal; everything else is
 * matte (cloth, wood, plastic, paint).
 */
export function mat(
  color: number,
  opts: { emissive?: number; shiny?: boolean; rough?: number } = {},
): THREE.Material {
  const key = `${color}|${opts.emissive ?? 0}|${opts.shiny ? 1 : 0}|${opts.rough ?? -1}`;
  let m = matCache.get(key);
  if (!m) {
    const c = new THREE.Color(color);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    const metallic = opts.shiny && hsl.s < 0.35;
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? (opts.shiny ? 0.32 : 0.78),
      metalness: metallic ? 0.75 : opts.shiny ? 0.15 : 0.02,
      emissive: opts.emissive ?? 0,
      emissiveIntensity: opts.emissive ? 1.5 : 1,
    });
    matCache.set(key, m);
  }
  return m;
}

/** Cloth material with a woven normal map. */
export function texMat(tex: THREE.Texture, tint = 0xffffff): THREE.Material {
  // (art textures load asynchronously; the material updates when they arrive)
  return new THREE.MeshStandardMaterial({
    map: tex,
    color: tint,
    normalMap: fabricNormal(),
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.9,
    metalness: 0,
  });
}

let fabric: THREE.CanvasTexture | null = null;
/** Fine weave bumps shared by all cloth. */
export function fabricNormal(): THREE.CanvasTexture {
  if (fabric) return fabric;
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const img = g.createImageData(s, s);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      // over/under weave: alternating slopes per 4px cell
      const cell = (Math.floor(x / 4) + Math.floor(y / 4)) % 2;
      const fx = ((x % 4) - 1.5) / 1.5;
      const fy = ((y % 4) - 1.5) / 1.5;
      const nx = cell ? fx * 0.5 : 0;
      const ny = cell ? 0 : fy * 0.5;
      const i = (y * s + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = 230;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  fabric = new THREE.CanvasTexture(c);
  fabric.wrapS = fabric.wrapT = THREE.RepeatWrapping;
  fabric.repeat.set(6, 6);
  return fabric;
}

/** Small parts get softly rounded edges (characters, weapons, prop details); big blocks stay sharp. */
function boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `${w}|${h}|${d}`;
  let g = boxCache.get(key);
  if (!g) {
    const min = Math.min(w, h, d);
    g =
      min <= 0.5 && min > 0.004
        ? new RoundedBoxGeometry(w, h, d, 2, Math.min(min * 0.28, 0.035))
        : new THREE.BoxGeometry(w, h, d);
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
    new THREE.CylinderGeometry(r2, r, len, Math.max(segments, 14)),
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
  const scale = 4;
  const c = document.createElement('canvas');
  c.width = c.height = size * scale;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.scale(scale, scale);
  draw(g, size);
  // thread-level noise so cloth isn't flat colour
  g.setTransform(1, 0, 0, 1, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height);
  let seed = 99;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const n = (seed / 2147483647 - 0.5) * 22;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

let plaid: THREE.CanvasTexture | null = null;
/** Red/black flannel check (colours sampled from the reference art). */
export function plaidTexture(): THREE.CanvasTexture {
  plaid ??= canvasTex(64, (g, s) => {
    g.fillStyle = '#6e2b25';
    g.fillRect(0, 0, s, s);
    // wide dark bands
    g.fillStyle = 'rgba(28,18,16,0.72)';
    g.fillRect(0, 22, s, 16);
    g.fillRect(22, 0, 16, s);
    // thin dark lines
    g.fillStyle = 'rgba(20,12,10,0.55)';
    g.fillRect(0, 50, s, 3);
    g.fillRect(50, 0, 3, s);
    // faded light threads
    g.fillStyle = 'rgba(205,140,115,0.28)';
    g.fillRect(0, 6, s, 2);
    g.fillRect(6, 0, 2, s);
    g.fillRect(0, 58, s, 1);
    g.fillRect(58, 0, 1, s);
  });
  return plaid;
}

let shemagh: THREE.CanvasTexture | null = null;
/** Sand/brown woven check (colours sampled from the reference art). */
export function shemaghTexture(): THREE.CanvasTexture {
  shemagh ??= canvasTex(64, (g, s) => {
    g.fillStyle = '#b9a47c';
    g.fillRect(0, 0, s, s);
    // small houndstooth-like check
    g.fillStyle = '#4d3c27';
    for (let i = 0; i < s; i += 8)
      for (let j = 0; j < s; j += 8) {
        if ((i / 8 + j / 8) % 2 === 0) {
          g.fillRect(i, j, 4, 4);
          g.fillRect(i + 4, j + 2, 2, 2);
        } else g.fillRect(i + 2, j + 5, 2, 2);
      }
    g.fillStyle = 'rgba(77,60,39,0.25)';
    for (let i = 0; i < s; i += 16) {
      g.fillRect(i, 0, 1, s);
      g.fillRect(0, i, s, 1);
    }
  });
  return shemagh;
}

const loader = new THREE.TextureLoader();
const imageTex = new Map<string, THREE.Texture>();
/** A texture made from the reference art (public/art/...). Loads in the background. */
export function artTexture(name: string, repeat = 1, srgb = true): THREE.Texture {
  const key = `${name}|${repeat}`;
  let t = imageTex.get(key);
  if (!t) {
    t = loader.load(`${import.meta.env.BASE_URL}art/${name}`);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 4;
    imageTex.set(key, t);
  }
  return t;
}

/** Navy digital camo for the Aqrab uniform (taken from the reference art). */
export function navyCamoTexture(): THREE.Texture {
  return artTexture('tex_ct_camo.jpg', 3);
}

/** Worn khaki cargo fabric for the Saqr trousers (taken from the reference art). */
export function khakiTexture(): THREE.Texture {
  return artTexture('tex_t_khaki.jpg', 3);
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

// ---------------- smooth shapes for anatomy ----------------
const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = make()));
  return g;
}

/** Tapered limb/torso segment (vertical), elliptical cross-section via `sz`. Centre at (x, y, z). */
export function taper(
  parent: THREE.Object3D,
  rTop: number,
  rBottom: number,
  h: number,
  material: THREE.Material | number,
  x = 0,
  y = 0,
  z = 0,
  sz = 1,
): THREE.Mesh {
  const g = cached(`t|${rTop}|${rBottom}|${h}`, () => {
    // capped with half-spheres so joints look rounded
    const parts = new THREE.CylinderGeometry(rTop, rBottom, h, 12, 1, false);
    return parts;
  });
  const m = new THREE.Mesh(g, typeof material === 'number' ? mat(material) : material);
  m.position.set(x, y, z);
  m.scale.set(1, 1, sz);
  parent.add(m);
  const capT = sphere(parent, rTop, material, x, y + h / 2, z, 1, 0.6, sz);
  const capB = sphere(parent, rBottom, material, x, y - h / 2, z, 1, 0.6, sz);
  void capT;
  void capB;
  return m;
}

/** Ellipsoid. */
export function sphere(
  parent: THREE.Object3D,
  r: number,
  material: THREE.Material | number,
  x = 0,
  y = 0,
  z = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Mesh {
  const g = cached(`s|${r}`, () => new THREE.SphereGeometry(r, 14, 9));
  const m = new THREE.Mesh(g, typeof material === 'number' ? mat(material) : material);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
}

/** Upper half of a sphere (helmets, hair caps). */
export function dome(
  parent: THREE.Object3D,
  r: number,
  material: THREE.Material | number,
  x = 0,
  y = 0,
  z = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  cut = 0.55,
): THREE.Mesh {
  const g = cached(
    `d|${r}|${cut}`,
    () => new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI * cut),
  );
  const m = new THREE.Mesh(g, typeof material === 'number' ? mat(material) : material);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
}

/** Open tube (scarf wraps, collars). */
export function tube(
  parent: THREE.Object3D,
  rTop: number,
  rBottom: number,
  h: number,
  material: THREE.Material | number,
  x = 0,
  y = 0,
  z = 0,
  sz = 1,
): THREE.Mesh {
  const g = cached(
    `u|${rTop}|${rBottom}|${h}`,
    () => new THREE.CylinderGeometry(rTop, rBottom, h, 14, 1, true),
  );
  const mt = typeof material === 'number' ? mat(material) : material;
  (mt as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  const m = new THREE.Mesh(g, mt);
  m.position.set(x, y, z);
  m.scale.set(1, 1, sz);
  parent.add(m);
  return m;
}

/** Shared vertex-colour materials, one per "look" (texture, roughness, metalness, glow...). */
const lookCache = new Map<string, THREE.MeshStandardMaterial>();

function lookKey(m: THREE.MeshStandardMaterial): string {
  const id = (t: THREE.Texture | null) => (t ? t.uuid : '-');
  return [
    m.type,
    id(m.map),
    id(m.normalMap),
    id(m.roughnessMap),
    id(m.metalnessMap),
    m.roughness.toFixed(2),
    m.metalness.toFixed(2),
    m.emissive.getHexString(),
    m.emissiveIntensity.toFixed(2),
    m.transparent ? `t${m.opacity.toFixed(2)}` : 'o',
    m.side,
    m.alphaTest,
    (m as THREE.MeshPhysicalMaterial).clearcoat ?? 0,
  ].join('|');
}

/** One shared material for a look; the per-part colour lives in the vertex colours. */
function lookMaterial(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const key = lookKey(m);
  let out = lookCache.get(key);
  if (!out) {
    out = m.clone();
    out.color.set(0xffffff);
    out.vertexColors = true;
    lookCache.set(key, out);
  }
  return out;
}

/**
 * Merge the static meshes directly under each group (keeps sub-groups, so animated limbs still move).
 * Parts that differ only in colour share one mesh: the colour is baked into vertex colours, so a whole
 * character is a handful of draw calls instead of ~50 (this matters 4-5x per frame with shadows + AO).
 */
export function mergeStatic(root: THREE.Object3D): void {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) groups.push(o);
  });
  const tmp = new THREE.Color();
  for (const g of groups) {
    const byLook = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[] }>();
    for (const c of g.children) {
      if (!(c instanceof THREE.Mesh) || c.children.length > 0 || Array.isArray(c.material)) continue;
      if (c.userData.keep) continue; // referenced by code (toggled/animated on its own)
      const m = c.material as THREE.Material;
      const std = (m as THREE.MeshStandardMaterial).isMeshStandardMaterial && !m.vertexColors;
      const key = std ? lookKey(m as THREE.MeshStandardMaterial) : `own:${m.uuid}`;
      let entry = byLook.get(key);
      if (!entry) {
        entry = { material: std ? lookMaterial(m as THREE.MeshStandardMaterial) : m, meshes: [] };
        byLook.set(key, entry);
      }
      entry.meshes.push(c);
    }
    for (const { material, meshes } of byLook.values()) {
      const vertexColored = (material as THREE.MeshStandardMaterial).vertexColors === true;
      if (meshes.length < 2 && !vertexColored) continue;
      const geos = meshes.map((m) => {
        m.updateMatrix();
        const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(geo.attributes))
          if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
        const n = geo.getAttribute('position').count;
        if (!geo.getAttribute('uv'))
          geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        if (vertexColored) {
          tmp.copy((m.material as THREE.MeshStandardMaterial).color); // linear working colour
          const col = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) {
            col[i * 3] = tmp.r;
            col[i * 3 + 1] = tmp.g;
            col[i * 3 + 2] = tmp.b;
          }
          geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        return geo.applyMatrix4(m.matrix);
      });
      const merged = mergeGeometries(geos, false);
      geos.forEach((x) => x.dispose());
      if (!merged) continue;
      for (const m of meshes) g.remove(m);
      const mesh = new THREE.Mesh(merged, material);
      mesh.userData.ownsGeometry = true; // safe to dispose with its model
      mesh.castShadow = true;
      g.add(mesh);
    }
  }
}

/**
 * Curved face patch (a slice of an elliptical cylinder) carrying a photo-textured face from the reference art.
 * Faces -Z; `arc` is the horizontal angle covered, `h` the height.
 */
export function facePatch(
  parent: THREE.Object3D,
  file: string,
  r: number,
  h: number,
  arc: number,
  y: number,
  sz = 1.1,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(r, r, h, 18, 1, true, Math.PI - arc / 2, arc);
  const m = new THREE.MeshStandardMaterial({
    map: artTexture(file),
    transparent: true,
    alphaTest: 0.05,
    roughness: 0.6,
    metalness: 0,
    depthWrite: true,
  });
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(0, y, 0);
  mesh.scale.set(1, 1, sz);
  parent.add(mesh);
  return mesh;
}
