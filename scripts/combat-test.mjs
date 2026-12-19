// Phase-2 combat test: a lone player gets training dummies, shoots one dead, reloads, switches weapons.
// Needs the server started with YAZWAR_DEBUG=1 (teleport). Usage: node scripts/combat-test.mjs [baseUrl] [shotPrefix]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:5173';
const shotPrefix = process.argv[3];
const mapId = process.env.MAP ?? 'greenhouse';
const W = Number(process.env.W ?? 640);
const H = Number(process.env.H ?? 360);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('console', (m) => m.type() === 'error' && !m.text().includes('GL Driver') && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
const fail = async (msg) => {
  console.error('FAIL:', msg);
  if (shotPrefix) await page.screenshot({ path: `${shotPrefix}-fail.png` });
  await browser.close();
  process.exit(1);
};

await page.goto(`${base}/?q=${process.env.Q ?? 'low'}&map=${mapId}`);
await page.waitForFunction(() => window.__yazwar?.room && window.__yazwar.team, null, { timeout: 20000 });
await page
  .waitForFunction(() => window.__yazwar.dummies().length === 4, null, { timeout: 5000 })
  .catch(() => fail('no dummies'));
const team = await page.evaluate(() => window.__yazwar.team);
console.log('joined', await page.evaluate(() => window.__yazwar.room), 'team', team, '· dummies: 4');
await page.evaluate(() => {
  window.__yazwarTestHold('KeyZ', true);
  document.getElementById('overlay').classList.add('hidden');
}); // marks input as locked

// stand on a free enemy spawn spot (dummies use spots 0-3)
const spot = await page.evaluate((t) => {
  const sp = window.__yazwar.spawns()[t === 'saqr' ? 'aqrab' : 'saqr'][5];
  return sp;
}, team);
await page.evaluate((s) => window.__yazwar.tp(s.pos[0], s.pos[1], s.pos[2], s.yaw), spot);
await page.waitForTimeout(600);
const start = await page.evaluate(() => window.__yazwar.combat());
console.log('start', JSON.stringify(start));

// pick the nearest dummy, keep aiming at it and fire
const target = await page.evaluate(() => {
  const me = window.__yazwar.self();
  return window.__yazwar
    .dummies()
    .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0].id;
});
const aim = setInterval(
  () => void page.evaluate((id) => window.__yazwar.aimAt(id), target).catch(() => {}),
  30,
);
await page.evaluate(() => window.__yazwarTestHold('Mouse0', true));
await page.waitForTimeout(500);
if (shotPrefix) await page.screenshot({ path: `${shotPrefix}-firing.png` });
await page
  .waitForFunction(() => window.__yazwar.combat().kills >= 1, null, { timeout: 15000 })
  .catch(() => fail('no kill: ' + JSON.stringify({})));
await page.evaluate(() => window.__yazwarTestHold('Mouse0', false));
clearInterval(aim);
const afterKill = await page.evaluate(() => window.__yazwar.combat());
console.log('after kill', JSON.stringify(afterKill));
if (afterKill.hits < 1 || afterKill.shots < 3) await fail('expected shots and hits');
if (afterKill.mag >= start.mag) await fail('ammo did not go down');
await page.waitForTimeout(400);
if (shotPrefix) await page.screenshot({ path: `${shotPrefix}-kill.png` });

// reload
await page.evaluate(() => window.__yazwarTestHold('KeyR', true));
await page.waitForTimeout(100);
await page.evaluate(() => window.__yazwarTestHold('KeyR', false));
await page.waitForTimeout(3200);
const reloaded = await page.evaluate(() => window.__yazwar.combat());
console.log('after reload', reloaded.mag, '/', reloaded.reserve);
if (reloaded.mag <= afterKill.mag) await fail('reload did not refill');

// switch to pistol, then knife
await page.evaluate(() => window.__yazwarTestHold('Digit2', true));
await page.waitForTimeout(300);
await page.evaluate(() => window.__yazwarTestHold('Digit2', false));
const w2 = await page.evaluate(() => window.__yazwar.combat().weapon);
await page.evaluate(() => window.__yazwarTestHold('Digit3', true));
await page.waitForTimeout(300);
await page.evaluate(() => window.__yazwarTestHold('Digit3', false));
await page.waitForTimeout(500);
const w3 = await page.evaluate(() => window.__yazwar.combat().weapon);
console.log('switched to', w2, 'then', w3);
if (w2 !== 'sparrow' || w3 !== 'khanjar') await fail('weapon switch failed');
if (shotPrefix) await page.screenshot({ path: `${shotPrefix}-knife.png` });

// dead dummy respawns after 3 s
await page
  .waitForFunction(() => window.__yazwar.dummies().length === 4, null, { timeout: 6000 })
  .catch(() => fail('dummy did not respawn'));
console.log('dummy respawned');

if (errors.length) await fail('console errors: ' + errors.join(' | '));
console.log('PASS');
await browser.close();
