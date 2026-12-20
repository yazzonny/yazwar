/** Network message types exchanged between client and server (JSON over WebSocket). */
import type { WeaponState } from './combat.js';
import type { HitPart, Impact, P3 } from './hitscan.js';
import type { GrenadeId, WeaponId } from './weapons.js';
import type { GameInfo } from './game.js';

/** Bit flags for buttons held in an input command. */
export const Btn = {
  Forward: 1 << 0,
  Back: 1 << 1,
  Left: 1 << 2,
  Right: 1 << 3,
  Jump: 1 << 4,
  Crouch: 1 << 5,
  Walk: 1 << 6,
  Fire: 1 << 7,
  Reload: 1 << 8,
  /** Secondary action: scope (snipers) or burst toggle. */
  Alt: 1 << 9,
  /** Interact: plant / defuse / pick up (E). */
  Use: 1 << 10,
  /** Drop the held weapon (G). */
  Drop: 1 << 11,
} as const;

/** Weapon slot numbers used in input commands (0 = keep current). */
export const SlotKey = { None: 0, Primary: 1, Secondary: 2, Melee: 3, Grenade: 4 } as const;

/** One fixed-step input command (INPUT_DT seconds long). */
export interface InputCmd {
  /** Monotonic sequence number, used for reconciliation. */
  seq: number;
  /** Bitmask of Btn flags. */
  buttons: number;
  /** View yaw in radians. */
  yaw: number;
  /** View pitch in radians. */
  pitch: number;
  /** Requested weapon slot (SlotKey), 0 = no change. */
  slot: number;
}

/** Saqr = attackers, Aqrab = defenders. */
export type Team = 'saqr' | 'aqrab';

export interface PlayerSnapshot {
  id: string;
  name: string;
  color: number;
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  crouch: boolean;
  alive: boolean;
  hp: number;
  weapon: WeaponId;
  kills: number;
  deaths: number;
  /** Training dummy (no human). */
  bot: boolean;
  /** Last input sequence the server applied for this player. */
  ack: number;
}

/** Private state sent only to its owner. `weapons` is the state after input `ack`, for reconciliation. */
export interface YouState {
  hp: number;
  armor: number;
  helmet: boolean;
  alive: boolean;
  /** Seconds until respawn while dead (lobby warm-up only). */
  respawn: number;
  weapons: WeaponState;
  money: number;
  /** Can't move (buy phase). */
  frozen: boolean;
  /** Inside own buy zone while buying is allowed. */
  canBuy: boolean;
  hasCore: boolean;
  kit: boolean;
}

// ---------- Client -> Server ----------
export interface JoinMsg {
  t: 'join';
  name: string;
  color: number;
  /** Room code to join; empty string = create a new room. */
  room: string;
  /** Map for a newly created room (ignored when joining). */
  map?: string;
  /** Room password (when joining a locked room, or to lock a new one). */
  password?: string;
  /** Reconnect token from an earlier `welcome` in this room. */
  token?: string;
  /** Create a practice room (bots fill both teams, match starts at once). */
  practice?: boolean;
}
export interface InputMsg {
  t: 'input';
  cmds: InputCmd[];
  /** Server time (ms) of the world the client is looking at; used to rewind targets for hits. */
  vt?: number;
}
/** Development only (server started with YAZWAR_DEBUG=1): teleport self. */
export interface DebugTpMsg {
  t: 'tp';
  x: number;
  y: number;
  z: number;
  yaw: number;
}
export interface PingMsg {
  t: 'ping';
  time: number;
  /** Client's last measured round-trip time (ms), shown on the scoreboard. */
  rtt?: number;
}
export interface TeamMsg {
  t: 'team';
  team: Team;
}
export interface ReadyMsg {
  t: 'ready';
  ready: boolean;
}
/** Host only: start the match / go back to the lobby. */
export interface StartMsg {
  t: 'start';
}
export interface KickMsg {
  t: 'kick';
  id: string;
}
/** Bot difficulty for the whole room. */
export type BotLevel = 'easy' | 'normal' | 'hard';
export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard'];

