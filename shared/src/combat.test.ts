import { describe, expect, it } from 'vitest';
import {
  createWeaponState,
  currentHeld,
  giveGrenade,
  grenadeCount,
  stepWeapon,
  type WeaponEvent,
} from './combat.js';
import { INPUT_DT } from './constants.js';
import { computeDamage, isBackstab } from './damage.js';
import { eyeHeight, traceBullet, type HitTarget } from './hitscan.js';
import { Btn, SlotKey, type InputCmd } from './protocol.js';
import { WEAPONS } from './weapons.js';

const still = { speed: 0, onGround: true, crouch: false };
const cmd = (seq: number, buttons: number, slot = 0): InputCmd => ({ seq, buttons, yaw: 0, pitch: 0, slot });

function run(ws: ReturnType<typeof createWeaponState>, frames: number, buttons: number, seq0 = 0) {
  const ev: WeaponEvent[] = [];
  for (let i = 0; i < frames; i++) stepWeapon(ws, cmd(seq0 + i, buttons), INPUT_DT, still, ev);
  return ev;
}

describe('weapon logic', () => {
  it('full auto fires at the weapon rate and empties the magazine', () => {
    const ws = createWeaponState('raad');
    run(ws, 60, 0); // deploy
    const ev = run(ws, 60 * 5, Btn.Fire, 100);
    const fires = ev.filter((e) => e.type === 'fire').length;
    expect(fires).toBe(WEAPONS.raad.mag);
    expect(ev.some((e) => e.type === 'reload')).toBe(true);
  });

  it('semi-auto pistol needs a new click per shot', () => {
    const ws = createWeaponState(null);
    run(ws, 60, 0);
    expect(run(ws, 60, Btn.Fire).filter((e) => e.type === 'fire').length).toBe(1);
  });

  it('reload refills from reserve', () => {
    const ws = createWeaponState('raad');
    run(ws, 60, 0);
    run(ws, 20, Btn.Fire);
    const h = currentHeld(ws);
    const before = h.mag + h.reserve;
    run(ws, 1, 0);
    run(ws, 1, Btn.Reload);
    run(ws, Math.ceil(WEAPONS.raad.reloadTime * 60) + 2, 0);
    expect(h.mag).toBe(WEAPONS.raad.mag);
    expect(h.mag + h.reserve).toBe(before);
  });

  it('is deterministic (same inputs, same bullet directions)', () => {
    const a = createWeaponState('raad');
    const b = createWeaponState('raad');
    expect(JSON.stringify(run(a, 200, Btn.Fire))).toBe(JSON.stringify(run(b, 200, Btn.Fire)));
  });

  it('switches to the knife and back', () => {
    const ws = createWeaponState('sahm');
    stepWeapon(ws, cmd(0, 0, SlotKey.Melee), INPUT_DT, still, null);
    expect(currentHeld(ws).id).toBe('khanjar');
    stepWeapon(ws, cmd(1, 0, SlotKey.Primary), INPUT_DT, still, null);
    expect(currentHeld(ws).id).toBe('sahm');
  });

  it('recoil climbs over a spray', () => {
    const ws = createWeaponState('raad');
    run(ws, 60, 0);
    const dirs = run(ws, 120, Btn.Fire)
      .filter((e) => e.type === 'fire')
      .map((e) => (e.type === 'fire' ? e.dirs[0][1] : 0));
    expect(dirs[9]).toBeGreaterThan(dirs[0] + 0.05);
  });
});

