import { DEFAULT_CROSS, type CrossSettings } from './crosshair';
/** Player settings, saved in localStorage. */

export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'crouch'
  | 'walk'
  | 'reload'
  | 'use'
  | 'drop'
  | 'buy'
  | 'score'
  | 'last'
  | 'chat'
  | 'chat_all';

export const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  crouch: 'ControlLeft',
  walk: 'ShiftLeft',
  reload: 'KeyR',
  use: 'KeyE',
  drop: 'KeyG',
  buy: 'KeyB',
  score: 'Tab',
  last: 'KeyQ',
  chat: 'KeyU',
  chat_all: 'Enter',
};

export interface Settings {
  name: string;
  color: number;
  /** Mouse sensitivity on the CS scale: degrees per mouse count = 0.022 x sens. */
  sens: number;
  /** Sensitivity multiplier while scoped (1 = same feel as unscoped). */
  zoomSens: number;
  /** Invert vertical mouse look. */
  invertY: boolean;
  /** Raw mouse input (no OS pointer acceleration) where the browser supports it. */
  rawInput: boolean;
  /** Settings format version (2 = CS-scale sensitivity, 3 = Enter chats to everyone). */
  v?: number;
  /** Horizontal field of view in degrees (70-110). */
  fov: number;
  volume: number;
  sfx: number;
  ambient: number;
  /** @deprecated kept for old saved settings; see `cross`. */
  crossColor?: string;
  /** @deprecated */
  crossSize?: number;
  cross: CrossSettings;
  quality: 'low' | 'medium' | 'high';
  /** Lower the render resolution automatically when the frame rate drops. */
  autoRes: boolean;
  /** Show the frame-rate counter. */
  showFps: boolean;
  keys: Record<Action, string>;
}

/** Radians turned per mouse count at sensitivity 1 (0.022 degrees, the scale CS players know). */
export const SENS_UNIT = (0.022 * Math.PI) / 180;

const PALETTE = [0xe8a33d, 0x3da5e8, 0xe84f3d, 0x5ad16b, 0xb55ae8, 0xe8e23d, 0x3de8c8, 0xe83d9b];
export const COLORS = PALETTE;

function defaults(): Settings {
  return {
    name: `Lion${Math.floor(100 + Math.random() * 900)}`,
    color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
    sens: 2,
    zoomSens: 1,
    invertY: false,
    rawInput: true,
    fov: 90,
    volume: 0.7,
    sfx: 1,
    ambient: 0.6,
    cross: { ...DEFAULT_CROSS },
    quality: 'medium',
    autoRes: true,
    showFps: false,
    keys: { ...DEFAULT_KEYS },
  };
}

let current: Settings | null = null;

export function settings(): Settings {
  if (current) return current;
  const d = defaults();
  try {
    const raw = localStorage.getItem('yazwar.settings');
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>;
      // older saves had only colour + size: turn them into the full crosshair settings
      const cross: CrossSettings = s.cross
        ? { ...DEFAULT_CROSS, ...s.cross }
        : {
            ...DEFAULT_CROSS,
            color: s.crossColor ?? DEFAULT_CROSS.color,
            len: Math.round(DEFAULT_CROSS.len * (s.crossSize ?? 1)),
          };
      current = { ...d, ...s, keys: { ...d.keys, ...(s.keys ?? {}) }, cross };
      if ((s.v ?? 1) < 2) {
        // old saves used a 6x faster scale: convert, and give untouched defaults the new default
        const old = typeof s.sens === 'number' ? s.sens : 1;
        current.sens = old === 1 ? d.sens : Math.round(((old * 0.0022) / SENS_UNIT) * 100) / 100;
      }
      if ((s.v ?? 1) < 3 && current.keys.chat === 'Enter' && current.keys.chat_all === 'KeyY') {
        // old default had Enter = team only, so messages to the other team never arrived
        current.keys.chat = 'KeyU';
        current.keys.chat_all = 'Enter';
      }
      current.v = 3;
      current.sens = Math.min(10, Math.max(0.05, Number(current.sens) || d.sens));
    }
  } catch {
    /* corrupted settings: use defaults */
  }
  if (!current) {
    // migrate the old name key from phase 1
    const old = localStorage.getItem('yazwar.name');
    current = { ...d, name: old ?? d.name };
  }
  return current;
}

/** Goes up on every save, so per-frame code can cheaply tell that settings changed. */
export let settingsVersion = 0;

export function saveSettings(s: Settings): void {
  settingsVersion++;
  current = s;
  localStorage.setItem('yazwar.settings', JSON.stringify(s));
  for (const l of listeners) l(s);
}

const listeners: ((s: Settings) => void)[] = [];
export function onSettings(l: (s: Settings) => void): void {
  listeners.push(l);
}

/** Readable name for a key code. */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    Space: 'Space',
    ControlLeft: 'Ctrl',
    ControlRight: 'Ctrl R',
    ShiftLeft: 'Shift',
    ShiftRight: 'Shift R',
    AltLeft: 'Alt',
    Enter: 'Enter',
    Tab: 'Tab',
    Backquote: '`',
    CapsLock: 'Caps',
  };
  return map[code] ?? code;
}
