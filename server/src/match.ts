import {
  ATTACKERS,
  BUY_GRACE,
  BUY_TIME,
  Btn,
  CORE_BLAST_DAMAGE,
  CORE_BLAST_RADIUS,
  CORE_TIME,
  DEFENDERS,
  DEFUSE_KIT_TIME,
  DEFUSE_RANGE,
  DEFUSE_TIME,
  ECON,
  HALFTIME_ROUND,
  LIVE_TIME,
  MATCH_END_TIME,
  MAX_ROUNDS,
  PICKUP_RANGE,
  PLANT_TIME,
  ROUND_END_TIME,
  WEAPONS,
  WIN_ROUNDS,
  clampMoney,
  lossBonus,
  type CoreInfo,
  type GameInfo,
  type MapZone,
  type P3,
  type Phase,
  type RoundReason,
  type SiteId,
  type Team,
  type WeaponId,
} from '@yazwar/shared';
import type { Player, Room } from './room.js';

interface CoreState {
  status: CoreInfo['status'];
  carrier: string | null;
  pos: P3 | null;
  site: SiteId | null;
  explodeAt: number;
  planter: string | null;
  plantProgress: number;
  plantBy: string | null;
  defuseProgress: number;
  defuseBy: string | null;
}

const other = (t: Team): Team => (t === 'saqr' ? 'aqrab' : 'saqr');

/**
 * Round state machine and economy for one match:
 * buy (frozen) -> live -> [planted] -> roundEnd -> next round ... -> matchEnd -> lobby.
 * Saqr always attack and Aqrab always defend; players swap teams at halftime.
 */
export class Match {
  phase: Phase = 'buy';
  phaseEnd = 0;
  round = 0;
  score: Record<Team, number> = { saqr: 0, aqrab: 0 };
  lossStreak: Record<Team, number> = { saqr: 0, aqrab: 0 };
  winner: Team | undefined;
  reason: RoundReason | undefined;
  mvp: string | undefined;
  core: CoreState = Match.emptyCore();
  /** Server time the buy phase ended (for the buy grace window). */
  private liveSince = 0;

  constructor(private readonly room: Room) {}

  static emptyCore(): CoreState {
    return {
      status: 'none',
      carrier: null,
      pos: null,
      site: null,
      explodeAt: 0,
      planter: null,
      plantProgress: 0,
      plantBy: null,
      defuseProgress: 0,
      defuseBy: null,
    };
  }

  private get now(): number {
    return this.room.now();
  }

  /** Fresh match: reset score and money, then round 1. */
  start(): void {
    this.score = { saqr: 0, aqrab: 0 };
    this.lossStreak = { saqr: 0, aqrab: 0 };
    this.round = 0;
    for (const p of this.room.players.values()) {
      p.money = ECON.start;
      p.kills = p.deaths = p.mvps = 0;
      this.room.resetLoadout(p);
      p.alive = false; // everyone respawns fresh in round 1
    }
    this.nextRound();
  }

  private nextRound(): void {
    this.round++;
    this.phase = 'buy';
    this.phaseEnd = this.now + BUY_TIME * 1000;
    this.winner = this.reason = this.mvp = undefined;
    this.core = Match.emptyCore();
    this.room.grenades.clear();
    this.room.items.clear();
    const idx: Record<Team, number> = { saqr: 0, aqrab: 0 };
    for (const p of this.room.players.values()) {
      p.roundKills = 0;
      if (!p.alive) this.room.resetLoadout(p); // the dead lose their gear
      p.spawnIndex = idx[p.team]++;
      this.room.spawnForRound(p);
    }
    // the Core goes to a random attacker (humans and bots alike)
    const atk = [...this.room.players.values()].filter((p) => p.team === ATTACKERS && p.connected);
    if (atk.length) {
      const c = atk[Math.floor(Math.random() * atk.length)];
      this.core.status = 'carried';
      this.core.carrier = c.id;
    }
    this.room.notice('round_start', [String(this.round)]);
  }

  /** Movement and shooting are locked during the buy phase. */
  frozen(): boolean {
    return this.phase === 'buy';
  }

