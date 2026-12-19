/** CS-style crosshair: every part is adjustable, shared by the HUD and the settings preview. */

export interface CrossSettings {
  color: string;
  /** Line length (px). */
  len: number;
  /** Line thickness (px). */
  thick: number;
  /** Gap from the centre (px, can be negative). */
  gap: number;
  dot: boolean;
  outline: boolean;
  /** 0..1 */
  alpha: number;
  /** Opens up while moving / shooting (shows real inaccuracy). */
  dynamic: boolean;
  /** T-style: no top line. */
  tstyle: boolean;
}

export const DEFAULT_CROSS: CrossSettings = {
  color: '#7cff6b',
  len: 7,
  thick: 2,
  gap: 3,
  dot: false,
  outline: true,
  alpha: 1,
  dynamic: true,
  tstyle: false,
};

export const CROSS_PRESETS: { key: string; ar: string; en: string; c: Partial<CrossSettings> }[] = [
  { key: 'classic', ar: 'كلاسيكي', en: 'Classic', c: { ...DEFAULT_CROSS } },
  {
    key: 'static',
    ar: 'صغير ثابت',
    en: 'Small static',
    c: { len: 4, thick: 1, gap: 2, dot: false, dynamic: false, color: '#00ff66' },
  },
  {
    key: 'dot',
    ar: 'نقطة',
    en: 'Dot',
    c: { len: 0, thick: 3, gap: 0, dot: true, dynamic: false, color: '#ffffff' },
  },
  {
    key: 'big',
    ar: 'كبير',
    en: 'Large',
    c: { len: 12, thick: 3, gap: 5, dot: true, dynamic: true, color: '#00e5ff' },
  },
  {
    key: 't',
    ar: 'حرف T',
    en: 'T-shape',
    c: { len: 6, thick: 2, gap: 2, dot: false, tstyle: true, dynamic: false, color: '#ffe14d' },
  },
];

export const CROSS_COLORS = [
  '#7cff6b',
  '#00ff66',
  '#ffe14d',
  '#00e5ff',
  '#ff4b6e',
  '#ffffff',
  '#ff8c1a',
  '#c86bff',
];

/** Build the four lines + dot inside an element (class `xhair`). */
export function crosshairMarkup(el: HTMLElement): void {
  el.classList.add('xhair');
  el.innerHTML = '<i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b></b>';
}

/** Apply settings; `spreadPx` is the extra gap from inaccuracy (used when dynamic). */
export function applyCrosshair(el: HTMLElement, c: CrossSettings, spreadPx = 0): void {
  const gap = c.gap + (c.dynamic ? Math.min(80, spreadPx) : 0);
  el.style.setProperty('--cc', c.color);
  el.style.setProperty('--len', `${c.len}px`);
  el.style.setProperty('--th', `${c.thick}px`);
  el.style.setProperty('--gap', `${Math.round(gap)}px`);
  el.style.setProperty('--ol', c.outline ? '1px' : '0px');
  el.style.setProperty('--dot', c.dot ? 'block' : 'none');
  el.style.setProperty('--lines', c.len > 0 ? 'block' : 'none');
  el.style.opacity = String(c.alpha);
  el.classList.toggle('tstyle', c.tstyle);
}
