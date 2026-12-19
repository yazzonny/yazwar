/**
 * Weapon definitions. All numbers are tweakable here; client prediction and the server read the same table.
 * Damage is per bullet at close range; beyond `range` metres it drops by RANGE_FALLOFF.
 */

export type WeaponId =
  | 'khanjar'
  | 'sparrow'
  | 'hornet'
  | 'mamba'
  | 'gnat'
  | 'wasp'
  | 'boar'
  | 'sahm'
  | 'raad'
  | 'dhub'
  | 'nasr'
  | 'heron'
  | 'hurricane'
  | GrenadeId;

/** Throwables (slot 4). */
export type GrenadeId = 'rumman' | 'barq' | 'dabab' | 'wahm';
export const GRENADE_IDS: GrenadeId[] = ['rumman', 'barq', 'dabab', 'wahm'];

export type WeaponKind = 'melee' | 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'lmg' | 'grenade';
export type WeaponSlot = 'primary' | 'secondary' | 'melee' | 'grenade';

export interface WeaponDef {
  id: WeaponId;
  nameEn: string;
  nameAr: string;
  kind: WeaponKind;
  slot: WeaponSlot;
  price: number;
  /** Damage per bullet (per pellet for shotguns). */
  damage: number;
  /** Melee only: back-stab damage. */
  backstab?: number;
  pellets: number;
  rpm: number;
  mag: number;
  reserve: number;
  /** Seconds for a full reload, or per shell when `shellReload`. */
  reloadTime: number;
  shellReload?: boolean;
  range: number;
  /** Multiplier on run speed while holding the weapon. */
  moveSpeed: number;
  /** Move speed multiplier while scoped (snipers). */
  scopedMoveSpeed?: number;
  /** Money for a kill (used by the economy in phase 4). */
  killReward: number;
  /** Fraction of damage that goes through armour to health. */
  armorPen: number;
  /** Thickness of cover (metres) a bullet can pass through. 0 = none. */
  penetration: number;
  /** Full-auto when the trigger is held; otherwise one shot per click. */
  auto: boolean;
  /** Supports a 3-round burst mode on the alt button. */
  burst?: boolean;
  /** Vertical FOV in degrees when scoped (alt button). */
  scopeFov?: number;
  /** Inaccuracy (radians, cone half-angle) standing still for the first shot. */
  spreadBase: number;
  /** Added at full running speed. */
  spreadMove: number;
  /** Added while airborne. */
  spreadAir: number;
  /** Added per consecutive shot, capped at spreadMax. */
  spreadPerShot: number;
  spreadMax: number;
  /** Extra spread when a sniper fires unscoped. */
  spreadUnscoped?: number;
  /** Seconds after the last shot for the recoil to fully reset. */
  recoverTime: number;
  /** Seconds to draw the weapon. */
  deployTime: number;
  /** Recoil pattern: cumulative [pitchUpDeg, yawRightDeg] per shot index. */
  recoil: [number, number][];
}

export const RANGE_FALLOFF = 0.15;
export const HEAD_MULT = 4;
export const STOMACH_MULT = 1.25;
export const LEG_MULT = 0.75;
export const MELEE_RANGE = 1.8;
export const MAX_PENETRATIONS = 2;
export const PENETRATION_DAMAGE_KEEP = 0.6;

/** Deterministic recoil pattern generator: climbs, then sways side to side. */
function pattern(
  shots: number,
  up: number,
  side: number,
  freq: number,
  phase: number,
  climbShots = 10,
): [number, number][] {
  const out: [number, number][] = [];
  let pitch = 0;
  for (let i = 0; i < shots; i++) {
    out.push([round2(pitch), round2(side * Math.sin(i * freq + phase) * Math.min(1, i / 6))]);
    pitch += i < climbShots ? up : up * 0.25;
  }
  return out;
}
const round2 = (n: number) => Math.round(n * 100) / 100;

