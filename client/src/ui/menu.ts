import { MAP_IDS, getMap } from '@yazwar/shared';
import { CROSS_COLORS, CROSS_PRESETS, DEFAULT_CROSS, applyCrosshair, crosshairMarkup } from './crosshair';
import { t } from './i18n';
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
      card.appendChild(el('h1', 'menu-title', `YAZWAR`));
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
            `<b>${m.nameEn}</b><span>${m.desc}</span>`,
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
        let nameInput: HTMLInputElement | null = null;
        if (prefill?.room) {
          // invited by link: name first (pre-selected so typing replaces it), code already filled in
          card.appendChild(el('div', 'menu-label', `${t('invited_to')} ${prefill.room}`));
          const nr = nameRow();
          card.appendChild(nr);
          nameInput = nr.querySelector('input');
        }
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
        // NB: a keydown handler that returns false cancels the key, so never `e.key === 'Enter' && go()`
        const enterJoins = (e: KeyboardEvent): void => {
          if (e.key === 'Enter') go();
        };
        code.addEventListener('keydown', enterJoins);
        pw.addEventListener('keydown', enterJoins);
        nameInput?.addEventListener('keydown', enterJoins);
        card.appendChild(actions(() => render('main'), t('join'), go));
        setTimeout(() => {
          if (nameInput) {
            nameInput.focus();
            nameInput.select();
          } else code.focus();
        }, 0);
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
  // Mouse sensitivity: CS scale, slider + exact number box kept in sync
  {
    const row = el('div', 'set-row sens-row');
    row.appendChild(el('span', '', t('sensitivity')));
    const r = el('input');
    r.type = 'range';
    r.min = '0.1';
    r.max = '10';
    r.step = '0.05';
    r.value = String(s.sens);
    const n = el('input', 'sens-num');
    n.type = 'number';
    n.min = '0.05';
    n.max = '10';
    n.step = '0.01';
    n.value = String(s.sens);
    r.oninput = () => {
      s.sens = Number(r.value);
      n.value = String(s.sens);
    };
    n.oninput = () => {
      const v = Number(n.value);
      if (Number.isFinite(v) && v >= 0.05 && v <= 10) {
        s.sens = v;
        r.value = String(v);
      }
    };
    row.append(r, n);
    form.appendChild(row);
    form.appendChild(el('div', 'set-note', t('sens_note')));
  }
  slider(
    t('zoom_sens'),
    0.3,
    2,
    0.05,
    () => s.zoomSens,
    (v) => (s.zoomSens = v),
  );
  {
    const toggle = (label: string, get: () => boolean, set: (v: boolean) => void): void => {
      const row = el('div', 'set-row');
      row.appendChild(el('span', '', label));
      const chips = el('div', 'chips');
      for (const v of [true, false]) {
        const b = el('button', `chip ${get() === v ? 'on' : ''}`, t(v ? 'on' : 'off'));
        b.onclick = (e) => {
          e.preventDefault();
          set(v);
          chips.querySelectorAll('.chip').forEach((x) => x.classList.remove('on'));
          b.classList.add('on');
        };
        chips.appendChild(b);
      }
      row.appendChild(chips);
      form.appendChild(row);
    };
    toggle(
      t('raw_input'),
      () => s.rawInput,
      (v) => (s.rawInput = v),
    );
    toggle(
      t('invert_y'),
      () => s.invertY,
      (v) => (s.invertY = v),
    );
  }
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
  form.appendChild(crosshairEditor(s));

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
  const onOff = (label: string, get: () => boolean, set: (v: boolean) => void): void => {
    const row = el('div', 'set-row');
    row.appendChild(el('span', '', label));
    const chips = el('div', 'chips');
    for (const v of [true, false]) {
      const b = el('button', `chip ${get() === v ? 'on' : ''}`, t(v ? 'on' : 'off'));
      b.onclick = () => {
        set(v);
        chips.querySelectorAll('.chip').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
      };
      chips.appendChild(b);
    }
    row.appendChild(chips);
    form.appendChild(row);
  };
  onOff(
    t('auto_res'),
    () => s.autoRes,
    (v) => (s.autoRes = v),
  );
  onOff(
    t('show_fps'),
    () => s.showFps,
    (v) => (s.showFps = v),
  );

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
    saveSettings({
      ...s,
      keys: { ...DEFAULT_KEYS },
      sens: 2,
      zoomSens: 1,
      invertY: false,
      rawInput: true,
      fov: 90,
      cross: { ...DEFAULT_CROSS },
    });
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

