import type { BoardRow, Team } from '@yazwar/shared';
import { t } from './i18n';
import { escapeHtml } from './lobby';

/** Tab scoreboard: both teams, K/D, MVP stars, ping, money for teammates. */
export class Scoreboard {
  private root = document.createElement('div');
  private rows: BoardRow[] = [];
  visible = false;

  constructor() {
    this.root.id = 'scoreboard';
    document.getElementById('hud')?.appendChild(this.root);
  }

  update(rows: BoardRow[]): void {
    this.rows = rows;
    if (this.visible) this.render();
  }

  show(on: boolean, score?: Record<Team, number>, selfId = ''): void {
    this.visible = on;
    this.root.classList.toggle('on', on);
    if (on) this.render(score, selfId);
  }

  private render(score?: Record<Team, number>, selfId = ''): void {
    const col = (team: Team) => {
      const rows = this.rows
        .filter((r) => r.team === team)
        .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      const trs = rows
        .map(
          (r) => `<tr class="${r.alive ? '' : 'dead'} ${r.id === selfId ? 'me' : ''}">
          <td class="nm">${escapeHtml(r.name)}${r.bot ? ` <i class="tag">${t('bot')}</i>` : ''}${'★'.repeat(Math.min(r.mvps, 5))}</td>
          <td>${r.kills}</td><td>${r.deaths}</td><td>${r.money !== undefined ? `$${r.money}` : ''}</td><td>${r.bot ? '' : r.ping}</td></tr>`,
        )
        .join('');
      return `<div class="sb-team ${team}"><h3>${t(team)} <b>${score ? score[team] : ''}</b></h3>
        <table><tr><th>${t('player')}</th><th>${t('kills')}</th><th>${t('deaths')}</th><th>${t('money')}</th><th>${t('ping')}</th></tr>${trs}</table></div>`;
    };
    this.root.innerHTML = col('saqr') + col('aqrab');
  }
}
