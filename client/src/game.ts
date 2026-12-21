import * as THREE from 'three';
import { PerfScaler } from './perf';
import {
  ATTACKERS,
  Btn,
  DEFENDERS,
  DEFUSE_RANGE,
  CROUCH_DROP,
  EYE_HEIGHT,
  FROZEN_BUTTONS,
  INPUT_DT,
  SlotKey,
  WEAPONS,
  buildCollisionWorld,
  createMoveState,
  currentDef,
  currentHeld,
  currentSpread,
  eyeHeight,
  getMap,
  rayBox,
  recoilAt,
  stepMovement,
  stepWeapon,
  traceBullet,
  weaponSpeedMul,
  type ClientMsg,
  type CollisionWorld,
  type GameInfo,
  type GameMap,
  type HitTarget,
  type InputCmd,
  type LobbyMsg,
  type MapZone,
  type P3,
  type Team,
  type WeaponEvent,
  type WeaponSlot,
  type WeaponState,
} from '@yazwar/shared';
import { Ambience } from './ambience';
import { Sound } from './audio';
import { Effects } from './effects';
import { Hud } from './hud';
import { Input } from './input';
import { buildMapView, disableShadows, type MapView, type Quality } from './map/render';
import { WEAPON_MODEL_INFO, buildWeapon, modelFor, type WeaponModelId } from './models/weapons';
import { CharacterModel } from './models/character';
import { Net } from './net';
import { RemotePlayers, TEAM_COLORS, type RemotePlayer } from './players';
import { Post } from './post';
import { BuyMenu } from './ui/buy';
import { Chat } from './ui/chat';
import { t } from './ui/i18n';
import { LobbyPanel } from './ui/lobby';
import type { JoinOptions } from './ui/menu';
import { Radar } from './ui/radar';
import { RoundHud } from './ui/round';
import { Scoreboard } from './ui/scoreboard';
import { onSettings, settings, type Settings } from './ui/settings';
import { ViewModel } from './viewmodel';
import { WorldFx } from './worldfx';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const overlay = document.getElementById('overlay') as HTMLDivElement;
const panel = overlay.querySelector('.panel') as HTMLDivElement;
const statusEl = document.getElementById('status') as HTMLParagraphElement;
const roomEl = document.getElementById('room-code') as HTMLSpanElement;
const countEl = document.getElementById('player-count') as HTMLSpanElement;
const pingEl = document.getElementById('ping') as HTMLSpanElement;
const copyBtn = document.getElementById('copy-link') as HTMLButtonElement;
const teamEl = document.getElementById('team') as HTMLSpanElement;
const locationEl = document.getElementById('location') as HTMLDivElement;
const mapNameEl = document.getElementById('map-name') as HTMLSpanElement;

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const basePixelRatio = Math.min(window.devicePixelRatio, 2);
renderer.setPixelRatio(basePixelRatio);
renderer.info.autoReset = false; // counted per whole frame (all passes), reset in frame()
const fpsEl = document.getElementById('fps') as HTMLDivElement;
const perf = new PerfScaler(
  (scale) => {
    renderer.setPixelRatio(basePixelRatio * scale);
    resize();
  },
  (level) => {
    if (level === 1) post.disableAO();
    else if (level === 2) disableShadows(camera);
    else post.disableGlow();
    console.info(`[perf] still slow at the lowest resolution: effect level ${level} switched off`);
  },
);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 1500);
camera.rotation.order = 'YXZ';
scene.add(camera);
const quality = (new URLSearchParams(location.search).get('q') as Quality) || settings().quality;
const post = new Post(renderer, scene, camera, quality);
let map: GameMap | null = null;
let mapView: MapView | null = null;
let world: CollisionWorld | undefined;
let yawInitialised = false;
let baseFov = 60;

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  post.setSize(w, h);
  mapView?.resize();
  // horizontal FOV from settings -> vertical FOV for Three.js
  const hfov = THREE.MathUtils.degToRad(settings().fov);
  baseFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / (w / h)));
  camera.fov = baseFov;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  vm?.resize(w / h);
}
window.addEventListener('resize', resize);

// ---------- Game state ----------
const input = new Input(canvas);
const net = new Net();
const send = (m: ClientMsg) => net.send(m);
const remotes = new RemotePlayers(scene);
const sound = new Sound();
const effects = new Effects(scene);
const hud = new Hud();
const fx = new WorldFx(scene, sound, effects);
const ambience = new Ambience(sound);
const roundHud = new RoundHud();
const radar = new Radar();
const scoreboard = new Scoreboard();
const buyMenu = new BuyMenu((m) => {
  sound.click();
  send(m);
});
const chat = new Chat(send, (on) => (input.typing = on));
let vm: ViewModel | null = null;
/** Prediction health, for tests and the debug hook. */
const netStats = { snaps: 0, corrections: 0, maxError: 0 };
/** Visual offset left by a prediction correction; decays to zero every frame. */
const smoothErr = new THREE.Vector3();
const self = createMoveState();
let selfId = '';
let selfTeam: Team | null = null;
let roomCode = '';
let seq = 0;
let pending: InputCmd[] = [];
let unsent: InputCmd[] = [];
let crouchT = 0;
let ws: WeaponState | null = null;
let alive = true;
let hp = 100;
let armor = 0;
let money: number | null = null;
let frozen = false;
let canBuy = false;
let hasCore = false;
let kit = false;
let respawnIn = 0;
let killedBy = '';
let deathT = 0;
let stepAcc = 0;
let wasGround = true;
let lastVy = 0;
let lobby: LobbyMsg | null = null;
let game: GameInfo | null = null;
let spectate: string | null = null;
let joinOpts: JoinOptions | null = null;
let reconnecting = false;
let lastServerSelf = { x: 0, y: 0, z: 0, ack: 0, pending: 0 };
const names = new Map<string, { name: string; team: Team }>();
const stats = { shots: 0, hits: 0, kills: 0, deaths: 0, headshots: 0 };

