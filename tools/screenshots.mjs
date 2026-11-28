// Drives the built editor in headless Chrome: opens files, draws, saves, previews, and writes
// screenshots to screenshots/. Run `npm run build` first, then `npm run shots`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'screenshots');
mkdirSync(out, { recursive: true });
const carrier = process.env.CARRIER ?? join(root, '..', 'carrier');

const server = await preview({ root, preview: { port: 4317, strictPort: false }, logLevel: 'silent' });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const shot = async (name) => {
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log(`  ${name}.png`);
};
const app = (fn, arg) => page.evaluate(fn, arg);
const step = (label) => console.log(label);

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.carrier);

step('Theme and blank canvas');
await app(() => { const a = window.carrier; if (a.settings.theme !== 'dark') a.toggleTheme(); });
await shot('01-dark-blank');

step('Open stock matrix.ans by file picker');
const matrix = join(carrier, 'packages/framework/kits/board/resources/themes/default/art/matrix.ans');
const chooser = page.waitForEvent('filechooser');
await page.keyboard.press('ControlOrMeta+o');
await (await chooser).setFiles(matrix);
await page.waitForFunction(() => window.carrier.editor.doc.name.name === 'matrix');
await page.waitForTimeout(300);
await shot('02-dark-matrix-codes');

step('Save and compare with the original bytes');
const dl = page.waitForEvent('download');
await page.keyboard.press('ControlOrMeta+s');
const download = await dl;
const savedPath = join(out, 'saved-matrix.ans');
await download.saveAs(savedPath);
const same = Buffer.compare(readFileSync(savedPath), readFileSync(matrix)) === 0;
console.log(`  saved ${download.suggestedFilename()}: ${same ? 'byte-identical to the stock file' : 'DIFFERENT'}`);

step('Light theme, Check panel');
await app(() => { window.carrier.toggleTheme(); window.carrier.sidebar.show('check'); });
await shot('03-light-matrix-check');

step('Template: login (amber), drawing');
await app(() => {
  const a = window.carrier;
  a.toggleTheme();
  a.sidebar.show('codes');
});
await page.click('.menu__title >> text=File');
await page.click('.menu__item >> text=New from template…');
await page.waitForSelector('dialog.dlg');
await shot('04-templates-dialog');
await page.selectOption('dialog select', 'amber');
await page.click('dialog .template:has-text("login")');
await page.click('dialog button[value="ok"]');
await page.waitForTimeout(300);
await page.waitForFunction(() => window.carrier.editor.doc.name.name === 'login');
await shot('05-login-amber-template');

step('Draw: type, half blocks, box rectangle, shade, fill');
await app(() => window.carrier.editor.resize(80, 25));
const box = await page.locator('.board .overlay').boundingBox();
const zoom = await app(() => window.carrier.view.zoom);
const cell = (x, y) => ({ x: box.x + (x + 0.5) * 8 * zoom, y: box.y + (y + 0.5) * 16 * zoom });
await app(() => window.carrier.setTool('type'));
await page.mouse.click(cell(3, 19).x, cell(3, 19).y);
await page.keyboard.type('Typed in the editor ');
await page.keyboard.press('F1');
await page.keyboard.press('F2');
await page.keyboard.press('F3');
await page.keyboard.press('F4');
await app(() => { const a = window.carrier; a.setTool('rect'); a.editor.stroke = 'double'; a.editor.setFg(11); });
await page.mouse.move(cell(55, 18).x, cell(55, 18).y);
await page.mouse.down();
await page.mouse.move(cell(70, 23).x, cell(70, 23).y, { steps: 4 });
await page.mouse.up();
await app(() => { const a = window.carrier; a.setTool('half'); a.editor.setFg(12); });
await page.mouse.move(cell(58, 20).x, cell(58, 20).y);
await page.mouse.down();
await page.mouse.move(cell(67, 22).x, cell(67, 22).y - 4 * zoom, { steps: 8 });
await page.mouse.up();
await app(() => { const a = window.carrier; a.setTool('shade'); a.editor.setFg(9); });
for (let x = 3; x < 30; x++) await page.mouse.click(cell(x, 21).x, cell(x, 21).y);
await app(() => { const a = window.carrier; a.setTool('line'); a.editor.stroke = 'single'; a.editor.setFg(14); });
await page.mouse.move(cell(3, 23).x, cell(3, 23).y);
await page.mouse.down();
await page.mouse.move(cell(40, 23).x, cell(40, 23).y, { steps: 4 });
await page.mouse.up();
await app(() => window.carrier.setTool('type'));
await shot('06-drawing');

step('Select, copy, paste, flip, undo');
await app(() => window.carrier.setTool('select'));
await page.mouse.move(cell(55, 18).x, cell(55, 18).y);
await page.mouse.down();
await page.mouse.move(cell(70, 23).x, cell(70, 23).y, { steps: 3 });
await page.mouse.up();
await page.keyboard.press('ControlOrMeta+c');
await page.keyboard.press('ControlOrMeta+v');
await page.keyboard.press('Shift+ArrowLeft');
for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
await page.keyboard.press('x');
await shot('07-floating-paste');
await page.keyboard.press('Enter');
await page.keyboard.press('ControlOrMeta+z');
await page.keyboard.press('ControlOrMeta+y');

step('Save the drawing and reopen it');
const dl2 = page.waitForEvent('download');
await page.keyboard.press('ControlOrMeta+s');
mkdirSync(join(out, 'saved-art'), { recursive: true });
const drawn = join(out, 'saved-art', 'login.ans');
await (await dl2).saveAs(drawn);
const before = await app(() => JSON.stringify(window.carrier.editor.doc.toCanvas().chars));
await app(() => window.carrier.editor.modified = false);
const chooser2 = page.waitForEvent('filechooser');
await page.keyboard.press('ControlOrMeta+o');
await (await chooser2).setFiles(drawn);
await page.waitForTimeout(300);
const after = await app(() => JSON.stringify(window.carrier.editor.doc.toCanvas().chars));
console.log(`  reopened ${drawn.split('/').pop()}: ${before === after ? 'same cells' : 'DIFFERENT'}`);
await shot('08-reopened');

