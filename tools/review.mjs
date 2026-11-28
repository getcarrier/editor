// Checks the review fixes in headless Chrome at 1440x900 and 1024x700 in both themes, and touch
// on a tablet-sized page. Writes screenshots to screenshots/review/. Run `npm run build` first.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'screenshots', 'review');
mkdirSync(out, { recursive: true });
const carrier = process.env.CARRIER ?? join(root, '..', 'carrier');

const server = await preview({ root, preview: { port: 4320, strictPort: false }, logLevel: 'silent' });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];
const check = (label, ok, detail = '') => {
  results.push([ok, label, detail]);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
};

async function open(width, height, theme, opts = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: opts.dpr ?? 1, hasTouch: !!opts.touch, isMobile: false, acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(url);
  await page.evaluate((theme) => { localStorage.clear(); localStorage.setItem('carrier-editor/settings', JSON.stringify({ theme })); }, theme);
  await page.reload();
  await page.waitForFunction(() => window.carrier);
  await page.waitForTimeout(200);
  return page;
}

const shot = async (page, name) => {
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, `${name}.png`) });
};
const state = (page) => page.evaluate(() => {
  const a = window.carrier;
  const stage = a.view.el.getBoundingClientRect();
  const board = a.view.el.querySelector('.board').getBoundingClientRect();
  return {
    zoom: a.view.zoom, fit: a.settings.fit, sidebar: document.body.classList.contains('no-sidebar') ? 'hidden' : 'shown',
    stage: { left: stage.left, right: stage.right, w: a.view.el.clientWidth, sw: a.view.el.scrollWidth, h: a.view.el.clientHeight, sh: a.view.el.scrollHeight },
    board: { left: board.left, right: board.right, w: board.width, h: board.height },
  };
});
const cellPoint = async (page, x, y) => {
  const box = await page.locator('.board .overlay').boundingBox();
  const zoom = await page.evaluate(() => window.carrier.view.zoom);
  return [box.x + (x + 0.5) * 8 * zoom, box.y + (y + 0.5) * 16 * zoom];
};

