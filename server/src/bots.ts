import {
  type BotLevel,
  ATTACKERS,
  Btn,
  DEFENDERS,
  DEFUSE_RANGE,
  INPUT_DT,
  MELEE_RANGE,
  WEAPONS,
  buildNavGraph,
  eyeHeight,
  findPath,
  isJumpEdge,
  nearestNode,
  rayBox,
  type GameMap,
  type MapZone,
  type NavGraph,
  type P3,
  type SiteId,
} from '@yazwar/shared';
import type { Player, Room } from './room.js';

/** Bot names (original, no real people). */
export const BOT_NAMES = [
  'Layth',
  'Fahd',
  'Nimr',
  'Theeb',
  'Oqab',
  'Sakhr',
  'Shaheen',
  'Ghaith',
  'Hawk',
  'Saif',
  'Blaze',
  'Jabal',
];

/**
 * Skill 0..1 drives turn speed, reaction time and aim error. Each bot gets a little variety inside its
 * level: easy 0.08–0.28 (slow to react, sprays wide), normal 0.35–0.75, hard 0.82–0.98.
 */
export function rollSkill(level: BotLevel): number {
  const [lo, hi] = level === 'easy' ? [0.08, 0.28] : level === 'hard' ? [0.82, 0.98] : [0.35, 0.75];
  return lo + Math.random() * (hi - lo);
}

const navCache = new Map<string, NavGraph>();
const zoneNodesCache = new Map<string, number[]>();

export function navFor(room: Room): NavGraph {
  let g = navCache.get(room.map.id);
  if (!g) {
    g = buildNavGraph(room.map, room.world);
    navCache.set(room.map.id, g);
  }
  return g;
}

function zoneNodes(map: GameMap, g: NavGraph, z: MapZone, key: string): number[] {
  const k = `${map.id}|${key}`;
  let list = zoneNodesCache.get(k);
  if (!list) {
    list = [];
    for (let i = 0; i < g.count; i++) {
      if (
        g.x[i] >= z.min[0] + 0.6 &&
        g.x[i] <= z.max[0] - 0.6 &&
        g.z[i] >= z.min[2] + 0.6 &&
        g.z[i] <= z.max[2] - 0.6 &&
        g.y[i] >= z.min[1] - 0.5 &&
        g.y[i] <= z.max[1]
      )
        list.push(i);
    }
    zoneNodesCache.set(k, list);
  }
  return list;
}

interface Brain {
  skill: number;
  path: number[];
  pathIdx: number;
  goalNode: number;
  repathAt: number;
  target: string | null;
  /** When the current target was first seen (reaction delay). */
  seenSince: number;
  lastSeen: number;
  lastSeenPos: P3 | null;
  yaw: number;
  pitch: number;
  errYaw: number;
  errPitch: number;
  burstUntil: number;
  pauseUntil: number;
  semiToggle: boolean;
  lastX: number;
  lastZ: number;
  stuckCheck: number;
  stuckLevel: number;
  strafeDir: number;
  strafeUntil: number;
  alertPos: P3 | null;
  alertUntil: number;
  boughtRound: number;
  holdNode: number;
  site: SiteId;
  nextPerceive: number;
  wanderAt: number;
  crouchUntil: number;
  nadeAt: number;
}

const angDiff = (a: number, b: number) => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Server-side AI that produces input commands for bot players, exactly like a human client would. */
export class BotAI {
  private brains = new Map<string, Brain>();
  private plan = { round: -1, site: 'A' as SiteId };
  /** Defenders' callout: "they're at A!" — the others rotate there. */
  private callout: { site: SiteId; until: number; round: number } | null = null;
  private now = 0;

  constructor(private readonly room: Room) {}

  /** Change the difficulty of every bot (new and existing). */
  setLevel(level: BotLevel): void {
    for (const b of this.brains.values()) b.skill = rollSkill(level);
  }

