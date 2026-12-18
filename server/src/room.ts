import type { WebSocket } from 'ws';
import {
  Btn,
  INPUT_DT,
  MAX_INPUTS_PER_TICK,
  MELEE_RANGE,
  SERVER_TICK_HZ,
  SNAPSHOT_HZ,
  WEAPONS,
  buildCollisionWorld,
  computeDamage,
  createMoveState,
  createWeaponState,
  currentHeld,
  eyeHeight,
  getMap,
  isBackstab,
  stepMovement,
  stepWeapon,
  traceBullet,
  weaponSpeedMul,
  type AABB,
  type CollisionWorld,
  type GameMap,
  type HitPart,
  type HitTarget,
  type Impact,
  type InputCmd,
  type MoveState,
  type P3,
  type PlayerSnapshot,
  type ServerMsg,
  type Team,
  type WeaponEvent,
  type WeaponId,
  type WeaponState,
  type YouState,
} from '@yazwar/shared';

export const MAX_HP = 100;
export const RESPAWN_SECONDS = 3;
/** Furthest back (ms) the server rewinds targets for a shot. */
const MAX_REWIND_MS = 400;
const HISTORY_MS = 1000;
const DUMMY_COUNT = 4;

/** Default rifle per team until the buy menu (phase 5). */
export const TEAM_PRIMARY: Record<Team, WeaponId> = { saqr: 'raad', aqrab: 'sahm' };

export interface Player {
  id: string;
  /** Small integer id for hit tracing. */
  num: number;
  name: string;
  color: number;
  team: Team;
  /** null for training dummies. */
  socket: WebSocket | null;
  move: MoveState;
  yaw: number;
  pitch: number;
  /** Last applied input seq. */
  ack: number;
  /** Inputs waiting to be simulated. */
  queue: InputCmd[];
  /** Movement-time budget in seconds; prevents a client sending inputs faster than real time. */
  budget: number;
  weapons: WeaponState;
  hp: number;
  armor: number;
  helmet: boolean;
  alive: boolean;
  /** Server time (ms) when a dead player comes back. */
  respawnAt: number;
  kills: number;
  deaths: number;
  /** Server time of the world the client last reported seeing. */
  viewTime: number;
  bot: boolean;
  /** Dummy AI phase. */
  botT: number;
  spawnIndex: number;
}

interface HistoryEntry {
  time: number;
  pos: Map<number, { x: number; y: number; z: number; crouch: boolean; alive: boolean }>;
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
  private readonly solid: AABB[];
  private readonly history: HistoryEntry[] = [];
  /** Clock override for tests. */
  now: () => number = () => Date.now();