const lobbyPanel = new LobbyPanel(
  send,
  () => lockPointer(),
  () => roomCode,
);
panel.appendChild(lobbyPanel.root);

resize();
applySettings(settings());
onSettings((s) => {
  applySettings(s);
  resize();
});

function applySettings(s: Settings): void {
  sound.setVolume(s.volume * s.sfx);
  ambience.setVolume(s.ambient);
}

function lockPointer(): void {
  sound.unlock();
  if (!selfId) return;
  input.requestLock();
}

overlay.addEventListener('click', (e) => {
  // clicks on settings controls (sliders, number boxes, chips) must not start the game mid-adjustment
  if ((e.target as HTMLElement).closest('.settings, input, select, textarea, label, .chips')) return;
  lockPointer();
});
input.onGesture = () => sound.unlock();
let uiOpen = false; // buy menu: pointer unlocked on purpose
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  overlay.classList.toggle('hidden', locked || uiOpen);
  if (locked && buyMenu.open) closeBuy(false);
  if (!locked && !uiOpen) renderLobby();
});
copyBtn.addEventListener('click', () => {
  void navigator.clipboard?.writeText(`${location.origin}/?room=${roomCode}`).then(() => {
    copyBtn.textContent = t('copied');
    setTimeout(() => (copyBtn.textContent = t('copy_link')), 1500);
  });
});

function buyState() {
  return { money: money ?? 0, team: selfTeam ?? 'saqr', ws, armor, helmet: false, kit, canBuy };
}

function openBuy(): void {
  if (!game || !alive) return;
  uiOpen = true;
  buyMenu.toggle(true, buyState());
  document.exitPointerLock();
}
function closeBuy(relock = true): void {
  uiOpen = false;
  buyMenu.toggle(false, buyState());
  if (relock) lockPointer();
}
// while the buy menu is open the pointer is free, so listen to the keyboard here
window.addEventListener('keydown', (e) => {
  if (!buyMenu.open) return;
  if (e.code === settings().keys.buy || e.code === 'Escape') {
    e.preventDefault();
    closeBuy(e.code !== 'Escape');
  }
});

input.onAction = (a, down) => {
  if (a === 'score') scoreboard.show(down, game?.score, selfId);
  if (!down) return;
  if (a === 'buy') {
    if (buyMenu.open) closeBuy();
    else openBuy();
  }
  if (a === 'chat') chat.start(false);
  if (a === 'chat_all') chat.start(true);
};
input.onClick = () => {
  if (!alive && game) cycleSpectate();
};

function moveCtx() {
  return { speed: Math.hypot(self.vx, self.vz), onGround: self.onGround, crouch: self.crouch };
}

/** Simulate one input locally: movement then weapon, exactly like the server. */
function simulate(cmd: InputCmd, events: WeaponEvent[] | null): void {
  const pitch = Math.max(-1.55, Math.min(1.55, cmd.pitch));
  let c = pitch === cmd.pitch ? cmd : { ...cmd, pitch };
  if (frozen) c = { ...c, buttons: c.buttons & FROZEN_BUTTONS };
  if (!ws) {
    stepMovement(self, c, INPUT_DT, world);
    return;
  }
  stepMovement(self, c, INPUT_DT, world, weaponSpeedMul(ws));
  stepWeapon(ws, c, INPUT_DT, moveCtx(), events);
}

function loadMap(id: string): void {
  if (map && map.id === id) return;
  mapView?.dispose();
  map = getMap(id);
  mapView = buildMapView(scene, map, renderer, quality, camera);
  world = buildCollisionWorld(map);
  mapNameEl.textContent = map.nameEn;
  post.setBloom(map.theme.sky === 'day' ? 0.22 : 0.45);
  post.setSun(map.theme.sky === 'day' ? new THREE.Vector3(...map.theme.sunDir) : null);
  ambience.setMap(map.id);
  radar.setMap(map);
  fx.reset();
  warmUp();
}

/**
 * Compile every shader the match can need (all weapons, both teams) while the map loads, so a gun or
 * a player appearing for the first time never freezes the game for a moment mid-fight.
 */
