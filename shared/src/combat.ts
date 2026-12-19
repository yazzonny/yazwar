import { RUN_SPEED } from './constants.js';
import { Btn, SlotKey, type InputCmd } from './protocol.js';
import { mulberry32, seedOf } from './rng.js';
import {
  GRENADES,
  GRENADE_IDS,
  MAX_GRENADES,
  WEAPONS,
  type GrenadeId,
  type WeaponDef,
  type WeaponId,
  type WeaponSlot,
} from './weapons.js';

/** Deterministic per-player weapon logic shared by client prediction and the server. */

export type V3 = [number, number, number];

export interface Held {
  id: WeaponId;
  mag: number;
  reserve: number;
}

export interface WeaponState {
  primary: Held | null;
  secondary: Held | null;
  melee: Held;
  cur: WeaponSlot;
  last: WeaponSlot;
  /** Weapon clock in seconds (advances INPUT_DT per command). */
  t: number;
  nextFire: number;
  deployUntil: number;
  /** 0 when not reloading. */
  reloadUntil: number;
  shotIndex: number;
  lastShot: number;
  prevButtons: number;
  scoped: boolean;
  burstMode: boolean;
  burstLeft: number;
  /** Grenades carried, by type. */
  nades: Record<GrenadeId, number>;
  /** Selected grenade (slot 4); `mag` mirrors its count. */
  grenade: Held | null;
}

export type WeaponEvent =
  | { type: 'fire'; weapon: WeaponId; dirs: V3[]; shotIndex: number }
  | { type: 'dry'; weapon: WeaponId }
  | { type: 'reload'; weapon: WeaponId }
  | { type: 'reloaded'; weapon: WeaponId }
  | { type: 'switch'; weapon: WeaponId }
  | { type: 'scope'; on: boolean }
  | { type: 'burst'; on: boolean }
  | { type: 'throw'; grenade: GrenadeId; dir: V3; soft: boolean };

export interface MoveContext {
  speed: number;
  onGround: boolean;
  crouch: boolean;
}

export function held(id: WeaponId): Held {
  const d = WEAPONS[id];
  return { id, mag: d.mag, reserve: d.reserve };
}

export function createWeaponState(
  primary: WeaponId | null,
  secondary: WeaponId | null = 'sparrow',
): WeaponState {
  return {
    primary: primary ? held(primary) : null,
    secondary: secondary ? held(secondary) : null,
    melee: held('khanjar'),
    cur: primary ? 'primary' : secondary ? 'secondary' : 'melee',
    last: 'melee',
    t: 0,
    nextFire: 0,
    deployUntil: 0,
    reloadUntil: 0,
    shotIndex: 0,
    lastShot: -10,
    prevButtons: 0,
    scoped: false,
    burstMode: false,
    burstLeft: 0,
    nades: { rumman: 0, barq: 0, dabab: 0, wahm: 0 },
    grenade: null,
  };
}

/** Total grenades carried. */
export function grenadeCount(ws: WeaponState): number {
  return GRENADE_IDS.reduce((n, g) => n + ws.nades[g], 0);
}

/** Can one more of this grenade be carried? */
export function canCarryGrenade(ws: WeaponState, g: GrenadeId): boolean {
  return ws.nades[g] < GRENADES[g].max && grenadeCount(ws) < MAX_GRENADES;
}

/** Add a grenade (buying). Returns false if over the limits. */
export function giveGrenade(ws: WeaponState, g: GrenadeId): boolean {
  if (!canCarryGrenade(ws, g)) return false;
  ws.nades[g]++;
  if (!ws.grenade) ws.grenade = { id: g, mag: ws.nades[g], reserve: 0 };
  else if (ws.grenade.id === g) ws.grenade.mag = ws.nades[g];
  return true;
}

/** Select the next grenade type that is carried (after `from`), or null. */
function nextGrenade(ws: WeaponState, from: GrenadeId | null): Held | null {
  const start = from ? GRENADE_IDS.indexOf(from) : -1;
  for (let i = 1; i <= GRENADE_IDS.length; i++) {
    const g = GRENADE_IDS[(start + i) % GRENADE_IDS.length];
    if (ws.nades[g] > 0) return { id: g, mag: ws.nades[g], reserve: 0 };
  }
  return null;
}

