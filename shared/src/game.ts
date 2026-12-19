import type { P3 } from './hitscan.js';
import { Btn, type Team } from './protocol.js';

/** Round, match and economy rules (tweak here). Times are in seconds. */

export const BUY_TIME = 15;
export const LIVE_TIME = 105;
export const CORE_TIME = 40;
export const ROUND_END_TIME = 5;
export const MATCH_END_TIME = 12;
export const PLANT_TIME = 3.5;
export const DEFUSE_TIME = 10;
export const DEFUSE_KIT_TIME = 5;
/** You can still buy for this long after the buy phase, while standing in your buy zone. */
export const BUY_GRACE = 20;
export const WIN_ROUNDS = 8;
export const MAX_ROUNDS = 15;
/** Sides swap after this round. */
export const HALFTIME_ROUND = 7;
/** Distance (m) within which a defender can defuse / an attacker picks up the Core. */
export const DEFUSE_RANGE = 1.6;
export const PICKUP_RANGE = 1.3;
/** Core explosion: damage falls off linearly to 0 at this radius. */
export const CORE_BLAST_RADIUS = 22;
export const CORE_BLAST_DAMAGE = 500;

export const ECON = {
  start: 800,
  win: 3250,
  loss: 1400,
  lossStep: 500,
  lossMax: 3400,
  plantBonus: 300,
  defuseBonus: 300,
  teamKillPenalty: 300,
  max: 16000,
} as const;

/** Money for losing `streak` rounds in a row (1 = first loss). */
export function lossBonus(streak: number): number {
  return Math.min(ECON.lossMax, ECON.loss + ECON.lossStep * Math.max(0, streak - 1));
}

export function clampMoney(m: number): number {
  return Math.max(0, Math.min(ECON.max, Math.round(m)));
}

export type Phase = 'lobby' | 'buy' | 'live' | 'planted' | 'roundEnd' | 'matchEnd';
export type RoundReason = 'elimination' | 'explode' | 'defuse' | 'time';
export type CoreStatus = 'none' | 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';
export type SiteId = 'A' | 'B';

export interface CoreInfo {
  status: CoreStatus;
  /** Carrier id — only sent to attackers. */
  carrier?: string;
  pos?: P3;
  site?: SiteId;
  /** Seconds until it explodes (planted). */
  timer?: number;
  /** Plant / defuse progress 0..1 (shown to everyone as a beep pattern, bar to the actor). */
  plant?: number;
  defuse?: number;
}

export interface GameInfo {
  phase: Phase;
  /** Seconds left in the current phase. */
  time: number;
  round: number;
  score: Record<Team, number>;
  core: CoreInfo;
  winner?: Team;
  reason?: RoundReason;
  mvp?: string;
}

/** Which team attacks (plants). Sides are fixed: Saqr attack, Aqrab defend; players swap at halftime. */
export const ATTACKERS: Team = 'saqr';
export const DEFENDERS: Team = 'aqrab';

/** Buttons still allowed while frozen in the buy phase (look around, crouch, reload, scope). */
export const FROZEN_BUTTONS = Btn.Crouch | Btn.Reload | Btn.Alt;
