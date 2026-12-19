import { MAP_IDS, getMap } from '@yazwar/shared';
import { getLang, setLang, t, type Lang } from './i18n';
import {
  COLORS,
  DEFAULT_KEYS,
  keyLabel,
  saveSettings,
  settings,
  type Action,
  type Settings,
} from './settings';

export interface JoinOptions {
  room: string;
  map?: string;
  password?: string;
  practice?: boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

/** Main menu. Resolves with how to connect once the player picks something. */
export function showMenu(prefill?: Partial<JoinOptions>): Promise<JoinOptions> {
  return new Promise((resolve) => {
    const root = el('div', 'menu');
    root.id = 'menu';
    document.body.appendChild(root);
    const done = (o: JoinOptions) => {
      root.remove();
      resolve(o);
    };

    const render = (view: 'main' | 'create' | 'join' | 'practice' | 'settings' | 'how', err = '') => {
      root.innerHTML = '';
      // the two team characters from the reference art, standing either side of the menu
      for (const team of ['aqrab', 'saqr'] as const) {
        const hero = el('div', `menu-hero ${team}`);
        const img = el('img');
        img.src = `${import.meta.env.BASE_URL}art/${team}.webp`;
        img.alt = t(team);
        img.draggable = false;
        hero.appendChild(img);
        hero.appendChild(
          el(
            'div',
            'menu-hero-name',
            `${t(team)}<small>${team === 'aqrab' ? t('defenders') : t('attackers')}</small>`,
          ),
        );
        root.appendChild(hero);
      }
      const card = el('div', 'menu-card');
      root.appendChild(card);
      card.appendChild(el('h1', 'menu-title', `يازوار <span>YAZWAR</span>`));
      if (err) card.appendChild(el('div', 'menu-error', err));

      if (view === 'main') {
        card.appendChild(nameRow());
        const grid = el('div', 'menu-buttons');
        const btn = (label: string, fn: () => void, cls = '') => {
          const b = el('button', `menu-btn ${cls}`, label);
          b.onclick = fn;
          grid.appendChild(b);
        };
        btn(t('play_create'), () => render('create'), 'primary');
        btn(t('play_join'), () => render('join'));
        btn(t('play_practice'), () => render('practice'));
        btn(t('settings'), () => render('settings'));
        btn(t('how_to_play'), () => render('how'));
        card.appendChild(grid);
        const langRow = el('div', 'menu-lang');
        for (const l of ['ar', 'en'] as Lang[]) {
          const b = el('button', `chip ${getLang() === l ? 'on' : ''}`, l === 'ar' ? 'العربية' : 'English');
          b.onclick = () => {
            setLang(l);
            render('main');
          };
          langRow.appendChild(b);
        }
        card.appendChild(langRow);
      }

      if (view === 'create' || view === 'practice') {
        let chosen =
          prefill?.map && (MAP_IDS as readonly string[]).includes(prefill.map) ? prefill.map : MAP_IDS[0];
        card.appendChild(el('div', 'menu-label', t('map')));
        const maps = el('div', 'map-cards');
        const cards: HTMLElement[] = [];
        for (const id of MAP_IDS) {
          const m = getMap(id);
          const c = el(
            'button',
            `map-card ${id === chosen ? 'on' : ''}`,
            `<b>${getLang() === 'ar' ? m.nameAr : m.nameEn}</b><small>${getLang() === 'ar' ? m.nameEn : m.nameAr}</small><span>${m.descAr}</span>`,
          );
          c.dataset.map = id;
          c.onclick = () => {
            chosen = id;
            cards.forEach((x) => x.classList.toggle('on', x.dataset.map === id));
          };
          cards.push(c);
          maps.appendChild(c);
        }
        card.appendChild(maps);
        let pw: HTMLInputElement | null = null;
        if (view === 'create') {
          pw = el('input', 'menu-input');
          pw.placeholder = t('password');
          pw.maxLength = 32;
          card.appendChild(pw);
        }
        card.appendChild(
          actions(
            () => render('main'),
            view === 'create' ? t('create') : t('start'),
            () =>
              done({
                room: '',
                map: chosen,
                password: pw?.value.trim() || undefined,
                practice: view === 'practice',
              }),
          ),
        );
      }

      if (view === 'join') {
        const code = el('input', 'menu-input code');
        code.placeholder = t('room_code');
        code.maxLength = 5;
        code.value = prefill?.room ?? '';
        code.oninput = () => (code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''));
        const pw = el('input', 'menu-input');
        pw.placeholder = t('password');
        pw.maxLength = 32;
        card.appendChild(code);
        card.appendChild(pw);
        const go = () => {
          if (code.value.length !== 5) {
            code.focus();
            return;
          }
          done({ room: code.value, password: pw.value.trim() || undefined });
        };
        code.onkeydown = (e) => e.key === 'Enter' && go();
        pw.onkeydown = (e) => e.key === 'Enter' && go();
        card.appendChild(actions(() => render('main'), t('join'), go));
        setTimeout(() => code.focus(), 0);
      }

      if (view === 'settings') {
        card.appendChild(settingsForm(() => render('main')));
      }

      if (view === 'how') {
        card.appendChild(el('div', 'menu-how', t('how_text')));
        card.appendChild(actions(() => render('main')));
      }
    };

    if (prefill?.room) render('join', prefill.password === '' ? t('bad_password') : '');
    else render('main');
  });
}