const base = {
  pellets: 1,
  spreadAir: 0.12,
  recoverTime: 0.45,
  deployTime: 0.6,
};

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  khanjar: {
    ...base,
    id: 'khanjar',
    nameEn: 'Khanjar',
    nameAr: 'خنجر',
    kind: 'melee',
    slot: 'melee',
    price: 0,
    damage: 35,
    backstab: 90,
    rpm: 90,
    mag: 0,
    reserve: 0,
    reloadTime: 0,
    range: MELEE_RANGE,
    moveSpeed: 1,
    killReward: 1500,
    armorPen: 0.85,
    penetration: 0,
    auto: true,
    spreadBase: 0,
    spreadMove: 0,
    spreadAir: 0,
    spreadPerShot: 0,
    spreadMax: 0,
    deployTime: 0.4,
    recoil: [[0, 0]],
  },
  sparrow: {
    ...base,
    id: 'sparrow',
    nameEn: 'Sparrow',
    nameAr: 'سبارو',
    kind: 'pistol',
    slot: 'secondary',
    price: 0,
    damage: 24,
    rpm: 400,
    mag: 12,
    reserve: 36,
    reloadTime: 2.0,
    range: 40,
    moveSpeed: 1,
    killReward: 300,
    armorPen: 0.5,
    penetration: 0,
    auto: false,
    spreadBase: 0.004,
    spreadMove: 0.03,
    spreadPerShot: 0.012,
    spreadMax: 0.05,
    recoverTime: 0.3,
    recoil: pattern(12, 1.1, 0.4, 0.9, 0.3),
  },
  hornet: {
    ...base,
    id: 'hornet',
    nameEn: 'Hornet',
    nameAr: 'هورنت',
    kind: 'pistol',
    slot: 'secondary',
    price: 400,
    damage: 18,
    rpm: 800,
    mag: 20,
    reserve: 60,
    reloadTime: 2.2,
    range: 28,
    moveSpeed: 1,
    killReward: 300,
    armorPen: 0.5,
    penetration: 0,
    auto: false,
    burst: true,
    spreadBase: 0.008,
    spreadMove: 0.03,
    spreadPerShot: 0.009,
    spreadMax: 0.06,
    recoverTime: 0.3,
    recoil: pattern(20, 0.7, 0.6, 1.1, 0.8),
  },
  mamba: {
    ...base,
    id: 'mamba',
    nameEn: 'Mamba',
    nameAr: 'مامبا',
    kind: 'pistol',
    slot: 'secondary',
    price: 650,
    damage: 58,
    rpm: 160,
    mag: 7,
    reserve: 28,
    reloadTime: 2.6,
    range: 55,
    moveSpeed: 0.98,
    killReward: 300,
    armorPen: 0.93,
    penetration: 0,
    auto: false,
    spreadBase: 0.003,
    spreadMove: 0.05,
    spreadPerShot: 0.03,
    spreadMax: 0.08,
    recoverTime: 0.5,
    recoil: pattern(7, 3.2, 0.6, 1.3, 0.1),
  },
  gnat: {
    ...base,
    id: 'gnat',
    nameEn: 'Gnat',
    nameAr: 'نات',
    kind: 'smg',
    slot: 'primary',
    price: 1200,
    damage: 21,
    rpm: 850,
    mag: 30,
    reserve: 120,
    reloadTime: 2.0,
    range: 28,
    moveSpeed: 1.05,
    killReward: 600,
    armorPen: 0.6,
    penetration: 0.15,
    auto: true,
    spreadBase: 0.008,
    spreadMove: 0.02,
    spreadPerShot: 0.004,
    spreadMax: 0.055,
    recoil: pattern(30, 0.55, 1.1, 0.7, 0.2, 12),
  },
  wasp: {
    ...base,
    id: 'wasp',
    nameEn: 'Wasp',
    nameAr: 'واسب',
    kind: 'smg',
    slot: 'primary',
    price: 1500,
    damage: 24,
    rpm: 700,
    mag: 25,
    reserve: 100,
    reloadTime: 2.3,
    range: 35,
    moveSpeed: 1.02,
    killReward: 600,
    armorPen: 0.65,
    penetration: 0.15,
    auto: true,
    spreadBase: 0.006,
    spreadMove: 0.018,
    spreadPerShot: 0.003,
    spreadMax: 0.045,
    recoil: pattern(25, 0.5, 0.7, 0.6, 1.0, 12),
  },
  boar: {
    ...base,
    id: 'boar',
    nameEn: 'Boar',
    nameAr: 'بور',
    kind: 'shotgun',
    slot: 'primary',
    price: 1800,
    damage: 16,
    pellets: 8,
    rpm: 70,
    mag: 6,
    reserve: 30,
    reloadTime: 0.5,
    shellReload: true,
    range: 15,
    moveSpeed: 0.98,
    killReward: 900,
    armorPen: 0.75,
    penetration: 0,
    auto: true,
    spreadBase: 0.06,
    spreadMove: 0.02,
    spreadPerShot: 0,
    spreadMax: 0.08,
    recoverTime: 0.8,
    recoil: pattern(6, 4, 0.5, 1.7, 0.5),
  },
  sahm: {
    ...base,
    id: 'sahm',
    nameEn: 'Sahm',
    nameAr: 'سهم',
    kind: 'rifle',
    slot: 'primary',
    price: 2400,
    damage: 30,
    rpm: 600,
    mag: 30,
    reserve: 90,
    reloadTime: 2.5,
    range: 70,
    moveSpeed: 0.95,
    killReward: 300,
    armorPen: 0.7,
    penetration: 0.5,
    auto: true,
    burst: true,
    spreadBase: 0.002,
    spreadMove: 0.07,
    spreadPerShot: 0.003,
    spreadMax: 0.035,
    recoil: pattern(30, 0.75, 1.0, 0.55, 0.6),
  },
  raad: {
    ...base,
    id: 'raad',
    nameEn: 'Raad',
    nameAr: 'رعد',
    kind: 'rifle',
    slot: 'primary',
    price: 2900,
    damage: 36,
    rpm: 600,
    mag: 30,
    reserve: 90,
    reloadTime: 2.6,
    range: 80,
    moveSpeed: 0.93,
    killReward: 300,
    armorPen: 0.775,
    penetration: 0.5,
    auto: true,
    spreadBase: 0.0025,
    spreadMove: 0.08,
    spreadPerShot: 0.004,
    spreadMax: 0.045,
    recoil: pattern(30, 1.0, 1.4, 0.5, 2.2),
  },
  dhub: {
    ...base,
    id: 'dhub',
    nameEn: 'Dhub',
    nameAr: 'ذئب',
    kind: 'rifle',
    slot: 'primary',
    price: 2000,
    damage: 28,
    rpm: 650,
    mag: 30,
    reserve: 90,
    reloadTime: 2.4,
    range: 65,
    moveSpeed: 0.95,
    killReward: 300,
    armorPen: 0.7,
    penetration: 0.4,
    auto: true,
    spreadBase: 0.003,
    spreadMove: 0.07,
    spreadPerShot: 0.0035,
    spreadMax: 0.04,
    recoil: pattern(30, 0.85, 1.2, 0.6, 1.4),
  },
  nasr: {
    ...base,
    id: 'nasr',
    nameEn: 'Nasr',
    nameAr: 'نسر',
    kind: 'sniper',
    slot: 'primary',
    price: 4750,
    damage: 115,
    rpm: 45,
    mag: 5,
    reserve: 20,
    reloadTime: 3.2,
    range: 200,
    moveSpeed: 0.85,
    scopedMoveSpeed: 0.6,
    killReward: 100,
    armorPen: 0.97,
    penetration: 0.8,
    auto: false,
    scopeFov: 22,
    spreadBase: 0.0008,
    spreadMove: 0.12,
    spreadUnscoped: 0.08,
    spreadPerShot: 0,
    spreadMax: 0.0008,
    recoverTime: 1.2,
    deployTime: 1.0,
    recoil: pattern(5, 5, 0.4, 2, 0.2),
  },
  heron: {
    ...base,
    id: 'heron',
    nameEn: 'Heron',
    nameAr: 'هيرون',
    kind: 'sniper',
    slot: 'primary',
    price: 5000,
    damage: 80,
    rpm: 200,
    mag: 10,
    reserve: 30,
    reloadTime: 3.5,
    range: 180,
    moveSpeed: 0.84,
    scopedMoveSpeed: 0.6,
    killReward: 100,
    armorPen: 0.85,
    penetration: 0.7,
    auto: false,
    scopeFov: 26,
    spreadBase: 0.0012,
    spreadMove: 0.12,
    spreadUnscoped: 0.06,
    spreadPerShot: 0.004,
    spreadMax: 0.02,
    recoverTime: 0.6,
    deployTime: 1.0,
    recoil: pattern(10, 2.2, 0.6, 1.5, 0.4),
  },
  hurricane: {
    ...base,
    id: 'hurricane',
    nameEn: 'Hurricane',
    nameAr: 'إعصار',
    kind: 'lmg',
    slot: 'primary',
    price: 5200,
    damage: 32,
    rpm: 650,
    mag: 100,
    reserve: 200,
    reloadTime: 5.0,
    range: 75,
    moveSpeed: 0.82,
    killReward: 300,
    armorPen: 0.75,
    penetration: 0.5,
    auto: true,
    spreadBase: 0.006,
    spreadMove: 0.1,
    spreadPerShot: 0.0025,
    spreadMax: 0.05,
    recoverTime: 0.6,
    deployTime: 1.0,
    recoil: pattern(100, 0.6, 1.6, 0.35, 0.9, 14),
  },
  rumman: grenade('rumman', 'Rumman', 'رمّان', 300, 98),
  barq: grenade('barq', 'Barq', 'برق', 200, 0),
  dabab: grenade('dabab', 'Dabab', 'ضباب', 300, 0),
  wahm: grenade('wahm', 'Wahm', 'وهم', 50, 0),
};

