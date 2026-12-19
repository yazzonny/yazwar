import * as THREE from 'three';
import type { SurfaceTexture } from '@yazwar/shared';

/**
 * Procedural PBR surface sets (one tileable repeat each): albedo (greyscale, tinted by the map colour),
 * a normal map derived from the pattern's height, and a roughness map. Patterns are painted on a 128-unit
 * logical canvas, rendered at RES pixels, then roughened with fine grain and low-frequency grime.
 */

/** Logical painting size (painters draw in these units). */
const SIZE = 128;

export interface SurfaceSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalScale: number;
  roughness: number;
  metalness: number;
}

interface SurfaceParams {
  grain: number;
  grime: number;
  normal: number;
  roughness: number;
  metalness: number;
}

const PARAMS: Record<SurfaceTexture, SurfaceParams> = {
  tiles: { grain: 0.05, grime: 0.12, normal: 1.4, roughness: 0.55, metalness: 0 },
  bigtiles: { grain: 0.06, grime: 0.16, normal: 1.6, roughness: 0.72, metalness: 0 },
  brick: { grain: 0.1, grime: 0.18, normal: 2.4, roughness: 0.9, metalness: 0 },
  concrete: { grain: 0.08, grime: 0.22, normal: 1.1, roughness: 0.92, metalness: 0 },
  plaster: { grain: 0.08, grime: 0.22, normal: 1.1, roughness: 0.92, metalness: 0 },
  metal: { grain: 0.03, grime: 0.06, normal: 0.7, roughness: 0.42, metalness: 0.75 },
  grate: { grain: 0.03, grime: 0.06, normal: 2.6, roughness: 0.5, metalness: 0.8 },
  planks: { grain: 0.06, grime: 0.15, normal: 1.4, roughness: 0.78, metalness: 0 },
  panel: { grain: 0.03, grime: 0.05, normal: 0.9, roughness: 0.45, metalness: 0.45 },
  stripes: { grain: 0.04, grime: 0.18, normal: 0.4, roughness: 0.65, metalness: 0.1 },
  soil: { grain: 0.12, grime: 0.25, normal: 2.2, roughness: 0.97, metalness: 0 },
};

