import type { WebSocket } from 'ws';
import {
  INPUT_DT,
  MAX_INPUTS_PER_TICK,
  SERVER_TICK_HZ,
  SNAPSHOT_HZ,
  buildCollisionWorld,
  createMoveState,
  getMap,
  stepMovement,
  type CollisionWorld,
  type GameMap,
  type InputCmd,
  type MoveState,
  type PlayerSnapshot,
  type ServerMsg,
  type SnapshotMsg,
  type Team,
} from '@yazwar/shared';

export interface Player {
  id: string;
  name: string;
  color: number;
  team: Team;
  socket: WebSocket;
  move: MoveState;
  yaw: number;
  pitch: number;
  /** Last applied input seq. */
  ack: number;
  /** Inputs waiting to be simulated. */
  queue: InputCmd[];
  /** Movement-time budget in seconds; prevents a client sending inputs faster than real time. */
  budget: number;
}

/** One game room: owns its players and runs the authoritative simulation. */
export class Room {
  readonly players = new Map<string, Player>();
  private tick = 0;
  private timer: NodeJS.Timeout | null = null;
  private readonly snapshotEvery = Math.max(1, Math.round(SERVER_TICK_HZ / SNAPSHOT_HZ));
  private nextId = 1;
  readonly map: GameMap;
  readonly world: CollisionWorld;

  constructor(
    readonly code: string,
    mapId: string,
    private readonly onEmpty: (room: Room) => void,
  ) {
    this.map = getMap(mapId);
    this.world = buildCollisionWorld(this.map);
  }

  start(): void {
    const intervalMs = 1000 / SERVER_TICK_HZ;
    let last = performance.now();
    let acc = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      acc += now - last;
      last = now;
      // catch up if the event loop was late, but never spiral
      let steps = 0;
      while (acc >= intervalMs && steps < 5) {
        this.update(intervalMs / 1000);
        acc -= intervalMs;
        steps++;
      }
      if (steps === 5) acc = 0;
    }, intervalMs / 2);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  addPlayer(socket: WebSocket, name: string, color: number): Player {
    const id = `p${this.nextId++}`;
    // Temporary auto-balance until the lobby team picker (phase 3).
    let saqr = 0;
    for (const o of this.players.values()) if (o.team === 'saqr') saqr++;
    const team: Team = saqr <= this.players.size - saqr ? 'saqr' : 'aqrab';
    let sameTeam = 0;
    for (const o of this.players.values()) if (o.team === team) sameTeam++;
    const spawn = this.map.spawns[team][sameTeam % this.map.spawns[team].length];
    const p: Player = {
      id,
      name: sanitizeName(name) || `Player ${this.nextId - 1}`,
      color: color & 0xffffff,
      team,
      socket,
      move: createMoveState(spawn.pos[0], spawn.pos[2], spawn.pos[1]),
      yaw: spawn.yaw,
      pitch: 0,
      ack: 0,
      queue: [],
      budget: 0.2,
    };
    this.players.set(id, p);
    return p;
  }

  removePlayer(id: string): void {
    this.players.delete(id);
    if (this.players.size === 0) this.onEmpty(this);
  }

  queueInputs(p: Player, cmds: InputCmd[]): void {
    for (const c of cmds) {
      if (c.seq <= p.ack) continue; // duplicate / old
      if (p.queue.length > 60) break; // flood guard
      p.queue.push(c);
    }
  }

  private update(dt: number): void {
    this.tick++;
    for (const p of this.players.values()) {
      // Each input is INPUT_DT of movement. Players earn budget in real time so they cannot speed-hack.
      p.budget = Math.min(p.budget + dt, 0.25);
      let processed = 0;
      while (p.queue.length > 0 && processed < MAX_INPUTS_PER_TICK && p.budget >= INPUT_DT - 1e-6) {
        const cmd = p.queue.shift() as InputCmd;
        stepMovement(p.move, cmd, INPUT_DT, this.world);
        p.yaw = cmd.yaw;
        p.pitch = Math.max(-1.55, Math.min(1.55, cmd.pitch));
        p.ack = cmd.seq;
        p.budget -= INPUT_DT;
        processed++;
      }
    }
    if (this.tick % this.snapshotEvery === 0) this.broadcastSnapshot();
  }

  private broadcastSnapshot(): void {
    const players: PlayerSnapshot[] = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id,
        name: p.name,
        color: p.color,
        team: p.team,
        x: round3(p.move.x),
        y: round3(p.move.y),
        z: round3(p.move.z),
        vx: round3(p.move.vx),
        vy: round3(p.move.vy),
        vz: round3(p.move.vz),
        yaw: round3(p.yaw),
        pitch: round3(p.pitch),
        onGround: p.move.onGround,
        ack: p.ack,
      });
    }
    const msg: SnapshotMsg = { t: 'snap', tick: this.tick, time: Date.now(), players };
    this.broadcast(msg);
  }

  broadcast(msg: ServerMsg): void {
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.socket.readyState === p.socket.OPEN) p.socket.send(data);
    }
  }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function sanitizeName(name: string): string {
  return [...name]
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch !== '<' && ch !== '>')
    .join('')
    .trim()
    .slice(0, 16);
}