/** Best non-grenade slot to fall back to. */
function fallbackSlot(ws: WeaponState): WeaponSlot {
  if (ws.last !== 'grenade' && ws[ws.last]) return ws.last;
  return ws.primary ? 'primary' : ws.secondary ? 'secondary' : 'melee';
}

export function currentHeld(ws: WeaponState): Held {
  return ws[ws.cur] ?? ws.melee;
}

export function currentDef(ws: WeaponState): WeaponDef {
  return WEAPONS[currentHeld(ws).id];
}

/** Multiplier on run speed from the held weapon (and scope). */
export function weaponSpeedMul(ws: WeaponState): number {
  const d = currentDef(ws);
  return ws.scoped && d.scopedMoveSpeed ? d.scopedMoveSpeed : d.moveSpeed;
}

/** Current inaccuracy cone half-angle (radians). */
export function currentSpread(ws: WeaponState, m: MoveContext, shotIndex = ws.shotIndex): number {
  const d = currentDef(ws);
  if (d.kind === 'melee') return 0;
  const moveF = Math.min(1, Math.max(0, (m.speed - 0.6) / (RUN_SPEED - 0.6)));
  let s = d.spreadBase + d.spreadMove * moveF * moveF + (m.onGround ? 0 : d.spreadAir);
  s += Math.min(shotIndex * d.spreadPerShot, Math.max(0, d.spreadMax - d.spreadBase));
  if (d.spreadUnscoped && !ws.scoped) s += d.spreadUnscoped;
  if (m.crouch) s *= 0.8;
  return s;
}

