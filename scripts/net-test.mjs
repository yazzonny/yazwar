// Network smoothness check against a running server (npm run dev, or PORT/URL of a deployment):
// joins a practice room over WebSocket (no browser, so the CPU is free) and measures snapshot timing.
// Fails if snapshots are not ~30/s and evenly spaced, or if compression is off.
// Usage: node scripts/net-test.mjs [ws://localhost:2567/ws]
import WebSocket from 'ws';

const url = process.argv[2] ?? 'ws://localhost:2567/ws';
const ws = new WebSocket(url, { perMessageDeflate: true });
let ext = '';
let times = [];
const fail = (m) => {
  console.log('FAIL:', m);
  process.exit(1);
};
ws.on('upgrade', (res) => (ext = res.headers['sec-websocket-extensions'] ?? ''));
ws.on('error', (e) => fail(`cannot connect to ${url}: ${e.message}`));
ws.on('open', () =>
  ws.send(
    JSON.stringify({ t: 'join', name: 'NetProbe', color: 1, room: '', map: 'greenhouse', practice: true }),
  ),
);
ws.on('message', (d) => {
  if (d.toString().startsWith('{"t":"snap"')) times.push(performance.now());
});
setTimeout(() => {
  const read0 = ws._socket.bytesRead;
  times = [];
  setTimeout(() => {
    const secs = 8;
    const wire = (ws._socket.bytesRead - read0) / secs / 1024;
    const gaps = times
      .slice(1)
      .map((t, i) => t - times[i])
      .sort((a, b) => a - b);
    const rate = times.length / secs;
    const p95 = gaps[Math.floor(gaps.length * 0.95)];
    console.log(
      `snapshots ${rate.toFixed(1)}/s · gap median ${gaps[gaps.length >> 1].toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · ${wire.toFixed(1)} KB/s · ${ext || 'no compression'}`,
    );
    if (rate < 28) fail(`only ${rate.toFixed(1)} snapshots per second (want 30)`);
    if (p95 > 60) fail(`uneven snapshots: 95% within ${p95.toFixed(0)} ms (want < 60)`);
    if (!ext.includes('permessage-deflate')) fail('compression is off');
    console.log('PASS');
    process.exit(0);
  }, 8000);
}, 3000);
