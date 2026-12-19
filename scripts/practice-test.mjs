// Practice mode test: room fills with bots, the match starts, buying works, the round HUD shows.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:5173';
const shot = process.argv[3];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({
  viewport: { width: Number(process.env.W ?? 640), height: Number(process.env.H ?? 360) },
});
const errors = [];
page.on('console', (m) => m.type() === 'error' && !m.text().includes('GL Driver') && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
const fail = async (m) => {
  console.error('FAIL:', m);
  if (shot) await page.screenshot({ path: `${shot}-fail.png` });
  await browser.close();
  process.exit(1);
};
await page.goto(`${base}/?practice&map=${process.env.MAP ?? 'greenhouse'}&q=${process.env.Q ?? 'low'}`);
await page
  .waitForFunction(() => window.__yazwar?.lobby?.()?.players?.length >= 10, null, { timeout: 20000 })
  .catch(() => fail('room did not fill with bots'));
const lobby = await page.evaluate(() => window.__yazwar.lobby());
console.log('players:', lobby.players.length, 'bots:', lobby.players.filter((p) => p.bot).length);
await page
  .waitForFunction(() => window.__yazwar.game()?.phase === 'buy', null, { timeout: 10000 })
  .catch(() => fail('match did not start'));
const before = await page.evaluate(() => window.__yazwar.combat());
console.log('buy phase · money', before.money, '· weapon', before.weapon);
await page.evaluate(() => {
  document.getElementById('overlay').classList.add('hidden');
  window.__yazwarTestHold('KeyZ', true);
  window.__yazwar.buy('rumman');
  window.__yazwar.buy('barq');
  window.__yazwar.buy('vest'); // can't afford it any more: the server must refuse
});
await page
  .waitForFunction(() => window.__yazwar.combat().nades?.barq === 1, null, { timeout: 5000 })
  .catch(() => fail('grenades not bought'));
await page.waitForTimeout(300);
const after = await page.evaluate(() => window.__yazwar.combat());
console.log(
  'bought frag + flash · money',
  after.money,
  '· armor',
  after.armor,
  '· nades',
  JSON.stringify(after.nades),
);
if (after.money !== before.money - 500 || after.armor !== 0) await fail('wrong money/armor after buying');
// open the buy menu with B for a screenshot
await page.evaluate(() => window.__yazwarTestHold('KeyB', true));
await page.waitForTimeout(400);
if (shot) await page.screenshot({ path: `${shot}-buy.png` });
await page.evaluate(() => window.__yazwarTestHold('KeyB', false));
await page.keyboard.press('Escape');
const hudText = await page.evaluate(() => document.getElementById('roundbar').textContent);
if (!/\d:\d\d/.test(hudText)) await fail('round timer missing: ' + hudText);
await page
  .waitForFunction(() => window.__yazwar.game()?.phase === 'live', null, { timeout: 20000 })
  .catch(() => fail('round did not go live'));
console.log('round live');
// bots should move off their spawns within a few seconds
const p0 = await page.evaluate(() => window.__yazwar.remotePositions());
await page.waitForTimeout(4000);
const p1 = await page.evaluate(() => window.__yazwar.remotePositions());
const moved = Object.keys(p1).filter(
  (id) => p0[id] && Math.hypot(p1[id].x - p0[id].x, p1[id].z - p0[id].z) > 3,
).length;
console.log('bots that moved >3 m in 4 s:', moved);
if (moved < 5) await fail('bots are not moving');
if (shot) await page.screenshot({ path: `${shot}-live.png` });
if (errors.length) await fail('console errors: ' + errors.join(' | '));
console.log('PASS');
await browser.close();