function grenade(id: GrenadeId, nameEn: string, nameAr: string, price: number, damage: number): WeaponDef {
  return {
    ...base,
    id,
    nameEn,
    nameAr,
    kind: 'grenade',
    slot: 'grenade',
    price,
    damage,
    rpm: 60,
    mag: 1,
    reserve: 0,
    reloadTime: 0,
    range: 3.5,
    moveSpeed: 1,
    killReward: 300,
    armorPen: 0.6,
    penetration: 0,
    auto: false,
    spreadBase: 0,
    spreadMove: 0,
    spreadAir: 0,
    spreadPerShot: 0,
    spreadMax: 0,
    deployTime: 0.5,
    recoil: [[0, 0]],
  };
}

/** Grenade rules. Fuse in seconds; smoke lasts `duration`. */
export const GRENADES: Record<GrenadeId, { max: number; fuse: number; radius: number; duration: number }> = {
  rumman: { max: 1, fuse: 1.8, radius: 3.5, duration: 0 },
  barq: { max: 2, fuse: 1.6, radius: 30, duration: 0 },
  dabab: { max: 1, fuse: 2.0, radius: 4.5, duration: 15 },
  wahm: { max: 1, fuse: 1.5, radius: 0, duration: 12 },
};
export const MAX_GRENADES = 4;
/** Throw speed (m/s): normal (left click) and soft underhand (right click). */
export const THROW_SPEED = 15;
export const THROW_SPEED_SOFT = 6.5;
export const GRENADE_GRAVITY = 16;

/** Guns and the knife (everything except grenades). */
export const WEAPON_IDS = (Object.keys(WEAPONS) as WeaponId[]).filter((id) => WEAPONS[id].kind !== 'grenade');

export function isGrenadeId(id: string): id is GrenadeId {
  return (GRENADE_IDS as string[]).includes(id);
}

export function isWeaponId(id: string): id is WeaponId {
  return id in WEAPONS;
}
