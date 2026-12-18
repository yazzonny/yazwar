// Screenshot each map from above and from player height. Usage: node scripts/shot-maps.mjs <baseUrl> <outPrefix>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:5173';
const out = process.argv[3] ?? 'map';
const only = process.argv[4];
const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({
  viewport: { width: 1344, height: 756 },
  deviceScaleFactor: Number(process.env.SCALE ?? 1),
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on(
  'console',
  (m) =>
    (m.type() === 'error' || m.type() === 'warning') &&
    !m.text().includes('GL Driver Message') &&
    errors.push(m.text()),
);
await page.goto(`${base}/?mapview=greenhouse&q=${process.env.Q ?? 'high'}`);
await page.waitForFunction(() => window.__mapview, null, { timeout: 30000 });
const views = JSON.parse(process.env.VIEWS ?? '[["iso",0.55,0.75,105]]');
for (const id of only ? [only] : ['greenhouse', 'station', 'subway']) {
  await page.evaluate((id) => window.__mapview.load(id), id);
  const fps = JSON.parse(process.env.FP ?? '{}')[id] ?? [];
  for (const [name, x, y, z, yaw, pitch] of fps) {
    await page.evaluate((a) => window.__mapview.fp(...a), [x, y, z, yaw, pitch]);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}-${id}-${name}.png` });
  }
  for (const [name, y, p, d, tx = 0, ty = 0, tz = 0] of views) {
    await page.evaluate((a) => window.__mapview.cam(...a), [y, p, d, tx, ty, tz]);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}-${id}-${name}.png` });
  }
  console.log(id, await page.evaluate(() => window.__mapview.info()));
}
await browser.close();
if (errors.length) {
  console.error(errors.slice(0, 10));
  process.exit(1);
}
console.log('ok');