describe('hitscan', () => {
  const target: HitTarget = { id: 7, x: 0, y: 0, z: -10, crouch: false };
  it('hits the head at eye level and legs low', () => {
    const r = traceBullet([0, 1.65, 0], [0, 0, -1], 100, [], [target], 0, () => false);
    expect(r.hit?.part).toBe('head');
    const l = traceBullet([0, 0.5, 0], [0, 0, -1], 100, [], [target], 0, () => false);
    expect(l.hit?.part).toBe('legs');
  });
  it('a crouched target is missed at standing head height', () => {
    const r = traceBullet([0, 1.65, 0], [0, 0, -1], 100, [], [{ ...target, crouch: true }], 0, () => false);
    expect(r.hit).toBeNull();
  });
  it('thin walls are penetrated with less damage, thick walls stop the bullet', () => {
    const thin = [{ minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -5.2, maxZ: -5 }];
    const thick = [{ minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -7, maxZ: -5 }];
    const a = traceBullet([0, 1.3, 0], [0, 0, -1], 100, thin, [target], 0.5, () => false);
    expect(a.hit?.factor).toBeCloseTo(0.6);
    expect(traceBullet([0, 1.3, 0], [0, 0, -1], 100, thin, [target], 0, () => false).hit).toBeNull();
    expect(traceBullet([0, 1.3, 0], [0, 0, -1], 100, thick, [target], 0.5, () => false).hit).toBeNull();
  });
  it('hitboxes turn with the body: a narrow side profile', () => {
    // seen from the side (target facing -Z, shooter on its right at +X), the body is only ~0.3 m deep
    const side: HitTarget = { id: 1, x: 0, y: 0, z: 0, crouch: false, yaw: 0 };
    const hit = (o: [number, number, number], d: [number, number, number]) =>
      traceBullet(o, d, 100, [], [side], 0, () => false).hit?.part ?? null;
    expect(hit([10, 1.3, 0.0], [-1, 0, 0])).toBe('chest');
    expect(hit([10, 1.3, 0.25], [-1, 0, 0])).toBeNull(); // behind the back: miss
    // turned 90 degrees, the same shot now crosses the wide side of the body
    expect(
      traceBullet([10, 1.3, 0.1], [-1, 0, 0], 100, [], [{ ...side, yaw: Math.PI / 2 }], 0, () => false).hit
        ?.part,
    ).toBe('chest');
    expect(hit([10, 1.3, 0.1], [-1, 0, 0])).toBe('chest');
    // arms held forward in the firing stance
    expect(hit([0.0, 1.3, -10], [0, 0, 1])).toBe('arms');
  });
  it('crouched hitboxes sit where the crouched model is', () => {
    const c: HitTarget = { id: 1, x: 0, y: 0, z: -10, crouch: true, yaw: Math.PI };
    expect(traceBullet([0, eyeHeight(true), 0], [0, 0, -1], 100, [], [c], 0, () => false).hit?.part).toBe(
      'head',
    );
  });
  it('skips teammates', () => {
    expect(traceBullet([0, 1.3, 0], [0, 0, -1], 100, [], [target], 0, (id) => id === 7).hit).toBeNull();
  });
});

describe('damage', () => {
  it('a bullet in the head always kills, helmet or not, with any gun', () => {
    for (const id of ['sparrow', 'hornet', 'gnat', 'raad', 'nasr', 'boar'] as const) {
      expect(computeDamage(WEAPONS[id], 'head', 5, 0, false).health).toBeGreaterThanOrEqual(100);
      expect(computeDamage(WEAPONS[id], 'head', 150, 100, true).health).toBeGreaterThanOrEqual(100);
    }
    // the knife has no headshot bonus
    expect(computeDamage(WEAPONS.khanjar, 'head', 1, 0, false).health).toBe(35);
  });
  it('falloff beyond range and armour on body', () => {
    const d = WEAPONS.sparrow;
    expect(computeDamage(d, 'chest', 100, 0, false).health).toBe(Math.round(24 * 0.85));
    const armored = computeDamage(d, 'chest', 5, 100, false);
    expect(armored.health).toBe(12);
    expect(armored.armor).toBe(6);
  });
  it('knife backstab', () => {
    expect(isBackstab(0, 0.2)).toBe(true);
    expect(isBackstab(0, Math.PI)).toBe(false);
    expect(computeDamage(WEAPONS.khanjar, 'chest', 1, 0, false, 1, true).health).toBe(90);
  });
});

describe('grenades in hand', () => {
  it('slot 4 selects grenades, a click throws one, then it falls back to a gun', () => {
    const ws = createWeaponState(null);
    giveGrenade(ws, 'rumman');
    giveGrenade(ws, 'barq');
    const ev: WeaponEvent[] = [];
    stepWeapon(ws, cmd(1, 0, SlotKey.Grenade), INPUT_DT, still, ev);
    expect(ws.cur).toBe('grenade');
    expect(currentHeld(ws).id).toBe('rumman');
    stepWeapon(ws, cmd(2, 0, SlotKey.Grenade), INPUT_DT, still, ev); // cycle
    expect(currentHeld(ws).id).toBe('barq');
    for (let i = 3; i < 60; i++) stepWeapon(ws, cmd(i, 0), INPUT_DT, still, ev);
    stepWeapon(ws, cmd(60, Btn.Fire), INPUT_DT, still, ev);
    expect(ev.some((e) => e.type === 'throw' && e.grenade === 'barq')).toBe(true);
    expect(ws.nades.barq).toBe(0);
    expect(currentHeld(ws).id).toBe('rumman');
    for (let i = 61; i < 120; i++) stepWeapon(ws, cmd(i, 0), INPUT_DT, still, ev);
    stepWeapon(ws, cmd(120, Btn.Fire), INPUT_DT, still, ev);
    expect(grenadeCount(ws)).toBe(0);
    expect(ws.cur).toBe('secondary');
  });
});