  /** Buying is allowed in the buy phase and BUY_GRACE seconds after it, inside your team's spawn area. */
  canBuy(p: Player): boolean {
    if (!p.alive) return false;
    const inTime =
      this.phase === 'buy' || (this.phase === 'live' && this.now - this.liveSince < BUY_GRACE * 1000);
    return inTime && this.room.inBuyZone(p);
  }

  carrier(): Player | undefined {
    return this.core.carrier ? this.room.players.get(this.core.carrier) : undefined;
  }

  /** Per-tick update: phase timers, Core pickup/plant/defuse, win checks. */
  tick(): void {
    const now = this.now;
    switch (this.phase) {
      case 'buy':
        if (now >= this.phaseEnd) {
          this.phase = 'live';
          this.phaseEnd = now + LIVE_TIME * 1000;
          this.liveSince = now;
        }
        return;
      case 'live':
        this.updateCore();
        if (this.phase !== 'live') return;
        if (this.checkElimination()) return;
        if (now >= this.phaseEnd) this.endRound(DEFENDERS, 'time');
        return;
      case 'planted':
        this.updateDefuse();
        if (this.phase !== 'planted') return;
        if (now >= this.core.explodeAt) {
          this.explode();
          return;
        }
        this.checkElimination();
        return;
      case 'roundEnd':
        if (now >= this.phaseEnd) this.afterRoundEnd();
        return;
      case 'matchEnd':
        if (now >= this.phaseEnd) this.room.endMatch();
        return;
      default:
        return;
    }
  }

  private alive(team: Team): number {
    let n = 0;
    for (const p of this.room.players.values()) if (p.team === team && p.alive) n++;
    return n;
  }

  private teamSize(team: Team): number {
    let n = 0;
    for (const p of this.room.players.values()) if (p.team === team) n++;
    return n;
  }

  /** A side with nobody on it never "loses by elimination" (lets one person practise alone). */
  private checkElimination(): boolean {
    const aAlive = this.alive(ATTACKERS);
    const dAlive = this.alive(DEFENDERS);
    if (this.teamSize(DEFENDERS) > 0 && dAlive === 0) {
      this.endRound(ATTACKERS, 'elimination');
      return true;
    }
    if (this.phase === 'live' && this.teamSize(ATTACKERS) > 0 && aAlive === 0) {
      this.endRound(DEFENDERS, 'elimination');
      return true;
    }
    return false;
  }

  private updateCore(): void {
    const c = this.core;
    if (c.status === 'carried') {
      const p = this.carrier();
      if (!p || !p.alive || !p.connected) {
        this.drop(p);
        return;
      }
      // planting: hold Use, stand still on a site
      const site = this.siteAt(p);
      const still = Math.hypot(p.move.vx, p.move.vz) < 0.35 && p.move.onGround;
      if (site && still && p.lastButtons & Btn.Use) {
        if (c.plantProgress === 0) this.room.broadcast({ t: 'core', event: 'plant_start', by: p.id, site });
        c.plantBy = p.id;
        c.plantProgress += 1 / 30 / PLANT_TIME;
        if (c.plantProgress >= 1) this.plant(p, site);
      } else {
        c.plantProgress = 0;
        c.plantBy = null;
      }
    } else if (c.status === 'dropped' && c.pos) {
      for (const p of this.room.players.values()) {
        if (p.team !== ATTACKERS || !p.alive) continue;
        if (dist(p, c.pos) < PICKUP_RANGE) {
          c.status = 'carried';
          c.carrier = p.id;
          c.pos = null;
          this.room.broadcast({ t: 'core', event: 'pickup', by: p.id });
          break;
        }
      }
    }
  }

  /** Drop the Core where its carrier is (on death or with G). */
  drop(p: Player | undefined): void {
    const c = this.core;
    if (c.status !== 'carried') return;
    c.status = 'dropped';
    c.carrier = null;
    c.plantProgress = 0;
    c.pos = p ? [p.move.x, p.move.y, p.move.z] : (c.pos ?? null);
    if (!c.pos) {
      const s = this.room.map.spawns[ATTACKERS][0];
      c.pos = [s.pos[0], s.pos[1], s.pos[2]];
    }
    this.room.broadcast({ t: 'core', event: 'drop', pos: c.pos });
  }

