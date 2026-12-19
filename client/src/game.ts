import * as THREE from 'three';
import {
  Btn,
  EYE_HEIGHT,
  INPUT_DT,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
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
  stepMovement,
  stepWeapon,
  traceBullet,
  weaponSpeedMul,
  type CollisionWorld,
  type GameMap,
  type HitTarget,
  type InputCmd,
  type P3,
  type Team,
  type WeaponEvent,
  type WeaponState,
} from '@yazwar/shared';
import { Sound } from './audio';
import { Effects } from './effects';
import { Hud } from './hud';
import { Input } from './input';
import { buildMapView, type Quality } from './map/render';
import { modelFor } from './models/weapons';
import { Net } from './net';
import { RemotePlayers, TEAM_COLORS, type RemotePlayer } from './players';
import { ViewModel } from './viewmodel';
import { Post } from './post';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const overlay = document.getElementById('overlay') as HTMLDivElement;
const statusEl = document.getElementById('status') as HTMLParagraphElement;
const roomEl = document.getElementById('room-code') as HTMLSpanElement;
const countEl = document.getElementById('player-count') as HTMLSpanElement;
const pingEl = document.getElementById('ping') as HTMLSpanElement;
const copyBtn = document.getElementById('copy-link') as HTMLButtonElement;
const teamEl = document.getElementById('team') as HTMLSpanElement;

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 1500);
camera.rotation.order = 'YXZ';
scene.add(camera);
const quality = (new URLSearchParams(location.search).get('q') as Quality) || 'medium';
const post = new Post(renderer, scene, camera, quality);
let map: GameMap | null = null;
let world: CollisionWorld | undefined;
let yawInitialised = false;
const locationEl = document.getElementById('location') as HTMLDivElement;
const mapNameEl = document.getElementById('map-name') as HTMLSpanElement;
let baseFov = 60;

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  post.setSize(w, h);
  // 90° horizontal FOV -> vertical FOV for Three.js
  baseFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(90) / 2) / (w / h)));
  camera.fov = baseFov;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  vm?.resize(w / h);
}
window.addEventListener('resize', resize);

// ---------- Game state ----------
const input = new Input(canvas);
const net = new Net();
const remotes = new RemotePlayers(scene);
const sound = new Sound();
const effects = new Effects(scene);
const hud = new Hud();
let vm: ViewModel | null = null;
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
let respawnIn = 0;
let killedBy = '';
let deathT = 0;
let stepAcc = 0;
let wasGround = true;
let lastVy = 0;
let lastServerSelf = { x: 0, y: 0, z: 0, ack: 0, pending: 0 };
const names = new Map<string, { name: string; team: Team }>();
const stats = { shots: 0, hits: 0, kills: 0, deaths: 0, headshots: 0 };
resize();

overlay.addEventListener('click', () => {
  sound.unlock();
  input.requestLock();
});
input.onGesture = () => sound.unlock();
document.addEventListener('pointerlockchange', () => {
  overlay.classList.toggle('hidden', document.pointerLockElement === canvas);
});
copyBtn.addEventListener('click', () => {
  const link = `${location.origin}/?room=${roomCode}`;
  void navigator.clipboard?.writeText(link).then(() => {
    copyBtn.textContent = 'تم النسخ ✓';
    setTimeout(() => (copyBtn.textContent = 'نسخ الرابط'), 1500);
  });
});

function moveCtx() {
  return { speed: Math.hypot(self.vx, self.vz), onGround: self.onGround, crouch: self.crouch };
}

/** Simulate one input locally: movement then weapon, exactly like the server. */
function simulate(cmd: InputCmd, events: WeaponEvent[] | null): void {
  if (!ws) {
    stepMovement(self, cmd, INPUT_DT, world);
    return;
  }
  const pitch = Math.max(-1.55, Math.min(1.55, cmd.pitch));
  const c = pitch === cmd.pitch ? cmd : { ...cmd, pitch };
  stepMovement(self, c, INPUT_DT, world, weaponSpeedMul(ws));
  stepWeapon(ws, c, INPUT_DT, moveCtx(), events);
}