function nameRow(): HTMLElement {
  const s = settings();
  const row = el('div', 'menu-name');
  const input = el('input', 'menu-input');
  input.placeholder = t('your_name');
  input.maxLength = 16;
  input.value = s.name;
  input.oninput = () => saveSettings({ ...settings(), name: input.value.trim() || s.name });
  row.appendChild(input);
  const sw = el('div', 'swatches');
  for (const c of COLORS) {
    const b = el('button', `swatch ${c === s.color ? 'on' : ''}`);
    b.style.background = `#${c.toString(16).padStart(6, '0')}`;
    b.onclick = () => {
      saveSettings({ ...settings(), color: c });
      sw.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    };
    sw.appendChild(b);
  }
  row.appendChild(sw);
  return row;
}

function actions(back: () => void, okLabel?: string, ok?: () => void): HTMLElement {
  const row = el('div', 'menu-actions');
  const b = el('button', 'menu-btn', t('back'));
  b.onclick = back;
  row.appendChild(b);
  if (okLabel && ok) {
    const o = el('button', 'menu-btn primary', okLabel);
    o.onclick = ok;
    row.appendChild(o);
  }
  return row;
}

/** Settings form (also used from the in-game pause screen). */
export function settingsForm(onClose: () => void): HTMLElement {
  const s: Settings = structuredClone(settings());
  const form = el('div', 'settings');
  const slider = (
    label: string,
    min: number,
    max: number,
    step: number,
    get: () => number,
    set: (v: number) => void,
    fmt = (v: number) => v.toFixed(2),
  ) => {
    const row = el('label', 'set-row');
    row.appendChild(el('span', '', label));
    const r = el('input');
    r.type = 'range';
    r.min = String(min);
    r.max = String(max);
    r.step = String(step);
    r.value = String(get());
    const v = el('b', '', fmt(get()));
    r.oninput = () => {
      set(Number(r.value));
      v.textContent = fmt(Number(r.value));
    };
    row.append(r, v);
    form.appendChild(row);
  };
  slider(
    t('sensitivity'),
    0.2,
    3,
    0.05,
    () => s.sens,
    (v) => (s.sens = v),
  );
  slider(
    t('fov'),
    70,
    110,
    1,
    () => s.fov,
    (v) => (s.fov = v),
    (v) => `${v}°`,
  );
  slider(
    t('volume'),
    0,
    1,
    0.05,
    () => s.volume,
    (v) => (s.volume = v),
    (v) => `${Math.round(v * 100)}%`,
  );
  slider(
    t('sfx_volume'),
    0,
    1,
    0.05,
    () => s.sfx,
    (v) => (s.sfx = v),
    (v) => `${Math.round(v * 100)}%`,
  );
  slider(
    t('ambient_volume'),
    0,
    1,
    0.05,
    () => s.ambient,
    (v) => (s.ambient = v),
    (v) => `${Math.round(v * 100)}%`,
  );
  slider(
    t('crosshair_size'),
    0.5,
    2,
    0.1,
    () => s.crossSize,
    (v) => (s.crossSize = v),
    (v) => `×${v.toFixed(1)}`,
  );

  const colorRow = el('label', 'set-row');
  colorRow.appendChild(el('span', '', t('crosshair_color')));
  const ci = el('input');
  ci.type = 'color';
  ci.value = s.crossColor;
  ci.oninput = () => (s.crossColor = ci.value);
  colorRow.appendChild(ci);
  form.appendChild(colorRow);

  const qRow = el('div', 'set-row');
  qRow.appendChild(el('span', '', t('graphics')));
  const qChips = el('div', 'chips');
  for (const q of ['low', 'medium', 'high'] as const) {
    const b = el('button', `chip ${s.quality === q ? 'on' : ''}`, t(q));
    b.onclick = () => {
      s.quality = q;
      qChips.querySelectorAll('.chip').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    };
    qChips.appendChild(b);
  }
  qRow.appendChild(qChips);
  form.appendChild(qRow);
  form.appendChild(el('div', 'set-note', t('reload_needed')));

  form.appendChild(el('div', 'menu-label', t('keys')));
  const keys = el('div', 'keys');
  for (const a of Object.keys(DEFAULT_KEYS) as Action[]) {
    const row = el('div', 'key-row');
    row.appendChild(el('span', '', t(`act_${a}`)));
    const b = el('button', 'key-btn', keyLabel(s.keys[a]));
    b.onclick = () => {
      b.textContent = t('press_key');
      const onKey = (e: KeyboardEvent) => {
        e.preventDefault();
        if (e.code !== 'Escape') s.keys[a] = e.code;
        b.textContent = keyLabel(s.keys[a]);
        window.removeEventListener('keydown', onKey, true);
      };
      window.addEventListener('keydown', onKey, true);
    };
    row.appendChild(b);
    keys.appendChild(row);
  }
  form.appendChild(keys);

  const row = el('div', 'menu-actions');
  const reset = el('button', 'menu-btn', t('reset'));
  reset.onclick = () => {
    saveSettings({ ...s, keys: { ...DEFAULT_KEYS }, sens: 1, fov: 90, crossColor: '#7cff6b', crossSize: 1 });
    onClose();
  };
  const back = el('button', 'menu-btn', t('back'));
  back.onclick = onClose;
  const save = el('button', 'menu-btn primary', t('save'));
  save.onclick = () => {
    saveSettings(s);
    onClose();
  };
  row.append(reset, back, save);
  form.appendChild(row);
  return form;
}
