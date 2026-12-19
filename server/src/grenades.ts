import {
  GRENADES,
  GRENADE_GRAVITY,
  THROW_SPEED,
  THROW_SPEED_SOFT,
  WEAPONS,
  eyeHeight,
  rayBox,
  type CollisionWorld,
  type GrenadeId,
  type P3,
  type V3,
  type WeaponId,
} from '@yazwar/shared';
import type { Player, Room } from './room.js';

const R = 0.07;
const RESTITUTION = 0.42;

interface Nade {
  id: number;
  g: GrenadeId;
  owner: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds since thrown. */
  t: number;
  resting: boolean;
  /** Decoy: when the next fake shot plays and what it imitates. */
  nextFake?: number;
  fakeWeapon?: WeaponId;
  /** Decoy active since (s) */
  firing?: number;
}

export interface Smoke {
  id: number;
  x: number;
  y: number;
  z: number;
  until: number;
}

/** Thrown grenades and active smokes in one room. */
export class Grenades {
  private nades: Nade[] = [];
  smokes: Smoke[] = [];
  private nextId = 1;

  constructor(private readonly room: Room) {}

  clear(): void {
    this.nades = [];
    this.smokes = [];
  }

  throw(p: Player, g: GrenadeId, dir: V3, soft: boolean): void {
    const speed = soft ? THROW_SPEED_SOFT : THROW_SPEED;
    const eye = eyeHeight(p.move.crouch);
    const n: Nade = {
      id: this.nextId++,
      g,
      owner: p.id,
      x: p.move.x + dir[0] * 0.4,
      y: p.move.y + eye - 0.1,
      z: p.move.z + dir[2] * 0.4,
      vx: dir[0] * speed + p.move.vx * 0.6,
      vy: dir[1] * speed + 1.5 + p.move.vy * 0.3,
      vz: dir[2] * speed + p.move.vz * 0.6,
      t: 0,
      resting: false,
    };
    // never start inside a wall
    if (this.blocked(this.room.world, n.x, n.y, n.z)) {
      n.x = p.move.x;
      n.z = p.move.z;
    }
    if (g === 'wahm') {
      const w = p.weapons.primary?.id ?? p.weapons.secondary?.id ?? 'sparrow';
      n.fakeWeapon = w;
    }
    this.nades.push(n);
  }

  private blocked(w: CollisionWorld, x: number, y: number, z: number): boolean {
    return w.overlaps(x - R, y - R, z - R, x + R, y + R, z + R);
  }

