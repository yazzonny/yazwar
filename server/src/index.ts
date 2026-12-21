import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DEFAULT_MAP,
  DEFAULT_PORT,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SERVER_TICK_HZ,
  parseClientMsg,
  type ServerMsg,
} from '@yazwar/shared';
import { Room, type Player, type RoomOptions } from './room.js';

const PORT = Number(process.env.PORT) || DEFAULT_PORT;
const here = dirname(fileURLToPath(import.meta.url));
// Works both from src/ (dev, tsx) and dist/ (production bundle).
const CLIENT_DIST = resolve(process.env.CLIENT_DIST ?? join(here, '..', '..', 'client', 'dist'));

const rooms = new Map<string, Room>();
/** Abuse limits (a small server should never get near these in normal play). */
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 200;
const MAX_SOCKETS = Number(process.env.MAX_SOCKETS) || 1000;
const MAX_SOCKETS_PER_IP = Number(process.env.MAX_SOCKETS_PER_IP) || 16;
/** Messages per second a client may send (inputs ~60/s + pings + chat). */
const MAX_MSGS_PER_SEC = 240;
const socketsPerIp = new Map<string, number>();
/** Enables test-only messages (teleport). Never set this in production. */
const DEBUG = process.env.YAZWAR_DEBUG === '1';

function makeRoomCode(): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
}

function createRoom(opts: RoomOptions, code = makeRoomCode()): Room {
  const room = new Room(code, opts, (r) => {
    r.stop();
    rooms.delete(r.code);
    console.log(`[room ${r.code}] closed (empty)`);
  });
  rooms.set(code, room);
  room.start();
  console.log(`[room ${code}] created on map ${room.map.id}`);
  return room;
}

// ---------------- HTTP (serves the built client in production) ----------------
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  if (!existsSync(CLIENT_DIST)) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('YAZWAR server is running. In development open the Vite client at http://localhost:5173');
    return;
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(CLIENT_DIST, path);
  if (!file.startsWith(CLIENT_DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    path = '/index.html';
    file = join(CLIENT_DIST, path);
  }
  const ext = extname(file);
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  createReadStream(file).pipe(res);
}

const http = createServer((req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    serveStatic(req, res);
  } catch (e) {
    // e.g. a malformed URL (%E0%A4%A): answer 400 instead of crashing the whole server
    if (!res.headersSent) res.writeHead(400, { 'content-type': 'text/plain' });
    res.end('bad request');
    if (!(e instanceof URIError)) console.error('[http] error:', e);
  }
});

// ---------------- WebSocket ----------------
const wss = new WebSocketServer({
  server: http,
  path: '/ws',
  maxPayload: 16 * 1024,
  // Snapshots repeat the same keys and names 30 times a second: deflate with a shared window cuts them
  // to a fraction (less data = less delay on slow connections). Small window keeps memory per player low.
  perMessageDeflate: {
    threshold: 256,
    zlibDeflateOptions: { level: 3, memLevel: 7 },
    serverMaxWindowBits: 13,
    clientNoContextTakeover: true,
    concurrencyLimit: 16,
  },
});

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

const alive = new WeakMap<WebSocket, boolean>();

