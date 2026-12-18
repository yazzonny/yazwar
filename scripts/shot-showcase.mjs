// Screenshot the character/weapon showcase. Usage: node scripts/shot-showcase.mjs <baseUrl> <outPrefix>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:5173';
const out = process.argv[3] ?? 'showcase';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: Number(process.env.SCALE ?? 1),
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`${base}/?showcase`);
await page.waitForFunction(() => window.__showcaseReady, null, { timeout: 15000 });
const views = [
  ['front', 0, 0.15, 5.0],
  ['close', 0, 0.12, 3.0],
  ['side', 1.2, 0.2, 4.5],
];
for (const [name, y, p, d] of views) {
  await page.evaluate(([y, p, d]) => window.__showcaseSet(y, p, d, false), [y, p, d]);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}-${name}.png` });
}
await browser.close();
if (errors.length) {
  console.error(errors);
  process.exit(1);
}
console.log('ok');
