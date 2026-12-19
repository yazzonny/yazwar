import * as THREE from 'three';
import { MAP_IDS, getMap } from '@yazwar/shared';
import { buildMapView, type MapView, type Quality } from './map/render';
import { Post } from './post';

/** Overhead map viewer: `?mapview=greenhouse|station|subway`. Drag to orbit, wheel to zoom, 1-3 to switch maps. */

document.getElementById('hud')?.remove();
document.getElementById('overlay')?.remove();

const params = new URLSearchParams(location.search);
const quality = (params.get('q') as Quality) || 'high';
const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
renderer.clippingPlanes = [cutPlane];
let cutaway = params.get('cut') !== '0';
let baseFog = { near: 30, far: 140 };
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
const post = new Post(renderer, scene, camera, quality);

const ui = document.createElement('div');
ui.style.cssText =
  'position:fixed;top:12px;left:50%;transform:translateX(-50%);background:#000a;color:#fff;padding:8px 16px;border-radius:10px;font:600 18px system-ui;text-align:center;pointer-events:none';
document.body.appendChild(ui);

let view: MapView | null = null;
function load(id: string): void {
  view?.dispose();
  const map = getMap(id);
  post.setSun(map.theme.sky === 'day' ? new THREE.Vector3(...map.theme.sunDir) : null);
  view = buildMapView(scene, map, renderer, quality, params.has('nocsm') ? undefined : camera);
  cutPlane.constant = cutaway ? map.viewCut : 1000;
  baseFog = { near: map.theme.fogNear, far: map.theme.fogFar };
  ui.innerHTML = `${map.nameAr} · ${map.nameEn}<div style="font-weight:400;font-size:13px;opacity:.8">1 · 2 · 3 لتغيير الخريطة — R للسقف — اسحب للتدوير</div>`;
  history.replaceState(null, '', `?mapview=${map.id}`);
}

let yaw = 0.55;
let pitch = 0.75;
let dist = 105;
const target = new THREE.Vector3(0, 0, 0);
let dragging = false;
/** First-person preview camera (null = orbit mode). */
let fp: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
canvas.addEventListener('pointerdown', () => (dragging = true));
window.addEventListener('pointerup', () => (dragging = false));
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  yaw -= e.movementX * 0.005;
  pitch = Math.max(0.08, Math.min(1.45, pitch + e.movementY * 0.004));
});
canvas.addEventListener('wheel', (e) => (dist = Math.max(8, Math.min(220, dist + e.deltaY * 0.08))));
window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    cutaway = !cutaway;
    const id = new URLSearchParams(location.search).get('mapview') ?? MAP_IDS[0];
    cutPlane.constant = cutaway ? getMap(id).viewCut : 1000;
  }
  const i = Number(e.key) - 1;
  if (i >= 0 && i < MAP_IDS.length) load(MAP_IDS[i]);
});

function resize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  post.setSize(window.innerWidth, window.innerHeight);
  view?.resize();
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function frame(): void {
  if (fp) {
    camera.fov = 75;
    camera.updateProjectionMatrix();
    camera.position.set(fp.x, fp.y, fp.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(fp.pitch, fp.yaw, 0);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = baseFog.near;
      scene.fog.far = baseFog.far;
    }
    camera.updateMatrixWorld();
    view?.update();
    post.render();
    requestAnimationFrame(frame);
    return;
  }
  camera.fov = 40;
  camera.updateProjectionMatrix();
  camera.position.set(
    target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
    target.y + Math.sin(pitch) * dist,
    target.z + Math.cos(yaw) * Math.cos(pitch) * dist,
  );
  camera.lookAt(target);
  // Keep the fog relative to the camera distance so overhead views stay readable.
  if (scene.fog instanceof THREE.Fog) {
    scene.fog.near = baseFog.near + dist * 0.9;
    scene.fog.far = baseFog.far + dist * 1.6;
  }
  camera.updateMatrixWorld();
  view?.update();
  post.render();
  requestAnimationFrame(frame);
}

load(params.get('mapview') || MAP_IDS[0]);
requestAnimationFrame(frame);

declare global {
  interface Window {
    __mapview?: {
      load: (id: string) => void;
      cam: (yaw: number, pitch: number, dist: number, tx?: number, ty?: number, tz?: number) => void;
      fp: (x: number, y: number, z: number, yaw: number, pitch: number) => void;
      info: () => { drawCalls: number; triangles: number };
    };
  }
}
window.__mapview = {
  load,
  fp(x, y, z, yw, p) {
    fp = { x, y, z, yaw: yw, pitch: p };
    cutPlane.constant = 1000;
  },
  cam(y, p, d, tx = 0, ty = 0, tz = 0) {
    if (fp) {
      fp = null;
      const id = new URLSearchParams(location.search).get('mapview') ?? MAP_IDS[0];
      cutPlane.constant = cutaway ? getMap(id).viewCut : 1000;
    }
    yaw = y;
    pitch = p;
    dist = d;
    target.set(tx, ty, tz);
  },
  info: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
};
