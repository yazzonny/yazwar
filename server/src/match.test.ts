import { describe, expect, it } from 'vitest';
import {
  BUY_TIME,
  Btn,
  CORE_TIME,
  DEFUSE_KIT_TIME,
  DEFUSE_TIME,
  ECON,
  LIVE_TIME,
  PLANT_TIME,
  ROUND_END_TIME,
  WEAPONS,
  lossBonus,
} from '@yazwar/shared';
import type { WebSocket } from 'ws';
import { Room, type Player } from './room.js';

function fakeSocket() {
  const sent: Record<string, unknown>[] = [];
  const ws = { OPEN: 1, readyState: 1, send: (d: string) => sent.push(JSON.parse(d)), close: () => {} };
  return { ws: ws as unknown as WebSocket, sent };
}

/** Room with one attacker (saqr) and one defender (aqrab) and a controllable clock. */
function setup(map = 'greenhouse') {
  let clock = 100000;
  const room = new Room('T', { map }, () => {});
  room.now = () => clock;
  const a = fakeSocket();
  const d = fakeSocket();
  const atk = (room.join(a.ws, 'atk', 0) as { player: Player }).player;
  const def = (room.join(d.ws, 'def', 0) as { player: Player }).player;
  const step = (seconds: number) => {
    const n = Math.round(seconds * 30);
    for (let i = 0; i < n; i++) {
      clock += 1000 / 30;
      room.update(1 / 30);
    }
  };
  return { room, atk, def, step, a, d };
}

function center(z: { min: number[]; max: number[] }): [number, number, number] {
  return [(z.min[0] + z.max[0]) / 2, z.min[1], (z.min[2] + z.max[2]) / 2];
}

describe('economy', () => {
  it('loss bonus grows by 500 per straight loss up to 3400', () => {
    expect([1, 2, 3, 4, 5, 6].map(lossBonus)).toEqual([1400, 1900, 2400, 2900, 3400, 3400]);
  });
});

describe('round state machine', () => {
  it('buy phase freezes, then the round goes live', () => {
    const { room, atk, def, step } = setup();
    expect(atk.team).toBe('saqr');
    expect(def.team).toBe('aqrab');
    room.startMatch();
    expect(room.match?.phase).toBe('buy');
    expect(room.match?.frozen()).toBe(true);
    expect(atk.money).toBe(ECON.start);
    expect(room.match?.core.carrier).toBe(atk.id);
    step(BUY_TIME + 0.1);
    expect(room.match?.phase).toBe('live');
  });

  it('eliminating the defenders wins the round; money is paid out', () => {
    const { room, atk, def, step } = setup();
    room.startMatch();
    step(BUY_TIME + 0.1);
    room.damage(atk, def, 'sparrow', 200, 0, 'chest', false);
    step(0.1);
    expect(room.match?.phase).toBe('roundEnd');
    expect(room.match?.winner).toBe('saqr');
    expect(room.match?.reason).toBe('elimination');
    expect(room.match?.score).toEqual({ saqr: 1, aqrab: 0 });
    expect(atk.money).toBe(ECON.start + WEAPONS.sparrow.killReward + ECON.win);
    expect(def.money).toBe(ECON.start + lossBonus(1));
    step(ROUND_END_TIME + 0.1);
    expect(room.match?.round).toBe(2);
    expect(room.match?.phase).toBe('buy');
    expect(def.alive).toBe(true);
  });

  it('defenders win when time runs out without a plant', () => {
    const { room, step } = setup();
    room.startMatch();
    step(BUY_TIME + LIVE_TIME + 0.2);
    expect(room.match?.winner).toBe('aqrab');
    expect(room.match?.reason).toBe('time');
  });

  it('planting on a site starts the Core timer; the explosion wins for the attackers', () => {
    const { room, atk, def, step } = setup();
    room.startMatch();
    step(BUY_TIME + 0.1);
    const [x, y, z] = center(room.map.sites.A);
    room.teleport(atk, x, y + 0.5, z, 0);
    step(0.3); // settle on the floor
    atk.lastButtons = Btn.Use;
    step(PLANT_TIME + 0.2);
    expect(room.match?.core.status).toBe('planted');
    expect(room.match?.phase).toBe('planted');
    expect(atk.money).toBe(ECON.start + ECON.plantBonus);
    // a defender standing right on the Core when it goes off dies
    room.teleport(def, x + 1, y + 0.5, z, 0);
    step(CORE_TIME + 0.2);
    expect(room.match?.winner).toBe('saqr');
    expect(room.match?.reason).toBe('explode');
    expect(def.alive).toBe(false);
  });

  it('moving cancels the plant', () => {
    const { room, atk, step } = setup();
    room.startMatch();
    step(BUY_TIME + 0.1);
    const [x, y, z] = center(room.map.sites.B);
    room.teleport(atk, x, y + 0.5, z, 0);
    step(0.3);
    atk.lastButtons = Btn.Use;
    step(PLANT_TIME / 2);
    atk.move.vx = 3; // walking
    step(1 / 30);
    expect(room.match?.core.plantProgress).toBe(0);
  });

  it('defusing (10 s, 5 s with a kit) wins for the defenders', () => {
    for (const kit of [false, true]) {
      const { room, atk, def, step } = setup();
      room.startMatch();
      step(BUY_TIME + 0.1);
      const [x, y, z] = center(room.map.sites.A);
      room.teleport(atk, x, y + 0.5, z, 0);
      step(0.3);
      atk.lastButtons = Btn.Use;
      step(PLANT_TIME + 0.2);
      expect(room.match?.core.status).toBe('planted');
      room.damage(def, atk, 'sparrow', 200, 0, 'chest', false); // attacker dies: round keeps going
      expect(room.match?.phase).toBe('planted');
      def.kit = kit;
      room.teleport(def, x + 0.5, y + 0.5, z, 0);
      step(0.3);
      def.lastButtons = Btn.Use;
      step((kit ? DEFUSE_KIT_TIME : DEFUSE_TIME) - 0.5);
      expect(room.match?.phase).toBe('planted');
      step(0.8);
      expect(room.match?.winner).toBe('aqrab');
      expect(room.match?.reason).toBe('defuse');
    }
  });

  it('buying: only in the buy zone, during buy time, with enough money', () => {
    const { room, atk, step } = setup();
    room.startMatch();
    room.buy(atk, 'raad'); // 2900 > 800
    expect(atk.weapons.primary).toBeNull();
    room.buy(atk, 'vest');
    expect(atk.armor).toBe(100);
    expect(atk.money).toBe(150);
    atk.money = 5000;
    room.buy(atk, 'raad');
    expect(atk.weapons.primary?.id).toBe('raad');
    room.buy(atk, 'kit'); // defenders only
    expect(atk.kit).toBe(false);
    step(BUY_TIME + 21);
    atk.money = 5000;
    room.buy(atk, 'gnat'); // too late
    expect(atk.weapons.primary?.id).toBe('raad');
  });

  it('sides swap at halftime (after round 7) and the match ends at 8 wins', () => {
    const { room, atk, def, step } = setup();
    room.startMatch();
    for (let r = 0; r < 7; r++) {
      step(BUY_TIME + 0.1);
      room.damage(atk, def, 'sparrow', 200, 0, 'chest', false);
      step(ROUND_END_TIME + 0.2);
    }
    // after 7 attacker wins the players swapped sides
    expect(room.match?.round).toBe(8);
    expect(atk.team).toBe('aqrab');
    expect(def.team).toBe('saqr');
    expect(room.match?.score).toEqual({ saqr: 0, aqrab: 7 });
    expect(atk.money).toBe(ECON.start);
    // the first player (now defending) wins one more round -> 8 wins
    step(BUY_TIME + 0.1);
    room.damage(atk, def, 'sparrow', 200, 0, 'chest', false);
    step(ROUND_END_TIME + 0.2);
    expect(room.match?.phase).toBe('matchEnd');
    step(13);
    expect(room.phase).toBe('lobby');
  });
});

