import { WEAPONS, type Team, type WeaponId } from '@yazwar/shared';
import { applyCrosshair, crosshairMarkup } from './ui/crosshair';
import { t } from './ui/i18n';
import { settings, settingsVersion } from './ui/settings';

function weaponName(id: string): string {
  const d = (WEAPONS as Record<string, { nameEn: string }>)[id];
  return d ? d.nameEn : 'Core';
}
import { TEAM_COLORS } from './players';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** DOM HUD: health/armour, ammo, crosshair, hitmarker, damage flash + direction, kill feed, death screen, scope. */
export class Hud {
  private hp = $('hp');
  private armor = $('armor');
  private mag = $('ammo-mag');
  private res = $('ammo-res');
  private wname = $('weapon-name');
  private wmode = $('weapon-mode');
  private cross = (() => {
    const el = $('crosshair');
    crosshairMarkup(el);
    return el;
  })();
  private hit = $('hitmarker');
  private flash = $('damage-flash');
  private dirs = $('dmg-dirs');
  private feed = $('killfeed');
  private death = $('death');
  private deathBy = $('death-by');
  private deathTimer = $('death-timer');
  private scope = $('scope');
  private ammoBox = $('ammo-box');
  private hitTimer = 0;
  private flashLevel = 0;
  private last = { hp: -1, armor: -1, mag: -1, res: -1, w: '', mode: '', gap: -1 };

  setVitals(hp: number, armor: number): void {
    if (hp !== this.last.hp) {
      this.last.hp = hp;
      this.hp.textContent = String(Math.max(0, hp));
      this.hp.parentElement?.classList.toggle('low', hp <= 25);
    }
    if (armor !== this.last.armor) {
      this.last.armor = armor;
      this.armor.textContent = String(armor);
    }
  }

  setAmmo(id: WeaponId, mag: number, reserve: number, mode: string): void {
    const def = WEAPONS[id];
    const melee = def.kind === 'melee';
    this.ammoBox.style.visibility = 'visible';
    if (id !== this.last.w) {
      this.last.w = id;
      this.wname.textContent = def.nameEn;
    }
    const m = melee ? -2 : mag;
    if (m !== this.last.mag || reserve !== this.last.res) {
      this.last.mag = m;
      this.last.res = reserve;
      this.mag.textContent = melee ? '—' : String(mag);
      this.res.textContent = melee ? '' : String(reserve);
      (this.res.previousElementSibling as HTMLElement).style.display = melee ? 'none' : '';
      this.mag.classList.toggle('low', !melee && mag <= Math.ceil(def.mag * 0.2));
    }
    if (mode !== this.last.mode) {
      this.last.mode = mode;
      this.wmode.textContent = mode;
    }
  }

  /** Crosshair gap in pixels from the spread cone. */
  /** `spreadPx`: how far the inaccuracy cone reaches on screen (dynamic crosshairs open by this much). */
  setCrosshair(spreadPx: number, visible: boolean): void {
    this.cross.classList.toggle('hidden', !visible);
    const c = settings().cross;
    const px = Math.round(spreadPx);
    // only rebuild when the spread moved a pixel or settings were saved (no per-frame JSON)
    if (px === this.crossPx && settingsVersion === this.crossVer) return;
    this.crossPx = px;
    this.crossVer = settingsVersion;
    const key = `${px}|${JSON.stringify(c)}`;
    if (key !== this.crossKey) {
      this.crossKey = key;
      applyCrosshair(this.cross, c, spreadPx);
    }
  }
  private crossKey = '';
  private crossPx = -1;
  private crossVer = -1;

  setScope(on: boolean): void {
    this.scope.classList.toggle('on', on);
  }

  hitmarker(kill: boolean): void {
    this.hit.classList.toggle('kill', kill);
    this.hit.classList.add('on');
    clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => this.hit.classList.remove('on'), kill ? 220 : 90);
  }

  /** Red flash plus an arc pointing toward where the damage came from (angle relative to view, radians). */
  damage(amount: number, relAngle: number): void {
    this.flashLevel = Math.min(1, this.flashLevel + 0.25 + amount / 80);
    const arc = document.createElement('div');
    arc.className = 'arc';
    const r = 110;
    arc.style.transform = `rotate(${relAngle}rad) translateY(-${r}px)`;
    this.dirs.appendChild(arc);
    requestAnimationFrame(() => (arc.style.opacity = '0'));
    setTimeout(() => arc.remove(), 1000);
  }

  kill(
    killer: { name: string; team: Team } | undefined,
    victim: { name: string; team: Team } | undefined,
    weapon: WeaponId,
    head: boolean,
    wall: boolean,
    mine: boolean,
  ): void {
    const row = document.createElement('div');
    row.className = mine ? 'row mine' : 'row';
    const k = document.createElement('span');
    k.textContent = killer?.name ?? '?';
    k.style.color = killer ? TEAM_COLORS[killer.team] : '#ccc';
    const w = document.createElement('span');
    w.className = 'wpn';
    w.textContent = `[${weaponName(weapon)}]`;
    const v = document.createElement('span');
    v.textContent = victim?.name ?? '?';
    v.style.color = victim ? TEAM_COLORS[victim.team] : '#ccc';
    row.append(k, w);
    if (wall) {
      const x = document.createElement('span');
      x.className = 'hs';
      x.textContent = 'wallbang';
      row.append(x);
    }
    if (head) {
      const x = document.createElement('span');
      x.className = 'hs';
      x.textContent = 'HS';
      row.append(x);
    }
    row.append(v);
    this.feed.prepend(row);
    while (this.feed.children.length > 6) this.feed.lastElementChild?.remove();
    setTimeout(() => row.remove(), 7000);
  }

  setDeath(on: boolean, by: string, seconds: number): void {
    this.death.classList.toggle('on', on);
    if (!on) return;
    const byText = by ? `${t('killed_by')} ${by}` : '';
    const timerText = seconds > 0 ? `${t('respawn_in')} ${Math.ceil(seconds)} ${t('sec')}` : '';
    if (this.deathBy.textContent !== byText) this.deathBy.textContent = byText;
    if (this.deathTimer.textContent !== timerText) this.deathTimer.textContent = timerText;
  }

  update(dt: number): void {
    this.flashLevel = Math.max(0, this.flashLevel - dt * 1.6);
    this.flash.style.opacity = this.flashLevel.toFixed(3);
  }
}
