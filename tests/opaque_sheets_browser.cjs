// wizard-simplefin#7 (rule since 28 Oct 2026): a floating panel that carries text is never see-through.
// Nothing behind a SimpleFIN sheet or its sticky close button may show through it, in any skin, hosted in
// Wizard (transparent canvas, translucent overlay, no --wz-panel) or opened on its own.
// Proof (modelled on wizard-messenger tests/opaque_overlays_browser.cjs): paint each panel twice, once over loud
// text and once over nothing, and require identical pixels.
// Run: node tests/opaque_sheets_browser.cjs   (env PLAYWRIGHT_MODULE to point at a playwright install)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const web = path.join(__dirname, '..', 'web');
// The app's own stylesheets, in index.html order.
const css = ['wizard-ui.css', 'wizard-layout.css', 'styles.css'].map(f => fs.readFileSync(path.join(web, f), 'utf8')).join('\n');
// What Wizard's app client sets inline on <html> when hosted (wizard-ux web/core/app-client.js TOKENS): note no --wz-panel.
const HOSTED = {
  nebula: {scheme: 'dark', tokens: {canvas: 'transparent', base: '#05030c', chrome: 'rgba(12,8,26,.82)', overlay: 'rgba(28,19,58,.72)',
    surface: 'color-mix(in srgb, #f3efff 6%, transparent)', 'surface-raised': 'color-mix(in srgb, #f3efff 10%, transparent)', text: '#f3efff',
    'text-secondary': '#b9b0d8', 'text-muted': '#7d74a3', border: 'rgba(205,190,255,.24)', accent: '#b99bff',
    'accent-soft': 'color-mix(in srgb, #b99bff 16%, transparent)', 'on-accent': '#05030c', 'reader-surface': 'transparent'}},
  light: {scheme: 'light', tokens: {canvas: 'transparent', base: '#f6f3fb', chrome: 'rgba(250,248,255,.82)', overlay: 'rgba(255,255,255,.72)',
    surface: 'color-mix(in srgb, #1b1530 6%, transparent)', 'surface-raised': 'color-mix(in srgb, #1b1530 10%, transparent)', text: '#1b1530',
    'text-secondary': '#4a4166', 'text-muted': '#6d6488', border: 'rgba(40,30,80,.18)', accent: '#6b46e0',
    'accent-soft': 'color-mix(in srgb, #6b46e0 14%, transparent)', 'on-accent': '#ffffff', 'reader-surface': 'transparent'}},
  // A host that also sends a transparent base: the panel must still be solid.
  'no-base': {scheme: 'dark', tokens: {canvas: 'transparent', base: 'transparent', overlay: 'rgba(28,19,58,.72)',
    surface: 'color-mix(in srgb, #f3efff 6%, transparent)', 'surface-raised': 'color-mix(in srgb, #f3efff 10%, transparent)', text: '#f3efff'}},
};
const inline = t => Object.entries(t).map(([k, v]) => `--wz-${k}:${v}`).join(';');
const loud = Array.from({length: 40}, (_, i) => `<p style="margin:0;font:700 28px sans-serif;color:${i % 2 ? '#fff' : '#ff0'}">BEHIND TEXT ${i} WWWWWWWWWW</p>`).join('');
const lines = Array.from({length: 30}, (_, i) => `<p class="sf-sheet-note" style="word-break:break-all">Sheet line ${i} ${'WWWMMM'.repeat(20)}</p>`).join('');
const html = (mode, skin) => {
  const h = HOSTED[skin];
  const root = mode === 'hosted' ? `data-wz-hosted="" data-skin="${skin}" data-presentation="window" data-color-scheme="${h.scheme}" style="${inline(h.tokens)}"`
    : 'data-presentation="standalone" data-color-scheme="dark" style="--wz-canvas:#05030c;--wz-surface-raised:rgba(28,19,58,.92);--wz-text:#f3efff"';
  return `<!doctype html><html ${root}><head><style>${css}</style></head><body>
<div id="behind" style="position:fixed;inset:0">${loud}</div>
<dialog class="wz-sheet" style="animation:none"><div class="wz-sheet-grip"></div><button type="button" class="wz-sheet-x" aria-label="Close">×</button>
<h2>SimpleFIN connection</h2><div id="body">${lines}</div></dialog></body></html>`;
};

(async () => {
  const browser = await chromium.launch({headless: true, args: ['--no-sandbox']});
  const results = [];
  for (const width of [412, 900]) {
    const page = await browser.newPage({viewport: {width, height: 800}, deviceScaleFactor: 1});
    for (const [mode, skin] of [['hosted', 'nebula'], ['hosted', 'light'], ['hosted', 'no-base'], ['standalone', 'standalone']]) {
      await page.setContent(html(mode, skin));
      await page.evaluate(() => document.querySelector('.wz-sheet').showModal());
      // Several scroll offsets, so the sheet's own text really passes under the sticky ×.
      for (const [sel, hide, scroll] of [['.wz-sheet', '#behind', 240], ...[200, 225, 250, 275].map(y => ['.wz-sheet-x', '#behind, #body', y])]) {
        await page.evaluate(y => { document.querySelector('.wz-sheet').scrollTop = y; }, scroll);
        const b = await page.locator(sel).boundingBox(); assert(b && b.width > 20 && b.height > 20, `${sel} rendered`);
        // Clip inside rounded corners and the hairline border, so only the panel fill (and its own text) is compared.
        const inset = sel === '.wz-sheet' ? 24 : 9;
        const clip = sel === '.wz-sheet' ? {x: b.x + inset, y: b.y + b.height - 80, width: b.width - 2 * inset, height: 60}
          : {x: b.x + inset, y: b.y + inset, width: b.width - 2 * inset, height: b.height - 2 * inset};
        const vis = v => page.evaluate(([s, v]) => document.querySelectorAll(s).forEach(e => { e.style.visibility = v; }), [hide, v]);
        await vis('visible'); const over = await page.screenshot({clip});
        await vis('hidden'); const bare = await page.screenshot({clip});
        await vis('visible');
        results.push({width, mode, skin, sel, scroll, opaque: over.equals(bare), bg: await page.locator(sel).evaluate(e => getComputedStyle(e).backgroundColor)});
      }
    }
    await page.close();
  }
  await browser.close();
  const bad = results.filter(r => !r.opaque);
  console.log(JSON.stringify({checked: results.length, see_through: bad}, null, 1));
  assert.equal(bad.length, 0, 'SimpleFIN sheets and their close button must be fully opaque');
  console.log('PASS opaque sheets');
})().catch(e => { console.error(e); process.exit(1); });
