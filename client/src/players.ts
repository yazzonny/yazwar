import * as THREE from 'three';
import {
  INTERP_DELAY_MS,
  PLAYER_HEIGHT,
  type PlayerSnapshot,
  type Team,
  type WeaponId,
} from '@yazwar/shared';
import { CharacterModel } from './models/character';
import { modelFor } from './models/weapons';

interface Sample {
  time: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export const TEAM_COLORS: Record<Team, string> = { saqr: '#e8a33d', aqrab: '#4fa8f0' };

/** A remote player rendered as their team character with a name tag, interpolated between snapshots. */
export class RemotePlayer {
  readonly group = new THREE.Group();
  private samples: Sample[] = [];
  readonly model: CharacterModel;
  private tag: THREE.Sprite;
  private lastX = 0;
  private lastZ = 0;
  speed = 0;
  crouch = false;
  alive = true;
  weapon: WeaponId = 'raad';
  /** Distance walked since the last footstep sound. */
  stepAcc = 0;
  /** Numeric id for client-side hit tracing. */
  readonly num: number;

  constructor(
    readonly id: string,
    public name: string,
    readonly team: Team,
  ) {
    this.model = new CharacterModel(team);
    this.group.add(this.model.root);
    this.tag = makeNameTag(name, TEAM_COLORS[team]);
    this.group.add(this.tag);
    this.num = ++numCounter;
  }

  push(s: PlayerSnapshot, time: number): void {
    this.samples.push({ time, x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch });
    if (this.samples.length > 30) this.samples.shift();
    if (s.weapon !== this.weapon) {
      this.weapon = s.weapon;
      this.model.setWeapon(modelFor(s.weapon));
    }
    this.crouch = s.crouch;
    this.model.setCrouch(s.crouch);
    if (s.alive !== this.alive) {
      this.alive = s.alive;
      this.model.setDead(!s.alive);
      this.tag.visible = s.alive;
      if (s.alive) this.samples = [this.samples[this.samples.length - 1]]; // respawn: no sliding across the map
    }
  }

  update(renderTime: number): void {
    const s = this.samples;
    if (s.length === 0) return;
    let a = s[0];
    let b = s[s.length - 1];
    if (renderTime <= a.time) b = a;
    else if (renderTime >= b.time) a = b;
    else {
      for (let i = 0; i < s.length - 1; i++) {
        if (s[i].time <= renderTime && s[i + 1].time >= renderTime) {
          a = s[i];
          b = s[i + 1];
          break;
        }
      }
    }
    const span = b.time - a.time;
    const t = span > 0 ? (renderTime - a.time) / span : 0;
    this.group.position.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    this.group.rotation.y = lerpAngle(a.yaw, b.yaw, t);
    this.pitch = a.pitch + (b.pitch - a.pitch) * t;
    this.model.setAim(this.pitch);
  }

  /** Interpolated view pitch (for spectating). */
  pitch = 0;

  /** Name tags: only teammates during a match (enemies' names would give away their position). */
  setTagVisible(on: boolean): void {
    this.tag.visible = on && this.alive;
  }

  animate(dt: number): void {
    const p = this.group.position;
    if (dt > 0) {
      const v = Math.hypot(p.x - this.lastX, p.z - this.lastZ) / dt;
      this.speed += (Math.min(v, 8) - this.speed) * Math.min(1, dt * 10);
    }
    this.lastX = p.x;
    this.lastZ = p.z;
    this.model.animate(this.speed, dt);
  }

  dispose(): void {
    this.group.traverse((o) => {
      // Character meshes share cached geometry/materials; only the name tag owns its resources.
      if (o instanceof THREE.Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
  }
}

let numCounter = 0;

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function makeNameTag(name: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(0, 8, 256, 48);
  g.fillStyle = color;
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true }));
  sprite.scale.set(1.6, 0.4, 1);
  sprite.position.y = PLAYER_HEIGHT + 0.45;
  return sprite;
}

/** Tracks all remote players and server clock offset for interpolation. */
export class RemotePlayers {
  private map = new Map<string, RemotePlayer>();
  /** Estimated (serverTime - localTime) in ms. */
  private clockOffset: number | null = null;

  constructor(private readonly scene: THREE.Scene) {}

  ingest(players: PlayerSnapshot[], serverTime: number, selfId: string): void {
    // offset = clock difference minus this snapshot's network delay, so the LARGEST offset seen is the
    // least-delayed snapshot. Keep that, and let it sink slowly (2 ms per snapshot) to follow clock drift.
    const offset = serverTime - Date.now();
    this.clockOffset = this.clockOffset === null ? offset : Math.max(offset, this.clockOffset - 2);

    const seen = new Set<string>();
    for (const p of players) {
      if (p.id === selfId) continue;
      seen.add(p.id);
      let rp = this.map.get(p.id);
      if (!rp) {
        rp = new RemotePlayer(p.id, p.name, p.team);
        this.map.set(p.id, rp);
        this.scene.add(rp.group);
      }
      rp.push(p, serverTime);
    }
    for (const [id, rp] of this.map) {
      if (!seen.has(id)) {
        this.scene.remove(rp.group);
        rp.dispose();
        this.map.delete(id);
      }
    }
  }

  update(dt: number): void {
    if (this.clockOffset === null) return;
    const renderTime = Date.now() + this.clockOffset - INTERP_DELAY_MS;
    for (const rp of this.map.values()) {
      rp.update(renderTime);
      rp.animate(dt);
    }
  }

  get(id: string): RemotePlayer | undefined {
    return this.map.get(id);
  }

  all(): IterableIterator<RemotePlayer> {
    return this.map.values();
  }

  /** Server clock estimate (ms) of the world being displayed. */
  viewTime(): number | undefined {
    return this.clockOffset === null ? undefined : Date.now() + this.clockOffset - INTERP_DELAY_MS;
  }

  ids(): string[] {
    return [...this.map.keys()];
  }

  positions(): Record<string, { x: number; z: number }> {
    const out: Record<string, { x: number; z: number }> = {};
    for (const [id, rp] of this.map) out[id] = { x: rp.group.position.x, z: rp.group.position.z };
    return out;
  }
}