function warmUp(): void {
  const t0 = performance.now();
  const g = new THREE.Group();
  for (const id of Object.keys(WEAPON_MODEL_INFO) as WeaponModelId[]) g.add(buildWeapon(id));
  for (const team of ['saqr', 'aqrab'] as const) g.add(new CharacterModel(team).root);
  g.position.copy(camera.position);
  scene.add(g);
  // effects too (far below the map, they fade out on their own)
  const far = new THREE.Vector3(0, -500, 0);
  const up = new THREE.Vector3(0, 1, 0);
  effects.explosion(far, 1);
  effects.muzzleFlash(far, up, false);
  effects.muzzleSmoke(far, up, true);
  effects.impact(far, up, true);
  effects.impact(far, up, false);
  effects.blood(far, up, true);
  effects.decal(far, up);
  effects.tracer(far, far.clone().add(up), 1);
  const undoFx = fx.prepareWarmUp();
  mapView?.update(); // wires the new materials to the shadow cascades before compiling
  renderer.compile(scene, camera);
  if (vm) renderer.compile(vm.scene, vm.camera);
  undoFx();
  scene.remove(g);
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.ownsGeometry) o.geometry.dispose();
  });
  console.info(`[warm-up] shaders ready in ${Math.round(performance.now() - t0)} ms`);
}

function renderLobby(): void {
  const info = game
    ? `${t('round')} ${game.round} · ${t('saqr')} ${game.score.saqr} — ${game.score.aqrab} ${t('aqrab')}`
    : '';
  lobbyPanel.render(lobby, selfId, info);
}

function setStatus(text: string): void {
  statusEl.textContent = text;
}

