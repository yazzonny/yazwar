#!/usr/bin/env python3
"""
Turn a photo texture into a game-ready, tileable PBR set (used for the Canva-generated surfaces).

Usage: python3 scripts/process-texture.py <photo> <kind> [--normal 3.0] [--contrast 1.0]

Writes client/public/tex/<kind>_c.jpg (greyscale albedo; the map colour tints it in the game),
<kind>_n.jpg (normal map from the photo's fine height detail) and <kind>_r.jpg (roughness).

Seams: the photo is blended with a copy shifted by half its size, using the shifted copy near the
edges, so the result wraps around without a visible line.
"""
import argparse
import os

import numpy as np
from PIL import Image, ImageFilter

SIZE = 1024
OUT = os.path.join(os.path.dirname(__file__), '..', 'client', 'public', 'tex')


def make_seamless(a: np.ndarray, edge: float = 0.18) -> np.ndarray:
    n = a.shape[0]
    rolled = np.roll(np.roll(a, n // 2, axis=0), n // 2, axis=1)
    t = np.linspace(0, 1, n)
    d = np.minimum(t, 1 - t)  # 0 at the borders, 0.5 in the middle
    w1 = np.clip(d / edge, 0, 1)
    w1 = w1 * w1 * (3 - 2 * w1)  # smoothstep
    w = np.minimum.outer(w1, w1)
    if a.ndim == 3:
        w = w[..., None]
    return a * w + rolled * (1 - w)


def blur(a: np.ndarray, radius: float) -> np.ndarray:
    # wrap-around blur: tile 3x3, blur, cut the middle
    n = a.shape[0]
    big = np.tile(a, (3, 3))
    img = Image.fromarray(np.clip(big * 255, 0, 255).astype(np.uint8))
    out = np.asarray(img.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32) / 255
    return out[n : 2 * n, n : 2 * n]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('photo')
    ap.add_argument('kind')
    ap.add_argument('--normal', type=float, default=3.0)
    ap.add_argument('--contrast', type=float, default=1.0)
    ap.add_argument('--mean', type=float, default=0.8)
    ap.add_argument('--seam', type=float, default=1.4)
    ap.add_argument('--grain', type=float, default=0.6)
    args = ap.parse_args()

    im = Image.open(args.photo).convert('RGB')
    s = min(im.size)
    src_size = s
    im = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2))
    im = im.resize((SIZE, SIZE), Image.LANCZOS)
    rgb = np.asarray(im, dtype=np.float32) / 255
    # Canva usually returns a tile that already wraps: only blend the edges when it does not
    g = np.asarray(Image.open(args.photo).convert('L'), dtype=np.float32) / 255  # measure at source size
    wrap = (abs(g[:, 0] - g[:, -1]).mean() + abs(g[0] - g[-1]).mean()) / 2
    inner = (abs(g[:, 0] - g[:, 1]).mean() + abs(g[0] - g[1]).mean()) / 2 + 1e-6
    if wrap / inner > args.seam:
        rgb = make_seamless(rgb, 0.12)
        print(f'  edges blended (seam ratio {wrap / inner:.2f})')
    lum = rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722
    if src_size < SIZE * 0.6:
        # small source (a preview): add fine, tileable grain so the upscaled photo does not look soft
        rng = np.random.default_rng(len(args.kind))
        grain = rng.random((SIZE, SIZE)).astype(np.float32)
        grain = blur(grain, 0.8) - blur(grain, 6)
        lum = lum + grain * args.grain

    # flatten very large light changes (baked lighting in the photo), keep the detail
    low = blur(lum, 96)
    detail = lum - low + low.mean()
    std = detail.std() + 1e-6
    albedo = args.mean + (detail - detail.mean()) * (0.14 / std) * args.contrast
    albedo = np.clip(albedo, 0.05, 1)

    # height = fine detail only, so the normal map shows cracks and grain rather than lighting
    height = blur(lum, 1.2) - blur(lum, 24)
    gx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    gy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    k = args.normal * (SIZE / 256)
    nx, ny, nz = -gx * k, gy * k, np.ones_like(gx)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    normal = np.stack([nx / ln, ny / ln, nz / ln], axis=-1) * 0.5 + 0.5

    # roughness: darker cracks and stains rougher; the game multiplies this by the material roughness
    rough = np.clip(0.55 + (detail.mean() - detail) * (0.12 / std) * 0.5, 0.42, 0.95)

    os.makedirs(OUT, exist_ok=True)
    save = lambda a, name, size: Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8)).resize(
        (size, size), Image.LANCZOS
    ).save(os.path.join(OUT, f'{args.kind}_{name}.jpg'), quality=86, optimize=True)
    save(albedo, 'c', SIZE)
    save(normal, 'n', SIZE)
    save(rough, 'r', 512)
    print(args.kind, 'ok', src_size, f'albedo mean {albedo.mean():.2f}')


if __name__ == '__main__':
    main()
