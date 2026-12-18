import * as THREE from 'three';
import { ARENA_HALF } from '@yazwar/shared';

/** Temporary phase-1 test arena: sandy floor, boundary walls and a few landmark boxes. */
export function buildTestArena(scene: THREE.Scene): void {
  scene.background = new THREE.Color(0x9fc4e8);
  scene.fog = new THREE.Fog(0x9fc4e8, 40, 110);

  const hemi = new THREE.HemisphereLight(0xdfefff, 0x8a6a45, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
  sun.position.set(20, 40, 15);
  scene.add(sun);

  const size = ARENA_HALF * 2;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshLambertMaterial({ color: 0xd6b98a }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const grid = new THREE.GridHelper(size, size / 2, 0x8f7652, 0xb89a6c);
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.35;
  grid.position.y = 0.01;
  scene.add(grid);

  const wallMat = new THREE.MeshLambertMaterial({ color: 0xc9a774, flatShading: true });
  const wallGeo = new THREE.BoxGeometry(size, 4, 1);
  for (let i = 0; i < 4; i++) {
    const w = new THREE.Mesh(wallGeo, wallMat);
    const a = (i * Math.PI) / 2;
    w.position.set(Math.sin(a) * (ARENA_HALF + 0.5), 2, Math.cos(a) * (ARENA_HALF + 0.5));
    w.rotation.y = a;
    scene.add(w);
  }

  // Landmarks (visual only in phase 1 — collision arrives with the real map).
  const colors = [0xb5532e, 0x2e7d8a, 0xd9a520, 0x6b8e3a];
  const box = new THREE.BoxGeometry(2, 2, 2);
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: colors[i % 4], flatShading: true }));
    const a = (i / 12) * Math.PI * 2;
    m.position.set(Math.cos(a) * 18, 1, Math.sin(a) * 18);
    scene.add(m);
  }
}
