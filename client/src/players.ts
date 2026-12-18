import * as THREE from 'three';
import { INTERP_DELAY_MS, PLAYER_HEIGHT, type PlayerSnapshot } from '@yazwar/shared';

interface Sample {
  time: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** A remote player rendered as a coloured cube with a name tag, interpolated between snapshots. */
class RemotePlayer {
  readonly group = new THREE.Group();
  private samples: Sample[] = [];
  private body: THREE.Mesh;

  constructor(
    readonly id: string,
    public name: string,
    color: number,
  ) {
    this.body = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, PLAYER_HEIGHT, 0.8),
      new THREE.MeshLambertMaterial({ color, flatShading: true }),
    );
    this.body.position.y = PLAYER_HEIGHT / 2;
    this.group.add(this.body);
    // "visor" so you can tell which way they face
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.18, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x111111 }),
    );
    visor.position.set(0, 1.55, -0.42);
    this.group.add(visor);
    this.group.add(makeNameTag(name));
  }

  push(s: PlayerSnapshot, time: number): void {
    this.samples.push({ time, x: s.x, y: s.y, z: s.z, yaw: s.yaw });
    if (this.samples.length > 30) this.samples.shift();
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
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        const m = o.material as THREE.Material & { map?: THREE.Texture | null };
        m.map?.dispose();
        m.dispose();
      }
    });
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function makeNameTag(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(0, 8, 256, 48);
  g.fillStyle = '#fff';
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
    const offset = serverTime - Date.now();
    // Track the smallest offset seen (least network delay), drifting slowly to follow clock changes.
    this.clockOffset = this.clockOffset === null ? offset : Math.min(offset, this.clockOffset + 2);

    const seen = new Set<string>();
    for (const p of players) {
      if (p.id === selfId) continue;
      seen.add(p.id);
      let rp = this.map.get(p.id);
      if (!rp) {
        rp = new RemotePlayer(p.id, p.name, p.color);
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

  update(): void {
    if (this.clockOffset === null) return;
    const renderTime = Date.now() + this.clockOffset - INTERP_DELAY_MS;
    for (const rp of this.map.values()) rp.update(renderTime);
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