  brain(p: Player): Brain {
    let b = this.brains.get(p.id);
    if (!b) {
      b = {
        skill: rollSkill(this.room.botLevel),
        path: [],
        pathIdx: 0,
        goalNode: -1,
        repathAt: 0,
        target: null,
        seenSince: 0,
        lastSeen: 0,
        lastSeenPos: null,
        yaw: p.yaw,
        pitch: 0,
        errYaw: 0,
        errPitch: 0,
        burstUntil: 0,
        pauseUntil: 0,
        semiToggle: false,
        lastX: p.move.x,
        lastZ: p.move.z,
        stuckCheck: 0,
        stuckLevel: 0,
        strafeDir: 1,
        strafeUntil: 0,
        alertPos: null,
        alertUntil: 0,
        boughtRound: -1,
        holdNode: -1,
        site: 'A',
        nextPerceive: 0,
        wanderAt: 0,
        crouchUntil: 0,
        nadeAt: 0,
      };
      this.brains.set(p.id, b);
    }
    return b;
  }

  forget(id: string): void {
    this.brains.delete(id);
  }

  /** Damage taken: look toward where it came from. */
  onHurt(victim: Player, attacker: Player): void {
    if (!victim.bot || victim === attacker) return;
    const b = this.brain(victim);
    b.alertPos = [attacker.move.x, attacker.move.y + 1.3, attacker.move.z];
    b.alertUntil = this.room.now() + 2500;
  }

