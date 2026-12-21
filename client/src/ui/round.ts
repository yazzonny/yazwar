import type { GameInfo, Team } from '@yazwar/shared';
import { TEAM_COLORS } from '../players';
import { t } from './i18n';
import { escapeHtml } from './lobby';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

/** Top bar (score + timer), money, Core indicator, plant/defuse bar, centre banners, match end. */
export class RoundHud {
  private bar = document.createElement('div');
  private money = document.createElement('div');
  private banner = document.createElement('div');
  private progress = document.createElement('div');
  private hint = document.createElement('div');
  private bannerTimer = 0;
  private lastKey = '';

  constructor() {
    this.bar.id = 'roundbar';
    this.money.id = 'money';
    this.banner.id = 'banner';
    this.progress.id = 'progress';
    this.progress.innerHTML = '<div class="label"></div><div class="track"><i></i></div>';
    this.hint.id = 'hint';
    const hud = $('hud');
    hud.append(this.bar, this.money, this.banner, this.progress, this.hint);
  }

  update(
    g: GameInfo | null,
    money: number | null,
    selfTeam: Team | null,
    hasCore: boolean,
    hint: string,
  ): void {
    if (!g) {
      this.bar.style.display = 'none';
      this.money.style.display = money === null ? 'none' : '';
      this.progress.style.display = 'none';
      this.setHint(hint);
      return;
    }
    this.bar.style.display = '';
    const secs = Math.ceil(g.time);
    const mm = Math.floor(secs / 60);
    const ss = String(secs % 60).padStart(2, '0');
    const planted = g.phase === 'planted';
    const key = `${g.score.saqr}|${g.score.aqrab}|${mm}:${ss}|${g.phase}|${g.round}|${hasCore}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.bar.innerHTML = `<span class="sc saqr" style="color:${TEAM_COLORS.saqr}">${g.score.saqr}</span>
        <span class="tm ${planted ? 'planted' : ''} ${g.phase === 'buy' ? 'buy' : ''}">${planted ? '💣 ' : ''}${mm}:${ss}</span>
        <span class="sc aqrab" style="color:${TEAM_COLORS.aqrab}">${g.score.aqrab}</span>
        <div class="rd">${t('round')} ${g.round}${g.phase === 'buy' ? ` · ${t('buy_time')}` : ''}</div>`;
    }
    this.money.style.display = money === null ? 'none' : '';
    const moneyKey = `${money}|${hasCore}`;
    if (money !== null && moneyKey !== this.moneyKey) {
      this.moneyKey = moneyKey;
      this.money.innerHTML = `$${money}${hasCore ? ' <span class="core-icon" title="Core">◆</span>' : ''}`;
    }
    const prog = g.core.defuse ?? g.core.plant;
    if (prog && prog > 0) {
      this.progress.style.display = '';
      const label = g.core.defuse ? t('defusing') : t('planting');
      const labelEl = this.progress.querySelector('.label') as HTMLElement;
      if (labelEl.textContent !== label) labelEl.textContent = label;
      (this.progress.querySelector('i') as HTMLElement).style.width = `${Math.min(100, prog * 100)}%`;
    } else this.progress.style.display = 'none';
    this.setHint(hint);
    void selfTeam;
  }

  private moneyKey = '';

  private setHint(h: string): void {
    if (this.hint.textContent !== h) this.hint.textContent = h;
  }

  /** Big centre message for a few seconds. */
  showBanner(title: string, sub = '', color = '#fff', ms = 3500): void {
    this.banner.innerHTML = `<div class="t" style="color:${color}">${escapeHtml(title)}</div>${sub ? `<div class="s">${sub}</div>` : ''}`;
    this.banner.classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.banner.classList.remove('on'), ms);
  }
}