net.on((msg) => {
  switch (msg.t) {
    case 'welcome': {
      selfId = msg.id;
      roomCode = msg.room;
      reconnecting = false;
      roomEl.textContent = roomCode;
      loadMap(msg.map);
      sessionStorage.setItem(`yazwar.token.${roomCode}`, msg.token);
      history.replaceState(null, '', `?room=${roomCode}`);
      setStatus(`${t('connected')} · ${roomCode}`);
      break;
    }
    case 'lobby': {
      lobby = msg;
      loadMap(msg.map);
      if (msg.phase === 'lobby') game = null;
      if (!overlay.classList.contains('hidden')) renderLobby();
      break;
    }
    case 'snap': {
      remotes.ingest(msg.players, msg.time, selfId);
      const countText = String(msg.players.filter((p) => !p.bot).length);
      if (countEl.textContent !== countText) countEl.textContent = countText;
      for (const p of msg.players) names.set(p.id, { name: p.name, team: p.team });
      game = msg.game ?? null;
      fx.ingest(msg);
      if (game) fx.setCore(game.core.pos, game.core.status, game.core.timer);
      else fx.setCore(undefined, 'none', undefined);
      const me = msg.players.find((p) => p.id === selfId);
      if (me) {
        if (selfTeam !== me.team) {
          selfTeam = me.team;
          teamEl.textContent = `${t(me.team)} · ${me.team === ATTACKERS ? t('attackers') : t('defenders')}`;
          teamEl.style.color = TEAM_COLORS[me.team];
          vm = new ViewModel(me.team);
          {
            // compile every first-person weapon now, not on the first switch mid-fight
            const all = new THREE.Group();
            for (const id of Object.keys(WEAPON_MODEL_INFO) as WeaponModelId[]) all.add(buildWeapon(id));
            vm.scene.add(all);
            renderer.compile(vm.scene, vm.camera);
            vm.scene.remove(all);
          }
          vm.resize(camera.aspect);
        }
        stats.kills = me.kills;
        stats.deaths = me.deaths;
        const you = msg.you;
        if (you) {
          const wasAlive = alive;
          alive = you.alive;
          hp = you.hp;
          armor = you.armor;
          respawnIn = you.respawn;
          money = game ? you.money : null;
          frozen = you.frozen;
          canBuy = you.canBuy;
          hasCore = you.hasCore;
          kit = you.kit;
          if (!alive && wasAlive) {
            deathT = 0;
            spectate = null;
          }
          if (alive && !wasAlive) {
            killedBy = '';
            spectate = null;
          }
          if (buyMenu.open) buyMenu.render(buyState());
        }
        // Server reconciliation: adopt authoritative state, then replay unacknowledged inputs.
        const beforeX = self.x;
        const beforeY = self.y;
        const beforeZ = self.z;
        lastServerSelf = { x: me.x, y: me.y, z: me.z, ack: me.ack, pending: 0 };
        self.x = me.x;
        self.y = me.y;
        self.z = me.z;
        self.vx = me.vx;
        self.vy = me.vy;
        self.vz = me.vz;
        self.onGround = me.onGround;
        self.crouch = me.crouch;
        if (you) ws = structuredClone(you.weapons);
        pending = pending.filter((c) => c.seq > me.ack);
        if (alive) for (const c of pending) simulate(c, null);
        const err = Math.hypot(beforeX - self.x, beforeY - self.y, beforeZ - self.z);
        netStats.snaps++;
        if (err > 0.01) {
          netStats.corrections++;
          netStats.maxError = Math.max(netStats.maxError, err);
        }
        // small corrections glide away over ~0.1 s instead of jerking the camera; big ones (respawn,
        // teleport) are applied at once
        if (err < 1.5) {
          smoothErr.x += beforeX - self.x;
          smoothErr.y += beforeY - self.y;
          smoothErr.z += beforeZ - self.z;
        } else smoothErr.set(0, 0, 0);
        if (ws && vm) vm.setWeapon(modelFor(currentHeld(ws).id));
        if (!yawInitialised || (frozen && game?.phase === 'buy' && game.time > 14.8)) {
          // face the right way at the start (and at every round start)
          input.yaw = me.yaw;
          if (!yawInitialised) input.pitch = 0;
          yawInitialised = true;
        }
      }
      break;
    }
    case 'shot':
      onRemoteShot(msg.id, msg.weapon, msg.o, msg.ends, msg.impacts);
      break;
    case 'snd': {
      const rp = remotes.get(msg.id);
      if (!rp) break;
      const pos = rp.group.position.clone().setY(rp.group.position.y + 1.2);
      if (msg.kind === 'reload') sound.reload(pos);
      else if (msg.kind === 'switch') sound.switchWeapon(pos);
      break;
    }
    case 'hit':
      stats.hits++;
      if (msg.part === 'head') stats.headshots++;
      hud.hitmarker(msg.kill);
      sound.hitmarker(msg.part === 'head', msg.kill);
      break;
    case 'hurt': {
      const dx = msg.from[0] - self.x;
      const dz = msg.from[2] - self.z;
      const srcYaw = Math.atan2(-dx, -dz);
      hud.damage(msg.dmg, -(srcYaw - input.yaw));
      sound.hurt();
      fx.shake = Math.max(fx.shake, Math.min(0.35, msg.dmg / 120));
      break;
    }
    case 'kill': {
      const k = names.get(msg.killer);
      const v = names.get(msg.victim);
      hud.kill(k, v, msg.weapon, msg.head, msg.wall, msg.killer === selfId || msg.victim === selfId);
      if (msg.victim === selfId) {
        const d = (WEAPONS as Record<string, { nameEn: string }>)[msg.weapon];
        const wn = d ? d.nameEn : 'Core';
        killedBy = `${k?.name ?? '?'} · ${wn}${msg.head ? ' · HS' : ''}`;
      }
      break;
    }
    case 'round': {
      const sub = `${t(`reason_${msg.reason}`)}${msg.mvp ? ` · ${t('mvp')}: ${names.get(msg.mvp)?.name ?? ''}` : ''}`;
      roundHud.showBanner(t(`win_${msg.winner}`), sub, TEAM_COLORS[msg.winner], 4500);
      sound.roundEnd(msg.winner === selfTeam);
      break;
    }
    case 'matchEnd': {
      const title =
        msg.winner === 'draw'
          ? t('match_draw')
          : t(msg.winner === 'saqr' ? 'match_winner_saqr' : 'match_winner_aqrab');
      const color = msg.winner === 'draw' ? '#fff' : TEAM_COLORS[msg.winner];
      roundHud.showBanner(
        title,
        `${msg.score.saqr} — ${msg.score.aqrab}${msg.mvp ? ` · ${t('mvp')}: ${names.get(msg.mvp)?.name ?? ''}` : ''}<br>${t('back_to_lobby')}`,
        color,
        11000,
      );
      scoreboard.show(true, msg.score, selfId);
      setTimeout(() => scoreboard.show(false), 11000);
      break;
    }
    case 'core': {
      const pos = msg.pos ? new THREE.Vector3(...msg.pos) : null;
      if (msg.event === 'planted') {
        roundHud.showBanner(t('core_planted'), msg.site ? `${msg.site}` : '', '#ff5a3c', 2500);
        sound.planted();
      } else if (msg.event === 'defused') {
        roundHud.showBanner(t('core_defused'), '', TEAM_COLORS[DEFENDERS], 2500);
      } else if (msg.event === 'exploded' && pos) {
        fx.coreBlast(pos, camera.position);
      } else if (msg.event === 'drop' && selfTeam === ATTACKERS) {
        chat.notice(t('core_dropped'));
      }
      break;
    }
    case 'nade':
      fx.detonate(
        msg.g,
        new THREE.Vector3(...msg.pos),
        camera.position,
        blocked(camera.position, new THREE.Vector3(...msg.pos)),
      );
      break;
    case 'flash':
      fx.blind(msg.dur);
      break;
    case 'board':
      scoreboard.update(msg.rows);
      if (scoreboard.visible) scoreboard.show(true, game?.score, selfId);
      break;
    case 'chat':
      chat.message(msg);
      sound.click();
      break;
    case 'notice': {
      const a = msg.args ?? [];
      if (msg.key === 'bought') {
        sound.click();
        break;
      }
      if (msg.key === 'halftime') roundHud.showBanner(t('halftime'), '', '#fff', 3000);
      if (msg.key === 'match_started') roundHud.showBanner(t('match_started'), '', '#fff', 2500);
      const text = ['joined', 'left', 'reconnected', 'disconnected', 'kicked'].includes(msg.key)
        ? `${a[0] ?? ''} ${t(msg.key === 'disconnected' ? 'offline' : msg.key)}`
        : msg.key === 'new_host'
          ? `${t('new_host')}: ${a[0] ?? ''}`
          : msg.key === 'round_start'
            ? `${t('round')} ${a[0] ?? ''}`
            : t(msg.key);
      chat.notice(text);
      break;
    }
    case 'error': {
      const key = msg.message;
      setStatus(t(key));
      if (key === 'team_full') {
        chat.notice(t(key));
        break;
      }
      if (
        ['room_not_found', 'bad_password', 'room_full', 'kicked', 'server_busy', 'room_crashed'].includes(key)
      ) {
        // back to the menu with the error shown
        sessionStorage.removeItem(`yazwar.token.${joinOpts?.room ?? ''}`);
        void backToMenu(key);
      }
      break;
    }
    case 'pong':
      break;
  }
});

