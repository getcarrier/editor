import { Attr } from './attr';
import { Canvas } from './canvas';
import { isFileSafe } from './cp437';
import { ArtDocument } from './document';
import { artCanvas, isCp437, loadArt, tagColumns } from './formats';
import { CODE_MAP, VIEW_INFO } from './codes';
import { fieldAt, findCodes } from './mci';
import { sauceWidth } from './sauce';
import { View, extractViews } from './views';

export type Level = 'error' | 'warning' | 'note';

export interface Issue {
  level: Level;
  message: string;
  x?: number;
  y?: number;
}

export interface CodeUse {
  code: string;
  x: number;
  y: number;
  known: boolean;
  label: string;
  /** Field the value fills (CP437 art); inline codes shift the rest of the row. */
  start: number;
  width: number;
  align: 'inline' | 'left' | 'centre' | 'text';
}

export interface Report {
  /** Lines in the shape `php carrier art:info` prints. */
  info: string[];
  views: View[];
  codes: CodeUse[];
  issues: Issue[];
  rows: number;
  columns: number;
}

const MENU_SCREENS = ['matrix', 'main', 'doors'];

/**
 * Check art the way Carrier will read it: the document is saved, read back with Carrier's rules,
 * and the result is reported like `php carrier art:info` plus the problems found.
 */