for (const theme of ['dark', 'light']) {
  console.log(`\n${theme} 1440x900`);
  let page = await open(1440, 900, theme);
  let s = await state(page);
  check('opens fitted', s.fit && s.zoom >= 1, `zoom ${s.zoom}, canvas ${s.board.w}x${s.board.h} in ${s.stage.w}x${s.stage.h}`);
  await page.keyboard.type('Row one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Row two');
  await page.waitForTimeout(400);
  const rows = await page.locator('[data-live="rows"]').textContent();
  check('rows in use follows typing', rows === '2 rows in use', rows);
  await shot(page, `${theme}-1440-typed`);

  // Defaults per tool.
  await page.evaluate(() => window.carrier.setTool('rect'));
  const rectStroke = await page.locator('.contextbar select').first().inputValue();
  check('rectangle defaults to a single-line box', rectStroke === 'single', rectStroke);
  await page.evaluate(() => window.carrier.setTool('brush'));
  const brushStroke = await page.locator('.contextbar select').first().inputValue();
  const brushChar = await page.locator('.contextbar .charbox').textContent();
  check('brush defaults to the current character', brushStroke === 'char' && brushChar === 'o', `${brushStroke}, "${brushChar}" (last typed)`);
  await page.evaluate(() => { const a = window.carrier; a.setTool('line'); a.editor.stroke = 'double'; a.persist(); a.setTool('rect'); });
  const back = await page.evaluate(() => { const a = window.carrier; a.setTool('line'); return a.editor.stroke; });
  check('stroke remembered per tool', back === 'double');

  // Ellipse and mirror.
  await page.evaluate(() => { const a = window.carrier; a.setTool('ellipse'); a.editor.setFg(11); a.editor.brushChar = '▓'; a.refresh(); });
  let p0 = await cellPoint(page, 4, 4), p1 = await cellPoint(page, 30, 16);
  await page.mouse.move(...p0); await page.mouse.down(); await page.mouse.move(...p1, { steps: 5 }); await page.mouse.up();
  await page.evaluate(() => { const a = window.carrier; a.editor.stroke = 'half'; a.editor.rectFilled = true; a.editor.setFg(12); a.refresh(); });
  p0 = await cellPoint(page, 10, 8); p1 = await cellPoint(page, 24, 13);
  await page.mouse.move(...p0); await page.mouse.down(); await page.mouse.move(...p1, { steps: 5 }); await page.mouse.up();
  await page.evaluate(() => { const a = window.carrier; a.setTool('brush'); a.editor.mirrorX = true; a.editor.mirrorY = true; a.editor.brushChar = '▌'; a.editor.setFg(10); a.refresh(); a.view.drawOverlay(); });
  p0 = await cellPoint(page, 34, 2); p1 = await cellPoint(page, 38, 8);
  await page.mouse.move(...p0); await page.mouse.down(); await page.mouse.move(...p1, { steps: 6 }); await page.mouse.up();
  const mirrored = await page.evaluate(() => { const d = window.carrier.editor.doc; return [d.cell(34, 2)[0], d.cell(45, 2)[0], d.cell(34, 22)[0], d.cell(45, 22)[0]]; });
  check('mirror draws four images', mirrored.join('') === '▌▐▌▐', mirrored.join(''));
  const ellipseCells = await page.evaluate(() => { const d = window.carrier.editor.doc; let n = 0; for (let y = 4; y <= 16; y++) for (let x = 4; x <= 30; x++) if (d.cell(x, y)[0] === '▓') n++; return n; });
  check('ellipse drawn in characters', ellipseCells > 30, `${ellipseCells} cells`);
  await shot(page, `${theme}-1440-ellipse-mirror`);
  await page.evaluate(() => { const a = window.carrier; a.editor.mirrorX = a.editor.mirrorY = false; a.persist(); });

  // Manual zoom turns fit off; Alt+0 turns it back on.
  await page.keyboard.press('ControlOrMeta+=');
  s = await state(page);
  check('manual zoom turns fit off', !s.fit, `zoom ${s.zoom}`);
  check('zoomed canvas scrolls', s.stage.sw > s.stage.w, `scroll width ${s.stage.sw} > ${s.stage.w}`);
  await page.keyboard.press('Alt+0');
  s = await state(page);
  check('Alt+0 fits again', s.fit, `zoom ${s.zoom}`);

  // Dark theme edge.
  if (theme === 'dark') {
    const outline = await page.evaluate(() => getComputedStyle(document.querySelector('.board')).outlineStyle + ' ' + getComputedStyle(document.querySelector('.board')).outlineColor);
    check('dark canvas has an edge', outline.startsWith('solid'), outline);
  }

  // Reference image.
  await page.evaluate(() => window.carrier.sidebar.show('layers'));
  const chooser = page.waitForEvent('filechooser');
  await page.click('text=Load image');
  await (await chooser).setFiles(join(carrier, 'brand/carrier-social.png'));
  await page.waitForSelector('.board .reference:not([hidden])');
  await page.locator('.panel input[type=range]').fill('0.5');
  await page.locator('.panel input[type=range]').dispatchEvent('input');
  const refShown = await page.evaluate(() => { const i = document.querySelector('.board .reference'); return !i.hidden && getComputedStyle(i).opacity; });
  const savedHasRef = await page.evaluate(() => new TextDecoder('latin1').decode(window.carrier.editor.doc.save()).includes('data:image'));
  check('reference image shown over the art, not saved in the file', refShown === '0.5' && !savedHasRef, `opacity ${refShown}`);
  await shot(page, `${theme}-1440-reference`);
  await page.evaluate(() => { window.carrier.editor.doc.reference = null; window.carrier.view.showReference(); window.carrier.view.el.focus(); });

  // Copy as ANSI, paste ANSI.
  await page.evaluate(() => window.carrier.editor.select({ x: 0, y: 0, w: 10, h: 2 }));
  await page.keyboard.press('ControlOrMeta+Shift+c');
  await page.waitForFunction(() => document.querySelector('.status__hover')?.textContent?.startsWith('Copied'));
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  check('copy as ANSI text', copied.includes('\x1b[') && copied.includes('Row one'), JSON.stringify(copied.slice(0, 40)));
  await page.evaluate(() => navigator.clipboard.writeText('\x1b[1;33;44m PASTED \x1b[0;35m ansi\r\n\x1b[1;32m line two'));
  await page.evaluate(() => { const a = window.carrier; a.setTool('select'); a.editor.select(null); a.editor.setCursor(40, 20); return a.pasteFromClipboard(); });
  const floating = await page.evaluate(() => { const f = window.carrier.editor.floating; return f && { w: f.w, h: f.h, first: f.chars.slice(0, 8).join(''), attr: f.attrs[1] }; });
  check('paste ANSI text as a floating selection with colours', !!floating && floating.attr === 0x1e && floating.h === 2, JSON.stringify(floating));
  await shot(page, `${theme}-1440-paste-ansi`);
  await page.keyboard.press('Enter');

  // Narrow window: scrolls both ways, panel collapses and is remembered.
  console.log(`${theme} 1024x700`);
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.waitForTimeout(300);
  s = await state(page);
  check('panel hides itself in a narrow window until chosen', s.sidebar === 'hidden');
  check('fit follows the window', s.fit && s.board.right <= s.stage.right + 1, `zoom ${s.zoom}, board right ${Math.round(s.board.right)} <= stage right ${Math.round(s.stage.right)}`);
  await page.keyboard.press('Alt+\\');
  await page.waitForTimeout(200);
  s = await state(page);
  check('with the panel shown, the canvas scrolls instead of hiding behind it', s.sidebar === 'shown' && s.stage.sw > s.stage.w && s.board.left >= s.stage.left, `${s.stage.sw} > ${s.stage.w}`);
  await shot(page, `${theme}-1024-panel-shown-fit`);
  await page.keyboard.press('ControlOrMeta+=');
  await page.keyboard.press('ControlOrMeta+=');
  s = await state(page);
  check('narrow window scrolls both ways', s.stage.sw > s.stage.w && s.stage.sh > s.stage.h, `${s.stage.sw}x${s.stage.sh} in ${s.stage.w}x${s.stage.h}`);
  await page.evaluate(() => { const el = window.carrier.view.el; el.scrollLeft = el.scrollWidth; });
  const edge = await page.evaluate(() => { const st = window.carrier.view.el.getBoundingClientRect(); const b = window.carrier.view.el.querySelector('.board').getBoundingClientRect(); return Math.round(st.right - b.right); });
  check('right edge of the canvas reachable by scrolling', edge > 0, `${edge}px of stage after the board`);
  await shot(page, `${theme}-1024-zoomed-scrolled`);
  await page.keyboard.press('Alt+0');
  await shot(page, `${theme}-1024-fit`);
  await page.click('.sidebar__close');
  await page.waitForTimeout(200);
  s = await state(page);
  check('the panel Hide control hides it', s.sidebar === 'hidden', `zoom ${s.zoom} after hiding`);
  await shot(page, `${theme}-1024-panel-hidden`);
  await page.reload();
  await page.waitForFunction(() => window.carrier);
  s = await state(page);
  check('panel choice remembered', s.sidebar === 'hidden');
  await page.keyboard.press('Alt+\\');
  s = await state(page);
  check('Alt+\\ shows the panel again', s.sidebar === 'shown');
  check('no page errors', page.errors.length === 0, page.errors.join('; '));
  await page.context().close();

  // 1440 at 2x density: fit uses half steps.
  page = await open(1440, 900, theme, { dpr: 2 });
  s = await state(page);
  check('fit at 2x density', s.zoom === 1.5, `zoom ${s.zoom}`);
  await shot(page, `${theme}-1440-dpr2`);
  await page.context().close();
}

