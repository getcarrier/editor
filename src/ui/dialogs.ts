import { PALETTE_HEX, bgOf, fgOf, pack } from '../core/attr';
import { Canvas } from '../core/canvas';
import { ArtDocument } from '../core/document';
import { imageToCells } from '../core/halfblock';
import { Art, PALETTES, TEMPLATES, drawTemplate, templateDocument } from '../core/templates';
import { CELL_H, CELL_W, drawCell } from '../render/glyphs';
import type { App } from './app';
import { dialog, field, h, select } from './dom';

function thumbnail(canvas: Canvas, rows = 24): HTMLCanvasElement {
  const c = h('canvas.thumb', { width: canvas.width * CELL_W, height: rows * CELL_H });
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let y = 0; y < Math.min(rows, canvas.height()); y++) {
    for (let x = 0; x < canvas.width; x++) {
      const a = canvas.attr(x, y);
      drawCell(ctx, x, y, canvas.char(x, y), PALETTE_HEX[fgOf(a)], PALETTE_HEX[bgOf(a)]);
    }
  }
  return c;
}

export async function templatesDialog(app: App): Promise<ArtDocument | null> {
  let theme: 'default' | 'amber' = app.settings.preview.theme;
  let chosen = 'matrix';
  const grid = h('div.templates');
  const draw = () => {
    grid.replaceChildren(...TEMPLATES.map((t) => {
      const card = h('button.template', {
        type: 'button', class: t.name === chosen ? 'on' : '', title: t.stock ? 'Stock art shipped with Carrier' : 'Drawn in the stock style',
        onclick: () => { chosen = t.name; draw(); },
        ondblclick: () => { chosen = t.name; (grid.closest('dialog') as HTMLDialogElement).close('ok'); },
      }, thumbnail(drawTemplate(t, theme), Math.max(8, t.height)), h('span.template__name', {}, `${t.name}`), h('span.template__title', {}, t.stock ? `${t.title} · stock` : t.title));
      return card;
    }));
  };
  draw();
  const body = h('div', {},
    h('div.row', {}, field('Theme palette', select([['default', 'default (Neon)'], ['amber', 'amber']], theme, (v) => { theme = v as typeof theme; draw(); }))),
    grid,
  );
  const r = await dialog('New from template', body, [['cancel', 'Cancel'], ['ok', 'Create', 'primary']], true);
  if (r !== 'ok') return null;
  return templateDocument(TEMPLATES.find((t) => t.name === chosen)!, theme);
}

export async function resizeDialog(app: App): Promise<void> {
  const e = app.editor;
  const w = h('input', { type: 'number', min: 1, max: 1000, value: e.doc.width });
  const ht = h('input', { type: 'number', min: 1, max: 2000, value: e.doc.height });
  const presets = h('div.buttons', {}, ...[[80, 25], [80, 24], [80, 50], [132, 25], [132, 50]].map(([cw, ch]) =>
    h('button.cr-btn.cr-btn--secondary', { type: 'button', onclick: () => { w.value = String(cw); ht.value = String(ch); } }, `${cw} × ${ch}`)));
  const r = await dialog('Canvas size', h('div', {}, h('div.row', {}, field('Columns', w), field('Rows', ht)), presets), [['cancel', 'Cancel'], ['ok', 'Resize', 'primary']]);
  if (r === 'ok') e.resize(parseInt(w.value, 10) || e.doc.width, parseInt(ht.value, 10) || e.doc.height);
}

export async function letteringDialog(app: App): Promise<void> {
  const e = app.editor;
  const state = { text: 'CARRIER', style: 'default' };
  const out = h('div.lettering__preview');
  const make = (): Canvas => {
    const palette = state.style === 'current' ? null : PALETTES[state.style as 'default' | 'amber'];
    const width = Math.min(1000, Math.max(8, Art.logoWidth(state.text)));
    const art = new Art(palette ?? PALETTES.default, width);
    const roles: [number, number, number] | undefined = palette ? undefined : [e.attr, e.attr, e.attr];
    art.logo(1, state.text, 1, roles ?? ['logo1', 'logo2', 'logo3']);
    return art.canvas;
  };
  const update = () => out.replaceChildren(thumbnail(make(), 3));
  const input = h('input', { type: 'text', value: state.text, maxlength: 40, oninput: () => { state.text = input.value; update(); } });
  update();
  const body = h('div', {},
    field('Text', input),
    field('Colours', select([['default', 'Neon bands (default theme)'], ['amber', 'Amber bands'], ['current', 'Current colours']], state.style, (v) => { state.style = v; update(); })),
    out,
  );
  const r = await dialog('Lettering', body, [['cancel', 'Cancel'], ['ok', 'Place', 'primary']]);
  if (r !== 'ok' || !state.text.trim()) return;
  const c = make();
  const clip = { w: c.width, h: 3, chars: [] as string[], attrs: [] as number[] };
  for (let y = 0; y < 3; y++) for (let x = 0; x < c.width; x++) {
    const set = c.chars[y]?.[x] !== undefined;
    clip.chars.push(set ? c.char(x, y) : '');
    clip.attrs.push(c.attr(x, y));
  }
  e.float(clip, { x: e.cursor.x, y: e.cursor.y });
  app.setTool('select');
}

