import type { WebSocket } from 'ws';
import { randomBytes } from 'node:crypto';
import { Match } from './match.js';
import { Grenades } from './grenades.js';
import { GroundItems } from './items.js';
import { BOT_NAMES, BotAI } from './bots.js';
import {
  type BotLevel,
  Btn,
  INPUT_DT,
  INTERP_DELAY_MS,
  MAX_PLAYERS_PER_TEAM,
  MAX_REWIND_MS,
  RECONNECT_SECONDS,
  isMapId,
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
  type ClientMsg,
  type InputCmd,
  type LobbyMsg,
  type MoveState,
  type P3,
  type PlayerSnapshot,
  type ServerMsg,
  type Team,
  type WeaponEvent,
  type WeaponId,
  type WeaponState,
  type YouState,
  type BoardRow,
  type MapZone,
  held,
  clampMoney,
  isGrenadeId,
  giveGrenade,
  FROZEN_BUTTONS,
} from '@yazwar/shared';

export const MAX_HP = 100;
export const RESPAWN_SECONDS = 3;
const HISTORY_MS = 1000;

const DUMMY_COUNT = 4;

/** Rifle each team warms up with in the lobby (in a match you buy your weapons). */
export const TEAM_PRIMARY: Record<Team, WeaponId> = { saqr: 'raad', aqrab: 'sahm' };

/** Equipment prices (weapons use their table price). */
export const GEAR_PRICES: Record<string, number> = { vest: 650, vesthelm: 1000, kit: 400 };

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
  /** Training dummy (only in a lone player's lobby). Real bots arrive in phase 7. */
  dummy: boolean;
  /** Dummy AI phase. */
  botT: number;
  spawnIndex: number;
  /** Secret to reclaim this slot after a disconnect. */
  token: string;
  ready: boolean;
  connected: boolean;
  /** Server time of the disconnect (when `connected` is false). */
  disconnectedAt: number;
  /** Client-reported round trip (ms). */
  ping: number;
  /** Chat flood guard: timestamps of recent messages. */
  chatTimes: number[];
  money: number;
  mvps: number;
  /** Kills (and plants/defuses) this round, for the round MVP. */
  roundKills: number;
  /** Defuse kit (defenders). */
  kit: boolean;
  /** Buttons of the last applied input (plant/defuse read Use from here). */
  lastButtons: number;
  /** Blinded by a flash until this server time. */
  blindUntil: number;
}

export interface RoomOptions {
  map: string;
  password?: string;
  practice?: boolean;
}

export type JoinResult = { ok: true; player: Player } | { ok: false; error: string };

interface HistoryEntry {
  time: number;
  pos: Map<number, { x: number; y: number; z: number; yaw: number; crouch: boolean; alive: boolean }>;
}

/** One game room: owns its players and runs the authoritative simulation. */
export class Room {
  readonly players = new Map<string, Player>();
  private tick = 0;
  private timer: NodeJS.Timeout | null = null;
  private readonly snapshotEvery = Math.max(1, Math.round(SERVER_TICK_HZ / SNAPSHOT_HZ));
  /** True while start()'s loop runs several ticks in a row; snapshots wait for the last one. */
  private batching = false;
  private snapshotDue = false;
  private nextId = 1;
  map: GameMap;
  world: CollisionWorld;
  private solid: AABB[];
  hostId = '';
  ff = false;
  password = '';
  readonly practice: boolean;
  phase: 'lobby' | 'match' = 'lobby';
  match: Match | null = null;
  readonly grenades = new Grenades(this);
  readonly items = new GroundItems(this);
  readonly botAI = new BotAI(this);
  /** Bot difficulty, chosen by the host in the lobby. */
  botLevel: BotLevel = 'normal';
  private autoStartAt = 0;
  private botNameIdx = 0;
  private lastBoard = 0;
  private errors = 0;
  private readonly banned = new Set<string>();
  private lobbyDirty = true;
  private readonly history: HistoryEntry[] = [];
  /** Clock override for tests. */
  now: () => number = () => Date.now();