  update(dt: number): void {
    const w = this.room.world;
    const now = this.room.now();
    for (const n of this.nades) {
      n.t += dt;
      if (!n.resting) {
        const steps = 4;
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
          n.vy -= GRENADE_GRAVITY * h;
          // axis by axis so we know which face we hit
          const nx = n.x + n.vx * h;
          if (this.blocked(w, nx, n.y, n.z)) n.vx = -n.vx * RESTITUTION;
          else n.x = nx;
          const nz = n.z + n.vz * h;
          if (this.blocked(w, n.x, n.y, nz)) n.vz = -n.vz * RESTITUTION;
          else n.z = nz;
          const ny = n.y + n.vy * h;
          if (this.blocked(w, n.x, ny, n.z)) {
            if (n.vy < 0) {
              // floor: bounce and roll with friction
              n.vx *= 0.6;
              n.vz *= 0.6;
            }
            n.vy = -n.vy * RESTITUTION;
            if (Math.abs(n.vy) < 0.8 && Math.hypot(n.vx, n.vz) < 0.4) {
              n.resting = true;
              n.vx = n.vy = n.vz = 0;
              break;
            }
          } else n.y = ny;
          if (n.y < -30) n.t = 99;
        }
      }
      const rules = GRENADES[n.g];
      if (n.g === 'dabab' && (n.resting || n.t >= rules.fuse + 2) && n.t >= 0.6) this.detonate(n, now);
      else if (n.g !== 'dabab' && n.g !== 'wahm' && n.t >= rules.fuse) this.detonate(n, now);
      else if (n.g === 'wahm') this.decoy(n, now);
    }
    this.nades = this.nades.filter((n) => n.t < 90);
    this.smokes = this.smokes.filter((s) => s.until > now);
  }

  private detonate(n: Nade, now: number): void {
    const pos: P3 = [n.x, n.y, n.z];
    n.t = 99;
    this.room.broadcast({ t: 'nade', g: n.g, pos: [r2(pos[0]), r2(pos[1]), r2(pos[2])] });
    const owner = this.room.players.get(n.owner);
    if (n.g === 'rumman') {
      const rad = GRENADES.rumman.radius;
      for (const p of this.room.players.values()) {
        if (!p.alive) continue;
        const target: P3 = [p.move.x, p.move.y + 1.0, p.move.z];
        const d = Math.hypot(target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]);
        if (d > rad || this.lineBlocked(pos, target)) continue;
        if (owner && p.team === owner.team && p !== owner && !this.room.ff) continue;
        const dmg = Math.round(WEAPONS.rumman.damage * (1 - d / rad));
        this.room.blastDamage(owner ?? p, p, dmg, 'rumman');
      }
    } else if (n.g === 'barq') {
      for (const p of this.room.players.values()) {
        if (!p.alive) continue;
        const eye: P3 = [p.move.x, p.move.y + eyeHeight(p.move.crouch), p.move.z];
        const dx = pos[0] - eye[0];
        const dy = pos[1] - eye[1];
        const dz = pos[2] - eye[2];
        const d = Math.hypot(dx, dy, dz);
        if (d > GRENADES.barq.radius || this.lineBlocked(pos, eye)) continue;
        // looking at it blinds longest; behind you only a little
        const cp = Math.cos(p.pitch);
        const fx = -Math.sin(p.yaw) * cp;
        const fy = Math.sin(p.pitch);
        const fz = -Math.cos(p.yaw) * cp;
        const facing = (dx * fx + dy * fy + dz * fz) / Math.max(d, 0.01);
        const base = facing > 0.5 ? 4.2 : facing > 0 ? 2.4 : 0.7;
        const dur = base * Math.max(0.15, 1 - d / GRENADES.barq.radius);
        p.blindUntil = Math.max(p.blindUntil, now + dur * 1000);
        this.room.send(p, { t: 'flash', dur: Math.round(dur * 100) / 100 });
      }
    } else if (n.g === 'dabab') {
      this.smokes.push({ id: n.id, x: n.x, y: n.y, z: n.z, until: now + GRENADES.dabab.duration * 1000 });
    }
  }

  /** Decoy: plays the owner's weapon sound in short random bursts for a while. */
  private decoy(n: Nade, now: number): void {
    if (n.t < GRENADES.wahm.fuse) return;
    if (n.firing === undefined) {
      n.firing = n.t;
      n.nextFake = n.t;
    }
    if (n.t - n.firing > GRENADES.wahm.duration) {
      this.room.broadcast({ t: 'nade', g: 'wahm', pos: [r2(n.x), r2(n.y), r2(n.z)] });
      n.t = 99;
      return;
    }
    if (n.t >= (n.nextFake ?? 0)) {
      const w = n.fakeWeapon ?? 'sparrow';
      this.room.broadcast({
        t: 'shot',
        id: n.owner,
        weapon: w,
        o: [r2(n.x), r2(n.y), r2(n.z)],
        ends: [],
        impacts: [],
      });
      const burst = Math.random() < 0.3;
      n.nextFake = n.t + (burst ? 60 / WEAPONS[w].rpm : 0.35 + Math.random() * 1.1);
    }
    void now;
  }

  private lineBlocked(a: P3, b: P3): boolean {
    const d: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 0.05) return false;
    const dir: P3 = [d[0] / len, d[1] / len, d[2] / len];
    for (const box of this.room.world.boxes) if (rayBox(a, dir, box, len - 0.1)) return true;
    return false;
  }

  /** Is the line of sight between two points hidden by smoke? (for bots) */
  smokeBetween(a: P3, b: P3): boolean {
    for (const s of this.smokes) {
      const r = GRENADES.dabab.radius;
      // distance from the smoke centre to the segment
      const abx = b[0] - a[0];
      const aby = b[1] - a[1];
      const abz = b[2] - a[2];
      const l2 = abx * abx + aby * aby + abz * abz || 1;
      let t = ((s.x - a[0]) * abx + (s.y + 1 - a[1]) * aby + (s.z - a[2]) * abz) / l2;
      t = Math.max(0, Math.min(1, t));
      const px = a[0] + abx * t - s.x;
      const py = a[1] + aby * t - (s.y + 1);
      const pz = a[2] + abz * t - s.z;
      if (px * px + py * py + pz * pz < r * r) return true;
    }
    return false;
  }

  snapshot(): {
    nades: { id: number; g: GrenadeId; x: number; y: number; z: number }[];
    smokes: { id: number; x: number; y: number; z: number; left: number }[];
  } {
    const now = this.room.now();
    return {
      nades: this.nades
        .filter((n) => n.t < 90)
        .map((n) => ({ id: n.id, g: n.g, x: r2(n.x), y: r2(n.y), z: r2(n.z) })),
      smokes: this.smokes.map((s) => ({
        id: s.id,
        x: r2(s.x),
        y: r2(s.y),
        z: r2(s.z),
        left: Math.round((s.until - now) / 100) / 10,
      })),
    };
  }
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}
