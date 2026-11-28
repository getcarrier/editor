import { Attr, ColorMode } from './attr';
import { Canvas } from './canvas';
import { MENU_OPTIONS, SAMPLE_ONELINERS, THEMES } from './codes';
import { ArtDocument } from './document';
import { artCanvas, isCp437, loadArt } from './formats';
import { fillCanvas, substitute } from './mci';
import { escape, pad, parseColorCodes, strip, strwidth } from './pipecodes';
import { ansi } from './renderer';
import { View, extractViews, viewColor } from './views';

export type Screen = 'auto' | 'none' | 'matrix' | 'main' | 'doors' | 'login' | 'oneliners';

export interface PreviewOptions {
  mode: ColorMode;
  theme: 'default' | 'amber';
  cols: number;
  screen: Screen;
  values: Record<string, string>;
  /** Which lightbar option has focus. */
  focus: number;
}

export interface Preview {
  /** Everything a caller receives, in order. */
  stream: string;
  /** The canvas after codes are filled and views blanked. */
  canvas: Canvas;
  views: Map<string, View>;
  screen: Exclude<Screen, 'auto'>;
}

const RESET = '\x1b[0m';
const CLEAR = '\x1b[2J\x1b[H';
const goto = (col: number, row: number) => `\x1b[${row};${col}H`;

/** Pipe codes -> the SGR Carrier's Terminal::write() ends up sending, starting from a reset attribute. */
function colour(codes: string, mode: ColorMode, attr: Attr): string {
  const { fg, bg } = parseColorCodes(codes);
  if (fg !== null) attr.fg = fg;
  if (bg !== null) attr.bg = bg;
  return attr.sgr(mode);
}

/** The screen Carrier would treat this art as, from its name. */
export function screenFor(name: string): Exclude<Screen, 'auto'> {
  const n = name.toLowerCase();
  if (n === 'matrix' || n === 'main' || n === 'doors' || n === 'login' || n === 'oneliners') return n;
  return 'none';
}

/** Run the document through ArtPresenter's steps and the module that reads its views. */
export function buildPreview(doc: ArtDocument, opts: PreviewOptions): Preview {
  const resolve = (code: string): string | null => opts.values[code] ?? null;
  const file = loadArt(doc.save(), doc.format);
  let canvas: Canvas;
  if (isCp437(doc.format)) {
    canvas = artCanvas(file);
    fillCanvas(canvas, resolve);
  } else canvas = artCanvas(file, substitute(file.text, resolve));
  canvas.trim();
  const views = extractViews(canvas);

  let stream = (opts.mode === 'cterm' ? '\x1b[?33h' : '') + RESET + CLEAR + ansi(canvas, opts.cols, opts.mode) + RESET;
  const theme = THEMES[opts.theme];
  const screen = opts.screen === 'auto' ? screenFor(doc.name.name) : opts.screen;

  const lightbar = views.get('VM1') ?? views.get('HM1');
  if ((screen === 'matrix' || screen === 'main' || screen === 'doors') && lightbar) {
    const options = MENU_OPTIONS[screen];
    const width = Math.max(lightbar.width, ...options.map((o) => strwidth(o.label) + 2));
    let col = lightbar.col;
    options.forEach((o, i) => {
      const label = ' ' + strip(substitute(o.label, resolve)) + ' ';
      const focus = i === opts.focus % options.length;
      const codes = focus ? (lightbar.focusAttr ? viewColor(lightbar, true) : theme.focus) : viewColor(lightbar);
      const itemWidth = lightbar.type === 'VM' ? width : strwidth(label);
      const at = lightbar.type === 'VM' ? goto(lightbar.col, lightbar.row + i) : goto(col, lightbar.row);
      stream += at + colour(codes, opts.mode, new Attr()) + pad(strip(label), 'R', itemWidth);
      col += strwidth(label) + 1;
    });
    stream += RESET;
  }

  const handle = views.get('ET1');
  const password = views.get('ET2');
  if (screen === 'login' && handle && password) {
    const typed = opts.values.UN ?? 'Guest';
    for (const [view, text] of [[handle, typed], [password, theme.passwordChar.repeat(8)]] as const) {
      stream += goto(view.col, view.row) + colour(viewColor(view, true), opts.mode, new Attr()) + '\x1b[s' + ' '.repeat(view.width) + '\x1b[u' + text;
    }
    stream += RESET;
  }

  const list = views.get('TL1');
  if (screen === 'oneliners' && list) {
    SAMPLE_ONELINERS.forEach(([date, who, text], i) => {
      const attr = new Attr();
      stream += goto(list.col, list.row + i) + colour('|08', opts.mode, attr) + date + ' ' + colour('|11', opts.mode, attr) + pad(escape(who), 'R', 14) + ' ' + colour('|07', opts.mode, attr) + text;
    });
    stream += RESET;
  }

  return { stream, canvas, views, screen };
}
