// Phase-1 smoke test: two browser tabs join the same room and see each other move.
// Usage: node scripts/smoke-two-tabs.mjs [baseUrl] [screenshotPath]
import { createRequire } from 'node:module';
// CommonJS require honours NODE_PATH, so a globally installed Playwright works too.
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:5173';
const shot = process.argv[3];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('GL Driver') && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return page;
};

const mapId = process.env.MAP ?? 'greenhouse';
const a = await open();
await a.goto(`${base}/?q=low${mapId ? `&map=${mapId}` : ''}`);
await a.waitForFunction(() => window.__yazwar?.room, null, { timeout: 15000 });
const room = await a.evaluate(() => window.__yazwar.room);
console.log('Tab A created room', room, 'on map', await a.evaluate(() => window.__yazwar.map));

const b = await open();
await b.goto(`${base}/?q=low&go&room=${room}`);
await b.waitForFunction(() => window.__yazwar?.room, null, { timeout: 15000 });
console.log('Tab B joined room', await b.evaluate(() => window.__yazwar.room));

await a.waitForFunction(() => window.__yazwar.remoteIds().length === 1, null, { timeout: 5000 });
await b.waitForFunction(() => window.__yazwar.remoteIds().length === 1, null, { timeout: 5000 });
console.log('A sees', await a.evaluate(() => window.__yazwar.remoteIds()));
console.log('B sees', await b.evaluate(() => window.__yazwar.remoteIds()));

// Move B forward by simulating input (pointer lock is unavailable headless, so drive the key state directly).
const bId = await b.evaluate(() => window.__yazwar.id);
const before = await a.evaluate((id) => window.__yazwar.remotePositions()[id], bId);
await b.evaluate(() => {
  document.dispatchEvent(new Event('pointerlockchange'));
});
await b.evaluate(() => window.__yazwarTestHold?.('KeyW', true));
await b.waitForTimeout(1500);
await b.evaluate(() => window.__yazwarTestHold?.('KeyW', false));
await b.waitForTimeout(1500);
const after = await a.evaluate((id) => window.__yazwar.remotePositions()[id], bId);
const bSelf = await b.evaluate(() => window.__yazwar.self());
const moved = Math.hypot(after.x - before.x, after.z - before.z);
console.log(
  `A saw B move ${moved.toFixed(2)} m (B predicted at z=${bSelf.z.toFixed(2)}, A sees z=${after.z.toFixed(2)})`,
);

if (shot) {
  await a.screenshot({ path: shot });
  console.log('screenshot', shot);
}
await browser.close();
if (errors.length) {
  console.error('Console errors:', errors);
  process.exit(1);
}
if (moved < 3) {
  console.error('FAIL: remote movement not seen');
  process.exit(1);
}
if (Math.abs(after.z - bSelf.z) > 0.2) {
  console.error('FAIL: prediction and server disagree');
  process.exit(1);
}
console.log('PASS');
