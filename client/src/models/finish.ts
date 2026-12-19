import * as THREE from 'three';

/**
 * Realistic surface finish for weapon models: real wood grain, bead-blasted/parkerized metal with fine
 * scratches, and stippled polymer. Applied by swapping the flat materials after a model is built.
 */

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d') as CanvasRenderingContext2D);
  return c;
}

function rnd(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function tex(c: HTMLCanvasElement, srgb: boolean, repeat: [number, number]): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

/** Normal map from a greyscale height canvas. */
function normalFrom(src: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const sd = (src.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, w, h).data;
  return canvas(w, h, (g) => {
    const img = g.createImageData(w, h);
    const H = (x: number, y: number) => sd[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
        const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        const i = (y * w + x) * 4;
        img.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
        img.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
        img.data[i + 2] = (1 / l) * 0.5 * 255 + 127;
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  });
}

let woodSet: { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } | null = null;
function wood() {
  if (woodSet) return woodSet;
  const r = rnd(77);
  // long grain lines along U (the length of the part), with knots and colour variation
  const height = canvas(512, 128, (g) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 70; i++) {
      const y = r() * 128;
      const amp = 2 + r() * 5;
      const freq = 0.004 + r() * 0.01;
      const ph = r() * 10;
      g.strokeStyle =
        r() > 0.5 ? `rgba(40,40,40,${0.15 + r() * 0.25})` : `rgba(200,200,200,${0.1 + r() * 0.2})`;
      g.lineWidth = 0.6 + r() * 1.8;
      g.beginPath();
      for (let x = 0; x <= 512; x += 8) {
        const yy = y + Math.sin(x * freq + ph) * amp;
        if (x === 0) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    }
  });
  const color = canvas(512, 128, (g) => {
    g.drawImage(height, 0, 0);
    g.globalCompositeOperation = 'multiply';
    const grd = g.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0, '#c58a5a');
    grd.addColorStop(0.5, '#b07446');
    grd.addColorStop(1, '#c08455');
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 128);
    g.globalCompositeOperation = 'source-over';
    // darker, worn varnish blotches
    for (let i = 0; i < 12; i++) {
      g.fillStyle = `rgba(60,30,15,${0.05 + r() * 0.1})`;
      g.beginPath();
      g.ellipse(r() * 512, r() * 128, 20 + r() * 60, 8 + r() * 20, 0, 0, Math.PI * 2);
      g.fill();
    }
  });
  const rough = canvas(128, 32, (g) => {
    g.fillStyle = '#7a7a7a';
    g.fillRect(0, 0, 128, 32);
    for (let i = 0; i < 200; i++) {
      g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '0,0,0'},0.15)`;
      g.fillRect(r() * 128, r() * 32, 4, 1);
    }
  });
  woodSet = {
    map: tex(color, true, [3, 1]),
    normal: tex(normalFrom(height, 3), false, [3, 1]),
    rough: tex(rough, false, [3, 1]),
  };
  return woodSet;
}

let metalSet: { normal: THREE.Texture; rough: THREE.Texture } | null = null;
function metal() {
  if (metalSet) return metalSet;
  const r = rnd(1234);
  // bead-blasted grain + fine scratches; roughness varies (handled spots are smoother)
  const height = canvas(256, 256, (g) => {
    const img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 118 + (r() - 0.5) * 40;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.25)`;
      g.lineWidth = 0.5;
      g.beginPath();
      const x = r() * 256;
      const y = r() * 256;
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 8);
      g.stroke();
    }
  });
  const rough = canvas(256, 256, (g) => {
    g.fillStyle = '#8c8c8c';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 30; i++) {
      const grd = g.createRadialGradient(r() * 256, r() * 256, 2, r() * 256, r() * 256, 40 + r() * 60);
      grd.addColorStop(0, 'rgba(60,60,60,0.35)');
      grd.addColorStop(1, 'rgba(60,60,60,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
    }
  });
  metalSet = { normal: tex(normalFrom(height, 1.2), false, [4, 4]), rough: tex(rough, false, [2, 2]) };
  return metalSet;
}

const cache = new Map<THREE.Material, THREE.Material>();

/** Replace flat colour materials of a weapon with finished ones (wood, metal, polymer). */
export function applyWeaponFinish(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    const src = o.material as THREE.MeshStandardMaterial;
    if (
      !src.isMeshStandardMaterial ||
      src.map ||
      src.emissiveIntensity > 1.01 ||
      (src.emissive && src.emissive.getHex() !== 0)
    )
      return;
    let m = cache.get(src);
    if (!m) {
      const hsl = { h: 0, s: 0, l: 0 };
      src.color.getHSL(hsl);
      const hueDeg = hsl.h * 360;
      const isWood = hueDeg > 10 && hueDeg < 45 && hsl.s > 0.4 && hsl.l > 0.12 && hsl.l < 0.5;
      const isBrass = hueDeg > 35 && hueDeg < 55 && hsl.s > 0.4 && hsl.l > 0.35;
      if (isWood) {
        const w = wood();
        m = new THREE.MeshStandardMaterial({
          map: w.map,
          color: src.color.clone().multiplyScalar(1.6),
          normalMap: w.normal,
          normalScale: new THREE.Vector2(0.5, 0.5),
          roughnessMap: w.rough,
          roughness: 0.75,
          metalness: 0,
        });
      } else if (isBrass) {
        m = src;
      } else {
        const mt = metal();
        const metallic = hsl.s < 0.2;
        m = new THREE.MeshStandardMaterial({
          color: metallicTint(src.color, hsl.s < 0.2),
          normalMap: mt.normal,
          normalScale: new THREE.Vector2(metallic ? 0.35 : 0.6, metallic ? 0.35 : 0.6),
          roughnessMap: mt.rough,
          // dark gun metal: satin; coloured polymer (tan/olive/green): matte
          roughness: metallic ? 0.48 : 0.9,
          metalness: metallic ? 0.6 : 0.05,
        });
      }
      cache.set(src, m);
    }
    o.material = m;
  });
}

/** Gun metal: slightly lighter and neutral so it reads as dark steel, not black. */
function metallicTint(c: THREE.Color, metallic: boolean): THREE.Color {
  if (!metallic) return c;
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, Math.min(hsl.s, 0.05), Math.min(Math.max(hsl.l, 0.1), 0.16));
}
