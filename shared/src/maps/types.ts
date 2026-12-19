/** Map data format. Maps are boxes (solid or visual-only) + decorative props + gameplay zones. */

export type Vec3 = [number, number, number];

/** Surface pattern: a photo texture set on medium/high quality, procedural on low (see client textures.ts). */
export type SurfaceTexture =
  | 'tiles'
  | 'bigtiles'
  | 'brick'
  | 'concrete'
  | 'plaster'
  | 'metal'
  | 'grate'
  | 'planks'
  | 'panel'
  | 'stripes'
  | 'soil';

export interface MapMaterial {
  color: number;
  texture?: SurfaceTexture;
  /** Size in metres of one texture repeat. */
  tile?: number;
  emissive?: number;
  /** < 1 makes it see-through (glass). */
  opacity?: number;
  shiny?: boolean;
}

export interface MapBox {
  min: Vec3;
  max: Vec3;
  mat: string;
  /** Solid for players and bullets. Visual-only boxes (glass roofs far above, trims) set false. */
  collide: boolean;
}

export interface MapProp {
  kind: string;
  pos: Vec3;
  /** Rotation around Y, radians. */
  rot: number;
  scale: number;
  /** Optional box size for props that stretch (roofs, trains, beams). */
  size?: Vec3;
  /** Optional style variant (graffiti design, plant type...). */
  variant?: number;
}

/** XZ rectangle with a vertical range, used for sites, buy zones and callouts. */
export interface MapZone {
  id: string;
  ar: string;
  en: string;
  min: Vec3;
  max: Vec3;
}

export interface MapLight {
  pos: Vec3;
  color: number;
  intensity: number;
  distance: number;
}

export interface MapSpawn {
  pos: Vec3;
  yaw: number;
}

export interface MapTheme {
  sky: 'day' | 'space' | 'underground';
  background: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  /** Direction the sunlight comes from. */
  sunDir: Vec3;
  ambient: 'greenhouse' | 'station' | 'subway';
}

export interface GameMap {
  id: string;
  nameAr: string;
  nameEn: string;
  descAr: string;
  /** Half extent of the playable square (metres). */
  half: number;
  /** Height above which the overhead map viewer cuts the map away (roofs), like a dollhouse view. */
  viewCut: number;
  theme: MapTheme;
  materials: Record<string, MapMaterial>;
  boxes: MapBox[];
  props: MapProp[];
  lights: MapLight[];
  spawns: { saqr: MapSpawn[]; aqrab: MapSpawn[] };
  sites: { A: MapZone; B: MapZone };
  buyZones: { saqr: MapZone; aqrab: MapZone };
  callouts: MapZone[];
}