  constructor(
    readonly code: string,
    mapId: string,
    private readonly onEmpty: (room: Room) => void,
  ) {
    this.map = getMap(mapId);
    this.world = buildCollisionWorld(this.map);
    this.solid = this.world.boxes;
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

  get humans(): number {
    let n = 0;
    for (const p of this.players.values()) if (!p.bot) n++;
    return n;
  }

  addPlayer(socket: WebSocket | null, name: string, color: number, forceTeam?: Team, bot = false): Player {
    const id = `${bot ? 'b' : 'p'}${this.nextId}`;
    const num = this.nextId++;
    let team: Team;
    if (forceTeam) team = forceTeam;
    else {
      // Temporary auto-balance until the lobby team picker (phase 3). Dummies don't count.
      let saqr = 0;
      let all = 0;
      for (const o of this.players.values()) {
        if (o.bot) continue;
        all++;
        if (o.team === 'saqr') saqr++;
      }
      team = saqr <= all - saqr ? 'saqr' : 'aqrab';
    }
    let sameTeam = 0;
    for (const o of this.players.values()) if (o.team === team) sameTeam++;
    const p: Player = {
      id,
      num,
      name: bot ? name : sanitizeName(name) || `Player ${num}`,
      color: color & 0xffffff,
      team,
      socket,
      move: createMoveState(),
      yaw: 0,
      pitch: 0,
      ack: 0,
      queue: [],
      budget: 0.2,
      weapons: createWeaponState(TEAM_PRIMARY[team]),
      hp: MAX_HP,
      armor: 0,
      helmet: false,
      alive: true,
      respawnAt: 0,
      kills: 0,
      deaths: 0,
      viewTime: this.now(),
      bot,
      botT: num * 1.7,
      spawnIndex: sameTeam,
    };
    this.placeAtSpawn(p);
    this.players.set(id, p);
    if (!bot) this.syncDummies();
    return p;
  }

  removePlayer(id: string): void {
    const p = this.players.get(id);
    this.players.delete(id);
    if (p && !p.bot) this.syncDummies();
    if (this.humans === 0) {
      for (const o of [...this.players.values()]) this.players.delete(o.id);
      this.onEmpty(this);
    }
  }

  /** Training dummies only exist while exactly one human is in the room. */
  private syncDummies(): void {
    const humans = [...this.players.values()].filter((p) => !p.bot);
    const dummies = [...this.players.values()].filter((p) => p.bot);
    if (humans.length === 1) {
      const enemy: Team = humans[0].team === 'saqr' ? 'aqrab' : 'saqr';
      for (const d of dummies) if (d.team !== enemy) this.players.delete(d.id);
      const have = [...this.players.values()].filter((p) => p.bot).length;
      for (let i = have; i < DUMMY_COUNT; i++) this.addPlayer(null, `هدف ${i + 1}`, 0x888888, enemy, true);
    } else for (const d of dummies) this.players.delete(d.id);
  }

  private placeAtSpawn(p: Player): void {
    const list = this.map.spawns[p.team];
    const spawn = list[p.spawnIndex % list.length];
    const crouch = false;
    p.move = createMoveState(spawn.pos[0], spawn.pos[2], spawn.pos[1]);
    p.move.crouch = crouch;
    p.yaw = spawn.yaw;
    p.pitch = 0;
  }

  queueInputs(p: Player, cmds: InputCmd[], vt?: number): void {
    for (const c of cmds) {
      if (c.seq <= p.ack) continue; // duplicate / old
      if (p.queue.length > 60) break; // flood guard
      p.queue.push(c);
    }
    if (vt !== undefined) p.viewTime = vt;
  }

  /** Development teleport (only wired up when YAZWAR_DEBUG=1). */
  teleport(p: Player, x: number, y: number, z: number, yaw: number): void {
    p.move = createMoveState(x, z, y);
    p.yaw = yaw;
  }

  /** Advance the simulation one server tick. Public for tests. */
  update(dt: number): void {
    this.tick++;
    const now = this.now();
    for (const p of this.players.values()) {
      if (!p.alive && now >= p.respawnAt) this.respawn(p);
      if (p.bot) this.botInputs(p, dt);
      // Each input is INPUT_DT of movement. Players earn budget in real time so they cannot speed-hack.
      p.budget = Math.min(p.budget + dt, 0.25);
      let processed = 0;
      while (p.queue.length > 0 && processed < MAX_INPUTS_PER_TICK && p.budget >= INPUT_DT - 1e-6) {
        const cmd = p.queue.shift() as InputCmd;
        p.ack = cmd.seq;
        p.budget -= INPUT_DT;
        processed++;
        if (!p.alive) continue;
        this.applyCmd(p, cmd);
      }
    }
    this.recordHistory(now);
    if (this.tick % this.snapshotEvery === 0) this.broadcastSnapshot();
  }

  private applyCmd(p: Player, cmd: InputCmd): void {
    const pitch = Math.max(-1.55, Math.min(1.55, cmd.pitch));
    const c = pitch === cmd.pitch ? cmd : { ...cmd, pitch };
    stepMovement(p.move, c, INPUT_DT, this.world, weaponSpeedMul(p.weapons));
    p.yaw = c.yaw;
    p.pitch = pitch;
    const events: WeaponEvent[] = [];
    const m = p.move;
    stepWeapon(p.weapons, c, INPUT_DT, { speed: Math.hypot(m.vx, m.vz), onGround: m.onGround, crouch: m.crouch }, events);
    for (const e of events) {
      if (e.type === 'fire') this.fire(p, e.weapon, e.dirs);
      else if (e.type === 'reload' || e.type === 'dry' || e.type === 'switch')
        this.broadcast({ t: 'snd', id: p.id, kind: e.type, weapon: e.weapon }, p);
    }
  }

  private botInputs(p: Player, dt: number): void {
    p.botT += dt;
    // strafe left/right, crouch now and then; face the nearest human
    const phase = Math.floor(p.botT / 1.3);
    let buttons = phase % 2 === 0 ? Btn.Left : Btn.Right;
    if (phase % 5 === 4) buttons = Btn.Crouch;
    if (phase % 7 === 6) buttons |= Btn.Walk;
    let yaw = p.yaw;
    let best = Infinity;
    for (const o of this.players.values()) {
      if (o.bot || !o.alive) continue;
      const dx = o.move.x - p.move.x;
      const dz = o.move.z - p.move.z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        yaw = Math.atan2(-dx, -dz);
      }
    }
    const n = Math.round(dt / INPUT_DT);
    for (let i = 0; i < n; i++) p.queue.push({ seq: p.ack + p.queue.length + 1, buttons, yaw, pitch: 0, slot: 0 });
  }

