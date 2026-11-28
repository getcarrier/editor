/**
 * Code page 437 <-> Unicode, ported from Carrier\Terminal\Cp437.
 *
 * 0x80-0xFF follow unicode.org CP437.TXT; the glyphs for 0x01-0x1F and 0x7F follow
 * IBMGRAPH.TXT, which is how BBS terminals draw those bytes.
 */

const LOW = ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼';
const HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

/** Bytes a terminal acts on rather than draws. They never encode from a glyph. */
const CONTROLS = [0x00, 0x07, 0x08, 0x09, 0x0a, 0x0d, 0x1b];

/**
 * Bytes whose glyph cannot be stored in a CP437 art file: Carrier reads them as controls
 * (BS, TAB, LF, CR, SUB, ESC) or encodes the glyph to a different byte (0x07).
 */
export const UNSAFE_BYTES = [0x00, 0x07, 0x08, 0x09, 0x0a, 0x0d, 0x1a, 0x1b];

export const TABLE: string[] = (() => {
  const table: string[] = new Array(256);
  [...LOW].forEach((g, i) => (table[i] = g));
  for (let i = 0x20; i < 0x7f; i++) table[i] = String.fromCharCode(i);
  table[0x7f] = '⌂';
  [...HIGH].forEach((g, i) => (table[0x80 + i] = g));
  return table;
})();

export function glyph(byte: number): string {
  return TABLE[byte & 0xff];
}

/**
 * Decode CP437 bytes to a string. With glyphs, control bytes other than those in keep
 * become their IBM glyphs (what art editors meant); otherwise they pass through.
 */
export function decode(bytes: Uint8Array, glyphs = false, keep: number[] = [0x09, 0x0a, 0x0d, 0x1a, 0x1b]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 0x20) out += glyphs && !keep.includes(b) ? TABLE[b] : String.fromCharCode(b);
    else if (b < 0x80) out += b === 0x7f && glyphs ? '⌂' : String.fromCharCode(b);
    else out += TABLE[b];
  }
  return out;
}

let reverseMap: Map<string, number> | null = null;

/** Glyph -> byte, as Carrier's Cp437::reverse(): table glyphs, then look-alikes. */
export function reverse(): Map<string, number> {
  if (reverseMap) return reverseMap;
  const map = new Map<string, number>();
  TABLE.forEach((g, byte) => {
    if (g.codePointAt(0)! > 0x7f && !CONTROLS.includes(byte)) map.set(g, byte);
  });
  const lookalikes: Record<string, string | number> = {
    '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...',
    '✓': 0xfb, '•': 0xf9, '→': '>', '←': '<', '×': 'x', 'ø': 0xed,
    'Ø': 0xed, 'å': 0x86, 'Å': 0x8f, 'æ': 0x91, 'Æ': 0x92,
    '€': 'E', '©': '(c)', '®': '(R)', '™': 'TM', '⌐': 0xa9, '▪': 0xfe,
    '│': 0xb3, '⁠': '',
  };
  // PHP's `+=` keeps existing keys: only glyphs not already in the table are added.
  for (const [k, v] of Object.entries(lookalikes)) if (!map.has(k)) map.set(k, typeof v === 'number' ? v : -1);
  lookalikeText = Object.fromEntries(Object.entries(lookalikes).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  return (reverseMap = map);
}

let lookalikeText: Record<string, string> = {};

/** Approximation of ICU 'Any-Latin; Latin-ASCII; [:^ASCII:] Remove' for single characters. */
export function transliterate(char: string): string {
  const ascii = char.normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
  return ascii === '' ? '?' : ascii;
}

/** Encode text to CP437 bytes the way Carrier's Cp437::encode() does. */
export function encode(text: string): Uint8Array {
  const map = reverse();
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) {
      out.push(cp);
      continue;
    }
    const byte = map.get(ch);
    if (byte !== undefined && byte >= 0) out.push(byte);
    else {
      const s = byte === -1 ? lookalikeText[ch] : transliterate(ch);
      for (const c of s) out.push(c.charCodeAt(0));
    }
  }
  return Uint8Array.from(out);
}

/**
 * Encode one drawn cell for a CP437 art file. Unlike encode(), glyphs Carrier would read back
 * as control bytes (→ is SUB, the end of the file) become '?', so the file stays intact.
 */
export function encodeCell(ch: string): number[] {
  const bytes = encode(ch);
  if (bytes.length === 1 && UNSAFE_BYTES.includes(bytes[0])) return [0x3f];
  return [...bytes];
}

/** True when the glyph survives a save to a CP437 file unchanged. */
export function isFileSafe(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  if (cp >= 0x20 && cp < 0x7f) return true;
  const byte = reverse().get(ch);
  return byte !== undefined && byte >= 0 && !UNSAFE_BYTES.includes(byte) && TABLE[byte] === ch;
}

export function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}