/** Host only: change lobby settings. */
export interface SettingsMsg {
  t: 'settings';
  map?: string;
  ff?: boolean;
  bots?: BotLevel;
  /** Empty string removes the password. */
  password?: string;
}
/** Host only: add or remove a bot on a team. */
export interface BotMsg {
  t: 'bot';
  team: Team;
  add: boolean;
}
export interface ChatMsg {
  t: 'chat';
  text: string;
  /** true = everyone, false = own team only. */
  all: boolean;
}
export interface BuyMsg {
  t: 'buy';
  item: string;
}
export type ClientMsg =
  | JoinMsg
  | InputMsg
  | PingMsg
  | DebugTpMsg
  | TeamMsg
  | ReadyMsg
  | StartMsg
  | KickMsg
  | SettingsMsg
  | BotMsg
  | ChatMsg
  | BuyMsg;

// ---------- Server -> Client ----------
export interface WelcomeMsg {
  t: 'welcome';
  id: string;
  room: string;
  map: string;
  tickHz: number;
  /** Keep this to rejoin the same slot after a disconnect. */
  token: string;
}
export interface LobbyPlayer {
  id: string;
  name: string;
  team: Team;
  ready: boolean;
  bot: boolean;
  connected: boolean;
}
/** Room/lobby state, sent whenever it changes. */
export interface LobbyMsg {
  t: 'lobby';
  host: string;
  map: string;
  ff: boolean;
  bots: BotLevel;
  locked: boolean;
  practice: boolean;
  /** 'lobby' = waiting/warm-up, 'match' = match running. */
  phase: 'lobby' | 'match';
  players: LobbyPlayer[];
}
export interface ChatOutMsg {
  t: 'chat';
  from: string;
  name: string;
  team: Team;
  all: boolean;
  text: string;
}
/** System notice; `key` is translated by the client. */
export interface NoticeMsg {
  t: 'notice';
  key: string;
  args?: string[];
}
export interface SnapshotMsg {
  t: 'snap';
  /** Server tick number. */
  tick: number;
  /** Server time in ms when the snapshot was taken. */
  time: number;
  players: PlayerSnapshot[];
  you?: YouState;
  game?: GameInfo;
  /** Grenades in flight. */
  nades?: { id: number; g: GrenadeId; x: number; y: number; z: number }[];
  /** Weapons lying on the ground. */
  items?: { id: number; w: WeaponId; x: number; y: number; z: number }[];
  /** Active smoke clouds (seconds left). */
  smokes?: { id: number; x: number; y: number; z: number; left: number }[];
}
/** Grenade went off (sound + visual). */
export interface NadeMsg {
  t: 'nade';
  g: GrenadeId;
  pos: P3;
}
/** To one player: blinded by a flash for `dur` seconds. */
export interface FlashMsg {
  t: 'flash';
  dur: number;
}
/** Someone fired: visual/audio effects for other clients. */
export interface ShotMsg {
  t: 'shot';
  id: string;
  weapon: WeaponId;
  o: P3;
  ends: P3[];
  impacts: Impact[];
}
/** To the shooter: confirmed hit. */
export interface HitMsg {
  t: 'hit';
  target: string;
  dmg: number;
  part: HitPart;
  kill: boolean;
}
/** To the victim: took damage from a position. */
export interface HurtMsg {
  t: 'hurt';
  dmg: number;
  from: P3;
}
export interface KillMsg {
  t: 'kill';
  killer: string;
  victim: string;
  weapon: WeaponId;
  head: boolean;
  wall: boolean;
}
/** End-of-round summary. */
export interface RoundMsg {
  t: 'round';
  winner: Team;
  reason: 'elimination' | 'explode' | 'defuse' | 'time';
  mvp?: string;
  score: Record<Team, number>;
}
/** Core events for sounds/notices: picked up, dropped, planted, defused, exploded. */
export interface CoreMsg {
  t: 'core';
  event: 'pickup' | 'drop' | 'planted' | 'defused' | 'exploded' | 'plant_start' | 'defuse_start';
  by?: string;
  pos?: P3;
  site?: 'A' | 'B';
}
/** Scoreboard rows (sent once per second). Money only for teammates. */
export interface BoardRow {
  id: string;
  name: string;
  team: Team;
  kills: number;
  deaths: number;
  mvps: number;
  ping: number;
  alive: boolean;
  bot: boolean;
  money?: number;
}
export interface BoardMsg {
  t: 'board';
  rows: BoardRow[];
}
export interface MatchEndMsg {
  t: 'matchEnd';
  winner: Team | 'draw';
  score: Record<Team, number>;
  mvp?: string;
}

