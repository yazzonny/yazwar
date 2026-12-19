import type { ChatOutMsg, ClientMsg } from '@yazwar/shared';
import { TEAM_COLORS } from '../players';
import { t } from './i18n';
import { escapeHtml } from './lobby';

/** Chat box: Enter = team chat, Y = all chat. Also shows system notices. */
export class Chat {
  private box = document.createElement('div');
  private log = document.createElement('div');
  private input = document.createElement('input');
  private all = false;
  open = false;

  constructor(
    private readonly send: (m: ClientMsg) => void,
    private readonly setTyping: (on: boolean) => void,
  ) {
    this.box.id = 'chat';
    this.log.className = 'chat-log';
    this.input.className = 'chat-input';
    this.input.maxLength = 160;
    this.box.append(this.log, this.input);
    document.getElementById('hud')?.appendChild(this.box);
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = this.input.value.trim();
        if (text) this.send({ t: 'chat', text, all: this.all });
        this.close();
      } else if (e.key === 'Escape') this.close();
    });
  }

  start(all: boolean): void {
    this.all = all;
    this.open = true;
    this.box.classList.add('typing');
    this.input.placeholder = `${all ? t('chat_all') : t('chat_team')} …`;
    this.input.value = '';
    this.setTyping(true);
    setTimeout(() => this.input.focus(), 0);
  }

  close(): void {
    this.open = false;
    this.box.classList.remove('typing');
    this.input.blur();
    this.setTyping(false);
  }

  message(m: ChatOutMsg): void {
    const color = TEAM_COLORS[m.team];
    this.line(
      `<span class="chat-scope">${m.all ? t('chat_all') : t('chat_team')}</span> <b style="color:${color}">${escapeHtml(m.name)}</b>: ${escapeHtml(m.text)}`,
    );
  }

  notice(text: string): void {
    this.line(`<span class="chat-notice">${escapeHtml(text)}</span>`);
  }

  private line(html: string): void {
    const d = document.createElement('div');
    d.className = 'chat-line';
    d.innerHTML = html;
    this.log.appendChild(d);
    while (this.log.children.length > 8) this.log.firstElementChild?.remove();
    setTimeout(() => d.classList.add('old'), 9000);
  }
}