export async function importImageDialog(app: App): Promise<void> {
  const e = app.editor;
  const file = await new Promise<File | null>((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp' });
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.click();
  });
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise((r, j) => { img.onload = r; img.onerror = j; img.src = url; });
  const state = { cols: Math.min(e.doc.width, 80), dither: true };
  const out = h('div.lettering__preview');
  const convert = () => {
    const cols = Math.max(1, Math.min(1000, state.cols));
    const px = Math.max(2, Math.round((img.height * cols) / img.width / 2) * 2);
    const c = h('canvas', { width: cols, height: px });
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, cols, px);
    const data = ctx.getImageData(0, 0, cols, px).data;
    const cells = imageToCells(data, cols, px, e.brightBg, state.dither);
    return { w: cols, h: px / 2, ...cells };
  };
  const update = () => {
    const clip = convert();
    const canvas = new Canvas(clip.w);
    for (let y = 0; y < clip.h; y++) for (let x = 0; x < clip.w; x++) canvas.put(x, y, clip.chars[y * clip.w + x], clip.attrs[y * clip.w + x]);
    out.replaceChildren(thumbnail(canvas, clip.h));
  };
  const cols = h('input', { type: 'number', min: 1, max: 1000, value: state.cols, onchange: () => { state.cols = parseInt(cols.value, 10) || 80; update(); } });
  update();
  const body = h('div', {},
    h('div.row', {}, field('Columns', cols),
      h('label.check', {}, h('input', { type: 'checkbox', checked: state.dither, onchange: (ev: Event) => { state.dither = (ev.target as HTMLInputElement).checked; update(); } }), 'Dither')),
    out,
  );
  const r = await dialog(`Import ${file.name}`, body, [['cancel', 'Cancel'], ['ok', 'Place', 'primary']], true);
  URL.revokeObjectURL(url);
  if (r !== 'ok') return;
  const clip = convert();
  if (clip.h > e.doc.height || clip.w > e.doc.width) e.resize(Math.max(e.doc.width, clip.w), Math.max(e.doc.height, clip.h));
  e.float({ w: clip.w, h: clip.h, chars: clip.chars, attrs: clip.attrs }, { x: 0, y: 0 });
  app.setTool('select');
}

const SHORTCUTS: [string, [string, string][]][] = [
  ['Typing', [
    ['Letters, digits', 'Type at the cursor'], ['F1–F10', 'Character from the current set'], ['Alt+, Alt+.', 'Previous or next character set'],
    ['Insert, Alt+I', 'Insert or overwrite'], ['Enter', 'Start of the next row'], ['Backspace, Delete', 'Delete left, delete at the cursor'],
    ['Arrows, Home, End', 'Move'], ['Page Up, Page Down', 'Move 24 rows'], ['Ctrl+Home, Ctrl+End', 'Start, end of the art'], ['Tab', 'Next tab stop'],
  ]],
  ['Colours', [
    ['Ctrl+Up, Ctrl+Down', 'Next or previous foreground'], ['Ctrl+Right, Ctrl+Left', 'Next or previous background'],
    ['Alt+U', 'Pick the colours under the cursor'], ['Right-click a foreground swatch', 'Set it as background'],
  ]],
  ['Blocks', [
    ['Shift+arrows, drag', 'Select'], ['Ctrl+A', 'Select all'], ['Ctrl+C, Ctrl+X, Ctrl+V', 'Copy, cut, paste'],
    ['F, K, E', 'Fill, colour, erase the selection'], ['X, Y', 'Flip horizontally, vertically'], ['M, C', 'Move, copy the selection'],
    ['Arrows, Enter, Esc', 'Move, place, cancel a floating block'], ['Alt-drag', 'Drag a copy'],
  ]],
  ['Rows and columns', [['Alt+Down, Alt+Up', 'Insert, delete row'], ['Alt+Right, Alt+Left', 'Insert, delete column']]],
  ['Tools', [['Alt+T S B H D L R O F E', 'Type, select, brush, half blocks, shade, line, rectangle, ellipse, fill, eyedropper'], ['Alt+1 … Alt+9', 'The first nine tools in order']]],
  ['Touch and pen', [['One finger, pen', 'Draw with the current tool'], ['Two fingers', 'Pan and pinch to zoom'], ['Middle button drag', 'Pan']]],
  ['File and view', [
    ['Ctrl+S', 'Save (download)'], ['Ctrl+O', 'Open'], ['Alt+N', 'New'], ['Ctrl+Z, Ctrl+Y', 'Undo, redo'],
    ['Ctrl+= Ctrl+- Ctrl+0', 'Zoom in, out, actual size'], ['Alt+0', 'Fit the canvas to the window'], ['Ctrl+wheel', 'Zoom'], ['Alt+\\', 'Side panel'], ['Alt+G', 'Grid'], ['Alt+C', 'Code highlights'], ['Ctrl+Shift+C', 'Copy as ANSI text'],
    ['Alt+P', 'Edit or preview'], ['Arrows in preview', 'Move the lightbar'], ['Ctrl+/', 'This list'],
  ]],
];

export async function shortcutsDialog(): Promise<void> {
  const body = h('div.shortcuts', {}, ...SHORTCUTS.map(([title, rows]) => h('section', {},
    h('h3', {}, title),
    h('dl', {}, ...rows.flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)])))));
  await dialog('Keyboard shortcuts', body, [['ok', 'Close', 'primary']], true);
}

export async function aboutDialog(): Promise<void> {
  const body = h('div.about', {},
    h('p', {}, 'Carrier art editor. Reads and writes art the way Carrier does: .ans .asc .nfo .diz (CP437), .utf8ans, .pipe and .txt (UTF-8), SAUCE, iCE colours, display codes and views.'),
    h('p', {}, 'Font: Web437 IBM VGA 8×16 by VileR, from The Ultimate Oldschool PC Font Pack, ', h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener' }, 'CC BY-SA 4.0'), '.'),
    h('p', {}, 'Interface type: Inter, SIL Open Font License.'),
  );
  await dialog('About', body, [['ok', 'Close', 'primary']]);
}

export { pack };