  constructor(
    readonly code: string,
    opts: RoomOptions,
    private readonly onEmpty: (room: Room) => void,
  ) {
    this.map = getMap(opts.map);
    this.world = buildCollisionWorld(this.map);
    this.solid = this.world.boxes;
    this.password = opts.password ?? '';
    this.practice = opts.practice ?? false;
  }

  private setMap(id: string): void {
    if (!isMapId(id) || id === this.map.id) return;
    this.map = getMap(id);
    this.world = buildCollisionWorld(this.map);
    this.solid = this.world.boxes;
    this.history.length = 0;
    for (const p of this.players.values()) this.placeAtSpawn(p);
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
      this.batching = true;
      this.snapshotDue = false;
      while (acc >= intervalMs && steps < 5) {
        try {
          this.update(intervalMs / 1000);
          this.errors = Math.max(0, this.errors - 0.01);
        } catch (e) {
          // one bad tick must not crash the server; a room that keeps failing is closed
          this.errors++;
          console.error(`[room ${this.code}] tick error:`, e);
          if (this.errors > 20) {
            console.error(`[room ${this.code}] too many errors, closing the room`);
            this.broadcast({ t: 'error', message: 'room_crashed' });
            this.batching = false;
            this.onEmpty(this);
            return;
          }
        }
        acc -= intervalMs;
        steps++;
      }
      this.batching = false;
      if (this.snapshotDue) {
        this.snapshotDue = false;
        try {
          this.broadcastSnapshot();
        } catch (e) {
          console.error(`[room ${this.code}] snapshot error:`, e);
        }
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

  /** Players that occupy a team slot (humans and bots, not training dummies). */
  teamCount(team: Team): number {
    let n = 0;
    for (const p of this.players.values()) if (p.team === team && !p.dummy) n++;
    return n;
  }

  /** A new human joining: checks password, ban, room size, then picks the emptier team. */
  join(socket: WebSocket | null, name: string, color: number, password = ''): JoinResult {
    if (this.password && password !== this.password) return { ok: false, error: 'bad_password' };
    let team: Team | null = null;
    const s = this.teamCount('saqr');
    const a = this.teamCount('aqrab');
    if (s < MAX_PLAYERS_PER_TEAM || a < MAX_PLAYERS_PER_TEAM)
      team = s <= a && s < MAX_PLAYERS_PER_TEAM ? 'saqr' : 'aqrab';
    if (!team) {
      // full of bots? a bot gives its slot to the human
      const bot = [...this.players.values()].reverse().find((o) => o.bot && !o.dummy);
      if (!bot) return { ok: false, error: 'room_full' };
      team = bot.team;
      this.removePlayer(bot.id);
    }
    const p = this.addPlayer(socket, name, color, team);
    if (!this.hostId) this.hostId = p.id;
    if (this.practice && this.humans === 1 && !this.match) {
      // practice: fill both teams to 5 with bots and start right away
      while (this.teamCount(p.team) < 5) this.addBot(p.team);
      const other: Team = p.team === 'saqr' ? 'aqrab' : 'saqr';
      while (this.teamCount(other) < 5) this.addBot(other);
      this.autoStartAt = this.now() + 2500;
    }
    this.notice('joined', [p.name]);
    return { ok: true, player: p };
  }

  /** Reattach a socket to a disconnected player's slot. */
  reconnect(socket: WebSocket, token: string): Player | null {
    if (this.banned.has(token)) return null;
    for (const p of this.players.values()) {
      if (p.token === token && !p.bot) {
        if (p.socket && p.socket !== socket) p.socket.close();
        p.socket = socket;
        p.connected = true;
        p.queue.length = 0;
        this.lobbyDirty = true;
        this.notice('reconnected', [p.name]);
        return p;
      }
    }
    return null;
  }

  isBanned(token: string | undefined): boolean {
    return !!token && this.banned.has(token);
  }

  addPlayer(
    socket: WebSocket | null,
    name: string,
    color: number,
    forceTeam?: Team,
    bot = false,
    dummy = false,
  ): Player {
    const id = `${bot ? 'b' : 'p'}${this.nextId}`;
    const num = this.nextId++;
    let team: Team;
    if (forceTeam) team = forceTeam;
    else team = this.teamCount('saqr') <= this.teamCount('aqrab') ? 'saqr' : 'aqrab';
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
      dummy,
      botT: num * 1.7,
      spawnIndex: sameTeam,
      token: bot ? '' : randomBytes(12).toString('hex'),
      ready: bot,
      connected: true,
      disconnectedAt: 0,
      ping: 0,
      chatTimes: [],
      money: 800,
      mvps: 0,
      roundKills: 0,
      kit: false,
      lastButtons: 0,
      blindUntil: 0,
    };
    if (this.match) {
      // joining mid-match: wait as a spectator until the next round
      p.alive = false;
      this.resetLoadout(p);
    }
    this.placeAtSpawn(p);
    this.players.set(id, p);
    this.lobbyDirty = true;
    if (!bot) this.syncDummies();
    return p;
  }

  /** Socket closed: keep the slot for RECONNECT_SECONDS. */
  disconnect(p: Player): void {
    if (!this.players.has(p.id)) return;
    p.socket = null;
    p.connected = false;
    p.disconnectedAt = this.now();
    p.queue.length = 0;
    this.lobbyDirty = true;
    this.notice('disconnected', [p.name]);
    if (p.id === this.hostId) this.migrateHost();
  }

  removePlayer(id: string): void {
    const p = this.players.get(id);
    this.players.delete(id);
    this.botAI.forget(id);
    this.lobbyDirty = true;
    if (p && !p.bot) {
      this.syncDummies();
      if (p.id === this.hostId) this.migrateHost();
    }
    if (this.humans === 0) {
      for (const o of [...this.players.values()]) this.players.delete(o.id);
      this.onEmpty(this);
    }
  }

  private migrateHost(): void {
    const next = [...this.players.values()].find((o) => !o.bot && o.connected && o.id !== this.hostId);
    const prev = this.hostId;
    this.hostId = next?.id ?? [...this.players.values()].find((o) => !o.bot)?.id ?? '';
    if (this.hostId && this.hostId !== prev) {
      const h = this.players.get(this.hostId);
      if (h) this.notice('new_host', [h.name]);
    }
    this.lobbyDirty = true;
  }

  // ---------------- lobby / room messages ----------------

  /** Handle a lobby/chat/host message from a player. */
  handle(p: Player, msg: ClientMsg): void {
    const isHost = p.id === this.hostId;
    switch (msg.t) {
      case 'team': {
        if (this.phase !== 'lobby' || p.team === msg.team) return;
        if (this.teamCount(msg.team) >= MAX_PLAYERS_PER_TEAM) {
          this.send(p, { t: 'error', message: 'team_full' });
          return;
        }
        p.team = msg.team;
        p.spawnIndex = this.teamCount(msg.team) - 1;
        p.weapons = createWeaponState(TEAM_PRIMARY[p.team]);
        this.placeAtSpawn(p);
        p.alive = true;
        p.hp = MAX_HP;
        this.syncDummies();
        this.lobbyDirty = true;
        return;
      }
      case 'ready':
        p.ready = msg.ready;
        this.lobbyDirty = true;
        return;
      case 'start':
        if (!isHost) return;
        if (this.phase === 'lobby') this.startMatch();
        else this.endMatch();
        return;
      case 'kick': {
        if (!isHost || msg.id === p.id) return;
        const k = this.players.get(msg.id);
        if (!k) return;
        if (k.token) this.banned.add(k.token);
        this.send(k, { t: 'error', message: 'kicked' });
        k.socket?.close();
        this.notice('kicked', [k.name]);
        this.removePlayer(k.id);
        return;
      }
      case 'settings':
        if (!isHost) return;
        if (msg.map && this.phase === 'lobby') this.setMap(msg.map);
        if (msg.ff !== undefined) this.ff = msg.ff;
        if (msg.bots !== undefined && msg.bots !== this.botLevel) {
          this.botLevel = msg.bots;
          this.botAI.setLevel(msg.bots);
        }
        if (msg.password !== undefined) this.password = msg.password;
        this.lobbyDirty = true;
        return;
      case 'chat': {
        const now = this.now();
        p.chatTimes = p.chatTimes.filter((t) => now - t < 5000);
        if (p.chatTimes.length >= 5) return;
        p.chatTimes.push(now);
        const text = sanitizeChat(msg.text);
        if (!text) return;
        const out = { t: 'chat' as const, from: p.id, name: p.name, team: p.team, all: msg.all, text };
        for (const o of this.players.values()) if (msg.all || o.team === p.team) this.send(o, out);
        return;
      }
      case 'buy':
        this.buy(p, msg.item);
        return;
      case 'bot': {
        if (!isHost || this.phase !== 'lobby') return;
        if (msg.add) this.addBot(msg.team);
        else {
          const b = [...this.players.values()]
            .reverse()
            .find((o) => o.bot && !o.dummy && o.team === msg.team);
          if (b) this.removePlayer(b.id);
        }
        this.syncDummies();
        return;
      }
      case 'ping':
        if (msg.rtt !== undefined) p.ping = Math.max(0, Math.min(9999, Math.round(msg.rtt)));
        return;
      default:
        return;
    }
  }

  /** Lobby -> match (round system). */
  startMatch(): void {
    this.phase = 'match';
    for (const p of [...this.players.values()]) if (p.dummy) this.players.delete(p.id);
    this.match = new Match(this);
    this.match.start();
    this.lobbyDirty = true;
    this.notice('match_started');
  }

  /** Match over (or host stopped it): back to the warm-up lobby. */
  endMatch(): void {
    this.phase = 'lobby';
    this.match = null;
    for (const p of this.players.values()) {
      p.ready = p.bot;
      p.weapons = createWeaponState(TEAM_PRIMARY[p.team]);
      this.respawn(p);
    }
    this.syncDummies();
    this.lobbyDirty = true;
  }

  /** Default gear: Sparrow pistol + Khanjar, no armour. */
  resetLoadout(p: Player): void {
    const t = p.weapons?.t ?? 0;
    p.weapons = createWeaponState(null);
    p.weapons.t = t;
    p.armor = 0;
    p.helmet = false;
    p.kit = false;
  }

  /** Start-of-round spawn: full health, keep gear if they survived the last round. */
  spawnForRound(p: Player): void {
    const t = p.weapons.t;
    for (const h of [p.weapons.primary, p.weapons.secondary]) {
      if (h) {
        // refill ammo for kept weapons
        const d = WEAPONS[h.id];
        h.mag = d.mag;
        h.reserve = d.reserve;
      }
    }
    p.weapons.reloadUntil = 0;
    p.weapons.scoped = false;
    p.weapons.deployUntil = t + 0.3;
    p.alive = true;
    p.hp = MAX_HP;
    p.queue.length = 0;
    this.placeAtSpawn(p);
  }

  inBuyZone(p: Player): boolean {
    const z: MapZone = this.map.buyZones[p.team];
    return p.move.x >= z.min[0] && p.move.x <= z.max[0] && p.move.z >= z.min[2] && p.move.z <= z.max[2];
  }

  /** Buy an item. Server checks phase, zone, money and team rules. */
  buy(p: Player, item: string): void {
    if (!this.match || !this.match.canBuy(p)) return;
    const ws = p.weapons;
    let price = 0;
    if (item in GEAR_PRICES) {
      price = GEAR_PRICES[item];
      if (item === 'kit' && (p.team !== 'aqrab' || p.kit)) return;
      if (item === 'vest' && p.armor >= 100) return;
      if (item === 'vesthelm') {
        if (p.armor >= 100 && p.helmet) return;
        if (p.armor >= 100) price = 350; // helmet only
      }
      if (p.money < price) return;
      if (item === 'kit') p.kit = true;
      else {
        p.armor = 100;
        if (item === 'vesthelm') p.helmet = true;
      }
    } else if (isGrenadeId(item)) {
      price = WEAPONS[item].price;
      if (p.money < price || !giveGrenade(ws, item)) return;
    } else if (item in WEAPONS && item !== 'khanjar') {
      const def = WEAPONS[item as WeaponId];
      price = def.price;
      if (p.money < price) return;
      const slot = def.slot === 'primary' ? 'primary' : 'secondary';
      if (ws[slot]?.id === def.id) return;
      ws[slot] = held(def.id);
      ws.last = ws.cur;
      ws.cur = slot;
      ws.deployUntil = ws.t + def.deployTime;
      ws.reloadUntil = 0;
      ws.scoped = false;
    } else return;
    p.money = clampMoney(p.money - price);
    this.send(p, { t: 'notice', key: 'bought', args: [item] });
  }

  /** Damage from an explosion (Core, grenades): no hitboxes, armour still helps. */
  blastDamage(attacker: Player, victim: Player, dmg: number, source: string): void {
    if (!victim.alive || dmg <= 0) return;
    let hp = dmg;
    let armorLoss = 0;
    if (victim.armor > 0) {
      hp = Math.round(dmg * 0.6);
      armorLoss = Math.round((dmg - hp) / 2);
    }
    this.damage(attacker, victim, source as WeaponId, hp, armorLoss, 'chest', false);
  }

  addBot(team: Team): Player | null {
    if (this.teamCount(team) >= MAX_PLAYERS_PER_TEAM) return null;
    const name = `${BOT_NAMES[this.botNameIdx++ % BOT_NAMES.length]}`;
    const p = this.addPlayer(null, name, 0x999999, team, true, false);
    p.ready = true;
    if (this.match) {
      p.alive = false; // joins at the next round
      p.money = 800;
    }
    return p;
  }

  markLobbyDirty(): void {
    this.lobbyDirty = true;
  }

  /** Close the room if no human is in it (e.g. a failed first join). */
  removeIfEmpty(): void {
    if (this.humans === 0) this.onEmpty(this);
  }

  notice(key: string, args?: string[]): void {
    this.broadcast({ t: 'notice', key, args });
  }

  lobbyMsg(): LobbyMsg {
    return {
      t: 'lobby',
      host: this.hostId,
      map: this.map.id,
      ff: this.ff,
      bots: this.botLevel,
      locked: this.password !== '',
      practice: this.practice,
      phase: this.phase,
      players: [...this.players.values()]
        .filter((p) => !p.dummy)
        .map((p) => ({
          id: p.id,
          name: p.name,
          team: p.team,
          ready: p.ready,
          bot: p.bot,
          connected: p.connected,
        })),
    };
  }

  /** Training dummies only exist in the lobby while exactly one human (and no bots) is in the room. */
  private syncDummies(): void {
    const others = [...this.players.values()].filter((p) => !p.dummy);
    const dummies = [...this.players.values()].filter((p) => p.dummy);
    if (this.phase === 'lobby' && others.length === 1 && !others[0].bot) {
      const enemy: Team = others[0].team === 'saqr' ? 'aqrab' : 'saqr';
      for (const d of dummies) if (d.team !== enemy) this.players.delete(d.id);
      const have = [...this.players.values()].filter((p) => p.dummy).length;
      for (let i = have; i < DUMMY_COUNT; i++)
        this.addPlayer(null, `Target ${i + 1}`, 0x888888, enemy, true, true);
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
    for (const p of [...this.players.values()]) {
      if (!p.bot && !p.connected && now - p.disconnectedAt > RECONNECT_SECONDS * 1000) {
        this.notice('left', [p.name]);
        this.removePlayer(p.id);
        if (this.humans === 0) return;
      }
    }
    if (this.autoStartAt && now >= this.autoStartAt) {
      this.autoStartAt = 0;
      if (!this.match) this.startMatch();
    }
    this.match?.tick();
    this.grenades.update(dt);
    this.items.update(dt);
    for (const p of this.players.values()) {
      if (!this.match && !p.alive && now >= p.respawnAt) this.respawn(p);
      if (p.dummy) this.botInputs(p, dt);
      else if (p.bot) this.botAI.think(p, dt);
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
    if (this.tick % this.snapshotEvery === 0) {
      // inside a catch-up burst only the last tick sends (older snapshots would arrive stale, back-to-back)
      if (this.batching) this.snapshotDue = true;
      else this.broadcastSnapshot();
    }
    if (now - this.lastBoard > 1000) {
      this.lastBoard = now;
      this.broadcastBoard();
    }
    if (this.lobbyDirty) {
      this.lobbyDirty = false;
      this.broadcast(this.lobbyMsg());
    }
  }

  private applyCmd(p: Player, cmd: InputCmd): void {
    const pitch = Math.max(-1.55, Math.min(1.55, cmd.pitch));
    let c = pitch === cmd.pitch ? cmd : { ...cmd, pitch };
    if (this.match?.frozen()) c = { ...c, buttons: c.buttons & FROZEN_BUTTONS };
    p.lastButtons = c.buttons;
    this.items.input(p, c.buttons);
    stepMovement(p.move, c, INPUT_DT, this.world, weaponSpeedMul(p.weapons));
    p.yaw = c.yaw;
    p.pitch = pitch;
    const events: WeaponEvent[] = [];
    const m = p.move;
    stepWeapon(
      p.weapons,
      c,
      INPUT_DT,
      { speed: Math.hypot(m.vx, m.vz), onGround: m.onGround, crouch: m.crouch },
      events,
    );
    for (const e of events) {
      if (e.type === 'fire') this.fire(p, e.weapon, e.dirs);
      else if (e.type === 'throw') this.grenades.throw(p, e.grenade, e.dir, e.soft);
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
      if (o.dummy || !o.alive) continue;
      const dx = o.move.x - p.move.x;
      const dz = o.move.z - p.move.z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        yaw = Math.atan2(-dx, -dz);
      }
    }
    const n = Math.round(dt / INPUT_DT);
    for (let i = 0; i < n; i++)
      p.queue.push({ seq: p.ack + p.queue.length + 1, buttons, yaw, pitch: 0, slot: 0 });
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
      pos.set(p.num, {
        x: p.move.x,
        y: p.move.y,
        z: p.move.z,
        yaw: p.yaw,
        crouch: p.move.crouch,
        alive: p.alive,
      });
    this.history.push({ time, pos });
    while (this.history.length > 2 && this.history[0].time < time - HISTORY_MS) this.history.shift();
  }

  /** Player hitboxes as the shooter saw them (lag compensation). */
  private targetsAt(shooter: Player): HitTarget[] {
    const now = this.now();
    // 200 ms of network lag on top of the 100 ms interpolation delay every client renders with
    const vt = Math.max(now - MAX_REWIND_MS - INTERP_DELAY_MS, Math.min(now, shooter.viewTime));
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
          yaw: pa.yaw + angleDelta(pa.yaw, pb.yaw) * k,
        });
      } else if (pa && pa.alive)
        out.push({ id: p.num, x: pa.x, y: pa.y, z: pa.z, crouch: pa.crouch, yaw: pa.yaw });
      else out.push({ id: p.num, x: p.move.x, y: p.move.y, z: p.move.z, crouch: p.move.crouch, yaw: p.yaw });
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
      return !q || (q.team === p.team && !this.ff);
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
      } else
        dealt.set(victim, { dmg: res.health, armor: res.armor, part: r.hit.part, wall: r.hit.factor < 1 });
    }
    this.broadcast(
      { t: 'shot', id: p.id, weapon, o: r3(o), ends: ends.map(r3), impacts: impacts.map(roundImpact) },
      p,
    );
    for (const [victim, d] of dealt) this.damage(p, victim, weapon, d.dmg, d.armor, d.part, d.wall);
  }

  /** Apply damage; public so tests can drive it. */
  damage(
    attacker: Player,
    victim: Player,
    weapon: WeaponId,
    dmg: number,
    armorLoss: number,
    part: HitPart,
    wall: boolean,
  ): void {
    if (!victim.alive) return;
    victim.armor = Math.max(0, victim.armor - armorLoss);
    if (victim.armor === 0) victim.helmet = false;
    victim.hp -= dmg;
    const kill = victim.hp <= 0;
    this.botAI.onHurt(victim, attacker);
    this.send(attacker, { t: 'hit', target: victim.id, dmg, part, kill });
    this.send(victim, {
      t: 'hurt',
      dmg,
      from: r3([attacker.move.x, attacker.move.y + 1.4, attacker.move.z]),
    });
    if (kill) {
      victim.hp = 0;
      victim.alive = false;
      victim.respawnAt = this.now() + RESPAWN_SECONDS * 1000;
      victim.deaths++;
      if (attacker !== victim && attacker.team !== victim.team) attacker.kills++;
      victim.queue.length = 0;
      this.items.dropOnDeath(victim);
      this.match?.onKill(attacker, victim, weapon);
      this.broadcast({
        t: 'kill',
        killer: attacker.id,
        victim: victim.id,
        weapon,
        head: part === 'head',
        wall,
      });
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
    const gs = this.grenades.snapshot();
    const its = this.items.snapshot();
    const extra =
      (gs.nades.length || gs.smokes.length
        ? `,"nades":${JSON.stringify(gs.nades)},"smokes":${JSON.stringify(gs.smokes)}`
        : '') + (its.length ? `,"items":${JSON.stringify(its)}` : '');
    const head = `{"t":"snap","tick":${this.tick},"time":${this.now()},"players":${JSON.stringify(players)}${extra}`;
    const now = this.now();
    const game = this.match
      ? { saqr: JSON.stringify(this.match.info('saqr')), aqrab: JSON.stringify(this.match.info('aqrab')) }
      : null;
    for (const p of this.players.values()) {
      if (!p.socket || p.socket.readyState !== p.socket.OPEN) continue;
      const you: YouState = {
        hp: p.hp,
        armor: p.armor,
        helmet: p.helmet,
        alive: p.alive,
        respawn: p.alive || this.match ? 0 : Math.max(0, (p.respawnAt - now) / 1000),
        weapons: p.weapons,
        money: p.money,
        frozen: !!this.match?.frozen(),
        canBuy: !!this.match?.canBuy(p),
        hasCore: this.match?.core.carrier === p.id,
        kit: p.kit,
      };
      const g = game ? `,"game":${game[p.team]}` : '';
      p.socket.send(`${head},"you":${JSON.stringify(you)}${g}}`);
    }
  }

  private broadcastBoard(): void {
    const rows: BoardRow[] = [];
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      rows.push({
        id: p.id,
        name: p.name,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths,
        mvps: p.mvps,
        ping: p.bot ? 0 : p.ping,
        alive: p.alive,
        bot: p.bot,
        money: p.money,
      });
    }
    for (const p of this.players.values()) {
      if (!p.socket) continue;
      this.send(p, {
        t: 'board',
        rows: rows.map((r) => (r.team === p.team ? r : { ...r, money: undefined })),
      });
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

function sanitizeChat(text: string): string {
  return [...text]
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
    .trim()
    .slice(0, 160);
}

function sanitizeName(name: string): string {
  return [...name]
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch !== '<' && ch !== '>')
    .join('')
    .trim()
    .slice(0, 16);
}

/** Shortest signed difference b - a between two angles. */
function angleDelta(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