net.onClose = () => {
  if (!selfId) return;
  setStatus(t('disconnected'));
  overlay.classList.remove('hidden');
  document.exitPointerLock();
  if (reconnecting) return;
  reconnecting = true;
  // retry with our token for up to 30 s (same slot)
  let tries = 0;
  const retry = () => {
    tries++;
    net
      .connect()
      .then(() => sendJoin({ room: roomCode }))
      .catch(() => {
        if (tries < 15) setTimeout(retry, 2000);
        else setStatus(t('server_down'));
      });
  };
  setTimeout(retry, 1000);
};

async function backToMenu(err: string): Promise<void> {
  const { showMenu } = await import('./ui/menu');
  const opts = await showMenu({
    room: joinOpts?.room ?? '',
    password: err === 'bad_password' ? '' : undefined,
  });
  void err;
  sendJoin(opts);
}

function sendJoin(o: JoinOptions): void {
  joinOpts = o;
  const s = settings();
  const room = o.room.toUpperCase();
  net.send({
    t: 'join',
    name: s.name,
    color: s.color,
    room,
    map: o.map,
    password: o.password,
    practice: o.practice,
    token: room ? (sessionStorage.getItem(`yazwar.token.${room}`) ?? undefined) : undefined,
  });
}

/** Entry point (called by the menu). */
export function startGame(o: JoinOptions): void {
  setStatus(t('connecting'));
  overlay.classList.remove('hidden');
  net
    .connect()
    .then(() => sendJoin(o))
    .catch(() => setStatus(t('server_down')));
}

// ---------- Spectating (dead during a match) ----------
function spectateTargets(): RemotePlayer[] {
  return [...remotes.all()].filter((r) => r.alive && r.team === selfTeam);
}
function cycleSpectate(): void {
  const list = spectateTargets();
  if (!list.length) {
    spectate = null;
    return;
  }
  const i = list.findIndex((r) => r.id === spectate);
  spectate = list[(i + 1) % list.length].id;
}

// ---------- Combat effects ----------
const isMetalMap = () => map?.id === 'station';
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();

/** True when the straight line a->b is blocked by level geometry. */
function blocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
  if (!world) return false;
  const d = new THREE.Vector3().copy(b).sub(a);
  const len = d.length();
  if (len < 0.5) return false;
  d.divideScalar(len);
  const o: P3 = [a.x, a.y, a.z];
  const dir: P3 = [d.x, d.y, d.z];
  for (const box of world.boxes) if (rayBox(o, dir, box, len - 0.3)) return true;
  return false;
}

function remoteTargets(): HitTarget[] {
  const out: HitTarget[] = [];
  for (const rp of remotes.all()) {
    if (!rp.alive || rp.team === selfTeam) continue;
    const p = rp.group.position;
    out.push({ id: rp.num, x: p.x, y: p.y, z: p.z, crouch: rp.crouch, yaw: rp.group.rotation.y });
  }
  return out;
}

function onLocalEvent(e: WeaponEvent): void {
  if (!ws) return;
  switch (e.type) {
    case 'fire': {
      stats.shots++;
      vm?.fire();
      const def = WEAPONS[e.weapon];
      if (def.kind === 'melee') {
        sound.knifeSwing();
        break;
      }
      sound.gunshot(def.kind, undefined, false, e.weapon === 'sahm');
      if (!world) break;
      camera.updateMatrixWorld();
      const muzzle = vm ? vm.muzzleWorld(camera, v1) : v1.copy(camera.position);
      effects.localLight(muzzle);
      effects.muzzleSmoke(muzzle, v3.set(...e.dirs[0]), def.kind === 'shotgun' || def.kind === 'sniper');
      const o: P3 = [self.x, self.y + eyeHeight(self.crouch), self.z];
      const targets = remoteTargets();
      for (const d of e.dirs) {
        const r = traceBullet(o, d, 250, world.boxes, targets, def.penetration, () => false);
        effects.tracer(muzzle, v2.set(...r.end), def.pellets > 1 ? 0.35 : 0.6);
        for (const im of r.impacts) {
          v2.set(...im.point);
          v3.set(...im.normal);
          effects.decal(v2, v3);
          effects.impact(v2, v3, isMetalMap());
        }
        if (r.hit) effects.blood(v2.set(...r.hit.point), v3.set(...d), r.hit.part === 'head');
      }
      break;
    }
    case 'throw':
      vm?.fire();
      sound.knifeSwing();
      break;
    case 'reload':
      sound.reload();
      break;
    case 'dry':
      sound.dry();
      break;
    case 'switch':
      sound.switchWeapon();
      vm?.setWeapon(modelFor(e.weapon));
      break;
    default:
      break;
  }
}

