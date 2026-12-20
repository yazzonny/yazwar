import { describe, expect, it } from 'vitest';
import { Btn, INPUT_DT, WEAPONS, eyeHeight, type InputCmd } from '@yazwar/shared';
import type { WebSocket } from 'ws';
import { Room } from './room.js';

function fakeSocket() {
  const sent: Record<string, unknown>[] = [];
  const ws = { OPEN: 1, readyState: 1, send: (d: string) => sent.push(JSON.parse(d)) };
  return { ws: ws as unknown as WebSocket, sent };
}

describe('room combat', () => {
  it('spawns dummies for a lone player and removes them when a second joins', () => {
    const room = new Room('T', { map: 'greenhouse' }, () => {});
    room.join(fakeSocket().ws, 'a', 0);
    expect([...room.players.values()].filter((p) => p.dummy).length).toBe(4);
    room.join(fakeSocket().ws, 'b', 0);
    expect([...room.players.values()].filter((p) => p.dummy).length).toBe(0);
  });

  it('shooting a dummy hurts it, kills it, and it respawns', () => {
    let clock = 10000;
    const room = new Room('T', { map: 'greenhouse' }, () => {});
    room.now = () => clock;
    const s = fakeSocket();
    const me = (room.join(s.ws, 'a', 0) as { player: ReturnType<Room['addPlayer']> }).player;
    const dummy = [...room.players.values()].find((p) => p.dummy)!;
    // put both on an open floor in the north court, facing each other, 8 m apart
    const at = { x: 0, y: 0, z: -30 };
    room.teleport(me, at.x, at.y, at.z + 8, 0);
    room.teleport(dummy, at.x, at.y, at.z, Math.PI);
    dummy.dummy = false;
    dummy.bot = false; // no AI at all: a still target // freeze it (no AI inputs)
    me.viewTime = clock;
    // aim at chest: pitch toward chest height
    const dy = 1.3 - eyeHeight(false);
    const pitch = Math.atan2(dy, 8);
    let seq = 0;
    const cmds = (n: number, buttons: number): InputCmd[] =>
      Array.from({ length: n }, () => ({ seq: ++seq, buttons, yaw: 0, pitch, slot: 0 }));
    room.queueInputs(me, cmds(40, 0)); // deploy
    for (let i = 0; i < 40; i++) {
      clock += 1000 / 30;
      room.update(1 / 30);
    }
    me.viewTime = clock;
    room.queueInputs(me, [...cmds(1, Btn.Fire), ...cmds(1, 0)]);
    clock += 1000 / 30;
    room.update(1 / 30);
    expect(dummy.hp).toBe(100 - WEAPONS.raad.damage);
    const hit = s.sent.find((m) => m.t === 'hit') as { part: string } | undefined;
    expect(['chest', 'arms']).toContain(hit?.part); // facing us in a firing stance: arms are in front
    // keep tapping until dead
    for (let i = 0; i < 20 && dummy.alive; i++) {
      room.queueInputs(me, [...cmds(1, Btn.Fire), ...cmds(14, 0)]);
      for (let k = 0; k < 8; k++) {
        clock += 1000 / 30;
        room.update(1 / 30);
      }
      me.viewTime = clock;
    }
    expect(dummy.alive).toBe(false);
    expect(me.kills).toBe(1);
    expect(s.sent.some((m) => m.t === 'kill')).toBe(true);
    clock += 3100;
    room.update(1 / 30);
    expect(dummy.alive).toBe(true);
    expect(dummy.hp).toBe(100);
  });

  it('lag compensation hits where the target was on the shooter screen', () => {
    let clock = 50000;
    const room = new Room('T', { map: 'greenhouse' }, () => {});
    room.now = () => clock;
    const me = (room.join(fakeSocket().ws, 'a', 0) as { player: ReturnType<Room['addPlayer']> }).player;
    const dummy = [...room.players.values()].find((p) => p.dummy)!;
    dummy.dummy = false;
    dummy.bot = false; // no AI at all: a still target
    room.teleport(me, 0, 0, -22, 0);
    room.teleport(dummy, 0, 0, -30, 0);
    let seq = 0;
    const pitch = Math.atan2(1.3 - eyeHeight(false), 8);
    room.queueInputs(
      me,
      Array.from({ length: 40 }, () => ({ seq: ++seq, buttons: 0, yaw: 0, pitch, slot: 0 })),
    );
    for (let i = 0; i < 40; i++) {
      clock += 1000 / 30;
      room.update(1 / 30);
    }
    const seen = clock;
    // dummy steps 2 m sideways after the moment the shooter saw it
    for (let i = 0; i < 4; i++) {
      clock += 1000 / 30;
      room.teleport(dummy, 2, 0, -30, 0);
      room.update(1 / 30);
    }
    me.viewTime = seen;
    room.queueInputs(me, [{ seq: ++seq, buttons: Btn.Fire, yaw: 0, pitch, slot: 0 }]);
    clock += 1000 / 30;
    room.update(1 / 30);
    expect(dummy.hp).toBeLessThan(100);
    void INPUT_DT;
  });
});

describe('bot difficulty', () => {
  it('host can set easy/normal/hard; skill ranges follow and bad values are ignored', async () => {
    const { parseClientMsg } = await import('@yazwar/shared');
    const { rollSkill } = await import('./bots.js');
    const room = new Room('T', { map: 'greenhouse' }, () => {});
    const host = (room.join(fakeSocket().ws, 'host', 0) as { player: ReturnType<Room['addPlayer']> }).player!;
    const bot = room.addBot('aqrab')!;
    expect(room.lobbyMsg().bots).toBe('normal');
    room.handle(host, parseClientMsg({ t: 'settings', bots: 'hard' })!);
    expect(room.lobbyMsg().bots).toBe('hard');
    expect(room.botAI.brain(bot).skill).toBeGreaterThanOrEqual(0.82);
    room.handle(host, parseClientMsg({ t: 'settings', bots: 'easy' })!);
    expect(room.botAI.brain(bot).skill).toBeLessThanOrEqual(0.28);
    // unknown level is dropped by the decoder
    room.handle(host, parseClientMsg({ t: 'settings', bots: 'godlike' })!);
    expect(room.lobbyMsg().bots).toBe('easy');
    for (let i = 0; i < 50; i++) {
      const s = rollSkill('normal');
      expect(s).toBeGreaterThanOrEqual(0.35);
      expect(s).toBeLessThanOrEqual(0.75);
    }
  });

  it('only the host can change it', async () => {
    const { parseClientMsg } = await import('@yazwar/shared');
    const room = new Room('T', { map: 'greenhouse' }, () => {});
    room.join(fakeSocket().ws, 'host', 0);
    const guest = (room.join(fakeSocket().ws, 'guest', 0) as { player: ReturnType<Room['addPlayer']> })
      .player!;
    room.handle(guest, parseClientMsg({ t: 'settings', bots: 'hard' })!);
    expect(room.lobbyMsg().bots).toBe('normal');
  });
});