/** Unit view direction from yaw/pitch (yaw 0 looks down -Z). */
export function viewDir(yaw: number, pitch: number): V3 {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

const DEG = Math.PI / 180;

/** Recoil offset (radians) for a shot index: [pitchUp, yawRight]. */
export function recoilAt(d: WeaponDef, shotIndex: number): [number, number] {
  const r = d.recoil[Math.min(shotIndex, d.recoil.length - 1)];
  return [r[0] * DEG, r[1] * DEG];
}

function spreadDir(yaw: number, pitch: number, spread: number, rnd: () => number): V3 {
  const a = spread * Math.sqrt(rnd());
  const th = rnd() * Math.PI * 2;
  return viewDir(yaw - Math.cos(th) * a, pitch + Math.sin(th) * a);
}

/**
 * Advance the weapon by one input command. Pushes what happened into `events`.
 * Pure with respect to (ws, cmd, ctx) so replays give identical results.
 */
export function stepWeapon(
  ws: WeaponState,
  cmd: InputCmd,
  dt: number,
  ctx: MoveContext,
  events: WeaponEvent[] | null,
): void {
  ws.t += dt;
  const t = ws.t;
  const b = cmd.buttons;
  const pressed = b & ~ws.prevButtons;
  ws.prevButtons = b;

  // ---- reload completion ----
  if (ws.reloadUntil > 0 && t >= ws.reloadUntil) {
    const h = currentHeld(ws);
    const d = WEAPONS[h.id];
    if (d.shellReload) {
      if (h.reserve > 0 && h.mag < d.mag) {
        h.mag++;
        h.reserve--;
      }
      ws.reloadUntil = h.mag < d.mag && h.reserve > 0 ? ws.reloadUntil + d.reloadTime : 0;
    } else {
      const n = Math.min(d.mag - h.mag, h.reserve);
      h.mag += n;
      h.reserve -= n;
      ws.reloadUntil = 0;
    }
    if (ws.reloadUntil === 0) events?.push({ type: 'reloaded', weapon: h.id });
  }

  // ---- switching ----
  const want: WeaponSlot | null =
    cmd.slot === SlotKey.Primary
      ? 'primary'
      : cmd.slot === SlotKey.Secondary
        ? 'secondary'
        : cmd.slot === SlotKey.Melee
          ? 'melee'
          : cmd.slot === SlotKey.Grenade
            ? 'grenade'
            : null;
  if (want === 'grenade' && ws.cur === 'grenade' && ws.grenade) {
    // pressing 4 again cycles grenade types
    const n = nextGrenade(ws, ws.grenade.id as GrenadeId);
    if (n && n.id !== ws.grenade.id) {
      ws.grenade = n;
      ws.deployUntil = t + 0.3;
      events?.push({ type: 'switch', weapon: n.id });
    }
  }
  if (want && want !== ws.cur && ws[want]) {
    ws.last = ws.cur;
    ws.cur = want;
    ws.deployUntil = t + WEAPONS[currentHeld(ws).id].deployTime;
    ws.reloadUntil = 0;
    ws.scoped = false;
    ws.burstLeft = 0;
    events?.push({ type: 'switch', weapon: currentHeld(ws).id });
  }

  const h = currentHeld(ws);
  const d = WEAPONS[h.id];

  // ---- alt: scope / burst toggle ----
  if (pressed & Btn.Alt && t >= ws.deployUntil) {
    if (d.scopeFov) {
      ws.scoped = !ws.scoped;
      events?.push({ type: 'scope', on: ws.scoped });
    } else if (d.burst) {
      ws.burstMode = !ws.burstMode;
      events?.push({ type: 'burst', on: ws.burstMode });
    }
  }

  // ---- manual reload ----
  if (pressed & Btn.Reload && d.kind !== 'melee' && h.mag < d.mag && h.reserve > 0 && ws.reloadUntil === 0) {
    ws.reloadUntil = t + d.reloadTime;
    ws.scoped = false;
    ws.burstLeft = 0;
    events?.push({ type: 'reload', weapon: h.id });
  }

  // ---- firing ----
  const busyReload = ws.reloadUntil > 0 && !(d.shellReload && h.mag > 0);
  const ready = t >= ws.nextFire && t >= ws.deployUntil && !busyReload;
  const hold = (b & Btn.Fire) !== 0;
  const click = (pressed & Btn.Fire) !== 0;
  if (!ready) return;

  // ---- grenades: left click throws, right click lobs softly ----
  if (d.kind === 'grenade') {
    const soft = (pressed & Btn.Alt) !== 0 && !click;
    if (!click && !soft) return;
    const g = h.id as GrenadeId;
    if (ws.nades[g] <= 0) return;
    ws.nades[g]--;
    events?.push({ type: 'throw', grenade: g, dir: viewDir(cmd.yaw, cmd.pitch + 0.08), soft });
    ws.nextFire = t + 0.6;
    ws.grenade = ws.nades[g] > 0 ? { id: g, mag: ws.nades[g], reserve: 0 } : nextGrenade(ws, g);
    if (!ws.grenade) {
      ws.cur = fallbackSlot(ws);
      ws.last = 'melee';
      ws.deployUntil = t + WEAPONS[currentHeld(ws).id].deployTime;
    } else ws.deployUntil = t + 0.45;
    return;
  }

  let shoot = false;
  if (ws.burstLeft > 0) shoot = true;
  else if (d.burst && ws.burstMode) {
    if (click) {
      ws.burstLeft = 3;
      shoot = true;
    }
  } else shoot = d.auto ? hold : click;
  if (!shoot) return;

  if (d.kind !== 'melee') {
    if (h.mag <= 0) {
      ws.burstLeft = 0;
      if (click) events?.push({ type: 'dry', weapon: h.id });
      ws.nextFire = t + 0.25;
      if (h.reserve > 0 && ws.reloadUntil === 0) {
        ws.reloadUntil = t + d.reloadTime;
        ws.scoped = false;
        events?.push({ type: 'reload', weapon: h.id });
      }
      return;
    }
    h.mag--;
    if (ws.reloadUntil > 0) ws.reloadUntil = 0; // firing interrupts a shell reload
  }

  // recoil recovery since the last shot
  const since = t - ws.lastShot;
  if (since >= d.recoverTime) ws.shotIndex = 0;
  else if (since > 60 / d.rpm + 0.08) ws.shotIndex = Math.floor(ws.shotIndex * (1 - since / d.recoverTime));
  const idx = ws.shotIndex;
  const [rp, ry] = recoilAt(d, idx);
  const spread = currentSpread(ws, ctx, idx);
  const rnd = mulberry32(seedOf(cmd.seq, idx, Math.round(t * 1000)));
  const dirs: V3[] = [];
  for (let i = 0; i < d.pellets; i++) dirs.push(spreadDir(cmd.yaw - ry, cmd.pitch + rp, spread, rnd));
  events?.push({ type: 'fire', weapon: h.id, dirs, shotIndex: idx });

  ws.shotIndex = idx + 1;
  ws.lastShot = t;
  ws.nextFire = t + 60 / d.rpm;
  if (ws.burstLeft > 0) {
    ws.burstLeft--;
    if (ws.burstLeft === 0) ws.nextFire = t + 0.3;
  }
}