  private siteAt(p: Player): SiteId | null {
    const inZone = (z: MapZone) =>
      p.move.x >= z.min[0] &&
      p.move.x <= z.max[0] &&
      p.move.z >= z.min[2] &&
      p.move.z <= z.max[2] &&
      p.move.y >= z.min[1] - 0.5 &&
      p.move.y <= z.max[1];
    if (inZone(this.room.map.sites.A)) return 'A';
    if (inZone(this.room.map.sites.B)) return 'B';
    return null;
  }

  private plant(p: Player, site: SiteId): void {
    const c = this.core;
    c.status = 'planted';
    c.carrier = null;
    c.pos = [p.move.x, p.move.y, p.move.z];
    c.site = site;
    c.planter = p.id;
    c.plantProgress = 0;
    c.explodeAt = this.now + CORE_TIME * 1000;
    this.phase = 'planted';
    this.phaseEnd = c.explodeAt;
    p.roundKills += 1; // planting counts toward round MVP
    for (const q of this.room.players.values())
      if (q.team === ATTACKERS) q.money = clampMoney(q.money + ECON.plantBonus);
    this.room.broadcast({ t: 'core', event: 'planted', by: p.id, pos: c.pos, site });
  }

  private updateDefuse(): void {
    const c = this.core;
    if (!c.pos) return;
    let defuser: Player | undefined = c.defuseBy ? this.room.players.get(c.defuseBy) : undefined;
    const holding = (p: Player | undefined) =>
      !!p &&
      p.alive &&
      p.team === DEFENDERS &&
      !!(p.lastButtons & Btn.Use) &&
      dist(p, c.pos as P3) < DEFUSE_RANGE &&
      Math.hypot(p.move.vx, p.move.vz) < 0.35;
    if (!holding(defuser)) {
      defuser = undefined;
      c.defuseBy = null;
      c.defuseProgress = 0;
      for (const p of this.room.players.values()) {
        if (holding(p)) {
          defuser = p;
          c.defuseBy = p.id;
          this.room.broadcast({ t: 'core', event: 'defuse_start', by: p.id });
          break;
        }
      }
    }
    if (!defuser) return;
    c.defuseProgress += 1 / 30 / (defuser.kit ? DEFUSE_KIT_TIME : DEFUSE_TIME);
    if (c.defuseProgress >= 1) {
      c.status = 'defused';
      defuser.roundKills += 1;
      for (const q of this.room.players.values())
        if (q.team === DEFENDERS) q.money = clampMoney(q.money + ECON.defuseBonus);
      this.room.broadcast({ t: 'core', event: 'defused', by: defuser.id, pos: c.pos });
      this.endRound(DEFENDERS, 'defuse');
    }
  }

  private explode(): void {
    const c = this.core;
    c.status = 'exploded';
    const pos = c.pos as P3;
    this.room.broadcast({ t: 'core', event: 'exploded', pos });
    const planter = c.planter ? this.room.players.get(c.planter) : undefined;
    for (const p of this.room.players.values()) {
      if (!p.alive) continue;
      const d = Math.hypot(p.move.x - pos[0], p.move.y - pos[1], p.move.z - pos[2]);
      if (d >= CORE_BLAST_RADIUS) continue;
      const dmg = Math.round(CORE_BLAST_DAMAGE * (1 - d / CORE_BLAST_RADIUS));
      this.room.blastDamage(planter ?? p, p, dmg, 'core');
    }
    this.endRound(ATTACKERS, 'explode');
  }

  /** Kill rewards (called by the room when someone dies). */
  onKill(killer: Player, victim: Player, weapon: WeaponId | 'core' | string): void {
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    if (killer === victim) return;
    if (killer.team === victim.team) {
      killer.money = clampMoney(killer.money - ECON.teamKillPenalty);
      return;
    }
    killer.roundKills++;
    const def = (WEAPON_REWARD as Record<string, number>)[weapon] ?? 300;
    killer.money = clampMoney(killer.money + def);
    if (this.core.carrier === victim.id) this.drop(victim);
  }

