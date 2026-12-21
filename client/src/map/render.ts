import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap, MapMaterial } from '@yazwar/shared';
import { leafCard, leafMaterial } from '../models/foliage';
import { buildProp } from '../models/props';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { surfaceSet } from './textures';

export type Quality = 'low' | 'medium' | 'high';

export interface MapView {
  root: THREE.Group;
  /** Call every frame (cascaded shadows follow the camera). */
  update(): void;
  /** Resize hook for the shadow cascades. */
  resize(): void;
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
  camera?: THREE.PerspectiveCamera,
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
  const texRes = quality === 'low' ? 256 : quality === 'high' ? 1024 : 512;
  const makeMat = (m: MapMaterial): THREE.Material => {
    const opacity = m.opacity ?? 1;
    let mt: THREE.Material;
    if (opacity < 1) {
      // glass: clear, reflective, slightly tinted
      mt = new THREE.MeshPhysicalMaterial({
        color: m.color,
        transparent: true,
        opacity: Math.min(0.4, opacity),
        roughness: 0.05,
        metalness: 0,
        envMapIntensity: 0.7,
        depthWrite: false,
        side: THREE.DoubleSide,
        emissive: m.emissive ?? 0,
      });
    } else {
      const set = m.texture ? surfaceSet(m.texture, anisotropy, texRes) : null;
      mt = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: m.color,
        map: set?.map ?? null,
        normalMap: set?.normalMap ?? null,
        roughnessMap: set?.roughnessMap ?? null,
        roughness: set ? set.roughness * (m.shiny ? 0.55 : 1) : m.shiny ? 0.3 : 0.85,
        metalness: set ? Math.max(set.metalness, m.shiny ? 0.35 : 0) : m.shiny ? 0.4 : 0,
        emissive: m.emissive ?? 0,
        emissiveIntensity: m.emissive ? 1.6 : 1,
      });
    }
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
    // tall boxes get height segments so the grime gradient at the base looks right
    const hs = h > 1.2 ? Math.min(8, Math.ceil(h / 0.6)) : 1;
    // small and low pieces (crates, steps, ledges, low walls, frames) get chamfered edges that catch light
    const minDim = Math.min(w, h, d);
    const bevel =
      quality !== 'low' && minDim >= 0.04 && (h <= 1.6 || Math.min(w, d) <= 0.6) && Math.max(w, d) < 40;
    let g: THREE.BufferGeometry = bevel
      ? new RoundedBoxGeometry(w, h, d, 2, Math.min(0.035, Math.max(0.008, minDim * 0.12)))
      : new THREE.BoxGeometry(w, h, d, 1, hs, 1);
    if (g.index) g = g.toNonIndexed();
    g.translate(b.min[0] + w / 2, b.min[1] + h / 2, b.min[2] + d / 2);
    // per-box texture offset so the same pattern doesn't line up on every wall
    const def0 = map.materials[b.mat];
    const seed = hash3(b.min[0], b.min[1], b.min[2]);
    worldUVs(g, def0?.tile ?? 2, (seed % 997) / 997, ((seed >> 10) % 991) / 991);
    bakeGrime(g, b.min[1], b.max[1], (((seed >> 4) % 100) / 100 - 0.5) * 0.12, quality !== 'low');
    let list = byMat.get(b.mat);
    if (!list) byMat.set(b.mat, (list = []));
    list.push(g);
  }
  for (const [name, geos] of byMat) {
    const def = map.materials[name];
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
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
  void daySky;

  // ---------------- scattered grass on soil/grass surfaces (one merged mesh) ----------------
  if (quality !== 'low') {
    const grassRoot = new THREE.Group();
    const grassMat = leafMaterial('grass');
    const grassMat2 = leafMaterial('grass', 0xd8e8a8);
    let seed = 1234;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let count = 0;
    const cap = quality === 'high' ? 4000 : 2200;
    for (const b of map.boxes) {
      const def = map.materials[b.mat];
      if (!def || def.texture !== 'soil' || count >= cap) continue;
      const w = b.max[0] - b.min[0];
      const d = b.max[2] - b.min[2];
      const n = Math.min(cap - count, Math.round(w * d * (b.mat === 'soilbed' ? 2.2 : 1.1)));
      for (let i = 0; i < n; i++) {
        const x = b.min[0] + 0.2 + rnd() * Math.max(0, w - 0.4);
        const z = b.min[2] + 0.2 + rnd() * Math.max(0, d - 0.4);
        const yaw = rnd() * Math.PI;
        const h = 0.3 + rnd() * 0.35;
        const m = i % 3 ? grassMat : grassMat2;
        // two crossed cards per tuft so it has volume from every side
        leafCard(grassRoot, m, 0.55, h, x, b.max[1], z, yaw, Math.PI / 2, 0);
        leafCard(grassRoot, m, 0.55, h, x, b.max[1], z, yaw + Math.PI / 2, Math.PI / 2, 0);
      }
      count += n;
    }
    root.add(mergeByMaterial(grassRoot, false, disposables));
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
  const sunDirV = new THREE.Vector3(...t.sunDir).normalize();
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTex: THREE.Texture;
  if (t.sky === 'day') {
    const sky = gradientSky(sunDirV);
    // environment lighting from the same sky
    const envScene = new THREE.Scene();
    envScene.add(gradientSky(sunDirV));
    envTex = pmrem.fromScene(envScene, 0.04).texture;
    root.add(sky);
    scene.background = null;
    renderer.toneMappingExposure = 0.85;
    scene.environmentIntensity = 0.6;
    disposables.push(sky.geometry, sky.material as THREE.Material);
  } else {
    envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    renderer.toneMappingExposure = t.sky === 'space' ? 1.0 : 1.3; // underground: lit by tubes, needs more exposure
    scene.environmentIntensity = t.sky === 'space' ? 0.35 : 0.3;
    if (t.sky === 'space') root.add(starField(disposables));
  }
  scene.environment = envTex;
  disposables.push(envTex, pmrem);

  // ---------------- lights ----------------
  // the environment map already gives soft fill light, so the hemisphere light is reduced
  const hemi = new THREE.HemisphereLight(t.hemiSky, t.hemiGround, t.hemiIntensity * 0.5);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(t.sunColor, t.sunIntensity * 1.5);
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
  // Cascaded shadows: crisp near the player, still present far away (like big-budget shooters).
  let csm: CSM | null = null;
  if (camera && shadows && t.sunIntensity > 0.5) {
    csm = sharedCSM(scene, camera, quality, map.half);
    csm.lightDirection.copy(new THREE.Vector3(...t.sunDir).normalize().negate());
    for (const l of csm.lights) {
      l.color.set(t.sunColor);
      l.intensity = t.sunIntensity * 1.5;
      l.visible = true;
      l.castShadow = !shadowsOff.has(camera);
    }
    csm.maxFar = map.half * 2.4;
    csm.updateFrustums();
    // the plain sun light is replaced by the cascade lights
    sun.castShadow = false;
    sun.visible = false;
  } else if (camera) {
    // a map without a strong sun (station interior lighting): switch the cascades off
    const c = csmByCamera.get(camera);
    if (c) for (const l of c.lights) l.visible = false;
  }
  root.add(sun, sun.target);
  const maxPoint = quality === 'low' ? 3 : 8;
  for (const l of map.lights.slice(0, maxPoint)) {
    const pl = new THREE.PointLight(l.color, l.intensity * 1.6, l.distance, 1.6);
    pl.position.set(...l.pos);
    root.add(pl);
  }

  scene.add(root);

  // Light and reflections from the map itself: render the level from its centre into a cube map and use it
  // as the environment (metal and glass now reflect the actual neon, sky, walls; ambient light gets the
  // map's colours). One bounce of "global illumination" for free.
  if (quality !== 'low') {
    const rt = new THREE.WebGLCubeRenderTarget(quality === 'high' ? 512 : 256, { type: THREE.HalfFloatType });
    const cube = new THREE.CubeCamera(0.3, 400, rt);
    const c = map.spawns.saqr[0].pos;
    const d = map.spawns.aqrab[0].pos;
    cube.position.set((c[0] + d[0]) / 2, Math.max(c[1], d[1]) + 2.2, (c[2] + d[2]) / 2);
    scene.add(cube);
    const prevFog = scene.fog;
    scene.fog = null;
    cube.update(renderer, scene);
    scene.fog = prevFog;
    scene.remove(cube);
    const captured = pmrem.fromCubemap(rt.texture).texture;
    rt.dispose();
    disposables.push(captured);
    scene.environment = captured;
    envTex = captured;
    scene.environmentIntensity = t.sky === 'day' ? 0.75 : t.sky === 'space' ? 1.1 : 1.7;
  }
  let frameCount = 0;
  const setupMaterials = (obj: THREE.Object3D) => {
    if (!csm) return;
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mt of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const std = mt as THREE.MeshStandardMaterial;
        if (prepared.has(mt) || !std.isMeshStandardMaterial) continue;
        prepared.add(mt);
        csm.setupMaterial(mt);
        mt.needsUpdate = true;
      }
    });
  };
  setupMaterials(scene);
  return {
    root,
    update() {
      if (!csm) return;
      csm.update();
      // materials created after the map (players, weapons, effects) also receive the cascades
      if (++frameCount % 20 === 0) setupMaterials(scene);
    },
    resize() {
      csm?.updateFrustums();
    },
    dispose() {
      // the cascades are shared for the whole session (disposing them breaks shared materials)
      scene.remove(root);
      if (scene.environment === envTex) scene.environment = null;
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Planar UVs in metres chosen by face normal, so textures keep their scale on any box size. */
function worldUVs(g: THREE.BufferGeometry, tile: number, offU = 0, offV = 0): void {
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
    uv[i * 2] = u / tile + offU;
    uv[i * 2 + 1] = v / tile + offV;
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

/** Clear-day sky: deep blue zenith, pale horizon, warm glow and a bright disc around the sun (HDR). */
function gradientSky(sunDir: THREE.Vector3): THREE.Mesh {
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sun: { value: sunDir.clone().normalize() },
      zenith: { value: new THREE.Color(0x1f5fb8) },
      mid: { value: new THREE.Color(0x5d9be0) },
      horizon: { value: new THREE.Color(0xc4dcf0) },
      ground: { value: new THREE.Color(0x6f7a72) },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `
      uniform vec3 sun; uniform vec3 zenith; uniform vec3 mid; uniform vec3 horizon; uniform vec3 ground;
      varying vec3 vDir;
      float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
      }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, mix(mid, zenith, smoothstep(0.25, 0.9, h)), smoothstep(0.0, 0.35, h)) : mix(horizon, ground, smoothstep(0.0, -0.25, h));
        float s = max(dot(d, sun), 0.0);
        // soft cumulus clouds projected on a sky plane
        if (h > 0.02) {
          vec2 uv = d.xz / (h + 0.12) * 1.6;
          float n = 0.0, a = 0.55;
          vec2 q = uv;
          for (int i = 0; i < 5; i++) { n += a * vnoise(q); q = q * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
          float cloud = smoothstep(0.52, 0.78, n) * smoothstep(0.02, 0.25, h);
          vec3 cc = mix(vec3(0.78, 0.82, 0.9), vec3(1.05, 1.03, 1.0), smoothstep(0.5, 0.9, n));
          cc += vec3(1.0, 0.9, 0.75) * pow(max(dot(d, sun), 0.0), 6.0) * 0.4;
          col = mix(col, cc, cloud * 0.85);
        }
        col += vec3(1.0, 0.85, 0.6) * pow(s, 8.0) * 0.35;      // warm glow
        col += vec3(1.0, 0.95, 0.85) * smoothstep(0.9993, 0.9997, s) * 18.0; // sun disc
        gl_FragColor = vec4(col * 1.25, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, m);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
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

function hash3(x: number, y: number, z: number): number {
  let h =
    Math.imul(Math.round(x * 10) | 0, 73856093) ^
    Math.imul(Math.round(y * 10) | 0, 19349663) ^
    Math.imul(Math.round(z * 10) | 0, 83492791);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * Baked "dirt and contact shadow" in vertex colours: walls get darker toward the ground (like the baked
 * lighting in classic shooters), each box gets a small brightness variation, undersides are darker.
 */
function bakeGrime(
  g: THREE.BufferGeometry,
  minY: number,
  maxY: number,
  variation: number,
  enabled: boolean,
): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    let c = 1 + variation;
    if (enabled) {
      const ny = nor.getY(i);
      const y = pos.getY(i);
      if (Math.abs(ny) < 0.5 && maxY - minY > 0.5) {
        // vertical face: darker near its base, a touch darker under its top lip
        const fromBase = y - minY;
        // (clamped: a vertex a hair below the base would give NaN and blacken the whole frame via bloom)
        c *= 0.68 + 0.32 * Math.min(1, Math.max(0, fromBase) / 1.1) ** 0.8;
      } else if (ny < -0.5) c *= 0.75; // undersides (ceilings, overhangs)
    }
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Performance fallback: stop the sun cascades from casting shadows for this camera (for the session). */
export function disableShadows(camera: THREE.Camera): void {
  const c = csmByCamera.get(camera);
  if (c) for (const l of c.lights) l.castShadow = false;
  shadowsOff.add(camera);
}
const shadowsOff = new WeakSet<THREE.Camera>();

/** One set of shadow cascades per camera, reused across map loads. */
const csmByCamera = new WeakMap<THREE.Camera, CSM>();
/** Materials already wired to the cascades. */
const prepared = new WeakSet<THREE.Material>();
function sharedCSM(scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality, half: number): CSM {
  let c = csmByCamera.get(camera);
  if (!c) {
    c = new CSM({
      camera,
      parent: scene,
      cascades: quality === 'high' ? 3 : 2,
      maxFar: half * 2.4,
      mode: 'practical',
      shadowMapSize: quality === 'high' ? 4096 : 2048,
      shadowBias: -0.0004,
      lightDirection: new THREE.Vector3(-1, -1, -1).normalize(),
      lightIntensity: 1,
      lightMargin: 120,
    });
    for (const l of c.lights) {
      l.shadow.normalBias = 0.02;
      l.shadow.radius = 1.5;
    }
    c.fade = true;
    csmByCamera.set(camera, c);
  }
  return c;
}