const cache = new Map<string, SurfaceSet>();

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
  // fine, soft flecks (painters work at 128 units but the canvas is 4x larger)
  g.save();
  g.globalAlpha = 0.45;
  for (let i = 0; i < count * 2; i++) {
    g.fillStyle = shade(lo + r() * (hi - lo));
    const sz = size * (0.18 + r() * 0.3);
    g.fillRect(r() * SIZE, r() * SIZE, sz, sz);
  }
  g.restore();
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
  plaster(g, r) {
    painters.concrete(g, r);
  },
  concrete(g, r) {
    g.fillStyle = shade(0.85);
    g.fillRect(0, 0, SIZE, SIZE);
    speckle(g, r, 1600, 0.72, 0.98, 2);
    // formwork seams
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(0, SIZE / 2, SIZE, 1);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (const [x, y] of [
      [SIZE / 4, SIZE / 4],
      [(3 * SIZE) / 4, SIZE / 4],
      [SIZE / 4, (3 * SIZE) / 4],
      [(3 * SIZE) / 4, (3 * SIZE) / 4],
    ]) {
      g.beginPath();
      g.arc(x, y, 1.2, 0, Math.PI * 2);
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

/** Tileable value noise on a `cells` lattice, sampled at pixel (x, y) of a res x res image. */
function valueNoise(res: number, cells: number, r: () => number): Float32Array {
  const lat = new Float32Array(cells * cells);
  for (let i = 0; i < lat.length; i++) lat[i] = r();
  const out = new Float32Array(res * res);
  const k = cells / res;
  for (let y = 0; y < res; y++) {
    const fy = y * k;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const sy = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < res; x++) {
      const fx = x * k;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const sx = tx * tx * (3 - 2 * tx);
      const a = lat[(y0 % cells) * cells + (x0 % cells)];
      const b = lat[(y0 % cells) * cells + ((x0 + 1) % cells)];
      const c = lat[((y0 + 1) % cells) * cells + (x0 % cells)];
      const d = lat[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
      out[y * res + x] = (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
    }
  }
  return out;
}

function makeTex(c: HTMLCanvasElement, srgb: boolean, anisotropy: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

/**
 * Photo texture sets (generated with Canva, processed by scripts/process-texture.py into a greyscale
 * albedo, normal and roughness map under /tex). The value is how many photo repeats fit in one of the
 * procedural repeats, so bricks and tiles keep the size the maps were designed with.
 */
export const PHOTO_SETS: Partial<Record<SurfaceTexture, number>> = {
  brick: 0.76,
  bigtiles: 0.67,
  tiles: 0.5,
  concrete: 0.5,
  plaster: 0.5,
  planks: 0.5,
  metal: 1,
};

const loader = new THREE.TextureLoader();

function photoTex(url: string, srgb: boolean, anisotropy: number, repeat: number): THREE.Texture {
  const t = loader.load(url);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = anisotropy;
  return t;
}

/**
 * Albedo + normal + roughness for a surface kind. `res` is the pixel size (256 low, 512 otherwise).
 * From res 512 up, kinds in PHOTO_SETS use the photo textures; low quality stays procedural (no download).
 */
export function surfaceSet(kind: SurfaceTexture, anisotropy: number, res = 512): SurfaceSet {
  const key = `${kind}|${res}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const photo = PHOTO_SETS[kind];
  if (photo && res >= 512) {
    const P = PARAMS[kind];
    const base = `${import.meta.env.BASE_URL}tex/${kind}`;
    const set: SurfaceSet = {
      map: photoTex(`${base}_c.jpg`, true, anisotropy, photo),
      normalMap: photoTex(`${base}_n.jpg`, false, anisotropy, photo),
      roughnessMap: photoTex(`${base}_r.jpg`, false, anisotropy, photo),
      normalScale: 1,
      roughness: P.roughness / 0.55,
      metalness: P.metalness,
    };
    cache.set(key, set);
    return set;
  }
  const P = PARAMS[kind];
  const r = rng(kind.length * 7919 + kind.charCodeAt(0));

  const albedo = document.createElement('canvas');
  albedo.width = albedo.height = res;
  const g = albedo.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.setTransform(res / SIZE, 0, 0, res / SIZE, 0, 0);
  painters[kind](g, r);
  g.setTransform(1, 0, 0, 1, 0, 0);

  const img = g.getImageData(0, 0, res, res);
  const px = img.data;
  const grime = valueNoise(res, 6, r);
  const grime2 = valueNoise(res, 24, r);
  const height = new Float32Array(res * res);
  for (let i = 0; i < res * res; i++) {
    const base = px[i * 4] / 255;
    const grain = (r() - 0.5) * P.grain;
    const dirt = (grime[i] - 0.5) * P.grime + (grime2[i] - 0.5) * P.grime * 0.5;
    const v = Math.max(0, Math.min(1, base + grain + dirt));
    height[i] = base + grain * 0.6;
    const c = Math.round(v * 255);
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = c;
  }
  g.putImageData(img, 0, 0);

  // normal map from height (wrap-around Sobel) and roughness from darkness + grime
  const nc = document.createElement('canvas');
  nc.width = nc.height = res;
  const ng = nc.getContext('2d') as CanvasRenderingContext2D;
  const nimg = ng.createImageData(res, res);
  const rc = document.createElement('canvas');
  rc.width = rc.height = res;
  const rg = rc.getContext('2d') as CanvasRenderingContext2D;
  const rimg = rg.createImageData(res, res);
  const hAt = (x: number, y: number) => height[((y + res) % res) * res + ((x + res) % res)];
  const strength = P.normal * (res / 256);
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const dx =
        hAt(x + 1, y - 1) +
        2 * hAt(x + 1, y) +
        hAt(x + 1, y + 1) -
        (hAt(x - 1, y - 1) + 2 * hAt(x - 1, y) + hAt(x - 1, y + 1));
      const dy =
        hAt(x - 1, y + 1) +
        2 * hAt(x, y + 1) +
        hAt(x + 1, y + 1) -
        (hAt(x - 1, y - 1) + 2 * hAt(x, y - 1) + hAt(x + 1, y - 1));
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * res + x) * 4;
      nimg.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      nimg.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nimg.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nimg.data[i + 3] = 255;
      const j = y * res + x;
      const rough = Math.max(
        0.05,
        Math.min(1, 0.55 + (0.5 - height[j]) * 0.4 + (grime[j] - 0.5) * P.grime * 1.5),
      );
      const rv = Math.round(rough * 255);
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0);
  rg.putImageData(rimg, 0, 0);

  const set: SurfaceSet = {
    map: makeTex(albedo, true, anisotropy),
    normalMap: makeTex(nc, false, anisotropy),
    roughnessMap: makeTex(rc, false, anisotropy),
    normalScale: 1,
    roughness: P.roughness / 0.55,
    metalness: P.metalness,
  };
  cache.set(key, set);
  return set;
}

/** Albedo only (kept for older callers). */
export function surfaceTexture(kind: SurfaceTexture, anisotropy: number): THREE.Texture {
  return surfaceSet(kind, anisotropy).map;
}
