// Screenshots daisyUI's built docs site (packages/docs/build) for VisualCI.
// Every /components/<name>/ page: a 1280px screenshot of <main> in the light and dark themes,
// and the page printed to PDF the way a browser prints it (no backgrounds), for print styles.
// Only the local build, img.daisyui.com images and nothing else load (no ads, no web fonts).
// The ad column is hidden, animations are off, Math.random and the clock are fixed, and the
// animated .loading spinners are masked, so two runs of the same commit give the same images.
// usage: node visualci/shoot.mjs <docs build dir> <out dir> [names,comma,separated]
// env: MODES (default light,dark,print), WIDTH (default 1280),
//      PRINT: the components printed to PDF (default: those whose CSS has print rules)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const handler = require('serve-handler');
const { chromium } = require('playwright');

const [buildDir, outDir, only] = process.argv.slice(2);
const names = only ? only.split(',') : fs.readdirSync(path.join(buildDir, 'components'))
  .filter(n => fs.existsSync(path.join(buildDir, 'components', n, 'index.html'))).sort();
const server = http.createServer((req, res) => handler(req, res, { public: buildDir, cleanUrls: true }));
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const modes = (process.env.MODES || 'light,dark,print').split(',');
const width = Number(process.env.WIDTH || 1280);
const printed = (process.env.PRINT || 'avatar,checkbox,divider,radial-progress,radio,timeline,toggle').split(',');
let n = 0, failed = 0;
for (const mode of modes) {
  const theme = mode === 'dark' ? 'dark' : 'light';
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: theme });
  await ctx.addInitScript(m => { try { localStorage.setItem('theme', m); } catch {} document.documentElement.setAttribute('data-theme', m); Math.random = (() => { let s = 42; return () => (s = (s * 16807) % 2147483647) / 2147483647; })(); }, theme);
  await ctx.route('**/*', r => { const u = r.request().url(); return (u.startsWith(origin) || /^https:\/\/(img\.daisyui\.com)\//.test(u)) ? r.continue() : r.abort(); });
  await ctx.clock.install({ time: new Date('2030-01-15T15:00:00Z') });
  const page = await ctx.newPage();
  for (const name of names) {
    if (mode === 'print' && !printed.includes(name)) continue;
    try {
      await page.goto(`${origin}/components/${name}/`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.querySelectorAll('.carbonads-responsive').forEach(e => { const s = e.closest('.sticky'); if (s) s.style.visibility = 'hidden'; }));
      await page.evaluate(async () => { for (const img of document.images) { img.loading = 'eager'; if (!img.complete) await new Promise(r => { img.onload = img.onerror = r; }); } });
      await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important} #carbonads,.carbon-container,[class*="carbon"]{visibility:hidden!important}' });
      await page.evaluate(async () => { await document.fonts.ready; });
      await page.waitForTimeout(300);
      const file = mode === 'print' ? path.join(outDir, 'print', `${name}.pdf`) : path.join(outDir, 'components', name, `${width}-${mode}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (mode === 'print') { await page.emulateMedia({ media: 'print' }); await page.pdf({ path: file, format: 'A4', margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } }); n++; continue; }
      const main = page.locator('main').first();
      if (await main.count()) await main.screenshot({ path: file, mask: [page.locator('.loading')], maskColor: '#888' }); else await page.screenshot({ path: file, fullPage: true });
      n++;
    } catch (e) { failed++; console.error(name, mode, e.message.split('\n')[0]); }
  }
  await ctx.close();
}
await browser.close(); server.close();
console.log(`${n} screenshots, ${failed} failed`);
if (failed) process.exitCode = 1;
