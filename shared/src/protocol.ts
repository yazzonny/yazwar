/** Network message types exchanged between client and server (JSON over WebSocket). */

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
} as const;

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
}

/** Saqr (الصقور) = attackers, Aqrab (العقارب) = defenders. */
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
  /** Last input sequence the server applied for this player. */
  ack: number;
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
}
export interface InputMsg {
  t: 'input';
  cmds: InputCmd[];
}
export interface PingMsg {
  t: 'ping';
  time: number;
}
export type ClientMsg = JoinMsg | InputMsg | PingMsg;

// ---------- Server -> Client ----------
export interface WelcomeMsg {
  t: 'welcome';
  id: string;
  room: string;
  map: string;
  tickHz: number;
}
export interface SnapshotMsg {
  t: 'snap';
  /** Server tick number. */
  tick: number;
  /** Server time in ms when the snapshot was taken. */
  time: number;
  players: PlayerSnapshot[];
}
export interface PongMsg {
  t: 'pong';
  time: number;
}
export interface ErrorMsg {
  t: 'error';
  message: string;
}
export type ServerMsg = WelcomeMsg | SnapshotMsg | PongMsg | ErrorMsg;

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
        map: typeof m.map === 'string' ? m.map : undefined,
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
        cmds.push({ seq: r.seq, buttons: r.buttons | 0, yaw: r.yaw, pitch: r.pitch });
      }
      return { t: 'input', cmds };
    }
    case 'ping':
      if (typeof m.time !== 'number') return null;
      return { t: 'ping', time: m.time };
    default:
      return null;
  }
}
