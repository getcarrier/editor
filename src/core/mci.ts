import { DEFAULT_ATTR } from './attr';
import { Canvas } from './canvas';
import { escape, pad } from './pipecodes';

/** Resolves a two-letter display code to text, or null when the code is not known. */
export type Resolver = (code: string) => string | null;

const CANVAS_CODE = /[%|]([A-Z][A-Z0-9])(?![0-9])/gu;
const TEXT_CODE = /(\|\$([RLC])([0-9][0-9]))?([%|])([A-Z][A-Z0-9])(?![0-9])/g;

export interface CodeMatch {
  code: string;
  x: number;
  y: number;
  sigil: '%' | '|';
}

/** Display codes drawn in a canvas, in reading order (Mci::fillCanvas() finds the same ones). */
export function findCodes(canvas: Canvas): CodeMatch[] {
  const found: CodeMatch[] = [];
  const height = canvas.height();
  for (let y = 0; y < height; y++) {
    const cells = canvas.cells(y);
    const text = cells.join('');
    if (!text.includes('%') && !text.includes('|')) continue;
    for (const m of text.matchAll(CANVAS_CODE)) {
      found.push({ code: m[1], x: [...text.slice(0, m.index)].length, y, sigil: m[0][0] as '%' | '|' });
    }
  }
  return found;
}

/**
 * Fill display codes drawn in a rendered canvas (Mci::fillCanvas()).
 *
 *   %UN.........   fixed field: the code plus its fill run (2+ of _ or .) is the width
 *   ....%BN....    fill on both sides: centred in the run
 *   %UN            inline: the rest of that row shifts to fit the value
 */
export function fillCanvas(canvas: Canvas, resolve: Resolver): void {
  const height = canvas.height();
  for (let y = 0; y < height; y++) {
    const text = canvas.text(y);
    if (!text.includes('%') && !text.includes('|')) continue;
    const matches = [...text.matchAll(CANVAS_CODE)];
    for (const m of matches.reverse()) {
      const value = resolve(m[1]);
      if (value !== null) place(canvas, [...text.slice(0, m.index)].length, y, value);
    }
  }
}

export interface Field {
  /** First cell of the field (0-based). */
  start: number;
  width: number;
  align: 'inline' | 'left' | 'centre';
}

/** The cells a display code at (x, y) fills, as Mci::place() decides. */
export function fieldAt(canvas: Canvas, x: number, y: number): Field {
  const fill = canvas.char(x + 3, y);
  if ((fill === '_' || fill === '.') && canvas.char(x + 4, y) === fill) {
    let right = 0;
    while (x + 3 + right < canvas.width && canvas.char(x + 3 + right, y) === fill) right++;
    let left = 0;
    while (x - left - 1 >= 0 && canvas.char(x - left - 1, y) === fill) left++;
    return { start: x - left, width: left + 3 + right, align: left > 0 ? 'centre' : 'left' };
  }
  return { start: x, width: 3, align: 'inline' };
}

function place(canvas: Canvas, x: number, y: number, value: string): void {
  const attr = canvas.attr(x, y);
  const field = fieldAt(canvas, x, y);

  if (field.align !== 'inline') {
    const padded = pad(value, field.align === 'centre' ? 'C' : 'R', field.width);
    [...padded].forEach((char, i) => canvas.put(field.start + i, y, char, canvas.attr(field.start + i, y)));
    return;
  }

  const rest: [string, number][] = [];
  for (let i = x + 3; i < canvas.width; i++) rest.push([canvas.char(i, y), canvas.attr(i, y)]);
  const chars = [...value];
  chars.forEach((char, i) => canvas.put(x + i, y, char, attr));
  let at = x + chars.length;
  for (const [char, cellAttr] of rest) canvas.put(at++, y, char, cellAttr);
  for (; at < canvas.width; at++) canvas.put(at, y, ' ', DEFAULT_ATTR);
}

/**
 * Replace display codes in UTF-8 art before drawing (Mci::substitute()). View codes (%ET1) are
 * left alone because they end in digits; padding codes (|$R20 before |UN) are applied.
 */
export function substitute(text: string, resolve: Resolver): string {
  if (!text.includes('%') && !text.includes('|')) return text;
  return text.replace(TEXT_CODE, (whole, prefix: string | undefined, mode: string, width: string, _sigil: string, code: string) => {
    const value = resolve(code);
    if (value === null) return whole;
    const escaped = escape(value);
    return prefix ? pad(escaped, mode, parseInt(width, 10)) : escaped;
  });
}
