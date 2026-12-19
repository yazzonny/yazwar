import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CharacterModel } from './models/character';
import { Post } from './post';
import { buildWeapon, WEAPON_MODEL_INFO, type WeaponModelId } from './models/weapons';

/** Character + weapon showcase (open with `?showcase`). Drag to rotate, wheel to zoom. */

document.getElementById('hud')?.remove();
document.getElementById('overlay')?.remove();

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x23272e);
scene.fog = new THREE.Fog(0x23272e, 9, 22);
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
const post = new Post(renderer, scene, camera, 'high');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

// Warehouse-like lighting: cool fill + warm key light
scene.add(new THREE.HemisphereLight(0xb9c6d8, 0x3a3128, 1.0));
const key = new THREE.DirectionalLight(0xffe2b8, 2.0);
key.position.set(3, 6, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -5;
key.shadow.camera.right = 5;
key.shadow.camera.top = 5;
key.shadow.camera.bottom = -5;
scene.add(key);
const rim = new THREE.DirectionalLight(0x7fa8ff, 0.8);
rim.position.set(-4, 3, -4);
scene.add(rim);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(40, 40),
  new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.85 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const stage = new THREE.Group();
scene.add(stage);

function label(text: string, sub: string, color: string, scale = 1): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.textAlign = 'center';
  g.fillStyle = color;
  g.font = 'bold 64px system-ui, sans-serif';
  g.fillText(text, 256, 70);
  g.fillStyle = '#cfd6df';
  g.font = '36px system-ui, sans-serif';
  g.fillText(sub, 256, 130);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  s.scale.set(1.6 * scale, 0.5 * scale, 1);
  return s;
}

// Characters, facing the camera (+Z)
const aqrab = new CharacterModel('aqrab');
aqrab.root.position.set(-1.0, 0, 0);
aqrab.root.rotation.y = Math.PI + 0.35;
stage.add(aqrab.root);
const aqrabLabel = label('العقارب  Aqrab', 'المدافعون · Defenders', '#4fa8f0');
aqrabLabel.position.set(-1.0, 2.25, 0);
stage.add(aqrabLabel);

const saqr = new CharacterModel('saqr');
saqr.root.position.set(1.0, 0, 0);
saqr.root.rotation.y = Math.PI - 0.35;
stage.add(saqr.root);
const saqrLabel = label('الصقور  Saqr', 'المهاجمون · Attackers', '#e8a33d');
saqrLabel.position.set(1.0, 2.25, 0);
stage.add(saqrLabel);

// Weapon rack in front of the characters
const rows: WeaponModelId[][] = [
  ['khanjar', 'sparrow', 'hornet', 'mamba', 'gnat', 'wasp', 'boar', 'rumman', 'barq', 'dabab'],
  ['dhub', 'sahm', 'raad', 'nasr', 'heron', 'hurricane'],
];
const rackMat = new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.8 });
const spinners: THREE.Object3D[] = [];
const small = (id: WeaponModelId) => id === 'rumman' || id === 'dabab' || id === 'barq' || id === 'khanjar';
rows.forEach((ids, row) => {
  const spacing = row === 0 ? 0.5 : 0.72;
  ids.forEach((id, i) => {
    const x = (i - (ids.length - 1) / 2) * spacing;
    const z = row === 0 ? 1.25 : 1.95;
    const ped = new THREE.Mesh(new THREE.BoxGeometry(spacing - 0.1, 0.6, 0.5), rackMat);
    ped.position.set(x, 0.3, z);
    ped.castShadow = ped.receiveShadow = true;
    stage.add(ped);
    const w = buildWeapon(id);
    const holder = new THREE.Group();
    holder.position.set(x, 0.72, z);
    const big = small(id)
      ? 2.0
      : id === 'nasr' || id === 'heron' || id === 'hurricane' || id === 'boar'
        ? 0.5
        : 0.6;
    w.scale.setScalar(big);
    w.rotation.y = Math.PI / 2; // barrel pointing sideways
    holder.add(w);
    stage.add(holder);
    spinners.push(holder);
    const info = WEAPON_MODEL_INFO[id];
    const l = label(`${info.ar}  ${info.en}`, info.kind, '#f0e2c4', 0.34);
    l.position.set(x, 0.98, z + 0.1);
    stage.add(l);
  });
});

// Orbit controls (tiny, no dependency)
let yaw = 0;
let pitch = 0.18;
let dist = 5.2;
let dragging = false;
let auto = true;
canvas.addEventListener('pointerdown', () => ((dragging = true), (auto = false)));
window.addEventListener('pointerup', () => (dragging = false));
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  yaw -= e.movementX * 0.006;
  pitch = Math.max(-0.1, Math.min(1.2, pitch + e.movementY * 0.004));
});
canvas.addEventListener('wheel', (e) => {
  dist = Math.max(2, Math.min(10, dist + e.deltaY * 0.004));
});

function resize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  post.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let t = 0;
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  t += dt;
  if (auto) yaw = Math.sin(t * 0.25) * 0.35;
  const target = new THREE.Vector3(0, 1.0, 0.4);
  camera.position.set(
    target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
    target.y + Math.sin(pitch) * dist,
    target.z + Math.cos(yaw) * Math.cos(pitch) * dist,
  );
  camera.lookAt(target);
  for (const s of spinners) if (!s.userData.frozen) s.rotation.y += dt * 0.6;
  post.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

declare global {
  interface Window {
    __showcaseReady?: boolean;
    __showcaseSet?: (yaw: number, pitch: number, dist: number, spin: boolean) => void;
  }
}
window.__showcaseSet = (y, p, d, spin) => {
  auto = false;
  yaw = y;
  pitch = p;
  dist = d;
  if (!spin) for (const s of spinners) s.rotation.y = 0;
  spinners.forEach((s) => (s.userData.frozen = !spin));
};
window.__showcaseReady = true;
