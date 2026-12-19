import type { GameMap, Team } from '@yazwar/shared';
import { TEAM_COLORS } from '../players';

const SIZE = 190;
const RANGE = 55; // metres across the radar
const IMG = 600;

/** Top-left radar: map from above, turning with you; teammates, sites, the Core. */
export class Radar {
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private img = document.createElement('canvas');
  private half = 50;

  constructor() {
    this.canvas.id = 'radar';
    this.canvas.width = this.canvas.height = SIZE * 2;
    this.canvas.style.width = this.canvas.style.height = `${SIZE}px`;
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    document.getElementById('hud')?.appendChild(this.canvas);
  }

  /** Pre-render the map from above (walls light, floors dark, higher = lighter). */
  setMap(map: GameMap): void {
    this.half = map.half;
    this.img.width = this.img.height = IMG;
    const g = this.img.getContext('2d') as CanvasRenderingContext2D;
    const k = IMG / (map.half * 2);
    const tx = (x: number) => (x + map.half) * k;
    g.fillStyle = '#0b0e13';
    g.fillRect(0, 0, IMG, IMG);
    const boxes = map.boxes.filter((b) => b.collide).sort((a, b) => a.max[1] - b.max[1]);
    for (const b of boxes) {
      const h = b.max[1] - b.min[1];
      const top = b.max[1];
      // walls are tall and thin; thick slabs are floors (shaded by height)
      const wall = h > 1.6 && Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2]) < 2.5;
      const l = wall ? 64 : Math.max(14, Math.min(38, 20 + top * 3));
      g.fillStyle = `hsl(215, 12%, ${l}%)`;
      g.fillRect(
        tx(b.min[0]),
        tx(b.min[2]),
        Math.max(1, (b.max[0] - b.min[0]) * k),
        Math.max(1, (b.max[2] - b.min[2]) * k),
      );
    }
    for (const [id, z] of [
      ['A', map.sites.A],
      ['B', map.sites.B],
    ] as const) {
      g.fillStyle = 'rgba(255,90,60,0.18)';
      g.strokeStyle = 'rgba(255,120,90,0.8)';
      g.lineWidth = 2;
      const x0 = tx(z.min[0]);
      const y0 = tx(z.min[2]);
      const w = (z.max[0] - z.min[0]) * k;
      const hh = (z.max[2] - z.min[2]) * k;
      g.fillRect(x0, y0, w, hh);
      g.strokeRect(x0, y0, w, hh);
      g.fillStyle = '#ffb199';
      g.font = 'bold 34px system-ui';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(id, x0 + w / 2, y0 + hh / 2);
    }
  }

  draw(
    self: { x: number; z: number; yaw: number },
    team: Team | null,
    mates: { x: number; z: number; alive: boolean }[],
    core: { x: number; z: number; planted: boolean } | null,
    visible: boolean,
  ): void {
    this.canvas.style.display = visible ? '' : 'none';
    if (!visible) return;
    const c = this.ctx;
    const S = SIZE * 2;
    const scale = S / RANGE; // px per metre
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath();
    c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#05070a';
    c.fillRect(0, 0, S, S);
    c.translate(S / 2, S / 2);
    c.rotate(self.yaw);
    // map image: world (x, z) -> radar, -Z is up when facing yaw 0
    const k = IMG / (this.half * 2);
    c.globalAlpha = 0.95;
    c.drawImage(
      this.img,
      (-self.x - this.half) * scale,
      (-self.z - this.half) * scale,
      (IMG / k) * scale,
      (IMG / k) * scale,
    );
    c.globalAlpha = 1;
    const dot = (x: number, z: number, color: string, r: number) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc((x - self.x) * scale, (z - self.z) * scale, r, 0, Math.PI * 2);
      c.fill();
    };
    const tc = team ? TEAM_COLORS[team] : '#fff';
    for (const m of mates) dot(m.x, m.z, m.alive ? tc : '#555', 7);
    if (core) {
      const blink = !core.planted || Math.floor(performance.now() / 300) % 2 === 0;
      if (blink) dot(core.x, core.z, '#ff4030', 9);
    }
    c.restore();
    // self arrow (always pointing up)
    c.fillStyle = '#fff';
    c.beginPath();
    c.moveTo(S / 2, S / 2 - 14);
    c.lineTo(S / 2 - 9, S / 2 + 10);
    c.lineTo(S / 2 + 9, S / 2 + 10);
    c.closePath();
    c.fill();
    c.strokeStyle = '#ffffff55';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
    c.stroke();
  }
}