function onRemoteShot(
  id: string,
  weapon: keyof typeof WEAPONS,
  o: P3,
  ends: P3[],
  impacts: { point: P3; normal: P3 }[],
): void {
  const rp: RemotePlayer | undefined = remotes.get(id);
  const def = WEAPONS[weapon];
  const src = new THREE.Vector3(...o);
  const muffled = blocked(camera.position, src);
  if (def.kind === 'melee') {
    sound.knifeSwing(src);
    return;
  }
  if (ends.length === 0) {
    // decoy grenade: only the sound
    sound.gunshot(def.kind, src, muffled, false);
    return;
  }
  rp?.model.fireKick();
  const muzzle = rp ? rp.model.muzzle.getWorldPosition(new THREE.Vector3()) : src.clone();
  effects.muzzleFlash(
    muzzle,
    v2
      .set(...ends[0])
      .sub(muzzle)
      .normalize(),
  );
  sound.gunshot(def.kind, muzzle, muffled, weapon === 'sahm');
  effects.muzzleSmoke(
    muzzle,
    v2
      .set(...ends[0])
      .sub(muzzle)
      .normalize(),
    def.kind === 'shotgun' || def.kind === 'sniper',
  );
  for (const e of ends) effects.tracer(muzzle, v2.set(...e), def.pellets > 1 ? 0.3 : 0.5);
  for (const im of impacts) {
    v2.set(...im.point);
    v3.set(...im.normal);
    effects.decal(v2, v3);
    effects.impact(v2, v3, isMetalMap());
  }
}

const SLOT_NUM: Record<WeaponSlot, number> = {
  primary: SlotKey.Primary,
  secondary: SlotKey.Secondary,
  melee: SlotKey.Melee,
  grenade: SlotKey.Grenade,
};

function inZone(z: MapZone): boolean {
  return (
    self.x >= z.min[0] &&
    self.x <= z.max[0] &&
    self.z >= z.min[2] &&
    self.z <= z.max[2] &&
    self.y >= z.min[1] - 0.5 &&
    self.y <= z.max[1]
  );
}

/** One-line hint under the crosshair. */
function currentHint(): string {
  if (!alive || !map) return '';
  const near = fx.groundItems.find(
    (it) => Math.hypot(it.x - self.x, it.z - self.z) < 1.8 && Math.abs(it.y - self.y) < 1.6,
  );
  if (near) {
    const d = (WEAPONS as Record<string, { nameEn: string }>)[near.w];
    return `E to pick up ${d ? d.nameEn : near.w}`;
  }
  if (!game) return '';
  if (game.phase === 'buy') return t('buy_time');
  if (hasCore && game.phase === 'live') {
    if (inZone(map.sites.A) || inZone(map.sites.B)) return 'Hold E to plant';
    return t('you_carry_core');
  }
  if (game.phase === 'planted' && selfTeam === DEFENDERS && game.core.pos) {
    const [x, y, z] = game.core.pos;
    if (Math.hypot(self.x - x, (self.y - y) * 0.6, self.z - z) < DEFUSE_RANGE + 0.6)
      return t('hold_e_defuse');
  }
  return '';
}

// ---------- Recoil view punch ----------
const punch = { pitch: 0, yaw: 0 };
function updatePunch(dt: number): void {
  let tp = 0;
  let ty = 0;
  if (ws && alive) {
    const def = currentDef(ws);
    const since = ws.t - ws.lastShot;
    if (def.kind !== 'melee' && def.kind !== 'grenade' && since < def.recoverTime && ws.shotIndex > 0) {
      // same pattern the shots use; it recovers back to the centre after you stop firing
      const [rp, ry] = recoilAt(def, ws.shotIndex - 1);
      const f = 1 - since / def.recoverTime;
      const k = f * f * (3 - 2 * f);
      tp = rp * k;
      ty = ry * k;
    }
  }
  const a = Math.min(1, dt * 30);
  punch.pitch += (tp - punch.pitch) * a;
  punch.yaw += (ty - punch.yaw) * a;
}

// ---------- Main loop ----------
let last = performance.now();
let inputAcc = 0;