export function check(doc: ArtDocument): Report {
  const bytes = doc.save();
  const file = loadArt(bytes, doc.format);
  const canvas = artCanvas(file);
  const sauce = file.sauce;
  const info: string[] = [];
  const issues: Issue[] = [];

  if (sauce === null) info.push('No SAUCE record.');
  else {
    const rows: [string, string][] = [
      ['Title', sauce.title], ['Author', sauce.author], ['Group', sauce.group], ['Date', sauce.date],
      ['Size', `${sauce.tinfo1} x ${sauce.tinfo2}`], ['Type', `${sauce.dataType}/${sauce.fileType}`],
      ['iCE colours', sauce.flags & 1 ? 'yes' : 'no'], ['Font', sauce.font], ['Comments', sauce.comments.join(' / ')],
    ];
    for (const [k, v] of rows) info.push(`${k} ${'.'.repeat(Math.max(3, 14 - k.length))} ${v}`);
  }

  const viewCanvas = canvas.clone();
  const views = [...extractViews(viewCanvas).values()];
  info.push(`Rendered ${canvas.height()} rows at ${canvas.width} columns.`);
  for (const v of views) info.push(`  ${v.id.padEnd(5)} col ${String(v.col).padEnd(3)} row ${String(v.row).padEnd(3)} width ${v.width}`);

  // Display codes.
  const codes: CodeUse[] = [];
  if (isCp437(doc.format)) {
    for (const m of findCodes(canvas)) {
      const f = fieldAt(canvas, m.x, m.y);
      codes.push({ code: m.code, x: m.x, y: m.y, known: CODE_MAP.has(m.code), label: CODE_MAP.get(m.code)?.label ?? '', start: f.start, width: f.width, align: f.align });
    }
  } else {
    for (const m of findCodes(canvas)) codes.push({ code: m.code, x: m.x, y: m.y, known: CODE_MAP.has(m.code), label: CODE_MAP.get(m.code)?.label ?? '', start: m.x, width: 3, align: 'text' });
  }

  for (const c of codes) {
    if (!c.known && !['CL', 'CR', 'PA', 'BE', 'PN', 'PE', 'DE', 'SA', 'RA', 'SS', 'RS', 'PI'].includes(c.code)) {
      issues.push({ level: 'warning', message: `%${c.code} is not a Carrier display code: it is printed as written`, x: c.x, y: c.y });
    }
    if (isCp437(doc.format) && c.align === 'inline') {
      const after = canvas.char(c.x + 3, c.y);
      if ((after === '.' || after === '_') && canvas.char(c.x + 4, c.y) !== after) {
        issues.push({ level: 'note', message: `One "${after}" after %${c.code} is read as prose; use two or more to make a fixed field`, x: c.x, y: c.y });
      }
    }
  }
  if (!isCp437(doc.format) && codes.length) {
    issues.push({ level: 'note', message: 'In UTF-8 files codes are substituted into the text and the row reflows; pad them with |$R20%UN' });
  }

  // Views.
  for (const v of views) {
    if (v.markers.length > 2) issues.push({ level: 'warning', message: `${v.id} appears ${v.markers.length} times; every copy after the first widens it and sets the focus colour`, x: v.col - 1, y: v.row - 1 });
    else if (v.markers.length === 2) {
      const [a, b] = v.markers;
      if (b.y !== a.y || b.x !== a.x + a.length) issues.push({ level: 'warning', message: `The second ${v.id} is not right after the first, but still sets the focus colour and adds to the width`, x: b.x, y: b.y });
    }
    if (v.attr.bg >= 8 || (v.focusAttr && v.focusAttr.bg >= 8)) {
      issues.push({ level: 'warning', message: `${v.id} is on a bright background; Carrier draws the view with the dark one`, x: v.col - 1, y: v.row - 1 });
    }
  }
  const raw = canvas.cells.bind(canvas);
  for (let y = 0; y < canvas.height(); y++) {
    const text = raw(y).join('');
    for (const m of text.matchAll(/%([A-Z]{2})([0-9]{4,})/g)) {
      issues.push({ level: 'warning', message: `View numbers have at most 3 digits: ${m[0]} is read as %${m[1]}${m[2].slice(0, 3)}`, x: [...text.slice(0, m.index)].length, y });
    }
  }

  const ids = new Set(views.map((v) => v.id));
  const name = doc.name.name.toLowerCase();
  if (name === 'login' && !(ids.has('ET1') && ids.has('ET2'))) {
    issues.push({ level: 'warning', message: 'Login art needs both %ET1 (handle) and %ET2 (password); without them Carrier uses plain prompts' });
  }
  if (MENU_SCREENS.includes(name) && !ids.has('VM1') && !ids.has('HM1')) {
    issues.push({ level: 'note', message: 'No %VM1 or %HM1: this menu is shown as a hotkey menu' });
  }
  if (ids.has('VM1') && ids.has('HM1')) issues.push({ level: 'note', message: 'Both %VM1 and %HM1: the menu uses %VM1' });
  if (name === 'oneliners' && !ids.has('TL1')) issues.push({ level: 'note', message: 'No %TL1: oneliners are listed below the art' });
  for (const v of views) {
    if (!VIEW_INFO[v.id]) issues.push({ level: 'note', message: `${v.id} is not read by the stock board; only your own modules use it`, x: v.col - 1, y: v.row - 1 });
  }

  // Bytes the interpreter would read as codes.
  for (let y = 0; y < canvas.height(); y++) {
    const text = raw(y).join('');
    for (const m of text.matchAll(/\|([0-9][0-9]|CL|CR|PA|BE)/g)) {
      const code = m[1];
      if (/^[0-9]+$/.test(code) && parseInt(code, 10) > 31) continue;
      issues.push({ level: 'error', message: `"|${code}" in the art is read as a pipe code when Carrier draws it`, x: [...text.slice(0, m.index)].length, y });
    }
  }

  // Glyphs a CP437 file cannot hold.
  if (isCp437(doc.format)) {
    const bad = new Map<string, { x: number; y: number; n: number }>();
    const flat = doc.toCanvas(false);
    for (let y = 0; y < flat.height(); y++) {
      for (let x = 0; x < flat.width; x++) {
        const ch = flat.char(x, y);
        if (!isFileSafe(ch)) {
          const e = bad.get(ch);
          if (e) e.n++;
          else bad.set(ch, { x, y, n: 1 });
        }
      }
    }
    if (!doc.ice) {
      let bright = 0;
      for (let y = 0; y < flat.height(); y++) for (let x = 0; x < flat.width; x++) if ((flat.attr(x, y) >> 4 & 15) >= 8) bright++;
      if (bright) issues.push({ level: 'error', message: `${bright} ${bright === 1 ? 'cell has' : 'cells have'} a bright background, which a CP437 file can only hold with iCE colours on; they are saved dark` });
    }
    for (const [ch, e] of bad) {
      issues.push({ level: 'warning', message: `"${ch}" cannot be stored in a CP437 file (${e.n} ${e.n === 1 ? 'cell' : 'cells'}); it is saved as the nearest character`, x: e.x, y: e.y });
    }
  }

  // Width.
  const columns = tagColumns(doc.name.widthTag);
  if (columns !== null && sauceWidth(sauce) !== columns) {
    issues.push({ level: 'error', message: `The file name asks for ${columns} columns but the art is ${sauceWidth(sauce)} wide${sauce ? '' : ' (no SAUCE record: Carrier reads 80)'}` });
  }
  if (!sauce && doc.width !== 80) issues.push({ level: 'error', message: `Without a SAUCE record Carrier draws the art 80 columns wide, not ${doc.width}` });

  // Height.
  const rows = canvas.height();
  if (views.length && rows > 24) issues.push({ level: 'warning', message: `${rows} rows: on a 24-row terminal the screen scrolls and the views land in the wrong place` });
  else if (rows > 25) issues.push({ level: 'note', message: `${rows} rows: taller than one screen` });

  return { info, views, codes, issues, rows, columns: canvas.width };
}

/** Attributes for a code or view marker in the art, for display. */
export function attrAt(canvas: Canvas, x: number, y: number): Attr {
  return Attr.fromPacked(canvas.attr(x, y));
}
