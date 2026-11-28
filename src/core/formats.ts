import { Attr, DEFAULT_ATTR } from './attr';
import { Canvas } from './canvas';
import { decode, encodeCell, isUtf8 } from './cp437';
import { render } from './interpreter';
import { lines } from './renderer';
import { FLAG_ICE, Sauce, iceColors, readSauce, sauceToBytes, sauceWidth, stripSauce } from './sauce';

/** Extensions in Carrier's preference order (ArtRepository::EXTENSIONS). */
export const EXTENSIONS = ['utf8ans', 'ans', 'asc', 'pipe', 'txt', 'nfo', 'diz'] as const;
export type Format = (typeof EXTENSIONS)[number];

/** Extensions whose files are CP437; the rest are UTF-8. */
export const CP437_FORMATS: Format[] = ['ans', 'asc', 'nfo', 'diz'];

export const FORMAT_LABELS: Record<Format, string> = {
  ans: 'ANSI (CP437)',
  asc: 'ASCII (CP437)',
  nfo: 'NFO (CP437)',
  diz: 'DIZ (CP437)',
  utf8ans: 'UTF-8 ANSI',
  pipe: 'Pipe codes (UTF-8)',
  txt: 'Text with pipe codes (UTF-8)',
};

export const isCp437 = (f: Format): boolean => CP437_FORMATS.includes(f);

export interface ArtName {
  /** Art name Carrier looks up, e.g. "matrix". */
  name: string;
  /** Random variant number, '' for none. */
  variant: string;
  /** Width tag without the dot, e.g. "c132" or "c132x50"; '' for none. */
  widthTag: string;
  format: Format;
}

/** Split "matrix2.c132.ans" the way ArtRepository::candidates() reads it. */
export function parseFileName(file: string): ArtName {
  const base = file.split(/[\\/]/).pop() ?? file;
  const m = /^(.*?)(\d*)(?:\.(c\d+(?:x\d+)?))?\.([a-z0-9]+)$/i.exec(base);
  if (!m) return { name: base, variant: '', widthTag: '', format: 'ans' };
  const ext = m[4].toLowerCase();
  const format = (EXTENSIONS as readonly string[]).includes(ext) ? (ext as Format) : 'ans';
  return { name: m[1] || m[2], variant: m[1] ? m[2] : '', widthTag: (m[3] ?? '').toLowerCase(), format };
}

export function fileName(n: ArtName): string {
  return `${n.name || 'untitled'}${n.variant}${n.widthTag ? '.' + n.widthTag : ''}.${n.format}`;
}

/** Columns a width tag asks for (c132 -> 132), or null. */
export function tagColumns(tag: string): number | null {
  const m = /^c(\d+)/.exec(tag);
  return m ? parseInt(m[1], 10) : null;
}

export interface ArtFile {
  format: Format;
  /** Text with escape sequences and pipe codes, as Carrier holds it after loading. */
  text: string;
  sauce: Sauce | null;
}

/** ArtRepository::load(): read bytes with their SAUCE record, decoding CP437 files. */
export function loadArt(bytes: Uint8Array, format: Format): ArtFile {
  const sauce = readSauce(bytes);
  const content = stripSauce(bytes);
  const text = isCp437(format)
    ? decode(content, true, [0x08, 0x09, 0x0a, 0x0d, 0x1a, 0x1b])
    : isUtf8(content)
      ? new TextDecoder().decode(content)
      : decode(content);
  return { format, text, sauce };
}

/** ArtFile::canvas(). */
export function artCanvas(file: ArtFile, text?: string): Canvas {
  return render(text ?? file.text, {
    width: sauceWidth(file.sauce),
    iceColors: iceColors(file.sauce),
    immediateWrap: isCp437(file.format),
  });
}

export interface SaveOptions {
  format: Format;
  /** Bright backgrounds as iCE colours; sets SAUCE flag 0x01. */
  ice: boolean;
  /** SAUCE record to append, or null for none. fileSize is filled in. */
  sauce: Sauce | null;
}

const utf8 = new TextEncoder();

function cp437Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) out.push(cp);
    else out.push(...encodeCell(ch));
  }
  return out;
}

/**
 * Encode the art part of a file (no SAUCE).
 *
 * CP437 files follow tools/art/build.php: CTerm SGR (bright backgrounds as blink when iCE is on),
 * one row per line, no CRLF after a full-width row (immediate wrap), then ESC[0m.
 * .utf8ans uses aixterm SGR with a CRLF after every row (deferred wrap).
 * .pipe and .txt use |00-|31 pipe codes.
 */
export function encodeContent(canvas: Canvas, format: Format, ice: boolean): Uint8Array {
  const height = canvas.height();

  if (isCp437(format)) {
    const rows = lines(canvas, canvas.width, ice ? 'cterm' : 'bold');
    let out = '';
    rows.forEach((line, i) => {
      out += line;
      if (i < rows.length - 1 && canvas.rowLength(i) < canvas.width) out += '\r\n';
    });
    const plain = !out.includes('\x1b');
    if (!(plain && format !== 'ans')) out += '\x1b[0m';
    return Uint8Array.from(cp437Bytes(out));
  }

  if (format === 'utf8ans') {
    const rows = lines(canvas, canvas.width, 'aixterm');
    return utf8.encode(rows.map((r) => r + '\r\n').join(''));
  }

  // Pipe codes. Attributes carry across rows, as the interpreter keeps them.
  const current = new Attr();
  let out = '';
  for (let y = 0; y < height; y++) {
    const length = canvas.rowLength(y);
    for (let x = 0; x < length; x++) {
      const a = Attr.fromPacked(canvas.attrs[y]?.[x] ?? DEFAULT_ATTR);
      if (a.blink !== current.blink) {
        out += a.blink ? '\x1b[5m' : '\x1b[25m';
        current.blink = a.blink;
      }
      if (a.fg !== current.fg) out += '|' + String(a.fg).padStart(2, '0');
      if (a.bg !== current.bg) out += '|' + String(16 + a.bg).padStart(2, '0');
      current.fg = a.fg;
      current.bg = a.bg;
      out += canvas.chars[y]?.[x] ?? ' ';
    }
    out += '\n';
  }
  return utf8.encode(out);
}

export function saveArt(canvas: Canvas, opts: SaveOptions): Uint8Array {
  const content = encodeContent(canvas, opts.format, opts.ice);
  if (!opts.sauce) return content;
  const sauce: Sauce = {
    ...opts.sauce,
    fileSize: content.length,
    tinfo1: canvas.width,
    flags: opts.ice ? opts.sauce.flags | FLAG_ICE : opts.sauce.flags & ~FLAG_ICE,
  };
  const record = sauceToBytes(sauce);
  const out = new Uint8Array(content.length + record.length);
  out.set(content);
  out.set(record, content.length);
  return out;
}
