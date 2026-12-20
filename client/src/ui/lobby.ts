import {
  BOT_LEVELS,
  MAP_IDS,
  MAX_PLAYERS_PER_TEAM,
  getMap,
  type ClientMsg,
  type LobbyMsg,
  type Team,
} from '@yazwar/shared';
import { t } from './i18n';

/** Lobby panel shown in the overlay while the room waits for the host (and as the pause screen). */
export class LobbyPanel {
  readonly root = document.createElement('div');
  private last: LobbyMsg | null = null;

  constructor(
    private readonly send: (m: ClientMsg) => void,
    private readonly onPlay: () => void,
    private readonly roomCode: () => string,
  ) {
    this.root.className = 'lobby';
  }

  render(lobby: LobbyMsg | null, selfId: string, matchInfo = ''): void {
    if (lobby) this.last = lobby;
    const l = this.last;
    const r = this.root;
    r.innerHTML = '';
    if (!l) return;
    const isHost = l.host === selfId;
    const me = l.players.find((p) => p.id === selfId);
    const mapDef = getMap(l.map);

    const head = document.createElement('div');
    head.className = 'lobby-head';
    head.innerHTML = `<h2>${t('lobby')}</h2>
      <div class="lobby-code" dir="ltr">${this.roomCode()}</div>`;
    const copy = document.createElement('button');
    copy.className = 'menu-btn small';
    copy.textContent = t('copy_link');
    copy.onclick = (e) => {
      e.stopPropagation();
      void navigator.clipboard?.writeText(`${location.origin}/?room=${this.roomCode()}`).then(() => {
        copy.textContent = t('copied');
        setTimeout(() => (copy.textContent = t('copy_link')), 1500);
      });
    };
    head.appendChild(copy);
    r.appendChild(head);

    // settings row (host edits, others see)
    const set = document.createElement('div');
    set.className = 'lobby-settings';
    const mapSel = document.createElement('select');
    mapSel.disabled = !isHost || l.phase !== 'lobby';
    for (const id of MAP_IDS) {
      const o = document.createElement('option');
      o.value = id;
      const m = getMap(id);
      o.textContent = m.nameEn;
      o.selected = id === l.map;
      mapSel.appendChild(o);
    }
    mapSel.onchange = () => this.send({ t: 'settings', map: mapSel.value });
    const ff = document.createElement('button');
    ff.className = `chip ${l.ff ? 'on' : ''}`;
    ff.textContent = `${t('friendly_fire')}: ${l.ff ? t('on') : t('off')}`;
    ff.disabled = !isHost;
    ff.onclick = (e) => {
      e.stopPropagation();
      this.send({ t: 'settings', ff: !l.ff });
    };
    // bot difficulty: click to cycle Easy -> Normal -> Hard
    const bots = document.createElement('button');
    bots.className = 'chip on';
    bots.textContent = `${t('bot_level')}: ${t(`bots_${l.bots}`)}`;
    bots.title = t('bot_level_hint');
    bots.disabled = !isHost;
    bots.onclick = (e) => {
      e.stopPropagation();
      const next = BOT_LEVELS[(BOT_LEVELS.indexOf(l.bots) + 1) % BOT_LEVELS.length];
      this.send({ t: 'settings', bots: next });
    };
    set.append(labelled(t('map'), mapSel), ff, bots);
    if (isHost) {
      const pw = document.createElement('input');
      pw.placeholder = t('password');
      pw.className = 'menu-input small';
      pw.maxLength = 32;
      pw.onclick = (e) => e.stopPropagation();
      pw.onchange = () => this.send({ t: 'settings', password: pw.value.trim() });
      set.appendChild(pw);
    } else if (l.locked) set.appendChild(span('🔒'));
    r.appendChild(set);
    r.appendChild(span(mapDef.desc, 'lobby-desc'));

    // teams
    const teams = document.createElement('div');
    teams.className = 'lobby-teams';
    for (const team of ['saqr', 'aqrab'] as Team[]) {
      const col = document.createElement('div');
      col.className = `lobby-team ${team}`;
      const members = l.players.filter((p) => p.team === team);
      col.innerHTML = `<img class="team-art" src="${import.meta.env.BASE_URL}art/${team}.webp" alt="" draggable="false"><h3>${t(team)} <small>${team === 'saqr' ? t('attackers') : t('defenders')}</small> <span>${members.length}/${MAX_PLAYERS_PER_TEAM}</span></h3>`;
      for (let i = 0; i < MAX_PLAYERS_PER_TEAM; i++) {
        const p = members[i];
        const row = document.createElement('div');
        row.className = 'slot';
        if (p) {
          const tags = [
            p.id === l.host ? `<i class="tag host">${t('host')}</i>` : '',
            p.bot ? `<i class="tag">${t('bot')}</i>` : '',
            !p.connected ? `<i class="tag off">${t('offline')}</i>` : '',
          ].join('');
          row.innerHTML = `<span class="ready ${p.ready ? 'on' : ''}">${p.ready ? '✓' : '·'}</span><b>${escapeHtml(p.name)}</b>${tags}`;
          if (p.id === selfId) row.classList.add('me');
          if (isHost && p.id !== selfId) {
            const k = document.createElement('button');
            k.className = 'kick';
            k.textContent = p.bot ? '×' : t('kick');
            k.title = t('kick');
            k.onclick = (e) => {
              e.stopPropagation();
              if (p.bot) this.send({ t: 'bot', team, add: false });
              else this.send({ t: 'kick', id: p.id });
            };
            row.appendChild(k);
          }
        } else row.classList.add('empty');
        col.appendChild(row);
      }
      const btns = document.createElement('div');
      btns.className = 'team-btns';
      if (me && me.team !== team && l.phase === 'lobby') {
        const j = document.createElement('button');
        j.className = 'menu-btn small';
        j.textContent = t('join_team');
        j.disabled = members.length >= MAX_PLAYERS_PER_TEAM;
        j.onclick = (e) => {
          e.stopPropagation();
          this.send({ t: 'team', team });
        };
        btns.appendChild(j);
      }
      if (isHost && l.phase === 'lobby') {
        const add = document.createElement('button');
        add.className = 'menu-btn small';
        add.textContent = t('add_bot');
        add.disabled = members.length >= MAX_PLAYERS_PER_TEAM;
        add.onclick = (e) => {
          e.stopPropagation();
          this.send({ t: 'bot', team, add: true });
        };
        btns.appendChild(add);
      }
      col.appendChild(btns);
      teams.appendChild(col);
    }
    r.appendChild(teams);

    // bottom actions
    const act = document.createElement('div');
    act.className = 'lobby-actions';
    if (me && l.phase === 'lobby') {
      const rd = document.createElement('button');
      rd.className = `menu-btn ${me.ready ? 'on' : ''}`;
      rd.textContent = me.ready ? `✓ ${t('ready')}` : t('not_ready');
      rd.onclick = (e) => {
        e.stopPropagation();
        this.send({ t: 'ready', ready: !me.ready });
      };
      act.appendChild(rd);
    }
    if (isHost) {
      const st = document.createElement('button');
      st.className = 'menu-btn primary';
      st.textContent = l.phase === 'lobby' ? t('start_match') : t('stop_match');
      st.onclick = (e) => {
        e.stopPropagation();
        this.send({ t: 'start' });
      };
      act.appendChild(st);
    }
    const settingsBtn = document.createElement('button');
    settingsBtn.className = 'menu-btn';
    settingsBtn.textContent = t('settings');
    settingsBtn.onclick = (e) => {
      e.stopPropagation();
      void import('./menu').then(({ settingsForm }) => {
        r.innerHTML = '';
        r.appendChild(settingsForm(() => this.render(null, selfId, matchInfo)));
      });
    };
    act.appendChild(settingsBtn);
    const leave = document.createElement('button');
    leave.className = 'menu-btn';
    leave.textContent = 'Leave';
    leave.onclick = (e) => {
      e.stopPropagation();
      location.href = location.pathname;
    };
    act.appendChild(leave);
    const play = document.createElement('button');
    play.className = 'menu-btn';
    play.textContent = l.phase === 'lobby' ? t('warmup_hint') : t('click_to_play');
    play.onclick = (e) => {
      e.stopPropagation();
      this.onPlay();
    };
    act.appendChild(play);
    r.appendChild(act);
    if (!isHost && l.phase === 'lobby') r.appendChild(span(t('waiting_host'), 'lobby-wait'));
    if (matchInfo) r.appendChild(span(matchInfo, 'lobby-wait'));
  }
}

function labelled(label: string, e: HTMLElement): HTMLElement {
  const w = document.createElement('label');
  w.className = 'lobby-field';
  w.append(span(label), e);
  w.onclick = (ev) => ev.stopPropagation();
  return w;
}

function span(text: string, cls = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}