  private respawn(p: Player): void {
    p.alive = true;
    p.hp = MAX_HP;
    p.armor = 0;
    p.helmet = false;
    const t = p.weapons.t;
    p.weapons = createWeaponState(TEAM_PRIMARY[p.team]);
    // keep the weapon clock continuous so client replays stay in step
    p.weapons.t = t;
    p.weapons.deployUntil = t + 0.5;
    this.placeAtSpawn(p);
  }

  private recordHistory(time: number): void {
    const pos: HistoryEntry['pos'] = new Map();
    for (const p of this.players.values())
      pos.set(p.num, { x: p.move.x, y: p.move.y, z: p.move.z, crouch: p.move.crouch, alive: p.alive });
    this.history.push({ time, pos });
    while (this.history.length > 2 && this.history[0].time < time - HISTORY_MS) this.history.shift();
  }

  /** Player hitboxes as the shooter saw them (lag compensation). */
  private targetsAt(shooter: Player): HitTarget[] {
    const now = this.now();
    const vt = Math.max(now - MAX_REWIND_MS, Math.min(now, shooter.viewTime));
    const h = this.history;
    let a: HistoryEntry | null = null;
    let b: HistoryEntry | null = null;
    for (let i = h.length - 1; i >= 0; i--) {
      if (h[i].time <= vt) {
        a = h[i];
        b = h[i + 1] ?? null;
        break;
      }
    }
    const out: HitTarget[] = [];
    for (const p of this.players.values()) {
      if (p === shooter || !p.alive) continue;
      const pa = a?.pos.get(p.num);
      const pb = b?.pos.get(p.num);
      if (pa && pb && a && b && pa.alive && pb.alive) {
        const k = b.time > a.time ? (vt - a.time) / (b.time - a.time) : 0;
        out.push({
          id: p.num,
          x: pa.x + (pb.x - pa.x) * k,
          y: pa.y + (pb.y - pa.y) * k,
          z: pa.z + (pb.z - pa.z) * k,
          crouch: k < 0.5 ? pa.crouch : pb.crouch,
        });
      } else if (pa && pa.alive) out.push({ id: p.num, x: pa.x, y: pa.y, z: pa.z, crouch: pa.crouch });
      else out.push({ id: p.num, x: p.move.x, y: p.move.y, z: p.move.z, crouch: p.move.crouch });
    }
    return out;
  }

