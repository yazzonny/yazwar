// Robustness test: throws garbage, floods and bad requests at the server, then checks it still works.
// Usage: node scripts/fuzz-test.mjs [baseUrl]   (server must be running)
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('ws');
const base = process.argv[2] ?? 'http://localhost:2567';
const wsUrl = base.replace(/^http/, 'ws') + '/ws';
const fail = (m) => {
  console.error('FAIL:', m);
  process.exit(1);
};
const open = () =>
  new Promise((res, rej) => {
    const ws = new WebSocket(wsUrl);
    ws.on('open', () => res(ws));
    ws.on('error', rej);
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const health = async () => (await fetch(base + '/health')).ok;

// 1) malformed HTTP paths
for (const p of ['/%E0%A4%A', '/..%2f..%2fetc/passwd', '/%', '/a'.repeat(3000)]) {
  try {
    await fetch(base + p);
  } catch {
    /* connection refused would show below */
  }
}
if (!(await health())) fail('server died on malformed HTTP paths');
console.log('malformed URLs: ok');

// 2) garbage messages from one socket
const ws = await open();
const garbage = [
  'not json',
  '{',
  'null',
  '[]',
  '123',
  JSON.stringify({ t: 'join' }),
  JSON.stringify({ t: 'join', name: 5, room: {}, color: 'x' }),
  JSON.stringify({ t: 'input', cmds: 'x' }),
  JSON.stringify({ t: 'input', cmds: [{ seq: 'a' }] }),
  // raw text so the server really receives infinity / huge numbers
  '{"t":"input","cmds":[{"seq":1,"buttons":1e308,"yaw":1e999,"pitch":-1e999,"slot":1}]}',
  JSON.stringify({ t: 'buy', item: '__proto__' }),
  JSON.stringify({ t: 'chat', text: 'x'.repeat(10000), all: true }),
  JSON.stringify({ t: 'kick', id: { a: 1 } }),
  JSON.stringify({ t: 'settings', map: 'nope', password: 1 }),
  JSON.stringify({ t: 'team', team: 'neither' }),
  JSON.stringify({ t: '__proto__' }),
  JSON.stringify({ t: 'tp', x: 1e9, y: 0, z: 0, yaw: 0 }),
];
for (const g of garbage) ws.send(g);
// join properly, then send weird in-room messages
ws.send(JSON.stringify({ t: 'join', name: '<script>alert(1)</script>', color: 1, room: '' }));
await sleep(300);
for (const g of garbage) ws.send(g);
ws.send(
  JSON.stringify({
    t: 'input',
    cmds: Array.from({ length: 30 }, (_, i) => ({
      seq: 1e15 + i,
      buttons: -1,
      yaw: 1e9,
      pitch: -1e9,
      slot: 99,
    })),
  }),
);
ws.send(JSON.stringify({ t: 'buy', item: 'raad' }));
await sleep(300);
if (!(await health())) fail('server died on garbage messages');
console.log('garbage messages: ok');

// 3) message flood: the server must cut the socket, not fall over
const flood = await open();
let closed = false;
flood.on('close', () => (closed = true));
for (let i = 0; i < 2000; i++) flood.send(JSON.stringify({ t: 'ping', time: i }));
await sleep(500);
if (!closed) fail('flooding socket was not closed');
if (!(await health())) fail('server died on flood');
console.log('flood: socket closed, server ok');

// 4) too many sockets from one address
const many = [];
let refused = 0;
for (let i = 0; i < 30; i++) {
  try {
    const s = await open();
    s.on('close', () => refused++);
    many.push(s);
  } catch {
    refused++;
  }
}
await sleep(300);
if (refused === 0) fail('per-address connection limit not enforced');
many.forEach((s) => s.close());
ws.close();
console.log(`connection limit: ${refused} extra connections refused`);
await sleep(500);
if (!(await health())) fail('server died');
console.log('PASS');
process.exit(0);
