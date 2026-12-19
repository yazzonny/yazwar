import {
  GRENADES,
  WEAPONS,
  canCarryGrenade,
  type ClientMsg,
  type GrenadeId,
  type Team,
  type WeaponId,
  type WeaponState,
} from '@yazwar/shared';
import { getLang, t } from './i18n';

const GROUPS: { key: string; items: string[] }[] = [
  { key: 'pistols', items: ['hornet', 'mamba'] },
  { key: 'smgs', items: ['gnat', 'wasp'] },
  { key: 'heavy', items: ['boar', 'hurricane'] },
  { key: 'rifles', items: ['dhub', 'sahm', 'raad'] },
  { key: 'snipers', items: ['nasr', 'heron'] },
  { key: 'gear', items: ['vest', 'vesthelm', 'kit'] },
  { key: 'grenades', items: ['rumman', 'barq', 'dabab', 'wahm'] },
];
const GEAR: Record<string, number> = { vest: 650, vesthelm: 1000, kit: 400 };

/** Buy menu (B). Clicks send a buy request; the server decides. Keys 1-9 pick items too. */
export class BuyMenu {
  private root = document.createElement('div');
  open = false;

  constructor(private readonly send: (m: ClientMsg) => void) {
    this.root.id = 'buymenu';
    document.getElementById('hud')?.appendChild(this.root);
  }

  toggle(
    on: boolean,
    state: {
      money: number;
      team: Team;
      ws: WeaponState | null;
      armor: number;
      helmet: boolean;
      kit: boolean;
      canBuy: boolean;
    },
  ): void {
    this.open = on;
    this.root.classList.toggle('on', on);
    if (on) this.render(state);
  }

  render(s: {
    money: number;
    team: Team;
    ws: WeaponState | null;
    armor: number;
    helmet: boolean;
    kit: boolean;
    canBuy: boolean;
  }): void {
    const ar = getLang() === 'ar';
    const cols = GROUPS.map((g) => {
      const items = g.items
        .map((id) => {
          let price = 0;
          let name = '';
          let owned = false;
          let blocked = false;
          if (id in GEAR) {
            price = id === 'vesthelm' && s.armor >= 100 && !s.helmet ? 350 : GEAR[id];
            name = t(id);
            owned = id === 'kit' ? s.kit : id === 'vest' ? s.armor >= 100 : s.armor >= 100 && s.helmet;
            blocked = id === 'kit' && s.team !== 'aqrab';
          } else {
            const d = WEAPONS[id as WeaponId];
            price = d.price;
            name = ar ? `${d.nameAr} <small>${d.nameEn}</small>` : `${d.nameEn} <small>${d.nameAr}</small>`;
            if (d.kind === 'grenade') {
              const g = id as GrenadeId;
              owned = !!s.ws && !canCarryGrenade(s.ws, g);
              name += ` <small>×${GRENADES[g].max}</small>`;
            } else owned = s.ws?.primary?.id === id || s.ws?.secondary?.id === id;
          }
          const poor = price > s.money;
          return `<button class="buy-item ${owned ? 'owned' : ''} ${poor || blocked ? 'poor' : ''}" data-item="${id}" ${!s.canBuy || owned || poor || blocked ? 'disabled' : ''}>
            <span>${name}</span><b>$${price}</b></button>`;
        })
        .join('');
      return `<div class="buy-col"><h4>${t(g.key)}</h4>${items}</div>`;
    }).join('');
    this.root.innerHTML = `<div class="buy-head"><h2>${t('buy_menu')}</h2><div class="buy-money">$${s.money}</div>${s.canBuy ? '' : `<div class="buy-closed">${t('cant_buy')}</div>`}</div><div class="buy-grid">${cols}</div>`;
    this.root.querySelectorAll<HTMLButtonElement>('.buy-item').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const item = b.dataset.item as string;
        this.send({ t: 'buy', item });
      };
    });
  }

  /** Programmatic buy (tests, hotkeys). */
  buy(item: string): void {
    this.send({ t: 'buy', item });
  }
}