describe('grenades', () => {
  function inOpen(room: Room, p: Player, x: number, z: number) {
    room.teleport(p, x, 0.5, z, 0);
  }

  it('buying respects the grenade limits (1 each, 2 flashes, 4 total)', () => {
    const { room, atk } = setup();
    room.startMatch();
    atk.money = 16000;
    for (const g of ['rumman', 'rumman', 'barq', 'barq', 'barq', 'dabab', 'wahm']) room.buy(atk, g);
    expect(atk.weapons.nades).toEqual({ rumman: 1, barq: 2, dabab: 1, wahm: 0 });
  });

  it('a frag hurts players in its radius (not through walls), a flash blinds, a smoke appears', () => {
    const { room, atk, def, step, d } = setup();
    room.startMatch();
    step(BUY_TIME + 0.1);
    // open floor in the north court of the greenhouse
    inOpen(room, atk, 0, -30);
    inOpen(room, def, 0, -32);
    step(0.3);
    const hp0 = def.hp;
    room.grenades.throw(atk, 'rumman', [0, -1, 0], true); // drop it at their feet
    step(2.2);
    expect(def.hp).toBeLessThan(hp0);
    room.grenades.throw(atk, 'barq', [0, -1, 0], true);
    step(2);
    expect(d.sent.some((m) => m.t === 'flash')).toBe(true);
    expect(def.blindUntil).toBeGreaterThan(room.now());
    room.grenades.throw(atk, 'dabab', [0, -1, 0], true);
    step(3.5);
    expect(room.grenades.smokes.length).toBe(1);
  });
});

describe('ground weapons', () => {
  it('G drops the held gun, walking over it picks it up again, dying drops the best gun', () => {
    const { room, atk, def, step } = setup();
    room.startMatch();
    atk.money = 5000;
    room.buy(atk, 'raad');
    step(BUY_TIME + 0.1);
    room.teleport(atk, 0, 0.5, -30, 0);
    room.teleport(def, 6, 0.5, -30, 0);
    step(0.3);
    room.items.input(atk, Btn.Drop);
    room.items.input(atk, 0);
    expect(atk.weapons.primary).toBeNull();
    expect(room.items.items.length).toBe(1);
    step(2); // lands, cooldown passes
    const it = room.items.items[0];
    room.teleport(atk, it.x, it.y + 0.3, it.z, 0);
    step(0.3);
    expect(atk.weapons.primary?.id).toBe('raad');
    expect(room.items.items.length).toBe(0);
    room.damage(def, atk, 'sparrow', 200, 0, 'chest', false);
    expect(room.items.items.length).toBe(1);
    expect(room.items.items[0].weapon.id).toBe('raad');
  });
});