wss.on('connection', (ws, req) => {
  let room: Room | null = null;
  let player: Player | null = null;
  // proxies (Render, Fly) put the real client address in x-forwarded-for
  const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '?')
    .split(',')[0]
    .trim();
  const n = (socketsPerIp.get(ip) ?? 0) + 1;
  if (wss.clients.size > MAX_SOCKETS || n > MAX_SOCKETS_PER_IP) {
    send(ws, { t: 'error', message: 'server_busy' });
    ws.close(1013, 'busy');
    return;
  }
  socketsPerIp.set(ip, n);
  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));
  let msgCount = 0;
  let msgWindow = Date.now();

  ws.on('message', (data) => {
    try {
      // flood guard
      const now = Date.now();
      if (now - msgWindow >= 1000) {
        msgWindow = now;
        msgCount = 0;
      }
      if (++msgCount > MAX_MSGS_PER_SEC) {
        ws.close(1008, 'flood');
        return;
      }
      handleMessage(data);
    } catch (e) {
      console.error(`[ws] error handling a message${room ? ` in room ${room.code}` : ''}:`, e);
    }
  });

  function handleMessage(data: unknown): void {
    let raw: unknown;
    try {
      raw = JSON.parse(String(data));
    } catch {
      return;
    }
    const msg = parseClientMsg(raw);
    if (!msg) return;

    switch (msg.t) {
      case 'join': {
        if (player) return;
        const code = msg.room.toUpperCase().trim();
        if (code === '') {
          if (rooms.size >= MAX_ROOMS) {
            send(ws, { t: 'error', message: 'server_busy' });
            return;
          }
          room = createRoom({ map: msg.map ?? DEFAULT_MAP, password: msg.password, practice: msg.practice });
        } else {
          room = rooms.get(code) ?? null;
          if (!room) {
            send(ws, { t: 'error', message: 'room_not_found' });
            return;
          }
        }
        if (room.isBanned(msg.token)) {
          send(ws, { t: 'error', message: 'kicked' });
          return;
        }
        const back = msg.token ? room.reconnect(ws, msg.token) : null;
        if (back) player = back;
        else {
          const res = room.join(ws, msg.name, msg.color, msg.password ?? '');
          if (!res.ok) {
            send(ws, { t: 'error', message: res.error });
            if (room.humans === 0) room.removeIfEmpty();
            room = null;
            return;
          }
          player = res.player;
        }
        send(ws, {
          t: 'welcome',
          id: player.id,
          room: room.code,
          map: room.map.id,
          tickHz: SERVER_TICK_HZ,
          token: player.token,
        });
        room.markLobbyDirty();
        console.log(
          `[room ${room.code}] ${player.name} (${player.id}) ${back ? 'rejoined' : 'joined'} — ${room.humans} human(s)`,
        );
        break;
      }
      case 'input':
        if (room && player) room.queueInputs(player, msg.cmds, msg.vt);
        break;
      case 'tp':
        if (DEBUG && room && player) room.teleport(player, msg.x, msg.y, msg.z, msg.yaw);
        break;
      case 'ping':
        send(ws, { t: 'pong', time: msg.time });
        if (room && player) room.handle(player, msg);
        break;
      default:
        if (room && player) room.handle(player, msg);
        break;
    }
  }

  ws.on('close', () => {
    const left = (socketsPerIp.get(ip) ?? 1) - 1;
    if (left <= 0) socketsPerIp.delete(ip);
    else socketsPerIp.set(ip, left);
    try {
      if (room && player && player.socket === ws) {
        console.log(`[room ${room.code}] ${player.name} disconnected`);
        room.disconnect(player);
      }
    } catch (e) {
      console.error('[ws] error on close:', e);
    }
  });
  ws.on('error', (e) => console.warn('[ws] socket error:', e.message));
});

// Heartbeat: drop connections that stopped answering (dead Wi-Fi, closed laptop…) so their slot frees up.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (alive.get(ws) === false) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    try {
      ws.ping();
    } catch {
      /* socket already closing */
    }
  }
}, 15000);
wss.on('close', () => clearInterval(heartbeat));

// Never let one unexpected error take every room down.
process.on('uncaughtException', (e) => console.error('[server] uncaught exception:', e));
process.on('unhandledRejection', (e) => console.error('[server] unhandled rejection:', e));

// Graceful shutdown (Render/Fly send SIGTERM when deploying a new version).
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    console.log(`[server] ${sig}: closing ${rooms.size} room(s)`);
    for (const r of rooms.values()) r.stop();
    for (const ws of wss.clients) ws.close(1012, 'restarting');
    http.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

http.listen(PORT, () => {
  console.log(`YAZWAR server listening on http://localhost:${PORT}  (ws path /ws)`);
});