net.on((msg) => {
  switch (msg.t) {
    case 'welcome': {
      selfId = msg.id;
      roomCode = msg.room;
      roomEl.textContent = roomCode;
      if (!map || map.id !== msg.map) {
        map = getMap(msg.map);
        buildMapView(scene, map, renderer, quality);
        world = buildCollisionWorld(map);
        mapNameEl.textContent = `${map.nameAr} · ${map.nameEn}`;
      }
      sessionStorage.setItem(`yazwar.token.${roomCode}`, msg.token);
      history.replaceState(null, '', `?room=${roomCode}`);
      statusEl.textContent = `متصل · الغرفة ${roomCode}`;
      break;
    }
    case 'snap': {
      remotes.ingest(msg.players, msg.time, selfId);
      countEl.textContent = String(msg.players.filter((p) => !p.bot).length);
      for (const p of msg.players) names.set(p.id, { name: p.name, team: p.team });
      const me = msg.players.find((p) => p.id === selfId);
      if (me) {
        if (selfTeam !== me.team) {
          selfTeam = me.team;
          teamEl.textContent = me.team === 'saqr' ? 'الصقور · Saqr' : 'العقارب · Aqrab';
          teamEl.style.color = TEAM_COLORS[me.team];
          vm = new ViewModel(me.team);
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
          if (!alive && wasAlive) deathT = 0;
          if (alive && !wasAlive) killedBy = '';
        }
        // Server reconciliation: adopt authoritative state, then replay unacknowledged inputs.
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
        if (ws && vm) vm.setWeapon(modelFor(currentHeld(ws).id));
        if (!yawInitialised) {
          input.yaw = me.yaw;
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
      break;
    }
    case 'kill': {
      const k = names.get(msg.killer);
      const v = names.get(msg.victim);
      hud.kill(k, v, msg.weapon, msg.head, msg.wall, msg.killer === selfId || msg.victim === selfId);
      if (msg.victim === selfId)
        killedBy = `${k?.name ?? '?'} · ${WEAPONS[msg.weapon].nameAr}${msg.head ? ' · رأس' : ''}`;
      break;
    }
    case 'error':
      statusEl.textContent =
        (
          {
            room_not_found: 'الغرفة غير موجودة — سيتم إنشاء غرفة جديدة…',
            room_full: 'الغرفة ممتلئة (12 لاعب)',
            bad_password: 'كلمة السر غير صحيحة',
            kicked: 'تم طردك من الغرفة',
            team_full: 'الفريق ممتلئ',
          } as Record<string, string>
        )[msg.message] ?? msg.message;
      if (msg.message === 'room_not_found') {
        setTimeout(() => net.send({ t: 'join', name: playerName(), color: playerColor(), room: '' }), 1200);
      }
      break;
    case 'pong':
      break;
  }
});
net.onClose = () => {
  statusEl.textContent = 'انقطع الاتصال بالسيرفر — حدّث الصفحة';
  overlay.classList.remove('hidden');
  document.exitPointerLock();
};

// ---------- Combat effects ----------
const isMetalMap = () => map?.id === 'station';
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();

/** True when the straight line a->b is blocked by level geometry. */
function blocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
  if (!world) return false;
  const d = v3.copy(b).sub(a);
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
    out.push({ id: rp.num, x: p.x, y: p.y, z: p.z, crouch: rp.crouch });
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
  const src = v1.set(...o);
  const muffled = blocked(camera.position, src);
  if (def.kind === 'melee') {
    sound.knifeSwing(src);
    return;
  }
  rp?.model.fireKick();
  const muzzle = rp ? rp.model.muzzle.getWorldPosition(new THREE.Vector3()) : src.clone();
  effects.muzzleFlash(
    muzzle,
    v2
      .set(...(ends[0] ?? o))
      .sub(muzzle)
      .normalize(),
  );
  sound.gunshot(def.kind, muzzle, muffled, weapon === 'sahm');
  for (const e of ends) effects.tracer(muzzle, v2.set(...e), def.pellets > 1 ? 0.3 : 0.5);
  for (const im of impacts) {
    v2.set(...im.point);
    v3.set(...im.normal);
    effects.decal(v2, v3);
    effects.impact(v2, v3, isMetalMap());
  }
}

function playerName(): string {
  const stored = localStorage.getItem('yazwar.name');
  if (stored) return stored;
  const name = `Lion${Math.floor(100 + Math.random() * 900)}`;
  localStorage.setItem('yazwar.name', name);
  return name;
}
function playerColor(): number {
  const palette = [0xe8a33d, 0x3da5e8, 0xe84f3d, 0x5ad16b, 0xb55ae8, 0xe8e23d, 0x3de8c8, 0xe83d9b];
  return palette[Math.floor(Math.random() * palette.length)];
}

net
  .connect()
  .then(() => {
    const params = new URLSearchParams(location.search);
    const room = (params.get('room') ?? '').toUpperCase();
    net.send({
      t: 'join',
      name: playerName(),
      color: playerColor(),
      room,
      map: params.get('map') ?? undefined,
      password: params.get('pw') ?? undefined,
      token: room ? (sessionStorage.getItem(`yazwar.token.${room}`) ?? undefined) : undefined,
    });
  })
  .catch(() => {
    statusEl.textContent = 'تعذر الاتصال بالسيرفر. هل شغّلت npm run dev ؟';
  });

const SLOT_NUM = { primary: SlotKey.Primary, secondary: SlotKey.Secondary, melee: SlotKey.Melee } as const;

// ---------- Main loop ----------
let last = performance.now();
let inputAcc = 0;

function frame(now: number): void {
  const rawDt = (now - last) / 1000;
  const dt = Math.min(rawDt, 0.1);
  last = now;

  if (selfId) {
    // Inputs follow real time (up to 0.25 s per frame) so slow devices still move at full speed.
    inputAcc += Math.min(rawDt, 0.25);
    let first = true;
    while (inputAcc >= INPUT_DT) {
      inputAcc -= INPUT_DT;
      let slot = 0;
      if (first && ws) {
        const w = ws;
        slot = input.takeSlot(SLOT_NUM[w.cur], SLOT_NUM[w.last], (s) =>
          s === SlotKey.Primary ? !!w.primary : s === SlotKey.Secondary ? !!w.secondary : true,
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
  for (const rp of remotes.all()) {
    if (!rp.alive || rp.speed < 3.2) continue;
    rp.stepAcc += rp.speed * dt;
    if (rp.stepAcc > 2.1) {
      rp.stepAcc = 0;
      const p = rp.group.position;
      if (p.distanceToSquared(camera.position) < 40 * 40)
        sound.footstep(p.clone(), isMetalMap(), blocked(camera.position, v1.set(p.x, p.y + 1, p.z)));
    }
  }

  // camera
  crouchT += ((self.crouch ? 1 : 0) - crouchT) * Math.min(1, dt * 12);
  let eye = EYE_HEIGHT - crouchT * (PLAYER_HEIGHT - PLAYER_CROUCH_HEIGHT) * (EYE_HEIGHT / PLAYER_HEIGHT);
  let roll = 0;
  if (!alive) {
    deathT = Math.min(1, deathT + dt * 1.5);
    eye = eye + (0.35 - eye) * deathT;
    roll = deathT * 0.5;
  }
  camera.position.set(self.x, self.y + eye, self.z);
  camera.rotation.set(input.pitch, input.yaw, roll);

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
    input.sensScale = scoped ? fov / baseFov : 1;
    hud.setScope(scoped);
    const mode =
      def.kind === 'melee'
        ? ''
        : def.burst
          ? ws.burstMode
            ? 'رشقة ×3'
            : 'تلقائي'
          : def.auto
            ? 'تلقائي'
            : 'طلقة';
    hud.setAmmo(h.id, h.mag, h.reserve, ws.reloadUntil > 0 ? 'تذخير…' : mode);
    const spread = currentSpread(ws, moveCtx());
    const gap =
      3 + (Math.tan(spread) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) * (window.innerHeight / 2);
    hud.setCrosshair(gap, alive && !scoped);
    if (vm) {
      vm.visible = alive && !scoped;
      vm.reload = ws.reloadUntil > 0 ? 1 - (ws.reloadUntil - ws.t) / def.reloadTime : -1;
      vm.update(dt, mdx, mdy, alive ? speed : 0, self.onGround);
    }
  }
  hud.setVitals(hp, armor);
  hud.setDeath(!alive, killedBy, respawnIn);
  hud.update(dt);

  remotes.update(dt);
  effects.update(dt);
  sound.setListener(camera);
  updateLocation();
  renderer.autoClear = true;
  post.render();
  if (vm && vm.visible) {
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(vm.scene, vm.camera);
  }
  pingEl.textContent = String(net.ping);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

let lastLocation = '';
function updateLocation(): void {
  if (!map) return;
  let name = '';
  for (const c of map.callouts) {
    if (
      self.x >= c.min[0] &&
      self.x <= c.max[0] &&
      self.z >= c.min[2] &&
      self.z <= c.max[2] &&
      self.y >= c.min[1] &&
      self.y <= c.max[1]
    ) {
      name = `${c.ar} · ${c.en}`;
      // later callouts in the list are more specific when zones overlap
    }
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
    ...stats,
  }),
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
};
window.__yazwarTestHold = (code, down) => input.testHold(code, down);
