import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap, MapMaterial } from '@yazwar/shared';
import { buildProp } from '../models/props';
import { surfaceTexture } from './textures';

export type Quality = 'low' | 'medium' | 'high';

export interface MapView {
  root: THREE.Group;
  dispose(): void;
}

/**
 * Build everything visual for a map: merged static boxes (one draw call per material, world-space UVs),
 * props (merged per material), sky, lights and fog.
 */
export function buildMapView(
  scene: THREE.Scene,
  map: GameMap,
  renderer: THREE.WebGLRenderer,
  quality: Quality = 'medium',
): MapView {
  const root = new THREE.Group();
  root.name = `map:${map.id}`;
  const disposables: { dispose(): void }[] = [];
  const anisotropy = Math.min(quality === 'low' ? 1 : 8, renderer.capabilities.getMaxAnisotropy());
  const shadows = quality !== 'low';
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // ---------------- materials ----------------
  const materials = new Map<string, THREE.Material>();
  const makeMat = (m: MapMaterial): THREE.Material => {
    const opts = {
      color: m.color,
      map: m.texture ? surfaceTexture(m.texture, anisotropy) : null,
      transparent: (m.opacity ?? 1) < 1,
      opacity: m.opacity ?? 1,
      depthWrite: (m.opacity ?? 1) >= 1,
      emissive: m.emissive ?? 0,
      side: (m.opacity ?? 1) < 1 ? THREE.DoubleSide : THREE.FrontSide,
    };
    const mt = m.shiny
      ? new THREE.MeshPhongMaterial({ ...opts, shininess: 70, specular: 0x444444 })
      : new THREE.MeshLambertMaterial(opts);
    disposables.push(mt);
    return mt;
  };

  // ---------------- static boxes, grouped by material ----------------
  const byMat = new Map<string, THREE.BufferGeometry[]>();
  for (const b of map.boxes) {
    const def = map.materials[b.mat];
    if (!def || def.opacity === 0) continue;
    const w = b.max[0] - b.min[0];
    const h = b.max[1] - b.min[1];
    const d = b.max[2] - b.min[2];
    if (w <= 0 || h <= 0 || d <= 0) continue;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(b.min[0] + w / 2, b.min[1] + h / 2, b.min[2] + d / 2);
    let list = byMat.get(b.mat);
    if (!list) byMat.set(b.mat, (list = []));
    list.push(g);
  }
  for (const [name, geos] of byMat) {
    const def = map.materials[name];
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    worldUVs(merged, def.tile ?? 2);
    let mt = materials.get(name);
    if (!mt) materials.set(name, (mt = makeMat(def)));
    const mesh = new THREE.Mesh(merged, mt);
    mesh.name = `boxes:${name}`;
    const opaque = (def.opacity ?? 1) >= 1;
    mesh.castShadow = shadows && opaque && !def.emissive;
    mesh.receiveShadow = shadows && opaque;
    if (!opaque) mesh.renderOrder = 2;
    root.add(mesh);
    disposables.push(merged);
  }

  // ---------------- props (merged per material) ----------------
  const propRoot = new THREE.Group();
  for (const p of map.props) {
    const o = buildProp(p);
    if (o) propRoot.add(o);
  }
  root.add(mergeByMaterial(propRoot, shadows, disposables));

  // ---------------- sky / environment ----------------
  const t = map.theme;
  scene.background = new THREE.Color(t.background);
  scene.fog = new THREE.Fog(t.fog, t.fogNear, t.fogFar);
  if (t.sky === 'day') root.add(daySky(t.background, disposables));
  if (t.sky === 'space') root.add(starField(disposables));

  // ---------------- lights ----------------
  const hemi = new THREE.HemisphereLight(t.hemiSky, t.hemiGround, t.hemiIntensity);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(t.sunColor, t.sunIntensity);
  const dir = new THREE.Vector3(...t.sunDir).normalize();
  sun.position.copy(dir.multiplyScalar(80));
  sun.target.position.set(0, 0, 0);
  if (shadows && t.sunIntensity > 0.5) {
    sun.castShadow = true;
    const size = quality === 'high' ? 4096 : 2048;
    sun.shadow.mapSize.set(size, size);
    const half = map.half + 6;
    Object.assign(sun.shadow.camera, {
      left: -half,
      right: half,
      top: half,
      bottom: -half,
      near: 1,
      far: 200,
    });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
  }
  root.add(sun, sun.target);
  const maxPoint = quality === 'low' ? 3 : 8;
  for (const l of map.lights.slice(0, maxPoint)) {
    const pl = new THREE.PointLight(l.color, l.intensity, l.distance, 1.6);
    pl.position.set(...l.pos);
    root.add(pl);
  }

  scene.add(root);
  return {
    root,
    dispose() {
      scene.remove(root);
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Planar UVs in metres chosen by face normal, so textures keep their scale on any box size. */
function worldUVs(g: THREE.BufferGeometry, tile: number): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = x;
      v = z;
    } else if (nx >= nz) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Bake all meshes under `src` into one mesh per material (static props never move). */
function mergeByMaterial(
  src: THREE.Object3D,
  shadows: boolean,
  disposables: { dispose(): void }[],
): THREE.Group {
  src.updateMatrixWorld(true);
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  src.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.Material;
    let g = (o.geometry as THREE.BufferGeometry).clone();
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('uv'))
      g.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2),
      );
    g.applyMatrix4(o.matrixWorld);
    let list = groups.get(material);
    if (!list) groups.set(material, (list = []));
    list.push(g);
  });
  const out = new THREE.Group();
  out.name = 'props';
  for (const [material, geos] of groups) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    const transparent = material.transparent;
    mesh.castShadow = shadows && !transparent;
    mesh.receiveShadow = shadows && !transparent;
    if (transparent) mesh.renderOrder = 2;
    // Far-away things (planet, solar arrays) must never be culled or fogged incorrectly.
    mesh.frustumCulled = true;
    out.add(mesh);
    disposables.push(merged);
  }
  return out;
}

function daySky(horizon: number, disposables: { dispose(): void }[]): THREE.Mesh {
  const geo = new THREE.SphereGeometry(500, 24, 12);
  const top = new THREE.Color(0x6fa8dc);
  const bottom = new THREE.Color(horizon);
  const colors: number[] = [];
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i) / 500);
    const c = bottom.clone().lerp(top, Math.pow(t, 0.6));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const m = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  disposables.push(geo, m);
  const mesh = new THREE.Mesh(geo, m);
  mesh.renderOrder = -1;
  return mesh;
}

function starField(disposables: { dispose(): void }[]): THREE.Points {
  const n = 3000;
  const pos = new Float32Array(n * 3);
  let s = 12345;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1;
    const th = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    pos[i * 3] = r * Math.cos(th) * 700;
    pos[i * 3 + 1] = u * 700;
    pos[i * 3 + 2] = r * Math.sin(th) * 700;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false });
  disposables.push(geo, m);
  return new THREE.Points(geo, m);
}
