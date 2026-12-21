// Phase-2 PvP test: two players on opposite teams; A kills B, B sees the death screen and respawns.
// Needs the server started with YAZWAR_DEBUG=1. Usage: node scripts/pvp-test.mjs [baseUrl] [shotPrefix]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:5173';
const shotPrefix = process.argv[3];
const mapId = process.env.MAP ?? 'greenhouse';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('GL Driver') && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return page;
};
const fail = async (msg) => {
  console.error('FAIL:', msg);
  await browser.close();
  process.exit(1);
};
const hold = (p, k, d) => p.evaluate(([k, d]) => window.__yazwarTestHold(k, d), [k, d]);

const a = await open();
await a.goto(`${base}/?q=low&map=${mapId}`);
await a.waitForFunction(() => window.__yazwar?.team, null, { timeout: 20000 });
const room = await a.evaluate(() => window.__yazwar.room);
const b = await open();
await b.goto(`${base}/?q=low&go&room=${room}`);
await b.waitForFunction(() => window.__yazwar?.team, null, { timeout: 20000 });
const [ta, tb] = [await a.evaluate(() => window.__yazwar.team), await b.evaluate(() => window.__yazwar.team)];
console.log('A', ta, 'B', tb, 'room', room);
if (ta === tb) await fail('players should be on opposite teams');
await a
  .waitForFunction(() => window.__yazwar.dummies().length === 1, null, { timeout: 8000 })
  .catch(() => fail('dummies not removed'));
for (const p of [a, b]) await p.evaluate(() => document.getElementById('overlay').classList.add('hidden'));
await hold(a, 'KeyZ', true);
await hold(b, 'KeyZ', true);

// A stands on a free spot of B's spawn area
const spot = await a.evaluate((t) => window.__yazwar.spawns()[t][4], tb);
await a.evaluate((s) => window.__yazwar.tp(s.pos[0], s.pos[1], s.pos[2], s.yaw), spot);
await a.waitForTimeout(800);
const bId = await b.evaluate(() => window.__yazwar.id);
const aim = setInterval(() => void a.evaluate((id) => window.__yazwar.aimAt(id), bId).catch(() => {}), 30);
await hold(a, 'Mouse0', true);
await b
  .waitForFunction(() => !window.__yazwar.combat().alive, null, { timeout: 15000 })
  .catch(() => fail('B did not die'));
await hold(a, 'Mouse0', false);
clearInterval(aim);
const deathShown = await b.evaluate(() => document.getElementById('death').classList.contains('on'));
const feedA = await a.evaluate(() => document.getElementById('killfeed').textContent);
const feedB = await b.evaluate(() => document.getElementById('killfeed').textContent);
console.log('B dead · death screen:', deathShown, '· feed A:', feedA, '· feed B:', feedB);
if (shotPrefix) await b.screenshot({ path: `${shotPrefix}-dead.png` });
if (!deathShown || !feedA || !feedB) await fail('death screen / kill feed missing');
const statsA = await a.evaluate(() => window.__yazwar.combat());
if (statsA.kills !== 1) await fail('A should have 1 kill');
await b
  .waitForFunction(() => window.__yazwar.combat().alive && window.__yazwar.combat().hp === 100, null, {
    timeout: 6000,
  })
  .catch(() => fail('B did not respawn'));
console.log('B respawned with 100 hp');
if (errors.length) await fail('console errors: ' + errors.join(' | '));
console.log('PASS');
await browser.close();
