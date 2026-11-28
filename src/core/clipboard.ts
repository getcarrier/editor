import { Canvas } from './canvas';
import { render } from './interpreter';
import { lines } from './renderer';

/** A block of cells ('' is a transparent cell). */
export interface Cells {
  w: number;
  h: number;
  chars: string[];
  attrs: number[];
}

/**
 * A block as ANSI text, one line per row with CRLF: aixterm SGR for UTF-8 art, CTerm SGR
 * (bright backgrounds as blink) for CP437 art with iCE colours, plain bold SGR otherwise.
 */
export function cellsToAnsi(c: Cells, cp437: boolean, ice: boolean): string {
  const canvas = toCanvas(c);
  const mode = !cp437 ? 'aixterm' : ice ? 'cterm' : 'bold';
  return '\x1b[0m' + lines(canvas, c.w, mode, 0, c.h).join('\r\n') + '\x1b[0m';
}

export function cellsToText(c: Cells): string {
  const rows: string[] = [];
  for (let y = 0; y < c.h; y++) rows.push(c.chars.slice(y * c.w, (y + 1) * c.w).map((ch) => ch || ' ').join('').trimEnd());
  return rows.join('\n');
}

/** Whether pasted text carries colour: ANSI escapes or pipe colour codes. */
export const looksLikeAnsi = (text: string): boolean => /\x1b\[[0-9;?]*[@-~]|\|[0-3][0-9]/.test(text);

/**
 * Read pasted ANSI (or pipe-coded) text into a block, the way Carrier reads a UTF-8 art file
 * (deferred wrap), cropped to what it uses. Blink means a bright background when ice is on.
 */
export function ansiToCells(text: string, width: number, ice: boolean): Cells {
  const canvas = render(text.replace(/\r?\n/g, '\r\n'), { width, iceColors: ice, immediateWrap: false });
  canvas.trim();
  const h = Math.max(1, canvas.height());
  let w = 1;
  for (let y = 0; y < h; y++) w = Math.max(w, canvas.rowLength(y));
  const out: Cells = { w, h, chars: [], attrs: [] };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out.chars.push(canvas.char(x, y));
      out.attrs.push(canvas.attr(x, y));
    }
  }
  return out;
}

function toCanvas(c: Cells): Canvas {
  const canvas = new Canvas(c.w);
  for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) canvas.put(x, y, c.chars[y * c.w + x] || ' ', c.attrs[y * c.w + x]);
  return canvas;
}