function frame(now: number): void {
  renderer.info.reset();
  const rawDt = (now - last) / 1000;
  const dt = Math.min(rawDt, 0.1);
  last = now;

  if (selfId && net.open) {
    // Inputs follow real time (up to 0.25 s per frame) so slow devices still move at full speed.
    inputAcc += Math.min(rawDt, 0.25);
    let first = true;
    while (inputAcc >= INPUT_DT) {
      inputAcc -= INPUT_DT;
      let slot = 0;
      if (first && ws) {
        const w = ws;
        slot = input.takeSlot(SLOT_NUM[w.cur], SLOT_NUM[w.last], (s) =>
          s === SlotKey.Primary
            ? !!w.primary
            : s === SlotKey.Secondary
              ? !!w.secondary
              : s === SlotKey.Grenade
                ? !!w.grenade
                : true,
        );
      }
      first = false;
      const cmd: InputCmd = {
        seq: ++seq,
        buttons: input.buttons(),
        yaw: input.yaw,
        pitch: input.pitch,
        slot,
      };
      if (alive) {
        const events: WeaponEvent[] = [];
        simulate(cmd, events); // client-side prediction
        for (const e of events) onLocalEvent(e);
      }
      pending.push(cmd);
      unsent.push(cmd);
    }
    if (unsent.length > 0) {
      net.send({ t: 'input', cmds: unsent, vt: remotes.viewTime() });
      unsent = [];
    }
    if (pending.length > 240) pending = pending.slice(-240);
  }

  // footsteps / landing (walking and crouching are silent)
  const speed = Math.hypot(self.vx, self.vz);
  if (alive && self.onGround && speed > 3.2) {
    stepAcc += speed * dt;
    if (stepAcc > 2.1) {
      stepAcc = 0;
      sound.footstep(undefined, isMetalMap());
    }
  }
  if (alive && self.onGround && !wasGround && lastVy < -5) sound.land();
  wasGround = self.onGround;
  lastVy = self.vy;
  document.body.classList.toggle('in-match', !!game);
  for (const rp of remotes.all()) {
    rp.group.visible = rp.id !== spectate;
    rp.setTagVisible(!game || rp.team === selfTeam);
    if (!rp.alive || rp.speed < 3.2) continue;
    rp.stepAcc += rp.speed * dt;
    if (rp.stepAcc > 2.1) {
      rp.stepAcc = 0;
      const p = rp.group.position;
      if (p.distanceToSquared(camera.position) < 40 * 40)
        sound.footstep(p.clone(), isMetalMap(), blocked(camera.position, v1.set(p.x, p.y + 1, p.z)));
    }
  }

  // camera: own eyes, spectated teammate, or the death camera
  crouchT += ((self.crouch ? 1 : 0) - crouchT) * Math.min(1, dt * 12);
  let eye = EYE_HEIGHT - crouchT * CROUCH_DROP; // same eye height the server shoots from
  let roll = 0;
  let spectating: RemotePlayer | null = null;
  if (!alive) {
    deathT = Math.min(1, deathT + dt * 1.5);
    if (game && deathT >= 1 && !spectate) cycleSpectate();
    spectating = spectate ? (remotes.get(spectate) ?? null) : null;
    if (spectating && !spectating.alive) {
      spectate = null;
      spectating = null;
    }
    eye = eye + (0.35 - eye) * deathT;
    roll = deathT * 0.5;
  }
  if (spectating) {
    const p = spectating.group.position;
    camera.position.set(p.x, p.y + eyeHeight(spectating.crouch), p.z);
    camera.rotation.set(spectating.pitch, spectating.group.rotation.y, 0);
  } else {
    smoothErr.multiplyScalar(Math.exp(-dt * 15));
    camera.position.set(self.x + smoothErr.x, self.y + eye + smoothErr.y, self.z + smoothErr.z);
    // view punch: the view follows the gun's recoil, so the crosshair always shows where the bullets go
    updatePunch(dt);
    camera.rotation.set(input.pitch + punch.pitch, input.yaw - punch.yaw, roll);
  }
  if (fx.shake > 0) {
    const s = fx.shake * 0.06;
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
    camera.rotation.z += (Math.random() - 0.5) * s * 0.5;
  }

  // weapon HUD / scope / crosshair
  const [mdx, mdy] = input.takeMouse();
  let scoped = false;
  if (ws) {
    const def = currentDef(ws);
    const h = currentHeld(ws);
    scoped = alive && ws.scoped && !!def.scopeFov;
    const fov = scoped ? (def.scopeFov as number) : baseFov;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    input.sensScale = scoped ? (fov / baseFov) * settings().zoomSens : 1;
    hud.setScope(scoped);
    const mode =
      def.kind === 'melee' || def.kind === 'grenade'
        ? ''
        : def.burst
          ? ws.burstMode
            ? 'Burst ×3'
            : 'Auto'
          : def.auto
            ? 'Auto'
            : 'Semi';
    hud.setAmmo(h.id, h.mag, h.reserve, ws.reloadUntil > 0 ? 'Reloading…' : mode);
    const spread = currentSpread(ws, moveCtx());
    const spreadPx =
      (Math.tan(spread) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) * (window.innerHeight / 2);
    hud.setCrosshair(spreadPx, alive && !scoped && !spectating);
    if (vm) {
      vm.visible = alive && !scoped;
      vm.reload = ws.reloadUntil > 0 ? 1 - (ws.reloadUntil - ws.t) / def.reloadTime : -1;
      vm.setEnvironment(scene.environment, 0.45);
      vm.update(dt, mdx, mdy, alive ? speed : 0, self.onGround);
    }
  }
  hud.setVitals(hp, armor);
  const specName = spectating
    ? `${t('spectating')}: ${names.get(spectating.id)?.name ?? ''} — ${t('spectate_hint')}`
    : '';
  hud.setDeath(!alive && !spectating, killedBy, respawnIn);
  roundHud.update(game, money, selfTeam, hasCore, specName || currentHint());
  const mates = [...remotes.all()]
    .filter((r) => r.team === selfTeam)
    .map((r) => ({ x: r.group.position.x, z: r.group.position.z, alive: r.alive }));
  const cp = game?.core.pos;
  const radarSelf = spectating
    ? { x: spectating.group.position.x, z: spectating.group.position.z, yaw: spectating.group.rotation.y }
    : { x: self.x, z: self.z, yaw: input.yaw };
  radar.draw(
    radarSelf,
    selfTeam,
    mates,
    cp ? { x: cp[0], z: cp[2], planted: game?.core.status === 'planted' } : null,
    !!game,
  );
  hud.update(dt);

  remotes.update(dt);
  effects.update(dt);
  fx.update(dt);
  ambience.update(dt, camera);
  sound.setListener(camera);
  updateLocation();
  camera.updateMatrixWorld();
  mapView?.update();
  renderer.autoClear = true;
  post.render();
  if (vm && vm.visible && !spectating) {
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(vm.scene, vm.camera);
  }
  const pingText = String(net.ping);
  if (pingEl.textContent !== pingText) pingEl.textContent = pingText; // DOM writes only on change
  if (perf.tick(rawDt, settings().autoRes && !document.hidden)) {
    const show = settings().showFps;
    fpsEl.classList.toggle('hidden', !show);
    if (show) {
      fpsEl.textContent = `${Math.round(perf.fps)} FPS${perf.scale < 1 ? ` · ${Math.round(perf.scale * 100)}%` : ''}`;
      fpsEl.classList.toggle('slow', perf.fps < 50);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

let lastLocation = '';
function updateLocation(): void {
  if (!map) return;
  let name = '';
  for (const c of map.callouts) {
    if (inZone(c)) name = c.en; // later callouts are more specific
  }
  if (name !== lastLocation) {
    lastLocation = name;
    locationEl.textContent = name;
  }
}

// Debug hooks used by automated tests.
declare global {
  interface Window {
    __yazwar: unknown;
    __yazwarTestHold: (code: string, down: boolean) => void;
  }
}
window.__yazwar = {
  get id() {
    return selfId;
  },
  get room() {
    return roomCode;
  },
  /** Renderer cost of the last frame (draw calls etc.), for performance checks. */
  gfx: () => ({
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? 0,
    programNames: (renderer.info.programs ?? []).map((p) =>
      (p as unknown as { cacheKey: string }).cacheKey.split(',').slice(0, 3).join(','),
    ),
    pixelRatio: renderer.getPixelRatio(),
    breakdown: (() => {
      const out: Record<string, { meshes: number; tris: number }> = {};
      for (const c of scene.children) {
        let meshes = 0;
        let tris = 0;
        c.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.visible) return;
          meshes++;
          const g = m.geometry;
          const n = g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0);
          tris +=
            ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1) * (n / 3);
        });
        const k = c.name || c.type;
        out[k] = { meshes: (out[k]?.meshes ?? 0) + meshes, tris: Math.round((out[k]?.tris ?? 0) + tris) };
      }
      return out;
    })(),
  }),
  net: () => ({ ...netStats, ping: net.ping, pending: pending.length }),
  remoteIds: () => remotes.ids(),
  remotePositions: () => remotes.positions(),
  self: () => ({ x: self.x, y: self.y, z: self.z }),
  server: () => ({ ...lastServerSelf, pending: pending.length, seq }),
  get map() {
    return map?.id ?? '';
  },
  get location() {
    return lastLocation;
  },
  combat: () => ({
    hp,
    armor,
    alive,
    weapon: ws ? currentHeld(ws).id : '',
    mag: ws ? currentHeld(ws).mag : 0,
    reserve: ws ? currentHeld(ws).reserve : 0,
    money,
    hasCore,
    nades: ws ? { ...ws.nades } : null,
    ...stats,
  }),
  game: () => game,
  lobby: () => lobby,
  send: (m: ClientMsg) => send(m),
  buy: (item: string) => send({ t: 'buy', item }),
  dummies: () =>
    [...remotes.all()]
      .filter((r) => r.alive && r.team !== selfTeam)
      .map((r) => ({ id: r.id, ...r.group.position })),
  /** Teleport (server must run with YAZWAR_DEBUG=1). */
  tp: (x: number, y: number, z: number, yaw: number) => {
    net.send({ t: 'tp', x, y, z, yaw });
    input.yaw = yaw;
  },
  /** Point the view at a remote player's chest. */
  aimAt: (id: string, height = 1.3) => {
    const rp = remotes.get(id);
    if (!rp) return false;
    const p = rp.group.position;
    const ex = self.x;
    const ey = self.y + eyeHeight(self.crouch);
    const ez = self.z;
    const dx = p.x - ex;
    const dz = p.z - ez;
    const dy = p.y + (rp.crouch ? height * 0.66 : height) - ey;
    input.yaw = Math.atan2(-dx, -dz);
    input.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    return true;
  },
  /** Is the straight line between two points free of walls? */
  clear: (a: P3, b: P3) => !blocked(new THREE.Vector3(...a), new THREE.Vector3(...b)),
  buttons: () => input.buttons() & (Btn.Fire | Btn.Alt | Btn.Reload),
  spawns: () => map?.spawns,
  get team() {
    return selfTeam;
  },
  get spectating() {
    return spectate;
  },
};
window.__yazwarTestHold = (code, down) => input.testHold(code, down);