// Touch on a tablet: one finger draws, two fingers pan and zoom.
console.log('\ntouch 1024x768');
for (const theme of ['dark', 'light']) {
  const page = await open(1024, 768, theme, { touch: true });
  await page.evaluate(() => { const a = window.carrier; a.setTool('brush'); a.editor.brushChar = '█'; a.editor.setFg(14); a.refresh(); });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const [ax, ay] = await cellPoint(page, 5, 5);
  const [bx] = await cellPoint(page, 20, 5);
  await touch('touchStart', [[ax, ay]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[ax + ((bx - ax) * i) / 8, ay]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  const drawn = await page.evaluate(() => { const d = window.carrier.editor.doc; let n = 0; for (let x = 5; x <= 20; x++) if (d.cell(x, 5)[0] === '█') n++; return n; });
  check(`${theme}: one finger draws`, drawn >= 15, `${drawn} cells`);
  await shot(page, `${theme}-tablet-drawn`);
  const before = await page.evaluate(() => [window.carrier.view.zoom, JSON.stringify(window.carrier.editor.doc.layers[0].chars)]);
  const [cx, cy] = await cellPoint(page, 40, 12);
  await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[cx - 40 - i * 15, cy + i * 3], [cx + 40 + i * 15, cy + i * 3]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => [window.carrier.view.zoom, JSON.stringify(window.carrier.editor.doc.layers[0].chars), window.carrier.view.el.scrollLeft]);
  check(`${theme}: two-finger pinch zooms without drawing`, after[0] > before[0] && after[1] === before[1], `zoom ${before[0]} -> ${after[0]}, scrolled ${Math.round(after[2])}px`);
  await shot(page, `${theme}-tablet-pinched`);
  check(`${theme}: no page errors`, page.errors.length === 0, page.errors.join('; '));
  await page.context().close();
}

const failed = results.filter(([ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
await browser.close();
server.httpServer.close();
process.exit(failed.length ? 1 : 0);
