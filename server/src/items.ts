import { Btn, WEAPONS, type Held, type WeaponSlot } from '@yazwar/shared';
import type { Player, Room } from './room.js';

/** Weapons lying on the ground: dropped with G or by players who died. */
export interface GroundItem {
  id: number;
  weapon: Held;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  resting: boolean;
  /** Server time it appeared (for despawning and the drop cooldown). */
  born: number;
  /** Who dropped it (can't pick it straight back up). */
  by: string;
}

const AUTO_PICKUP = 1.1;
const USE_PICKUP = 1.8;
const MAX_ITEMS = 40;

export class GroundItems {
  items: GroundItem[] = [];
  private nextId = 1;
  /** Previous buttons per player, for G/E edge detection. */
  private prev = new Map<string, number>();

  constructor(private readonly room: Room) {}

  clear(): void {
    this.items = [];
  }

  /** Throw a weapon out of a player's hands (G or death). */
  drop(p: Player, slot: 'primary' | 'secondary', toss: boolean): void {
    const ws = p.weapons;
    const h = ws[slot];
    if (!h) return;
    ws[slot] = null;
    if (ws.cur === slot) {
      ws.cur = slot === 'primary' && ws.secondary ? 'secondary' : 'melee';
      ws.deployUntil =
        ws.t + WEAPONS[ws.cur === 'melee' ? 'khanjar' : (ws.secondary?.id ?? 'khanjar')].deployTime;
      ws.reloadUntil = 0;
      ws.scoped = false;
    }
    if (ws.last === slot) ws.last = 'melee';
    const cp = Math.cos(p.pitch);
    const speed = toss ? 4 : 1;
    this.items.push({
      id: this.nextId++,
      weapon: { ...h },
      x: p.move.x - Math.sin(p.yaw) * 0.4,
      y: p.move.y + 1.2,
      z: p.move.z - Math.cos(p.yaw) * 0.4,
      vx: -Math.sin(p.yaw) * cp * speed + p.move.vx * 0.5,
      vy: toss ? 2.5 : 0.5,
      vz: -Math.cos(p.yaw) * cp * speed + p.move.vz * 0.5,
      resting: false,
      born: this.room.now(),
      by: p.id,
    });
    if (this.items.length > MAX_ITEMS) this.items.shift();
  }

  /** A dead player drops their best gun. */
  dropOnDeath(p: Player): void {
    if (p.weapons.primary) this.drop(p, 'primary', false);
    else if (p.weapons.secondary && p.weapons.secondary.id !== 'sparrow') this.drop(p, 'secondary', false);
  }

  /** Per-command: G drops the held gun (or the Core), E swaps with a gun on the floor. */
  input(p: Player, buttons: number): void {
    const prev = this.prev.get(p.id) ?? 0;
    this.prev.set(p.id, buttons);
    const pressed = buttons & ~prev;
    if (pressed & Btn.Drop) {
      const cur = p.weapons.cur;
      if (cur === 'primary' || cur === 'secondary') this.drop(p, cur, true);
      else if (this.room.match?.core.carrier === p.id) this.room.match.drop(p);
    }
    if (pressed & Btn.Use) this.tryPickup(p, true);
  }

  private tryPickup(p: Player, use: boolean): void {
    const now = this.room.now();
    let best: GroundItem | null = null;
    let bd = Infinity;
    for (const it of this.items) {
      if (it.by === p.id && now - it.born < 1500) continue;
      const d = Math.hypot(it.x - p.move.x, it.z - p.move.z);
      if (Math.abs(it.y - p.move.y) > 1.6) continue;
      const slot = WEAPONS[it.weapon.id].slot as WeaponSlot;
      if (slot !== 'primary' && slot !== 'secondary') continue;
      const empty = !p.weapons[slot];
      if (use ? d < USE_PICKUP : d < AUTO_PICKUP && empty) {
        if (d < bd) {
          bd = d;
          best = it;
        }
      }
    }
    if (!best) return;
    const slot = WEAPONS[best.weapon.id].slot as 'primary' | 'secondary';
    if (p.weapons[slot]) this.drop(p, slot, false); // swap
    this.items = this.items.filter((i) => i !== best);
    const ws = p.weapons;
    ws[slot] = { ...best.weapon };
    if (use || ws.cur === 'melee') {
      ws.last = ws.cur;
      ws.cur = slot;
      ws.deployUntil = ws.t + WEAPONS[best.weapon.id].deployTime;
      ws.reloadUntil = 0;
    }
    this.room.send(p, { t: 'snd', id: p.id, kind: 'switch', weapon: best.weapon.id });
  }

  update(dt: number): void {
    const w = this.room.world;
    const now = this.room.now();
    for (const it of this.items) {
      if (it.resting) continue;
      it.vy -= 16 * dt;
      const nx = it.x + it.vx * dt;
      const nz = it.z + it.vz * dt;
      if (!w.overlaps(nx - 0.1, it.y, nz - 0.1, nx + 0.1, it.y + 0.1, nz + 0.1)) {
        it.x = nx;
        it.z = nz;
      } else {
        it.vx = it.vz = 0;
      }
      const ny = it.y + it.vy * dt;
      const floor = w.maxTop(it.x - 0.1, ny - 0.05, it.z - 0.1, it.x + 0.1, it.y + 0.05, it.z + 0.1);
      if (it.vy <= 0 && floor !== -Infinity && ny <= floor + 0.04) {
        it.y = floor + 0.04;
        it.resting = true;
      } else it.y = ny;
      if (it.y < -30) it.born = 0;
    }
    // walking over a gun picks it up when that slot is empty
    for (const p of this.room.players.values()) if (p.alive) this.tryPickup(p, false);
    // in the lobby, items vanish after a while
    if (!this.room.match) this.items = this.items.filter((i) => now - i.born < 30000);
    this.items = this.items.filter((i) => i.born !== 0);
  }

  snapshot(): { id: number; w: string; x: number; y: number; z: number }[] {
    return this.items.map((i) => ({ id: i.id, w: i.weapon.id, x: r2(i.x), y: r2(i.y), z: r2(i.z) }));
  }
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}