  /** Produce this tick's input commands for one bot. */
  think(p: Player, dt: number): void {
    const room = this.room;
    this.now = room.now();
    const b = this.brain(p);
    const n = Math.max(1, Math.round(dt / INPUT_DT));
    const push = (buttons: number, slot = 0) => {
      for (let i = 0; i < n; i++)
        p.queue.push({
          seq: p.ack + p.queue.length + 1,
          buttons,
          yaw: b.yaw,
          pitch: b.pitch,
          slot: i === 0 ? slot : 0,
        });
    };
    if (!p.alive) {
      b.path = [];
      b.target = null;
      push(0);
      return;
    }
    const match = room.match;
    const g = navFor(room);

    // ---- buy at the start of the round ----
    if (match && match.phase === 'buy') {
      if (b.boughtRound !== match.round) {
        b.boughtRound = match.round;
        this.buy(p);
        b.path = [];
        b.holdNode = -1;
      }
      this.planRound();
      push(0, p.weapons.primary ? 1 : 2);
      return;
    }

    // ---- perception ----
    const eye: P3 = [p.move.x, p.move.y + eyeHeight(p.move.crouch), p.move.z];
    if (this.now >= b.nextPerceive) {
      b.nextPerceive = this.now + 120 + Math.random() * 80;
      this.perceive(p, b, eye);
    }
    const target = b.target ? room.players.get(b.target) : undefined;

    // ---- objective ----
    let goal: P3 | null = null;
    let action = 0; // extra buttons (Use)
    let stopHere = false;
    if (match && (match.phase === 'live' || match.phase === 'planted')) {
      const core = match.core;
      if (p.team === ATTACKERS) {
        if (core.status === 'carried' && core.carrier === p.id) {
          const z = room.map.sites[this.plan.site];
          if (this.inZone(p, z) && !target) {
            stopHere = true;
            action = Btn.Use;
          } else goal = this.zoneGoal(g, z, `site${this.plan.site}`, b, true);
        } else if (core.status === 'dropped' && core.pos && this.closestAttacker(core.pos) === p) {
          goal = core.pos;
        } else if (core.status === 'planted' && core.pos) {
          if (Math.hypot(p.move.x - core.pos[0], p.move.z - core.pos[2]) > 7) goal = core.pos;
          else stopHere = true;
        } else goal = this.zoneGoal(g, room.map.sites[this.plan.site], `site${this.plan.site}`, b, false);
      } else {
        if (core.status === 'planted' && core.pos) {
          const d = Math.hypot(
            p.move.x - core.pos[0],
            (p.move.y - core.pos[1]) * 0.6,
            p.move.z - core.pos[2],
          );
          if (d < DEFUSE_RANGE - 0.3 && !target) {
            stopHere = true;
            action = Btn.Use;
          } else goal = core.pos;
        } else {
          // rotate to the site a teammate called out
          const call = this.callout;
          if (call && call.round === match.round && this.now < call.until && b.site !== call.site) {
            b.site = call.site;
            b.holdNode = -1;
            b.path = [];
          }
          goal = this.zoneGoal(g, room.map.sites[b.site], `site${b.site}`, b, false);
        }
      }
    } else if (!match) {
      // lobby warm-up: wander around
      if (this.now >= b.wanderAt || b.goalNode < 0) {
        b.wanderAt = this.now + 8000 + Math.random() * 8000;
        b.goalNode = Math.floor(Math.random() * g.count);
        b.path = [];
      }
      goal = [g.x[b.goalNode], g.y[b.goalNode], g.z[b.goalNode]];
    }

    // ---- aim ----
    let wantYaw = b.yaw;
    let wantPitch = 0;
    let shooting = false;
    const turn = (3 + b.skill * 7) * dt;
    if (target && target.alive) {
      const tp: P3 = [target.move.x, target.move.y + (target.move.crouch ? 0.95 : 1.35), target.move.z];
      const dx = tp[0] - eye[0];
      const dy = tp[1] - eye[1];
      const dz = tp[2] - eye[2];
      const horiz = Math.hypot(dx, dz);
      wantYaw = Math.atan2(-dx, -dz) + b.errYaw;
      wantPitch = Math.atan2(dy, horiz) + b.errPitch;
      // aim error shrinks while tracking
      const k = Math.exp(-dt * (1.5 + b.skill * 3));
      b.errYaw *= k;
      b.errPitch *= k;
      const reacted = this.now - b.seenSince > 450 - b.skill * 250;
      const onTarget = Math.abs(angDiff(b.yaw, wantYaw)) < 0.06 + 0.6 / Math.max(horiz, 1);
      shooting = reacted && onTarget && this.now > p.blindUntil;
      // grenade now and then at medium range
      if (
        reacted &&
        horiz > 8 &&
        horiz < 24 &&
        p.weapons.nades.rumman > 0 &&
        this.now > b.nadeAt &&
        Math.random() < 0.01
      ) {
        b.nadeAt = this.now + 8000;
        p.weapons.nades.rumman--;
        const ty = Math.atan2(-dx, -dz);
        const lob = 0.35 + horiz / 60;
        room.grenades.throw(
          p,
          'rumman',
          [-Math.sin(ty) * Math.cos(lob), Math.sin(lob), -Math.cos(ty) * Math.cos(lob)],
          false,
        );
      }
    } else if (b.alertPos && this.now < b.alertUntil) {
      wantYaw = Math.atan2(-(b.alertPos[0] - eye[0]), -(b.alertPos[2] - eye[2]));
      wantPitch = 0;
    }

    // ---- movement ----
    let moveYaw: number | null = null;
    let jump = false;
    const targetDist = target ? Math.hypot(target.move.x - p.move.x, target.move.z - p.move.z) : Infinity;
    // stop to shoot only at fighting range; far away, keep pushing the objective
    if (!stopHere && goal && !(shooting && targetDist < 28 && Math.random() < 0.85)) {
      const step = this.follow(p, b, g, goal);
      if (step) {
        moveYaw = step.yaw;
        jump = step.jump;
        if (!target && !(b.alertPos && this.now < b.alertUntil)) {
          wantYaw = step.yaw;
          wantPitch = 0;
        }
      }
    }
    b.yaw += Math.max(-turn, Math.min(turn, angDiff(wantYaw, b.yaw)));
    b.pitch += Math.max(-turn, Math.min(turn, wantPitch - b.pitch));
    b.pitch = Math.max(-1.4, Math.min(1.4, b.pitch));

    let buttons = action;
    if (moveYaw !== null) buttons |= this.moveButtons(moveYaw, b.yaw);
    else if (target && shooting && this.now < b.strafeUntil)
      buttons |= b.strafeDir > 0 ? Btn.Right : Btn.Left;
    if (target && shooting && this.now >= b.strafeUntil) {
      b.strafeUntil = this.now + 300 + Math.random() * 600;
      b.strafeDir = Math.random() < 0.5 ? -1 : 1;
    }
    if (jump) buttons |= Btn.Jump;
    if (target && shooting && this.now < b.crouchUntil) buttons |= Btn.Crouch;
    if (target && Math.random() < 0.004) b.crouchUntil = this.now + 1200;

    // ---- trigger ----
    let slot = 0;
    const ws = p.weapons;
    if (ws.cur === 'grenade' || ws.cur === 'melee') slot = ws.primary ? 1 : 2;
    if (shooting && target) {
      const dist = Math.hypot(target.move.x - p.move.x, target.move.z - p.move.z);
      const held = ws[ws.cur];
      const def = held ? WEAPONS[held.id] : null;
      if (ws.cur === 'melee' && dist < MELEE_RANGE) buttons |= Btn.Fire;
      else if (def && held && held.mag > 0) {
        if (def.auto) {
          if (this.now < b.burstUntil) buttons |= Btn.Fire;
          else if (this.now >= b.pauseUntil) {
            const longer = dist < 10;
            b.burstUntil = this.now + (longer ? 450 : 160 + Math.random() * 140);
            b.pauseUntil = b.burstUntil + (longer ? 150 : 220 + dist * 6);
            buttons |= Btn.Fire;
          }
        } else {
          b.semiToggle = !b.semiToggle;
          if (b.semiToggle && this.now >= b.pauseUntil) {
            buttons |= Btn.Fire;
            b.pauseUntil = this.now + 120 + Math.random() * 180;
          }
        }
        if (def.scopeFov && !ws.scoped && dist > 12) buttons |= ws.prevButtons & Btn.Alt ? 0 : Btn.Alt;
      } else if (held && held.mag === 0) buttons |= Btn.Reload;
    } else {
      const held = ws[ws.cur];
      if (
        held &&
        ws.cur !== 'melee' &&
        ws.cur !== 'grenade' &&
        held.mag < WEAPONS[held.id].mag * 0.4 &&
        held.reserve > 0
      )
        buttons |= Btn.Reload;
    }
    push(buttons, slot);
  }