  private endRound(winner: Team, reason: RoundReason): void {
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    this.phase = 'roundEnd';
    this.phaseEnd = this.now + ROUND_END_TIME * 1000;
    this.winner = winner;
    this.reason = reason;
    this.score[winner]++;
    const loser = other(winner);
    this.lossStreak[winner] = 0;
    this.lossStreak[loser]++;
    let best: Player | undefined;
    for (const p of this.room.players.values()) {
      if (p.team === winner) {
        p.money = clampMoney(p.money + ECON.win);
        if (!best || p.roundKills > best.roundKills) best = p;
      } else p.money = clampMoney(p.money + lossBonus(this.lossStreak[loser]));
    }
    if (best && best.roundKills > 0) {
      best.mvps++;
      this.mvp = best.id;
    }
    this.room.broadcast({ t: 'round', winner, reason, mvp: this.mvp, score: { ...this.score } });
  }

  private afterRoundEnd(): void {
    const done = this.score.saqr >= WIN_ROUNDS || this.score.aqrab >= WIN_ROUNDS || this.round >= MAX_ROUNDS;
    if (done) {
      this.phase = 'matchEnd';
      this.phaseEnd = this.now + MATCH_END_TIME * 1000;
      const w: Team | 'draw' =
        this.score.saqr === this.score.aqrab ? 'draw' : this.score.saqr > this.score.aqrab ? 'saqr' : 'aqrab';
      let mvp: Player | undefined;
      for (const p of this.room.players.values())
        if (!mvp || p.mvps > mvp.mvps || (p.mvps === mvp.mvps && p.kills > mvp.kills)) mvp = p;
      this.room.broadcast({ t: 'matchEnd', winner: w, score: { ...this.score }, mvp: mvp?.id });
      return;
    }
    if (this.round === HALFTIME_ROUND) this.halftime();
    this.nextRound();
  }

  /** Swap sides: every player changes team, the score follows the players, money resets. */
  private halftime(): void {
    for (const p of this.room.players.values()) {
      p.team = other(p.team);
      p.money = ECON.start;
      this.room.resetLoadout(p);
      p.alive = false;
    }
    this.score = { saqr: this.score.aqrab, aqrab: this.score.saqr };
    this.lossStreak = { saqr: 0, aqrab: 0 };
    this.room.notice('halftime');
    this.room.markLobbyDirty();
  }

  /** What a given team may see. */
  info(viewer: Team): GameInfo {
    const c = this.core;
    const core: CoreInfo = { status: c.status };
    if (c.status === 'carried' && viewer === ATTACKERS) core.carrier = c.carrier ?? undefined;
    if (c.status !== 'carried' && c.pos) core.pos = [round2(c.pos[0]), round2(c.pos[1]), round2(c.pos[2])];
    if (c.status === 'dropped' && viewer === DEFENDERS) core.pos = undefined; // defenders don't see a dropped Core on radar
    if (c.site) core.site = c.site;
    if (c.status === 'planted') core.timer = Math.max(0, (c.explodeAt - this.now) / 1000);
    if (c.plantProgress > 0) core.plant = c.plantProgress;
    if (c.defuseProgress > 0) core.defuse = c.defuseProgress;
    return {
      phase: this.phase,
      time: Math.max(0, (this.phaseEnd - this.now) / 1000),
      round: this.round,
      score: { ...this.score },
      core,
      winner: this.winner,
      reason: this.reason,
      mvp: this.mvp,
    };
  }
}

/** Kill reward per weapon (from the weapon table; grenades and the Core pay the default). */
const WEAPON_REWARD: Record<string, number> = Object.fromEntries(
  Object.values(WEAPONS).map((w) => [w.id, w.killReward]),
);

function dist(p: Player, pos: P3): number {
  return Math.hypot(p.move.x - pos[0], (p.move.y - pos[1]) * 0.6, p.move.z - pos[2]);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
