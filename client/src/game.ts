import * as THREE from 'three';
import {
  EYE_HEIGHT,
  INPUT_DT,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
  Btn,
  buildCollisionWorld,
  createMoveState,
  getMap,
  stepMovement,
  type CollisionWorld,
  type GameMap,
  type InputCmd,
} from '@yazwar/shared';
import { buildMapView, type Quality } from './map/render';
import { Input } from './input';
import { Net } from './net';
import { RemotePlayers, TEAM_COLORS } from './players';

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
const quality = (new URLSearchParams(location.search).get('q') as Quality) || 'medium';
let map: GameMap | null = null;
let world: CollisionWorld | undefined;
let yawInitialised = false;
const locationEl = document.getElementById('location') as HTMLDivElement;
const mapNameEl = document.getElementById('map-name') as HTMLSpanElement;

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  // 90° horizontal FOV -> vertical FOV for Three.js
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(90) / 2) / (w / h)));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- Game state ----------
const input = new Input(canvas);
const net = new Net();
const remotes = new RemotePlayers(scene);
const self = createMoveState();
let selfId = '';
let roomCode = '';
let seq = 0;
let pending: InputCmd[] = [];
let unsent: InputCmd[] = [];
let crouchT = 0;

overlay.addEventListener('click', () => input.requestLock());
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
      history.replaceState(null, '', `?room=${roomCode}`);
      statusEl.textContent = `متصل · الغرفة ${roomCode}`;
      break;
    }
    case 'snap': {
      remotes.ingest(msg.players, msg.time, selfId);
      countEl.textContent = String(msg.players.length);
      const me = msg.players.find((p) => p.id === selfId);
      if (me) {
        if (teamEl.dataset.team !== me.team) {
          teamEl.dataset.team = me.team;
          teamEl.textContent = me.team === 'saqr' ? 'الصقور · Saqr' : 'العقارب · Aqrab';
          teamEl.style.color = TEAM_COLORS[me.team];
        }
        // Server reconciliation: adopt authoritative state, then replay unacknowledged inputs.
        self.x = me.x;
        self.y = me.y;
        self.z = me.z;
        self.vx = me.vx;
        self.vy = me.vy;
        self.vz = me.vz;
        self.onGround = me.onGround;
        pending = pending.filter((c) => c.seq > me.ack);
        for (const c of pending) stepMovement(self, c, INPUT_DT, world);
        if (!yawInitialised) {
          input.yaw = me.yaw;
          yawInitialised = true;
        }
      }
      break;
    }
    case 'error':
      statusEl.textContent =
        msg.message === 'room_not_found' ? 'الغرفة غير موجودة — سيتم إنشاء غرفة جديدة…' : msg.message;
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
    const room = params.get('room') ?? '';
    net.send({
      t: 'join',
      name: playerName(),
      color: playerColor(),
      room,
      map: params.get('map') ?? undefined,
    });
  })
  .catch(() => {
    statusEl.textContent = 'تعذر الاتصال بالسيرفر. هل شغّلت npm run dev ؟';
  });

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
    while (inputAcc >= INPUT_DT) {
      inputAcc -= INPUT_DT;
      const cmd: InputCmd = { seq: ++seq, buttons: input.buttons(), yaw: input.yaw, pitch: input.pitch };
      stepMovement(self, cmd, INPUT_DT, world); // client-side prediction
      pending.push(cmd);
      unsent.push(cmd);
    }
    if (unsent.length > 0) {
      net.send({ t: 'input', cmds: unsent });
      unsent = [];
    }
    if (pending.length > 240) pending = pending.slice(-240);
  }

  const crouching = (input.buttons() & Btn.Crouch) !== 0;
  crouchT += ((crouching ? 1 : 0) - crouchT) * Math.min(1, dt * 12);
  const eye = EYE_HEIGHT - crouchT * (PLAYER_HEIGHT - PLAYER_CROUCH_HEIGHT);
  camera.position.set(self.x, self.y + eye, self.z);
  camera.rotation.set(input.pitch, input.yaw, 0);

  remotes.update(dt);
  updateLocation();
  renderer.render(scene, camera);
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

// Debug hook used by automated tests.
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
  get map() {
    return map?.id ?? '';
  },
  get location() {
    return lastLocation;
  },
};
window.__yazwarTestHold = (code, down) => input.testHold(code, down);