  /** A defender saw an attacker: tell the team which site they are pushing. */
  private callOut(enemy: Player): void {
    const m = this.room.match;
    if (!m) return;
    const site = (['A', 'B'] as SiteId[])
      .map((id) => {
        const z = this.room.map.sites[id];
        const cx = (z.min[0] + z.max[0]) / 2;
        const cz = (z.min[2] + z.max[2]) / 2;
        return { id, d: Math.hypot(enemy.move.x - cx, enemy.move.z - cz) };
      })
      .sort((a, b) => a.d - b.d)[0];
    // only when they are clearly heading for that site
    if (site.d > 30) return;
    this.callout = { site: site.id, until: this.now + 20000, round: m.round };
  }

  private planRound(): void {
    const m = this.room.match;
    if (!m || this.plan.round === m.round) return;
    this.plan.round = m.round;
    this.plan.site = Math.random() < 0.5 ? 'A' : 'B';
    let i = 0;
    for (const p of this.room.players.values()) {
      if (!p.bot) continue;
      const b = this.brain(p);
      b.site = p.team === ATTACKERS ? this.plan.site : i++ % 2 === 0 ? 'A' : 'B';
      b.holdNode = -1;
      b.path = [];
      b.target = null;
      b.alertPos = null;
    }
  }

  private closestAttacker(pos: P3): Player | undefined {
    let best: Player | undefined;
    let bd = Infinity;
    for (const p of this.room.players.values()) {
      if (p.team !== ATTACKERS || !p.alive || !p.bot) continue;
      const d = Math.hypot(p.move.x - pos[0], p.move.z - pos[2]);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  private inZone(p: Player, z: MapZone): boolean {
    return (
      p.move.x > z.min[0] + 0.5 &&
      p.move.x < z.max[0] - 0.5 &&
      p.move.z > z.min[2] + 0.5 &&
      p.move.z < z.max[2] - 0.5 &&
      p.move.y >= z.min[1] - 0.5 &&
      p.move.y <= z.max[1]
    );
  }

  /** A spot inside a zone (kept per bot so it doesn't jitter). Centre-ish for the carrier. */
  private zoneGoal(g: NavGraph, z: MapZone, key: string, b: Brain, centre: boolean): P3 {
    const nodes = zoneNodes(this.room.map, g, z, key);
    if (nodes.length === 0) return [(z.min[0] + z.max[0]) / 2, z.min[1], (z.min[2] + z.max[2]) / 2];
    if (b.holdNode < 0 || !nodes.includes(b.holdNode)) {
      if (centre) {
        const cx = (z.min[0] + z.max[0]) / 2;
        const cz = (z.min[2] + z.max[2]) / 2;
        let best = nodes[0];
        let bd = Infinity;
        for (const n of nodes) {
          const d = (g.x[n] - cx) ** 2 + (g.z[n] - cz) ** 2;
          if (d < bd) {
            bd = d;
            best = n;
          }
        }
        b.holdNode = best;
      } else b.holdNode = nodes[Math.floor(Math.random() * nodes.length)];
    }
    return [g.x[b.holdNode], g.y[b.holdNode], g.z[b.holdNode]];
  }

  /** Next step along the path to `goal`: direction to walk and whether to jump. */
  private follow(p: Player, b: Brain, g: NavGraph, goal: P3): { yaw: number; jump: boolean } | null {
    const gn = nearestNode(g, goal[0], goal[1], goal[2], 6);
    if (gn < 0) return null;
    if (gn !== b.goalNode || b.path.length === 0 || this.now > b.repathAt) {
      const start = nearestNode(g, p.move.x, p.move.y, p.move.z, 4);
      const path = findPath(g, start, gn);
      b.goalNode = gn;
      b.repathAt = this.now + 4000 + Math.random() * 2000;
      if (!path) {
        b.path = [];
        return null;
      }
      b.path = path;
      b.pathIdx = 0;
    }
    // advance along the path
    while (b.pathIdx < b.path.length) {
      const i = b.path[b.pathIdx];
      const d = Math.hypot(g.x[i] - p.move.x, g.z[i] - p.move.z);
      if (d < 0.55 && Math.abs(g.y[i] - p.move.y) < 1.2) b.pathIdx++;
      else break;
    }
    if (b.pathIdx >= b.path.length) return null; // arrived
    // look a few nodes ahead for smoother walking (same height only)
    let aim = b.path[b.pathIdx];
    for (let k = 1; k <= 3 && b.pathIdx + k < b.path.length; k++) {
      const n = b.path[b.pathIdx + k];
      if (Math.abs(g.y[n] - p.move.y) > 0.3) break;
      if (isJumpEdge(g, b.path[b.pathIdx + k - 1], n)) break;
      aim = n;
    }
    const prev = b.pathIdx > 0 ? b.path[b.pathIdx - 1] : -1;
    const cur = b.path[b.pathIdx];
    let jump =
      prev >= 0 && isJumpEdge(g, prev, cur) && Math.hypot(g.x[cur] - p.move.x, g.z[cur] - p.move.z) < 1.2;
    // stuck detection: barely moved for a while -> jump, then re-plan
    if (this.now > b.stuckCheck) {
      const moved = Math.hypot(p.move.x - b.lastX, p.move.z - b.lastZ);
      b.lastX = p.move.x;
      b.lastZ = p.move.z;
      b.stuckCheck = this.now + 900;
      if (moved < 0.35) {
        b.stuckLevel++;
        if (b.stuckLevel >= 3) {
          b.path = [];
          b.holdNode = -1;
          b.stuckLevel = 0;
        }
      } else b.stuckLevel = 0;
    }
    if (b.stuckLevel > 0) jump = true;
    const yaw = Math.atan2(-(g.x[aim] - p.move.x), -(g.z[aim] - p.move.z));
    return { yaw, jump };
  }

  /** WASD buttons that move in world direction `moveYaw` while looking at `lookYaw`. */
  private moveButtons(moveYaw: number, lookYaw: number): number {
    const rel = angDiff(moveYaw, lookYaw);
    let b = 0;
    const c = Math.cos(rel);
    const s = Math.sin(rel);
    if (c > 0.38) b |= Btn.Forward;
    if (c < -0.38) b |= Btn.Back;
    if (s > 0.38) b |= Btn.Left;
    if (s < -0.38) b |= Btn.Right;
    return b;
  }

  private perceive(p: Player, b: Brain, eye: P3): void {
    if (this.now < p.blindUntil) {
      b.target = null;
      return;
    }
    let best: Player | null = null;
    let bd = Infinity;
    for (const o of this.room.players.values()) {
      if (!o.alive || o === p || o.team === p.team) continue;
      const dx = o.move.x - eye[0];
      const dz = o.move.z - eye[2];
      const d = Math.hypot(dx, dz);
      if (d > 45) continue;
      // field of view ~150°, or anyone very close / already targeted
      const yawTo = Math.atan2(-dx, -dz);
      const inFov = Math.abs(angDiff(yawTo, b.yaw)) < 1.3 || d < 4 || o.id === b.target;
      if (!inFov) continue;
      const chest: P3 = [o.move.x, o.move.y + (o.move.crouch ? 0.85 : 1.3), o.move.z];
      if (!this.clearLine(eye, chest)) {
        const head: P3 = [o.move.x, o.move.y + (o.move.crouch ? 1.1 : 1.65), o.move.z];
        if (!this.clearLine(eye, head)) continue;
      }
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (best) {
      if (b.target !== best.id) {
        b.target = best.id;
        b.seenSince = this.now;
        const err = (1 - b.skill) * 0.25 + 0.03;
        b.errYaw = (Math.random() - 0.5) * err * 2;
        b.errPitch = (Math.random() - 0.5) * err;
      }
      b.lastSeen = this.now;
      b.lastSeenPos = [best.move.x, best.move.y, best.move.z];
      if (p.team === DEFENDERS && this.room.match) this.callOut(best);
    } else if (b.target && this.now - b.lastSeen > 1500) {
      b.target = null;
    } else if (b.target) {
      // lost sight briefly: keep looking where they were
      b.alertPos = b.lastSeenPos ? [b.lastSeenPos[0], b.lastSeenPos[1] + 1.3, b.lastSeenPos[2]] : null;
      b.alertUntil = this.now + 1500;
      b.target = null;
    }
  }

  private clearLine(a: P3, c: P3): boolean {
    const d: P3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 0.1) return true;
    const dir: P3 = [d[0] / len, d[1] / len, d[2] / len];
    for (const box of this.room.world.boxes) if (rayBox(a, dir, box, len - 0.2)) return false;
    return !this.room.grenades.smokeBetween(a, c);
  }

  /** Spend money like a sensible player. */
  private buy(p: Player): void {
    const r = this.room;
    const has = (id: string) => p.weapons.primary?.id === id;
    const m = () => p.money;
    if (!p.weapons.primary) {
      if (m() >= 5800 && Math.random() < 0.15) r.buy(p, 'nasr');
      else if (m() >= 3700) r.buy(p, p.team === ATTACKERS ? 'raad' : 'sahm');
      else if (m() >= 2700) r.buy(p, 'dhub');
      else if (m() >= 2200) r.buy(p, Math.random() < 0.5 ? 'wasp' : 'gnat');
      else if (m() >= 1900 && Math.random() < 0.4) r.buy(p, 'gnat');
    }
    if (m() >= 1000 && (p.armor < 100 || !p.helmet)) r.buy(p, 'vesthelm');
    else if (m() >= 650 && p.armor < 100) r.buy(p, 'vest');
    if (!p.weapons.primary && m() >= 650 && Math.random() < 0.5) r.buy(p, 'mamba');
    if (p.team === DEFENDERS && m() >= 400 && Math.random() < 0.5) r.buy(p, 'kit');
    if (m() >= 300 && Math.random() < 0.6) r.buy(p, 'rumman');
    if (m() >= 300 && Math.random() < 0.3) r.buy(p, 'dabab');
    if (m() >= 200 && Math.random() < 0.3) r.buy(p, 'barq');
    void has;
  }
}
