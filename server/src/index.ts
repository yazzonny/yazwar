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

const http = createServer(serveStatic);

// ---------------- WebSocket ----------------
const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 16 * 1024 });

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

wss.on('connection', (ws) => {
  let room: Room | null = null;
  let player: Player | null = null;

  ws.on('message', (data) => {
    let raw: unknown;
    try {
      raw = JSON.parse(data.toString());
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
  });

  ws.on('close', () => {
    if (room && player) {
      console.log(`[room ${room.code}] ${player.name} disconnected`);
      room.disconnect(player);
    }
  });
});

http.listen(PORT, () => {
  console.log(`YAZWAR server listening on http://localhost:${PORT}  (ws path /ws)`);
});
