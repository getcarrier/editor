import { Attr } from './attr';
import { Canvas } from './canvas';

/**
 * Plays ANSI art onto a Canvas the way Carrier\Art\AnsiInterpreter does.
 *
 * Immediate wrap (ANSI.SYS, CTerm, ansilove): writing the last column moves the cursor to the
 * next row at once; used for CP437 files. Deferred wrap (xterm): the cursor waits in the last
 * column; used for UTF-8 files. Pipe colour codes |00-|31 are understood too.
 */
export const MAX_ROWS = 2000;

const WITH_PIPES = /\x1b\[([0-9;?=<> ]*)([@-~])|\x1b[^]|\|([0-9][0-9])|\|(CL|CR|PA|BE)|[^]/gu;
const WITHOUT_PIPES = /\x1b\[([0-9;?=<> ]*)([@-~])|\x1b[^]|[^]/gu;

export interface RenderOptions {
  width?: number;
  pipes?: boolean;
  iceColors?: boolean;
  immediateWrap?: boolean;
}

const intval = (s: string): number => {
  const n = parseInt(s, 10);
  return Number.isNaN(n) ? 0 : n;
};

export function render(text: string, opts: RenderOptions = {}): Canvas {
  const width = opts.width ?? 80;
  const pipes = opts.pipes ?? true;
  const ice = opts.iceColors ?? false;
  const immediate = opts.immediateWrap ?? false;

  const canvas = new Canvas(width);
  const attr = new Attr();
  let x = 0;
  let y = 0;
  let saved: [number, number] = [0, 0];
  let pendingWrap = false;

  const printChar = (char: string): void => {
    if (pendingWrap) {
      x = 0;
      y++;
      pendingWrap = false;
    }
    let packed = attr.pack();
    if (ice && attr.blink) packed = (packed & ~0x100) | 0x80; // blink bit means bright background
    canvas.put(x, y, char, packed);
    if (x < width - 1) x++;
    else if (immediate) {
      x = 0;
      y++;
    } else pendingWrap = true;
  };

  const pattern = new RegExp(pipes ? WITH_PIPES : WITHOUT_PIPES);
  let m: RegExpExecArray | null;

  loop: while ((m = pattern.exec(text)) !== null) {
    const whole = m[0];

    if (m[2] !== undefined) {
      const raw = m[1];
      const trimmed = raw.replace(/^[?=<> ]+/, '');
      const params = raw === '' ? [] : trimmed.split(';').map(intval);
      const p1 = params[0] ?? 0;
      const p2 = params[1] ?? 0;
      pendingWrap = false;

      switch (m[2]) {
        case 'm':
          if (!raw.startsWith('?') && !raw.startsWith('=')) attr.applySgr(params);
          break;
        case 'H':
        case 'f':
          y = Math.max(1, p1) - 1;
          x = Math.min(width - 1, Math.max(1, p2) - 1);
          break;
        case 'A':
          y = Math.max(0, y - Math.max(1, p1));
          break;
        case 'B':
          y += Math.max(1, p1);
          break;
        case 'C':
          x = Math.min(width - 1, x + Math.max(1, p1));
          break;
        case 'D':
          x = Math.max(0, x - Math.max(1, p1));
          break;
        case 'G':
          x = Math.min(width - 1, Math.max(1, p1) - 1);
          break;
        case 'd':
          y = Math.max(1, p1) - 1;
          break;
        case 'J':
          if (p1 === 2) {
            canvas.clear();
            x = y = 0;
          }
          break;
        case 'K':
          canvas.clearLine(y, p1 === 0 ? x : 0, attr.pack());
          break;
        case 's':
          saved = [x, y];
          break;
        case 'u':
          [x, y] = saved;
          break;
      }
      continue;
    }

    if (pipes && m[3] !== undefined) {
      const code = intval(m[3]);
      if (code < 16) attr.fg = code;
      else if (code < 32) attr.bg = code - 16;
      else {
        printChar('|');
        for (const d of m[3]) printChar(d);
      }
      continue;
    }

    if (pipes && m[4] !== undefined) {
      if (m[4] === 'CL') {
        canvas.clear();
        x = y = 0;
      } else if (m[4] === 'CR') {
        x = 0;
        y++;
      }
      pendingWrap = false;
      continue;
    }

    if (whole[0] === '\x1b') continue;

    switch (whole) {
      case '\x1a':
        break loop;
      case '\r':
        x = 0;
        pendingWrap = false;
        break;
      case '\n':
        x = 0;
        y++;
        pendingWrap = false;
        break;
      case '\t':
        x = Math.min(width - 1, (x + 8) & ~7);
        break;
      case '\x08':
        x = Math.max(0, x - 1);
        pendingWrap = false;
        break;
      case '\x07':
      case '\0':
        break;
      default:
        printChar(whole);
    }

    if (y >= MAX_ROWS) break;
  }

  return canvas;
}