  private fire(p: Player, weapon: WeaponId, dirs: P3[]): void {
    const def = WEAPONS[weapon];
    const o: P3 = [p.move.x, p.move.y + eyeHeight(p.move.crouch), p.move.z];
    const targets = this.targetsAt(p);
    const byNum = new Map<number, Player>();
    for (const q of this.players.values()) byNum.set(q.num, q);
    const skip = (num: number) => {
      const q = byNum.get(num);
      return !q || q.team === p.team; // friendly fire off
    };
    const melee = def.kind === 'melee';
    const range = melee ? MELEE_RANGE : 250;
    const ends: P3[] = [];
    const impacts: Impact[] = [];
    const dealt = new Map<Player, { dmg: number; armor: number; part: HitPart; wall: boolean }>();
    for (const d of dirs) {
      const r = traceBullet(o, d, range, this.solid, targets, melee ? 0 : def.penetration, skip);
      ends.push(r.end);
      if (impacts.length < 16) impacts.push(...r.impacts.slice(0, 16 - impacts.length));
      if (!r.hit) continue;
      const victim = byNum.get(r.hit.id);
      if (!victim || !victim.alive) continue;
      const back = melee && isBackstab(p.yaw, victim.yaw);
      const res = computeDamage(def, r.hit.part, r.hit.dist, victim.armor, victim.helmet, r.hit.factor, back);
      const cur = dealt.get(victim);
      if (cur) {
        cur.dmg += res.health;
        cur.armor += res.armor;
        if (r.hit.part === 'head') cur.part = 'head';
      } else dealt.set(victim, { dmg: res.health, armor: res.armor, part: r.hit.part, wall: r.hit.factor < 1 });
    }
    this.broadcast({ t: 'shot', id: p.id, weapon, o: r3(o), ends: ends.map(r3), impacts: impacts.map(roundImpact) }, p);
    for (const [victim, d] of dealt) this.damage(p, victim, weapon, d.dmg, d.armor, d.part, d.wall);
  }

  /** Apply damage; public so tests can drive it. */
  damage(attacker: Player, victim: Player, weapon: WeaponId, dmg: number, armorLoss: number, part: HitPart, wall: boolean): void {
    if (!victim.alive) return;
    victim.armor = Math.max(0, victim.armor - armorLoss);
    if (victim.armor === 0) victim.helmet = false;
    victim.hp -= dmg;
    const kill = victim.hp <= 0;
    this.send(attacker, { t: 'hit', target: victim.id, dmg, part, kill });
    this.send(victim, { t: 'hurt', dmg, from: r3([attacker.move.x, attacker.move.y + 1.4, attacker.move.z]) });
    if (kill) {
      victim.hp = 0;
      victim.alive = false;
      victim.respawnAt = this.now() + RESPAWN_SECONDS * 1000;
      victim.deaths++;
      attacker.kills++;
      victim.queue.length = 0;
      this.broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, weapon, head: part === 'head', wall });
    }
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
        crouch: p.move.crouch,
        alive: p.alive,
        hp: p.hp,
        weapon: currentHeld(p.weapons).id,
        kills: p.kills,
        deaths: p.deaths,
        bot: p.bot,
        ack: p.ack,
      });
    }
    const head = `{"t":"snap","tick":${this.tick},"time":${this.now()},"players":${JSON.stringify(players)}`;
    const now = this.now();
    for (const p of this.players.values()) {
      if (!p.socket || p.socket.readyState !== p.socket.OPEN) continue;
      const you: YouState = {
        hp: p.hp,
        armor: p.armor,
        helmet: p.helmet,
        alive: p.alive,
        respawn: p.alive ? 0 : Math.max(0, (p.respawnAt - now) / 1000),
        weapons: p.weapons,
      };
      p.socket.send(`${head},"you":${JSON.stringify(you)}}`);
    }
  }

  send(p: Player, msg: ServerMsg): void {
    if (p.socket && p.socket.readyState === p.socket.OPEN) p.socket.send(JSON.stringify(msg));
  }

  broadcast(msg: ServerMsg, except?: Player): void {
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p === except || !p.socket) continue;
      if (p.socket.readyState === p.socket.OPEN) p.socket.send(data);
    }
  }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
const r3 = (v: P3): P3 => [round3(v[0]), round3(v[1]), round3(v[2])];
const roundImpact = (i: Impact): Impact => ({ point: r3(i.point), normal: i.normal });

function sanitizeName(name: string): string {
  return [...name]
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch !== '<' && ch !== '>')
    .join('')
    .trim()
    .slice(0, 16);
}