/** CS-style crosshair editor with a live preview over a game-like background. */
function crosshairEditor(s: Settings): HTMLElement {
  const box = el('div', 'xh-editor');
  box.appendChild(el('div', 'menu-label', t('crosshair')));
  const preview = el('div', 'xh-preview');
  const x = el('div');
  crosshairMarkup(x);
  preview.appendChild(x);
  box.appendChild(preview);
  let demo = 0;
  const refresh = () => applyCrosshair(x, s.cross, s.cross.dynamic ? demo : 0);
  // the preview breathes open/closed to show the dynamic mode
  const timer = window.setInterval(() => {
    if (!box.isConnected) {
      clearInterval(timer);
      return;
    }
    demo = (Math.sin(performance.now() / 500) * 0.5 + 0.5) * 14;
    refresh();
  }, 50);

  const presets = el('div', 'chips xh-presets');
  for (const p of CROSS_PRESETS) {
    const b = el('button', 'chip', p.en);
    b.onclick = (e) => {
      e.preventDefault();
      s.cross = { ...DEFAULT_CROSS, ...p.c };
      rebuild();
    };
    presets.appendChild(b);
  }
  box.appendChild(presets);

  const controls = el('div', 'xh-controls');
  box.appendChild(controls);
  const rebuild = () => {
    controls.innerHTML = '';
    const c = s.cross;
    const range = (
      label: string,
      min: number,
      max: number,
      step: number,
      get: () => number,
      set: (v: number) => void,
    ) => {
      const row = el('label', 'set-row');
      row.appendChild(el('span', '', label));
      const r = el('input');
      r.type = 'range';
      r.min = String(min);
      r.max = String(max);
      r.step = String(step);
      r.value = String(get());
      const v = el('b', '', String(get()));
      r.oninput = () => {
        set(Number(r.value));
        v.textContent = r.value;
        refresh();
      };
      row.append(r, v);
      controls.appendChild(row);
    };
    range(
      t('xh_len'),
      0,
      20,
      1,
      () => c.len,
      (v) => (c.len = v),
    );
    range(
      t('xh_thick'),
      1,
      6,
      0.5,
      () => c.thick,
      (v) => (c.thick = v),
    );
    range(
      t('xh_gap'),
      -3,
      12,
      1,
      () => c.gap,
      (v) => (c.gap = v),
    );
    range(
      t('xh_alpha'),
      0.2,
      1,
      0.05,
      () => c.alpha,
      (v) => (c.alpha = v),
    );
    const toggles = el('div', 'chips');
    const tog = (label: string, get: () => boolean, set: (v: boolean) => void) => {
      const b = el('button', `chip ${get() ? 'on' : ''}`, label);
      b.onclick = (e) => {
        e.preventDefault();
        set(!get());
        b.classList.toggle('on', get());
        refresh();
      };
      toggles.appendChild(b);
    };
    tog(
      t('xh_dot'),
      () => c.dot,
      (v) => (c.dot = v),
    );
    tog(
      t('xh_outline'),
      () => c.outline,
      (v) => (c.outline = v),
    );
    tog(
      t('xh_dynamic'),
      () => c.dynamic,
      (v) => (c.dynamic = v),
    );
    tog(
      t('xh_t'),
      () => c.tstyle,
      (v) => (c.tstyle = v),
    );
    controls.appendChild(toggles);
    const colors = el('div', 'xh-colors');
    for (const col of CROSS_COLORS) {
      const b = el('button', `swatch ${c.color === col ? 'on' : ''}`);
      b.style.background = col;
      b.onclick = (e) => {
        e.preventDefault();
        c.color = col;
        colors.querySelectorAll('.swatch').forEach((q) => q.classList.remove('on'));
        b.classList.add('on');
        ci.value = col;
        refresh();
      };
      colors.appendChild(b);
    }
    const ci = el('input');
    ci.type = 'color';
    ci.value = c.color;
    ci.oninput = () => {
      c.color = ci.value;
      refresh();
    };
    colors.appendChild(ci);
    controls.appendChild(colors);
    refresh();
  };
  rebuild();
  return box;
}
