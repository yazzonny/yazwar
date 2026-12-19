import type { HitPart } from './hitscan.js';
import { HEAD_MULT, LEG_MULT, RANGE_FALLOFF, STOMACH_MULT, type WeaponDef } from './weapons.js';

export interface DamageResult {
  health: number;
  armor: number;
}

/** Damage dealt by any bullet to the head (more than full health + armour). */
export const HEADSHOT_DAMAGE = 200;

export function partMult(part: HitPart): number {
  return part === 'head' ? HEAD_MULT : part === 'stomach' ? STOMACH_MULT : part === 'legs' ? LEG_MULT : 1;
}

/**
 * Damage from one bullet. Armour (vest) covers the body; the head is covered only with a helmet.
 * Armoured hits pass `armorPen` of the damage to health and wear the armour by half the absorbed part.
 */
export function computeDamage(
  def: WeaponDef,
  part: HitPart,
  dist: number,
  armor: number,
  helmet: boolean,
  factor = 1,
  backstab = false,
): DamageResult {
  // a bullet in the head always kills, helmet or not
  if (part === 'head' && def.kind !== 'melee' && def.kind !== 'grenade')
    return { health: HEADSHOT_DAMAGE, armor: 0 };
  let dmg: number;
  if (def.kind === 'melee') dmg = backstab && def.backstab ? def.backstab : def.damage;
  else {
    dmg = def.damage * partMult(part) * factor;
    if (dist > def.range) dmg *= 1 - RANGE_FALLOFF;
  }
  const covered = armor > 0 && (part !== 'head' || helmet);
  if (!covered) return { health: Math.round(dmg), armor: 0 };
  let hp = dmg * def.armorPen;
  const absorbed = dmg - hp;
  let wear = absorbed / 2;
  if (wear > armor) {
    // armour ran out: the rest goes to health
    hp += (wear - armor) * 2;
    wear = armor;
  }
  return { health: Math.round(hp), armor: Math.round(wear) };
}

/** True when the attacker stands behind the victim (both looking roughly the same way). */
export function isBackstab(attackerYaw: number, victimYaw: number): boolean {
  return Math.cos(attackerYaw - victimYaw) > 0.5;
}
