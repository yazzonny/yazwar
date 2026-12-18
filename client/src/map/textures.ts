import * as THREE from 'three';
import type { SurfaceTexture } from '@yazwar/shared';

/**
 * Procedural greyscale surface patterns (one repeat each). The map material colour tints them,
 * so one pattern serves many colours. Generated once, cached.
 */

const SIZE = 128;
const cache = new Map<SurfaceTexture, THREE.CanvasTexture>();

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function shade(v: number): string {
  const c = Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgb(${c},${c},${c})`;
}

function speckle(
  g: CanvasRenderingContext2D,
  r: () => number,
  count: number,
  lo: number,
  hi: number,
  size = 2,
): void {
  for (let i = 0; i < count; i++) {
    g.fillStyle = shade(lo + r() * (hi - lo));
    g.fillRect(Math.floor(r() * SIZE), Math.floor(r() * SIZE), size, size);
  }
}

const painters: Record<SurfaceTexture, (g: CanvasRenderingContext2D, r: () => number) => void> = {
  tiles(g, r) {
    const n = 4;
    const s = SIZE / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        g.fillStyle = shade(0.86 + r() * 0.1);
        g.fillRect(i * s, j * s, s, s);
      }
    speckle(g, r, 300, 0.75, 0.95);
    g.fillStyle = shade(0.55);
    for (let i = 0; i <= n; i++) {
      g.fillRect(i * s - 1, 0, 2, SIZE);
      g.fillRect(0, i * s - 1, SIZE, 2);
    }
  },
  bigtiles(g, r) {
    const n = 2;
    const s = SIZE / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        g.fillStyle = shade(0.8 + r() * 0.16);
        g.fillRect(i * s, j * s, s, s);
      }
    speckle(g, r, 700, 0.62, 0.95, 2);
    // cracks
    g.strokeStyle = shade(0.45);
    g.lineWidth = 1;
    for (let c = 0; c < 3; c++) {
      g.beginPath();
      let x = r() * SIZE;
      let y = r() * SIZE;
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (r() - 0.5) * 30;
        y += (r() - 0.5) * 30;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.fillStyle = shade(0.5);
    for (let i = 0; i <= n; i++) {
      g.fillRect(i * s - 1.5, 0, 3, SIZE);
      g.fillRect(0, i * s - 1.5, SIZE, 3);
    }
  },
  brick(g, r) {
    g.fillStyle = shade(0.62);
    g.fillRect(0, 0, SIZE, SIZE);
    const rows = 8;
    const h = SIZE / rows;
    const w = SIZE / 4;
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? w / 2 : 0;
      for (let col = -1; col < 5; col++) {
        g.fillStyle = shade(0.72 + r() * 0.26);
        g.fillRect(col * w + off + 1.5, row * h + 1.5, w - 3, h - 3);
      }
    }
    speckle(g, r, 250, 0.55, 0.85);
  },
  concrete(g, r) {
    g.fillStyle = shade(0.85);
    g.fillRect(0, 0, SIZE, SIZE);
    speckle(g, r, 1600, 0.72, 0.98, 2);
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`;
      g.beginPath();
      g.ellipse(r() * SIZE, r() * SIZE, 10 + r() * 30, 6 + r() * 20, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  },
  metal(g, r) {
    g.fillStyle = shade(0.82);
    g.fillRect(0, 0, SIZE, SIZE);
    speckle(g, r, 500, 0.74, 0.9, 1);
    g.fillStyle = shade(0.5);
    g.fillRect(0, 0, SIZE, 2);
    g.fillRect(0, 0, 2, SIZE);
    g.fillStyle = shade(0.98);
    g.fillRect(0, 2, SIZE, 1);
    g.fillStyle = shade(0.55);
    for (const [x, y] of [
      [8, 8],
      [SIZE - 8, 8],
      [8, SIZE - 8],
      [SIZE - 8, SIZE - 8],
    ]) {
      g.beginPath();
      g.arc(x, y, 2.5, 0, Math.PI * 2);
      g.fill();
    }
  },
  grate(g) {
    g.fillStyle = shade(0.85);
    g.fillRect(0, 0, SIZE, SIZE);
    g.fillStyle = shade(0.25);
    const n = 8;
    const s = SIZE / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
  },
  planks(g, r) {
    const n = 4;
    const h = SIZE / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade(0.72 + r() * 0.22);
      g.fillRect(0, i * h, SIZE, h);
      g.strokeStyle = 'rgba(0,0,0,0.12)';
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        const y = i * h + 4 + r() * (h - 8);
        g.moveTo(0, y);
        g.bezierCurveTo(SIZE * 0.3, y + (r() - 0.5) * 6, SIZE * 0.6, y + (r() - 0.5) * 6, SIZE, y);
        g.stroke();
      }
      g.fillStyle = shade(0.35);
      g.fillRect(0, i * h, SIZE, 2);
      g.fillRect(Math.floor(r() * SIZE), i * h, 2, h);
    }
  },
  panel(g, r) {
    g.fillStyle = shade(0.88);
    g.fillRect(0, 0, SIZE, SIZE);
    speckle(g, r, 200, 0.8, 0.95, 1);
    g.strokeStyle = shade(0.55);
    g.lineWidth = 2;
    g.strokeRect(1, 1, SIZE - 2, SIZE - 2);
    g.lineWidth = 1;
    g.strokeRect(10, 10, SIZE / 2 - 14, SIZE - 20);
    g.strokeRect(SIZE / 2 + 4, 10, SIZE / 2 - 14, SIZE / 2 - 14);
    g.fillStyle = shade(0.7);
    g.fillRect(SIZE / 2 + 10, SIZE / 2 + 14, SIZE / 2 - 26, 6);
    g.fillRect(SIZE / 2 + 10, SIZE / 2 + 26, SIZE / 2 - 26, 6);
  },
  stripes(g) {
    g.fillStyle = shade(0.95);
    g.fillRect(0, 0, SIZE, SIZE);
    g.fillStyle = shade(0.12);
    for (let i = -SIZE; i < SIZE * 2; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 16, 0);
      g.lineTo(i + 16 - SIZE, SIZE);
      g.lineTo(i - SIZE, SIZE);
      g.fill();
    }
  },
  soil(g, r) {
    g.fillStyle = shade(0.78);
    g.fillRect(0, 0, SIZE, SIZE);
    speckle(g, r, 2200, 0.5, 1.0, 3);
  },
};

export function surfaceTexture(kind: SurfaceTexture, anisotropy: number): THREE.CanvasTexture {
  let t = cache.get(kind);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    painters[kind](g, rng(kind.length * 7919 + kind.charCodeAt(0)));
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    cache.set(kind, t);
  }
  return t;
}