/** Sound cue from another player (reload, dry fire, weapon switch). */
export interface SoundMsg {
  t: 'snd';
  id: string;
  kind: 'reload' | 'dry' | 'switch';
  weapon: WeaponId;
}
export interface PongMsg {
  t: 'pong';
  time: number;
}
export interface ErrorMsg {
  t: 'error';
  message: string;
}
export type ServerMsg =
  | WelcomeMsg
  | SnapshotMsg
  | PongMsg
  | ErrorMsg
  | ShotMsg
  | HitMsg
  | HurtMsg
  | KillMsg
  | SoundMsg
  | LobbyMsg
  | ChatOutMsg
  | NoticeMsg
  | RoundMsg
  | CoreMsg
  | BoardMsg
  | MatchEndMsg
  | NadeMsg
  | FlashMsg;

/** Narrow unknown JSON into a client message, or null if malformed. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case 'join':
      if (typeof m.name !== 'string' || typeof m.room !== 'string' || typeof m.color !== 'number')
        return null;
      return {
        t: 'join',
        name: m.name,
        room: m.room,
        color: m.color,
        map: str(m.map, 32),
        password: str(m.password, 32),
        token: str(m.token, 64),
        practice: m.practice === true,
      };
    case 'input': {
      if (!Array.isArray(m.cmds) || m.cmds.length > 30) return null;
      const cmds: InputCmd[] = [];
      for (const c of m.cmds as unknown[]) {
        if (typeof c !== 'object' || c === null) return null;
        const r = c as Record<string, unknown>;
        if (
          typeof r.seq !== 'number' ||
          typeof r.buttons !== 'number' ||
          typeof r.yaw !== 'number' ||
          typeof r.pitch !== 'number' ||
          !Number.isFinite(r.yaw) ||
          !Number.isFinite(r.pitch)
        )
          return null;
        const slot = typeof r.slot === 'number' ? r.slot | 0 : 0;
        cmds.push({
          seq: r.seq,
          buttons: r.buttons | 0,
          yaw: r.yaw,
          pitch: r.pitch,
          slot: slot >= 0 && slot <= 4 ? slot : 0,
        });
      }
      const vt = typeof m.vt === 'number' && Number.isFinite(m.vt) ? m.vt : undefined;
      return { t: 'input', cmds, vt };
    }
    case 'tp': {
      const n = [m.x, m.y, m.z, m.yaw];
      if (!n.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
      return { t: 'tp', x: m.x as number, y: m.y as number, z: m.z as number, yaw: m.yaw as number };
    }
    case 'ping':
      if (typeof m.time !== 'number') return null;
      return {
        t: 'ping',
        time: m.time,
        rtt: typeof m.rtt === 'number' && Number.isFinite(m.rtt) ? m.rtt : undefined,
      };
    case 'team':
      return m.team === 'saqr' || m.team === 'aqrab' ? { t: 'team', team: m.team } : null;
    case 'ready':
      return { t: 'ready', ready: m.ready === true };
    case 'start':
      return { t: 'start' };
    case 'kick':
      return typeof m.id === 'string' ? { t: 'kick', id: m.id.slice(0, 16) } : null;
    case 'settings':
      return {
        t: 'settings',
        map: str(m.map, 32),
        ff: typeof m.ff === 'boolean' ? m.ff : undefined,
        bots: BOT_LEVELS.includes(m.bots as BotLevel) ? (m.bots as BotLevel) : undefined,
        password: str(m.password, 32),
      };
    case 'bot':
      if (m.team !== 'saqr' && m.team !== 'aqrab') return null;
      return { t: 'bot', team: m.team, add: m.add === true };
    case 'chat': {
      const text = str(m.text, 200);
      return text ? { t: 'chat', text, all: m.all === true } : null;
    }
    case 'buy': {
      const item = str(m.item, 24);
      return item ? { t: 'buy', item } : null;
    }
    default:
      return null;
  }
}

function str(v: unknown, max: number): string | undefined {
  return typeof v === 'string' ? v.slice(0, max) : undefined;
}