step('Preview modes');
for (const [mode, terminal] of [['rgb', 'vga'], ['bold', 'xterm'], ['cterm', 'vga'], ['aixterm', 'solarized'], ['256', 'campbell']]) {
  await app(([mode, terminal]) => {
    const a = window.carrier;
    Object.assign(a.settings.preview, { mode, terminal, baud: 0 });
    if (a.mode !== 'preview') a.setMode('preview'); else { a.showPreview(); a.refresh(); }
  }, [mode, terminal]);
  await shot(`09-preview-login-${mode}-${terminal}`);
}

step('Preview at 2400 bps, part way through');
await app(() => { const a = window.carrier; Object.assign(a.settings.preview, { mode: 'rgb', terminal: 'vga', baud: 2400 }); a.showPreview(); a.refresh(); });
await page.waitForTimeout(2500);
await shot('09-preview-login-2400bps');
await app(() => { const a = window.carrier; a.settings.preview.baud = 0; a.showPreview(); a.refresh(); });

step('Insert display codes and a view from the Codes panel');
await app(() => { const a = window.carrier; a.setMode('edit'); a.sidebar.show('codes'); a.editor.setCursor(5, 17); a.editor.setFg(15); });
await page.selectOption('.sidebar select >> nth=0', 'left');
await page.click('.code[data-code="UN"]');
await app(() => { const a = window.carrier; a.editor.setCursor(30, 17); });
await page.selectOption('.sidebar select >> nth=0', 'inline');
await page.click('.code[data-code="ZZ"]').catch(() => null);
await page.click('.code[data-code="BN"]');
await page.waitForTimeout(400);
await shot('09b-codes-inserted');
await app(() => window.carrier.sidebar.show('check'));
await shot('09c-check-panel');

step('Layers, glyphs, lettering');
await app(() => { const a = window.carrier; a.sidebar.show('layers'); a.editor.addLayer(); a.editor.setCursor(2, 9); });
await page.click('.menu__title >> text=Art');
await page.click('.menu__item >> text=Lettering…');
await page.fill('dialog input[type=text]', 'CARRIER 1994');
await shot('09d-lettering-dialog');
await page.click('dialog button[value="ok"]');
await page.waitForTimeout(300);
await page.keyboard.press('Enter');
await shot('09e-layers-lettering');
await app(() => window.carrier.sidebar.show('glyphs'));
await shot('09f-glyphs');

step('Import an image as half blocks');
const imgChooser = page.waitForEvent('filechooser');
await page.click('.menu__title >> text=File');
await page.click('.menu__item >> text=Import image as half blocks…');
await (await imgChooser).setFiles(join(carrier, 'brand/carrier-avatar-512.png'));
await page.waitForSelector('dialog.dlg');
await page.fill('dialog input[type=number]', '40');
await page.dispatchEvent('dialog input[type=number]', 'change');
await shot('09g-import-dialog');
await page.click('dialog button[value="ok"]');
await page.waitForTimeout(300);
await page.keyboard.press('Enter');
await shot('09h-imported');
await app(() => window.carrier.editor.undo());

step('Preview the main menu lightbar in both themes');
const main = join(carrier, 'packages/framework/kits/amber/resources/themes/amber/art/main.ans');
await app(() => { window.carrier.setMode('edit'); window.carrier.editor.modified = false; });
const chooser3 = page.waitForEvent('filechooser');
await page.keyboard.press('ControlOrMeta+o');
await (await chooser3).setFiles(main);
await page.waitForFunction(() => window.carrier.editor.doc.name.name === 'main');
await shot('10-amber-main-edit');
await app(() => { const a = window.carrier; Object.assign(a.settings.preview, { mode: 'rgb', terminal: 'vga', theme: 'amber' }); a.setMode('preview'); });
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowDown');
await shot('11-amber-main-preview');
await app(() => { const a = window.carrier; a.toggleTheme(); });
await shot('12-light-main-preview');

step('Export PNG and HTML');
const dl3 = page.waitForEvent('download');
await app(() => window.carrier.exportPng());
await (await dl3).saveAs(join(out, 'export-main-preview.png'));
await app(() => window.carrier.setMode('edit'));
const dl4 = page.waitForEvent('download');
await app(() => window.carrier.exportHtml());
await (await dl4).saveAs(join(out, 'export-main.html'));

step('Drag and drop a file onto the window');
const connect = join(carrier, 'packages/framework/kits/board/resources/themes/default/art/connect.ans');
await app(([b64, name]) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], name));
  window.carrier.editor.modified = false;
  window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, [readFileSync(connect).toString('base64'), 'connect.ans']);
await page.waitForFunction(() => window.carrier.editor.doc.name.name === 'connect');
console.log('  dropped connect.ans: opened');
await app(() => window.carrier.sidebar.show('file'));
await page.waitForTimeout(300);
await shot('14-light-connect-dropped');

step('Shortcuts and autosave');
await page.keyboard.press('Control+/');
await shot('13-shortcuts');
await page.keyboard.press('Escape');
await page.reload();
await page.waitForFunction(() => window.carrier);
const restored = await app(() => window.carrier.editor.doc.name.name);
console.log(`  after reload: ${restored} restored from local storage`);

writeFileSync(join(out, 'console-errors.txt'), errors.join('\n'));
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
await browser.close();
server.httpServer.close();
