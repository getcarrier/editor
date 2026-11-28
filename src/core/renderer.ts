import { Attr, ColorMode, DEFAULT_ATTR, PALETTE_HEX } from './attr';
import { Canvas } from './canvas';

/** Ports of Carrier\Art\CanvasRenderer. */

/** Terminal lines for rows [from, to). Each line is cropped to cols and starts at column 1. */
export function lines(canvas: Canvas, cols: number, mode: ColorMode = 'aixterm', from = 0, to?: number): string[] {
  to ??= canvas.height();
  const width = Math.min(canvas.width, cols);
  const out: string[] = [];
  for (let y = from; y < to; y++) {
    const length = Math.min(width, canvas.rowLength(y));
    let line = '';
    let current = DEFAULT_ATTR;
    for (let x = 0; x < length; x++) {
      const attr = canvas.attrs[y]?.[x] ?? DEFAULT_ATTR;
      if (attr !== current) {
        line += Attr.fromPacked(attr).sgr(mode);
        current = attr;
      }
      line += canvas.chars[y]?.[x] ?? ' ';
    }
    out.push(current === DEFAULT_ATTR ? line : line + '\x1b[0m');
  }
  return out;
}

/** Rows joined with CRLF inside autowrap-off/on, as Carrier sends art to a caller. */
export function ansi(canvas: Canvas, cols: number, mode: ColorMode = 'aixterm', from = 0, to?: number): string {
  return '\x1b[?7l' + lines(canvas, cols, mode, from, to).join('\r\n') + '\x1b[0m\x1b[?7h';
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

function span(text: string, attr: number): string {
  if (text === '') return '';
  const a = Attr.fromPacked(attr);
  let style = 'color:' + PALETTE_HEX[a.fg].toLowerCase();
  if (a.bg !== 0) style += ';background:' + PALETTE_HEX[a.bg].toLowerCase();
  return `<span style="${style}"${a.blink ? ' class="blink"' : ''}>${esc(text)}</span>`;
}

/** CanvasRenderer::html(): a <pre> of coloured spans in the VGA palette. */
export function html(canvas: Canvas, cls = 'ansi'): string {
  let out = `<pre class="${esc(cls)}">`;
  const height = canvas.height();
  for (let y = 0; y < height; y++) {
    const length = canvas.rowLength(y);
    let current = -1;
    let run = '';
    for (let x = 0; x < length; x++) {
      const attr = canvas.attrs[y]?.[x] ?? DEFAULT_ATTR;
      if (attr !== current) {
        out += span(run, current);
        run = '';
        current = attr;
      }
      run += canvas.chars[y]?.[x] ?? ' ';
    }
    out += span(run, current) + '\n';
  }
  return out + '</pre>';
}
