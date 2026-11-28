import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Canvas } from '../src/core/canvas';
import { TABLE, encodeCell } from '../src/core/cp437';
import type { View } from '../src/core/views';

export const FIXTURES = join(__dirname, 'fixtures');
export const REFERENCE = join(FIXTURES, 'reference');

export interface DumpRow {
  text: string;
  attrs: [number, number][];
  length: number;
  set: boolean;
}

export interface Dump {
  width: number;
  height: number;
  rows: DumpRow[];
}

export interface RefView {
  id: string;
  type: string;
  number: number;
  col: number;
  row: number;
  width: number;
  attr: number;
  focus: number | null;
  fill: string;
  color: string;
  focusColor: string;
}

export interface Reference {
  file: string;
  bytes: string;
  text: string;
  sauce: null | (Record<string, unknown> & { toBytes: string; comments: string[] });
  raw: Dump;
  info: { canvas: Dump; views: RefView[] };
  filled: Dump;
  shown: { canvas: Dump; views: RefView[] };
  lines: Record<string, string[]>;
  html: string;
}

export function references(): { name: string; ref: Reference }[] {
  return readdirSync(REFERENCE)
    .filter((f) => f.endsWith('.json') && f !== 'board.json')
    .sort()
    .map((f) => ({ name: f.replace(/\.json$/, ''), ref: JSON.parse(readFileSync(join(REFERENCE, f), 'utf8')) as Reference }));
}

export const samples: Record<string, string> = JSON.parse(readFileSync(join(FIXTURES, 'samples.json'), 'utf8'));
export const board: Record<string, string> = JSON.parse(readFileSync(join(REFERENCE, 'board.json'), 'utf8'));

export const bytesOf = (b64: string): Uint8Array => new Uint8Array(Buffer.from(b64, 'base64'));

/** Dump a canvas in the same shape as tools/reference.php. */
export function dump(canvas: Canvas): Dump {
  const rows: DumpRow[] = [];
  for (let y = 0; y < canvas.height(); y++) {
    const runs: [number, number][] = [];
    let text = '';
    for (let x = 0; x < canvas.width; x++) {
      text += canvas.char(x, y);
      const a = canvas.attr(x, y);
      if (runs.length && runs[runs.length - 1][0] === a) runs[runs.length - 1][1]++;
      else runs.push([a, 1]);
    }
    rows.push({ text, attrs: runs, length: canvas.rowLength(y), set: canvas.chars[y] !== undefined });
  }
  return { width: canvas.width, height: canvas.height(), rows };
}

/**
 * What a caller sees: rows without the 'set' flag, and blank cells on a black background
 * without their foreground (which no terminal shows). Glyphs a CP437 file cannot hold read as what the editor writes for them.
 */
export function visible(d: Dump, opts: { unsafe?: boolean; maxRows?: number } = {}) {
  const rows = d.rows.slice(0, opts.maxRows ?? d.rows.length).map(({ text, attrs, length }) => {
    const cells = [...text];
    const flat = attrs.flatMap(([a, n]) => new Array(n).fill(a) as number[]);
    const norm = cells.map((ch, i) => (ch === ' ' && (flat[i] & 0x1f0) === 0 ? 0x07 : flat[i]));
    const shown = opts.unsafe ? cells.map((ch) => (UNSAFE_GLYPHS.includes(ch) ? TABLE[encodeCell(ch)[0]] : ch)).join('') : text;
    return { text: shown, attrs: norm, length };
  });
  while (rows.length && rows[rows.length - 1].length === 0) rows.pop();
  return { width: d.width, rows };
}

export const UNSAFE_GLYPHS = [0x07, 0x08, 0x09, 0x0a, 0x0d, 0x1a, 0x1b].map((b) => TABLE[b]);

export function viewDump(views: Map<string, View>): RefView[] {
  return [...views.values()].map((v) => {
    const color = (a: { fg: number; bg: number }) => `|${String(a.fg).padStart(2, '0')}|${String(16 + (a.bg & 7)).padStart(2, '0')}`;
    return {
      id: v.id, type: v.type, number: v.number, col: v.col, row: v.row, width: v.width,
      attr: v.attr.pack(), focus: v.focusAttr ? v.focusAttr.pack() : null, fill: v.fill,
      color: color(v.attr), focusColor: color(v.focusAttr ?? v.attr),
    };
  });
}
